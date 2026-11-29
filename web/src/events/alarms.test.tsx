// The alarms view (§7) against a fake sentrel.
import { QueryClient } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppRoutes, Providers } from "../App";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";

const ALL = ["alarms:read", "alarms:write", "hierarchy:read", "telemetry:read"];

function alarm(id: string, over: Record<string, unknown> = {}) {
  return {
    id, kind: "threshold", ruleKey: "temp_high", severity: "major", status: "active", condition: "air.temperature > 8", lastValue: { v: 9.4 },
    target: { type: "device", id: `dev-${id}`, name: `Device ${id}` }, zoneId: "z1", siteId: "s1",
    raisedAt: new Date(Date.now() - 3_600_000).toISOString(), lastEvaluatedAt: new Date().toISOString(),
    acknowledgedAt: null, shelvedUntil: null, clearedAt: null, acknowledgedBy: null, shelvedBy: null, clearedBy: null, clearReason: null,
    notes: null, openForSeconds: 3600, serverTime: new Date().toISOString(), ...over,
  };
}

interface Server {
  scopes?: string[];
  lists?: Record<string, unknown[]>;
  slowAcknowledgedTab?: Promise<void>;
  clearedOnAck?: string[];
}

function rig(server: Server = {}) {
  const requests: string[] = [];
  const posts: { path: string; body: unknown }[] = [];
  const ok = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url), "http://x");
    const path = u.pathname;
    if (init?.method === "POST") {
      const id = path.split("/")[4]!;
      posts.push({ path, body: init.body ? JSON.parse(String(init.body)) : null });
      if (server.clearedOnAck?.includes(id)) return ok({ error: { code: "alarm_cleared", message: "The alarm is cleared" } }, 409);
      return ok(alarm(id, { status: path.endsWith("acknowledge") ? "acknowledged" : "cleared" }));
    }
    requests.push(path + u.search);
    if (path === "/api/v1/auth/me") return ok({ kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" }, scopes: server.scopes ?? ALL, platformAdmin: false, role: "admin", tenants: [{ id: "t1", slug: "northwind", name: "Northwind", role: "admin" }] });
    if (path === "/api/v1/sites") return ok({ items: [{ id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: false, plan: null }], nextCursor: null });
    if (path === "/api/v1/sites/s1/status") {
      return ok({ serverNow: new Date().toISOString(), site: { id: "s1", name: "Eastgate", timezone: "Europe/London" }, alarms: [], truncated: false, devices: [
        { id: "dev-a", name: "Device a", externalId: "e-a", zone: { id: "z1", name: "Freezer 1" }, type: "t", typeId: "t", inService: true, lastReportAt: null, secondsSinceLastReport: null, liveness: "reporting", livenessReason: null, plan: null, flags: [], intervalSeconds: 60, thresholdSeconds: 180, thresholdFrom: "interval", consecutivePullFailures: null },
      ] });
    }
    if (path === "/api/v1/alarms") {
      const status = u.searchParams.getAll("status").join(",");
      if (status === "acknowledged" && server.slowAcknowledgedTab) await server.slowAcknowledgedTab;
      const gateway = u.searchParams.get("gatewayId");
      const key = gateway ? `gateway:${gateway}` : status;
      return ok({ items: server.lists?.[key] ?? [], nextCursor: null });
    }
    return ok({ items: [], nextCursor: null });
  }) as typeof fetch;
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = new SessionStore({ fetchImpl, storage: memoryStorage({ "frostline.token": "tok" }), queries });
  return { store, queries, requests, posts };
}

async function open(url: string, server?: Server) {
  const r = rig(server);
  window.history.replaceState({}, "", url);
  await act(() => r.store.restore());
  render(<Providers store={r.store} queries={r.queries}><AppRoutes /></Providers>);
  await screen.findByRole("heading", { name: "Events" });
  return r;
}

const params = () => new URLSearchParams(window.location.search);
const list = () => screen.findByRole("list", { name: "Alarms" });

