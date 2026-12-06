import { useState } from 'react';
import { ArrowRight, CheckCircle2, Clock, FileText, PlayCircle } from 'lucide-react';
import type { Participant, SubjectId, SubjectSummary } from '../types.ts';

interface SubjectDashboardProps {
  participant: Participant;
  subjects: SubjectSummary[];
  loading: boolean;
  onStartExam: (subject: SubjectId) => Promise<void>;
  onOpenExam: (subject: SubjectId) => void;
  onViewResult: (subject: SubjectId) => void;
}

export function SubjectDashboard({
  participant,
  subjects,
  loading,
  onStartExam,
  onOpenExam,
  onViewResult,
}: SubjectDashboardProps) {
  const [confirmSubject, setConfirmSubject] = useState<SubjectSummary | null>(null);
  const [starting, setStarting] = useState(false);

  const handleConfirmStart = async () => {
    if (!confirmSubject) return;
    setStarting(true);
    try {
      await onStartExam(confirmSubject.id);
      setConfirmSubject(null);
    } finally {
      setStarting(false);
    }
  };

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10 space-y-8">
      {/* Participant Identity Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-emerald-800">Peserta Ruang Ujian</p>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            {participant.fullName}
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600">
            <span className="text-slate-800 font-medium">
              {participant.schoolName || 'SD/MI Peserta'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-xs text-slate-500">
              ID: {participant.participantNo}
            </span>
          </div>
        </div>

        <div className="text-sm text-slate-600 sm:text-right">
          <p className="font-medium text-slate-900">Jadwal Tryout TKA SD 2026/2027</p>
          <p className="text-xs text-slate-500">Pilih sesi mata pelajaran di bawah untuk memulai</p>
        </div>
      </section>

      {/* Subject Cards Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="bg-white border border-slate-200 rounded-xl p-6 h-56 animate-pulse"
            />
          ))}
        </div>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {subjects.map((subj) => {
            const minutes = Math.round(subj.durationSeconds / 60);
            const isSubmitted = subj.status === 'submitted';
            const isInProgress = subj.status === 'in_progress';

            return (
              <article
                key={subj.id}
                className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-6"
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <h2 className="font-display text-xl font-bold text-slate-900">
                        {subj.title}
                      </h2>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {subj.questionCount} Soal · {minutes} Menit
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 text-xs font-semibold shrink-0">
                      {isSubmitted ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-700">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Selesai</span>
                        </span>
                      ) : isInProgress ? (
                        <span className="inline-flex items-center gap-1.5 text-amber-700">
                          <Clock className="w-4 h-4" />
                          <span>Sedang Dikerjakan</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-slate-600">
                          <FileText className="w-4 h-4" />
                          <span>Belum Dimulai</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="text-sm text-slate-600 leading-relaxed">{subj.description}</p>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-sm">
                    {isSubmitted ? (
                      <>
                        <span className="text-slate-600">Nilai Akhir</span>
                        <span className="font-mono font-bold text-lg text-emerald-800 tabular-nums">
                          {subj.score !== null ? subj.score.toFixed(1) : '-'}
                        </span>
                      </>
                    ) : isInProgress ? (
                      <>
                        <span className="text-slate-600">Progres Jawaban</span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {subj.answeredCount} / {subj.questionCount} Soal
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="text-slate-600">Kunci Pembahasan</span>
                        <span className="text-slate-700 font-medium">
                          {subj.released ? 'Sudah Dirilis' : 'Belum Dirilis'}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div>
                  {isSubmitted ? (
                    <button
                      type="button"
                      onClick={() => onViewResult(subj.id)}
                      className="w-full h-11 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                    >
                      <span>Lihat Ringkasan Hasil</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  ) : isInProgress ? (
                    <button
                      type="button"
                      onClick={() => onOpenExam(subj.id)}
                      className="w-full h-11 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                    >
                      <PlayCircle className="w-4 h-4" />
                      <span>Lanjutkan Ujian</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmSubject(subj)}
                      className="w-full h-11 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                    >
                      <PlayCircle className="w-4 h-4" />
                      <span>Mulai Sesi Ujian</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Confirmation Modal before Starting Exam */}
      {confirmSubject && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="start-exam-title"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-5">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-emerald-800">Konfirmasi Mulai Ujian</p>
              <h3 id="start-exam-title" className="font-display text-xl font-bold text-slate-900">
                Sesi {confirmSubject.title}
              </h3>
            </div>

            <div className="space-y-2.5 text-sm text-slate-600 leading-relaxed">
              <p>
                Waktu pengerjaan adalah{' '}
                <strong className="text-slate-900 tabular-nums">
                  {Math.round(confirmSubject.durationSeconds / 60)} menit
                </strong>{' '}
                untuk{' '}
                <strong className="text-slate-900 tabular-nums">
                  {confirmSubject.questionCount} soal
                </strong>
                .
              </p>
              <p>
                Timer berjalan berdasarkan waktu server segera setelah Anda menekan tombol mulai.
                Jawaban akan tersimpan otomatis setiap kali Anda memilih opsi.
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={starting}
                onClick={() => setConfirmSubject(null)}
                className="h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors whitespace-nowrap"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={starting}
                onClick={handleConfirmStart}
                className="h-10 px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap"
              >
                {starting ? 'Memulai...' : 'Ya, Mulai Sekarang'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
