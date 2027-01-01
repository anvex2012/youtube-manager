import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { Button, Dialog, Field, Notice } from "../components/ui";
import { type Account, api, type AuditEntry, type Settings as Data } from "../lib/api";
import { ago, date, dateTime, message } from "../lib/format";
import { openLink } from "../lib/native";

const ACTIONS: Record<string, string> = {
  setup: "ha creato l'account amministratore", "password.change": "ha cambiato la propria password",
  "google.configure": "ha aggiornato le API Google", "channel.connect": "ha collegato il canale", "channel.disconnect": "ha scollegato il canale",
  "user.create": "ha creato l'account di", "user.enable": "ha riattivato l'accesso di", "user.disable": "ha revocato l'accesso di", "user.password": "ha reimpostato la password di",
  "video.upload": "ha caricato", "video.update": "ha modificato", "video.delete": "ha eliminato",
  "post.create": "ha pubblicato il post", "post.delete": "ha eliminato il post", "workspace.email": "ha impostato l'email del canale",
};
const values = (e: FormEvent<HTMLFormElement>) => Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;

/** Password temporanea da comunicare al socio; senza caratteri ambigui. */
function newPassword(): string {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const out: string[] = [];
  while (out.length < 16) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 220 && out.length < 16) out.push(chars[b % 55]);
  return out.join("");
}

/** Messaggio pronto da inviare al socio: download e dati di accesso. */
const invite = (channelEmail: string, password: string) => `YouTube Manager: il tuo accesso

1. Apri https://github.com/anvex2012/youtube-manager/releases/latest dal dispositivo che vuoi usare e scarica:
   - Telefono Android: il file .apk. Aprilo e consenti l'installazione da questa fonte.
   - PC Windows: il file .exe. Se compare un avviso, premi "Ulteriori informazioni" e poi "Esegui comunque".
2. Apri YouTube Manager e inserisci:
   Email del canale: ${channelEmail}
   Password: ${password}
3. Premi Accedi. Non devi entrare in Google.

Puoi usare sia il telefono sia il PC con gli stessi dati. La password è solo tua: non condividerla.`;

function CopyButton({ text, label, children = "Copia" }: { text: string; label: string; children?: string }) {
  const [ok, setOk] = useState(false);
  return <Button onClick={async () => { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 2000); }} aria-label={label}>
    {ok ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}{ok ? "Copiato" : children}</Button>;
}

function Channel({ data }: { data: Data }) {
  const client = useQueryClient();
  const [waiting, setWaiting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const linked = data.channel && !data.channel.needsReconnect;
  const start = useMutation({
    mutationFn: async () => openLink((await api<{ url: string }>("POST", "/admin/oauth/start", {})).url),
    onSuccess: () => setWaiting(true),
  });
  const sync = useMutation({ mutationFn: () => api("POST", "/sync"), onSettled: () => client.invalidateQueries() });
  const unlink = useMutation({ mutationFn: () => api("DELETE", "/admin/channel"), onSuccess: () => { setConfirming(false); return client.invalidateQueries(); } });
  useEffect(() => {
    if (!waiting) return;
    if (linked) { setWaiting(false); sync.mutate(); return; }
    const t = setInterval(() => client.invalidateQueries({ queryKey: ["settings"] }), 3000);
    const stop = setTimeout(() => setWaiting(false), 600_000);
    return () => { clearInterval(t); clearTimeout(stop); };
  }, [waiting, linked]);
  const error = start.error ?? sync.error ?? unlink.error;
  return (
    <section className="setting">
      <div><h2>Canale YouTube</h2><p className="muted">Accedi con il tuo account Google nel browser. I soci non vedono né la password né i token.</p></div>
      <div>
        {error && <Notice>{message(error)}</Notice>}
        {data.channel && <p className="channel"><strong>{data.channel.title}</strong>
          <span className={`status ${linked ? "public" : "scheduled"}`}>{linked ? (sync.isPending ? "Collegato, aggiornamento in corso" : "Collegato") : "Da ricollegare"}</span></p>}
        {waiting && <p role="status" className="muted">In attesa della conferma nel browser…</p>}
        <div className="row">
          {!linked && <Button kind="primary" disabled={!data.google} busy={start.isPending} onClick={() => start.mutate()}>{data.channel ? "Ricollega canale" : waiting ? "Riapri il browser" : "Collega canale"}</Button>}
          {data.channel && <Button kind="danger" onClick={() => setConfirming(true)}>Scollega</Button>}
        </div>
        {!data.google && <p className="hint">Prima salva le credenziali delle API Google qui sotto.</p>}
      </div>
      {confirming && (
        <Dialog title="Scollegare il canale?" onClose={() => setConfirming(false)}>
          <p>Nessuno potrà più pubblicare o aggiornare le statistiche finché non lo ricolleghi. I video su YouTube non vengono toccati.</p>
          <footer><Button onClick={() => setConfirming(false)}>Annulla</Button><Button kind="danger" busy={unlink.isPending} onClick={() => unlink.mutate()}>Scollega canale</Button></footer>
        </Dialog>
      )}
    </section>
  );
}

function Google({ data }: { data: Data }) {
  const client = useQueryClient();
  const [editing, setEditing] = useState(!data.google);
  const save = useMutation({
    mutationFn: (b: Record<string, string>) => api("PUT", "/admin/google", b),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ["settings"] }); setEditing(false); },
  });
  return (
    <section className="setting">
      <div><h2>API Google</h2><p className="muted">Il Client Secret viene cifrato nel backend e non è più leggibile, nemmeno da qui.</p></div>
      <div>
        <div className="field"><span className="label">URI di reindirizzamento da inserire in Google Cloud</span>
          <div className="copy"><code>{data.redirectUri}</code><CopyButton text={data.redirectUri} label="Copia URI di reindirizzamento" /></div></div>
        {editing || !data.google ? (
          <form onSubmit={(e) => { e.preventDefault(); save.mutate(values(e)); }}>
            {save.error && <Notice>{message(save.error)}</Notice>}
            <Field label="Client ID" name="clientId" required defaultValue={data.google?.clientId} placeholder="….apps.googleusercontent.com" autoComplete="off" spellCheck={false} />
            <Field label="Client Secret" name="clientSecret" type="password" required autoComplete="off" />
            <div className="row"><Button kind="primary" type="submit" busy={save.isPending}>Salva credenziali</Button>
              {data.google && <Button onClick={() => setEditing(false)}>Annulla</Button>}</div>
          </form>
        ) : (
          <><div className="field"><span className="label">Client ID</span><code>{data.google.clientId}</code>
            <p className="hint">Salvato il {date(data.google.updatedAt)}</p></div><Button onClick={() => setEditing(true)}>Sostituisci credenziali</Button></>
        )}
      </div>
    </section>
  );
}

