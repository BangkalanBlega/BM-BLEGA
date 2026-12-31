// Ringkasan pencapaian + halaman /dashboard. Data disimpan di volume Railway.
import fs from "node:fs";
import crypto from "node:crypto";
import { norm } from "./lib.js";
const FILE = process.env.DASHBOARD_FILE || "/app/data/dashboard.json";
// [nama, target %, jenis file yang digabung]
const GROUPS = [["Current", 98.5, ["current"]], ["DPD 1-30", 55, ["dpd1_30"]], ["DPD 31-90", 13, ["dpd31_60", "dpd61_90"]]];
const groupOf = (type) => GROUPS.find((g) => g[2].includes(type));
const persen = (v) => v.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%";
// target di atas jadi bawaan; yang diketik lewat WhatsApp (s.target) menggantikannya
const BAWAAN = GROUPS.map((g) => g[1]);
const load = () => {
  let s;
  try { s = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { s = {}; }
  GROUPS.forEach((g, i) => (g[1] = s.target?.[g[0]] ?? BAWAAN[i]));
  return s;
};
const save = (s) => fs.writeFileSync(FILE, JSON.stringify(s));
const num = (v) => Number(String(v ?? "").replace(/,/g, "")) || 0;
const rp = (n) => "Rp " + Math.round(n).toLocaleString("id-ID");
const esc = (v) => String(v).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
// BP yang punya target disb; target cabang dibagi rata ke mereka
const BP_DISB = ["Eko Nurcahyo", "Ismail Ismail", "Muyassaroh Muyassaroh"];
// urutan BP di semua tab; nama lain ditaruh di belakang menurut abjad
const URUTAN_BP = ["Eko Nurcahyo", "Ismail Ismail", "Muyassaroh Muyassaroh", "Wisnu Aji Wahmi"];
const posisiBp = (nama) => { const i = URUTAN_BP.findIndex((n) => kunci(n) === kunci(nama)); return i < 0 ? URUTAN_BP.length : i; };
const urutBp = (a, b) => posisiBp(a.nama) - posisiBp(b.nama) || a.nama.localeCompare(b.nama);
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

// Nama kolom yang mungkin dipakai di file. Tambahkan di sini kalau nama kolom Anda beda.
const KOLOM_MITRA = ["borrower_name", "client_name", "customer_name", "nama_mitra", "mitra_name", "nama_borrower", "nama_nasabah", "borrower_fullname", "mitra", "nama"];
const KOLOM_KURANG = ["kurang_bayar", "overdue_amount", "total_overdue", "amount_overdue"];
const KOLOM_ANGSURAN = ["angsuran", "nominal_angsuran", "total_angsuran", "installment", "installment_amount", "weekly_installment", "cicilan", "installment_due", "repayment_amount", "amount_due", "total_due"];
const KOLOM_BAYAR = ["nominal_bayar", "jumlah_bayar", "total_bayar", "paid_amount", "amount_paid", "total_paid", "payment_amount", "total_payment"];
const KOLOM_CABANG = ["branch_name", "branch", "nama_branch", "cabang", "nama_cabang", "point_name", "nama_point"];
const KOLOM_CUST = ["customer_number", "cust_number", "customer_no", "cust_no", "nomor_customer", "no_customer", "customernumber", "customer_id"];
const KOLOM_TAGIHAN = ["tunggakan", "tagihan", "total_tagihan", "sisa_tagihan", "jumlah_tagihan", "nominal_tagihan", "outstanding_tagihan", "bill_amount", "billing_amount"];
const CABANG = /blega|^\s*918\s*$/i; // 918 = kode Branch di Ops Report
// semua file repayment hanya dihitung cabang Blega
const HANYA_BLEGA = ["current", "dpd1_30", "dpd31_60", "dpd61_90"];
const noCust = (v) => kunci(v).replace(/^'+/, "").replace(/\.0+$/, "").replace(/^0+/, "");
// tagihan 0 = "0", "0.00", "Rp 0", "-". Sel kosong tidak dianggap 0.
const nol = (v) => /^(-|0+)$/.test(rapi(v).replace(/rp|[\s.,]/gi, ""));
const restruktur = (v) => /^(yes|y|ya|true|1)$/i.test(String(v ?? "").trim());
// Kolom tanggal approve UK, mis. tgl_approve_uk, tanggal_approval_uk, uk_approved_date
const kolomApproveUk = (head) => {
  const i = head.findIndex((h) => /approv\w*uk|uk\w*approv/.test(h) && /tgl|tanggal|date|waktu|_at$/.test(h));
  return i >= 0 ? i : head.indexOf("approve_uk");
};
// Penanda New / Subsequent di file KP Daily
const kolomJenis = (head) => head.indexOf("kategori_cycle");
const jenisLoan = (v) => {
  const t = String(v ?? "").trim().toLowerCase();
  if (/sub|repeat|lanjut|lama/.test(t)) return "sub";
  if (/new|baru/.test(t)) return "baru";
  const angka = t.match(/^(?:(?:cycle|siklus)\D*)?(\d+)(?:\.0+)?$/);
  if (angka && +angka[1] > 0) return +angka[1] === 1 ? "baru" : "sub";
  return "lain";
};
// Kolom hari pelayanan: schedule_day (current dan DPD); nama lain sebagai cadangan
const kolomHari = (head) => {
  const i = head.findIndex((h) => /^schedule[\s_]*day$/.test(h));
  return i >= 0 ? i : head.findIndex((h) => /^hari$|hari[\s_]*(pe)?layan|hari[\s_]*(kumpul|pkm|pertemuan)|(meeting|service|collection)[\s_]*day/.test(h));
};
const URUTAN_HARI = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];
const INGGRIS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const namaHari = (v) => {
  const t = kunci(v).replace("'", "");
  const i = URUTAN_HARI.findIndex((h, n) => t === h.toLowerCase() || t === INGGRIS[n]);
  return i >= 0 ? URUTAN_HARI[i] : rapi(v);
};
const cari = (head, daftar) => daftar.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1;
const iso = (d) => d.toISOString().slice(0, 10);
const hariIni = () => iso(new Date(Date.now() + 7 * 3600e3)); // WIB
// Terima yyyy-mm-dd, dd/mm/yyyy, angka Excel, atau "29 Dec 2026"
function tanggal(v) {
  const t = rapi(v);
  let m;
  if (!t) return "";
  if ((m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  if ((m = t.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/))) {
    let [, d, b] = m;
    if (+b > 12) [d, b] = [b, d];
    return `${m[3]}-${b.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  if (/^\d{5}(\.\d+)?$/.test(t)) return iso(new Date((Number(t) - 25569) * 86400e3));
  const d = new Date(t + " UTC");
  return isNaN(d) ? "" : iso(d);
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
    const d = kolomApproveUk(head);
    let uk = null;
    if (d >= 0) {
      const m = new Map();
      for (const r of rows) {
        // hanya sudah cair dan menunggu pencairan
        if (!["sudah cair", "menunggu pencairan"].includes(String(r[s]).trim().toLowerCase())) continue;
        const tgl = tanggal(r[d]);
        if (!m.has(tgl)) m.set(tgl, []);
        m.get(tgl).push(r);
      }
      const b = head.indexOf("bp");
      uk = [...m].map(([tgl, list]) => ({ tgl, ...hitung(list), bp: perBp(list, b, hitung) }));
    }
    const j = kolomJenis(head), bpi = head.indexOf("bp");
    const asing = new Set();
    const rekap = (list) => {
      const h = { baru: { n: 0, rp: 0 }, sub: { n: 0, rp: 0 }, lain: { n: 0, rp: 0 } };
      for (const r of list) {
        if (!["sudah cair", "menunggu pencairan"].includes(String(r[s]).trim().toLowerCase())) continue;
        const x = jenisLoan(r[j]);
        if (x === "lain") asing.add(rapi(r[j]) || "(kosong)");
        const o = h[x];
        o.n++; o.rp += num(r[p]);
      }
      return h;
    };
    const jenis = j < 0 ? { kolom: head } : { total: rekap(rows), bp: perBp(rows, bpi, rekap), asing: [...asing].slice(0, 8) };
    return { ...hitung(rows), jenis, uk, kolom: uk ? undefined : head, bp: perBp(rows, head.indexOf("bp"), hitung) };
  }
  if (/ops/i.test(type)) {
    const c = cari(head, KOLOM_CUST), tg = cari(head, KOLOM_TAGIHAN);
    if (c < 0 || tg < 0) throw new Error(`Kolom ${c < 0 ? "customer number" : "tagihan"} tidak ada di Ops Report. Kolom di file: ${head.join(", ")}`);
    // satu customer bisa punya banyak baris: paid hanya kalau semua tagihannya 0
    const ops = {}, namaOps = {};
    const nm = cari(head, KOLOM_MITRA);
    for (const r of rows) {
      const no = noCust(r[c]);
      if (!no) continue;
      ops[no] = (ops[no] ?? true) && nol(r[tg]);
      // untuk menjelaskan loan yang tidak ketemu: nama sama tapi nomornya beda
      if (nm >= 0) (namaOps["n:" + kunci(r[nm])] ??= new Set()).add(rapi(r[c]));
    }
    return { ops, namaOps: Object.fromEntries(Object.entries(namaOps).map(([k, v]) => [k, [...v]])) };
  }
  if (!groupOf(type)) return null;
  let luar = 0, cabangInfo = "";
  if (HANYA_BLEGA.includes(type)) {
    const c = cari(head, KOLOM_CABANG);
    const blega = c < 0 ? [] : rows.filter((r) => CABANG.test(r[c]));
    if (blega.length) { luar = rows.length - blega.length; rows = blega; }
    else cabangInfo = c < 0 ? `Kolom cabang tidak ditemukan, semua cabang masih terhitung. Kolom di file: ${head.join(", ")}`
      : `Tidak ada baris cabang Blega di kolom ${head[c]}, semua cabang masih terhitung.`;
  }
  const p = col("payment_min_1x"), x = col("is_loan_restructured");
  const yes = (v) => String(v).trim().toLowerCase() === "yes";
  const hitung = (list) => {
    const aktif = list.filter((r) => !restruktur(r[x])); // loan restruktur dibuang
    return { n: aktif.length, paid: aktif.filter((r) => yes(r[p])).length, restru: list.length - aktif.length };
  };
  const nm = cari(head, KOLOM_MITRA), ag = head.indexOf("agent_fullname");
  const ka = cari(head, KOLOM_ANGSURAN), kby = cari(head, KOLOM_BAYAR), kb = cari(head, KOLOM_KURANG);
  const isi = (r, i) => (i < 0 || rapi(r[i]) === "" ? null : num(String(r[i]).replace(/rp|\s/gi, "")));
  const hr = kolomHari(head);
  const mj = head.findIndex((h) => /^group[\s_]*name$/.test(h));
  // [nama, BP, status, angsuran, dibayar, kurang, hari, majelis]; null = tidak ada di file
  const mitra = nm < 0 ? null : rows.filter((r) => !restruktur(r[x])).map((r) => {
    const angsuran = isi(r, ka);
    let bayar = isi(r, kby), sisa = isi(r, kb);
    if (bayar === null && angsuran !== null && sisa !== null) bayar = Math.max(0, angsuran - sisa);
    if (sisa === null && angsuran !== null && bayar !== null) sisa = Math.max(0, angsuran - bayar);
    let st = yes(r[p]) ? "Bayar" : "Belum";
    if (bayar > 0 && sisa > 0) st = "Kurang Bayar";
    // tanpa kolom nominal bayar: yang belum bayar harus dikejar penuh
    if (sisa === null && st === "Belum") sisa = angsuran;
    return [rapi(r[nm]) || "Tanpa nama", (ag >= 0 && rapi(r[ag])) || "Tanpa nama", st, angsuran, bayar, sisa, hr < 0 ? "" : namaHari(r[hr]), mj < 0 ? "" : rapi(r[mj])];
  });
  const perluKolom = nm < 0 || ka < 0 || (kby < 0 && kb < 0);
  // nomor customer loan current, untuk dicocokkan dengan Ops Report
  let cust, custKolom, custDari;
  if (type === "current") {
    const c = cari(head, KOLOM_CUST);
    if (c < 0) custKolom = head;
    else {
      custDari = header[c];
      // [kunci customer number, BP, nama mitra, customer number asli, lunas]
      // lunas: di current sudah bayar (yes) dan loan_state CLOSED, dihitung paid walau tidak ada di Ops Report
      const ls = head.indexOf("loan_state");
      cust = rows.filter((r) => !restruktur(r[x])).map((r) => [noCust(r[c]), (ag >= 0 && rapi(r[ag])) || "Tanpa nama", (nm >= 0 && rapi(r[nm])) || "Tanpa nama", rapi(r[c]), ls >= 0 && yes(r[p]) && kunci(r[ls]) === "closed"]);
    }
  }
  return { ...hitung(rows), luar, cabangInfo, cust, custKolom, custDari, mitra, kolom: perluKolom ? head : undefined, bp: perBp(rows, ag, hitung) };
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
    catatan: ada.filter((t) => HANYA_BLEGA.includes(t)).map((t) => {
      const d = s.data[t];
      const nama = label[t] ? "DPD " + label[t] : GROUPS.find((x) => x[2].includes(t))[0];
      if (d.luar === undefined) return `${nama}: kirim ulang filenya supaya hanya cabang Blega yang dihitung.`;
      return `${nama}: ${d.n} loan (cabang lain dikeluarkan: ${d.luar})${d.cabangInfo ? ". " + d.cabangInfo : ""}`;
    }),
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
  (s.data ??= {})[r.ops ? "opsReport" : type] = { ...r, periode: i < 0 ? "" : String(data.rows[0][i]), at: Date.now() };
  // arsip per periode supaya trend bulanan tetap ada setelah ganti bulan
  if (type === "kpDaily" && r.uk) (s.arsipUK ??= {})[s.data[type].periode] = r.uk;
  save(s);
  if (r.ops) return `Ops Report tersimpan: ${Object.keys(r.ops).length} customer`;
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
  // contoh: target current 98% / target 1-30 55% / target 31-90 13%
  const p = t.match(/^target\s+(?:dpd\s*)?(current|1\s*-\s*30|31\s*-\s*90)\s+(\d+(?:[.,]\d+)?)\s*%?$/);
  if (p) {
    const nama = p[1] === "current" ? "Current" : "DPD " + p[1].replace(/\s/g, "");
    const value = Number(p[2].replace(",", "."));
    if (!(value > 0 && value <= 100)) return "Target harus di atas 0 sampai 100%. Contoh: target current 98%";
    const s = load();
    (s.target ??= {})[nama] = value;
    save(s);
    return `Target ${nama} disimpan: ${persen(value)}`;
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
const TITLE = "AMARTHA BUSINESS MANAGEMENT";
// ikon menu samping
const ikon = (d) => `<svg class="ik" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const MENU = [["summary", "Summary", "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"], ["disb", "Disbursement", "M3 7h18v10H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z"], ["repayment", "Repayment", "M5 12.5l4.5 4.5L19 7.5"], ["simulasi", "Forecast", "M4 17l5-5 4 4 7-8M15 8h5v5"]];
// siluet karapan sapi Madura: sepasang sapi berlari menarik kaleles beserta jokinya
function karapan() {
  const sapi = `<path d="M150 92C165 78 190 84 212 86C232 86 245 66 265 68C280 70 290 82 304 82L326 70C334 66 344 70 350 78L372 98C377 105 370 114 361 110L338 100C326 106 318 122 302 132C285 144 262 136 232 136C205 136 190 146 170 138C150 132 138 108 150 92Z"/><path d="M328 72C322 52 332 40 348 34C340 46 340 56 342 70ZM338 72C344 56 356 50 370 50C358 58 352 66 350 78ZM322 74L304 66L320 84Z"/><g class="kaki"><path d="M292 124L330 144L372 150M274 130L298 160L334 180M170 126L132 144L106 176M190 134L170 160L134 168"/><path d="M152 96C128 84 112 90 92 70"/></g>`;
  const pasangan = `<g class="jauh" transform="translate(26 -14)">${sapi}</g>${sapi}<g class="kaki"><path d="M262 92L62 160M10 182L110 146"/><path d="M78 100L98 124L86 152M78 100L66 126L48 162"/></g><path d="M70 104C76 80 94 62 116 62L128 74C112 80 100 92 92 110Z"/><circle cx="131" cy="56" r="12"/><path d="M121 50C106 40 92 44 82 36C90 54 106 60 122 60Z"/><g class="kaki"><path d="M116 72L142 90L168 92M112 70L106 40L132 14"/></g>`;
  // garis laju dan debu di belakang tiap pasangan
  const laju = `<g class="laju"><path d="M2 70H58M16 98H74M0 128H40"/></g><g class="jauh"><circle cx="34" cy="176" r="9"/><circle cx="14" cy="166" r="6"/><circle cx="58" cy="182" r="6"/></g>`;
  // digambar menghadap kanan lalu dicerminkan, supaya berlari ke kiri menuju judul
  const svg = (kelas, lebar, isi) => `<svg class="karapan ${kelas}" viewBox="0 0 ${lebar} 190" preserveAspectRatio="xMaxYMax meet" aria-hidden="true"><g transform="translate(${lebar} 0) scale(-1 1)">${isi}</g></svg>`;
  const di = (x, y, skala, isi) => `<g transform="translate(${x} ${y}) scale(${skala})">${isi}</g>`;
  return svg("hp", 410, pasangan) +
    svg("laptop", 1140, `<g class="jauh">${di(340, 30, 0.76, laju + pasangan)}</g>${di(0, 8, 0.94, laju + pasangan)}${di(720, 0, 1, laju + pasangan)}`);
}
const CSS = `
:root{color-scheme:light;--bg:#f1f2f4;--card:#fff;--ink:#10201f;--mute:#667675;--teal:#174c4a;--soft:#e3e9e8;--ok:#0f8a4b;--bad:#c4322b;--badbg:#fdeceb}
:root[data-theme=dark]{color-scheme:dark;--bg:#0f1817;--card:#182322;--ink:#eef4f3;--mute:#9bafad;--teal:#2a6f6b;--soft:#2b3a39;--ok:#4fd28c;--bad:#ff8a80;--badbg:#3a2321}
*{box-sizing:border-box;margin:0}
body{background:var(--bg);color:var(--ink);font:14px/1.45 "Inter Tight",system-ui,sans-serif;font-variant-numeric:tabular-nums;padding:14px}
.wrap{max-width:520px;margin:auto;display:grid;gap:10px}main>div:not([hidden]),[data-forecast]:not([hidden]){display:grid;gap:10px}
header,section,.tiles>div{background:var(--card);border-radius:16px;padding:16px;min-width:0}
h1{font-size:21px;line-height:1.2}h2{font-size:16px}
small,.mute{display:block;color:var(--mute);font-size:12px}
.skala button{border:0;border-radius:10px;padding:10px 4px;background:var(--soft);color:var(--ink);font:600 14px "Inter Tight",system-ui,sans-serif;cursor:pointer}
.skala button[aria-selected=true]{background:var(--teal);color:#fff}
.pct{font-size:36px;font-weight:700;line-height:1.05;letter-spacing:-.02em;margin:2px 0}
.gap{background:var(--badbg);color:var(--bad);border-radius:10px;padding:10px 12px;font-weight:700;font-size:14px;margin:12px 0 8px}
.gap.ok{background:var(--soft);color:var(--ok)}
.gap.kejar{background:#fff3d6;color:#9a5200}:root[data-theme=dark] .gap.kejar{background:#3a2e14;color:#ffc457}
.bar{position:relative;height:16px;margin:12px 0 6px;background:repeating-linear-gradient(90deg,var(--soft) 0 3px,transparent 3px 6px)}
.bar i{position:absolute;inset:0 auto 0 0;background:repeating-linear-gradient(90deg,var(--teal) 0 3px,transparent 3px 6px)}
.bar u{position:absolute;top:-4px;bottom:-4px;width:2px;background:var(--bad)}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.tiles>div{padding:12px 10px;overflow-wrap:anywhere}.tiles b{display:block;font-size:clamp(11px,3.2vw,13px)}
details{margin-top:12px;border-top:1px solid var(--soft);padding-top:12px}summary{cursor:pointer;font-weight:600}
ul{list-style:none;padding:0}li{padding:12px 0;border-bottom:1px solid var(--soft)}li:last-child{border:0;padding-bottom:0}
li>div:first-child{display:flex;justify-content:space-between;align-items:baseline;gap:8px}li>div:first-child>b{font-size:16px}
li .bar{height:8px;margin:6px 0}em{font-style:normal;font-weight:600}.short{color:var(--bad)}.ok{color:var(--ok)}
p{margin:6px 0}
.skala{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:10px 0}
.skala.dwi{grid-template-columns:1fr 1fr}.trio{display:grid;gap:10px}.seg{display:flex;align-items:center;gap:12px}.seg::after{content:"";flex:1;height:2px;background:var(--soft)}section>.dwi:only-child{margin:0}
.legenda{display:flex;gap:14px;font-size:12px;color:var(--mute)}.legenda i,.legenda s{display:inline-block;width:10px;height:10px;margin-right:4px;background:var(--teal)}.legenda s{background:#e0a030}
.majelis{margin-top:16px}.majelis>strong,.majelis>small{display:block}.majelis>small{margin-bottom:6px}details.m{margin-top:0;padding:10px 0;border-top:1px solid var(--soft)}details.m summary{display:flex;justify-content:space-between;gap:8px}.warn{color:#c77d0a}details.m summary span small{display:block}
.filter{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}label{display:grid;gap:4px;font-size:12px;color:var(--mute);min-width:0}
input,select{width:100%;min-width:0;padding:9px;border-radius:10px;border:1px solid var(--soft);background:var(--card);color:var(--ink);font:16px system-ui,sans-serif}
.isi{margin-top:10px}.full{grid-column:1/-1}
.duo{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0}.duo>div{background:var(--soft);border-radius:10px;padding:10px;overflow-wrap:anywhere}.duo b{display:block;font-size:16px}
.dua{display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:end}.dua .isi{margin:0}
.aksi{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.aksi button{border:1px solid var(--soft);border-radius:8px;padding:6px 10px;background:none;color:var(--ink);cursor:pointer}
header{position:relative;overflow:hidden;isolation:isolate;background:linear-gradient(180deg,#0b1514,#152422 55%,#1b302d);color:#fff;padding:10px 14px 14px}
h1,.cabang{line-height:1.2}header h1{font-size:17px}.tgl{margin-right:auto;font-size:12px}
.karapan{position:absolute;right:0;bottom:0;width:78%;height:auto;max-height:100%;z-index:-1;fill:#6fc5b5;opacity:.3;pointer-events:none}
.karapan .kaki{fill:none;stroke:#6fc5b5;stroke-width:8;stroke-linecap:round;stroke-linejoin:round}.karapan .jauh{opacity:.5}.karapan .laju{fill:none;stroke:#6fc5b5;stroke-width:4;stroke-linecap:round}.karapan.laptop{display:none}
header h1,header p{text-shadow:0 1px 6px rgba(0,0,0,.8)}
.cabang{margin:2px 0 0;font-size:12px;font-weight:700;color:#c3d3d1;text-transform:uppercase}
.moto{margin:4px 0 0;font-size:10px;color:#6fd0bd;font-weight:700;text-transform:uppercase}
.atas{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px}
#menu,#tutup{border:0;background:none;cursor:pointer;padding:6px;border-radius:8px;line-height:0;color:inherit}
#menu{border:1px solid rgba(255,255,255,.35)}
html[data-side=buka] #menu{visibility:hidden}
.ik{width:20px;height:20px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
aside{position:fixed;inset:0 auto 0 0;z-index:20;width:240px;max-width:82vw;overflow-y:auto;background:var(--card);border-right:1px solid var(--soft);padding:18px 12px;transform:translateX(-100%);visibility:hidden}
html[data-side=buka] aside{transform:none;visibility:visible}
.siap aside{transition:transform .2s,visibility .2s}
.merek{display:flex;justify-content:space-between;align-items:flex-start;gap:8px;padding:0 8px 16px}.merek b{display:block;font-size:17px}
nav{display:grid;gap:4px}
nav button{display:flex;align-items:center;gap:12px;width:100%;border:0;border-left:4px solid transparent;border-radius:10px;padding:12px 10px;background:none;color:var(--ink);text-align:left;font:600 14px "Inter Tight",system-ui,sans-serif;cursor:pointer}
nav button[aria-selected=true]{background:var(--soft);border-left-color:var(--teal)}
#tirai{display:none;position:fixed;inset:0;z-index:10;background:rgba(0,0,0,.5)}
html[data-side=buka] #tirai{display:block}
#tema{flex:none;display:grid;place-items:center;width:34px;height:34px;padding:0;border:1px solid rgba(255,255,255,.35);border-radius:50%;background:rgba(0,0,0,.35);color:#fff;cursor:pointer}
.kal-nav{display:flex;justify-content:space-between;align-items:center;margin:12px 0 6px}
.kal-nav button{border:0;border-radius:8px;width:36px;height:32px;background:var(--soft);color:var(--ink);font-size:20px;cursor:pointer}.kal-nav button:disabled{opacity:.35;cursor:default}
.kal{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin-bottom:8px;text-align:center;max-width:420px}
.kal b{font-size:12px;color:var(--mute);padding:4px 0}.kal .min{color:var(--bad)}
.kal button{border:1px solid var(--soft);border-radius:8px;min-height:36px;background:none;color:var(--ink);cursor:pointer}
.kal button[aria-pressed=true]{background:var(--teal);border-color:var(--teal);color:#fff}
.kal button:disabled{border-color:transparent;color:var(--mute);opacity:.45;cursor:default}
.grafik{display:flex;gap:6px;overflow-x:auto;margin-top:6px;padding-bottom:4px}
.grafik button{flex:1 0 52px;max-width:90px;border:0;border-radius:8px;padding:4px 2px;background:none;color:var(--ink);cursor:pointer}
.grafik button[aria-pressed=true]{background:var(--soft)}.grafik small{white-space:nowrap;font-size:11px}
.grafik span{display:flex;flex-direction:column;justify-content:flex-end;height:140px;margin:4px 10px}.grafik i{background:var(--teal)}.grafik s{background:#e0a030}
.grafik.mini span{height:70px}
.bpjudul{display:flex;justify-content:space-between;gap:8px;margin-top:14px;border-top:1px solid var(--soft);padding-top:10px}
.fd{display:grid;gap:14px;align-content:start}.fd>div{min-width:0}.fd .dua{margin-top:8px}
.bpf{display:grid;grid-template-columns:minmax(0,1fr) 110px;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid var(--soft);color:var(--ink);font-size:14px}
.bpf strong{display:block}.bpf.kepala{padding-top:0;color:var(--mute);font-size:12px}
@media(min-width:900px){
.trio{grid-template-columns:repeat(3,minmax(0,1fr));align-items:start}
body:has(#tab-summary:not([hidden])){padding-top:12px;padding-bottom:12px}
body:has(#tab-summary:not([hidden])) .wrap{gap:10px}
body:has(#tab-summary:not([hidden])) header{padding:8px 20px 10px}
body:has(#tab-summary:not([hidden])) .atas{margin-bottom:2px}
#tab-summary:not([hidden]){gap:8px}
#tab-summary section{padding:12px 18px}
#tab-summary .pct{font-size:32px;margin:0}
#tab-summary p{margin:2px 0}
#tab-summary .bar{height:12px;margin:8px 0 4px}
#tab-summary .gap{margin:6px 0;padding:6px 12px}
#tab-summary details{margin-top:8px;padding-top:8px}
#tab-summary li{padding:6px 0}#tab-summary li>div:empty{display:none}#tab-summary li .bar{margin:4px 0}
#tab-summary details ul{display:grid;grid-template-columns:1fr 1fr;column-gap:16px}#tab-summary details li{border:0;padding-bottom:0}
.rdisb section{display:grid;grid-template-columns:auto minmax(0,1fr) auto;grid-template-areas:"judul batang kurang" "pct batang kurang" "rinci batang waktu";column-gap:28px;align-items:center}
.rdisb h2{grid-area:judul}.rdisb .pct{grid-area:pct}.rdisb p.mute{grid-area:rinci}.rdisb .bar{grid-area:batang}.rdisb .gap{grid-area:kurang}.rdisb section>small{grid-area:waktu;text-align:right}
.fd{grid-template-columns:repeat(2,minmax(0,1fr));gap:40px;align-items:start}
body{padding:28px}.wrap{max-width:1180px;gap:16px}
header{padding:12px 20px 14px}header h1{font-size:22px}.tgl{font-size:13px}.karapan.hp{display:none}.karapan.laptop{display:block;width:64%}
html[data-side=buka] body{padding-left:268px}html[data-side=buka] #tirai{display:none}#tutup{display:block}
main>div:not([hidden]),[data-forecast]:not([hidden]),.tiles{gap:16px}section{padding:24px}
.tiles>div{padding:18px 20px}.tiles b{font-size:16px}
#tab-disb ul{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:32px}
#tab-disb .pct{font-size:44px}
}
@media(min-width:1100px){
#tab-repayment:not([hidden]){grid-template-columns:repeat(3,minmax(0,1fr));align-items:start}
}
@media(min-width:1100px){
[data-forecast=repay]:not([hidden]){grid-template-columns:repeat(3,minmax(0,1fr));align-items:start;gap:12px}
[data-forecast=repay] section{padding:16px}
[data-forecast=repay] .gap{margin:8px 0}
[data-forecast=repay] .isi{grid-template-columns:minmax(0,1fr) 76px;align-items:center;gap:8px;margin-top:6px}
[data-forecast=repay] input{padding:5px 8px}
body:has(#tab-simulasi:not([hidden]) [data-forecast=repay]:not([hidden])){padding-top:14px;padding-bottom:14px}
body:has(#tab-simulasi:not([hidden]) [data-forecast=repay]:not([hidden])) section:has([data-fc]){padding:10px 16px}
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
  return `<section><h2>${title}</h2>${isiKartu(ratio, ok, head, detail, note, mark, extra)}</section>`;
}
function isiKartu(ratio, ok, head, detail, note, mark, extra = "") {
  const pct = ratio === null ? "-" : persen(ratio);
  return `<div class="pct">${pct}</div><p class="mute">${detail}</p>${batang(ratio || 0, mark)}${mark ? `<small>Garis merah: target ${persen(mark)}</small>` : ""}<div class="gap ${ok ? "ok" : ""}">${head}</div><small>${note}</small>${extra}`;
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
  return `<ul>${semua.sort(urutBp).map((v) => {
    const c = capaiDisb(v);
    return baris(v.nama, v.t ? (c.rp / v.t) * 100 : null, undefined,
      !v.t ? "<em>Tanpa target disb</em>" : status(c.rp >= v.t, c.rp >= v.t ? "Target tercapai" : "Kurang " + rp(v.t - c.rp)),
      `${v.t ? `${rp(c.rp)} dari ${rp(v.t)}` : `${rp(c.rp)} tercapai`} (${c.n} pinjaman)<br>Cair ${rp(v.cair.rp)} (${v.cair.n}), menunggu cair ${rp(v.tunggu.rp)} (${v.tunggu.n}), gagal ${rp(v.gagal.rp)} (${v.gagal.n})`);
  }).join("")}</ul>`;
}

function kartuJenis(k) {
  const judul = "<h2>New dan Subsequent Loan</h2>";
  const j = k.jenis;
  if (!j) return `<section>${judul}<p>Kirim ulang file KP Daily lewat WhatsApp.</p></section>`;
  if (j.kolom) return `<section>${judul}<p class="short">Kolom kategori_cycle tidak ada. Kolom di file: ${esc(j.kolom.join(", "))}</p></section>`;
  const nama = [["baru", "New"], ["sub", "Subsequent"]];
  const kotak = nama.map(([x, label]) => `<div><small>${label}</small><b>${j.total[x].n} loan</b><small>${rp(j.total[x].rp)}</small></div>`).join("");
  const perBpnya = !j.bp ? "" : dropdown("jenis", `<ul>${[...j.bp].sort(urutBp).map((v) => `<li><div><strong>${esc(v.nama)}</strong></div><div>${nama.map(([x, label]) => `${label}: <strong>${v[x].n}</strong> loan, ${rp(v[x].rp)}`).join("<br>")}</div></li>`).join("")}</ul>`);
  const asing = j.total.lain.n ? `<p class="short">${j.total.lain.n} loan (${rp(j.total.lain.rp)}) belum masuk kelompok. Isi kategori_cycle: ${esc((j.asing || []).join(", "))}</p>` : "";
  return `<section>${judul}<div class="duo">${kotak}</div>${asing}<small>Hanya yang sudah cair dan menunggu pencairan.</small>${perBpnya}</section>`;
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
  const list = [...m.values()].map((v) => ({ ...v, gap: kurang(v.n, target, v.paid) })).sort(urutBp);
  return (files.some((f) => !f.bp) ? "<p>Sebagian file belum punya rincian BP. Kirim ulang lewat WhatsApp.</p>" : "") +
    `<ul>${list.map((v) => baris(v.nama, v.n ? (v.paid / v.n) * 100 : 0, target, status(!v.gap, v.gap ? `Kurang ${v.gap} loan` : "Target tercapai"),
      `${v.paid} dari ${v.n} loan bayar. Restruktur dikeluarkan: ${v.restru}`)).join("")}</ul>`;
}

// alasan sebuah loan current tidak ketemu di Ops Report
function sebab(no, nama, asli, ops) {
  if (!asli) return "Customer number kosong di file current.";
  if (/\de\+?\d/i.test(asli)) return "Customer number rusak jadi format ilmiah (contoh 2,3E+09). Ekspor ulang filenya.";
  const mirip = ops.namaOps?.["n:" + kunci(nama)];
  if (mirip) return `Nomor ini tidak ada di Ops Report, tapi ada nama yang sama dengan nomor ${mirip.join(", ")}. Cek apakah orangnya sama.`;
  return "Nomor dan namanya tidak ada di Ops Report.";
}
// Current dicocokkan dengan Ops Report lewat customer number
function currentVsOps(s, target) {
  const cur = s.data?.current, ops = s.data?.opsReport;
  if (!cur) return "<p>Belum ada file current.</p>";
  if (cur.custKolom) return `<p class="short">Kolom customer number tidak ada di file current. Kolom di file: ${esc(cur.custKolom.join(", "))}</p>`;
  if (!cur.cust) return "<p>Kirim ulang file current lewat WhatsApp.</p>";
  if (!ops) return "<p>Belum ada Ops Report. Kirim filenya lewat WhatsApp.</p>";
  const m = new Map();
  let paid = 0, tidakAda = 0;
  const hilang = [];
  let tutup = 0;
  for (const [no, nama, mitra, asli, lunas] of cur.cust) {
    const diOps = Object.hasOwn(ops.ops, no) ? ops.ops[no] : null;
    const st = lunas ? true : diOps;
    if (lunas && !diOps) tutup++;
    const o = m.get(kunci(nama)) || { nama, n: 0, paid: 0, tidakAda: 0 };
    o.n++;
    if (st) { o.paid++; paid++; }
    if (st === null) {
      o.tidakAda++; tidakAda++;
      if (mitra !== undefined) hilang.push(`<li><div><strong>${esc(mitra)}</strong></div><small>Customer number: ${esc(asli || "-")}, BP: ${esc(nama)}</small><small>${esc(sebab(no, mitra, asli, ops))}</small></li>`);
    }
    m.set(kunci(nama), o);
  }
  const n = cur.cust.length, gap = kurang(n, target, paid);
  const list = [...m.values()].map((v) => ({ ...v, gap: kurang(v.n, target, v.paid) })).sort(urutBp);
  const perBpnya = `<ul>${list.map((v) => baris(v.nama, (v.paid / v.n) * 100, target, status(!v.gap, v.gap ? `Kurang ${v.gap} loan` : "Target tercapai"),
    `${v.paid} paid, ${v.n - v.paid - v.tidakAda} belum paid, ${v.tidakAda} tidak ada di Ops Report`)).join("")}</ul>`;
  return isiKartu(n ? (paid / n) * 100 : 0, !gap, gap ? `Kurang ${gap} loan` : "Target tercapai",
    `${paid} paid, ${n - paid - tidakAda} belum paid, dari ${n} loan`,
    `Current diperbarui ${waktu(cur)}<br>Ops Report diperbarui ${waktu(ops)}`,
    target, dropdown("CurrentOps", perBpnya) + (!tidakAda ? "" : `<details data-k="hilang"><summary>Loan tidak ditemukan (${tidakAda})</summary>` +
      (hilang.length ? `<small>Dicocokkan dari kolom "${esc(cur.custDari)}" di file current.</small><ul>${hilang.join("")}</ul>` : "<p>Kirim ulang file current lewat WhatsApp untuk melihat daftarnya.</p>") + "</details>"));
}
const waktu = (d) => new Date(d.at).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const hariTgl = (tgl, opsi) => new Date(tgl + "T12:00:00+07:00").toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", ...opsi });

function trend(k, s) {
  if (!k.uk) {
    const info = k.kolom ? `Kolom tanggal approve UK tidak dikenali. Kolom di file: ${esc(k.kolom.join(", "))}` : "Kirim ulang file KP Daily lewat WhatsApp.";
    return { data: { list: [] }, html: `<section><h2>Trend approve UK</h2><p class="short">${info}</p></section>` };
  }
  const semua = Object.values({ ...s.arsipUK, [k.periode]: k.uk }).flat();
  const list = semua.filter((v) => v.tgl).map((v) => ({ tgl: v.tgl, cair: v.cair, tunggu: v.tunggu, bp: v.bp }));
  const tanpa = semua.filter((v) => !v.tgl).reduce((a, v) => a + v.cair.n + v.tunggu.n, 0);
  const catatan = "Berdasarkan tanggal approve UK. Hanya yang sudah cair dan menunggu pencairan." + (tanpa ? ` ${tanpa} pinjaman tanpa tanggal tidak masuk grafik.` : "");
  list.sort((a, b) => a.tgl.localeCompare(b.tgl));
  const html = !list.length
    ? '<section><h2>Trend approve UK</h2><p>Belum ada data. Kirim ulang file KP Daily.</p></section>'
    : `<section><h2>Trend approve UK</h2><div class="skala">${["Harian", "Mingguan", "Per BP"].map((t) => `<button type="button" data-skala="${t}">${t}</button>`).join("")}</div><div class="legenda"><span><i></i>Sudah cair</span><span><s></s>Menunggu cair</span></div><details id="pilihTgl"><summary>Filter tanggal: <span id="infoTgl"></span></summary><div class="aksi"><button type="button" id="tglSemua">Semua</button><button type="button" id="tglKosong">Kosongkan</button></div><div class="kal-nav"><button type="button" id="blnMundur" aria-label="Bulan sebelumnya">&#8249;</button><strong id="blnJudul"></strong><button type="button" id="blnMaju" aria-label="Bulan berikutnya">&#8250;</button></div><div id="kalender" class="kal"></div><small>Ketuk tanggal untuk menampilkan atau menyembunyikan. Tanggal pudar tidak punya data.</small></details><div id="grafik"></div><p id="rincian"></p><small>${catatan}</small></section>`;
  return { data: { list }, html };
}

const pilih = (id, label, opsi) => `<label>${label}<select id="${id}"><option value="">Semua</option>${opsi.map((o) => `<option value="${esc(o)}">${esc(o)}</option>`).join("")}</select></label>`;

function daftarMitra(s) {
  const list = [], belum = [], kolom = new Set(), tanpaHari = new Set(), tanpaMajelis = new Set();
  for (const [bucket, , types] of GROUPS) {
    for (const t of types) {
      const d = s.data?.[t];
      if (!d) continue;
      if (!d.mitra || (d.mitra[0] && d.mitra[0].length < 6)) { belum.push(label[t] ? "DPD " + label[t] : bucket); (d.kolom || []).forEach((c) => kolom.add(c)); continue; }
      (d.kolom || []).forEach((c) => kolom.add(c));
      // data lama belum punya hari pelayanan
      if (d.mitra.some((m) => !m[6])) tanpaHari.add(label[t] ? "DPD " + label[t] : bucket);
      if (d.mitra.some((m) => !m[7])) tanpaMajelis.add(label[t] ? "DPD " + label[t] : bucket);
      for (const m of d.mitra) list.push([bucket, ...m.slice(0, 6), m[6] || "", m[7] || ""]);
    }
  }
  let info = belum.length ? `<p class="short">Daftar mitra ${belum.join(", ")} belum ada. Kirim ulang filenya lewat WhatsApp.</p>` : "";
  if (kolom.size) info += `<p class="short">Ada kolom (nama, angsuran, atau nominal bayar) yang tidak dikenali. Kolom di file: ${esc([...kolom].join(", "))}</p>`;
  if (tanpaHari.size) info += `<p class="short">Hari pelayanan ${[...tanpaHari].join(", ")} belum lengkap. Kirim ulang filenya lewat WhatsApp.</p>`;
  if (tanpaMajelis.size) info += `<p class="short">Majelis ${[...tanpaMajelis].join(", ")} belum lengkap. Kirim ulang filenya lewat WhatsApp.</p>`;
  const bps = [...new Set(list.map((m) => m[2]))].map((nama) => ({ nama })).sort(urutBp).map((v) => v.nama);
  const posisiHari = (h) => (URUTAN_HARI.indexOf(h) + 1) || 99;
  const hari = [...new Set(list.map((m) => m[7]).filter(Boolean))].sort((a, b) => posisiHari(a) - posisiHari(b) || a.localeCompare(b));
  return { list, html: `<section class="full"><h2>Daftar mitra</h2>${info}<div class="filter">${pilih("fBucket", "Bucket", GROUPS.map((g) => g[0]))}${pilih("fBp", "BP", bps)}${pilih("fHari", "Hari pelayanan", hari)}${pilih("fStatus", "Status", ["Belum", "Kurang Bayar", "Bayar"])}<label>Cari nama<input id="fCari" type="search"></label></div><p id="jumlah" class="mute"></p><div id="mitra"></div></section>` };
}

function sisaHariKerja() {
  const d = new Date(hariIni() + "T00:00:00Z"), bulan = d.getUTCMonth();
  let n = 0;
  for (d.setUTCDate(d.getUTCDate() + 1); d.getUTCMonth() === bulan; d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay() % 6) n++;
  return n;
}
const isian = (id, teks) => `<label class="isi"><span>${teks}</span><input id="${id}" type="number" min="0" inputmode="decimal" placeholder="0"></label>`;

function simulasi(s) {
  const k = s.data?.kpDaily, target = s.targetDisb || 0;
  const sim = { target, total: k ? capaiDisb(k).rp : 0, bp: [], bucket: [] };
  if (k) {
    const data = new Map((k.bp || []).map((v) => [kunci(v.nama), v]));
    sim.bp = BP_DISB.map((nama) => ({ nama, rp: data.has(kunci(nama)) ? capaiDisb(data.get(kunci(nama))).rp : 0 })).sort(urutBp);
  }
  const atur = `<div class="dua">${isian("sHari", `Sisa hari kerja (Senin-Jumat: ${sisaHariKerja()})`)}${isian("sTarget", "Forecast persen disb (%)")}</div>`;
  let html = "";
  sim.hari = sisaHariKerja();
  let repay = "";
  if (k && target) {
    const baris = sim.bp.map((v, i) => `<label class="bpf"><span>${esc(v.nama)}<strong id="oB${i}"></strong></span><input id="sd${i}" type="number" min="0" inputmode="decimal" placeholder="0"></label>`).join("");
    html += `<section class="fd"><div><h2>Forecast disbursement</h2><div id="oDisb"></div><div id="oKejar"></div>${atur}</div><div><div class="bpf kepala"><span>Per BP</span><span>Tambahan (juta Rp)</span></div>${baris}<div id="oBp"></div></div></section>`;
  } else html += `<section><h2>Forecast disbursement</h2><p>Perlu file KP Daily dan target disb.</p>${atur}</section>`;
  for (const def of GROUPS) {
    const g = gabung(s, def);
    if (!g) continue;
    const m = new Map();
    for (const f of g.files) for (const v of f.bp || []) {
      const o = m.get(kunci(v.nama)) || { nama: v.nama, n: 0, paid: 0 };
      o.n += v.n; o.paid += v.paid;
      m.set(kunci(v.nama), o);
    }
    const i = sim.bucket.length, bp = [...m.values()].sort(urutBp);
    sim.bucket.push({ n: g.n, paid: g.paid, target: g.target, sisa: bp.map((v) => v.n - v.paid) });
    repay += `<section><h2>Forecast ${g.name}</h2><div id="oR${i}"></div>${bp.map((v, j) => isian(`sr${i}_${j}`, `${esc(v.nama)}, sisa ${v.n - v.paid} dari ${v.n} loan`)).join("")}</section>`;
  }
  return { sim, disb: html, repay: repay || "<section><p>Belum ada file repayment.</p></section>" };
}

const CLIENT = `
const $ = (id) => document.getElementById(id);
const rp = (n) => "Rp " + Math.round(n).toLocaleString("id-ID");
const pct = (v) => v.toLocaleString("id-ID", { maximumFractionDigits: 2 }) + "%";
const aman = (t) => String(t).replace(/[&<>"]/g, (c) => "&#" + c.charCodeAt(0) + ";");
// isian dan filter disimpan supaya tidak hilang saat refresh otomatis
document.querySelectorAll("main input, main select").forEach((el) => {
  try { el.value = sessionStorage.getItem(el.id) || ""; } catch {}
  el.addEventListener("input", () => {
    try { sessionStorage.setItem(el.id, el.value); } catch {}
    el.id[0] === "f" ? saring() : hitung();
  });
});
const uang = (v) => (v === null ? "tidak ada di file" : rp(v));
const HARI = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];
const URUT = { Belum: 0, "Kurang Bayar": 1, Bayar: 2 };
const KELAS = { Belum: "short", "Kurang Bayar": "warn", Bayar: "ok" };
const baca = (k) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const tulis = (k, v) => { try { sessionStorage.setItem(k, v); } catch {} };
let terbuka = new Set();
try { terbuka = new Set(JSON.parse(baca("mitraBuka") || "[]")); } catch {}
function saring() {
  const b = $("fBucket").value, a = $("fBp").value, st = $("fStatus").value, h = $("fHari").value, q = $("fCari").value.toLowerCase();
  const r = D.mitra.map((m, i) => [...m, m[0] + "|" + m[1] + "|" + i])
    .filter((m) => (!b || m[0] === b) && (!a || m[2] === a) && (!st || m[3] === st) && (!h || m[7] === h) && m[1].toLowerCase().includes(q))
    .sort((x, y) => URUT[x[3]] - URUT[y[3]] || (y[6] || 0) - (x[6] || 0) || x[1].localeCompare(y[1]));
  const hit = (s) => r.filter((m) => m[3] === s).length;
  const kejar = r.filter((m) => m[3] !== "Bayar");
  $("jumlah").textContent = r.length + " loan: " + hit("Bayar") + " bayar, " + hit("Kurang Bayar") + " kurang bayar, " + hit("Belum") + " belum" +
    (kejar.some((m) => m[6] !== null) ? ". Harus dikejar " + rp(kejar.reduce((t, m) => t + (m[6] || 0), 0)) + (kejar.some((m) => m[6] === null) ? " (sebagian tanpa nominal)" : "") : "");
  const baris = (m) => '<details class="m" data-m="' + aman(m[9]) + '"' + (terbuka.has(m[9]) ? " open" : "") + '><summary><span>' + aman(m[1]) + (h ? "" : "<small>Hari pelayanan: " + aman(m[7] || "-") + "</small>") + '</span><em class="' + KELAS[m[3]] + '">' + m[3] + "</em></summary><small>" + aman(m[0]) + " - " + aman(m[2]) + " - " + aman(m[7] || "-") + "</small><p>Angsuran: <strong>" + uang(m[4]) + "</strong><br>Sudah dibayar: " + uang(m[5]) + "<br>Kurang: <strong>" + uang(m[6]) + "</strong></p></details>";
  // kelompokkan per majelis (dipisah per BP kalau namanya sama), urut hari lalu nama
  const majelis = new Map();
  for (const m of r) {
    const k = m[2] + "|" + m[8].toLowerCase();
    if (!majelis.has(k)) majelis.set(k, { nama: m[8] || "Tanpa majelis", bp: m[2], isi: [] });
    majelis.get(k).isi.push(m);
  }
  const posisi = (x) => (HARI.indexOf(x) + 1) || 99;
  const kelompok = [...majelis.values()].map((g) => ({ ...g, hari: [...new Set(g.isi.map((m) => m[7]).filter(Boolean))].sort((x, y) => posisi(x) - posisi(y)) }))
    .sort((x, y) => posisi(x.hari[0]) - posisi(y.hari[0]) || x.nama.localeCompare(y.nama));
  $("mitra").innerHTML = !(b || a || st || h || q) ? '<p class="mute">Pilih filter atau cari nama untuk menampilkan mitra.</p>' : kelompok.map((g) => '<div class="majelis"><strong>Majelis ' + aman(g.nama) + "</strong><small>Hari: " + aman(g.hari.join(", ") || "-") + " - BP: " + aman(g.bp) + " - " + g.isi.length + " loan, " + g.isi.filter((m) => m[3] !== "Bayar").length + " harus dikejar</small>" + g.isi.map(baris).join("") + "</div>").join("");
  document.querySelectorAll("details.m").forEach((d) => (d.ontoggle = () => {
    d.open ? terbuka.add(d.dataset.m) : terbuka.delete(d.dataset.m);
    tulis("mitraBuka", JSON.stringify([...terbuka]));
  }));
}
let sembunyi = new Set();
try { sembunyi = new Set(JSON.parse(baca("tglSembunyi") || "[]")); } catch {}
let skalaAktif = "Harian";
function pakaiTgl() {
  tulis("tglSembunyi", JSON.stringify([...sembunyi]));
  grafik(skalaAktif);
}
const tg = (t, o) => new Date(t + "T00:00:00Z").toLocaleDateString("id-ID", { timeZone: "UTC", ...o });
let bulanAktif = baca("tglBulan");
function filterTgl() {
  if (!$("kalender")) return;
  const semua = [...new Set(D.trend.list.map((v) => v.tgl))];
  const bulan = [...new Set(semua.map((t) => t.slice(0, 7)))];
  if (!bulan.includes(bulanAktif)) bulanAktif = bulan[bulan.length - 1];
  const [th, bl] = bulanAktif.split("-").map(Number);
  const awal = (new Date(Date.UTC(th, bl - 1, 1)).getUTCDay() + 6) % 7;
  const jumlah = new Date(Date.UTC(th, bl, 0)).getUTCDate();
  let isi = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"].map((h) => '<b class="' + h.toLowerCase() + '">' + h + "</b>").join("") + "<span></span>".repeat(awal);
  for (let d = 1; d <= jumlah; d++) {
    const t = bulanAktif + "-" + String(d).padStart(2, "0");
    const label = tg(t, { weekday: "long", day: "numeric", month: "long" });
    isi += '<button type="button" data-t="' + t + '" aria-label="' + label + '"' + (semua.includes(t) ? ' aria-pressed="' + !sembunyi.has(t) + '"' : " disabled") + ">" + d + "</button>";
  }
  $("kalender").innerHTML = isi;
  $("blnJudul").textContent = tg(bulanAktif + "-01", { month: "long", year: "numeric" });
  const i = bulan.indexOf(bulanAktif);
  const pindah = (id, ke) => {
    $(id).disabled = !bulan[ke];
    $(id).onclick = () => { bulanAktif = bulan[ke]; tulis("tglBulan", bulanAktif); filterTgl(); };
  };
  pindah("blnMundur", i - 1);
  pindah("blnMaju", i + 1);
  $("kalender").querySelectorAll("button:not(:disabled)").forEach((b) => (b.onclick = () => {
    const t = b.dataset.t;
    sembunyi.has(t) ? sembunyi.delete(t) : sembunyi.add(t);
    pakaiTgl();
  }));
  $("tglSemua").onclick = () => { sembunyi.clear(); pakaiTgl(); };
  $("tglKosong").onclick = () => { sembunyi = new Set(semua); pakaiTgl(); };
  const n = semua.filter((t) => !sembunyi.has(t)).length;
  $("infoTgl").textContent = n === semua.length ? "semua tanggal" : n + " dari " + semua.length + " tanggal";
}
const jt = (n) => (n / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 1 }) + "jt";
const kosongHari = (k) => ({ k, c: 0, cn: 0, t: 0, tn: 0 });
const tambahHari = (o, v) => { o.c += v.cair.rp; o.cn += v.cair.n; o.t += v.tunggu.rp; o.tn += v.tunggu.n; };
const batangHari = (list, max, nama) => list.map((o, i) => '<button type="button" data-i="' + i + '"><small>' + jt(o.c + o.t) + '</small><span><s style="height:' + (o.t / max) * 100 + '%"></s><i style="height:' + (Math.max(0, o.c) / max) * 100 + '%"></i></span><small>' + nama(o) + "</small></button>").join("");
const teksRinci = (judul, o) => "<strong>" + judul + "</strong><br>Approve UK " + rp(o.c + o.t) + " (" + (o.cn + o.tn) + " pinjaman)<br>Sudah cair " + rp(o.c) + " (" + o.cn + ")<br>Menunggu cair " + rp(o.t) + " (" + o.tn + ")";
const tinggi = (list) => Math.max(1, ...list.map((o) => Math.max(0, o.c) + o.t));
function pasangKlik(kotak, list, judul) {
  const tombol = [...kotak.children];
  tombol.forEach((b, i) => (b.onclick = () => {
    document.querySelectorAll("#grafik button").forEach((x) => x.setAttribute("aria-pressed", x === b));
    $("rincian").innerHTML = teksRinci(judul(list[i]), list[i]);
  }));
}
function grafik(skala) {
  if (!$("grafik")) return;
  if (!["Harian", "Mingguan", "Per BP"].includes(skala)) skala = "Harian";
  tulis("skala", skala);
  skalaAktif = skala;
  filterTgl();
  document.querySelectorAll("[data-skala]").forEach((b) => b.setAttribute("aria-selected", b.dataset.skala === skala));
  const dipilih = D.trend.list.filter((x) => !sembunyi.has(x.tgl));
  const hari = (o) => tg(o.k, { weekday: "short", day: "numeric", month: "short" });
  $("rincian").textContent = dipilih.length ? "" : "Belum ada tanggal yang dipilih.";
  if (skala === "Per BP") return grafikBp(dipilih, hari);
  const m = new Map();
  for (const v of dipilih) {
    let k = v.tgl;
    if (skala === "Mingguan") {
      const d = new Date(v.tgl + "T00:00:00Z");
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
      k = d.toISOString().slice(0, 10);
    }
    if (!m.has(k)) m.set(k, kosongHari(k));
    tambahHari(m.get(k), v);
  }
  const list = [...m.values()];
  const nama = (o) => skala === "Mingguan" ? "Mgg " + tg(o.k, { day: "numeric", month: "short" }) : hari(o);
  $("grafik").innerHTML = list.length ? '<div class="grafik">' + batangHari(list, tinggi(list), nama) + "</div>" : "";
  if (!list.length) return;
  const kotak = $("grafik").firstChild;
  pasangKlik(kotak, list, nama);
  kotak.lastChild.click();
  kotak.scrollLeft = kotak.scrollWidth;
}
// satu grafik harian per BP, skala tinggi batangnya sama supaya bisa dibandingkan
function grafikBp(dipilih, hari) {
  const posisi = (n) => { const i = D.urutan.indexOf(n.toLowerCase()); return i < 0 ? D.urutan.length : i; };
  const tanggalnya = [...new Set(dipilih.map((v) => v.tgl))];
  const bp = new Map();
  let tanpaBp = 0;
  for (const v of dipilih) {
    if (!v.bp) { tanpaBp++; continue; }
    for (const b of v.bp) {
      const k = b.nama.toLowerCase();
      if (!bp.has(k)) bp.set(k, { nama: b.nama, hari: new Map(tanggalnya.map((t) => [t, kosongHari(t)])), total: kosongHari("") });
      tambahHari(bp.get(k).hari.get(v.tgl), b);
      tambahHari(bp.get(k).total, b);
    }
  }
  const semua = [...bp.values()].sort((a, b) => posisi(a.nama) - posisi(b.nama) || a.nama.localeCompare(b.nama));
  
  const max = tinggi(semua.flatMap((b) => [...b.hari.values()]));
  const info = tanpaBp ? '<p class="short">' + tanpaBp + " data tanggal belum punya rincian BP. Kirim ulang file KP Daily.</p>" : "";
  $("grafik").innerHTML = info + semua.map((b) => '<div class="bpjudul"><strong>' + aman(b.nama) + "</strong><span>" + jt(b.total.c + b.total.t) + ", " + (b.total.cn + b.total.tn) + ' pinjaman</span></div><div class="grafik mini">' + batangHari([...b.hari.values()], max, hari) + "</div>").join("");
  $("grafik").querySelectorAll(".grafik").forEach((kotak, i) => {
    pasangKlik(kotak, [...semua[i].hari.values()], (o) => aman(semua[i].nama) + ", " + hari(o));
    kotak.scrollLeft = kotak.scrollWidth;
  });
  if (semua.length) $("rincian").textContent = "Ketuk batang untuk melihat rincian.";
}
document.querySelectorAll("[data-skala]").forEach((b) => (b.onclick = () => grafik(b.dataset.skala)));
const nilai = (id) => Math.max(0, Number($(id)?.value) || 0);
function hitung() {
  const S = D.sim, hari = $("sHari").value === "" ? S.hari : nilai("sHari");
  if ($("oDisb")) {
    const add = S.bp.map((v, i) => nilai("sd" + i) * 1e6);
    const total = S.total + add.reduce((a, b) => a + b, 0), gap = Math.max(0, S.target - total);
    $("oDisb").innerHTML = '<div class="pct">' + pct(total / S.target * 100) + "</div><p>" + rp(total) + " dari " + rp(S.target) + '</p><div class="gap ' + (gap ? "" : "ok") + '">' + (gap ? "Kurang " + rp(gap) + (hari ? "<br>Perlu " + rp(gap / hari) + " per hari" : "") : "Target tercapai") + "</div>";
    const juta = (n) => "Rp " + (n / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 2 }) + " juta";
    S.bp.forEach((v, i) => ($("oB" + i).textContent = juta(v.rp + add[i]) + " (" + pct((v.rp + add[i]) / (S.target / S.bp.length) * 100) + ")"));
    $("oBp").innerHTML = "<p>Total penambahan manual: <strong>" + juta(total - S.total) + "</strong></p>";
  }
  if ($("oKejar")) {
    const persenKejar = nilai("sTarget");
    const tambah = S.bp.map((v, i) => nilai("sd" + i) * 1e6);
    const total = S.total + tambah.reduce((a, b) => a + b, 0);
    const lagi = Math.max(0, S.target * persenKejar / 100 - total);
    $("oKejar").innerHTML = !persenKejar ? "" : '<div class="gap ' + (lagi ? "kejar" : "ok") + '">' + (lagi ? "Untuk " + pct(persenKejar) + " butuh " + rp(lagi) + " lagi" + (hari ? "<br>" + rp(lagi / hari) + " per hari, " + hari + " hari" : "<br>Sisa hari kerja 0") : pct(persenKejar) + " sudah tercapai") + "</div>";
  }
  S.bucket.forEach((g, i) => {
    const paid = g.paid + g.sisa.reduce((a, sisa, j) => a + Math.min(sisa, Math.floor(nilai("sr" + i + "_" + j))), 0);
    const gap = Math.max(0, Math.ceil(g.n * g.target / 100 - 1e-9) - paid);
    $("oR" + i).innerHTML = '<div class="pct">' + pct(g.n ? paid / g.n * 100 : 0) + "</div><p>" + paid + " dari " + g.n + " loan, target " + pct(g.target) + '</p><div class="gap ' + (gap ? "" : "ok") + '">' + (gap ? "Kurang " + gap + " loan" : "Target tercapai") + "</div>";
  });
}
saring();
hitung();
`;

// dijalankan sebelum halaman tampil supaya tidak berkedip
const TEMA_AWAL = `try{var t=localStorage.getItem("tema")}catch(e){}document.documentElement.dataset.theme=t||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");try{var m=localStorage.getItem("menu")}catch(e){}document.documentElement.dataset.side=matchMedia("(min-width:900px)").matches&&m!=="0"?"buka":"tutup"`;
const SCRIPT = `
const akar = document.documentElement, tombolTema = document.getElementById("tema");
const svgTema = (isi) => '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + isi + '</svg>';
const IKON_MATAHARI = svgTema('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>');
const IKON_BULAN = svgTema('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>');
const labelTema = () => {
  const gelap = akar.dataset.theme === "dark";
  const teks = gelap ? "Mode terang" : "Mode gelap";
  tombolTema.innerHTML = gelap ? IKON_MATAHARI : IKON_BULAN;
  tombolTema.title = teks;
  tombolTema.setAttribute("aria-label", teks);
};
tombolTema.onclick = () => {
  akar.dataset.theme = akar.dataset.theme === "dark" ? "light" : "dark";
  try { localStorage.setItem("tema", akar.dataset.theme); } catch {}
  labelTema();
};
labelTema();
const lebar = matchMedia("(min-width:900px)");
const tombolMenu = document.getElementById("menu");
function aturMenu(buka, simpan) {
  akar.dataset.side = buka ? "buka" : "tutup";
  tombolMenu.setAttribute("aria-expanded", buka);
  // pilihan hanya diingat di layar lebar; di HP menu selalu mulai tertutup
  if (simpan && lebar.matches) try { localStorage.setItem("menu", buka ? "1" : "0"); } catch {}
}
aturMenu(akar.dataset.side === "buka");
tombolMenu.onclick = () => aturMenu(true, true);
document.getElementById("tutup").onclick = () => aturMenu(false, true);
document.getElementById("tirai").onclick = () => aturMenu(false);
addEventListener("keydown", (e) => { if (e.key === "Escape" && !lebar.matches) aturMenu(false); });
requestAnimationFrame(() => akar.classList.add("siap"));
const tabs = [...document.querySelectorAll("nav button")];
function buka(id) {
  if (id !== "disb" && id !== "repayment" && id !== "simulasi") id = "summary";
  tabs.forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === id));
  document.querySelectorAll("main > div").forEach((d) => (d.hidden = d.id !== "tab-" + id));
  history.replaceState(null, "", location.pathname + location.search + "#" + id);
}
tabs.forEach((b) => (b.onclick = () => { buka(b.dataset.tab); if (!lebar.matches) aturMenu(false); scrollTo(0, 0); if (b.dataset.tab === "disb" && D.trend.list.length) grafik(baca("skala") || "Harian"); }));
buka(location.hash.slice(1));
if (D.trend.list.length) grafik(baca("skala") || "Harian");
// pilihan versi kartu Current diingat saat refresh otomatis
function versi(v) {
  if (v !== "ops") v = "data";
  document.querySelectorAll("[data-cur]").forEach((b) => b.setAttribute("aria-selected", b.dataset.cur === v));
  document.querySelectorAll("[data-versi]").forEach((d) => (d.hidden = d.dataset.versi !== v));
  tulis("versiCurrent", v);
}
document.querySelectorAll("[data-cur]").forEach((b) => (b.onclick = () => versi(b.dataset.cur)));
versi(baca("versiCurrent"));
function jenisForecast(v) {
  if (v !== "repay") v = "disb";
  document.querySelectorAll("[data-fc]").forEach((b) => b.setAttribute("aria-selected", b.dataset.fc === v));
  document.querySelectorAll("[data-forecast]").forEach((d) => (d.hidden = d.dataset.forecast !== v));
  tulis("jenisForecast", v);
}
document.querySelectorAll("[data-fc]").forEach((b) => (b.onclick = () => jenisForecast(b.dataset.fc)));
jenisForecast(baca("jenisForecast"));
// dropdown yang terbuka tetap terbuka setelah refresh otomatis
document.querySelectorAll("details[data-k]").forEach((d) => {
  try { d.open = sessionStorage.getItem(d.dataset.k) === "1"; } catch {}
  d.ontoggle = () => { try { sessionStorage.setItem(d.dataset.k, d.open ? "1" : "0"); } catch {} };
});
setInterval(() => {
  if (!["INPUT", "SELECT"].includes(document.activeElement?.tagName) && !document.querySelector("details.m[open], #pilihTgl[open]") && !(akar.dataset.side === "buka" && !lebar.matches)) location.reload();
}, 60000);
`;
// ringkasan semua pencapaian di tab pertama
function ringkasan(s) {
  const k = s.data?.kpDaily, t = s.targetDisb || 0, c = k ? capaiDisb(k).rp : 0;
  const kosong = (judul, teks) => `<section><h2>${judul}</h2><p class="mute">${teks}</p></section>`;
  const disb = !k ? kosong("Disbursement", "Belum ada file KP Daily.")
    : card("Pencapaian", t ? (c / t) * 100 : null, t && c >= t, !t ? "Target belum diisi" : c >= t ? "Target tercapai" : "Kurang " + rp(t - c),
      t ? `${rp(c)} dari ${rp(t)}` : `${rp(c)} tercapai`, `Diperbarui ${waktu(k)}`);
  const seg = (nama) => `<h2 class="seg">${nama}</h2>`;
  return `${seg("Disbursement")}<div class="rdisb">${disb}</div>${seg("Repayment")}<div class="trio">` + GROUPS.map((def) => {
    const [nama, target, types] = def;
    const judul = nama;
    const g = gabung(s, def);
    if (!g) return kosong(judul, `Belum ada file. Target ${persen(target)}.`);
    const rinci = types.length < 2 ? "" : `<details data-k="ringkas3190"><summary>Lihat DPD 31-60 dan 61-90</summary><ul>${types.map((x) => {
      const d = s.data[x];
      const pct = d && d.n ? (d.paid / d.n) * 100 : null;
      return baris("DPD " + label[x], pct, target, "", d ? `${d.paid} dari ${d.n} mitra paid` : "Belum ada file");
    }).join("")}</ul></details>`;
    const catatan = [kurangFile(g).trim(), "Diperbarui " + [...new Set(g.files.map(waktu))].join(" / ")].filter(Boolean).join("<br>");
    return card(judul, g.pct, !g.gap, hasil(g), `${g.paid} dari ${g.n} loan bayar`, catatan, target, rinci);
  }).join("") + "</div>";
}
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
  const tr = k ? trend(k, s) : { data: { list: [] }, html: "" };
  const mitra = daftarMitra(s), sim = simulasi(s);
  const data = JSON.stringify({ mitra: mitra.list, sim: sim.sim, trend: tr.data, urutan: URUTAN_BP.map(kunci) }).replace(/</g, "\\u003c");
  const sekarang = hariTgl(hariIni(), { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  let repayment = "";
  for (const def of GROUPS) {
    const g = gabung(s, def);
    let isi = `<p>Belum ada file. Target ${persen(def[1])}.</p>`;
    if (g) {
      // peringatan (data belum lengkap) tetap terlihat di summary
      const masalah = (c) => /kirim ulang|semua cabang/i.test(c);
      const tampil = g.catatan.filter(masalah).map(esc)
        .concat(kurangFile(g).replace("\n", ""), [...new Set(g.files.map((d) => `Diperbarui ${at(d)}`))]).filter(Boolean);
      isi = isiKartu(g.pct, !g.gap, hasil(g), `${g.paid} dari ${g.n} loan bayar`, tampil.join("<br>"), g.target,
        dropdown(g.name, bpRepayment(g.files, g.target)));
    }
    repayment += def[0] !== "Current"
      ? `<section><h2>${def[0]}</h2>${isi}</section>`
      : `<section><h2>Current</h2><div class="skala dwi"><button type="button" data-cur="data">SuperSet</button><button type="button" data-cur="ops">Ngmis</button></div><div data-versi="data">${isi}</div><div data-versi="ops" hidden>${currentVsOps(s, def[1])}</div></section>`;
  }
  return `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${TITLE}</title><script>${TEMA_AWAL}</script><link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;600;700&display=swap" rel="stylesheet"><style>${CSS}</style><div id="tirai"></div><aside id="samping"><div class="merek"><div><b>Monitoring</b><small>Branch Blega</small></div><button type="button" id="tutup" aria-label="Sembunyikan menu">${ikon("M4 5h16v14H4zM9 5v14")}</button></div><nav>${MENU.map(([id, nama, d]) => `<button type="button" data-tab="${id}">${ikon(d)}<span>${nama}</span></button>`).join("")}</nav></aside><div class="wrap"><header>${karapan()}<div class="atas"><button type="button" id="menu" aria-label="Tampilkan menu" aria-controls="samping">${ikon("M4 7h16M4 12h16M4 17h16")}</button><strong class="tgl">${sekarang}</strong><button type="button" id="tema"></button></div><h1>${TITLE}</h1><p class="cabang">Branch Blega</p><p class="moto">Growth · Quality · Performance</p></header><main><div id="tab-summary">${ringkasan(s)}</div><div id="tab-disb" hidden>${disb}${k ? kartuJenis(k) : ""}${tr.html}</div><div id="tab-repayment" hidden>${repayment}${mitra.html}</div><div id="tab-simulasi" hidden><section><div class="skala dwi"><button type="button" data-fc="disb">Disbursement</button><button type="button" data-fc="repay">Repayment</button></div></section><div data-forecast="disb">${sim.disb}</div><div data-forecast="repay" hidden>${sim.repay}</div></div></main></div><script>const D=${data};${CLIENT}${SCRIPT}</script></html>`;
}
