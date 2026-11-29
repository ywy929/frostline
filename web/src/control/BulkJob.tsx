// The bulk setpoint job (phase 5): the chosen devices get one setpoint, four at a time. Devices
// that cannot take it are skipped with their reason; sentrel's answer decides each attempt (a
// command it rejected failed; one rejected because the lock landed stops the job as locked);
// after 10 attempts the job stops if more than 20% failed, and devices it never started are
// listed as not run. Leaving the page or the project stops it: nothing more is sent.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { ApiError } from "../api/client";
import type { DeviceType } from "../api/devices";
import type { DeviceRow } from "../devices/derive";
import { useSessionStore } from "../session/SessionProvider";
import type { CommandOut } from "./commands";
import { ConfirmBox } from "./ConfirmBox";
import { begin, finished, settle, start, stop, type Job, type JobItem, type Outcome } from "./job";

const COMMAND = "set_setpoint";

interface Range {
  min: number | null;
  max: number | null;
  integer: boolean;
}

function rangeOf(types: DeviceType[]): Range {
  const r: Range = { min: null, max: null, integer: false };
  for (const t of types) {
    const p = t.commands?.find((c) => c.name === COMMAND)?.params.find((x) => x.key === "value");
    if (!p) continue;
    if (p.min != null) r.min = r.min === null ? p.min : Math.max(r.min, p.min);
    if (p.max != null) r.max = r.max === null ? p.max : Math.min(r.max, p.max);
    if (p.dataType === "integer") r.integer = true;
  }
  return r;
}

function summary(job: Job): string {
  const sent = job.results.filter((r) => r.outcome === "sent").length;
  const failed = job.results.length - sent;
  const counts = `${sent} sent, ${failed} failed, ${job.skipped.length} skipped${job.notRun.length ? `, ${job.notRun.length} not run` : ""}.`;
  if (job.stopped === "project locked") return `Stopped: the project was locked. ${counts}`;
  if (job.stopped === "too many failures") return `Stopped: more than one in five attempts failed. ${counts}`;
  if (job.stopped === "stopped") return `Stopped. ${counts}`;
  return `Done: ${counts}`;
}

async function outcomeOf(send: Promise<CommandOut>): Promise<Outcome> {
  try {
    const out = await send;
    if (out.status !== "rejected") return "sent";
    return (out.error as { class?: string } | null)?.class === "write_locked" ? "locked" : "failed";
  } catch (e) {
    return e instanceof ApiError && e.code === "site_write_locked" ? "locked" : "failed";
  }
}

export function BulkJob({ rows, types, project, onClose }: { rows: DeviceRow[]; types: ReadonlyMap<string, DeviceType>; project: { writeLocked: boolean }; onClose: () => void }): ReactElement {
  const api = useSessionStore().api;
  const queries = useQueryClient();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const current = useRef<Job | null>(null);
  // Gone (the page or the project left): nothing more is started.
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  const capableTypes = [...new Set(rows.map((r) => r.typeId))].flatMap((id) => {
    const t = types.get(id);
    return t?.commands?.some((c) => c.name === COMMAND) ? [t] : [];
  });
  const range = rangeOf(capableTypes);
  const unit = capableTypes[0]?.channels.find((c) => c.key === "control.setpoint")?.unit ?? null;
  const running = job !== null && !finished(job);

  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  const update = (next: Job) => {
    current.current = next;
    if (alive.current) setJob(next);
  };
  const run = (value: number) => {
    const items: JobItem[] = rows.map((r) => ({
      id: r.id,
      name: r.name,
      reporting: r.liveness === "reporting",
      inService: r.inService,
      capable: types.get(r.typeId)?.commands?.some((c) => c.name === COMMAND) ?? false,
    }));
    const send = async (item: JobItem) => {
      const outcome = await outcomeOf(api.post<CommandOut>(`/api/v1/devices/${item.id}/commands`, { name: COMMAND, params: { value } }));
      if (outcome === "locked") void queries.invalidateQueries({ queryKey: ["projects"] });
      update(settle(current.current!, item.id, outcome));
      pump();
    };
    const pump = () => {
      if (!alive.current) return;
      const { job: next, started } = start(current.current!);
      update(next);
      for (const item of started) void send(item);
      if (finished(next)) void queries.invalidateQueries({ queryKey: ["commands"] });
    };
    update(begin(items, { locked: project.writeLocked }));
    pump();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (range.min !== null && range.max !== null && range.min > range.max) {
      setProblem("These devices have no setpoint range in common. Choose devices of one kind.");
      return;
    }
    const value = Number(text);
    const bad =
      text.trim() === "" ||
      !Number.isFinite(value) ||
      (range.min !== null && value < range.min) ||
      (range.max !== null && value > range.max) ||
      (range.integer && !Number.isInteger(value));
    if (bad) {
      setProblem(range.min !== null && range.max !== null ? `Enter a ${range.integer ? "whole number" : "value"} from ${range.min} to ${range.max}.` : "Enter a number.");
      return;
    }
    setProblem(null);
    run(value);
  };
  const title = `Set the setpoint on ${rows.length} device${rows.length === 1 ? "" : "s"}`;
  return (
    <ConfirmBox title={title} onCancel={onClose} canCancel={!running} className="job">
      {job === null ? (
        <form className="command" onSubmit={submit}>
          <label>
            Setpoint{unit ? ` (${unit})` : ""}
            <input type="number" step="any" value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <button type="submit">Start</button>
          {problem && <p className="field-error small">{problem}</p>}
        </form>
      ) : (
        <>
          {finished(job) ? (
            <p role="status">{summary(job)}</p>
          ) : (
            <p aria-live="off">
              Sending… {job.results.length} of {job.results.length + job.inFlight.length + job.queue.length} done.
            </p>
          )}
          <ul className="changes small">
            {job.results.map((r) => (
              <li key={r.id}>
                {r.name}: {r.outcome}
              </li>
            ))}
            {job.skipped.map((s) => (
              <li key={s.id} className="muted">
                {s.name}: skipped, {s.reason}
              </li>
            ))}
            {job.notRun.map((s) => (
              <li key={s.id} className="muted">
                {s.name}: not run
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="confirm-actions">
        {running && (
          <button type="button" onClick={() => update(stop(current.current!, "stopped"))}>
            Stop
          </button>
        )}
        <button type="button" disabled={running} onClick={onClose}>
          Close
        </button>
      </div>
    </ConfirmBox>
  );
}
