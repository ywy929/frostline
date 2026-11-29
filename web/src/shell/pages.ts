// The console's pages, in navigation order, with the scopes each needs (§2.1, §2.10).

export type Group = "operations" | "tooling";

export interface PageDef {
  key: string;
  label: string;
  group: Group;
  /** Project pages live under /p/:project; tenant pages at the top. */
  scope: "project" | "tenant";
  scopes: string[];
  /** Reached from another page, not listed in the navigation. */
  hidden?: boolean;
}

export const PAGES: PageDef[] = [
  { key: "overview", label: "Overview", group: "operations", scope: "project", scopes: ["hierarchy:read", "telemetry:read"] },
  { key: "sites", label: "Sites", group: "operations", scope: "project", scopes: ["hierarchy:read", "telemetry:read"] },
  { key: "devices", label: "Devices", group: "operations", scope: "project", scopes: ["hierarchy:read", "telemetry:read"] },
  { key: "energy", label: "Energy", group: "operations", scope: "project", scopes: ["telemetry:read"] },
  { key: "events", label: "Events", group: "operations", scope: "project", scopes: ["alarms:read"] },
  { key: "scheduling", label: "Scheduling", group: "operations", scope: "project", scopes: ["hierarchy:read"] },
  { key: "report", label: "Monthly report", group: "operations", scope: "project", scopes: ["telemetry:read"], hidden: true },
  { key: "vendors", label: "Vendors", group: "tooling", scope: "tenant", scopes: ["hierarchy:read"] },
  { key: "models", label: "Device models", group: "tooling", scope: "tenant", scopes: ["hierarchy:read"] },
];

export const page = (key: string): PageDef => {
  const p = PAGES.find((x) => x.key === key);
  if (!p) throw new Error(`no page ${key}`);
  return p;
};

export const pagePath = (p: PageDef, project: string | null): string =>
  p.scope === "project" && project ? `/p/${encodeURIComponent(project)}/${p.key}` : `/${p.key}`;
