// The monthly report (phase 7): six tiles for the month in the address and a 12-month trend.
// Energy is metered (closed days of the month; a running month is also projected and compared
// by its projection); the band is the room sensor's rules' limits; time to restore is over the
// 90 days to the month's end, from the temperature rules' cleared alarms. A tile whose read
// failed says so and offers a retry, never "none".
import { useQueries, useQuery } from "@tanstack/react-query";
import { useMemo, type ReactElement } from "react";
import { INTERVALS } from "../api/queries";
import { tiles } from "../devices/derive";
import { useDevicesData } from "../devices/useDevicesData";
import { countEnergy } from "../energy/count";
import { daysBetween, metersOf, useGrowth } from "../energy/useEnergy";
import { localMidnight } from "../events/zoned";
import { formatNumber } from "../readings";
import { useSession, useSessionStore } from "../session/SessionProvider";
import { useProject } from "../shell/project";
import { localDate } from "../time";
import { useUrlState } from "../url/useUrlState";
import { bandOf, hoursInsideBand, medianTimeToRestore, monthChange } from "./figures";

const shift = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y!, m! - 1 + by, 1));
  return d.toISOString().slice(0, 7);
};

function durationWords(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
}

function Trend({ months, values }: { months: string[]; values: (number | null)[] }): ReactElement {
  const max = Math.max(1, ...values.map((v) => v ?? 0));
  const W = 600;
  const H = 140;
  const bw = W / months.length;
  const label = `12 months of metered energy, ${months[0]} to ${months.at(-1)}: ${values.map((v, i) => `${months[i]} ${v === null ? "no reading" : `${formatNumber(v)} kWh`}`).join("; ")}`;
  return (
    <svg className="chart trend" viewBox={`0 0 ${W} ${H + 20}`} role="img" aria-label={label}>
      {values.map((v, i) => (
        <g key={months[i]}>
          {v !== null && <rect className="bar" x={i * bw + 4} width={bw - 8} y={H - (v / max) * H} height={(v / max) * H} />}
          <text x={i * bw + bw / 2} y={H + 14} textAnchor="middle">
            {months[i]!.slice(5)}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function ReportPage(): ReactElement {
  const project = useProject()!;
  const api = useSessionStore().api;
  const tenant = useSession().tenant?.slug ?? "unknown";
  const now = new Date();
  const thisMonth = localDate(now, project.timezone).slice(0, 7);
  const [url, patch] = useUrlState({ month: shift(thisMonth, -1) });
  const month = /^\d{4}-\d{2}$/.test(url.month) ? url.month : shift(thisMonth, -1);
  const data = useDevicesData(project);
  const meters = useMemo(() => metersOf(data.rows, data.types), [data.rows, data.types]);
  const first = `${shift(month, -11)}-01`;
  const until = `${shift(month, 1)}-01`;
  const growth = useGrowth(project, first, until);
  const monthTotal = (m: string) => {
    if (!growth.data) return null;
    const days = daysBetween(`${m}-01`, `${shift(m, 1)}-01`).filter((d) => d < localDate(now, project.timezone));
    const count = countEnergy(meters, growth.data, days, { today: null });
    return count.zones.some((z) => z.days.some((d) => d.kwh !== null)) ? count.total : null;
  };
  const months = Array.from({ length: 12 }, (_, i) => shift(month, i - 11));
  const trend = months.map(monthTotal);
  const energy = trend.at(-1) ?? null;
  // A running month: its closed days, projected to the whole month, and compared by that.
  const running = month === thisMonth;
  const monthDays = daysBetween(`${month}-01`, until).length;
  const closedDays = daysBetween(`${month}-01`, until).filter((d) => d < localDate(now, project.timezone)).length;
  const projected = running && energy !== null && closedDays > 0 ? (energy / closedDays) * monthDays : null;
  const compared = running ? projected : energy;
  const change = compared === null ? null : monthChange(compared, trend.at(-2) ?? null);

  // Hours inside the band: hourly averages, zone by zone (sentrel's point cap).
  const probeType = [...data.types.values()].find((t) => t.channels.some((c) => c.key === "air.temperature") && bandOf(t.alarmRules ?? []));
  const band = probeType ? bandOf(probeType.alarmRules ?? []) : null;
  const zones = [...new Set(data.rows.filter((d) => d.typeId === probeType?.id).flatMap((d) => (d.zone ? [d.zone.id] : [])))];
  const from = localMidnight(`${month}-01`, project.timezone);
  const to = localMidnight(until, project.timezone);
  const hourly = useQueries({
    queries: zones.map((zoneId) => ({
      queryKey: ["report-hourly", tenant, project.id, zoneId, month],
      queryFn: () =>
        api.get<{ series: { deviceId: string; points: { start: string; value: number }[] }[] }>(`/api/v1/sites/${project.id}/telemetry/aggregate`, {
          channel: "air.temperature",
          bucket: "hour",
          fn: "avg",
          zoneId,
          from: from!.toISOString(),
          to: to!.toISOString(),
        }),
      enabled: band !== null && from !== null && to !== null,
      refetchInterval: INTERVALS.slow,
    })),
  });
  const flaggedProbes = new Set(data.rows.filter((d) => d.flags.some((f) => f.channelKey === "air.temperature")).map((d) => d.id));
  const inBand =
    band && hourly.length > 0 && hourly.every((h) => h.data)
      ? hoursInsideBand(new Map(hourly.flatMap((h) => h.data!.series.map((s) => [s.deviceId, new Map(s.points.map((p) => [p.start, p.value]))] as const))), band, flaggedProbes)
      : null;

  // Time to restore: cleared alarms of the room sensor's temperature rules in the 90 days to
  // the month's end, every page (sentrel filters by rule, so the doors' alarms are not read).
  const ruleKeys = (probeType?.alarmRules ?? []).filter((r) => r.condition.includes("air.temperature")).map((r) => `threshold:${r.key}`);
  const restore = useQuery({
    queryKey: ["report-restore", tenant, project.id, month, ruleKeys],
    queryFn: async () => {
      const end = to ?? now;
      const start = new Date(end.getTime() - 90 * 86_400_000);
      const out: { raisedAt: string; clearedAt: string | null }[] = [];
      let cursor: string | null = null;
      do {
        const r: { items: typeof out; nextCursor: string | null } = await api.get("/api/v1/alarms", { siteId: project.id, status: ["cleared"], kind: "threshold", ruleKey: ruleKeys, from: start.toISOString(), to: end.toISOString(), limit: 100, cursor });
        out.push(...r.items);
        cursor = r.nextCursor;
      } while (cursor);
      return medianTimeToRestore(out);
    },
    enabled: ruleKeys.length > 0,
    refetchInterval: INTERVALS.slow,
  });

  const counts = tiles(data.rows);
  const openAlarms = (data.status.data?.alarms ?? []).filter((a) => a.state !== "shelved").length;
  const tile = (label: string, value: string, note?: string) => (
    <div className="tile">
      <span className="tile-value">{value}</span>
      <span className="tile-label">{label}</span>
      {note && <span className="muted small">{note}</span>}
    </div>
  );
  const failed = (label: string, retry: () => void) => (
    <div className="tile">
      <span className="tile-value">Could not be read</span>
      <span className="tile-label">{label}</span>
      <button type="button" className="small" onClick={retry}>
        Retry
      </button>
    </div>
  );
  const energyFailed = growth.isError && !growth.data;
  const typesFailed = !data.typesReady && (data.decl === "failed" || data.decl === "forbidden");
  const hourlyFailed = hourly.filter((h) => h.isError && !h.data);
  return (
    <section className="report-page">
      <div className="page-head">
        <h1>Monthly report</h1>
        <label>
          Month <input type="month" value={month} max={thisMonth} onChange={(e) => patch({ month: e.target.value })} />
        </label>
      </div>
      <div className="tiles" role="group" aria-label="Report">
        {energyFailed
          ? failed("Energy, metered", () => void growth.refetch())
          : tile(
              "Energy, metered",
              growth.isPending ? "…" : energy === null ? "No reading" : `${formatNumber(energy)} kWh`,
              running && energy !== null ? (projected === null ? `no closed day yet; nothing projected` : `${closedDays} closed days; about ${formatNumber(projected)} kWh projected for the month`) : undefined,
            )}
        {energyFailed ? failed("Against last month", () => void growth.refetch()) : tile("Against last month", change === null ? "–" : `${change >= 0 ? "+" : ""}${Math.round(change * 100)}%`, running && change !== null ? "by this month's projection" : undefined)}
        {typesFailed
          ? failed("Hours inside the band", data.retryReadings)
          : hourlyFailed.length > 0
            ? failed("Hours inside the band", () => hourlyFailed.forEach((h) => void h.refetch()))
            : tile(
                "Hours inside the band",
                !data.typesReady ? "…" : !band ? "No band" : inBand === null ? "…" : inBand.share === null ? "No reading" : `${Math.round(inBand.share * 100)}%`,
                band && inBand ? `between ${band.low} and ${band.high} °C over ${formatNumber(inBand.hours)} probe-hours${inBand.leftOut ? `; ${inBand.leftOut} flagged probe${inBand.leftOut === 1 ? "" : "s"} left out` : ""}` : undefined,
              )}
        {typesFailed
          ? failed("Median time to restore", data.retryReadings)
          : restore.isError
            ? failed("Median time to restore", () => void restore.refetch())
            : tile(
                "Median time to restore",
                !data.typesReady || (ruleKeys.length > 0 && restore.isPending) ? "…" : ruleKeys.length === 0 ? "No temperature rules" : restore.data == null ? "None restored" : durationWords(restore.data),
                "temperature alarms over 90 days, ignoring those under an hour",
              )}
        {tile("Devices reporting", data.status.data ? `${counts.reporting} of ${counts.monitored}` : "…", "now")}
        {tile("Open alarms", data.status.data ? String(openAlarms) : "…", "now")}
      </div>
      {growth.data ? (
        <Trend months={months} values={trend} />
      ) : energyFailed ? (
        <p role="alert">
          The twelve months of meters could not be read. <button type="button" onClick={() => void growth.refetch()}>Retry</button>
        </p>
      ) : (
        <p className="muted">Reading twelve months of meters…</p>
      )}
    </section>
  );
}
