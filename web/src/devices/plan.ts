// The floor plan's pure parts (§3.18): the same filtered list as the table, drawn at plan
// points in metres. Devices on one point fan out on a ring, ordered by id, so a poll never
// moves a marker.
import { statusOf, type DeviceRow, type Status } from "./derive";

export const FAN_RADIUS = 1.5;
export const STATUSES: Status[] = ["overdue", "unknown", "unmonitored", "reporting"];

export interface Marker {
  id: string;
  name: string;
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
    sorted.forEach((d, i) => {
      const angle = sorted.length === 1 ? 0 : (2 * Math.PI * i) / sorted.length - Math.PI / 2;
      const r = sorted.length === 1 ? 0 : FAN_RADIUS;
      out.push({
        id: d.id,
        name: d.name,
        x: d.plan!.x + r * Math.cos(angle),
        y: d.plan!.y + r * Math.sin(angle),
        status: statusOf(d),
        faded: !d.inService,
      });
    });
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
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
