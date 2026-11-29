// A command's lifecycle (phase 5): sentrel's own statuses, then confirmation by effect.
import { lifecycle, type CommandState } from "./lifecycle";

const T0 = "2026-11-29T14:00:00Z";
const at = (s: number) => new Date(new Date(T0).getTime() + s * 1000);
const reading = (key: string, value: unknown, s: number) => new Map([[key, { key, ts: at(s).toISOString(), value: value as number }]]);
const setpoint = (over: Partial<CommandState> = {}): CommandState => ({ name: "set_setpoint", params: { value: -20 }, status: "dispatched", createdAt: T0, ...over });

describe("before sentrel answers", () => {
  test("sending", () => {
    expect(lifecycle({ name: "set_setpoint", params: { value: -20 } }, { now: at(0), latest: new Map(), intervalSeconds: 60 })).toMatchObject({ phase: "sending", sentence: "Sending…" });
  });

  test("a send that never reached the server says it may not have been sent", () => {
    expect(lifecycle({ name: "set_setpoint", params: {}, sendError: { status: 0, code: "network", message: "x" } }, { now: at(0), latest: new Map(), intervalSeconds: 60 })).toMatchObject({
      phase: "unsent",
      sentence: "Could not reach the server; the command may not have been sent.",
    });
  });

  test("a locked project refuses with its own sentence", () => {
    const s = lifecycle({ name: "set_setpoint", params: {}, sendError: { status: 409, code: "site_write_locked", message: "x" } }, { now: at(0), latest: new Map(), intervalSeconds: 60 });
    expect(s).toMatchObject({ phase: "refused", sentence: "This project is locked: commands are refused until someone with the right permission unlocks it." });
  });
});

describe("sentrel's statuses", () => {
  test("pending waits for the vendor", () => {
    expect(lifecycle(setpoint({ status: "pending" }), { now: at(5), latest: new Map(), intervalSeconds: 60 }).phase).toBe("pending");
  });

  test("rejected says why, and whether to retry", () => {
    const s = lifecycle(setpoint({ status: "rejected", error: { message: "The vendor refused the value" }, retryable: true }), { now: at(5), latest: new Map(), intervalSeconds: 60 });
    expect(s).toMatchObject({ phase: "rejected", sentence: "Refused: The vendor refused the value. Trying again may help." });
    const final = lifecycle(setpoint({ status: "rejected", error: { message: "Unknown device" }, retryable: false }), { now: at(5), latest: new Map(), intervalSeconds: 60 });
    expect(final.sentence).toBe("Refused: Unknown device.");
  });
});

describe("confirmation by effect", () => {
  test("a setpoint is confirmed when the reading reaches it after dispatch", () => {
    expect(lifecycle(setpoint(), { now: at(70), latest: reading("control.setpoint", -20, 65), intervalSeconds: 60 }).phase).toBe("confirmed");
  });

  test("a matching reading from before the dispatch does not count", () => {
    expect(lifecycle(setpoint(), { now: at(70), latest: reading("control.setpoint", -20, -5), intervalSeconds: 60 }).phase).toBe("unconfirmed");
  });

  test("a different value is not yet confirmed, then never", () => {
    const latest = reading("control.setpoint", -18, 65);
    expect(lifecycle(setpoint(), { now: at(120), latest, intervalSeconds: 60 })).toMatchObject({ phase: "unconfirmed", sentence: "Sent; not confirmed yet." });
    expect(lifecycle(setpoint(), { now: at(181), latest, intervalSeconds: 60 })).toMatchObject({ phase: "never", sentence: "Sent, but the device never showed the change." });
  });

  test("the wait is three reporting intervals, never under three minutes", () => {
    expect(lifecycle(setpoint(), { now: at(700), latest: new Map(), intervalSeconds: 300 }).phase).toBe("unconfirmed");
    expect(lifecycle(setpoint(), { now: at(901), latest: new Map(), intervalSeconds: 300 }).phase).toBe("never");
    expect(lifecycle(setpoint(), { now: at(170), latest: new Map(), intervalSeconds: null }).phase).toBe("unconfirmed");
  });

  test("a defrost is confirmed when defrosting reads true after dispatch", () => {
    const cmd = setpoint({ name: "start_defrost", params: {} });
    expect(lifecycle(cmd, { now: at(70), latest: reading("defrost.active", true, 61), intervalSeconds: 60 }).phase).toBe("confirmed");
  });

  test("a command with no known effect is simply sent", () => {
    const cmd = setpoint({ name: "reboot", params: {} });
    expect(lifecycle(cmd, { now: at(999), latest: new Map(), intervalSeconds: 60 })).toMatchObject({ phase: "sent", sentence: "Sent." });
  });
});
