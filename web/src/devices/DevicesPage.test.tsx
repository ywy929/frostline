// The devices page against a fake sentrel: tiles, filters, search, sort, paging, keys, and the
// readings cell while the declarations load or fail.
import { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppRoutes, Providers } from "../App";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";

const PROJECT = { id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: false, plan: { width: 120, height: 80 } };
const ME = {
  kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" },
  scopes: ["alarms:read", "hierarchy:read", "telemetry:read"], platformAdmin: false, role: "admin",
  tenants: [{ id: "t1", slug: "northwind", name: "Northwind", role: "admin" }],
};
const TYPES = [
  { id: "t-probe", name: "Probe", kind: "probe", service: "freezing", lead: ["air.temperature"], channels: [{ key: "air.temperature", dataType: "number", unit: "°C", label: "Air" }], reportingIntervalSeconds: 60, staleAfterSeconds: null },
  { id: "t-door", name: "Door sensor", kind: "door", service: "docks", lead: ["door.open"], channels: [{ key: "door.open", dataType: "boolean", kind: "state", stateWords: ["closed", "open"], label: "Door" }], reportingIntervalSeconds: 60, staleAfterSeconds: null },
];

interface Device {
  id: string;
  name: string;
  typeId: string;
  inService?: boolean;
  liveness?: "reporting" | "silent" | "unknown";
  livenessReason?: string | null;
}

function devices(): Device[] {
  const out: Device[] = [];
  for (let i = 1; i <= 52; i++) out.push({ id: `p${String(i).padStart(2, "0")}`, name: `Probe ${i}`, typeId: "t-probe" });
  for (let i = 1; i <= 8; i++) out.push({ id: `d${i}`, name: `Door ${i}`, typeId: "t-door" });
  out[2]!.liveness = "silent";
  out[3]!.liveness = "unknown";
  out[3]!.livenessReason = "never_reported";
  out.push({ id: "x1", name: "Retired probe", typeId: "t-probe", inService: false, liveness: "unknown", livenessReason: "out_of_service" });
  out.push({ id: "x2", name: "Retired door", typeId: "t-door", inService: false, liveness: "unknown", livenessReason: "out_of_service" });
  return out;
}

interface Server {
  types: "ok" | "fail";
}

function rig(server: Server = { types: "ok" }) {
  const list = devices();
  const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
  const fetchImpl = (async (url: string | URL | Request) => {
    const u = new URL(String(url), "http://x");
    const path = u.pathname;
    if (path === "/api/v1/auth/me") return ok(ME);
    if (path === "/api/v1/sites") return ok({ items: [PROJECT], nextCursor: null });
    if (path === "/api/v1/sites/s1/status") {
      return ok({
        serverNow: "2026-11-29T14:00:00Z",
        site: { id: "s1", name: "Eastgate", timezone: "Europe/London" },
        alarms: [],
        truncated: false,
        devices: list.map((d) => ({
          id: d.id, name: d.name, externalId: `ext-${d.id}`, zone: { id: "z1", name: "Freezer 1" },
          type: d.typeId, typeId: d.typeId, inService: d.inService ?? true,
          lastReportAt: new Date(Date.now() - 60_000).toISOString(), secondsSinceLastReport: 60,
          liveness: d.liveness ?? "reporting", livenessReason: d.livenessReason ?? null,
          plan: d.id.startsWith("d") ? null : { x: Number(d.id.slice(1)) % 100, y: 10 }, flags: [],
          intervalSeconds: 60, thresholdSeconds: 180, thresholdFrom: "interval", consecutivePullFailures: null,
        })),
      });
    }
    if (path === "/api/v1/sites/s1/zones") return ok({ items: [{ id: "z1", name: "Freezer 1", plan: { x: 2, y: 2, width: 28, height: 24 } }], nextCursor: null });
    if (path === "/api/v1/device-types") return server.types === "ok" ? ok({ items: TYPES, nextCursor: null }) : new Response("", { status: 503 });
    if (path === "/api/v1/telemetry/latest") {
      const ids = u.searchParams.getAll("deviceId");
      const ts = new Date(Date.now() - 60_000).toISOString();
      return ok({
        items: ids.map((id) => ({
          deviceId: id,
          readings: id.startsWith("p") ? [{ key: "air.temperature", ts, value: -18.25 }] : [{ key: "door.open", ts, value: false }],
        })),
        missing: [],
      });
    }
    return ok({ items: [], nextCursor: null });
  }) as typeof fetch;
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = new SessionStore({ fetchImpl, storage: memoryStorage({ "frostline.token": "tok" }), queries });
  return { store, queries, server };
}

async function open(url: string, server?: Server) {
  const r = rig(server);
  window.history.replaceState({}, "", url);
  await act(() => r.store.restore());
  render(
    <Providers store={r.store} queries={r.queries}>
      <AppRoutes />
    </Providers>,
  );
  await screen.findByRole("heading", { name: "Devices" });
  if (url.includes("view=plan")) await screen.findByRole("group", { name: "Floor plan of Eastgate" });
  else await screen.findByRole("region", { name: "Devices" });
  return r;
}

const params = () => new URLSearchParams(window.location.search);
const bodyRows = () => within(screen.getByRole("region", { name: "Devices" })).getAllByRole("row").slice(1);

