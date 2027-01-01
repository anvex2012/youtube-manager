import { describe, expect, it } from "vitest";
import { parseDuration } from "../supabase/functions/api/google.ts";
import { SECRETS, world } from "./fakes.ts";

const META = { title: "Il mio Short", description: "Ciao", tags: ["uno", "due"], privacy: "public", publishAt: null, madeForKids: false };
const FILE = { size: 1000, mime: "video/mp4", width: 1080, height: 1920, durationS: 42.5 };

async function connected() {
  const w = await world();
  const admin = await w.setup();
  const partner = await w.addPartner(admin);
  const res = await w.connect(admin);
  expect(res.status).toBe(200);
  return { ...w, admin, partner: partner.token };
}

it("legge le durate ISO", () => {
  expect(parseDuration("PT1M5S")).toBe(65);
  expect(parseDuration("PT1H")).toBe(3600);
  expect(parseDuration("P0D")).toBe(0);
});

describe("collegamento OAuth", () => {
  it("accetta ogni state una sola volta e solo entro la scadenza", async () => {
    const w = await world();
    const admin = await w.setup();
    const state = await w.startOauth(admin);
    expect((await w.call("GET", "/oauth/callback?code=good&state=falso")).status).toBe(400);
    expect((await w.call("GET", `/oauth/callback?code=good&state=${state}`)).status).toBe(200);
    expect((await w.call("GET", `/oauth/callback?code=good&state=${state}`)).status).toBe(400);
    const late = await w.startOauth(admin);
    w.clock.offset = 11 * 60_000;
    expect((await w.call("GET", `/oauth/callback?code=good&state=${late}`)).status).toBe(400);
  });

  it("non espone mai segreti e li salva cifrati", async () => {
    const w = await connected();
    await w.call("POST", "/sync", {}, w.partner);
    await w.call("POST", "/uploads", { ...META, ...FILE }, w.partner);
    for (const p of ["/admin/settings", "/admin/users", "/admin/audit", "/dashboard", "/videos"]) await w.call("GET", p, undefined, w.admin);
    const db = JSON.stringify([await w.db.query("select * from google_config"), await w.db.query("select * from channel"), await w.db.query("select * from audit_log")]);
    for (const s of Object.values(SECRETS)) {
      expect(w.bodies.join("\n")).not.toContain(s);
      expect(db).not.toContain(s);
    }
  });

  it("segnala il consenso revocato mantenendo leggibili i dati", async () => {
    const w = await connected();
    w.google.add({ id: "a", views: 10 });
    await w.call("POST", "/sync", {}, w.admin);
    w.google.revoked = true;
    w.clock.offset = 120_000;
    expect((await w.call("POST", "/sync", {}, w.partner)).data.error).toBe("needs_reconnect");
    const d = (await w.call("GET", "/dashboard", undefined, w.partner)).data;
    expect(d.channel.needsReconnect).toBe(true);
    expect(d.top).toHaveLength(1);
    expect((await w.call("POST", "/cron/sync", {}, undefined, { "x-cron-secret": "segreto-cron" })).data.skipped).toBe(true);
    await w.connect(w.admin);
    expect((await w.call("GET", "/dashboard", undefined, w.partner)).data.channel.needsReconnect).toBe(false);
  });
});

