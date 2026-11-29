// When the data last arrived (§3.22): seconds for the first minute, then the shared relative
// format, the full time on hover. It counts from the last successful read, so a failed poll
// leaves the age growing. It keeps its own clock, so the page does not redraw every second.
import { useEffect, useState, type ReactElement } from "react";
import { formatTime } from "../time";

export function Freshness({ at, zone }: { at: number; zone: string }): ReactElement | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(t);
  }, []);
  if (!at) return null;
  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  const full = formatTime(new Date(at), zone, new Date(now));
  const text = seconds < 60 ? `${seconds} s ago` : full.text;
  return (
    <span className="freshness muted small" title={full.title}>
      Updated {text}
    </span>
  );
}
