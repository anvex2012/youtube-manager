#!/bin/bash
# Copia negli appunti, una alla volta, le credenziali da incollare nell'app. Non le mostra mai a schermo.
cd "$(dirname "$0")/.." || exit 1
trap 'printf "" | pbcopy' EXIT   # alla fine, o chiudendo la finestra, gli appunti vengono svuotati

env_file=$(ls -t .env.backend.* 2>/dev/null | head -1)
json=$(ls -t "$HOME"/Downloads/client_secret*.json 2>/dev/null | head -1)
field() { /usr/bin/plutil -extract "web.$1" raw -o - "$json"; }
step() { echo; echo "$1"; read -r -p "   Fatto? Premi Invio per continuare. "; }

[ -f "$env_file" ] || { echo "Manca il file .env.backend nella cartella del progetto."; exit 1; }
[ -f "$json" ] || { echo "Manca il file client_secret….json nella cartella Download."; exit 1; }

clear
echo "YOUTUBE MANAGER: credenziali"
sed -n 's/^SETUP_CODE=//p' "$env_file" | tr -d '\n' | pbcopy
step "1. Codice di configurazione COPIATO. Nell'app incollalo (Cmd+V), completa gli altri campi e premi Crea account."
field client_id | tr -d '\n' | pbcopy
step "2. Client ID COPIATO. Nell'app apri Impostazioni, API Google, e incollalo in Client ID."
field client_secret | tr -d '\n' | pbcopy
step "3. Client Secret COPIATO. Incollalo in Client Secret e premi Salva credenziali."
echo; echo "Finito: gli appunti sono stati svuotati. Puoi chiudere questa finestra."
