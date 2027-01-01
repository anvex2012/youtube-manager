-- Sincronizzazione ogni ora. Richiede nel Vault "api_url" e "cron_secret" (vedi README).
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('youtube-manager-sync', '7 * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'api_url') || '/cron/sync',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000)
$$);
