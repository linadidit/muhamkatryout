import { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Home,
  XCircle,
} from 'lucide-react';
import {
  OPTION_LETTERS,
  type AppRoute,
  type CompletedExamPayload,
} from '../types/cbt';
import {
  clearLastResultPayload,
  formatDateTimeId,
  getLastResultPayload,
} from '../lib/storage';
import { RichContent } from '../components/RichContent';

interface ResultPageProps {
  onNavigate: (route: AppRoute) => void;
}

function getEncouragement(score: number): {
  title: string;
  subtitle: string;
  accentText: string;
  ringColor: string;
} {
  if (score >= 90) {
    return {
      title: 'Luar Biasa!',
      subtitle:
        'Nilaimu sangat membanggakan. Pertahankan semangat belajarmu ya!',
      accentText: 'text-emerald-700',
      ringColor: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    };
  }
  if (score >= 75) {
    return {
      title: 'Bagus Sekali!',
      subtitle:
        'Kamu sudah mengerjakan ujian dengan sangat baik. Terus berlatih!',
      accentText: 'text-sky-700',
      ringColor: 'border-sky-200 bg-sky-50 text-sky-700',
    };
  }
  if (score >= 60) {
    return {
      title: 'Cukup Baik!',
      subtitle:
        'Hasilmu sudah cukup baik. Ayo ulangi materi yang belum kamu kuasai!',
      accentText: 'text-amber-700',
      ringColor: 'border-amber-200 bg-amber-50 text-amber-800',
    };
  }
  return {
    title: 'Tetap Semangat!',
    subtitle:
      'Jangan menyerah! Terus membaca dan berlatih soal agar nilaimu semakin tinggi.',
    accentText: 'text-sky-700',
    ringColor: 'border-sky-200 bg-sky-50 text-sky-700',
  };
}