function ChannelEmail({ data }: { data: Data }) {
  const client = useQueryClient();
  const [email, setEmail] = useState(data.channelEmail);
  const save = useMutation({
    mutationFn: () => api("PUT", "/admin/workspace", { channelEmail: email }),
    onSuccess: () => client.invalidateQueries(),
  });
  return (
    <section className="setting">
      <div><h2>Email del canale</h2><p className="muted">I soci la inseriscono insieme alla loro password. Tu la inserisci insieme alla tua email personale.</p></div>
      <div>
        {save.error && <Notice>{message(save.error)}</Notice>}
        <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Field label="Email su cui si pubblica" type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
            hint="Serve solo come verifica: i soci non possono aprire questa casella né entrare nell'account Google." />
          <div><Button type="submit" busy={save.isPending} disabled={email.trim().toLowerCase() === data.channelEmail}>Salva email</Button></div>
        </form>
      </div>
    </section>
  );
}

function Accounts({ channelEmail }: { channelEmail: string }) {
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["users"], queryFn: () => api<Account[]>("GET", "/admin/users") });
  const [dialog, setDialog] = useState<{ kind: "new" } | { kind: "password" | "revoke"; user: Account } | { kind: "created"; name: string; password: string } | null>(null);
  const done = (next: typeof dialog) => () => { setDialog(next); return client.invalidateQueries({ queryKey: ["users"] }); };
  const create = useMutation({
    mutationFn: async (name: string) => { const password = newPassword(); await api("POST", "/admin/users", { name, password }); return { name, password }; },
    onSuccess: (r) => done({ kind: "created", ...r })(),
  });
  const reset = useMutation({
    mutationFn: async (u: Account) => { const password = newPassword(); await api("PATCH", `/admin/users/${u.id}`, { password }); return { name: u.name, password }; },
    onSuccess: (r) => done({ kind: "created", ...r })(),
  });
  const active = useMutation({ mutationFn: (b: { id: string; active: boolean }) => api("PATCH", `/admin/users/${b.id}`, { active: b.active }), onSuccess: done(null) });
  const close = () => { setDialog(null); create.reset(); reset.reset(); active.reset(); };
  return (
    <section className="setting">
      <div><h2>Soci</h2><p className="muted">Pubblicano Shorts e post sullo stesso canale dalle versioni Windows e Android. Non possono eliminare nulla né aprire le Impostazioni. Ognuno ha la sua password, così puoi revocarne uno solo.</p></div>
      <div>
        {q.error && <Notice>{message(q.error)}</Notice>}
        <ul className="accounts">
          {q.data?.map((u) => (
            <li key={u.id}>
              <div><strong>{u.name}</strong></div>
              <span className={`status ${u.active ? "public" : "private"}`}>{u.role === "admin" ? "Amministratore" : u.active ? "Socio" : "Accesso revocato"}</span>
              {u.role !== "admin" && <div className="row">
                {u.active && <Button kind="ghost" onClick={() => setDialog({ kind: "password", user: u })}>Nuova password</Button>}
                {u.active ? <Button kind="ghost" onClick={() => setDialog({ kind: "revoke", user: u })}>Revoca accesso</Button>
                  : <Button kind="ghost" busy={active.isPending} onClick={() => active.mutate({ id: u.id, active: true })}>Riattiva</Button>}
              </div>}
            </li>
          ))}
        </ul>
        <Button onClick={() => setDialog({ kind: "new" })}>Aggiungi socio</Button>
      </div>
      {dialog?.kind === "new" && (
        <Dialog title="Aggiungi socio" onClose={close}>
          <form onSubmit={(e) => { e.preventDefault(); create.mutate(values(e).name); }}>
            {create.error && <Notice>{message(create.error)}</Notice>}
            <Field label="Nome" name="name" required maxLength={60} autoFocus hint="Serve a te per riconoscerlo. La password viene creata da sola." />
            <footer><Button onClick={close}>Annulla</Button><Button kind="primary" type="submit" busy={create.isPending}>Crea account</Button></footer>
          </form>
        </Dialog>
      )}
      {dialog?.kind === "created" && (
        <Dialog title={`Accesso di ${dialog.name}`} onClose={close}>
          <p>Copia il messaggio e mandaglielo in privato: contiene le istruzioni per telefono Android e PC Windows. La password non sarà più visibile. Vale solo per lui o lei, non darla ad altri.</p>
          <div className="field"><span className="label">Email del canale</span><code>{channelEmail}</code></div>
          <div className="field"><span className="label">Password</span><div className="copy"><code>{dialog.password}</code><CopyButton text={dialog.password} label="Copia password" /></div></div>
          <footer><CopyButton text={invite(channelEmail, dialog.password)} label="Copia messaggio per il socio">Copia messaggio</CopyButton><Button kind="primary" onClick={close}>Fatto</Button></footer>
        </Dialog>
      )}
      {dialog?.kind === "password" && (
        <Dialog title={`Nuova password per ${dialog.user.name}?`} onClose={close}>
          {reset.error && <Notice>{message(reset.error)}</Notice>}
          <p>Quella attuale smetterà di funzionare.</p>
          <footer><Button onClick={close}>Annulla</Button><Button kind="primary" busy={reset.isPending} onClick={() => reset.mutate(dialog.user)}>Genera password</Button></footer>
        </Dialog>
      )}
      {dialog?.kind === "revoke" && (
        <Dialog title={`Revocare l'accesso a ${dialog.user.name}?`} onClose={close}>
          {active.error && <Notice>{message(active.error)}</Notice>}
          <p>Verrà bloccato subito, anche se ha l'app aperta. Un upload già avviato può comunque terminare. Potrai riattivarlo.</p>
          <footer><Button onClick={close}>Annulla</Button><Button kind="danger" busy={active.isPending} onClick={() => active.mutate({ id: dialog.user.id, active: false })}>Revoca accesso</Button></footer>
        </Dialog>
      )}
    </section>
  );
}

