// The alarms view (§7.2-7.9): tabs and filters in the address and sent to sentrel, text matched
// on the loaded page (sentrel has no text search), a gateway's silence grouping the alarms behind
// it, the flood banner, and acting on one alarm or several.
import { useMemo, useRef, useState, type ReactElement } from "react";
import { Link } from "react-router-dom";
import type { DeviceRow } from "../devices/derive";
import { links } from "../links";
import { needs, usePermissions } from "../shell/permissions";
import { formatTime } from "../time";
import { useUrlState } from "../url/useUrlState";
import { AlarmDialog, type Action } from "./AlarmDialog";
import { SEVERITY_ORDER, TABS, floodState, kindWords, useAlarms, useGatewayChildren, type Alarm, type Tab } from "./alarms";
import { localMidnight } from "./zoned";

const DEFAULTS = { tab: "active", severity: "", device: "", from: "", to: "", q: "" };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function AlarmLine({ a, project, selected, onSelect, onAct, canAct }: { a: Alarm; project: { slug: string; timezone: string }; selected: boolean; onSelect: () => void; onAct: (action: Action, alarms: Alarm[]) => void; canAct: boolean }): ReactElement {
  const raised = formatTime(a.raisedAt, project.timezone);
  return (
    <li className={`alarm sev-row-${a.severity}`}>
      <input type="checkbox" aria-label={`Select the alarm on ${a.target.name}`} checked={selected} onChange={onSelect} />
      <div className="alarm-body">
        <div>
          <span className={`severity severity-${a.severity}`}>{cap(a.severity)}</span> <strong>{kindWords(a)}</strong> ·{" "}
          <Link to={a.target.type === "device" ? links.device(project.slug, a.target.id) : links.gateway(a.target.id)}>{a.target.name}</Link>
        </div>
        <div className="muted small">
          {a.condition ? `${a.condition} · ` : ""}raised <span title={raised.title}>{raised.text}</span>
          {a.status !== "active" ? ` · ${a.status}` : ""}
          {a.shelvedUntil ? ` until ${formatTime(a.shelvedUntil, project.timezone).text}` : ""}
        </div>
        {a.notes && <div className="small">{a.notes}</div>}
      </div>
      <div className="alarm-actions">
        {a.status === "active" && (
          <button type="button" disabled={!canAct} onClick={() => onAct("acknowledge", [a])}>
            Acknowledge
          </button>
        )}
        {(a.status === "active" || a.status === "acknowledged") && (
          <>
            <button type="button" disabled={!canAct} onClick={() => onAct("clear", [a])}>
              Clear
            </button>
            <button type="button" disabled={!canAct} onClick={() => onAct("shelve", [a])}>
              Shelve
            </button>
          </>
        )}
        {a.status === "shelved" && (
          <button type="button" disabled={!canAct} onClick={() => onAct("unshelve", [a])}>
            Unshelve
          </button>
        )}
      </div>
    </li>
  );
}

