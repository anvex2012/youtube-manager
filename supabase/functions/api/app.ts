import { Hono } from "hono";
import { cors } from "hono/cors";
import { decrypt, encrypt, fingerprint, randomToken, safeEqual, sha256 } from "./crypto.ts";
import { GoogleClient, SCOPES, type VideoMeta } from "./google.ts";
import { HOME, PRIVACY } from "./pages.ts";
import { loadConfig, savePosts, saveVideos, syncChannel, withChannel } from "./sync.ts";
import { ApiError, type Deps, type Profile, type Session } from "./types.ts";

type Env = { Variables: { user: Profile } };
type Body = Record<string, unknown>;

const ORIGINS = ["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost", "http://localhost:1420"];
const PARTNER_PLATFORMS = ["windows", "android"];
const MAX_SIZE = 256 * 1024 ** 3;
const MAX_IMAGE = 16 * 1024 ** 2;
const IMAGES = ["image/jpeg", "image/png", "image/gif", "image/webp"];

const bad = (message: string) => new ApiError(400, "invalid", message);

function text(body: Body, key: string, label: string, max: number, min = 1): string {
  const v = body[key];
  if (typeof v !== "string") throw bad(`${label}: valore mancante.`);
  const t = v.trim();
  if (t.length < min) throw bad(min > 1 ? `${label}: servono almeno ${min} caratteri.` : `${label}: campo obbligatorio.`);
  if (t.length > max) throw bad(`${label}: massimo ${max} caratteri.`);
  return t;
}

