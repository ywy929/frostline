// The activity view (§7.11): what devices reported that is not an alarm (doors, snapshots,
// vendor events), newest first, fifty a page, with older pages by cursor. The type and device
// filters are held in the address and sent to sentrel.
import { useQuery } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { Link } from "react-router-dom";
import { INTERVALS } from "../api/queries";
import type { DeviceRow } from "../devices/derive";
import { links } from "../links";
import { useSession, useSessionStore } from "../session/SessionProvider";
import { formatTime } from "../time";
import { useUrlState } from "../url/useUrlState";
import { useCursors } from "./alarms";

interface EventOut {
  id: string;
  deviceId: string;
  type: string;
  ts: string;
  body: Record<string, unknown>;
  source: string;
}

/** "door.open" → "Door open". */
export function eventWords(type: string): string {
  const words = type.replace(/[_.-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function ActivityView({ project, rows }: { project: { id: string; slug: string; timezone: string }; rows: DeviceRow[] }): ReactElement {
  const api = useSessionStore().api;
  const tenant = useSession().tenant?.slug ?? "unknown";
  const [url, patch] = useUrlState({ type: "", device: "" });
  // A change of filter or project starts again from the newest: a cursor belongs to its list.
  const [cursors, setCursors] = useCursors([url.type, url.device, project.id].join("|"));
  const typeOk = url.type === "" || /^[a-z][a-z0-9_.-]{0,63}$/.test(url.type);
  const cursor = cursors.at(-1) ?? null;
  const q = useQuery({
    queryKey: ["events", tenant, project.id, typeOk ? url.type : "", url.device, cursor],
    queryFn: () =>
      api.get<{ items: EventOut[]; nextCursor: string | null }>("/api/v1/events", {
        siteId: project.id,
        type: typeOk && url.type ? url.type : undefined,
        deviceId: url.device || undefined,
        cursor,
        limit: 50,
      }),
    refetchInterval: cursor === null ? INTERVALS.list : false,
  });
  const names = new Map(rows.map((d) => [d.id, d.name]));
  return (
    <div className="activity-view">
      <div className="filters">
        <label>
          Type{" "}
          <input
            type="text"
            value={url.type}
            placeholder="for example door.open"
            onChange={(e) => patch({ type: e.target.value.trim() })}
          />
        </label>
        {!typeOk && <span className="field-error small">A type is lowercase letters, digits, dots and dashes, like door.open.</span>}
        {url.device && (
          <button type="button" className="chip-toggle named-filter" onClick={() => patch({ device: "" })}>
            Device: {names.get(url.device) ?? "not in this project"} <span aria-hidden="true">×</span>
            <span className="sr-only"> (remove)</span>
          </button>
        )}
      </div>
      {q.isPending ? (
        <p className="muted" aria-busy="true">
          Loading the activity…
        </p>
      ) : q.isError && !q.data ? (
        <p role="alert">
          The activity could not be loaded. <button type="button" onClick={() => void q.refetch()}>Retry</button>
        </p>
      ) : q.data.items.length === 0 ? (
        <p>Nothing has been reported here.</p>
      ) : (
        <ul className="changes" aria-label="Activity">
          {q.data.items.map((e) => {
            const at = formatTime(e.ts, project.timezone);
            const name = names.get(e.deviceId);
            return (
              <li key={e.id}>
                <strong>{eventWords(e.type)}</strong> ·{" "}
                {name ? <Link to={links.device(project.slug, e.deviceId)}>{name}</Link> : <span className="muted">a device not in this project's list</span>}
                <span className="muted small" title={at.title}>
                  {" "}
                  · {at.text}
                </span>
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
    </div>
  );
}
