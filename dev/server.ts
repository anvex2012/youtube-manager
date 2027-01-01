/**
 * Backend dimostrativo: la vera API con database in memoria e Google simulato.
 * Nessun dato reale, nulla viene pubblicato. Avvio: npm run demo, poi npm run dev.
 */
import { existsSync } from "node:fs";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { ADMIN, CHANNEL, PARTNER, SECRETS, world } from "../tests/fakes.ts";

const PORT = 8787;
// Email proprie per la prova, facoltative: .env.demo con DEMO_ADMIN_EMAIL e DEMO_CHANNEL_EMAIL (ignorato da Git).
if (existsSync(".env.demo")) process.loadEnvFile(".env.demo");
const channelEmail = process.env.DEMO_CHANNEL_EMAIL ?? CHANNEL;
Object.assign(ADMIN, { email: process.env.DEMO_ADMIN_EMAIL ?? ADMIN.email, channelEmail });
Object.assign(PARTNER, { channelEmail });
const w = await world({ publicUrl: `http://localhost:${PORT}/api` });
const { google } = w;
// --no-posts riproduce un progetto che Google non ha ancora abilitato ai post.
google.postsAllowed = !process.argv.includes("--no-posts");
google.title = "Canale dimostrativo";
google.uploadBase = `http://localhost:${PORT}/fake-upload?id=`;

const titles = [
  "Il caffè perfetto in 30 secondi", "3 errori che fai con la moka", "Ho provato il cappuccino più caro di Milano", "Latte art per principianti",
  "Questo trucco cambia l'espresso", "Dentro una torrefazione", "Cold brew senza attrezzatura", "La moka va lavata col sapone?",
  "Quanta caffeina c'è davvero?", "Il chicco che costa 1.000 euro", "Rispondo ai vostri commenti", "Tour completo del laboratorio",
];
const now = Date.now(), DAY = 86400_000;
titles.forEach((title, i) => {
  const hue = (i * 47 + 20) % 360;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 90 160'><rect width='90' height='160' fill='hsl(${hue} 25% 28%)'/><circle cx='45' cy='95' r='26' fill='hsl(${hue} 35% 55%)'/></svg>`;
  const views = Math.round(210_000 / (i + 1.3) ** 1.25);
  const long = i === 11;
  google.videos.push({
    id: `demo${i}`, channelId: google.channelId, title, description: "Video dimostrativo.", tags: ["caffè", "shorts"],
    privacy: i === 1 ? "private" : i === 9 ? "unlisted" : "public", publishAt: i === 1 ? new Date(now + 2 * DAY).toISOString() : undefined,
    publishedAt: new Date(now - (i * 6 + 1) * DAY).toISOString(), duration: long ? "PT12M4S" : `PT${22 + i * 3}S`, w: long ? 1778 : 562, h: 1000,
    views: i === 1 ? 0 : views, likes: i === 1 ? 0 : Math.round(views * 0.061), comments: i === 1 ? 0 : Math.round(views * 0.004),
    thumb: "data:image/svg+xml," + encodeURIComponent(svg), inPlaylist: true,
  });
});
for (let i = 182; i >= 2; i--) {
  const t = 182 - i;
  const views = Math.round((2600 + t * 22) * (1 + 0.28 * Math.sin(t / 3.1) + 0.16 * Math.sin(t * 1.7)) + (t % 23 === 0 ? 3800 : 0));
  google.days.push([new Date(now - i * DAY).toISOString().slice(0, 10), views, Math.round(views * 0.06), Math.round(views * 0.004), Math.round(views * 0.41), Math.round(views * 0.005)]);
}

if (!process.argv.includes("--empty")) {
  const admin = await w.setup();
  await w.addPartner(admin);
  await w.connect(admin);
  await w.call("POST", "/sync", {}, admin);
}

const server = new Hono();
server.use("/fake-upload", cors());
server.put("/fake-upload", async (c) => {
  const size = (await c.req.arrayBuffer()).byteLength;
  const range = /bytes (?:(\d+)-(\d+)|\*)\/(\d+)/.exec(c.req.header("content-range") ?? "");
  if (range && Number(range[2] ?? -1) + 1 < Number(range[3])) {
    return new Response(null, { status: 308, headers: range[2] ? { range: `bytes=0-${range[2]}` } : {} });
  }
  const id = `up${Date.now()}`, u = google.lastUpload;
  google.add({ id, title: u.snippet.title, description: u.snippet.description, tags: u.snippet.tags, privacy: u.status.privacyStatus, publishAt: u.status.publishAt });
  console.log(`Ricevuto "${u.snippet.title}", ultimo blocco ${size} byte`);
  return c.json({ id });
});
server.all("/api/*", async (c) => {
  const res = await w.app.fetch(c.req.raw);
  console.log(c.req.method, c.req.path, res.status, c.req.header("origin") ?? "");
  return res;
});
serve({ fetch: server.fetch, port: PORT, hostname: "localhost" });
console.log(`Backend dimostrativo su http://localhost:${PORT}/api
Email del canale: ${channelEmail}
Amministratore:   ${ADMIN.email} / ${ADMIN.password}   (versione Mac)
Socio:            ${PARTNER.email} / ${PARTNER.password}   (versione Windows: VITE_EDITION=windows npm run tauri dev)
Codice di configurazione (con --empty): codice-setup
Client Secret accettato: ${SECRETS.client}`);
