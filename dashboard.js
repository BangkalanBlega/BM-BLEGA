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
const TITLE = "Monitoring Amartha Blega";
const CSS = `
:root{color-scheme:light dark;--bg:#f3f3fa;--card:#fff;--ink:#14144a;--muted:#6b6b8c;--line:#e6e6f2;--head:#10105c;--fill:linear-gradient(90deg,#3b3be8,#7b4dea);--ok:#127a55;--short:#b0480a}
@media(prefers-color-scheme:dark){:root{--bg:#0c0c1f;--card:#17172f;--ink:#eeeefa;--muted:#a3a3c4;--line:#2b2b4a;--head:#1b1b6b;--ok:#5fd0a0;--short:#f2a35c}}
*{box-sizing:border-box}
body{margin:0 auto;max-width:46rem;padding:1rem .75rem 2rem;background:var(--bg);color:var(--ink);font:14px/1.5 "Poppins",system-ui,sans-serif;font-variant-numeric:tabular-nums}
header{background:var(--head);color:#fff;border-radius:22px;padding:1.25rem 1.25rem 3rem}
h1{font-size:1.3rem;line-height:1.3;margin:0}header p{margin:.15rem 0 0;font-size:.85rem;opacity:.75}
main{display:grid;gap:.75rem;grid-template-columns:1fr 1fr;grid-auto-rows:1fr;margin:-2rem .75rem 0}
@media(max-width:36rem){main{grid-template-columns:1fr}}
section{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:1rem;box-shadow:0 6px 18px rgba(16,16,92,.07)}
h2{font-size:.85rem;font-weight:600;color:var(--muted);margin:0 0 .25rem}
b{display:block;font-size:1.4rem;line-height:1.3}.short{color:var(--short)}.ok{color:var(--ok)}
.bar{position:relative;height:8px;background:var(--line);border-radius:99px;margin:.7rem 0}
.bar i{display:block;height:100%;background:var(--fill);border-radius:99px}
.bar u{position:absolute;top:-3px;bottom:-3px;width:2px;margin-left:-1px;background:var(--ink)}
p{margin:.4rem 0}small{display:block;color:var(--muted);font-size:.75rem;margin-top:.6rem}
dl{margin:.6rem 0 0}dl div{display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 .5rem;border:1px solid var(--line);border-radius:9px;padding:.25rem .6rem;margin-top:.3rem;font-size:.8rem}
dt{color:var(--muted)}dd{margin:0;font-weight:600}dd span{font-weight:400;color:var(--muted)}
`;
function card(title, ratio, ok, head, detail, note, mark, extra = "") {
  return `<section><h2>${title}</h2><b class="${ok ? "ok" : "short"}">${head}</b><div class="bar"><i style="width:${Math.min(ratio, 100)}%"></i>${mark ? `<u style="left:${mark}%"></u>` : ""}</div><p>${detail}</p>${extra}<small>${note}</small></section>`;
}
export function page(key) {
  const s = load();
  if (!s.key || key !== s.key) return null;
  const at = (d) => new Date(d.at).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const k = s.data?.kpDaily;
  const t = s.targetDisb || 0;
  const c = k ? capaiDisb(k).rp : 0;
  let body = !k
    ? '<section><h2>Disbursement</h2><p>Belum ada file KP Daily.</p></section>'
    : card("Disbursement", t ? (c / t) * 100 : 0, t && c >= t,
      !t ? "Target belum diisi" : c >= t ? "Target tercapai" : "Kurang " + rp(t - c),
      t ? `${persen((c / t) * 100)}: ${rp(c)} dari ${rp(t)}` : `${rp(c)} tercapai. Ketik di WhatsApp: target disb 800jt`,
      `${esc(k.periode)}, diperbarui ${at(k)}`, undefined,
      `<dl>${[["Cair", k.cair], ["Menunggu cair", k.tunggu], ["Gagal", k.gagal]]
        .map(([nama, v]) => `<div><dt>${nama}</dt><dd>${rp(v.rp)} <span>(${v.n})</span></dd></div>`).join("")}</dl>`);
  for (const def of GROUPS) {
    const g = gabung(s, def);
    body += !g
      ? `<section><h2>Penagihan ${def[0]}</h2><p>Belum ada file. Target ${persen(def[1])}.</p></section>`
      : card("Penagihan " + g.name, g.pct, !g.gap, hasil(g),
        `${persen(g.pct)} dari target ${persen(g.target)}: ${g.paid} dari ${g.n} loan bayar`,
        `Restruktur dikeluarkan: ${g.restru}${kurangFile(g).replace("\n", "<br>")}<br>` +
        [...new Set(g.files.map((d) => `${esc(d.periode)}, diperbarui ${at(d)}`))].join("<br>"), g.target);
  }
  return `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="60"><title>${TITLE}</title><style>${CSS}</style><header><h1>${TITLE}</h1><p>Disbursement dan penagihan</p></header><main>${body}</main></html>`;
}
