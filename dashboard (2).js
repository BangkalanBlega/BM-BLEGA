// Ringkasan pencapaian + halaman /dashboard. Data disimpan di volume Railway.
import fs from "node:fs";
import crypto from "node:crypto";
import { norm } from "./lib.js";
const FILE = process.env.DASHBOARD_FILE || "/app/data/dashboard.json";
// [nama, target %, jenis file yang digabung]
const GROUPS = [["Current", 98.5, ["current"]], ["DPD 1-30", 55, ["dpd1_30"]], ["DPD 31-90", 13, ["dpd31_60", "dpd61_90"]]];
const groupOf = (type) => GROUPS.find((g) => g[2].includes(type));
const persen = (v) => v.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%";
const load = () => { try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return {}; } };
const save = (s) => fs.writeFileSync(FILE, JSON.stringify(s));
const num = (v) => Number(String(v ?? "").replace(/,/g, "")) || 0;
const rp = (n) => "Rp " + Math.round(n).toLocaleString("id-ID");
const esc = (v) => String(v).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
export function summarize(type, { header, rows }) {
  const head = header.map(norm);
  const col = (n) => { const i = head.indexOf(n); if (i < 0) throw new Error("Kolom tidak ada: " + n); return i; };
  if (type === "kpDaily") {
    const s = col("status_cair"), p = col("plafond");
    const by = (status) => {
      const r = rows.filter((x) => String(x[s]).trim().toLowerCase() === status);
      return { n: r.length, rp: r.reduce((a, x) => a + num(x[p]), 0) };
    };
    return { cair: by("sudah cair"), tunggu: by("menunggu pencairan"), gagal: by("gagal dicairkan") };
  }
  if (!groupOf(type)) return null;
  const p = col("payment_min_1x"), x = col("is_loan_restructured");
  const yes = (v) => String(v).trim().toLowerCase() === "yes";
  const aktif = rows.filter((r) => !yes(r[x])); // loan restruktur dibuang
  return { n: aktif.length, paid: aktif.filter((r) => yes(r[p])).length, restru: rows.length - aktif.length };
}
function gabung(s, [name, target, types]) {
  const ada = types.filter((t) => s.data?.[t]);
  if (!ada.length) return null;
  const sum = (f) => ada.reduce((a, t) => a + s.data[t][f], 0);
  const n = sum("n"), paid = sum("paid");
  return {
    name, target, n, paid, restru: sum("restru"), pct: n ? (paid / n) * 100 : 0,
    gap: Math.max(0, Math.ceil((n * target) / 100 - 1e-9) - paid),
    belum: types.filter((t) => !s.data[t]),
    files: ada.map((t) => s.data[t]),
  };
}
const label = { dpd31_60: "31-60", dpd61_90: "61-90" };
const hasil = (g) => (g.gap ? `Kurang ${g.gap} loan` : "Target tercapai");
const kurangFile = (g) => (g.belum.length ? `\nBelum termasuk file ${g.belum.map((t) => label[t]).join(", ")}` : "");
// Pencapaian disb = sudah cair + menunggu pencairan
const capaiDisb = (k) => ({ n: k.cair.n + k.tunggu.n, rp: k.cair.rp + k.tunggu.rp });
export function record(type, data) {
  const r = summarize(type, data);
  if (!r) return "";
  const i = data.header.map(norm).indexOf(type === "kpDaily" ? "month" : "week_progress");
  const s = load();
  (s.data ??= {})[type] = { ...r, periode: i < 0 ? "" : String(data.rows[0][i]), at: Date.now() };
  save(s);
  if (type !== "kpDaily") {
    const g = gabung(s, groupOf(type));
    return `${g.name}: ${persen(g.pct)} (target ${persen(g.target)})\n${hasil(g)}${kurangFile(g)}`;
  }
  const c = capaiDisb(r);
  return `Pencapaian disb ${rp(c.rp)} (${c.n} pinjaman)\n` +
    `Cair ${rp(r.cair.rp)} (${r.cair.n}), menunggu cair ${rp(r.tunggu.rp)} (${r.tunggu.n})\n` +
    (s.targetDisb
      ? `Kurang ke target ${rp(Math.max(0, s.targetDisb - c.rp))}`
      : "Target belum diisi. Ketik contoh: target disb 800jt");
}
export function command(text) {
  const t = text.trim().toLowerCase();
  if (t === "dashboard") {
    const s = load();
    if (!s.key) { s.key = crypto.randomBytes(16).toString("hex"); save(s); }
    return `https://${process.env.RAILWAY_PUBLIC_DOMAIN}/dashboard?key=${s.key}`;
  }
  const m = t.match(/^target\s+disb\s+(?:rp\s*)?([\d.,]+)\s*(jt|juta|m|miliar)?$/);
  if (!m) return null;
  let n = m[1].replace(/\D/g, "");
  if (m[2]) n = /^\d{1,3}(\.\d{3})+$/.test(m[1]) ? n : m[1].replace(",", ".");
  const value = Number(n) * (!m[2] ? 1 : m[2].startsWith("j") ? 1e6 : 1e9);
  if (!(value > 0)) return "Angka target tidak terbaca. Contoh: target disb 800jt";
  save({ ...load(), targetDisb: value });
  return `Target disb disimpan: ${rp(value)}`;
}
function card(title, ratio, ok, head, detail, note, mark) {
  return `<section><h2>${title}</h2><b class="${ok ? "ok" : "short"}">${head}</b><div class="bar"><i style="width:${Math.min(ratio, 100)}%"></i>${mark ? `<u style="left:${mark}%"></u>` : ""}</div><p>${detail}</p><small>${note}</small></section>`;
}
export function page(key) {
  const s = load();
  if (!s.key || key !== s.key) return null;
  const at = (d) => new Date(d.at).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const k = s.data?.kpDaily;
  const t = s.targetDisb || 0;
  const c = k ? capaiDisb(k).rp : 0;
  let body = !k
    ? "<section><h2>Disbursement</h2><p>Belum ada file KP Daily.</p></section>"
    : card("Disbursement", t ? (c / t) * 100 : 0, t && c >= t,
      !t ? "Target belum diisi" : c >= t ? "Target tercapai" : "Kurang " + rp(t - c),
      t ? `${persen((c / t) * 100)}: ${rp(c)} dari ${rp(t)}` : `${rp(c)} tercapai. Ketik di WhatsApp: target disb 800jt`,
      `Cair ${rp(k.cair.rp)} (${k.cair.n}), menunggu cair ${rp(k.tunggu.rp)} (${k.tunggu.n}), gagal ${rp(k.gagal.rp)} (${k.gagal.n}).<br>${esc(k.periode)}, diperbarui ${at(k)}`);
  for (const def of GROUPS) {
    const g = gabung(s, def);
    body += !g
      ? `<section><h2>Penagihan ${def[0]}</h2><p>Belum ada file. Target ${persen(def[1])}.</p></section>`
      : card("Penagihan " + g.name, g.pct, !g.gap, hasil(g),
        `${persen(g.pct)} dari target ${persen(g.target)}: ${g.paid} dari ${g.n} loan bayar`,
        `Restruktur dikeluarkan: ${g.restru}${kurangFile(g).replace("\n", "<br>")}<br>` +
        g.files.map((d) => `${esc(d.periode)}, diperbarui ${at(d)}`).join("<br>"), g.target);
  }
  return `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="60"><title>Pencapaian Blega</title><style>
:root{--bg:#e9f0ee;--card:#fff;--ink:#132a2c;--line:#d3dedb;--fill:#0f6b62;--short:#a94b06;color-scheme:light dark}
@media(prefers-color-scheme:dark){:root{--bg:#0e191b;--card:#172528;--ink:#e4eeec;--line:#2c4044;--fill:#4fc3b5;--short:#f0a24e}}
body{margin:0 auto;max-width:34rem;padding:1rem;background:var(--bg);color:var(--ink);font:15px/1.45 system-ui,sans-serif}
section{background:var(--card);border-radius:14px;padding:1rem;margin-top:.9rem}h1{font-size:1.25rem;margin:0}h2{font-size:1rem;margin:0 0 .3rem}
b{font-size:1.6rem}.short{color:var(--short)}.ok{color:var(--fill)}.bar{position:relative;height:14px;background:var(--line);border-radius:3px;margin-top:.5rem}.bar i{display:block;height:100%;background:var(--fill);border-radius:3px}.bar u{position:absolute;top:-4px;bottom:-4px;width:2px;background:var(--ink)}p{margin:.4rem 0}small{opacity:.75}
</style><h1>Pencapaian Blega</h1>${body}</html>`;
}