describe("upload", () => {
  it("lascia pubblicare subito il collaboratore e registra chi è stato", async () => {
    const w = await connected();
    const { status, data } = await w.call("POST", "/uploads", { ...META, ...FILE }, w.partner);
    expect(status).toBe(200);
    expect(w.google.lastUpload.status).toMatchObject({ privacyStatus: "public", selfDeclaredMadeForKids: false });
    w.google.add({ id: "vid1", title: META.title, duration: "P0D" });
    expect((await w.call("POST", `/uploads/${data.id}/complete`, { videoId: "vid1" }, w.partner)).status).toBe(200);
    expect((await w.call("POST", `/uploads/${data.id}/complete`, { videoId: "vid1" }, w.partner)).status).toBe(200);
    const [v] = (await w.call("GET", "/videos", undefined, w.admin)).data;
    expect(v).toMatchObject({ id: "vid1", uploadedBy: "Socio", isShort: true });
    const log = (await w.call("GET", "/admin/audit", undefined, w.admin)).data;
    expect(log[0]).toMatchObject({ action: "video.upload", userName: "Socio", target: META.title });
  });

  it("rifiuta file che non sono Short e metadati non validi", async () => {
    const w = await connected();
    for (const wrong of [
      { width: 1920, height: 1080 }, { durationS: 181 }, { mime: "video/webm" }, { size: 0 }, { title: " " }, { title: "x".repeat(101) },
      { title: "<b>" }, { privacy: "boh" }, { publishAt: "2020-01-01T00:00:00Z" }, { tags: ["x".repeat(501)] }, { tags: "no" },
    ]) expect((await w.call("POST", "/uploads", { ...META, ...FILE, ...wrong }, w.partner)).status, JSON.stringify(wrong)).toBe(400);
    for (const fine of [{ width: 1080, height: 1080 }, { durationS: 180 }]) {
      expect((await w.call("POST", "/uploads", { ...META, ...FILE, ...fine }, w.partner)).status).toBe(200);
    }
  });

  it("programma la pubblicazione come video privato", async () => {
    const w = await connected();
    const publishAt = new Date(Date.now() + 86400_000).toISOString();
    await w.call("POST", "/uploads", { ...META, ...FILE, publishAt }, w.partner);
    expect(w.google.lastUpload.status).toMatchObject({ privacyStatus: "private", publishAt });
  });

  it("rifiuta un video di un altro canale o l'upload di un altro utente", async () => {
    const w = await connected();
    const { data } = await w.call("POST", "/uploads", { ...META, ...FILE }, w.partner);
    w.google.add({ id: "altrui", channelId: "UCaltro", inPlaylist: false });
    w.google.add({ id: "vecchio", publishedAt: "2020-01-01T00:00:00Z" });
    w.google.add({ id: "mio" });
    expect((await w.call("POST", `/uploads/${data.id}/complete`, { videoId: "altrui" }, w.partner)).status).toBe(400);
    expect((await w.call("POST", `/uploads/${data.id}/complete`, { videoId: "vecchio" }, w.partner)).status).toBe(400);
    expect((await w.call("POST", `/uploads/${data.id}/complete`, { videoId: "mio" }, w.admin)).status).toBe(404);
  });
});

describe("archivio e statistiche", () => {
  it("recupera i video non confermati, rimuove gli eliminati e distingue gli Short", async () => {
    const w = await connected();
    for (let i = 0; i < 60; i++) w.google.add({ id: `v${i}`, views: i });
    w.google.add({ id: "lungo", duration: "PT20M", w: 1778, h: 1000 });
    w.google.add({ id: "corto-orizzontale", w: 1778, h: 1000 });
    await w.call("POST", "/cron/sync", {}, undefined, { "x-cron-secret": "segreto-cron" });
    let list = (await w.call("GET", "/videos", undefined, w.partner)).data;
    expect(list).toHaveLength(62);
    expect(list.filter((v: any) => !v.isShort).map((v: any) => v.id).sort()).toEqual(["corto-orizzontale", "lungo"]);
    w.google.videos = w.google.videos.filter((v) => v.id !== "v0");
    w.google.videos.find((v) => v.id === "v1")!.inPlaylist = false;
    w.clock.offset = 120_000;
    await w.call("POST", "/sync", {}, w.partner);
    list = (await w.call("GET", "/videos", undefined, w.partner)).data;
    expect(list).toHaveLength(61);
    expect((await w.call("GET", "/videos/v5/history", undefined, w.partner)).data.at(-1).views).toBe(5);
  });

  it("confronta il periodo con quello precedente", async () => {
    const w = await connected();
    for (let i = 13; i >= 0; i--) {
      const day = new Date(Date.now() - (i + 2) * 86400_000).toISOString().slice(0, 10);
      w.google.days.push([day, i < 7 ? 200 : 100, 2, 1, 50, 1]);
    }
    await w.call("POST", "/sync", {}, w.admin);
    const week = (await w.call("GET", "/dashboard?days=7", undefined, w.partner)).data;
    expect(week.period.views).toBe(1400);
    expect(week.previous.views).toBe(700);
    expect(week.series).toHaveLength(7);
    expect((await w.call("GET", "/dashboard?days=28", undefined, w.partner)).data.previous).toBe(null);
  });

  it("sincronizza anche senza l'API delle statistiche", async () => {
    const w = await connected();
    w.google.add({ id: "a", likes: 3 });
    w.google.analyticsDown = true;
    expect((await w.call("POST", "/sync", {}, w.admin)).status).toBe(200);
    const d = (await w.call("GET", "/dashboard", undefined, w.admin)).data;
    expect(d.totals.likes).toBe(3);
    expect(d.channel.lastSyncError).toContain("non disponibile");
  });

  it("modifica conservando gli altri campi; elimina solo l'amministratore", async () => {
    const w = await connected();
    w.google.add({ id: "a" });
    await w.call("POST", "/sync", {}, w.admin);
    expect((await w.call("PATCH", "/videos/a", { ...META, title: "Nuovo" }, w.partner)).status).toBe(200);
    expect(w.google.lastUpdate).toMatchObject({ snippet: { categoryId: "24" }, status: { embeddable: true, license: "youtube" } });
    expect((await w.call("GET", "/videos", undefined, w.admin)).data[0].title).toBe("Nuovo");
    expect((await w.call("DELETE", "/videos/a", undefined, w.partner)).status).toBe(403);
    expect((await w.call("DELETE", "/videos/a", undefined, w.admin)).status).toBe(200);
    expect((await w.call("GET", "/videos", undefined, w.admin)).data).toEqual([]);
  });

  it("mostra subito la modifica anche se YouTube restituisce ancora i dati vecchi", async () => {
    const w = await connected();
    w.google.add({ id: "a", title: "Vecchio" });
    await w.call("POST", "/sync", {}, w.admin);
    w.google.staleReads = true;
    await w.call("PATCH", "/videos/a", { ...META, title: "Nuovo", privacy: "private" }, w.partner);
    expect((await w.call("GET", "/videos", undefined, w.admin)).data[0]).toMatchObject({ title: "Nuovo", privacy: "private", tags: META.tags });
  });

  it("scollega il canale e revoca il consenso", async () => {
    const w = await connected();
    await w.call("DELETE", "/admin/channel", undefined, w.admin);
    expect(w.google.revoked).toBe(true);
    expect((await w.call("GET", "/dashboard", undefined, w.partner)).data.channel).toBe(null);
  });
});