export function ResultPage({ onNavigate }: ResultPageProps) {
  const [mounted, setMounted] = useState(false);
  const [payload, setPayload] = useState<CompletedExamPayload | null>(null);
  const [showReview, setShowReview] = useState(false);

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
          Menghitung hasil ujian...
        </p>
      </div>
    );
  }

  if (!payload) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <FileText className="mx-auto h-12 w-12 text-sky-600" aria-hidden="true" />
          <h1 className="mt-4 font-display text-2xl font-bold text-slate-900">
            Belum Ada Hasil Ujian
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

  const { result, review } = payload;
  const feedback = getEncouragement(result.score);

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-2xl space-y-6">
        {/* Main Result Card */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-10">
          <div
            className={`mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border ${feedback.ringColor}`}
          >
            <Award className="h-8 w-8" aria-hidden="true" />
          </div>

          <p className="mt-4 text-sm font-semibold text-slate-500">
            Hasil Ujian Online · {formatDateTimeId(result.submittedAt)}
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-slate-900 sm:text-4xl">
            {feedback.title}
          </h1>
          <p className="mx-auto mt-2 max-w-md text-base text-slate-600">
            {feedback.subtitle}
          </p>

          {/* Student Identity */}
          <div className="mt-6 border-y border-slate-100 py-4">
            <p className="font-display text-xl font-bold text-slate-900">
              {result.studentName}
            </p>
            <p className="mt-0.5 text-sm text-slate-600">
              <span>{result.level || 'SD/MI'}</span>
              <span aria-hidden="true"> · </span>
              <span>{result.schoolName}</span>
              {result.subject && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>{result.subject}</span>
                </>
              )}
            </p>
          </div>

          {/* Score Display */}
          <div className="mt-7">
            <p className="text-sm font-semibold text-slate-500">Skor Akhir</p>
            <p
              className={`mt-1 font-mono text-6xl font-bold tracking-tight tabular-nums sm:text-7xl ${feedback.accentText}`}
            >
              {result.score}
            </p>
            <p className="mt-1 text-xs font-medium text-slate-500">
              Skala nilai 0 – 100
            </p>
          </div>

          {/* Correct / Wrong / Total Summary */}
          <div className="mt-8 grid grid-cols-3 gap-3 sm:gap-4">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
              <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                <span>Benar</span>
              </div>
              <p className="mt-1.5 font-mono text-2xl font-bold text-emerald-700 tabular-nums sm:text-3xl">
                {result.correctCount}
              </p>
            </div>

            <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
              <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-rose-800">
                <XCircle className="h-4 w-4 text-rose-600" aria-hidden="true" />
                <span>Salah</span>
              </div>
              <p className="mt-1.5 font-mono text-2xl font-bold text-rose-700 tabular-nums sm:text-3xl">
                {result.wrongCount}
              </p>
            </div>

            <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4">
              <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-sky-800">
                <FileText className="h-4 w-4 text-sky-600" aria-hidden="true" />
                <span>Total Soal</span>
              </div>
              <p className="mt-1.5 font-mono text-2xl font-bold text-sky-700 tabular-nums sm:text-3xl">
                {result.totalQuestions}
              </p>
            </div>
          </div>

          {/* Primary Action */}
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <button
              type="button"
              onClick={handleBackHome}
              className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-sky-600 px-7 py-3.5 text-base font-bold text-white transition-colors hover:bg-sky-700 sm:w-auto whitespace-nowrap"
            >
              <Home className="h-5 w-5" aria-hidden="true" />
              <span>Kembali ke Halaman Awal</span>
            </button>

            {review.length > 0 && (
              <button
                type="button"
                onClick={() => setShowReview((prev) => !prev)}
                className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 sm:w-auto whitespace-nowrap"
              >
                <span>{showReview ? 'Tutup Tinjauan' : 'Tinjau Jawaban'}</span>
                {showReview ? (
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            )}
          </div>
        </section>

        {/* Optional Collapsible Answer Review */}
        {showReview && review.length > 0 && (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Ringkasan Jawaban Kamu
            </h2>
            <div className="mt-4 divide-y divide-slate-100">
              {review.map((item, idx) => {
                const selectedIdx = item.selectedAnswer
                  ? OPTION_LETTERS.indexOf(item.selectedAnswer)
                  : -1;
                const correctIdx = OPTION_LETTERS.indexOf(item.correctAnswer);

                return (
                  <div key={item.questionId} className="py-4 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-xs font-semibold text-slate-500">
                        Soal {idx + 1} · {item.subject}
                      </p>
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-bold ${
                          item.isCorrect ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {item.isCorrect ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Benar</span>
                          </>
                        ) : (
                          <>
                            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Salah</span>
                          </>
                        )}
                      </span>
                    </div>
                    <div
                      className={`mt-1.5 text-sm leading-relaxed sm:text-base ${
                        ((item.questionHtml?.match(/<p\b/gi)?.length ?? 0) > 1) ||
                        /<(?:table|ul|ol|blockquote)\b/i.test(
                          item.questionHtml || ''
                        ) ||
                        item.question.includes('\n') ||
                        item.question.length > 220
                          ? 'font-normal text-slate-800'
                          : 'font-semibold text-slate-900'
                      }`}
                    >
                      <RichContent
                        html={item.questionHtml}
                        fallbackText={item.question}
                        variant="compact"
                      />
                    </div>
                    {item.questionType === 'true_false_table' &&
                    item.statements?.length ? (
                      <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
                        <table className="w-full min-w-[420px] border-collapse text-left text-xs sm:text-sm">
                          <thead>
                            <tr className="border-b border-slate-200 bg-sky-50/80 font-bold text-slate-800">
                              <th className="px-3 py-2">Pernyataan</th>
                              <th className="w-24 border-l border-slate-200 px-3 py-2 text-center">
                                Jawabanmu
                              </th>
                              <th className="w-24 border-l border-slate-200 px-3 py-2 text-center">
                                Kunci
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {item.statements.map((stmt, rowIdx) => {
                              const picked = item.selectedTrueFalse?.[rowIdx];
                              const rowRight = picked === stmt.correctAnswer;
                              return (
                                <tr key={`${stmt.label}-${rowIdx}`}>
                                  <td className="px-3 py-2 text-slate-800">
                                    <span className="font-semibold">
                                      {stmt.label}.
                                    </span>{' '}
                                    <RichContent
                                      html={stmt.textHtml}
                                      fallbackText={stmt.text}
                                      variant="inline"
                                    />
                                  </td>
                                  <td
                                    className={`border-l border-slate-200 px-3 py-2 text-center font-semibold ${
                                      rowRight
                                        ? 'text-emerald-700'
                                        : 'text-rose-700'
                                    }`}
                                  >
                                    {picked || 'Kosong'}
                                  </td>
                                  <td className="border-l border-slate-200 px-3 py-2 text-center font-semibold text-emerald-700">
                                    {stmt.correctAnswer}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : item.questionType === 'multiple_response' ? (
                      <div className="mt-2 space-y-1 text-xs sm:text-sm">
                        <p className="text-slate-500 italic">
                          Pilihan ganda kompleks — pilih semua jawaban yang benar.
                        </p>
                        <div className="text-slate-600">
                          Jawabanmu:{' '}
                          <span
                            className={`font-semibold ${
                              item.isCorrect ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {item.selectedAnswers && item.selectedAnswers.length > 0
                              ? item.selectedAnswers.map((l, i) => {
                                  const optIdx = OPTION_LETTERS.indexOf(l);
                                  return (
                                    <span key={l}>
                                      {i > 0 && ' · '}
                                      {l}.{' '}
                                      <RichContent
                                        html={item.optionsHtml?.[optIdx]}
                                        fallbackText={item.options[optIdx]}
                                        variant="inline"
                                      />
                                    </span>
                                  );
                                })
                              : 'Tidak dijawab'}
                          </span>
                        </div>
                        {!item.isCorrect && (
                          <div className="text-slate-600">
                            Jawaban Benar:{' '}
                            <span className="font-semibold text-emerald-700">
                              {(item.correctAnswers?.length
                                ? item.correctAnswers
                                : [item.correctAnswer]
                              ).map((l, i) => {
                                const optIdx = OPTION_LETTERS.indexOf(l);
                                return (
                                  <span key={l}>
                                    {i > 0 && ' · '}
                                    {l}.{' '}
                                    <RichContent
                                      html={item.optionsHtml?.[optIdx]}
                                      fallbackText={item.options[optIdx]}
                                      variant="inline"
                                    />
                                  </span>
                                );
                              })}
                            </span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="mt-2 space-y-1 text-xs sm:text-sm">
                        <div className="text-slate-600">
                          Jawabanmu:{' '}
                          <span
                            className={`font-semibold ${
                              item.isCorrect ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {item.selectedAnswer && selectedIdx >= 0 ? (
                              <>
                                {item.selectedAnswer}.{' '}
                                <RichContent
                                  html={item.optionsHtml?.[selectedIdx]}
                                  fallbackText={item.options[selectedIdx]}
                                  variant="inline"
                                />
                              </>
                            ) : (
                              'Tidak dijawab'
                            )}
                          </span>
                        </div>
                        {!item.isCorrect && (
                          <div className="text-slate-600">
                            Jawaban Benar:{' '}
                            <span className="font-semibold text-emerald-700">
                              {item.correctAnswer}.{' '}
                              <RichContent
                                html={item.optionsHtml?.[correctIdx]}
                                fallbackText={item.options[correctIdx]}
                                variant="inline"
                              />
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
