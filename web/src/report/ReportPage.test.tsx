// The monthly report (phase 7): six tiles and a 12-month trend, against a fake sentrel.
import { QueryClient } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import { AppRoutes, Providers } from "../App";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";

const METER = { id: "t-meter", name: "Compressor meter", kind: "Energy meter", service: "Energy", lead: ["energy.total"], channels: [{ key: "energy.total", dataType: "number", unit: "kWh", label: "Energy", runningTotal: true, additive: true }], reportingIntervalSeconds: 60, staleAfterSeconds: null };
const PROBE = { id: "t-probe", name: "Room sensor", kind: "Room probe", service: "Refrigeration", lead: ["air.temperature"], channels: [{ key: "air.temperature", dataType: "number", unit: "°C", label: "Air" }], alarmRules: [{ key: "temp_high", condition: "air.temperature > 8", severity: "major" }, { key: "temp_low", condition: "air.temperature < 0", severity: "minor" }], reportingIntervalSeconds: 60, staleAfterSeconds: null };

function dev(id: string, typeId: string, over: Record<string, unknown> = {}) {
  return { id, name: id, externalId: id, zone: { id: "z1", name: "Freezer 1" }, type: typeId, typeId, inService: true, lastReportAt: null, secondsSinceLastReport: null, liveness: "reporting", livenessReason: null, plan: null, flags: [], intervalSeconds: 60, thresholdSeconds: 180, thresholdFrom: "interval", consecutivePullFailures: null, ...over };
}

function rig() {
  const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
  const fetchImpl = (async (url: string | URL | Request) => {
    const u = new URL(String(url), "http://x");
    const path = u.pathname;
    if (path === "/api/v1/auth/me") return ok({ kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" }, scopes: ["alarms:read", "hierarchy:read", "telemetry:read"], platformAdmin: false, role: "admin", tenants: [{ id: "t1", slug: "northwind", name: "Northwind", role: "admin" }] });
    if (path === "/api/v1/sites") return ok({ items: [{ id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: false, plan: null }], nextCursor: null });
    if (path === "/api/v1/sites/s1/status") {
      return ok({ serverNow: new Date().toISOString(), site: { id: "s1", name: "Eastgate", timezone: "Europe/London" }, truncated: false,
        devices: [dev("m1", "t-meter"), dev("p1", "t-probe"), dev("p2", "t-probe", { liveness: "silent" })],
        alarms: [{ id: "a1", ruleKey: "temp_high", severity: "major", state: "open", raisedAt: new Date().toISOString(), openForSeconds: 60, device: { id: "p1", name: "p1" }, zone: { id: "z1", name: "Freezer 1" }, lastValue: null }] });
    }
    if (path === "/api/v1/device-types") return ok({ items: [METER, PROBE], nextCursor: null });
    if (path === "/api/v1/sites/s1/telemetry/aggregate") {
      const channel = u.searchParams.get("channel");
      const from = new Date(u.searchParams.get("from")!);
      const to = new Date(u.searchParams.get("to")!);
      if (channel === "energy.total") {
        const points = [];
        for (let t = from.getTime(); t < to.getTime(); t += 86_400_000) points.push({ start: new Date(t).toISOString(), value: 10, count: 24 });
        return ok({ bucket: "day", fn: "growth", timezone: "Europe/London", series: [{ deviceId: "m1", points }] });
      }
      return ok({ bucket: "hour", fn: "avg", timezone: "Europe/London", series: [{ deviceId: "p1", points: [3, 4, 9, 5].map((v, i) => ({ start: new Date(from.getTime() + i * 3_600_000).toISOString(), value: v, count: 60 })) }] });
    }
    if (path === "/api/v1/alarms") {
      const at = (h: number) => new Date(Date.now() - 86_400_000 + h * 3_600_000).toISOString();
      return ok({ items: [
        { id: "c1", kind: "threshold", ruleKey: "temp_high", severity: "major", status: "cleared", raisedAt: at(0), clearedAt: at(2), target: { type: "device", id: "p1", name: "p1" } },
        { id: "c2", kind: "threshold", ruleKey: "temp_high", severity: "major", status: "cleared", raisedAt: at(0), clearedAt: at(4), target: { type: "device", id: "p1", name: "p1" } },
      ], nextCursor: null });
    }
    return ok({ items: [], nextCursor: null });
  }) as typeof fetch;
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = new SessionStore({ fetchImpl, storage: memoryStorage({ "frostline.token": "tok" }), queries });
  return { store, queries };
}

describe("the monthly report", () => {
  test("six tiles and a 12-month trend", async () => {
    const r = rig();
    window.history.replaceState({}, "", "/p/eastgate/report?month=2026-10");
    await act(() => r.store.restore());
    render(<Providers store={r.store} queries={r.queries}><AppRoutes /></Providers>);
    const tiles = await screen.findByRole("group", { name: "Report" });
    expect(await within(tiles).findByText("310 kWh")).toBeInTheDocument(); // 31 days at 10
    expect(within(tiles).getByText(/Hours inside the band/)).toBeInTheDocument();
    expect(await within(tiles).findByText("75%")).toBeInTheDocument(); // 3 of 4 hours between 0 and 8
    expect(await within(tiles).findByText("3 h")).toBeInTheDocument(); // median of 2 h and 4 h
    expect(within(tiles).getByText("2 of 3")).toBeInTheDocument(); // monitored devices reporting: p2 is silent
    expect(within(tiles).getByText("1", { selector: ".tile-value" })).toBeInTheDocument(); // open alarms
    const trend = await screen.findByRole("img", { name: /12 months of metered energy/ });
    expect(trend.querySelectorAll("rect.bar")).toHaveLength(12);
  });
});
