// The pure parts of a device's detail (§3.14, §3.15): limits from the type's alarm rules, the
// chart's fitted y-axis, and the four range presets.
import { fitAxis, limitState, limitsOf, rangeOf } from "./charts";

const RULES = [
  { key: "temp_high", condition: "air.temperature > 8", severity: "major" },
  { key: "temp_crit", condition: "air.temperature >= 12", severity: "critical" },
  { key: "temp_low", condition: "air.temperature < 0", severity: "minor" },
  { key: "door", condition: "door.open == true", severity: "warning" },
  { key: "eq", condition: "air.temperature == 5", severity: "major" },
  { key: "bad", condition: "air.temperature >> 5", severity: "major" },
  { key: "other", condition: "humidity > 90" },
];

describe("limits", () => {
  test("the channel's thresholds, ignoring equality and malformed rules", () => {
    expect(limitsOf(RULES, "air.temperature")).toEqual([
      { value: 0, op: "<", severity: "minor" },
      { value: 8, op: ">", severity: "major" },
      { value: 12, op: ">=", severity: "critical" },
    ]);
  });

  test("a rule with no severity counts as the lowest", () => {
    expect(limitsOf(RULES, "humidity")).toEqual([{ value: 90, op: ">", severity: "warning" }]);
  });

  test("inside the limits: no breach, and a sentence that says so", () => {
    expect(limitState(4, limitsOf(RULES, "air.temperature"))).toEqual({ breached: null, sentence: "Within its limits" });
  });

  test("beyond several limits: the worst breached rule names it", () => {
    expect(limitState(13, limitsOf(RULES, "air.temperature"))).toEqual({ breached: "critical", sentence: "Beyond its critical limit (≥ 12)" });
    expect(limitState(9, limitsOf(RULES, "air.temperature"))).toEqual({ breached: "major", sentence: "Beyond its major limit (> 8)" });
    expect(limitState(-1, limitsOf(RULES, "air.temperature"))).toEqual({ breached: "minor", sentence: "Beyond its minor limit (< 0)" });
  });

  test("on the threshold of a strict rule is inside", () => {
    expect(limitState(8, limitsOf(RULES, "air.temperature")).breached).toBeNull();
  });
});

describe("the fitted y-axis", () => {
  test("centred on the midpoint, reaching three-quarters of the spread either side", () => {
    expect(fitAxis([-20, -16])).toEqual({ min: -21, max: -15 });
  });

  test("a flat series still gets half a unit either side", () => {
    expect(fitAxis([3, 3, 3])).toEqual({ min: 2.5, max: 3.5 });
  });

  test("a large flat value gets half a percent of itself", () => {
    expect(fitAxis([2000, 2000])).toEqual({ min: 1990, max: 2010 });
  });

  test("a never-negative series is shifted up rather than dipping below zero", () => {
    expect(fitAxis([0, 4], { neverNegative: true })).toEqual({ min: 0, max: 6 });
  });

  test("no values: no axis", () => {
    expect(fitAxis([])).toBeNull();
  });
});

describe("ranges", () => {
  const now = new Date("2026-11-29T14:07:30Z");

  test("thirty minutes of raw samples", () => {
    expect(rangeOf("30m", now)).toEqual({ from: "2026-11-29T13:37:30.000Z", to: "2026-11-29T14:07:30.000Z", bucket: null });
  });

  test("a day and a week of hourly averages; a month of daily ones", () => {
    expect(rangeOf("24h", now)).toMatchObject({ bucket: "hour", from: "2026-11-28T15:00:00.000Z", to: "2026-11-29T15:00:00.000Z" });
    expect(rangeOf("7d", now)).toMatchObject({ bucket: "hour", from: "2026-11-22T15:00:00.000Z" });
    expect(rangeOf("30d", now)).toMatchObject({ bucket: "day" });
  });

  test("an unknown preset is the day", () => {
    expect(rangeOf("nonsense", now).bucket).toBe("hour");
  });
});
