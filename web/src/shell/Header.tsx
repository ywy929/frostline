// The header: the two navigation groups, the clock in the project's zone, the account menu.
// Below 1024 px the groups fold into one menu (§2.3, §2.11).
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useSession, useSessionStore } from "../session/SessionProvider";
import { clockText } from "../time";
import { pagePath } from "./pages";
import { permittedPages, usePermissions } from "./permissions";
import { useProject } from "./project";
import { useMedia } from "./useMedia";

function Menu({ label, children }: { label: string; children: (close: () => void) => ReactNode }): ReactElement {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [open]);
  return (
    <div className="menu" ref={box}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {label}
      </button>
      {open && (
        <div role="menu" className="menu-list">
          {children(() => setOpen(false))}
        </div>
      )}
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
  return (
    <span className="clock" role="timer" aria-label={`Time at ${project.name}`} title={`Times are in ${project.timezone}`}>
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
  return (
    <Menu label={`Account: ${current?.name ?? state.tenant?.slug ?? ""}`}>
      {(close) => (
        <>
          {others.map((t) => (
            <button
              key={t.slug}
              type="button"
              role="menuitem"
              onClick={() => {
                close();
                void store.switchTenant(t.slug).then(() => navigate("/", { replace: true }));
              }}
            >
              Switch to {t.name}
            </button>
          ))}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              close();
              store.signOut("signed-out");
            }}
          >
            Sign out
          </button>
        </>
      )}
    </Menu>
  );
}

export function Header(): ReactElement {
  const project = useProject();
  const permissions = usePermissions();
  const narrow = useMedia("(max-width: 1023px)");
  const navigate = useNavigate();
  const allowed = permittedPages(permissions).filter((p) => !p.hidden);
  const operations = project ? allowed.filter((p) => p.group === "operations") : [];
  const tooling = allowed.filter((p) => p.group === "tooling");
  return (
    <header className="app-header">
      <Link to="/" className="brand">
        frostline
      </Link>
      {narrow ? (
        <Menu label="Menu">
          {(close) =>
            [...operations, ...tooling].map((p) => (
              <button
                key={p.key}
                type="button"
                role="menuitem"
                onClick={() => {
                  close();
                  navigate(pagePath(p, project?.slug ?? null));
                }}
              >
                {p.label}
              </button>
            ))
          }
        </Menu>
      ) : (
        <>
          <nav aria-label="Operations" className="nav-ops">
            {operations.map((p) => (
              <NavLink key={p.key} to={pagePath(p, project?.slug ?? null)}>
                {p.label}
              </NavLink>
            ))}
          </nav>
          {tooling.length > 0 && (
            <Menu label="Tooling">
              {(close) =>
                tooling.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      close();
                      navigate(pagePath(p, null));
                    }}
                  >
                    {p.label}
                  </button>
                ))
              }
            </Menu>
          )}
        </>
      )}
      <span className="spacer" />
      <Clock />
      <Account />
    </header>
  );
}
