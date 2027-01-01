import { platform, session as store } from "./native";

const BASE: string = import.meta.env.VITE_API_URL ?? (import.meta.env.DEV ? "http://localhost:8787/api" : "");

export interface User { id: string; name: string; role: "admin" | "collaborator" }
interface Session { accessToken: string; refreshToken: string; expiresAt: number; user: User }

export interface Video {
  id: string; title: string; description: string; tags: string[]; privacy: "public" | "unlisted" | "private";
  publishAt: string | null; publishedAt: string; thumbnail: string | null; durationS: number; isShort: boolean;
  views: number; likes: number; comments: number; uploadedBy: string | null;
}
export interface Metrics { views: number; likes: number; comments: number; minutes: number; subs: number }
export type Day = Metrics & { day: string };
export interface DashboardData {
  channel: {
    title: string; thumbnail: string | null; subscribers: number | null; totalViews: number; videoCount: number;
    needsReconnect: boolean; lastSyncedAt: string | null; lastSyncError: string | null;
  };
  totals: { likes: number; comments: number };
  period: Metrics; previous: Metrics | null; series: Day[]; top: Video[];
}
export interface Settings {
  google: { clientId: string; updatedAt: string } | null;
  channel: { title: string; thumbnail: string | null; needsReconnect: boolean } | null;
  redirectUri: string;
  channelEmail: string;
}
export interface Post {
  id: string; text: string; images: number; likes: number; comments: number; publishedAt: string; createdBy: string | null;
}
export interface Account extends User { active: boolean; createdAt: string }
export interface AuditEntry { id: number; userName: string; action: string; target: string | null; at: string }

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

let current: Session | null = null;
let refreshing: Promise<void> | null = null;
let onLogout: (reason: string) => void = () => {};
export const setLogoutHandler = (f: typeof onLogout) => { onLogout = f; };

async function send<T>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
  if (!BASE) throw new ApiError(0, "no_backend", "Questa versione è stata compilata senza l'indirizzo del backend (VITE_API_URL).");
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method, body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
      headers: { ...(body === undefined ? {} : { "content-type": body instanceof Blob ? body.type : "application/json" }), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    });
  } catch {
    throw new ApiError(0, "offline", "Server non raggiungibile. Controlla la connessione.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error ?? "error", data?.message ?? "Il server non risponde correttamente.");
  return data as T;
}

async function adopt(s: Session): Promise<User> {
  current = s;
  await store.set(s.refreshToken);
  return s.user;
}

async function end(reason: string) {
  current = null;
  await store.clear();
  onLogout(reason);
}

const refresh = () => (refreshing ??= (async () => {
  try {
    const refreshToken = current?.refreshToken ?? (await store.get());
    if (!refreshToken) throw new ApiError(401, "unauthorized", "");
    await adopt(await send<Session>("POST", "/auth/refresh", { refreshToken, platform }));
  } finally {
    refreshing = null;
  }
})());

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  try {
    if (!current || current.expiresAt - Date.now() < 60_000) await refresh();
    return await send<T>(method, path, body, current!.accessToken);
  } catch (e) {
    // Solo un rifiuto esplicito chiude la sessione: un'assenza di rete no.
    if (e instanceof ApiError && (e.status === 401 || e.code === "revoked")) await end(e.message);
    throw e;
  }
}

export const auth = {
  status: () => send<{ needsSetup: boolean }>("GET", "/status"),
  /** Riprende la sessione salvata; null se serve accedere. */
  async resume(): Promise<User | null> {
    if (!(await store.get())) return null;
    try {
      await refresh();
      return current!.user;
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) { await store.clear(); return null; }
      throw e;
    }
  },
  /** Amministratore: le due email corrispondono? Solo dopo si chiede la password. */
  check: (email: string, channelEmail: string) => send("POST", "/auth/check", { email, channelEmail, platform }),
  login: async (email: string, channelEmail: string, password: string) =>
    adopt(await send<Session>("POST", "/auth/login", { email, channelEmail, password, platform })),
  /** Soci: bastano l'email del canale e la password ricevuta. */
  loginPartner: async (channelEmail: string, password: string) =>
    adopt(await send<Session>("POST", "/auth/login", { channelEmail, password, platform })),
  setup: async (body: { code: string; name: string; email: string; channelEmail: string; password: string }) =>
    adopt(await send<Session>("POST", "/setup", { ...body, platform })),
  logout: () => end(""),
};
