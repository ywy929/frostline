// The vendors page (§9), read-only: each vendor integration with its status, and the vendor-cloud
// gateways it pulls for, across the tenant's projects, with each gateway's pull health.
import { useQueries, useQuery } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { Link } from "react-router-dom";
import { fetchAllPages } from "../api/devices";
import { useProjects } from "../api/hierarchy";
import { INTERVALS } from "../api/queries";
import { links } from "../links";
import { useSession, useSessionStore } from "../session/SessionProvider";
import { formatTime } from "../time";
import { useUrlState } from "../url/useUrlState";

interface Integration {
  id: string;
  vendor: string;
  name: string;
  enabled: boolean;
  status: string;
  pullIntervalSeconds: number;
  consecutiveAuthFailures: number;
  lastRunAt: string | null;
}

interface Gateway {
  id: string;
  siteId: string;
  kind: string;
  name: string;
  integrationId: string | null;
  pull: { lastPulledAt: string | null; lastAttemptAt: string | null; consecutiveFailures: number; lastError: { class?: string } | null } | null;
}

export function VendorsPage(): ReactElement {
  const api = useSessionStore().api;
  const tenant = useSession().tenant?.slug ?? "unknown";
  const [url] = useUrlState({ gateway: "" });
  const projects = useProjects();
  const integrations = useQuery({ queryKey: ["integrations", tenant], queryFn: () => fetchAllPages<Integration>(api, "/api/v1/integrations"), refetchInterval: INTERVALS.list });
  const gatewayReads = useQueries({
    queries: (projects.data ?? []).map((p) => ({
      queryKey: ["gateways", tenant, p.id],
      queryFn: () => fetchAllPages<Gateway>(api, `/api/v1/sites/${p.id}/gateways`),
      refetchInterval: INTERVALS.list,
    })),
  });
  if (integrations.isPending || projects.isPending) {
    return (
      <section aria-busy="true">
        <h1>Vendors</h1>
      </section>
    );
  }
  if (!integrations.data || !projects.data) {
    return (
      <section>
        <h1>Vendors</h1>
        <p role="alert">The vendors could not be loaded.</p>
        <button type="button" onClick={() => void integrations.refetch()}>
          Retry
        </button>
      </section>
    );
  }
  const gateways = gatewayReads.flatMap((q) => q.data ?? []).filter((g) => g.kind === "vendor_cloud");
  const projectOf = new Map(projects.data.map((p) => [p.id, p]));
  return (
    <section className="vendors-page">
      <h1>Vendors</h1>
      {gatewayReads.some((q) => q.isError) && <p className="notice small">Some projects' gateways could not be read.</p>}
      {integrations.data.length === 0 && <p>No vendor integrations.</p>}
      {integrations.data.map((i) => {
        const theirs = gateways.filter((g) => g.integrationId === i.id);
        return (
          <section key={i.id} className="card" aria-label={i.name}>
            <h2>{i.name}</h2>
            <p className="muted small">
              {i.vendor} · {i.enabled ? "enabled" : "disabled"} · status {i.status} · pulls every {i.pullIntervalSeconds} s
              {i.consecutiveAuthFailures > 0 ? ` · ${i.consecutiveAuthFailures} sign-ins failed in a row` : ""}
            </p>
            {theirs.length === 0 ? (
              <p className="muted">No gateways pull through it.</p>
            ) : (
              <ul className="changes">
                {theirs.map((g) => {
                  const project = projectOf.get(g.siteId);
                  const last = g.pull?.lastPulledAt ? formatTime(g.pull.lastPulledAt, project?.timezone ?? "UTC") : null;
                  const failures = g.pull?.consecutiveFailures ?? 0;
                  return (
                    <li key={g.id} aria-label={g.name} data-highlight={url.gateway === g.id ? "true" : undefined}>
                      <strong>{g.name}</strong>
                      {project && (
                        <>
                          {" · "}
                          <Link to={links.project(project.slug, "devices")}>{project.name}</Link>
                        </>
                      )}
                      <div className="small">
                        {last ? <span title={last.title}>Last good pull {last.text}</span> : <span className="muted">Never pulled</span>}
                        {failures > 0 ? <span className="field-error"> · {failures} pulls failed in a row{g.pull?.lastError?.class ? ` (${g.pull.lastError.class})` : ""}</span> : null}
                        {project && (
                          <>
                            {" · "}
                            <Link to={links.events(project.slug, { gateway: g.id })}>its alarms</Link>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </section>
  );
}
