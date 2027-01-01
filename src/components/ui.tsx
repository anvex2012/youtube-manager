import { AlertTriangle, LoaderCircle, X } from "lucide-react";
import { type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, useEffect, useId, useRef } from "react";

export function Button({ kind = "secondary", busy, children, disabled, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "primary" | "secondary" | "ghost" | "danger"; busy?: boolean }) {
  return (
    <button type="button" {...rest} className={`btn ${kind} ${rest.className ?? ""}`} disabled={disabled || busy} aria-busy={busy}>
      {busy && <LoaderCircle size={16} className="spin" aria-hidden />}{children}
    </button>
  );
}

export function Field({ label, hint, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} {...rest} aria-describedby={hint ? id + "h" : undefined} />
      {hint && <p id={id + "h"} className="hint">{hint}</p>}
    </div>
  );
}

export function Segmented<T extends string | number>({ label, value, options, onChange, disabled }:
  { label: string; value: T; options: [T, string][]; onChange: (v: T) => void; disabled?: boolean }) {
  const name = useId();
  return (
    <fieldset className="segmented" disabled={disabled}>
      <legend className="sr">{label}</legend>
      {options.map(([v, text]) => (
        <label key={v}>
          <input type="radio" name={name} checked={v === value} onChange={() => onChange(v)} /><span>{text}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function Notice({ tone = "error", children, action }: { tone?: "error" | "warning"; children: ReactNode; action?: ReactNode }) {
  return (
    <div className={`notice ${tone}`} role="alert">
      <AlertTriangle size={18} aria-hidden /><div>{children}</div>{action}
    </div>
  );
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    (d.querySelector<HTMLElement>("input:not([type=radio]), textarea") ?? d).focus();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} tabIndex={-1} className={wide ? "wide" : ""} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <header><h2 id={id}>{title}</h2><button type="button" className="icon" onClick={onClose} aria-label="Chiudi"><X size={18} /></button></header>
      {children}
    </dialog>
  );
}

export function Empty({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <div className="empty"><h2>{title}</h2><p>{children}</p>{action}</div>;
}

export function Thumb({ src }: { src: string | null }) {
  return <span className="thumb">{src && <img src={src} alt="" loading="lazy" />}</span>;
}
