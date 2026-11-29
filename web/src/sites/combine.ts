// A site's combined figures (§3.19, §3.20), from its in-service devices' lead readings:
// - a state reads as a count out of the devices reporting and unflagged;
// - an additive reading is summed and says over how many; a zone meter's figure replaces its
//   devices' sum for the same reading (never added to it);
// - a figure for a period is summed over the newest period only;
// - anything else shows only when exactly one device declares it.
// A flagged sensor is left out and the figure says so.
import type { DeviceType } from "../api/devices";
import type { DeviceRow } from "../devices/derive";
import { markOf } from "../devices/marks";
import { formatNumber, leadChannels, readingView, type ChannelDecl, type Latest } from "../readings";

export interface SiteFigure {
  key: string;
  label: string;
  text: string;
  unit: string | null;
  note: string | null;
}

const MAX_FIGURES = 3;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function combineSite(
  rows: readonly DeviceRow[],
  types: ReadonlyMap<string, DeviceType>,
  latest: ReadonlyMap<string, ReadonlyMap<string, Latest>>,
  ctx: { now: Date; zone: string },
): SiteFigure[] {
  const live = rows.filter((d) => d.inService);
  const keys: { key: string; decl: ChannelDecl }[] = [];
  for (const d of live) {
    const type = types.get(d.typeId);
    if (!type) continue;
    for (const c of leadChannels(type)) if (!keys.some((k) => k.key === c.key)) keys.push({ key: c.key, decl: c });
  }
  const out: SiteFigure[] = [];
  for (const { key, decl } of keys) {
    if (out.length >= MAX_FIGURES) break;
    const declaring = live.filter((d) => types.get(d.typeId)?.channels.some((c) => c.key === key));
    const flagged = declaring.filter((d) => d.flags.some((f) => f.channelKey === key));
    const flagNote = flagged.length > 0 ? `${plural(flagged.length, "flagged sensor")} left out` : null;
    const values = declaring.flatMap((d) => {
      if (d.liveness !== "reporting" || flagged.includes(d)) return [];
      const view = readingView(decl, { zone: ctx.zone, now: ctx.now, silent: false, flags: [], latest: latest.get(d.id) ?? new Map() });
      const reading = latest.get(d.id)?.get(key);
      if (view.noData || !reading) return [];
      return [{ device: d, value: reading.value, ts: reading.ts ?? "" }];
    });
    const label = decl.label || key;
    const isState = decl.kind === "state" || decl.dataType === "boolean";
    if (isState) {
      const [, on] = decl.stateWords ?? ["no", "yes"];
      const count = values.filter((v) => v.value === true || (typeof v.value === "number" && v.value !== 0)).length;
      if (values.length === 0) continue;
      out.push({ key, label, text: `${count} of ${values.length} ${on}`, unit: null, note: flagNote });
      continue;
    }
    const numbers = values.filter((v): v is typeof v & { value: number } => typeof v.value === "number");
    if (decl.additive) {
      const meters = numbers.filter((v) => markOf(types.get(v.device.typeId)?.kind ?? null) === "zone meter");
      if (meters.length > 0) {
        const total = meters.reduce((s, v) => s + v.value, 0);
        out.push({ key, label, text: formatNumber(total), unit: decl.unit ?? null, note: flagNote ?? "from the room's meter" });
        continue;
      }
      const devices = declaring.filter((d) => markOf(types.get(d.typeId)?.kind ?? null) !== "zone meter");
      let used = numbers.filter((v) => markOf(types.get(v.device.typeId)?.kind ?? null) !== "zone meter");
      if (decl.period) {
        const newest = used.reduce((m, v) => (v.ts > m ? v.ts : m), "");
        used = used.filter((v) => v.ts === newest);
      }
      if (used.length === 0) continue;
      const total = used.reduce((s, v) => s + v.value, 0);
      const over = used.length === devices.length ? `summed over ${plural(used.length, "device")}` : `summed over ${used.length} of ${plural(devices.length, "device")}`;
      out.push({ key, label, text: formatNumber(total), unit: decl.unit ?? null, note: flagNote ? `${over}; ${flagNote}` : over });
      continue;
    }
    if (declaring.length === 1 && numbers.length === 1) {
      out.push({ key, label, text: formatNumber(numbers[0]!.value), unit: decl.unit ?? null, note: flagNote });
    }
  }
  return out;
}
