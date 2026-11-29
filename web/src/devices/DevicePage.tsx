// The device page (§3.15): status and settings, the chart range (one of four presets, in the
// address), any number of numeric sensors each drawn as its own titled chart (the selection
// never goes empty), the sensors' flags, and the change history fifty a page.
import { useState, type ReactElement } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useAggregate, useChanges, useHistory, type ChangeRow, type DeviceType } from "../api/devices";
import { links } from "../links";
import { leadChannels, type ChannelDecl } from "../readings";
import { useProject } from "../shell/project";
import { usePageTitle } from "../shell/usePageTitle";
import { formatTime } from "../time";
import { useUrlState } from "../url/useUrlState";
import { RANGES, rangeOf, type RangeKey } from "./charts";
import type { DeviceRow } from "./derive";
import { LineChart } from "./LineChart";
import { kindWords } from "./marks";
import { CommandHistory } from "../control/CommandCard";
import { EditDevice } from "../control/EditDevice";
import { SensorQuality } from "../control/SensorQuality";
import { DeviceSummary } from "./DeviceSummary";
import type { DeclState } from "./Readings";
import { useDevicesData } from "./useDevicesData";

const numeric = (c: ChannelDecl) => c.dataType === "number" || c.dataType === "integer";

function ChartCard({ row, channel, range, project }: { row: DeviceRow; channel: ChannelDecl; range: RangeKey; project: { id: string; timezone: string } }): ReactElement {
  const r = rangeOf(range, new Date());
  const raw = useHistory(row.id, channel.key, 30, r.bucket === null);
  const agg = useAggregate(project.id, row.id, channel.key, r.bucket ?? "hour", r.from, r.to, r.bucket !== null);
  const q = r.bucket === null ? raw : agg;
  const label = channel.label || channel.key;
  const flag = row.flags.find((f) => f.channelKey === channel.key) ?? null;
  return (
    <LineChart
      title={`${label} · ${RANGES.find((x) => x.key === range)!.label}`}
      points={q.data ?? []}
      unit={channel.unit ?? null}
      zone={project.timezone}
      daily={r.bucket === "day"}
      flag={flag}
      domain={{ from: r.from, to: r.to }}
      loading={q.isPending}
      failed={q.isError}
      neverNegative={channel.runningTotal === true || channel.quantity === "energy" || channel.quantity === "power"}
    />
  );
}

const FIELD: Record<string, string> = { inService: "In service", name: "Name", zoneId: "Site", plan: "Place on the plan" };

function valueText(v: unknown): string {
  if (v === null || v === undefined) return "–";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (typeof v === "object") return "set";
  return String(v);
}

function History({ deviceId, zone, zoneNames, labels }: { deviceId: string; zone: string; zoneNames: ReadonlyMap<string, string>; labels: ReadonlyMap<string, string> }): ReactElement {
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const q = useChanges(deviceId, cursors.at(-1) ?? null);
  return (
    <section className="card" aria-label="Change history">
      <h2>Change history</h2>
      {q.isPending ? (
        <p className="muted">Loading…</p>
      ) : q.isError ? (
        <p role="alert">
          The change history could not be loaded. <button type="button" onClick={() => void q.refetch()}>Retry</button>
        </p>
      ) : q.data.items.length === 0 ? (
        <p className="muted">Nothing has been changed yet.</p>
      ) : (
        <ul className="changes">
          {q.data.items.map((c: ChangeRow) => {
            const at = formatTime(c.at, zone);
            const what = c.entity === "channel_flag" ? `Flag on ${labels.get(c.field) ?? "a sensor"}` : (FIELD[c.field] ?? "A setting");
            const show = (v: unknown) => (c.field === "zoneId" && typeof v === "string" ? (zoneNames.get(v) ?? "another site") : valueText(v));
            return (
              <li key={c.id}>
                <span>
                  {what}: {show(c.before)} → {show(c.after)}
                </span>
                <span className="muted small" title={at.title}>
                  {" "}
                  · {at.text} · by a {c.actor.kind === "user" ? "person" : "service key"}
                </span>
                {c.note && <div className="small">{c.note}</div>}
              </li>
            );
          })}
        </ul>
      )}
      <div className="pager">
        <button type="button" disabled={cursors.length <= 1} onClick={() => setCursors((s) => s.slice(0, -1))}>
          Newer
        </button>
        <button type="button" disabled={!q.data?.nextCursor} onClick={() => q.data?.nextCursor && setCursors((s) => [...s, q.data!.nextCursor])}>
          Older
        </button>
      </div>
    </section>
  );
}

