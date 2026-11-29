// The bulk setpoint job from the devices table (phase 5).
import { QueryClient } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppRoutes, Providers } from "../App";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";

const ALL = ["alarms:read", "hierarchy:read", "telemetry:read", "commands:write", "hierarchy:write", "control:arm"];
const CTL = {
  id: "t-ctl", name: "Refrigeration controller", kind: "controller", service: "freezing", lead: ["air.temperature"],
  channels: [{ key: "air.temperature", dataType: "number", unit: "°C", label: "Air" }, { key: "control.setpoint", dataType: "number", unit: "°C", label: "Setpoint" }],
  commands: [{ name: "set_setpoint", params: [{ key: "value", dataType: "number", min: -30, max: 10 }] }],
  reportingIntervalSeconds: 60, staleAfterSeconds: null,
};
const PROBE = { id: "t-probe", name: "Probe", kind: "probe", service: "freezing", lead: ["air.temperature"], channels: [{ key: "air.temperature", dataType: "number", unit: "°C", label: "Air" }], reportingIntervalSeconds: 60, staleAfterSeconds: null };

function dev(id: string, typeId: string, over: Record<string, unknown> = {}) {
  return {
    id, name: `Device ${id}`, externalId: `ext-${id}`, zone: { id: "z1", name: "Freezer 1" }, type: typeId, typeId, inService: true,
    lastReportAt: new Date().toISOString(), secondsSinceLastReport: 5, liveness: "reporting", livenessReason: null, plan: null, flags: [],
    intervalSeconds: 60, thresholdSeconds: 180, thresholdFrom: "interval", consecutivePullFailures: null, ...over,
  };
}

function rig({ scopes = ALL, lockAfter = Infinity } = {}) {
  const sent: string[] = [];
  const ok = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url), "http://x").pathname;
    const m = /^\/api\/v1\/devices\/([^/]+)\/commands$/.exec(path);
    if (m && init?.method === "POST") {
      sent.push(m[1]!);
      if (sent.length > lockAfter) return ok({ error: { code: "site_write_locked", message: "locked" } }, 409);
      return ok({ id: `cmd-${m[1]}`, name: "set_setpoint", params: JSON.parse(String(init.body)).params, status: "dispatched", retryable: null, error: null, createdAt: new Date().toISOString() }, 201);
    }
    if (path === "/api/v1/auth/me") return ok({ kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" }, scopes, platformAdmin: false, role: "admin", tenants: [{ id: "t1", slug: "northwind", name: "Northwind", role: "admin" }] });
    if (path === "/api/v1/sites") return ok({ items: [{ id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: false, plan: null }], nextCursor: null });
    if (path === "/api/v1/sites/s1/status") {
      return ok({ serverNow: new Date().toISOString(), site: { id: "s1", name: "Eastgate", timezone: "Europe/London" }, alarms: [], truncated: false, devices: [
        dev("c1", "t-ctl"), dev("c2", "t-ctl"), dev("c3", "t-ctl"), dev("c4", "t-ctl", { liveness: "silent" }), dev("p1", "t-probe"),
      ] });
    }
    if (path === "/api/v1/device-types") return ok({ items: [CTL, PROBE], nextCursor: null });
    return ok({ items: [], nextCursor: null });
  }) as typeof fetch;
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = new SessionStore({ fetchImpl, storage: memoryStorage({ "frostline.token": "tok" }), queries });
  return { store, queries, sent };
}

async function open(opts?: Parameters<typeof rig>[0]) {
  const r = rig(opts);
  window.history.replaceState({}, "", "/p/eastgate/devices");
  await act(() => r.store.restore());
  render(<Providers store={r.store} queries={r.queries}><AppRoutes /></Providers>);
  await screen.findByRole("region", { name: "Devices" });
  await waitFor(() => expect(screen.getByRole("row", { name: "Device c1" })).toHaveTextContent("Controller"));
  return r;
}

async function select(...ids: string[]) {
  for (const id of ids) await userEvent.click(screen.getByRole("checkbox", { name: `Select Device ${id}` }));
}

describe("the bulk setpoint job", () => {
  test("selected devices get the setpoint; those that cannot take it are skipped with their reason", async () => {
    const r = await open();
    await select("c1", "c2", "c4", "p1");
    const bar = screen.getByRole("region", { name: "Selection" });
    expect(within(bar).getByText("4 selected")).toBeInTheDocument();
    await userEvent.click(within(bar).getByRole("button", { name: "Set the setpoint…" }));
    const job = screen.getByRole("dialog", { name: "Set the setpoint on 4 devices" });
    await userEvent.type(within(job).getByRole("spinbutton", { name: "Setpoint (°C)" }), "-21");
    await userEvent.click(within(job).getByRole("button", { name: "Start" }));
    await within(job).findByText("Done: 2 sent, 0 failed, 2 skipped.");
    expect(r.sent.sort()).toEqual(["c1", "c2"]);
    expect(within(job).getByText(/Device c4: skipped, not reporting/)).toBeInTheDocument();
    expect(within(job).getByText(/Device p1: skipped, cannot take this command/)).toBeInTheDocument();
  });

  test("a lock that lands mid-job stops it and skips the rest as locked", async () => {
    const r = await open({ lockAfter: 1 });
    await select("c1", "c2", "c3");
    await userEvent.click(screen.getByRole("button", { name: "Set the setpoint…" }));
    const job = screen.getByRole("dialog");
    await userEvent.type(within(job).getByRole("spinbutton", { name: "Setpoint (°C)" }), "-21");
    await userEvent.click(within(job).getByRole("button", { name: "Start" }));
    expect(await within(job).findByText(/Stopped: the project was locked/)).toBeInTheDocument();
    expect(within(job).queryByText(/failed$/)).toBeNull();
    expect(r.sent.length).toBeLessThanOrEqual(3);
  });

  test("a value outside the declared range is refused before anything is sent", async () => {
    const r = await open();
    await select("c1");
    await userEvent.click(screen.getByRole("button", { name: "Set the setpoint…" }));
    const job = screen.getByRole("dialog");
    await userEvent.type(within(job).getByRole("spinbutton", { name: "Setpoint (°C)" }), "40");
    await userEvent.click(within(job).getByRole("button", { name: "Start" }));
    expect(within(job).getByText("Enter a value from -30 to 10.")).toBeInTheDocument();
    expect(r.sent).toEqual([]);
  });

  test("without the permission the job says which access it needs", async () => {
    await open({ scopes: ["alarms:read", "hierarchy:read", "telemetry:read"] });
    await select("c1");
    const bar = screen.getByRole("region", { name: "Selection" });
    expect(within(bar).getByRole("button", { name: "Set the setpoint…" })).toBeDisabled();
    expect(within(bar).getByText("Needs permission to send commands.")).toBeInTheDocument();
  });

  test("selection is cleared on request", async () => {
    await open();
    await select("c1", "c2");
    await userEvent.click(screen.getByRole("button", { name: "Clear the selection" }));
    expect(screen.queryByRole("region", { name: "Selection" })).toBeNull();
  });
});
