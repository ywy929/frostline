// Who is signed in, to which tenant, and what they may do. Choosing a tenant follows three steps
// (§2.4): the stored choice if it is still valid, else the only one, else a picker. A switch
// swaps the token and drops every cached read, so nothing of the old tenant shows in the new.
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
  status: "restoring" | "signed-out" | "signing-in" | "choosing" | "signed-in";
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

export class SessionStore {
  readonly api: Api;
  /** Kept choices (the last tenant, each tenant's last project); the token too. */
  readonly kv: KV;
  state: SessionState;
  private readonly listeners = new Set<() => void>();
  private pending: { email: string; password: string } | null = null;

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

  /**
   * On load, and every few minutes: who the token belongs to and what they may do. A refused
   * token signs out; any other failure keeps the session, with permissions unknown, so the
   * console fails open (§2.10) and the server still refuses what it must.
   */
  async restore(): Promise<void> {
    if (!this.token()) return this.set({ status: "signed-out" });
    try {
      await this.loadMe();
    } catch (e) {
      if (this.state.status === "signed-out") return;
      if (e instanceof ApiError && e.status === 401) return this.signOut("expired");
      const { me: _unknown, ...rest } = this.state;
      this.set({ ...rest, status: "signed-in", meFailed: true });
    }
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
      this.set({ status: "signed-out", error: e instanceof ApiError ? e.message : "Sign-in failed" });
    }
  }

  async choose(slug: string): Promise<void> {
    if (!this.pending) return;
    await this.signIn(this.pending.email, this.pending.password, slug);
  }

  async switchTenant(slug: string): Promise<void> {
    const r = await this.api.post<LoginResponse>("/api/v1/auth/switch", { tenant: slug });
    this.deps.queries.clear();
    await this.finish(r);
  }

  signOut(reason: "expired" | "signed-out"): void {
    this.deps.storage.remove(TOKEN_KEY);
    this.deps.queries.clear();
    this.pending = null;
    this.set({
      status: "signed-out",
      ...(reason === "expired" ? { notice: "Your session ended. Sign in again." } : {}),
    });
  }

  private async finish(r: LoginResponse): Promise<void> {
    this.pending = null;
    this.deps.storage.set(TOKEN_KEY, r.accessToken);
    if (r.tenant) this.deps.storage.set(TENANT_KEY, r.tenant.slug);
    await this.loadMe();
  }

  private async loadMe(): Promise<void> {
    const me = await this.api.get<Me>("/api/v1/auth/me");
    this.set({ status: "signed-in", me, ...(me.tenant ? { tenant: me.tenant } : {}) });
  }

  private set(state: SessionState): void {
    this.state = state;
    for (const fn of this.listeners) fn();
  }
}
