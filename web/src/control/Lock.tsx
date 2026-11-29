// The project's write lock (phase 5): a label for everyone, a control for those who may arm
// (control:arm). Changing it asks first, says what it means, and lists the lock's recent changes.
// The lock refuses commands only: edits, flags and the in-service switch still go through.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import type { Project } from "../api/hierarchy";
import { useSession, useSessionStore } from "../session/SessionProvider";
import { usePermissions } from "../shell/permissions";
import { formatTime } from "../time";

interface LockEvent {
  id: string;
  lockedAfter: boolean;
  changedByUserId: string | null;
  createdAt: string;
}

function History({ project }: { project: Project }): ReactElement {
  const api = useSessionStore().api;
  const tenant = useSession().tenant?.slug ?? "unknown";
  const q = useQuery({
    queryKey: ["lock-events", tenant, project.id],
    queryFn: () => api.get<{ items: LockEvent[] }>(`/api/v1/sites/${project.id}/write-lock-events`, { limit: 5 }),
  });
  if (q.isPending) return <p className="muted small">Loading the lock's history…</p>;
  if (q.isError) return <p className="muted small">The lock's history could not be loaded.</p>;
  if (q.data.items.length === 0) return <p className="muted small">The lock has not been changed yet.</p>;
  return (
    <ul className="changes small">
      {q.data.items.map((e) => {
        const at = formatTime(e.createdAt, project.timezone);
        return (
          <li key={e.id} title={at.title}>
            {e.lockedAfter ? "Locked" : "Unlocked"} {at.text} by {e.changedByUserId ? "a person" : "a service key"}
          </li>
        );
      })}
    </ul>
  );
}

export function LockControl({ project }: { project: Project }): ReactElement {
  const api = useSessionStore().api;
  const queries = useQueryClient();
  const permissions = usePermissions();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  const title = useId();
  const label = (
    <span className="lock" data-locked={project.writeLocked}>
      {project.writeLocked ? "Locked" : "Unlocked"}
    </span>
  );
  useEffect(() => {
    if (asking) confirm.current?.focus();
  }, [asking]);
  if (permissions.missing(["control:arm"]).length > 0) return label;
  const next = !project.writeLocked;
  const close = () => {
    setAsking(false);
    trigger.current?.focus();
  };
  const change = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await api.put(`/api/v1/sites/${project.id}/write-lock`, { locked: next });
      await queries.invalidateQueries({ queryKey: ["projects"] });
      await queries.invalidateQueries({ queryKey: ["lock-events"] });
      close();
    } catch {
      setProblem("The lock could not be changed. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="lock-control">
      {label}
      <button ref={trigger} type="button" onClick={() => setAsking(true)}>
        {project.writeLocked ? "Unlock" : "Lock"}
      </button>
      {asking && (
        <div
          className="confirm"
          role="dialog"
          aria-modal="true"
          aria-labelledby={title}
          onKeyDown={(e) => e.key === "Escape" && close()}
        >
          <h2 id={title}>
            {next ? "Lock" : "Unlock"} {project.name}?
          </h2>
          <p>
            {next
              ? "Commands to its devices will be refused until it is unlocked. Edits, sensor flags and service changes still go through."
              : "Commands to its devices will be sent again."}
          </p>
          <History project={project} />
          {problem && (
            <p role="alert" className="field-error">
              {problem}
            </p>
          )}
          <div className="confirm-actions">
            <button ref={confirm} type="button" disabled={busy} onClick={() => void change()}>
              {next ? "Lock the project" : "Unlock the project"}
            </button>
            <button type="button" onClick={close}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </span>
  );
}
