// Sending commands from a device's panel and page, against a fake sentrel.
import { QueryClient } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppRoutes, Providers } from "../App";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";

const ALL = ["alarms:read", "hierarchy:read", "telemetry:read", "commands:write", "hierarchy:write", "control:arm"];
const TYPE = {
  id: "t-ctl", name: "Refrigeration controller", kind: "controller", service: "freezing", lead: ["air.temperature"],
  channels: [
    { key: "air.temperature", dataType: "number", unit: "°C", label: "Air" },
    { key: "control.setpoint", dataType: "number", unit: "°C", label: "Setpoint" },
    { key: "defrost.active", dataType: "boolean", kind: "state", stateWords: ["off", "defrosting"], label: "Defrost" },
  ],
  commands: [
    { name: "set_setpoint", params: [{ key: "value", dataType: "number", min: -30, max: 10 }] },
    { name: "start_defrost", params: [] },
  ],
  reportingIntervalSeconds: 60, staleAfterSeconds: null,
};

interface Server {
  scopes?: string[];
  locked?: boolean;
  lockOnSend?: boolean;
}

function rig(server: Server = {}) {
  const posts: { path: string; body: unknown }[] = [];
  let setpoint = -18;
  let setAt = Date.now() - 600_000;
  const ok = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url), "http://x");
    const path = u.pathname;
    if (init?.method === "POST" && path === "/api/v1/devices/c1/commands") {
      const body = JSON.parse(String(init.body));
      posts.push({ path, body });
      if (server.lockOnSend) return ok({ error: { code: "site_write_locked", message: "The site is locked" } }, 409);
      return ok({ id: "cmd1", deviceId: "c1", siteId: "s1", name: body.name, params: body.params, transport: "broker", status: "dispatched", retryable: null, error: null, vendorRef: null, issuedByUserId: "u1", issuedByPrincipalId: null, scheduleId: null, createdAt: new Date().toISOString(), finishedAt: new Date().toISOString() }, 201);
    }
    if (path === "/api/v1/auth/me") {
      return ok({ kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" }, scopes: server.scopes ?? ALL, platformAdmin: false, role: "admin", tenants: [{ id: "t1", slug: "northwind", name: "Northwind", role: "admin" }] });
    }
    if (path === "/api/v1/sites") return ok({ items: [{ id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: server.locked ?? false, plan: null }], nextCursor: null });
    if (path === "/api/v1/sites/s1/status") {
      return ok({ serverNow: new Date().toISOString(), site: { id: "s1", name: "Eastgate", timezone: "Europe/London" }, alarms: [], truncated: false, devices: [{
        id: "c1", name: "Freezer 1 controller", externalId: "eastgate-f1-rc", zone: { id: "z1", name: "Freezer 1" }, type: TYPE.name, typeId: TYPE.id, inService: true,
        lastReportAt: new Date().toISOString(), secondsSinceLastReport: 5, liveness: "reporting", livenessReason: null, plan: null, flags: [],
        intervalSeconds: 60, thresholdSeconds: 180, thresholdFrom: "interval", consecutivePullFailures: null,
      }] });
    }
    if (path === "/api/v1/device-types") return ok({ items: [TYPE], nextCursor: null });
    const readings = () => [{ key: "air.temperature", ts: new Date().toISOString(), value: -19 }, { key: "control.setpoint", ts: new Date(setAt).toISOString(), value: setpoint }];
    if (path === "/api/v1/telemetry/latest") return ok({ items: [{ deviceId: "c1", readings: readings() }], missing: [] });
    if (path === "/api/v1/devices/c1/telemetry/latest") return ok({ deviceId: "c1", readings: readings() });
    if (path === "/api/v1/commands") {
      return ok({ items: [{ id: "old", deviceId: "c1", siteId: "s1", name: "start_defrost", params: {}, transport: "broker", status: "rejected", retryable: false, error: { message: "Unknown device" }, vendorRef: null, issuedByUserId: "u1", issuedByPrincipalId: null, scheduleId: null, createdAt: new Date(Date.now() - 86_400_000).toISOString(), finishedAt: null }], nextCursor: null });
    }
    return ok({ items: [], nextCursor: null });
  }) as typeof fetch;
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = new SessionStore({ fetchImpl, storage: memoryStorage({ "frostline.token": "tok" }), queries });
  return {
    store, queries, posts,
    apply: (value: number) => {
      setpoint = value;
      setAt = Date.now() + 1000;
    },
  };
}

