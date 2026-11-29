import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { DevicesSection } from "./devices/DevicesSection";
import { EnergyPage } from "./energy/EnergyPage";
import { EventsPage } from "./events/EventsPage";
import { ReportPage } from "./report/ReportPage";
import { SchedulingPage } from "./scheduling/SchedulingPage";
import { ModelsPage } from "./tooling/ModelsPage";
import { VendorsPage } from "./tooling/VendorsPage";
import { Overview } from "./sites/Overview";
import { SitesPage } from "./sites/SitesPage";
import { Placeholder } from "./pages/Placeholder";
import { SignIn } from "./pages/SignIn";
import { SessionProvider, useSession } from "./session/SessionProvider";
import type { SessionStore } from "./session/session";
import { Landing, PageGate, ProjectLayout, TenantLayout, Titled } from "./shell/Layouts";
import { PAGES } from "./shell/pages";

export function Providers({ store, queries, children }: { store: SessionStore; queries: QueryClient; children: ReactNode }): ReactElement {
  return (
    <QueryClientProvider client={queries}>
      <SessionProvider store={store}>
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>{children}</BrowserRouter>
      </SessionProvider>
    </QueryClientProvider>
  );
}

/** Each page's content; a later phase replaces a placeholder with the real page. */
const CONTENT: Record<string, () => ReactElement> = {
  ...Object.fromEntries(PAGES.map((p) => [p.key, () => <Placeholder title={p.label} />])),
  devices: DevicesSection,
  sites: SitesPage,
  overview: Overview,
  events: EventsPage,
  energy: EnergyPage,
  report: ReportPage,
  scheduling: SchedulingPage,
  vendors: VendorsPage,
  models: ModelsPage,
};

export function AppRoutes(): ReactElement {
  const session = useSession();
  if (session.status === "restoring") return <main className="page" aria-busy="true" />;
  if (session.status === "switching") {
    return (
      <main className="page" aria-busy="true">
        <p role="status">Switching tenant…</p>
      </main>
    );
  }
  if (session.status !== "signed-in") {
    return (
      <Routes>
        <Route path="*" element={<SignIn />} />
      </Routes>
    );
  }
  return (
    <Routes>
      <Route path="/sign-in" element={<Navigate to="/" replace />} />
      <Route path="/" element={<Landing />} />
      <Route path="/p/:project" element={<ProjectLayout />}>
        <Route index element={<Navigate to="overview" replace />} />
        {PAGES.filter((p) => p.scope === "project").map((p) => {
          const Content = CONTENT[p.key]!;
          return <Route key={p.key} path={`${p.key}/*`} element={<PageGate def={p}><Content /></PageGate>} />;
        })}
        <Route path="*" element={<><Titled label="Not found" /><Placeholder title="Not found" /></>} />
      </Route>
      <Route element={<TenantLayout />}>
        {PAGES.filter((p) => p.scope === "tenant").map((p) => {
          const Content = CONTENT[p.key]!;
          return <Route key={p.key} path={`/${p.key}`} element={<PageGate def={p}><Content /></PageGate>} />;
        })}
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
