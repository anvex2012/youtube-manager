import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChartNoAxesColumn, Library, LogOut, MessageSquareText, Settings as Gear, Upload as Up, UserRound } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Dialog, Field, Notice } from "./components/ui";
import { api, auth, setLogoutHandler, type User } from "./lib/api";
import { message } from "./lib/format";
import { guardClose, isMac } from "./lib/native";
import { Dashboard } from "./pages/Dashboard";
import { Login, Mark } from "./pages/Login";
import { Posts } from "./pages/Posts";
import { Settings } from "./pages/Settings";
import { Upload } from "./pages/Upload";
import { Videos } from "./pages/Videos";

type Page = "dashboard" | "upload" | "posts" | "videos" | "settings";
const NAV: [Page, string, typeof Up][] = [
  ["dashboard", "Dashboard", ChartNoAxesColumn], ["upload", "Carica Short", Up], ["posts", "Post", MessageSquareText], ["videos", "Archivio", Library], ["settings", "Impostazioni", Gear],
];

function AccountDialog({ user, onClose }: { user: User; onClose: () => void }) {
  const save = useMutation({ mutationFn: (b: unknown) => api("POST", "/me/password", b), onSuccess: onClose });
  return (
    <Dialog title={user.name} onClose={onClose}>
      <p className="muted">Amministratore</p>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(Object.fromEntries(new FormData(e.currentTarget))); }}>
        {save.error && <Notice>{message(save.error)}</Notice>}
        <Field label="Password attuale" name="currentPassword" type="password" required autoComplete="current-password" />
        <Field label="Nuova password" name="newPassword" type="password" required minLength={10} autoComplete="new-password" hint="Almeno 10 caratteri" />
        <footer><Button onClick={onClose}>Annulla</Button><Button kind="primary" type="submit" busy={save.isPending}>Cambia password</Button></footer>
      </form>
    </Dialog>
  );
}

function Shell({ user }: { user: User }) {
  const [page, setPage] = useState<Page>("dashboard");
  const [progress, setProgress] = useState<number | null>(null);
  const [account, setAccount] = useState(false);
  const busy = useRef(false);
  busy.current = progress !== null;
  const main = useRef<HTMLElement>(null);
  const admin = user.role === "admin";
  useEffect(() => guardClose(() => busy.current), []);
  const go = useCallback((p: Page) => { setPage(p); main.current?.scrollTo(0, 0); }, []);
  return (
    <div className={`shell ${isMac ? "mac" : ""}`}>
      <aside data-tauri-drag-region>
        <div className="brand" data-tauri-drag-region><Mark /><span>YouTube Manager</span></div>
        <nav aria-label="Principale">
          {NAV.filter(([p]) => admin || p !== "settings").map(([p, name, Icon]) => (
            <button key={p} type="button" title={name} aria-current={p === page ? "page" : undefined} onClick={() => go(p)}>
              <Icon size={18} aria-hidden /><span>{name}</span>{p === "upload" && progress !== null && <b>{progress}%</b>}
            </button>
          ))}
        </nav>
        <div className="me">
          {admin ? <>
            <button type="button" onClick={() => setAccount(true)}><strong>{user.name}</strong><small>Amministratore</small></button>
            <button type="button" className="icon avatar" aria-label={`Account di ${user.name}`} title={user.name} onClick={() => setAccount(true)}><UserRound size={16} /></button>
          </> : <div className="who"><strong>{user.name}</strong><small>Socio</small></div>}
          <button type="button" className="icon" aria-label="Esci" title={progress !== null ? "Attendi la fine dell'upload" : "Esci"} disabled={progress !== null} onClick={() => auth.logout()}><LogOut size={16} /></button>
        </div>
      </aside>
      <main ref={main}>
        <div className="content">
          {page === "dashboard" && <Dashboard admin={admin} go={go} />}
          <Upload visible={page === "upload"} onProgress={setProgress} />
          {page === "posts" && <Posts admin={admin} />}
          {page === "videos" && <Videos admin={admin} go={go} />}
          {page === "settings" && admin && <Settings />}
        </div>
      </main>
      {account && <AccountDialog user={user} onClose={() => setAccount(false)} />}
    </div>
  );
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [gate, setGate] = useState<{ setup: boolean; reason: string } | null>(null);
  const [error, setError] = useState("");
  const client = useQueryClient();
  const start = useCallback(async () => {
    setError("");
    try {
      const u = await auth.resume();
      if (u) setUser(u);
      else setGate({ setup: (await auth.status()).needsSetup, reason: "" });
    } catch (e) {
      setError(message(e));
    }
  }, []);
  useEffect(() => {
    setLogoutHandler((reason) => { client.clear(); setUser(null); setGate({ setup: false, reason }); });
    void start();
  }, []);
  if (user) return <Shell key={user.id} user={user} />;
  if (gate) return <Login key={String(gate.setup)} {...gate} onUser={setUser} />;
  return <main className="login" data-tauri-drag-region>{error
    ? <div><Notice action={<Button onClick={start}>Riprova</Button>}>{error}</Notice></div>
    : <p className="muted" role="status">Avvio…</p>}</main>;
}
