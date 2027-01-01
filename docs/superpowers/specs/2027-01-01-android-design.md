# App Android per i soci

**Scopo:** i soci pubblicano Shorts e post dal telefono. Deciso dall'utente il 2027-01-01: solo soci, l'amministratore resta su Mac.

**Approcci:** nativa Kotlin/Compose (scelta: richiesta esplicita, upload affidabile in secondo piano); Tauri mobile o WebView
(riuso dell'interfaccia, ma non Kotlin e upload interrotto in background). Scartati questi ultimi.

**Backend:** la piattaforma `android` equivale a `windows`: solo soci, email del canale e password. Nessun nuovo permesso.

**App:** Dashboard, Carica, Post, Archivio con modifica. Nessuna eliminazione né Impostazioni. Stessi colori e testi del desktop.
- Upload resumable dal telefono a YouTube in un servizio in primo piano; il file resta aperto finché serve.
- Token di rinnovo cifrato con Android Keystore, escluso dai backup.
- APK firmato, distribuito direttamente; la chiave sta in `android/signing/`, fuori da git.

**Fuori ambito:** Play Store, notifiche push, aggiornamento automatico, funzioni di amministrazione.
