// Editing what the platform knows about a device (§3.16): name, site and place on the plan.
// Only changed fields are sent; the place is both coordinates or neither, inside the plan,
// compared at five decimals so an untouched place is not re-sent. The write lock does not
// block this: it changes the platform's records, not what the equipment does.
import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactElement } from "react";
import { useZones } from "../api/devices";
import type { DeviceRow } from "../devices/derive";
import { useSessionStore } from "../session/SessionProvider";
import { needs, usePermissions } from "../shell/permissions";
import { refusal } from "./refusals";

const same = (a: number, b: number) => Math.round(a * 1e5) === Math.round(b * 1e5);

export function EditDevice({ row, project }: { row: DeviceRow; project: { id: string; plan: { width: number; height: number } | null } }): ReactElement {
  const api = useSessionStore().api;
  const queries = useQueryClient();
  const missing = usePermissions().missing(["hierarchy:write"]);
  const zones = useZones(project.id);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(row.name);
  const [zone, setZone] = useState(row.zone?.id ?? "");
  const [x, setX] = useState(row.plan ? String(row.plan.x) : "");
  const [y, setY] = useState(row.plan ? String(row.plan.y) : "");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const start = () => {
    setName(row.name);
    setZone(row.zone?.id ?? "");
    setX(row.plan ? String(row.plan.x) : "");
    setY(row.plan ? String(row.plan.y) : "");
    setProblem(null);
    setOpen(true);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const patch: Record<string, unknown> = {};
    if (name.trim() && name.trim() !== row.name) patch.name = name.trim();
    if (zone && zone !== row.zone?.id) patch.zoneId = zone;
    const hasX = x.trim() !== "";
    const hasY = y.trim() !== "";
    if (hasX !== hasY) return setProblem("Give both coordinates, or clear both.");
    if (hasX) {
      const px = Number(x);
      const py = Number(y);
      const w = project.plan?.width ?? 10_000;
      const h = project.plan?.height ?? 10_000;
      if (!Number.isFinite(px) || !Number.isFinite(py) || px < 0 || py < 0 || px > w || py > h) {
        return setProblem(`The place must be inside the plan: x 0 to ${w}, y 0 to ${h}.`);
      }
      if (!row.plan || !same(px, row.plan.x) || !same(py, row.plan.y)) patch.plan = { x: px, y: py };
    } else if (row.plan) {
      patch.plan = null;
    }
    if (Object.keys(patch).length === 0) return setOpen(false);
    setBusy(true);
    setProblem(null);
    try {
      await api.patch(`/api/v1/devices/${row.id}`, patch);
      await Promise.all([queries.invalidateQueries({ queryKey: ["site-status"] }), queries.invalidateQueries({ queryKey: ["changes"] })]);
      setOpen(false);
    } catch (err) {
      setProblem(refusal(err, "The change could not be saved. Try again."));
    } finally {
      setBusy(false);
    }
  };
  if (!open) {
    return (
      <div className="edit-device">
        <button type="button" disabled={missing.length > 0} onClick={start}>
          Edit details
        </button>
        {missing.length > 0 && <p className="muted small">{needs(missing)}</p>}
      </div>
    );
  }
  return (
    <form className="card edit-form" aria-label="Edit details" onSubmit={(e) => void submit(e)}>
      <label>
        Name
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        Site
        <select value={zone} onChange={(e) => setZone(e.target.value)}>
          {(zones.data ?? (row.zone ? [{ id: row.zone.id, name: row.zone.name, plan: null }] : [])).map((z) => (
            <option key={z.id} value={z.id}>
              {z.name}
            </option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>Place on the plan</legend>
        <label>
          x (m)
          <input type="number" step="any" value={x} onChange={(e) => setX(e.target.value)} />
        </label>
        <label>
          y (m)
          <input type="number" step="any" value={y} onChange={(e) => setY(e.target.value)} />
        </label>
      </fieldset>
      {problem && (
        <p role="alert" className="field-error">
          {problem}
        </p>
      )}
      <div className="confirm-actions">
        <button type="submit" disabled={busy}>
          Save
        </button>
        <button type="button" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
