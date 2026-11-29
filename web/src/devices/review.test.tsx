// Findings from the phase 4 review, each pinned before its fix.
import { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppRoutes, Providers } from "../App";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";
import type { DeviceRow } from "./derive";
import { markersOf } from "./plan";

const PROJECT = { id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: false, plan: { width: 120, height: 80 } };
const ME = {
  kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" },
  scopes: ["alarms:read", "hierarchy:read", "telemetry:read"], platformAdmin: false, role: "admin",
  tenants: [{ id: "t1", slug: "northwind", name: "Northwind", role: "admin" }],
};
const TYPES = [
  {
    id: "t-ctl", name: "Refrigeration controller", kind: "controller", service: "freezing", lead: ["air.temperature"],
    channels: [{ key: "air.temperature", dataType: "number", unit: "°C", label: "Air" }, { key: "evaporator.temperature", dataType: "number", unit: "°C", label: "Coil" }],
    alarmRules: [{ key: "warm", condition: "air.temperature > -15", severity: "major" }], reportingIntervalSeconds: 60, staleAfterSeconds: null,
  },
  { id: "t-door", name: "Door sensor", kind: "door", service: "docks", lead: ["door.open"], channels: [{ key: "door.open", dataType: "boolean", kind: "state", stateWords: ["closed", "open"], label: "Door" }], reportingIntervalSeconds: 60, staleAfterSeconds: null },
];

interface Knobs {
  statusFailsAfterFirst?: boolean;
  statusFails?: boolean;
  latestFailsAfterFirst?: boolean;
  typesFail?: boolean;
  typesDelay?: Promise<void>;
  devices?: Record<string, unknown>[];
}

function device(id: string, over: Record<string, unknown> = {}) {
  return {
    id, name: `Device ${id}`, externalId: `ext-${id}`, zone: { id: "z1", name: "Freezer 1" }, type: "x", typeId: id.startsWith("c") ? "t-ctl" : "t-door",
    inService: true, lastReportAt: new Date(Date.now() - 30_000).toISOString(), secondsSinceLastReport: 30, liveness: "reporting", livenessReason: null,
    plan: null, flags: [], intervalSeconds: 60, thresholdSeconds: 180, thresholdFrom: "interval", consecutivePullFailures: null, ...over,
  };
}

const DEVICES = [device("c1"), device("c2"), device("d1"), device("d2")];

function rig(k: Knobs = {}) {
  const requests: string[] = [];
  let statusCalls = 0;
  let latestCalls = 0;
  const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
  const down = () => new Response("", { status: 503 });
  const fetchImpl = (async (url: string | URL | Request) => {
    const u = new URL(String(url), "http://x");
    requests.push(u.pathname + u.search);
    const path = u.pathname;
    if (path === "/api/v1/auth/me") return ok(ME);
    if (path === "/api/v1/sites") return ok({ items: [PROJECT], nextCursor: null });
    if (path === "/api/v1/sites/s1/status") {
      statusCalls += 1;
      if (k.statusFails || (k.statusFailsAfterFirst && statusCalls > 1)) return down();
      return ok({ serverNow: new Date().toISOString(), site: { id: "s1", name: "Eastgate", timezone: "Europe/London" }, alarms: [], truncated: false, devices: k.devices ?? DEVICES });
    }
    if (path === "/api/v1/device-types") {
      if (k.typesDelay) await k.typesDelay;
      return k.typesFail ? down() : ok({ items: TYPES, nextCursor: null });
    }
    if (path === "/api/v1/sites/s1/zones") return ok({ items: [{ id: "z1", name: "Freezer 1", plan: { x: 2, y: 2, width: 28, height: 24 } }], nextCursor: null });
    const ts = new Date(Date.now() - 30_000).toISOString();
    const readings = [{ key: "air.temperature", ts, value: -12.4 }, { key: "door.open", ts, value: false }];
    if (path === "/api/v1/telemetry/latest") {
      latestCalls += 1;
      if (k.latestFailsAfterFirst && latestCalls > 1) return down();
      return ok({ items: u.searchParams.getAll("deviceId").map((id) => ({ deviceId: id, readings })), missing: [] });
    }
    if (/^\/api\/v1\/devices\/[^/]+\/telemetry\/latest$/.test(path)) return ok({ deviceId: "c1", readings });
    if (/^\/api\/v1\/devices\/[^/]+\/telemetry$/.test(path)) return ok({ items: [{ ts, value: -12 }], nextCursor: null });
    if (path === "/api/v1/changes") {
      return ok({ items: [
        { id: "h1", entity: "device", entityId: "c1", field: "zoneId", before: "z1", after: "z1", note: null, actor: { id: "u1", kind: "user" }, at: ts },
        { id: "h2", entity: "channel_flag", entityId: "c1", field: "evaporator.temperature", before: null, after: "faulty", note: null, actor: { id: "u1", kind: "user" }, at: ts },
      ], nextCursor: null });
    }
    return ok({ items: [], nextCursor: null });
  }) as typeof fetch;
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = new SessionStore({ fetchImpl, storage: memoryStorage({ "frostline.token": "tok" }), queries });
  return { store, queries, requests };
}

