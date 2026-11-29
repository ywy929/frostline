// Findings from the phase 6 review, each pinned before its fix.
import { QueryClient } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppRoutes, Providers } from "../App";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";
import { combineSite } from "../sites/combine";
import { markOf } from "../devices/marks";
import { zonedTime } from "./zoned";

const ALL = ["alarms:read", "alarms:write", "hierarchy:read", "telemetry:read"];

function alarm(id: string, over: Record<string, unknown> = {}) {
  return {
    id, kind: "threshold", ruleKey: "temp_high", severity: "major", status: "active", condition: "air.temperature > 8", lastValue: null,
    target: { type: "device", id: `dev-${id}`, name: `Device ${id}` }, zoneId: "z1", siteId: "s1",
    raisedAt: new Date(Date.now() - 3_600_000).toISOString(), lastEvaluatedAt: new Date().toISOString(),
    acknowledgedAt: null, shelvedUntil: null, clearedAt: null, acknowledgedBy: null, shelvedBy: null, clearedBy: null, clearReason: null,
    notes: null, openForSeconds: 3600, serverTime: new Date().toISOString(), ...over,
  };
}

function dev(id: string, over: Record<string, unknown> = {}) {
  return { id, name: `Device ${id.replace("dev-", "")}`, externalId: `e-${id}`, zone: { id: "z1", name: "Freezer 1" }, type: "t", typeId: "t", inService: true, lastReportAt: null, secondsSinceLastReport: null, liveness: "reporting", livenessReason: null, plan: null, flags: [], intervalSeconds: 60, thresholdSeconds: 180, thresholdFrom: "interval", consecutivePullFailures: null, ...over };
}

