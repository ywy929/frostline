// The project's write lock in the project bar (phase 5).
import { QueryClient } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppRoutes, Providers } from "../App";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";
import { EMPTY_STATUS } from "../test-fixtures";

function rig({ scopes = ["hierarchy:read", "telemetry:read", "alarms:read", "control:arm"], failPut = false } = {}) {
  let locked = false;
  const puts: unknown[] = [];
  const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url), "http://x").pathname;
    if (path === "/api/v1/auth/me") return ok({ kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" }, scopes, platformAdmin: false, role: "admin", tenants: [{ id: "t1", slug: "northwind", name: "Northwind", role: "admin" }] });
    if (path === "/api/v1/sites/s1/write-lock" && init?.method === "PUT") {
      puts.push(JSON.parse(String(init.body)));
      if (failPut) return new Response("", { status: 503 });
      locked = JSON.parse(String(init.body)).locked;
      return ok({ id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: locked, plan: null });
    }
    if (path === "/api/v1/sites") return ok({ items: [{ id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: locked, plan: null }], nextCursor: null });
    if (path === "/api/v1/sites/s1/write-lock-events") {
      return ok({ items: [{ id: "e1", lockedBefore: true, lockedAfter: false, changedByUserId: "u1", changedByPrincipalId: null, createdAt: new Date(Date.now() - 3_600_000).toISOString() }], nextCursor: null });
    }
    if (path.endsWith("/status")) return ok(EMPTY_STATUS(path));
    return ok({ items: [], nextCursor: null });
  }) as typeof fetch;
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = new SessionStore({ fetchImpl, storage: memoryStorage({ "frostline.token": "tok" }), queries });
  return { store, queries, puts };
}

async function open(opts?: Parameters<typeof rig>[0]) {
  const r = rig(opts);
  window.history.replaceState({}, "", "/p/eastgate/overview");
  await act(() => r.store.restore());
  render(<Providers store={r.store} queries={r.queries}><AppRoutes /></Providers>);
  return { ...r, bar: await screen.findByRole("region", { name: "Project" }) };
}

describe("the write lock", () => {
  test("locking asks first, then locks and says so", async () => {
    const { bar, puts } = await open();
    await userEvent.click(within(bar).getByRole("button", { name: "Lock" }));
    const ask = screen.getByRole("dialog", { name: "Lock Eastgate?" });
    expect(within(ask).getByText(/Commands to its devices will be refused/)).toBeInTheDocument();
    await userEvent.click(within(ask).getByRole("button", { name: "Lock the project" }));
    expect(puts).toEqual([{ locked: true }]);
    expect(await within(bar).findByText("Locked")).toBeInTheDocument();
    expect(within(bar).getByRole("button", { name: "Unlock" })).toBeInTheDocument();
  });

  test("cancelling sends nothing", async () => {
    const { bar, puts } = await open();
    await userEvent.click(within(bar).getByRole("button", { name: "Lock" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(puts).toEqual([]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("without the permission the lock is a label, not a control", async () => {
    const { bar } = await open({ scopes: ["hierarchy:read", "telemetry:read", "alarms:read"] });
    expect(within(bar).getByText("Unlocked")).toBeInTheDocument();
    expect(within(bar).queryByRole("button", { name: "Lock" })).toBeNull();
  });

  test("a failed change says so and leaves the lock as it was", async () => {
    const { bar } = await open({ failPut: true });
    await userEvent.click(within(bar).getByRole("button", { name: "Lock" }));
    await userEvent.click(screen.getByRole("button", { name: "Lock the project" }));
    expect(await screen.findByText("The lock could not be changed. Try again.")).toBeInTheDocument();
    expect(within(bar).getByText("Unlocked")).toBeInTheDocument();
  });

  test("the dialog lists the lock's recent changes", async () => {
    const { bar } = await open();
    await userEvent.click(within(bar).getByRole("button", { name: "Lock" }));
    const ask = screen.getByRole("dialog", { name: "Lock Eastgate?" });
    expect(await within(ask).findByText(/Unlocked .* by a person/)).toBeInTheDocument();
  });
});
