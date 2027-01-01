import { useId } from "react";
import type { Video } from "../lib/api";
import { Field, Segmented } from "./ui";

export interface Meta { title: string; description: string; tags: string; mode: "public" | "unlisted" | "private" | "scheduled"; at: string }

export const emptyMeta: Meta = { title: "", description: "", tags: "", mode: "public", at: "" };

const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

export const metaFrom = (v: Video): Meta => ({
  title: v.title, description: v.description, tags: v.tags.join(", "),
  mode: v.publishAt ? "scheduled" : v.privacy, at: v.publishAt ? localInput(new Date(v.publishAt)) : "",
});

export const metaBody = (m: Meta) => ({
  title: m.title, description: m.description, tags: m.tags.split(",").map((t) => t.trim()).filter(Boolean),
  privacy: m.mode === "scheduled" ? "private" : m.mode,
  publishAt: m.mode === "scheduled" && m.at ? new Date(m.at).toISOString() : null,
});

export const metaReady = (m: Meta) => m.title.trim() !== "" && (m.mode !== "scheduled" || m.at !== "");

export function MetaForm({ value, onChange, disabled, canSchedule = true }:
  { value: Meta; onChange: (m: Meta) => void; disabled?: boolean; canSchedule?: boolean }) {
  const id = useId();
  const set = (p: Partial<Meta>) => onChange({ ...value, ...p });
  const modes: [Meta["mode"], string][] = [["public", "Pubblico"], ["unlisted", "Non in elenco"], ["private", "Privato"]];
  return (
    <>
      <Field label="Titolo" required maxLength={100} value={value.title} disabled={disabled}
        onChange={(e) => set({ title: e.target.value })} hint={`${value.title.length} di 100 caratteri`} />
      <div className="field">
        <label htmlFor={id}>Descrizione</label>
        <textarea id={id} rows={4} maxLength={5000} value={value.description} disabled={disabled} onChange={(e) => set({ description: e.target.value })} />
      </div>
      <Field label="Tag" value={value.tags} disabled={disabled} onChange={(e) => set({ tags: e.target.value })} hint="Separati da virgole" />
      <div className="field">
        <span className="label">Visibilità</span>
        <Segmented label="Visibilità" value={value.mode} disabled={disabled} onChange={(mode) => set({ mode })}
          options={canSchedule ? [...modes, ["scheduled", "Programmato"]] : modes} />
      </div>
      {value.mode === "scheduled" && (
        <Field label="Data e ora di pubblicazione" type="datetime-local" required value={value.at} disabled={disabled}
          min={localInput(new Date())} onChange={(e) => set({ at: e.target.value })} hint="Fino ad allora il video resta privato." />
      )}
    </>
  );
}
