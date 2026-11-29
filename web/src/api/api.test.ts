import { QueryObserver, focusManager } from "@tanstack/react-query";
import { ApiError, createClient } from "./client";
import { INTERVALS, makeQueryClient } from "./queries";

function fakeFetch(respond: (url: string, init: RequestInit) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return respond(String(url), init ?? {});
  }) as typeof fetch;
  return { calls, impl };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("the client", () => {
  test("the client sends the token and builds the query", async () => {
    const f = fakeFetch(() => json({ items: [] }));
    const api = createClient({ fetchImpl: f.impl, session: { token: () => "tok", signOut: () => {} } });
    await api.get("/api/v1/devices", { zoneId: "z1", typeId: undefined, limit: 50 });
    expect(f.calls[0]!.url).toBe("/api/v1/devices?zoneId=z1&limit=50");
    expect(new Headers(f.calls[0]!.init.headers).get("authorization")).toBe("Bearer tok");
  });

  test("a list parameter repeats its key", async () => {
    const f = fakeFetch(() => json({ items: [] }));
    const api = createClient({ fetchImpl: f.impl, session: { token: () => "tok", signOut: () => {} } });
    await api.get("/api/v1/telemetry/latest", { deviceId: ["a", "b"] });
    expect(f.calls[0]!.url).toBe("/api/v1/telemetry/latest?deviceId=a&deviceId=b");
  });

  test("the client parses the error envelope", async () => {
    const f = fakeFetch(() =>
      json({ error: { code: "site_write_locked", message: "The site is locked", details: { siteId: "s" } } }, 409),
    );
    const api = createClient({ fetchImpl: f.impl, session: { token: () => "tok", signOut: () => {} } });
    const err = await api.post("/api/v1/devices/d/commands", { command: "start_defrost" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, code: "site_write_locked", message: "The site is locked" });
  });

  test("a body that is not an envelope still becomes an ApiError", async () => {
    const f = fakeFetch(() => new Response("<html>502</html>", { status: 502 }));
    const api = createClient({ fetchImpl: f.impl, session: { token: () => null, signOut: () => {} } });
    await expect(api.get("/api/v1/sites")).rejects.toMatchObject({ status: 502, code: "unavailable" });
  });

  test("a network failure becomes an ApiError with status 0", async () => {
    const api = createClient({
      fetchImpl: (async () => {
        throw new TypeError("Failed to fetch");
      }) as typeof fetch,
      session: { token: () => null, signOut: () => {} },
    });
    await expect(api.get("/api/v1/sites")).rejects.toMatchObject({ status: 0, code: "network" });
  });

  test("a refused tenant switch is the switch's own answer, not the end of the session", async () => {
    const f = fakeFetch(() => json({ error: { code: "unauthenticated", message: "no" } }, 401));
    let signedOut = 0;
    const api = createClient({ fetchImpl: f.impl, session: { token: () => "tok", signOut: () => (signedOut += 1) } });
    await expect(api.post("/api/v1/auth/switch", { tenant: "gone" })).rejects.toMatchObject({ status: 401 });
    expect(signedOut).toBe(0);
  });

  test("a 401 signs out once, however many calls get it", async () => {
    const signOut = vi.fn();
    const f = fakeFetch(() => json({ error: { code: "unauthenticated", message: "no" } }, 401));
    const api = createClient({ fetchImpl: f.impl, session: { token: () => "old", signOut } });
    await Promise.allSettled([api.get("/a"), api.get("/b"), api.get("/c")]);
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith("expired");
  });

  test("a 204 has no body", async () => {
    const f = fakeFetch(() => new Response(null, { status: 204 }));
    const api = createClient({ fetchImpl: f.impl, session: { token: () => "t", signOut: () => {} } });
    await expect(api.del("/api/v1/x")).resolves.toBeUndefined();
  });
});

describe("the data layer", () => {
  test("the intervals are as listed", () => {
    expect(INTERVALS).toEqual({ command: 2_000, live: 5_000, entity: 10_000, list: 30_000, slow: 60_000 });
  });

  test("an auth failure or a refusal is not retried, anything else once", () => {
    const client = makeQueryClient();
    const retry = client.getDefaultOptions().queries?.retry as (n: number, e: unknown) => boolean;
    expect(retry(0, new ApiError(401, "unauthenticated", "x"))).toBe(false);
    expect(retry(0, new ApiError(403, "forbidden", "x"))).toBe(false);
    expect(retry(0, new ApiError(404, "not_found", "x"))).toBe(false);
    expect(retry(0, new ApiError(503, "unavailable", "x"))).toBe(true);
    expect(retry(1, new ApiError(503, "unavailable", "x"))).toBe(false);
  });

  test("nothing polls while the tab is hidden", async () => {
    vi.useFakeTimers();
    const client = makeQueryClient();
    const fetcher = vi.fn(async () => 1);
    const observer = new QueryObserver(client, { queryKey: ["x"], queryFn: fetcher, refetchInterval: INTERVALS.list });
    const unsubscribe = observer.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(10);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(INTERVALS.list);
    expect(fetcher).toHaveBeenCalledTimes(2);
    focusManager.setFocused(false);
    await vi.advanceTimersByTimeAsync(INTERVALS.list * 3);
    expect(fetcher).toHaveBeenCalledTimes(2);
    focusManager.setFocused(true);
    await vi.advanceTimersByTimeAsync(INTERVALS.list);
    expect(fetcher.mock.calls.length).toBeGreaterThan(2);
    unsubscribe();
    focusManager.setFocused(undefined);
    vi.useRealTimers();
  });
});
