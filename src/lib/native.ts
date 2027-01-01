import { Channel, convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ask, open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";

export interface VideoFile {
  path: string; name: string; size: number; mime: string; width: number; height: number; durationS: number; preview: string;
}

const native = isTauri();
export const isMac = native && navigator.userAgent.includes("Mac");

/** Versione dell'app: Mac per l'amministratore, Windows per i soci. In sviluppo si sceglie con VITE_EDITION o ?edizione=windows. */
export const platform: "macos" | "windows" =
  (import.meta.env.DEV && (new URLSearchParams(location.search).get("edizione") ?? import.meta.env.VITE_EDITION))
  || (navigator.userAgent.includes("Windows") ? "windows" : "macos");

// In sviluppo l'interfaccia gira anche nel browser, collegata al backend demo.
let browserFile: File | null = null;
let browserUpload: XMLHttpRequest | null = null;

async function browserProbe(file: File): Promise<VideoFile> {
  browserFile = file;
  const preview = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.src = preview;
  await new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = () => no("Il file non è un video leggibile o è danneggiato."); });
  return { path: file.name, name: file.name, size: file.size, mime: file.type, width: v.videoWidth, height: v.videoHeight, durationS: v.duration, preview };
}

export const session = {
  get: async () => (native ? invoke<string | null>("session_get") : sessionStorage.getItem("s")),
  set: async (token: string) => (native ? invoke<void>("session_set", { token }) : sessionStorage.setItem("s", token)),
  clear: async () => (native ? invoke<void>("session_clear") : sessionStorage.removeItem("s")),
};

export async function probeVideo(path: string): Promise<VideoFile> {
  const info = await invoke<Omit<VideoFile, "path" | "preview">>("probe_video", { path });
  return { ...info, path, preview: convertFileSrc(path) };
}

export async function pickVideo(): Promise<VideoFile | null> {
  if (native) {
    const path = await open({ multiple: false, filters: [{ name: "Video", extensions: ["mp4", "mov", "m4v"] }] });
    return path ? probeVideo(path) : null;
  }
  if (!import.meta.env.DEV) return null;
  const file = await new Promise<File | null>((done) => {
    const i = Object.assign(document.createElement("input"), { type: "file", accept: "video/mp4,video/quicktime" });
    i.onchange = () => done(i.files?.[0] ?? null);
    i.oncancel = () => done(null);
    i.click();
  });
  return file && browserProbe(file);
}

/** Trascinamento di file sulla finestra. */
export function onFileDrop(hover: (over: boolean) => void, drop: (path: string) => void): () => void {
  if (!native) return () => {};
  const stop = getCurrentWindow().onDragDropEvent(({ payload }) => {
    hover(payload.type === "enter" || payload.type === "over");
    if (payload.type === "drop" && payload.paths[0]) drop(payload.paths[0]);
  });
  return () => void stop.then((f) => f());
}

export async function uploadVideo(path: string, url: string, progress: (sent: number, total: number) => void): Promise<string> {
  if (native) {
    const onProgress = new Channel<{ sent: number; total: number }>();
    onProgress.onmessage = (p) => progress(p.sent, p.total);
    return invoke<string>("upload_video", { path, url, onProgress });
  }
  if (!import.meta.env.DEV) throw new Error("Upload non disponibile.");
  return new Promise((ok, no) => {
    const x = (browserUpload = new XMLHttpRequest());
    x.open("PUT", url);
    x.upload.onprogress = (e) => progress(e.loaded, e.total);
    x.onload = () => (x.status === 200 ? ok(JSON.parse(x.responseText).id) : no("YouTube ha rifiutato il video."));
    x.onerror = () => no("Connessione assente troppo a lungo. Controlla la rete e riprova.");
    x.onabort = () => no("Upload annullato.");
    x.send(browserFile);
  });
}

export const cancelUpload = () => (native ? invoke<void>("cancel_upload") : browserUpload?.abort());

export const openLink = (url: string) => (native ? openUrl(url) : void window.open(url, "_blank", "noopener"));

/** Chiede conferma prima di chiudere la finestra con un upload in corso. */
export function guardClose(busy: () => boolean): () => void {
  if (!native) return () => {};
  const stop = getCurrentWindow().onCloseRequested(async (e) => {
    if (busy() && !(await ask("Se chiudi adesso, l'upload in corso viene interrotto.", {
      title: "Upload in corso", kind: "warning", okLabel: "Chiudi comunque", cancelLabel: "Continua l'upload",
    }))) e.preventDefault();
  });
  return () => void stop.then((f) => f());
}
