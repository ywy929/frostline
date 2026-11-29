// The sites page (§3.19): each sentrel zone is a site, with its device count, how many monitored
// devices report, its open alarms with the worst severity, and up to three combined figures.
// Three tiles count the sites and filter the list; a site opens a panel of its devices.
import { useMemo, type ReactElement } from "react";
import { Link } from "react-router-dom";
import type { StatusAlarm } from "../api/devices";
import { statusOf, type DeviceRow } from "../devices/derive";
import { Freshness } from "../devices/Freshness";
import { StatusIndicator } from "../devices/Status";
import { useDevicesData } from "../devices/useDevicesData";
import { links } from "../links";
import { useProject } from "../shell/project";
import { useUrlState } from "../url/useUrlState";
import { combineSite, type SiteFigure } from "./combine";

const SEVERITY = ["critical", "major", "minor", "warning"];

interface Site {
  id: string;
  name: string;
  devices: DeviceRow[];
  monitored: number;
  reporting: number;
  alarms: StatusAlarm[];
  worst: string | null;
  figures: SiteFigure[];
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function SitesPage(): ReactElement {
  const project = useProject()!;
  const [url, patch] = useUrlState({ tile: "", site: "" });
  const data = useDevicesData(project);
  const now = new Date();
  const sites = useMemo<Site[]>(() => {
    const byZone = new Map<string, Site>();
    for (const d of data.rows) {
      if (!d.zone) continue;
      const site = byZone.get(d.zone.id) ?? { id: d.zone.id, name: d.zone.name, devices: [], monitored: 0, reporting: 0, alarms: [], worst: null, figures: [] };
      site.devices.push(d);
      byZone.set(d.zone.id, site);
    }
    const alarms = (data.status.data?.alarms ?? []).filter((a) => a.state !== "shelved");
    for (const site of byZone.values()) {
      const live = site.devices.filter((d) => d.inService && statusOf(d) !== "unmonitored");
      site.monitored = live.length;
      site.reporting = live.filter((d) => d.liveness === "reporting").length;
      site.alarms = alarms.filter((a) => a.zone?.id === site.id);
      site.worst = SEVERITY.find((s) => site.alarms.some((a) => a.severity === s)) ?? null;
      site.figures = combineSite(site.devices, data.types, data.latest, { now, zone: project.timezone });
    }
    return [...byZone.values()].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  }, [data.rows, data.status.data, data.types, data.latest]);

  if (data.status.data === undefined) {
    return data.status.isError ? (
      <section>
        <h1>Sites</h1>
        <p role="alert">The sites could not be loaded.</p>
        <button type="button" onClick={() => void data.status.refetch()}>
          Retry
        </button>
      </section>
    ) : (
      <section aria-busy="true">
        <h1>Sites</h1>
      </section>
    );
  }

  const quiet = sites.filter((s) => s.reporting < s.monitored);
  const alarmed = sites.filter((s) => s.alarms.length > 0);
  const shown = url.tile === "quiet" ? quiet : url.tile === "alarms" ? alarmed : sites;
  const open = sites.find((s) => s.id === url.site);
  const tile = (key: string | null, label: string, count: number) => (
    <button
      type="button"
      className="tile"
      aria-pressed={key === null ? undefined : url.tile === key}
      disabled={key === null}
      onClick={() => key && patch({ tile: url.tile === key ? "" : key })}
    >
      <span className="tile-value">{count}</span>
      <span className="tile-label">{label}</span>
    </button>
  );
  return (
    <section className="sites-page" data-panel={open ? "open" : undefined}>
      <div className="page-head">
        <h1>Sites</h1>
        <Freshness at={data.status.dataUpdatedAt} zone={project.timezone} />
      </div>
      <div className="tiles" role="group" aria-label="Summary">
        {tile(null, "Sites", sites.length)}
        {tile("quiet", "Sites with a device not reporting", quiet.length)}
        {tile("alarms", "Sites with open alarms", alarmed.length)}
      </div>
      {data.statusStale && (
        <p role="alert" className="notice">
          The sites could not be refreshed. What you see is the last good read.{" "}
          <button type="button" onClick={() => void data.status.refetch()}>
            Retry
          </button>
        </p>
      )}
      {shown.length === 0 ? (
        <p>
          No site matches this tile. <button type="button" onClick={() => patch({ tile: "" })}>Show all</button>
        </p>
      ) : (
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Sites list">
          <table className="devices" aria-label="Sites">
            <thead>
              <tr>
                <th scope="col">Site</th>
                <th scope="col">Devices</th>
                <th scope="col">Reporting</th>
                <th scope="col">Alarms</th>
                <th scope="col">Figures</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => (
                <tr key={s.id} aria-label={s.name}>
                  <th scope="row">
                    <button type="button" className="link-button" onClick={() => patch({ site: s.id })}>
                      {s.name}
                    </button>
                  </th>
                  <td>{plural(s.devices.length, "device")}</td>
                  <td>
                    {s.reporting} of {s.monitored} reporting
                  </td>
                  <td>
                    {s.alarms.length === 0 ? (
                      <span className="muted">No open alarms</span>
                    ) : (
                      <Link to={links.events(project.slug, { site: s.id })}>
                        {plural(s.alarms.length, "open alarm")} · worst {s.worst}
                      </Link>
                    )}
                  </td>
                  <td>
                    {data.decl !== "ready" ? (
                      <span className="muted">{data.decl === "loading" ? "…" : "Not loaded"}</span>
                    ) : s.figures.length === 0 ? (
                      <span className="muted">–</span>
                    ) : (
                      <ul className="readings">
                        {s.figures.map((f) => (
                          <li key={f.key} title={f.note ?? undefined}>
                            <span className="reading-label">{f.label}</span> <span className="reading-value">{f.text}</span>
                            {f.unit ? <span className="reading-unit"> {f.unit}</span> : null}
                            {f.note ? <span className="muted small"> · {f.note}</span> : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && (
        <aside className="device-panel" aria-label={open.name} onKeyDown={(e) => e.key === "Escape" && patch({ site: "" })}>
          <div className="panel-head">
            <h2>{open.name}</h2>
            <button type="button" aria-label="Close the panel" onClick={() => patch({ site: "" })}>
              ×
            </button>
          </div>
          <ul className="changes">
            {open.devices.map((d) => (
              <li key={d.id}>
                <Link to={links.device(project.slug, d.id)}>{d.name}</Link> <StatusIndicator row={d} />
              </li>
            ))}
          </ul>
          <Link to={links.devicesAt(project.slug, open.id)}>
            All {plural(open.devices.length, "device")} in the list
          </Link>
        </aside>
      )}
    </section>
  );
}
