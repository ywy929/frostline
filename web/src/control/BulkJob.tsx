// The bulk setpoint job (phase 5): the chosen devices get one setpoint, four at a time. Devices
// that cannot take it are skipped with their reason; after 10 attempts the job stops if more than
// 20% failed; a lock that lands mid-job stops it and skips the rest. Leaving the page while it
// runs asks first.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactElement } from "react";
import { ApiError } from "../api/client";
import type { DeviceType } from "../api/devices";
import type { DeviceRow } from "../devices/derive";
import { useSessionStore } from "../session/SessionProvider";
import { begin, finished, settle, start, type Job, type JobItem, type Outcome } from "./job";

const COMMAND = "set_setpoint";

function bounds(types: DeviceType[]): { min: number | null; max: number | null } {
  let min: number | null = null;
  let max: number | null = null;
  for (const t of types) {
    const p = t.commands?.find((c) => c.name === COMMAND)?.params.find((x) => x.key === "value");
    if (p?.min != null) min = min === null ? p.min : Math.max(min, p.min);
    if (p?.max != null) max = max === null ? p.max : Math.min(max, p.max);
  }
  return { min, max };
}

function summary(job: Job): string {
  const sent = job.results.filter((r) => r.outcome === "sent").length;
  const failed = job.results.length - sent;
  const counts = `${sent} sent, ${failed} failed, ${job.skipped.length} skipped.`;
  if (job.stopped === "project locked") return `Stopped: the project was locked. ${counts}`;
  if (job.stopped === "too many failures") return `Stopped: more than one in five attempts failed. ${counts}`;
  if (job.stopped === "stopped") return `Stopped. ${counts}`;
  return `Done: ${counts}`;
}

export function BulkJob({ rows, types, project, onClose }: { rows: DeviceRow[]; types: ReadonlyMap<string, DeviceType>; project: { writeLocked: boolean }; onClose: () => void }): ReactElement {
  const api = useSessionStore().api;
  const queries = useQueryClient();
  const title = useId();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const current = useRef<Job | null>(null);
  const capableTypes = [...new Set(rows.map((r) => r.typeId))].flatMap((id) => {
    const t = types.get(id);
    return t?.commands?.some((c) => c.name === COMMAND) ? [t] : [];
  });
  const { min, max } = bounds(capableTypes);
  const unit = capableTypes[0]?.channels.find((c) => c.key === "control.setpoint")?.unit ?? null;
  const running = job !== null && !finished(job);

  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  const update = (next: Job) => {
    current.current = next;
    setJob(next);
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
      let outcome: Outcome;
      try {
        await api.post(`/api/v1/devices/${item.id}/commands`, { name: COMMAND, params: { value } });
        outcome = "sent";
      } catch (e) {
        outcome = e instanceof ApiError && e.code === "site_write_locked" ? "locked" : "failed";
      }
      update(settle(current.current!, item.id, outcome));
      pump();
    };
    const pump = () => {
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
    const value = Number(text);
    if (text.trim() === "" || !Number.isFinite(value) || (min !== null && value < min) || (max !== null && value > max)) {
      setProblem(min !== null && max !== null ? `Enter a value from ${min} to ${max}.` : "Enter a number.");
      return;
    }
    setProblem(null);
    run(value);
  };
  return (
    <div className="confirm job" role="dialog" aria-modal="true" aria-labelledby={title}>
      <h2 id={title}>
        Set the setpoint on {rows.length} device{rows.length === 1 ? "" : "s"}
      </h2>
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
          <p role="status">
            {finished(job) ? summary(job) : `Sending… ${job.results.length} of ${job.results.length + job.inFlight.length + job.queue.length} done.`}
          </p>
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
          </ul>
        </>
      )}
      <div className="confirm-actions">
        {running && (
          <button type="button" onClick={() => update({ ...current.current!, stopped: "stopped" })}>
            Stop
          </button>
        )}
        <button type="button" disabled={running} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
