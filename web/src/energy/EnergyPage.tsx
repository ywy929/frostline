// The energy page (§6): a month's metered energy by site, each zone counted once (its zone
// meter's figure where it has one, else its meters'), flagged meters left out and named, days
// with no reading said rather than zeroed, today kept apart and projected, and the month as CSV.
import { useMemo, type ReactElement } from "react";
import { Link } from "react-router-dom";
import { links } from "../links";
import { useDevicesData } from "../devices/useDevicesData";
import { localMidnight } from "../events/zoned";
import { formatNumber } from "../readings";
import { useProject } from "../shell/project";
import { localDate } from "../time";
import { useUrlState } from "../url/useUrlState";
import { countEnergy, type Meter } from "./count";
import { metersOf, useGrowth } from "./useEnergy";

const nextDay = (day: string) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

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

// A text cell: quoted when it holds a separator, and defused when a spreadsheet would read it
// as a formula.
const cell = (s: string) => {
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const kwh = (v: number) => String(Math.round(v * 1000) / 1000);

/**
 * One row per meter per day: blank kWh for no reading, with the reason; a meter its room's
 * meter replaced is marked so a spreadsheet sum does not count the zone twice, and today's
 * running figure is marked as so far.
 */
export function energyCsv(meters: readonly Meter[], growth: ReadonlyMap<string, ReadonlyMap<string, number>>, days: readonly string[], today: string | null = null): string {
  const count = countEnergy(meters, growth, days, { today });
  const source = new Map(count.zones.map((z) => [z.zoneId, new Map(z.days.map((d) => [d.day, d.source]))]));
  const lines = ["site,meter,day,kwh,note"];
  for (const m of meters) {
    for (const day of days) {
      const v = growth.get(m.id)?.get(day);
      const zoneSource = source.get(m.zoneId)?.get(day);
      const notes: string[] = [];
      if (m.flagged) notes.push(`flagged ${m.flagged.state}${m.flagged.note ? `: ${m.flagged.note}` : ""}`);
      else if (v === undefined) notes.push(m.kind === "zone" && zoneSource === "counted later" ? "counted in a later day" : "no reading");
      else if (m.kind === "compressor" && (zoneSource === "zone meter" || zoneSource === "counted later")) notes.push("replaced by the room's meter");
      if (day === today && v !== undefined) notes.push("today so far");
      lines.push([cell(m.zoneName), cell(m.name), day, m.flagged || v === undefined ? "" : kwh(v), cell(notes.join("; "))].join(","));
    }
  }
  return lines.join("\r\n") + "\r\n";
}

export function EnergyPage(): ReactElement {
  const project = useProject()!;
  const now = new Date();
  const [url, patch] = useUrlState({ month: localDate(now, project.timezone).slice(0, 7) });
  const data = useDevicesData(project);
  const window_ = monthDays(url.month, project.timezone, now);
  const meters = useMemo(() => metersOf(data.rows, data.types), [data.rows, data.types]);
  const growth = useGrowth(project, window_?.days[0] ?? null, window_ ? nextDay(window_.days.at(-1)!) : null);
  const count = useMemo(() => {
    if (!window_ || !growth.data) return null;
    const elapsed = window_.today ? (now.getTime() - localMidnight(window_.today, project.timezone)!.getTime()) / 86_400_000 : 0;
    return countEnergy(meters, growth.data, window_.days, { today: window_.today, elapsed });
  }, [meters, growth.data, url.month]);

  const download = () => {
    if (!growth.data || !window_) return;
    const blob = new Blob([energyCsv(meters, growth.data, window_.days, window_.today)], { type: "text/csv" });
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
        <Link to={links.project(project.slug, "report")}>Monthly report</Link>
      </div>
      {!window_ ? (
        <p className="notice">That month is not valid.</p>
      ) : data.status.isError && !data.status.data ? (
        <p role="alert">
          The project's devices could not be read, so the meters are unknown. <button type="button" onClick={() => void data.status.refetch()}>Retry</button>
        </p>
      ) : !data.typesReady && (data.decl === "failed" || data.decl === "forbidden") ? (
        <p role="alert">
          The device models could not be read, so the meters are unknown. <button type="button" onClick={data.retryReadings}>Retry</button>
        </p>
      ) : growth.isPending || data.status.isPending || !data.typesReady ? (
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
