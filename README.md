# YouTube Manager

App desktop (Tauri 2, React, TypeScript) con cui un amministratore e i suoi soci pubblicano sullo stesso canale
YouTube. **YouTube Manager Admin** è per Mac, **YouTube Manager Soci** è per Windows: stesso codice, stessi dati.
I soci hanno anche un'app **Android** nativa (Kotlin, Jetpack Compose) nella cartella `android/`.

## Download

Dalla pagina [Releases](https://github.com/anvex2012/youtube-manager/releases/latest): il `.dmg` per l'amministratore (Mac)
e, per i soci, l'installer `.exe` (Windows) o il file `.apk` (Android). Questi file usano il backend dell'autore e servono solo a chi ha ricevuto un
account; per un altro canale segui *Messa in funzione* e crea i tuoi installer.

## Accesso

**Soci (Windows e Android):** email del canale e password ricevuta dall'amministratore. Ogni socio ha la sua: lo identifica e si può
revocare da sola.

**Amministratore (Mac):**
1. Si inseriscono l'email personale e l'email del canale.
2. Solo se corrispondono entrambe viene chiesta la password di YouTube Manager (mai quella di Google).

## Prova senza configurare nulla

```bash
npm install
npm run demo        # backend dimostrativo, dati finti
npm run tauri dev   # in un secondo terminale: versione Admin
VITE_EDITION=windows npm run tauri dev   # in alternativa: versione Soci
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
1. Carica il progetto in un tuo repository GitHub. I file `.env.*` sono esclusi da git e non vanno mai caricati.
2. In *Settings → Secrets and variables → Actions → Variables* crea `VITE_API_URL` con
   `https://<project-ref>.supabase.co/functions/v1/api`.
3. Avvia il workflow **Build**: produce il `.dmg` per Mac e l'installer `.exe` per Windows.

Solo per il Mac, in locale: crea `.env` da `.env.example`, poi `npm run tauri build`.

Gli installer non sono firmati con certificati a pagamento. Al primo avvio su Mac autorizza l'app in
*Impostazioni di Sistema → Privacy e sicurezza*; su Windows scegli *Ulteriori informazioni → Esegui comunque*.

### Android

Servono JDK 17 o successivo e Android SDK (`ANDROID_HOME`). L'indirizzo del backend è la stessa `VITE_API_URL`, da ambiente o da `.env`.

1. Solo la prima volta crea la chiave di firma in `android/signing/` (esclusa da git):
   ```bash
   mkdir -p android/signing
   keytool -genkeypair -keystore android/signing/release.jks -alias youtubemanager -keyalg RSA -keysize 4096 -validity 10950
   ```
   e il file `android/signing/keystore.properties` con `storeFile=release.jks`, `storePassword`, `keyAlias=youtubemanager`, `keyPassword`.
   **Conservane una copia:** senza la stessa chiave gli aggiornamenti non si installano sopra l'app esistente.
2. `cd android && ./gradlew assembleRelease`. L'APK è in `app/build/outputs/apk/release/app-release.apk`.
   Per ogni aggiornamento aumenta `versionCode` in `app/build.gradle.kts`.
3. Apri l'APK sul telefono (Android 8 o successivo) e consenti l'installazione da quella fonte.

Per la prova con dati finti: `npm run demo`, `adb reverse tcp:8787 tcp:8787`, poi `./gradlew installDebug`.

### 4. Primo accesso
1. Apri l'app sul Mac e crea l'account amministratore con il `SETUP_CODE`, indicando le due email.
2. In *Impostazioni* salva Client ID e Client Secret, poi collega il canale.
3. Aggiungi ogni socio con il suo nome e mandagli il messaggio già pronto (**Copia messaggio**).

## Post

La pubblicazione dei post usa l'API ufficiale di YouTube, che al 1° gennaio 2027 è in fase pilota: funziona solo per i
progetti approvati da Google, con apertura a tutti prevista nel corso del 2027. Fino ad allora l'app lo segnala e il
post va creato a mano su YouTube. I soci possono farlo con il proprio account Google se li inviti come *Editor* in
YouTube Studio → Impostazioni → Autorizzazioni. L'API non consente di programmare i post.

## Permessi

| | Amministratore (Mac) | Socio (Windows, Android) |
|---|---|---|
| Statistiche e archivio | sì | sì |
| Pubblicare Shorts e post, modificare i video | sì | sì |
| Eliminare video e post | sì | no |
| API Google, canale, email del canale, soci, registro | sì | no |

Il backend verifica il ruolo a ogni richiesta e la versione dell'app all'accesso. La protezione vera è il ruolo: il tipo di
computer lo dichiara l'app, quindi serve a separare le versioni, non a sostituire i permessi.

## Sicurezza

- Client Secret e refresh token Google sono cifrati con AES-256-GCM; la chiave sta nei secret della funzione, non nel database.
- L'app riceve solo l'URL temporaneo di un singolo upload, mai un token Google.
- L'app chiede accesso solo a YouTube, non a Gmail o ad altri servizi dell'account.
- Le tabelle hanno RLS attiva senza policy: con le chiavi pubbliche non sono leggibili.
- La sessione dell'app è nel Portachiavi (macOS) o in Gestione credenziali (Windows); su Android è cifrata con una chiave del Keystore.

## Sviluppo

| Comando | Cosa fa |
|---|---|
| `npm test` | test del backend (Postgres in memoria, Google simulato) |
| `cargo test --lib --manifest-path src-tauri/Cargo.toml` | test di lettura video e upload |
| `cd android && ./gradlew testDebugUnitTest` | test dell'app Android (accesso, upload, regole) |
| `npx tsc` / `npm run check:edge` | controllo dei tipi: app / funzione Supabase |

`src/` interfaccia · `android/` app Android · `src-tauri/` parte nativa · `supabase/` backend e database · `dev/` demo
