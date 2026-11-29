// The monthly report's figures (phase 7): pure, each tested from both sides.
import { limitsOf } from "../devices/charts";

const TEMPERATURE = "air.temperature";
const HOUR = 3_600_000;

/** The band between the room sensor's low and high temperature rules, or none. */
export function bandOf(rules: readonly { key: string; condition: string; severity?: string }[]): { low: number; high: number } | null {
  const limits = limitsOf(rules, TEMPERATURE);
  const low = limits.filter((l) => l.op === "<" || l.op === "<=").map((l) => l.value);
  const high = limits.filter((l) => l.op === ">" || l.op === ">=").map((l) => l.value);
  if (low.length === 0 || high.length === 0) return null;
  return { low: Math.max(...low), high: Math.min(...high) };
}

/** The share of probe-hours whose hourly average lay inside the band; flagged probes left out. */
export function hoursInsideBand(
  hourly: ReadonlyMap<string, ReadonlyMap<string, number>>,
  band: { low: number; high: number },
  flagged: ReadonlySet<string>,
): { inside: number; hours: number; share: number | null; leftOut: number } {
  let inside = 0;
  let hours = 0;
  let leftOut = 0;
  for (const [probe, values] of hourly) {
    if (flagged.has(probe)) {
      leftOut += 1;
      continue;
    }
    for (const v of values.values()) {
      hours += 1;
      if (v >= band.low && v <= band.high) inside += 1;
    }
  }
  return { inside, hours, share: hours === 0 ? null : inside / hours, leftOut };
}

/** The median duration of cleared alarms, ignoring faults under an hour; none without any. */
export function medianTimeToRestore(alarms: readonly { raisedAt: string; clearedAt: string | null }[]): number | null {
  const durations = alarms
    .flatMap((a) => (a.clearedAt ? [new Date(a.clearedAt).getTime() - new Date(a.raisedAt).getTime()] : []))
    .filter((d) => d >= HOUR)
    .sort((a, b) => a - b);
  if (durations.length === 0) return null;
  const mid = Math.floor(durations.length / 2);
  return durations.length % 2 ? durations[mid]! : (durations[mid - 1]! + durations[mid]!) / 2;
}

/** This month against last, as a fraction; nothing when last month has no figure. */
export function monthChange(current: number, previous: number | null): number | null {
  if (previous === null || previous === 0) return null;
  return (current - previous) / previous;
}
