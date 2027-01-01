import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { compact, day, num } from "../lib/format";

const H = 260, PAD = { top: 16, right: 16, bottom: 28, left: 48 };

function niceTicks(max: number): number[] {
  const raw = Math.max(max, 4) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw && Number.isInteger(s)) ?? 10 * mag);
  return Array.from({ length: Math.ceil(Math.max(max, 1) / step) + 1 }, (_, i) => i * step);
}

/** Una sola serie: il titolo dice cosa mostra, quindi niente legenda. */
export function AreaChart({ points, label, unit }: { points: { day: string; value: number }[]; label: string; unit: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);

  const ticks = niceTicks(Math.max(...points.map((p) => p.value)));
  const top = ticks[ticks.length - 1];
  const w = Math.max(0, width - PAD.left - PAD.right), h = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (points.length > 1 ? (i / (points.length - 1)) * w : w / 2);
  const y = (v: number) => PAD.top + h - (v / top) * h;
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
  const last = points.length - 1;
  const every = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(w / 90))));
  const shown = at === null ? null : points[Math.min(at, last)];
  const index = at === null ? last : Math.min(at, last);

  const key = (e: KeyboardEvent) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (move) { e.preventDefault(); setAt(Math.min(last, Math.max(0, index + move))); }
    if (e.key === "Escape") setAt(null);
  };

  return (
    <div className="chart" ref={box}>
      {width > 0 && (
        <svg width={width} height={H} role="img" tabIndex={0} onKeyDown={key} onBlur={() => setAt(null)}
          aria-label={`${label}, ultimi ${points.length} giorni. Usa le frecce per scorrere i giorni.`}
          onPointerLeave={() => setAt(null)}
          onPointerMove={(e) => {
            const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
            setAt(Math.min(last, Math.max(0, Math.round(((px - PAD.left) / (w || 1)) * last))));
          }}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className="grid" />
              <text x={PAD.left - 10} y={y(t) + 4} textAnchor="end">{top < 10_000 ? num(t) : t === 0 ? "0" : compact(t)}</text>
            </g>
          ))}
          {points.map((p, i) => (last - i) % every === 0 && x(i) > PAD.left + 14 && (
            <text key={p.day} x={x(i)} y={H - 6} textAnchor={i === last ? "end" : "middle"}>{day(p.day)}</text>
          ))}
          {points.length > 1 && <path d={`${line}L${x(last)},${y(0)}L${x(0)},${y(0)}Z`} className="area" />}
          <path d={line} className="line" />
          {shown && <line x1={x(index)} x2={x(index)} y1={PAD.top} y2={PAD.top + h} className="cross" />}
          <circle cx={x(index)} cy={y(points[index].value)} r={5} className="dot" />
        </svg>
      )}
      {shown && (
        <div className="tooltip" aria-live="polite" style={{ left: Math.min(Math.max(x(index), 80), width - 80) }}>
          <strong>{num(shown.value)} {unit}</strong><span>{day(shown.day)}</span>
        </div>
      )}
    </div>
  );
}
