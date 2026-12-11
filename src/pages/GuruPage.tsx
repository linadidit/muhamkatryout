import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Image as ImageIcon,
  KeyRound,
  Link2,
  Lock,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ALL_SUBJECTS_VALUE,
  EDUCATION_LEVELS,
  OPTION_LETTERS,
  normalizeEducationLevel,
  type ActiveExamSession,
  type AppRoute,
  type CbtQuestion,
  type CbtResult,
  type EducationLevel,
  type OptionLetter,
  type QuestionType,
  type TrueFalseStatement,
  type TrueFalseValue,
} from '../types/cbt';
import {
  exportResultsToCsv,
  exportResultsToExcel,
  formatDateTimeId,
  isGuruUnlocked,
  setGuruUnlocked,
} from '../lib/storage';
import {
  DEFAULT_APP_TITLE,
  DEFAULT_EXAM_DURATION_MINUTES,
  DEFAULT_HERO_IMAGE_URL,
  clearAllResultsDocs,
  deleteActiveSessionDoc,
  deleteQuestionDoc,
  deleteResultDoc,
  ensureDefaultExamData,
  importQuestionsBatch,
  isValidHeroImageUrl,
  resetQuestionsToDefault,
  sanitizeHeroImageUrl,
  seedStarterQuestionsForLevel,
  subscribeActiveSessions,
  subscribeExamSettings,
  subscribeQuestions,
  subscribeResults,
  updateExamSettings,
  updateGuruPin,
  updateHeroImage,
  upsertQuestion,
  verifyGuruPin,
} from '../lib/firestoreSync';
import { ConfirmModal } from '../components/ConfirmModal';
import { WordImportModal } from '../components/WordImportModal';
import { RichContent } from '../components/RichContent';

interface GuruPageProps {
  onNavigate: (route: AppRoute) => void;
}

const SD_SUBJECTS = [
  'Matematika',
  'Bahasa Indonesia',
  'IPAS',
  'PPKn',
  'Pendidikan Agama',
  'Bahasa Inggris',
  'Seni Budaya',
  'PJOK',
];

const SMP_SUBJECTS = [
  'Matematika',
  'Bahasa Indonesia',
  'Bahasa Inggris',
  'IPA',
  'IPS',
  'PPKn',
  'Informatika',
  'Pendidikan Agama',
  'Seni Budaya',
  'PJOK',
  'Prakarya',
];

type GuruTab = 'questions' | 'live' | 'results';

const MAX_HERO_DATA_URL_LENGTH = 380_000;

