import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, RefreshCw } from "lucide-react";
import { useState } from "react";
import { AreaChart } from "../components/Chart";
import { Button, Empty, Notice, Segmented, Thumb } from "../components/ui";
import { api, type DashboardData, type Metrics } from "../lib/api";
import { ago, compact, day, message, num } from "../lib/format";

const METRICS: [keyof Metrics, string, string][] = [
  ["views", "Visualizzazioni", "visualizzazioni"], ["likes", "Mi piace", "mi piace"], ["comments", "Commenti", "commenti"],
  ["minutes", "Minuti guardati", "minuti"], ["subs", "Nuovi iscritti", "iscritti"],
];

function Delta({ now, before }: { now: number; before: number | undefined }) {
  if (before === undefined || before === 0) return <span className="delta none">Nessun confronto</span>;
  const p = Math.round(((now - before) / before) * 100);
  return (
    <span className={`delta ${p > 0 ? "up" : p < 0 ? "down" : "none"}`}>
      {p > 0 ? <ArrowUp size={13} aria-hidden /> : p < 0 ? <ArrowDown size={13} aria-hidden /> : null}
      {p > 0 ? "+" : ""}{num(p)}%
    </span>
  );
}

export function Dashboard({ admin, go }: { admin: boolean; go: (p: "upload" | "videos" | "settings") => void }) {
  const [days, setDays] = useState(28);
  const [metric, setMetric] = useState<keyof Metrics>("views");
  const [table, setTable] = useState(false);
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["dashboard", days], queryFn: () => api<DashboardData | { channel: null }>("GET", `/dashboard?days=${days}`),
    placeholderData: keepPreviousData, refetchInterval: 300_000,
  });
  const sync = useMutation({ mutationFn: () => api("POST", "/sync"), onSettled: () => client.invalidateQueries() });

  if (q.isPending) return <p className="loading" role="status">Caricamento…</p>;
  if (!q.data) return <Notice action={<Button onClick={() => q.refetch()}>Riprova</Button>}>{message(q.error)}</Notice>;
  if (!q.data.channel) {
    return (
      <Empty title="Nessun canale collegato" action={admin && <Button kind="primary" onClick={() => go("settings")}>Apri Impostazioni</Button>}>
        {admin ? "Configura le API Google e collega il canale YouTube per vedere le statistiche." : "L'amministratore deve ancora collegare il canale YouTube."}
      </Empty>
    );
  }
  const d = q.data as DashboardData;
  const [, label, unit] = METRICS.find(([k]) => k === metric)!;
  return (
    <>
      <header className="page-head">
        <div>
          <h1>{d.channel.title}</h1>
          <p className="muted">
            {d.channel.subscribers !== null && <>{num(d.channel.subscribers)} iscritti, </>}
            {num(d.channel.videoCount)} video, {num(d.channel.totalViews)} visualizzazioni, {num(d.totals.likes)} mi piace e {num(d.totals.comments)} commenti in totale
          </p>
        </div>
        <div className="sync">
          <span className="muted">{d.channel.lastSyncedAt ? `Aggiornato ${ago(d.channel.lastSyncedAt)}` : "Mai aggiornato"}</span>
          <Button onClick={() => sync.mutate()} busy={sync.isPending}>{!sync.isPending && <RefreshCw size={16} aria-hidden />}Aggiorna</Button>
        </div>
      </header>
      {d.channel.needsReconnect ? (
        <Notice tone="warning" action={admin && <Button onClick={() => go("settings")}>Ricollega</Button>}>
          Il collegamento con YouTube è scaduto: i dati sono fermi e non si può pubblicare. {!admin && "Avvisa l'amministratore."}
        </Notice>
      ) : sync.error ? <Notice>{message(sync.error)}</Notice>
        : d.channel.lastSyncError && <Notice tone="warning">{d.channel.lastSyncError}</Notice>}

      <div className="toolbar">
        <Segmented label="Periodo" value={days} onChange={setDays} options={[[7, "7 giorni"], [28, "28 giorni"], [90, "90 giorni"]]} />
      </div>
      <section className={`panel ${q.isPlaceholderData ? "stale" : ""}`} aria-label="Andamento del periodo">
        <div className="metrics">
          {METRICS.map(([k, name]) => (
            <button key={k} type="button" aria-pressed={k === metric} onClick={() => setMetric(k)}>
              <span>{name}</span><strong>{compact(d.period[k])}</strong><Delta now={d.period[k]} before={d.previous?.[k]} />
            </button>
          ))}
        </div>
        {d.series.length === 0 ? <p className="no-data">YouTube non ha ancora dati giornalieri. Arrivano con circa due giorni di ritardo.</p>
          : table ? (
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Dati giornalieri">
              <table>
                <thead><tr><th>Giorno</th>{METRICS.map(([k, name]) => <th key={k} className="n">{name}</th>)}</tr></thead>
                <tbody>{[...d.series].reverse().map((r) => <tr key={r.day}><td>{day(r.day)}</td>{METRICS.map(([k]) => <td key={k} className="n">{num(r[k])}</td>)}</tr>)}</tbody>
              </table>
            </div>
          ) : <AreaChart points={d.series.map((r) => ({ day: r.day, value: r[metric] }))} label={label} unit={unit} />}
        {d.series.length > 0 && (
          <footer>
            <span className="muted">Dati fino al {day(d.series[d.series.length - 1].day)}{d.previous && `, variazione sui ${days} giorni precedenti`}</span>
            <Button kind="ghost" onClick={() => setTable(!table)}>{table ? "Mostra grafico" : "Mostra tabella"}</Button>
          </footer>
        )}
      </section>

      <section>
        <div className="section-head"><h2>Video più visti</h2><Button kind="ghost" onClick={() => go("videos")}>Vai all'archivio</Button></div>
        {d.top.length === 0 ? <p className="muted">Ancora nessun video sul canale.</p> : (
          <ol className="top">
            {d.top.map((v) => (
              <li key={v.id}>
                <Thumb src={v.thumbnail} />
                <span className="title">{v.title}</span>
                <span className="bar" aria-hidden><i style={{ width: `${(v.views / (d.top[0].views || 1)) * 100}%` }} /></span>
                <span className="n">{num(v.views)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
