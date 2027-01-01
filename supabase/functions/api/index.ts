import postgres from "postgres";
import { createApp } from "./app.ts";
import { supabaseAuth } from "./auth.ts";

const env = (name: string): string => {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`Variabile mancante: ${name}`);
  return v;
};
// Le chiavi nuove sono un dizionario JSON; quelle legacy restano come ripiego.
const key = (dictionary: string, legacy: string): string => {
  const d = Deno.env.get(dictionary);
  return (d && JSON.parse(d).default) || env(legacy);
};

const url = env("SUPABASE_URL");
const sql = postgres(env("SUPABASE_DB_URL"), { prepare: false, max: 3 });

const app = createApp({
  db: { query: async <T>(text: string, params: unknown[] = []) => [...await sql.unsafe(text, params as never[])] as T[] },
  auth: supabaseAuth(
    url, key("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY"), key("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY")),
  fetch: (input, init) => fetch(input, init),
  encryptionKey: env("ENCRYPTION_KEY"),
  setupCode: env("SETUP_CODE"),
  cronSecret: env("CRON_SECRET"),
  publicUrl: `${url}/functions/v1/api`,
});

Deno.serve(app.fetch);
