import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Pencil, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { AreaChart } from "../components/Chart";
import { metaBody, metaFrom, MetaForm, metaReady } from "../components/MetaForm";
import { Button, Dialog, Empty, Notice, Segmented, Thumb } from "../components/ui";
import { api, type Video } from "../lib/api";
import { date, dateTime, duration, message, num } from "../lib/format";
import { openLink } from "../lib/native";

const STATUS = { public: "Pubblico", unlisted: "Non in elenco", private: "Privato" };
type Sort = "recent" | "views" | "likes" | "comments";

function Editor({ video, admin, onClose }: { video: Video; admin: boolean; onClose: () => void }) {
  const [meta, setMeta] = useState(() => metaFrom(video));
  const [confirming, setConfirming] = useState(false);
  const client = useQueryClient();
  const done = { onSuccess: async () => { await client.invalidateQueries(); onClose(); } };
  const save = useMutation({ mutationFn: () => api("PATCH", `/videos/${video.id}`, metaBody(meta)), ...done });
  const remove = useMutation({ mutationFn: () => api("DELETE", `/videos/${video.id}`), ...done });
  const history = useQuery({ queryKey: ["history", video.id], queryFn: () => api<{ day: string; views: number }[]>("GET", `/videos/${video.id}/history`) });
  const error = save.error ?? remove.error;
  return (
    <Dialog title="Dettagli video" onClose={onClose} wide>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {error && <Notice>{message(error)}</Notice>}
        <MetaForm value={meta} onChange={setMeta} disabled={save.isPending} canSchedule={video.privacy === "private"} />
        {history.data && history.data.length > 1 && (
          <div><h3>Visualizzazioni totali nel tempo</h3>
            <AreaChart points={history.data.map((h) => ({ day: h.day, value: h.views }))} label="Visualizzazioni totali" unit="visualizzazioni" /></div>
        )}
        {confirming ? (
          <div className="confirm" role="alertdialog" aria-label="Conferma eliminazione">
            <p>Eliminare questo video da YouTube? Statistiche e commenti andranno persi per sempre.</p>
            <div className="row">
              <Button autoFocus onClick={() => setConfirming(false)}>Annulla</Button>
              <Button kind="danger" busy={remove.isPending} onClick={() => remove.mutate()}>Elimina definitivamente</Button>
            </div>
          </div>
        ) : (
          <footer>
            {admin && <Button kind="danger" onClick={() => setConfirming(true)}>Elimina video</Button>}
            <span className="grow" />
            <Button onClick={onClose}>Annulla</Button>
            <Button kind="primary" type="submit" busy={save.isPending} disabled={!metaReady(meta)}>Salva modifiche</Button>
          </footer>
        )}
      </form>
    </Dialog>
  );
}

export function Videos({ admin, go }: { admin: boolean; go: (p: "upload") => void }) {
  const [text, setText] = useState("");
  const [kind, setKind] = useState<"all" | "short" | "long">("all");
  const [sort, setSort] = useState<Sort>("recent");
  const [limit, setLimit] = useState(100);
  const [editing, setEditing] = useState<Video | null>(null);
  const q = useQuery({ queryKey: ["videos"], queryFn: () => api<Video[]>("GET", "/videos"), refetchInterval: 300_000 });
  const list = useMemo(() => {
    const t = text.trim().toLowerCase();
    const found = (q.data ?? []).filter((v) => (kind === "all" || v.isShort === (kind === "short"))
      && (!t || v.title.toLowerCase().includes(t) || v.tags.some((x) => x.toLowerCase().includes(t))));
    return sort === "recent" ? found : found.sort((a, b) => b[sort] - a[sort]);
  }, [q.data, text, kind, sort]);

  if (q.isPending) return <p className="loading" role="status">Caricamento…</p>;
  if (!q.data) return <Notice action={<Button onClick={() => q.refetch()}>Riprova</Button>}>{message(q.error)}</Notice>;
  if (q.data.length === 0) {
    return <Empty title="L'archivio è vuoto" action={<Button kind="primary" onClick={() => go("upload")}>Carica uno Short</Button>}>I video del canale compariranno qui.</Empty>;
  }
  return (
    <>
      <header className="page-head"><div><h1>Archivio</h1><p className="muted">{num(list.length)} video</p></div></header>
      <div className="toolbar">
        <div className="search"><Search size={16} aria-hidden /><input type="search" aria-label="Cerca per titolo o tag" placeholder="Cerca per titolo o tag" value={text} onChange={(e) => setText(e.target.value)} /></div>
        <Segmented label="Tipo" value={kind} onChange={setKind} options={[["all", "Tutti"], ["short", "Shorts"], ["long", "Altri"]]} />
        <label className="select">Ordina per
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="recent">più recenti</option><option value="views">visualizzazioni</option><option value="likes">mi piace</option><option value="comments">commenti</option>
          </select></label>
      </div>
      {list.length === 0 ? <p className="no-data">Nessun video corrisponde alla ricerca.</p> : (
        <table className="videos">
          <thead><tr><th>Video</th><th>Stato</th><th className="n">Visualizzazioni</th><th className="n">Mi piace</th><th className="n">Commenti</th><th><span className="sr">Azioni</span></th></tr></thead>
          <tbody>
            {list.slice(0, limit).map((v) => (
              <tr key={v.id}>
                <td><div className="cell"><Thumb src={v.thumbnail} /><div>
                  <button type="button" className="link" onClick={() => setEditing(v)}>{v.title}</button>
                  <small>{date(v.publishedAt)}{v.durationS > 0 && `, ${duration(v.durationS)}`}{v.uploadedBy && `, caricato da ${v.uploadedBy}`}</small>
                </div></div></td>
                <td><span className={`status ${v.publishAt ? "scheduled" : v.privacy}`}>{v.publishAt ? <span>Programmato<small>{dateTime(v.publishAt)}</small></span> : STATUS[v.privacy]}</span></td>
                <td className="n">{num(v.views)}</td><td className="n">{num(v.likes)}</td><td className="n">{num(v.comments)}</td>
                <td><div className="actions">
                  <button type="button" className="icon" aria-label={`Modifica ${v.title}`} title="Modifica" onClick={() => setEditing(v)}><Pencil size={16} /></button>
                  <button type="button" className="icon" aria-label={`Apri ${v.title} su YouTube`} title="Apri su YouTube" onClick={() => openLink(`https://www.youtube.com/watch?v=${v.id}`)}><ExternalLink size={16} /></button>
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {list.length > limit && <Button onClick={() => setLimit(limit + 100)}>Mostra altri</Button>}
      {editing && <Editor video={editing} admin={admin} onClose={() => setEditing(null)} />}
    </>
  );
}