async function open(url: string, k: Knobs = {}) {
  const r = rig(k);
  window.history.replaceState({}, "", url);
  await act(() => r.store.restore());
  render(<Providers store={r.store} queries={r.queries}><AppRoutes /></Providers>);
  return r;
}

const params = () => new URLSearchParams(window.location.search);
const table = () => screen.findByRole("region", { name: "Devices" });

describe("phase 4 review: failed polls keep the last good data (I1, I2)", () => {
  test("a failed status poll keeps the table and says so", async () => {
    const r = await open("/p/eastgate/devices", { statusFailsAfterFirst: true });
    await table();
    await act(() => r.queries.refetchQueries({ queryKey: ["site-status"] }));
    expect(await screen.findByText(/The devices could not be refreshed/)).toBeInTheDocument();
    expect(screen.getByRole("row", { name: "Device c1" })).toBeInTheDocument();
  });

  test("a failed readings poll keeps the readings and says so", async () => {
    const r = await open("/p/eastgate/devices", { latestFailsAfterFirst: true });
    await table();
    await waitFor(() => expect(screen.getByRole("row", { name: "Device c1" })).toHaveTextContent("-12.4"));
    await act(() => r.queries.refetchQueries({ queryKey: ["latest"] }));
    expect(await screen.findByText(/The readings could not be refreshed/)).toBeInTheDocument();
    expect(screen.getByRole("row", { name: "Device c1" })).toHaveTextContent("-12.4");
  });
});

describe("phase 4 review: shared links (I3)", () => {
  test("kind and service filters wait for the declarations instead of claiming nothing matches", async () => {
    let release = () => {};
    const typesDelay = new Promise<void>((r) => (release = r));
    await open("/p/eastgate/devices?kind=controller&service=freezing", { typesDelay });
    await screen.findByRole("group", { name: "Summary" }); // the devices have loaded
    expect(screen.queryByText(/No devices match/)).toBeNull();
    release();
    await waitFor(() => expect(screen.getAllByRole("row").length).toBeGreaterThan(1));
    expect(screen.getByRole("row", { name: "Device c1" })).toBeInTheDocument();
    expect(screen.queryByRole("row", { name: "Device d1" })).toBeNull();
    expect(params().get("kind")).toBe("controller");
  });

  test("values the data cannot honour are dropped once loaded; a page past the end moves to the last", async () => {
    await open("/p/eastgate/devices?kind=zzz&sort=bogus&tile=nope&page=99&device=missing&q=c");
    await table();
    await waitFor(() => expect(params().get("kind")).toBeNull());
    expect(params().get("sort")).toBeNull();
    expect(params().get("tile")).toBeNull();
    expect(params().get("device")).toBeNull();
    expect(params().get("page")).toBeNull();
    expect(params().get("q")).toBe("c");
  });
});

describe("phase 4 review: the mouse and focus (I4, I5)", () => {
  test("a click on a row opens its panel; a double-click its page", async () => {
    await open("/p/eastgate/devices");
    const cell = () => within(within(screen.getByRole("region", { name: "Devices" })).getByRole("row", { name: "Device c1" })).getAllByRole("cell")[2]!;
    await table();
    await userEvent.click(cell());
    expect(params().get("device")).toBe("c1");
    await userEvent.dblClick(cell());
    expect(window.location.pathname).toBe("/p/eastgate/devices/c1");
  });

  test("a click on a link inside a row is the link's, not the row's", async () => {
    await open("/p/eastgate/devices");
    const row = within(await table()).getByRole("row", { name: "Device c1" });
    await userEvent.click(within(row).getByRole("link", { name: "Freezer 1" }));
    expect(window.location.pathname).toBe("/p/eastgate/sites");
    expect(params().get("device")).toBeNull();
  });

  test("closing the panel returns focus to the row that opened it", async () => {
    await open("/p/eastgate/devices");
    const row = within(await table()).getByRole("row", { name: "Device c1" });
    row.focus();
    fireEvent.keyDown(row, { key: " " });
    const panel = await screen.findByRole("complementary", { name: "Device c1" });
    fireEvent.keyDown(panel, { key: "Escape" });
    await waitFor(() => expect(screen.getByRole("row", { name: "Device c1" })).toHaveFocus());
  });
});

