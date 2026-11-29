// The devices page's derivation (§3.1-3.6): one list of the project's devices, filtered,
// searched, sorted and paged in the browser; tiles always count the whole project.
import {
  cleanup,
  applyFilters,
  DEFAULT_FILTERS,
  kindChips,
  pageOf,
  serviceOptions,
  sortRows,
  statusOf,
  tiles,
  type DeviceRow,
  type Filters,
} from "./derive";

let n = 0;
function row(over: Partial<DeviceRow> = {}): DeviceRow {
  n += 1;
  return {
    id: `d${String(n).padStart(3, "0")}`,
    name: `Probe ${n}`,
    externalId: `rs-${n}`,
    zone: { id: "z1", name: "Freezer 1" },
    typeId: "t1",
    typeName: "Room sensor",
    kind: "probe",
    service: "freezing",
    inService: true,
    liveness: "reporting",
    livenessReason: null,
    lastReportAt: "2026-11-29T14:00:00Z",
    plan: null,
    flags: [],
    expected: null,
    measured: null,
    ...over,
  };
}

const f = (over: Partial<Filters> = {}): Filters => ({ ...DEFAULT_FILTERS, ...over });

describe("status", () => {
  test("sentrel's liveness becomes the console's four statuses", () => {
    expect(statusOf(row({ liveness: "reporting" }))).toBe("reporting");
    expect(statusOf(row({ liveness: "silent" }))).toBe("overdue");
    expect(statusOf(row({ liveness: "unknown", livenessReason: "never_reported" }))).toBe("unknown");
    expect(statusOf(row({ liveness: "unknown", livenessReason: "feed_down" }))).toBe("unknown");
    expect(statusOf(row({ liveness: "unknown", livenessReason: "no_expected_interval" }))).toBe("unmonitored");
    expect(statusOf(row({ liveness: "unknown", livenessReason: "out_of_service" }))).toBe("out");
  });
});

describe("tiles count the whole project's in-service devices, whatever the filters", () => {
  const rows = [
    row(),
    row({ liveness: "silent" }),
    row({ liveness: "unknown", livenessReason: "never_reported" }),
    row({ liveness: "unknown", livenessReason: "no_expected_interval", kind: "camera" }),
    row({ inService: false, liveness: "unknown", livenessReason: "out_of_service" }),
    row({ expected: false, measured: true }),
  ];

  test("in service, reporting of monitored, needing attention, contradicting", () => {
    expect(tiles(rows)).toEqual({ inService: 5, reporting: 2, monitored: 4, attention: 2, mismatch: 1 });
  });

  test("a mismatch needs the device in service, reporting, and both sides known", () => {
    const cases = [
      row({ expected: true, measured: false }),
      row({ expected: true, measured: true }),
      row({ expected: true, measured: null }),
      row({ expected: null, measured: false }),
      row({ expected: true, measured: false, liveness: "silent" }),
      row({ expected: true, measured: false, inService: false }),
    ];
    expect(tiles(cases).mismatch).toBe(1);
  });
});

describe("filters", () => {
  test("in service by default, with out-of-service and all", () => {
    const rows = [row(), row({ inService: false })];
    expect(applyFilters(rows, f()).length).toBe(1);
    expect(applyFilters(rows, f({ inService: "out" })).length).toBe(1);
    expect(applyFilters(rows, f({ inService: "all" })).length).toBe(2);
  });

  test("kinds are a multi-select; none chosen means all", () => {
    const rows = [row({ kind: "probe" }), row({ kind: "door" }), row({ kind: "camera" })];
    expect(applyFilters(rows, f({ kinds: ["door", "camera"] })).map((r) => r.kind)).toEqual(["door", "camera"]);
    expect(applyFilters(rows, f({ kinds: [] })).length).toBe(3);
  });

  test("search matches name or vendor identifier, ignoring case", () => {
    const rows = [row({ name: "Freezer 1 controller", externalId: "eastgate-f1-ctl" }), row({ name: "Dock door", externalId: "EG-DOOR-7" })];
    expect(applyFilters(rows, f({ q: "CONTROLLER" })).length).toBe(1);
    expect(applyFilters(rows, f({ q: "eg-door" })).map((r) => r.name)).toEqual(["Dock door"]);
  });

  test("a tile narrows to what it counts", () => {
    const rows = [row(), row({ liveness: "silent" }), row({ liveness: "unknown", livenessReason: "never_reported" }), row({ expected: true, measured: false })];
    expect(applyFilters(rows, f({ tile: "attention" })).length).toBe(2);
    expect(applyFilters(rows, f({ tile: "reporting" })).length).toBe(2);
    expect(applyFilters(rows, f({ tile: "mismatch" })).length).toBe(1);
  });

  test("a health tile never matches an unmonitored device", () => {
    const rows = [row({ liveness: "unknown", livenessReason: "no_expected_interval" })];
    expect(applyFilters(rows, f({ tile: "attention" }))).toEqual([]);
    expect(applyFilters(rows, f({ tile: "reporting" }))).toEqual([]);
  });

  test("a service narrows to devices of that service", () => {
    const rows = [row({ service: "freezing" }), row({ service: "docks" }), row({ service: null })];
    expect(applyFilters(rows, f({ service: "docks" })).length).toBe(1);
  });
});

