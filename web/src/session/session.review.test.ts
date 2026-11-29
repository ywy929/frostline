// Findings from the phase 3 review, each pinned before its fix.
import { QueryClient } from "@tanstack/react-query";
import { SessionStore } from "./session";
import { memoryStorage } from "./storage";

const me = (slug: string) => ({
  kind: "user",
  id: "u1",
  tenant: { id: `t-${slug}`, slug },
  scopes: ["hierarchy:read"],
  platformAdmin: false,
  role: "admin",
  tenants: [
    { id: "t-harbour", slug: "harbour", name: "Harbour Foods", role: "viewer" },
    { id: "t-northwind", slug: "northwind", name: "Northwind Cold Storage", role: "admin" },
  ],
});

type Handler = (path: string, init: RequestInit) => Promise<Response> | Response;

function rig(handler: Handler, stored: Record<string, string> = { "frostline.token": "tok-northwind" }) {
  const storage = memoryStorage(stored);
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => handler(String(url), init ?? {})) as typeof fetch;
  const store = new SessionStore({ fetchImpl, storage, queries: new QueryClient() });
  return { store, storage };
}

const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
const fail = (status: number, code = "x", message = "x") => new Response(JSON.stringify({ error: { code, message } }), { status });

describe("phase 3 review: the session", () => {
  test("a /me answer that arrives after sign-out does not bring the session back (I1)", async () => {
    let release: (r: Response) => void = () => {};
    const { store } = rig((path) => (path === "/api/v1/auth/me" ? new Promise((r) => (release = r)) : ok({})));
    const pending = store.restore();
    store.signOut("signed-out");
    release(ok(me("northwind")));
    await pending;
    expect(store.state.status).toBe("signed-out");
    expect(store.token()).toBeNull();
  });

  test("every expiry signs out, not only the first (I2)", async () => {
    const signedOut: string[] = [];
    const { store, storage } = rig((path) => (path === "/api/v1/auth/me" ? ok(me("northwind")) : fail(401, "unauthenticated")));
    store.subscribe(() => store.state.status === "signed-out" && signedOut.push(store.state.notice ?? ""));
    await store.restore();
    await store.api.get("/api/v1/sites").catch(() => {});
    expect(store.state.status).toBe("signed-out");
    storage.set("frostline.token", "tok-new");
    await store.restore();
    await store.api.get("/api/v1/sites").catch(() => {});
    expect(store.state.status).toBe("signed-out");
    expect(signedOut.filter((n) => n.includes("session ended"))).toHaveLength(2);
  });

  test("the periodic refresh does nothing unless signed in (I3)", async () => {
    let calls = 0;
    const { store } = rig(() => {
      calls += 1;
      return ok(me("northwind"));
    }, {});
    await store.refresh();
    expect(calls).toBe(0);
    expect(store.state.status).toBe("signed-out");
  });

  test("a switch shows switching at once and lands on the switched tenant (I4)", async () => {
    let release: ((r: Response) => void) | null = null;
    const { store } = rig((path, init) => {
      if (path === "/api/v1/auth/switch") return ok({ accessToken: "tok-harbour", expiresIn: 3600, tenant: { id: "t-harbour", slug: "harbour" } });
      const auth = new Headers(init.headers).get("authorization");
      if (auth === "Bearer tok-harbour") return new Promise((r) => (release = r));
      return ok(me("northwind"));
    });
    await store.restore();
    const switching = store.switchTenant("harbour");
    await Promise.resolve();
    expect(store.state.status).toBe("switching");
    await vi.waitFor(() => expect(release).not.toBeNull());
    release!(ok(me("harbour")));
    await switching;
    expect(store.state).toMatchObject({ status: "signed-in", tenant: { slug: "harbour" } });
  });

  test("a /me failure after a switch keeps the switched tenant, never the old one (I4)", async () => {
    const { store } = rig((path, init) => {
      if (path === "/api/v1/auth/switch") return ok({ accessToken: "tok-harbour", expiresIn: 3600, tenant: { id: "t-harbour", slug: "harbour" } });
      return new Headers(init.headers).get("authorization") === "Bearer tok-harbour" ? fail(503) : ok(me("northwind"));
    });
    await store.restore();
    await store.switchTenant("harbour");
    expect(store.state).toMatchObject({ status: "signed-in", tenant: { slug: "harbour" }, meFailed: true });
    expect(store.state.me).toBeUndefined();
  });

  test("a switch that fails keeps the old tenant and says so (I4)", async () => {
    const { store } = rig((path) => (path === "/api/v1/auth/switch" ? fail(503) : ok(me("northwind"))));
    await store.restore();
    await store.switchTenant("harbour");
    expect(store.state).toMatchObject({ status: "signed-in", tenant: { slug: "northwind" }, notice: "Could not switch to harbour. Try again." });
    expect(store.token()).toBe("tok-northwind");
  });

  test("a wrong password reads as one, in plain words (M2)", async () => {
    const { store } = rig(() => fail(401, "unauthenticated", "Authentication required"), {});
    await store.signIn("sam@example.com", "nope");
    expect(store.state.error).toBe("Wrong email or password.");
  });

  test("sign-in whose /me fails stays signed in with permissions unknown (M3)", async () => {
    const { store } = rig((path) =>
      path === "/api/v1/auth/login" ? ok({ accessToken: "tok-northwind", expiresIn: 3600, tenant: { id: "t-northwind", slug: "northwind" } }) : fail(503),
    {});
    await store.signIn("sam@example.com", "right");
    expect(store.state).toMatchObject({ status: "signed-in", tenant: { slug: "northwind" }, meFailed: true });
  });
});
