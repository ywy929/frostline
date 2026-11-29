// The settings behind a device's grade, in words (§3.8).
import type { DeviceRow } from "./derive";

export function durationText(seconds: number): string {
  if (seconds < 60 || (seconds < 600 && seconds % 60 !== 0)) return `${seconds} s`;
  if (seconds < 7200) return `${Math.round(seconds / 60)} min`;
  if (seconds < 172_800) return `${Math.round(seconds / 3600)} h`;
  return `${Math.round(seconds / 86_400)} days`;
}

const FROM = { type: "set on the model", interval: "three intervals", vendor_feed: "widened for the vendor feed" } as const;

export function settingsText(row: DeviceRow): string {
  const s = row.settings;
  if (!s || s.thresholdSeconds === null) return "No reporting interval is set, so it is not graded";
  const every = s.intervalSeconds ? `Expected every ${durationText(s.intervalSeconds)} · ` : "";
  return `${every}overdue after ${durationText(s.thresholdSeconds)}${s.thresholdFrom ? ` (${FROM[s.thresholdFrom]})` : ""}`;
}
