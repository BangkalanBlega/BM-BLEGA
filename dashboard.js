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
const yes = (v) => String(v).trim().toLowerCase() === "yes";
// Kolom opsional untuk daftar mitra. Kalau tidak ada di file, halaman menulis bahwa datanya kurang.
const NAMA_KOL = ["customer_name", "nama_nasabah", "nama_mitra", "nama", "customer_fullname", "client_name"];
const KURANG_KOL = ["kurang_bayar", "kekurangan_bayar", "underpayment_amount", "underpayment", "tunggakan"];
const pilih = (head, names) => { const i = names.map((n) => head.indexOf(n)).find((x) => x >= 0); return i ?? -1; };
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
  const hitung = (list) => {
    const aktif = list.filter((r) => !yes(r[x])); // loan restruktur dibuang
    return { n: aktif.length, paid: aktif.filter((r) => yes(r[p])).length, restru: list.length - aktif.length };
  };
  return { ...hitung(rows), bp: perBp(rows, head.indexOf("agent_fullname"), hitung) };
}
// Rincian per loan untuk daftar mitra (hanya file repayment). Nama dan kurang bayar diisi kalau kolomnya ada.
function loans(type, { header, rows }) {
  if (!groupOf(type)) return null;
  const head = header.map(norm);
  const p = head.indexOf("payment_min_1x"), x = head.indexOf("is_loan_restructured");
  const b = head.indexOf("agent_fullname"), id = head.indexOf("loan_id");
  const iNama = pilih(head, NAMA_KOL), iKurang = pilih(head, KURANG_KOL);
  return rows.map((r, i) => ({
    bp: b < 0 ? "Tanpa nama" : rapi(r[b]) || "Tanpa nama",
    id: id < 0 ? String(i + 1) : String(r[id]),
    nama: iNama < 0 ? "" : rapi(r[iNama]),
    paid: yes(r[p]),
    restru: yes(r[x]),
    kurang: iKurang < 0 ? null : num(r[iKurang]),
  }));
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
  (s.data ??= {})[type] = { ...r, loans: loans(type, data), periode: i < 0 ? "" : String(data.rows[0][i]), at: Date.now() };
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
:root{color-scheme:light;--bg:#eef4f3;--card:#fff;--ink:#0f2d2a;--muted:#5d7470;--line:#dce7e5;--head:#0f4a44;--brand:#0f4a44;--fill:linear-gradient(90deg,#0f4a44,#2a8a7c);--ok:#127a55;--short:#b0480a}
*{box-sizing:border-box}
body{margin:0 auto;max-width:46rem;padding:0 0 2rem;background:var(--bg);color:var(--ink);font:14px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-variant-numeric:tabular-nums}
header{background:var(--head);color:#fff;padding:1.5rem 1.25rem 3.5rem;border-radius:0 0 24px 24px}
h1{font-size:1.35rem;line-height:1.3;margin:0}header p{margin:.2rem 0 0;font-size:.9rem;opacity:.8}
nav{position:relative;display:flex;gap:.3rem;margin:-2.5rem .75rem .75rem;background:var(--card);border-radius:99px;padding:.3rem;box-shadow:0 6px 18px rgba(15,74,68,.15)}
nav button{flex:1;border:0;border-radius:99px;padding:.55rem;background:none;color:var(--muted);font:600 .9rem system-ui,sans-serif;cursor:pointer}
nav button[aria-selected=true]{background:var(--fill);color:#fff}
main{margin:0 .75rem}main>div:not([hidden]){display:grid;gap:.75rem}
section{background:var(--card);border-radius:18px;padding:1rem;box-shadow:0 4px 14px rgba(15,74,68,.08)}
.top{display:flex;justify-content:space-between;align-items:center;gap:.75rem}
h2{font-size:.85rem;font-weight:600;color:var(--muted);margin:0 0 .25rem}
h3{font-size:.8rem;font-weight:600;color:var(--muted);margin:.7rem 0 0}
b{display:block;font-size:1.2rem;line-height:1.3}.short{color:var(--short)}.ok{color:var(--ok)}
.ring{width:72px;height:72px;flex:none}.rt{fill:none;stroke:var(--line);stroke-width:7}.rv{fill:none;stroke:var(--brand);stroke-width:7;stroke-linecap:round}.rv.ok{stroke:var(--ok)}
.ring text{font-size:13px;font-weight:700;fill:var(--ink)}
.bar{position:relative;height:8px;background:var(--line);border-radius:99px;margin:.7rem 0}
.bar i{display:block;height:100%;background:var(--fill);border-radius:99px}
.bar u{position:absolute;top:-3px;bottom:-3px;width:2px;margin-left:-1px;background:var(--ink)}
p{margin:.4rem 0}small{display:block;color:var(--muted);font-size:.75rem;margin-top:.5rem}
dl{margin:.6rem 0 0}dl div{display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 .5rem;border:1px solid var(--line);border-radius:10px;padding:.3rem .6rem;margin-top:.3rem;font-size:.8rem}
dt{color:var(--muted)}dd{margin:0;font-weight:600}dd span{font-weight:400;color:var(--muted)}
details{margin-top:.7rem;border-top:1px solid var(--line);padding-top:.5rem}summary{cursor:pointer;font-weight:600}
ul,ol{list-style:none;padding:0;margin:.4rem 0 0}li{border:1px solid var(--line);border-radius:12px;padding:.55rem .7rem;margin-top:.4rem}
.row{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:0 .75rem}
li span{color:var(--muted);font-size:.8rem}em{font-style:normal;font-weight:600}
`;
const kurang = (n, target, paid) => Math.max(0, Math.ceil((n * target) / 100 - 1e-9) - paid);
const status = (ok, text) => `<em class="${ok ? "ok" : "short"}">${text}</em>`;
const ring = (pct, ok) => {
  const v = Math.min(Math.max(pct, 0), 100), r = 28, c = 2 * Math.PI * r;
  return `<svg class="ring" viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="${r}" class="rt"/><circle cx="36" cy="36" r="${r}" class="rv${ok ? " ok" : ""}" stroke-dasharray="${((v / 100) * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 36 36)"/><text x="36" y="41" text-anchor="middle">${Math.round(v)}%</text></svg>`;
};
const baris = (nama, hasilBp, rincian) => `<li><div class="row"><strong>${esc(nama)}</strong>${hasilBp}</div><small>${rincian}</small></li>`;
const dropdown = (id, isi) => `<details data-k="${esc(id)}"><summary>Lihat per BP</summary>${isi}</details>`;
const KIRIM_ULANG = "<p>Rincian BP belum ada. Kirim ulang filenya lewat WhatsApp.</p>";
const namaLoan = (l) => esc(l.nama || `Loan ${l.id}`);
const nominal = (l) => (l.kurang === null ? "nominal belum ada di file" : `kurang bayar ${rp(l.kurang)}`);
// Urut kurang bayar terbesar dulu
const urut = (a, b) => (b.kurang ?? 0) - (a.kurang ?? 0) || String(a.nama || a.id).localeCompare(String(b.nama || b.id), "id");

function card(title, pct, ok, head, detail, note, mark, extra = "") {
  return `<section><div class="top"><div><h2>${title}</h2><b class="${ok ? "ok" : "short"}">${head}</b></div>${ring(pct, ok)}</div><div class="bar"><i style="width:${Math.min(Math.max(pct, 0), 100)}%"></i>${mark ? `<u style="left:${mark}%"></u>` : ""}</div><p>${detail}</p><small>${note}</small>${extra}</section>`;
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
  // Urut dari kekurangan terbesar; BP tanpa target di bawah
  const kurangBp = (v) => (v.t ? Math.max(0, v.t - capaiDisb(v).rp) : -1);
  semua.sort((a, b) => kurangBp(b) - kurangBp(a));
  return `<ul>${semua.map((v) => {
    const c = capaiDisb(v), pct = v.t ? (c.rp / v.t) * 100 : 0;
    return baris(v.nama,
      !v.t ? "<em>Tanpa target disb</em>" : status(c.rp >= v.t, c.rp >= v.t ? "Target tercapai" : "Kurang " + rp(v.t - c.rp)),
      `${v.t ? `${persen(pct)} dari target ${rp(v.t)}<br>Tercapai ${rp(c.rp)} (${c.n} pinjaman)` : `${rp(c.rp)} tercapai (${c.n} pinjaman)`}<br>Cair ${rp(v.cair.rp)} (${v.cair.n}), menunggu cair ${rp(v.tunggu.rp)} (${v.tunggu.n}), gagal ${rp(v.gagal.rp)} (${v.gagal.n})`);
  }).join("")}</ul>`;
}

const mitraList = (judul, daftar, belum) => !daftar.length ? "" :
  `<h3>${judul} (${daftar.length})</h3><ul>${daftar.map((l) => `<li><div class="row"><strong>${namaLoan(l)}</strong>${belum ? `<em class="short">${nominal(l)}</em>` : ""}</div></li>`).join("")}</ul>`;

function bpItem(v, target, id, daftar) {
  const belum = daftar.filter((l) => !l.paid).sort(urut);
  const lunas = daftar.filter((l) => l.paid);
  return `<li><details data-k="bp-${esc(id)}"><summary><span class="row"><strong>${esc(v.nama)}</strong>${status(!v.gap, v.gap ? `Kurang ${v.gap} loan` : "Target tercapai")}</span><small>${persen(v.n ? (v.paid / v.n) * 100 : 0)} dari target ${persen(target)} · ${v.paid} dari ${v.n} loan bayar · restruktur dikeluarkan ${v.restru}</small></summary>${mitraList("Belum paid", belum, true)}${mitraList("Paid", lunas, false)}</details></li>`;
}

function bpRepayment(files, target, gid) {
  const m = new Map();
  for (const f of files) {
    for (const v of f.bp || []) {
      const o = m.get(kunci(v.nama)) || { nama: v.nama, n: 0, paid: 0, restru: 0 };
      o.n += v.n; o.paid += v.paid; o.restru += v.restru;
      m.set(kunci(v.nama), o);
    }
  }
  if (!m.size) return KIRIM_ULANG;
  const daftar = new Map();
  for (const f of files) {
    for (const l of f.loans || []) {
      if (l.restru) continue;
      const k = kunci(l.bp);
      if (!daftar.has(k)) daftar.set(k, []);
      daftar.get(k).push(l);
    }
  }
  // BP diurutkan dari kekurangan loan terbesar
  const list = [...m.values()].map((v) => ({ ...v, gap: kurang(v.n, target, v.paid) })).sort((a, b) => b.gap - a.gap);
  return (files.some((f) => !f.bp) ? "<p>Sebagian file belum punya rincian BP. Kirim ulang lewat WhatsApp.</p>" : "") +
    (files.some((f) => !f.loans) ? "<p>Sebagian file belum punya rincian mitra. Kirim ulang lewat WhatsApp.</p>" : "") +
    `<ul>${list.map((v, i) => bpItem(v, target, `${gid}-${i}`, daftar.get(kunci(v.nama)) || [])).join("")}</ul>`;
}

// Daftar mitra belum paid dari semua BP dan semua grup, urut kurang bayar terbesar lalu DPD terparah
function prioritas(s) {
  const daftar = [];
  GROUPS.forEach((g, sev) => g[2].forEach((t) => {
    for (const l of s.data?.[t]?.loans || []) if (!l.restru && !l.paid) daftar.push({ ...l, grup: g[0], sev });
  }));
  if (!daftar.length) return "";
  daftar.sort((a, b) => (b.kurang ?? 0) - (a.kurang ?? 0) || b.sev - a.sev);
  return `<section><h2>Prioritas kejar</h2><p>${daftar.length} loan belum paid di semua BP. 15 teratas:</p><ol>${daftar.slice(0, 15).map((l) => `<li><div class="row"><strong>${namaLoan(l)}</strong><span>${esc(l.bp)} · ${esc(l.grup)}</span></div><small>${nominal(l)}</small></li>`).join("")}</ol></section>`;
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
      !t ? "Target belum diisi" : c >= t ? "Target tercapai" : "Kurang " + rp(t - c),
      t ? `${persen((c / t) * 100)} dari target ${rp(t)}<br>Tercapai ${rp(c)}` : `${rp(c)} tercapai. Ketik di WhatsApp: target disb 800jt`,
      `${esc(k.periode)}, diperbarui ${at(k)}`, undefined,
      `<dl>${[["Cair", k.cair], ["Menunggu cair", k.tunggu], ["Gagal", k.gagal]]
        .map(([nama, v]) => `<div><dt>${nama}</dt><dd>${rp(v.rp)} <span>(${v.n})</span></dd></div>`).join("")}</dl>` + dropdown("disb", bpDisb(k, t)));
  let repayment = "";
  for (const def of GROUPS) {
    const g = gabung(s, def);
    repayment += !g
      ? `<section><h2>Repayment ${def[0]}</h2><p>Belum ada file. Target ${persen(def[1])}.</p></section>`
      : card("Repayment " + g.name, g.pct, !g.gap, hasil(g),
        `${persen(g.pct)} dari target ${persen(g.target)}<br>Bayar ${g.paid} dari ${g.n} loan`,
        `Restruktur dikeluarkan: ${g.restru}${kurangFile(g).replace("\n", "<br>")}<br>` +
        [...new Set(g.files.map((d) => `${esc(d.periode)}, diperbarui ${at(d)}`))].join("<br>"), g.target, dropdown(g.name, bpRepayment(g.files, g.target, g.name)));
  }
  const semuaLoan = GROUPS.flatMap((g) => g[2].flatMap((t) => s.data?.[t]?.loans || []));
  const catatan = [
    semuaLoan.length && semuaLoan.every((l) => !l.nama) ? "Nama mitra tidak ada di file (kolom nama tidak ditemukan), jadi yang tampil nomor loan." : "",
    semuaLoan.length && semuaLoan.every((l) => l.kurang === null) ? "Nominal kurang bayar tidak ada di file (kolom kurang bayar tidak ditemukan)." : "",
  ].filter(Boolean).map((x) => `<p>${x}</p>`).join("");
  repayment = catatan + repayment + prioritas(s);
  return `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${TITLE}</title><style>${CSS}</style><header><h1>${TITLE}</h1><p>Growth &amp; Quality</p></header><nav><button type="button" data-tab="disb">Disbursement</button><button type="button" data-tab="repayment">Repayment</button></nav><main><div id="tab-disb">${disb}</div><div id="tab-repayment" hidden>${repayment}</div></main><script>${SCRIPT}</script></html>`;
}

