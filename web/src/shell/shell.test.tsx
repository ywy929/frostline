import { QueryClient } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppRoutes, Providers } from "../App";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";
import { EMPTY_STATUS } from "../test-fixtures";

const ALL = ["alarms:read", "alarms:write", "commands:write", "control:arm", "hierarchy:read", "hierarchy:write", "schedules:write", "telemetry:read"];

const SITES = [
  { id: "s-east", slug: "eastgate", name: "Eastgate Distribution Centre", timezone: "Europe/London", writeLocked: false, plan: null },
  { id: "s-quay", slug: "quayside-hub", name: "Quayside Hub", timezone: "Asia/Singapore", writeLocked: true, plan: null },
];

interface Fake {
  scopes?: string[];
  meFails?: boolean;
  sites?: typeof SITES;
  tenants?: number;
}

function fakeFetch(fake: Fake) {
  return (async (url: string | URL | Request) => {
    const path = String(url).split("?")[0];
    const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
    if (path === "/api/v1/auth/me") {
      if (fake.meFails) return new Response("down", { status: 503 });
      const tenants = [
        { id: "t1", slug: "northwind", name: "Northwind Cold Storage", role: "admin" },
        { id: "t2", slug: "harbour", name: "Harbour Foods", role: "viewer" },
      ].slice(0, fake.tenants ?? 2);
      return ok({ kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" }, scopes: fake.scopes ?? ALL, platformAdmin: false, role: "admin", tenants });
    }
    if (path === "/api/v1/sites") return ok({ items: fake.sites ?? SITES, nextCursor: null });
    if (path?.endsWith("/status")) return ok(EMPTY_STATUS(path));
    return ok({ items: [], nextCursor: null });
  }) as typeof fetch;
}

async function renderApp(url: string, fake: Fake = {}, stored: Record<string, string> = {}) {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const storage = memoryStorage({ "frostline.token": "tok", ...stored });
  const store = new SessionStore({ fetchImpl: fakeFetch(fake), storage, queries });
  window.history.replaceState({}, "", url);
  await act(() => store.restore());
  render(
    <Providers store={store} queries={queries}>
      <AppRoutes />
    </Providers>,
  );
  return { store, storage };
}

const path = () => window.location.pathname + window.location.search;

describe("the shell", () => {
  test("project pages get the project bar, tenant pages do not", async () => {
    await renderApp("/p/eastgate/devices");
    const bar = await screen.findByRole("region", { name: "Project" });
    expect(within(bar).getByLabelText("Project")).toHaveValue("eastgate");
    expect(within(bar).getByText("Unlocked")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Tooling" }));
    await userEvent.click(screen.getByRole("link", { name: "Vendors" }));
    await waitFor(() => expect(path()).toBe("/vendors"));
    expect(screen.queryByRole("region", { name: "Project" })).toBeNull();
  });

  test("the project is chosen by the three steps", async () => {
    const { storage } = await renderApp("/", {}, { "frostline.project.northwind": "quayside-hub" });
    await waitFor(() => expect(path()).toBe("/p/quayside-hub/overview"));
    expect(storage.get("frostline.project.northwind")).toBe("quayside-hub");
  });

  test("the only project is taken without asking", async () => {
    await renderApp("/", { sites: [SITES[0]!] });
    await waitFor(() => expect(path()).toBe("/p/eastgate/overview"));
    expect(await screen.findByText("Eastgate Distribution Centre")).toBeInTheDocument();
  });

  test("several projects and none stored: a picker", async () => {
    await renderApp("/");
    const picker = await screen.findByRole("group", { name: "Choose a project" });
    await userEvent.click(within(picker).getByRole("link", { name: /Quayside Hub/ }));
    await waitFor(() => expect(path()).toBe("/p/quayside-hub/overview"));
  });

  test("an unknown project in the address says so, with a way back", async () => {
    await renderApp("/p/nowhere/devices");
    expect(await screen.findByRole("heading", { name: "No such project" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Eastgate Distribution Centre/ })).toBeInTheDocument();
  });

  test("a page without its scopes is absent from navigation and its address says so", async () => {
    await renderApp("/p/eastgate/events", { scopes: ["hierarchy:read", "telemetry:read"] });
    expect(await screen.findByRole("heading", { name: "You do not have access to this page" })).toBeInTheDocument();
    expect(screen.getByText("Needs permission to view events.")).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Operations" });
    expect(within(nav).queryByRole("link", { name: "Events" })).toBeNull();
    expect(within(nav).getByRole("link", { name: "Devices" })).toBeInTheDocument();
  });

  test("permissions fail open with a notice and a retry", async () => {
    await renderApp("/p/eastgate/events", { meFails: true });
    expect(await screen.findByText("Access could not be checked; everything is shown, and the server still refuses what it must.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Operations" });
    expect(await within(nav).findByRole("link", { name: "Events" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "You do not have access to this page" })).toBeNull();
  });

  test("the landing address goes to the first permitted page", async () => {
    await renderApp("/", { scopes: ["alarms:read"], sites: [SITES[0]!] });
    await waitFor(() => expect(path()).toBe("/p/eastgate/events"));
  });

  test("the clock shows the project's zone and says whose", async () => {
    await renderApp("/p/quayside-hub/devices");
    const clock = await screen.findByRole("timer", { name: /Quayside Hub/ });
    expect(clock).toHaveAttribute("title", expect.stringContaining("Asia/Singapore"));
    expect(clock.textContent).toMatch(/^\d{2}:\d{2}$/);
  });

  test("the account menu switches tenant when there are two, and not when there is one", async () => {
    await renderApp("/p/eastgate/devices");
    const account = await screen.findByRole("button", { name: /Account/ });
    await userEvent.click(account);
    expect(screen.getByRole("button", { name: /Switch to Harbour Foods/ })).toBeInTheDocument();
  });

  test("with one tenant there is no switcher", async () => {
    await renderApp("/p/eastgate/devices", { tenants: 1 });
    const account = await screen.findByRole("button", { name: /Account/ });
    await userEvent.click(account);
    expect(screen.queryByRole("button", { name: /Switch to Harbour Foods/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  });

  test("every page sets the tab title as page, project, product", async () => {
    await renderApp("/p/eastgate/devices");
    await waitFor(() => expect(document.title).toBe("Devices · Eastgate Distribution Centre · frostline"));
  });

  test("below 1024 px the navigation folds into one menu", async () => {
    const original = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes("1023"), media: q, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
    try {
      await renderApp("/p/eastgate/devices");
      expect(await screen.findByRole("button", { name: "Menu" })).toBeInTheDocument();
      expect(screen.queryByRole("navigation", { name: "Operations" })).toBeNull();
      await userEvent.click(screen.getByRole("button", { name: "Menu" }));
      expect(screen.getByRole("link", { name: "Devices" })).toHaveAttribute("href", "/p/eastgate/devices");
      expect(screen.getByRole("link", { name: "Vendors" })).toHaveAttribute("href", "/vendors");
    } finally {
      window.matchMedia = original;
    }
  });

  test("signed out, every address goes to sign-in", async () => {
    const queries = new QueryClient();
    const store = new SessionStore({ fetchImpl: fakeFetch({}), storage: memoryStorage(), queries });
    window.history.replaceState({}, "", "/p/eastgate/devices");
    await act(() => store.restore());
    render(
      <Providers store={store} queries={queries}>
        <AppRoutes />
      </Providers>,
    );
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeInTheDocument();
  });
});
