// The events page (§7.1): alarms, which need action now, and activity, which is what devices
// and vendors reported. Both views share the project's device list.
import type { ReactElement } from "react";
import { useDevicesData } from "../devices/useDevicesData";
import { useProject } from "../shell/project";
import { useUrlState } from "../url/useUrlState";
import { ActivityView } from "./ActivityView";
import { AlarmsView } from "./AlarmsView";

export function EventsPage(): ReactElement {
  const project = useProject()!;
  const [url, patch] = useUrlState({ view: "alarms" });
  const data = useDevicesData(project);
  return (
    <section className="events-page">
      <div className="page-head">
        <h1>Events</h1>
        <div className="view-switch" role="group" aria-label="View">
          <button type="button" aria-pressed={url.view !== "activity"} onClick={() => patch({ view: "alarms" })}>
            Alarms
          </button>
          <button type="button" aria-pressed={url.view === "activity"} onClick={() => patch({ view: "activity" })}>
            Activity
          </button>
        </div>
      </div>
      {url.view === "activity" ? (
        <ActivityView project={project} rows={data.rows} />
      ) : (
        <AlarmsView project={project} rows={data.rows} statusLoaded={data.status.data !== undefined} statusFailed={data.status.isError} />
      )}
    </section>
  );
}
