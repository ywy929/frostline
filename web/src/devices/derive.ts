// The devices page's derivation (§3.1-3.6), pure and memoisable: the project's devices,
// filtered, searched, sorted and paged in the browser, and tiles that always count the whole
// project's in-service devices whatever filters are on (§3.3).
import type { Flag } from "../readings";

export type Liveness = "reporting" | "silent" | "unknown";
export type Status = "overdue" | "unknown" | "unmonitored" | "reporting" | "out";

export interface DeviceRow {
  id: string;
  name: string;
  externalId: string;
  /** The console's site: a sentrel zone. */
  zone: { id: string; name: string } | null;
  typeId: string;
  typeName: string;
  kind: string | null;
  service: string | null;
  inService: boolean;
  liveness: Liveness;
  livenessReason: string | null;
  lastReportAt: string | null;
  plan: { x: number; y: number } | null;
  flags: Flag[];
  /** The settings behind the grade (§3.8): the interval, the threshold in force and its source. */
  settings?: {
    intervalSeconds: number | null;
    thresholdSeconds: number | null;
    thresholdFrom: "type" | "interval" | "vendor_feed" | null;
    pullFailures: number | null;
  };
  /** What the schedule says the device should be doing (defrosting), when known. */
  expected: boolean | null;
  /** What the device measures, when known. */
  measured: boolean | null;
}

export type Tile = "reporting" | "attention" | "mismatch";
export type SortKey = "name" | "site" | "status";

export interface Filters {
  inService: "in" | "out" | "all";
  kinds: string[];
  service: string | null;
  q: string;
  tile: Tile | null;
  /** One site (a sentrel zone), arriving with a link from the sites page. */
  site?: string | null;
}

export const DEFAULT_FILTERS: Filters = { inService: "in", kinds: [], service: null, q: "", tile: null, site: null };
export const PAGE_SIZE = 50;

/** sentrel grades reporting, silent or unknown; a device expected to report nothing is not monitored. */
export function statusOf(d: Pick<DeviceRow, "liveness" | "livenessReason">): Status {
  if (d.liveness === "reporting") return "reporting";
  if (d.liveness === "silent") return "overdue";
  if (d.livenessReason === "out_of_service") return "out"; // not trouble: nobody expects it
  return d.livenessReason === "no_expected_interval" ? "unmonitored" : "unknown";
}

/** In service, reporting, and both sides known and different (§3.12). */
export function isMismatch(d: DeviceRow): boolean {
  return d.inService && d.liveness === "reporting" && d.expected !== null && d.measured !== null && d.expected !== d.measured;
}

export interface Tiles {
  inService: number;
  reporting: number;
  monitored: number;
  attention: number;
  mismatch: number;
}

export function tiles(rows: readonly DeviceRow[]): Tiles {
  const t: Tiles = { inService: 0, reporting: 0, monitored: 0, attention: 0, mismatch: 0 };
  for (const d of rows) {
    if (!d.inService) continue;
    t.inService += 1;
    const s = statusOf(d);
    if (s !== "unmonitored") t.monitored += 1;
    if (s === "reporting") t.reporting += 1;
    if (s === "overdue" || s === "unknown") t.attention += 1;
    if (isMismatch(d)) t.mismatch += 1;
  }
  return t;
}

function inStatus(d: DeviceRow, f: Filters): boolean {
  return f.inService === "all" || (f.inService === "in") === d.inService;
}

function matchesTile(d: DeviceRow, tile: Tile | null): boolean {
  if (tile === null) return true;
  const s = statusOf(d);
  if (tile === "reporting") return s === "reporting";
  if (tile === "attention") return s === "overdue" || s === "unknown";
  return isMismatch(d);
}

export function applyFilters(rows: readonly DeviceRow[], f: Filters): DeviceRow[] {
  const q = f.q.trim().toLowerCase();
  return rows.filter(
    (d) =>
      inStatus(d, f) &&
      (f.service === null || d.service === f.service) &&
      (!f.site || d.zone?.id === f.site) &&
      (f.kinds.length === 0 || (d.kind !== null && f.kinds.includes(d.kind))) &&
      (q === "" || d.name.toLowerCase().includes(q) || d.externalId.toLowerCase().includes(q)) &&
      matchesTile(d, f.tile),
  );
}

