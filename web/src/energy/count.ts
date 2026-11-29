// Counting energy (§6): a zone's day is its zone meter's figure where it has one, else the sum
// of its compressor meters', never both; a flagged meter is left out and named; a day with no
// reading stays "no reading", never zero, and says how many meters lacked a figure; today's
// running day is kept apart from the closed days and projected to a whole day. A zone meter's
// figure after days it lacked carries those days' energy (sentrel's growth steps across a gap),
// so those days are "counted later" rather than filled from the compressor meters.

export interface Meter {
  id: string;
  name: string;
  zoneId: string;
  zoneName: string;
  /** A zone (summary) meter, or a compressor's own meter. */
  kind: "zone" | "compressor";
  flagged: { state: string; note: string | null } | null;
}

export interface ZoneDay {
  day: string;
  kwh: number | null;
  source: "zone meter" | "meters" | "counted later" | "none";
  /** Compressor meters with no figure that day (when the meters were counted). */
  missing: number;
}

export interface ZoneEnergy {
  zoneId: string;
  name: string;
  days: ZoneDay[];
  total: number;
  /** Closed days with no reading at all. */
  missingDays: number;
}

export interface EnergyCount {
  zones: ZoneEnergy[];
  total: number;
  leftOut: { name: string; reason: string }[];
  today: { soFar: number; projected: number | null } | null;
}

const MIN_ELAPSED = 0.05; // under about an hour in, a projection is a guess

export function countEnergy(
  meters: readonly Meter[],
  growth: ReadonlyMap<string, ReadonlyMap<string, number>>,
  days: readonly string[],
  opts: { today: string | null; elapsed?: number },
): EnergyCount {
  const leftOut = meters
    .filter((m) => m.flagged)
    .map((m) => ({ name: m.name, reason: `flagged ${m.flagged!.state}${m.flagged!.note ? `: ${m.flagged!.note}` : ""}` }));
  const counted = meters.filter((m) => !m.flagged);
  const zoneIds = [...new Set(meters.map((m) => m.zoneId))];
  let todaySoFar: number | null = null;
  const zones = zoneIds
    .map((zoneId): ZoneEnergy => {
      const inZone = counted.filter((m) => m.zoneId === zoneId);
      const summary = inZone.filter((m) => m.kind === "zone");
      const own = inZone.filter((m) => m.kind === "compressor");
      const name = meters.find((m) => m.zoneId === zoneId)!.zoneName;
      const summaryDays = days.filter((day) => summary.some((m) => growth.get(m.id)?.has(day)));
      const lastSummary = summaryDays.at(-1);
      const dayOf = (day: string): ZoneDay => {
        const fromSummary = summary.flatMap((m) => {
          const v = growth.get(m.id)?.get(day);
          return v === undefined ? [] : [v];
        });
        if (fromSummary.length > 0) return { day, kwh: fromSummary.reduce((a, b) => a + b, 0), source: "zone meter", missing: 0 };
        if (lastSummary !== undefined && day < lastSummary) return { day, kwh: null, source: "counted later", missing: 0 };
        const values = own.flatMap((m) => {
          const v = growth.get(m.id)?.get(day);
          return v === undefined ? [] : [v];
        });
        if (values.length === 0) return { day, kwh: null, source: "none", missing: own.length };
        return { day, kwh: values.reduce((a, b) => a + b, 0), source: "meters", missing: own.length - values.length };
      };
      const all = days.map(dayOf);
      const closed = all.filter((d) => d.day !== opts.today);
      const today = all.find((d) => d.day === opts.today);
      if (today?.kwh != null) todaySoFar = (todaySoFar ?? 0) + today.kwh;
      return {
        zoneId,
        name,
        days: all,
        total: closed.reduce((a, d) => a + (d.kwh ?? 0), 0),
        missingDays: closed.filter((d) => d.source === "none").length,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  const soFar = todaySoFar as number | null;
  const elapsed = opts.elapsed ?? 0;
  return {
    zones,
    total: zones.reduce((a, z) => a + z.total, 0),
    leftOut,
    today: opts.today === null || soFar === null ? null : { soFar, projected: elapsed >= MIN_ELAPSED ? soFar / elapsed : null },
  };
}
