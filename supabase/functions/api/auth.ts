import { ApiError, type AuthProvider, type Session } from "./types.ts";

/** Supabase Auth via REST. La chiave segreta resta nella funzione. */
export function supabaseAuth(url: string, publicKey: string, secretKey: string): AuthProvider {
  const call = (path: string, init: RequestInit, key: string, bearer?: string) => {
    const headers: Record<string, string> = { apikey: key, "content-type": "application/json" };
    // Le chiavi legacy sono JWT e vanno anche nell'header Authorization; le nuove no.
    const token = bearer ?? (key.startsWith("eyJ") ? key : undefined);
    if (token) headers.authorization = `Bearer ${token}`;
    return fetch(`${url}/auth/v1${path}`, { ...init, headers });
  };

  const grant = async (type: string, body: unknown): Promise<Session | null> => {
    const res = await call(`/token?grant_type=${type}`, { method: "POST", body: JSON.stringify(body) }, publicKey);
    if (res.status === 429) throw new ApiError(429, "rate_limited", "Troppi tentativi. Riprova tra qualche minuto.");
    if (res.status >= 500) throw new ApiError(502, "auth_unavailable", "Servizio di accesso non disponibile.");
    if (!res.ok) return null;
    const s = await res.json();
    return {
      accessToken: s.access_token,
      refreshToken: s.refresh_token,
      expiresAt: Date.now() + s.expires_in * 1000,
      userId: s.user.id,
    };
  };

  const admin = async (method: string, path: string, body?: unknown) => {
    const res = await call(`/admin/users${path}`, { method, body: body ? JSON.stringify(body) : undefined }, secretKey);
    if (res.ok) return await res.json().catch(() => ({}));
    const err = await res.json().catch(() => ({}));
    if (err.error_code === "email_exists") throw new ApiError(409, "email_exists", "Esiste già un account con questa email.");
    if (err.error_code === "weak_password") throw new ApiError(400, "weak_password", "Password troppo debole.");
    throw new ApiError(502, "auth_error", "Il servizio di accesso ha rifiutato l'operazione.");
  };

  return {
    login: (email, password) => grant("password", { email, password }),
    refresh: (refreshToken) => grant("refresh_token", { refresh_token: refreshToken }),
    async verify(accessToken) {
      const res = await call("/user", { method: "GET" }, publicKey, accessToken);
      if (res.status >= 500) throw new ApiError(502, "auth_unavailable", "Servizio di accesso non disponibile.");
      return res.ok ? (await res.json()).id : null;
    },
    createUser: async (email, password) => (await admin("POST", "", { email, password, email_confirm: true })).id,
    deleteUser: async (id) => void (await admin("DELETE", `/${id}`)),
    setPassword: async (id, password) => void (await admin("PUT", `/${id}`, { password })),
  };
}