function GatewayGroup({ a, project, ...rest }: { a: Alarm; project: { id: string; slug: string; timezone: string }; selected: ReadonlySet<string>; onSelect: (id: string) => void; onAct: (action: Action, alarms: Alarm[]) => void; canAct: boolean }): ReactElement {
  const children = useGatewayChildren(project.id, a.target.id);
  const kids = (children.data?.items ?? []).filter((c) => c.id !== a.id);
  return (
    <li className="alarm-group">
      <div role="group" aria-label={`${a.target.name} is silent`}>
        <ul className="alarms">
          <AlarmLine a={a} project={project} selected={rest.selected.has(a.id)} onSelect={() => rest.onSelect(a.id)} onAct={rest.onAct} canAct={rest.canAct} />
        </ul>
        <p className="muted small">
          {children.isPending ? "Reading the alarms behind it…" : kids.length === 0 ? "No other alarms behind this gateway." : `${kids.length} alarm${kids.length === 1 ? "" : "s"} behind this gateway:`}
        </p>
        {kids.length > 0 && (
          <ul className="alarms children">
            {kids.map((k) => (
              <AlarmLine key={k.id} a={k} project={project} selected={rest.selected.has(k.id)} onSelect={() => rest.onSelect(k.id)} onAct={rest.onAct} canAct={rest.canAct} />
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

export function AlarmsView({ project, rows, statusLoaded }: { project: { id: string; slug: string; timezone: string }; rows: DeviceRow[]; statusLoaded: boolean }): ReactElement {
  const [url, patch] = useUrlState(DEFAULTS);
  const canAct = usePermissions().missing(["alarms:write"]).length === 0;
  const missing = usePermissions().missing(["alarms:write"]);
  const tab = (TABS.some((t) => t.key === url.tab) ? url.tab : "active") as Tab;
  const foreignDevice = url.device !== "" && statusLoaded && !rows.some((d) => d.id === url.device);
  const from = url.from ? localMidnight(url.from, project.timezone) : null;
  const toDay = url.to ? localMidnight(url.to, project.timezone) : null;
  const to = toDay ? new Date(toDay.getTime() + 86_400_000) : null; // inclusive of the last day
  const rangeProblem = (url.from && !from) || (url.to && !to) ? "A date is not valid and is ignored." : from && to && to <= from ? "The range ends before it starts and is ignored." : from && from.getTime() > Date.now() ? "The range starts in the future and is ignored." : null;
  const q = useAlarms(
    project.id,
    { tab, severity: url.severity, deviceId: url.device, from: !rangeProblem && from ? from.toISOString() : "", to: !rangeProblem && to ? to.toISOString() : "" },
    statusLoaded && !foreignDevice,
  );
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [acting, setActing] = useState<{ action: Action; alarms: Alarm[] } | null>(null);
  const [outcome, setOutcome] = useState<string | null>(null);
  const flooding = useRef(false);
  const text = url.q.trim().toLowerCase();
  const items = useMemo(
    () => (q.data?.items ?? []).filter((a) => !text || [a.target.name, a.ruleKey, a.condition ?? "", a.notes ?? ""].some((s) => s.toLowerCase().includes(text))),
    [q.data, text],
  );
  const flood = tab === "active" && !text ? floodState(q.data?.items ?? [], new Date(), flooding.current) : { flooding: false, count: 0 };
  flooding.current = flood.flooding;
  const held = rows.filter((d) => d.livenessReason === "gateway_silent").length;
  const out = rows.filter((d) => !d.inService).length;
  const chosen = items.filter((a) => selected.has(a.id));
  const toAck = chosen.filter((a) => a.status === "active");
  const toClear = chosen.filter((a) => a.status === "active" || a.status === "acknowledged");
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const act = (action: Action, alarms: Alarm[]) => setActing({ action, alarms });
  return (
    <div className="alarms-view">
      <div role="tablist" aria-label="Alarm status" className="view-switch">
        {TABS.map((t) => (
          <button key={t.key} role="tab" type="button" aria-selected={tab === t.key} onClick={() => { setSelected(new Set()); patch({ tab: t.key }); }}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="filters">
        <label className="search">
          <span className="sr-only">Search these alarms</span>
          <input type="search" placeholder="Search these alarms" value={url.q} onChange={(e) => patch({ q: e.target.value })} />
        </label>
        <label>
          <span className="sr-only">Severity</span>
          <select value={url.severity} onChange={(e) => patch({ severity: e.target.value })}>
            <option value="">All severities</option>
            {SEVERITY_ORDER.map((s) => (
              <option key={s} value={s}>
                {cap(s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          From <input type="date" value={url.from} onChange={(e) => patch({ from: e.target.value })} />
        </label>
        <label>
          To <input type="date" value={url.to} onChange={(e) => patch({ to: e.target.value })} />
        </label>
      </div>
      {text && <p className="muted small">Searching the alarms on this page; sentrel has no text search.</p>}
      {rangeProblem && <p className="notice small">{rangeProblem}</p>}
      {(held > 0 || out > 0) && (
        <p className="muted small">
          {held > 0 ? `${held} quiet device${held === 1 ? " is" : "s are"} held back behind silent gateways. ` : ""}
          {out > 0 ? `${out} out-of-service device${out === 1 ? " raises" : "s raise"} no alarms.` : ""}
        </p>
      )}
      {!canAct && <p className="muted small">{needs(missing)}</p>}
      {flood.flooding && (
        <p role="alert" className="notice">
          {flood.count} new alarms in the last 10 minutes. Look for a cause first: a silent gateway groups the alarms behind it. (Judged on the alarms loaded here.)
        </p>
      )}
      {outcome && (
        <p role="status" className="notice">
          {outcome}
        </p>
      )}
      {chosen.length > 0 && (
        <section className="selection" aria-label="Selection">
          <span>{chosen.length} selected</span>
          <button type="button" disabled={!canAct || toAck.length === 0} onClick={() => act("acknowledge", toAck)}>
            Acknowledge {toAck.length}
          </button>
          <button type="button" disabled={!canAct || toClear.length === 0} onClick={() => act("clear", toClear)}>
            Clear {toClear.length}
          </button>
          <button type="button" onClick={() => setSelected(new Set())}>
            Clear the selection
          </button>
        </section>
      )}
      {foreignDevice ? (
        <p>
          That device does not belong to this project.{" "}
          <button type="button" onClick={() => patch({ device: "" })}>
            Show all devices
          </button>
        </p>
      ) : q.isPending ? (
        <p className="muted" aria-busy="true">
          Loading the alarms…
        </p>
      ) : q.isError && !q.data ? (
        <p role="alert">
          The alarms could not be loaded. <button type="button" onClick={() => void q.refetch()}>Retry</button>
        </p>
      ) : items.length === 0 ? (
        <p>{text ? "No alarm on this page matches." : "No alarms here."}</p>
      ) : (
        <ul className="alarms" aria-label="Alarms">
          {items.map((a) =>
            a.kind === "gateway_silence" ? (
              <GatewayGroup key={a.id} a={a} project={project} selected={selected} onSelect={toggle} onAct={act} canAct={canAct} />
            ) : (
              <AlarmLine key={a.id} a={a} project={project} selected={selected.has(a.id)} onSelect={() => toggle(a.id)} onAct={act} canAct={canAct} />
            ),
          )}
        </ul>
      )}
      {acting && (
        <AlarmDialog
          action={acting.action}
          alarms={acting.alarms}
          zone={project.timezone}
          onDone={(o) => {
            setActing(null);
            if (o) {
              setOutcome(o);
              setSelected(new Set());
            }
          }}
        />
      )}
    </div>
  );
}
