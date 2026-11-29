// Signing in, and choosing a tenant when the account has several.
import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { useSession, useSessionStore } from "../session/SessionProvider";

export function SignIn(): ReactElement {
  const store = useSessionStore();
  const state = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const picker = useRef<HTMLLegendElement>(null);
  // The form gives way to the picker: focus goes to the picker's question, not to the page.
  useEffect(() => {
    if (state.status === "choosing") picker.current?.focus();
  }, [state.status]);
  useEffect(() => {
    document.title = "Sign in · frostline";
  }, []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void store.signIn(email, password);
  };
  const busy = state.status === "signing-in";
  return (
    <main className="sign-in">
      <h1>frostline</h1>
      {state.notice && <p className="notice">{state.notice}</p>}
      {state.status === "choosing" ? (
        <fieldset role="group" aria-label="Choose a tenant">
          <legend ref={picker} tabIndex={-1}>
            This account belongs to several tenants. Choose one.
          </legend>
          {state.choices?.map((slug) => (
            <button key={slug} type="button" onClick={() => void store.choose(slug)}>
              {slug}
            </button>
          ))}
        </fieldset>
      ) : (
        <form onSubmit={submit}>
          <label>
            Email
            <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <label>
            Password
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          {state.error && <p role="alert">{state.error}</p>}
          <button type="submit" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      )}
    </main>
  );
}
