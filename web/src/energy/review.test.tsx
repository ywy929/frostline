// Findings from the phase 7 review, each pinned before its fix.
import { QueryClient } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppRoutes, Providers } from "../App";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";
import { countEnergy, type Meter } from "./count";
import { energyCsv } from "./EnergyPage";
import { readWindows } from "./useEnergy";

// ---- C1: read windows ---------------------------------------------------------------------

describe("read windows (C1)", () => {
  test("never longer than 92 days of hours, contiguous, even across the clock change", () => {
    const w = readWindows("2025-07-01", "2026-07-01", "Europe/London");
    for (const x of w) expect(x.to.getTime() - x.from.getTime()).toBeLessThanOrEqual(92 * 24 * 3_600_000);
    for (let i = 1; i < w.length; i++) expect(w[i]!.from.getTime()).toBe(w[i - 1]!.to.getTime());
    expect(w[0]!.from.toISOString()).toBe("2025-06-30T23:00:00.000Z");
    expect(w.at(-1)!.to.toISOString()).toBe("2026-06-30T23:00:00.000Z");
  });

  test("a window ending on a 25-hour day ends at the next local midnight, not 24 hours on", () => {
    const [only] = readWindows("2026-10-25", "2026-10-26", "Europe/London");
    expect([only!.from.toISOString(), only!.to.toISOString()]).toEqual(["2026-10-24T23:00:00.000Z", "2026-10-26T00:00:00.000Z"]);
  });
});

// ---- I1: a zone meter's gap is counted once -----------------------------------------------

const m = (id: string, kind: Meter["kind"]): Meter => ({ id, name: `Meter ${id}`, zoneId: "z1", zoneName: "Freezer 1", kind, flagged: null });
const days = ["d1", "d2", "d3", "d4", "d5", "d6", "d7"];

describe("a zone meter's gap (I1)", () => {
  test("its next figure carries the gap: the meters do not stand in for those days", () => {
    const growth = new Map([
      ["zm", new Map([["d1", 24], ["d2", 24], ["d6", 96], ["d7", 24]])],
      ["c", new Map(days.map((d) => [d, 14.4]))],
    ]);
    const r = countEnergy([m("zm", "zone"), m("c", "compressor")], growth, days, { today: null });
    expect(r.zones[0]!.days.slice(2, 5).map((d) => [d.kwh, d.source])).toEqual([[null, "counted later"], [null, "counted later"], [null, "counted later"]]);
    expect(r.zones[0]!.total).toBe(24 + 24 + 96 + 24);
    expect(r.zones[0]!.missingDays).toBe(0);
  });

  test("after the zone meter's last figure, the meters stand in", () => {
    const growth = new Map([
      ["zm", new Map([["d1", 24]])],
      ["c", new Map(days.map((d) => [d, 14.4]))],
    ]);
    const r = countEnergy([m("zm", "zone"), m("c", "compressor")], growth, days, { today: null });
    expect(r.zones[0]!.days[1]).toMatchObject({ kwh: 14.4, source: "meters" });
  });
});

// ---- I4: the CSV marks what the page leaves out -------------------------------------------

describe("the CSV (I4)", () => {
  test("a meter a zone meter replaced is marked, and today is marked so far", () => {
    const csv = energyCsv(
      [m("zm", "zone"), m("c", "compressor")],
      new Map([["zm", new Map([["d1", 24], ["d2", 3]])], ["c", new Map([["d1", 14], ["d2", 2]])]]),
      ["d1", "d2"],
      "d2",
    );
    const lines = csv.split("\r\n");
    expect(lines).toContain("Freezer 1,Meter c,d1,14,replaced by the room's meter");
    expect(lines).toContain("Freezer 1,Meter zm,d2,3,today so far");
  });

  test("a cell that would read as a formula is defused", () => {
    const csv = energyCsv([{ ...m("x", "compressor"), name: "=SUM(A1)" }], new Map(), ["d1"]);
    expect(csv).toContain("'=SUM(A1)");
  });
});

// ---- the pages -----------------------------------------------------------------------------

