// Bot WA khusus Blega: terima file data dari nomor yang diizinkan -> update sheet monitoring.
import fs from "node:fs/promises";
import http from "node:http";
import pino from "pino";
import QRCode from "qrcode";
import XLSX from "xlsx";
import { makeWASocket, useMultiFileAuthState, DisconnectReason, downloadMediaMessage, fetchLatestWaWebVersion } from "@whiskeysockets/baileys";
import { TARGETS, detectType, onlyBlega } from "./lib.js";
const dash = await import("./dashboard.js").catch((e) => (console.error("Dashboard nonaktif:", e.message), null));

const { SHEET_WEBHOOK_URL, ALLOWED_PHONES = "", ADMIN_TOKEN = "", PORT = 3000 } = process.env;
const AUTH_DIR = process.env.AUTH_DIR || "/app/data/auth_info_baileys";
const allowed = ALLOWED_PHONES.split(",").map((p) => p.replace(/\D/g, "").replace(/^0/, "62")).filter(Boolean);
if (!SHEET_WEBHOOK_URL || !allowed.length || !ADMIN_TOKEN) {
  console.error("Wajib diisi: SHEET_WEBHOOK_URL, ALLOWED_PHONES, ADMIN_TOKEN");
  process.exit(1);
}

// Error dari dalam Baileys (mis. "bad-request" saat minta ulang pesan yang gagal didekripsi) jangan sampai mematikan bot.
process.on("unhandledRejection", (e) => console.error("Error diabaikan, bot tetap jalan:", e?.message || e));

let latestQR = null;
http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/qr" && url.searchParams.get("token") === ADMIN_TOKEN) {
    res.setHeader("content-type", "text/html; charset=utf-8");
    return res.end(latestQR
      ? `<meta http-equiv="refresh" content="15"><img src="${await QRCode.toDataURL(latestQR)}">`
      : "Sudah terhubung, atau QR belum siap.");
  }
  if (url.pathname === "/dashboard") {
    try {
      const html = dash?.page(url.searchParams.get("key"));
      res.writeHead(html ? 200 : 403, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      return res.end(html || "Kunci salah. Kirim pesan 'dashboard' ke bot untuk minta link.");
    } catch (e) { console.error(e); res.writeHead(500); return res.end("Dashboard error"); }
  }
  res.end("Bot Blega aktif");
}).listen(PORT);

async function isAllowed(sock, key) {
  // Chat bisa datang dengan ID @lid; nomor aslinya ada di senderPn (Baileys 6) atau remoteJidAlt (Baileys 7).
  const ids = [key.remoteJid, key.remoteJidAlt, key.senderPn].filter(Boolean);
  for (const id of [...ids]) {
    if (id.endsWith("@lid")) {
      const pn = await sock.signalRepository?.lidMapping?.getPNForLID?.(id).catch(() => null);
      if (pn) ids.push(pn);
    }
  }
  return ids.some((id) => !id.endsWith("@lid") && allowed.includes(id.split("@")[0].split(":")[0]));
}

function readTable(buffer, filename) {
  const isCsv = /\.csv$/i.test(filename);
  const wb = isCsv
    ? XLSX.read(buffer.toString("utf8").replace(/^\uFEFF/, ""), { type: "string", raw: true })
    : XLSX.read(buffer, { type: "buffer", cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", blankrows: false, raw: true })
    .map((r) => r.map((v) => (v instanceof Date
      ? `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`
      : v)));
}

async function sendToSheet(body) {
  const res = await fetch(SHEET_WEBHOOK_URL, {
    method: "POST",
    headers: { "content-type": "text/plain;charset=utf-8" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(300_000),
  });
  const json = await res.json().catch(() => ({ ok: false, error: "Web app tidak membalas JSON. Cek deployment Apps Script." }));
  if (!json.ok) throw new Error(json.error);
  return json;
}

async function handleFile(sock, msg, doc, caption) {
  const from = msg.key.remoteJid;
  const reply = (text) => sock.sendMessage(from, { text }, { quoted: msg });
  const name = doc.fileName || "file";
  console.log("File diterima:", name);
  try {
    if (!/\.(csv|xlsx|xls)$/i.test(name)) return await reply("Kirim file CSV atau Excel ya.");
    await reply(`Dibaca dulu: ${name}`);
    const table = readTable(await downloadMediaMessage(msg, "buffer", {}), name);
    const type = detectType(table);
    if (!type) throw new Error("Jenis file tidak dikenali. Yang diterima: Data Ops, Current, DPD 1-30, 31-60, 61-90, KP Daily.");
    const data = onlyBlega(table);
    const target = TARGETS[type];
    const r = await sendToSheet({ tab: target.tab, header: data.header, rows: data.rows, cutoff: data.cutoff, force: /\bpaksa\b/i.test(caption) });
    try { const info = dash?.record(type, data); if (info) await reply(info); } catch (e) { console.error("Dashboard:", e.message); }
    await reply(`✅ *${target.label} Blega ter-update*\nTab: ${target.tab}\nBaris: ${r.written} (sebelumnya ${r.previous})` +
      (data.cutoff ? `\nCutoff: ${data.cutoff}` : "") +
      (data.dropped ? `\nDibuang (bukan Blega/cutoff lama): ${data.dropped}` : "") +
      (r.missing?.length ? `\n⚠️ Kolom kosong karena tidak ada di file: ${r.missing.join(", ")}` : ""));
  } catch (e) {
    console.error(e);
    await reply(`❌ Gagal: ${e.message}`);
  }
}

let queue = Promise.resolve(); // file diproses satu per satu

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestWaWebVersion().catch(() => ({}));
  const sock = makeWASocket({ auth: state, logger: pino({ level: "silent" }), ...(version ? { version } : {}) });
  sock.ev.on("creds.update", saveCreds);
  sock.ev.on("connection.update", async ({ connection, qr, lastDisconnect }) => {
    if (qr) latestQR = qr;
    if (connection === "open") { latestQR = null; console.log("Terhubung"); }
    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      console.log("Terputus", code);
      if (code === DisconnectReason.connectionReplaced) return;
      if (code === DisconnectReason.loggedOut) await fs.rm(AUTH_DIR, { recursive: true, force: true }).catch(() => {});
      setTimeout(start, 5000);
    }
  });
  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;
    for (const msg of messages) {
      const m = msg.message;
      if (!m || msg.key.fromMe || msg.key.remoteJid?.endsWith("@g.us")) continue; // chat pribadi saja
      if (!(await isAllowed(sock, msg.key))) {
        console.log("Diabaikan, pengirim tidak diizinkan:", msg.key.remoteJid, msg.key.senderPn || msg.key.remoteJidAlt || "");
        continue;
      }
      const doc = m.documentMessage || m.documentWithCaptionMessage?.message?.documentMessage;
      if (doc) queue = queue.then(() => handleFile(sock, msg, doc, doc.caption || "")).catch(console.error);
      else {
        let out = null;
        try { out = dash?.command(m.conversation || m.extendedTextMessage?.text || ""); } catch (e) { console.error("Dashboard:", e.message); }
        await sock.sendMessage(msg.key.remoteJid, { text: out || "Kirim file-nya: Data Ops, Current, DPD 1-30, 31-60, 61-90, atau KP Daily. Atau ketik: dashboard, target disb 800jt" });
      }
    }
  });
}
start();
