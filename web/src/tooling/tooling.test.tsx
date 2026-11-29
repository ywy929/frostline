// The vendors and device models pages (§9) against a fake sentrel.
import { QueryClient } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppRoutes, Providers } from "../App";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";

const TYPE = {
  id: "t-probe", name: "Room sensor", kind: "Room probe", service: "Refrigeration", lead: ["air.temperature"],
  channels: [{ key: "air.temperature", dataType: "number", unit: "°C", label: "Air", kind: "measurement" }, { key: "door.open", dataType: "boolean", kind: "state", stateWords: ["shut", "open"], label: "Door" }],
  reportingIntervalSeconds: 30, staleAfterSeconds: null,
};
const QUIET = { ...TYPE, id: "t-quiet", name: "Quiet type" };

function rig(scopes = ["alarms:read", "hierarchy:read", "telemetry:read", "hierarchy:write"]) {
  const requests: string[] = [];
  const writes: { path: string; body: unknown }[] = [];
  const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url), "http://x");
    const path = u.pathname;
    requests.push(path + u.search);
    if (init?.method === "PATCH") {
      writes.push({ path, body: JSON.parse(String(init.body)) });
      return ok(TYPE);
    }
    if (path === "/api/v1/auth/me") return ok({ kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" }, scopes, platformAdmin: false, role: "admin", tenants: [{ id: "t1", slug: "northwind", name: "Northwind", role: "admin" }] });
    if (path === "/api/v1/sites") return ok({ items: [{ id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: false, plan: null }], nextCursor: null });
    if (path === "/api/v1/integrations") return ok({ items: [{ id: "i1", vendor: "polarbase", name: "Polarbase demo", baseUrl: "http://x", credentialRef: "R", credentialPresent: true, pullIntervalSeconds: 60, enabled: true, status: "ok", consecutiveAuthFailures: 0, lastRunAt: new Date().toISOString() }], nextCursor: null });
    if (path === "/api/v1/sites/s1/gateways") {
      return ok({ items: [
        { id: "g1", siteId: "s1", kind: "vendor_cloud", name: "Polarbase gateway", hardwareId: null, integrationId: "i1", pull: { lastPulledAt: new Date(Date.now() - 600_000).toISOString(), lastAttemptAt: new Date().toISOString(), consecutiveFailures: 3, lastError: { class: "transient" } }, plan: null },
        { id: "g2", siteId: "s1", kind: "physical", name: "Gateway A", hardwareId: "gw-a", integrationId: null, pull: null, plan: null },
      ], nextCursor: null });
    }
    if (path === "/api/v1/device-types") return ok({ items: [TYPE, QUIET], nextCursor: null });
    if (path.endsWith("/cadence")) {
      const proposed = u.searchParams.get("proposedStaleAfter");
      if (path.includes("t-quiet")) return ok({ days: 7, devices: 3, medianGapSeconds: null, p95GapSeconds: null, current: { intervalSeconds: 30, staleAfterSeconds: null, thresholdSeconds: 90, reporting: 0, overdue: 0, neverReported: 3 }, proposed: proposed ? { staleAfterSeconds: Number(proposed), reporting: 0, overdue: 0, neverReported: 3 } : null });
      return ok({ days: 7, devices: 20, medianGapSeconds: 30, p95GapSeconds: 45, current: { intervalSeconds: 30, staleAfterSeconds: null, thresholdSeconds: 90, reporting: 18, overdue: 2, neverReported: 0 }, proposed: proposed ? { staleAfterSeconds: Number(proposed), reporting: 20, overdue: 0, neverReported: 0 } : null });
    }
    return ok({ items: [], nextCursor: null });
  }) as typeof fetch;
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = new SessionStore({ fetchImpl, storage: memoryStorage({ "frostline.token": "tok" }), queries });
  return { store, queries, requests, writes };
}

async function open(url: string, scopes?: string[]) {
  const r = rig(scopes);
  window.history.replaceState({}, "", url);
  await act(() => r.store.restore());
  render(<Providers store={r.store} queries={r.queries}><AppRoutes /></Providers>);
  return r;
}

describe("vendors", () => {
  test("each integration with its gateways' pull health", async () => {
    await open("/vendors");
    const integration = await screen.findByRole("region", { name: "Polarbase demo" });
    expect(integration).toHaveTextContent("polarbase");
    const gw = within(integration).getByRole("listitem", { name: /Polarbase gateway/ });
    expect(gw).toHaveTextContent("3 pulls failed in a row");
    expect(gw).toHaveTextContent("Eastgate");
    expect(within(integration).queryByText("Gateway A")).toBeNull();
  });
});

describe("device models", () => {
  test("each type with its declarations and thresholds", async () => {
    await open("/models");
    const row = await screen.findByRole("region", { name: "Room sensor" });
    expect(row).toHaveTextContent("Room probe · Refrigeration");
    expect(row).toHaveTextContent("Expected every 30 s · overdue after 90 s");
    expect(row).toHaveTextContent("Air");
    expect(row).toHaveTextContent("Door (shut / open)");
  });

  test("a proposed threshold is previewed against the observed cadence, then saved with a note", async () => {
    const r = await open("/models");
    const row = await screen.findByRole("region", { name: "Room sensor" });
    await userEvent.click(within(row).getByRole("button", { name: "Change thresholds" }));
    expect(await within(row).findByText(/Readings arrive every 30 s; 95% within 45 s/)).toBeInTheDocument();
    await userEvent.type(within(row).getByRole("spinbutton", { name: "Overdue after (seconds)" }), "300");
    expect(await within(row).findByText("With 300 s: 20 reporting, 0 overdue.")).toBeInTheDocument();
    await userEvent.type(within(row).getByRole("textbox", { name: "Note (optional)" }), "Gaps of 45 s are normal");
    await userEvent.click(within(row).getByRole("button", { name: "Save" }));
    expect(r.writes).toEqual([{ path: "/api/v1/device-types/t-probe", body: { staleAfterSeconds: 300, note: "Gaps of 45 s are normal" } }]);
  });

  test("a type with no recent readings has nothing to judge", async () => {
    await open("/models");
    const row = await screen.findByRole("region", { name: "Quiet type" });
    await userEvent.click(within(row).getByRole("button", { name: "Change thresholds" }));
    expect(await within(row).findByText(/No readings in the last 7 days: nothing to judge a threshold against./)).toBeInTheDocument();
    await userEvent.type(within(row).getByRole("spinbutton", { name: "Overdue after (seconds)" }), "300");
    expect(within(row).queryByText(/reporting, 0 overdue/)).toBeNull();
  });

  test("without the permission the edit says which access it needs", async () => {
    await open("/models", ["alarms:read", "hierarchy:read", "telemetry:read"]);
    const row = await screen.findByRole("region", { name: "Room sensor" });
    expect(within(row).getByRole("button", { name: "Change thresholds" })).toBeDisabled();
    expect(screen.getByText("Needs permission to change devices.")).toBeInTheDocument();
  });
});