const METER = { id: "t-meter", name: "Compressor meter", kind: "Energy meter", service: "Energy", lead: ["energy.total"], channels: [{ key: "energy.total", dataType: "number", unit: "kWh", label: "Energy", runningTotal: true, additive: true }], reportingIntervalSeconds: 60, staleAfterSeconds: null };
const PROBE = { id: "t-probe", name: "Room sensor", kind: "Room probe", service: "Refrigeration", lead: ["air.temperature"], channels: [{ key: "air.temperature", dataType: "number", label: "Air" }], alarmRules: [{ key: "temp_high", condition: "air.temperature > 8", severity: "major" }, { key: "temp_low", condition: "air.temperature < 0", severity: "minor" }], reportingIntervalSeconds: 30, staleAfterSeconds: null };

interface Knobs {
  typesFail?: number;
  alarmsFail?: number;
  /** Pages of cleared alarms; the last holds a two-hour temperature alarm. */
  alarmPages?: number;
}

function rig(k: Knobs = {}) {
  const requests: string[] = [];
  const writes: { path: string; body: unknown }[] = [];
  let stale = 0;
  const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url), "http://x");
    const path = u.pathname;
    requests.push(path + u.search);
    if (init?.method === "PATCH") {
      writes.push({ path, body: JSON.parse(String(init.body)) });
      if (path.includes("device-types")) stale = 600;
      return ok({});
    }
    if (path === "/api/v1/auth/me") return ok({ kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" }, scopes: ["alarms:read", "hierarchy:read", "telemetry:read", "hierarchy:write", "schedules:write"], platformAdmin: false, role: "admin", tenants: [{ id: "t1", slug: "northwind", name: "Northwind", role: "admin" }] });
    if (path === "/api/v1/sites") return ok({ items: [{ id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: false, plan: null }], nextCursor: null });
    if (path === "/api/v1/sites/s1/status") {
      const dev = (id: string, typeId: string) => ({ id, name: id, externalId: id, zone: { id: "z1", name: "Freezer 1" }, type: typeId, typeId, inService: true, lastReportAt: null, secondsSinceLastReport: null, liveness: "reporting", livenessReason: null, plan: null, flags: [], intervalSeconds: 60, thresholdSeconds: 180, thresholdFrom: "interval", consecutivePullFailures: null });
      return ok({ serverNow: new Date().toISOString(), site: { id: "s1", name: "Eastgate", timezone: "Europe/London" }, alarms: [], truncated: false, devices: [dev("m1", "t-meter"), dev("p1", "t-probe")] });
    }
    if (path === "/api/v1/device-types") {
      if (k.typesFail) return new Response(JSON.stringify({ error: { code: "forbidden", message: "no" } }), { status: k.typesFail });
      return ok({ items: [METER, { ...PROBE, staleAfterSeconds: stale || null }], nextCursor: null });
    }
    if (path === "/api/v1/sites/s1/telemetry/aggregate") {
      const from = new Date(u.searchParams.get("from")!);
      const to = new Date(u.searchParams.get("to")!);
      if (to.getTime() - from.getTime() > 92 * 24 * 3_600_000) return new Response(JSON.stringify({ error: { code: "validation_error", message: "Request validation failed" } }), { status: 422 });
      if (u.searchParams.get("channel") === "energy.total") {
        const points = [];
        for (let t = from.getTime(); t < to.getTime(); t += 86_400_000) points.push({ start: new Date(t).toISOString(), value: 10, count: 24 });
        return ok({ series: [{ deviceId: "m1", points }] });
      }
      return ok({ series: [{ deviceId: "p1", points: [{ start: from.toISOString(), value: 4, count: 60 }] }] });
    }
    if (path === "/api/v1/alarms") {
      if (k.alarmsFail) return new Response(JSON.stringify({ error: { code: "forbidden", message: "no" } }), { status: k.alarmsFail });
      const pages = k.alarmPages ?? 1;
      const page = Number(u.searchParams.get("cursor") ?? 0);
      const end = new Date(u.searchParams.get("to")!).getTime();
      const items = page === pages - 1 ? [{ raisedAt: new Date(end - 10 * 3_600_000).toISOString(), clearedAt: new Date(end - 8 * 3_600_000).toISOString(), ruleKey: "threshold:temp_high" }] : [];
      return ok({ items, nextCursor: page < pages - 1 ? String(page + 1) : null });
    }
    if (path === "/api/v1/sites/s1/zones") return ok({ items: [{ id: "z1", name: "Freezer 1", plan: null }], nextCursor: null });
    if (path === "/api/v1/zone-schedules") return ok({ items: [{ id: "sch1", zoneId: "z1", profileId: "p1", enabled: true, lastBoundaryAt: null }], nextCursor: null });
    if (path === "/api/v1/control-profiles") return ok({ items: [{ id: "p1", name: "Freezer defrost", deviceTypeId: "t-meter", steps: [{ at: "06:00", command: "start_defrost", params: {} }] }, { id: "p2", name: "Night setback", deviceTypeId: "t-meter", steps: [{ at: "00:01", command: "set_setpoint", params: { value: -18 } }] }], nextCursor: null });
    if (path.endsWith("/cadence")) return ok({ days: 7, devices: 1, medianGapSeconds: 30, p95GapSeconds: 45, current: { reporting: 1, overdue: 0, neverReported: 0 }, proposed: null });
    return ok({ items: [], nextCursor: null });
  }) as typeof fetch;
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = new SessionStore({ fetchImpl, storage: memoryStorage({ "frostline.token": "tok" }), queries });
  return { store, queries, requests, writes };
}