async function compressHeroImageToDataUrl(file: File): Promise<string> {
  const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
  if (!allowedTypes.includes(file.type.toLowerCase())) {
    throw new Error('Format gambar harus PNG, JPG, JPEG, atau WebP.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('File gambar tidak dapat dibaca.'));
      el.src = objectUrl;
    });

    const maxWidth = 1000;
    const maxHeight = 750;
    const baseScale = Math.min(
      1,
      maxWidth / Math.max(1, img.naturalWidth),
      maxHeight / Math.max(1, img.naturalHeight)
    );

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser tidak mendukung pengolahan gambar.');
    }

    const scaleSteps = [1, 0.85, 0.7, 0.55];
    const qualitySteps = [0.85, 0.75, 0.65, 0.52];

    for (const scaleFactor of scaleSteps) {
      const targetWidth = Math.max(
        1,
        Math.round(img.naturalWidth * baseScale * scaleFactor)
      );
      const targetHeight = Math.max(
        1,
        Math.round(img.naturalHeight * baseScale * scaleFactor)
      );
      canvas.width = targetWidth;
      canvas.height = targetHeight;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetWidth, targetHeight);
      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

      for (const quality of qualitySteps) {
        const jpegUrl = canvas.toDataURL('image/jpeg', quality);
        if (jpegUrl.length <= MAX_HERO_DATA_URL_LENGTH) {
          return jpegUrl;
        }
        const webpUrl = canvas.toDataURL('image/webp', quality);
        if (
          webpUrl.startsWith('data:image/webp;base64,') &&
          webpUrl.length <= MAX_HERO_DATA_URL_LENGTH
        ) {
          return webpUrl;
        }
      }
    }

    throw new Error(
      'Ukuran gambar terlalu besar untuk disimpan. Gunakan gambar dengan resolusi lebih kecil.'
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function GuruPage({ onNavigate }: GuruPageProps) {
  const [mounted, setMounted] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [checkingPin, setCheckingPin] = useState(false);
  const [pinError, setPinError] = useState('');

  const [activeTab, setActiveTab] = useState<GuruTab>('questions');
  const [questions, setQuestions] = useState<CbtQuestion[]>([]);
  const [activeSessions, setActiveSessions] = useState<ActiveExamSession[]>([]);
  const [results, setResults] = useState<CbtResult[]>([]);

  // Exam title, duration & PIN settings
  const [titleInput, setTitleInput] = useState<string>(DEFAULT_APP_TITLE);
  const [savedTitle, setSavedTitle] = useState<string>(DEFAULT_APP_TITLE);
  const [durationInput, setDurationInput] = useState<string>(
    String(DEFAULT_EXAM_DURATION_MINUTES)
  );
  const [savedDuration, setSavedDuration] = useState<number>(
    DEFAULT_EXAM_DURATION_MINUTES
  );
  const [durationError, setDurationError] = useState('');
  const [durationFeedback, setDurationFeedback] = useState('');
  const [savingDuration, setSavingDuration] = useState(false);

  // Hero image settings
  const [heroImageUrl, setHeroImageUrl] = useState<string>(
    DEFAULT_HERO_IMAGE_URL
  );
  const [heroUrlInput, setHeroUrlInput] = useState('');
  const [savingHeroImage, setSavingHeroImage] = useState(false);
  const [heroImageError, setHeroImageError] = useState('');
  const [heroImageFeedback, setHeroImageFeedback] = useState('');

  // Change PIN form state
  const [oldPinInput, setOldPinInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [pinChangeError, setPinChangeError] = useState('');
  const [pinChangeFeedback, setPinChangeFeedback] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  // Question form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingOrderIndex, setEditingOrderIndex] = useState<number | undefined>(
    undefined
  );
  const [editingRichSource, setEditingRichSource] =
    useState<CbtQuestion | null>(null);
  const [questionLevel, setQuestionLevel] = useState<EducationLevel>('SD/MI');
  const [questionType, setQuestionType] =
    useState<QuestionType>('multiple_choice');
  const [subject, setSubject] = useState('');
  const [questionText, setQuestionText] = useState('');
  const [optionA, setOptionA] = useState('');
  const [optionB, setOptionB] = useState('');
  const [optionC, setOptionC] = useState('');
  const [optionD, setOptionD] = useState('');
  const [correctAnswer, setCorrectAnswer] = useState<OptionLetter>('A');
  const [correctAnswers, setCorrectAnswers] = useState<OptionLetter[]>([
    'A',
    'C',
  ]);
  const [tfStatements, setTfStatements] = useState<TrueFalseStatement[]>([
    { label: 'a', text: '', correctAnswer: 'Benar' },
    { label: 'b', text: '', correctAnswer: 'Salah' },
    { label: 'c', text: '', correctAnswer: 'Benar' },
  ]);
  const [formError, setFormError] = useState('');
  const [formFeedback, setFormFeedback] = useState('');
  const [savingQuestion, setSavingQuestion] = useState(false);
  const [seedingLevel, setSeedingLevel] = useState(false);

  // Filters
  const [levelFilter, setLevelFilter] = useState<'ALL' | EducationLevel>('ALL');
  const [subjectFilter, setSubjectFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [schoolFilter, setSchoolFilter] = useState('ALL');
  const [resultLevelFilter, setResultLevelFilter] = useState<
    'ALL' | EducationLevel
  >('ALL');
  const [resultSubjectFilter, setResultSubjectFilter] = useState('ALL');

  // Confirmation dialogs
  const [deleteQuestionTarget, setDeleteQuestionTarget] =
    useState<CbtQuestion | null>(null);
  const [deleteSessionTarget, setDeleteSessionTarget] =
    useState<ActiveExamSession | null>(null);
  const [deleteResultTarget, setDeleteResultTarget] =
    useState<CbtResult | null>(null);
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [isClearResultsModalOpen, setIsClearResultsModalOpen] = useState(false);
  const [isWordImportOpen, setIsWordImportOpen] = useState(false);

  useEffect(() => {
    setMounted(true);
    setUnlocked(isGuruUnlocked());
  }, []);

  useEffect(() => {
    if (!mounted || !unlocked) return;

    void ensureDefaultExamData();

    const unsubQuestions = subscribeQuestions((list) => {
      setQuestions(list);
    });
    const unsubSettings = subscribeExamSettings((settings) => {
      const nextTitle = settings.appTitle?.trim() || DEFAULT_APP_TITLE;
      setSavedTitle(nextTitle);
      setTitleInput(nextTitle);
      setSavedDuration(settings.durationMinutes);
      setDurationInput(String(settings.durationMinutes));
      const nextHero = sanitizeHeroImageUrl(settings.heroImageUrl);
      setHeroImageUrl(nextHero);
      setHeroUrlInput(
        nextHero.startsWith('https://') ? nextHero : ''
      );
    });
    const unsubSessions = subscribeActiveSessions((sessions) => {
      setActiveSessions(sessions);
    });
    const unsubResults = subscribeResults((list) => {
      setResults(list);
    });

    return () => {
      unsubQuestions();
      unsubSettings();
      unsubSessions();
      unsubResults();
    };
  }, [mounted, unlocked]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinInput.trim() || checkingPin) {
      setPinError('Masukkan PIN terlebih dahulu.');
      return;
    }

    setCheckingPin(true);
    setPinError('');
    try {
      const valid = await verifyGuruPin(pinInput);
      if (valid) {
        setGuruUnlocked(true);
        setUnlocked(true);
      } else {
        setPinError('PIN tidak sesuai. Silakan coba lagi.');
      }
    } catch {
      setPinError('Gagal memverifikasi PIN. Periksa koneksi internet.');
    } finally {
      setCheckingPin(false);
    }
  };

  const handleLockPanel = () => {
    setGuruUnlocked(false);
    setUnlocked(false);
    setPinInput('');
    setPinError('');
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = titleInput.trim();
    if (!trimmedTitle) {
      setDurationError('Judul ujian wajib diisi.');
      return;
    }

    const parsed = Number(durationInput);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 300) {
      setDurationError('Masukkan durasi ujian antara 1 hingga 300 menit.');
      return;
    }

    setSavingDuration(true);
    setDurationError('');
    try {
      await updateExamSettings({
        appTitle: trimmedTitle,
        durationMinutes: parsed,
      });
      setDurationFeedback(
        `Pengaturan disimpan: "${trimmedTitle}" (${Math.round(parsed)} menit).`
      );
      window.setTimeout(() => setDurationFeedback(''), 3000);
    } catch {
      setDurationError(
        'Gagal menyimpan pengaturan ujian. Periksa koneksi internet.'
      );
    } finally {
      setSavingDuration(false);
    }
  };

  const handleHeroImageFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setSavingHeroImage(true);
    setHeroImageError('');
    setHeroImageFeedback('');
    try {
      const compressedDataUrl = await compressHeroImageToDataUrl(file);
      await updateHeroImage(compressedDataUrl);
      setHeroImageUrl(compressedDataUrl);
      setHeroUrlInput('');
      setHeroImageFeedback(
        'Gambar halaman awal berhasil diperbarui dan tersinkron ke semua perangkat.'
      );
      window.setTimeout(() => setHeroImageFeedback(''), 3500);
    } catch (error) {
      setHeroImageError(
        error instanceof Error
          ? error.message
          : 'Gagal mengunggah gambar. Pastikan format PNG, JPG, atau WebP.'
      );
    } finally {
      setSavingHeroImage(false);
    }
  };

  const handleSaveHeroImageUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = heroUrlInput.trim();
    if (!/^https:\/\/.+/i.test(trimmed) || !isValidHeroImageUrl(trimmed)) {
      setHeroImageError(
        'Masukkan URL gambar yang valid dan diawali https:// (maksimal 2.048 karakter).'
      );
      return;
    }

    setSavingHeroImage(true);
    setHeroImageError('');
    setHeroImageFeedback('');
    try {
      await new Promise<void>((resolve, reject) => {
        const probe = new Image();
        probe.referrerPolicy = 'no-referrer';
        probe.onload = () => resolve();
        probe.onerror = () =>
          reject(
            new Error(
              'Tautan tersebut tidak dapat dimuat sebagai gambar. Pastikan tautan mengarah langsung ke file gambar (JPG/PNG/WebP).'
            )
          );
        probe.src = trimmed;
      });

      await updateHeroImage(trimmed);
      setHeroImageUrl(trimmed);
      setHeroImageFeedback(
        'URL gambar halaman awal berhasil disimpan ke semua perangkat.'
      );
      window.setTimeout(() => setHeroImageFeedback(''), 3500);
    } catch (error) {
      setHeroImageError(
        error instanceof Error
          ? error.message
          : 'Gagal menyimpan URL gambar. Periksa koneksi internet Anda.'
      );
    } finally {
      setSavingHeroImage(false);
    }
  };

  const handleResetHeroImage = async () => {
    setSavingHeroImage(true);
    setHeroImageError('');
    setHeroImageFeedback('');
    try {
      await updateHeroImage(null);
      setHeroImageUrl(DEFAULT_HERO_IMAGE_URL);
      setHeroUrlInput('');
      setHeroImageFeedback('Gambar halaman awal dikembalikan ke bawaan.');
      window.setTimeout(() => setHeroImageFeedback(''), 3500);
    } catch {
      setHeroImageError(
        'Gagal mengembalikan gambar bawaan. Periksa koneksi internet Anda.'
      );
    } finally {
      setSavingHeroImage(false);
    }
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedOld = oldPinInput.trim();
    const trimmedNew = newPinInput.trim();
    const trimmedConfirm = confirmPinInput.trim();

    if (!trimmedOld || !trimmedNew || !trimmedConfirm) {
      setPinChangeError('Semua kolom PIN wajib diisi.');
      return;
    }
    if (trimmedNew.length < 4 || trimmedNew.length > 20) {
      setPinChangeError('PIN baru harus terdiri dari 4 sampai 20 karakter.');
      return;
    }
    if (trimmedNew !== trimmedConfirm) {
      setPinChangeError('Konfirmasi PIN baru tidak cocok.');
      return;
    }

    setSavingPin(true);
    setPinChangeError('');
    try {
      const oldValid = await verifyGuruPin(trimmedOld);
      if (!oldValid) {
        setPinChangeError('PIN lama tidak sesuai.');
        setSavingPin(false);
        return;
      }

      await updateGuruPin(trimmedNew);
      setOldPinInput('');
      setNewPinInput('');
      setConfirmPinInput('');
      setPinChangeFeedback(
        'PIN Panel Guru berhasil diperbarui (tersimpan ter-hash) dan tersinkron ke semua perangkat.'
      );
      window.setTimeout(() => setPinChangeFeedback(''), 3500);
    } catch {
      setPinChangeError('Gagal menyimpan PIN baru. Periksa koneksi internet.');
    } finally {
      setSavingPin(false);
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setEditingOrderIndex(undefined);
    setEditingRichSource(null);
    setQuestionLevel(levelFilter === 'SMP/MTs' ? 'SMP/MTs' : 'SD/MI');
    setQuestionType('multiple_choice');
    setSubject('');
    setQuestionText('');
    setOptionA('');
    setOptionB('');
    setOptionC('');
    setOptionD('');
    setCorrectAnswer('A');
    setCorrectAnswers(['A', 'C']);
    setTfStatements([
      { label: 'a', text: '', correctAnswer: 'Benar' },
      { label: 'b', text: '', correctAnswer: 'Salah' },
      { label: 'c', text: '', correctAnswer: 'Benar' },
    ]);
    setFormError('');
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedSubject = subject.trim();
    const trimmedQuestion = questionText.trim();

    if (questionType === 'true_false_table') {
      const cleanedStatements = tfStatements.map((s, idx) => ({
        label: s.label.trim() || String.fromCharCode(97 + idx),
        text: s.text.trim(),
        correctAnswer: s.correctAnswer,
      }));
      if (
        !trimmedSubject ||
        !trimmedQuestion ||
        cleanedStatements.length === 0 ||
        cleanedStatements.some((s) => !s.text)
      ) {
        setFormError(
          'Mata pelajaran, teks pengantar soal, dan seluruh pernyataan tabel Benar/Salah wajib diisi.'
        );
        return;
      }

      setSavingQuestion(true);
      setFormError('');

      try {
        const nextOrderIndex =
          editingId && editingOrderIndex !== undefined
            ? editingOrderIndex
            : questions.reduce((max, q) => Math.max(max, q.orderIndex ?? 0), -1) +
              1;

        const payload: CbtQuestion = {
          id:
            editingId ||
            `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          level: questionLevel,
          subject: trimmedSubject,
          question: trimmedQuestion,
          questionHtml:
            editingRichSource &&
            editingRichSource.question.trim() === trimmedQuestion
              ? editingRichSource.questionHtml
              : undefined,
          questionType: 'true_false_table',
          options: ['Benar', 'Salah', '-', '-'],
          correctAnswer: 'A',
          statements: cleanedStatements.map((s, idx) => {
            const orig = editingRichSource?.statements?.[idx];
            return orig && orig.text.trim() === s.text && orig.textHtml
              ? { ...s, textHtml: orig.textHtml }
              : s;
          }),
          orderIndex: nextOrderIndex,
        };

        await upsertQuestion(payload);
        setFormFeedback(
          editingId
            ? 'Perubahan soal berhasil disinkronkan.'
            : 'Soal tabel Benar/Salah baru berhasil ditambahkan.'
        );
        resetForm();
        window.setTimeout(() => setFormFeedback(''), 3000);
      } catch {
        setFormError('Gagal menyimpan soal ke sistem. Coba lagi.');
      } finally {
        setSavingQuestion(false);
      }
      return;
    }

    const opts: [string, string, string, string] = [
      optionA.trim(),
      optionB.trim(),
      optionC.trim(),
      optionD.trim(),
    ];

    if (!trimmedSubject || !trimmedQuestion || opts.some((o) => !o)) {
      setFormError(
        'Mata pelajaran, pertanyaan, dan seluruh opsi A, B, C, D wajib diisi.'
      );
      return;
    }

    const sortedMulti = OPTION_LETTERS.filter((l) =>
      correctAnswers.includes(l)
    );
    if (questionType === 'multiple_response' && sortedMulti.length === 0) {
      setFormError(
        'Pilih minimal satu kunci jawaban benar untuk soal pilihan ganda kompleks.'
      );
      return;
    }

    setSavingQuestion(true);
    setFormError('');

    try {
      const nextOrderIndex =
        editingId && editingOrderIndex !== undefined
          ? editingOrderIndex
          : questions.reduce((max, q) => Math.max(max, q.orderIndex ?? 0), -1) +
            1;

      const isMulti = questionType === 'multiple_response';
      const payload: CbtQuestion = {
        id:
          editingId ||
          `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        level: questionLevel,
        subject: trimmedSubject,
        question: trimmedQuestion,
        questionHtml:
          editingRichSource &&
          editingRichSource.question.trim() === trimmedQuestion
            ? editingRichSource.questionHtml
            : undefined,
        questionType: isMulti ? 'multiple_response' : 'multiple_choice',
        options: opts,
        optionsHtml:
          editingRichSource?.optionsHtml &&
          opts.every((o, idx) => o === editingRichSource.options[idx].trim())
            ? editingRichSource.optionsHtml
            : undefined,
        correctAnswer: isMulti ? sortedMulti[0] : correctAnswer,
        correctAnswers: isMulti ? sortedMulti : undefined,
        orderIndex: nextOrderIndex,
      };

      await upsertQuestion(payload);
      setFormFeedback(
        editingId
          ? 'Perubahan soal berhasil disinkronkan.'
          : isMulti
            ? 'Soal pilihan ganda kompleks baru berhasil ditambahkan.'
            : 'Soal baru berhasil ditambahkan dan disinkronkan.'
      );
      resetForm();
      window.setTimeout(() => setFormFeedback(''), 3000);
    } catch {
      setFormError('Gagal menyimpan soal ke sistem. Coba lagi.');
    } finally {
      setSavingQuestion(false);
    }
  };

  const handleStartEdit = (q: CbtQuestion) => {
    const isTf =
      q.questionType === 'true_false_table' && Boolean(q.statements?.length);
    const isMulti = q.questionType === 'multiple_response';
    setEditingId(q.id);
    setEditingOrderIndex(q.orderIndex);
    setEditingRichSource(q);
    setQuestionLevel(normalizeEducationLevel(q.level));
    setQuestionType(
      isTf
        ? 'true_false_table'
        : isMulti
          ? 'multiple_response'
          : 'multiple_choice'
    );
    setSubject(q.subject);
    setQuestionText(q.question);
    if (isTf && q.statements) {
      setTfStatements(q.statements.map((s) => ({ ...s })));
      setOptionA('');
      setOptionB('');
      setOptionC('');
      setOptionD('');
      setCorrectAnswer('A');
      setCorrectAnswers(['A', 'C']);
    } else {
      setOptionA(q.options[0]);
      setOptionB(q.options[1]);
      setOptionC(q.options[2]);
      setOptionD(q.options[3]);
      setCorrectAnswer(q.correctAnswer);
      setCorrectAnswers(
        q.correctAnswers?.length ? q.correctAnswers : [q.correctAnswer]
      );
    }
    setFormError('');
    setFormFeedback('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleConfirmDeleteQuestion = async () => {
    if (!deleteQuestionTarget) return;
    const target = deleteQuestionTarget;
    setDeleteQuestionTarget(null);
    await deleteQuestionDoc(target.id);
    if (editingId === target.id) {
      resetForm();
    }
  };

  const handleConfirmResetDefaults = async () => {
    setIsResetModalOpen(false);
    const scope = levelFilter === 'ALL' ? undefined : levelFilter;
    await resetQuestionsToDefault(scope);
    resetForm();
    setSubjectFilter('ALL');
    setFormFeedback(
      scope
        ? `Bank soal ${scope} berhasil dikembalikan ke soal contoh bawaan.`
        : 'Seluruh bank soal SD/MI dan SMP/MTs berhasil dikembalikan ke soal bawaan.'
    );
    window.setTimeout(() => setFormFeedback(''), 3500);
  };

  const handleSeedLevelStarter = async (targetLevel: EducationLevel) => {
    if (seedingLevel) return;
    setSeedingLevel(true);
    try {
      const startOrderIndex =
        questions.reduce((max, q) => Math.max(max, q.orderIndex ?? 0), -1) + 1;
      const count = await seedStarterQuestionsForLevel(
        targetLevel,
        startOrderIndex
      );
      setSubjectFilter('ALL');
      setFormFeedback(
        `${count} contoh soal ${targetLevel} berhasil ditambahkan ke bank soal.`
      );
      window.setTimeout(() => setFormFeedback(''), 4000);
    } catch {
      setFormError('Gagal menambahkan contoh soal. Periksa koneksi internet.');
    } finally {
      setSeedingLevel(false);
    }
  };

  const handleImportWordQuestions = async (
    imported: CbtQuestion[],
    replaceExisting: boolean,
    targetLevel: EducationLevel
  ) => {
    const startOrderIndex =
      questions.reduce((max, q) => Math.max(max, q.orderIndex ?? 0), -1) + 1;
    await importQuestionsBatch(
      imported,
      replaceExisting,
      startOrderIndex,
      replaceExisting ? targetLevel : undefined
    );
    setLevelFilter(targetLevel);
    setSubjectFilter('ALL');
    setFormFeedback(
      `${imported.length} soal (${targetLevel}) dari file Word berhasil diimpor dan disinkronkan.`
    );
    window.setTimeout(() => setFormFeedback(''), 4000);
  };

  const handleConfirmDeleteSession = async () => {
    if (!deleteSessionTarget) return;
    const target = deleteSessionTarget;
    setDeleteSessionTarget(null);
    await deleteActiveSessionDoc(target.id);
  };

  const handleConfirmDeleteSingleResult = async () => {
    if (!deleteResultTarget) return;
    const target = deleteResultTarget;
    setDeleteResultTarget(null);
    await deleteResultDoc(target.id);
  };

  const handleConfirmClearResults = async () => {
    setIsClearResultsModalOpen(false);
    await clearAllResultsDocs();
    setSchoolFilter('ALL');
    setResultLevelFilter('ALL');
    setResultSubjectFilter('ALL');
    setSearchQuery('');
  };

  const sdQuestionCount = useMemo(
    () =>
      questions.filter((q) => normalizeEducationLevel(q.level) === 'SD/MI')
        .length,
    [questions]
  );

  const smpQuestionCount = useMemo(
    () =>
      questions.filter((q) => normalizeEducationLevel(q.level) === 'SMP/MTs')
        .length,
    [questions]
  );

  const levelScopedQuestions = useMemo(() => {
    if (levelFilter === 'ALL') return questions;
    return questions.filter(
      (q) => normalizeEducationLevel(q.level) === levelFilter
    );
  }, [questions, levelFilter]);

  const availableSubjects = useMemo(
    () => Array.from(new Set(levelScopedQuestions.map((q) => q.subject))),
    [levelScopedQuestions]
  );

  const subjectInputSuggestions = useMemo(() => {
    const preset = questionLevel === 'SMP/MTs' ? SMP_SUBJECTS : SD_SUBJECTS;
    return Array.from(new Set([...preset, ...availableSubjects]));
  }, [questionLevel, availableSubjects]);

  const wordModalSuggestions = useMemo(
    () =>
      Array.from(
        new Set([
          ...SD_SUBJECTS,
          ...SMP_SUBJECTS,
          ...questions.map((q) => q.subject),
        ])
      ),
    [questions]
  );

  const filteredQuestions = useMemo(() => {
    if (subjectFilter === 'ALL') return levelScopedQuestions;
    return levelScopedQuestions.filter((q) => q.subject === subjectFilter);
  }, [levelScopedQuestions, subjectFilter]);

  const uniqueSchools = useMemo(
    () =>
      Array.from(new Set(results.map((r) => r.schoolName))).sort((a, b) =>
        a.localeCompare(b, 'id')
      ),
    [results]
  );

  const uniqueResultSubjects = useMemo(
    () =>
      Array.from(
        new Set(results.map((r) => r.subject || 'Semua Mata Pelajaran'))
      ).sort((a, b) => a.localeCompare(b, 'id')),
    [results]
  );

  const filteredResults = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return results.filter((r) => {
      const matchesLevel =
        resultLevelFilter === 'ALL' ||
        normalizeEducationLevel(r.level) === resultLevelFilter;
      const matchesSchool =
        schoolFilter === 'ALL' || r.schoolName === schoolFilter;
      const matchesSubject =
        resultSubjectFilter === 'ALL' ||
        (r.subject || 'Semua Mata Pelajaran') === resultSubjectFilter;
      const matchesSearch =
        !query ||
        r.studentName.toLowerCase().includes(query) ||
        r.schoolName.toLowerCase().includes(query) ||
        (r.subject || '').toLowerCase().includes(query);
      return matchesLevel && matchesSchool && matchesSubject && matchesSearch;
    });
  }, [
    results,
    resultLevelFilter,
    schoolFilter,
    resultSubjectFilter,
    searchQuery,
  ]);

  if (!mounted) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <p className="text-base font-medium text-slate-600">
          Memuat Panel Guru...
        </p>
      </div>
    );
  }

  if (!unlocked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-sky-50 text-sky-600">
              <Lock className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900">
                Verifikasi PIN Guru
              </h1>
              <p className="text-sm text-slate-500">
                Masukkan PIN untuk membuka Panel Guru
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleUnlock(e)} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="direct-guru-pin"
                className="mb-1.5 block text-sm font-semibold text-slate-700"
              >
                PIN Guru
              </label>
              <div className="relative">
                <input
                  id="direct-guru-pin"
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  value={pinInput}
                  onChange={(e) => {
                    setPinInput(e.target.value);
                    if (pinError) setPinError('');
                  }}
                  placeholder="Masukkan PIN guru"
                  className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 pr-12 text-lg font-mono tracking-widest text-slate-900 placeholder:font-sans placeholder:text-sm placeholder:tracking-normal placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((prev) => !prev)}
                  aria-label={showPin ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
                  className="absolute inset-y-0 right-0 flex items-center px-3.5 text-slate-400 hover:text-slate-700"
                >
                  {showPin ? (
                    <EyeOff className="h-5 w-5" />
                  ) : (
                    <Eye className="h-5 w-5" />
                  )}
                </button>
              </div>
              {pinError && (
                <p className="mt-2 text-sm font-medium text-rose-600" role="alert">
                  {pinError}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Halaman Awal</span>
              </button>
              <button
                type="submit"
                disabled={checkingPin}
                className="min-h-[44px] rounded-xl bg-sky-600 px-5 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {checkingPin ? 'Memeriksa...' : 'Buka Panel'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="font-display text-lg font-bold text-slate-900 whitespace-nowrap shrink-0">
              Panel Guru
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleLockPanel}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 transition-colors hover:border-amber-300 hover:bg-amber-50 hover:text-amber-900 whitespace-nowrap shrink-0"
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
              <span>Kunci Panel</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Halaman Awal</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        {/* Header Summary & Segmented Tab Bar */}
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 lg:flex-row lg:items-end">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 sm:text-3xl">
              {savedTitle}
            </h1>
            <p className="mt-1 text-sm text-slate-600 tabular-nums">
              <span>
                {questions.length} Soal ({sdQuestionCount} SD/MI ·{' '}
                {smpQuestionCount} SMP/MTs)
              </span>
              <span aria-hidden="true"> · </span>
              <span>Durasi {savedDuration} Menit</span>
              <span aria-hidden="true"> · </span>
              <span>{activeSessions.length} Sedang Ujian</span>
              <span aria-hidden="true"> · </span>
              <span>{results.length} Selesai</span>
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Menu Panel Guru"
            className="inline-flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 self-start lg:self-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'questions'}
              onClick={() => setActiveTab('questions')}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'questions'
                  ? 'bg-white text-sky-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              <span>Waktu &amp; Bank Soal</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'live'}
              onClick={() => setActiveTab('live')}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'live'
                  ? 'bg-white text-sky-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Activity className="h-4 w-4" aria-hidden="true" />
              <span>Sedang Ujian ({activeSessions.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'results'}
              onClick={() => setActiveTab('results')}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'results'
                  ? 'bg-white text-sky-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardList className="h-4 w-4" aria-hidden="true" />
              <span>Rekap Nilai ({results.length})</span>
            </button>
          </div>
        </div>

        {/* Tab 1: Duration & Question Bank */}
        {activeTab === 'questions' && (
          <div className="mt-8 space-y-6">
            {/* Exam Title & Duration Editor Card */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <form
                onSubmit={(e) => void handleSaveSettings(e)}
                className="space-y-4"
              >
                <div className="flex items-start gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-sky-50 text-sky-600">
                    <Clock className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900">
                      Pengaturan Judul &amp; Waktu Ujian
                    </h2>
                    <p className="text-sm text-slate-600">
                      Ubah judul aplikasi ujian dan durasi pengerjaan yang langsung
                      tersinkron ke semua perangkat peserta.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-3 pt-1 md:flex-row md:items-end">
                  <div className="flex-1">
                    <label
                      htmlFor="exam-app-title"
                      className="mb-1.5 block text-sm font-semibold text-slate-700"
                    >
                      Judul Aplikasi Ujian
                    </label>
                    <input
                      id="exam-app-title"
                      type="text"
                      maxLength={100}
                      value={titleInput}
                      onChange={(e) => {
                        setTitleInput(e.target.value);
                        if (durationError) setDurationError('');
                      }}
                      placeholder="Contoh: Ujian Pintar"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="duration-minutes"
                      className="mb-1.5 block text-sm font-semibold text-slate-700 whitespace-nowrap"
                    >
                      Durasi (Menit)
                    </label>
                    <input
                      id="duration-minutes"
                      type="number"
                      min={1}
                      max={300}
                      value={durationInput}
                      onChange={(e) => {
                        setDurationInput(e.target.value);
                        if (durationError) setDurationError('');
                      }}
                      className="w-28 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-center font-mono text-sm font-bold text-slate-900 tabular-nums focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={savingDuration}
                    className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-sky-700 disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <Save className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {savingDuration ? 'Menyimpan...' : 'Simpan Pengaturan'}
                    </span>
                  </button>
                </div>
              </form>

              {durationError && (
                <p className="mt-3 text-sm font-medium text-rose-600" role="alert">
                  {durationError}
                </p>
              )}
              {durationFeedback && (
                <p
                  className="mt-3 text-sm font-medium text-emerald-700"
                  role="status"
                >
                  {durationFeedback}
                </p>
              )}
            </section>

            {/* Hero Image Customizer Card */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-start gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700">
                  <ImageIcon className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Gambar Halaman Awal
                  </h2>
                  <p className="text-sm text-slate-600">
                    Ganti ilustrasi sampul di halaman awal siswa dengan mengunggah
                    gambar (PNG/JPG/WebP) atau menempelkan tautan HTTPS.
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-12 md:items-center">
                <div className="md:col-span-5">
                  <div className="aspect-4/3 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                    <img
                      src={heroImageUrl}
                      alt="Pratinjau gambar halaman awal ujian"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </div>
                </div>

                <div className="space-y-4 md:col-span-7">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <label
                      htmlFor="hero-image-upload"
                      className={`inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-sky-700 whitespace-nowrap shrink-0 ${
                        savingHeroImage ? 'pointer-events-none opacity-60' : ''
                      }`}
                    >
                      <Upload className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {savingHeroImage ? 'Mengunggah...' : 'Upload Gambar Baru'}
                      </span>
                    </label>
                    <input
                      id="hero-image-upload"
                      type="file"
                      accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                      disabled={savingHeroImage}
                      onChange={(e) => void handleHeroImageFileChange(e)}
                      className="sr-only"
                    />

                    {heroImageUrl !== DEFAULT_HERO_IMAGE_URL && (
                      <button
                        type="button"
                        disabled={savingHeroImage}
                        onClick={() => void handleResetHeroImage()}
                        className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />
                        <span>Kembalikan Gambar Bawaan</span>
                      </button>
                    )}
                  </div>

                  <form
                    onSubmit={(e) => void handleSaveHeroImageUrl(e)}
                    className="space-y-1.5"
                  >
                    <label
                      htmlFor="hero-image-url-input"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Atau Gunakan Tautan Gambar (HTTPS)
                    </label>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <div className="relative flex-1">
                        <Link2
                          className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
                          aria-hidden="true"
                        />
                        <input
                          id="hero-image-url-input"
                          type="url"
                          value={heroUrlInput}
                          onChange={(e) => {
                            setHeroUrlInput(e.target.value);
                            if (heroImageError) setHeroImageError('');
                          }}
                          placeholder="https://contoh.com/gambar-sekolah.jpg"
                          className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3.5 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={savingHeroImage || !heroUrlInput.trim()}
                        className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-900 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <span>Terapkan URL</span>
                      </button>
                    </div>
                  </form>

                  <p className="text-xs text-slate-500">
                    Gambar yang diunggah otomatis diperkecil agar cepat dimuat
                    di perangkat siswa.
                  </p>
                </div>
              </div>

              {heroImageError && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-700"
                >
                  {heroImageError}
                </div>
              )}
              {heroImageFeedback && (
                <div
                  role="status"
                  className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-medium text-emerald-700"
                >
                  {heroImageFeedback}
                </div>
              )}
            </section>

            {/* Change Guru PIN Card */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <form
                onSubmit={(e) => void handleChangePin(e)}
                className="space-y-4"
              >
                <div className="flex items-start gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-700">
                    <KeyRound className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900">
                      Ubah PIN Panel Guru
                    </h2>
                    <p className="text-sm text-slate-600">
                      Perbarui PIN keamanan Panel Guru agar hanya guru yang dapat
                      mengakses pengaturan dan rekap nilai.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-3 md:grid-cols-4 md:items-end">
                  <div>
                    <label
                      htmlFor="old-guru-pin"
                      className="mb-1.5 block text-sm font-semibold text-slate-700"
                    >
                      PIN Lama
                    </label>
                    <input
                      id="old-guru-pin"
                      type="password"
                      inputMode="numeric"
                      autoComplete="off"
                      value={oldPinInput}
                      onChange={(e) => {
                        setOldPinInput(e.target.value);
                        if (pinChangeError) setPinChangeError('');
                      }}
                      placeholder="Masukkan PIN lama"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono tracking-widest text-slate-900 placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="new-guru-pin"
                      className="mb-1.5 block text-sm font-semibold text-slate-700"
                    >
                      PIN Baru
                    </label>
                    <input
                      id="new-guru-pin"
                      type="password"
                      inputMode="numeric"
                      autoComplete="new-password"
                      maxLength={20}
                      value={newPinInput}
                      onChange={(e) => {
                        setNewPinInput(e.target.value);
                        if (pinChangeError) setPinChangeError('');
                      }}
                      placeholder="Minimal 4 karakter"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono tracking-widest text-slate-900 placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="confirm-guru-pin"
                      className="mb-1.5 block text-sm font-semibold text-slate-700"
                    >
                      Konfirmasi PIN Baru
                    </label>
                    <input
                      id="confirm-guru-pin"
                      type="password"
                      inputMode="numeric"
                      autoComplete="new-password"
                      maxLength={20}
                      value={confirmPinInput}
                      onChange={(e) => {
                        setConfirmPinInput(e.target.value);
                        if (pinChangeError) setPinChangeError('');
                      }}
                      placeholder="Ulangi PIN baru"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono tracking-widest text-slate-900 placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={savingPin}
                    className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <KeyRound className="h-4 w-4" aria-hidden="true" />
                    <span>{savingPin ? 'Menyimpan...' : 'Ubah PIN'}</span>
                  </button>
                </div>
              </form>

              {pinChangeError && (
                <p className="mt-3 text-sm font-medium text-rose-600" role="alert">
                  {pinChangeError}
                </p>
              )}
              {pinChangeFeedback && (
                <p
                  className="mt-3 text-sm font-medium text-emerald-700"
                  role="status"
                >
                  {pinChangeFeedback}
                </p>
              )}
            </section>

            {/* Question Bank Grid */}
            <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
              {/* Left: Add / Edit Question Form */}
              <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-5">
                <div className="border-b border-slate-100 pb-4">
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    {editingId ? 'Edit Soal Ujian' : 'Tambah Soal Baru'}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Perubahan soal otomatis tersinkron ke semua perangkat siswa.
                  </p>
                </div>

                <form
                  onSubmit={(e) => void handleSaveQuestion(e)}
                  className="mt-5 space-y-4"
                >
                  {formError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-700"
                    >
                      {formError}
                    </div>
                  )}

                  {formFeedback && (
                    <div
                      role="status"
                      className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-medium text-emerald-800"
                    >
                      {formFeedback}
                    </div>
                  )}

                  <div>
                    <span className="mb-1.5 block text-sm font-semibold text-slate-800">
                      Jenjang Ujian
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {EDUCATION_LEVELS.map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => {
                            setQuestionLevel(lvl);
                            if (formError) setFormError('');
                          }}
                          className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                            questionLevel === lvl
                              ? 'border-sky-600 bg-sky-50 text-sky-800'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {lvl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="q-subject"
                      className="mb-1.5 block text-sm font-semibold text-slate-800"
                    >
                      Mata Pelajaran
                    </label>
                    <input
                      id="q-subject"
                      type="text"
                      list="subject-suggestions"
                      value={subject}
                      onChange={(e) => {
                        setSubject(e.target.value);
                        if (formError) setFormError('');
                      }}
                      placeholder={
                        questionLevel === 'SMP/MTs'
                          ? 'Ketik atau pilih mata pelajaran (misal: IPA, IPS, Matematika)'
                          : 'Ketik atau pilih mata pelajaran (misal: IPAS, Bahasa Indonesia)'
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                    />
                    <datalist id="subject-suggestions">
                      {subjectInputSuggestions.map((sub) => (
                        <option key={sub} value={sub} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <span className="mb-1.5 block text-sm font-semibold text-slate-800">
                      Bentuk Soal
                    </span>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <button
                        type="button"
                        onClick={() => {
                          setQuestionType('multiple_choice');
                          if (formError) setFormError('');
                        }}
                        className={`min-h-[40px] rounded-xl border px-2.5 py-2 text-xs font-bold transition-colors ${
                          questionType === 'multiple_choice'
                            ? 'border-sky-600 bg-sky-50 text-sky-800'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        Pilihan Ganda
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setQuestionType('multiple_response');
                          if (formError) setFormError('');
                        }}
                        className={`min-h-[40px] rounded-xl border px-2.5 py-2 text-xs font-bold transition-colors ${
                          questionType === 'multiple_response'
                            ? 'border-sky-600 bg-sky-50 text-sky-800'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        PG Kompleks
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setQuestionType('true_false_table');
                          if (formError) setFormError('');
                        }}
                        className={`min-h-[40px] rounded-xl border px-2.5 py-2 text-xs font-bold transition-colors ${
                          questionType === 'true_false_table'
                            ? 'border-sky-600 bg-sky-50 text-sky-800'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        Benar / Salah
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="q-text"
                      className="mb-1.5 block text-sm font-semibold text-slate-800"
                    >
                      {questionType === 'true_false_table'
                        ? 'Teks Informasi & Petunjuk Soal'
                        : 'Pertanyaan'}
                    </label>
                    <textarea
                      id="q-text"
                      rows={3}
                      value={questionText}
                      onChange={(e) => {
                        setQuestionText(e.target.value);
                        if (formError) setFormError('');
                      }}
                      placeholder={
                        questionType === 'true_false_table'
                          ? 'Tuliskan informasi bacaan dan instruksi "Tentukan benar atau salah setiap pernyataan berdasarkan teks."'
                          : `Tuliskan soal dengan bahasa yang jelas untuk siswa ${questionLevel}...`
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                    />
                  </div>

                  {questionType === 'true_false_table' ? (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-semibold text-slate-800">
                          Daftar Pernyataan Tabel
                        </p>
                        {tfStatements.length < 6 && (
                          <button
                            type="button"
                            onClick={() =>
                              setTfStatements((prev) => [
                                ...prev,
                                {
                                  label: String.fromCharCode(97 + prev.length),
                                  text: '',
                                  correctAnswer: 'Benar',
                                },
                              ])
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-700 hover:bg-sky-100"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Tambah Baris</span>
                          </button>
                        )}
                      </div>

                      <div className="space-y-2.5">
                        {tfStatements.map((stmt, idx) => (
                          <div
                            key={idx}
                            className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-700">
                                Pernyataan {stmt.label}
                              </span>
                              <div className="flex items-center gap-1.5">
                                {(['Benar', 'Salah'] as TrueFalseValue[]).map(
                                  (val) => (
                                    <button
                                      key={val}
                                      type="button"
                                      onClick={() =>
                                        setTfStatements((prev) =>
                                          prev.map((item, i) =>
                                            i === idx
                                              ? { ...item, correctAnswer: val }
                                              : item
                                          )
                                        )
                                      }
                                      className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors ${
                                        stmt.correctAnswer === val
                                          ? 'border-emerald-600 bg-emerald-600 text-white'
                                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                                      }`}
                                    >
                                      {val}
                                    </button>
                                  )
                                )}
                                {tfStatements.length > 1 && (
                                  <button
                                    type="button"
                                    aria-label={`Hapus pernyataan ${stmt.label}`}
                                    onClick={() =>
                                      setTfStatements((prev) =>
                                        prev
                                          .filter((_, i) => i !== idx)
                                          .map((item, nextIdx) => ({
                                            ...item,
                                            label: String.fromCharCode(
                                              97 + nextIdx
                                            ),
                                          }))
                                      )
                                    }
                                    className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>

                            <input
                              type="text"
                              value={stmt.text}
                              onChange={(e) => {
                                const nextText = e.target.value;
                                setTfStatements((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, text: nextText } : item
                                  )
                                );
                                if (formError) setFormError('');
                              }}
                              placeholder={`Tuliskan isi pernyataan ${stmt.label}...`}
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="space-y-3">
                        <p className="text-sm font-semibold text-slate-800">
                          Pilihan Jawaban
                        </p>
                        {[
                          { letter: 'A' as const, val: optionA, set: setOptionA },
                          { letter: 'B' as const, val: optionB, set: setOptionB },
                          { letter: 'C' as const, val: optionC, set: setOptionC },
                          { letter: 'D' as const, val: optionD, set: setOptionD },
                        ].map((opt) => (
                          <div key={opt.letter} className="flex items-center gap-2.5">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-sm font-bold text-slate-700">
                              {opt.letter}
                            </span>
                            <input
                              type="text"
                              aria-label={`Opsi ${opt.letter}`}
                              value={opt.val}
                              onChange={(e) => {
                                opt.set(e.target.value);
                                if (formError) setFormError('');
                              }}
                              placeholder={`Isi pilihan ${opt.letter}`}
                              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                            />
                          </div>
                        ))}
                      </div>

                      <div>
                        <span className="mb-2 block text-sm font-semibold text-slate-800">
                          {questionType === 'multiple_response'
                            ? 'Kunci Jawaban Benar (Pilih Semua yang Benar)'
                            : 'Kunci Jawaban Benar'}
                        </span>
                        <div className="grid grid-cols-4 gap-2">
                          {OPTION_LETTERS.map((letter) => {
                            const isSelectedKey =
                              questionType === 'multiple_response'
                                ? correctAnswers.includes(letter)
                                : correctAnswer === letter;

                            return (
                              <button
                                key={letter}
                                type="button"
                                onClick={() => {
                                  if (questionType === 'multiple_response') {
                                    setCorrectAnswers((prev) =>
                                      prev.includes(letter)
                                        ? prev.filter((item) => item !== letter)
                                        : OPTION_LETTERS.filter(
                                            (l) => l === letter || prev.includes(l)
                                          )
                                    );
                                    if (formError) setFormError('');
                                  } else {
                                    setCorrectAnswer(letter);
                                  }
                                }}
                                className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border text-sm font-bold transition-colors ${
                                  isSelectedKey
                                    ? 'border-emerald-600 bg-emerald-600 text-white'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {questionType === 'multiple_response' &&
                                  isSelectedKey && (
                                    <Check
                                      className="h-3.5 w-3.5 stroke-[3]"
                                      aria-hidden="true"
                                    />
                                  )}
                                <span>{letter}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  )}

                  <div className="flex items-center gap-2.5 pt-2">
                    <button
                      type="submit"
                      disabled={savingQuestion}
                      className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-sky-700 disabled:opacity-60 whitespace-nowrap"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {savingQuestion
                          ? 'Menyimpan...'
                          : editingId
                            ? 'Simpan Perubahan'
                            : 'Tambah Soal'}
                      </span>
                    </button>
                    {editingId && (
                      <button
                        type="button"
                        onClick={resetForm}
                        className="min-h-[46px] rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        Batal
                      </button>
                    )}
                  </div>
                </form>
              </section>

              {/* Right: Saved Questions List */}
              <section className="space-y-4 lg:col-span-7">
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <h2 className="font-display text-lg font-bold text-slate-900">
                        Bank Soal ({filteredQuestions.length})
                      </h2>
                      <select
                        aria-label="Filter mata pelajaran"
                        value={subjectFilter}
                        onChange={(e) => setSubjectFilter(e.target.value)}
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 focus:border-sky-600 focus:outline-none"
                      >
                        <option value="ALL">Semua Mapel</option>
                        {availableSubjects.map((sub) => (
                          <option key={sub} value={sub}>
                            {sub}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setIsWordImportOpen(true)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
                      >
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Upload Word (.docx)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsResetModalOpen(true)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900 transition-colors hover:bg-amber-100 whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Reset ke Soal Default</span>
                      </button>
                    </div>
                  </div>

                  {/* Level Filter Tabs */}
                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                    <span className="text-xs font-semibold text-slate-500">
                      Jenjang:
                    </span>
                    <div
                      role="group"
                      aria-label="Filter jenjang soal"
                      className="inline-flex flex-wrap gap-1.5"
                    >
                      {(
                        [
                          {
                            value: 'ALL' as const,
                            label: `Semua (${questions.length})`,
                          },
                          {
                            value: 'SD/MI' as const,
                            label: `SD/MI (${sdQuestionCount})`,
                          },
                          {
                            value: 'SMP/MTs' as const,
                            label: `SMP/MTs (${smpQuestionCount})`,
                          },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.value}
                          type="button"
                          onClick={() => {
                            setLevelFilter(tab.value);
                            setSubjectFilter('ALL');
                          }}
                          className={`min-h-[34px] rounded-xl border px-3 py-1 text-xs font-bold transition-colors ${
                            levelFilter === tab.value
                              ? 'border-sky-600 bg-sky-50 text-sky-800'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {filteredQuestions.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-sm">
                    <BookOpen
                      className="mx-auto h-10 w-10 text-slate-400"
                      aria-hidden="true"
                    />
                    <p className="mt-3 font-display text-lg font-bold text-slate-900">
                      {levelFilter === 'ALL'
                        ? 'Belum Ada Soal'
                        : `Belum Ada Soal Jenjang ${levelFilter}`}
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      Tambahkan soal baru melalui formulir di samping, upload file
                      Word (.docx), atau isi paket contoh soal bawaan.
                    </p>
                    {levelFilter !== 'ALL' && levelScopedQuestions.length === 0 && (
                      <button
                        type="button"
                        disabled={seedingLevel}
                        onClick={() => void handleSeedLevelStarter(levelFilter)}
                        className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-sky-700 disabled:opacity-60"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        <span>
                          {seedingLevel
                            ? 'Menambahkan Soal...'
                            : `Isi Contoh Soal ${levelFilter}`}
                        </span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {filteredQuestions.map((q, index) => (
                      <article
                        key={q.id}
                        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <p className="text-xs font-semibold text-slate-500">
                            <span className="text-sky-700">Soal {index + 1}</span>
                            <span aria-hidden="true"> · </span>
                            <span className="text-slate-700">
                              {normalizeEducationLevel(q.level)}
                            </span>
                            <span aria-hidden="true"> · </span>
                            <span>{q.subject}</span>
                          </p>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleStartEdit(q)}
                              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 whitespace-nowrap"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteQuestionTarget(q)}
                              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 transition-colors hover:border-rose-300 hover:bg-rose-50 whitespace-nowrap"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Hapus</span>
                            </button>
                          </div>
                        </div>

                        <div
                          className={`mt-2.5 leading-relaxed ${
                            ((q.questionHtml?.match(/<p\b/gi)?.length ?? 0) > 1) ||
                            /<(?:table|ul|ol|blockquote)\b/i.test(
                              q.questionHtml || ''
                            ) ||
                            q.question.includes('\n') ||
                            q.question.length > 220
                              ? 'text-sm font-normal text-slate-800 sm:text-base'
                              : 'text-base font-semibold text-slate-900'
                          }`}
                        >
                          <RichContent
                            html={q.questionHtml}
                            fallbackText={q.question}
                            variant="compact"
                          />
                        </div>

                        {q.questionType === 'true_false_table' &&
                        q.statements?.length ? (
                          <div className="mt-3.5 overflow-x-auto rounded-xl border border-slate-300">
                            <table className="w-full min-w-[420px] border-collapse text-left text-sm">
                              <thead>
                                <tr className="border-b border-slate-300 bg-sky-50/90 text-xs font-bold text-slate-900">
                                  <th className="px-3.5 py-2.5">Pernyataan</th>
                                  <th className="w-20 border-l border-slate-300 px-2 py-2.5 text-center">
                                    Benar
                                  </th>
                                  <th className="w-20 border-l border-slate-300 px-2 py-2.5 text-center">
                                    Salah
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200">
                                {q.statements.map((stmt, rowIdx) => (
                                  <tr key={`${stmt.label}-${rowIdx}`}>
                                    <td className="px-3.5 py-2.5 text-slate-800">
                                      <span className="font-bold">
                                        {stmt.label}.
                                      </span>{' '}
                                      <RichContent
                                        html={stmt.textHtml}
                                        fallbackText={stmt.text}
                                        variant="inline"
                                      />
                                    </td>
                                    {(['Benar', 'Salah'] as const).map(
                                      (col) => {
                                        const isKey = stmt.correctAnswer === col;
                                        return (
                                          <td
                                            key={col}
                                            className={`border-l border-slate-200 px-2 py-2.5 text-center ${
                                              isKey ? 'bg-emerald-50' : ''
                                            }`}
                                          >
                                            <span
                                              className={`mx-auto inline-flex h-5 w-5 items-center justify-center rounded border ${
                                                isKey
                                                  ? 'border-emerald-600 bg-emerald-600 text-white'
                                                  : 'border-slate-300 bg-white'
                                              }`}
                                            >
                                              {isKey && (
                                                <Check
                                                  className="h-3.5 w-3.5 stroke-[3]"
                                                  aria-hidden="true"
                                                />
                                              )}
                                            </span>
                                          </td>
                                        );
                                      }
                                    )}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : q.questionType === 'multiple_response' ? (
                          <div className="mt-3 space-y-2.5">
                            <p className="text-xs italic font-medium text-sky-800">
                              Pilihan ganda kompleks — pilih semua jawaban yang
                              benar.
                            </p>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              {OPTION_LETTERS.map((letter, optIdx) => {
                                const keys = q.correctAnswers?.length
                                  ? q.correctAnswers
                                  : [q.correctAnswer];
                                const isKey = keys.includes(letter);
                                return (
                                  <div
                                    key={letter}
                                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm ${
                                      isKey
                                        ? 'border-emerald-300 bg-emerald-50 font-semibold text-emerald-950'
                                        : 'border-slate-200 bg-slate-50/70 text-slate-700'
                                    }`}
                                  >
                                    <span className="flex items-center gap-2 break-words">
                                      <span
                                        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                          isKey
                                            ? 'border-emerald-600 bg-emerald-600 text-white'
                                            : 'border-slate-400 bg-white'
                                        }`}
                                      >
                                        {isKey && (
                                          <Check
                                            className="h-3 w-3 stroke-[3]"
                                            aria-hidden="true"
                                          />
                                        )}
                                      </span>
                                      <span>
                                        <span className="font-bold">
                                          {letter}.
                                        </span>{' '}
                                        <RichContent
                                          html={q.optionsHtml?.[optIdx]}
                                          fallbackText={q.options[optIdx]}
                                          variant="inline"
                                        />
                                      </span>
                                    </span>
                                    {isKey && (
                                      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-emerald-700">
                                        <span>Kunci</span>
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ) : (
                          <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {OPTION_LETTERS.map((letter, optIdx) => {
                              const isKey = q.correctAnswer === letter;
                              return (
                                <div
                                  key={letter}
                                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm ${
                                    isKey
                                      ? 'border-emerald-300 bg-emerald-50 font-semibold text-emerald-950'
                                      : 'border-slate-200 bg-slate-50/70 text-slate-700'
                                  }`}
                                >
                                  <span className="break-words">
                                    <span className="font-bold">{letter}.</span>{' '}
                                    <RichContent
                                      html={q.optionsHtml?.[optIdx]}
                                      fallbackText={q.options[optIdx]}
                                      variant="inline"
                                    />
                                  </span>
                                  {isKey && (
                                    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-emerald-700">
                                      <CheckCircle2
                                        className="h-3.5 w-3.5"
                                        aria-hidden="true"
                                      />
                                      <span>Kunci</span>
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {/* Tab 2: Real-Time Active Examinees Monitoring */}
        {activeTab === 'live' && (
          <section className="mt-8 space-y-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="font-display text-lg font-bold text-slate-900">
                Pemantauan Peserta Sedang Ujian (Real-Time)
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Daftar ini terhubung otomatis dengan semua perangkat peserta. Saat
                siswa mendaftar dan mulai mengerjakan soal, namanya langsung
                muncul di sini beserta progres jawabannya.
              </p>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              {activeSessions.length === 0 ? (
                <div className="p-12 text-center">
                  <Activity
                    className="mx-auto h-11 w-11 text-slate-400"
                    aria-hidden="true"
                  />
                  <p className="mt-3 font-display text-lg font-bold text-slate-900">
                    Belum Ada Peserta yang Sedang Ujian
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    Peserta yang baru memulai ujian dari perangkat mana pun akan
                    langsung tampil di daftar ini.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[840px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                        <th className="px-4 py-3.5">No</th>
                        <th className="px-4 py-3.5">Nama Siswa</th>
                        <th className="px-4 py-3.5">Jenjang</th>
                        <th className="px-4 py-3.5">Asal Sekolah</th>
                        <th className="px-4 py-3.5">Mata Pelajaran</th>
                        <th className="px-4 py-3.5 text-center">Progres Jawaban</th>
                        <th className="px-4 py-3.5">Mulai Ujian</th>
                        <th className="px-4 py-3.5 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeSessions.map((sess, idx) => (
                        <tr
                          key={sess.id}
                          className="transition-colors hover:bg-slate-50/80"
                        >
                          <td className="px-4 py-3.5 font-mono text-xs font-semibold text-slate-500 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="px-4 py-3.5 font-semibold text-slate-900">
                            {sess.studentName}
                          </td>
                          <td className="px-4 py-3.5 text-xs font-bold text-sky-800 whitespace-nowrap">
                            {normalizeEducationLevel(sess.level)}
                          </td>
                          <td className="px-4 py-3.5 text-slate-700">
                            {sess.schoolName}
                          </td>
                          <td className="px-4 py-3.5 text-slate-700">
                            {sess.selectedSubject === ALL_SUBJECTS_VALUE
                              ? 'Semua Mata Pelajaran'
                              : sess.selectedSubject}
                          </td>
                          <td className="px-4 py-3.5 text-center font-mono text-xs font-semibold tabular-nums">
                            <span className="text-sky-700">
                              {sess.answeredCount}/{sess.totalQuestions} Dijawab
                            </span>
                            {sess.doubtfulCount > 0 && (
                              <span className="text-amber-700">
                                {' '}
                                · {sess.doubtfulCount} Ragu
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-600 tabular-nums">
                            {formatDateTimeId(
                              new Date(sess.startedAt).toISOString()
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => setDeleteSessionTarget(sess)}
                              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 transition-colors hover:border-rose-300 hover:bg-rose-50 whitespace-nowrap"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Hapus Sesi</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Tab 3: Automated Results Table */}
        {activeTab === 'results' && (
          <section className="mt-8 space-y-5">
            {/* Search, Filter & Excel/CSV Export Toolbar */}
            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm xl:flex-row xl:items-center">
              <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <div className="relative flex-1 sm:min-w-[200px] sm:max-w-xs">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    aria-label="Cari nama siswa, sekolah, atau mata pelajaran"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari nama siswa atau sekolah..."
                    className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                  />
                </div>

                <select
                  aria-label="Filter berdasarkan jenjang"
                  value={resultLevelFilter}
                  onChange={(e) =>
                    setResultLevelFilter(
                      e.target.value as 'ALL' | EducationLevel
                    )
                  }
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                >
                  <option value="ALL">Semua Jenjang</option>
                  {EDUCATION_LEVELS.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter berdasarkan asal sekolah"
                  value={schoolFilter}
                  onChange={(e) => setSchoolFilter(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                >
                  <option value="ALL">Semua Sekolah ({results.length})</option>
                  {uniqueSchools.map((school) => (
                    <option key={school} value={school}>
                      {school}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter berdasarkan mata pelajaran"
                  value={resultSubjectFilter}
                  onChange={(e) => setResultSubjectFilter(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                >
                  <option value="ALL">Semua Mata Pelajaran</option>
                  {uniqueResultSubjects.map((subj) => (
                    <option key={subj} value={subj}>
                      {subj}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={filteredResults.length === 0}
                  onClick={() => void exportResultsToExcel(filteredResults)}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                  <span>Download Excel (.xlsx)</span>
                </button>

                <button
                  type="button"
                  disabled={filteredResults.length === 0}
                  onClick={() => exportResultsToCsv(filteredResults)}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Export CSV</span>
                </button>

                <button
                  type="button"
                  disabled={results.length === 0}
                  onClick={() => setIsClearResultsModalOpen(true)}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-bold text-rose-700 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span>Hapus Semua Rekap</span>
                </button>
              </div>
            </div>

            <p className="text-xs text-slate-500">
              Catatan: Peserta yang sudah selesai pada suatu mata pelajaran tidak
              dapat mengulangi mata pelajaran tersebut kecuali datanya dihapus di
              tabel ini, namun tetap dapat langsung mengerjakan mata pelajaran
              lain.
            </p>

            {/* Responsive Results Table */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              {filteredResults.length === 0 ? (
                <div className="p-12 text-center">
                  <ClipboardList
                    className="mx-auto h-11 w-11 text-slate-400"
                    aria-hidden="true"
                  />
                  <p className="mt-3 font-display text-lg font-bold text-slate-900">
                    {results.length === 0
                      ? 'Belum Ada Data Rekap Nilai'
                      : 'Tidak Ada Data yang Cocok'}
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    {results.length === 0
                      ? 'Nilai siswa akan muncul secara real-time di sini setelah siswa menyelesaikan ujian.'
                      : 'Coba ubah kata kunci pencarian atau filter sekolah.'}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[880px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                        <th className="px-4 py-3.5">No</th>
                        <th className="px-4 py-3.5">Nama Siswa</th>
                        <th className="px-4 py-3.5">Jenjang</th>
                        <th className="px-4 py-3.5">Asal Sekolah</th>
                        <th className="px-4 py-3.5">Mata Pelajaran</th>
                        <th className="px-4 py-3.5 text-right">Skor</th>
                        <th className="px-4 py-3.5 text-center">Benar / Salah</th>
                        <th className="px-4 py-3.5">Waktu Selesai</th>
                        <th className="px-4 py-3.5 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredResults.map((row, idx) => (
                        <tr
                          key={row.id}
                          className="transition-colors hover:bg-slate-50/80"
                        >
                          <td className="px-4 py-3.5 font-mono text-xs font-semibold text-slate-500 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="px-4 py-3.5 font-semibold text-slate-900">
                            {row.studentName}
                          </td>
                          <td className="px-4 py-3.5 text-xs font-bold text-sky-800 whitespace-nowrap">
                            {normalizeEducationLevel(row.level)}
                          </td>
                          <td className="px-4 py-3.5 text-slate-700">
                            {row.schoolName}
                          </td>
                          <td className="px-4 py-3.5 text-slate-700">
                            {row.subject || 'Semua Mata Pelajaran'}
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <span
                              className={`font-mono text-base font-bold tabular-nums ${
                                row.score >= 75
                                  ? 'text-emerald-700'
                                  : row.score >= 60
                                    ? 'text-amber-700'
                                    : 'text-rose-700'
                              }`}
                            >
                              {row.score}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-center font-mono text-xs font-semibold tabular-nums">
                            <span className="text-emerald-700">
                              {row.correctCount} Benar
                            </span>
                            <span className="text-slate-400" aria-hidden="true">
                              {' '}
                              /{' '}
                            </span>
                            <span className="text-rose-700">
                              {row.wrongCount} Salah
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-600 tabular-nums">
                            {formatDateTimeId(row.submittedAt)}
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => setDeleteResultTarget(row)}
                              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 transition-colors hover:border-rose-300 hover:bg-rose-50 whitespace-nowrap"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Hapus</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}
      </main>

      {/* Confirm Delete Single Question */}
      <ConfirmModal
        isOpen={Boolean(deleteQuestionTarget)}
        title="Hapus Soal Ini?"
        description="Soal yang dihapus akan hilang dari semua perangkat kecuali dengan Reset ke Soal Default."
        confirmLabel="Ya, Hapus Soal"
        tone="danger"
        onConfirm={() => void handleConfirmDeleteQuestion()}
        onCancel={() => setDeleteQuestionTarget(null)}
      />

      {/* Confirm Reset Default Questions */}
      <ConfirmModal
        isOpen={isResetModalOpen}
        title={
          levelFilter === 'ALL'
            ? 'Reset ke Soal Default?'
            : `Reset Soal ${levelFilter} ke Default?`
        }
        description={
          levelFilter === 'ALL'
            ? 'Semua soal saat ini akan diganti dengan paket soal contoh bawaan SD/MI dan SMP/MTs.'
            : `Semua soal jenjang ${levelFilter} saat ini akan diganti dengan paket soal contoh bawaan ${levelFilter}. Soal jenjang lain tidak terpengaruh.`
        }
        confirmLabel="Ya, Reset Soal"
        tone="amber"
        onConfirm={() => void handleConfirmResetDefaults()}
        onCancel={() => setIsResetModalOpen(false)}
      />

      {/* Confirm Delete Active Session */}
      <ConfirmModal
        isOpen={Boolean(deleteSessionTarget)}
        title="Hapus Sesi Ujian Aktif?"
        description={
          deleteSessionTarget
            ? `Sesi aktif milik "${deleteSessionTarget.studentName}" akan dihapus dari daftar pemantauan.`
            : ''
        }
        confirmLabel="Ya, Hapus Sesi"
        tone="danger"
        onConfirm={() => void handleConfirmDeleteSession()}
        onCancel={() => setDeleteSessionTarget(null)}
      />

      {/* Confirm Delete Single Student Result */}
      <ConfirmModal
        isOpen={Boolean(deleteResultTarget)}
        title="Hapus Data Nilai Mata Pelajaran Ini?"
        description={
          deleteResultTarget
            ? `Data nilai mata pelajaran "${deleteResultTarget.subject}" milik "${deleteResultTarget.studentName}" (${deleteResultTarget.schoolName}) akan dihapus. Setelah dihapus, peserta dapat mengerjakan ulang mata pelajaran tersebut, sedangkan nilai mata pelajaran lainnya tetap tersimpan.`
            : ''
        }
        confirmLabel="Ya, Hapus Data"
        tone="danger"
        onConfirm={() => void handleConfirmDeleteSingleResult()}
        onCancel={() => setDeleteResultTarget(null)}
      />

      {/* Confirm Clear All Results */}
      <ConfirmModal
        isOpen={isClearResultsModalOpen}
        title="Hapus Semua Rekap Nilai?"
        description="Seluruh riwayat nilai siswa yang tersimpan di sistem akan dihapus secara permanen."
        confirmLabel="Ya, Hapus Semua"
        tone="danger"
        onConfirm={() => void handleConfirmClearResults()}
        onCancel={() => setIsClearResultsModalOpen(false)}
      />

      {/* Word (.docx) Question Import Modal */}
      <WordImportModal
        isOpen={isWordImportOpen}
        defaultLevel={levelFilter === 'ALL' ? 'SD/MI' : levelFilter}
        defaultSubjectSuggestions={wordModalSuggestions}
        onClose={() => setIsWordImportOpen(false)}
        onImport={handleImportWordQuestions}
      />
    </div>
  );
}
