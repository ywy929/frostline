// One status indicator per row (§3.9): a dot and plain words when reporting, a filled chip only
// for trouble; the reason goes on the line below (§3.8).
import type { ReactElement } from "react";
import { formatTime } from "../time";
import { statusOf, type DeviceRow, type Status } from "./derive";

export const STATUS_WORDS: Record<Status, string> = {
  reporting: "Reporting",
  overdue: "Overdue",
  unknown: "Unknown",
  unmonitored: "Not monitored",
  out: "Out of service",
};

export function reasonText(row: Pick<DeviceRow, "livenessReason" | "lastReportAt">, extra: { pullFailures?: number | null } = {}): string | null {
  switch (row.livenessReason) {
    case "never_reported":
      return "Has never reported";
    case "feed_down":
      return extra.pullFailures ? `The vendor feed is down: ${extra.pullFailures} pulls failed in a row` : "The vendor feed is down";
    case "gateway_silent":
      return "Its gateway is silent";
    case "out_of_service":
      return "Out of service";
    case "no_expected_interval":
      // Ungraded: a device that reports anyway is not one that reports nothing.
      return row.lastReportAt ? "Not graded: its model sets no reporting interval" : "Reports nothing by design";
    default:
      return null;
  }
}

export function StatusIndicator({ row }: { row: DeviceRow }): ReactElement {
  const s = statusOf(row);
  const words = STATUS_WORDS[s];
  if (s === "out") return <span className="status status-out">{words}</span>;
  if (s === "reporting") {
    return (
      <span className="status status-ok">
        <span className="dot" aria-hidden="true" /> {words}
      </span>
    );
  }
  return <span className={`status chip chip-${s}`}>{words}</span>;
}

export function StatusLine({ row, zone, now }: { row: DeviceRow; zone: string; now: Date }): ReactElement {
  const reason = reasonText(row, { pullFailures: row.settings?.pullFailures ?? null });
  const last = row.lastReportAt ? formatTime(row.lastReportAt, zone, now) : null;
  return (
    <span className="status-line muted">
      {last ? <span title={last.title}>Last report {last.text}</span> : null}
      {last && reason ? " · " : null}
      {reason}
    </span>
  );
}
