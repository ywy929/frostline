// A profile's next step from now (§5, around sentrel's tick): steps are local times of day in
// the project's zone; after the day's last step, the first one tomorrow.
const minuteFormat = new Map<string, Intl.DateTimeFormat>();

function minuteOfDay(now: Date, zone: string): number {
  let f = minuteFormat.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone });
    minuteFormat.set(zone, f);
  }
  const [h, m] = f.format(now).split(":").map(Number);
  return h! * 60 + m!;
}

export interface Step {
  at: string;
  command: string;
  params: Record<string, unknown>;
}

export function nextStep(steps: readonly Step[], zone: string, now: Date): (Step & { tomorrow: boolean; inMinutes: number }) | null {
  if (steps.length === 0) return null;
  const minute = minuteOfDay(now, zone);
  const at = (s: Step) => {
    const [h, m] = s.at.split(":").map(Number);
    return h! * 60 + m!;
  };
  const sorted = [...steps].sort((a, b) => at(a) - at(b));
  const today = sorted.find((s) => at(s) >= minute);
  if (today) return { ...today, tomorrow: false, inMinutes: at(today) - minute };
  const first = sorted[0]!;
  return { ...first, tomorrow: true, inMinutes: 1440 - minute + at(first) };
}
