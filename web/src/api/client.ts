// The one way the console talks to sentrel. It attaches the token, turns sentrel's error
// envelope into an ApiError, and signs out once on a 401, however many calls get one.

const SWITCH = "/api/v1/auth/switch";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface SessionPort {
  token(): string | null;
  signOut(reason: "expired" | "signed-out"): void;
}

type Params = Record<string, string | number | boolean | readonly string[] | undefined | null>;

export interface Api {
  get<T>(path: string, params?: Params): Promise<T>;
  post<T>(path: string, body?: unknown): Promise<T>;
  patch<T>(path: string, body?: unknown): Promise<T>;
  put<T>(path: string, body?: unknown): Promise<T>;
  del<T = void>(path: string): Promise<T>;
}

function query(params?: Params): string {
  if (!params) return "";
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    if (Array.isArray(v)) for (const item of v) q.append(k, item);
    else q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

export function createClient({
  base = "",
  fetchImpl = (...a) => fetch(...a),
  session,
}: {
  base?: string;
  fetchImpl?: typeof fetch;
  session: SessionPort;
}): Api {
  // The token a 401 already signed out, so many calls refused at once sign out once, and the
  // next token's expiry signs out again.
  let signedOutFor: string | null = null;

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers = new Headers({ accept: "application/json" });
    const token = session.token();
    if (token) headers.set("authorization", `Bearer ${token}`);
    if (body !== undefined) headers.set("content-type", "application/json");
    let r: Response;
    try {
      r = await fetchImpl(`${base}${path}`, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new ApiError(0, "network", "Could not reach the server");
    }
    // A switch to a tenant the user no longer belongs to is refused with 401: that is the
    // switch's answer, and the session it was asked from is still good.
    if (r.status === 401 && token && token !== signedOutFor && !path.startsWith(SWITCH)) {
      signedOutFor = token;
      session.signOut("expired");
    }
    if (!r.ok) {
      const envelope = (await r.json().catch(() => null)) as {
        error?: { code?: string; message?: string; details?: Record<string, unknown> };
      } | null;
      const e = envelope?.error;
      throw new ApiError(
        r.status,
        e?.code ?? (r.status >= 500 ? "unavailable" : "error"),
        e?.message ?? `The server answered ${r.status}`,
        e?.details ?? {},
      );
    }
    if (r.status === 204) return undefined as T;
    return (await r.json()) as T;
  }

  return {
    get: (path, params) => call("GET", `${path}${query(params)}`),
    post: (path, body) => call("POST", path, body ?? {}),
    patch: (path, body) => call("PATCH", path, body ?? {}),
    put: (path, body) => call("PUT", path, body ?? {}),
    del: (path) => call("DELETE", path),
  };
}
