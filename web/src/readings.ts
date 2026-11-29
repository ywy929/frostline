// The reading rules (§3.11). What a device shows is declared by its type (§3.10); these turn
// one declared channel and its latest reading into what a cell, a panel or a page shows. Each
// rule is tested from both sides.
import { clockText, dayText, formatTime, localDate } from "./time";

export interface ChannelDecl {
  key: string;
  dataType: "number" | "integer" | "boolean" | "string";
  unit?: string | null;
  label?: string | null;
  kind?: "state" | "measurement" | null;
  stateWords?: [string, string] | null;
  /** A figure for one closed hour or day, timestamped at the start of that period. */
  period?: "hour" | "day" | null;
  /** A running figure that restarts at local midnight or on the first of the month. */
  resets?: "daily" | "monthly" | null;
  additive?: boolean | null;
  /** Another channel holding this one's total: the reading is "n of m". */
  outOf?: string | null;
  quantity?: "energy" | "power" | null;
  runningTotal?: boolean | null;
  isRunning?: boolean | null;
}

export interface TypeDecl {
  lead: string[];
  channels: ChannelDecl[];
}

export interface Latest {
  key: string;
  ts: string | null;
  value: number | boolean | string | null;
}

export interface Flag {
  channelKey: string;
  state: "faulty" | "uncalibrated";
  note: string | null;
}

export interface ReadingContext {
  zone: string;
  now: Date;
  /** The device is overdue: its readings are muted. */
  silent: boolean;
  flags: Flag[];
  latest: ReadonlyMap<string, Latest>;
}

export interface ReadingView {
  key: string;
  label: string;
  /** The value as read: words, "n of m", a number, or "–" for no data. */
  text: string;
  unit: string | null;
  /** The period it speaks for, or a live reading's age once stale; else null. */
  when: string | null;
  stale: boolean;
  noData: boolean;
  muted: boolean;
  flag: { state: Flag["state"]; note: string | null } | null;
}

export const NO_DATA = "–";
const STALE_MS = 2 * 3_600_000;

/** The declared lead readings in order, or the first three channels when none is declared. */
export function leadChannels(type: TypeDecl): ChannelDecl[] {
  if (type.lead.length === 0) return type.channels.slice(0, 3);
  const byKey = new Map(type.channels.map((c) => [c.key, c]));
  return type.lead.flatMap((k) => byKey.get(k) ?? []);
}

const numberFormats = [0, 1, 2].map((d) => new Intl.NumberFormat("en-GB", { maximumFractionDigits: d }));

export function formatNumber(v: number): string {
  const a = Math.abs(v);
  const text = numberFormats[a >= 100 ? 0 : a >= 10 ? 1 : 2]!.format(v);
  return text === "-0" ? "0" : text;
}

function isState(c: ChannelDecl): boolean {
  return c.kind === "state" || c.dataType === "boolean";
}

function beforeReset(c: ChannelDecl, ts: Date, ctx: ReadingContext): boolean {
  if (!c.resets) return false;
  const then = localDate(ts, ctx.zone);
  const now = localDate(ctx.now, ctx.zone);
  return c.resets === "daily" ? then !== now : then.slice(0, 7) !== now.slice(0, 7);
}

function periodText(c: ChannelDecl, ts: Date, ctx: ReadingContext): string {
  const today = localDate(ts, ctx.zone) === localDate(ctx.now, ctx.zone);
  if (c.period === "day") return today ? "today" : dayText(ts, ctx.zone);
  const span = `${clockText(ctx.zone, ts)}–${clockText(ctx.zone, new Date(ts.getTime() + 3_600_000))}`;
  return today ? span : `${dayText(ts, ctx.zone)} ${span}`;
}

function valueText(c: ChannelDecl, value: number | boolean | string, ctx: ReadingContext): string {
  if (isState(c)) {
    const [off, on] = c.stateWords ?? ["no", "yes"];
    return value === true || (typeof value === "number" && value !== 0) ? on : off;
  }
  if (typeof value !== "number") return String(value);
  const n = formatNumber(value);
  if (!c.outOf) return n;
  const total = ctx.latest.get(c.outOf)?.value;
  return typeof total === "number" ? `${n} of ${formatNumber(total)}` : n;
}

export function readingView(c: ChannelDecl, ctx: ReadingContext): ReadingView {
  const flagged = ctx.flags.find((f) => f.channelKey === c.key);
  const base = {
    key: c.key,
    label: c.label || c.key,
    unit: isState(c) || c.outOf ? null : (c.unit ?? null),
    muted: ctx.silent || flagged !== undefined,
    flag: flagged ? { state: flagged.state, note: flagged.note } : null,
  };
  const reading = ctx.latest.get(c.key);
  const ts = reading?.ts ? new Date(reading.ts) : null;
  if (!reading || reading.value === null || !ts || Number.isNaN(ts.getTime()) || beforeReset(c, ts, ctx)) {
    return { ...base, text: NO_DATA, when: null, stale: false, noData: true };
  }
  const text = valueText(c, reading.value, ctx);
  if (c.period) return { ...base, text, when: periodText(c, ts, ctx), stale: false, noData: false };
  const stale = ctx.now.getTime() - ts.getTime() > STALE_MS;
  return { ...base, text, when: stale ? formatTime(ts, ctx.zone, ctx.now).text : null, stale, noData: false };
}
