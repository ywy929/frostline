// The activity view (§7.11): written in Task 2.
import type { ReactElement } from "react";
import type { DeviceRow } from "../devices/derive";

export function ActivityView(_: { project: { id: string; slug: string; timezone: string }; rows: DeviceRow[] }): ReactElement {
  return <p className="muted">Activity arrives in the next step.</p>;
}
