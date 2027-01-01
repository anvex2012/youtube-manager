# YouTube Manager

App desktop (Tauri 2, React, TypeScript) per gestire in due un canale YouTube: amministratore su macOS,
collaboratore su Windows. Le due versioni nascono dallo stesso codice e condividono i dati tramite il backend.

## Prova senza configurare nulla

```bash
npm install
npm run demo        # backend dimostrativo, dati finti
npm run tauri dev   # in un secondo terminale
```

Le credenziali di prova compaiono nel primo terminale. Non viene pubblicato nulla su YouTube.

## Messa in funzione

### 1. Backend (Supabase)
1. Crea un progetto su [supabase.com](https://supabase.com/dashboard), regione europea. Copia il *project ref*
   (20 lettere nell'indirizzo del progetto).
2. `supabase login`, poi `scripts/deploy-backend.sh <project-ref>`.
3. Conserva una copia di `.env.backend.<project-ref>`: contiene la chiave di cifratura e il codice del primo accesso.

### 2. API Google
Su [console.cloud.google.com](https://console.cloud.google.com), con l'account proprietario del canale:
1. Crea un progetto e attiva **YouTube Data API v3** e **YouTube Analytics API**.
2. Configura la schermata di consenso: tipo *Esterno*. Poi passa lo stato a **In produzione**: in *Testing* il
   collegamento scade ogni 7 giorni. Senza verifica, Google mostra un avviso al momento del collegamento: lo vedi solo tu.
3. Crea un *ID client OAuth* di tipo **Applicazione web** con URI di reindirizzamento
   `https://<project-ref>.supabase.co/functions/v1/api/oauth/callback`.

### 3. Installer
1. Carica il progetto in un repository GitHub **privato**.
2. In *Settings → Secrets and variables → Actions → Variables* crea `VITE_API_URL` con
   `https://<project-ref>.supabase.co/functions/v1/api`.
3. Avvia il workflow **Build**: produce il `.dmg` per Mac e l'installer `.exe` per Windows.

Solo per il Mac, in locale: crea `.env` da `.env.example`, poi `npm run tauri build`.

Gli installer non sono firmati con certificati a pagamento. Al primo avvio su Mac autorizza l'app in
*Impostazioni di Sistema → Privacy e sicurezza*; su Windows scegli *Ulteriori informazioni → Esegui comunque*.

### 4. Primo accesso
1. Apri l'app sul Mac e crea l'account amministratore con il `SETUP_CODE`.
2. In *Impostazioni* salva Client ID e Client Secret, poi collega il canale.
3. Aggiungi il collaboratore e comunicagli email e password generata.

## Permessi

| | Amministratore | Collaboratore |
|---|---|---|
| Statistiche e archivio | sì | sì |
| Caricare, pubblicare, modificare | sì | sì |
| Eliminare video | sì | no |
| API Google, canale, accessi, registro | sì | no |

Il ruolo dipende dall'account, non dal computer, e viene verificato dal backend a ogni richiesta.

## Sicurezza

- Client Secret e refresh token Google sono cifrati con AES-256-GCM; la chiave sta nei secret della funzione, non nel database.
- L'app riceve solo l'URL temporaneo di un singolo upload, mai un token Google.
- L'app chiede accesso solo a YouTube, non a Gmail o ad altri servizi dell'account.
- Le tabelle hanno RLS attiva senza policy: con le chiavi pubbliche non sono leggibili.
- La sessione dell'app è nel Portachiavi (macOS) o in Gestione credenziali (Windows).

## Sviluppo

| Comando | Cosa fa |
|---|---|
| `npm test` | test del backend (Postgres in memoria, Google simulato) |
| `cargo test --lib --manifest-path src-tauri/Cargo.toml` | test di lettura video e upload |
| `npx tsc` / `npm run check:edge` | controllo dei tipi: app / funzione Supabase |

`src/` interfaccia · `src-tauri/` parte nativa · `supabase/` backend e database · `dev/` demo
