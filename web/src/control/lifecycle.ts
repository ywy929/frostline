// A command's lifecycle (phase 5). sentrel answers a command dispatched or rejected (pending
// while a vendor call is in flight) and has no delivery receipts, so the console confirms a
// command by its effect: the device's reading shows the change at or after the dispatch, within
// three of its reporting intervals (never less than three minutes).
import type { Latest } from "../readings";

export interface CommandState {
  name: string;
  params: Record<string, unknown>;
  /** sentrel's answer; absent while the request is in flight. */
  status?: "pending" | "dispatched" | "rejected";
  createdAt?: string;
  error?: { message?: string } | null;
  retryable?: boolean | null;
  /** The request itself failed: no answer from sentrel, or a refusal before any command. */
  sendError?: { status: number; code: string; message: string; detail?: string };
  /** When the console sent it: an unknown outcome is checked against the device's commands until
   * the wait runs out. */
  sentAt?: string;
}

export type Phase = "sending" | "unsent" | "refused" | "unknown" | "lost" | "pending" | "rejected" | "sent" | "unconfirmed" | "confirmed" | "never";

export interface Lifecycle {
  phase: Phase;
  sentence: string;
  /** Still worth polling sentrel or the readings. */
  live: boolean;
}

const MIN_WAIT_S = 180;

/** What a command, once dispatched, should change: a reading key and the value it should read. */
export function effectOf(name: string, params: Record<string, unknown>): { key: string; value: unknown } | null {
  if (name === "set_setpoint" && typeof params.value === "number") return { key: "control.setpoint", value: params.value };
  if (name === "start_defrost") return { key: "defrost.active", value: true };
  return null;
}

export function lifecycle(
  cmd: CommandState,
  ctx: { now: Date; latest: ReadonlyMap<string, Latest>; intervalSeconds: number | null },
): Lifecycle {
  if (cmd.sendError) {
    if (cmd.sendError.status === 0) {
      return { phase: "unsent", sentence: "Could not reach the server; the command may not have been sent.", live: false };
    }
    if (cmd.sendError.code === "site_write_locked") {
      return {
        phase: "refused",
        sentence: "This project is locked: commands are refused until someone with the right permission unlocks it.",
        live: false,
      };
    }
    if (cmd.sendError.status === 403) return { phase: "refused", sentence: "You do not have permission to send commands.", live: false };
    if (cmd.sendError.status >= 500) {
      // The server may have sent it before failing: never invite a second send blindly.
      const since = cmd.sentAt ? new Date(cmd.sentAt).getTime() : ctx.now.getTime();
      const wait = Math.max(MIN_WAIT_S, 3 * (ctx.intervalSeconds ?? 0)) * 1000;
      if (ctx.now.getTime() - since <= wait) return { phase: "unknown", sentence: "The server did not say whether it was sent. Checking…", live: true };
      return { phase: "lost", sentence: "No record of it reached the device's commands; it was most likely not sent.", live: false };
    }
    if (cmd.sendError.status === 422 && cmd.sendError.detail) return { phase: "refused", sentence: `Not sent: ${cmd.sendError.detail}.`, live: false };
    return { phase: "refused", sentence: `Not sent: ${cmd.sendError.message}`, live: false };
  }
  if (!cmd.status) return { phase: "sending", sentence: "Sending…", live: true };
  if (cmd.status === "pending") return { phase: "pending", sentence: "Waiting for the vendor…", live: true };
  if (cmd.status === "rejected") {
    const why = cmd.error?.message ?? "the device or its vendor refused it";
    return { phase: "rejected", sentence: `Refused: ${why}.${cmd.retryable ? " Trying again may help." : ""}`, live: false };
  }
  const effect = effectOf(cmd.name, cmd.params);
  if (!effect) return { phase: "sent", sentence: "Sent.", live: false };
  const since = cmd.createdAt ? new Date(cmd.createdAt).getTime() : ctx.now.getTime();
  const reading = ctx.latest.get(effect.key);
  if (reading?.ts && new Date(reading.ts).getTime() >= since && reading.value === effect.value) {
    return { phase: "confirmed", sentence: "Sent and confirmed by the device.", live: false };
  }
  const wait = Math.max(MIN_WAIT_S, 3 * (ctx.intervalSeconds ?? 0)) * 1000;
  if (ctx.now.getTime() - since <= wait) return { phase: "unconfirmed", sentence: "Sent; not confirmed yet.", live: true };
  return { phase: "never", sentence: "Sent, but the device never showed the change.", live: false };
}
