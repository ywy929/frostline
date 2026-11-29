// The floor plan (§3.18): the same filtered list as the table, drawn on the warehouse plan in
// metres. Zones are rooms; each device is a focusable marker in its status's colour; the legend
// is the filter and its last active chip stays on. The view always shows the whole plan, so a
// poll never moves it.
import { useState, type KeyboardEvent, type ReactElement } from "react";
import type { ZonePlan } from "../api/devices";
import { STATUS_WORDS } from "./Status";
import { statusOf as statusOfRow, type DeviceRow, type Status } from "./derive";
import { markersOf, nextLegend, planNotes, STATUSES } from "./plan";

interface Props {
  rows: DeviceRow[];
  zones: ZonePlan[];
  size: { width: number; height: number } | null;
  name: string;
  legend: Status[];
  onLegend: (next: Status[]) => void;
  onOpen: (id: string) => void;
}

const R = 0.9;

export function FloorPlan({ rows, zones, size, name, legend, onLegend, onOpen }: Props): ReactElement {
  const shown = rows.filter((d) => legend.includes(statusOfRow(d)));
  const markers = markersOf(shown);
  const notes = planNotes(rows);
  // A point holding several devices lists them; one device opens straight away.
  const [point, setPoint] = useState<string | null>(null);
  const chosen = markers.find((m) => m.ids[0] === point) ?? null;
  if (!size) return <p>This project has no floor plan yet.</p>;
  const activate = (ids: string[]) => (ids.length === 1 ? onOpen(ids[0]!) : setPoint(ids[0]!));
  const key = (e: KeyboardEvent<SVGGElement>, ids: string[]) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      activate(ids);
    }
  };
  return (
    <figure className="floor-plan">
      <div className="legend" role="group" aria-label="Show on the plan">
        {STATUSES.map((s) => {
          const on = legend.includes(s);
          return (
            <button
              key={s}
              type="button"
              aria-pressed={on}
              disabled={on && legend.length === 1}
              onClick={() => onLegend(nextLegend(legend, s))}
            >
              <span className={`swatch swatch-${s}`} aria-hidden="true" /> {STATUS_WORDS[s]}
            </button>
          );
        })}
      </div>
      <svg viewBox={`0 0 ${size.width} ${size.height}`} role="group" aria-label={`Floor plan of ${name}`}>
        <rect className="plan-outline" x={0} y={0} width={size.width} height={size.height} />
        {zones.flatMap((z) =>
          z.plan
            ? [
                <g key={z.id} className="plan-zone">
                  <rect x={z.plan.x} y={z.plan.y} width={z.plan.width} height={z.plan.height} />
                  <text x={z.plan.x + 1} y={z.plan.y + 2.6}>
                    {z.name}
                  </text>
                </g>,
              ]
            : [],
        )}
        {markers.map((m) => (
          <g
            key={m.ids[0]}
            className={`marker marker-${m.status}`}
            data-faded={m.faded ? "true" : undefined}
            role="button"
            tabIndex={0}
            aria-label={
              m.ids.length === 1
                ? `${m.names[0]}, ${STATUS_WORDS[m.status]}${m.faded ? ", out of service" : ""}`
                : `${m.ids.length} devices here, the worst ${STATUS_WORDS[m.status]}`
            }
            onClick={() => activate(m.ids)}
            onKeyDown={(e) => key(e, m.ids)}
          >
            <circle cx={m.x} cy={m.y} r={m.ids.length > 1 ? R * 1.4 : R} />
            {m.ids.length > 1 && (
              <text className="marker-count" x={m.x} y={m.y + 0.6} textAnchor="middle">
                {m.ids.length}
              </text>
            )}
          </g>
        ))}
      </svg>
      {chosen && (
        <div className="point-list" role="group" aria-label="Devices at this point">
          <ul>
            {chosen.ids.map((id, i) => (
              <li key={id}>
                <button type="button" onClick={() => onOpen(id)}>
                  {chosen.names[i]}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => setPoint(null)}>
            Close
          </button>
        </div>
      )}
      <figcaption className="muted small">
        {notes.unlocated > 0 && <span>{notes.unlocated} devices have no place on the plan. </span>}
        {notes.fadedShown && <span>Out-of-service devices are faded.</span>}
      </figcaption>
    </figure>
  );
}
