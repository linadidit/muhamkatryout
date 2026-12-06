# Panduan deploy Cloudflare

## 1. Persiapan
- Gunakan akun Cloudflare milik sekolah.
- Instal Node.js LTS.
- Di terminal, masuk ke folder proyek lalu jalankan `npm install`.
- Login: `npx wrangler login`.

## 2. Buat D1
```bash
npx wrangler d1 create muhamka-tka-db
```
Salin `database_id` ke bagian `database_id` pada `wrangler.toml`.
Kemudian:
```bash
npx wrangler d1 execute muhamka-tka-db --file=./schema.sql --remote
npx wrangler d1 execute muhamka-tka-db --file=./sample-data.sql --remote
```

## 3. Atur rahasia admin
Buat token panjang dan acak, lalu:
```bash
npx wrangler secret put ADMIN_TOKEN
```
Jangan mengirim token ini ke peserta atau menaruhnya di `public/`.

## 4. Deploy Worker
```bash
npx wrangler deploy
```
Catat URL Worker, misalnya `https://muhamka-tka-api.<akun>.workers.dev`.
Masukkan URL tersebut ke `public/config.js` sebagai `API_BASE`.

## 5. Publikasikan frontend
Unggah isi folder `public/` ke Cloudflare Pages (Direct Upload) atau hubungkan repository Git.
Pastikan file `config.js` berisi URL Worker yang benar.

## 6. Buat peserta dan soal
Gunakan SQL D1 untuk memasukkan peserta dan soal. Contoh struktur tersedia di `sample-data.sql`.
Kode akses peserta disimpan sebagai SHA-256 hash dalam tabel `participants`; buat hash menggunakan utilitas SHA-256. Jangan simpan kode akses polos.
Untuk soal, simpan `options_json`; jawaban benar disimpan di `answer_json` dan hanya digunakan oleh Worker.

## 7. Admin
Buka `admin.html`, masukkan `ADMIN_TOKEN`.
Admin dapat memantau status dan mengunduh CSV. Tombol rilis kunci pada starter hanya mengatur flag rilis; tampilan pembahasan lengkap dapat dikembangkan setelah bank soal final dimasukkan.

## 8. Sebelum hari H
- Coba login dari Android, iPhone, laptop, dan jaringan berbeda.
- Simulasikan peserta bersamaan; jangan mengandalkan perkiraan kapasitas.
- Coba refresh, putus internet, sambung kembali, habis waktu, dan submit.
- Uji backup dan pemulihan database.
- Pastikan panitia punya kontak teknis dan prosedur peserta yang mengalami gangguan.
