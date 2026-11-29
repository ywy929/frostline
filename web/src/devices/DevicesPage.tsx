// The devices page (§3.1-3.6): tiles over the whole project, then the filters, then the table,
// fifty a page. Every filter lives in the address; a filter, search or sort change goes back to
// page one, and the empty state names why the list is empty with the one button that undoes it.
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { BulkJob } from "../control/BulkJob";
import { needs, usePermissions } from "../shell/permissions";
import { Freshness } from "./Freshness";
import { useProject } from "../shell/project";
import { useUrlState } from "../url/useUrlState";
import { useZones } from "../api/devices";
import { DevicePanel } from "./DevicePanel";
import { DeviceTable } from "./DeviceTable";
import { FloorPlan } from "./FloorPlan";
import { STATUSES } from "./plan";
import {
  applyFilters,
  cleanup,
  kindChips,
  pageOf,
  serviceOptions,
  sortRows,
  tiles,
  type Filters,
  type SortKey,
  type Status,
  type Tile,
} from "./derive";
import { KindMark, kindWords } from "./marks";
import { useDevicesData } from "./useDevicesData";

const DEFAULTS = { view: "table", in: "in", kind: "", service: "", q: "", tile: "", sort: "name", dir: "asc", page: "1", device: "", show: "", site: "" };

const IN_SERVICE = ["in", "out", "all"] as const;
const SORTS: SortKey[] = ["name", "site", "status"];
const TILES: Tile[] = ["reporting", "attention", "mismatch"];

function useNow(ms = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return now;
}

/** Local text, written to the address as the person types; it follows the address only when the
 * address changes from elsewhere (Back, Forward, a link) (§3.5). */
function SearchBox({ value, onChange }: { value: string; onChange: (q: string) => void }): ReactElement {
  const [text, setText] = useState(value);
  const written = useRef(value);
  useEffect(() => {
    if (value !== written.current) {
      written.current = value;
      setText(value);
    }
  }, [value]);
  return (
    <label className="search">
      <span className="sr-only">Search devices</span>
      <input
        type="search"
        placeholder="Search name or vendor id"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          written.current = e.target.value.trim();
          onChange(written.current);
        }}
      />
    </label>
  );
}

