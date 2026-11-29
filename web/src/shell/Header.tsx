// The header: the two navigation groups, the clock in the project's zone, the account. Below
// 1024 px the groups fold into one (§2.3, §2.11). Each group is a disclosure: a button that
// shows a list of real links, closed by Escape (focus back on the button), by a press outside,
// by focus leaving it, and by any navigation.
import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useSession, useSessionStore } from "../session/SessionProvider";
import { clockText, zoneOf } from "../time";
import { pagePath } from "./pages";
import { permittedPages, usePermissions } from "./permissions";
import { useProject } from "./project";
import { useMedia } from "./useMedia";

function Disclosure({ label, title, children }: { label: string; title?: string; children: (close: () => void) => ReactNode }): ReactElement {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);
  const close = () => setOpen(false);
  return (
    <div
      className="disclosure"
      ref={box}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          close();
          trigger.current?.focus();
        }
      }}
      onBlur={(e) => {
        if (open && box.current && !box.current.contains(e.relatedTarget as Node | null) && e.relatedTarget) close();
      }}
    >
      <button ref={trigger} type="button" aria-expanded={open} aria-controls={id} title={title} onClick={() => setOpen((o) => !o)}>
        <span className="label">{label}</span>
      </button>
      <ul id={id} className="disclosure-list" hidden={!open}>
        {children(close)}
      </ul>
    </div>
  );
}

function Clock(): ReactElement | null {
  const project = useProject();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1_000);
    return () => window.clearInterval(t);
  }, []);
  if (!project) return null;
  const used = zoneOf(project.timezone);
  return (
    <span className="clock" role="timer" aria-label={`Time at ${project.name}`} title={`Times are in ${used}`}>
      {clockText(project.timezone, now)}
    </span>
  );
}

function Account(): ReactElement {
  const store = useSessionStore();
  const state = useSession();
  const navigate = useNavigate();
  const current = state.me?.tenants.find((t) => t.slug === state.tenant?.slug);
  const others = (state.me?.tenants ?? []).filter((t) => t.slug !== state.tenant?.slug);
  const name = current?.name ?? state.tenant?.slug ?? "";
  return (
    <Disclosure label={name ? `Account: ${name}` : "Account"} title={name || undefined}>
      {(close) => (
        <>
          {others.map((t) => (
            <li key={t.slug}>
              <button
                type="button"
                onClick={() => {
                  close();
                  void store.switchTenant(t.slug).then(() => navigate("/", { replace: true }));
                }}
              >
                Switch to {t.name}
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              onClick={() => {
                close();
                store.signOut("signed-out");
              }}
            >
              Sign out
            </button>
          </li>
        </>
      )}
    </Disclosure>
  );
}

export function Header(): ReactElement {
  const project = useProject();
  const permissions = usePermissions();
  const narrow = useMedia("(max-width: 1023px)");
  const allowed = permittedPages(permissions).filter((p) => !p.hidden);
  const operations = project ? allowed.filter((p) => p.group === "operations") : [];
  const tooling = allowed.filter((p) => p.group === "tooling");
  const item = (p: (typeof allowed)[number]) => (
    <li key={p.key}>
      <NavLink to={pagePath(p, p.scope === "project" ? (project?.slug ?? null) : null)}>{p.label}</NavLink>
    </li>
  );
  return (
    <header className="app-header">
      <Link to="/" className="brand">
        frostline
      </Link>
      {narrow ? (
        <Disclosure label="Menu">{() => [...operations, ...tooling].map(item)}</Disclosure>
      ) : (
        <>
          <nav aria-label="Operations" className="nav-ops">
            {operations.map((p) => (
              <NavLink key={p.key} to={pagePath(p, project?.slug ?? null)}>
                {p.label}
              </NavLink>
            ))}
          </nav>
          {tooling.length > 0 && <Disclosure label="Tooling">{() => tooling.map(item)}</Disclosure>}
        </>
      )}
      <span className="spacer" />
      <Clock />
      <Account />
    </header>
  );
}