async function open(url: string, server?: Server) {
  const r = rig(server);
  window.history.replaceState({}, "", url);
  await act(() => r.store.restore());
  render(<Providers store={r.store} queries={r.queries}><AppRoutes /></Providers>);
  return r;
}

const commandsOf = async () => screen.findByRole("region", { name: "Commands" });

describe("commands", () => {
  test("a setpoint is sent, then confirmed when the device shows it", async () => {
    const r = await open("/p/eastgate/devices?device=c1");
    const card = await commandsOf();
    const value = within(card).getByRole("spinbutton", { name: "New setpoint (°C)" });
    await userEvent.clear(value);
    await userEvent.type(value, "-21");
    await userEvent.click(within(card).getByRole("button", { name: "Set the setpoint" }));
    expect(r.posts).toEqual([{ path: "/api/v1/devices/c1/commands", body: { name: "set_setpoint", params: { value: -21 } } }]);
    expect(await within(card).findByText(/Sent; not confirmed yet\./)).toBeInTheDocument();
    r.apply(-21);
    await act(() => r.queries.refetchQueries({ queryKey: ["device-latest"] }));
    expect(await within(card).findByText(/Sent and confirmed by the device\./)).toBeInTheDocument();
  });

  test("a value outside the declared range is not sent", async () => {
    const r = await open("/p/eastgate/devices?device=c1");
    const card = await commandsOf();
    const value = within(card).getByRole("spinbutton", { name: "New setpoint (°C)" });
    await userEvent.clear(value);
    await userEvent.type(value, "40");
    await userEvent.click(within(card).getByRole("button", { name: "Set the setpoint" }));
    expect(r.posts).toEqual([]);
    expect(within(card).getByText("Enter a value from -30 to 10.")).toBeInTheDocument();
  });

  test("a defrost is one press", async () => {
    const r = await open("/p/eastgate/devices?device=c1");
    await userEvent.click(within(await commandsOf()).getByRole("button", { name: "Start a defrost" }));
    expect(r.posts.map((p) => p.body)).toEqual([{ name: "start_defrost", params: {} }]);
  });

  test("without permission the controls say which access they need", async () => {
    await open("/p/eastgate/devices?device=c1", { scopes: ["alarms:read", "hierarchy:read", "telemetry:read"] });
    const card = await commandsOf();
    expect(within(card).getByRole("button", { name: "Start a defrost" })).toBeDisabled();
    expect(within(card).getByText("Needs permission to send commands.")).toBeInTheDocument();
  });

  test("a locked project says so before anything is sent", async () => {
    await open("/p/eastgate/devices?device=c1", { locked: true });
    const card = await commandsOf();
    expect(within(card).getByRole("button", { name: "Start a defrost" })).toBeDisabled();
    expect(within(card).getByText(/This project is locked/)).toBeInTheDocument();
  });

  test("a lock that lands while sending refuses in its own words", async () => {
    await open("/p/eastgate/devices?device=c1", { lockOnSend: true });
    const card = await commandsOf();
    await userEvent.click(within(card).getByRole("button", { name: "Start a defrost" }));
    expect(await within(card).findByText(/This project is locked: commands are refused/)).toBeInTheDocument();
  });

  test("the page lists the device's commands with their outcome", async () => {
    await open("/p/eastgate/devices/c1");
    const history = await screen.findByRole("region", { name: "Command history" });
    await waitFor(() => expect(within(history).getByText(/Start a defrost/)).toBeInTheDocument());
    expect(within(history).getByText(/Refused: Unknown device/)).toBeInTheDocument();
  });
});
