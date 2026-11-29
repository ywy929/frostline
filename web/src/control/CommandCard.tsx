// The commands a device's type declares, sent from its panel or page (phase 5). A command shows
// sentrel's answer and then whether the device showed the change; while it is in flight the
// device's readings are read every 2 s. Without the permission, or on a locked project, the
// controls are disabled and say why.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent, type ReactElement } from "react";
import { ApiError } from "../api/client";
import { useDeviceLatest, type CommandSpec } from "../api/devices";
import { INTERVALS } from "../api/queries";
import type { DeviceRow } from "../devices/derive";
import { useSessionStore } from "../session/SessionProvider";
import { needs, usePermissions } from "../shell/permissions";
import { formatTime } from "../time";
import { commandWords, toState, useCommands as useCommandsList, type CommandOut } from "./commands";
import { lifecycle, type CommandState } from "./lifecycle";

const LOCKED = "This project is locked: commands are refused until someone with the right permission unlocks it.";

function ParamCommand({ spec, unit, disabled, onSend }: { spec: CommandSpec; unit: string | null; disabled: boolean; onSend: (params: Record<string, unknown>) => void }): ReactElement {
  const p = spec.params[0]!;
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const label = spec.name === "set_setpoint" ? `New setpoint${unit ? ` (${unit})` : ""}` : p.key;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = Number(text);
    const lo = p.min ?? -Infinity;
    const hi = p.max ?? Infinity;
    if (text.trim() === "" || !Number.isFinite(value) || value < lo || value > hi || (p.dataType === "integer" && !Number.isInteger(value))) {
      setProblem(p.min != null && p.max != null ? `Enter a value from ${p.min} to ${p.max}.` : "Enter a number.");
      return;
    }
    setProblem(null);
    onSend({ [p.key]: value });
  };
  return (
    <form className="command" onSubmit={submit}>
      <label>
        {label}
        <input type="number" inputMode="decimal" step="any" value={text} onChange={(e) => setText(e.target.value)} disabled={disabled} />
      </label>
      <button type="submit" disabled={disabled}>
        {commandWords(spec.name)}
      </button>
      {problem && <p className="field-error small">{problem}</p>}
    </form>
  );
}

export function CommandCard({ row, commands, units, locked }: { row: DeviceRow; commands: CommandSpec[]; units: ReadonlyMap<string, string | null>; locked: boolean }): ReactElement | null {
  const api = useSessionStore().api;
  const queries = useQueryClient();
  const permissions = usePermissions();
  const latest = useDeviceLatest(row.id);
  const [current, setCurrent] = useState<CommandState | null>(null);
  const [now, setNow] = useState(() => new Date());
  const missing = permissions.missing(["commands:write"]);
  const state = current ? lifecycle(current, { now, latest: latest.data ?? new Map(), intervalSeconds: row.settings?.intervalSeconds ?? null }) : null;
  const history = useCommandsList(row.id);

  // While a command is in flight, read the device (and, for an unknown outcome, its commands)
  // every 2 s and move the clock; nothing while the tab is hidden.
  useEffect(() => {
    if (!state?.live) return;
    const t = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      setNow(new Date());
      void queries.invalidateQueries({ queryKey: ["device-latest"], predicate: (q) => q.queryKey[2] === row.id });
      if (state.phase === "unknown") void history.refetch();
    }, INTERVALS.command);
    return () => window.clearInterval(t);
  }, [state?.live, state?.phase, queries, row.id]);

  // An unknown outcome is settled by the device's own commands: one of this name sent since.
  useEffect(() => {
    if (state?.phase !== "unknown" || !current?.sentAt || !history.data) return;
    const since = new Date(current.sentAt).getTime() - 10_000;
    const found = history.data.items.find((c) => c.name === current.name && new Date(c.createdAt).getTime() >= since);
    if (found) setCurrent(toState(found));
  }, [history.data, state?.phase]);

  if (commands.length === 0) return null;
  const disabled = missing.length > 0 || locked || state?.phase === "sending";
  const send = async (name: string, params: Record<string, unknown>) => {
    const sentAt = new Date();
    setCurrent({ name, params, sentAt: sentAt.toISOString() });
    setNow(sentAt);
    try {
      const out = await api.post<CommandOut>(`/api/v1/devices/${row.id}/commands`, { name, params });
      setCurrent(toState(out));
      void queries.invalidateQueries({ queryKey: ["commands"] });
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(0, "network", "Could not reach the server");
      if (err.code === "site_write_locked") void queries.invalidateQueries({ queryKey: ["projects"] });
      const detail = (err.details.errors as { msg?: string }[] | undefined)?.[0]?.msg;
      setCurrent({ name, params, sentAt: sentAt.toISOString(), sendError: { status: err.status, code: err.code, message: err.message, ...(detail ? { detail } : {}) } });
    }
  };
  return (
    <section className="commands" aria-label="Commands">
      <h3>Commands</h3>
      {missing.length > 0 && <p className="muted small">{needs(missing)}</p>}
      {missing.length === 0 && locked && <p className="notice small">{LOCKED}</p>}
      {commands.map((spec) =>
        spec.params.length === 1 && spec.params[0]!.dataType !== "boolean" ? (
          <ParamCommand key={spec.name} spec={spec} unit={units.get("control.setpoint") ?? null} disabled={disabled} onSend={(p) => void send(spec.name, p)} />
        ) : spec.params.length === 0 ? (
          <button key={spec.name} type="button" disabled={disabled} onClick={() => void send(spec.name, {})}>
            {commandWords(spec.name)}
          </button>
        ) : null,
      )}
      {current && state && (
        <p className="command-state small" role={state.phase === "rejected" || state.phase === "refused" || state.phase === "never" ? "alert" : "status"} data-phase={state.phase}>
          {commandWords(current.name, current.params)}: {state.sentence}
        </p>
      )}
    </section>
  );
}

export function CommandHistory({ deviceId, zone }: { deviceId: string; zone: string }): ReactElement {
  const q = useCommandsList(deviceId);
  return (
    <section className="card" aria-label="Command history">
      <h2>Command history</h2>
      {q.isPending ? (
        <p className="muted">Loading…</p>
      ) : q.isError ? (
        <p role="alert">
          The commands could not be loaded. <button type="button" onClick={() => void q.refetch()}>Retry</button>
        </p>
      ) : q.data.items.length === 0 ? (
        <p className="muted">No commands have been sent to this device.</p>
      ) : (
        <ul className="changes">
          {q.data.items.map((c) => {
            const outcome = c.status === "dispatched" ? "Sent." : c.status === "pending" ? "Waiting for the vendor…" : lifecycle(toState(c), { now: new Date(), latest: new Map(), intervalSeconds: null }).sentence;
            const at = formatTime(c.createdAt, zone);
            return (
              <li key={c.id}>
                <span>
                  {commandWords(c.name, c.params)}: {outcome}
                </span>
                <span className="muted small" title={at.title}>
                  {" "}
                  · {at.text} · {c.scheduleId ? "by its schedule" : "by a person"}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
