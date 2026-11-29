// What a status's reason says (§3.5): never a claim the device's own readings contradict.
import { reasonText } from "./Status";

describe("a status's reason", () => {
  test("a device whose model sets no interval but which reports is not said to report nothing", () => {
    expect(reasonText({ livenessReason: "no_expected_interval", lastReportAt: "2026-11-29T08:00:00Z" })).toBe("Not graded: its model sets no reporting interval");
  });

  test("one that has never reported, with no interval, reports nothing by design", () => {
    expect(reasonText({ livenessReason: "no_expected_interval", lastReportAt: null })).toBe("Reports nothing by design");
  });
});
