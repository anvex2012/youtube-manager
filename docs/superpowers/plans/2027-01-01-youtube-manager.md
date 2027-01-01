# YouTube Manager Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (esecuzione nativa).

**Goal:** App desktop condivisa per pubblicare Shorts e seguire le statistiche di un canale.

**Architecture:** Client Tauri → funzione Supabase `api` (Hono) → Postgres / Supabase Auth / Google.
Il core del backend è indipendente dal runtime: in test gira su Node con PGlite e un Google finto.

**Tech Stack:** Tauri 2, Rust, React, TypeScript, Vite, Hono, Postgres, Vitest.

**Spec:** docs/superpowers/specs/2027-01-01-youtube-manager-design.md

## Global Constraints
- Nessun token o segreto Google in risposte, log o client (eccezione: URL di upload temporaneo).
- Ruoli verificati nel backend a ogni richiesta. RLS attiva e senza policy su ogni tabella.
- Short: larghezza <= altezza, durata <= 180 s. File MP4/MOV.
- Testi dell'interfaccia in italiano.

## Review Focus
1. Video da telefono ruotato via matrice (1920x1080 + 90°): è verticale e va accettato. (Task 3)
2. Token Google revocato: dati ancora leggibili, avviso "ricollega". (Task 2)
3. Connessione persa durante l'upload: riprende dal byte confermato. (Task 3)
4. Collaboratore revocato con sessione aperta: bloccato alla richiesta successiva. (Task 1)
5. Upload finito ma conferma al backend fallita: il video compare con la sincronizzazione. (Task 2)

### Task 1: Backend: schema, cifratura, accessi
Files: `supabase/migrations/*_init.sql`, `supabase/functions/api/{types,crypto,auth,app}.ts`, `tests/access.test.ts`
Produces: `createApp(deps: Deps): Hono`; `encrypt(text,key)`, `decrypt(text,key)`;
`Db.query<T>(sql, params): Promise<T[]>`; `AuthProvider {login,refresh,verify,createUser,setPassword}`.
- [ ] Test: round-trip e manomissione cifratura; setup possibile una sola volta; collaboratore 403 su
  `/admin/*` e DELETE video; revocato 403 con token valido; l'admin non può disattivare se stesso
- [ ] Implementazione, test verdi, commit

### Task 2: Backend: Google, upload, sync
Files: `supabase/functions/api/{google,sync,index}.ts`, `*_cron.sql`, `tests/youtube.test.ts`
Produces: `GoogleClient(fetch)`, `syncChannel(deps)`; rotte `/uploads`, `/uploads/:id/complete`,
`/videos`, `/videos/:id`, `/dashboard`, `/sync`, `/cron/sync`, `/oauth/callback`.
- [ ] Test: state monouso e scaduto; segreti assenti da ogni risposta e cifrati nel DB; Short non valido 400;
  upload completo; video di altro canale rifiutato; invalid_grant → needsReconnect; recupero via sync
- [ ] Implementazione, test verdi, commit

### Task 3: Shell Tauri
Files: `src-tauri/src/{lib,main,mp4,upload,session}.rs`, configurazioni per piattaforma
Produces: comandi `probe_video(path)`, `upload_video(path,url,onProgress)`, `cancel_upload()`,
`session_get/set/clear` (portachiavi di sistema).
- [ ] Test Rust: durata e dimensioni, rotazione 90°, file non valido, ripresa dopo interruzione, host non Google rifiutato
- [ ] Implementazione, test verdi, commit

### Task 4: Interfaccia
Files: `src/**`, `dev/server.ts`
- [ ] Accesso/primo avvio, Dashboard, Carica Short, Archivio, Impostazioni (solo admin)
- [ ] Verifica nel browser con backend demo, nei due ruoli; typecheck e build; commit

### Task 5: Distribuzione
Files: `.github/workflows/build.yml`, `README.md`
- [ ] Build macOS locale se lo spazio basta; workflow Windows + macOS; guida Supabase e Google
- [ ] Revisione finale e commit
