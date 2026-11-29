// The bulk setpoint job's scheduler (phase 5), pure: four commands in flight at a time; devices
// that cannot take the command are skipped with their reason and never count as attempts; after
// 10 attempts the job stops if more than 20% failed. A lock that lands mid-job skips the rest as
// locked. An attempt ends with sentrel's answer: dispatched is sent, rejected is failed.

export interface JobItem {
  id: string;
  name: string;
  reporting: boolean;
  inService: boolean;
  /** The device's type declares the command. */
  capable: boolean;
}

export type Outcome = "sent" | "failed" | "locked";
export type SkipReason = "project locked" | "out of service" | "not reporting" | "cannot take this command";

export interface Job {
  queue: JobItem[];
  inFlight: JobItem[];
  results: { id: string; name: string; outcome: "sent" | "failed" }[];
  skipped: { id: string; name: string; reason: SkipReason }[];
  /** Devices the job never started because it stopped first. */
  notRun: { id: string; name: string }[];
  stopped: null | "too many failures" | "project locked" | "stopped";
}

export const CONCURRENCY = 4;
const MIN_ATTEMPTS = 10;
const MAX_FAILED = 0.2;

function reasonFor(item: JobItem, locked: boolean): SkipReason | null {
  if (locked) return "project locked";
  if (!item.inService) return "out of service";
  if (!item.reporting) return "not reporting";
  if (!item.capable) return "cannot take this command";
  return null;
}

export function begin(items: readonly JobItem[], ctx: { locked: boolean }): Job {
  const job: Job = { queue: [], inFlight: [], results: [], skipped: [], notRun: [], stopped: null };
  for (const item of items) {
    const reason = reasonFor(item, ctx.locked);
    if (reason) job.skipped.push({ id: item.id, name: item.name, reason });
    else job.queue.push(item);
  }
  return job;
}

/** The items to start now: enough to have four in flight, unless the job has stopped. */
export function start(job: Job): { job: Job; started: JobItem[] } {
  if (job.stopped) return { job, started: [] };
  const room = Math.max(0, CONCURRENCY - job.inFlight.length);
  const started = job.queue.slice(0, room);
  return { job: { ...job, queue: job.queue.slice(room), inFlight: [...job.inFlight, ...started] }, started };
}

/** Stop the job: what was waiting is recorded as not run; what is in flight still settles. */
export function stop(job: Job, reason: NonNullable<Job["stopped"]>): Job {
  if (job.stopped) return job;
  return { ...job, stopped: reason, queue: [], notRun: [...job.notRun, ...job.queue.map((q) => ({ id: q.id, name: q.name }))] };
}

export function settle(job: Job, id: string, outcome: Outcome): Job {
  const item = job.inFlight.find((i) => i.id === id);
  if (!item) return job;
  const inFlight = job.inFlight.filter((i) => i.id !== id);
  if (outcome === "locked") {
    return {
      ...job,
      inFlight,
      queue: [],
      skipped: [...job.skipped, { id, name: item.name, reason: "project locked" }, ...job.queue.map((q) => ({ id: q.id, name: q.name, reason: "project locked" as const }))],
      stopped: job.stopped ?? "project locked",
    };
  }
  const results = [...job.results, { id, name: item.name, outcome }];
  const failed = results.filter((r) => r.outcome === "failed").length;
  const tooMany = results.length >= MIN_ATTEMPTS && failed / results.length > MAX_FAILED;
  const next = { ...job, inFlight, results };
  return tooMany ? stop(next, "too many failures") : next;
}

export function finished(job: Job): boolean {
  return job.inFlight.length === 0 && (job.queue.length === 0 || job.stopped !== null);
}
