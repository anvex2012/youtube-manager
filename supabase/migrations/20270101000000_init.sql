-- Tutte le tabelle sono accessibili solo dalla funzione "api" (connessione diretta).
-- RLS attiva senza policy: con le chiavi pubbliche non si legge e non si scrive nulla.

create table profiles (
  user_id uuid primary key,
  email text not null,
  name text not null,
  role text not null check (role in ('admin', 'collaborator')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index profiles_single_admin on profiles (role) where role = 'admin';

-- Email dell'account su cui si pubblica: è la seconda email richiesta a tutti all'accesso.
create table workspace (
  id int primary key default 1 check (id = 1),
  channel_email text not null
);

create table login_failures (
  source text not null,
  at timestamptz not null default now()
);
create index login_failures_source on login_failures (source, at);

create table google_config (
  id int primary key default 1 check (id = 1),
  client_id text not null,
  client_secret_enc text not null,
  updated_at timestamptz not null default now()
);

create table channel (
  id int primary key default 1 check (id = 1),
  channel_id text not null,
  title text not null,
  thumbnail text,
  uploads_playlist text not null,
  refresh_token_enc text not null,
  subscribers bigint,
  total_views bigint not null default 0,
  video_count int not null default 0,
  needs_reconnect boolean not null default false,
  last_synced_at timestamptz,
  last_sync_error text
);

create table oauth_states (
  state_hash text primary key,
  verifier_enc text not null,
  user_id uuid not null references profiles on delete cascade,
  expires_at timestamptz not null
);

create table uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles,
  title text not null,
  video_id text unique,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table videos (
  video_id text primary key,
  channel_id text not null,
  title text not null,
  description text not null default '',
  tags jsonb not null default '[]',
  privacy text not null,
  publish_at timestamptz,
  published_at timestamptz not null,
  thumbnail text,
  duration_s int not null default 0,
  is_short boolean not null default false,
  views bigint not null default 0,
  likes bigint not null default 0,
  comments bigint not null default 0,
  uploaded_by uuid references profiles,
  deleted_at timestamptz,
  synced_at timestamptz not null default now()
);
create index videos_channel on videos (channel_id, published_at desc);

create table posts (
  post_id text primary key,
  channel_id text not null,
  body text not null default '',
  images int not null default 0,
  likes bigint not null default 0,
  comments bigint not null default 0,
  published_at timestamptz not null,
  created_by uuid references profiles
);
create index posts_channel on posts (channel_id, published_at desc);

create table video_daily (
  video_id text not null references videos on delete cascade,
  day date not null,
  views bigint not null,
  likes bigint not null,
  comments bigint not null,
  primary key (video_id, day)
);

create table channel_daily (
  channel_id text not null,
  day date not null,
  views bigint not null,
  likes bigint not null,
  comments bigint not null,
  minutes_watched bigint not null,
  subscribers_gained bigint not null,
  primary key (channel_id, day)
);

create table audit_log (
  id bigint generated always as identity primary key,
  user_id uuid,
  user_name text not null,
  action text not null,
  target text,
  at timestamptz not null default now()
);
create index audit_log_at on audit_log (at desc);

do $$
declare t text;
begin
  foreach t in array array['profiles','workspace','login_failures','posts','google_config','channel','oauth_states','uploads',
                           'videos','video_daily','channel_daily','audit_log'] loop
    execute format('alter table %I enable row level security', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on %I from anon, authenticated', t);
    end if;
  end loop;
end $$;
