// Data sintetis saja.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DASHBOARD_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dash-")), "d.json");
const { record, command, page } = await import("../dashboard.js");

const HEAD = ["loan_id", "customer_number", "agent_fullname", "payment_min_1x", "is_loan_restructured"];
const render = () => page(command("dashboard").split("key=")[1]);

test("data lama tanpa rincian mitra: tampil pesan kirim ulang", () => {
  record("current", { header: HEAD, rows: [["L1", "C1", "BP A", "No", "No"]] });
  const s = JSON.parse(fs.readFileSync(process.env.DASHBOARD_FILE));
  delete s.data.current.loans;
  fs.writeFileSync(process.env.DASHBOARD_FILE, JSON.stringify(s));
  assert.match(render(), /Daftar mitra belum tersimpan untuk data lama/);
});

test("aturan hitung, urutan, dan sel kosong bukan Rp 0", () => {
  const reply = record("current", { header: [...HEAD, "Nama Mitra", "Kurang Bayar"], rows: [
    ["L1", "C1", "BP Sedikit", "Yes", "No", "Mitra Lunas", "0"],
    ["L2", "C2", "BP Banyak", "No", "No", "Mitra Kecil", "10.000"],
    ["L3", "C3", "BP Banyak", "No", "No", "Mitra Besar", "90000"],
    ["L4", "C4", "BP Banyak", "No", "No", "Mitra Kosong", ""],
    ["L5", "C5", "BP Banyak", "No", "Yes", "Mitra Restru", "999999"],
  ] });
  assert.match(reply, /25,00% \(target 98,50%\)\nKurang 3 loan/);
  assert.match(reply, /nama_mitra[\s\S]*kurang_bayar/);
  const html = render();
  assert.ok(!html.includes("Mitra Restru"));
  assert.ok(!html.includes("Rp 0"));
  assert.ok(html.indexOf("Mitra Besar") < html.indexOf("Mitra Kecil"));
  assert.ok(html.indexOf("Mitra Kecil") < html.indexOf("Mitra Kosong"));
  assert.ok(html.indexOf("<strong>BP Banyak") < html.indexOf("<strong>BP Sedikit"));
  assert.match(html, /nominal belum ada di data/);
});

test("Data Ops melengkapi nama dan tunggakan hanya lewat ID yang sama", () => {
  record("current", { header: HEAD, rows: [["L1", "C1", "BP A", "No", "No"], ["L2", "C2", "BP A", "No", "No"], ["L3", "C9", "BP A", "No", "No"]] });
  record("ops", { header: ["customer_number", "nama_mitra", "tunggakan", "payment_status"], rows: [
    ["C1", "Mitra Satu", 50000, "x"], ["C2", "Mitra Dua", 1, "x"], ["C2", "Mitra Dua", 2, "x"],
  ] });
  const html = render();
  assert.match(html, /Mitra Satu[\s\S]*tunggakan mitra \(Data Ops\) Rp 50\.000/);
  assert.match(html, /Mitra Dua/);
  assert.ok(!/Rp [12]</.test(html)); // baris ganda: nominal tidak dipakai
  assert.match(html, /Loan L3/);
});

test("kunci salah ditolak", () => assert.equal(page("salah"), null));