interface DetailProps {
  row: DeviceRow;
  type: DeviceType | undefined;
  rows: readonly DeviceRow[];
  decl: DeclState;
  onRetry: () => void;
}

function Detail({ row, type, rows, decl, onRetry }: DetailProps): ReactElement {
  const project = useProject()!;
  const location = useLocation();
  usePageTitle(row.name);
  // Back to the list exactly as it was left (§2.6), when the page was reached from it.
  const list = (location.state as { list?: string } | null)?.list ?? links.project(project.slug, "devices");
  const zoneNames = new Map(rows.flatMap((d) => (d.zone ? [[d.zone.id, d.zone.name] as const] : [])));
  const labels = new Map((type?.channels ?? []).map((c) => [c.key, c.label || c.key]));
  const charted = (type?.channels ?? []).filter(numeric);
  const fallback = (type ? leadChannels(type) : []).filter(numeric)[0] ?? charted[0];
  const [url, patch] = useUrlState({ range: "24h", ch: fallback?.key ?? "" });
  const range = (RANGES.some((r) => r.key === url.range) ? url.range : "24h") as RangeKey;
  const chosen = url.ch.split(",").filter((k) => charted.some((c) => c.key === k));
  const selected = chosen.length > 0 ? chosen : fallback ? [fallback.key] : [];
  const toggle = (key: string) => {
    const next = selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key];
    if (next.length > 0) patch({ ch: next.join(",") });
  };
  const now = new Date();
  return (
    <section className="device-page">
      <p className="small">
        <Link to={list}>Devices</Link>
      </p>
      <h1>{row.name}</h1>
      <p className="muted small">
        {kindWords(row.kind)} · <span className="mono">{row.externalId}</span>
        {row.zone && (
          <>
            {" · "}
            <Link to={links.site(project.slug, row.zone.id)}>{row.zone.name}</Link>
          </>
        )}
      </p>
      <div className="card summary-card">
        <DeviceSummary row={row} type={type} zone={project.timezone} decl={decl} onRetry={onRetry} locked={project.writeLocked} />
      </div>
      <div className="chart-controls">
        <div className="view-switch" role="group" aria-label="Range">
          {RANGES.map((r) => (
            <button key={r.key} type="button" aria-pressed={range === r.key} onClick={() => patch({ range: r.key })}>
              {r.label}
            </button>
          ))}
        </div>
        {charted.length > 0 && (
          <div className="chips" role="group" aria-label="Sensors">
            {charted.map((c) => {
              const on = selected.includes(c.key);
              return (
                <button
                  key={c.key}
                  type="button"
                  className="chip-toggle"
                  aria-pressed={on}
                  disabled={on && selected.length === 1}
                  onClick={() => toggle(c.key)}
                >
                  {c.label || c.key}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div className="charts">
        {selected.map((key) => (
          <ChartCard key={key} row={row} channel={charted.find((c) => c.key === key)!} range={range} project={project} />
        ))}
      </div>
      <EditDevice key={row.id} row={row} project={project} />
      <CommandHistory deviceId={row.id} zone={project.timezone} />
      <SensorQuality row={row} type={type} />
      <History key={row.id} deviceId={row.id} zone={project.timezone} zoneNames={zoneNames} labels={labels} />
    </section>
  );
}

export function DevicePage(): ReactElement {
  const project = useProject()!;
  const { deviceId } = useParams();
  const data = useDevicesData(project);
  if (data.status.isPending) return <section aria-busy="true" />;
  if (data.status.data === undefined) {
    return (
      <section>
        <h1>Device</h1>
        <p role="alert">The device could not be loaded.</p>
        <button type="button" onClick={() => void data.status.refetch()}>
          Retry
        </button>
      </section>
    );
  }
  const row = data.rows.find((d) => d.id === deviceId);
  if (!row) {
    return (
      <section>
        <h1>No such device</h1>
        <p>
          <Link to={links.project(project.slug, "devices")}>Back to the devices</Link>
        </p>
      </section>
    );
  }
  return <Detail key={row.id} row={row} type={data.types.get(row.typeId)} rows={data.rows} decl={data.decl} onRetry={data.retryReadings} />;
}
