// A day in the project's zone as the UTC instant of its local midnight, so a date range means
// whole local days (§7.3).
export function localMidnight(day: string, zone: string): Date | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? zonedTime(`${day}T00:00`, zone) : null;
}

/** A local wall-clock time ("YYYY-MM-DDTHH:mm", as a datetime-local input gives it) in the
 * project's zone, as the instant it names. */
export function zonedTime(local: string, zone: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const guess = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  if (Number.isNaN(guess)) return null;
  // The zone's offset at that moment: format the guess in the zone and measure the difference.
  const offset = (at: number) => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
        .formatToParts(new Date(at))
        .map((p) => [p.type, p.value]),
    );
    const local = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
    return local - at;
  };
  const first = guess - offset(guess);
  return new Date(guess - offset(first));
}