async function open(url: string, k?: Knobs) {
  const r = rig(k);
  window.history.replaceState({}, "", url);
  await act(() => r.store.restore());
  render(<Providers store={r.store} queries={r.queries}><AppRoutes /></Providers>);
  return r;
}

describe("the report and energy pages (C1, I3, I5, I7)", () => {
  test("a June report loads its trend within sentrel's 92-day limit", async () => {
    await open("/p/eastgate/report?month=2026-06");
    expect(await screen.findByRole("img", { name: /12 months of metered energy/ })).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Report" })).getByText("300 kWh")).toBeInTheDocument();
  });

  test("a tile whose read failed says so and offers a retry, never 'none'", async () => {
    await open("/p/eastgate/report?month=2026-10", { alarmsFail: 403 });
    const tiles = await screen.findByRole("group", { name: "Report" });
    expect(await within(tiles).findByText("Could not be read")).toBeInTheDocument();
    expect(within(tiles).queryByText("None restored")).toBeNull();
    expect(within(tiles).getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  test("time to restore asks for the temperature rules and reads every page", async () => {
    const r = await open("/p/eastgate/report?month=2026-10", { alarmPages: 25 });
    const tiles = await screen.findByRole("group", { name: "Report" });
    expect(await within(tiles).findByText("2 h")).toBeInTheDocument();
    const asked = r.requests.find((q) => q.startsWith("/api/v1/alarms?"))!;
    expect(new URLSearchParams(asked.split("?")[1]).getAll("ruleKey")).toEqual(["threshold:temp_high", "threshold:temp_low"]);
  });

  test("a running month is projected, and compared by its projection", async () => {
    const running = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit" }).format(new Date());
    await open(`/p/eastgate/report?month=${running}`);
    const tiles = await screen.findByRole("group", { name: "Report" });
    expect(await within(tiles).findByText(/projected/)).toBeInTheDocument();
  });

  test("the energy page never says there are no meters when it could not read them", async () => {
    await open("/p/eastgate/energy?month=2026-10", { typesFail: 403 });
    expect(await screen.findByText("The device models could not be read, so the meters are unknown.")).toBeInTheDocument();
    expect(screen.queryByText("This project has no energy meters.")).toBeNull();
  });
});

describe("scheduling and models (I6, I8)", () => {
  test("re-pointing a schedule asks first, naming the step sentrel will run", async () => {
    const r = await open("/p/eastgate/scheduling");
    const table = await screen.findByRole("table", { name: "Schedules" });
    await userEvent.selectOptions(within(table).getByRole("combobox", { name: "Profile for Freezer 1" }), "p2");
    const ask = screen.getByRole("dialog");
    expect(ask).toHaveTextContent(/sentrel will run its latest step, 00:01 Set the setpoint to -18, within a minute/);
    await userEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(r.writes).toEqual([]);
  });

  test("a saved threshold shows at once", async () => {
    await open("/models");
    const row = await screen.findByRole("region", { name: "Room sensor" });
    await userEvent.click(within(row).getByRole("button", { name: "Change thresholds" }));
    await userEvent.type(within(row).getByRole("spinbutton", { name: "Overdue after (seconds)" }), "600");
    await userEvent.click(within(row).getByRole("button", { name: "Save" }));
    expect(await within(screen.getByRole("region", { name: "Room sensor" })).findByText(/overdue after 10 min/)).toBeInTheDocument();
  });
});
