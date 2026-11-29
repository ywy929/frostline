// The alarms view (§7.2-7.9): tabs and filters in the address and sent to sentrel (a site, a
// device or a gateway arriving with a link shows as a chip that can be removed), text matched on
// the loaded page (sentrel has no text search), fifty a page with older pages by cursor, a sort on
// the loaded page, a silent gateway gathering the alarms of the devices behind it, the flood
// banner, and acting on one alarm or several.
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { Link } from "react-router-dom";
import type { DeviceRow } from "../devices/derive";
import { links } from "../links";
import { needs, usePermissions } from "../shell/permissions";
import { SearchBox } from "../shell/SearchBox";
import { formatTime } from "../time";
import { useUrlState } from "../url/useUrlState";
import { AlarmDialog, type Action } from "./AlarmDialog";
import { SEVERITY_ORDER, TABS, floodState, kindWords, useAlarms, useCursors, useGatewaysDevices, type Alarm, type Tab } from "./alarms";
import { localMidnight } from "./zoned";

const DEFAULTS = { tab: "active", severity: "", device: "", site: "", gateway: "", from: "", to: "", q: "", sort: "recent" };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const RANK: Record<string, number> = { critical: 0, major: 1, minor: 2, warning: 3 };

const nextDay = (day: string) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

interface LineProps {
  a: Alarm;
  project: { slug: string; timezone: string };
  selected: ReadonlySet<string>;
  onSelect: (id: string) => void;
  onAct: (action: Action, alarms: Alarm[]) => void;
  canAct: boolean;
}

