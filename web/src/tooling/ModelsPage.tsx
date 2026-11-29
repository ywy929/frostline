// The device models page (§9): each type with its declarations and its reporting interval and
// overdue threshold. Changing the threshold shows how the type's devices actually report and how
// a proposed threshold would grade them, and takes a note for the change history.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactElement } from "react";
import type { DeviceType } from "../api/devices";
import { fetchAllPages } from "../api/devices";
import { INTERVALS } from "../api/queries";
import { NOTE_MAX, noteLength, noteProblem } from "../control/note";
import { refusal } from "../control/refusals";
import { durationText } from "../devices/settings";
import { useSession, useSessionStore } from "../session/SessionProvider";
import { needs, usePermissions } from "../shell/permissions";

interface Cadence {
  days: number;
  devices: number;
  medianGapSeconds: number | null;
  p95GapSeconds: number | null;
  current: { reporting: number | null; overdue: number | null; neverReported: number };
  proposed: { staleAfterSeconds: number; reporting: number | null; overdue: number | null; neverReported: number } | null;
}

function Thresholds({ type, allowed, onDone }: { type: DeviceType; allowed: boolean; onDone: () => void }): ReactElement {
  const api = useSessionStore().api;
  const tenant = useSession().tenant?.slug ?? "unknown";
  const queries = useQueryClient();
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const proposed = /^\d+$/.test(text) && Number(text) > 0 ? Number(text) : null;
  const cadence = useQuery({
    queryKey: ["cadence", tenant, type.id, proposed],
    queryFn: () => api.get<Cadence>(`/api/v1/device-types/${type.id}/cadence`, { days: 7, proposedStaleAfter: proposed ?? undefined }),
    refetchInterval: INTERVALS.slow,
  });
  const c = cadence.data;
  const noData = c !== undefined && c.medianGapSeconds === null;
  const tooLong = noteProblem(note);
  const save = async () => {
    if (proposed === null) return setProblem("Enter a whole number of seconds.");
    if (type.reportingIntervalSeconds && proposed < type.reportingIntervalSeconds) return setProblem(`It must be at least the reporting interval (${type.reportingIntervalSeconds} s).`);
    setBusy(true);
    setProblem(null);
    try {
      await api.patch(`/api/v1/device-types/${type.id}`, { staleAfterSeconds: proposed, ...(note.trim() ? { note: note.trim() } : {}) });
      // The console's type map, this page's list and the cadence read all hold the threshold.
      await Promise.all([
        queries.invalidateQueries({ queryKey: ["device-types"] }),
        queries.invalidateQueries({ queryKey: ["device-types-list"] }),
        queries.invalidateQueries({ queryKey: ["cadence", tenant, type.id] }),
      ]);
      onDone();
    } catch (e) {
      setProblem(refusal(e, "The threshold could not be saved. Try again."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="thresholds">
      {cadence.isPending ? (
        <p className="muted small">Reading how these devices report…</p>
      ) : cadence.isError && !c ? (
        <p className="notice small">How these devices report could not be read.</p>
      ) : noData ? (
        <p className="small">No readings in the last {c!.days} days: nothing to judge a threshold against.</p>
      ) : c ? (
        <p className="small">
          Readings arrive every {durationText(c.medianGapSeconds!)}; 95% within {durationText(c.p95GapSeconds!)}. Now: {c.current.reporting ?? 0} reporting, {c.current.overdue ?? 0} overdue
          {c.current.neverReported ? `, ${c.current.neverReported} never reported` : ""}.
        </p>
      ) : null}
      <label>
        Overdue after (seconds)
        <input type="number" min={1} value={text} disabled={!allowed} onChange={(e) => setText(e.target.value)} />
      </label>
      {proposed !== null && c?.proposed && !noData && (
        <p className="small" role="status">
          With {proposed} s: {c.proposed.reporting ?? 0} reporting, {c.proposed.overdue ?? 0} overdue.
        </p>
      )}
      <label className="note">
        Note (optional)
        <input type="text" value={note} disabled={!allowed} onChange={(e) => setNote(e.target.value)} />
      </label>
      <span className={`small ${tooLong ? "field-error" : "muted"}`}>{tooLong ?? `${noteLength(note)} of ${NOTE_MAX}`}</span>
      {problem && (
        <p role="alert" className="field-error">
          {problem}
        </p>
      )}
      <div className="confirm-actions">
        <button type="button" disabled={!allowed || busy || tooLong !== null} onClick={() => void save()}>
          Save
        </button>
        <button type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  );
}

export function ModelsPage(): ReactElement {
  const api = useSessionStore().api;
  const tenant = useSession().tenant?.slug ?? "unknown";
  const missing = usePermissions().missing(["hierarchy:write"]);
  const types = useQuery({ queryKey: ["device-types-list", tenant], queryFn: () => fetchAllPages<DeviceType>(api, "/api/v1/device-types"), refetchInterval: INTERVALS.slow });
  const [editing, setEditing] = useState<string | null>(null);
  if (types.isPending) {
    return (
      <section aria-busy="true">
        <h1>Device models</h1>
      </section>
    );
  }
  if (!types.data) {
    return (
      <section>
        <h1>Device models</h1>
        <p role="alert">The device models could not be loaded.</p>
        <button type="button" onClick={() => void types.refetch()}>
          Retry
        </button>
      </section>
    );
  }
  return (
    <section className="models-page">
      <h1>Device models</h1>
      {missing.length > 0 && <p className="muted small">{needs(missing)}</p>}
      {types.data.map((t) => {
        const threshold = t.staleAfterSeconds ?? (t.reportingIntervalSeconds ? 3 * t.reportingIntervalSeconds : null);
        return (
          <section key={t.id} className="card" aria-label={t.name}>
            <h2>{t.name}</h2>
            <p className="muted small">{[t.kind, t.service].filter(Boolean).join(" · ") || "No kind or service declared"}</p>
            <p className="small">
              {threshold === null
                ? "No reporting interval: not graded."
                : `${t.reportingIntervalSeconds ? `Expected every ${durationText(t.reportingIntervalSeconds)} · ` : ""}overdue after ${durationText(threshold)}${t.staleAfterSeconds ? "" : " (three intervals)"}`}
            </p>
            <ul className="readings">
              {t.channels.map((c) => (
                <li key={c.key}>
                  <span className="reading-label">{c.label || c.key}</span>
                  {c.stateWords ? ` (${c.stateWords.join(" / ")})` : c.unit ? ` (${c.unit})` : ""}
                  {t.lead.includes(c.key) ? <span className="muted small"> · leads</span> : null}
                </li>
              ))}
            </ul>
            {editing === t.id ? (
              <Thresholds type={t} allowed={missing.length === 0} onDone={() => setEditing(null)} />
            ) : (
              <button type="button" disabled={missing.length > 0} onClick={() => setEditing(t.id)}>
                Change thresholds
              </button>
            )}
          </section>
        );
      })}
    </section>
  );
}
