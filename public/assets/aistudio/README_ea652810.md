# MUHAMKA TRYOUT TKA SD 2026/2027

Starter aplikasi CBT berbasis web untuk SMP Muhammadiyah Kembaran.
Frontend statis + Cloudflare Worker API + Cloudflare D1.

## Fitur starter
- Login peserta menggunakan nomor peserta dan kode akses (tanpa Gmail peserta).
- Dua sesi terpisah: Matematika dan Bahasa Indonesia.
- Masing-masing sesi 25 soal dan 90 menit (konfigurasi dapat diubah).
- Tipe soal: PG, PGK-MCMA, PGK kategori (Benar/Salah).
- Autosave jawaban ke server, timer berbasis waktu server, submit dan penilaian di server.
- Dashboard admin dasar: status peserta, progres, nilai, ekspor CSV yang dapat dibuka di Excel.
- Kunci jawaban tidak dikirim ke browser peserta sebelum rilis.

## Penting sebelum digunakan sungguhan
Paket ini adalah starter yang perlu dikonfigurasi dan diuji, bukan layanan yang sudah terpasang pada akun sekolah.
Sebelum ujian resmi:
1. Buat database D1 dan jalankan `schema.sql`.
2. Atur `ADMIN_TOKEN` sebagai secret Worker, jangan menaruhnya di frontend.
3. Impor peserta dan soal melalui endpoint admin atau tambahkan melalui D1.
4. Uji di beberapa perangkat dan lakukan simulasi beban 50–100 peserta.
5. Siapkan prosedur jika internet peserta terputus. Autosave akan mencoba ulang ketika tersambung; jawaban yang belum terkirim ditandai menunggu sinkronisasi.
6. Gunakan HTTPS (Cloudflare Pages/Workers) dan ganti token awal.
7. Periksa kesesuaian soal, kebijakan waktu, dan tata tertib dengan panitia.

## Struktur
- `public/` — aplikasi peserta dan admin.
- `worker/` — API Cloudflare Worker.
- `schema.sql` — struktur database.
- `wrangler.toml` — konfigurasi awal Worker.
- `sample-data.sql` — contoh data demo (bukan bank soal lengkap).
- `DEPLOY.md` — panduan pemasangan.

## Menjalankan lokal (opsional)
Butuh Node.js dan Wrangler:
```bash
npm install
npx wrangler d1 create muhamka-tka-db
# Masukkan database_id hasil perintah ke wrangler.toml
npx wrangler d1 execute muhamka-tka-db --file=./schema.sql --remote
npx wrangler secret put ADMIN_TOKEN
npx wrangler dev
```
Untuk frontend, sajikan folder `public/` melalui server statis lokal. Atur `API_BASE` pada `public/config.js` ke URL Worker lokal.

## Endpoint utama
- `POST /api/login` `{ participantNo, accessCode }`
- `GET /api/me` (Bearer token sesi peserta)
- `GET /api/subjects`
- `POST /api/exam/start` `{ subject }`
- `GET /api/exam/current?subject=matematika`
- `PUT /api/exam/answer` `{ subject, questionId, answer }`
- `POST /api/exam/submit` `{ subject }`
- `GET /api/result?subject=matematika`
- `GET /api/admin/participants` (Bearer ADMIN_TOKEN)
- `GET /api/admin/export?subject=matematika` (Bearer ADMIN_TOKEN)
- `POST /api/admin/release` `{ subject, released }` (Bearer ADMIN_TOKEN)

## Catatan keamanan
Token peserta disimpan di `sessionStorage` pada browser. Untuk produksi tingkat tinggi, pertimbangkan cookie HttpOnly, rate limiting, audit log, backup D1, dan pengujian penetrasi. Kode ini memberi fondasi, bukan sertifikasi keamanan.
