import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudOff,
  Flag,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import { cbtService } from '../services/cbtService.ts';
import type { ExamQuestion, ExamStateResponse, Participant, SubjectId } from '../types.ts';

interface ExamWorkspaceProps {
  token: string;
  participant: Participant;
  subject: SubjectId;
  onSubmitted: (subject: SubjectId) => void;
  onExitToDashboard: () => void;
}

type SyncState = 'saved' | 'saving' | 'pending';

function isAnswered(question: ExamQuestion, answer: unknown): boolean {
  if (answer === null || answer === undefined) return false;
  if (question.questionType === 'PG') {
    return typeof answer === 'string' && answer.length > 0;
  }
  if (question.questionType === 'PGK-MCMA') {
    return Array.isArray(answer) && answer.length > 0;
  }
  if (question.questionType === 'PGK-KATEGORI') {
    if (typeof answer !== 'object' || Array.isArray(answer)) return false;
    const obj = answer as Record<string, unknown>;
    return question.options.some((opt) => obj[opt.id] === 'B' || obj[opt.id] === 'S');
  }
  return false;
}

function formatTimer(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

function questionTypeLabel(type: ExamQuestion['questionType']): string {
  if (type === 'PG') return 'Pilihan Ganda';
  if (type === 'PGK-MCMA') return 'Pilihan Ganda Kompleks (Pilih lebih dari satu)';
  return 'Pilihan Ganda Kompleks Kategori (Benar / Salah)';
}

export function ExamWorkspace({
  token,
  participant,
  subject,
  onSubmitted,
  onExitToDashboard,
}: ExamWorkspaceProps) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [examData, setExamData] = useState<ExamStateResponse | null>(null);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [flagged, setFlagged] = useState<Set<string>>(new Set());
  const [currentIndex, setCurrentIndex] = useState(0);
  const [syncState, setSyncState] = useState<SyncState>('saved');
  const [pendingQueue, setPendingQueue] = useState<Record<string, unknown>>({});
  const [pendingFlagQueue, setPendingFlagQueue] = useState<Record<string, boolean>>({});
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Server time offset = serverNow - Date.now()
  const serverOffsetRef = useRef(0);
  const [remainingMs, setRemainingMs] = useState<number>(5400_000);
  const autoSubmittedRef = useRef(false);

  const loadExam = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await cbtService.getExamCurrent(token, subject);
      if (data.session.submittedAt !== null) {
        onSubmitted(subject);
        return;
      }
      serverOffsetRef.current = data.serverNow - Date.now();
      setExamData(data);
      setAnswers(data.answers ?? {});
      setFlagged(new Set(data.flagged ?? []));
      setRemainingMs(Math.max(0, data.session.endsAt - data.serverNow));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Gagal memuat soal ujian.');
    } finally {
      setLoading(false);
    }
  }, [subject, token, onSubmitted]);

  useEffect(() => {
    loadExam();
  }, [loadExam]);

  const handleFinalSubmit = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const entries = Object.entries(pendingQueue);
      for (const [questionId, answer] of entries) {
        await cbtService.saveAnswer(token, subject, questionId, answer);
      }
      setPendingQueue({});

      const flagEntries = Object.entries(pendingFlagQueue);
      for (const [questionId, isFlagged] of flagEntries) {
        await cbtService.saveFlag(token, subject, questionId, isFlagged);
      }
      setPendingFlagQueue({});

      await cbtService.submitExam(token, subject);
      onSubmitted(subject);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Gagal mengumpulkan jawaban.');
    } finally {
      setSubmitting(false);
    }
  }, [submitting, pendingQueue, pendingFlagQueue, token, subject, onSubmitted]);

  // Countdown tick based on server offset
  useEffect(() => {
    if (!examData) return;
    const endsAt = examData.session.endsAt;

    const timer = window.setInterval(() => {
      const estimatedServerNow = Date.now() + serverOffsetRef.current;
      const rem = Math.max(0, endsAt - estimatedServerNow);
      setRemainingMs(rem);
      if (rem <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        handleFinalSubmit();
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [examData, handleFinalSubmit]);

  const flushPendingQueue = useCallback(async () => {
    const entries = Object.entries(pendingQueue);
    const flagEntries = Object.entries(pendingFlagQueue);
    if (entries.length === 0 && flagEntries.length === 0) return;

    setSyncState('saving');
    const stillPending: Record<string, unknown> = {};
    const stillPendingFlags: Record<string, boolean> = {};
    let hadError = false;

    for (const [questionId, answer] of entries) {
      try {
        await cbtService.saveAnswer(token, subject, questionId, answer);
      } catch {
        stillPending[questionId] = answer;
        hadError = true;
      }
    }

    for (const [questionId, isFlagged] of flagEntries) {
      try {
        await cbtService.saveFlag(token, subject, questionId, isFlagged);
      } catch {
        stillPendingFlags[questionId] = isFlagged;
        hadError = true;
      }
    }

    setPendingQueue(stillPending);
    setPendingFlagQueue(stillPendingFlags);
    setSyncState(hadError ? 'pending' : 'saved');
  }, [pendingQueue, pendingFlagQueue, subject, token]);

  useEffect(() => {
    const onOnline = () => {
      flushPendingQueue();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [flushPendingQueue]);

  useEffect(() => {
    const hasPending =
      Object.keys(pendingQueue).length > 0 || Object.keys(pendingFlagQueue).length > 0;
    if (!hasPending) return;

    const retryTimer = window.setInterval(() => {
      void flushPendingQueue();
    }, 3000);

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.clearInterval(retryTimer);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [pendingQueue, pendingFlagQueue, flushPendingQueue]);

  const saveAnswer = async (questionId: string, nextAnswer: unknown) => {
    setAnswers((prev) => {
      const copy = { ...prev };
      if (nextAnswer === null) {
        delete copy[questionId];
      } else {
        copy[questionId] = nextAnswer;
      }
      return copy;
    });

    setSyncState('saving');
    try {
      await cbtService.saveAnswer(token, subject, questionId, nextAnswer);
      const remainingAnswers = { ...pendingQueue };
      delete remainingAnswers[questionId];
      setPendingQueue(remainingAnswers);
      const stillHasPending =
        Object.keys(remainingAnswers).length > 0 || Object.keys(pendingFlagQueue).length > 0;
      setSyncState(stillHasPending ? 'pending' : 'saved');
    } catch {
      setPendingQueue((prev) => ({ ...prev, [questionId]: nextAnswer }));
      setSyncState('pending');
    }
  };

  const toggleFlag = async (questionId: string) => {
    const nextFlagged = !flagged.has(questionId);
    setFlagged((prev) => {
      const copy = new Set(prev);
      if (nextFlagged) copy.add(questionId);
      else copy.delete(questionId);
      return copy;
    });
    setSyncState('saving');
    try {
      await cbtService.saveFlag(token, subject, questionId, nextFlagged);
      setPendingFlagQueue((prev) => {
        if (!(questionId in prev)) return prev;
        const copy = { ...prev };
        delete copy[questionId];
        return copy;
      });
      setSyncState(Object.keys(pendingQueue).length > 0 ? 'pending' : 'saved');
    } catch {
      setPendingFlagQueue((prev) => ({ ...prev, [questionId]: nextFlagged }));
      setSyncState('pending');
    }
  };

  const jumpToNextFlagged = () => {
    if (!examData || flagged.size === 0) return;
    const qs = examData.questions;
    for (let offset = 1; offset <= qs.length; offset++) {
      const idx = (currentIndex + offset) % qs.length;
      if (flagged.has(qs[idx].id)) {
        setCurrentIndex(idx);
        return;
      }
    }
  };

  const stats = useMemo(() => {
    if (!examData) return { answered: 0, flagged: 0, unanswered: 0 };
    let answered = 0;
    for (const q of examData.questions) {
      if (isAnswered(q, answers[q.id])) answered += 1;
    }
    return {
      answered,
      flagged: flagged.size,
      unanswered: examData.questions.length - answered,
    };
  }, [examData, answers, flagged]);

  if (loading) {
    return (
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="bg-white border border-slate-200 rounded-xl p-8 h-96 animate-pulse" />
      </main>
    );
  }

  if (loadError || !examData) {
    return (
      <main className="max-w-2xl mx-auto px-4 py-12">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="font-display text-lg font-bold text-slate-900">Gagal Memuat Sesi Ujian</h2>
          <p className="text-sm text-red-700">{loadError || 'Data soal tidak tersedia.'}</p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={loadExam}
              className="h-10 px-4 rounded-lg bg-emerald-700 text-white text-sm font-medium"
            >
              Coba Lagi
            </button>
            <button
              type="button"
              onClick={onExitToDashboard}
              className="h-10 px-4 rounded-lg border border-slate-300 text-slate-700 text-sm font-medium"
            >
              Kembali ke Daftar Sesi
            </button>
          </div>
        </div>
      </main>
    );
  }

  const questions = examData.questions;
  const currentQ = questions[currentIndex];
  const subjectTitle = subject === 'matematika' ? 'Matematika' : 'Bahasa Indonesia';
  const currentAnswer = currentQ ? answers[currentQ.id] : undefined;
  const isCriticalTime = remainingMs <= 180_000;
  const isWarningTime = !isCriticalTime && remainingMs <= 600_000;
  const pendingCount = Object.keys(pendingQueue).length + Object.keys(pendingFlagQueue).length;

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Sub-header Context Strip */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
          <span className="font-display font-bold text-slate-900">{subjectTitle}</span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span className="text-slate-700">{participant.fullName}</span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            {participant.participantNo}
          </span>
        </div>

        <div className="flex items-center gap-4 text-xs font-medium">
          {syncState === 'saving' && (
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              <span>Menyimpan jawaban...</span>
            </span>
          )}
          {syncState === 'saved' && (
            <span className="inline-flex items-center gap-1.5 text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Tersimpan di server</span>
            </span>
          )}
          {syncState === 'pending' && (
            <button
              type="button"
              onClick={flushPendingQueue}
              className="inline-flex items-center gap-1.5 text-amber-700 hover:text-amber-800 underline underline-offset-2"
            >
              <CloudOff className="w-3.5 h-3.5" />
              <span>Menunggu sinkronisasi ({pendingCount}) · Coba kirim</span>
            </button>
          )}
        </div>
      </div>

      {/* Two-Zone CBT Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Zone: Active Question Stage (~67%) */}
        {currentQ && (
          <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
            {/* Question Meta Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-display font-bold text-slate-900 tabular-nums">
                  Soal {currentQ.number} dari {questions.length}
                </span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="text-slate-600">{questionTypeLabel(currentQ.questionType)}</span>
              </div>

              <button
                type="button"
                onClick={() => toggleFlag(currentQ.id)}
                aria-pressed={flagged.has(currentQ.id)}
                className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  flagged.has(currentQ.id)
                    ? 'bg-amber-500 border-amber-600 text-white hover:bg-amber-600'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Flag className={`w-3.5 h-3.5 ${flagged.has(currentQ.id) ? 'fill-current' : ''}`} />
                <span>{flagged.has(currentQ.id) ? 'Ditandai Ragu-ragu' : 'Tandai Ragu-ragu'}</span>
              </button>
            </div>

            {/* Question Prompt */}
            <div className="text-base text-slate-900 leading-relaxed whitespace-pre-line max-w-[72ch]">
              {currentQ.prompt}
            </div>

            {/* Answer Controls by Question Type */}
            <div className="space-y-3 pt-2">
              {currentQ.questionType === 'PG' &&
                currentQ.options.map((opt) => {
                  const selected = currentAnswer === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => saveAnswer(currentQ.id, opt.id)}
                      className={`w-full text-left min-h-[48px] px-4 py-3 rounded-lg border transition-colors flex items-start gap-3.5 ${
                        selected
                          ? 'bg-emerald-50/70 border-emerald-700 text-slate-900 ring-1 ring-emerald-700'
                          : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 rounded-md flex items-center justify-center font-mono text-xs font-bold shrink-0 mt-0.5 ${
                          selected
                            ? 'bg-emerald-700 text-white'
                            : 'bg-slate-100 text-slate-700 border border-slate-200'
                        }`}
                      >
                        {opt.id}
                      </span>
                      <span className="text-sm sm:text-base leading-relaxed pt-0.5">{opt.text}</span>
                    </button>
                  );
                })}

              {currentQ.questionType === 'PGK-MCMA' && (
                <div className="space-y-2.5">
                  <p className="text-xs font-medium text-slate-500">
                    Centang semua pilihan jawaban yang benar (dapat memilih lebih dari satu):
                  </p>
                  {currentQ.options.map((opt) => {
                    const selectedList = Array.isArray(currentAnswer) ? currentAnswer : [];
                    const checked = selectedList.includes(opt.id);
                    const toggleMcma = () => {
                      const next = checked
                        ? selectedList.filter((item) => item !== opt.id)
                        : [...selectedList, opt.id].sort();
                      saveAnswer(currentQ.id, next.length > 0 ? next : null);
                    };

                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={toggleMcma}
                        className={`w-full text-left min-h-[48px] px-4 py-3 rounded-lg border transition-colors flex items-start gap-3.5 ${
                          checked
                            ? 'bg-emerald-50/70 border-emerald-700 text-slate-900 ring-1 ring-emerald-700'
                            : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <span
                          className={`w-6 h-6 rounded flex items-center justify-center shrink-0 mt-0.5 border ${
                            checked
                              ? 'bg-emerald-700 border-emerald-700 text-white'
                              : 'bg-white border-slate-300 text-transparent'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </span>
                        <div className="flex items-start gap-2.5">
                          <span className="font-mono text-xs font-bold text-slate-500 pt-1">
                            {opt.id}.
                          </span>
                          <span className="text-sm sm:text-base leading-relaxed">{opt.text}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {currentQ.questionType === 'PGK-KATEGORI' && (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700">
                        <th className="py-3 px-4">Pernyataan</th>
                        <th className="py-3 px-3 text-center w-24">Benar</th>
                        <th className="py-3 px-3 text-center w-24">Salah</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {currentQ.options.map((opt) => {
                        const obj =
                          currentAnswer && typeof currentAnswer === 'object' && !Array.isArray(currentAnswer)
                            ? (currentAnswer as Record<string, string>)
                            : {};
                        const val = obj[opt.id];

                        const setStatementVal = (choice: 'B' | 'S') => {
                          const next = { ...obj, [opt.id]: choice };
                          saveAnswer(currentQ.id, next);
                        };

                        return (
                          <tr key={opt.id} className="bg-white">
                            <td className="py-3.5 px-4 text-slate-800 leading-relaxed">
                              {opt.text}
                            </td>
                            <td className="py-3 px-3 text-center">
                              <button
                                type="button"
                                onClick={() => setStatementVal('B')}
                                aria-label={`Benar untuk ${opt.text}`}
                                className={`h-9 px-3 rounded-md text-xs font-semibold border transition-colors ${
                                  val === 'B'
                                    ? 'bg-emerald-700 border-emerald-700 text-white'
                                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                Benar
                              </button>
                            </td>
                            <td className="py-3 px-3 text-center">
                              <button
                                type="button"
                                onClick={() => setStatementVal('S')}
                                aria-label={`Salah untuk ${opt.text}`}
                                className={`h-9 px-3 rounded-md text-xs font-semibold border transition-colors ${
                                  val === 'S'
                                    ? 'bg-slate-900 border-slate-900 text-white'
                                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                Salah
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Bottom Navigation Controls */}
            <div className="pt-5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={currentIndex === 0}
                  onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                  className="h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-800 text-sm font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Sebelumnya</span>
                </button>

                <button
                  type="button"
                  onClick={() => toggleFlag(currentQ.id)}
                  aria-pressed={flagged.has(currentQ.id)}
                  className={`h-10 px-3.5 rounded-lg border text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    flagged.has(currentQ.id)
                      ? 'bg-amber-500 border-amber-600 text-white hover:bg-amber-600'
                      : 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100'
                  }`}
                >
                  <Flag className={`w-4 h-4 ${flagged.has(currentQ.id) ? 'fill-current' : ''}`} />
                  <span>Ragu-ragu</span>
                </button>

                {isAnswered(currentQ, currentAnswer) && (
                  <button
                    type="button"
                    onClick={() => saveAnswer(currentQ.id, null)}
                    className="h-10 px-3.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Kosongkan</span>
                  </button>
                )}
              </div>

              {currentIndex < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
                  className="h-10 px-5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <span>Soal Berikutnya</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowSubmitConfirm(true)}
                  className="h-10 px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Send className="w-4 h-4" />
                  <span>Selesai & Kumpulkan</span>
                </button>
              )}
            </div>
          </section>
        )}

        {/* Right Zone: Server Timer & 5x5 Question Map (~33%) */}
        <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-20">
          {/* Timer Panel */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Sisa Waktu Server</span>
              <span
                className={`text-xs font-semibold inline-flex items-center gap-1 ${
                  isCriticalTime
                    ? 'text-red-700'
                    : isWarningTime
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>
                  {isCriticalTime
                    ? 'Segera Kumpulkan'
                    : isWarningTime
                      ? 'Kurang dari 10 Menit'
                      : 'Berjalan'}
                </span>
              </span>
            </div>

            <div
              className={`font-mono text-3xl font-bold tabular-nums tracking-tight ${
                isCriticalTime
                  ? 'text-red-700'
                  : isWarningTime
                    ? 'text-amber-700'
                    : 'text-slate-900'
              }`}
            >
              {formatTimer(remainingMs)}
            </div>
          </div>

          {/* Question Navigator Map */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span className="font-display font-semibold text-sm text-slate-900">
                Daftar Nomor Soal
              </span>
              <span className="font-mono tabular-nums font-medium">
                {stats.answered}/{questions.length} Terjawab
              </span>
            </div>

            <div className="grid grid-cols-5 gap-2">
              {questions.map((q, idx) => {
                const answered = isAnswered(q, answers[q.id]);
                const isFlagged = flagged.has(q.id);
                const isActive = idx === currentIndex;

                let cellClass = 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50';
                if (isFlagged && answered) {
                  cellClass = 'bg-amber-500 border-amber-600 text-white hover:bg-amber-600';
                } else if (isFlagged) {
                  cellClass = 'bg-amber-100 border-amber-400 text-amber-950 hover:bg-amber-200';
                } else if (answered) {
                  cellClass = 'bg-emerald-700 border-emerald-700 text-white hover:bg-emerald-800';
                }

                const statusText = `${isFlagged ? 'Ragu-ragu' : ''}${isFlagged && answered ? ', ' : ''}${
                  answered ? 'Terjawab' : isFlagged ? 'Belum dijawab' : 'Kosong'
                }`;

                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    aria-label={`Buka soal nomor ${q.number} (${statusText})`}
                    title={`No. ${q.number} · ${statusText}`}
                    className={`relative h-10 rounded-lg border font-mono text-sm font-semibold tabular-nums transition-colors ${cellClass} ${
                      isActive ? 'ring-2 ring-slate-900 ring-offset-1' : ''
                    }`}
                  >
                    {q.number}
                    {isFlagged && (
                      <Flag
                        aria-hidden="true"
                        className="w-2.5 h-2.5 fill-current absolute top-1 right-1"
                      />
                    )}
                    {isFlagged && answered && (
                      <Check
                        aria-hidden="true"
                        className="w-2.5 h-2.5 stroke-[3] absolute bottom-1 right-1"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Compact Legend & Quick Jump to Flagged */}
            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-emerald-700 inline-block" />
                  <span>Terjawab ({stats.answered})</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-amber-500 inline-block" />
                  <span>Ragu ({stats.flagged})</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-white border border-slate-300 inline-block" />
                  <span>Kosong ({stats.unanswered})</span>
                </span>
              </div>

              {stats.flagged > 0 && (
                <button
                  type="button"
                  onClick={jumpToNextFlagged}
                  className="w-full h-9 px-3 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Flag className="w-3.5 h-3.5 fill-current" />
                  <span>Lompat ke Soal Ragu-ragu ({stats.flagged})</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowSubmitConfirm(true)}
              className="w-full h-11 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <Send className="w-4 h-4" />
              <span>Kumpulkan Ujian</span>
            </button>
          </div>
        </aside>
      </div>

      {/* Submit Confirmation Modal */}
      {showSubmitConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="submit-exam-title"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-5">
            <div className="space-y-1">
              <p className="text-xs font-medium text-emerald-800">Konfirmasi Pengumpulan</p>
              <h3 id="submit-exam-title" className="font-display text-xl font-bold text-slate-900">
                Kumpulkan Sesi {subjectTitle}?
              </h3>
            </div>

            <div className="grid grid-cols-3 gap-3 text-center py-3 border-y border-slate-200">
              <div>
                <p className="text-xs text-slate-500">Terjawab</p>
                <p className="font-mono text-xl font-bold text-emerald-700 tabular-nums">
                  {stats.answered}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Ragu-ragu</p>
                <p className="font-mono text-xl font-bold text-amber-700 tabular-nums">
                  {stats.flagged}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Kosong</p>
                <p className="font-mono text-xl font-bold text-slate-700 tabular-nums">
                  {stats.unanswered}
                </p>
              </div>
            </div>

            {(stats.unanswered > 0 || stats.flagged > 0) && (
              <div className="space-y-2">
                {stats.flagged > 0 && (
                  <div className="flex items-start justify-between gap-2.5 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
                    <div className="flex items-start gap-2">
                      <Flag className="w-4 h-4 shrink-0 mt-0.5 fill-current" />
                      <span>
                        Masih ada {stats.flagged} soal ditandai ragu-ragu.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowSubmitConfirm(false);
                        jumpToNextFlagged();
                      }}
                      className="text-xs font-semibold text-amber-900 underline underline-offset-2 whitespace-nowrap shrink-0"
                    >
                      Tinjau Soal
                    </button>
                  </div>
                )}

                {stats.unanswered > 0 && (
                  <div className="flex items-start gap-2.5 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Masih ada {stats.unanswered} soal belum dijawab. Setelah dikumpulkan, jawaban tidak dapat diubah lagi.
                    </span>
                  </div>
                )}
              </div>
            )}

            {submitError && (
              <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                {submitError}
              </div>
            )}

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowSubmitConfirm(false)}
                className="h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium whitespace-nowrap"
              >
                Periksa Kembali
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleFinalSubmit}
                className="h-10 px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold whitespace-nowrap"
              >
                {submitting ? 'Mengumpulkan...' : 'Ya, Kumpulkan Sekarang'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
