// The floor plan (§3.18): the same filtered list as the table, drawn on the warehouse plan in
// metres. Zones are rooms; each device is a focusable marker in its status's colour; the legend
// is the filter and its last active chip stays on. The view always shows the whole plan, so a
// poll never moves it.
import type { KeyboardEvent, ReactElement } from "react";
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
  if (!size) return <p>This project has no floor plan yet.</p>;
  const key = (e: KeyboardEvent<SVGGElement>, id: string) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen(id);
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
            key={m.id}
            className={`marker marker-${m.status}`}
            data-faded={m.faded ? "true" : undefined}
            role="button"
            tabIndex={0}
            aria-label={`${m.name}, ${STATUS_WORDS[m.status]}${m.faded ? ", out of service" : ""}`}
            onClick={() => onOpen(m.id)}
            onKeyDown={(e) => key(e, m.id)}
          >
            <circle cx={m.x} cy={m.y} r={R} />
          </g>
        ))}
      </svg>
      <figcaption className="muted small">
        {notes.unlocated > 0 && <span>{notes.unlocated} devices have no place on the plan. </span>}
        {notes.fadedShown && <span>Out-of-service devices are faded.</span>}
      </figcaption>
    </figure>
  );
}
