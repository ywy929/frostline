// The pure parts of a device's detail: limits from the type's alarm rules (§3.14), the chart's
// fitted y-axis (§3.15) and the range presets held in the address.

export type Severity = "critical" | "major" | "minor" | "warning";
export type Op = "<" | "<=" | ">" | ">=";

export interface Limit {
  value: number;
  op: Op;
  severity: Severity;
}

interface Rule {
  key: string;
  condition: string;
  severity?: string;
}

const RANK: Record<Severity, number> = { critical: 3, major: 2, minor: 1, warning: 0 };
const CONDITION = /^\s*([\w.-]+)\s*(<=|>=|<|>|==)\s*(-?\d+(?:\.\d+)?)\s*$/;
const SYMBOL: Record<Op, string> = { "<": "<", "<=": "≤", ">": ">", ">=": "≥" };

/** The channel's numeric thresholds, by value. Equality and malformed rules are left out; a rule
 * with no (or an unknown) severity counts as the lowest. */
export function limitsOf(rules: readonly Rule[], channel: string): Limit[] {
  const out: Limit[] = [];
  for (const r of rules) {
    const m = CONDITION.exec(r.condition);
    if (!m || m[1] !== channel || m[2] === "==") continue;
    const severity = (r.severity && r.severity in RANK ? r.severity : "warning") as Severity;
    out.push({ value: Number(m[3]), op: m[2] as Op, severity });
  }
  return out.sort((a, b) => a.value - b.value);
}

function breaches(value: number, l: Limit): boolean {
  switch (l.op) {
    case "<":
      return value < l.value;
    case "<=":
      return value <= l.value;
    case ">":
      return value > l.value;
    case ">=":
      return value >= l.value;
  }
}

export function limitState(value: number, limits: readonly Limit[]): { breached: Severity | null; sentence: string } {
  const worst = limits.filter((l) => breaches(value, l)).sort((a, b) => RANK[b.severity] - RANK[a.severity])[0];
  if (!worst) return { breached: null, sentence: "Within its limits" };
  return { breached: worst.severity, sentence: `Beyond its ${worst.severity} limit (${SYMBOL[worst.op]} ${worst.value})` };
}

/** Centred on the midpoint, reaching the largest of three-quarters of the spread, half a percent
 * of the value and half a unit either side; a never-negative series is shifted up to zero. */
export function fitAxis(values: readonly number[], opts: { neverNegative?: boolean } = {}): { min: number; max: number } | null {
  if (values.length === 0) return null;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const mid = (lo + hi) / 2;
  const half = Math.max(0.75 * (hi - lo), 0.005 * Math.abs(mid), 0.5);
  let min = mid - half;
  let max = mid + half;
  if (opts.neverNegative && min < 0) {
    max -= min;
    min = 0;
  }
  return { min, max };
}

export type RangeKey = "30m" | "24h" | "7d" | "30d";
export const RANGES: { key: RangeKey; label: string }[] = [
  { key: "30m", label: "30 minutes" },
  { key: "24h", label: "24 hours" },
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
];

const HOUR = 3_600_000;

/** The window a preset reads: raw samples for 30 minutes; hourly buckets for a day or a week;
 * daily buckets (cut at the project's local day by sentrel) for a month. Ends are exclusive. */
export function rangeOf(key: string, now: Date): { from: string; to: string; bucket: "hour" | "day" | null } {
  if (key === "30m") return { from: new Date(now.getTime() - 30 * 60_000).toISOString(), to: now.toISOString(), bucket: null };
  const to = Math.ceil(now.getTime() / HOUR) * HOUR;
  const days = key === "7d" ? 7 : key === "30d" ? 30 : 1;
  return { from: new Date(to - days * 24 * HOUR).toISOString(), to: new Date(to).toISOString(), bucket: key === "30d" ? "day" : "hour" };
}
