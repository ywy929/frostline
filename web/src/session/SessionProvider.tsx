import { createContext, useContext, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import type { SessionState, SessionStore } from "./session";

const Context = createContext<SessionStore | null>(null);

export function SessionProvider({ store, children }: { store: SessionStore; children: ReactNode }): ReactElement {
  return <Context.Provider value={store}>{children}</Context.Provider>;
}

export function useSessionStore(): SessionStore {
  const store = useContext(Context);
  if (!store) throw new Error("useSessionStore outside a SessionProvider");
  return store;
}

export function useSession(): SessionState {
  const store = useSessionStore();
  return useSyncExternalStore(
    (fn) => store.subscribe(fn),
    () => store.state,
  );
}
