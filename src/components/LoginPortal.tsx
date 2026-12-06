import { useState, type FormEvent } from 'react';
import { ArrowRight, BookOpen, CheckSquare, Clock, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../api.ts';
import type { Participant } from '../types.ts';

interface LoginPortalProps {
  onLoginSuccess: (token: string, participant: Participant) => void;
  onOpenAdmin: () => void;
}

export function LoginPortal({ onLoginSuccess, onOpenAdmin }: LoginPortalProps) {
  const [participantNo, setParticipantNo] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [heroFailed, setHeroFailed] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ token: string; participant: Participant }>('/api/login', {
        method: 'POST',
        body: { participantNo, accessCode },
      });
      onLoginSuccess(res.token, res.participant);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-10">
      {/* 2-Column Split Hero */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left: Login Form & Institutional Intro */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col justify-between">
          <div className="space-y-6">
            <div className="space-y-2.5">
              <p className="text-xs font-medium text-emerald-800 tracking-wide">
                SMP Muhammadiyah Kembaran · Tahun Ajaran 2026/2027
              </p>
              <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
                Tryout Tes Kemampuan Akademik SD/MI
              </h1>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl">
                Masuk menggunakan nomor peserta dan kode akses dari panitia untuk mengerjakan sesi Matematika dan Bahasa Indonesia.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="participantNo"
                  className="block text-sm font-medium text-slate-800 mb-1.5"
                >
                  Nomor Peserta
                </label>
                <input
                  id="participantNo"
                  type="text"
                  autoComplete="username"
                  required
                  value={participantNo}
                  onChange={(e) => setParticipantNo(e.target.value)}
                  placeholder="Masukkan nomor peserta"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-slate-900 font-mono text-sm placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
                />
              </div>

              <div>
                <label
                  htmlFor="accessCode"
                  className="block text-sm font-medium text-slate-800 mb-1.5"
                >
                  Kode Akses
                </label>
                <input
                  id="accessCode"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={accessCode}
                  onChange={(e) => setAccessCode(e.target.value)}
                  placeholder="Masukkan kode akses peserta"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-slate-900 font-mono text-sm placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
                >
                  {error}
                </div>
              )}

              <div className="pt-1">
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-11 px-6 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>{submitting ? 'Memeriksa...' : 'Masuk ke Ruang Ujian'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </form>
          </div>

          <div className="mt-8 pt-5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
            <span>Gunakan nomor peserta dan kode akses resmi dari panitia ujian.</span>
            <button
              type="button"
              onClick={onOpenAdmin}
              className="text-emerald-700 hover:text-emerald-800 font-medium underline underline-offset-2 whitespace-nowrap shrink-0"
            >
              Masuk sebagai Panitia Admin
            </button>
          </div>
        </div>

        {/* Right: Editorial Classroom Preview Photo */}
        <div className="lg:col-span-6 relative rounded-xl overflow-hidden border border-slate-200 bg-slate-900 min-h-[300px]">
          {!heroFailed ? (
            <img
              src="/src/assets/images/hero_tryout_academic_1796562233869.jpg"
              alt="Suasana belajar dan pengerjaan Tryout TKA SD berbasis komputer"
              referrerPolicy="no-referrer"
              onError={() => setHeroFailed(true)}
              className="w-full h-full lg:h-full object-cover"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-emerald-950 via-slate-900 to-slate-800 flex items-center justify-center p-8">
              <div className="text-center text-white space-y-2">
                <BookOpen className="w-10 h-10 mx-auto text-emerald-400" />
                <p className="font-display text-lg font-semibold">Portal CBT Tryout TKA SD</p>
              </div>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/25 to-transparent flex flex-col justify-end p-6 sm:p-8">
            <div className="max-w-lg space-y-1.5 text-white">
              <p className="text-xs font-medium text-emerald-300">
                Matematika · Bahasa Indonesia
              </p>
              <h2 className="font-display text-xl sm:text-2xl font-semibold leading-snug">
                Sistem Ujian Berbasis Komputer dengan Penyimpanan Otomatis
              </h2>
              <p className="text-sm text-slate-200 leading-relaxed">
                Setiap jawaban tersimpan langsung ke server dengan waktu hitung mundur tersinkronisasi untuk menjamin kelancaran ujian.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 4-Column Specification Strip below Hero Split */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center gap-2 text-emerald-800">
            <BookOpen className="w-4 h-4 shrink-0" />
            <h3 className="font-display text-sm font-semibold text-slate-900">2 Mata Pelajaran</h3>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            Sesi terpisah untuk Matematika dan Bahasa Indonesia tingkat SD/MI.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center gap-2 text-emerald-800">
            <Clock className="w-4 h-4 shrink-0" />
            <h3 className="font-display text-sm font-semibold text-slate-900">25 Soal · 90 Menit</h3>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            Timer berbasis waktu server tetap akurat meskipun halaman dimuat ulang.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center gap-2 text-emerald-800">
            <CheckSquare className="w-4 h-4 shrink-0" />
            <h3 className="font-display text-sm font-semibold text-slate-900">3 Tipe Soal TKA</h3>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            Mendukung Pilihan Ganda (PG), PGK-MCMA, dan PGK Kategori Benar/Salah.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center gap-2 text-emerald-800">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <h3 className="font-display text-sm font-semibold text-slate-900">Penilaian Aman</h3>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            Kunci jawaban disimpan di server dan hanya terbuka setelah dirilis panitia.
          </p>
        </div>
      </section>
    </main>
  );
}
