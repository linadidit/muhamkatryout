import writeXlsxFile from 'write-excel-file/browser';
import { DEFAULT_QUESTIONS } from '../data/defaultQuestions';
import type {
  CbtQuestion,
  CbtResult,
  CbtSettings,
  CompletedExamPayload,
  StudentSession,
} from '../types/cbt';

export const STORAGE_KEYS = {
  QUESTIONS: 'cbt_questions',
  RESULTS: 'cbt_results',
  SETTINGS: 'cbt_settings',
  ACTIVE_SESSION: 'cbt_active_session',
  LAST_RESULT: 'cbt_last_result',
  GURU_UNLOCKED: 'cbt_guru_unlocked',
} as const;

export const DEFAULT_EXAM_DURATION_MINUTES = 30;

function isBrowser(): boolean {
  return (
    typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
  );
}

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function normalizeIdentity(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function initializeQuestions(): CbtQuestion[] {
  if (!isBrowser()) return DEFAULT_QUESTIONS;

  const raw = window.localStorage.getItem(STORAGE_KEYS.QUESTIONS);
  if (raw === null) {
    window.localStorage.setItem(
      STORAGE_KEYS.QUESTIONS,
      JSON.stringify(DEFAULT_QUESTIONS)
    );
    return DEFAULT_QUESTIONS;
  }

  const parsed = safeParse<unknown>(raw, null);
  if (!Array.isArray(parsed)) {
    window.localStorage.setItem(
      STORAGE_KEYS.QUESTIONS,
      JSON.stringify(DEFAULT_QUESTIONS)
    );
    return DEFAULT_QUESTIONS;
  }

  return parsed as CbtQuestion[];
}

export function getQuestions(): CbtQuestion[] {
  return initializeQuestions();
}

export function saveQuestions(questions: CbtQuestion[]): void {
  if (!isBrowser()) return;
  window.localStorage.setItem(STORAGE_KEYS.QUESTIONS, JSON.stringify(questions));
}

export function resetDefaultQuestions(): CbtQuestion[] {
  saveQuestions(DEFAULT_QUESTIONS);
  return DEFAULT_QUESTIONS;
}

export function getExamSettings(): CbtSettings {
  const fallback: CbtSettings = {
    durationMinutes: DEFAULT_EXAM_DURATION_MINUTES,
    defaultSeeded: false,
    updatedAt: new Date(0).toISOString(),
  };
  if (!isBrowser()) {
    return fallback;
  }
  const raw = window.localStorage.getItem(STORAGE_KEYS.SETTINGS);
  const parsed = safeParse<Partial<CbtSettings> | null>(raw, null);
  const minutes = Number(parsed?.durationMinutes);
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 300) {
    return fallback;
  }
  return {
    durationMinutes: Math.round(minutes),
    defaultSeeded: Boolean(parsed?.defaultSeeded),
    updatedAt: parsed?.updatedAt || new Date().toISOString(),
  };
}

export function saveExamSettings(settings: CbtSettings): CbtSettings {
  const sanitizedMinutes = Math.min(
    300,
    Math.max(
      1,
      Math.round(settings.durationMinutes || DEFAULT_EXAM_DURATION_MINUTES)
    )
  );
  const normalized: CbtSettings = {
    durationMinutes: sanitizedMinutes,
    defaultSeeded: Boolean(settings.defaultSeeded),
    updatedAt: new Date().toISOString(),
  };
  if (isBrowser()) {
    window.localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(normalized));
  }
  return normalized;
}

export function getResults(): CbtResult[] {
  if (!isBrowser()) return [];
  const raw = window.localStorage.getItem(STORAGE_KEYS.RESULTS);
  const parsed = safeParse<unknown>(raw, []);
  return Array.isArray(parsed) ? (parsed as CbtResult[]) : [];
}

export function saveResults(results: CbtResult[]): void {
  if (!isBrowser()) return;
  window.localStorage.setItem(STORAGE_KEYS.RESULTS, JSON.stringify(results));
}

export function addResult(result: CbtResult): CbtResult[] {
  const existing = getResults();
  const next = [result, ...existing];
  saveResults(next);
  return next;
}

export function deleteResultById(id: string): CbtResult[] {
  const existing = getResults();
  const next = existing.filter((item) => item.id !== id);
  saveResults(next);
  return next;
}

export function clearResults(): void {
  if (!isBrowser()) return;
  window.localStorage.setItem(STORAGE_KEYS.RESULTS, JSON.stringify([]));
}

export function hasStudentCompletedExam(
  studentName: string,
  schoolName: string
): CbtResult | undefined {
  const targetName = normalizeIdentity(studentName);
  const targetSchool = normalizeIdentity(schoolName);
  if (!targetName || !targetSchool) return undefined;

  return getResults().find(
    (item) =>
      normalizeIdentity(item.studentName) === targetName &&
      normalizeIdentity(item.schoolName) === targetSchool
  );
}

