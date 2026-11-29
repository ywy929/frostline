// Reading meters' daily growth over a window, in reads of at most 92 days (sentrel's limit),
// merged by meter and local day.
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { DeviceType } from "../api/devices";
import { INTERVALS } from "../api/queries";
import type { DeviceRow } from "../devices/derive";
import { markOf } from "../devices/marks";
import { localMidnight } from "../events/zoned";
import { useSession, useSessionStore } from "../session/SessionProvider";
import { localDate } from "../time";
import type { Meter } from "./count";

export const ENERGY = "energy.total";
const SPAN_DAYS = 92;

export type Growth = Map<string, Map<string, number>>;

/** The project's energy meters: devices whose type declares a running energy total. */
export function metersOf(rows: readonly DeviceRow[], types: ReadonlyMap<string, DeviceType>): Meter[] {
  return rows.flatMap((d) => {
    const type = types.get(d.typeId);
    if (!d.zone || !type?.channels.some((c) => c.key === ENERGY && c.runningTotal)) return [];
    const flag = d.flags.find((f) => f.channelKey === ENERGY);
    return [{ id: d.id, name: d.name, zoneId: d.zone.id, zoneName: d.zone.name, kind: markOf(type.kind) === "zone meter" ? "zone" : "compressor", flagged: flag ? { state: flag.state, note: flag.note } : null }];
  });
}

/** The local days from ``first`` (YYYY-MM-DD) up to, not including, ``until``. */
export function daysBetween(first: string, until: string): string[] {
  const out: string[] = [];
  const d = new Date(`${first}T12:00:00Z`);
  while (true) {
    const day = d.toISOString().slice(0, 10);
    if (day >= until) break;
    out.push(day);
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export function useGrowth(project: { id: string; timezone: string }, firstDay: string | null, untilDay: string | null) {
  const api = useSessionStore().api;
  const tenant = useSession().tenant?.slug ?? "unknown";
  const q = useQuery({
    queryKey: ["energy", tenant, project.id, firstDay, untilDay],
    queryFn: async (): Promise<Growth> => {
      const days = daysBetween(firstDay!, untilDay!);
      const out: Growth = new Map();
      for (let i = 0; i < days.length; i += SPAN_DAYS) {
        const from = localMidnight(days[i]!, project.timezone)!;
        const last = days[Math.min(i + SPAN_DAYS, days.length) - 1]!;
        const to = new Date(localMidnight(last, project.timezone)!.getTime() + 86_400_000);
        const r = await api.get<{ series: { deviceId: string; points: { start: string; value: number }[] }[] }>(`/api/v1/sites/${project.id}/telemetry/aggregate`, {
          channel: ENERGY,
          bucket: "day",
          fn: "growth",
          from: from.toISOString(),
          to: to.toISOString(),
        });
        for (const s of r.series) {
          const m = out.get(s.deviceId) ?? new Map<string, number>();
          for (const p of s.points) m.set(localDate(new Date(p.start), project.timezone), p.value);
          out.set(s.deviceId, m);
        }
      }
      return out;
    },
    enabled: firstDay !== null && untilDay !== null,
    refetchInterval: INTERVALS.slow,
  });
  return useMemo(() => q, [q]);
}
