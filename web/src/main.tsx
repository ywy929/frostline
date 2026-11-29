import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AppRoutes, Providers } from "./App";
import { makeQueryClient } from "./api/queries";
import { SessionStore } from "./session/session";
import { browserStorage } from "./session/storage";
import "./styles/app.css";

const queries = makeQueryClient();
const store = new SessionStore({ storage: browserStorage(), queries });
void store.restore();
// Who and what, again every five minutes: a changed role shows without a reload.
window.setInterval(() => void store.restore(), 5 * 60_000);

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Providers store={store} queries={queries}>
        <AppRoutes />
      </Providers>
    </StrictMode>,
  );
}
