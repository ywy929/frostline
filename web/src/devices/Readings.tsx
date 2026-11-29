// A device's lead readings, labelled, in one cell (§3.10, §3.11). While the declarations load
// the cell says so; if they failed it says they did, never "no data".
import type { ReactElement } from "react";
import type { DeviceType } from "../api/devices";
import { leadChannels, readingView, type Latest } from "../readings";
import type { DeviceRow } from "./derive";

export type DeclState = "loading" | "failed" | "forbidden" | "ready";

export function LeadReadings({
  row,
  type,
  latest,
  decl,
  zone,
  now,
}: {
  row: DeviceRow;
  type: DeviceType | undefined;
  latest: ReadonlyMap<string, Latest> | undefined;
  decl: DeclState;
  zone: string;
  now: Date;
}): ReactElement {
  if (decl === "loading") return <span className="muted" aria-label="Readings loading">…</span>;
  if (decl !== "ready") return <span className="muted">Not loaded</span>;
  if (!type) return <span className="muted">–</span>;
  const ctx = { zone, now, silent: row.liveness === "silent", flags: row.flags, latest: latest ?? new Map() };
  const views = leadChannels(type).map((c) => readingView(c, ctx));
  if (views.length === 0) return <span className="muted">–</span>;
  return (
    <ul className="readings">
      {views.map((v) => (
        <li key={v.key} data-muted={v.muted ? "true" : undefined}>
          <span className="reading-label">{v.label}</span>{" "}
          <span className="reading-value">{v.text}</span>
          {v.unit ? <span className="reading-unit"> {v.unit}</span> : null}
          {v.when ? <span className="reading-when"> · {v.when}</span> : null}
          {v.flag ? (
            <span className="flag" title={v.flag.note ?? undefined} aria-label={`Flagged ${v.flag.state}${v.flag.note ? `: ${v.flag.note}` : ""}`}>
              {" "}
              ⚑
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