describe("the devices page", () => {
  test("fifty a page, out-of-service hidden and counted", async () => {
    await open("/p/eastgate/devices");
    expect(bodyRows()).toHaveLength(50);
    expect(screen.getByText("Page 1 of 2 · 60 devices")).toBeInTheDocument();
    expect(screen.getByText("2 out of service hidden")).toBeInTheDocument();
  });

  test("the tiles count the whole project and filter when pressed", async () => {
    await open("/p/eastgate/devices?page=2");
    const attention = screen.getByRole("button", { name: /Needing attention/ });
    expect(attention).toHaveTextContent("2");
    expect(screen.getByRole("button", { name: /Reporting of monitored/ })).toHaveTextContent("58 of 60");
    await userEvent.click(attention);
    expect(attention).toHaveAttribute("aria-pressed", "true");
    expect(bodyRows().map((r) => r.getAttribute("aria-label"))).toEqual(["Probe 3", "Probe 4"]);
    expect(params().get("tile")).toBe("attention");
    expect(params().get("page")).toBeNull(); // back to page one
  });

  test("a kind chip narrows the list and says how many", async () => {
    await open("/p/eastgate/devices");
    const doors = screen.getByRole("button", { name: /Door 8/ });
    await userEvent.click(doors);
    expect(params().get("kind")).toBe("door");
    expect(bodyRows()).toHaveLength(8);
  });

  test("search filters as you type; an empty result offers to clear it", async () => {
    await open("/p/eastgate/devices");
    await userEvent.type(screen.getByRole("searchbox", { name: "Search devices" }), "door 3");
    expect(params().get("q")).toBe("door 3");
    expect(bodyRows().map((r) => r.getAttribute("aria-label"))).toEqual(["Door 3"]);
    await userEvent.type(screen.getByRole("searchbox"), "x");
    expect(screen.getByText(/No device matches/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(params().get("q")).toBeNull();
    expect(screen.getByRole("searchbox")).toHaveValue("");
  });

  test("sorting by status puts trouble first and says so", async () => {
    await open("/p/eastgate/devices");
    await userEvent.click(screen.getByRole("button", { name: /Status/ }));
    expect(screen.getByRole("columnheader", { name: /Status/ })).toHaveAttribute("aria-sort", "ascending");
    expect(bodyRows().slice(0, 2).map((r) => r.getAttribute("aria-label"))).toEqual(["Probe 3", "Probe 4"]);
  });

  test("readings are labelled and follow the reading rules", async () => {
    await open("/p/eastgate/devices");
    const probe = screen.getByRole("row", { name: "Probe 1" });
    await waitFor(() => expect(probe).toHaveTextContent("Air -18.3 °C"));
    expect(screen.getByRole("row", { name: "Door 1" })).toHaveTextContent("Door closed");
  });

  test("a failed declarations read offers a retry and never shows no data", async () => {
    await open("/p/eastgate/devices", { types: "fail" });
    expect(await screen.findByText("The readings could not be loaded.")).toBeInTheDocument();
    const probe = screen.getByRole("row", { name: "Probe 1" });
    expect(probe).toHaveTextContent("Not loaded");
    expect(probe).not.toHaveTextContent("–");
  });

  test("Space opens the panel, Enter the page; keys inside a link are the link's", async () => {
    await open("/p/eastgate/devices");
    const row = screen.getByRole("row", { name: "Probe 1" });
    fireEvent.keyDown(within(row).getByRole("link", { name: "Probe 1" }), { key: " " });
    expect(params().get("device")).toBeNull();
    fireEvent.keyDown(row, { key: " " });
    expect(params().get("device")).toBe("p01");
    fireEvent.keyDown(row, { key: "Enter" });
    expect(window.location.pathname).toBe("/p/eastgate/devices/p01");
  });

  test("a shared link keeps its filters, and a page past the end shows the last", async () => {
    await open("/p/eastgate/devices?kind=probe&page=9");
    expect(params().get("kind")).toBe("probe");
    expect(screen.getByText("Page 2 of 2 · 52 devices")).toBeInTheDocument();
    expect(bodyRows()).toHaveLength(2);
  });

  test("the floor plan draws the same list, with the legend as its filter", async () => {
    await open("/p/eastgate/devices");
    await userEvent.click(screen.getByRole("button", { name: "Floor plan" }));
    expect(params().get("view")).toBe("plan");
    const plan = await screen.findByRole("group", { name: "Floor plan of Eastgate" });
    expect(within(plan).getByText("Freezer 1")).toBeInTheDocument();
    expect(within(plan).getAllByRole("button")).toHaveLength(52); // probes have points; doors do not
    expect(screen.getByText(/8 devices have no place on the plan/)).toBeInTheDocument();
    await userEvent.click(within(plan).getByRole("button", { name: "Probe 3, Overdue" }));
    expect(params().get("device")).toBe("p03");
  });

  test("the legend's last active chip stays on", async () => {
    await open("/p/eastgate/devices?view=plan");
    await screen.findByRole("group", { name: "Floor plan of Eastgate" });
    const legend = screen.getByRole("group", { name: "Show on the plan" });
    await userEvent.click(within(legend).getByRole("button", { name: /Reporting/ }));
    await userEvent.click(within(legend).getByRole("button", { name: /Unknown/ }));
    await userEvent.click(within(legend).getByRole("button", { name: /Not monitored/ }));
    await userEvent.click(within(legend).getByRole("button", { name: /Out of service/ }));
    expect(params().get("show")).toBe("overdue");
    expect(within(legend).getByRole("button", { name: /Overdue/ })).toBeDisabled();
    const plan = screen.getByRole("group", { name: "Floor plan of Eastgate" });
    expect(within(plan).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Probe 3, Overdue"]);
  });
});
