// The floor plan's pure parts (§3.18): markers at plan points, a deterministic fan-out for
// devices on one point, the legend as a status filter whose last chip stays on.
import type { DeviceRow } from "./derive";
import { FAN_RADIUS, markersOf, nextLegend, planNotes } from "./plan";

let n = 0;
function row(over: Partial<DeviceRow> = {}): DeviceRow {
  n += 1;
  return {
    id: `d${String(n).padStart(3, "0")}`,
    name: `Probe ${n}`,
    externalId: `p-${n}`,
    zone: { id: "z1", name: "Freezer 1" },
    typeId: "t",
    typeName: "Probe",
    kind: "probe",
    service: "freezing",
    inService: true,
    liveness: "reporting",
    livenessReason: null,
    lastReportAt: null,
    plan: { x: 10, y: 10 },
    flags: [],
    expected: null,
    measured: null,
    ...over,
  };
}

describe("markers", () => {
  test("a device with a point is drawn there, with its status", () => {
    const [m] = markersOf([row({ plan: { x: 4, y: 7 }, liveness: "silent" })]);
    expect(m).toMatchObject({ x: 4, y: 7, status: "overdue", faded: false });
  });

  test("devices without a point are not drawn", () => {
    expect(markersOf([row({ plan: null })])).toEqual([]);
  });

  test("devices on one point fan out on a ring, the same way every time", () => {
    const rows = [row({ id: "b", plan: { x: 20, y: 20 } }), row({ id: "a", plan: { x: 20, y: 20 } }), row({ id: "c", plan: { x: 20, y: 20 } })];
    const once = markersOf(rows);
    const again = markersOf([...rows].reverse());
    expect(once).toEqual(again);
    for (const m of once) expect(Math.hypot(m.x - 20, m.y - 20)).toBeCloseTo(FAN_RADIUS);
    expect(new Set(once.map((m) => `${m.x.toFixed(3)},${m.y.toFixed(3)}`)).size).toBe(3);
  });

  test("an out-of-service device is faded", () => {
    expect(markersOf([row({ inService: false })])[0]!.faded).toBe(true);
  });
});

describe("the legend", () => {
  const all = ["overdue", "unknown", "unmonitored", "reporting"] as const;

  test("a chip toggles its status", () => {
    expect(nextLegend([...all], "reporting")).toEqual(["overdue", "unknown", "unmonitored"]);
    expect(nextLegend(["overdue"], "reporting")).toEqual(["overdue", "reporting"]);
  });

  test("the last active chip cannot be switched off", () => {
    expect(nextLegend(["overdue"], "overdue")).toEqual(["overdue"]);
  });
});

describe("notes", () => {
  test("how many have no location, and whether out-of-service devices are on the plan", () => {
    const rows = [row({ plan: null }), row({ plan: null }), row({ inService: false }), row()];
    expect(planNotes(rows)).toEqual({ unlocated: 2, fadedShown: true });
    expect(planNotes([row()])).toEqual({ unlocated: 0, fadedShown: false });
  });
});
