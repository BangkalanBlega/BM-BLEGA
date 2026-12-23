// Pasang di Apps Script milik sheet Monitoring Blega.
// Script Properties: TOKEN = sama dengan SHEET_WEBHOOK_TOKEN di Railway.
const RULES = {
  'NGMIS Daily': { guard: true }, 'Current Update': { guard: true },
  '1-30 Update': {}, '31-60 Update': {}, '61-90 Update': {}, 'KP Daily': {}
};

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const p = JSON.parse(e.postData.contents);
    const token = PropertiesService.getScriptProperties().getProperty('TOKEN');
    if (!token || p.token !== token) throw new Error('Token salah');
    lock.waitLock(60000);
    return json_(update_(p));
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function norm_(h) { return String(h).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function update_(p) {
  const rule = RULES[p.tab];
  if (!rule) throw new Error('Tab tidak diizinkan: ' + p.tab);
  const sh = SpreadsheetApp.getActive().getSheetByName(p.tab);
  if (!sh) throw new Error('Tab tidak ada: ' + p.tab);

  // Blok data mentah = header baris 1 sampai kolom kosong pertama. Rumus di kanannya tidak disentuh.
  const top = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  let width = 0;
  while (width < top.length && String(top[width]).trim() !== '') width++;
  const header = top.slice(0, width).map(norm_);
  const src = p.header.map(norm_);
  const map = header.map(h => src.indexOf(h));
  const missing = header.filter((h, i) => map[i] < 0);
  if (missing.length > 3) throw new Error('Header tidak cocok, kolom hilang: ' + missing.slice(0, 6).join(', '));

  const lastRow = sh.getMaxRows();
  const old = lastRow > 1 ? sh.getRange(2, 1, lastRow - 1, width).getValues() : [];
  let previous = 0;
  old.forEach((r, i) => { if (r.some(v => v !== '')) previous = i + 1; });

  if (!p.force) {
    if (rule.guard && p.rows.length < previous * 0.7) {
      throw new Error('File cuma ' + p.rows.length + ' baris, di sheet ' + previous + '. Kalau memang benar, kirim ulang dengan caption "paksa".');
    }
    const c = header.indexOf('cutoff_bucket');
    if (p.cutoff && c >= 0 && previous) {
      const now = old[0][c] instanceof Date
        ? Utilities.formatDate(old[0][c], SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'yyyy-MM-dd')
        : String(old[0][c]);
      if (p.cutoff < now) throw new Error('Cutoff file (' + p.cutoff + ') lebih lama dari sheet (' + now + '). Caption "paksa" kalau sengaja.');
    }
  }

  const values = p.rows.map(r => map.map(i => {
    const v = i < 0 || r[i] == null ? '' : r[i];
    return typeof v === 'string' && /^[=+]/.test(v) ? "'" + v : v;
  }));
  const need = values.length + 1;
  if (need > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), need - sh.getMaxRows());
  sh.getRange(2, 1, values.length, width).setValues(values);
  if (previous > values.length) sh.getRange(need + 1, 1, previous - values.length, width).clearContent();

  // Rumus per baris di kanan data (mis. Tagihan, State Paid) diteruskan sampai baris terakhir.
  const extra = sh.getLastColumn() - width;
  if (extra > 0 && values.length > 1) {
    sh.getRange(2, width + 1, 1, extra).getFormulas()[0].forEach((f, k) => {
      if (f && !/ARRAYFORMULA/i.test(f)) {
        const col = width + 1 + k;
        sh.getRange(2, col).copyTo(sh.getRange(3, col, values.length - 1, 1), SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
      }
    });
  }
  return { ok: true, written: values.length, previous: previous, missing: missing };
}
