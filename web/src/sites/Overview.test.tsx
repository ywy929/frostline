// The overview (§3.21): one block per service, largest first, devices with no service last.
import { QueryClient } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import { AppRoutes, Providers } from "../App";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";

const TYPES = [
  { id: "t-probe", name: "Room sensor", kind: "Room probe", service: "Refrigeration", lead: ["air.temperature"], channels: [{ key: "air.temperature", dataType: "number", unit: "°C", label: "Air" }], reportingIntervalSeconds: 60, staleAfterSeconds: null },
  { id: "t-door", name: "Door sensor", kind: "Door sensor", service: "Refrigeration", lead: ["door.open"], channels: [{ key: "door.open", dataType: "boolean", kind: "state", stateWords: ["shut", "open"], label: "Door" }], reportingIntervalSeconds: 60, staleAfterSeconds: null },
  { id: "t-meter", name: "Compressor meter", kind: "Energy meter", service: "Energy", lead: ["power"], channels: [{ key: "power", dataType: "number", unit: "W", label: "Power", quantity: "power", additive: true }], reportingIntervalSeconds: 60, staleAfterSeconds: null },
  { id: "t-odd", name: "Odd thing", kind: null, service: null, lead: [], channels: [], reportingIntervalSeconds: 60, staleAfterSeconds: null },
];

function dev(id: string, zone: string, typeId: string, over: Record<string, unknown> = {}) {
  return {
    id, name: `Device ${id}`, externalId: `e-${id}`, zone: { id: zone, name: zone === "z1" ? "Freezer 1" : "Dock 1" }, type: typeId, typeId, inService: true,
    lastReportAt: new Date().toISOString(), secondsSinceLastReport: 5, liveness: "reporting", livenessReason: null, plan: null, flags: [],
    intervalSeconds: 60, thresholdSeconds: 180, thresholdFrom: "interval", consecutivePullFailures: null, ...over,
  };
}

function rig({ alarmsFail = false } = {}) {
  const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
  const fetchImpl = (async (url: string | URL | Request) => {
    const u = new URL(String(url), "http://x");
    const path = u.pathname;
    if (path === "/api/v1/auth/me") return ok({ kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" }, scopes: ["alarms:read", "hierarchy:read", "telemetry:read"], platformAdmin: false, role: "admin", tenants: [{ id: "t1", slug: "northwind", name: "Northwind", role: "admin" }] });
    if (path === "/api/v1/sites") return ok({ items: [{ id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: false, plan: null }], nextCursor: null });
    if (path === "/api/v1/sites/s1/status") {
      if (alarmsFail) return new Response("", { status: 503 });
      return ok({
        serverNow: new Date().toISOString(), site: { id: "s1", name: "Eastgate", timezone: "Europe/London" }, truncated: false,
        devices: [dev("p1", "z1", "t-probe"), dev("p2", "z1", "t-probe", { liveness: "silent" }), dev("d1", "z2", "t-door"), dev("m1", "z1", "t-meter"), dev("x1", "z2", "t-odd")],
        alarms: [{ id: "al", ruleKey: "temp_high", severity: "major", state: "open", raisedAt: new Date().toISOString(), openForSeconds: 60, device: { id: "p1", name: "Device p1" }, zone: { id: "z1", name: "Freezer 1" }, lastValue: null }],
      });
    }
    if (path === "/api/v1/device-types") return ok({ items: TYPES, nextCursor: null });
    if (path === "/api/v1/telemetry/latest") return ok({ items: u.searchParams.getAll("deviceId").map((id) => ({ deviceId: id, readings: id === "m1" ? [{ key: "power", ts: new Date().toISOString(), value: 2400 }] : [] })), missing: [] });
    return ok({ items: [], nextCursor: null });
  }) as typeof fetch;
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = new SessionStore({ fetchImpl, storage: memoryStorage({ "frostline.token": "tok" }), queries });
  return { store, queries };
}

async function open(opts?: Parameters<typeof rig>[0]) {
  const r = rig(opts);
  window.history.replaceState({}, "", "/p/eastgate/overview");
  await act(() => r.store.restore());
  render(<Providers store={r.store} queries={r.queries}><AppRoutes /></Providers>);
  return r;
}

describe("the overview", () => {
  test("one block per service, largest first, devices with no service last", async () => {
    await open();
    const blocks = await screen.findAllByRole("region", { name: /service$/ });
    expect(blocks.map((b) => b.getAttribute("aria-label"))).toEqual(["Refrigeration service", "Energy service", "No service"]);
  });

  test("a block counts sites, kinds (each a link), reporting and alarms", async () => {
    await open();
    const block = await screen.findByRole("region", { name: "Refrigeration service" });
    expect(block).toHaveTextContent("2 sites");
    expect(within(block).getByRole("link", { name: /Room probe 2/ })).toHaveAttribute("href", "/p/eastgate/devices?service=Refrigeration&kind=Room+probe");
    expect(block).toHaveTextContent("2 of 3 reporting");
    expect(within(block).getByRole("link", { name: "1 open alarm · worst major" })).toBeInTheDocument();
  });

  test("a combined figure for the service", async () => {
    await open();
    const block = await screen.findByRole("region", { name: "Energy service" });
    expect(await within(block).findByText("2,400")).toBeInTheDocument();
  });

  test("with the read failing it makes no claim about alarms", async () => {
    await open({ alarmsFail: true });
    expect(await screen.findByText("The overview could not be loaded.")).toBeInTheDocument();
    expect(screen.queryByText(/No open alarms/)).toBeNull();
  });
});
