// The scheduling page (§5) against a fake sentrel.
import { QueryClient } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppRoutes, Providers } from "../App";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";

function rig(scopes = ["alarms:read", "hierarchy:read", "telemetry:read", "schedules:write"]) {
  const writes: { path: string; body: unknown }[] = [];
  const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url), "http://x").pathname;
    if (init?.method === "PATCH") {
      writes.push({ path, body: JSON.parse(String(init.body)) });
      return ok({});
    }
    if (path === "/api/v1/auth/me") return ok({ kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" }, scopes, platformAdmin: false, role: "admin", tenants: [{ id: "t1", slug: "northwind", name: "Northwind", role: "admin" }] });
    if (path === "/api/v1/sites") return ok({ items: [{ id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: false, plan: null }], nextCursor: null });
    if (path === "/api/v1/sites/s1/zones") return ok({ items: [{ id: "z1", name: "Freezer 1", plan: null }, { id: "z2", name: "Dock 1", plan: null }], nextCursor: null });
    if (path === "/api/v1/zone-schedules") return ok({ items: [{ id: "sch1", zoneId: "z1", profileId: "p1", enabled: true, lastBoundaryAt: new Date(Date.now() - 3_600_000).toISOString() }, { id: "other", zoneId: "z-elsewhere", profileId: "p1", enabled: true, lastBoundaryAt: null }], nextCursor: null });
    if (path === "/api/v1/control-profiles") {
      return ok({ items: [
        { id: "p1", name: "Freezer defrost", deviceTypeId: "t", steps: [{ at: "06:00", command: "start_defrost", params: {} }, { at: "18:00", command: "start_defrost", params: {} }] },
        { id: "p2", name: "Night setback", deviceTypeId: "t", steps: [{ at: "22:00", command: "set_setpoint", params: { value: -18 } }] },
      ], nextCursor: null });
    }
    return ok({ items: [], nextCursor: null });
  }) as typeof fetch;
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = new SessionStore({ fetchImpl, storage: memoryStorage({ "frostline.token": "tok" }), queries });
  return { store, queries, writes };
}

async function open(scopes?: string[]) {
  const r = rig(scopes);
  window.history.replaceState({}, "", "/p/eastgate/scheduling");
  await act(() => r.store.restore());
  render(<Providers store={r.store} queries={r.queries}><AppRoutes /></Providers>);
  return { ...r, table: await screen.findByRole("table", { name: "Schedules" }) };
}

describe("scheduling", () => {
  test("each of the project's zones with its schedule, last boundary and next step", async () => {
    const { table } = await open();
    const freezer = within(table).getByRole("row", { name: /Freezer 1/ });
    expect(freezer).toHaveTextContent("Freezer defrost");
    expect(freezer).toHaveTextContent(/Next: (06|18):00 Start a defrost/);
    expect(freezer).toHaveTextContent("1 h ago");
    expect(within(table).getByRole("row", { name: /Dock 1/ })).toHaveTextContent("No schedule");
    expect(within(table).queryByRole("row", { name: /z-elsewhere/ })).toBeNull();
  });

  test("a schedule is disabled and re-pointed", async () => {
    const { table, writes } = await open();
    const freezer = within(table).getByRole("row", { name: /Freezer 1/ });
    await userEvent.click(within(freezer).getByRole("button", { name: "Disable" }));
    await userEvent.selectOptions(within(freezer).getByRole("combobox", { name: "Profile for Freezer 1" }), "p2");
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Change the profile" }));
    expect(writes).toEqual([
      { path: "/api/v1/zone-schedules/sch1", body: { enabled: false } },
      { path: "/api/v1/zone-schedules/sch1", body: { profileId: "p2" } },
    ]);
  });

  test("without the permission the controls say which access they need", async () => {
    const { table } = await open(["alarms:read", "hierarchy:read", "telemetry:read"]);
    expect(within(table).getByRole("button", { name: "Disable" })).toBeDisabled();
    expect(screen.getByText("Needs permission to change schedules.")).toBeInTheDocument();
  });

  test("profiles are listed with their steps", async () => {
    await open();
    const profiles = screen.getByRole("region", { name: "Profiles" });
    expect(within(profiles).getByText("Night setback")).toBeInTheDocument();
    expect(within(profiles).getByText(/22:00 Set the setpoint to -18/)).toBeInTheDocument();
  });
});
