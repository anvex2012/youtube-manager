import { ApiError } from "./types.ts";

export const SCOPES = [
  "https://www.googleapis.com/auth/youtube",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
];

export interface GoogleConfig { clientId: string; clientSecret: string }

export interface VideoMeta {
  title: string;
  description: string;
  tags: string[];
  privacy: "public" | "unlisted" | "private";
  /** Data ISO: il video resta privato e YouTube lo pubblica da solo. */
  publishAt: string | null;
  madeForKids: boolean;
}

export interface GoogleVideo {
  id: string; channelId: string; title: string; description: string; tags: string[];
  privacy: string; publishAt: string | null; publishedAt: string; thumbnail: string | null;
  durationS: number; isShort: boolean; views: number; likes: number; comments: number;
}

export interface DailyRow {
  day: string; views: number; likes: number; comments: number; minutes: number; subs: number;
}

/** Il proprietario ha revocato il consenso o il token è scaduto. */
export class ReconnectError extends ApiError {
  constructor() {
    super(409, "needs_reconnect", "Il collegamento con YouTube è scaduto. L'amministratore deve ricollegare il canale.");
  }
}

export interface GooglePost {
  id: string; channelId: string; text: string; images: number; likes: number; comments: number; publishedAt: string;
}

const POSTS = "https://youtube.googleapis.com/youtube/v3/posts";

const YT = "https://www.googleapis.com/youtube/v3";