const byText = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

function counted<K extends string>(keys: Iterable<K>): Map<K, number> {
  const m = new Map<K, number>();
  for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
}

/** A chip for each kind present under the current status and service, with its count. */
export function kindChips(rows: readonly DeviceRow[], f: Filters): { kind: string; count: number }[] {
  const under = rows.filter((d) => inStatus(d, f) && (f.service === null || d.service === f.service));
  return [...counted(under.flatMap((d) => (d.kind ? [d.kind] : [])))]
    .map(([kind, count]) => ({ kind, count }))
    .sort((a, b) => byText.compare(a.kind, b.kind));
}

/** Services under the current status, only when there is more than one; the chosen one stays. */
export function serviceOptions(rows: readonly DeviceRow[], f: Filters): { service: string; count: number }[] {
  const counts = counted(rows.filter((d) => inStatus(d, f)).flatMap((d) => (d.service ? [d.service] : [])));
  if (f.service !== null && !counts.has(f.service)) counts.set(f.service, 0);
  if (counts.size < 2) return [];
  return [...counts].map(([service, count]) => ({ service, count })).sort((a, b) => byText.compare(a.service, b.service));
}

const STATUS_RANK: Record<Status, number> = { overdue: 0, unknown: 1, unmonitored: 2, reporting: 3, out: 4 };

/** The address values the loaded data cannot honour (§2.7): unknown kinds and services, a sort,
 * tile or service status the page does not have, a device that is not in the project, and a
 * page past the end (moved to the last). Returns the patch that drops or corrects them. */
export function cleanup(
  rows: readonly DeviceRow[],
  url: { in: string; kind: string; service: string; tile: string; sort: string; device: string; page: string; site?: string },
  pages: number,
): Record<string, string> {
  const patch: Record<string, string> = {};
  const kinds = new Set(rows.flatMap((d) => (d.kind ? [d.kind] : [])));
  const services = new Set(rows.flatMap((d) => (d.service ? [d.service] : [])));
  const chosen = url.kind ? url.kind.split(",") : [];
  const kept = chosen.filter((k) => kinds.has(k));
  if (kept.length !== chosen.length) patch.kind = kept.join(",");
  if (url.service && !services.has(url.service)) patch.service = "";
  if (url.in && !["in", "out", "all"].includes(url.in)) patch.in = "";
  if (url.tile && !["reporting", "attention", "mismatch"].includes(url.tile)) patch.tile = "";
  if (url.sort && !["name", "site", "status"].includes(url.sort)) patch.sort = "";
  if (url.device && !rows.some((d) => d.id === url.device)) patch.device = "";
  if (url.site && !rows.some((d) => d.zone?.id === url.site)) patch.site = "";
  const page = Number(url.page);
  if (url.page && (!Number.isInteger(page) || page < 1 || page > pages)) patch.page = page > pages ? String(pages) : "";
  return patch;
}

/** Sorted by the key, missing values last either way, ties by name then id (always ascending). */
export function sortRows(rows: readonly DeviceRow[], key: SortKey, dir: "asc" | "desc"): DeviceRow[] {
  const sign = dir === "asc" ? 1 : -1;
  const primary = (a: DeviceRow, b: DeviceRow): number => {
    if (key === "name") return sign * byText.compare(a.name, b.name);
    if (key === "status") return sign * (STATUS_RANK[statusOf(a)] - STATUS_RANK[statusOf(b)]);
    if (!a.zone || !b.zone) return (a.zone ? 0 : 1) - (b.zone ? 0 : 1);
    return sign * byText.compare(a.zone.name, b.zone.name);
  };
  return [...rows].sort(
    (a, b) => primary(a, b) || byText.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

export function pageOf<T>(rows: readonly T[], page: number): { rows: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const at = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  return { rows: rows.slice((at - 1) * PAGE_SIZE, at * PAGE_SIZE), page: at, pages };
}
