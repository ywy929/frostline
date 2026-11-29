// Energy counting (§6), each rule from both sides.
import { countEnergy, type Meter } from "./count";

const m = (id: string, zone: string, kind: Meter["kind"], flagged: Meter["flagged"] = null): Meter => ({ id, name: `Meter ${id}`, zoneId: zone, zoneName: zone === "z1" ? "Freezer 1" : "Freezer 2", kind, flagged });
const DAYS = ["2026-11-01", "2026-11-02", "2026-11-03"];

function growth(rows: [string, string, number][]): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const [id, day, kwh] of rows) out.set(id, (out.get(id) ?? new Map()).set(day, kwh));
  return out;
}

describe("a zone's day", () => {
  const meters = [m("a", "z1", "compressor"), m("b", "z1", "compressor"), m("zm", "z1", "zone")];

  test("is its zone meter's figure where the meter has one, never added to its meters'", () => {
    const r = countEnergy(meters, growth([["a", DAYS[0]!, 10], ["b", DAYS[0]!, 5], ["zm", DAYS[0]!, 16]]), DAYS, { today: null });
    expect(r.zones[0]!.days[0]).toMatchObject({ kwh: 16, source: "zone meter" });
  });

  test("is its meters' sum where the zone meter has no figure", () => {
    const r = countEnergy(meters, growth([["a", DAYS[1]!, 10], ["b", DAYS[1]!, 5]]), DAYS, { today: null });
    expect(r.zones[0]!.days[1]).toMatchObject({ kwh: 15, source: "meters", missing: 0 });
  });

  test("says how many meters lack a figure, and a day with none is no reading, never zero", () => {
    const r = countEnergy(meters, growth([["a", DAYS[1]!, 10]]), DAYS, { today: null });
    expect(r.zones[0]!.days[1]).toMatchObject({ kwh: 10, missing: 1 });
    expect(r.zones[0]!.days[2]).toMatchObject({ kwh: null, source: "none" });
    expect(r.zones[0]!.total).toBe(10);
    expect(r.zones[0]!.missingDays).toBe(2);
  });
});

describe("flagged meters", () => {
  test("are left out and named with their reason", () => {
    const meters = [m("a", "z1", "compressor", { state: "faulty", note: "reads backwards" }), m("b", "z1", "compressor")];
    const r = countEnergy(meters, growth([["a", DAYS[0]!, 900], ["b", DAYS[0]!, 5]]), DAYS, { today: null });
    expect(r.zones[0]!.days[0]!.kwh).toBe(5);
    expect(r.leftOut).toEqual([{ name: "Meter a", reason: "flagged faulty: reads backwards" }]);
  });

  test("a flagged zone meter gives way to its meters", () => {
    const meters = [m("a", "z1", "compressor"), m("zm", "z1", "zone", { state: "uncalibrated", note: null })];
    const r = countEnergy(meters, growth([["a", DAYS[0]!, 7], ["zm", DAYS[0]!, 70]]), DAYS, { today: null });
    expect(r.zones[0]!.days[0]).toMatchObject({ kwh: 7, source: "meters" });
  });
});

describe("today", () => {
  test("is kept apart from the closed days and projected to the whole day", () => {
    const meters = [m("a", "z1", "compressor")];
    const r = countEnergy(meters, growth([["a", DAYS[0]!, 24], ["a", DAYS[2]!, 6]]), DAYS, { today: DAYS[2]!, elapsed: 0.25 });
    expect(r.zones[0]!.total).toBe(24);
    expect(r.today).toEqual({ soFar: 6, projected: 24 });
  });

  test("not yet begun: no projection rather than a guess", () => {
    const r = countEnergy([m("a", "z1", "compressor")], growth([["a", DAYS[2]!, 0.1]]), DAYS, { today: DAYS[2]!, elapsed: 0.01 });
    expect(r.today).toEqual({ soFar: 0.1, projected: null });
  });
});

describe("totals", () => {
  test("zones add up, each counted once", () => {
    const meters = [m("a", "z1", "compressor"), m("zm", "z1", "zone"), m("c", "z2", "compressor")];
    const r = countEnergy(meters, growth([["a", DAYS[0]!, 10], ["zm", DAYS[0]!, 12], ["c", DAYS[0]!, 3]]), DAYS, { today: null });
    expect(r.total).toBe(15);
    expect(r.zones.map((z) => z.name)).toEqual(["Freezer 1", "Freezer 2"]);
  });
});
