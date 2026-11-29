// The side panel (§3.13), opened from a row or a marker and held in the address. Beside the
// page on wide screens; below 1024 px it covers the page, so there it is a dialog that keeps
// focus inside. Escape closes it; the list hands focus back to the row that opened it.
import { useEffect, useRef, type KeyboardEvent, type ReactElement } from "react";
import { Link, useLocation } from "react-router-dom";
import type { DeviceType } from "../api/devices";
import { links } from "../links";
import { useMedia } from "../shell/useMedia";
import type { DeviceRow } from "./derive";
import { DeviceSummary } from "./DeviceSummary";
import { kindWords } from "./marks";
import type { DeclState } from "./Readings";

interface Props {
  row: DeviceRow;
  type: DeviceType | undefined;
  project: { id: string; slug: string; timezone: string; writeLocked: boolean };
  decl: DeclState;
  onRetry: () => void;
  onClose: () => void;
}

const FOCUSABLE = 'a[href], button:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

export function DevicePanel({ row, type, project, decl, onRetry, onClose }: Props): ReactElement {
  const box = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const location = useLocation();
  const narrow = useMedia("(max-width: 1023px)");
  useEffect(() => heading.current?.focus(), [row.id]);
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab" || !narrow || !box.current) return;
    const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (items.length === 0) return;
    const first = items[0]!;
    const last = items.at(-1)!;
    if (e.shiftKey && (document.activeElement === first || document.activeElement === heading.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  const list = `${location.pathname}${location.search}`;
  return (
    <aside
      ref={box}
      className="device-panel"
      aria-label={row.name}
      {...(narrow ? { role: "dialog", "aria-modal": true } : {})}
      onKeyDown={onKey}
    >
      <div className="panel-head">
        <h2 ref={heading} tabIndex={-1}>
          {row.name}
        </h2>
        <button type="button" onClick={onClose} aria-label="Close the panel">
          ×
        </button>
      </div>
      <p className="muted small">
        {kindWords(row.kind)} · <span className="mono">{row.externalId}</span>
        {row.zone && (
          <>
            {" · "}
            <Link to={links.site(project.slug, row.zone.id)}>{row.zone.name}</Link>
          </>
        )}
      </p>
      <DeviceSummary key={row.id} row={row} type={type} zone={project.timezone} decl={decl} onRetry={onRetry} locked={project.writeLocked} />
      <Link to={links.device(project.slug, row.id)} state={{ list }}>
        Open the device page
      </Link>
    </aside>
  );
}