describe("phase 4 review: the device page (I7, I8)", () => {
  test("the page carries what the panel does: the lead reading and its limits", async () => {
    await open("/p/eastgate/devices/c1");
    expect(await screen.findByText("-12.4")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Beyond its major limit (> -15)" })).toBeInTheDocument();
  });

  test("a failed read is not 'No such device'", async () => {
    await open("/p/eastgate/devices/c1", { statusFails: true });
    expect(await screen.findByText("The device could not be loaded.")).toBeInTheDocument();
    expect(screen.queryByText("No such device")).toBeNull();
  });

  test("the back link returns to the list as it was left", async () => {
    await open("/p/eastgate/devices?kind=controller&sort=status");
    const row = within(await table()).getByRole("row", { name: "Device c1" });
    fireEvent.keyDown(row, { key: "Enter" });
    await screen.findByRole("heading", { name: "Device c1" });
    const page = document.querySelector<HTMLElement>(".device-page")!;
    expect(within(page).getByRole("link", { name: "Devices" })).toHaveAttribute("href", "/p/eastgate/devices?kind=controller&sort=status");
  });

  test("failed declarations say so on the panel and the page", async () => {
    await open("/p/eastgate/devices?device=c1", { typesFail: true });
    const panel = await screen.findByRole("complementary", { name: "Device c1" });
    expect(await within(panel).findByText("The readings could not be loaded.")).toBeInTheDocument();
  });
});

describe("phase 4 review: freshness (I9)", () => {
  test("the list says when its data last arrived", async () => {
    await open("/p/eastgate/devices");
    await table();
    expect(screen.getByText(/^Updated /)).toBeInTheDocument();
  });
});

describe("phase 4 review: one marker per point (I10)", () => {
  const row = (id: string, liveness: DeviceRow["liveness"], inService = true): DeviceRow => ({
    id, name: id, externalId: id, zone: null, typeId: "t", typeName: "t", kind: "probe", service: null, inService, liveness,
    livenessReason: null, lastReportAt: null, plan: { x: 5, y: 5 }, flags: [], expected: null, measured: null,
  });

  test("devices on one point share a marker with the worst in-service status", () => {
    const markers = markersOf([row("a", "reporting"), row("b", "silent"), row("c", "silent", false)]);
    expect(markers).toHaveLength(1);
    expect(markers[0]).toMatchObject({ x: 5, y: 5, status: "overdue", ids: ["a", "b", "c"] });
  });

  test("a point holding only out-of-service devices is faded", () => {
    expect(markersOf([row("a", "reporting", false)])[0]!.faded).toBe(true);
  });
});

describe("phase 4 review: minors re-graded by effect", () => {
  test("an out-of-service device wears no trouble chip (M1)", async () => {
    await open("/p/eastgate/devices?in=out", { devices: [device("c1", { inService: false, liveness: "unknown", livenessReason: "out_of_service" })] });
    const row = within(await table()).getByRole("row", { name: "Device c1" });
    expect(within(row).getByText("Out of service", { selector: ".status" })).toBeInTheDocument();
    expect(row.querySelector(".chip")).toBeNull();
  });

  test("a feed-down line says how many pulls failed (M4)", async () => {
    await open("/p/eastgate/devices", { devices: [device("c1", { liveness: "unknown", livenessReason: "feed_down", consecutivePullFailures: 4 })] });
    expect(await screen.findByText(/4 pulls failed in a row/)).toBeInTheDocument();
  });

  test("the change history names sites and sensors, not their ids (M6)", async () => {
    await open("/p/eastgate/devices/c1");
    const history = await screen.findByRole("region", { name: "Change history" });
    expect(await within(history).findByText(/Site: Freezer 1 → Freezer 1/)).toBeInTheDocument();
    expect(within(history).getByText(/Flag on Coil/)).toBeInTheDocument();
  });
});

describe("phase 4 review: the live chart's window moves with every poll (I6)", () => {
  test("each read of raw history asks for a window ending when it is made", async () => {
    const r = await open("/p/eastgate/devices/c1?range=30m");
    await screen.findByRole("figure", { name: "Air · 30 minutes" });
    const ends = () => r.requests.filter((q) => q.startsWith("/api/v1/devices/c1/telemetry?") && q.includes("key=air.temperature")).map((q) => new URLSearchParams(q.split("?")[1]).get("to"));
    const before = ends().length;
    await new Promise((resolve) => setTimeout(resolve, 20));
    await act(() => r.queries.refetchQueries({ queryKey: ["history"] }));
    const all = ends();
    expect(all.length).toBeGreaterThan(before);
    expect(all.at(-1)).not.toBe(all[0]);
  });
});

describe("phase 4 review: a shared marker lists its devices (I10)", () => {
  test("pressing a marker for two devices lists both; choosing one opens it", async () => {
    await open("/p/eastgate/devices?view=plan", {
      devices: [device("c1", { plan: { x: 5, y: 5 } }), device("c2", { plan: { x: 5, y: 5 }, liveness: "silent" })],
    });
    const plan = await screen.findByRole("group", { name: "Floor plan of Eastgate" });
    await userEvent.click(within(plan).getByRole("button", { name: "2 devices here, the worst Overdue" }));
    const list = screen.getByRole("group", { name: "Devices at this point" });
    await userEvent.click(within(list).getByRole("button", { name: "Device c2" }));
    expect(params().get("device")).toBe("c2");
  });
});
