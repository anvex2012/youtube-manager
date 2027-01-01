export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

export interface Session {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  userId: string;
}

export interface AuthProvider {
  login(email: string, password: string): Promise<Session | null>;
  refresh(refreshToken: string): Promise<Session | null>;
  /** Restituisce l'id utente, oppure null se il token non è valido. */
  verify(accessToken: string): Promise<string | null>;
  createUser(email: string, password: string): Promise<string>;
  deleteUser(userId: string): Promise<void>;
  setPassword(userId: string, password: string): Promise<void>;
}

export interface Deps {
  db: Db;
  auth: AuthProvider;
  fetch: typeof fetch;
  /** 32 byte in base64: cifra segreto Google e refresh token. */
  encryptionKey: string;
  setupCode: string;
  cronSecret: string;
  /** URL pubblico della funzione, senza slash finale. */
  publicUrl: string;
  now?: () => Date;
}

export type Role = "admin" | "collaborator";

export interface Profile {
  user_id: string;
  email: string;
  name: string;
  role: Role;
  active: boolean;
}

export class ApiError extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 429 | 502, public code: string, message: string) {
    super(message);
  }
}
