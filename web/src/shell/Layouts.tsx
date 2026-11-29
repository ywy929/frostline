// Scope is route structure (§2.2): project pages sit under /p/:project and get the project bar;
// tenant pages do not. The project is chosen by three steps (§2.4).
import { useEffect, type ReactElement, type ReactNode } from "react";
import { Link, Navigate, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { useProjects, type Project } from "../api/hierarchy";
import { useSession, useSessionStore } from "../session/SessionProvider";
import { ErrorBoundary } from "./ErrorBoundary";
import { Header } from "./Header";
import { page, pagePath, type PageDef } from "./pages";
import { needs, permittedPages, usePermissions } from "./permissions";
import { ProjectContext, projectKey } from "./project";
import { TENANT_KEY } from "../session/storage";
import { usePageTitle } from "./usePageTitle";

/** The tenant's slug, or the stored one while who-and-what is unknown, so choices still apply. */
function useTenantSlug(): string {
  const tenant = useSession().tenant?.slug;
  const kv = useSessionStore().kv;
  return tenant || kv.get(TENANT_KEY) || "unknown";
}

/** The shell's notices: access unknown (with a retry), and the session's own (with a dismiss). */
function AccessNotice(): ReactElement | null {
  const p = usePermissions();
  const store = useSessionStore();
  const notice = useSession().notice;
  if (!p.failed && !notice) return null;
  return (
    <>
      {notice && (
        <p className="access-notice" role="alert">
          {notice}{" "}
          <button type="button" onClick={() => store.dismissNotice()}>
            Dismiss
          </button>
        </p>
      )}
      {p.failed && (
        <p className="access-notice" role="status">
          Access could not be checked; everything is shown, and the server still refuses what it must.{" "}
          <button type="button" onClick={p.retry}>
            Retry
          </button>
        </p>
      )}
    </>
  );
}

export function TenantLayout(): ReactElement {
  return (
    <>
      <Header />
      <AccessNotice />
      <main className="page">
        <Outlet />
      </main>
    </>
  );
}

function ProjectBar({ project, projects }: { project: Project; projects: Project[] }): ReactElement {
  const navigate = useNavigate();
  const location = useLocation();
  // /p/<project>/<page>/...: keep the page when the project changes.
  const current = location.pathname.split("/")[3] || "overview";
  return (
    <section className="project-bar" aria-label="Project">
      {projects.length > 1 ? (
        <label>
          Project{" "}
          <select value={project.slug} onChange={(e) => navigate(`/p/${encodeURIComponent(e.target.value)}/${current}`)}>
            {projects.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <span>
          <span className="sr-only">Project </span>
          {project.name}
        </span>
      )}
      <span className="lock" data-locked={project.writeLocked}>
        {project.writeLocked ? "Locked" : "Unlocked"}
      </span>
    </section>
  );
}

export function ProjectLayout(): ReactElement {
  const { project: slug } = useParams();
  const projects = useProjects();
  const tenant = useTenantSlug();
  const kv = useSessionStore().kv;
  const project = projects.data?.find((p) => p.slug === slug) ?? null;
  useEffect(() => {
    if (project) kv.set(projectKey(tenant), project.slug);
  }, [project, tenant, kv]);
  return (
    <ProjectContext.Provider value={project}>
      <Header />
      <AccessNotice />
      {projects.isPending ? (
        <main className="page" aria-busy="true" />
      ) : projects.isError ? (
        <main className="page">
          <p role="alert">The projects could not be loaded.</p>
          <button type="button" onClick={() => void projects.refetch()}>
            Retry
          </button>
        </main>
      ) : !project ? (
        <main className="page">
          <Titled label="No such project" />
          <h1>No such project</h1>
          <ProjectList projects={projects.data ?? []} />
        </main>
      ) : (
        <>
          <ProjectBar project={project} projects={projects.data ?? []} />
          <main className="page">
            <Outlet />
          </main>
        </>
      )}
    </ProjectContext.Provider>
  );
}

function ProjectList({ projects }: { projects: Project[] }): ReactElement {
  const permissions = usePermissions();
  const first = permittedPages(permissions).find((p) => p.scope === "project" && !p.hidden);
  return (
    <ul className="project-list">
      {projects.map((p) => (
        <li key={p.slug}>
          <Link to={pagePath(first ?? page("overview"), p.slug)}>
            {p.name} <span className="muted">{p.timezone}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** "/": the first permitted page, in the project chosen by the three steps. */
export function Landing(): ReactElement {
  const projects = useProjects();
  const permissions = usePermissions();
  const tenant = useTenantSlug();
  const kv = useSessionStore().kv;
  usePageTitle("Choose a project");
  const allowed = permittedPages(permissions);
  const first = allowed.find((p) => !p.hidden);
  if (!first) {
    return (
      <main className="page">
        <h1>No pages to show</h1>
        <p>This account has no access to any page of the console in this tenant.</p>
      </main>
    );
  }
  if (first.scope === "tenant") return <Navigate to={pagePath(first, null)} replace />;
  if (projects.isPending) return <main className="page" aria-busy="true" />;
  if (projects.isError) {
    return (
      <>
        <Header />
        <AccessNotice />
        <main className="page">
          <p role="alert">The projects could not be loaded.</p>
          <button type="button" onClick={() => void projects.refetch()}>
            Retry
          </button>
        </main>
      </>
    );
  }
  const list = projects.data ?? [];
  const stored = kv.get(projectKey(tenant));
  const chosen = list.find((p) => p.slug === stored) ?? (list.length === 1 ? list[0] : undefined);
  if (chosen) return <Navigate to={pagePath(first, chosen.slug)} replace />;
  return (
    <>
      <Header />
      <AccessNotice />
      <main className="page">
        <h1>Choose a project</h1>
        <div role="group" aria-label="Choose a project">
          <ProjectList projects={list} />
        </div>
      </main>
    </>
  );
}

/** A page whose scopes did not all arrive says so, and links to the first page the person may see. */
export function PageGate({ def, children }: { def: PageDef; children: ReactNode }): ReactElement {
  const permissions = usePermissions();
  const location = useLocation();
  usePageTitle(def.label);
  const missing = permissions.missing(def.scopes);
  if (missing.length === 0) return <ErrorBoundary resetKey={location.pathname}>{children}</ErrorBoundary>;
  const first = permittedPages(permissions).find((p) => !p.hidden);
  return (
    <section>
      <h1>You do not have access to this page</h1>
      <p>{needs(missing)}</p>
      {first && <Link to={first.scope === "tenant" ? `/${first.key}` : "/"}>Go to {first.label}</Link>}
    </section>
  );
}


/** Sets the tab title on a screen that is not one of the pages. */
export function Titled({ label }: { label: string }): null {
  usePageTitle(label);
  return null;
}