describe("a filter with nothing to match is left out", () => {
  test("kind chips only for kinds present under the status and service, with counts", () => {
    const rows = [row({ kind: "probe" }), row({ kind: "probe" }), row({ kind: "door", inService: false }), row({ kind: "camera", service: "docks" })];
    expect(kindChips(rows, f())).toEqual([
      { kind: "camera", count: 1 },
      { kind: "probe", count: 2 },
    ]);
    expect(kindChips(rows, f({ service: "freezing" }))).toEqual([{ kind: "probe", count: 2 }]);
  });

  test("services: none offered when there is only one; the chosen one stays at zero", () => {
    expect(serviceOptions([row({ service: "freezing" }), row({ service: "freezing" })], f())).toEqual([]);
    const rows = [row({ service: "freezing" }), row({ service: "docks", inService: false })];
    expect(serviceOptions(rows, f({ service: "docks" }))).toEqual([
      { service: "docks", count: 0 },
      { service: "freezing", count: 1 },
    ]);
  });
});

describe("sorting", () => {
  test("names in natural order, ignoring case", () => {
    const rows = [row({ name: "probe 10" }), row({ name: "Probe 2" }), row({ name: "probe 1" })];
    expect(sortRows(rows, "name", "asc").map((r) => r.name)).toEqual(["probe 1", "Probe 2", "probe 10"]);
    expect(sortRows(rows, "name", "desc").map((r) => r.name)).toEqual(["probe 10", "Probe 2", "probe 1"]);
  });

  test("status puts trouble first: overdue, unknown, not monitored, reporting", () => {
    const rows = [
      row({ name: "a" }),
      row({ name: "b", liveness: "unknown", livenessReason: "no_expected_interval" }),
      row({ name: "c", liveness: "unknown", livenessReason: "never_reported" }),
      row({ name: "d", liveness: "silent" }),
    ];
    expect(sortRows(rows, "status", "asc").map((r) => r.name)).toEqual(["d", "c", "b", "a"]);
  });

  test("a missing site sorts last in either direction", () => {
    const rows = [row({ name: "a", zone: null }), row({ name: "b", zone: { id: "z2", name: "Dock 1" } }), row({ name: "c", zone: { id: "z3", name: "Chiller 1" } })];
    expect(sortRows(rows, "site", "asc").map((r) => r.name)).toEqual(["c", "b", "a"]);
    expect(sortRows(rows, "site", "desc").map((r) => r.name)).toEqual(["b", "c", "a"]);
  });

  test("ties fall back to name, then id, so polls never reorder", () => {
    const a = row({ name: "Same", id: "d-b" });
    const b = row({ name: "Same", id: "d-a" });
    const c = row({ name: "Other" });
    expect(sortRows([a, b, c], "status", "desc").map((r) => r.id)).toEqual([c.id, "d-a", "d-b"]);
  });
});

describe("paging", () => {
  const rows = Array.from({ length: 120 }, () => row());

  test("fifty a page", () => {
    const p = pageOf(rows, 2);
    expect([p.rows.length, p.page, p.pages, p.rows[0]]).toEqual([50, 2, 3, rows[50]]);
  });

  test("a page past the end moves to the last; below one moves to the first", () => {
    expect(pageOf(rows, 9).page).toBe(3);
    expect(pageOf(rows, 0).page).toBe(1);
    expect(pageOf([], 4)).toEqual({ rows: [], page: 1, pages: 1 });
  });
});

describe("a site filter arriving with a link", () => {
  test("narrows to one site's devices", () => {
    const rows = [row({ zone: { id: "z1", name: "Freezer 1" } }), row({ zone: { id: "z2", name: "Dock 1" } })];
    expect(applyFilters(rows, f({ site: "z2" })).map((r) => r.zone?.name)).toEqual(["Dock 1"]);
  });

  test("a site the project does not have is dropped once loaded", () => {
    expect(cleanup([row({ zone: { id: "z1", name: "Freezer 1" } })], { in: "", kind: "", service: "", tile: "", sort: "", device: "", page: "", site: "nope" }, 1)).toEqual({ site: "" });
  });
});
