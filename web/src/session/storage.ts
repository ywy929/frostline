// The only place the console touches browser storage. Every read and write is guarded: a private
// window, blocked site data or a preview can make storage throw, and the console must still work.

export interface KV {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

function guarded(get: () => Storage): KV {
  return {
    get: (key) => {
      try {
        return get().getItem(key);
      } catch {
        return null;
      }
    },
    set: (key, value) => {
      try {
        get().setItem(key, value);
      } catch {
        // not kept; the console carries on
      }
    },
    remove: (key) => {
      try {
        get().removeItem(key);
      } catch {
        // nothing to remove
      }
    },
  };
}

/** The token for this tab only; everything else (the last tenant, project) across tabs. */
export function browserStorage(): KV {
  const tab = guarded(() => window.sessionStorage);
  const kept = guarded(() => window.localStorage);
  const pick = (key: string) => (key === TOKEN_KEY ? tab : kept);
  return {
    get: (key) => pick(key).get(key),
    set: (key, value) => pick(key).set(key, value),
    remove: (key) => pick(key).remove(key),
  };
}

export function memoryStorage(initial: Record<string, string> = {}): KV {
  const data = new Map(Object.entries(initial));
  return {
    get: (key) => data.get(key) ?? null,
    set: (key, value) => void data.set(key, value),
    remove: (key) => void data.delete(key),
  };
}

export const TOKEN_KEY = "frostline.token";
export const TENANT_KEY = "frostline.tenant";
