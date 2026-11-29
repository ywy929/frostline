// An automated accessibility check on the shell's screens (§12.8). Contrast is checked
// separately against the tokens, since jsdom does not lay pages out.
import { QueryClient } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { AppRoutes, Providers } from "./App";
import { SessionStore } from "./session/session";
import { memoryStorage } from "./session/storage";
import { EMPTY_STATUS } from "./test-fixtures";

const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
const fetchImpl = (async (url: string | URL | Request) => {
  const path = String(url).split("?")[0];
  if (path === "/api/v1/auth/me") {
    return ok({
      kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" },
      scopes: ["alarms:read", "hierarchy:read", "telemetry:read"], platformAdmin: false, role: "admin",
      tenants: [{ id: "t1", slug: "northwind", name: "Northwind Cold Storage", role: "admin" }],
    });
  }
  if (path === "/api/v1/sites") {
    return ok({ items: [
      { id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: false, plan: null },
      { id: "s2", slug: "quayside", name: "Quayside", timezone: "Europe/London", writeLocked: true, plan: null },
    ], nextCursor: null });
  }
  if (path?.endsWith("/status")) return ok(EMPTY_STATUS(path));
  return ok({ items: [], nextCursor: null });
}) as typeof fetch;

async function violations(): Promise<string[]> {
  const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

async function show(url: string, token: boolean) {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = new SessionStore({ fetchImpl, storage: memoryStorage(token ? { "frostline.token": "tok" } : {}), queries });
  window.history.replaceState({}, "", url);
  await act(() => store.restore());
  render(<Providers store={store} queries={queries}><AppRoutes /></Providers>);
}

describe("accessibility", () => {
  test("the sign-in page has no violations", async () => {
    await show("/", false);
    await screen.findByRole("button", { name: "Sign in" });
    expect(await violations()).toEqual([]);
  });

  test("a project page in the shell has no violations", async () => {
    await show("/p/eastgate/devices", true);
    await screen.findByRole("heading", { name: "Devices" });
    expect(await violations()).toEqual([]);
  });
});
