# Bot Blega
Kirim file (Data Ops, Current, DPD 1-30/31-60/61-90, KP Daily) ke nomor bot -> tab monitoring Blega ter-update. Hanya baris Blega.

## 1. Apps Script (di sheet Monitoring BLEGA)
1. Ekstensi > Apps Script > file baru `SheetUpdate`, tempel isi `SheetUpdate.gs`. (Kalau project sudah punya `doPost`, jangan dobel.)
2. Project Settings > Script Properties: `TOKEN` = kata sandi acak panjang.
3. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Salin URL `/exec`.

## 2. Railway (service BARU, terpisah dari Marley)
- Source: repo GitHub Bot Blega (repo sendiri, private), branch `main`.
- Volume di `/app/data` (supaya tidak scan QR ulang).
- Variables: `SHEET_WEBHOOK_URL`, `SHEET_WEBHOOK_TOKEN`, `ALLOWED_PHONES` (628xxx, pisahkan koma), `ADMIN_TOKEN`.
- Generate domain, buka `https://<domain>/qr?token=<ADMIN_TOKEN>`, scan dengan nomor WA khusus bot.

## Catatan
- Nomor lain dan grup diabaikan.
- File ditolak kalau jauh lebih sedikit dari isi sheet atau cutoff-nya lama; caption `paksa` untuk tetap memasukkan.
