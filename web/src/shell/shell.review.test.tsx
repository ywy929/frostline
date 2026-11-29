// Findings from the phase 3 review, each pinned before its fix.
import { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { AppRoutes, Providers } from "../App";
import { SessionProvider } from "../session/SessionProvider";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";
import { useUrlState } from "../url/useUrlState";
import { PageGate } from "./Layouts";
import { page } from "./pages";
import { EMPTY_STATUS } from "../test-fixtures";

const SITES = [
  { id: "s1", slug: "eastgate", name: "Eastgate Distribution Centre", timezone: "Europe/London", writeLocked: false, plan: null },
  { id: "s2", slug: "quayside-hub", name: "Quayside Hub", timezone: "Asia/Singapore", writeLocked: true, plan: null },
];
const ME = (slug: string, scopes = ["alarms:read", "hierarchy:read", "telemetry:read"]) => ({
  kind: "user",
  id: "u1",
  tenant: { id: `t-${slug}`, slug },
  scopes,
  platformAdmin: false,
  role: "admin",
  tenants: [
    { id: "t-harbour", slug: "harbour", name: "Harbour Foods", role: "viewer" },
    { id: "t-northwind", slug: "northwind", name: "Northwind Cold Storage", role: "admin" },
  ],
});

interface Server {
  me: "ok" | "fail";
  sites: "ok" | "fail";
  scopes?: string[];
  switch?: "ok" | "fail";
}

function rig(server: Server, stored: Record<string, string> = {}) {
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = String(url).split("?")[0];
    const auth = new Headers(init?.headers).get("authorization") ?? "";
    const tenant = auth.endsWith("harbour") ? "harbour" : "northwind";
    const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
    if (path === "/api/v1/auth/me") return server.me === "ok" ? ok(ME(tenant, server.scopes)) : new Response("", { status: 503 });
    if (path === "/api/v1/auth/switch" && server.switch === "fail") return new Response("", { status: 503 });
    if (path === "/api/v1/auth/switch") return ok({ accessToken: "tok-harbour", expiresIn: 3600, tenant: { id: "t-harbour", slug: "harbour" } });
    if (path === "/api/v1/sites") return server.sites === "ok" ? ok({ items: SITES, nextCursor: null }) : new Response("", { status: 503 });
    if (path?.endsWith("/status")) return ok(EMPTY_STATUS(path));
    return ok({ items: [], nextCursor: null });
  }) as typeof fetch;
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = new SessionStore({ fetchImpl, storage: memoryStorage({ "frostline.token": "tok-northwind", ...stored }), queries });
  return { store, queries };
}

async function app(url: string, server: Server, stored: Record<string, string> = {}) {
  const r = rig(server, stored);
  window.history.replaceState({}, "", url);
  await act(() => r.store.restore());
  render(
    <Providers store={r.store} queries={r.queries}>
      <AppRoutes />
    </Providers>,
  );
  return r;
}

const path = () => window.location.pathname + window.location.search;

