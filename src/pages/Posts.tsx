import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, ImagePlus, Trash2, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button, Dialog, Notice } from "../components/ui";
import { api, ApiError, type Post } from "../lib/api";
import { ago, dateTime, message, num } from "../lib/format";
import { openLink } from "../lib/native";

interface Picture { file: File; url: string }

/** Stessi limiti di YouTube, verificati prima dell'invio. */
async function check(file: File): Promise<Picture> {
  if (!["image/jpeg", "image/png", "image/gif", "image/webp"].includes(file.type)) throw `${file.name}: usa JPEG, PNG, GIF o WebP.`;
  if (file.size > 16 * 1024 ** 2) throw `${file.name}: supera i 16 MB.`;
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try { await img.decode(); } catch { URL.revokeObjectURL(url); throw `${file.name}: immagine non leggibile.`; }
  const ratio = img.naturalWidth / img.naturalHeight;
  if (ratio < 0.4 || ratio > 2.5) { URL.revokeObjectURL(url); throw `${file.name}: troppo stretta o troppo larga per un post.`; }
  return { file, url };
}

export function Posts({ admin }: { admin: boolean }) {
  const id = useId();
  const [text, setText] = useState("");
  const [pictures, setPictures] = useState<Picture[]>([]);
  const [problem, setProblem] = useState("");
  const [removing, setRemoving] = useState<Post | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const client = useQueryClient();
  const list = useQuery({ queryKey: ["posts"], queryFn: () => api<Post[]>("GET", "/posts"), refetchInterval: 300_000 });

  const latest = useRef(pictures);
  latest.current = pictures;
  useEffect(() => () => latest.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  const publish = useMutation({
    mutationFn: async () => {
      // Google consiglia un caricamento nuovo per ogni post: i riferimenti non si riutilizzano.
      const images: string[] = [];
      for (const p of pictures) images.push((await api<{ image: string }>("POST", "/posts/images", p.file)).image);
      await api("POST", "/posts", { text, images });
    },
    onSuccess: () => {
      pictures.forEach((p) => URL.revokeObjectURL(p.url));
      setText("");
      setPictures([]);
      return client.invalidateQueries();
    },
  });
  const remove = useMutation({
    mutationFn: (p: Post) => api("DELETE", `/posts/${encodeURIComponent(p.id)}`),
    onSuccess: async () => { await client.invalidateQueries(); setRemoving(null); },
  });

  const add = async (files: FileList | null) => {
    setProblem("");
    const room = 10 - pictures.length;
    const chosen = [...(files ?? [])];
    if (chosen.length > room) setProblem("Un post può avere al massimo 10 immagini: le altre sono state ignorate.");
    for (const f of chosen.slice(0, room)) {
      try {
        const p = await check(f);
        setPictures((all) => [...all, p]);
      } catch (e) { setProblem(message(e)); }
    }
  };

  const unavailable = publish.error instanceof ApiError && publish.error.code === "posts_unavailable";
  return (
    <>
      <header className="page-head"><div><h1>Post</h1><p className="muted">Testo e immagini, pubblicati subito sul canale.</p></div></header>
      <form className="composer panel" onSubmit={(e) => { e.preventDefault(); publish.reset(); publish.mutate(); }}>
        {unavailable ? (
          <Notice tone="warning" action={<div className="row">
            <Button onClick={() => navigator.clipboard.writeText(text)} disabled={!text}>Copia testo</Button>
            <Button onClick={() => openLink("https://www.youtube.com/")}>Apri YouTube</Button></div>}>
            {message(publish.error)} Il post non è stato pubblicato: per ora va creato a mano su YouTube.
          </Notice>
        ) : publish.error && <Notice>{message(publish.error)}</Notice>}
        {publish.isSuccess && !text && <p role="status" className="ok">Post pubblicato.</p>}
        {problem && <Notice tone="warning">{problem}</Notice>}
        <div className="field">
          <label htmlFor={id}>Testo del post</label>
          <textarea id={id} rows={5} maxLength={10000} value={text} disabled={publish.isPending} onChange={(e) => setText(e.target.value)} />
        </div>
        {pictures.length > 0 && (
          <ul className="pictures">
            {pictures.map((p, i) => (
              <li key={p.url}><img src={p.url} alt={p.file.name} />
                <button type="button" aria-label={`Rimuovi ${p.file.name}`} disabled={publish.isPending}
                  onClick={() => { URL.revokeObjectURL(p.url); setPictures(pictures.filter((_, j) => j !== i)); }}><X size={14} /></button></li>
            ))}
          </ul>
        )}
        <div className="row">
          <input ref={input} type="file" hidden multiple accept="image/jpeg,image/png,image/gif,image/webp" aria-label="Immagini del post"
            onChange={(e) => { void add(e.target.files).then(() => { if (input.current) input.current.value = ""; }); }} />
          <Button disabled={publish.isPending || pictures.length >= 10} onClick={() => input.current?.click()}><ImagePlus size={16} aria-hidden />Aggiungi immagini</Button>
          <span className="grow" />
          <Button kind="primary" type="submit" busy={publish.isPending} disabled={!text.trim() && pictures.length === 0}>Pubblica post</Button>
        </div>
      </form>

      <section>
        <div className="section-head"><h2>Post pubblicati</h2></div>
        {list.error ? <Notice action={<Button onClick={() => list.refetch()}>Riprova</Button>}>{message(list.error)}</Notice>
          : list.data?.length === 0 ? <p className="muted">I post pubblicati dall'app compariranno qui.</p> : (
            <ul className="posts">
              {list.data?.map((p) => (
                <li key={p.id}>
                  <div><p>{p.text || "Post con immagini"}</p>
                    <small><time dateTime={p.publishedAt} title={dateTime(p.publishedAt)}>{ago(p.publishedAt)}</time>
                      {p.createdBy && `, di ${p.createdBy}`}{p.images > 0 && `, ${p.images} ${p.images === 1 ? "immagine" : "immagini"}`}, {num(p.likes)} mi piace, {num(p.comments)} commenti</small></div>
                  <div className="actions">
                    <button type="button" className="icon" aria-label="Apri su YouTube" title="Apri su YouTube" onClick={() => openLink(`https://www.youtube.com/post/${p.id}`)}><ExternalLink size={16} /></button>
                    {admin && <button type="button" className="icon" aria-label="Elimina post" title="Elimina" onClick={() => setRemoving(p)}><Trash2 size={16} /></button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
      </section>
      {removing && (
        <Dialog title="Eliminare il post?" onClose={() => { setRemoving(null); remove.reset(); }}>
          {remove.error && <Notice>{message(remove.error)}</Notice>}
          <p>Verrà eliminato da YouTube insieme ai commenti. Non si può annullare.</p>
          <footer><Button onClick={() => setRemoving(null)}>Annulla</Button><Button kind="danger" busy={remove.isPending} onClick={() => remove.mutate(removing)}>Elimina post</Button></footer>
        </Dialog>
      )}
    </>
  );
}