export function DevicesPage(): ReactElement {
  const project = useProject()!;
  const [url, patch] = useUrlState(DEFAULTS);
  const data = useDevicesData(project);
  const zones = useZones(url.view === "plan" ? project.id : undefined);
  const now = useNow();
  const legend = url.show
    ? (url.show.split(",").filter((s) => (STATUSES as string[]).includes(s)) as Status[])
    : STATUSES;
  const planSize = project.plan ?? null;

  const filters: Filters = {
    inService: (IN_SERVICE as readonly string[]).includes(url.in) ? (url.in as Filters["inService"]) : "in",
    kinds: url.kind ? url.kind.split(",") : [],
    service: url.service || null,
    q: url.q,
    tile: (TILES as string[]).includes(url.tile) ? (url.tile as Tile) : null,
    site: url.site || null,
  };
  const sort: SortKey = (SORTS as string[]).includes(url.sort) ? (url.sort as SortKey) : "name";
  const dir = url.dir === "desc" ? "desc" : "asc";

  const counts = useMemo(() => tiles(data.rows), [data.rows]);
  const chips = useMemo(() => kindChips(data.rows, filters), [data.rows, filters.inService, filters.service]);
  const services = useMemo(() => serviceOptions(data.rows, filters), [data.rows, filters.inService, filters.service]);
  // Kind and service come from the models: until they load, those filters wait rather than
  // match nothing (§3.4).
  const waiting = !data.typesReady && (filters.kinds.length > 0 || filters.service !== null);
  const shown = useMemo(
    () =>
      sortRows(
        applyFilters(data.rows, data.typesReady ? filters : { ...filters, kinds: [], service: null }),
        sort,
        dir,
      ),
    [data.rows, data.typesReady, url.in, url.kind, url.service, url.q, url.tile, url.site, sort, dir],
  );
  const paged = pageOf(shown, Number(url.page));

  // Once the data is in, drop what it cannot honour and move a page past the end to the last.
  const loaded = data.status.data !== undefined && data.typesReady;
  useEffect(() => {
    if (!loaded) return;
    const fix = cleanup(data.rows, url, paged.pages);
    if (Object.keys(fix).length > 0) patch(fix);
  }, [loaded, data.rows, url.in, url.kind, url.service, url.tile, url.sort, url.device, url.page, url.site, paged.pages]);

  // Rows chosen for a bulk job: a passing choice, not worth an address.
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [jobOpen, setJobOpen] = useState(false);
  const commandMissing = usePermissions().missing(["commands:write"]);
  useEffect(() => {
    setSelected(new Set());
    setJobOpen(false);
  }, [project.id]);
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Closing the panel hands focus back to the row that opened it (§12.8).
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (url.device) {
      opened.current = url.device;
      return;
    }
    const id = opened.current;
    opened.current = null;
    if (id) document.querySelector<HTMLElement>(`tr[data-id="${CSS.escape(id)}"]`)?.focus();
  }, [url.device]);
  const hidden = filters.inService === "in" ? data.rows.filter((d) => !d.inService).length : 0;

  // A filter change goes back to page one.
  const change = (p: Partial<Record<keyof typeof DEFAULTS, string>>) => patch({ ...p, page: "1" });

  if (data.status.isPending) {
    return (
      <section aria-busy="true">
        <h1>Devices</h1>
        <div className="skeleton" />
      </section>
    );
  }
  if (data.status.isError && data.status.data === undefined) {
    return (
      <section>
        <h1>Devices</h1>
        <p role="alert">The devices could not be loaded.</p>
        <button type="button" onClick={() => void data.status.refetch()}>
          Retry
        </button>
      </section>
    );
  }

  const total = data.rows.length;
  const empty = (): ReactElement => {
    if (total === 0) return <p>This project has no devices.</p>;
    if (waiting) return <p className="muted">Loading the device models before filtering by kind or service…</p>;
    if (filters.q)
      return (
        <p>
          No device matches “{filters.q}”. <button type="button" onClick={() => change({ q: "" })}>Clear search</button>
        </p>
      );
    if (filters.tile)
      return (
        <p>
          No devices match this tile. <button type="button" onClick={() => change({ tile: "" })}>Show all</button>
        </p>
      );
    return (
      <p>
        No devices match these filters.{" "}
        <button type="button" onClick={() => change({ kind: "", service: "", in: "in", site: "" })}>
          Clear filters
        </button>
      </p>
    );
  };

  const tile = (key: Tile | null, label: string, value: string) => {
    const on = key !== null && filters.tile === key;
    return (
      <button
        type="button"
        className="tile"
        aria-pressed={key === null ? undefined : on}
        disabled={key === null}
        onClick={() => key && change({ tile: on ? "" : key, in: "in" })}
      >
        <span className="tile-value">{value}</span>
        <span className="tile-label">{label}</span>
      </button>
    );
  };

  const open = url.device ? data.rows.find((d) => d.id === url.device) : undefined;
  return (
    <section className="devices-page" data-panel={open ? "open" : undefined}>
      {open && (
        <DevicePanel
          row={open}
          type={data.types.get(open.typeId)}
          project={project}
          decl={data.decl}
          onRetry={data.retryReadings}
          onClose={() => patch({ device: "" })}
        />
      )}
      <div className="page-head">
        <h1>Devices</h1>
        <label>
          <span className="sr-only">Service status</span>
          <select value={filters.inService} onChange={(e) => change({ in: e.target.value })}>
            <option value="in">In service</option>
            <option value="out">Out of service</option>
            <option value="all">All</option>
          </select>
        </label>
        {hidden > 0 && <span className="muted small">{hidden} out of service hidden</span>}
        <Freshness at={data.status.dataUpdatedAt} zone={project.timezone} />
        <div className="view-switch" role="group" aria-label="View">
          <button type="button" aria-pressed={url.view !== "plan"} onClick={() => patch({ view: "table" })}>
            Table
          </button>
          <button type="button" aria-pressed={url.view === "plan"} onClick={() => patch({ view: "plan" })}>
            Floor plan
          </button>
        </div>
      </div>

      {total > 0 && (
        <div className="tiles" role="group" aria-label="Summary">
          {tile(null, "In service", String(counts.inService))}
          {tile("reporting", "Reporting of monitored", `${counts.reporting} of ${counts.monitored}`)}
          {tile("attention", "Needing attention", String(counts.attention))}
          {tile("mismatch", "Defrost mismatch", String(counts.mismatch))}
        </div>
      )}

      <div className="filters">
        {filters.site && (
          <button type="button" className="chip-toggle named-filter" onClick={() => change({ site: "" })}>
            Site: {data.rows.find((d) => d.zone?.id === filters.site)?.zone?.name ?? "…"}{" "}
            <span aria-hidden="true">×</span>
            <span className="sr-only"> (remove)</span>
          </button>
        )}
        <SearchBox value={filters.q} onChange={(q) => change({ q })} />
        {chips.length > 0 && (
          <div className="chips" role="group" aria-label="Kinds">
            {chips.map((c) => {
              const on = filters.kinds.includes(c.kind);
              const next = on ? filters.kinds.filter((k) => k !== c.kind) : [...filters.kinds, c.kind];
              return (
                <button key={c.kind} type="button" className="chip-toggle" aria-pressed={on} onClick={() => change({ kind: next.join(",") })}>
                  <KindMark kind={c.kind} /> {kindWords(c.kind)} <span className="count">{c.count}</span>
                </button>
              );
            })}
          </div>
        )}
        {services.length > 0 && (
          <label>
            <span className="sr-only">Service</span>
            <select value={filters.service ?? ""} onChange={(e) => change({ service: e.target.value })}>
              <option value="">All services</option>
              {services.map((s) => (
                <option key={s.service} value={s.service}>
                  {kindWords(s.service)} ({s.count})
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {selected.size > 0 && (
        <section className="selection" aria-label="Selection">
          <span>{selected.size} selected</span>
          <button type="button" disabled={commandMissing.length > 0} onClick={() => setJobOpen(true)}>
            Set the setpoint…
          </button>
          <button type="button" onClick={() => setSelected(new Set())}>
            Clear the selection
          </button>
          {commandMissing.length > 0 && <span className="muted small">{needs(commandMissing)}</span>}
        </section>
      )}
      {jobOpen && (
        <BulkJob
          rows={data.rows.filter((d) => selected.has(d.id))}
          types={data.types}
          project={project}
          onClose={() => setJobOpen(false)}
        />
      )}
      {data.statusStale && (
        <p role="alert" className="notice">
          The devices could not be refreshed. What you see is the last good read.{" "}
          <button type="button" onClick={() => void data.status.refetch()}>
            Retry
          </button>
        </p>
      )}
      {data.readingsStale && (
        <p role="alert" className="notice">
          The readings could not be refreshed. What you see is the last good read.{" "}
          <button type="button" onClick={data.retryReadings}>
            Retry
          </button>
        </p>
      )}
      {data.decl === "failed" && (
        <p role="alert" className="notice">
          The readings could not be loaded.{" "}
          <button type="button" onClick={data.retryReadings}>
            Retry
          </button>
        </p>
      )}
      {data.decl === "forbidden" && <p className="notice">You can see devices but not their readings.</p>}

      {shown.length === 0 ? (
        empty()
      ) : url.view === "plan" ? (
        <FloorPlan
          rows={shown}
          zones={zones.data ?? []}
          size={planSize}
          name={project.name}
          legend={legend.length > 0 ? legend : STATUSES}
          onLegend={(next) => patch({ show: next.length === STATUSES.length ? "" : next.join(",") })}
          onOpen={(id) => patch({ device: id })}
        />
      ) : (
        <>
          <DeviceTable
            rows={paged.rows}
            project={project}
            types={data.types}
            latest={data.latest}
            decl={data.decl}
            sort={sort}
            dir={dir}
            onSort={(key) => change({ sort: key, dir: key === sort && dir === "asc" ? "desc" : "asc" })}
            onOpen={(id) => patch({ device: id })}
            now={now}
            selected={selected}
            onToggle={toggle}
          />
          <nav className="pager" aria-label="Pages">
            <button type="button" disabled={paged.page <= 1} onClick={() => patch({ page: String(paged.page - 1) })}>
              Previous
            </button>
            <span>
              Page {paged.page} of {paged.pages} · {shown.length} devices
            </span>
            <button type="button" disabled={paged.page >= paged.pages} onClick={() => patch({ page: String(paged.page + 1) })}>
              Next
            </button>
          </nav>
        </>
      )}
    </section>
  );
}
