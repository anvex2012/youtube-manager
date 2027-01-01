import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { createApp } from "../supabase/functions/api/app.ts";
import { SCOPES } from "../supabase/functions/api/google.ts";
import { ApiError, type AuthProvider, type Db, type Deps, type Session } from "../supabase/functions/api/types.ts";

export async function memoryDb(): Promise<Db> {
  const pg = new PGlite();
  for (const f of ["20270101000000_init", "20270101000200_partner_login"]) {
    await pg.exec(readFileSync(new URL(`../supabase/migrations/${f}.sql`, import.meta.url), "utf8"));
  }
  return { query: async <T>(sql: string, params: unknown[] = []) => (await pg.query<T>(sql, params)).rows };
}

export function memoryAuth(): AuthProvider {
  const users = new Map<string, { id: string; password: string }>();
  const tokens = new Map<string, string>();
  const open = (userId: string): Session => {
    const s = { accessToken: randomUUID(), refreshToken: randomUUID(), expiresAt: Date.now() + 3600_000, userId };
    tokens.set(s.accessToken, userId).set(s.refreshToken, userId);
    return s;
  };
  return {
    login: async (email, password) => {
      const u = users.get(email);
      return u && u.password === password ? open(u.id) : null;
    },
    refresh: async (t) => (tokens.has(t) ? open(tokens.get(t)!) : null),
    verify: async (t) => tokens.get(t) ?? null,
    createUser: async (email, password) => {
      if (users.has(email)) throw new ApiError(409, "email_exists", "Esiste già un account con questa email.");
      const id = randomUUID();
      users.set(email, { id, password });
      return id;
    },
    deleteUser: async (id) => { for (const [k, u] of users) if (u.id === id) users.delete(k); },
    setPassword: async (id, password) => { for (const u of users.values()) if (u.id === id) u.password = password; },
  };
}

export const SECRETS = { client: "GOCSPX-super-segreto", refresh: "1//refresh-segreto", access: "ya29.access-segreto" };

export interface FakeVideo {
  id: string; channelId: string; title: string; description: string; tags: string[]; privacy: string;
  publishAt?: string; publishedAt: string; duration: string; w: number; h: number;
  views: number; likes: number; comments: number; thumb?: string; inPlaylist: boolean;
}

/** Google simulato: stesse URL e stesse forme delle risposte reali usate dall'app. */
export class FakeGoogle {
  revoked = false;
  analyticsDown = false;
  postsAllowed = true;
  /** YouTube conferma la modifica ma continua per un po' a restituire i valori vecchi. */
  staleReads = false;
  posts: any[] = [];
  lastPost: any = null;
  channelId = "UCtest";
  title = "Canale di prova";
  videos: FakeVideo[] = [];
  days: [string, number, number, number, number, number][] = [];
  lastUpload: any = null;
  lastUpdate: any = null;
  uploadBase = "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=";

  add(v: Partial<FakeVideo> & { id: string }) {
    this.videos.unshift({
      channelId: this.channelId, title: v.id, description: "", tags: [], privacy: "public", publishedAt: new Date().toISOString(),
      duration: "PT30S", w: 562, h: 1000, views: 0, likes: 0, comments: 0, inPlaylist: true, ...v,
    });
  }

  fetch = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    const ok = (b: unknown, headers = {}) => Response.json(b, { headers });
    const fail = (status: number, reason: string) =>
      Response.json({ error: { message: reason, errors: [{ reason }] } }, { status });
    const method = init.method ?? "GET";

    if (url.pathname === "/token") {
      const p = init.body as URLSearchParams;
      if (p.get("client_secret") !== SECRETS.client) return Response.json({ error: "invalid_client" }, { status: 401 });
      if (p.get("grant_type") === "authorization_code") {
        if (p.get("code") !== "good" || !p.get("code_verifier")) return Response.json({ error: "invalid_grant" }, { status: 400 });
        this.revoked = false;
        return ok({ access_token: SECRETS.access, refresh_token: SECRETS.refresh, scope: SCOPES.join(" ") });
      }
      if (this.revoked || p.get("refresh_token") !== SECRETS.refresh) return Response.json({ error: "invalid_grant" }, { status: 400 });
      return ok({ access_token: SECRETS.access });
    }
    if (url.pathname === "/revoke") { this.revoked = true; return ok({}); }
    if ((init.headers as any)?.authorization !== `Bearer ${SECRETS.access}`) return fail(401, "authError");