describe("phase 3 review: the shell", () => {
  test("a failed refresh after a good load keeps the page, with the notice (C1)", async () => {
    const server: Server = { me: "ok", sites: "ok" };
    const { store } = await app("/p/eastgate/devices", server);
    await screen.findByText("This project has no devices."); // loaded, not the loading frame
    expect(screen.getByRole("heading", { name: "Devices" })).toBeInTheDocument();
    server.me = "fail";
    await act(() => store.refresh());
    expect(screen.getByRole("heading", { name: "Devices" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  test("the same on a tenant page (C1)", async () => {
    const server: Server = { me: "ok", sites: "ok" };
    const { store } = await app("/vendors", server);
    expect(await screen.findByRole("heading", { name: "Vendors" })).toBeInTheDocument();
    server.me = "fail";
    await act(() => store.refresh());
    expect(screen.getByRole("heading", { name: "Vendors" })).toBeInTheDocument();
  });

  test("switching tenant from a tenant page lands in the new tenant (C1)", async () => {
    await app("/vendors", { me: "ok", sites: "ok" });
    await userEvent.click(await screen.findByRole("button", { name: /Account/ }));
    await userEvent.click(screen.getByRole("button", { name: /Switch to Harbour Foods/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Account/ })).toHaveTextContent("Harbour Foods"));
  });

  test("a switch that fails says so in the shell and keeps the old tenant (I4)", async () => {
    await app("/vendors", { me: "ok", sites: "ok", switch: "fail" });
    await userEvent.click(await screen.findByRole("button", { name: /Account/ }));
    await userEvent.click(screen.getByRole("button", { name: /Switch to Harbour Foods/ }));
    expect(await screen.findByText("Could not switch to harbour. Try again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Account/ })).toHaveTextContent("Northwind Cold Storage");
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("Could not switch to harbour. Try again.")).toBeNull();
  });

  test("a page that throws shows a way on instead of a blank app", () => {
    const Boom = () => {
      throw new Error("kaput");
    };
    const store = rig({ me: "ok", sites: "ok" }).store;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <SessionProvider store={store}>
        <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <PageGate def={page("devices")}>
            <Boom />
          </PageGate>
        </MemoryRouter>
      </SessionProvider>,
    );
    spy.mockRestore();
    expect(screen.getByRole("heading", { name: "This page could not be drawn" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
  });

  test("the landing page shows the access notice and a failed project list (I5)", async () => {
    await app("/", { me: "fail", sites: "fail" });
    expect(await screen.findByText(/Access could not be checked/)).toBeInTheDocument();
    expect(await screen.findByText("The projects could not be loaded.")).toBeInTheDocument();
  });

  test("with permissions unknown, the stored tenant still finds the stored project (I5)", async () => {
    await app("/", { me: "fail", sites: "ok" }, { "frostline.tenant": "northwind", "frostline.project.northwind": "quayside-hub" });
    await waitFor(() => expect(path()).toBe("/p/quayside-hub/overview"));
  });

  test("choosing another project keeps the page (I7)", async () => {
    await app("/p/eastgate/devices", { me: "ok", sites: "ok" });
    await userEvent.selectOptions(await screen.findByRole("combobox", { name: "Project" }), "quayside-hub");
    await waitFor(() => expect(path()).toBe("/p/quayside-hub/devices"));
  });

  test("menus are disclosures with real links; Escape closes and returns focus (I9)", async () => {
    await app("/p/eastgate/devices", { me: "ok", sites: "ok" });
    const tooling = await screen.findByRole("button", { name: "Tooling" });
    expect(tooling).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(tooling);
    expect(tooling).toHaveAttribute("aria-expanded", "true");
    const panel = document.getElementById(tooling.getAttribute("aria-controls") ?? "");
    expect(panel).not.toBeNull();
    expect(within(panel!).getByRole("link", { name: "Vendors" })).toHaveAttribute("href", "/vendors");
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.keyDown(panel!, { key: "Escape" });
    expect(tooling).toHaveAttribute("aria-expanded", "false");
    expect(tooling).toHaveFocus();
  });

  test("the gate's sentence names the access in plain words (M4)", async () => {
    await app("/p/eastgate/events", { me: "ok", sites: "ok", scopes: ["hierarchy:read", "telemetry:read"] });
    expect(await screen.findByText("Needs permission to view events.")).toBeInTheDocument();
  });
});

describe("phase 3 review: address-bar state across hooks (I6)", () => {
  function Two() {
    const [, patchA] = useUrlState({ sort: "name" });
    const [, patchB] = useUrlState({ page: "1" });
    const location = useLocation();
    return (
      <>
        <p data-testid="search">{location.search}</p>
        <button type="button" onClick={() => { patchA({ sort: "status" }); patchB({ page: "3" }); }}>both</button>
      </>
    );
  }

  test("two hooks patched in one handler both land", async () => {
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={["/x"]}>
        <Routes>
          <Route path="*" element={<Two />} />
        </Routes>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole("button", { name: "both" }));
    expect(screen.getByTestId("search").textContent).toBe("?sort=status&page=3");
  });

  test("a write left by another location never leaks into this one", async () => {
    const first = render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={["/x?page=2"]}>
        <Routes>
          <Route path="*" element={<Two />} />
        </Routes>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole("button", { name: "both" }));
    first.unmount();
    function One() {
      const [, patch] = useUrlState({ q: "" });
      const location = useLocation();
      return (
        <>
          <p data-testid="search">{location.search}</p>
          <button type="button" onClick={() => patch({ q: "door" })}>one</button>
        </>
      );
    }
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={["/y"]}>
        <Routes>
          <Route path="*" element={<One />} />
        </Routes>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole("button", { name: "one" }));
    expect(screen.getByTestId("search").textContent).toBe("?q=door");
  });
});