describe("post", () => {
  it("il socio pubblica testo e immagini; elimina solo l'amministratore", async () => {
    const w = await connected();
    const img = await w.call("POST", "/posts/images", new Uint8Array(12), w.partner, { "content-type": "image/png" });
    expect(img.data.image).not.toContain("img-12");
    const { status, data } = await w.call("POST", "/posts", { text: " Ciao a tutti ", images: [img.data.image] }, w.partner);
    expect(status).toBe(200);
    expect(w.google.lastPost).toEqual({
      snippet: { channelId: "UCtest", textDisplay: "Ciao a tutti" }, attachments: { imageAttachments: [{ uploadToken: "img-12" }] },
    });
    await w.call("POST", "/sync", {}, w.admin);
    expect((await w.call("GET", "/posts", undefined, w.admin)).data).toMatchObject([{ text: "Ciao a tutti", images: 1, createdBy: "Socio" }]);
    expect((await w.call("DELETE", `/posts/${data.id}`, undefined, w.partner)).status).toBe(403);
    expect((await w.call("DELETE", `/posts/${data.id}`, undefined, w.admin)).status).toBe(200);
    expect((await w.call("GET", "/posts", undefined, w.admin)).data).toEqual([]);
  });

  it("rifiuta post vuoti, troppo lunghi o con immagini non valide", async () => {
    const w = await connected();
    for (const b of [{ text: " " }, { text: "x".repeat(10_001) }, { text: "a", images: ["falso"] }, { text: "a", images: Array(11).fill("x") }]) {
      expect((await w.call("POST", "/posts", b, w.partner)).status).toBe(400);
    }
    expect((await w.call("POST", "/posts/images", new Uint8Array(5), w.partner, { "content-type": "image/svg+xml" })).status).toBe(400);
    expect((await w.call("POST", "/posts/images", new Uint8Array(16 * 1024 ** 2 + 1), w.partner, { "content-type": "image/png" })).status).toBe(400);
  });

  it("spiega quando Google non ha abilitato i post, senza fermare il resto", async () => {
    const w = await connected();
    w.google.postsAllowed = false;
    w.google.add({ id: "a" });
    expect((await w.call("POST", "/posts", { text: "Ciao" }, w.partner)).data.error).toBe("posts_unavailable");
    expect((await w.call("POST", "/sync", {}, w.partner)).status).toBe(200);
    expect((await w.call("GET", "/videos", undefined, w.partner)).data).toHaveLength(1);
    expect((await w.call("GET", "/dashboard", undefined, w.partner)).data.channel.lastSyncError).toBe(null);
  });
});
