// One channel's chart (§3.15): a titled card that states its range, the y-axis fitted to the
// data, muted and saying why when its sensor is flagged. Hand-drawn SVG, no chart library.
import type { ReactElement } from "react";
import type { Point } from "../api/devices";
import { formatNumber } from "../readings";
import { clockText, dayText } from "../time";
import { fitAxis } from "./charts";

const W = 600;
const H = 160;
const PAD = { left: 48, right: 8, top: 8, bottom: 20 };

export function LineChart({
  title,
  points,
  unit,
  zone,
  daily,
  flag,
  loading,
  failed,
  neverNegative,
  spark,
  domain,
}: {
  title: string;
  points: Point[];
  unit: string | null;
  zone: string;
  daily?: boolean;
  flag?: { state: string; note: string | null } | null;
  loading?: boolean;
  failed?: boolean;
  neverNegative?: boolean;
  spark?: boolean;
  /** The range the title names: the x-axis spans it, not just the data (§3.15). */
  domain?: { from: string; to: string };
}): ReactElement {
  if (domain) {
    const from = new Date(domain.from).getTime();
    const to = new Date(domain.to).getTime();
    points = points.filter((p) => {
      const t = new Date(p.t).getTime();
      return t >= from && t <= to;
    });
  }
  const axis = fitAxis(points.map((p) => p.v), { neverNegative });
  const t0 = domain ? new Date(domain.from).getTime() : points.length ? new Date(points[0]!.t).getTime() : 0;
  const t1 = domain ? new Date(domain.to).getTime() : points.length ? new Date(points.at(-1)!.t).getTime() : 1;
  const w = spark ? 160 : W;
  const h = spark ? 32 : H;
  const pad = spark ? { left: 0, right: 0, top: 2, bottom: 2 } : PAD;
  const x = (t: number) => pad.left + ((t - t0) / Math.max(1, t1 - t0)) * (w - pad.left - pad.right);
  const y = (v: number) => (axis ? pad.top + (1 - (v - axis.min) / (axis.max - axis.min)) * (h - pad.top - pad.bottom) : 0);
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(new Date(p.t).getTime()).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
  // Past a day the time alone is ambiguous: name the day too.
  const long = t1 - t0 > 20 * 3_600_000;
  const when = (t: number) =>
    daily ? dayText(new Date(t), zone) : long ? `${dayText(new Date(t), zone)} ${clockText(zone, new Date(t))}` : clockText(zone, new Date(t));
  const body = (
    <svg viewBox={`0 0 ${w} ${h}`} className={spark ? "spark" : "chart"} aria-hidden="true" data-muted={flag ? "true" : undefined}>
      {axis && !spark && (
        <>
          <text x={pad.left - 6} y={pad.top + 8} textAnchor="end">{formatNumber(axis.max)}</text>
          <text x={pad.left - 6} y={h - pad.bottom} textAnchor="end">{formatNumber(axis.min)}</text>
          <text x={pad.left} y={h - 4}>{when(t0)}</text>
          <text x={w - pad.right} y={h - 4} textAnchor="end">{when(t1)}</text>
          <line className="axis" x1={pad.left} y1={pad.top} x2={pad.left} y2={h - pad.bottom} />
        </>
      )}
      {points.length > 0 && <path className="series" d={path} />}
    </svg>
  );
  if (spark) return body;
  return (
    <figure className="chart-card" aria-label={title}>
      <div className="chart-head">
        <span className="chart-title">{title}</span>
        {unit && <span className="muted small">{unit}</span>}
      </div>
      {flag && (
        <p className="flag-note small">
          Flagged {flag.state}
          {flag.note ? `: ${flag.note}` : ""}
        </p>
      )}
      {loading ? (
        <div className="chart-empty muted">Loading…</div>
      ) : failed ? (
        <div className="chart-empty muted">The history could not be loaded.</div>
      ) : points.length === 0 ? (
        <div className="chart-empty muted">No readings in this range.</div>
      ) : (
        body
      )}
    </figure>
  );
}
