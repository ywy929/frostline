// The address bar is the state store (§2.7): what is worth sharing or coming back to lives in
// the query string. Defaults and blanks stay out of it, a change replaces the history entry
// instead of adding one, and two patches in one handler both land.
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/**
 * The search as last written, shared by every hook in the app: two hooks patched in one handler
 * both land, because the second builds on the first's write, not on its render's stale copy.
 * It is good only while the location it was written from is still current.
 */
let pending: { key: string; from: string; search: string } | null = null;

export function useUrlState<T extends Record<string, string>>(
  defaults: T,
): [T, (patch: Partial<Record<keyof T, string>>) => void] {
  const location = useLocation();
  const navigate = useNavigate();
  const here = useRef({ key: location.key, search: location.search });
  here.current = { key: location.key, search: location.search };
  const defaultsRef = useRef(defaults);
  defaultsRef.current = defaults;

  const state = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const out = { ...defaults };
    for (const key of Object.keys(defaults) as (keyof T)[]) {
      const v = params.get(key as string);
      if (v !== null && v.trim() !== "") out[key] = v as T[keyof T];
    }
    return out;
  }, [location.search]);

  const patch = useCallback(
    (changes: Partial<Record<keyof T, string>>) => {
      // A write counts only while the location it was built on is still the current one.
      const current = pending && pending.key === here.current.key && pending.from === here.current.search;
      const base = current ? pending!.search : here.current.search;
      const params = new URLSearchParams(base);
      for (const [key, value] of Object.entries(changes) as [string, string | undefined][]) {
        const fallback = defaultsRef.current[key];
        if (value === undefined || value.trim() === "" || value === fallback) params.delete(key);
        else params.set(key, value);
      }
      const search = params.toString() ? `?${params.toString()}` : "";
      pending = { key: here.current.key, from: here.current.search, search };
      navigate({ pathname: location.pathname, search, hash: location.hash }, { replace: true });
    },
    [navigate, location.pathname, location.hash],
  );

  return [state, patch];
}

/**
 * Remove a parameter the loaded data cannot honour (a kind with no devices, an unknown sort).
 * ``valid`` is undefined while the data loads, so a shared link keeps its values until then.
 */
export function useCleanParam(key: string, valid: boolean | undefined): void {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (valid !== false) return;
    const params = new URLSearchParams(location.search);
    if (!params.has(key)) return;
    params.delete(key);
    const search = params.toString() ? `?${params.toString()}` : "";
    navigate({ pathname: location.pathname, search, hash: location.hash }, { replace: true });
  }, [valid, key, location.search, location.pathname, location.hash, navigate]);
}
