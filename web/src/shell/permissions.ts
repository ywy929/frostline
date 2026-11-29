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

/** A sentence that names the access a disabled action needs. */
export function needs(scopes: string[]): string {
  return `Needs the ${scopes.join(" and ")} permission${scopes.length > 1 ? "s" : ""}.`;
}
