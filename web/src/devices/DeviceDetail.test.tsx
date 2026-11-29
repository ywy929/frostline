// A device's side panel and page (§3.13-3.15) against a fake sentrel.
import { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppRoutes, Providers } from "../App";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";

const PROJECT = { id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: false, plan: null };
const ME = {
  kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" },
  scopes: ["alarms:read", "hierarchy:read", "telemetry:read"], platformAdmin: false, role: "admin",
  tenants: [{ id: "t1", slug: "northwind", name: "Northwind", role: "admin" }],
};
const TYPE = {
  id: "t-ctl", name: "Refrigeration controller", kind: "controller", service: "freezing",
  lead: ["air.temperature", "defrost.active"],
  channels: [
    { key: "air.temperature", dataType: "number", unit: "°C", label: "Air", kind: "measurement" },
    { key: "defrost.active", dataType: "boolean", kind: "state", stateWords: ["off", "defrosting"], label: "Defrost" },
    { key: "evaporator.temperature", dataType: "number", unit: "°C", label: "Coil" },
  ],
  alarmRules: [{ key: "warm", condition: "air.temperature > -15", severity: "major" }],
  reportingIntervalSeconds: 60, staleAfterSeconds: null,
};

function rig() {
  const requests: string[] = [];
  const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
  const now = Date.now();
  const fetchImpl = (async (url: string | URL | Request) => {
    const u = new URL(String(url), "http://x");
    requests.push(u.pathname + u.search);
    const path = u.pathname;
    if (path === "/api/v1/auth/me") return ok(ME);
    if (path === "/api/v1/sites") return ok({ items: [PROJECT], nextCursor: null });
    if (path === "/api/v1/sites/s1/status") {
      return ok({
        serverNow: new Date(now).toISOString(), site: { id: "s1", name: "Eastgate", timezone: "Europe/London" }, alarms: [], truncated: false,
        devices: [{
          id: "c1", name: "Freezer 1 controller", externalId: "eastgate-f1-ctl", zone: { id: "z1", name: "Freezer 1" },
          type: TYPE.name, typeId: TYPE.id, inService: true, lastReportAt: new Date(now - 30_000).toISOString(), secondsSinceLastReport: 30,
          liveness: "reporting", livenessReason: null, plan: null,
          flags: [{ channelKey: "evaporator.temperature", state: "faulty", note: "Cable cut", setBy: { id: "u1", kind: "user" }, setAt: new Date(now).toISOString() }],
          intervalSeconds: 60, thresholdSeconds: 180, thresholdFrom: "interval", consecutivePullFailures: null,
        }],
      });
    }
    if (path === "/api/v1/device-types") return ok({ items: [TYPE], nextCursor: null });
    if (path === "/api/v1/telemetry/latest" || path === "/api/v1/devices/c1/telemetry/latest") {
      const ts = new Date(now - 30_000).toISOString();
      const readings = [
        { key: "air.temperature", ts, value: -12.4 },
        { key: "defrost.active", ts, value: false },
        { key: "evaporator.temperature", ts, value: -200 },
      ];
      return path.endsWith("/latest") && path.startsWith("/api/v1/devices") ? ok({ deviceId: "c1", readings }) : ok({ items: [{ deviceId: "c1", readings }], missing: [] });
    }
    if (path === "/api/v1/devices/c1/telemetry") {
      return ok({ items: Array.from({ length: 30 }, (_, i) => ({ ts: new Date(now - (30 - i) * 60_000).toISOString(), value: -18 + i * 0.1 })), nextCursor: null });
    }
    if (path === "/api/v1/sites/s1/telemetry/aggregate") {
      return ok({ bucket: "hour", fn: "avg", timezone: "Europe/London", series: [{ deviceId: "c1", points: Array.from({ length: 24 }, (_, i) => ({ start: new Date(now - (24 - i) * 3_600_000).toISOString(), value: -18 + (i % 3), count: 60 })) }] });
    }
    if (path === "/api/v1/changes") {
      return ok({ items: [{ id: "ch1", entity: "device", entityId: "c1", field: "inService", before: false, after: true, note: "Back from repair", actor: { id: "u1", kind: "user" }, at: new Date(now - 86_400_000).toISOString() }], nextCursor: null });
    }
    return ok({ items: [], nextCursor: null });
  }) as typeof fetch;
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = new SessionStore({ fetchImpl, storage: memoryStorage({ "frostline.token": "tok" }), queries });
  return { store, queries, requests };
}

