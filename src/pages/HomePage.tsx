import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Clock,
  GraduationCap,
  Layers,
  Loader2,
  Play,
  School,
  ShieldCheck,
  User,
} from 'lucide-react';
import {
  ALL_SUBJECTS_VALUE,
  EDUCATION_LEVELS,
  normalizeEducationLevel,
  type ActiveExamSession,
  type AppRoute,
  type CbtQuestion,
  type EducationLevel,
  type StudentSession,
} from '../types/cbt';
import {
  clearActiveSession,
  getActiveSession,
  isGuruUnlocked,
  saveActiveSession,
  setGuruUnlocked,
} from '../lib/storage';
import {
  DEFAULT_APP_TITLE,
  DEFAULT_EXAM_DURATION_MINUTES,
  DEFAULT_HERO_IMAGE_URL,
  createActiveSessionDoc,
  createSafeClientId,
  deleteActiveSessionDoc,
  ensureDefaultExamData,
  findCompletedResultByIdentity,
  makeIdentityKey,
  sanitizeHeroImageUrl,
  subscribeExamSettings,
  subscribeQuestions,
} from '../lib/firestoreSync';
import { PinModal } from '../components/PinModal';

interface HomePageProps {
  onNavigate: (route: AppRoute) => void;
}

export function HomePage({ onNavigate }: HomePageProps) {
  const [mounted, setMounted] = useState(false);
  const [loadingSync, setLoadingSync] = useState(true);
  const [questions, setQuestions] = useState<CbtQuestion[]>([]);
  const [appTitle, setAppTitle] = useState(DEFAULT_APP_TITLE);
  const [durationMinutes, setDurationMinutes] = useState(
    DEFAULT_EXAM_DURATION_MINUTES
  );
  const [heroImageUrl, setHeroImageUrl] = useState(DEFAULT_HERO_IMAGE_URL);
  const [activeSession, setActiveSession] = useState<StudentSession | null>(null);

  const [selectedLevel, setSelectedLevel] = useState<EducationLevel>('SD/MI');
  const [studentName, setStudentName] = useState('');
  const [schoolName, setSchoolName] = useState('');
  const [selectedSubject, setSelectedSubject] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<{
    studentName?: string;
    schoolName?: string;
    subject?: string;
    general?: string;
  }>({});

  const [isPinModalOpen, setIsPinModalOpen] = useState(false);
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setMounted(true);
    setActiveSession(getActiveSession());

    let active = true;
    void ensureDefaultExamData().catch(() => {
      if (active) {
        setErrors((prev) => ({
          ...prev,
          general: 'Gagal terhubung ke server ujian. Silakan muat ulang halaman.',
        }));
      }
    });

    const unsubQuestions = subscribeQuestions(
      (list) => {
        if (!active) return;
        setQuestions(list);
        setLoadingSync(false);
      },
      () => {
        if (active) setLoadingSync(false);
      }
    );

    const unsubSettings = subscribeExamSettings((settings) => {
      if (!active) return;
      const rawTitle = settings.appTitle?.trim() || DEFAULT_APP_TITLE;
      const nextTitle =
        rawTitle === 'Ujian Pintar SD/MI' ? DEFAULT_APP_TITLE : rawTitle;
      setAppTitle(nextTitle);
      setDurationMinutes(settings.durationMinutes);
      setHeroImageUrl(sanitizeHeroImageUrl(settings.heroImageUrl));
      setImageError(false);
    });

    return () => {
      active = false;
      unsubQuestions();
      unsubSettings();
    };
  }, []);

  useEffect(() => {
    document.title = `${appTitle} (${selectedLevel}) — Aplikasi CBT Online`;
  }, [appTitle, selectedLevel]);

  const levelQuestions = useMemo(
    () =>
      questions.filter(
        (q) => normalizeEducationLevel(q.level) === selectedLevel
      ),
    [questions, selectedLevel]
  );

  const subjectStats = useMemo(() => {
    const counts = new Map<string, number>();
    for (const q of levelQuestions) {
      counts.set(q.subject, (counts.get(q.subject) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, count]) => ({
      name,
      count,
    }));
  }, [levelQuestions]);

  useEffect(() => {
    if (subjectStats.length === 0) {
      if (selectedSubject !== '') {
        setSelectedSubject('');
      }
      return;
    }

    if (!subjectStats.some((s) => s.name === selectedSubject)) {
      setSelectedSubject(subjectStats[0].name);
    }
  }, [subjectStats, selectedSubject]);

  const selectedQuestionsCount = useMemo(() => {
    if (!selectedSubject) return 0;
    if (selectedSubject === ALL_SUBJECTS_VALUE) return levelQuestions.length;
    return levelQuestions.filter((q) => q.subject === selectedSubject).length;
  }, [levelQuestions, selectedSubject]);

  const selectedSubjectLabel =
    levelQuestions.length === 0
      ? 'Belum Ada Soal'
      : !selectedSubject || selectedSubject === ALL_SUBJECTS_VALUE
        ? 'Pilih Mata Pelajaran'
        : selectedSubject;

  const handleOpenGuru = () => {
    if (isGuruUnlocked()) {
      onNavigate('/guru');
    } else {
      setIsPinModalOpen(true);
    }
  };

  const handlePinSuccess = () => {
    setGuruUnlocked(true);
    setIsPinModalOpen(false);
    onNavigate('/guru');
  };

  const handleStartExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const trimmedName = studentName.trim();
    const trimmedSchool = schoolName.trim();

    const nextErrors: typeof errors = {};
    if (!trimmedName) {
      nextErrors.studentName = 'Nama lengkap wajib diisi sebelum memulai ujian.';
    }
    if (!trimmedSchool) {
      nextErrors.schoolName = 'Asal sekolah wajib diisi sebelum memulai ujian.';
    }
    if (!selectedSubject) {
      nextErrors.subject = 'Silakan pilih mata pelajaran terlebih dahulu.';
    }
    if (!loadingSync && selectedQuestionsCount === 0) {
      nextErrors.general = `Belum ada soal ujian jenjang ${selectedLevel} untuk mata pelajaran yang dipilih. Silakan hubungi guru melalui Panel Guru.`;
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    setErrors({});

    try {
      const existingResult = await findCompletedResultByIdentity(
        trimmedName,
        trimmedSchool,
        selectedSubject,
        selectedLevel
      );
      if (existingResult) {
        setErrors({
          general: `Peserta "${existingResult.studentName}" dari "${existingResult.schoolName}" sudah menyelesaikan ujian mata pelajaran "${selectedSubject}" (${selectedLevel}) dan tidak dapat mengulangi mata pelajaran ini, kecuali data hasil tersebut dihapus oleh guru. Anda tetap dapat memilih mata pelajaran lain.`,
        });
        setSubmitting(false);
        return;
      }

      const sessionId = createSafeClientId('sess');
      const identityKey = makeIdentityKey(trimmedName, trimmedSchool);
      const startedAt = Date.now();

      const cloudSession: ActiveExamSession = {
        id: sessionId,
        level: selectedLevel,
        studentName: trimmedName,
        schoolName: trimmedSchool,
        identityKey,
        selectedSubject,
        startedAt,
        durationMinutes,
        answeredCount: 0,
        doubtfulCount: 0,
        totalQuestions: selectedQuestionsCount,
        status: 'in_progress',
        lastUpdatedAt: new Date().toISOString(),
      };

      await createActiveSessionDoc(cloudSession);

      const localSession: StudentSession = {
        sessionId,
        level: selectedLevel,
        studentName: trimmedName,
        schoolName: trimmedSchool,
        identityKey,
        selectedSubject,
        startedAt,
        durationMinutes,
        answers: {},
        doubtful: {},
      };

      saveActiveSession(localSession);
      onNavigate('/exam');
    } catch {
      setErrors({
        general:
          'Gagal menyimpan data pendaftaran ke sistem. Periksa koneksi internet lalu coba lagi.',
      });
      setSubmitting(false);
    }
  };

  const handleResumeSession = () => {
    onNavigate('/exam');
  };

  const handleDiscardSession = async () => {
    if (activeSession?.sessionId) {
      try {
        await deleteActiveSessionDoc(activeSession.sessionId);
      } catch {
        // Ignore if already removed by teacher
      }
    }
    clearActiveSession();
    setActiveSession(null);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 py-4 sm:px-6 lg:px-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-600 text-white">
              <GraduationCap className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="font-display">{appTitle}</span>
          </a>

          <button
            type="button"
            onClick={handleOpenGuru}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
          >
            <ShieldCheck className="h-4 w-4 text-sky-600" aria-hidden="true" />
            <span>Panel Guru</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <div className="grid w-full grid-cols-1 items-stretch gap-8 lg:grid-cols-12 lg:gap-10">
          {/* Left Column: Welcome Info & Visual */}
          <section className="flex flex-col justify-between gap-6 lg:col-span-6">
            <div className="space-y-4">
              <p className="text-sm font-semibold text-sky-700">
                Ujian Berbasis Komputer · Jenjang {selectedLevel}
              </p>
              <h1
                className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl lg:text-[2.65rem] lg:leading-[1.15]"
                style={{ textWrap: 'balance' }}
              >
                Selamat Datang di Ruang Ujian Online Siswa
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-slate-600">
                Pilih jenjang pendidikan (SD/MI atau SMP/MTs), isi nama lengkap,
                asal sekolah, dan mata pelajaran pada formulir di sebelah kanan.
                Data ujianmu langsung tersimpan dan terpantau oleh guru secara
                real-time.
              </p>
            </div>

            {/* Hero Educational Illustration */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              {!imageError ? (
                <img
                  src={heroImageUrl}
                  alt="Ilustrasi halaman utama ruang ujian online siswa"
                  referrerPolicy="no-referrer"
                  onError={() => setImageError(true)}
                  className="aspect-4/3 w-full object-cover"
                />
              ) : (
                <div className="flex aspect-4/3 w-full flex-col items-center justify-center bg-sky-50 p-8 text-center">
                  <BookOpen className="h-14 w-14 text-sky-600" aria-hidden="true" />
                  <p className="mt-3 font-display text-lg font-bold text-slate-800">
                    Siap Mengikuti Ujian
                  </p>
                </div>
              )}
            </div>

            {/* Exam Info Strip */}
            <div className="grid grid-cols-3 divide-x divide-slate-200 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="pr-3">
                <p className="text-xs font-medium text-slate-500">Jumlah Soal</p>
                <p className="mt-1 flex items-center gap-1.5 font-display text-lg font-bold text-slate-900 tabular-nums sm:text-xl">
                  <BookOpen className="h-4 w-4 text-sky-600 shrink-0" aria-hidden="true" />
                  <span>
                    {!mounted || loadingSync ? '...' : `${selectedQuestionsCount} Soal`}
                  </span>
                </p>
              </div>
              <div className="px-3">
                <p className="text-xs font-medium text-slate-500">Durasi Ujian</p>
                <p className="mt-1 flex items-center gap-1.5 font-display text-lg font-bold text-slate-900 tabular-nums sm:text-xl">
                  <Clock className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
                  <span>{mounted ? `${durationMinutes} Menit` : '...'}</span>
                </p>
              </div>
              <div className="pl-3">
                <p className="text-xs font-medium text-slate-500">Mata Pelajaran</p>
                <p className="mt-1 truncate text-sm font-semibold text-slate-800 sm:text-base">
                  {mounted ? selectedSubjectLabel : '...'}
                </p>
              </div>
            </div>
          </section>

          {/* Right Column: Registration Card */}
          <section className="flex flex-col justify-center lg:col-span-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
              {mounted && activeSession && (
                <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4">
                  <p className="text-sm font-bold text-amber-950">
                    Sesi Ujian Sebelumnya Masih Aktif
                  </p>
                  <p className="mt-1 text-sm text-amber-900">
                    Peserta{' '}
                    <span className="font-semibold">
                      {activeSession.studentName}
                    </span>{' '}
                    ({activeSession.schoolName} ·{' '}
                    {normalizeEducationLevel(activeSession.level)}
                    {activeSession.selectedSubject &&
                    activeSession.selectedSubject !== ALL_SUBJECTS_VALUE
                      ? ` · ${activeSession.selectedSubject}`
                      : ''}
                    ) belum menyelesaikan ujian.
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleResumeSession}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-600 whitespace-nowrap shrink-0"
                    >
                      <span>Lanjutkan Ujian</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDiscardSession()}
                      className="inline-flex min-h-[40px] items-center rounded-xl border border-amber-300 bg-white px-3.5 py-2 text-sm font-semibold text-amber-900 transition-colors hover:bg-amber-100 whitespace-nowrap shrink-0"
                    >
                      Mulai Peserta Baru
                    </button>
                  </div>
                </div>
              )}

              <div className="border-b border-slate-100 pb-5">
                <h2 className="font-display text-2xl font-bold text-slate-900">
                  Formulir Data Peserta
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Pilih jenjang sekolah, lengkapi identitasmu, lalu pilih mata pelajaran.
                </p>
              </div>

              <form onSubmit={(e) => void handleStartExam(e)} noValidate className="mt-6 space-y-5">
                {errors.general && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium leading-relaxed text-rose-700"
                  >
                    {errors.general}
                  </div>
                )}

                <div>
                  <span className="mb-2 block text-sm font-semibold text-slate-800">
                    Pilih Jenjang Ujian <span className="text-rose-600">*</span>
                  </span>
                  <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Pilih Jenjang Pendidikan">
                    {EDUCATION_LEVELS.map((lvl) => {
                      const isActive = selectedLevel === lvl;
                      const countForLevel = questions.filter(
                        (q) => normalizeEducationLevel(q.level) === lvl
                      ).length;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          role="radio"
                          aria-checked={isActive}
                          onClick={() => {
                            setSelectedLevel(lvl);
                            if (errors.general || errors.subject) {
                              setErrors((prev) => ({
                                ...prev,
                                general: undefined,
                                subject: undefined,
                              }));
                            }
                          }}
                          className={`flex min-h-[54px] flex-col items-start justify-center rounded-xl border px-4 py-2.5 text-left transition-all ${
                            isActive
                              ? 'border-sky-600 bg-sky-50 text-sky-900 ring-2 ring-sky-600/20'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <span className="text-sm font-bold">{lvl}</span>
                          <span className="text-xs font-medium text-slate-500">
                            {loadingSync ? 'Memuat...' : `${countForLevel} Soal tersedia`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="student-name"
                    className="mb-1.5 block text-sm font-semibold text-slate-800"
                  >
                    Nama Lengkap <span className="text-rose-600">*</span>
                  </label>
                  <div className="relative">
                    <User
                      className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      id="student-name"
                      type="text"
                      required
                      value={studentName}
                      onChange={(e) => {
                        setStudentName(e.target.value);
                        if (errors.studentName || errors.general) {
                          setErrors((prev) => ({
                            ...prev,
                            studentName: undefined,
                            general: undefined,
                          }));
                        }
                      }}
                      placeholder="Contoh: Siti Aminah"
                      className={`w-full rounded-xl border bg-white py-3.5 pr-4 pl-11 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                        errors.studentName
                          ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20'
                          : 'border-slate-300 focus:border-sky-600 focus:ring-sky-600/20'
                      }`}
                    />
                  </div>
                  {errors.studentName && (
                    <p className="mt-1.5 text-sm font-medium text-rose-600" role="alert">
                      {errors.studentName}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="school-name"
                    className="mb-1.5 block text-sm font-semibold text-slate-800"
                  >
                    Asal Sekolah <span className="text-rose-600">*</span>
                  </label>
                  <div className="relative">
                    <School
                      className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      id="school-name"
                      type="text"
                      required
                      value={schoolName}
                      onChange={(e) => {
                        setSchoolName(e.target.value);
                        if (errors.schoolName || errors.general) {
                          setErrors((prev) => ({
                            ...prev,
                            schoolName: undefined,
                            general: undefined,
                          }));
                        }
                      }}
                      placeholder={
                        selectedLevel === 'SMP/MTs'
                          ? 'Contoh: SMPN 01 Harapan Bangsa'
                          : 'Contoh: SDN 01 Harapan Bangsa'
                      }
                      className={`w-full rounded-xl border bg-white py-3.5 pr-4 pl-11 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                        errors.schoolName
                          ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20'
                          : 'border-slate-300 focus:border-sky-600 focus:ring-sky-600/20'
                      }`}
                    />
                  </div>
                  {errors.schoolName && (
                    <p className="mt-1.5 text-sm font-medium text-rose-600" role="alert">
                      {errors.schoolName}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="exam-subject"
                    className="mb-1.5 block text-sm font-semibold text-slate-800"
                  >
                    Pilih Mata Pelajaran ({selectedLevel}){' '}
                    <span className="text-rose-600">*</span>
                  </label>
                  <div className="relative">
                    <Layers
                      className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <select
                      id="exam-subject"
                      disabled={loadingSync}
                      value={selectedSubject}
                      onChange={(e) => {
                        setSelectedSubject(e.target.value);
                        if (errors.subject || errors.general) {
                          setErrors((prev) => ({
                            ...prev,
                            subject: undefined,
                            general: undefined,
                          }));
                        }
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white py-3.5 pr-4 pl-11 text-base font-medium text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 disabled:bg-slate-100"
                    >
                      {loadingSync ? (
                        <option value="">
                          Memuat daftar mata pelajaran...
                        </option>
                      ) : levelQuestions.length === 0 ? (
                        <option value="">
                          Belum ada soal {selectedLevel} — hubungi guru
                        </option>
                      ) : (
                        subjectStats.map((sub) => (
                          <option key={sub.name} value={sub.name}>
                            {sub.name} ({sub.count} Soal)
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                  {errors.subject && (
                    <p className="mt-1.5 text-sm font-medium text-rose-600" role="alert">
                      {errors.subject}
                    </p>
                  )}
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={submitting || loadingSync}
                    className="flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-2xl bg-emerald-600 px-6 py-3.5 text-base font-bold text-white shadow-sm transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 whitespace-nowrap"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                        <span>Menyimpan Data &amp; Memulai...</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                        <span>Mulai Ujian</span>
                      </>
                    )}
                  </button>
                </div>
              </form>

              <p className="mt-5 text-center text-xs leading-relaxed text-slate-500">
                Waktu ujian berjalan otomatis selama {durationMinutes} menit.
                Setiap mata pelajaran hanya dapat dikerjakan satu kali, dan
                siswa dapat langsung mengerjakan mata pelajaran lainnya.
              </p>
            </div>
          </section>
        </div>
      </main>

      <PinModal
        isOpen={isPinModalOpen}
        onClose={() => setIsPinModalOpen(false)}
        onSuccess={handlePinSuccess}
      />
    </div>
  );
}
