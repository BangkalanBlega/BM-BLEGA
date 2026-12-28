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
:root{color-scheme:light dark;--bg:#f4f6f6;--card:#fff;--ink:#101a19;--muted:#6b7a78;--line:#e3ecea;--soft:#f3f7f6;--head:#0f4a43;--title:#0f4a43;--fill:#1f9d7f;--fill2:#32c499;--ok:#127a55;--short:#d92d20}
@media(prefers-color-scheme:dark){:root{--bg:#0c1413;--card:#152220;--ink:#ecf4f2;--muted:#97aba7;--line:#2a3c39;--soft:#1b2b28;--head:#0f3d37;--title:#8fe0c8;--ok:#5fd0a0;--short:#ff8a80}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums}
header{background:var(--head);color:#fff;padding:1.4rem 1rem 4.5rem}header>div,main{max-width:42rem;margin:0 auto}
h1{font-size:1.45rem;line-height:1.3;margin:0}header p{margin:.1rem 0 0;opacity:.75}
nav{display:inline-flex;gap:.25rem;margin-top:1rem;background:rgba(255,255,255,.12);border-radius:14px;padding:.25rem}
nav button{border:0;border-radius:10px;padding:.55rem 1.1rem;background:none;color:#fff;font:600 .95rem system-ui,sans-serif;cursor:pointer}
nav button[aria-selected=true]{background:#fff;color:#0f4a43}
main{margin-top:-2.8rem;padding:0 .6rem 2rem}main>div:not([hidden]){display:grid;gap:.8rem}
section{background:var(--card);border-radius:22px;padding:1.15rem;box-shadow:0 2px 10px rgba(15,74,67,.08);min-width:0}
.top{display:flex;align-items:center;gap:1.1rem}.top>div:last-child{flex:1;min-width:0}
.ring{flex:none;width:8rem;height:8rem;border-radius:50%;display:grid;place-items:center;background:conic-gradient(var(--fill) calc(var(--p)*1%),var(--line) 0)}
.ring span{width:6.2rem;height:6.2rem;border-radius:50%;background:var(--card);display:grid;place-items:center;font-size:1.35rem;font-weight:800;color:var(--title)}
@media(max-width:26rem){.top{flex-direction:column;text-align:center}.top>div:last-child{width:100%}}
h2{font-size:.9rem;font-weight:500;color:var(--muted);margin:0}
.head{display:block;font-size:1.2rem;line-height:1.35;color:var(--title);margin:.35rem 0}
.bar{position:relative;height:10px;background:var(--line);border-radius:99px;margin:.7rem 0 .4rem}
.bar i{display:block;height:100%;background:linear-gradient(90deg,var(--fill),var(--fill2));border-radius:99px}
.bar u{position:absolute;top:-3px;bottom:-3px;width:2px;margin-left:-1px;background:var(--ink)}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:.5rem;margin-top:1rem}
.tiles div{background:var(--soft);border-radius:14px;padding:.65rem .7rem;min-width:0;overflow-wrap:anywhere}
.tiles span{display:block;color:var(--muted);font-size:.8rem}.tiles b{font-size:clamp(.8rem,3.6vw,1rem)}
.short{color:var(--short)}.ok{color:var(--ok)}p{margin:.4rem 0}
small{display:block;color:var(--muted);font-size:.78rem;margin-top:.5rem}
dl{margin:.8rem 0 0}dl div{display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 .5rem;border-bottom:1px solid var(--line);padding:.4rem 0}
dt{color:var(--muted)}dd{margin:0;font-weight:600}dd span{font-weight:400;color:var(--muted)}
details{margin-top:.9rem;border-top:1px solid var(--line);padding-top:.7rem}summary{cursor:pointer;font-weight:600;color:var(--title)}
ul{list-style:none;padding:0;margin:.5rem 0 0}li{background:var(--soft);border-radius:14px;padding:.65rem .8rem;margin-top:.45rem}
li div{display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 .75rem}em{font-style:normal;font-weight:600}li small{margin-top:.2rem}
`;
const kurang = (n, target, paid) => Math.max(0, Math.ceil((n * target) / 100 - 1e-9) - paid);
const status = (ok, text) => `<em class="${ok ? "ok" : "short"}">${text}</em>`;
const baris = (nama, hasilBp, rincian) => `<li><div><strong>${esc(nama)}</strong>${hasilBp}</div><small>${rincian}</small></li>`;
const dropdown = (id, isi) => `<details data-k="${id}"><summary>Lihat per BP</summary>${isi}</details>`;
const KIRIM_ULANG = "<p>Rincian BP belum ada. Kirim ulang filenya lewat WhatsApp.</p>";

function card(title, ratio, ok, pct, headline, tiles, note, mark, extra = "") {
  const lebar = Math.min(ratio, 100);
  const kotak = tiles.map(([nama, nilai, kelas = ""]) => `<div><span>${nama}</span><b class="${kelas}">${nilai}</b></div>`).join("");
  return `<section><div class="top"><div class="ring" style="--p:${lebar}"><span>${pct}</span></div><div><h2>${title}</h2><strong class="head">${headline}</strong><div class="bar"><i style="width:${lebar}%"></i>${mark ? `<u style="left:${mark}%"></u>` : ""}</div><small>${mark ? "Bar: pencapaian terhadap total base. Garis: target." : "Bar: pencapaian terhadap target."}</small></div></div><div class="tiles">${kotak}</div><small>${note}</small>${extra}</section>`;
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
    return baris(v.nama,
      !v.t ? "<em>Tanpa target disb</em>" : status(c.rp >= v.t, c.rp >= v.t ? "Target tercapai" : "Kurang " + rp(v.t - c.rp)),
      `${v.t ? `${persen((c.rp / v.t) * 100)}: ${rp(c.rp)} dari ${rp(v.t)}` : `${rp(c.rp)} tercapai`} (${c.n} pinjaman)<br>Cair ${rp(v.cair.rp)} (${v.cair.n}), menunggu cair ${rp(v.tunggu.rp)} (${v.tunggu.n}), gagal ${rp(v.gagal.rp)} (${v.gagal.n})`);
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
    `<ul>${list.map((v) => baris(v.nama, status(!v.gap, v.gap ? `Kurang ${v.gap} loan` : "Target tercapai"),
      `${persen(v.n ? (v.paid / v.n) * 100 : 0)}: ${v.paid} dari ${v.n} loan bayar. Restruktur dikeluarkan: ${v.restru}`)).join("")}</ul>`;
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
    : card("Disbursement", t ? (c / t) * 100 : 0, t && c >= t,
      t ? persen((c / t) * 100) : "-",
      t ? `Tercapai ${persen((c / t) * 100)} dari target 100%` : "Target belum diisi. Ketik di WhatsApp: target disb 800jt",
      [["Tercapai", rp(c)], ["Target", t ? rp(t) : "Belum diisi"],
        ["Kurang", !t ? "-" : c >= t ? "Target tercapai" : rp(t - c), t && c >= t ? "ok" : "short"]],
      `${esc(k.periode)}, diperbarui ${at(k)}`, undefined,
      `<dl>${[["Cair", k.cair], ["Menunggu cair", k.tunggu], ["Gagal", k.gagal]]
        .map(([nama, v]) => `<div><dt>${nama}</dt><dd>${rp(v.rp)} <span>(${v.n})</span></dd></div>`).join("")}</dl>` + dropdown("disb", bpDisb(k, t)));
  let repayment = "";
  for (const def of GROUPS) {
    const g = gabung(s, def);
    repayment += !g
      ? `<section><h2>Repayment ${def[0]}</h2><p>Belum ada file. Target ${persen(def[1])}.</p></section>`
      : card("Repayment " + g.name, g.pct, !g.gap, persen(g.pct),
        `Tercapai ${persen(g.pct)} dari target ${persen(g.target)}`,
        [["Tercapai", `${g.paid} loan`], ["Target", persen(g.target)],
          ["Kurang", g.gap ? `${g.gap} loan` : "Target tercapai", g.gap ? "short" : "ok"]],
        `${g.paid} dari ${g.n} loan bayar. Restruktur dikeluarkan: ${g.restru}${kurangFile(g).replace("\n", "<br>")}<br>` +
        [...new Set(g.files.map((d) => `${esc(d.periode)}, diperbarui ${at(d)}`))].join("<br>"), g.target, dropdown(g.name, bpRepayment(g.files, g.target)));
  }
  return `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${TITLE}</title><style>${CSS}</style><header><div><h1>${TITLE}</h1><p>Growth &amp; Quality</p><nav><button type="button" data-tab="disb">Disbursement</button><button type="button" data-tab="repayment">Repayment</button></nav></div></header><main><div id="tab-disb">${disb}</div><div id="tab-repayment" hidden>${repayment}</div></main><script>${SCRIPT}</script></html>`;
}