    if (url.pathname.endsWith("/channels")) {
      return ok({ items: [{
        id: this.channelId, snippet: { title: this.title, thumbnails: {} },
        contentDetails: { relatedPlaylists: { uploads: "UUtest" } },
        statistics: { subscriberCount: "18420", viewCount: String(this.videos.reduce((n, v) => n + v.views, 0)), videoCount: String(this.videos.length) },
      }] });
    }
    if (url.pathname.endsWith("/playlistItems")) {
      const all = this.videos.filter((v) => v.inPlaylist);
      const start = Number(url.searchParams.get("pageToken") ?? 0);
      return ok({
        items: all.slice(start, start + 50).map((v) => ({ contentDetails: { videoId: v.id } })),
        nextPageToken: start + 50 < all.length ? String(start + 50) : undefined,
      });
    }
    if (url.pathname.includes("/posts")) {
      if (!this.postsAllowed) return fail(403, "forbidden");
      if (url.pathname.endsWith("/posts/image")) return ok({ imageUploadToken: "img-" + (init.body as ArrayBuffer).byteLength });
      if (method === "GET") return ok({ items: this.posts });
      if (method === "DELETE") { this.posts = this.posts.filter((p) => p.id !== url.searchParams.get("id")); return ok({}); }
      const b = this.lastPost = JSON.parse(init.body as string);
      const post = {
        id: "post" + Date.now() + this.posts.length, snippet: { ...b.snippet, publishTime: new Date().toISOString() },
        attachments: { imageAttachments: (b.attachments?.imageAttachments ?? []).map(() => ({ imagePreview: {} })) },
        statistics: { likeCount: "0", commentCount: "0" }, status: { publishingStatus: "published" },
      };
      this.posts.unshift(post);
      return ok(post);
    }
    if (url.pathname.startsWith("/upload/")) {
      this.lastUpload = JSON.parse(init.body as string);
      return ok({}, { location: this.uploadBase + "xyz" });
    }
    if (url.pathname.endsWith("/reports")) return this.analyticsDown ? fail(403, "accessNotConfigured") : ok({ rows: this.days });
    if (url.pathname.endsWith("/videos")) {
      if (method === "PUT") {
        const b = this.lastUpdate = JSON.parse(init.body as string);
        if (!this.staleReads) Object.assign(this.videos.find((v) => v.id === b.id)!, {
          title: b.snippet.title, description: b.snippet.description, tags: b.snippet.tags,
          privacy: b.status.privacyStatus, publishAt: b.status.publishAt,
        });
        return ok({});
      }
      const ids = url.searchParams.get("id")!.split(",");
      if (method === "DELETE") {
        if (!this.videos.some((v) => v.id === ids[0])) return fail(404, "videoNotFound");
        this.videos = this.videos.filter((v) => v.id !== ids[0]);
        return new Response(null, { status: 204 });
      }
      return ok({ items: this.videos.filter((v) => ids.includes(v.id)).map((v) => ({
        id: v.id,
        snippet: { channelId: v.channelId, title: v.title, description: v.description, tags: v.tags, publishedAt: v.publishedAt,
          categoryId: "24", thumbnails: v.thumb ? { medium: { url: v.thumb } } : {} },
        status: { privacyStatus: v.privacy, publishAt: v.publishAt, embeddable: true, license: "youtube", selfDeclaredMadeForKids: false },
        contentDetails: { duration: v.duration },
        statistics: { viewCount: String(v.views), likeCount: String(v.likes), commentCount: String(v.comments) },
        player: { embedWidth: String(v.w), embedHeight: String(v.h) },
      })) });
    }
    throw new Error("URL non simulato: " + input);
  }) as unknown as typeof fetch;
}

export const CHANNEL = "canale@example.com";
export const ADMIN = { email: "admin@example.com", channelEmail: CHANNEL, platform: "macos", password: "password-admin", name: "Admin" };
export const PARTNER = { channelEmail: CHANNEL, platform: "windows", password: "password-socio", name: "Socio" };

export async function world(over: Partial<Deps> = {}) {
  const google = new FakeGoogle();
  const db = await memoryDb();
  const clock = { offset: 0 };
  const deps: Deps = {
    db, auth: memoryAuth(), fetch: google.fetch, encryptionKey: Buffer.alloc(32, 7).toString("base64"),
    setupCode: "codice-setup", cronSecret: "segreto-cron", publicUrl: "https://x.supabase.co/functions/v1/api",
    now: () => new Date(Date.now() + clock.offset), ...over,
  };
  const app = createApp(deps);
  const bodies: string[] = [];
  const call = async (method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) => {
    const res = await app.request("/api" + path, {
      method, body: body === undefined ? undefined : body instanceof Uint8Array ? body as BodyInit : JSON.stringify(body),
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    });
    const text = await res.text();
    bodies.push(text + JSON.stringify([...res.headers]));
    let data: any = text;
    try { data = JSON.parse(text); } catch { /* risposta testuale */ }
    return { status: res.status, data };
  };
  const setup = async () => (await call("POST", "/setup", { ...ADMIN, code: "codice-setup" })).data.accessToken as string;
  const addPartner = async (admin: string) => {
    const { data } = await call("POST", "/admin/users", PARTNER, admin);
    return { id: data.id as string, token: (await call("POST", "/auth/login", PARTNER)).data.accessToken as string };
  };
  const startOauth = async (admin: string) => {
    await call("PUT", "/admin/google", { clientId: "123.apps.googleusercontent.com", clientSecret: SECRETS.client }, admin);
    return new URL((await call("POST", "/admin/oauth/start", {}, admin)).data.url).searchParams.get("state")!;
  };
  const connect = async (admin: string) => call("GET", `/oauth/callback?code=good&state=${await startOauth(admin)}`);
  return { app, deps, db, google, clock, call, bodies, setup, addPartner, startOauth, connect };
}
