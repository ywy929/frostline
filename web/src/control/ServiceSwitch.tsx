// Taking a device out of service or returning it (§3.17): it asks first in both directions,
// explains what it means, and takes an optional note. A poll that flips the device while the
// form is open closes the form: the question no longer stands.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import type { DeviceRow } from "../devices/derive";
import { useSessionStore } from "../session/SessionProvider";
import { needs, usePermissions } from "../shell/permissions";
import { NOTE_MAX, noteLength, noteProblem } from "./note";
import { refusal } from "./refusals";

export function ServiceSwitch({ row }: { row: DeviceRow }): ReactElement {
  const api = useSessionStore().api;
  const queries = useQueryClient();
  const missing = usePermissions().missing(["hierarchy:write"]);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const title = useId();
  const action = row.inService ? "Take out of service" : "Return to service";

  // The device changed under the form: close it.
  useEffect(() => {
    setAsking(false);
  }, [row.inService]);

  const close = () => {
    setAsking(false);
    setNote("");
    setProblem(null);
    trigger.current?.focus();
  };
  const tooLong = noteProblem(note);
  const send = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await api.patch(`/api/v1/devices/${row.id}`, { inService: !row.inService, ...(note.trim() ? { note: note.trim() } : {}) });
      await Promise.all([
        queries.invalidateQueries({ queryKey: ["site-status"] }),
        queries.invalidateQueries({ queryKey: ["changes"] }),
      ]);
      close();
    } catch (e) {
      setProblem(refusal(e, "The change could not be saved. Try again."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="service-switch">
      <button ref={trigger} type="button" disabled={missing.length > 0} onClick={() => setAsking(true)}>
        {action}
      </button>
      {missing.length > 0 && <p className="muted small">{needs(missing)}</p>}
      {asking && (
        <div className="confirm" role="dialog" aria-modal="true" aria-labelledby={title} onKeyDown={(e) => e.key === "Escape" && close()}>
          <h2 id={title}>
            {row.inService ? `Take ${row.name} out of service?` : `Return ${row.name} to service?`}
          </h2>
          <p>
            {row.inService
              ? "An out-of-service device raises no silence alarms and is left out of the tiles. Its readings are still kept."
              : "It will be graded again, and raise silence alarms if it stops reporting."}
          </p>
          <label className="note">
            Note (optional)
            <textarea value={note} rows={3} onChange={(e) => setNote(e.target.value)} />
          </label>
          <p className={`small ${tooLong ? "field-error" : "muted"}`}>
            {tooLong ?? `${noteLength(note)} of ${NOTE_MAX}`}
          </p>
          {problem && (
            <p role="alert" className="field-error">
              {problem}
            </p>
          )}
          <div className="confirm-actions">
            <button type="button" disabled={busy || tooLong !== null} onClick={() => void send()}>
              {action}
            </button>
            <button type="button" onClick={close}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
