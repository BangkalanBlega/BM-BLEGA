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
// BP yang punya target disb; target cabang dibagi rata ke mereka
const BP_DISB = ["Eko Nurcahyo", "Ismail Ismail", "Muyassaroh Muyassaroh"];
const rapi = (v) => String(v ?? "").trim().replace(/\s+/g, " ");
const kunci = (v) => rapi(v).toLowerCase();
// Kelompokkan baris per nama BP; null kalau kolomnya tidak ada
function perBp(rows, i, hitung) {
  if (i < 0) return null;
  const m = new Map();
  for (const r of rows) {
    const nama = rapi(r[i]) || "Tanpa nama";
    const k = kunci(nama);
    if (!m.has(k)) m.set(k, { nama, rows: [] });
    m.get(k).rows.push(r);
  }
  return [...m.values()].map((g) => ({ nama: g.nama, ...hitung(g.rows) }));
}

export function summarize(type, { header, rows }) {
  const head = header.map(norm);
  const col = (n) => { const i = head.indexOf(n); if (i < 0) throw new Error("Kolom tidak ada: " + n); return i; };
  if (type === "kpDaily") {
    const s = col("status_cair"), p = col("plafond");
    const by = (list, status) => {
      const r = list.filter((x) => String(x[s]).trim().toLowerCase() === status);
      return { n: r.length, rp: r.reduce((a, x) => a + num(x[p]), 0) };
    };
    const hitung = (list) => ({ cair: by(list, "sudah cair"), tunggu: by(list, "menunggu pencairan"), gagal: by(list, "gagal dicairkan") });
    return { ...hitung(rows), bp: perBp(rows, head.indexOf("bp"), hitung) };
  }
  if (!groupOf(type)) return null;
  const p = col("payment_min_1x"), x = col("is_loan_restructured");
  const yes = (v) => String(v).trim().toLowerCase() === "yes";
  const hitung = (list) => {
    const aktif = list.filter((r) => !yes(r[x])); // loan restruktur dibuang
    return { n: aktif.length, paid: aktif.filter((r) => yes(r[p])).length, restru: list.length - aktif.length };
  };
  return { ...hitung(rows), bp: perBp(rows, head.indexOf("agent_fullname"), hitung) };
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
:root{color-scheme:light dark;--bg:#f1f2f4;--card:#fff;--ink:#10201f;--mute:#667675;--teal:#174c4a;--soft:#e3e9e8;--ok:#0f8a4b;--bad:#c4322b;--badbg:#fdeceb}
@media(prefers-color-scheme:dark){:root{--bg:#0f1817;--card:#182322;--ink:#eef4f3;--mute:#9bafad;--teal:#2a6f6b;--soft:#2b3a39;--ok:#4fd28c;--bad:#ff8a80;--badbg:#3a2321}}
*{box-sizing:border-box;margin:0}
body{background:var(--bg);color:var(--ink);font:14px/1.45 "Inter Tight",system-ui,sans-serif;font-variant-numeric:tabular-nums;padding:14px}
.wrap{max-width:520px;margin:auto;display:grid;gap:10px}main>div:not([hidden]){display:grid;gap:10px}
header,section,.tiles>div{background:var(--card);border-radius:16px;padding:16px;min-width:0}
h1{font-size:21px;line-height:1.2}h2{font-size:16px}
small,.mute{display:block;color:var(--mute);font-size:12px}
nav{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:14px}
nav button{border:0;border-radius:10px;padding:10px;background:var(--soft);color:var(--ink);font:600 14px "Inter Tight",system-ui,sans-serif;cursor:pointer}
nav button[aria-selected=true]{background:var(--teal);color:#fff}
.pct{font-size:52px;font-weight:700;line-height:1.05;letter-spacing:-.02em;margin:2px 0}
.gap{background:var(--badbg);color:var(--bad);border-radius:10px;padding:10px 12px;font-weight:700;font-size:17px;margin:12px 0 8px}
.gap.ok{background:var(--soft);color:var(--ok)}
.bar{position:relative;height:16px;margin:12px 0 6px;background:repeating-linear-gradient(90deg,var(--soft) 0 3px,transparent 3px 6px)}
.bar i{position:absolute;inset:0 auto 0 0;background:repeating-linear-gradient(90deg,var(--teal) 0 3px,transparent 3px 6px)}
.bar u{position:absolute;top:-4px;bottom:-4px;width:2px;background:var(--bad)}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.tiles>div{padding:12px 10px;overflow-wrap:anywhere}.tiles b{display:block;font-size:clamp(12px,3.5vw,14px)}
details{margin-top:12px;border-top:1px solid var(--soft);padding-top:12px}summary{cursor:pointer;font-weight:600}
ul{list-style:none;padding:0}li{padding:12px 0;border-bottom:1px solid var(--soft)}li:last-child{border:0;padding-bottom:0}
li>div:first-child{display:flex;justify-content:space-between;align-items:baseline;gap:8px}li>div:first-child>b{font-size:22px}
li .bar{height:8px;margin:6px 0}em{font-style:normal;font-weight:600}.short{color:var(--bad)}.ok{color:var(--ok)}
p{margin:6px 0}
@media(min-width:900px){
body{padding:28px}.wrap{max-width:1180px;gap:16px}
header{display:grid;grid-template-columns:1fr 340px;column-gap:24px;align-items:center;padding:20px 24px}
header h1{font-size:26px}header nav{grid-column:2;grid-row:1/span 2;margin:0}
main>div:not([hidden]),.tiles{gap:16px}section{padding:24px}
#tab-repayment:not([hidden]){grid-template-columns:repeat(3,minmax(0,1fr));align-items:start}
.tiles>div{padding:18px 20px}.tiles b{font-size:20px}
#tab-disb ul{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:32px}
#tab-disb .pct{font-size:68px}
}
`;
const kurang = (n, target, paid) => Math.max(0, Math.ceil((n * target) / 100 - 1e-9) - paid);
const status = (ok, text) => `<em class="${ok ? "ok" : "short"}">${text}</em>`;
const batang = (ratio, mark) => `<div class="bar"><i style="width:${Math.min(ratio, 100)}%"></i>${mark ? `<u style="left:${mark}%"></u>` : ""}</div>`;
// ratio null = BP tanpa target disb
const baris = (nama, ratio, mark, hasilBp, rincian) => `<li><div><strong>${esc(nama)}</strong><b>${ratio === null ? "-" : persen(ratio)}</b></div>${ratio === null ? "" : batang(ratio, mark)}<div>${hasilBp}</div><small>${rincian}</small></li>`;
const dropdown = (id, isi) => `<details data-k="${id}"><summary>Lihat per BP</summary>${isi}</details>`;
const KIRIM_ULANG = "<p>Rincian BP belum ada. Kirim ulang filenya lewat WhatsApp.</p>";

function card(title, ratio, ok, head, detail, note, mark, extra = "") {
  const pct = ratio === null ? "-" : persen(ratio);
  return `<section><h2>${title}</h2><div class="pct">${pct}</div><p class="mute">${detail}</p>${batang(ratio || 0, mark)}${mark ? `<small>Garis merah: target ${persen(mark)}</small>` : ""}<div class="gap ${ok ? "ok" : ""}">${head}</div><small>${note}</small>${extra}</section>`;
}

function bpDisb(k, target) {
  if (!k.bp) return KIRIM_ULANG;
  const jatah = target / BP_DISB.length;
  const data = new Map(k.bp.map((v) => [kunci(v.nama), v]));
  const kosong = { n: 0, rp: 0 };
  // BP bertarget selalu tampil, walau belum ada pencairan
  const semua = [
    ...BP_DISB.map((nama) => ({ cair: kosong, tunggu: kosong, gagal: kosong, ...data.get(kunci(nama)), nama, t: jatah })),
    ...k.bp.filter((v) => !BP_DISB.some((n) => kunci(n) === kunci(v.nama))).map((v) => ({ ...v, t: 0 })),
  ];
  return `<ul>${semua.map((v) => {
    const c = capaiDisb(v);
    return baris(v.nama, v.t ? (c.rp / v.t) * 100 : null, undefined,
      !v.t ? "<em>Tanpa target disb</em>" : status(c.rp >= v.t, c.rp >= v.t ? "Target tercapai" : "Kurang " + rp(v.t - c.rp)),
      `${v.t ? `${rp(c.rp)} dari ${rp(v.t)}` : `${rp(c.rp)} tercapai`} (${c.n} pinjaman)<br>Cair ${rp(v.cair.rp)} (${v.cair.n}), menunggu cair ${rp(v.tunggu.rp)} (${v.tunggu.n}), gagal ${rp(v.gagal.rp)} (${v.gagal.n})`);
  }).join("")}</ul>`;
}

function bpRepayment(files, target) {
  const m = new Map();
  for (const f of files) {
    for (const v of f.bp || []) {
      const o = m.get(kunci(v.nama)) || { nama: v.nama, n: 0, paid: 0, restru: 0 };
      o.n += v.n; o.paid += v.paid; o.restru += v.restru;
      m.set(kunci(v.nama), o);
    }
  }
  if (!m.size) return KIRIM_ULANG;
  const list = [...m.values()].map((v) => ({ ...v, gap: kurang(v.n, target, v.paid) })).sort((a, b) => b.gap - a.gap);
  return (files.some((f) => !f.bp) ? "<p>Sebagian file belum punya rincian BP. Kirim ulang lewat WhatsApp.</p>" : "") +
    `<ul>${list.map((v) => baris(v.nama, v.n ? (v.paid / v.n) * 100 : 0, target, status(!v.gap, v.gap ? `Kurang ${v.gap} loan` : "Target tercapai"),
      `${v.paid} dari ${v.n} loan bayar. Restruktur dikeluarkan: ${v.restru}`)).join("")}</ul>`;
}

const SCRIPT = `
const tabs = [...document.querySelectorAll("nav button")];
function buka(id) {
  if (id !== "repayment") id = "disb";
  tabs.forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === id));
  document.querySelectorAll("main > div").forEach((d) => (d.hidden = d.id !== "tab-" + id));
  history.replaceState(null, "", location.pathname + location.search + "#" + id);
}
tabs.forEach((b) => (b.onclick = () => buka(b.dataset.tab)));
buka(location.hash.slice(1));
// dropdown yang terbuka tetap terbuka setelah refresh otomatis
document.querySelectorAll("details").forEach((d) => {
  try { d.open = sessionStorage.getItem(d.dataset.k) === "1"; } catch {}
  d.ontoggle = () => { try { sessionStorage.setItem(d.dataset.k, d.open ? "1" : "0"); } catch {} };
});
setTimeout(() => location.reload(), 60000);
`;
export function page(key) {
  const s = load();
  if (!s.key || key !== s.key) return null;
  const at = (d) => new Date(d.at).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const k = s.data?.kpDaily;
  const t = s.targetDisb || 0;
  const c = k ? capaiDisb(k).rp : 0;
  const disb = !k
    ? '<section><h2>Disbursement</h2><p>Belum ada file KP Daily.</p></section>'
    : card("Pencapaian disbursement", t ? (c / t) * 100 : null, t && c >= t,
      !t ? "Target belum diisi" : c >= t ? "Target tercapai" : "Kurang " + rp(t - c),
      t ? `${rp(c)} dari ${rp(t)}` : `${rp(c)} tercapai. Ketik di WhatsApp: target disb 800jt`,
      `${esc(k.periode)}, diperbarui ${at(k)}`, undefined,
      dropdown("disb", bpDisb(k, t))) +
      `<div class="tiles">${[["Cair", k.cair], ["Menunggu cair", k.tunggu], ["Gagal", k.gagal]]
        .map(([nama, v]) => `<div><small>${nama}</small><b>${rp(v.rp)}</b><small>${v.n} pinjaman</small></div>`).join("")}</div>`;
  let repayment = "";
  for (const def of GROUPS) {
    const g = gabung(s, def);
    repayment += !g
      ? `<section><h2>Repayment ${def[0]}</h2><p>Belum ada file. Target ${persen(def[1])}.</p></section>`
      : card("Repayment " + g.name, g.pct, !g.gap, hasil(g),
        `${g.paid} dari ${g.n} loan bayar`,
        `Restruktur dikeluarkan: ${g.restru}${kurangFile(g).replace("\n", "<br>")}<br>` +
        [...new Set(g.files.map((d) => `${esc(d.periode)}, diperbarui ${at(d)}`))].join("<br>"), g.target, dropdown(g.name, bpRepayment(g.files, g.target)));
  }
  return `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${TITLE}</title><link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;600;700&display=swap" rel="stylesheet"><style>${CSS}</style><div class="wrap"><header><h1>${TITLE}</h1><p class="mute">Growth &amp; Quality</p><nav><button type="button" data-tab="disb">Disbursement</button><button type="button" data-tab="repayment">Repayment</button></nav></header><main><div id="tab-disb">${disb}</div><div id="tab-repayment" hidden>${repayment}</div></main></div><script>${SCRIPT}</script></html>`;
}
