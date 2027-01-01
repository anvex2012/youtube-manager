import { useQueryClient } from "@tanstack/react-query";
import { CircleCheck, Film } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { emptyMeta, type Meta, metaBody, MetaForm, metaReady } from "../components/MetaForm";
import { Button, Notice } from "../components/ui";
import { api, ApiError } from "../lib/api";
import { duration, fileSize, message } from "../lib/format";
import { cancelUpload, onFileDrop, openLink, pickVideo, probeVideo, uploadVideo, type VideoFile } from "../lib/native";

const problem = (f: VideoFile) =>
  f.width > f.height ? `Il video è orizzontale (${f.width} × ${f.height}). Uno Short deve essere verticale o quadrato.`
    : f.durationS > 180 ? `Il video dura ${duration(f.durationS)}. Uno Short può durare al massimo 3 minuti.` : null;

/** La conferma può precedere l'elaborazione di YouTube: si riprova per qualche secondo. */
async function confirm(id: string, videoId: string): Promise<boolean> {
  for (let i = 0; i < 6; i++) {
    try {
      await api("POST", `/uploads/${id}/complete`, { videoId });
      return true;
    } catch (e) {
      if (!(e instanceof ApiError) || (e.code !== "processing" && e.status !== 0 && e.status < 500)) return false;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  return false;
}

type State =
  | { step: "form"; error?: string }
  | { step: "sending"; percent: number }
  | { step: "done"; videoId: string; confirmed: boolean };

export function Upload({ visible, onProgress }: { visible: boolean; onProgress: (percent: number | null) => void }) {
  const [file, setFile] = useState<VideoFile | null>(null);
  const [meta, setMeta] = useState<Meta>(emptyMeta);
  const [kids, setKids] = useState(false);
  const [state, setState] = useState<State>({ step: "form" });
  const [over, setOver] = useState(false);
  /** Sessione interrotta dalla rete: si può riprendere senza ricominciare. */
  const [pending, setPending] = useState<{ id: string; uploadUrl: string } | null>(null);
  const client = useQueryClient();
  const sending = state.step === "sending";
  const locked = sending || pending !== null;

  const choose = useCallback(async (get: () => Promise<VideoFile | null>) => {
    try {
      const f = await get();
      if (!f) return;
      setFile(f);
      setMeta((m) => (m.title ? m : { ...m, title: f.name.replace(/\.[^.]+$/, "").replace(/[<>]/g, "").slice(0, 100) }));
      setState({ step: "form" });
    } catch (e) {
      setState({ step: "form", error: message(e) });
    }
  }, []);

  const accepts = useRef(false);
  accepts.current = visible && !locked;
  useEffect(() => onFileDrop((o) => setOver(o && accepts.current), (p) => { if (accepts.current) void choose(() => probeVideo(p)); }), [choose]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    const show = (percent: number) => { setState({ step: "sending", percent }); onProgress(percent); };
    show(0);
    try {
      const job = pending ?? await api<{ id: string; uploadUrl: string }>("POST", "/uploads", {
        ...metaBody(meta), madeForKids: kids,
        size: file.size, mime: file.mime, width: file.width, height: file.height, durationS: file.durationS,
      });
      setPending(job);
      const videoId = await uploadVideo(file.path, job.uploadUrl, (sent, total) => show(Math.floor((sent / total) * 100)));
      setPending(null);
      const confirmed = await confirm(job.id, videoId);
      setState({ step: "done", videoId, confirmed });
      void client.invalidateQueries();
    } catch (err) {
      const text = message(err);
      if (!text.startsWith("Connessione assente")) setPending(null);
      setState({ step: "form", error: text });
    } finally {
      onProgress(null);
    }
  };

  const reset = () => { setFile(null); setMeta(emptyMeta); setKids(false); setPending(null); setState({ step: "form" }); };
  const wrong = file && problem(file);

  return (
    <div hidden={!visible}>
      <header className="page-head"><div><h1>Carica uno Short</h1><p className="muted">Verticale o quadrato, massimo 3 minuti, MP4 o MOV.</p></div></header>
      {state.step === "done" ? (
        <div className="empty">
          <CircleCheck size={36} className="ok" aria-hidden />
          <h2>{meta.mode === "scheduled" ? "Short programmato" : meta.mode === "private" ? "Short caricato come privato" : "Short pubblicato"}</h2>
          <p>{state.confirmed ? "YouTube può impiegare qualche minuto per elaborarlo." : "Il video è su YouTube. Comparirà nell'archivio con il prossimo aggiornamento."}</p>
          <div className="row">
            <Button kind="primary" onClick={reset}>Carica un altro</Button>
            <Button onClick={() => openLink(`https://www.youtube.com/shorts/${state.videoId}`)}>Apri su YouTube</Button>
          </div>
        </div>
      ) : (
        <form className="upload" onSubmit={submit}>
          <div className={`stage ${over ? "over" : ""}`}>
            {file ? (
              <>
                <video key={file.preview} src={file.preview} controls muted playsInline />
                <p className="caption"><strong>{file.name}</strong><span>{file.width} × {file.height}, {duration(file.durationS)}, {fileSize(file.size)}</span></p>
                <Button onClick={() => choose(pickVideo)} disabled={locked}>Cambia video</Button>
              </>
            ) : (
              <button type="button" className="drop" onClick={() => choose(pickVideo)}>
                <Film size={28} aria-hidden /><strong>Scegli un video</strong><span>oppure trascinalo qui</span>
              </button>
            )}
          </div>
          <div className="form">
            {state.step === "form" && state.error && <Notice>{state.error}</Notice>}
            {wrong && <Notice>{wrong}</Notice>}
            <MetaForm value={meta} onChange={setMeta} disabled={locked} />
            <label className="check"><input type="checkbox" checked={kids} disabled={locked} onChange={(e) => setKids(e.target.checked)} />
              <span>È destinato ai bambini<small>YouTube richiede questa dichiarazione e disattiva i commenti.</small></span></label>
            {sending ? (
              <div className="progress">
                <div><strong>{state.percent < 100 ? `Invio a YouTube: ${state.percent}%` : "Conferma in corso…"}</strong>
                  {state.percent < 100 && <Button kind="ghost" onClick={() => cancelUpload()}>Annulla</Button>}</div>
                <progress max={100} value={state.percent} aria-label="Avanzamento upload" />
              </div>
            ) : (
              <div className="row">
                <Button kind="primary" type="submit" disabled={!file || !!wrong || !metaReady(meta)}>
                  {pending ? "Riprendi l'upload" : meta.mode === "scheduled" ? "Programma Short" : meta.mode === "private" ? "Carica Short" : "Pubblica Short"}
                </Button>
                {pending && <Button onClick={() => { setPending(null); setState({ step: "form" }); }}>Ricomincia</Button>}
              </div>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
