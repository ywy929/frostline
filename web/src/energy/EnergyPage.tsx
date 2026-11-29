// The energy page (§6): a month's metered energy by site, each zone counted once (its zone
// meter's figure where it has one, else its meters'), flagged meters left out and named, days
// with no reading said rather than zeroed, today kept apart and projected, and the month as CSV.
import { useQuery } from "@tanstack/react-query";
import { useMemo, type ReactElement } from "react";
import { INTERVALS } from "../api/queries";
import { markOf } from "../devices/marks";
import { useDevicesData } from "../devices/useDevicesData";
import { localMidnight } from "../events/zoned";
import { formatNumber } from "../readings";
import { useSession, useSessionStore } from "../session/SessionProvider";
import { useProject } from "../shell/project";
import { localDate } from "../time";
import { useUrlState } from "../url/useUrlState";
import { countEnergy, type Meter } from "./count";

const ENERGY = "energy.total";

function monthDays(month: string, zone: string, now: Date): { days: string[]; from: Date; to: Date; today: string | null } | null {
  const first = localMidnight(`${month}-01`, zone);
  if (!first) return null;
  const [y, m] = month.split("-").map(Number);
  const next = localMidnight(`${m === 12 ? y! + 1 : y}-${String(m === 12 ? 1 : m! + 1).padStart(2, "0")}-01`, zone)!;
  const today = localDate(now, zone);
  const current = today.slice(0, 7) === month;
  const days: string[] = [];
  for (let d = 1; d <= 31; d++) {
    const day = `${month}-${String(d).padStart(2, "0")}`;
    const at = localMidnight(day, zone);
    if (!at || at >= next || localDate(at, zone) !== day) break;
    if (current && day > today) break;
    days.push(day);
  }
  const to = current ? localMidnight(today, zone)!.getTime() + 86_400_000 : next.getTime();
  return { days, from: first, to: new Date(Math.min(to, next.getTime())), today: current ? today : null };
}

const quote = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** One row per meter per day: blank kWh for no reading, with the reason. */
export function energyCsv(meters: readonly Meter[], growth: ReadonlyMap<string, ReadonlyMap<string, number>>, days: readonly string[]): string {
  const lines = ["site,meter,day,kwh,note"];
  for (const m of meters) {
    for (const day of days) {
      const v = growth.get(m.id)?.get(day);
      const note = m.flagged ? `flagged ${m.flagged.state}${m.flagged.note ? `: ${m.flagged.note}` : ""}` : v === undefined ? "no reading" : "";
      lines.push([quote(m.zoneName), quote(m.name), day, m.flagged || v === undefined ? "" : String(v), quote(note)].join(","));
    }
  }
  return lines.join("\n");
}

export function EnergyPage(): ReactElement {
  const project = useProject()!;
  const api = useSessionStore().api;
  const tenant = useSession().tenant?.slug ?? "unknown";
  const now = new Date();
  const [url, patch] = useUrlState({ month: localDate(now, project.timezone).slice(0, 7) });
  const data = useDevicesData(project);
  const window_ = monthDays(url.month, project.timezone, now);
  const meters = useMemo<Meter[]>(
    () =>
      data.rows.flatMap((d) => {
        const type = data.types.get(d.typeId);
        if (!d.zone || !type?.channels.some((c) => c.key === ENERGY && c.runningTotal)) return [];
        const flag = d.flags.find((f) => f.channelKey === ENERGY);
        return [{ id: d.id, name: d.name, zoneId: d.zone.id, zoneName: d.zone.name, kind: markOf(type.kind) === "zone meter" ? "zone" : "compressor", flagged: flag ? { state: flag.state, note: flag.note } : null } as Meter];
      }),
    [data.rows, data.types],
  );
  const growth = useQuery({
    queryKey: ["energy", tenant, project.id, url.month],
    queryFn: async () => {
      const r = await api.get<{ series: { deviceId: string; points: { start: string; value: number }[] }[] }>(`/api/v1/sites/${project.id}/telemetry/aggregate`, {
        channel: ENERGY,
        bucket: "day",
        fn: "growth",
        from: window_!.from.toISOString(),
        to: window_!.to.toISOString(),
      });
      return new Map(r.series.map((s) => [s.deviceId, new Map(s.points.map((p) => [localDate(new Date(p.start), project.timezone), p.value]))]));
    },
    enabled: window_ !== null,
    refetchInterval: INTERVALS.slow,
  });
  const count = useMemo(() => {
    if (!window_ || !growth.data) return null;
    const elapsed = window_.today ? (now.getTime() - localMidnight(window_.today, project.timezone)!.getTime()) / 86_400_000 : 0;
    return countEnergy(meters, growth.data, window_.days, { today: window_.today, elapsed });
  }, [meters, growth.data, url.month]);

  const download = () => {
    if (!growth.data || !window_) return;
    const blob = new Blob([energyCsv(meters, growth.data, window_.days)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${project.slug}-energy-${url.month}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <section className="energy-page">
      <div className="page-head">
        <h1>Energy</h1>
        <label>
          Month <input type="month" value={url.month} onChange={(e) => patch({ month: e.target.value })} />
        </label>
        <button type="button" disabled={!growth.data} onClick={download}>
          Download as CSV
        </button>
      </div>
      {!window_ ? (
        <p className="notice">That month is not valid.</p>
      ) : growth.isPending || data.status.isPending ? (
        <p className="muted" aria-busy="true">
          Reading the meters…
        </p>
      ) : growth.isError && !growth.data ? (
        <p role="alert">
          The energy could not be read. <button type="button" onClick={() => void growth.refetch()}>Retry</button>
        </p>
      ) : count && meters.length === 0 ? (
        <p>This project has no energy meters.</p>
      ) : count ? (
        <>
          <div className="tiles" role="group" aria-label="Summary">
            <div className="tile">
              <span className="tile-value">{formatNumber(count.total)} kWh</span>
              <span className="tile-label">Metered, closed days</span>
            </div>
            {count.today && (
              <div className="tile">
                <span className="tile-value">{formatNumber(count.today.soFar)} kWh</span>
                <span className="tile-label">Today so far{count.today.projected !== null ? `, about ${formatNumber(count.today.projected)} kWh by the end of the day` : ""}</span>
              </div>
            )}
          </div>
          {count.leftOut.length > 0 && (
            <p className="notice small">
              Left out: {count.leftOut.map((l) => `${l.name}: ${l.reason}`).join("; ")}.
            </p>
          )}
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Energy by site list">
            <table className="devices" aria-label="Energy by site">
              <thead>
                <tr>
                  <th scope="col">Site</th>
                  <th scope="col">kWh</th>
                  <th scope="col">Days with no reading</th>
                  <th scope="col">Counted from</th>
                </tr>
              </thead>
              <tbody>
                {count.zones.map((z) => {
                  const fromSummary = z.days.filter((d) => d.source === "zone meter").length;
                  return (
                    <tr key={z.zoneId} aria-label={z.name}>
                      <th scope="row">{z.name}</th>
                      <td>{formatNumber(z.total)}</td>
                      <td>{z.missingDays === 0 ? <span className="muted">none</span> : z.missingDays}</td>
                      <td className="small">{fromSummary > 0 ? `the room's meter on ${fromSummary} day${fromSummary === 1 ? "" : "s"}` : "its compressor meters"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </section>
  );
}
