// The sites page (§3.19): a sentrel zone is a site, with its devices, health, alarms and
// combined figures; three tiles filter the list; a site opens a panel of its devices.
import { QueryClient } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppRoutes, Providers } from "../App";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";

const TYPES = [
  { id: "t-door", name: "Door sensor", kind: "Door sensor", service: "Refrigeration", lead: ["door.open"], channels: [{ key: "door.open", dataType: "boolean", kind: "state", stateWords: ["shut", "open"], label: "Door" }], reportingIntervalSeconds: 60, staleAfterSeconds: null },
  { id: "t-meter", name: "Compressor meter", kind: "Energy meter", service: "Energy", lead: ["power"], channels: [{ key: "power", dataType: "number", unit: "W", label: "Power", quantity: "power", additive: true }], reportingIntervalSeconds: 60, staleAfterSeconds: null },
];

function dev(id: string, zone: [string, string], typeId: string, over: Record<string, unknown> = {}) {
  return {
    id, name: `Device ${id}`, externalId: `e-${id}`, zone: { id: zone[0], name: zone[1] }, type: typeId, typeId, inService: true,
    lastReportAt: new Date().toISOString(), secondsSinceLastReport: 5, liveness: "reporting", livenessReason: null, plan: null, flags: [],
    intervalSeconds: 60, thresholdSeconds: 180, thresholdFrom: "interval", consecutivePullFailures: null, ...over,
  };
}

const F1: [string, string] = ["z1", "Freezer 1"];
const D1: [string, string] = ["z2", "Dock 1"];

function rig() {
  const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
  const fetchImpl = (async (url: string | URL | Request) => {
    const u = new URL(String(url), "http://x");
    const path = u.pathname;
    if (path === "/api/v1/auth/me") return ok({ kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" }, scopes: ["alarms:read", "hierarchy:read", "telemetry:read"], platformAdmin: false, role: "admin", tenants: [{ id: "t1", slug: "northwind", name: "Northwind", role: "admin" }] });
    if (path === "/api/v1/sites") return ok({ items: [{ id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: false, plan: null }], nextCursor: null });
    if (path === "/api/v1/sites/s1/status") {
      return ok({
        serverNow: new Date().toISOString(), site: { id: "s1", name: "Eastgate", timezone: "Europe/London" }, truncated: false,
        devices: [dev("a", F1, "t-door"), dev("b", F1, "t-door"), dev("m", F1, "t-meter"), dev("c", D1, "t-door", { liveness: "silent" })],
        alarms: [
          { id: "al1", ruleKey: "door_open", severity: "warning", state: "open", raisedAt: new Date().toISOString(), openForSeconds: 60, device: { id: "a", name: "Device a" }, zone: { id: "z1", name: "Freezer 1" }, lastValue: null },
          { id: "al2", ruleKey: "temp_high", severity: "major", state: "open", raisedAt: new Date().toISOString(), openForSeconds: 60, device: { id: "b", name: "Device b" }, zone: { id: "z1", name: "Freezer 1" }, lastValue: null },
        ],
      });
    }
    if (path === "/api/v1/device-types") return ok({ items: TYPES, nextCursor: null });
    if (path === "/api/v1/telemetry/latest") {
      const ts = new Date().toISOString();
      return ok({ items: u.searchParams.getAll("deviceId").map((id) => ({ deviceId: id, readings: id === "m" ? [{ key: "power", ts, value: 2400 }] : [{ key: "door.open", ts, value: id === "a" }] })), missing: [] });
    }
    return ok({ items: [], nextCursor: null });
  }) as typeof fetch;
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = new SessionStore({ fetchImpl, storage: memoryStorage({ "frostline.token": "tok" }), queries });
  return { store, queries };
}

async function open(url: string) {
  const r = rig();
  window.history.replaceState({}, "", url);
  await act(() => r.store.restore());
  render(<Providers store={r.store} queries={r.queries}><AppRoutes /></Providers>);
  return screen.findByRole("table", { name: "Sites" });
}

const params = () => new URLSearchParams(window.location.search);

describe("the sites page", () => {
  test("each site with its devices, health, alarms and combined figures", async () => {
    const table = await open("/p/eastgate/sites");
    const freezer = within(table).getByRole("row", { name: /Freezer 1/ });
    expect(freezer).toHaveTextContent("3 devices");
    expect(freezer).toHaveTextContent("3 of 3 reporting");
    expect(freezer).toHaveTextContent("2 open alarms · worst major");
    expect(await within(table).findByText(/1 of 2 open/)).toBeInTheDocument();
    expect(freezer).toHaveTextContent("Power 2,400 W");
    const dock = within(table).getByRole("row", { name: /Dock 1/ });
    expect(dock).toHaveTextContent("0 of 1 reporting");
    expect(dock).toHaveTextContent("No open alarms");
  });

  test("three tiles count the sites and filter the list", async () => {
    const table = await open("/p/eastgate/sites");
    expect(screen.getByRole("button", { name: /Sites with a device not reporting/ })).toHaveTextContent("1");
    await userEvent.click(screen.getByRole("button", { name: /Sites with open alarms/ }));
    expect(params().get("tile")).toBe("alarms");
    expect(within(table).queryByRole("row", { name: /Dock 1/ })).toBeNull();
    expect(within(table).getByRole("row", { name: /Freezer 1/ })).toBeInTheDocument();
  });

  test("a site opens a panel of its devices", async () => {
    const table = await open("/p/eastgate/sites");
    await userEvent.click(within(table).getByRole("button", { name: "Freezer 1" }));
    expect(params().get("site")).toBe("z1");
    const panel = screen.getByRole("complementary", { name: "Freezer 1" });
    expect(within(panel).getByRole("link", { name: "Device a" })).toHaveAttribute("href", "/p/eastgate/devices/a");
    expect(within(panel).getByRole("link", { name: "All 3 devices in the list" })).toHaveAttribute("href", "/p/eastgate/devices?site=z1");
  });
});
