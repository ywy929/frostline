// One behaviour for every confirmation (§12.8): it takes focus when it opens, keeps Tab inside,
// takes Escape before any surrounding panel sees it, and hands focus back to whatever opened it.
import { useEffect, useId, useRef, type KeyboardEvent, type ReactElement, type ReactNode } from "react";

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

export function ConfirmBox({
  title,
  onCancel,
  canCancel = true,
  className,
  children,
}: {
  title: ReactNode;
  onCancel: () => void;
  /** False while an action runs: the box cannot be dismissed mid-action. */
  canCancel?: boolean;
  className?: string;
  children: ReactNode;
}): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const first = box.current?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? box.current)?.focus();
    return () => {
      if (opener && document.contains(opener)) opener.focus();
    };
  }, []);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      if (canCancel) onCancel();
      return;
    }
    if (e.key !== "Tab" || !box.current) return;
    const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (items.length === 0) return;
    const first = items[0]!;
    const last = items.at(-1)!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  return (
    <div ref={box} className={`confirm${className ? ` ${className}` : ""}`} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} onKeyDown={onKey}>
      <h2 id={id}>{title}</h2>
      {children}
    </div>
  );
}
