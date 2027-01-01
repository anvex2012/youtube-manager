import { describe, expect, it } from "vitest";
import { decrypt, encrypt } from "../supabase/functions/api/crypto.ts";
import { ADMIN, PARTNER, world } from "./fakes.ts";

describe("cifratura", () => {
  const key = Buffer.alloc(32, 1).toString("base64");
  it("torna al testo originale e non lo espone", async () => {
    const c = await encrypt("segreto €", key, "a");
    expect(c).not.toContain("segreto");
    expect(await decrypt(c, key, "a")).toBe("segreto €");
    expect(await encrypt("segreto €", key, "a")).not.toBe(c);
  });
  it("rifiuta dati manomessi, chiave o contesto diversi", async () => {
    const c = await encrypt("segreto", key, "a");
    const at = c.length - 6;
    const tampered = c.slice(0, at) + (c[at] === "A" ? "B" : "A") + c.slice(at + 1);
    await expect(decrypt(tampered, key, "a")).rejects.toThrow();
    await expect(decrypt(c, key, "b")).rejects.toThrow();
    await expect(decrypt(c, Buffer.alloc(32, 2).toString("base64"), "a")).rejects.toThrow();
  });
});

describe("accessi", () => {
  it("consente il primo avvio una sola volta e solo con il codice", async () => {
    const w = await world();
    expect((await w.call("GET", "/status")).data.needsSetup).toBe(true);
    expect((await w.call("POST", "/setup", { ...ADMIN, code: "x" })).status).toBe(403);
    expect(await w.setup()).toBeTruthy();
    expect((await w.call("GET", "/status")).data.needsSetup).toBe(false);
    expect((await w.call("POST", "/setup", { ...ADMIN, email: "b@b.it", code: "codice-setup" })).status).toBe(409);
  });

  it("mostra a chiunque home e privacy, richieste da Google", async () => {
    const w = await world();
    for (const p of ["/about", "/privacy"]) {
      const r = await w.call("GET", p);
      expect(r.status).toBe(200);
      expect(r.data).toContain("YouTube Manager");
    }
  });

  it("richiede un accesso valido", async () => {
    const w = await world();
    await w.setup();
    for (const [m, p] of [["GET", "/dashboard"], ["GET", "/videos"], ["POST", "/uploads"], ["GET", "/admin/settings"], ["POST", "/sync"]]) {
      expect((await w.call(m, p)).status, p).toBe(401);
      expect((await w.call(m, p, undefined, "falso")).status, p).toBe(401);
    }
    expect((await w.call("POST", "/auth/login", { ...ADMIN, password: "no" })).status).toBe(401);
    expect((await w.call("POST", "/cron/sync", {}, undefined, { "x-cron-secret": "no" })).status).toBe(401);
  });

  it("nega al collaboratore ogni funzione di amministrazione", async () => {
    const w = await world();
    const { id, token } = await w.addPartner(await w.setup());
    for (const [m, p] of [
      ["GET", "/admin/settings"], ["PUT", "/admin/google"], ["PUT", "/admin/workspace"], ["DELETE", "/posts/abc"], ["POST", "/admin/oauth/start"], ["DELETE", "/admin/channel"],
      ["GET", "/admin/users"], ["POST", "/admin/users"], ["PATCH", `/admin/users/${id}`], ["GET", "/admin/audit"], ["DELETE", "/videos/abc"],
    ]) expect((await w.call(m, p, m === "GET" ? undefined : {}, token)).status, `${m} ${p}`).toBe(403);
    expect((await w.call("GET", "/videos", undefined, token)).status).toBe(200);
  });

  it("blocca subito il collaboratore revocato, anche con sessione aperta", async () => {
    const w = await world();
    const admin = await w.setup();
    const { id, token } = await w.addPartner(admin);
    const { refreshToken } = (await w.call("POST", "/auth/login", PARTNER)).data;
    await w.call("PATCH", `/admin/users/${id}`, { active: false }, admin);
    expect((await w.call("GET", "/videos", undefined, token)).status).toBe(403);
    expect((await w.call("POST", "/auth/login", PARTNER)).status).toBe(401);
    expect((await w.call("POST", "/auth/refresh", { refreshToken, platform: "windows" })).status).toBe(403);
    await w.call("PATCH", `/admin/users/${id}`, { active: true }, admin);
    expect((await w.call("GET", "/videos", undefined, token)).status).toBe(200);
  });

  it("impedisce all'amministratore di bloccare se stesso e ammette un solo amministratore", async () => {
    const w = await world();
    const admin = await w.setup();
    const me = (await w.call("GET", "/admin/users", undefined, admin)).data[0];
    expect((await w.call("PATCH", `/admin/users/${me.id}`, { active: false }, admin)).status).toBe(400);
    await expect(w.db.query("insert into profiles (user_id,email,name,role) values (gen_random_uuid(),'x','x','admin')")).rejects.toThrow();
  });

  it("chiede la password solo se entrambe le email corrispondono", async () => {
    const w = await world();
    await w.addPartner(await w.setup());
    const check = (b: object) => w.call("POST", "/auth/check", { ...PARTNER, ...b });
    expect((await check({})).status).toBe(200);
    expect((await check({ email: " SOCIO@example.com " })).status).toBe(200);
    expect((await check({ channelEmail: "altro@example.com" })).status).toBe(401);
    expect((await check({ email: "altro@example.com" })).status).toBe(401);
    // Il login diretto, saltando il primo passaggio, applica le stesse regole.
    expect((await w.call("POST", "/auth/login", { ...PARTNER, channelEmail: "altro@example.com" })).status).toBe(401);
    expect((await w.call("POST", "/auth/login", { ...PARTNER, channelEmail: undefined })).status).toBe(400);
  });

  it("riserva il Mac all'amministratore e Windows ai soci", async () => {
    const w = await world();
    expect((await w.call("POST", "/setup", { ...ADMIN, platform: "windows", code: "codice-setup" })).status).toBe(403);
    await w.addPartner(await w.setup());
    for (const path of ["/auth/check", "/auth/login"]) {
      expect((await w.call("POST", path, { ...ADMIN, platform: "windows" })).data.error).toBe("wrong_edition");
      expect((await w.call("POST", path, { ...PARTNER, platform: "macos" })).data.error).toBe("wrong_edition");
    }
    const { refreshToken } = (await w.call("POST", "/auth/login", PARTNER)).data;
    expect((await w.call("POST", "/auth/refresh", { refreshToken, platform: "macos" })).status).toBe(403);
    expect((await w.call("POST", "/auth/refresh", { refreshToken, platform: "windows" })).status).toBe(200);
  });

  it("accetta più soci e revoca uno senza toccare gli altri", async () => {
    const w = await world();
    const admin = await w.setup();
    const first = await w.addPartner(admin);
    const SECOND = { ...PARTNER, email: "socio2@example.com", password: "password-secondo", name: "Socio 2" };
    expect((await w.call("POST", "/admin/users", SECOND, admin)).status).toBe(201);
    await w.call("PATCH", `/admin/users/${first.id}`, { active: false }, admin);
    expect((await w.call("POST", "/auth/login", SECOND)).status).toBe(200);
  });

  it("cambia l'email del canale per tutti, senza confonderla con quelle personali", async () => {
    const w = await world();
    const admin = await w.setup();
    await w.addPartner(admin);
    for (const channelEmail of [ADMIN.email, PARTNER.email, "non-valida"]) {
      expect((await w.call("PUT", "/admin/workspace", { channelEmail }, admin)).status).toBe(400);
    }
    expect((await w.call("POST", "/admin/users", { ...PARTNER, email: ADMIN.channelEmail }, admin)).status).toBe(400);
    await w.call("PUT", "/admin/workspace", { channelEmail: "nuovo@example.com" }, admin);
    expect((await w.call("POST", "/auth/check", PARTNER)).status).toBe(401);
    expect((await w.call("POST", "/auth/check", { ...PARTNER, channelEmail: "nuovo@example.com" })).status).toBe(200);
  });

  it("frena i tentativi a raffica per singola connessione", async () => {
    const w = await world();
    await w.setup();
    const from = (ip: string, b: object) => w.call("POST", "/auth/login", b, undefined, { "x-forwarded-for": ip });
    for (let i = 0; i < 20; i++) expect((await from("1.1.1.1", { ...ADMIN, password: "no" })).status).toBe(401);
    expect((await from("1.1.1.1", ADMIN)).status).toBe(429);
    expect((await from("2.2.2.2", ADMIN)).status).toBe(200);
    w.clock.offset = 16 * 60_000;
    expect((await from("1.1.1.1", ADMIN)).status).toBe(200);
  });

  it("non restituisce mai l'email personale dell'amministratore", async () => {
    const w = await world();
    const admin = await w.setup();
    const { token } = await w.addPartner(admin);
    await w.call("POST", "/auth/login", ADMIN);
    for (const p of ["/admin/users", "/admin/settings", "/admin/audit", "/dashboard"]) await w.call("GET", p, undefined, admin);
    for (const p of ["/dashboard", "/videos", "/posts"]) await w.call("GET", p, undefined, token);
    expect(w.bodies.join()).not.toContain(ADMIN.email);
    expect(w.bodies.join()).toContain(PARTNER.email);
  });

  it("cambia la password solo conoscendo quella attuale", async () => {
    const w = await world();
    const { token } = await w.addPartner(await w.setup());
    expect((await w.call("POST", "/me/password", { currentPassword: "no", newPassword: "nuova-password" }, token)).status).toBe(400);
    expect((await w.call("POST", "/me/password", { currentPassword: PARTNER.password, newPassword: "nuova-password" }, token)).status).toBe(200);
    expect((await w.call("POST", "/auth/login", PARTNER)).status).toBe(401);
  });

  it("attiva RLS su tutte le tabelle", async () => {
    const w = await world();
    const open = await w.db.query("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity");
    expect(open).toEqual([]);
  });
});
