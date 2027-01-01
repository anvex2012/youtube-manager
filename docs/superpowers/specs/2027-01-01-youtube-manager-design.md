# YouTube Manager: design (approvato il 2027-01-01)

## Intento
App desktop Tauri 2 + React + TypeScript per gestire un solo canale YouTube in due:
amministratore (macOS) e collaboratore (Windows). Il socio lavora in autonomia senza
password Google, token o accesso alla casella email del proprietario.

## Obiettivi
- Collegamento del canale con OAuth 2.0, avviato solo dall'amministratore.
- Upload e pubblicazione di Shorts da entrambi, senza approvazione preventiva.
- Dashboard (visualizzazioni, like, commenti, andamento) e archivio video condivisi.
- Registro di chi ha fatto cosa.

## Fuori ambito
Approvazione dei video, più canali, editing video, app mobile.

## Non deve succedere
- Un token o il segreto Google arriva a un client, a un log o a una risposta API.
- Un permesso dipende solo dall'interfaccia o dal sistema operativo.

## Permessi (applicati dal backend)
| Azione | Admin | Collaboratore |
|---|---|---|
| Dashboard, archivio | sì | sì |
| Caricare, pubblicare, modificare metadati | sì | sì |
| Eliminare video | sì | no |
| API Google, collegamento canale, accessi, registro | sì | no |

La revoca di un collaboratore ha effetto dalla richiesta successiva.

## Approcci
1. **Supabase (scelto)**: login, Postgres e funzioni server in un solo servizio.
2. Server proprio: più controllo, più manutenzione.
3. Vercel + database: un servizio in più senza vantaggi qui.

## Architettura
- Una sola base di codice desktop; build macOS e Windows. Il ruolo viene dall'account.
- I client parlano solo con le funzioni server; RLS nega ogni accesso diretto alle tabelle.
- Segreto Google e refresh token: AES-256-GCM, chiave solo nei secret del backend.
- Scope Google: solo YouTube (gestione/upload, lettura analytics). Nessuno scope Gmail.
- OAuth: authorization code + PKCE + state monouso a scadenza; callback sul backend.
- Upload: il backend apre una sessione resumable e consegna solo l'URL temporaneo;
  Rust invia il file a blocchi direttamente a YouTube, con ripresa.
- Controllo Short prima dell'invio: verticale o quadrato, massimo 3 minuti.
- Sincronizzazione statistiche ogni ora, con storico giornaliero.

## Vincoli verificati (documentazione Google, 2027-01-01)
- Upload pubblici consentiti senza audit; 100 upload al giorno, 10.000 unità per il resto.
- In stato "Testing" il refresh token scade dopo 7 giorni: serve "In production".

## Consegna
- Installer macOS in locale o CI; installer Windows da GitHub Actions.
- Creazione del progetto Supabase, deploy e push su GitHub: solo dopo conferma.

## Scelte lasciate a chi costruisce
Librerie UI, struttura dei file, grafici, dettagli visivi entro "dark, moderno,
professionale, minimale".

## Aggiornamento del 2027-01-01, richiesto dall'utente
Prevale su quanto scritto sopra.
- Un solo canale, più soci. Pubblicano Shorts e post direttamente, senza approvazione.
- Accesso amministratore: email personale + email del canale; se corrispondono entrambe si chiede la password.
- Accesso soci: email del canale + password, diversa per ogni socio e generata dall'amministratore.
- macOS solo per l'amministratore, Windows solo per i soci.
- Scelta di chi costruisce: password personale per ogni socio, per poterne revocare uno solo.
- Vincolo: l'API dei post è in fase pilota (solo progetti approvati), disponibilità generale prevista nel 2027.
