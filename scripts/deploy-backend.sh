#!/usr/bin/env bash
# Pubblica il backend su un progetto Supabase esistente. Ripetibile per gli aggiornamenti.
# Uso: scripts/deploy-backend.sh <project-ref>
set -euo pipefail
cd "$(dirname "$0")/.."

ref="${1:?Uso: scripts/deploy-backend.sh <project-ref>}"
[[ "$ref" =~ ^[a-z]{20}$ ]] || { echo "Project ref non valido: 20 lettere minuscole." >&2; exit 1; }
secrets=".env.backend.$ref"
url="https://$ref.supabase.co/functions/v1/api"

# Le chiavi si generano una sola volta: cambiare ENCRYPTION_KEY rende illeggibili i dati già cifrati.
if [[ ! -f "$secrets" ]]; then
  ( umask 077
    printf 'ENCRYPTION_KEY=%s\nSETUP_CODE=%s\nCRON_SECRET=%s\n' \
      "$(openssl rand -base64 32)" "$(openssl rand -hex 16)" "$(openssl rand -hex 32)" > "$secrets" )
fi

supabase link --project-ref "$ref"
supabase secrets set --env-file "$secrets"
supabase db push --remote
supabase functions deploy api --no-verify-jwt --use-api

# Il Vault serve alla sincronizzazione oraria (pg_cron).
cron_secret="$(sed -n 's/^CRON_SECRET=//p' "$secrets")"
sql="$(mktemp)"
trap 'rm -f "$sql"' EXIT
cat > "$sql" <<SQL
do \$\$
declare k text; v text;
begin
  foreach k in array array['api_url', 'cron_secret'] loop
    v := case k when 'api_url' then '$url' else '$cron_secret' end;
    if exists (select 1 from vault.secrets where name = k) then
      perform vault.update_secret((select id from vault.secrets where name = k), v);
    else
      perform vault.create_secret(v, k);
    end if;
  end loop;
end \$\$;
SQL
supabase db query --remote --file "$sql"

echo
echo "Backend pronto: $url"
echo "Codice per il primo accesso: riga SETUP_CODE in $secrets"
echo "Conserva una copia di $secrets in un posto sicuro. Non va condiviso né caricato su GitHub."
