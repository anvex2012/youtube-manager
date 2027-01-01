import { decrypt } from "./crypto.ts";
import { GoogleClient, type GoogleConfig, type GoogleVideo, ReconnectError } from "./google.ts";
import { ApiError, type Db, type Deps } from "./types.ts";

export interface ChannelRow {
  channel_id: string; title: string; uploads_playlist: string; refresh_token_enc: string; needs_reconnect: boolean;
}

export async function loadConfig(deps: Deps): Promise<GoogleConfig> {
  const [c] = await deps.db.query<{ client_id: string; client_secret_enc: string }>("select * from google_config");
  if (!c) throw new ApiError(409, "not_configured", "L'amministratore deve prima configurare le API Google.");
  return { clientId: c.client_id, clientSecret: await decrypt(c.client_secret_enc, deps.encryptionKey, "client_secret") };
}

/** Esegue `fn` con un access token valido; se il consenso è stato revocato lo segnala a tutti i client. */
export async function withChannel<T>(
  deps: Deps, fn: (google: GoogleClient, token: string, channel: ChannelRow) => Promise<T>,
): Promise<T> {
  const [channel] = await deps.db.query<ChannelRow>("select * from channel");
  if (!channel) throw new ApiError(409, "not_connected", "Nessun canale YouTube collegato.");
  const google = new GoogleClient(deps.fetch);
  const cfg = await loadConfig(deps);
  try {
    const token = await google.accessToken(cfg, await decrypt(channel.refresh_token_enc, deps.encryptionKey, "refresh_token"));
    return await fn(google, token, channel);
  } catch (e) {
    if (e instanceof ReconnectError) {
      await deps.db.query(
        "update channel set needs_reconnect = true where refresh_token_enc = $1", [channel.refresh_token_enc]);
    }
    throw e;
  }
}

export async function saveVideos(db: Db, videos: GoogleVideo[], day: string): Promise<void> {
  if (!videos.length) return;
  const json = JSON.stringify(videos);
  await db.query(`
    insert into videos (video_id, channel_id, title, description, tags, privacy, publish_at, published_at,
                        thumbnail, duration_s, is_short, views, likes, comments, uploaded_by)
    select v.id, v."channelId", v.title, v.description, v.tags, v.privacy, v."publishAt", v."publishedAt",
           v.thumbnail, v."durationS", v."isShort", v.views, v.likes, v.comments, u.user_id
    from jsonb_to_recordset($1::text::jsonb) as v(
      id text, "channelId" text, title text, description text, tags jsonb, privacy text, "publishAt" timestamptz,
      "publishedAt" timestamptz, thumbnail text, "durationS" int, "isShort" boolean, views bigint, likes bigint, comments bigint)
    left join uploads u on u.video_id = v.id
    on conflict (video_id) do update set
      channel_id = excluded.channel_id, title = excluded.title, description = excluded.description, tags = excluded.tags,
      privacy = excluded.privacy, publish_at = excluded.publish_at, published_at = excluded.published_at,
      thumbnail = excluded.thumbnail,
      -- Durante l'elaborazione YouTube non fornisce ancora durata e formato.
      duration_s = case when excluded.duration_s > 0 then excluded.duration_s else videos.duration_s end,
      is_short = excluded.is_short or (videos.is_short and videos.uploaded_by is not null),
      views = excluded.views, likes = excluded.likes, comments = excluded.comments,
      uploaded_by = coalesce(videos.uploaded_by, excluded.uploaded_by), deleted_at = null, synced_at = now()`, [json]);
  await db.query(`
    insert into video_daily (video_id, day, views, likes, comments)
    select v.id, $2::text::date, v.views, v.likes, v.comments
    from jsonb_to_recordset($1::text::jsonb) as v(id text, views bigint, likes bigint, comments bigint)
    on conflict (video_id, day) do update set
      views = excluded.views, likes = excluded.likes, comments = excluded.comments`, [json, day]);
}

export async function syncChannel(deps: Deps): Promise<void> {
  const now = deps.now?.() ?? new Date();
  const today = now.toISOString().slice(0, 10);
  try {
    await withChannel(deps, async (google, token, row) => {
      const info = await google.channel(token);
      if (info.id !== row.channel_id) throw new ReconnectError();

      const listed = await google.playlistVideoIds(token, info.uploadsPlaylist);
      const known = await deps.db.query<{ video_id: string }>(
        "select video_id from videos where channel_id = $1 and deleted_at is null", [info.id]);
      // I video appena caricati possono mancare dalla playlist: si controllano anche quelli già noti.
      const videos = await google.videos(token, [...new Set([...listed, ...known.map((k) => k.video_id)])]);
      await saveVideos(deps.db, videos, today);
      await deps.db.query(`
        update videos set deleted_at = now() where channel_id = $1 and deleted_at is null
        and video_id not in (select jsonb_array_elements_text($2::text::jsonb))`,
        [info.id, JSON.stringify(videos.map((v) => v.id))]);

      let warning: string | null = null;
      try {
        const from = new Date(now.getTime() - 185 * 86400_000).toISOString().slice(0, 10);
        await deps.db.query(`
          insert into channel_daily (channel_id, day, views, likes, comments, minutes_watched, subscribers_gained)
          select $1, d.day, d.views, d.likes, d.comments, d.minutes, d.subs
          from jsonb_to_recordset($2::text::jsonb) as d(
            day date, views bigint, likes bigint, comments bigint, minutes bigint, subs bigint)
          on conflict (channel_id, day) do update set
            views = excluded.views, likes = excluded.likes, comments = excluded.comments,
            minutes_watched = excluded.minutes_watched, subscribers_gained = excluded.subscribers_gained`,
          [info.id, JSON.stringify(await google.daily(token, from, today))]);
      } catch (e) {
        // Le statistiche per giorno sono accessorie: senza, archivio e totali restano validi.
        if (!(e instanceof ApiError) || e instanceof ReconnectError) throw e;
        warning = `Andamento giornaliero non disponibile. ${e.message}`;
      }

      await deps.db.query(`
        update channel set title = $1, thumbnail = $2, uploads_playlist = $3, subscribers = $4, total_views = $5,
          video_count = $6, needs_reconnect = false, last_synced_at = $7::text::timestamptz, last_sync_error = $8`,
        [info.title, info.thumbnail, info.uploadsPlaylist, info.subscribers, info.views, info.videoCount,
          now.toISOString(), warning]);
    });
  } catch (e) {
    const message = e instanceof ApiError ? e.message : "Errore interno durante la sincronizzazione.";
    await deps.db.query("update channel set last_sync_error = $1", [message]);
    throw e;
  }
}
