// One way to write a time (§3.23): relative within a day, then day, short month and 24-hour
// time, always in the project's zone, with the full timestamp and the zone's name to hover.

const browserZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

const knownZones = new Map<string, boolean>();

/** The zone, or the browser's when this browser does not know it: a render never throws. */
export function zoneOf(zone: string): string {
  if (!knownZones.has(zone)) {
    try {
      new Intl.DateTimeFormat("en-GB", { timeZone: zone });
      knownZones.set(zone, true);
    } catch {
      knownZones.set(zone, false);
    }
  }
  return knownZones.get(zone) ? zone : browserZone();
}

const cache = new Map<string, Intl.DateTimeFormat>();

function formatter(zone: string, kind: "short" | "full" | "clock" | "day" | "date"): Intl.DateTimeFormat {
  const key = `${zone}|${kind}`;
  let f = cache.get(key);
  if (!f) {
    const options: Intl.DateTimeFormatOptions =
      kind === "short"
        ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
        : kind === "clock"
          ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
          : kind === "day"
            ? { day: "numeric", month: "short" }
            : kind === "date"
              ? { year: "numeric", month: "2-digit", day: "2-digit" }
              : {
              day: "numeric",
              month: "short",
              year: "numeric",
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
              hourCycle: "h23",
              timeZoneName: "short",
            };
    f = new Intl.DateTimeFormat("en-GB", { ...options, timeZone: zoneOf(zone) });
    cache.set(key, f);
  }
  return f;
}

export function formatTime(
  at: string | Date | null | undefined,
  zone: string,
  now: Date = new Date(),
): { text: string; title: string } {
  if (at === null || at === undefined) return { text: "–", title: "" };
  const d = typeof at === "string" ? new Date(at) : at;
  if (Number.isNaN(d.getTime())) return { text: "–", title: "" };
  const title = formatter(zone, "full").format(d);
  const age = now.getTime() - d.getTime();
  // Clocks disagree: a time slightly in the future is "just now", never a negative age.
  if (age < 60_000) return { text: "just now", title };
  if (age < 3_600_000) return { text: `${Math.floor(age / 60_000)} min ago`, title };
  if (age < 86_400_000) return { text: `${Math.floor(age / 3_600_000)} h ago`, title };
  return { text: formatter(zone, "short").format(d).replace(" at ", ", "), title };
}

export function clockText(zone: string, now: Date = new Date()): string {
  return formatter(zone, "clock").format(now);
}

/** The local calendar date in the zone, as YYYY-MM-DD: equal strings are the same local day. */
export function localDate(at: Date, zone: string): string {
  const parts = Object.fromEntries(formatter(zone, "date").formatToParts(at).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** "28 Nov" in the zone. */
export function dayText(at: Date, zone: string): string {
  return formatter(zone, "day").format(at);
}
