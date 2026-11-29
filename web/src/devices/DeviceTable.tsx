// The devices table (§3.6, §3.7): a row is the kind mark, the name as a link, the kind in words,
// the vendor identifier, the site, one status indicator and the labelled lead readings.
// Space or a click on a row opens its panel, Enter or a double-click its page; a link or control
// inside a row keeps its own keys and clicks. The page is told which list it came from.
import type { KeyboardEvent, MouseEvent, ReactElement } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { DeviceType } from "../api/devices";
import { links } from "../links";
import type { Latest } from "../readings";
import type { DeviceRow, SortKey } from "./derive";
import { KindMark, kindWords } from "./marks";
import { LeadReadings, type DeclState } from "./Readings";
import { StatusIndicator, StatusLine } from "./Status";

interface Props {
  rows: DeviceRow[];
  project: { slug: string; timezone: string };
  types: ReadonlyMap<string, DeviceType>;
  latest: ReadonlyMap<string, ReadonlyMap<string, Latest>>;
  decl: DeclState;
  sort: SortKey;
  dir: "asc" | "desc";
  onSort: (key: SortKey) => void;
  onOpen: (id: string) => void;
  now: Date;
  /** Rows chosen for a bulk job, and how to change the choice. */
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
}

const COLUMNS: { key: SortKey | null; label: string }[] = [
  { key: "name", label: "Device" },
  { key: "site", label: "Site" },
  { key: "status", label: "Status" },
  { key: null, label: "Readings" },
];

export function DeviceTable({ rows, project, types, latest, decl, sort, dir, onSort, onOpen, now, selected, onToggle }: Props): ReactElement {
  const navigate = useNavigate();
  const location = useLocation();
  const list = `${location.pathname}${location.search}`;
  const page = (id: string) => navigate(links.device(project.slug, id), { state: { list } });
  const onKey = (e: KeyboardEvent<HTMLTableRowElement>, id: string) => {
    if (e.target !== e.currentTarget) return; // a link or button inside the row has its own keys
    if (e.key === " ") {
      e.preventDefault();
      onOpen(id);
    } else if (e.key === "Enter") {
      e.preventDefault();
      page(id);
    }
  };
  const inControl = (e: MouseEvent) => (e.target as HTMLElement).closest("a, button, input, select, summary") !== null;
  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Devices">
      <table className="devices">
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Select</span>
            </th>
            {COLUMNS.map((c) => (
              <th key={c.label} scope="col" aria-sort={c.key === sort ? (dir === "asc" ? "ascending" : "descending") : undefined}>
                {c.key ? (
                  <button type="button" className="sort" onClick={() => onSort(c.key!)}>
                    {c.label}
                    <span aria-hidden="true">{c.key === sort ? (dir === "asc" ? " ▲" : " ▼") : ""}</span>
                  </button>
                ) : (
                  c.label
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              tabIndex={0}
              data-id={row.id}
              data-out={row.inService ? undefined : "true"}
              onKeyDown={(e) => onKey(e, row.id)}
              onClick={(e) => !inControl(e) && onOpen(row.id)}
              onDoubleClick={(e) => !inControl(e) && page(row.id)}
              aria-label={row.name}
            >
              <td className="select-cell">
                <input type="checkbox" aria-label={`Select ${row.name}`} checked={selected.has(row.id)} onChange={() => onToggle(row.id)} />
              </td>
              <td>
                <div className="device-cell">
                  <KindMark kind={row.kind} quiet={row.liveness !== "reporting"} />
                  <div>
                    <Link to={links.device(project.slug, row.id)} state={{ list }}>
                      {row.name}
                    </Link>
                    {!row.inService && <span className="tag">Out of service</span>}
                    <div className="muted small">
                      {kindWords(row.kind)} · <span className="mono">{row.externalId}</span>
                    </div>
                  </div>
                </div>
              </td>
              <td>{row.zone ? <Link to={links.site(project.slug, row.zone.id)}>{row.zone.name}</Link> : <span className="muted">–</span>}</td>
              <td>
                <StatusIndicator row={row} />
                <div className="small">
                  <StatusLine row={row} zone={project.timezone} now={now} />
                </div>
              </td>
              <td>
                <LeadReadings row={row} type={types.get(row.typeId)} latest={latest.get(row.id)} decl={decl} zone={project.timezone} now={now} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
