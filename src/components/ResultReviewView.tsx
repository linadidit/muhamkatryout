import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Lock, MinusCircle, XCircle } from 'lucide-react';
import { apiRequest } from '../api.ts';
import type { ExamResultResponse, SubjectId } from '../types.ts';

interface ResultReviewViewProps {
  token: string;
  subject: SubjectId;
  onBack: () => void;
}

function formatAnswerDisplay(questionType: string, answer: unknown): string {
  if (answer === null || answer === undefined) return 'Tidak dijawab';
  if (questionType === 'PG') {
    return typeof answer === 'string' && answer ? answer : 'Tidak dijawab';
  }
  if (questionType === 'PGK-MCMA') {
    return Array.isArray(answer) && answer.length > 0 ? answer.join(', ') : 'Tidak dijawab';
  }
  if (questionType === 'PGK-KATEGORI') {
    if (typeof answer !== 'object' || Array.isArray(answer)) return 'Tidak dijawab';
    const entries = Object.entries(answer as Record<string, string>);
    if (entries.length === 0) return 'Tidak dijawab';
    return entries.map(([k, v]) => `${k}: ${v === 'B' ? 'Benar' : 'Salah'}`).join(' · ');
  }
  return String(answer);
}

export function ResultReviewView({ token, subject, onBack }: ResultReviewViewProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ExamResultResponse | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiRequest<ExamResultResponse>(`/api/result?subject=${encodeURIComponent(subject)}`, { token })
      .then((res) => {
        if (active) setResult(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Gagal memuat hasil ujian.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, subject]);

  if (loading) {
    return (
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="bg-white border border-slate-200 rounded-xl p-8 h-64 animate-pulse" />
      </main>
    );
  }

  if (error || !result) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-10">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <p className="text-sm text-red-700">{error || 'Data hasil tidak ditemukan.'}</p>
          <button
            type="button"
            onClick={onBack}
            className="h-10 px-4 rounded-lg border border-slate-300 text-sm font-medium text-slate-700"
          >
            Kembali ke Daftar Sesi
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Kembali ke Daftar Sesi</span>
        </button>

        <p className="text-xs text-slate-500 tabular-nums">
          Dikumpulkan:{' '}
          {new Date(result.submittedAt).toLocaleString('id-ID', {
            dateStyle: 'medium',
            timeStyle: 'short',
          })}
        </p>
      </div>

      {/* Summary Scoreboard */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
          <div className="space-y-1">
            <p className="text-xs font-medium text-emerald-800">Hasil Tryout TKA SD</p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
              Sesi {result.title}
            </h1>
            <p className="text-sm text-slate-600">
              {result.participant.fullName} ·{' '}
              <span className="font-mono">{result.participant.participantNo}</span> ·{' '}
              {result.participant.schoolName}
            </p>
          </div>

          <div className="sm:text-right">
            <p className="text-xs font-medium text-slate-500">Skor Akhir (Skala 100)</p>
            <p className="font-mono text-4xl font-bold text-emerald-800 tabular-nums">
              {result.score.toFixed(1)}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4">
          <div className="space-y-1">
            <p className="text-xs text-slate-500">Jawaban Benar</p>
            <p className="font-mono text-2xl font-bold text-emerald-700 tabular-nums">
              {result.correctCount}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-slate-500">Jawaban Salah</p>
            <p className="font-mono text-2xl font-bold text-red-700 tabular-nums">
              {result.wrongCount}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-slate-500">Tidak Dijawab</p>
            <p className="font-mono text-2xl font-bold text-slate-700 tabular-nums">
              {result.blankCount}
            </p>
          </div>
        </div>
      </section>

      {/* Conditional Answer Key & Explanation Section */}
      {!result.released ? (
        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex items-start gap-4">
          <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Kunci Jawaban dan Pembahasan Belum Dirilis
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
              Untuk menjaga integritas ujian, kunci jawaban dan pembahasan soal hanya dapat dilihat setelah panitia merilis kunci melalui Portal Admin.
            </p>
          </div>
        </section>
      ) : (
        <section className="space-y-4">
          <h2 className="font-display text-xl font-bold text-slate-900">
            Kunci Jawaban & Pembahasan
          </h2>
          <div className="space-y-4">
            {result.reviewItems.map((item) => (
              <article
                key={item.id}
                className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-sm font-semibold text-slate-900 tabular-nums">
                    Soal {item.number} · {item.questionType}
                  </div>
                  <div className="text-xs font-semibold">
                    {item.isCorrect ? (
                      <span className="inline-flex items-center gap-1.5 text-emerald-700">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Benar</span>
                      </span>
                    ) : item.isBlank ? (
                      <span className="inline-flex items-center gap-1.5 text-slate-600">
                        <MinusCircle className="w-4 h-4" />
                        <span>Kosong</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-red-700">
                        <XCircle className="w-4 h-4" />
                        <span>Salah</span>
                      </span>
                    )}
                  </div>
                </div>

                <p className="text-sm sm:text-base text-slate-800 leading-relaxed whitespace-pre-line">
                  {item.prompt}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 text-sm">
                  <div>
                    <span className="text-xs text-slate-500 block">Jawaban Anda</span>
                    <span className="font-mono font-medium text-slate-900">
                      {formatAnswerDisplay(item.questionType, item.userAnswer)}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Kunci Jawaban</span>
                    <span className="font-mono font-semibold text-emerald-800">
                      {formatAnswerDisplay(item.questionType, item.correctAnswer)}
                    </span>
                  </div>
                </div>

                {item.explanation && (
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-sm text-slate-700 leading-relaxed">
                    <span className="font-semibold text-slate-900">Pembahasan: </span>
                    {item.explanation}
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
