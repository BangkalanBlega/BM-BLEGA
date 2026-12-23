// Logika murni (tanpa WhatsApp/jaringan): kenali jenis file, ambil baris Blega saja.
export const BRANCH_NAME = (process.env.BRANCH_NAME || "Blega").toLowerCase();
export const BRANCH_ID = String(process.env.BRANCH_ID || "918");

export const TARGETS = {
  ops: { tab: "NGMIS Daily", label: "Data Ops" },
  current: { tab: "Current Update", label: "Current" },
  dpd1_30: { tab: "1-30 Update", label: "DPD 1-30" },
  dpd31_60: { tab: "31-60 Update", label: "DPD 31-60" },
  dpd61_90: { tab: "61-90 Update", label: "DPD 61-90" },
  kpDaily: { tab: "KP Daily", label: "KP Daily" },
};

export const norm = (h) => String(h ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

// table = array 2D, baris pertama = header
export function detectType(table) {
  const head = (table[0] || []).map(norm);
  const has = (...n) => n.every((x) => head.includes(x));
  if (has("customer_number", "nama_mitra", "tunggakan", "payment_status")) return "ops";
  if (has("loan_id", "status_cair", "plafond")) return "kpDaily";
  if (has("cutoff_bucket", "loan_id", "dpd_old")) {
    const i = head.indexOf("dpd_old");
    const v = table.slice(1).map((r) => r[i]).filter((x) => x !== "" && x != null).map(Number).filter(Number.isFinite);
    if (!v.length) return null;
    for (const [type, lo, hi] of [["current", 0, 0], ["dpd1_30", 1, 30], ["dpd31_60", 31, 60], ["dpd61_90", 61, 90]]) {
      if (v.filter((n) => n >= lo && n <= hi).length / v.length >= 0.9) return type;
    }
  }
  return null; // tidak yakin (mis. 90+ atau campuran): jangan menebak
}

// Hanya baris point Blega. Kalau file punya lebih dari satu cutoff, ambil yang terbaru.
export function onlyBlega(table) {
  const [header, ...rows] = table;
  const head = header.map(norm);
  const col = head.includes("branch_name") ? head.indexOf("branch_name") : head.indexOf("branch");
  if (col < 0) throw new Error("Kolom Branch tidak ada, jadi tidak bisa dipastikan ini data Blega.");
  let out = rows.filter((r) => {
    const v = String(r[col] ?? "").trim().toLowerCase();
    return v === BRANCH_NAME || v === BRANCH_ID;
  });
  if (!out.length) throw new Error("Tidak ada baris Blega di file ini.");
  let cutoff = null;
  const c = head.indexOf("cutoff_bucket");
  if (c >= 0) {
    cutoff = out.map((r) => String(r[c])).sort().at(-1);
    out = out.filter((r) => String(r[c]) === cutoff);
  }
  return { header, rows: out, dropped: rows.length - out.length, cutoff };
}