function email(body: Body, key = "email"): string {
  const label = key === "email" ? "Email" : "Email del canale";
  const e = text(body, key, label, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw bad(`${label} non valida.`);
  return e;
}

function password(body: Body, key = "password"): string {
  const p = body[key];
  if (typeof p !== "string" || p.length < 10) throw bad("La password deve avere almeno 10 caratteri.");
  if (new TextEncoder().encode(p).length > 72) throw bad("La password è troppo lunga.");
  return p;
}

function metadata(body: Body, now: Date): VideoMeta {
  const title = text(body, "title", "Titolo", 100);
  const description = typeof body.description === "string" ? body.description.trim() : "";
  if (/[<>]/.test(title + description)) throw bad("Titolo e descrizione non possono contenere i caratteri < e >.");
  if (new TextEncoder().encode(description).length > 5000) throw bad("Descrizione troppo lunga (massimo 5000 byte).");
  if (!Array.isArray(body.tags) || body.tags.some((t) => typeof t !== "string")) throw bad("Tag non validi.");
  const tags = [...new Set((body.tags as string[]).map((t) => t.trim()).filter(Boolean))];
  // YouTube conta anche le virgole, più le virgolette per i tag con spazi.
  if (tags.reduce((n, t) => n + t.length + 1 + (t.includes(" ") ? 2 : 0), -1) > 500) {
    throw bad("I tag superano i 500 caratteri complessivi.");
  }
  if (!["public", "unlisted", "private"].includes(body.privacy as string)) throw bad("Visibilità non valida.");
  let publishAt: string | null = null;
  if (body.publishAt) {
    const d = new Date(body.publishAt as string);
    if (isNaN(d.getTime())) throw bad("Data di pubblicazione non valida.");
    if (d <= now) throw bad("La data di pubblicazione deve essere nel futuro.");
    publishAt = d.toISOString();
  }
  return { title, description, tags, privacy: body.privacy as VideoMeta["privacy"], publishAt, madeForKids: body.madeForKids === true };
}

const publicSession = (s: Session, p: Profile) => ({
  accessToken: s.accessToken, refreshToken: s.refreshToken, expiresAt: s.expiresAt,
  user: { id: p.user_id, name: p.name, role: p.role },
});

const VIDEO_COLUMNS = `v.video_id as id, v.title, v.description, v.tags, v.privacy, v.publish_at as "publishAt",
  v.published_at as "publishedAt", v.thumbnail, v.duration_s as "durationS", v.is_short as "isShort",
  v.views::float8 as views, v.likes::float8 as likes, v.comments::float8 as comments, p.name as "uploadedBy"`;

export function createApp(deps: Deps) {
  const { db, auth } = deps;
  const now = () => deps.now?.() ?? new Date();
  const redirectUri = `${deps.publicUrl}/oauth/callback`;
  const app = new Hono<Env>().basePath("/api");

  const audit = (user: Profile | null, action: string, target: string | null = null) =>
    db.query("insert into audit_log (user_id, user_name, action, target) values ($1, $2, $3, $4)",
      [user?.user_id ?? null, user?.name ?? "Sistema", action, target]);

  const profileOf = async (id: string) =>
    (await db.query<Profile>("select user_id, email, name, role, active from profiles where user_id = $1", [id]))[0];

  const json = async (c: { req: { json(): Promise<unknown> } }): Promise<Body> => {
    const b = await c.req.json().catch(() => null);
    if (!b || typeof b !== "object" || Array.isArray(b)) throw bad("Richiesta non valida.");
    return b as Body;
  };

  app.use("*", cors({ origin: ORIGINS, allowHeaders: ["authorization", "content-type"], allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE"], maxAge: 3600 }));
  app.use("*", async (c, next) => {
    await next();
    c.header("cache-control", "no-store");
  });

  app.onError((e, c) => {
    if (e instanceof ApiError) return c.json({ error: e.code, message: e.message }, e.status);
    console.error("Errore interno:", e instanceof Error ? e.message : "sconosciuto");
    return c.json({ error: "internal", message: "Errore interno del server." }, 500);
  });
  app.notFound((c) => c.json({ error: "not_found", message: "Risorsa non trovata." }, 404));

  // ---- Rotte pubbliche ----

  app.get("/about", (c) => c.text(HOME));
  app.get("/privacy", (c) => c.text(PRIVACY));

  app.get("/status", async (c) => {
    const [r] = await db.query<{ n: number }>("select count(*)::int as n from profiles where role = 'admin'");
    return c.json({ needsSetup: r.n === 0 });
  });

  /** Frena i tentativi a raffica: 20 errori in 15 minuti dalla stessa connessione. */
  const guarded = async <T>(c: { req: { header(n: string): string | undefined } }, fn: () => Promise<T>): Promise<T> => {
    const source = await sha256(c.req.header("x-forwarded-for")?.split(",")[0].trim() ?? "sconosciuta");
    const since = new Date(now().getTime() - 900_000).toISOString();
    await db.query("delete from login_failures where at < $1::text::timestamptz", [since]);
    const [r] = await db.query<{ n: number }>("select count(*)::int as n from login_failures where source = $1", [source]);
    if (r.n >= 20) throw new ApiError(429, "rate_limited", "Troppi tentativi. Riprova tra 15 minuti.");
    try {
      return await fn();
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.code === "bad_code")) {
        await db.query("insert into login_failures (source, at) values ($1, $2::text::timestamptz)", [source, now().toISOString()]);
      }
      throw e;
    }
  };

  /** Versione macOS solo per l'amministratore, versioni Windows e Android solo per i soci. */
  const checkEdition = (profile: Profile, platform: unknown) => {
    if (!(profile.role === "admin" ? ["macos"] : PARTNER_PLATFORMS).includes(String(platform))) {
      throw new ApiError(403, "wrong_edition", profile.role === "admin"
        ? "L'amministratore accede solo dalla versione per Mac." : "I soci accedono solo dalle versioni per Windows e Android.");
    }
  };

  const loginKey = (password: string) => fingerprint(password, deps.encryptionKey, "login");

  /** Soci: email del canale e password. La password è diversa per ognuno e dice anche chi è. */
  const loginPartner = async (b: Body) => {
    const secret = String(b.password ?? "").trim();
    const [p] = await db.query<Profile>(`
      select p.user_id, p.email, p.name, p.role, p.active from profiles p join workspace w on w.channel_email = $2
      where p.login_key = $1 and p.role = 'collaborator' and p.active`, [await loginKey(secret), email(b, "channelEmail")]);
    const session = p ? await auth.login(p.email, secret) : null;
    return await openSession(session, b.platform, "Email del canale o password errata.");
  };

  /** Amministratore, primo passaggio: email personale ed email del canale devono corrispondere entrambe. */
  const identify = async (b: Body): Promise<Profile> => {
    const [p] = await db.query<Profile>(`
      select p.user_id, p.email, p.name, p.role, p.active from profiles p join workspace w on w.channel_email = $2
      where p.email = $1 and p.role = 'admin' and p.active`, [email(b), email(b, "channelEmail")]);
    if (!p) throw new ApiError(401, "no_match", "Le due email non corrispondono a nessun accesso.");
    checkEdition(p, b.platform);
    return p;
  };

  const channelEmail = (b: Body, personal: string): string => {
    const e = email(b, "channelEmail");
    if (e === personal) throw bad("L'email personale e quella del canale devono essere diverse.");
    return e;
  };

  app.post("/setup", (c) => guarded(c, async () => {
    const b = await json(c);
    const [r] = await db.query<{ n: number }>("select count(*)::int as n from profiles where role = 'admin'");
    if (r.n > 0) throw new ApiError(409, "already_setup", "L'amministratore esiste già.");
    if (!deps.setupCode || !(await safeEqual(String(b.code ?? ""), deps.setupCode))) {
      throw new ApiError(403, "bad_code", "Codice di configurazione errato.");
    }
    const user = { email: email(b), name: text(b, "name", "Nome", 60), password: password(b) };
    const channel = channelEmail(b, user.email);
    if (b.platform !== "macos") throw new ApiError(403, "wrong_edition", "La configurazione si fa dalla versione per Mac.");
    const id = await auth.createUser(user.email, user.password);
    try {
      // L'indice univoco sul ruolo impedisce un secondo amministratore anche con richieste simultanee.
      await db.query("insert into profiles (user_id, email, name, role) values ($1, $2, $3, 'admin')", [id, user.email, user.name]);
      await db.query("insert into workspace (channel_email) values ($1) on conflict (id) do update set channel_email = excluded.channel_email", [channel]);
    } catch (e) {
      await auth.deleteUser(id);
      throw e;
    }
    const session = await auth.login(user.email, user.password);
    if (!session) throw new ApiError(502, "auth_error", "Account creato. Accedi con le tue credenziali.");
    const profile = await profileOf(id);
    await audit(profile, "setup");
    return c.json(publicSession(session, profile));
  }));

  const openSession = async (session: Session | null, platform: unknown, message: string) => {
    if (!session) throw new ApiError(401, "unauthorized", message);
    const profile = await profileOf(session.userId);
    if (!profile?.active) throw new ApiError(403, "revoked", "Accesso non autorizzato. Contatta l'amministratore.");
    checkEdition(profile, platform);
    return publicSession(session, profile);
  };

  app.post("/auth/check", (c) => guarded(c, async () => {
    await identify(await json(c));
    return c.json({ ok: true });
  }));

  app.post("/auth/login", (c) => guarded(c, async () => {
    const b = await json(c);
    if (PARTNER_PLATFORMS.includes(String(b.platform))) return c.json(await loginPartner(b));
    // Le email si ricontrollano qui: il primo passaggio da solo non autorizza nulla.
    const p = await identify(b);
    return c.json(await openSession(await auth.login(p.email, String(b.password ?? "")), b.platform, "Password errata."));
  }));

  app.post("/auth/refresh", async (c) => {
    const b = await json(c);
    return c.json(await openSession(await auth.refresh(String(b.refreshToken ?? "")), b.platform, "Sessione scaduta. Accedi di nuovo."));
  });

  app.post("/cron/sync", async (c) => {
    if (!deps.cronSecret || !(await safeEqual(c.req.header("x-cron-secret") ?? "", deps.cronSecret))) {
      throw new ApiError(401, "unauthorized", "Non autorizzato.");
    }
    const [ch] = await db.query<{ needs_reconnect: boolean }>("select needs_reconnect from channel");
    if (!ch || ch.needs_reconnect) return c.json({ skipped: true });
    await syncChannel(deps);
    return c.json({ ok: true });
  });

  // Supabase serve l'HTML delle funzioni come testo: la pagina finale è volutamente testo semplice.
  app.get("/oauth/callback", async (c) => {
    const done = (message: string, status: 200 | 400 = 200) =>
      c.text(`YouTube Manager\n\n${message}\nPuoi chiudere questa scheda e tornare all'app.`, status);
    const state = c.req.query("state");
    if (!state) return done("Richiesta non valida.", 400);
    const [s] = await db.query<{ verifier_enc: string; user_id: string }>(
      `delete from oauth_states where state_hash = $1 and expires_at > $2::text::timestamptz returning verifier_enc, user_id`,
      [await sha256(state), now().toISOString()]);
    if (!s) return done("Collegamento scaduto o già usato. Riprova dall'app.", 400);
    const admin = await profileOf(s.user_id);
    if (!admin?.active || admin.role !== "admin") return done("Operazione non autorizzata.", 400);
    const code = c.req.query("code");
    if (!code) return done("Autorizzazione annullata. Il canale non è stato collegato.", 400);
    try {
      const google = new GoogleClient(deps.fetch);
      const t = await google.exchange(
        await loadConfig(deps), code, await decrypt(s.verifier_enc, deps.encryptionKey, "oauth_verifier"), redirectUri);
      if (!SCOPES.every((x) => t.scopes.includes(x))) {
        return done("Permessi incompleti: ripeti il collegamento e seleziona tutte le autorizzazioni richieste.", 400);
      }
      if (!t.refreshToken) return done("Google non ha fornito un accesso duraturo. Riprova dall'app.", 400);
      const info = await google.channel(t.accessToken);
      await db.query(`
        insert into channel (channel_id, title, thumbnail, uploads_playlist, refresh_token_enc, subscribers, total_views, video_count)
        values ($1, $2, $3, $4, $5, $6, $7, $8)
        on conflict (id) do update set channel_id = excluded.channel_id, title = excluded.title, thumbnail = excluded.thumbnail,
          uploads_playlist = excluded.uploads_playlist, refresh_token_enc = excluded.refresh_token_enc,
          subscribers = excluded.subscribers, total_views = excluded.total_views, video_count = excluded.video_count,
          needs_reconnect = false, last_sync_error = null, last_synced_at = null`,
        [info.id, info.title, info.thumbnail, info.uploadsPlaylist,
          await encrypt(t.refreshToken, deps.encryptionKey, "refresh_token"), info.subscribers, info.views, info.videoCount]);
      await audit(admin, "channel.connect", info.title);
      return done(`Canale "${info.title}" collegato.`);
    } catch (e) {
      if (e instanceof ApiError) return done(e.code === "needs_reconnect" ? "Google ha rifiutato il codice. Riprova dall'app." : e.message, 400);
      throw e;
    }
  });

  // ---- Da qui in poi serve un account attivo ----

  app.use("*", async (c, next) => {
    const token = /^Bearer (.+)$/.exec(c.req.header("authorization") ?? "")?.[1];
    const id = token ? await auth.verify(token) : null;
    if (!id) throw new ApiError(401, "unauthorized", "Sessione scaduta. Accedi di nuovo.");
    const profile = await profileOf(id);
    if (!profile?.active) throw new ApiError(403, "revoked", "Accesso non autorizzato. Contatta l'amministratore.");
    c.set("user", profile);
    await next();
  });

  const adminOnly = (user: Profile) => {
    if (user.role !== "admin") throw new ApiError(403, "forbidden", "Operazione riservata all'amministratore.");
  };
  app.use("/admin/*", async (c, next) => {
    adminOnly(c.get("user"));
    await next();
  });

  app.post("/me/password", async (c) => {
    const b = await json(c);
    const user = c.get("user");
    // La password di un socio lo identifica: la genera solo l'amministratore, così resta unica.
    adminOnly(user);
    const next = password(b, "newPassword");
    if (!(await auth.login(user.email, String(b.currentPassword ?? "")))) throw bad("La password attuale non è corretta.");
    await auth.setPassword(user.user_id, next);
    await audit(user, "password.change");
    return c.json({ ok: true });
  });

  app.get("/dashboard", async (c) => {
    const days = Number(c.req.query("days") ?? 28);
    if (![7, 28, 90].includes(days)) throw bad("Periodo non valido.");
    const [channel] = await db.query<Body & { id: string }>(`
      select channel_id as id, title, thumbnail, subscribers::float8 as subscribers, total_views::float8 as "totalViews",
        video_count as "videoCount", needs_reconnect as "needsReconnect", last_synced_at as "lastSyncedAt",
        last_sync_error as "lastSyncError" from channel`);
    if (!channel) return c.json({ channel: null });
    // Il periodo termina all'ultimo giorno fornito da YouTube (circa 2 giorni di ritardo).
    const rows = await db.query<{ day: string; current: boolean; views: number; likes: number; comments: number; minutes: number; subs: number }>(`
      with last as (select max(day) as d from channel_daily where channel_id = $1)
      select day::text as day, day > last.d - $2::int as current, views::float8 as views, likes::float8 as likes,
        comments::float8 as comments, minutes_watched::float8 as minutes, subscribers_gained::float8 as subs
      from channel_daily, last where channel_id = $1 and day > last.d - 2 * $2::int order by day`, [channel.id, days]);
    const sum = (list: typeof rows) => list.reduce(
      (a, r) => ({ views: a.views + r.views, likes: a.likes + r.likes, comments: a.comments + r.comments, minutes: a.minutes + r.minutes, subs: a.subs + r.subs }),
      { views: 0, likes: 0, comments: 0, minutes: 0, subs: 0 });
    const current = rows.filter((r) => r.current), previous = rows.filter((r) => !r.current);
    const [totals] = await db.query(`
      select coalesce(sum(likes), 0)::float8 as likes, coalesce(sum(comments), 0)::float8 as comments
      from videos where channel_id = $1 and deleted_at is null`, [channel.id]);
    const top = await db.query(`
      select ${VIDEO_COLUMNS} from videos v left join profiles p on p.user_id = v.uploaded_by
      where v.channel_id = $1 and v.deleted_at is null order by v.views desc limit 5`, [channel.id]);
    return c.json({
      channel, totals, top,
      period: sum(current),
      // Confronto solo con un periodo precedente completo, altrimenti la variazione inganna.
      previous: previous.length === days ? sum(previous) : null,
      series: current.map(({ current: _, ...r }) => r),
    });
  });

  app.get("/videos", async (c) => c.json(await db.query(`
    select ${VIDEO_COLUMNS} from videos v join channel ch on ch.channel_id = v.channel_id
    left join profiles p on p.user_id = v.uploaded_by where v.deleted_at is null order by v.published_at desc`)));

  app.get("/videos/:id/history", async (c) => c.json(await db.query(`
    select day::text as day, views::float8 as views, likes::float8 as likes, comments::float8 as comments
    from video_daily where video_id = $1 order by day desc limit 90`, [c.req.param("id")]).then((r) => r.reverse())));

  const ownVideo = async (id: string) => {
    const [v] = await db.query<{ title: string }>(`
      select v.title from videos v join channel ch on ch.channel_id = v.channel_id
      where v.video_id = $1 and v.deleted_at is null`, [id]);
    if (!v) throw new ApiError(404, "not_found", "Video non trovato.");
    return v;
  };

  app.patch("/videos/:id", async (c) => {
    const id = c.req.param("id");
    await ownVideo(id);
    const meta = metadata(await json(c), now());
    await withChannel(deps, async (google, token) => {
      await google.updateVideo(token, id, meta);
      // Subito dopo la modifica YouTube può restituire ancora i valori vecchi: valgono quelli appena salvati.
      const saved = {
        title: meta.title, description: meta.description, tags: meta.tags,
        privacy: meta.publishAt ? "private" : meta.privacy, publishAt: meta.publishAt,
      };
      const videos = (await google.videos(token, [id])).map((v) => ({ ...v, ...saved }));
      await saveVideos(db, videos, now().toISOString().slice(0, 10));
    });
    await audit(c.get("user"), "video.update", meta.title);
    return c.json({ ok: true });
  });

  app.delete("/videos/:id", async (c) => {
    adminOnly(c.get("user"));
    const id = c.req.param("id");
    const video = await ownVideo(id);
    await withChannel(deps, async (google, token) => {
      await google.deleteVideo(token, id).catch((e) => {
        // Già eliminato da YouTube Studio: basta allineare l'archivio.
        if (!(e instanceof ApiError && e.status === 404)) throw e;
      });
    });
    await db.query("update videos set deleted_at = now() where video_id = $1", [id]);
    await audit(c.get("user"), "video.delete", video.title);
    return c.json({ ok: true });
  });

  app.post("/uploads", async (c) => {
    const b = await json(c);
    const meta = metadata(b, now());
    const [size, width, height, duration] = ["size", "width", "height", "durationS"].map((k) => Number(b[k]));
    if (!Number.isInteger(size) || size <= 0 || size > MAX_SIZE) throw bad("Dimensione del file non valida.");
    if (b.mime !== "video/mp4" && b.mime !== "video/quicktime") throw bad("Formato non supportato: usa MP4 o MOV.");
    if (!(width > 0 && height > 0) || width > height) throw bad("Uno Short deve essere verticale o quadrato.");
    if (!(duration > 0) || duration > 180) throw bad("Uno Short può durare al massimo 3 minuti.");
    const user = c.get("user");
    const uploadUrl = await withChannel(deps, (google, token) => google.startUpload(token, meta, size, b.mime as string));
    const [u] = await db.query<{ id: string }>(
      "insert into uploads (user_id, title) values ($1, $2) returning id", [user.user_id, meta.title]);
    return c.json({ id: u.id, uploadUrl });
  });

  app.post("/uploads/:id/complete", async (c) => {
    const id = c.req.param("id");
    const videoId = text(await json(c), "videoId", "Video", 20);
    const user = c.get("user");
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new ApiError(404, "not_found", "Upload non trovato.");
    const [u] = await db.query<{ title: string; video_id: string | null; created_at: Date }>(
      "select title, video_id, created_at from uploads where id = $1 and user_id = $2", [id, user.user_id]);
    if (!u) throw new ApiError(404, "not_found", "Upload non trovato.");
    if (u.video_id) {
      if (u.video_id === videoId) return c.json({ ok: true });
      throw new ApiError(409, "already_completed", "Upload già completato.");
    }
    await withChannel(deps, async (google, token, channel) => {
      const [v] = await google.videos(token, [videoId]);
      if (!v) throw new ApiError(409, "processing", "YouTube sta ancora registrando il video.");
      if (v.channelId !== channel.channel_id || new Date(v.publishedAt).getTime() < new Date(u.created_at).getTime() - 300_000) {
        throw bad("Il video non corrisponde a questo upload.");
      }
      const claimed = await db.query(`
        update uploads set video_id = $2, completed_at = now()
        where id = $1 and not exists (select 1 from uploads where video_id = $2) returning id`, [id, videoId]);
      if (!claimed.length) throw new ApiError(409, "already_completed", "Video già registrato.");
      await saveVideos(db, [{ ...v, isShort: true }], now().toISOString().slice(0, 10));
    });
    await audit(user, "video.upload", u.title);
    return c.json({ ok: true });
  });

  app.post("/sync", async (c) => {
    const [ch] = await db.query<{ last_synced_at: Date | null }>("select last_synced_at from channel");
    if (ch?.last_synced_at && now().getTime() - new Date(ch.last_synced_at).getTime() < 60_000) return c.json({ ok: true });
    await syncChannel(deps);
    return c.json({ ok: true });
  });

  // ---- Post ----

  app.get("/posts", async (c) => c.json(await db.query(`
    select o.post_id as id, o.body as text, o.images, o.likes::float8 as likes, o.comments::float8 as comments,
      o.published_at as "publishedAt", p.name as "createdBy"
    from posts o join channel ch on ch.channel_id = o.channel_id left join profiles p on p.user_id = o.created_by
    order by o.published_at desc limit 200`)));

  app.post("/posts/images", async (c) => {
    const mime = c.req.header("content-type") ?? "";
    if (!IMAGES.includes(mime)) throw bad("Immagine non supportata: usa JPEG, PNG, GIF o WebP.");
    if (Number(c.req.header("content-length") ?? 0) > MAX_IMAGE) throw bad("Ogni immagine può pesare al massimo 16 MB.");
    const image = await c.req.arrayBuffer();
    if (!image.byteLength || image.byteLength > MAX_IMAGE) throw bad("Ogni immagine può pesare al massimo 16 MB.");
    const token = await withChannel(deps, (google, t, channel) => google.uploadPostImage(t, channel.channel_id, image, mime));
    return c.json({ image: await encrypt(token, deps.encryptionKey, "post_image") });
  });

  app.post("/posts", async (c) => {
    const b = await json(c);
    const body = typeof b.text === "string" ? b.text.trim() : "";
    const images = b.images ?? [];
    if (!Array.isArray(images) || images.length > 10) throw bad("Un post può avere al massimo 10 immagini.");
    if (!body && !images.length) throw bad("Scrivi un testo o aggiungi un'immagine.");
    if (body.length > 10_000) throw bad("Il testo può avere al massimo 10.000 caratteri.");
    const tokens = await Promise.all(images.map((i) => decrypt(String(i), deps.encryptionKey, "post_image")))
      .catch(() => { throw bad("Immagini non valide. Selezionale di nuovo."); });
    const user = c.get("user");
    const post = await withChannel(deps, (google, t, channel) => google.createPost(t, channel.channel_id, body, tokens));
    await savePosts(db, [post], user.user_id);
    await audit(user, "post.create", body.slice(0, 80) || "post con immagini");
    return c.json({ id: post.id });
  });

  app.delete("/posts/:id", async (c) => {
    adminOnly(c.get("user"));
    const id = c.req.param("id");
    const [p] = await db.query<{ body: string }>("select body from posts where post_id = $1", [id]);
    if (!p) throw new ApiError(404, "not_found", "Post non trovato.");
    await withChannel(deps, (google, t) => google.deletePost(t, id));
    await db.query("delete from posts where post_id = $1", [id]);
    await audit(c.get("user"), "post.delete", p.body.slice(0, 80) || "post con immagini");
    return c.json({ ok: true });
  });

  // ---- Solo amministratore ----

  app.get("/admin/settings", async (c) => {
    const [g] = await db.query<{ client_id: string; updated_at: Date }>("select client_id, updated_at from google_config");
    const [ch] = await db.query(`select title, thumbnail, needs_reconnect as "needsReconnect" from channel`);
    return c.json({
      google: g ? { clientId: g.client_id, updatedAt: g.updated_at } : null,
      channel: ch ?? null, redirectUri,
      channelEmail: (await db.query<{ channel_email: string }>("select channel_email from workspace"))[0]?.channel_email ?? "",
    });
  });

  app.put("/admin/workspace", async (c) => {
    const e = channelEmail(await json(c), c.get("user").email);
    await db.query("update workspace set channel_email = $1", [e]);
    await audit(c.get("user"), "workspace.email", e);
    return c.json({ ok: true });
  });

  app.put("/admin/google", async (c) => {
    const b = await json(c);
    const clientId = text(b, "clientId", "Client ID", 200);
    if (!clientId.endsWith(".apps.googleusercontent.com")) throw bad("Il Client ID deve terminare con .apps.googleusercontent.com.");
    const secret = text(b, "clientSecret", "Client Secret", 200);
    await db.query(`
      insert into google_config (client_id, client_secret_enc) values ($1, $2)
      on conflict (id) do update set client_id = excluded.client_id, client_secret_enc = excluded.client_secret_enc, updated_at = now()`,
      [clientId, await encrypt(secret, deps.encryptionKey, "client_secret")]);
    await audit(c.get("user"), "google.configure");
    return c.json({ ok: true });
  });

  app.post("/admin/oauth/start", async (c) => {
    const cfg = await loadConfig(deps);
    const state = randomToken(), verifier = randomToken();
    await db.query("delete from oauth_states where expires_at < $1::text::timestamptz", [now().toISOString()]);
    await db.query(
      "insert into oauth_states (state_hash, verifier_enc, user_id, expires_at) values ($1, $2, $3, $4::text::timestamptz)",
      [await sha256(state), await encrypt(verifier, deps.encryptionKey, "oauth_verifier"), c.get("user").user_id,
        new Date(now().getTime() + 600_000).toISOString()]);
    return c.json({ url: new GoogleClient(deps.fetch).authUrl(cfg.clientId, redirectUri, state, await sha256(verifier)) });
  });

  app.delete("/admin/channel", async (c) => {
    const [ch] = await db.query<{ title: string; refresh_token_enc: string }>("delete from channel returning title, refresh_token_enc");
    if (ch) {
      // Il token locale è già eliminato: se Google non risponde, lo scollegamento resta valido.
      await new GoogleClient(deps.fetch).revoke(await decrypt(ch.refresh_token_enc, deps.encryptionKey, "refresh_token")).catch(() => {});
      await audit(c.get("user"), "channel.disconnect", ch.title);
    }
    return c.json({ ok: true });
  });

  app.get("/admin/users", async (c) => c.json(await db.query(
    `select user_id as id, name, role, active, created_at as "createdAt" from profiles order by role, created_at`)));

  const uniqueKey = async (password: string) => {
    const key = await loginKey(password);
    if ((await db.query("select 1 from profiles where login_key = $1", [key])).length) throw bad("Password già in uso: generane un'altra.");
    return key;
  };

  app.post("/admin/users", async (c) => {
    const b = await json(c);
    // Il servizio di accesso richiede un'email per ogni account: per i soci è interna e non riceve posta.
    const user = { email: `socio-${crypto.randomUUID()}@soci.invalid`, name: text(b, "name", "Nome", 60), password: password(b) };
    const key = await uniqueKey(user.password);
    const id = await auth.createUser(user.email, user.password);
    try {
      await db.query("insert into profiles (user_id, email, name, role, login_key) values ($1, $2, $3, 'collaborator', $4)", [id, user.email, user.name, key]);
    } catch (e) {
      await auth.deleteUser(id);
      throw e;
    }
    await audit(c.get("user"), "user.create", user.name);
    return c.json({ id }, 201);
  });

  app.patch("/admin/users/:id", async (c) => {
    const b = await json(c);
    const id = c.req.param("id");
    const target = /^[0-9a-f-]{36}$/.test(id) ? await profileOf(id) : undefined;
    if (!target) throw new ApiError(404, "not_found", "Account non trovato.");
    if (target.role === "admin") throw bad("L'account amministratore non può essere modificato da qui.");
    if (b.password !== undefined) {
      const next = password(b);
      const key = await uniqueKey(next);
      await auth.setPassword(id, next);
      await db.query("update profiles set login_key = $2 where user_id = $1", [id, key]);
      await audit(c.get("user"), "user.password", target.name);
    }
    if (typeof b.active === "boolean" && b.active !== target.active) {
      await db.query("update profiles set active = $2 where user_id = $1", [id, b.active]);
      await audit(c.get("user"), b.active ? "user.enable" : "user.disable", target.name);
    }
    return c.json({ ok: true });
  });

  app.get("/admin/audit", async (c) => c.json(await db.query(
    `select id::float8 as id, user_name as "userName", action, target, at from audit_log order by id desc limit 100`)));

  return app;
}
