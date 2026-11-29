import { QueryClient } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SignIn } from "../pages/SignIn";
import { SessionProvider } from "./SessionProvider";
import { SessionStore } from "./session";
import { memoryStorage } from "./storage";

const ME = (slug: string, role = "admin") => ({
  kind: "user",
  id: "u1",
  tenant: { id: `t-${slug}`, slug },
  scopes: ["hierarchy:read", "telemetry:read", "alarms:read"],
  platformAdmin: false,
  role,
  tenants: [
    { id: "t-harbour", slug: "harbour", name: "Harbour Foods", role: "viewer" },
    { id: "t-northwind", slug: "northwind", name: "Northwind Cold Storage", role: "admin" },
  ],
});

/** A fake sentrel: login needs a tenant when the account has several. */
function fakeSentrel(tenants: string[]) {
  const calls: string[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = String(url);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    calls.push(`${init?.method ?? "GET"} ${path} ${init?.body ?? ""}`.trim());
    const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
    if (path === "/api/v1/auth/login") {
      if (body.password !== "right") return new Response(JSON.stringify({ error: { code: "unauthenticated", message: "Wrong email or password" } }), { status: 401 });
      const chosen = body.tenant ?? (tenants.length === 1 ? tenants[0] : undefined);
      if (!chosen) {
        return new Response(
          JSON.stringify({ error: { code: "tenant_required", message: "choose", details: { tenants } } }),
          { status: 400 },
        );
      }
      return ok({ accessToken: `tok-${chosen}`, expiresIn: 3600, tenant: { id: `t-${chosen}`, slug: chosen } });
    }
    if (path === "/api/v1/auth/switch") return ok({ accessToken: `tok-${body.tenant}`, expiresIn: 3600, tenant: { id: `t-${body.tenant}`, slug: body.tenant } });
    if (path === "/api/v1/auth/me") {
      const auth = new Headers(init?.headers).get("authorization") ?? "";
      return ok(ME(auth.replace("Bearer tok-", "")));
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

function setup(tenants: string[], stored: Record<string, string> = {}) {
  const sentrel = fakeSentrel(tenants);
  const queries = new QueryClient();
  const storage = memoryStorage(stored);
  const store = new SessionStore({ fetchImpl: sentrel.fetchImpl, storage, queries });
  render(
    <SessionProvider store={store}>
      <SignIn />
    </SessionProvider>,
  );
  return { store, sentrel, queries, storage };
}

async function signIn(password = "right") {
  await userEvent.type(screen.getByLabelText("Email"), "sam@example.com");
  await userEvent.type(screen.getByLabelText("Password"), password);
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("sign-in and tenants", () => {
  test("sign-in with one tenant lands in it", async () => {
    const { store } = setup(["northwind"]);
    await act(() => signIn());
    expect(store.state).toMatchObject({ status: "signed-in", tenant: { slug: "northwind" } });
    expect(store.state.me?.scopes).toContain("hierarchy:read");
  });

  test("a wrong password says so and stays", async () => {
    const { store } = setup(["northwind"]);
    await act(() => signIn("wrong"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong email or password");
    expect(store.state.status).toBe("signed-out");
  });

  test("with several tenants, a picker, and the choice is remembered", async () => {
    const { store, storage } = setup(["harbour", "northwind"]);
    await act(() => signIn());
    expect(screen.getByRole("group", { name: "Choose a tenant" })).toBeInTheDocument();
    await act(() => userEvent.click(screen.getByRole("button", { name: "northwind" })));
    expect(store.state).toMatchObject({ status: "signed-in", tenant: { slug: "northwind" } });
    expect(storage.get("frostline.tenant")).toBe("northwind");
  });

  test("the stored tenant is restored if still valid", async () => {
    const { store, sentrel } = setup(["harbour", "northwind"], { "frostline.tenant": "harbour" });
    await act(() => signIn());
    expect(store.state.tenant?.slug).toBe("harbour");
    expect(screen.queryByRole("group", { name: "Choose a tenant" })).toBeNull();
    expect(sentrel.calls.filter((c) => c.startsWith("POST /api/v1/auth/login"))).toHaveLength(2);
  });

  test("a stored tenant no longer valid falls back to the picker", async () => {
    setup(["harbour", "northwind"], { "frostline.tenant": "gone" });
    await act(() => signIn());
    expect(screen.getByRole("group", { name: "Choose a tenant" })).toBeInTheDocument();
  });

  test("the switch swaps the token and drops cached data", async () => {
    const { store, queries, storage } = setup(["northwind"]);
    await act(() => signIn());
    queries.setQueryData(["devices", "northwind"], [1, 2, 3]);
    await act(() => store.switchTenant("harbour"));
    expect(store.state.tenant?.slug).toBe("harbour");
    expect(store.token()).toBe("tok-harbour");
    expect(queries.getQueryData(["devices", "northwind"])).toBeUndefined();
    expect(storage.get("frostline.tenant")).toBe("harbour");
  });

  test("a 401 returns to sign-in with a notice", async () => {
    const { store } = setup(["northwind"]);
    await act(() => signIn());
    act(() => store.signOut("expired"));
    expect(store.state).toMatchObject({ status: "signed-out", notice: "Your session ended. Sign in again." });
    expect(store.token()).toBeNull();
  });
});