interface Server {
  active?: unknown[];
  pages?: Record<string, { items: unknown[]; nextCursor: string | null }>;
  statusFails?: boolean;
  gatewayDevices?: Record<string, string[]>;
  devices?: unknown[];
  statusAlarms?: unknown[];
  ackAnswer?: (id: string) => Record<string, unknown>;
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
      return ok(alarm(id, server.ackAnswer?.(id) ?? { status: "acknowledged", acknowledgedBy: "u1" }));
    }
    requests.push(path + u.search);
    if (path === "/api/v1/auth/me") return ok({ kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" }, scopes: ALL, platformAdmin: false, role: "admin", tenants: [{ id: "t1", slug: "northwind", name: "Northwind", role: "admin" }] });
    if (path === "/api/v1/sites") return ok({ items: [{ id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: false, plan: null }], nextCursor: null });
    if (path === "/api/v1/sites/s1/status") {
      if (server.statusFails) return new Response("", { status: 500 });
      return ok({ serverNow: new Date().toISOString(), site: { id: "s1", name: "Eastgate", timezone: "Europe/London" }, alarms: server.statusAlarms ?? [], truncated: false, devices: server.devices ?? [dev("dev-a"), dev("dev-b"), dev("dev-c")] });
    }
    if (path === "/api/v1/devices") {
      const gw = u.searchParams.get("gatewayId") ?? "";
      return ok({ items: (server.gatewayDevices?.[gw] ?? []).map((id) => ({ id, name: id })), nextCursor: null });
    }
    if (path === "/api/v1/alarms") {
      if (u.searchParams.get("gatewayId")) {
        const gw = u.searchParams.get("gatewayId");
        return ok({ items: (server.active ?? []).filter((a) => (a as { target: { id: string } }).target.id === gw), nextCursor: null });
      }
      const cursor = u.searchParams.get("cursor") ?? "";
      if (server.pages) return ok(server.pages[cursor] ?? { items: [], nextCursor: null });
      return ok({ items: server.active ?? [], nextCursor: null });
    }
    if (path === "/api/v1/events") return ok({ items: [], nextCursor: u.searchParams.get("cursor") ? null : "c2" });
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
  return r;
}

const params = () => new URLSearchParams(window.location.search);
const gw = alarm("g", { kind: "gateway_silence", ruleKey: "gateway_silence", severity: "critical", target: { type: "gateway", id: "gw1", name: "Gateway C" } });

describe("grouping by cause (C1, I7)", () => {
  test("a silent gateway gathers the alarms of the devices behind it, shown once", async () => {
    await open("/p/eastgate/events", { active: [gw, alarm("c"), alarm("a")], gatewayDevices: { gw1: ["dev-c"] } });
    const group = await screen.findByRole("group", { name: "Gateway C is silent" });
    expect(await within(group).findByText("Device c")).toBeInTheDocument();
    expect(screen.getAllByText("Device c")).toHaveLength(1);
    expect(screen.getByText("Device a")).toBeInTheDocument();
  });

  test("a child alarm's checkbox reaches the selection bar", async () => {
    await open("/p/eastgate/events", { active: [gw, alarm("c")], gatewayDevices: { gw1: ["dev-c"] } });
    const group = await screen.findByRole("group", { name: "Gateway C is silent" });
    await userEvent.click(await within(group).findByRole("checkbox", { name: "Select the alarm on Device c" }));
    expect(screen.getByRole("region", { name: "Selection" })).toHaveTextContent("1 selected");
  });
});

describe("reads (I2, I4, I8, I11)", () => {
  test("a failed device list does not stop the alarms being read", async () => {
    const r = await open("/p/eastgate/events", { statusFails: true, active: [alarm("a")] });
    expect(await screen.findByText("Device a")).toBeInTheDocument();
    expect(r.requests.some((q) => q.startsWith("/api/v1/alarms?"))).toBe(true);
  });

  test("a site from the sites page narrows the alarms to its zone", async () => {
    const r = await open("/p/eastgate/events?site=z9", { active: [] });
    await waitFor(() => expect(r.requests.some((q) => q.startsWith("/api/v1/alarms?") && q.includes("zoneId=z9"))).toBe(true));
  });

  test("a date range ends at the next local midnight, even on a clock-change day", async () => {
    const r = await open("/p/eastgate/events?from=2026-10-25&to=2026-10-25", { active: [] });
    await waitFor(() => expect(r.requests.some((q) => q.startsWith("/api/v1/alarms?"))).toBe(true));
    const q = new URLSearchParams(r.requests.find((x) => x.startsWith("/api/v1/alarms?"))!.split("?")[1]);
    expect([q.get("from"), q.get("to")]).toEqual(["2026-10-24T23:00:00.000Z", "2026-10-26T00:00:00.000Z"]);
  });

  test("older alarms page by cursor, and the device filter is a chip that can be removed", async () => {
    await open("/p/eastgate/events?device=dev-a", {
      pages: { "": { items: [alarm("a")], nextCursor: "n2" }, n2: { items: [alarm("a2", { target: { type: "device", id: "dev-a", name: "Device a (older)" } })], nextCursor: null } },
    });
    await screen.findByText("Device a");
    await userEvent.click(screen.getByRole("button", { name: "Older" }));
    expect(await screen.findByText("Device a (older)")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Device: Device a/ }));
    expect(params().get("device")).toBeNull();
  });

  test("the whole page can be selected at once", async () => {
    await open("/p/eastgate/events", { active: [alarm("a"), alarm("b")] });
    await screen.findByText("Device a");
    await userEvent.click(screen.getByRole("checkbox", { name: "Select every alarm on this page" }));
    expect(screen.getByRole("region", { name: "Selection" })).toHaveTextContent("2 selected");
  });
});

