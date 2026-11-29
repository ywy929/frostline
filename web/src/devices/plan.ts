// The floor plan's pure parts (§3.18): the same filtered list as the table, drawn at plan
// points in metres. Devices on one mounting point share one marker in the worst status of
// those in service; a point holding only out-of-service devices is faded.
import { statusOf, type DeviceRow, type Status } from "./derive";

export const STATUSES: Status[] = ["overdue", "unknown", "unmonitored", "reporting", "out"];
const WORST: Status[] = ["overdue", "unknown", "reporting", "unmonitored", "out"];

export interface Marker {
  /** The point's devices, ordered by id. */
  ids: string[];
  names: string[];
  x: number;
  y: number;
  status: Status;
  faded: boolean;
}

export function markersOf(rows: readonly DeviceRow[]): Marker[] {
  const byPoint = new Map<string, DeviceRow[]>();
  for (const d of rows) {
    if (!d.plan) continue;
    const key = `${d.plan.x},${d.plan.y}`;
    byPoint.set(key, [...(byPoint.get(key) ?? []), d]);
  }
  const out: Marker[] = [];
  for (const group of byPoint.values()) {
    const sorted = [...group].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const live = sorted.filter((d) => d.inService);
    const pool = live.length > 0 ? live : sorted;
    const status = WORST.find((s) => pool.some((d) => statusOf(d) === s)) ?? "unknown";
    out.push({
      ids: sorted.map((d) => d.id),
      names: sorted.map((d) => d.name),
      x: sorted[0]!.plan!.x,
      y: sorted[0]!.plan!.y,
      status,
      faded: live.length === 0,
    });
  }
  return out.sort((a, b) => (a.ids[0]! < b.ids[0]! ? -1 : 1));
}

/** The legend is the filter; the last active chip stays on. */
export function nextLegend(active: readonly Status[], toggled: Status): Status[] {
  if (active.includes(toggled)) {
    return active.length === 1 ? [...active] : active.filter((s) => s !== toggled);
  }
  return STATUSES.filter((s) => s === toggled || active.includes(s));
}

export function planNotes(rows: readonly DeviceRow[]): { unlocated: number; fadedShown: boolean } {
  return {
    unlocated: rows.filter((d) => !d.plan).length,
    fadedShown: rows.some((d) => d.plan && !d.inService),
  };
}
