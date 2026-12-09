import { useEffect, useState } from 'react';
import { CheckCircle2, FileText, Home, ShieldCheck } from 'lucide-react';
import {
  type AppRoute,
  type CompletedExamPayload,
} from '../types/cbt';
import {
  clearLastResultPayload,
  formatDateTimeId,
  getLastResultPayload,
} from '../lib/storage';

interface ResultPageProps {
  onNavigate: (route: AppRoute) => void;
}

export function ResultPage({ onNavigate }: ResultPageProps) {
  const [mounted, setMounted] = useState(false);
  const [payload, setPayload] = useState<CompletedExamPayload | null>(null);

  useEffect(() => {
    setMounted(true);
    setPayload(getLastResultPayload());
  }, []);

  const handleBackHome = () => {
    clearLastResultPayload();
    onNavigate('/');
  };

  if (!mounted) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <p className="text-base font-medium text-slate-600">
          Menyimpan data ujian...
        </p>
      </div>
    );
  }

  const summary = payload?.receipt ?? payload?.result ?? null;

  if (!summary) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <FileText className="mx-auto h-12 w-12 text-sky-600" aria-hidden="true" />
          <h1 className="mt-4 font-display text-2xl font-bold text-slate-900">
            Belum Ada Ujian yang Diselesaikan
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Kamu belum menyelesaikan sesi ujian. Mulai ujian baru dari halaman
            utama.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="mt-6 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-sky-600 px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-sky-700 whitespace-nowrap"
          >
            <Home className="h-4 w-4" aria-hidden="true" />
            <span>Kembali ke Halaman Awal</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-2xl">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-10">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-700">
            <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
          </div>

          <p className="mt-4 text-sm font-semibold text-slate-500">
            Bukti Penyelesaian Ujian · {formatDateTimeId(summary.submittedAt)}
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-slate-900 sm:text-4xl">
            Ujian Selesai!
          </h1>
          <p className="mx-auto mt-2 max-w-md text-base leading-relaxed text-slate-600">
            Terima kasih telah mengerjakan ujian dengan tertib. Seluruh
            jawabanmu sudah tersimpan aman ke sistem.
          </p>

          {/* Student Identity */}
          <div className="mt-6 border-y border-slate-100 py-4">
            <p className="font-display text-xl font-bold text-slate-900">
              {summary.studentName}
            </p>
            <p className="mt-0.5 text-sm text-slate-600">
              <span>{summary.level || 'SD/MI'}</span>
              <span aria-hidden="true"> · </span>
              <span>{summary.schoolName}</span>
              {summary.subject && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>{summary.subject}</span>
                </>
              )}
            </p>
          </div>

          {/* Neutral Completion Summary (No Score Shown to Student) */}
          <div className="mt-7 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
            <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4">
              <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-sky-800">
                <FileText className="h-4 w-4 text-sky-600" aria-hidden="true" />
                <span>Total Soal Ujian</span>
              </div>
              <p className="mt-1.5 font-mono text-2xl font-bold text-sky-700 tabular-nums sm:text-3xl">
                {summary.totalQuestions}
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
              <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-emerald-800">
                <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                <span>Status Jawaban</span>
              </div>
              <p className="mt-1.5 font-display text-xl font-bold text-emerald-700 sm:text-2xl">
                Terkirim
              </p>
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 px-5 py-4 text-sm leading-relaxed text-slate-700">
            Hasil nilai dan skor akhir ujian hanya ditampilkan kepada guru di{' '}
            <span className="font-semibold text-slate-900">Panel Guru</span>.
            Silakan tunggu informasi nilai resmi dari Bapak/Ibu Guru.
          </div>

          <div className="mt-8 flex justify-center">
            <button
              type="button"
              onClick={handleBackHome}
              className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-sky-600 px-7 py-3.5 text-base font-bold text-white transition-colors hover:bg-sky-700 sm:w-auto whitespace-nowrap"
            >
              <Home className="h-5 w-5" aria-hidden="true" />
              <span>Kembali ke Halaman Awal</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