function AlarmLine({ a, project, selected, onSelect, onAct, canAct }: LineProps): ReactElement {
  const raised = formatTime(a.raisedAt, project.timezone);
  return (
    <li className={`alarm sev-row-${a.severity}`}>
      <input type="checkbox" aria-label={`Select the alarm on ${a.target.name}`} checked={selected.has(a.id)} onChange={() => onSelect(a.id)} />
      <div className="alarm-body">
        <div>
          <span className={`severity severity-${a.severity}`}>{cap(a.severity)}</span> <strong>{kindWords(a)}</strong> ·{" "}
          <Link to={a.target.type === "device" ? links.device(project.slug, a.target.id) : links.gateway(a.target.id)}>{a.target.name}</Link>
        </div>
        <div className="muted small">
          {a.condition ? `${a.condition} · ` : ""}raised <span title={raised.title}>{raised.text}</span>
          {a.status !== "active" ? ` · ${a.status}` : ""}
          {a.shelvedUntil ? ` until ${formatTime(a.shelvedUntil, project.timezone).text}` : ""}
          {a.acknowledgedBy ? " · acknowledged by a person" : ""}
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

/** A silent gateway's alarm with the alarms of the devices behind it. */
function GatewayGroup({ a, children, heldBack, failed, ...line }: LineProps & { children: Alarm[]; heldBack: number; failed: boolean }): ReactElement {
  return (
    <li className="alarm-group">
      <div role="group" aria-label={`${a.target.name} is silent`}>
        <ul className="alarms">
          <AlarmLine a={a} {...line} />
        </ul>
        <p className="muted small">
          {failed
            ? "The devices behind this gateway could not be read."
            : `${children.length === 0 ? "No alarms" : `${children.length} alarm${children.length === 1 ? "" : "s"}`} behind this gateway${heldBack > 0 ? `; ${heldBack} quiet device${heldBack === 1 ? "" : "s"} held back` : ""}.`}
        </p>
        {children.length > 0 && (
          <ul className="alarms children">
            {children.map((k) => (
              <AlarmLine key={k.id} {...line} a={k} />
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

export function AlarmsView({ project, rows, statusLoaded, statusFailed }: { project: { id: string; slug: string; timezone: string }; rows: DeviceRow[]; statusLoaded: boolean; statusFailed: boolean }): ReactElement {
  const [url, patch] = useUrlState(DEFAULTS);
  const missing = usePermissions().missing(["alarms:write"]);
  const canAct = missing.length === 0;
  const tab = (TABS.some((t) => t.key === url.tab) ? url.tab : "active") as Tab;
  const severity = (SEVERITY_ORDER as readonly string[]).includes(url.severity) ? url.severity : "";
  // A device filter is checked against the project's own devices before sentrel is asked.
  const foreignDevice = url.device !== "" && statusLoaded && !rows.some((d) => d.id === url.device);
  const from = url.from ? localMidnight(url.from, project.timezone) : null;
  const to = url.to ? localMidnight(nextDay(url.to), project.timezone) : null;
  const rangeProblem =
    (url.from && !from) || (url.to && !to) ? "A date is not valid and is ignored." : from && to && to <= from ? "The range ends before it starts and is ignored." : from && from.getTime() > Date.now() ? "The range starts in the future and is ignored." : null;
  const filterKey = [tab, severity, url.device, url.site, url.gateway, url.from, url.to].join("|");
  const [cursors, setCursors] = useCursors(filterKey);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => setSelected(new Set()), [filterKey]);
  const q = useAlarms(
    project.id,
    {
      tab,
      severity,
      deviceId: url.device,
      zoneId: url.site,
      gatewayId: url.gateway,
      from: !rangeProblem && from ? from.toISOString() : "",
      to: !rangeProblem && to ? to.toISOString() : "",
      cursor: cursors.at(-1) ?? null,
    },
    !foreignDevice && (url.device === "" || statusLoaded || statusFailed),
  );
  const [acting, setActing] = useState<{ action: Action; alarms: Alarm[] } | null>(null);
  const [outcome, setOutcome] = useState<{ text: string; failed: Alarm[]; action: Action } | null>(null);
  const flooding = useRef(false);
  const text = url.q.trim().toLowerCase();
  const loaded = q.data?.items ?? [];
  const items = useMemo(() => {
    const matched = loaded.filter((a) => !text || [a.target.name, a.ruleKey, a.condition ?? "", a.notes ?? ""].some((s) => s.toLowerCase().includes(text)));
    if (url.sort !== "severity") return matched;
    return [...matched].sort((a, b) => RANK[a.severity]! - RANK[b.severity]! || b.raisedAt.localeCompare(a.raisedAt));
  }, [loaded, text, url.sort]);
  const groupable = tab === "active" || tab === "acknowledged" || tab === "all";
  const gatewayAlarms = groupable ? items.filter((a) => a.kind === "gateway_silence" && (a.status === "active" || a.status === "acknowledged")) : [];
  const gatewayReads = useGatewaysDevices(gatewayAlarms.map((g) => g.target.id));
  const groups = gatewayAlarms.map((alarm, i) => ({ alarm, devices: gatewayReads[i]! }));
  const childIds = new Set<string>();
  const groupsView = groups.map((g) => {
    const ids = g.devices.data ?? new Set<string>();
    const kids = items.filter((a) => a.target.type === "device" && ids.has(a.target.id));
    for (const k of kids) childIds.add(k.id);
    return { ...g, kids, heldBack: rows.filter((d) => ids.has(d.id) && d.livenessReason === "gateway_silent").length };
  });
  const topLevel = items.filter((a) => !childIds.has(a.id));
  // Flood (§7.8): judged on the active tab's unfiltered list only; the state holds between judgements.
  const judged = tab === "active" && !text && !severity && !url.device && !url.site && !url.gateway && !url.from && !url.to && q.data !== undefined;
  if (judged) flooding.current = floodState(loaded, new Date(), flooding.current).flooding;
  const floodCount = judged ? floodState(loaded, new Date(), false).count : 0;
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
  const allSelected = items.length > 0 && items.every((a) => selected.has(a.id));
  const act = (action: Action, alarms: Alarm[]) => setActing({ action, alarms });
  const deviceName = rows.find((d) => d.id === url.device)?.name;
  const siteName = rows.find((d) => d.zone?.id === url.site)?.zone?.name;
  const line = { project, selected, onSelect: toggle, onAct: act, canAct };
  return (
    <div className="alarms-view">
      <div className="view-switch" role="group" aria-label="Alarm status">
        {TABS.map((t) => (
          <button key={t.key} type="button" aria-pressed={tab === t.key} onClick={() => patch({ tab: t.key })}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="filters">
        <SearchBox label="Search these alarms" placeholder="Search these alarms" value={url.q} onChange={(v) => patch({ q: v })} />
        <label>
          <span className="sr-only">Severity</span>
          <select value={severity} onChange={(e) => patch({ severity: e.target.value })}>
            <option value="">All severities</option>
            {SEVERITY_ORDER.map((s) => (
              <option key={s} value={s}>
                {cap(s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="sr-only">Sort</span>
          <select value={url.sort === "severity" ? "severity" : "recent"} onChange={(e) => patch({ sort: e.target.value })}>
            <option value="recent">Newest first</option>
            <option value="severity">Worst first</option>
          </select>
        </label>
        <label>
          From <input type="date" value={url.from} onChange={(e) => patch({ from: e.target.value })} />
        </label>
        <label>
          To <input type="date" value={url.to} onChange={(e) => patch({ to: e.target.value })} />
        </label>
        {url.device && (
          <button type="button" className="chip-toggle named-filter" onClick={() => patch({ device: "" })}>
            Device: {deviceName ?? "unknown"} <span aria-hidden="true">×</span>
            <span className="sr-only"> (remove)</span>
          </button>
        )}
        {url.site && (
          <button type="button" className="chip-toggle named-filter" onClick={() => patch({ site: "" })}>
            Site: {siteName ?? "unknown"} <span aria-hidden="true">×</span>
            <span className="sr-only"> (remove)</span>
          </button>
        )}
        {url.gateway && (
          <button type="button" className="chip-toggle named-filter" onClick={() => patch({ gateway: "" })}>
            Gateway <span aria-hidden="true">×</span>
            <span className="sr-only"> (remove)</span>
          </button>
        )}
      </div>
      {text && <p className="muted small">Searching the alarms on this page; sentrel has no text search.</p>}
      {rangeProblem && <p className="notice small">{rangeProblem}</p>}
      {statusFailed && !statusLoaded && <p className="notice small">The project's devices could not be read; device names and counts may be missing.</p>}
      {(held > 0 || out > 0) && (
        <p className="muted small">
          {held > 0 ? `${held} quiet device${held === 1 ? " is" : "s are"} held back behind silent gateways. ` : ""}
          {out > 0 ? `${out} out-of-service device${out === 1 ? " raises" : "s raise"} no alarms.` : ""}
        </p>
      )}
      {!canAct && <p className="muted small">{needs(missing)}</p>}
      {judged && flooding.current && (
        <p role="alert" className="notice">
          {floodCount} new alarms in the last 10 minutes. Look for a cause first: a silent gateway groups the alarms behind it. (Judged on the alarms loaded here.)
        </p>
      )}
      {outcome && (
        <p role="status" className="notice">
          {outcome.text}{" "}
          {outcome.failed.length > 0 && (
            <button type="button" onClick={() => act(outcome.action, outcome.failed)}>
              Retry the {outcome.failed.length} that failed
            </button>
          )}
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
        <>
          <label className="select-all small">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() => setSelected(allSelected ? new Set() : new Set(items.map((a) => a.id)))}
            />{" "}
            Select every alarm on this page
          </label>
          <ul className="alarms" aria-label="Alarms">
            {topLevel.map((a) => {
              const g = groupsView.find((x) => x.alarm.id === a.id);
              return g ? (
                <GatewayGroup key={a.id} a={a} {...line} heldBack={g.heldBack} failed={g.devices.isError}>
                  {g.kids}
                </GatewayGroup>
              ) : (
                <AlarmLine key={a.id} a={a} {...line} />
              );
            })}
          </ul>
        </>
      )}
      <div className="pager">
        <button type="button" disabled={cursors.length <= 1} onClick={() => setCursors((s) => s.slice(0, -1))}>
          Newer
        </button>
        <button type="button" disabled={!q.data?.nextCursor} onClick={() => q.data?.nextCursor && setCursors((s) => [...s, q.data!.nextCursor])}>
          Older
        </button>
      </div>
      {acting && (
        <AlarmDialog
          action={acting.action}
          alarms={acting.alarms}
          zone={project.timezone}
          onDone={(o) => {
            setActing(null);
            if (o) {
              setOutcome({ text: o.text, failed: o.failed, action: acting.action });
              setSelected(new Set());
            }
          }}
        />
      )}
    </div>
  );
}
