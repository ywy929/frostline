// What the signed-in person may do, failing open (§2.10): a denial is only ever based on a scope
// list that actually arrived. While it loads, or when the read fails, everything is shown as for
// a full user; the server still refuses what it must.
import { useSession, useSessionStore } from "../session/SessionProvider";
import { PAGES, type PageDef } from "./pages";

export interface Permissions {
  /** "unknown" while the list has not arrived: show the thing, do not deny it. */
  known: boolean;
  failed: boolean;
  has: (...scopes: string[]) => boolean;
  missing: (scopes: string[]) => string[];
  retry: () => void;
}

export function usePermissions(): Permissions {
  const state = useSession();
  const store = useSessionStore();
  const scopes = state.me?.scopes;
  const known = scopes !== undefined;
  return {
    known,
    failed: state.meFailed === true,
    has: (...wanted) => !known || wanted.every((s) => scopes.includes(s)),
    missing: (wanted) => (known ? wanted.filter((s) => !scopes.includes(s)) : []),
    retry: () => void store.restore(),
  };
}

export function permittedPages(p: Permissions): PageDef[] {
  return PAGES.filter((page) => p.has(...page.scopes));
}

const SCOPE_WORDS: Record<string, string> = {
  "alarms:read": "view events",
  "alarms:write": "act on alarms",
  "commands:write": "send commands",
  "control:arm": "lock and unlock a project",
  "hierarchy:read": "view sites and devices",
  "hierarchy:write": "change devices",
  "schedules:write": "change schedules",
  "telemetry:read": "view readings",
};

/** A sentence that names, in plain words, the access a page or action needs. */
export function needs(scopes: string[]): string {
  const words = scopes.map((s) => SCOPE_WORDS[s] ?? s);
  const list = words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0];
  return `Needs permission to ${list}.`;
}
