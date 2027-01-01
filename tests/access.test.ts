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

  it("richiede un accesso valido", async () => {
    const w = await world();
    await w.setup();
    for (const [m, p] of [["GET", "/dashboard"], ["GET", "/videos"], ["POST", "/uploads"], ["GET", "/admin/settings"], ["POST", "/sync"]]) {
      expect((await w.call(m, p)).status, p).toBe(401);
      expect((await w.call(m, p, undefined, "falso")).status, p).toBe(401);
    }
    expect((await w.call("POST", "/auth/login", { email: ADMIN.email, password: "no" })).status).toBe(401);
    expect((await w.call("POST", "/cron/sync", {}, undefined, { "x-cron-secret": "no" })).status).toBe(401);
  });

  it("nega al collaboratore ogni funzione di amministrazione", async () => {
    const w = await world();
    const { id, token } = await w.addPartner(await w.setup());
    for (const [m, p] of [
      ["GET", "/admin/settings"], ["PUT", "/admin/google"], ["POST", "/admin/oauth/start"], ["DELETE", "/admin/channel"],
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
    expect((await w.call("POST", "/auth/login", PARTNER)).status).toBe(403);
    expect((await w.call("POST", "/auth/refresh", { refreshToken })).status).toBe(403);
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