async function open(url: string) {
  const r = rig();
  window.history.replaceState({}, "", url);
  await act(() => r.store.restore());
  render(
    <Providers store={r.store} queries={r.queries}>
      <AppRoutes />
    </Providers>,
  );
  return r;
}

const params = () => new URLSearchParams(window.location.search);

describe("the side panel", () => {
  test("names the device, its status and the settings behind it", async () => {
    await open("/p/eastgate/devices?device=c1");
    const panel = await screen.findByRole("complementary", { name: "Freezer 1 controller" });
    expect(within(panel).getByText("Reporting")).toBeInTheDocument();
    expect(within(panel).getByText("Expected every 1 min · overdue after 3 min (three intervals)")).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: "Open the device page" })).toHaveAttribute("href", "/p/eastgate/devices/c1");
  });

  test("leads with the first reading against its limits", async () => {
    await open("/p/eastgate/devices?device=c1");
    const panel = await screen.findByRole("complementary", { name: "Freezer 1 controller" });
    expect(await within(panel).findByText("-12.4")).toBeInTheDocument();
    expect(within(panel).getByRole("img", { name: "Beyond its major limit (> -15)" })).toBeInTheDocument();
  });

  test("Escape closes it", async () => {
    await open("/p/eastgate/devices?device=c1");
    const panel = await screen.findByRole("complementary", { name: "Freezer 1 controller" });
    fireEvent.keyDown(panel, { key: "Escape" });
    expect(params().get("device")).toBeNull();
    expect(screen.queryByRole("complementary", { name: "Freezer 1 controller" })).toBeNull();
  });
});

describe("the device page", () => {
  test("a day of hourly averages by default; thirty minutes reads raw samples", async () => {
    const r = await open("/p/eastgate/devices/c1");
    expect(await screen.findByRole("heading", { name: "Freezer 1 controller" })).toBeInTheDocument();
    expect(await screen.findByRole("figure", { name: "Air · 24 hours" })).toBeInTheDocument();
    expect(r.requests.some((q) => q.startsWith("/api/v1/sites/s1/telemetry/aggregate") && q.includes("bucket=hour") && q.includes("fn=avg") && q.includes("deviceId=c1"))).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "30 minutes" }));
    expect(params().get("range")).toBe("30m");
    expect(await screen.findByRole("figure", { name: "Air · 30 minutes" })).toBeInTheDocument();
    expect(r.requests.some((q) => q.startsWith("/api/v1/devices/c1/telemetry?") && q.includes("key=air.temperature"))).toBe(true);
  });

  test("sensors switch on and off, and the last one stays on", async () => {
    await open("/p/eastgate/devices/c1");
    await screen.findByRole("figure", { name: "Air · 24 hours" });
    const sensors = screen.getByRole("group", { name: "Sensors" });
    await userEvent.click(within(sensors).getByRole("button", { name: "Coil" }));
    expect(await screen.findByRole("figure", { name: "Coil · 24 hours" })).toBeInTheDocument();
    expect(screen.getByText("Flagged faulty: Cable cut")).toBeInTheDocument();
    await userEvent.click(within(sensors).getByRole("button", { name: "Coil" }));
    const air = within(sensors).getByRole("button", { name: "Air" });
    expect(air).toBeDisabled();
  });

  test("the change history lists who changed what, and why", async () => {
    await open("/p/eastgate/devices/c1");
    const history = await screen.findByRole("region", { name: "Change history" });
    expect(await within(history).findByText(/In service: no → yes/)).toBeInTheDocument();
    expect(within(history).getByText("Back from repair")).toBeInTheDocument();
  });
});
