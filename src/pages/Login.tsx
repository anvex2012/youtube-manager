import { type FormEvent, useState } from "react";
import { Button, Field, Notice } from "../components/ui";
import { auth, type User } from "../lib/api";
import { message } from "../lib/format";
import { platform } from "../lib/native";

export function Login({ setup, reason, onUser }: { setup: boolean; reason: string; onUser: (u: User) => void }) {
  const [error, setError] = useState(reason);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [channelEmail, setChannelEmail] = useState("");
  /** Le email sono state riconosciute: si passa alla password. */
  const [matched, setMatched] = useState(false);
  const admin = platform === "macos";

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError("");
    try {
      if (setup) onUser(await auth.setup({ code: f.code.trim(), name: f.name, email, channelEmail, password: f.password }));
      else if (!admin) onUser(await auth.loginPartner(channelEmail, f.password));
      else if (matched) onUser(await auth.login(email, channelEmail, f.password));
      else { await auth.check(email, channelEmail); setMatched(true); setBusy(false); }
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  };

  if (setup && !admin) {
    return <main className="login"><form><Mark /><h1>Non ancora configurato</h1>
      <p className="muted">L'amministratore deve prima completare la configurazione dalla versione per Mac.</p></form></main>;
  }
  return (
    <main className="login" data-tauri-drag-region>
      <form onSubmit={submit}>
        <Mark />
        <h1>{setup ? "Crea l'account amministratore" : admin ? "Accesso amministratore" : "Accesso soci"}</h1>
        <p className="muted">{setup ? "Serve una sola volta. Il codice è quello impostato nel backend (SETUP_CODE)."
          : !admin ? "Inserisci l'email del canale e la password che hai ricevuto."
          : matched ? "Email riconosciute. Inserisci la password di YouTube Manager, non quella di Google."
            : "Inserisci la tua email personale e quella del canale su cui si pubblica."}</p>
        {error && <Notice>{error}</Notice>}
        {setup && <Field label="Codice di configurazione" name="code" type="password" required autoFocus autoComplete="off" />}
        {setup && <Field label="Nome" name="name" required maxLength={60} autoComplete="name" />}
        {matched ? (
          <div className="identity"><div><strong>{email}</strong><small>{channelEmail}</small></div>
            <Button kind="ghost" onClick={() => { setMatched(false); setError(""); }}>Cambia</Button></div>
        ) : (
          <>
            {admin && <Field label="Email personale" type="email" required autoFocus={!setup} autoComplete="username"
              value={email} onChange={(e) => setEmail(e.target.value)} />}
            <Field label="Email del canale" type="email" required autoFocus={!admin} autoComplete={admin ? "off" : "username"}
              value={channelEmail} onChange={(e) => setChannelEmail(e.target.value)} />
          </>
        )}
        {(setup || matched || !admin) && <Field key="password" label="Password" name="password" type="password" required autoFocus={matched} minLength={setup ? 10 : undefined}
          autoComplete={setup ? "new-password" : "current-password"} hint={setup ? "Almeno 10 caratteri" : undefined} />}
        <Button kind="primary" type="submit" busy={busy}>{setup ? "Crea account" : matched || !admin ? "Accedi" : "Continua"}</Button>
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
