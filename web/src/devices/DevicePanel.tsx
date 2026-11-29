// The side panel (§3.13), opened by Space on a row or a marker, held in the address: identity,
// status and the settings behind it, any mismatch, the lead reading against its limits with a
// 30-minute sparkline, the other lead readings, every sensor, and the way to the full page.
// Escape closes it; it polls the device's readings every 10 s while open.
import { useEffect, useRef, type ReactElement } from "react";
import { Link } from "react-router-dom";
import { useDeviceLatest, useHistory, type DeviceType } from "../api/devices";
import { links } from "../links";
import { leadChannels, readingView, type Latest } from "../readings";
import { limitsOf } from "./charts";
import { isMismatch, type DeviceRow } from "./derive";
import { LimitBar } from "./LimitBar";
import { LineChart } from "./LineChart";
import { kindWords } from "./marks";
import { settingsText } from "./settings";
import { StatusIndicator, StatusLine } from "./Status";

interface Props {
  row: DeviceRow;
  type: DeviceType | undefined;
  project: { id: string; slug: string; timezone: string };
  onClose: () => void;
}

export function DevicePanel({ row, type, project, onClose }: Props): ReactElement {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [row.id]);
  const latest = useDeviceLatest(row.id);
  const now = new Date();
  const lead = type ? leadChannels(type) : [];
  const first = lead[0];
  const from = new Date(now.getTime() - 30 * 60_000).toISOString();
  const spark = useHistory(row.id, first?.key ?? "", from, now.toISOString(), first !== undefined && first.dataType !== "boolean");
  const ctx = { zone: project.timezone, now, silent: row.liveness === "silent", flags: row.flags, latest: latest.data ?? (new Map() as Map<string, Latest>) };
  const views = lead.map((c) => readingView(c, ctx));
  const top = views[0];
  const topValue = first ? latest.data?.get(first.key)?.value : undefined;
  return (
    <aside
      className="device-panel"
      aria-label={row.name}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="panel-head">
        <h2 ref={heading} tabIndex={-1}>
          {row.name}
        </h2>
        <button type="button" onClick={onClose} aria-label="Close the panel">
          ×
        </button>
      </div>
      <p className="muted small">
        {kindWords(row.kind)} · <span className="mono">{row.externalId}</span>
        {row.zone && (
          <>
            {" · "}
            <Link to={links.site(project.slug, row.zone.id)}>{row.zone.name}</Link>
          </>
        )}
      </p>
      <div>
        <StatusIndicator row={row} />
        <div className="small">
          <StatusLine row={row} zone={project.timezone} now={now} />
        </div>
        <p className="small muted">{settingsText(row)}</p>
      </div>
      {isMismatch(row) && (
        <p className="notice" role="status">
          {row.measured ? "Defrosting when its schedule says it should not." : "Not defrosting while its schedule says it should."}
        </p>
      )}
      {top && (
        <section className="lead-reading" aria-label="Lead reading">
          <div className="muted small">{top.label}</div>
          <div>
            <span className="big" data-muted={top.muted ? "true" : undefined}>
              {top.text}
            </span>
            {top.unit && <span className="muted"> {top.unit}</span>}
            {top.when && <span className="muted small"> · {top.when}</span>}
          </div>
          {typeof topValue === "number" && first && <LimitBar value={topValue} limits={limitsOf(type?.alarmRules ?? [], first.key)} />}
          {spark.data && spark.data.length > 1 && (
            <LineChart title={`${top.label} · 30 minutes`} points={spark.data} unit={null} zone={project.timezone} spark />
          )}
        </section>
      )}
      {views.length > 1 && (
        <ul className="readings">
          {views.slice(1).map((v) => (
            <li key={v.key} data-muted={v.muted ? "true" : undefined}>
              <span className="reading-label">{v.label}</span> <span className="reading-value">{v.text}</span>
              {v.unit ? <span className="reading-unit"> {v.unit}</span> : null}
            </li>
          ))}
        </ul>
      )}
      {type && type.channels.length > 0 && (
        <details>
          <summary>Every sensor</summary>
          <dl className="sensor-grid">
            {type.channels.map((c) => {
              const v = readingView(c, ctx);
              return (
                <div key={c.key} data-muted={v.muted ? "true" : undefined}>
                  <dt>{v.label}</dt>
                  <dd>
                    {v.text}
                    {v.unit ? ` ${v.unit}` : ""}
                    {v.flag ? ` · flagged ${v.flag.state}` : ""}
                  </dd>
                </div>
              );
            })}
          </dl>
        </details>
      )}
      <Link to={links.device(project.slug, row.id)}>Open the device page</Link>
    </aside>
  );
}
