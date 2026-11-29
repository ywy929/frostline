import { localMidnight } from "./zoned";

test("a day starts at the project's local midnight", () => {
  expect(localMidnight("2026-11-29", "Europe/London")!.toISOString()).toBe("2026-11-29T00:00:00.000Z");
  expect(localMidnight("2026-07-01", "Europe/London")!.toISOString()).toBe("2026-06-30T23:00:00.000Z");
  expect(localMidnight("2026-11-29", "Asia/Singapore")!.toISOString()).toBe("2026-11-28T16:00:00.000Z");
  expect(localMidnight("2026-10-25", "Europe/London")!.toISOString()).toBe("2026-10-24T23:00:00.000Z"); // the clocks go back later that day
  expect(localMidnight("29/11/2026", "Europe/London")).toBeNull();
});
