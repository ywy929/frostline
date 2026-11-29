// Who is signed in, to which tenant, and what they may do. Choosing a tenant follows three steps
// (§2.4): the stored choice if it is still valid, else the only one, else a picker. A switch
// swaps the token and drops every cached read, so nothing of the old tenant shows in the new.
//
// Every read of /auth/me carries a generation: an answer that arrives after a sign-out or a
// switch belongs to a session that is gone, and is dropped.
import type { QueryClient } from "@tanstack/react-query";
import { ApiError, createClient, type Api } from "../api/client";
import { TENANT_KEY, TOKEN_KEY, type KV } from "./storage";

export interface TenantRef {
  id: string;
  slug: string;
}

export interface Membership extends TenantRef {
  name: string;
  role: string;
}

export interface Me {
  kind: "user" | "service";
  id: string;
  tenant: TenantRef | null;
  scopes: string[];
  platformAdmin: boolean;
  role: string | null;
  tenants: Membership[];
}

export interface SessionState {
  status: "restoring" | "signed-out" | "signing-in" | "choosing" | "switching" | "signed-in";
  tenant?: TenantRef;
  me?: Me;
  choices?: string[];
  error?: string;
  notice?: string;
  /** The last read of who and what failed; permissions are unknown until a retry works. */
  meFailed?: boolean;
}

interface LoginResponse {
  accessToken: string;
  expiresIn: number;
  tenant: TenantRef | null;
}

const LOGIN_WORDS: Record<number, string> = {
  401: "Wrong email or password.",
  422: "Enter an email and a password.",
  429: "Too many attempts. Wait a minute and try again.",
};

export class SessionStore {
  readonly api: Api;
  /** Kept choices (the last tenant, each tenant's last project); the token too. */
  readonly kv: KV;
  state: SessionState;
  private readonly listeners = new Set<() => void>();
  private pending: { email: string; password: string } | null = null;
  private generation = 0;

  constructor(private readonly deps: { fetchImpl?: typeof fetch; storage: KV; queries: QueryClient }) {
    this.kv = deps.storage;
    this.api = createClient({
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      session: { token: () => this.token(), signOut: (reason) => this.signOut(reason) },
    });
    this.state = { status: this.token() ? "restoring" : "signed-out" };
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  token(): string | null {
    return this.deps.storage.get(TOKEN_KEY);
  }

  /** On load: a token from this tab is checked against the server before it is trusted. */
  async restore(): Promise<void> {
    if (!this.token()) return this.set({ status: "signed-out" });
    const tenant = this.state.tenant ?? this.storedTenant();
    await this.loadMe(++this.generation, tenant);
  }

  /** The periodic re-read of who and what: only for a signed-in session. */
  async refresh(): Promise<void> {
    if (this.state.status !== "signed-in" || !this.token()) return;
    await this.loadMe(++this.generation, this.state.tenant);
  }

  async signIn(email: string, password: string, tenant?: string): Promise<void> {
    this.set({ status: "signing-in" });
    this.pending = { email, password };
    try {
      const r = await this.api.post<LoginResponse>("/api/v1/auth/login", {
        email,
        password,
        ...(tenant ? { tenant } : {}),
      });
      await this.finish(r);
    } catch (e) {
      if (e instanceof ApiError && e.code === "tenant_required") {
        const choices = (e.details.tenants as string[] | undefined) ?? [];
        const stored = this.deps.storage.get(TENANT_KEY);
        if (stored && choices.includes(stored) && !tenant) return this.signIn(email, password, stored);
        return this.set({ status: "choosing", choices });
      }
      this.pending = null;
      const words = e instanceof ApiError ? (LOGIN_WORDS[e.status] ?? (e.status === 0 ? "Could not reach the server." : "Sign-in failed. Try again.")) : "Sign-in failed. Try again.";
      this.set({ status: "signed-out", error: words });
    }
  }

  async choose(slug: string): Promise<void> {
    if (!this.pending) return;
    await this.signIn(this.pending.email, this.pending.password, slug);
  }

  /**
   * Move to another tenant. The old tenant's pages leave at once (switching); the new token
   * comes back with its tenant; a failure puts the old session back and says so.
   */
  async switchTenant(slug: string): Promise<void> {
    const before = this.state;
    const oldToken = this.token();
    const generation = ++this.generation;
    this.set({ status: "switching" });
    let r: LoginResponse;
    try {
      r = await this.api.post<LoginResponse>("/api/v1/auth/switch", { tenant: slug });
    } catch {
      if (generation !== this.generation) return;
      if (oldToken) this.deps.storage.set(TOKEN_KEY, oldToken);
      this.set({ ...before, notice: `Could not switch to ${slug}. Try again.` });
      return;
    }
    if (generation !== this.generation) return;
    this.deps.queries.clear();
    await this.finish(r);
  }

  /** Put away a notice the person has read. */
  dismissNotice(): void {
    if (!this.state.notice) return;
    const { notice: _read, ...rest } = this.state;
    this.set(rest);
  }

  signOut(reason: "expired" | "signed-out"): void {
    this.generation++;
    this.deps.storage.remove(TOKEN_KEY);
    this.deps.queries.clear();
    this.pending = null;
    this.set({
      status: "signed-out",
      ...(reason === "expired" ? { notice: "Your session ended. Sign in again." } : {}),
    });
  }

  private storedTenant(): TenantRef | undefined {
    const slug = this.deps.storage.get(TENANT_KEY);
    return slug ? { id: "", slug } : undefined;
  }

  private async finish(r: LoginResponse): Promise<void> {
    this.pending = null;
    this.deps.storage.set(TOKEN_KEY, r.accessToken);
    if (r.tenant) this.deps.storage.set(TENANT_KEY, r.tenant.slug);
    await this.loadMe(++this.generation, r.tenant ?? undefined);
  }

  /**
   * Read who and what. A refused token signs out; any other failure keeps the session with
   * permissions unknown, so the console fails open (§2.10) and the server still refuses.
   */
  private async loadMe(generation: number, tenant: TenantRef | undefined): Promise<void> {
    try {
      const me = await this.api.get<Me>("/api/v1/auth/me");
      if (generation !== this.generation) return;
      this.set({ status: "signed-in", me, ...(me.tenant ? { tenant: me.tenant } : tenant ? { tenant } : {}) });
    } catch (e) {
      if (generation !== this.generation || this.state.status === "signed-out") return;
      if (e instanceof ApiError && e.status === 401) return; // the client has signed out
      const { me: _gone, ...rest } = this.state;
      this.set({
        ...rest,
        status: "signed-in",
        meFailed: true,
        ...(tenant ? { tenant } : {}),
      });
    }
  }

  private set(state: SessionState): void {
    this.state = state;
    for (const fn of this.listeners) fn();
  }
}
