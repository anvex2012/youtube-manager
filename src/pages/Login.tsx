import { type FormEvent, useState } from "react";
import { Button, Field, Notice } from "../components/ui";
import { auth, type User } from "../lib/api";
import { message } from "../lib/format";

export function Login({ setup, reason, onUser }: { setup: boolean; reason: string; onUser: (u: User) => void }) {
  const [error, setError] = useState(reason);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError("");
    try {
      onUser(setup
        ? await auth.setup({ code: f.code.trim(), name: f.name, email: f.email, password: f.password })
        : await auth.login(f.email, f.password));
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  };
  return (
    <main className="login" data-tauri-drag-region>
      <form onSubmit={submit}>
        <Mark />
        <h1>{setup ? "Crea l'account amministratore" : "Accedi a YouTube Manager"}</h1>
        <p className="muted">{setup
          ? "Serve una sola volta. Il codice è quello impostato nel backend (SETUP_CODE)."
          : "Usa l'account creato per te in YouTube Manager, non quello Google."}</p>
        {error && <Notice>{error}</Notice>}
        {setup && <Field label="Codice di configurazione" name="code" type="password" required autoFocus autoComplete="off" />}
        {setup && <Field label="Nome" name="name" required maxLength={60} autoComplete="name" />}
        <Field label="Email" name="email" type="email" required autoFocus={!setup} autoComplete="username" />
        <Field label="Password" name="password" type="password" required minLength={setup ? 10 : undefined}
          autoComplete={setup ? "new-password" : "current-password"} hint={setup ? "Almeno 10 caratteri" : undefined} />
        <Button kind="primary" type="submit" busy={busy}>{setup ? "Crea account" : "Accedi"}</Button>
      </form>
    </main>
  );
}

export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 24 32" width="24" height="32" aria-hidden>
      <rect x="1.5" y="1.5" width="21" height="29" rx="5" /><path d="M9 11v10l8-5z" />
    </svg>
  );
}
