// The energy page (§6) against a fake sentrel.
import { QueryClient } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import { AppRoutes, Providers } from "../App";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";
import { energyCsv } from "./EnergyPage";

const METER = { id: "t-meter", name: "Compressor meter", kind: "Energy meter", service: "Energy", lead: ["energy.total"], channels: [{ key: "energy.total", dataType: "number", unit: "kWh", label: "Energy", quantity: "energy", runningTotal: true, additive: true }], reportingIntervalSeconds: 60, staleAfterSeconds: null };
const ZONE = { ...METER, id: "t-zone", name: "Zone meter", kind: "Zone meter" };

function dev(id: string, zone: [string, string], typeId: string, flags: unknown[] = []) {
  return { id, name: `Meter ${id}`, externalId: `e-${id}`, zone: { id: zone[0], name: zone[1] }, type: typeId, typeId, inService: true, lastReportAt: null, secondsSinceLastReport: null, liveness: "reporting", livenessReason: null, plan: null, flags, intervalSeconds: 60, thresholdSeconds: 180, thresholdFrom: "interval", consecutivePullFailures: null };
}

function rig() {
  const requests: string[] = [];
  const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
  const fetchImpl = (async (url: string | URL | Request) => {
    const u = new URL(String(url), "http://x");
    const path = u.pathname;
    requests.push(path + u.search);
    if (path === "/api/v1/auth/me") return ok({ kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" }, scopes: ["alarms:read", "hierarchy:read", "telemetry:read"], platformAdmin: false, role: "admin", tenants: [{ id: "t1", slug: "northwind", name: "Northwind", role: "admin" }] });
    if (path === "/api/v1/sites") return ok({ items: [{ id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: false, plan: null }], nextCursor: null });
    if (path === "/api/v1/sites/s1/status") {
      return ok({ serverNow: new Date().toISOString(), site: { id: "s1", name: "Eastgate", timezone: "Europe/London" }, alarms: [], truncated: false, devices: [
        dev("a", ["z1", "Freezer 1"], "t-meter"), dev("zm", ["z1", "Freezer 1"], "t-zone"),
        dev("c", ["z2", "Chiller 1"], "t-meter", [{ channelKey: "energy.total", state: "faulty", note: "runs backwards", setBy: { id: "u1", kind: "user" }, setAt: new Date().toISOString() }]),
        dev("d", ["z2", "Chiller 1"], "t-meter"),
      ] });
    }
    if (path === "/api/v1/device-types") return ok({ items: [METER, ZONE], nextCursor: null });
    if (path === "/api/v1/sites/s1/telemetry/aggregate") {
      const p = (deviceId: string, day: string, value: number) => ({ deviceId, points: [{ start: `${day}T00:00:00Z`, value, count: 24 }] });
      return ok({ bucket: "day", fn: "growth", timezone: "Europe/London", series: [p("a", "2026-11-02", 10), p("zm", "2026-11-02", 12), p("c", "2026-11-02", 500), p("d", "2026-11-02", 4)] });
    }
    return ok({ items: [], nextCursor: null });
  }) as typeof fetch;
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = new SessionStore({ fetchImpl, storage: memoryStorage({ "frostline.token": "tok" }), queries });
  return { store, queries, requests };
}

describe("the energy page", () => {
  test("a month's metered energy by site, counted once, flagged meters named", async () => {
    const r = rig();
    window.history.replaceState({}, "", "/p/eastgate/energy?month=2026-11");
    await act(() => r.store.restore());
    render(<Providers store={r.store} queries={r.queries}><AppRoutes /></Providers>);
    const table = await screen.findByRole("table", { name: "Energy by site" });
    expect(within(table).getByRole("row", { name: /Freezer 1/ })).toHaveTextContent("12");
    expect(within(table).getByRole("row", { name: /Chiller 1/ })).toHaveTextContent("4");
    expect(screen.getByText(/Meter c: flagged faulty: runs backwards/)).toBeInTheDocument();
    expect(r.requests.some((q) => q.startsWith("/api/v1/sites/s1/telemetry/aggregate") && q.includes("fn=growth") && q.includes("bucket=day") && q.includes("channel=energy.total"))).toBe(true);
  });
});

describe("the CSV", () => {
  test("one row per meter per day, blank for no reading, with the reasons", () => {
    const csv = energyCsv(
      [
        { id: "a", name: "Meter a", zoneId: "z1", zoneName: "Freezer 1", kind: "compressor", flagged: null },
        { id: "c", name: "Meter, c", zoneId: "z1", zoneName: "Freezer 1", kind: "compressor", flagged: { state: "faulty", note: "x" } },
      ],
      new Map([["a", new Map([["2026-11-01", 3.5]])]]),
      ["2026-11-01", "2026-11-02"],
    );
    expect(csv.split("\r\n")).toEqual([
      "site,meter,day,kwh,note",
      "Freezer 1,Meter a,2026-11-01,3.5,",
      "Freezer 1,Meter a,2026-11-02,,no reading",
      'Freezer 1,"Meter, c",2026-11-01,,flagged faulty: x',
      'Freezer 1,"Meter, c",2026-11-02,,flagged faulty: x',
      "",
    ]);
  });
});