describe("tabs and filters", () => {
  test("the active tab asks sentrel for this project's active alarms", async () => {
    const r = await open("/p/eastgate/events", { lists: { active: [alarm("a")] } });
    expect(within(await list()).getByText(/Device a/)).toBeInTheDocument();
    expect(r.requests.some((q) => q.startsWith("/api/v1/alarms?") && q.includes("siteId=s1") && q.includes("status=active"))).toBe(true);
  });

  test("a change of tab starts blank instead of showing the last tab's alarms", async () => {
    let release = () => {};
    const slow = new Promise<void>((resolve) => (release = resolve));
    await open("/p/eastgate/events", { lists: { active: [alarm("a")], acknowledged: [alarm("b", { status: "acknowledged" })] }, slowAcknowledgedTab: slow });
    await list();
    await userEvent.click(screen.getByRole("tab", { name: "Acknowledged" }));
    expect(params().get("tab")).toBe("acknowledged");
    expect(screen.queryByText(/Device a/)).toBeNull();
    release();
    expect(await screen.findByText(/Device b/)).toBeInTheDocument();
  });

  test("text is matched on the loaded page, and says so", async () => {
    await open("/p/eastgate/events", { lists: { active: [alarm("a"), alarm("b", { target: { type: "device", id: "dev-b", name: "Dock door 2" } })] } });
    await list();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search these alarms" }), "dock");
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Alarms" })).queryByText(/Device a/)).toBeNull());
    expect(screen.getByText(/Searching the alarms on this page/)).toBeInTheDocument();
  });

  test("a device from another project is caught, not sent", async () => {
    const r = await open("/p/eastgate/events?device=elsewhere", { lists: { active: [] } });
    expect(await screen.findByText("That device does not belong to this project.")).toBeInTheDocument();
    expect(r.requests.some((q) => q.includes("deviceId=elsewhere"))).toBe(false);
  });
});

describe("an alarm row", () => {
  test("says what, where, when and who", async () => {
    await open("/p/eastgate/events", { lists: { active: [alarm("a", { notes: "Door propped open for a delivery" })] } });
    const row = within(await list()).getByRole("listitem");
    expect(row).toHaveTextContent("Major");
    expect(within(row).getByRole("link", { name: "Device a" })).toHaveAttribute("href", "/p/eastgate/devices/dev-a");
    expect(row).toHaveTextContent("air.temperature > 8");
    expect(row).toHaveTextContent("Door propped open for a delivery");
  });
});

describe("acting on alarms", () => {
  test("acknowledge asks, takes a note, and sends it", async () => {
    const r = await open("/p/eastgate/events", { lists: { active: [alarm("a")] } });
    await userEvent.click(within(await list()).getByRole("button", { name: "Acknowledge" }));
    const ask = screen.getByRole("dialog", { name: "Acknowledge the alarm on Device a?" });
    await userEvent.type(within(ask).getByRole("textbox", { name: "Note (optional)" }), "On it");
    await userEvent.click(within(ask).getByRole("button", { name: "Acknowledge" }));
    expect(r.posts).toEqual([{ path: "/api/v1/alarms/a/acknowledge", body: { notes: "On it" } }]);
  });

  test("someone else getting there first reads as already dealt with", async () => {
    await open("/p/eastgate/events", { lists: { active: [alarm("a")] }, clearedOnAck: ["a"] });
    await userEvent.click(within(await list()).getByRole("button", { name: "Acknowledge" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Acknowledge" }));
    expect(await screen.findByText("Already dealt with by someone else.")).toBeInTheDocument();
  });

  test("without the permission the actions say which access they need", async () => {
    await open("/p/eastgate/events", { lists: { active: [alarm("a")] }, scopes: ["alarms:read", "hierarchy:read", "telemetry:read"] });
    expect(within(await list()).getByRole("button", { name: "Acknowledge" })).toBeDisabled();
    expect(screen.getByText("Needs permission to act on alarms.")).toBeInTheDocument();
  });

  test("bulk acknowledge names those already dealt with apart from failures", async () => {
    const r = await open("/p/eastgate/events", { lists: { active: [alarm("a"), alarm("b")] }, clearedOnAck: ["b"] });
    await list();
    await userEvent.click(screen.getByRole("checkbox", { name: "Select the alarm on Device a" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Select the alarm on Device b" }));
    await userEvent.click(screen.getByRole("button", { name: "Acknowledge 2" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Acknowledge 2" }));
    expect(await screen.findByText("1 acknowledged. Already dealt with: Device b.")).toBeInTheDocument();
    expect(r.posts).toHaveLength(2);
  });
});

describe("grouping and floods", () => {
  test("a gateway's silence lists the alarms behind it", async () => {
    const gw = alarm("g", { kind: "gateway_silence", ruleKey: "gateway_silence", severity: "critical", target: { type: "gateway", id: "gw1", name: "Eastgate gateway C" } });
    await open("/p/eastgate/events", { lists: { active: [gw], "gateway:gw1": [alarm("c", { kind: "threshold" })] } });
    const group = await screen.findByRole("group", { name: "Eastgate gateway C is silent" });
    expect(await within(group).findByText(/Device c/)).toBeInTheDocument();
  });

  test("more than ten new alarms in ten minutes raise the flood banner", async () => {
    const fresh = Array.from({ length: 11 }, (_, i) => alarm(`f${i}`, { raisedAt: new Date(Date.now() - 60_000).toISOString() }));
    await open("/p/eastgate/events", { lists: { active: fresh } });
    await list();
    expect(screen.getByRole("alert")).toHaveTextContent(/11 new alarms in the last 10 minutes/);
  });
});
