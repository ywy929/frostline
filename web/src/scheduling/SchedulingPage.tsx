// The scheduling page (§5, redesigned around sentrel's tick): sentrel runs each zone's schedule
// itself, so the page shows each zone's profile, whether its schedule is enabled, the last
// boundary sentrel crossed and the next step to come, in the project's zone. Enabling,
// disabling and re-pointing need permission to change schedules.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactElement } from "react";
import { fetchAllPages, useZones } from "../api/devices";
import { INTERVALS } from "../api/queries";
import { commandWords } from "../control/commands";
import { refusal } from "../control/refusals";
import { useSession, useSessionStore } from "../session/SessionProvider";
import { needs, usePermissions } from "../shell/permissions";
import { useProject } from "../shell/project";
import { formatTime } from "../time";
import { nextStep, type Step } from "./next";

interface Schedule {
  id: string;
  zoneId: string;
  profileId: string;
  enabled: boolean;
  lastBoundaryAt: string | null;
}

interface Profile {
  id: string;
  name: string;
  deviceTypeId: string;
  steps: Step[];
}

const inWords = (minutes: number) => (minutes < 60 ? `in ${minutes} min` : `in ${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`);

export function SchedulingPage(): ReactElement {
  const project = useProject()!;
  const api = useSessionStore().api;
  const tenant = useSession().tenant?.slug ?? "unknown";
  const queries = useQueryClient();
  const missing = usePermissions().missing(["schedules:write"]);
  const zones = useZones(project.id);
  const schedules = useQuery({ queryKey: ["schedules", tenant], queryFn: () => fetchAllPages<Schedule>(api, "/api/v1/zone-schedules"), refetchInterval: INTERVALS.list });
  const profiles = useQuery({ queryKey: ["profiles", tenant], queryFn: () => fetchAllPages<Profile>(api, "/api/v1/control-profiles"), refetchInterval: INTERVALS.slow });
  const [problem, setProblem] = useState<string | null>(null);
  const now = new Date();
  const write = async (id: string, body: Record<string, unknown>) => {
    setProblem(null);
    try {
      await api.patch(`/api/v1/zone-schedules/${id}`, body);
    } catch (e) {
      setProblem(refusal(e, "The schedule could not be changed. Try again."));
    } finally {
      await queries.invalidateQueries({ queryKey: ["schedules"] });
    }
  };
  if (zones.isPending || schedules.isPending || profiles.isPending) {
    return (
      <section aria-busy="true">
        <h1>Scheduling</h1>
      </section>
    );
  }
  if (!zones.data || !schedules.data || !profiles.data) {
    return (
      <section>
        <h1>Scheduling</h1>
        <p role="alert">The schedules could not be loaded.</p>
        <button
          type="button"
          onClick={() => {
            void zones.refetch();
            void schedules.refetch();
            void profiles.refetch();
          }}
        >
          Retry
        </button>
      </section>
    );
  }
  const byId = new Map(profiles.data.map((p) => [p.id, p]));
  const allowed = missing.length === 0;
  return (
    <section className="scheduling-page">
      <div className="page-head">
        <h1>Scheduling</h1>
      </div>
      <p className="muted small">sentrel runs each schedule itself; times are in the project's zone ({project.timezone}).</p>
      {!allowed && <p className="muted small">{needs(missing)}</p>}
      {problem && (
        <p role="alert" className="notice">
          {problem}
        </p>
      )}
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Schedules list">
        <table className="devices" aria-label="Schedules">
          <thead>
            <tr>
              <th scope="col">Site</th>
              <th scope="col">Profile</th>
              <th scope="col">Last boundary</th>
              <th scope="col">Next</th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {zones.data.map((z) => {
              const s = schedules.data.find((x) => x.zoneId === z.id);
              const profile = s ? byId.get(s.profileId) : undefined;
              const next = s?.enabled && profile ? nextStep(profile.steps, project.timezone, now) : null;
              const last = s?.lastBoundaryAt ? formatTime(s.lastBoundaryAt, project.timezone) : null;
              return (
                <tr key={z.id} aria-label={z.name}>
                  <th scope="row">{z.name}</th>
                  {!s ? (
                    <td colSpan={4} className="muted">
                      No schedule
                    </td>
                  ) : (
                    <>
                      <td>
                        <label>
                          <span className="sr-only">Profile for {z.name}</span>
                          <select value={s.profileId} disabled={!allowed} onChange={(e) => void write(s.id, { profileId: e.target.value })}>
                            {profiles.data.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        {!s.enabled && <span className="tag">Disabled</span>}
                      </td>
                      <td>{last ? <span title={last.title}>{last.text}</span> : <span className="muted">Not yet</span>}</td>
                      <td className="small">
                        {next ? `Next: ${next.at} ${commandWords(next.command, next.params)} (${next.tomorrow ? "tomorrow, " : ""}${inWords(next.inMinutes)})` : <span className="muted">–</span>}
                      </td>
                      <td>
                        <button type="button" disabled={!allowed} onClick={() => void write(s.id, { enabled: !s.enabled })}>
                          {s.enabled ? "Disable" : "Enable"}
                        </button>
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <section className="card" aria-label="Profiles">
        <h2>Profiles</h2>
        <ul className="changes">
          {profiles.data.map((p) => (
            <li key={p.id}>
              <strong>{p.name}</strong>
              <ul className="small">
                {[...p.steps]
                  .sort((a, b) => a.at.localeCompare(b.at))
                  .map((st, i) => (
                    <li key={`${st.at}-${i}`}>
                      {st.at} {commandWords(st.command, st.params)}
                    </li>
                  ))}
              </ul>
            </li>
          ))}
        </ul>
      </section>
    </section>
  );
}
