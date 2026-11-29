// A site's combined figures (§3.19, §3.20), each rule from both sides.
import type { DeviceType } from "../api/devices";
import type { DeviceRow } from "../devices/derive";
import type { Latest } from "../readings";
import { combineSite } from "./combine";

const NOW = new Date("2026-11-29T14:00:00Z");
const ts = (minutesAgo: number) => new Date(NOW.getTime() - minutesAgo * 60_000).toISOString();

const DOOR: DeviceType = { id: "t-door", name: "Door sensor", kind: "Door sensor", service: "Refrigeration", lead: ["door.open"], channels: [{ key: "door.open", dataType: "boolean", kind: "state", stateWords: ["shut", "open"], label: "Door" }], reportingIntervalSeconds: 60, staleAfterSeconds: null };
const METER: DeviceType = { id: "t-meter", name: "Compressor meter", kind: "Energy meter", service: "Energy", lead: ["power"], channels: [{ key: "power", dataType: "number", unit: "W", label: "Power", quantity: "power", additive: true }], reportingIntervalSeconds: 60, staleAfterSeconds: null };
const ZONE: DeviceType = { id: "t-zone", name: "Zone meter", kind: "Zone meter", service: "Energy", lead: ["power"], channels: [{ key: "power", dataType: "number", unit: "W", label: "Room power", quantity: "power", additive: true }], reportingIntervalSeconds: 60, staleAfterSeconds: null };
const PROBE: DeviceType = { id: "t-probe", name: "Room sensor", kind: "Room probe", service: "Refrigeration", lead: ["air.temperature"], channels: [{ key: "air.temperature", dataType: "number", unit: "°C", label: "Air" }], reportingIntervalSeconds: 60, staleAfterSeconds: null };
const DAILY: DeviceType = { id: "t-day", name: "Day meter", kind: "Energy meter", service: "Energy", lead: ["energy.day"], channels: [{ key: "energy.day", dataType: "number", unit: "kWh", label: "Energy today", period: "day", additive: true }], reportingIntervalSeconds: 60, staleAfterSeconds: null };
const TYPES = new Map([DOOR, METER, ZONE, PROBE, DAILY].map((t) => [t.id, t]));

let n = 0;
function row(typeId: string, over: Partial<DeviceRow> = {}): DeviceRow {
  n += 1;
  return { id: `d${n}`, name: `Device ${n}`, externalId: `e${n}`, zone: { id: "z1", name: "Freezer 1" }, typeId, typeName: typeId, kind: null, service: null, inService: true, liveness: "reporting", livenessReason: null, lastReportAt: null, plan: null, flags: [], expected: null, measured: null, ...over };
}

function latestOf(values: [DeviceRow, string, unknown, number?][]): Map<string, Map<string, Latest>> {
  const out = new Map<string, Map<string, Latest>>();
  for (const [d, key, value, ago] of values) {
    const m = out.get(d.id) ?? new Map<string, Latest>();
    m.set(key, { key, ts: ts(ago ?? 1), value: value as number });
    out.set(d.id, m);
  }
  return out;
}

const figure = (rows: DeviceRow[], latest: Map<string, Map<string, Latest>>, key: string) =>
  combineSite(rows, TYPES, latest, { now: NOW, zone: "Europe/London" }).find((f) => f.key === key);

describe("a state", () => {
  test("counts the reporting, unflagged devices in its second word", () => {
    const a = row("t-door"), b = row("t-door"), c = row("t-door"), silent = row("t-door", { liveness: "silent" });
    const flagged = row("t-door", { flags: [{ channelKey: "door.open", state: "faulty", note: null }] });
    const f = figure([a, b, c, silent, flagged], latestOf([[a, "door.open", true], [b, "door.open", false], [c, "door.open", false], [silent, "door.open", true], [flagged, "door.open", true]]), "door.open");
    expect(f).toMatchObject({ label: "Door", text: "1 of 3 open", note: "1 flagged sensor left out" });
  });
});

describe("an additive reading", () => {
  test("is summed, and says over how many", () => {
    const a = row("t-meter"), b = row("t-meter");
    expect(figure([a, b], latestOf([[a, "power", 2400], [b, "power", 150]]), "power")).toMatchObject({ text: "2,550", unit: "W", note: "summed over 2 devices" });
  });

  test("a device without a figure is named in the count", () => {
    const a = row("t-meter"), b = row("t-meter", { liveness: "silent" });
    expect(figure([a, b], latestOf([[a, "power", 2400], [b, "power", 150]]), "power")).toMatchObject({ text: "2,400", note: "summed over 1 of 2 devices" });
  });

  test("a zone meter's figure replaces its devices' sum, never added to it", () => {
    const a = row("t-meter"), b = row("t-meter"), zone = row("t-zone");
    expect(figure([a, b, zone], latestOf([[a, "power", 2400], [b, "power", 150], [zone, "power", 2600]]), "power")).toMatchObject({ text: "2,600", note: "from the room's meter" });
  });

  test("a silent zone meter gives way to the devices' sum", () => {
    const a = row("t-meter"), zone = row("t-zone", { liveness: "silent" });
    expect(figure([a, zone], latestOf([[a, "power", 2400], [zone, "power", 9999]]), "power")).toMatchObject({ text: "2,400", note: "summed over 1 device" });
  });
});

describe("a figure for a period", () => {
  test("sums the newest period only", () => {
    const a = row("t-day"), b = row("t-day");
    const latest = latestOf([[a, "energy.day", 40, 60 * 24 * 1], [b, "energy.day", 30, 60 * 2]]);
    latest.get(a.id)!.set("energy.day", { key: "energy.day", ts: "2026-11-28T00:00:00.000Z", value: 40 });
    latest.get(b.id)!.set("energy.day", { key: "energy.day", ts: "2026-11-29T00:00:00.000Z", value: 30 });
    expect(figure([a, b], latest, "energy.day")).toMatchObject({ text: "30", note: "summed over 1 of 2 devices" });
  });
});

describe("anything else", () => {
  test("shows only when exactly one device declares it", () => {
    const a = row("t-probe"), b = row("t-probe");
    expect(figure([a], latestOf([[a, "air.temperature", -18.2]]), "air.temperature")).toMatchObject({ text: "-18.2", unit: "°C" });
    expect(figure([a, b], latestOf([[a, "air.temperature", -18.2], [b, "air.temperature", -19]]), "air.temperature")).toBeUndefined();
  });
});

describe("the site's devices", () => {
  test("out-of-service devices take no part", () => {
    const a = row("t-meter"), out = row("t-meter", { inService: false });
    expect(figure([a, out], latestOf([[a, "power", 100], [out, "power", 900]]), "power")).toMatchObject({ text: "100", note: "summed over 1 device" });
  });

  test("at most three figures, in the order the devices lead with them", () => {
    const rows = [row("t-door"), row("t-meter"), row("t-day"), row("t-probe")];
    const latest = latestOf([[rows[0]!, "door.open", false], [rows[1]!, "power", 1], [rows[2]!, "energy.day", 1], [rows[3]!, "air.temperature", 1]]);
    expect(combineSite(rows, TYPES, latest, { now: NOW, zone: "Europe/London" }).map((f) => f.key)).toEqual(["door.open", "power", "energy.day"]);
  });
});
