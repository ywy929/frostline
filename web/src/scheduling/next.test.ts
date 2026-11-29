// A profile's next step from now, in the project's zone.
import { nextStep } from "./next";

const steps = [
  { at: "06:00", command: "start_defrost", params: {} },
  { at: "18:00", command: "start_defrost", params: {} },
  { at: "05:30", command: "set_setpoint", params: { value: -20 } },
];

test("the next step today, in the project's local time", () => {
  expect(nextStep(steps, "Europe/London", new Date("2026-11-29T05:40:00Z"))).toMatchObject({ at: "06:00", command: "start_defrost", tomorrow: false, inMinutes: 20 });
});

test("after the last step of the day, the first one tomorrow", () => {
  expect(nextStep(steps, "Europe/London", new Date("2026-11-29T19:00:00Z"))).toMatchObject({ at: "05:30", command: "set_setpoint", tomorrow: true, inMinutes: 630 });
});

test("a step at this very minute is the next one", () => {
  expect(nextStep(steps, "Europe/London", new Date("2026-11-29T18:00:30Z"))).toMatchObject({ at: "18:00", inMinutes: 0 });
});

test("another zone's clock", () => {
  expect(nextStep(steps, "Asia/Singapore", new Date("2026-11-29T05:40:00Z"))).toMatchObject({ at: "18:00", tomorrow: false });
});

test("no steps, no next step", () => {
  expect(nextStep([], "Europe/London", new Date())).toBeNull();
});
