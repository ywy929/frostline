// The overview (§3.21): one block per service the project runs, largest first, devices whose
// model names no service last and none dropped. Each block: how many sites, a count per kind
// (each a link into the device list), monitored devices reporting, open alarms with the worst
// severity, and the first combined figures. Nothing is claimed until the reads behind it arrive.
import { useMemo, type ReactElement } from "react";
import { Link } from "react-router-dom";
import { statusOf, type DeviceRow } from "../devices/derive";
import { Freshness } from "../devices/Freshness";
import { KindMark, kindWords } from "../devices/marks";
import { useDevicesData } from "../devices/useDevicesData";
import { links } from "../links";
import { useProject } from "../shell/project";
import { combineSite } from "./combine";

const SEVERITY = ["critical", "major", "minor", "warning"];
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function Overview(): ReactElement {
  const project = useProject()!;
  const data = useDevicesData(project);
  const now = new Date();
  const blocks = useMemo(() => {
    const by = new Map<string | null, DeviceRow[]>();
    for (const d of data.rows) by.set(d.service, [...(by.get(d.service) ?? []), d]);
    const alarms = (data.status.data?.alarms ?? []).filter((a) => a.state !== "shelved");
    return [...by.entries()]
      .sort(([a, x], [b, y]) => (a === null ? 1 : b === null ? -1 : y.length - x.length || a.localeCompare(b)))
      .map(([service, rows]) => {
        const ids = new Set(rows.map((d) => d.id));
        const kinds = new Map<string, number>();
        for (const d of rows) if (d.kind) kinds.set(d.kind, (kinds.get(d.kind) ?? 0) + 1);
        const live = rows.filter((d) => d.inService && statusOf(d) !== "unmonitored");
        const open = alarms.filter((a) => a.device && ids.has(a.device.id));
        return {
          service,
          rows,
          sites: new Set(rows.flatMap((d) => (d.zone ? [d.zone.id] : []))).size,
          kinds: [...kinds.entries()].sort((a, b) => b[1] - a[1]),
          monitored: live.length,
          reporting: live.filter((d) => d.liveness === "reporting").length,
          alarms: open.length,
          worst: SEVERITY.find((s) => open.some((a) => a.severity === s)) ?? null,
          figures: combineSite(rows, data.types, data.latest, { now, zone: project.timezone }),
        };
      });
  }, [data.rows, data.status.data, data.types, data.latest, project.timezone]);
  // Alarms on no device (a silent gateway) belong to no service, but are never left unsaid.
  const gatewayAlarms = (data.status.data?.alarms ?? []).filter((a) => a.state !== "shelved" && !a.device);
  const gatewayWorst = SEVERITY.find((s) => gatewayAlarms.some((a) => a.severity === s)) ?? null;

  if (data.status.data === undefined) {
    return data.status.isError ? (
      <section>
        <h1>Overview</h1>
        <p role="alert">The overview could not be loaded.</p>
        <button type="button" onClick={() => void data.status.refetch()}>
          Retry
        </button>
      </section>
    ) : (
      <section aria-busy="true">
        <h1>Overview</h1>
      </section>
    );
  }
  return (
    <section className="overview">
      <div className="page-head">
        <h1>Overview</h1>
        <Freshness at={data.status.dataUpdatedAt} zone={project.timezone} />
      </div>
      {data.statusStale && (
        <p role="alert" className="notice">
          The overview could not be refreshed. What you see is the last good read.
        </p>
      )}
      {gatewayAlarms.length > 0 && (
        <p className="notice">
          <Link to={links.events(project.slug)}>
            {gatewayAlarms.length} open alarm{gatewayAlarms.length === 1 ? "" : "s"} on a gateway · worst {gatewayWorst}
          </Link>
        </p>
      )}
      {blocks.length === 0 && <p>This project has no devices.</p>}
      <div className="blocks">
        {blocks.map((b) => (
          <section key={b.service ?? "none"} className="card block" aria-label={b.service ? `${b.service} service` : "No service"}>
            <h2>{b.service ?? "No service"}</h2>
            <p className="muted small">
              {plural(b.sites, "site")} · {plural(b.rows.length, "device")}
            </p>
            <ul className="kind-counts">
              {b.kinds.map(([kind, count]) => (
                <li key={kind}>
                  <Link to={links.devicesOf(project.slug, { service: b.service ?? undefined, kind })}>
                    <KindMark kind={kind} /> {kindWords(kind)} {count}
                  </Link>
                </li>
              ))}
            </ul>
            <p>
              {b.reporting} of {b.monitored} reporting
            </p>
            <p>
              {b.alarms === 0 ? (
                <span className="muted">No open alarms</span>
              ) : (
                <Link to={links.events(project.slug)}>
                  {plural(b.alarms, "open alarm")} · worst {b.worst}
                </Link>
              )}
            </p>
            {data.decl === "ready" && b.figures.length > 0 && (
              <ul className="readings">
                {b.figures.map((f) => (
                  <li key={f.key}>
                    <span className="reading-label">{f.label}</span> <span className="reading-value">{f.text}</span>
                    {f.unit ? <span className="reading-unit"> {f.unit}</span> : null}
                    {f.note ? <span className="muted small"> · {f.note}</span> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </section>
  );
}
