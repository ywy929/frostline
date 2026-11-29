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
      // Zone by zone: a zone meter's figure replaces its own zone's meters, never another's.
      const isSummary = (d: DeviceRow) => markOf(types.get(d.typeId)?.kind ?? null) === "zone meter";
      let used = 0;
      let counted = 0;
      let total = 0;
      let fromMeters = 0;
      let zonesWithFigure = 0;
      const zoneIds = [...new Set(declaring.map((d) => d.zone?.id ?? ""))];
      for (const zoneId of zoneIds) {
        const inZone = numbers.filter((v) => (v.device.zone?.id ?? "") === zoneId);
        const summary = inZone.filter((v) => isSummary(v.device));
        if (summary.length > 0) {
          total += summary.reduce((s, v) => s + v.value, 0);
          used += summary.length;
          counted += summary.length;
          fromMeters += 1;
          zonesWithFigure += 1;
          continue;
        }
        let own = inZone.filter((v) => !isSummary(v.device));
        if (decl.period) {
          const newest = own.reduce((m, v) => (v.ts > m ? v.ts : m), "");
          own = own.filter((v) => v.ts === newest);
        }
        counted += declaring.filter((d) => (d.zone?.id ?? "") === zoneId && !isSummary(d)).length;
        if (own.length === 0) continue;
        total += own.reduce((s, v) => s + v.value, 0);
        used += own.length;
        zonesWithFigure += 1;
      }
      if (zonesWithFigure === 0) continue;
      const over =
        fromMeters === zonesWithFigure && used === counted
          ? `from the room's meter${fromMeters === 1 ? "" : "s"}`
          : used === counted
            ? `summed over ${plural(used, "device")}`
            : `summed over ${used} of ${plural(counted, "device")}`;
      out.push({ key, label, text: formatNumber(total), unit: decl.unit ?? null, note: flagNote ? `${over}; ${flagNote}` : over });
      continue;
    }
    if (declaring.length === 1 && numbers.length === 1) {
      out.push({ key, label, text: formatNumber(numbers[0]!.value), unit: decl.unit ?? null, note: flagNote });
    }
  }
  return out;
}
