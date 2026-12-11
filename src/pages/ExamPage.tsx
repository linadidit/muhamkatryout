import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  HelpCircle,
  Loader2,
  Send,
} from 'lucide-react';
import {
  ALL_SUBJECTS_VALUE,
  OPTION_LETTERS,
  normalizeEducationLevel,
  type AppRoute,
  type CbtQuestion,
  type CbtResult,
  type CompletedExamPayload,
  type OptionLetter,
  type StudentCompletionReceipt,
  type StudentSession,
  type TrueFalseValue,
} from '../types/cbt';
import {
  clearActiveSession,
  getActiveSession,
  saveActiveSession,
  saveLastResultPayload,
} from '../lib/storage';
import {
  createSafeClientId,
  findCompletedResultByIdentity,
  submitResultAndClearSession,
  subscribeQuestions,
  updateActiveSessionProgress,
} from '../lib/firestoreSync';
import { ConfirmModal } from '../components/ConfirmModal';
import { RichContent } from '../components/RichContent';

interface ExamPageProps {
  onNavigate: (route: AppRoute) => void;
}

function formatRemainingTime(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function isQuestionAnswered(q: CbtQuestion, s: StudentSession): boolean {
  if (q.questionType === 'true_false_table' && q.statements?.length) {
    const tfMap = s.trueFalseAnswers?.[q.id] ?? {};
    return q.statements.every((_, idx) => Boolean(tfMap[idx]));
  }
  if (q.questionType === 'multiple_response') {
    return (s.multiAnswers?.[q.id]?.length ?? 0) > 0;
  }
  return Boolean(s.answers[q.id]);
}

export function ExamPage({ onNavigate }: ExamPageProps) {
  const [mounted, setMounted] = useState(false);
  const [loadingQuestions, setLoadingQuestions] = useState(true);
  const [allQuestions, setAllQuestions] = useState<CbtQuestion[]>([]);
  const [session, setSession] = useState<StudentSession | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [isFinishModalOpen, setIsFinishModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const hasSubmittedRef = useRef(false);
  const progressTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setMounted(true);
    const loadedSession = getActiveSession();
    setSession(loadedSession);

    if (loadedSession) {
      const endTime =
        loadedSession.startedAt + loadedSession.durationMinutes * 60 * 1000;
      const diffSec = Math.max(0, Math.floor((endTime - Date.now()) / 1000));
      setRemainingSeconds(diffSec);
    }

    const unsub = subscribeQuestions(
      (list) => {
        setAllQuestions(list);
        setLoadingQuestions(false);
      },
      () => {
        setLoadingQuestions(false);
      }
    );

    return () => {
      unsub();
      if (progressTimerRef.current !== null) {
        window.clearTimeout(progressTimerRef.current);
      }
    };
  }, []);

  const questions = useMemo(() => {
    if (!session) return [];
    const sessionLevel = normalizeEducationLevel(session.level);
    const levelMatched = allQuestions.filter(
      (q) => normalizeEducationLevel(q.level) === sessionLevel
    );
    if (
      session.selectedSubject &&
      session.selectedSubject !== ALL_SUBJECTS_VALUE
    ) {
      return levelMatched.filter((q) => q.subject === session.selectedSubject);
    }
    return levelMatched;
  }, [allQuestions, session]);

  const scheduleProgressSync = useCallback(
    (sessionId: string | undefined, answered: number, doubtful: number) => {
      if (!sessionId) return;
      if (progressTimerRef.current !== null) {
        window.clearTimeout(progressTimerRef.current);
      }
      progressTimerRef.current = window.setTimeout(() => {
        progressTimerRef.current = null;
        void updateActiveSessionProgress(sessionId, answered, doubtful);
      }, 1200);
    },
    []
  );

  const submitExam = useCallback(
    async (activeSession: StudentSession, activeQuestions: CbtQuestion[]) => {
      if (hasSubmittedRef.current) return;
      hasSubmittedRef.current = true;
      setIsSubmitting(true);
      setSubmitError('');

      if (progressTimerRef.current !== null) {
        window.clearTimeout(progressTimerRef.current);
        progressTimerRef.current = null;
      }

      const totalQuestions = activeQuestions.length;
      let correctCount = 0;

      for (const q of activeQuestions) {
        const isTf =
          q.questionType === 'true_false_table' &&
          Boolean(q.statements?.length);
        const isMulti = q.questionType === 'multiple_response';
        const selectedAnswer = activeSession.answers[q.id];
        const selectedAnswers = OPTION_LETTERS.filter((letter) =>
          (activeSession.multiAnswers?.[q.id] ?? []).includes(letter)
        );
        const expectedMulti = OPTION_LETTERS.filter((letter) =>
          (q.correctAnswers?.length ? q.correctAnswers : [q.correctAnswer]).includes(
            letter
          )
        );
        const selectedTrueFalse = activeSession.trueFalseAnswers?.[q.id];

        const isCorrect = isTf
          ? Boolean(
              q.statements?.every(
                (stmt, idx) => selectedTrueFalse?.[idx] === stmt.correctAnswer
              )
            )
          : isMulti
            ? selectedAnswers.length === expectedMulti.length &&
              selectedAnswers.every((letter, idx) => letter === expectedMulti[idx])
            : selectedAnswer === q.correctAnswer;

        if (isCorrect) correctCount += 1;
      }

      const wrongCount = totalQuestions - correctCount;
      const score =
        totalQuestions > 0
          ? Math.round((correctCount / totalQuestions) * 100)
          : 0;

      const subjectLabel =
        activeSession.selectedSubject === ALL_SUBJECTS_VALUE
          ? 'Semua Mata Pelajaran'
          : activeSession.selectedSubject;

      const sessionLevel = normalizeEducationLevel(activeSession.level);
      const submittedAt = new Date().toISOString();
      const resultId = createSafeClientId('res');
      const result: CbtResult = {
        id: resultId,
        level: sessionLevel,
        studentName: activeSession.studentName,
        schoolName: activeSession.schoolName,
        identityKey: activeSession.identityKey,
        subject: subjectLabel,
        score,
        correctCount,
        wrongCount,
        totalQuestions,
        submittedAt,
      };

      const receipt: StudentCompletionReceipt = {
        id: resultId,
        level: sessionLevel,
        studentName: activeSession.studentName,
        schoolName: activeSession.schoolName,
        subject: subjectLabel,
        totalQuestions,
        submittedAt,
      };

      const payload: CompletedExamPayload = { receipt };

      try {
        const existing = await findCompletedResultByIdentity(
          activeSession.studentName,
          activeSession.schoolName,
          subjectLabel,
          sessionLevel
        );
        if (!existing) {
          await submitResultAndClearSession(result, activeSession.sessionId);
        }
        saveLastResultPayload(payload);
        clearActiveSession();
        onNavigate('/result');
      } catch {
        hasSubmittedRef.current = false;
        setIsSubmitting(false);
        setIsFinishModalOpen(false);
        setSubmitError(
          'Gagal mengirim jawaban karena koneksi internet sedang padat atau terputus. Jawabanmu masih aman tersimpan di perangkat ini — silakan klik "Coba Kirim Ulang" atau tekan "Selesai Ujian".'
        );
      }
    },
    [onNavigate]
  );

  useEffect(() => {
    if (!mounted || !session || loadingQuestions || questions.length === 0) {
      return;
    }

    const endTime = session.startedAt + session.durationMinutes * 60 * 1000;

    const tick = () => {
      const diffSec = Math.max(0, Math.floor((endTime - Date.now()) / 1000));
      setRemainingSeconds(diffSec);
      if (diffSec <= 0 && !hasSubmittedRef.current) {
        void submitExam(session, questions);
      }
    };

    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [mounted, session, loadingQuestions, questions, submitExam]);

  if (!mounted || (session && loadingQuestions)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="flex items-center gap-2.5 text-base font-medium text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin text-sky-600" aria-hidden="true" />
          <span>Menyiapkan lembar ujian...</span>
        </div>
      </div>
    );
  }

  if (!session || questions.length === 0) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <HelpCircle className="mx-auto h-12 w-12 text-sky-600" aria-hidden="true" />
          <h1 className="mt-4 font-display text-2xl font-bold text-slate-900">
            Data Ujian Belum Tersedia
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Silakan isi nama lengkap, asal sekolah, dan pilih mata pelajaran di
            halaman awal sebelum memulai ujian.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="mt-6 inline-flex min-h-[48px] items-center justify-center rounded-xl bg-sky-600 px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-sky-700 whitespace-nowrap"
          >
            Kembali ke Halaman Awal
          </button>
        </div>
      </div>
    );
  }

  const safeIndex = Math.min(currentIndex, questions.length - 1);
  const currentQuestion = questions[safeIndex];
  const isTrueFalseQuestion =
    currentQuestion.questionType === 'true_false_table' &&
    Boolean(currentQuestion.statements?.length);
  const isMultiResponseQuestion =
    currentQuestion.questionType === 'multiple_response';
  const selectedOption = session.answers[currentQuestion.id];
  const selectedMultiOptions =
    session.multiAnswers?.[currentQuestion.id] ?? [];
  const selectedTrueFalseMap =
    session.trueFalseAnswers?.[currentQuestion.id] ?? {};
  const isDoubtful = Boolean(session.doubtful[currentQuestion.id]);

  const answeredCount = questions.filter((q) =>
    isQuestionAnswered(q, session)
  ).length;
  const doubtfulCount = questions.filter((q) =>
    Boolean(session.doubtful[q.id])
  ).length;
  const unansweredCount = questions.length - answeredCount;

  const handleSelectOption = (letter: OptionLetter) => {
    const updated: StudentSession = {
      ...session,
      answers: {
        ...session.answers,
        [currentQuestion.id]: letter,
      },
    };
    setSession(updated);
    saveActiveSession(updated);

    const nextAnswered = questions.filter((q) =>
      isQuestionAnswered(q, updated)
    ).length;
    const nextDoubtful = questions.filter((q) =>
      Boolean(updated.doubtful[q.id])
    ).length;
    scheduleProgressSync(session.sessionId, nextAnswered, nextDoubtful);
  };

  const handleToggleMultiOption = (letter: OptionLetter) => {
    const prevList = session.multiAnswers?.[currentQuestion.id] ?? [];
    const exists = prevList.includes(letter);
    const nextList = exists
      ? prevList.filter((item) => item !== letter)
      : OPTION_LETTERS.filter((l) => l === letter || prevList.includes(l));

    const updated: StudentSession = {
      ...session,
      multiAnswers: {
        ...(session.multiAnswers ?? {}),
        [currentQuestion.id]: nextList,
      },
    };
    setSession(updated);
    saveActiveSession(updated);

    const nextAnswered = questions.filter((q) =>
      isQuestionAnswered(q, updated)
    ).length;
    const nextDoubtful = questions.filter((q) =>
      Boolean(updated.doubtful[q.id])
    ).length;
    scheduleProgressSync(session.sessionId, nextAnswered, nextDoubtful);
  };

  const handleSelectTrueFalse = (rowIdx: number, value: TrueFalseValue) => {
    const prevRows = session.trueFalseAnswers?.[currentQuestion.id] ?? {};
    const updated: StudentSession = {
      ...session,
      trueFalseAnswers: {
        ...(session.trueFalseAnswers ?? {}),
        [currentQuestion.id]: {
          ...prevRows,
          [rowIdx]: value,
        },
      },
    };
    setSession(updated);
    saveActiveSession(updated);

    const nextAnswered = questions.filter((q) =>
      isQuestionAnswered(q, updated)
    ).length;
    const nextDoubtful = questions.filter((q) =>
      Boolean(updated.doubtful[q.id])
    ).length;
    scheduleProgressSync(session.sessionId, nextAnswered, nextDoubtful);
  };

  const handleToggleDoubtful = () => {
    const nextValue = !session.doubtful[currentQuestion.id];
    const updated: StudentSession = {
      ...session,
      doubtful: {
        ...session.doubtful,
        [currentQuestion.id]: nextValue,
      },
    };
    setSession(updated);
    saveActiveSession(updated);

    const nextAnswered = questions.filter((q) =>
      isQuestionAnswered(q, updated)
    ).length;
    const nextDoubtful = questions.filter((q) =>
      Boolean(updated.doubtful[q.id])
    ).length;
    scheduleProgressSync(session.sessionId, nextAnswered, nextDoubtful);
  };

  const isLastQuestion = safeIndex === questions.length - 1;
  const isLowTime = remainingSeconds <= 300 && remainingSeconds > 60;
  const isCriticalTime = remainingSeconds <= 60;
  const subjectHeaderLabel =
    session.selectedSubject === ALL_SUBJECTS_VALUE
      ? 'Semua Mata Pelajaran'
      : session.selectedSubject;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Exam Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
          <div className="min-w-0">
            <p className="truncate font-display text-base font-bold text-slate-900 sm:text-lg">
              {session.studentName}
            </p>
            <p className="truncate text-xs text-slate-500 sm:text-sm">
              <span>{normalizeEducationLevel(session.level)}</span>
              <span aria-hidden="true"> · </span>
              <span>{session.schoolName}</span>
              <span aria-hidden="true"> · </span>
              <span>{subjectHeaderLabel}</span>
            </p>
          </div>

          <div
            className={`flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 transition-colors ${
              isCriticalTime
                ? 'border-rose-300 bg-rose-50 text-rose-700'
                : isLowTime
                  ? 'border-amber-300 bg-amber-50 text-amber-800'
                  : 'border-sky-200 bg-sky-50 text-sky-800'
            }`}
            aria-live="polite"
            aria-label={`Sisa waktu ${formatRemainingTime(remainingSeconds)}`}
          >
            <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="text-right">
              <span className="hidden text-xs font-medium sm:inline">
                Sisa Waktu:{' '}
              </span>
              <span className="font-mono text-base font-bold tabular-nums sm:text-lg">
                {formatRemainingTime(remainingSeconds)}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        {submitError && (
          <div
            role="alert"
            className="mb-6 flex flex-col gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-rose-900 shadow-xs sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-3">
              <AlertCircle
                className="mt-0.5 h-5 w-5 shrink-0 text-rose-600"
                aria-hidden="true"
              />
              <p className="text-sm font-medium leading-relaxed">
                {submitError}
              </p>
            </div>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => void submitExam(session, questions)}
              className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-rose-700 disabled:opacity-60 whitespace-nowrap"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span>{isSubmitting ? 'Mengirim...' : 'Coba Kirim Ulang'}</span>
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
          {/* Left: Question Stage */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-600">
                <span className="text-sky-700">
                  Soal {safeIndex + 1} dari {questions.length}
                </span>
                <span aria-hidden="true">·</span>
                <span>{normalizeEducationLevel(session.level)}</span>
                <span aria-hidden="true">·</span>
                <span>{currentQuestion.subject}</span>
              </div>

              {isDoubtful && (
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700">
                  <Flag
                    className="h-3.5 w-3.5 fill-amber-400 text-amber-600"
                    aria-hidden="true"
                  />
                  <span>Ditandai Ragu-ragu</span>
                </div>
              )}
            </div>

            {/* Question Stem */}
            <div className="mt-6">
              {(() => {
                const isRichPassageStem =
                  ((currentQuestion.questionHtml?.match(/<p\b/gi)?.length ?? 0) > 1) ||
                  /<(?:table|ul|ol|blockquote)\b/i.test(
                    currentQuestion.questionHtml || ''
                  ) ||
                  currentQuestion.question.includes('\n') ||
                  currentQuestion.question.length > 220;

                return (
                  <div
                    className={
                      isRichPassageStem
                        ? 'text-base font-normal leading-relaxed text-slate-800 sm:text-lg sm:leading-relaxed'
                        : 'text-xl font-semibold leading-relaxed text-slate-900 sm:text-2xl sm:leading-relaxed'
                    }
                  >
                    <RichContent
                      html={currentQuestion.questionHtml}
                      fallbackText={currentQuestion.question}
                      variant="stem"
                    />
                  </div>
                );
              })()}
              {isMultiResponseQuestion && (
                <p className="mt-2.5 text-sm italic font-medium text-sky-800 sm:text-base">
                  Pilihan ganda kompleks — pilih semua jawaban yang benar.
                </p>
              )}
            </div>

            {/* Interactive Answer Area */}
            {isTrueFalseQuestion && currentQuestion.statements ? (
              <div className="mt-7 space-y-3">
                <div className="overflow-x-auto rounded-2xl border border-slate-300 bg-white">
                  <table className="w-full min-w-[460px] border-collapse text-left">
                    <thead>
                      <tr className="border-b border-slate-300 bg-sky-50/90 text-sm font-bold text-slate-900 sm:text-base">
                        <th className="px-4 py-3.5">Pernyataan</th>
                        <th className="w-24 border-l border-slate-300 px-3 py-3.5 text-center sm:w-28">
                          Benar
                        </th>
                        <th className="w-24 border-l border-slate-300 px-3 py-3.5 text-center sm:w-28">
                          Salah
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {currentQuestion.statements.map((stmt, rowIdx) => {
                        const rowChoice = selectedTrueFalseMap[rowIdx];
                        return (
                          <tr
                            key={`${stmt.label}-${rowIdx}`}
                            role="radiogroup"
                            aria-label={`Pernyataan ${stmt.label}`}
                            className="transition-colors hover:bg-slate-50/60"
                          >
                            <td className="px-4 py-4 align-middle text-base leading-relaxed text-slate-900 sm:text-lg">
                              <span className="font-bold text-slate-900">
                                {stmt.label}.
                              </span>{' '}
                              <RichContent
                                html={stmt.textHtml}
                                fallbackText={stmt.text}
                                variant="inline"
                              />
                            </td>
                            {(['Benar', 'Salah'] as const).map((choice) => {
                              const isChecked = rowChoice === choice;
                              return (
                                <td
                                  key={choice}
                                  className={`border-l border-slate-200 p-0 text-center align-middle transition-colors ${
                                    isChecked ? 'bg-sky-50' : ''
                                  }`}
                                >
                                  <button
                                    type="button"
                                    role="radio"
                                    aria-checked={isChecked}
                                    aria-label={`Pernyataan ${stmt.label}: ${choice}`}
                                    onClick={() =>
                                      handleSelectTrueFalse(rowIdx, choice)
                                    }
                                    className="flex min-h-[64px] w-full items-center justify-center p-3 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sky-600"
                                  >
                                    <span
                                      className={`flex h-6 w-6 items-center justify-center rounded-md border-2 transition-colors ${
                                        isChecked
                                          ? 'border-sky-600 bg-sky-600 text-white'
                                          : 'border-slate-400 bg-white hover:border-sky-500'
                                      }`}
                                    >
                                      {isChecked && (
                                        <Check
                                          className="h-4 w-4 stroke-[3]"
                                          aria-hidden="true"
                                        />
                                      )}
                                    </span>
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs font-medium text-slate-500">
                  Klik kotak pada kolom <strong>Benar</strong> atau{' '}
                  <strong>Salah</strong> untuk setiap pernyataan (
                  {
                    currentQuestion.statements.filter((_, i) =>
                      Boolean(selectedTrueFalseMap[i])
                    ).length
                  }
                  /{currentQuestion.statements.length} pernyataan dipilih).
                </p>
              </div>
            ) : isMultiResponseQuestion ? (
              <div className="mt-6 space-y-3.5">
                <div
                  className="space-y-3"
                  role="group"
                  aria-label={`Pilihan ganda kompleks soal nomor ${safeIndex + 1}`}
                >
                  {OPTION_LETTERS.map((letter, idx) => {
                    const optionText = currentQuestion.options[idx];
                    const isChecked = selectedMultiOptions.includes(letter);

                    return (
                      <button
                        key={letter}
                        type="button"
                        role="checkbox"
                        aria-checked={isChecked}
                        onClick={() => handleToggleMultiOption(letter)}
                        className={`group flex min-h-[60px] w-full items-center gap-4 rounded-2xl border p-4 text-left transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                          isChecked
                            ? 'border-sky-600 bg-sky-50 shadow-xs'
                            : 'border-slate-200 bg-white hover:border-sky-300 hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 transition-colors ${
                            isChecked
                              ? 'border-sky-600 bg-sky-600 text-white'
                              : 'border-slate-400 bg-white group-hover:border-sky-500'
                          }`}
                        >
                          {isChecked && (
                            <Check
                              className="h-4 w-4 stroke-[3]"
                              aria-hidden="true"
                            />
                          )}
                        </span>

                        <span
                          className={`flex-1 text-base leading-snug sm:text-lg ${
                            isChecked
                              ? 'font-semibold text-sky-950'
                              : 'font-medium text-slate-800'
                          }`}
                        >
                          <span className="font-bold">{letter}.</span>{' '}
                          <RichContent
                            html={currentQuestion.optionsHtml?.[idx]}
                            fallbackText={optionText}
                            variant="inline"
                          />
                        </span>

                        {isChecked && (
                          <span className="flex shrink-0 items-center gap-1 text-xs font-bold text-sky-700">
                            <CheckCircle2
                              className="h-5 w-5 text-sky-600"
                              aria-hidden="true"
                            />
                            <span className="hidden sm:inline">Dipilih</span>
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs font-medium text-slate-500">
                  Kamu dapat memilih lebih dari satu kotak jawaban (
                  {selectedMultiOptions.length} dipilih).
                </p>
              </div>
            ) : (
              <div
                className="mt-7 space-y-3.5"
                role="radiogroup"
                aria-label={`Pilihan jawaban soal nomor ${safeIndex + 1}`}
              >
                {OPTION_LETTERS.map((letter, idx) => {
                  const optionText = currentQuestion.options[idx];
                  const isSelected = selectedOption === letter;

                  return (
                    <button
                      key={letter}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => handleSelectOption(letter)}
                      className={`group flex min-h-[64px] w-full items-center gap-4 rounded-2xl border p-4 text-left transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                        isSelected
                          ? 'border-sky-600 bg-sky-50 shadow-xs'
                          : 'border-slate-200 bg-white hover:border-sky-300 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-base font-bold transition-colors ${
                          isSelected
                            ? 'bg-sky-600 text-white'
                            : 'bg-slate-100 text-slate-700 group-hover:bg-sky-100 group-hover:text-sky-800'
                        }`}
                      >
                        {letter}
                      </span>

                      <span
                        className={`flex-1 text-base leading-snug sm:text-lg ${
                          isSelected
                            ? 'font-semibold text-sky-950'
                            : 'font-medium text-slate-800'
                        }`}
                      >
                        <RichContent
                          html={currentQuestion.optionsHtml?.[idx]}
                          fallbackText={optionText}
                          variant="inline"
                        />
                      </span>

                      {isSelected && (
                        <span className="flex shrink-0 items-center gap-1 text-xs font-bold text-sky-700">
                          <CheckCircle2
                            className="h-5 w-5 text-sky-600"
                            aria-hidden="true"
                          />
                          <span className="hidden sm:inline">Dipilih</span>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Bottom Navigation Controls */}
            <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-6">
              <button
                type="button"
                disabled={safeIndex === 0}
                onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                <span>Sebelumnya</span>
              </button>

              <button
                type="button"
                onClick={handleToggleDoubtful}
                aria-pressed={isDoubtful}
                className={`inline-flex min-h-[48px] items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isDoubtful
                    ? 'border-amber-500 bg-amber-400 text-slate-950 hover:bg-amber-500'
                    : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                }`}
              >
                <Flag className="h-4 w-4" aria-hidden="true" />
                <span>{isDoubtful ? 'Hapus Ragu-ragu' : 'Ragu-ragu'}</span>
              </button>

              {isLastQuestion ? (
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setIsFinishModalOpen(true)}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>{isSubmitting ? 'Mengirim...' : 'Selesai Ujian'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    setCurrentIndex((prev) =>
                      Math.min(questions.length - 1, prev + 1)
                    )
                  }
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-sky-700 whitespace-nowrap shrink-0"
                >
                  <span>Selanjutnya</span>
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </section>

          {/* Right: Question Navigation Panel */}
          <aside className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
              <h2 className="font-display text-lg font-bold text-slate-900">
                Navigasi Nomor Soal
              </h2>
              <span className="text-xs font-semibold text-slate-500 tabular-nums">
                {answeredCount}/{questions.length} Terjawab
              </span>
            </div>

            <div className="mt-4 grid grid-cols-5 gap-2.5">
              {questions.map((q, idx) => {
                const isAnswered = isQuestionAnswered(q, session);
                const isQDoubtful = Boolean(session.doubtful[q.id]);
                const isActive = idx === safeIndex;

                let statusClass =
                  'border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-slate-50';
                let statusLabel = 'Belum dijawab';

                if (isQDoubtful) {
                  statusClass =
                    'border-amber-500 bg-amber-400 text-slate-950 hover:bg-amber-500';
                  statusLabel = 'Ragu-ragu';
                } else if (isAnswered) {
                  statusClass =
                    'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700';
                  statusLabel = 'Sudah dijawab';
                }

                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    aria-label={`Soal nomor ${idx + 1}, ${statusLabel}`}
                    aria-current={isActive ? 'step' : undefined}
                    className={`relative flex h-12 items-center justify-center rounded-xl border text-sm font-bold tabular-nums transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${statusClass} ${
                      isActive ? 'ring-2 ring-sky-600 ring-offset-2' : ''
                    }`}
                  >
                    <span>{idx + 1}</span>
                    {isAnswered && !isQDoubtful && (
                      <Check
                        className="absolute top-1 right-1 h-3 w-3 opacity-85"
                        aria-hidden="true"
                      />
                    )}
                    {isQDoubtful && (
                      <Flag
                        className="absolute top-1 right-1 h-2.5 w-2.5"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Status Legend */}
            <div className="mt-5 space-y-2.5 border-t border-slate-100 pt-4 text-xs font-medium text-slate-600">
              <div className="flex items-center gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-emerald-600 text-white">
                  <Check className="h-3 w-3" aria-hidden="true" />
                </span>
                <span>Sudah Dijawab ({answeredCount})</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-amber-500 bg-amber-400 text-slate-950">
                  <Flag className="h-3 w-3" aria-hidden="true" />
                </span>
                <span>Ragu-ragu ({doubtfulCount})</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="h-5 w-5 shrink-0 rounded-md border border-slate-300 bg-white" />
                <span>Belum Dijawab ({unansweredCount})</span>
              </div>
            </div>

            <div className="mt-6 border-t border-slate-100 pt-5">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setIsFinishModalOpen(true)}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>{isSubmitting ? 'Mengirim Jawaban...' : 'Selesai Ujian'}</span>
              </button>
            </div>
          </aside>
        </div>
      </main>

      <ConfirmModal
        isOpen={isFinishModalOpen}
        title="Akhiri Ujian Sekarang?"
        description="Pastikan kamu sudah memeriksa kembali jawabanmu. Setelah dikirim, jawaban tidak dapat diubah lagi."
        confirmLabel="Ya, Selesai & Kirim"
        cancelLabel="Periksa Lagi"
        tone="emerald"
        details={
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
            <div>
              <p className="text-xs text-slate-500">Dijawab</p>
              <p className="mt-0.5 font-display text-lg font-bold text-emerald-700 tabular-nums">
                {answeredCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Ragu-ragu</p>
              <p className="mt-0.5 font-display text-lg font-bold text-amber-700 tabular-nums">
                {doubtfulCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Kosong</p>
              <p className="mt-0.5 font-display text-lg font-bold text-slate-700 tabular-nums">
                {unansweredCount}
              </p>
            </div>
          </div>
        }
        onConfirm={() => {
          setIsFinishModalOpen(false);
          void submitExam(session, questions);
        }}
        onCancel={() => setIsFinishModalOpen(false)}
      />
    </div>
  );
}
