// The sensor-quality list (§3.17): every sensor of the device with its flag, set, edited or
// cleared with a note, the error on the row it belongs to. A flag on a sensor the model no
// longer declares is still listed, so it can be cleared.
import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactElement } from "react";
import type { DeviceType } from "../api/devices";
import type { DeviceRow } from "../devices/derive";
import type { Flag } from "../readings";
import { useSessionStore } from "../session/SessionProvider";
import { needs, usePermissions } from "../shell/permissions";
import { noteProblem } from "./note";
import { refusal } from "./refusals";

const STATE_WORDS = { faulty: "Faulty", uncalibrated: "Uncalibrated" } as const;

function Row({ deviceId, label, channelKey, flag, stale, allowed }: { deviceId: string; label: string; channelKey: string; flag: Flag | undefined; stale: boolean; allowed: boolean }): ReactElement {
  const api = useSessionStore().api;
  const queries = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [state, setState] = useState<Flag["state"]>(flag?.state ?? "faulty");
  const [note, setNote] = useState(flag?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const refresh = () =>
    Promise.all([queries.invalidateQueries({ queryKey: ["site-status"] }), queries.invalidateQueries({ queryKey: ["changes"] })]);
  const write = async (call: () => Promise<unknown>, fallback: string) => {
    setBusy(true);
    setProblem(null);
    try {
      await call();
      await refresh();
      setEditing(false);
    } catch (e) {
      setProblem(refusal(e, fallback));
    } finally {
      setBusy(false);
    }
  };
  const url = `/api/v1/devices/${deviceId}/flags/${encodeURIComponent(channelKey)}`;
  const tooLong = noteProblem(note);
  return (
    <tr aria-label={stale ? `${label} · no longer declared` : label}>
      <th scope="row">
        {label}
        {stale && <span className="muted small"> · no longer declared</span>}
      </th>
      <td>{flag ? `${STATE_WORDS[flag.state]}${flag.note ? `: ${flag.note}` : ""}` : <span className="muted">Not flagged</span>}</td>
      <td>
        {editing ? (
          <div className="flag-form">
            <label>
              State
              <select value={state} onChange={(e) => setState(e.target.value as Flag["state"])}>
                <option value="faulty">Faulty</option>
                <option value="uncalibrated">Uncalibrated</option>
              </select>
            </label>
            <label>
              Note
              <input type="text" value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            {tooLong && <span className="field-error small">{tooLong}</span>}
            <button
              type="button"
              disabled={busy || tooLong !== null}
              onClick={() => void write(() => api.put(url, { state, note: note.trim() || null }), "The flag could not be saved. Try again.")}
            >
              Save
            </button>
            <button type="button" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        ) : (
          <div className="flag-actions">
            {!stale && (
              <button
                type="button"
                disabled={!allowed}
                onClick={() => {
                  setState(flag?.state ?? "faulty");
                  setNote(flag?.note ?? "");
                  setProblem(null);
                  setEditing(true);
                }}
              >
                {flag ? "Edit" : "Flag"}
              </button>
            )}
            {flag && (
              <button type="button" disabled={!allowed || busy} onClick={() => void write(() => api.del(url), "The flag could not be cleared. Try again.")}>
                Clear
              </button>
            )}
          </div>
        )}
        {problem && (
          <p role="alert" className="field-error small">
            {problem}
          </p>
        )}
      </td>
    </tr>
  );
}

export function SensorQuality({ row, type }: { row: DeviceRow; type: DeviceType | undefined }): ReactElement {
  const missing = usePermissions().missing(["hierarchy:write"]);
  const declared = new Set((type?.channels ?? []).map((c) => c.key));
  const flags = new Map(row.flags.map((f) => [f.channelKey, f]));
  // Without the declarations nothing can be called undeclared: flags are listed as they are.
  const stale = type ? row.flags.filter((f) => !declared.has(f.channelKey)) : row.flags;
  return (
    <section className="card" aria-label="Sensor quality">
      <h2>Sensor quality</h2>
      {missing.length > 0 && <p className="muted small">{needs(missing)}</p>}
      <table className="quality">
        <thead>
          <tr>
            <th scope="col">Sensor</th>
            <th scope="col">Flag</th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {(type?.channels ?? []).map((c) => (
            <Row key={c.key} deviceId={row.id} label={c.label || c.key} channelKey={c.key} flag={flags.get(c.key)} stale={false} allowed={missing.length === 0} />
          ))}
          {stale.map((f) => (
            <Row key={f.channelKey} deviceId={row.id} label={f.channelKey} channelKey={f.channelKey} flag={f} stale={type !== undefined} allowed={missing.length === 0} />
          ))}
        </tbody>
      </table>
    </section>
  );
}
