// The activity view (§7.11): what devices reported that is not an alarm, fifty a page.
import { QueryClient } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppRoutes, Providers } from "../App";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";
import { EMPTY_STATUS } from "../test-fixtures";

function rig() {
  const requests: string[] = [];
  const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
  const fetchImpl = (async (url: string | URL | Request) => {
    const u = new URL(String(url), "http://x");
    const path = u.pathname;
    requests.push(path + u.search);
    if (path === "/api/v1/auth/me") return ok({ kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" }, scopes: ["alarms:read", "hierarchy:read", "telemetry:read"], platformAdmin: false, role: "admin", tenants: [{ id: "t1", slug: "northwind", name: "Northwind", role: "admin" }] });
    if (path === "/api/v1/sites") return ok({ items: [{ id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: false, plan: null }], nextCursor: null });
    if (path === "/api/v1/sites/s1/status") {
      return ok({ ...EMPTY_STATUS(path), devices: [{ id: "d1", name: "Dock door 1", externalId: "e", zone: { id: "z1", name: "Dock 1" }, type: "t", typeId: "t", inService: true, lastReportAt: null, secondsSinceLastReport: null, liveness: "reporting", livenessReason: null, plan: null, flags: [], intervalSeconds: 60, thresholdSeconds: 180, thresholdFrom: "interval", consecutivePullFailures: null }] });
    }
    if (path === "/api/v1/events") {
      const cursor = u.searchParams.get("cursor");
      return ok(cursor
        ? { items: [{ id: "e3", deviceId: "d1", siteId: "s1", type: "door.open", ts: new Date(Date.now() - 7_200_000).toISOString(), body: {}, source: "broker", receivedAt: new Date().toISOString() }], nextCursor: null }
        : { items: [
            { id: "e1", deviceId: "d1", siteId: "s1", type: "door.open", ts: new Date(Date.now() - 60_000).toISOString(), body: { duration: 30 }, source: "broker", receivedAt: new Date().toISOString() },
            { id: "e2", deviceId: "dX", siteId: "s1", type: "snapshot", ts: new Date(Date.now() - 120_000).toISOString(), body: {}, source: "broker", receivedAt: new Date().toISOString() },
          ], nextCursor: "c2" });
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
  render(<Providers store={r.store} queries={r.queries}><AppRoutes /></Providers>);
  return r;
}

describe("activity", () => {
  test("events newest first, with the device and the type in words", async () => {
    const r = await open("/p/eastgate/events?view=activity");
    const list = await screen.findByRole("list", { name: "Activity" });
    const items = within(list).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Door open");
    expect(within(items[0]!).getByRole("link", { name: "Dock door 1" })).toHaveAttribute("href", "/p/eastgate/devices/d1");
    expect(items[1]).toHaveTextContent("Snapshot");
    expect(items[1]).toHaveTextContent("a device not in this project's list");
    expect(r.requests.some((q) => q.startsWith("/api/v1/events?") && q.includes("siteId=s1") && q.includes("limit=50"))).toBe(true);
  });

  test("a type filter is sent; older pages come by cursor", async () => {
    const r = await open("/p/eastgate/events?view=activity&type=door.open");
    await screen.findByRole("list", { name: "Activity" });
    expect(r.requests.some((q) => q.startsWith("/api/v1/events?") && q.includes("type=door.open"))).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Older" }));
    expect(await screen.findByText(/Door open/)).toBeInTheDocument();
    expect(r.requests.some((q) => q.includes("cursor=c2"))).toBe(true);
  });
});
