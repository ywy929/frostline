// Acknowledge, clear, shelve or unshelve one alarm, or several, with one optional note (§7.4,
// §7.5). Each send is its own request, four at a time; an alarm someone else dealt with first
// reads as already dealt with, apart from failures.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { ApiError } from "../api/client";
import { ConfirmBox } from "../control/ConfirmBox";
import { NOTE_MAX, noteLength, noteProblem } from "../control/note";
import { useSession, useSessionStore } from "../session/SessionProvider";
import { localDate } from "../time";
import type { Alarm } from "./alarms";
import { zonedTime } from "./zoned";

export type Action = "acknowledge" | "clear" | "shelve" | "unshelve";

const VERB: Record<Action, [string, string]> = {
  acknowledge: ["Acknowledge", "acknowledged"],
  clear: ["Clear", "cleared"],
  shelve: ["Shelve", "shelved"],
  unshelve: ["Unshelve", "unshelved"],
};

const DEALT_WITH = new Set(["alarm_cleared", "alarm_shelved", "alarm_not_shelved", "alarm_not_open"]);

async function pool<T>(items: readonly T[], size: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
}

export function AlarmDialog({ action, alarms, zone, onDone }: { action: Action; alarms: Alarm[]; zone: string; onDone: (outcome: { text: string; failed: Alarm[] } | null) => void }): ReactElement {
  const api = useSessionStore().api;
  const me = useSession().me?.id;
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  const queries = useQueryClient();
  const [note, setNote] = useState("");
  const [until, setUntil] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [verb, done] = VERB[action];
  const tooLong = noteProblem(note);
  const label = alarms.length === 1 ? verb : `${verb} ${alarms.length}`;
  const title = alarms.length === 1 ? `${verb} the alarm on ${alarms[0]!.target.name}?` : `${verb} ${alarms.length} alarms?`;
  const run = async () => {
    let body: Record<string, unknown> = note.trim() ? { notes: note.trim() } : {};
    if (action === "shelve") {
      // The time the person picked, read in the project's zone, not the browser's.
      const at = zonedTime(until, zone) ?? new Date(Number.NaN);
      const max = Date.now() + 7 * 86_400_000;
      if (!until || Number.isNaN(at.getTime()) || at.getTime() <= Date.now() || at.getTime() > max) {
        setProblem("Choose a time within the next 7 days.");
        return;
      }
      body = { ...body, until: at.toISOString() };
    }
    setBusy(true);
    setProblem(null);
    const ok: string[] = [];
    const dealt: string[] = [];
    const failed: string[] = [];
    const failedAlarms: Alarm[] = [];
    await pool(alarms, 4, async (a) => {
      if (!alive.current) return;
      try {
        const out = await api.post<Alarm & { clearedBy?: string | null }>(`/api/v1/alarms/${a.id}/${action}`, body);
        // sentrel answers 200 when the alarm was already acknowledged or cleared: whose it is says.
        const by = action === "acknowledge" ? out.acknowledgedBy : action === "clear" ? out.clearedBy : me;
        if (me && by && by !== me) dealt.push(a.target.name);
        else ok.push(a.target.name);
      } catch (e) {
        if (e instanceof ApiError && (DEALT_WITH.has(e.code) || e.status === 409)) dealt.push(a.target.name);
        else {
          failed.push(`${a.target.name} (${e instanceof ApiError ? e.message : "no answer"})`);
          failedAlarms.push(a);
        }
      }
    });
    if (!alive.current) return;
    await queries.invalidateQueries({ queryKey: ["alarms"] });
    setBusy(false);
    const parts: string[] = [];
    if (alarms.length === 1) {
      if (dealt.length) parts.push("Already dealt with by someone else.");
      else if (failed.length) parts.push(`Could not be ${done}: ${failed[0]}.`);
      else parts.push(`Alarm ${done}.`);
    } else {
      parts.push(`${ok.length} ${done}.`);
      if (dealt.length) parts.push(`Already dealt with: ${dealt.join(", ")}.`);
      if (failed.length) parts.push(`Failed: ${failed.join(", ")}.`);
    }
    onDone({ text: parts.join(" "), failed: failedAlarms });
  };
  const nowLocal = `${localDate(new Date(), zone)}T00:00`;
  const maxLocal = `${localDate(new Date(Date.now() + 7 * 86_400_000), zone)}T23:59`;
  return (
    <ConfirmBox title={title} onCancel={() => onDone(null)} canCancel={!busy}>
      {action === "shelve" && (
        <label className="note">
          Shelve until
          <input type="datetime-local" min={nowLocal} max={maxLocal} value={until} onChange={(e) => setUntil(e.target.value)} />
          <span className="muted small">In the project's time zone ({zone}).</span>
        </label>
      )}
      <label className="note">
        Note (optional)
        <textarea value={note} rows={2} onChange={(e) => setNote(e.target.value)} />
      </label>
      <p className={`small ${tooLong ? "field-error" : "muted"}`}>{tooLong ?? `${noteLength(note)} of ${NOTE_MAX}`}</p>
      {problem && <p role="alert" className="field-error">{problem}</p>}
      <div className="confirm-actions">
        <button type="button" disabled={busy || tooLong !== null} onClick={() => void run()}>
          {label}
        </button>
        <button type="button" disabled={busy} onClick={() => onDone(null)}>
          Cancel
        </button>
      </div>
    </ConfirmBox>
  );
}