export function parseDuration(iso: string): number {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso);
  if (!m) return 0;
  const [d, h, min, s] = m.slice(1).map((x) => Number(x ?? 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

function explain(status: number, reason: string, message: string): ApiError {
  const known: Record<string, string> = {
    quotaExceeded: "Quota giornaliera di YouTube esaurita. Riprova domani.",
    uploadLimitExceeded: "Il canale ha raggiunto il limite di upload di YouTube. Riprova più tardi.",
    accessNotConfigured: "La YouTube Data API non è attiva nel progetto Google Cloud.",
    SERVICE_DISABLED: "Una API YouTube non è attiva nel progetto Google Cloud.",
    youtubeSignupRequired: "L'account Google collegato non ha un canale YouTube.",
    videoNotFound: "Video non trovato su YouTube.",
    invalidTitle: "YouTube ha rifiutato il titolo.",
    invalidDescription: "YouTube ha rifiutato la descrizione.",
    invalidTags: "YouTube ha rifiutato i tag.",
    invalidPublishAt: "YouTube ha rifiutato la data di pubblicazione.",
  };
  if (status === 404) return new ApiError(404, "not_found", known.videoNotFound);
  return new ApiError(502, reason || "google_error", known[reason] ?? `YouTube ha risposto con un errore: ${message}`);
}

export class GoogleClient {
  constructor(private fetch: typeof globalThis.fetch) {}

  authUrl(clientId: string, redirectUri: string, state: string, challenge: string): string {
    return "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
      client_id: clientId, redirect_uri: redirectUri, response_type: "code", scope: SCOPES.join(" "),
      access_type: "offline", prompt: "consent", state, code_challenge: challenge, code_challenge_method: "S256",
    });
  }

  private async token(body: Record<string, string>) {
    const res = await this.fetch("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams(body) });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    if (data.error === "invalid_grant") throw new ReconnectError();
    if (data.error === "invalid_client") {
      throw new ApiError(502, "invalid_client", "Client ID o Client Secret di Google non validi.");
    }
    throw new ApiError(502, "google_error", "Google ha rifiutato l'autorizzazione.");
  }

  async exchange(cfg: GoogleConfig, code: string, verifier: string, redirectUri: string) {
    const t = await this.token({
      grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirectUri,
      client_id: cfg.clientId, client_secret: cfg.clientSecret,
    });
    return {
      accessToken: t.access_token as string,
      refreshToken: t.refresh_token as string | undefined,
      scopes: String(t.scope ?? "").split(" "),
    };
  }

  async accessToken(cfg: GoogleConfig, refreshToken: string): Promise<string> {
    const t = await this.token({
      grant_type: "refresh_token", refresh_token: refreshToken, client_id: cfg.clientId, client_secret: cfg.clientSecret,
    });
    return t.access_token;
  }

  async revoke(refreshToken: string): Promise<void> {
    await this.fetch("https://oauth2.googleapis.com/revoke", { method: "POST", body: new URLSearchParams({ token: refreshToken }) });
  }

  private async request(token: string, url: string, init: RequestInit = {}): Promise<Response> {
    const res = await this.fetch(url, {
      ...init, headers: { authorization: `Bearer ${token}`, ...(init.headers as Record<string, string>) },
    });
    if (res.ok) return res;
    if (res.status === 401) throw new ReconnectError();
    const e = (await res.json().catch(() => ({})))?.error ?? {};
    const reason = e.errors?.[0]?.reason ?? e.details?.find((d: { reason?: string }) => d.reason)?.reason ?? "";
    throw explain(res.status, reason, e.message ?? res.statusText);
  }

  async channel(token: string) {
    const r = await (await this.request(token, `${YT}/channels?part=snippet,statistics,contentDetails&mine=true`)).json();
    const c = r.items?.[0];
    if (!c) throw explain(400, "youtubeSignupRequired", "");
    return {
      id: c.id as string,
      title: c.snippet.title as string,
      thumbnail: (c.snippet.thumbnails?.medium?.url ?? c.snippet.thumbnails?.default?.url ?? null) as string | null,
      uploadsPlaylist: c.contentDetails.relatedPlaylists.uploads as string,
      subscribers: c.statistics.hiddenSubscriberCount ? null : Number(c.statistics.subscriberCount ?? 0),
      views: Number(c.statistics.viewCount ?? 0),
      videoCount: Number(c.statistics.videoCount ?? 0),
    };
  }

  async playlistVideoIds(token: string, playlistId: string): Promise<string[]> {
    const ids: string[] = [];
    let page = "";
    do {
      const q = new URLSearchParams({ part: "contentDetails", playlistId, maxResults: "50" });
      if (page) q.set("pageToken", page);
      let r;
      try {
        r = await (await this.request(token, `${YT}/playlistItems?${q}`)).json();
      } catch (e) {
        // Un canale senza video non ha ancora la playlist degli upload.
        if (e instanceof ApiError && e.status === 404) return ids;
        throw e;
      }
      for (const i of r.items ?? []) ids.push(i.contentDetails.videoId);
      page = r.nextPageToken ?? "";
    } while (page);
    return ids;
  }

  async videos(token: string, ids: string[]): Promise<GoogleVideo[]> {
    const out: GoogleVideo[] = [];
    for (let i = 0; i < ids.length; i += 50) {
      const q = new URLSearchParams({
        part: "snippet,status,statistics,contentDetails,player", id: ids.slice(i, i + 50).join(","),
        maxHeight: "1000", maxResults: "50",
      });
      const r = await (await this.request(token, `${YT}/videos?${q}`)).json();
      for (const v of r.items ?? []) {
        const durationS = parseDuration(v.contentDetails?.duration ?? "");
        const w = Number(v.player?.embedWidth ?? 0), h = Number(v.player?.embedHeight ?? 0);
        out.push({
          id: v.id, channelId: v.snippet.channelId, title: v.snippet.title, description: v.snippet.description ?? "",
          tags: v.snippet.tags ?? [], privacy: v.status.privacyStatus, publishAt: v.status.publishAt ?? null,
          publishedAt: v.snippet.publishedAt,
          thumbnail: v.snippet.thumbnails?.medium?.url ?? v.snippet.thumbnails?.default?.url ?? null,
          durationS, isShort: durationS > 0 && durationS <= 180 && w > 0 && w <= h,
          views: Number(v.statistics?.viewCount ?? 0), likes: Number(v.statistics?.likeCount ?? 0),
          comments: Number(v.statistics?.commentCount ?? 0),
        });
      }
    }
    return out;
  }

  /** Apre un upload ripristinabile e restituisce il solo URL temporaneo. */
  async startUpload(token: string, meta: VideoMeta, size: number, mime: string): Promise<string> {
    const res = await this.request(
      token, "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
        method: "POST",
        headers: {
          "content-type": "application/json; charset=UTF-8",
          "x-upload-content-length": String(size), "x-upload-content-type": mime,
        },
        body: JSON.stringify({
          snippet: { title: meta.title, description: meta.description, tags: meta.tags, categoryId: "22" },
          status: {
            privacyStatus: meta.publishAt ? "private" : meta.privacy,
            ...(meta.publishAt ? { publishAt: meta.publishAt } : {}),
            selfDeclaredMadeForKids: meta.madeForKids,
          },
        }),
      });
    const url = res.headers.get("location");
    if (!url) throw new ApiError(502, "google_error", "YouTube non ha aperto la sessione di upload.");
    return url;
  }

  /** videos.update cancella i campi omessi: si parte sempre dai valori attuali. */
  async updateVideo(
    token: string, id: string,
    change: Pick<VideoMeta, "title" | "description" | "tags" | "privacy" | "publishAt">,
  ): Promise<void> {
    const r = await (await this.request(token, `${YT}/videos?part=snippet,status&id=${encodeURIComponent(id)}`)).json();
    const v = r.items?.[0];
    if (!v) throw explain(404, "", "");
    const { categoryId, defaultLanguage, defaultAudioLanguage } = v.snippet;
    const { embeddable, license, publicStatsViewable, selfDeclaredMadeForKids, containsSyntheticMedia } = v.status;
    await this.request(token, `${YT}/videos?part=snippet,status`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id,
        snippet: {
          categoryId, defaultLanguage, defaultAudioLanguage,
          title: change.title, description: change.description, tags: change.tags,
        },
        status: {
          embeddable, license, publicStatsViewable, selfDeclaredMadeForKids, containsSyntheticMedia,
          privacyStatus: change.publishAt ? "private" : change.privacy,
          ...(change.publishAt ? { publishAt: change.publishAt } : {}),
        },
      }),
    });
  }

  async deleteVideo(token: string, id: string): Promise<void> {
    await this.request(token, `${YT}/videos?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  /**
   * L'API dei post è in fase pilota: Google la apre solo ai progetti approvati e non documenta
   * l'errore per gli altri, quindi un rifiuto generico viene spiegato così.
   */
  private async postRequest(token: string, url: string, init?: RequestInit): Promise<Response> {
    try {
      return await this.request(token, url, init);
    } catch (e) {
      if (!(e instanceof ApiError) || e instanceof ReconnectError) throw e;
      const known: Record<string, string> = {
        failedPrecondition: "Il canale non è abilitato ai post di YouTube.",
        rateLimitExceeded: "Troppi post in poco tempo. Riprova più tardi.",
        invalidImageUploadToken: "Le immagini sono scadute. Selezionale di nuovo.",
        invalidMetadata: "YouTube ha rifiutato il testo o le immagini del post.",
        uploadTooLarge: "Ogni immagine può pesare al massimo 16 MB.",
      };
      if (known[e.code]) throw new ApiError(502, e.code, known[e.code]);
      if (["forbidden", "operationNotSupported", "not_found", "methodNotAllowed"].includes(e.code)) {
        throw new ApiError(409, "posts_unavailable", "Google non ha ancora abilitato questo progetto alla pubblicazione dei post.");
      }
      throw e;
    }
  }

  async uploadPostImage(token: string, channelId: string, image: ArrayBuffer, mime: string): Promise<string> {
    const res = await this.postRequest(
      token, `https://youtube.googleapis.com/upload/youtube/v3/posts/image?${new URLSearchParams({ channelId })}`,
      { method: "POST", headers: { "content-type": mime }, body: image });
    return (await res.json()).imageUploadToken;
  }

  private post(p: any): GooglePost {
    return {
      id: p.id, channelId: p.snippet.channelId, text: p.snippet.textDisplay ?? "",
      images: p.attachments?.imageAttachments?.length ?? 0, likes: Number(p.statistics?.likeCount ?? 0),
      comments: Number(p.statistics?.commentCount ?? 0), publishedAt: p.snippet.publishTime ?? new Date().toISOString(),
    };
  }

  async createPost(token: string, channelId: string, text: string, images: string[]): Promise<GooglePost> {
    const res = await this.postRequest(token, `${POSTS}?part=${images.length ? "snippet,attachments" : "snippet"}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        snippet: { channelId, ...(text ? { textDisplay: text } : {}) },
        ...(images.length ? { attachments: { imageAttachments: images.map((uploadToken) => ({ uploadToken })) } } : {}),
      }),
    });
    return { ...this.post(await res.json()), images: images.length };
  }

  async posts(token: string, channelId: string): Promise<GooglePost[]> {
    const out: GooglePost[] = [];
    let page = "";
    do {
      const q = new URLSearchParams({ part: "id,snippet,statistics,attachments,status", channelId, maxResults: "50" });
      if (page) q.set("pageToken", page);
      const r = await (await this.postRequest(token, `${POSTS}?${q}`)).json();
      for (const p of r.items ?? []) if (p.status?.publishingStatus !== "scheduled") out.push(this.post(p));
      page = r.nextPageToken ?? "";
    } while (page && out.length < 500);
    return out;
  }

  async deletePost(token: string, id: string): Promise<void> {
    await this.postRequest(token, `${POSTS}?${new URLSearchParams({ id })}`, { method: "DELETE" });
  }

  async daily(token: string, from: string, to: string): Promise<DailyRow[]> {
    const q = new URLSearchParams({
      ids: "channel==MINE", startDate: from, endDate: to, dimensions: "day", sort: "day",
      metrics: "views,likes,comments,estimatedMinutesWatched,subscribersGained",
    });
    const r = await (await this.request(token, `https://youtubeanalytics.googleapis.com/v2/reports?${q}`)).json();
    return (r.rows ?? []).map((x: [string, number, number, number, number, number]) => (
      { day: x[0], views: x[1], likes: x[2], comments: x[3], minutes: x[4], subs: x[5] }));
  }
}
