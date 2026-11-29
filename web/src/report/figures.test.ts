// The monthly report's figures (phase 7), each rule from both sides.
import { bandOf, hoursInsideBand, medianTimeToRestore, monthChange } from "./figures";

describe("the temperature band", () => {
  test("comes from the room sensor's rules: inside is between the limits", () => {
    expect(bandOf([{ key: "temp_high", condition: "air.temperature > 8" }, { key: "temp_low", condition: "air.temperature < 0" }, { key: "door", condition: "door.open == true" }])).toEqual({ low: 0, high: 8 });
  });

  test("no rules on the channel: no band", () => {
    expect(bandOf([{ key: "door", condition: "door.open == true" }])).toBeNull();
  });
});

describe("hours inside the band", () => {
  const hours = (values: number[]) => new Map(values.map((v, i) => [`2026-11-01T${String(i).padStart(2, "0")}:00:00Z`, v]));

  test("the share of probe-hours whose average lay inside the band", () => {
    const r = hoursInsideBand(new Map([["p1", hours([3, 4, 9, -1])], ["p2", hours([5, 5])]]), { low: 0, high: 8 }, new Set());
    expect(r).toEqual({ inside: 4, hours: 6, share: 4 / 6, leftOut: 0 });
  });

  test("a flagged probe is left out and counted as such", () => {
    const r = hoursInsideBand(new Map([["p1", hours([3])], ["p2", hours([-200, -200])]]), { low: 0, high: 8 }, new Set(["p2"]));
    expect(r).toEqual({ inside: 1, hours: 1, share: 1, leftOut: 1 });
  });

  test("no hours at all: no share rather than zero", () => {
    expect(hoursInsideBand(new Map(), { low: 0, high: 8 }, new Set()).share).toBeNull();
  });
});

describe("median time to restore", () => {
  const at = (h: number) => new Date(Date.UTC(2026, 10, 1, h)).toISOString();
  test("the median duration of cleared alarms, ignoring those under an hour", () => {
    const alarms = [
      { raisedAt: at(0), clearedAt: at(2) },
      { raisedAt: at(0), clearedAt: at(5) },
      { raisedAt: at(0), clearedAt: new Date(Date.UTC(2026, 10, 1, 0, 30)).toISOString() },
      { raisedAt: at(0), clearedAt: at(3) },
      { raisedAt: at(0), clearedAt: null },
    ];
    expect(medianTimeToRestore(alarms)).toBe(3 * 3_600_000);
  });

  test("an even count takes the middle two's mean; none at all is no figure", () => {
    expect(medianTimeToRestore([{ raisedAt: at(0), clearedAt: at(2) }, { raisedAt: at(0), clearedAt: at(4) }])).toBe(3 * 3_600_000);
    expect(medianTimeToRestore([])).toBeNull();
  });
});

describe("against last month", () => {
  test("a change in percent, and nothing when last month has no figure", () => {
    expect(monthChange(110, 100)).toBeCloseTo(0.1);
    expect(monthChange(110, 0)).toBeNull();
    expect(monthChange(110, null)).toBeNull();
  });
});