export function getActiveSession(): StudentSession | null {
  if (!isBrowser()) return null;
  const raw = window.localStorage.getItem(STORAGE_KEYS.ACTIVE_SESSION);
  const parsed = safeParse<StudentSession | null>(raw, null);
  if (!parsed || !parsed.studentName || !parsed.schoolName) return null;
  return parsed;
}

export function saveActiveSession(session: StudentSession): void {
  if (!isBrowser()) return;
  window.localStorage.setItem(
    STORAGE_KEYS.ACTIVE_SESSION,
    JSON.stringify(session)
  );
}

export function clearActiveSession(): void {
  if (!isBrowser()) return;
  window.localStorage.removeItem(STORAGE_KEYS.ACTIVE_SESSION);
}

export function getLastResultPayload(): CompletedExamPayload | null {
  if (!isBrowser()) return null;
  const raw = window.localStorage.getItem(STORAGE_KEYS.LAST_RESULT);
  return safeParse<CompletedExamPayload | null>(raw, null);
}

export function saveLastResultPayload(payload: CompletedExamPayload): void {
  if (!isBrowser()) return;
  window.localStorage.setItem(STORAGE_KEYS.LAST_RESULT, JSON.stringify(payload));
}

export function clearLastResultPayload(): void {
  if (!isBrowser()) return;
  window.localStorage.removeItem(STORAGE_KEYS.LAST_RESULT);
}

export function isGuruUnlocked(): boolean {
  if (!isBrowser()) return false;
  return window.sessionStorage.getItem(STORAGE_KEYS.GURU_UNLOCKED) === 'true';
}

export function setGuruUnlocked(unlocked: boolean): void {
  if (!isBrowser()) return;
  if (unlocked) {
    window.sessionStorage.setItem(STORAGE_KEYS.GURU_UNLOCKED, 'true');
  } else {
    window.sessionStorage.removeItem(STORAGE_KEYS.GURU_UNLOCKED);
  }
}

export function formatDateTimeId(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export async function exportResultsToExcel(
  results: CbtResult[]
): Promise<void> {
  if (!isBrowser() || results.length === 0) return;

  const today = new Date().toISOString().slice(0, 10);

  await writeXlsxFile(results, {
    sheet: 'Rekap Nilai Ujian',
    columns: [
      {
        header: { value: 'No', fontWeight: 'bold' },
        type: Number,
        value: (_item, idx) => idx + 1,
        width: 6,
      },
      {
        header: { value: 'Jenjang', fontWeight: 'bold' },
        type: String,
        value: (item) => item.level || 'SD/MI',
        width: 12,
      },
      {
        header: { value: 'Nama Siswa', fontWeight: 'bold' },
        type: String,
        value: (item) => item.studentName,
        width: 24,
      },
      {
        header: { value: 'Asal Sekolah', fontWeight: 'bold' },
        type: String,
        value: (item) => item.schoolName,
        width: 26,
      },
      {
        header: { value: 'Mata Pelajaran', fontWeight: 'bold' },
        type: String,
        value: (item) => item.subject || 'Semua Mata Pelajaran',
        width: 22,
      },
      {
        header: { value: 'Skor', fontWeight: 'bold' },
        type: Number,
        value: (item) => item.score,
        width: 8,
      },
      {
        header: { value: 'Jumlah Benar', fontWeight: 'bold' },
        type: Number,
        value: (item) => item.correctCount,
        width: 14,
      },
      {
        header: { value: 'Jumlah Salah', fontWeight: 'bold' },
        type: Number,
        value: (item) => item.wrongCount,
        width: 14,
      },
      {
        header: { value: 'Total Soal', fontWeight: 'bold' },
        type: Number,
        value: (item) => item.totalQuestions,
        width: 12,
      },
      {
        header: { value: 'Waktu Selesai', fontWeight: 'bold' },
        type: String,
        value: (item) => formatDateTimeId(item.submittedAt),
        width: 20,
      },
    ],
  }).toFile(`rekap-nilai-cbt-${today}.xlsx`);
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportResultsToCsv(results: CbtResult[]): void {
  if (!isBrowser() || results.length === 0) return;

  const headers = [
    'No',
    'Jenjang',
    'Nama Siswa',
    'Asal Sekolah',
    'Mata Pelajaran',
    'Skor',
    'Jumlah Benar',
    'Jumlah Salah',
    'Total Soal',
    'Waktu Selesai',
  ];

  const rows = results.map((item, idx) => [
    idx + 1,
    item.level || 'SD/MI',
    item.studentName,
    item.schoolName,
    item.subject || 'Semua Mata Pelajaran',
    item.score,
    item.correctCount,
    item.wrongCount,
    item.totalQuestions,
    formatDateTimeId(item.submittedAt),
  ]);

  const csvContent = [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\r\n');

  const blob = new Blob(['\uFEFF' + csvContent], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const today = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.setAttribute('download', `rekap-nilai-cbt-${today}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
