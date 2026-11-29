// What a device shows on its panel and its page alike (§2.6, §3.13): status and the settings
// behind it, any defrost mismatch, the lead reading large against its limits with a 30-minute
// sparkline, the other lead readings, and every sensor. It polls the device's readings every
// 10 s while shown. A failed declarations read says so and offers a retry.
import type { ReactElement } from "react";
import { useDeviceLatest, useHistory, type DeviceType } from "../api/devices";
import { CommandCard } from "../control/CommandCard";
import { ServiceSwitch } from "../control/ServiceSwitch";
import { leadChannels, readingView, type Latest } from "../readings";
import { limitsOf } from "./charts";
import { isMismatch, type DeviceRow } from "./derive";
import { LimitBar } from "./LimitBar";
import { LineChart } from "./LineChart";
import type { DeclState } from "./Readings";
import { settingsText } from "./settings";
import { StatusIndicator, StatusLine } from "./Status";

interface Props {
  row: DeviceRow;
  type: DeviceType | undefined;
  zone: string;
  decl: DeclState;
  onRetry: () => void;
  /** The project's write lock: commands are refused while it holds. */
  locked: boolean;
}

export function DeviceSummary({ row, type, zone, decl, onRetry, locked }: Props): ReactElement {
  const latest = useDeviceLatest(row.id);
  const now = new Date();
  const lead = type ? leadChannels(type) : [];
  const first = lead[0];
  const spark = useHistory(row.id, first?.key ?? "", 30, first !== undefined && first.dataType !== "boolean");
  const ctx = { zone, now, silent: row.liveness === "silent", flags: row.flags, latest: latest.data ?? (new Map() as Map<string, Latest>) };
  const views = lead.map((c) => readingView(c, ctx));
  const top = views[0];
  const topValue = first ? latest.data?.get(first.key)?.value : undefined;
  return (
    <>
      <div>
        <StatusIndicator row={row} />
        <div className="small">
          <StatusLine row={row} zone={zone} now={now} />
        </div>
        <p className="small muted">{settingsText(row)}</p>
      </div>
      <ServiceSwitch row={row} />
      {isMismatch(row) && (
        <p className="notice" role="status">
          {row.measured ? "Defrosting when its schedule says it should not." : "Not defrosting while its schedule says it should."}
        </p>
      )}
      {decl === "failed" && (
        <p role="alert" className="notice">
          The readings could not be loaded.{" "}
          <button type="button" onClick={onRetry}>
            Retry
          </button>
        </p>
      )}
      {decl === "forbidden" && <p className="notice">You can see this device but not its readings.</p>}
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
            <LineChart title={`${top.label} · 30 minutes`} points={spark.data} unit={null} zone={zone} spark />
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
      {type?.commands && (
        <CommandCard
          row={row}
          commands={type.commands}
          units={new Map(type.channels.map((c) => [c.key, c.unit ?? null]))}
          locked={locked}
        />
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
    </>
  );
}
