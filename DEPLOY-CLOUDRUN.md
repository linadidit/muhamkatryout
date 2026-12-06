# Panduan Deploy ke Google Cloud Run

Aplikasi **MUHAMKA Tryout TKA SD 2026/2027** sudah siap dijalankan di Google Cloud Run menggunakan `Dockerfile` (Node.js 22 + Express + SQLite bawaan + frontend Vite hasil build di `dist/`).

## 1. Deploy langsung dari source ke Cloud Run
Pastikan Google Cloud CLI (`gcloud`) sudah terpasang dan login (`gcloud auth login`). Jalankan dari folder root proyek:

```bash
gcloud run deploy muhamka-tryout-tka \
  --source . \
  --region asia-southeast2 \
  --allow-unauthenticated \
  --max-instances 1 \
  --min-instances 1 \
  --memory 512Mi \
  --set-env-vars "NODE_ENV=production" \
  --set-secrets "ADMIN_TOKEN=MUHAMKA_ADMIN_TOKEN:latest"
```

Atau jika belum memakai Secret Manager, set `ADMIN_TOKEN` lewat env var (ganti dengan token rahasia panjang):

```bash
gcloud run deploy muhamka-tryout-tka \
  --source . \
  --region asia-southeast2 \
  --allow-unauthenticated \
  --max-instances 1 \
  --min-instances 1 \
  --memory 512Mi \
  --set-env-vars "NODE_ENV=production,ADMIN_TOKEN=GANTI_DENGAN_TOKEN_PANITIA_PANJANG"
```

## 2. Catatan Penting untuk Database SQLite di Cloud Run
- **Gunakan `--max-instances 1` dan `--min-instances 1`** selama ujian berlangsung agar semua peserta terhubung ke satu instance yang sama dan container tidak tidur di tengah ujian.
- Untuk menyimpan data peserta & nilai secara permanen walaupun container di-deploy ulang, pasang **Cloud Storage FUSE volume** di Cloud Run ke `/mnt/data` lalu tambahkan env var:
  `DB_PATH=/mnt/data/muhamka-tka.db`
- Setelah deploy selesai, uji endpoint kesehatan di `https://<URL-CLOUD-RUN>/api/health` dan cek **Portal Admin** dengan `ADMIN_TOKEN` Anda.
