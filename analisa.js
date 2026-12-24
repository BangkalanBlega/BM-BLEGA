// analisa.js : baca file Excel/CSV lalu buat ringkasan. Butuh: npm install xlsx
const XLSX = require('xlsx');

// SESUAIKAN dengan judul kolom di file kamu (huruf kecil)
const CABANG = 'blega';
const KOLOM = {
  cabang: ['branch', 'nama branch', 'cabang', 'nama cabang', 'unit'],
  nama: ['nama nasabah', 'nama'],
  petugas: ['petugas', 'ao', 'kolektor'],
  nominal: ['outstanding', 'os', 'baki debet'],
};

const rp = (n) => 'Rp' + Math.round(n).toLocaleString('id-ID');
const bersih = (v) => String(v ?? '').trim().toLowerCase();

function angka(v) {
  if (typeof v === 'number') return v;
  return Number(String(v ?? '').replace(/[^\d,-]/g, '').replace(',', '.')) || 0;
}

function jenisFile(nama) {
  const n = nama.toLowerCase().replace(/[_-]+/g, ' ');
  if (/31 ?(sd )?90/.test(n)) return 'DPD 31-90';
  if (/\b1 ?(sd )?30/.test(n)) return 'DPD 1-30';
  if (n.includes('current')) return 'Current';
  if (/kp ?daily/.test(n)) return 'KP Daily';
  return null;
}

function analisa(buffer, namaFile) {
  const jenis = jenisFile(namaFile);
  if (!jenis) throw new Error('Nama file harus memuat: KP Daily, Current, DPD 1-30, atau DPD 31-90');

  const wb = XLSX.read(buffer, { type: 'buffer', raw: true });
  const baris = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });

  // cari baris judul (tidak harus baris pertama)
  const cari = (row, daftar) => row.findIndex((s) => daftar.includes(bersih(s)));
  const h = baris.findIndex((r) => cari(r, KOLOM.nominal) >= 0);
  if (h < 0) throw new Error('Kolom nominal tidak ketemu. Cek pengaturan KOLOM.');

  const iNom = cari(baris[h], KOLOM.nominal);
  const iNama = cari(baris[h], KOLOM.nama);
  const iPtg = cari(baris[h], KOLOM.petugas);

  const iCab = cari(baris[h], KOLOM.cabang);
  if (iCab < 0) throw new Error('Kolom branch tidak ketemu. Cek KOLOM.cabang.');

  const data = baris.slice(h + 1).filter(
    (r) => bersih(r[iCab]).includes(CABANG) && angka(r[iNom]) !== 0 && !r.some((s) => /^(grand )?total/.test(bersih(s)))
  );
  if (!data.length) throw new Error('Tidak ada data branch Blega di file ini.');
  const total = data.reduce((a, r) => a + angka(r[iNom]), 0);

  const perPetugas = {};
  if (iPtg >= 0) {
    for (const r of data) {
      const p = r[iPtg] || '(kosong)';
      perPetugas[p] = (perPetugas[p] || 0) + angka(r[iNom]);
    }
  }
  const urutPetugas = Object.entries(perPetugas).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const terbesar = [...data].sort((a, b) => angka(b[iNom]) - angka(a[iNom])).slice(0, 5);
  const top5 = terbesar.reduce((a, r) => a + angka(r[iNom]), 0);

  let teks = `*Ringkasan ${jenis} - Branch Blega*\nJumlah baris: ${data.length}\nTotal: ${rp(total)}\n`;
  if (urutPetugas.length) {
    teks += '\n*3 petugas dengan nominal terbesar*\n' +
      urutPetugas.map(([p, n], i) => `${i + 1}. ${p}: ${rp(n)}`).join('\n') + '\n';
  }
  if (iNama >= 0) {
    teks += '\n*5 nasabah terbesar*\n' +
      terbesar.map((r, i) => `${i + 1}. ${r[iNama]}: ${rp(angka(r[iNom]))}`).join('\n') + '\n';
  }
  if (total > 0) {
    teks += `\n*Kesimpulan:* 5 nasabah terbesar memegang ${((top5 / total) * 100).toFixed(1)}% dari total.`;
    if (urutPetugas.length) teks += ` Prioritas cek portofolio ${urutPetugas[0][0]}.`;
  }
  return { jenis, total, teks };
}

// Gabungan 3 bucket (KP Daily tidak dijumlahkan agar tidak dobel hitung)
function gabungan(totals) {
  const bucket = ['Current', 'DPD 1-30', 'DPD 31-90'];
  if (!bucket.every((b) => b in totals)) return null;
  const semua = bucket.reduce((a, b) => a + totals[b], 0);
  if (!semua) return null;
  return '*Komposisi portofolio*\n' +
    bucket.map((b) => `${b}: ${rp(totals[b])} (${((totals[b] / semua) * 100).toFixed(1)}%)`).join('\n');
}

module.exports = { analisa, gabungan };
