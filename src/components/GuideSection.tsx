export function GuideSection({ onBack }: { onBack: () => void }) {
  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10 space-y-8">
      <div className="space-y-2">
        <p className="text-xs font-medium text-emerald-800">Panduan Resmi Peserta</p>
        <h1 className="font-display text-3xl font-bold text-slate-900">
          Tata Tertib & Petunjuk Pengerjaan CBT
        </h1>
        <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
          Bacalah petunjuk berikut sebelum memulai sesi Matematika maupun Bahasa Indonesia pada Tryout TKA SD SMP Muhammadiyah Kembaran.
        </p>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
        <div className="p-6 space-y-2">
          <h2 className="font-display text-lg font-semibold text-slate-900">
            01. Akses Peserta ke Ruang Ujian
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Peserta langsung masuk ke ruang ujian dengan mengisi Nama Peserta dan Nama Sekolah pada halaman beranda (tanpa kode akses atau akun email). Data peserta dan hasil pengerjaan otomatis tersimpan dan hanya dapat dipantau oleh panitia melalui Portal Admin.
          </p>
        </div>

        <div className="p-6 space-y-2">
          <h2 className="font-display text-lg font-semibold text-slate-900">
            02. Tipe Soal yang Diujikan
          </h2>
          <ul className="text-sm text-slate-600 space-y-2 leading-relaxed list-disc pl-5">
            <li>
              <strong className="text-slate-900">PG (Pilihan Ganda):</strong> Pilih tepat satu jawaban paling benar dari opsi A, B, C, atau D.
            </li>
            <li>
              <strong className="text-slate-900">PGK-MCMA (Pilihan Ganda Kompleks):</strong> Centang lebih dari satu jawaban benar sesuai perintah pada soal.
            </li>
            <li>
              <strong className="text-slate-900">PGK-Kategori (Benar / Salah):</strong> Tentukan nilai Benar atau Salah untuk setiap pernyataan yang disajikan.
            </li>
          </ul>
        </div>

        <div className="p-6 space-y-2">
          <h2 className="font-display text-lg font-semibold text-slate-900">
            03. Timer Server & Simpan Otomatis
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Setiap sesi berdurasi 90 menit untuk 25 soal. Jawaban disimpan otomatis ke server setiap kali dipilih. Jika koneksi internet terputus sementara, jawaban ditahan dalam antrean sinkronisasi hingga koneksi pulih kembali. Saat waktu habis, sistem mengumpulkan ujian secara otomatis.
          </p>
        </div>

        <div className="p-6 space-y-2">
          <h2 className="font-display text-lg font-semibold text-slate-900">
            04. Pengumuman Nilai & Pembahasan
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Skor akhir langsung dihitung oleh server setelah ujian dikumpulkan. Kunci jawaban dan pembahasan hanya dapat diakses setelah panitia menekan tombol rilis kunci di Portal Admin.
          </p>
        </div>
      </section>

      <div>
        <button
          type="button"
          onClick={onBack}
          className="h-11 px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors"
        >
          Kembali ke Beranda
        </button>
      </div>
    </main>
  );
}