function Log() {
  const q = useQuery({ queryKey: ["audit"], queryFn: () => api<AuditEntry[]>("GET", "/admin/audit") });
  return (
    <section className="setting">
      <div><h2>Registro attività</h2><p className="muted">Le ultime 100 operazioni.</p></div>
      <div>{q.error && <Notice>{message(q.error)}</Notice>}
        <ul className="log" tabIndex={0} aria-label="Attività">
          {q.data?.map((a) => <li key={a.id}><span><strong>{a.userName}</strong> {ACTIONS[a.action] ?? a.action} {a.target && <em>{a.target}</em>}</span><time dateTime={a.at} title={dateTime(a.at)}>{ago(a.at)}</time></li>)}
        </ul></div>
    </section>
  );
}

export function Settings() {
  const q = useQuery({ queryKey: ["settings"], queryFn: () => api<Data>("GET", "/admin/settings") });
  if (q.isPending) return <p className="loading" role="status">Caricamento…</p>;
  if (!q.data) return <Notice action={<Button onClick={() => q.refetch()}>Riprova</Button>}>{message(q.error)}</Notice>;
  return (
    <>
      <header className="page-head"><h1>Impostazioni</h1></header>
      <Channel data={q.data} /><Google data={q.data} /><ChannelEmail key={q.data.channelEmail} data={q.data} /><Accounts channelEmail={q.data.channelEmail} /><Log />
    </>
  );
}