describe("acting (I6, I12)", () => {
  test("an alarm someone else acknowledged meanwhile is not counted as yours", async () => {
    await open("/p/eastgate/events", { active: [alarm("a"), alarm("b")], ackAnswer: (id) => ({ status: "acknowledged", acknowledgedBy: id === "b" ? "someone-else" : "u1" }) });
    await screen.findByText("Device a");
    await userEvent.click(screen.getByRole("checkbox", { name: "Select every alarm on this page" }));
    await userEvent.click(screen.getByRole("button", { name: "Acknowledge 2" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Acknowledge 2" }));
    expect(await screen.findByText("1 acknowledged. Already dealt with: Device b.")).toBeInTheDocument();
  });

  test("a shelve time is read in the project's zone", () => {
    expect(zonedTime("2026-11-30T10:00", "Europe/London")!.toISOString()).toBe("2026-11-30T10:00:00.000Z");
    expect(zonedTime("2026-07-01T10:00", "Europe/London")!.toISOString()).toBe("2026-07-01T09:00:00.000Z");
    expect(zonedTime("not a time", "Europe/London")).toBeNull();
  });
});

describe("activity (I5)", () => {
  test("a change of filter starts again from the newest", async () => {
    const r = await open("/p/eastgate/events?view=activity&device=dev-a", { active: [] });
    await userEvent.click(await screen.findByRole("button", { name: "Older" }));
    await waitFor(() => expect(r.requests.some((q) => q.includes("cursor=c2"))).toBe(true));
    await userEvent.click(screen.getByRole("button", { name: /Device:/ }));
    await waitFor(() => expect(r.requests.at(-1)).not.toContain("cursor="));
    expect(r.requests.filter((q) => q.startsWith("/api/v1/events?") && !q.includes("deviceId") && q.includes("cursor="))).toEqual([]);
  });
});

describe("the overview (I1, I10, I13)", () => {
  const T = new Map([
    ["t-m", { id: "t-m", name: "Compressor meter", kind: "Energy meter", service: "Energy", lead: ["power"], channels: [{ key: "power", dataType: "number" as const, unit: "W", label: "Power", additive: true, quantity: "power" as const }], reportingIntervalSeconds: 60, staleAfterSeconds: null }],
    ["t-z", { id: "t-z", name: "Zone meter", kind: "Zone meter", service: "Energy", lead: ["power"], channels: [{ key: "power", dataType: "number" as const, unit: "W", label: "Power", additive: true, quantity: "power" as const }], reportingIntervalSeconds: 60, staleAfterSeconds: null }],
  ]);
  const row = (id: string, zone: string, typeId: string) => ({ id, name: id, externalId: id, zone: { id: zone, name: zone }, typeId, typeName: typeId, kind: null, service: null, inService: true, liveness: "reporting" as const, livenessReason: null, lastReportAt: null, plan: null, flags: [], expected: null, measured: null });
  const now = new Date();
  const latest = (pairs: [string, number][]) => new Map(pairs.map(([id, v]) => [id, new Map([["power", { key: "power", ts: now.toISOString(), value: v }]])]));

  test("a zone meter replaces only its own zone's meters", () => {
    const rows = [row("zm", "f1", "t-z"), row("m1", "f1", "t-m"), row("m2", "c1", "t-m"), row("m3", "c2", "t-m")];
    const [f] = combineSite(rows, T, latest([["zm", 3200], ["m1", 3000], ["m2", 2000], ["m3", 1500]]), { now, zone: "Europe/London" });
    expect(f!.text).toBe("6,700");
  });

  test("a silent gateway is not hidden behind 'No open alarms'", async () => {
    await open("/p/eastgate/overview", { statusAlarms: [{ id: "g", ruleKey: "gateway_silence", severity: "critical", state: "open", raisedAt: now.toISOString(), openForSeconds: 60, device: null, zone: null, lastValue: null }] });
    expect(await screen.findByText(/1 open alarm on a gateway · worst critical/)).toBeInTheDocument();
  });
});

describe("marks (minor)", () => {
  test("a kind's words are whole words", () => {
    expect(markOf("Thermometer")).toBeNull();
    expect(markOf("Energy meter")).toBe("meter");
  });
});
