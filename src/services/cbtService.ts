import { ApiError, apiRequest } from '../api.ts';
import {
  BAHASA_INDONESIA_QUESTIONS,
  MATEMATIKA_QUESTIONS,
  type QuestionSeed,
} from '../data/questionBank.ts';
import type {
  AdminDashboardData,
  AdminParticipantDetailResponse,
  AdminQuestionItem,
  ExamResultResponse,
  ExamStateResponse,
  Participant,
  QuestionType,
  SubjectId,
  SubjectSummary,
} from '../types.ts';

const LOCAL_STORE_KEY = 'muhamka_tka_cbt_v2';
const LEGACY_LOCAL_STORE_KEY = 'muhamka_tka_cbt_v1';

interface LocalParticipant {
  id: number;
  participantNo: string;
  fullName: string;
  schoolName: string;
  accessCodeHash: string;
  active: boolean;
}

interface LocalSession {
  id: number;
  participantId: number;
  subject: SubjectId;
  startedAt: number;
  endsAt: number;
  submittedAt: number | null;
  score: number | null;
  correctCount: number | null;
  wrongCount: number | null;
  blankCount: number | null;
  answers: Record<string, unknown>;
  flagged: string[];
}

interface LocalStore {
  nextParticipantId: number;
  nextSessionId: number;
  participants: LocalParticipant[];
  sessions: LocalSession[];
  settings: {
    matematikaReleased: boolean;
    bahasaIndonesiaReleased: boolean;
    examDurationSeconds: number;
  };
  adminPasswordHash?: string;
  adminIsDefaultPassword?: boolean;
}

export interface BackendStatusInfo {
  connected: boolean;
  storage: 'postgres' | 'sqlite' | 'memory' | 'local';
  persistent: boolean;
}

let serverStatusCache: BackendStatusInfo | null = null;
let serverCheckedAt = 0;

async function checkServerHealth(force = false): Promise<BackendStatusInfo> {
  if (!force && serverStatusCache?.connected === true) {
    return serverStatusCache;
  }
  const now = Date.now();
  if (!force && serverStatusCache?.connected === false && now - serverCheckedAt < 10_000) {
    return serverStatusCache;
  }
  serverCheckedAt = now;
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    const ct = res.headers.get('content-type') ?? '';
    if (!res.ok || !ct.includes('application/json')) {
      serverStatusCache = { connected: false, storage: 'local', persistent: false };
      return serverStatusCache;
    }
    const data = (await res.json()) as {
      ok?: boolean;
      storage?: 'postgres' | 'sqlite' | 'memory';
      persistent?: boolean;
    };
    if (data?.ok === true) {
      serverStatusCache = {
        connected: true,
        storage: data.storage ?? 'sqlite',
        persistent: data.persistent ?? true,
      };
      return serverStatusCache;
    }
    serverStatusCache = { connected: false, storage: 'local', persistent: false };
    return serverStatusCache;
  } catch {
    serverStatusCache = { connected: false, storage: 'local', persistent: false };
    return serverStatusCache;
  }
}

async function isServerAvailable(force = false): Promise<boolean> {
  const status = await checkServerHealth(force);
  return status.connected;
}

function isLocalToken(token: string): boolean {
  return token.startsWith('local:') || token === 'local-admin';
}

export interface AdminStreamEvent {
  type: 'participant:login' | 'exam:start' | 'exam:answer' | 'exam:submit' | 'admin:update';
  participantId?: number;
  subject?: SubjectId;
  ts: number;
}

export function subscribeAdminStream(
  adminToken: string,
  callbacks: {
    onSync: (event: AdminStreamEvent) => void;
    onUnauthorized: () => void;
    onStateChange?: (connected: boolean) => void;
  }
): () => void {
  if (!adminToken || isLocalToken(adminToken)) {
    callbacks.onStateChange?.(false);
    return () => {};
  }

  let closed = false;
  let activeController: AbortController | null = null;
  let reconnectTimer: number | null = null;

  const connect = async () => {
    if (closed) return;
    activeController = new AbortController();
    try {
      const response = await fetch('/api/admin/stream', {
        headers: { Authorization: `Bearer ${adminToken}` },
        cache: 'no-store',
        signal: activeController.signal,
      });

      if (response.status === 401) {
        callbacks.onStateChange?.(false);
        callbacks.onUnauthorized();
        return;
      }

      const ct = response.headers.get('content-type') ?? '';
      if (!response.ok || !ct.includes('text/event-stream') || !response.body) {
        throw new Error('SSE stream unavailable');
      }

      callbacks.onStateChange?.(true);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = 'message';
      let currentData = '';

      while (!closed) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newlineIdx = buffer.indexOf('\n');
        while (newlineIdx !== -1) {
          const line = buffer.slice(0, newlineIdx).replace(/\r$/, '');
          buffer = buffer.slice(newlineIdx + 1);

          if (line === '') {
            if (currentEvent === 'sync' && currentData) {
              try {
                const parsed = JSON.parse(currentData) as AdminStreamEvent;
                callbacks.onSync(parsed);
              } catch {
                // ignore malformed SSE payload
              }
            }
            currentEvent = 'message';
            currentData = '';
          } else if (line.startsWith('event:')) {
            currentEvent = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            const part = line.slice(5).trim();
            currentData = currentData ? `${currentData}\n${part}` : part;
          }

          newlineIdx = buffer.indexOf('\n');
        }
      }
    } catch {
      if (closed) return;
    } finally {
      callbacks.onStateChange?.(false);
      if (!closed) {
        reconnectTimer = window.setTimeout(() => {
          void connect();
        }, 2500);
      }
    }
  };

  void connect();

  return () => {
    closed = true;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
    }
    activeController?.abort();
  };
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function getQuestionsForSubject(subject: SubjectId): QuestionSeed[] {
  return subject === 'matematika' ? MATEMATIKA_QUESTIONS : BAHASA_INDONESIA_QUESTIONS;
}

function isBlankAnswer(questionType: QuestionType, ans: unknown): boolean {
  if (ans === null || ans === undefined) return true;
  if (questionType === 'PG') return typeof ans !== 'string' || ans.trim() === '';
  if (questionType === 'PGK-MCMA') return !Array.isArray(ans) || ans.length === 0;
  if (questionType === 'PGK-KATEGORI') {
    if (typeof ans !== 'object' || Array.isArray(ans)) return true;
    const vals = Object.values(ans as Record<string, unknown>);
    return vals.length === 0 || vals.every((v) => v !== 'B' && v !== 'S');
  }
  return true;
}

function isCorrectAnswer(questionType: QuestionType, userAns: unknown, expectedAns: unknown): boolean {
  if (questionType === 'PG') {
    return typeof userAns === 'string' && typeof expectedAns === 'string' && userAns === expectedAns;
  }
  if (questionType === 'PGK-MCMA') {
    if (!Array.isArray(userAns) || !Array.isArray(expectedAns)) return false;
    const u = [...new Set(userAns.filter((x): x is string => typeof x === 'string'))].sort();
    const e = [...new Set(expectedAns.filter((x): x is string => typeof x === 'string'))].sort();
    return u.length === e.length && u.every((val, idx) => val === e[idx]);
  }
  if (questionType === 'PGK-KATEGORI') {
    if (!userAns || typeof userAns !== 'object' || Array.isArray(userAns)) return false;
    if (!expectedAns || typeof expectedAns !== 'object' || Array.isArray(expectedAns)) return false;
    const uObj = userAns as Record<string, unknown>;
    const eObj = expectedAns as Record<string, unknown>;
    const keys = Object.keys(eObj);
    return keys.length > 0 && keys.every((k) => uObj[k] === eObj[k]);
  }
  return false;
}

async function loadLocalStore(): Promise<LocalStore> {
  const raw = window.localStorage.getItem(LOCAL_STORE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as LocalStore;
      if (!parsed.adminPasswordHash) {
        parsed.adminPasswordHash = await sha256Hex('admin123');
        parsed.adminIsDefaultPassword = true;
        saveLocalStore(parsed);
      }
      return parsed;
    } catch {
      // fall through to seed
    }
  }

  let inheritedAdminHash: string | undefined;
  let inheritedIsDefault: boolean | undefined;
  let inheritedSettings: LocalStore['settings'] | undefined;
  const legacyRaw = window.localStorage.getItem(LEGACY_LOCAL_STORE_KEY);
  if (legacyRaw) {
    try {
      const legacy = JSON.parse(legacyRaw) as Partial<LocalStore>;
      if (legacy.adminPasswordHash) {
        inheritedAdminHash = legacy.adminPasswordHash;
        inheritedIsDefault = legacy.adminIsDefaultPassword;
      }
      if (legacy.settings) {
        inheritedSettings = legacy.settings;
      }
    } catch {
      // ignore malformed legacy store
    }
  }

  const store: LocalStore = {
    nextParticipantId: 1,
    nextSessionId: 1,
    participants: [],
    sessions: [],
    settings: inheritedSettings ?? {
      matematikaReleased: false,
      bahasaIndonesiaReleased: false,
      examDurationSeconds: 5400,
    },
    adminPasswordHash: inheritedAdminHash ?? (await sha256Hex('admin123')),
    adminIsDefaultPassword: inheritedIsDefault ?? true,
  };

  saveLocalStore(store);
  return store;
}

const LOCAL_SYNC_CHANNEL = 'muhamka_tka_sync';

function saveLocalStore(store: LocalStore): void {
  window.localStorage.setItem(LOCAL_STORE_KEY, JSON.stringify(store));
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(LOCAL_SYNC_CHANNEL);
      ch.postMessage({ type: 'store-updated', ts: Date.now() });
      ch.close();
    } catch {
      // ignore BroadcastChannel error
    }
  }
}

export function subscribeLocalSync(onSync: () => void): () => void {
  const handleStorage = (e: StorageEvent) => {
    if (e.key === LOCAL_STORE_KEY) onSync();
  };
  window.addEventListener('storage', handleStorage);

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(LOCAL_SYNC_CHANNEL);
      channel.onmessage = () => onSync();
    } catch {
      channel = null;
    }
  }

  return () => {
    window.removeEventListener('storage', handleStorage);
    if (channel) channel.close();
  };
}

function finalizeLocalSession(session: LocalSession): LocalSession {
  if (session.submittedAt !== null) return session;
  const questions = getQuestionsForSubject(session.subject);
  let correctCount = 0;
  let wrongCount = 0;
  let blankCount = 0;

  for (const q of questions) {
    const userAns = session.answers[q.id];
    if (isBlankAnswer(q.question_type, userAns)) {
      blankCount += 1;
    } else if (isCorrectAnswer(q.question_type, userAns, q.answer)) {
      correctCount += 1;
    } else {
      wrongCount += 1;
    }
  }

  const total = questions.length > 0 ? questions.length : 1;
  session.score = Math.round((correctCount / total) * 1000) / 10;
  session.correctCount = correctCount;
  session.wrongCount = wrongCount;
  session.blankCount = blankCount;
  session.submittedAt = Math.min(Date.now(), session.endsAt);
  return session;
}

function parseLocalParticipantId(token: string): number {
  if (!token.startsWith('local:')) return -1;
  return Number(token.slice(6)) || -1;
}

function sanitizeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export const cbtService = {
  async getBackendStatus(): Promise<BackendStatusInfo> {
    return checkServerHealth(false);
  },

  async loginParticipant(
    fullNameInput: string,
    schoolNameInput: string
  ): Promise<{ token: string; participant: Participant }> {
    const fullName = fullNameInput.replace(/\s+/g, ' ').trim();
    const schoolName = schoolNameInput.replace(/\s+/g, ' ').trim();

    if (await isServerAvailable(true)) {
      return apiRequest<{ token: string; participant: Participant }>('/api/login', {
        method: 'POST',
        body: { fullName, schoolName },
      });
    }

    if (fullName.length < 2 || schoolName.length < 2) {
      throw new Error('Nama peserta dan nama sekolah wajib diisi (minimal 2 karakter).');
    }
    if (fullName.length > 120 || schoolName.length > 120) {
      throw new Error('Nama peserta atau nama sekolah maksimal 120 karakter.');
    }

    const store = await loadLocalStore();
    let found = store.participants.find(
      (p) =>
        p.active &&
        p.fullName.trim().toLowerCase() === fullName.toLowerCase() &&
        p.schoolName.trim().toLowerCase() === schoolName.toLowerCase()
    );

    if (!found) {
      const newId = store.nextParticipantId++;
      found = {
        id: newId,
        participantNo: `TKA-${String(newId).padStart(4, '0')}`,
        fullName,
        schoolName,
        accessCodeHash: '',
        active: true,
      };
      store.participants.push(found);
      saveLocalStore(store);
    }

    return {
      token: `local:${found.id}`,
      participant: {
        id: found.id,
        participantNo: found.participantNo,
        fullName: found.fullName,
        schoolName: found.schoolName,
      },
    };
  },

  async logoutParticipant(token: string): Promise<void> {
    if (!isLocalToken(token)) {
      await apiRequest('/api/logout', { method: 'POST', token });
    }
  },

  async getSubjects(token: string): Promise<{ subjects: SubjectSummary[] }> {
    if (!isLocalToken(token)) {
      return apiRequest<{ subjects: SubjectSummary[] }>('/api/subjects', { token });
    }

    const store = await loadLocalStore();
    const pid = parseLocalParticipantId(token);
    const now = Date.now();
    let changed = false;

    const subjects: SubjectSummary[] = (['matematika', 'bahasa-indonesia'] as SubjectId[]).map(
      (subj) => {
        const questions = getQuestionsForSubject(subj);
        const session = store.sessions.find((s) => s.participantId === pid && s.subject === subj);
        if (session && session.submittedAt === null && now >= session.endsAt) {
          finalizeLocalSession(session);
          changed = true;
        }
        const released =
          subj === 'matematika'
            ? store.settings.matematikaReleased
            : store.settings.bahasaIndonesiaReleased;

        return {
          id: subj,
          title: subj === 'matematika' ? 'Matematika' : 'Bahasa Indonesia',
          description:
            subj === 'matematika'
              ? 'Bilangan, operasi hitung, geometri, pengukuran, dan pengolahan data tingkat SD/MI.'
              : 'Pemahaman bacaan, kosakata, tata bahasa EYD V, karya sastra, dan penulisan efektif.',
          questionCount: questions.length,
          durationSeconds: store.settings.examDurationSeconds,
          released,
          status: session
            ? session.submittedAt !== null
              ? 'submitted'
              : 'in_progress'
            : 'not_started',
          answeredCount: session ? Object.keys(session.answers).length : 0,
          startedAt: session?.startedAt ?? null,
          endsAt: session?.endsAt ?? null,
          submittedAt: session?.submittedAt ?? null,
          score: session && session.submittedAt !== null ? session.score : null,
        };
      }
    );

    if (changed) saveLocalStore(store);
    return { subjects };
  },

  async startExam(token: string, subject: SubjectId): Promise<void> {
    if (!isLocalToken(token)) {
      await apiRequest('/api/exam/start', {
        method: 'POST',
        token,
        body: { subject },
      });
      return;
    }

    const store = await loadLocalStore();
    const pid = parseLocalParticipantId(token);
    const existing = store.sessions.find((s) => s.participantId === pid && s.subject === subject);
    if (existing) {
      if (existing.submittedAt === null && Date.now() >= existing.endsAt) {
        finalizeLocalSession(existing);
        saveLocalStore(store);
      }
      return;
    }

    const now = Date.now();
    store.sessions.push({
      id: store.nextSessionId++,
      participantId: pid,
      subject,
      startedAt: now,
      endsAt: now + store.settings.examDurationSeconds * 1000,
      submittedAt: null,
      score: null,
      correctCount: null,
      wrongCount: null,
      blankCount: null,
      answers: {},
      flagged: [],
    });
    saveLocalStore(store);
  },

  async getExamCurrent(token: string, subject: SubjectId): Promise<ExamStateResponse> {
    if (!isLocalToken(token)) {
      return apiRequest<ExamStateResponse>(
        `/api/exam/current?subject=${encodeURIComponent(subject)}`,
        { token }
      );
    }

    const store = await loadLocalStore();
    const pid = parseLocalParticipantId(token);
    const session = store.sessions.find((s) => s.participantId === pid && s.subject === subject);
    if (!session) {
      throw new Error('Sesi ujian belum dimulai.');
    }

    const now = Date.now();
    if (session.submittedAt === null && now >= session.endsAt) {
      finalizeLocalSession(session);
      saveLocalStore(store);
    }

    const questions = getQuestionsForSubject(subject).map((q) => ({
      id: q.id,
      subject: q.subject,
      number: q.number,
      questionType: q.question_type,
      prompt: q.prompt,
      options: q.options,
    }));

    return {
      session: {
        id: session.id,
        subject: session.subject,
        startedAt: session.startedAt,
        endsAt: session.endsAt,
        submittedAt: session.submittedAt,
      },
      serverNow: now,
      questions,
      answers: { ...session.answers },
      flagged: [...session.flagged],
    };
  },

  async saveAnswer(
    token: string,
    subject: SubjectId,
    questionId: string,
    answer: unknown
  ): Promise<void> {
    if (!isLocalToken(token)) {
      await apiRequest('/api/exam/answer', {
        method: 'PUT',
        token,
        body: { subject, questionId, answer },
      });
      return;
    }

    const store = await loadLocalStore();
    const pid = parseLocalParticipantId(token);
    const session = store.sessions.find((s) => s.participantId === pid && s.subject === subject);
    if (!session || session.submittedAt !== null) {
      throw new Error('Sesi ujian tidak aktif.');
    }
    const q = getQuestionsForSubject(subject).find((item) => item.id === questionId);
    if (!q) throw new Error('Soal tidak ditemukan.');

    if (isBlankAnswer(q.question_type, answer)) {
      delete session.answers[questionId];
    } else {
      session.answers[questionId] = answer;
    }
    saveLocalStore(store);
  },

  async saveFlag(
    token: string,
    subject: SubjectId,
    questionId: string,
    flagged: boolean
  ): Promise<void> {
    if (!isLocalToken(token)) {
      await apiRequest('/api/exam/flag', {
        method: 'PUT',
        token,
        body: { subject, questionId, flagged },
      });
      return;
    }

    const store = await loadLocalStore();
    const pid = parseLocalParticipantId(token);
    const session = store.sessions.find((s) => s.participantId === pid && s.subject === subject);
    if (!session || session.submittedAt !== null) {
      throw new Error('Sesi ujian tidak aktif.');
    }

    const set = new Set(session.flagged);
    if (flagged) set.add(questionId);
    else set.delete(questionId);
    session.flagged = Array.from(set);
    saveLocalStore(store);
  },

  async submitExam(token: string, subject: SubjectId): Promise<void> {
    if (!isLocalToken(token)) {
      await apiRequest('/api/exam/submit', {
        method: 'POST',
        token,
        body: { subject },
      });
      return;
    }

    const store = await loadLocalStore();
    const pid = parseLocalParticipantId(token);
    const session = store.sessions.find((s) => s.participantId === pid && s.subject === subject);
    if (!session) throw new Error('Sesi ujian belum dimulai.');
    finalizeLocalSession(session);
    saveLocalStore(store);
  },

  async getResult(token: string, subject: SubjectId): Promise<ExamResultResponse> {
    if (!isLocalToken(token)) {
      return apiRequest<ExamResultResponse>(
        `/api/result?subject=${encodeURIComponent(subject)}`,
        { token }
      );
    }

    const store = await loadLocalStore();
    const pid = parseLocalParticipantId(token);
    const p = store.participants.find((item) => item.id === pid);
    const session = store.sessions.find((s) => s.participantId === pid && s.subject === subject);
    if (!p || !session) throw new Error('Hasil ujian belum tersedia.');

    if (session.submittedAt === null) {
      if (Date.now() >= session.endsAt) {
        finalizeLocalSession(session);
        saveLocalStore(store);
      } else {
        throw new Error('Ujian belum dikumpulkan.');
      }
    }

    const released =
      subject === 'matematika'
        ? store.settings.matematikaReleased
        : store.settings.bahasaIndonesiaReleased;

    const reviewItems = released
      ? getQuestionsForSubject(subject).map((q) => {
          const userAnswer = session.answers[q.id] ?? null;
          const blank = isBlankAnswer(q.question_type, userAnswer);
          const correct = !blank && isCorrectAnswer(q.question_type, userAnswer, q.answer);
          return {
            id: q.id,
            number: q.number,
            questionType: q.question_type,
            prompt: q.prompt,
            options: q.options,
            userAnswer,
            correctAnswer: q.answer,
            isCorrect: correct,
            isBlank: blank,
            explanation: q.explanation,
          };
        })
      : [];

    return {
      subject,
      title: subject === 'matematika' ? 'Matematika' : 'Bahasa Indonesia',
      participant: {
        participantNo: p.participantNo,
        fullName: p.fullName,
        schoolName: p.schoolName,
      },
      startedAt: session.startedAt,
      submittedAt: session.submittedAt!,
      score: session.score ?? 0,
      correctCount: session.correctCount ?? 0,
      wrongCount: session.wrongCount ?? 0,
      blankCount: session.blankCount ?? 0,
      released,
      reviewItems,
    };
  },

  // Admin authentication & protected endpoints
  async getAdminStatus(): Promise<{ isDefaultPassword: boolean }> {
    if (await isServerAvailable(true)) {
      return apiRequest<{ isDefaultPassword: boolean }>('/api/admin/status');
    }
    const store = await loadLocalStore();
    return { isDefaultPassword: store.adminIsDefaultPassword !== false };
  },

  async loginAdmin(password: string): Promise<{ token: string; isDefaultPassword: boolean }> {
    if (await isServerAvailable(true)) {
      return apiRequest<{ token: string; isDefaultPassword: boolean }>('/api/admin/login', {
        method: 'POST',
        body: { password },
      });
    }

    if (!password) {
      throw new ApiError('Password admin wajib diisi.', 400);
    }

    const store = await loadLocalStore();
    const hash = await sha256Hex(password);
    if (!store.adminPasswordHash || hash !== store.adminPasswordHash) {
      throw new ApiError('Password admin tidak sesuai.', 401);
    }

    return {
      token: 'local-admin',
      isDefaultPassword: store.adminIsDefaultPassword !== false,
    };
  },

  async logoutAdmin(adminToken: string): Promise<void> {
    if (!isLocalToken(adminToken)) {
      await apiRequest('/api/admin/logout', { method: 'POST', token: adminToken });
    }
  },

  async changeAdminPassword(
    adminToken: string,
    currentPassword: string,
    newPassword: string
  ): Promise<void> {
    if (!isLocalToken(adminToken)) {
      await apiRequest('/api/admin/change-password', {
        method: 'POST',
        token: adminToken,
        body: { currentPassword, newPassword },
      });
      return;
    }

    if (!adminToken) {
      throw new ApiError('Sesi admin diperlukan.', 401);
    }
    const trimmedNew = newPassword.trim();
    if (!currentPassword || trimmedNew.length < 6) {
      throw new ApiError('Password saat ini dan password baru (minimal 6 karakter) wajib diisi.', 400);
    }

    const store = await loadLocalStore();
    const currentHash = await sha256Hex(currentPassword);
    if (!store.adminPasswordHash || currentHash !== store.adminPasswordHash) {
      throw new ApiError('Password saat ini tidak sesuai.', 401);
    }

    store.adminPasswordHash = await sha256Hex(trimmedNew);
    store.adminIsDefaultPassword = false;
    saveLocalStore(store);
  },

  async getAdminDashboard(adminToken: string): Promise<AdminDashboardData> {
    if (!isLocalToken(adminToken)) {
      return apiRequest<AdminDashboardData>('/api/admin/participants', { token: adminToken });
    }

    if (!adminToken) {
      throw new ApiError('Sesi admin diperlukan.', 401);
    }

    const store = await loadLocalStore();
    const now = Date.now();
    let changed = false;
    for (const s of store.sessions) {
      if (s.submittedAt === null && now >= s.endsAt) {
        finalizeLocalSession(s);
        changed = true;
      }
    }
    if (changed) saveLocalStore(store);

    const participants = store.participants.map((p) => {
      const buildProgress = (subj: SubjectId) => {
        const s = store.sessions.find((item) => item.participantId === p.id && item.subject === subj);
        const totalQuestions = getQuestionsForSubject(subj).length;
        if (!s) {
          return {
            status: 'not_started' as const,
            answeredCount: 0,
            totalQuestions,
            score: null,
            correctCount: null,
            wrongCount: null,
            blankCount: null,
            startedAt: null,
            submittedAt: null,
          };
        }
        return {
          status: s.submittedAt !== null ? ('submitted' as const) : ('in_progress' as const),
          answeredCount: Object.keys(s.answers).length,
          totalQuestions,
          score: s.score,
          correctCount: s.correctCount,
          wrongCount: s.wrongCount,
          blankCount: s.blankCount,
          startedAt: s.startedAt,
          submittedAt: s.submittedAt,
        };
      };

      return {
        id: p.id,
        participantNo: p.participantNo,
        fullName: p.fullName,
        schoolName: p.schoolName,
        active: p.active,
        matematika: buildProgress('matematika'),
        bahasaIndonesia: buildProgress('bahasa-indonesia'),
      };
    });

    return {
      participants,
      settings: {
        matematikaReleased: store.settings.matematikaReleased,
        bahasaIndonesiaReleased: store.settings.bahasaIndonesiaReleased,
        examDurationSeconds: store.settings.examDurationSeconds,
        questionCounts: {
          matematika: MATEMATIKA_QUESTIONS.length,
          bahasaIndonesia: BAHASA_INDONESIA_QUESTIONS.length,
        },
      },
      serverNow: now,
    };
  },


  async resetSession(adminToken: string, participantId: number, subject: SubjectId): Promise<void> {
    if (!isLocalToken(adminToken)) {
      await apiRequest(`/api/admin/sessions/${participantId}/${subject}`, {
        method: 'DELETE',
        token: adminToken,
      });
      return;
    }

    if (!adminToken) {
      throw new ApiError('Sesi admin diperlukan.', 401);
    }

    const store = await loadLocalStore();
    store.sessions = store.sessions.filter(
      (s) => !(s.participantId === participantId && s.subject === subject)
    );
    saveLocalStore(store);
  },

  async setRelease(adminToken: string, subject: SubjectId, released: boolean): Promise<void> {
    if (!isLocalToken(adminToken)) {
      await apiRequest('/api/admin/release', {
        method: 'POST',
        token: adminToken,
        body: { subject, released },
      });
      return;
    }

    if (!adminToken) {
      throw new ApiError('Sesi admin diperlukan.', 401);
    }

    const store = await loadLocalStore();
    if (subject === 'matematika') store.settings.matematikaReleased = released;
    else store.settings.bahasaIndonesiaReleased = released;
    saveLocalStore(store);
  },

  async setDurationMinutes(adminToken: string, durationMinutes: number): Promise<void> {
    if (!isLocalToken(adminToken)) {
      await apiRequest('/api/admin/settings', {
        method: 'POST',
        token: adminToken,
        body: { durationMinutes },
      });
      return;
    }

    if (!adminToken) {
      throw new ApiError('Sesi admin diperlukan.', 401);
    }

    if (!Number.isFinite(durationMinutes) || durationMinutes < 5 || durationMinutes > 240) {
      throw new Error('Durasi ujian harus antara 5 hingga 240 menit.');
    }
    const store = await loadLocalStore();
    store.settings.examDurationSeconds = Math.round(durationMinutes * 60);
    saveLocalStore(store);
  },

  async getAdminQuestions(adminToken: string, subject: SubjectId): Promise<AdminQuestionItem[]> {
    if (!isLocalToken(adminToken)) {
      const res = await apiRequest<{ questions: AdminQuestionItem[] }>(
        `/api/admin/questions?subject=${encodeURIComponent(subject)}`,
        { token: adminToken }
      );
      return res.questions;
    }

    if (!adminToken) {
      throw new ApiError('Sesi admin diperlukan.', 401);
    }

    return getQuestionsForSubject(subject).map((q) => ({
      id: q.id,
      number: q.number,
      questionType: q.question_type,
      prompt: q.prompt,
      options: q.options,
      answer: q.answer,
      explanation: q.explanation,
    }));
  },

  async getParticipantDetail(
    adminToken: string,
    participantId: number
  ): Promise<AdminParticipantDetailResponse> {
    if (!isLocalToken(adminToken)) {
      return apiRequest<AdminParticipantDetailResponse>(
        `/api/admin/participants/${participantId}/detail`,
        { token: adminToken }
      );
    }

    if (!adminToken) {
      throw new ApiError('Sesi admin diperlukan.', 401);
    }

    const store = await loadLocalStore();
    const p = store.participants.find((item) => item.id === participantId);
    if (!p) {
      throw new ApiError('Peserta tidak ditemukan.', 404);
    }

    const now = Date.now();
    let changed = false;

    const buildDetail = (subj: SubjectId) => {
      const questions = getQuestionsForSubject(subj);
      const s = store.sessions.find((item) => item.participantId === p.id && item.subject === subj);
      if (s && s.submittedAt === null && now >= s.endsAt) {
        finalizeLocalSession(s);
        changed = true;
      }

      if (!s) {
        return {
          subject: subj,
          title: subj === 'matematika' ? 'Matematika' : 'Bahasa Indonesia',
          status: 'not_started' as const,
          startedAt: null,
          endsAt: null,
          submittedAt: null,
          score: null,
          correctCount: null,
          wrongCount: null,
          blankCount: null,
          answeredCount: 0,
          totalQuestions: questions.length,
          items: [],
        };
      }

      const items = questions.map((q) => {
        const userAnswer = s.answers[q.id] ?? null;
        const blank = isBlankAnswer(q.question_type, userAnswer);
        const correct = !blank && isCorrectAnswer(q.question_type, userAnswer, q.answer);
        return {
          id: q.id,
          number: q.number,
          questionType: q.question_type,
          prompt: q.prompt,
          options: q.options,
          userAnswer,
          correctAnswer: q.answer,
          isCorrect: correct,
          isBlank: blank,
          explanation: q.explanation,
        };
      });

      return {
        subject: subj,
        title: subj === 'matematika' ? 'Matematika' : 'Bahasa Indonesia',
        status: s.submittedAt !== null ? ('submitted' as const) : ('in_progress' as const),
        startedAt: s.startedAt,
        endsAt: s.endsAt,
        submittedAt: s.submittedAt,
        score: s.score,
        correctCount: s.correctCount,
        wrongCount: s.wrongCount,
        blankCount: s.blankCount,
        answeredCount: Object.keys(s.answers).length,
        totalQuestions: questions.length,
        items,
      };
    };

    const result: AdminParticipantDetailResponse = {
      participant: {
        id: p.id,
        participantNo: p.participantNo,
        fullName: p.fullName,
        schoolName: p.schoolName,
      },
      matematika: buildDetail('matematika'),
      bahasaIndonesia: buildDetail('bahasa-indonesia'),
      serverNow: now,
    };

    if (changed) saveLocalStore(store);
    return result;
  },

  async deleteParticipant(adminToken: string, participantId: number): Promise<void> {
    if (!isLocalToken(adminToken)) {
      await apiRequest(`/api/admin/participants/${participantId}`, {
        method: 'DELETE',
        token: adminToken,
      });
      return;
    }

    if (!adminToken) {
      throw new ApiError('Sesi admin diperlukan.', 401);
    }

    const store = await loadLocalStore();
    store.participants = store.participants.filter((p) => p.id !== participantId);
    store.sessions = store.sessions.filter((s) => s.participantId !== participantId);
    saveLocalStore(store);
  },

  async downloadExportCsv(adminToken: string, subject: SubjectId | 'all'): Promise<void> {
    if (!isLocalToken(adminToken)) {
      const response = await fetch(`/api/admin/export?subject=${encodeURIComponent(subject)}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (response.status === 401) {
        throw new ApiError('Sesi admin berakhir atau tidak valid.', 401);
      }
      if (!response.ok) throw new Error('Gagal mengunduh berkas CSV.');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        subject === 'all' ? 'rekap-gabungan-tryout.csv' : `rekap-tryout-${subject}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      return;
    }

    if (!adminToken) {
      throw new ApiError('Sesi admin diperlukan.', 401);
    }

    const store = await loadLocalStore();
    const now = Date.now();
    let changed = false;
    for (const s of store.sessions) {
      if (s.submittedAt === null && now >= s.endsAt) {
        finalizeLocalSession(s);
        changed = true;
      }
    }
    if (changed) saveLocalStore(store);

    if (subject === 'all') {
      const enriched = store.participants.map((p) => {
        const mat = store.sessions.find(
          (item) => item.participantId === p.id && item.subject === 'matematika'
        );
        const bin = store.sessions.find(
          (item) => item.participantId === p.id && item.subject === 'bahasa-indonesia'
        );
        const matScore = mat && mat.submittedAt !== null ? mat.score : null;
        const binScore = bin && bin.submittedAt !== null ? bin.score : null;
        const scores = [matScore, binScore].filter((x): x is number => x !== null);
        const avg =
          scores.length > 0
            ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10
            : null;
        return { p, mat, bin, matScore, binScore, avg };
      });

      enriched.sort((a, b) => {
        if (a.avg === null && b.avg === null) return a.p.id - b.p.id;
        if (a.avg === null) return 1;
        if (b.avg === null) return -1;
        return b.avg - a.avg || a.p.id - b.p.id;
      });

      const header = [
        'Peringkat',
        'ID Peserta',
        'Nama Peserta',
        'Asal Sekolah',
        'Status Matematika',
        'Nilai Matematika',
        'Benar Matematika',
        'Status B. Indonesia',
        'Nilai B. Indonesia',
        'Benar B. Indonesia',
        'Rata-Rata Nilai',
      ];
      const lines = [header.map(sanitizeCsvCell).join(',')];

      const fmtStatus = (s?: LocalSession) =>
        s?.submittedAt !== null && s?.submittedAt !== undefined
          ? 'Selesai'
          : s?.startedAt !== null && s?.startedAt !== undefined
            ? 'Sedang Mengerjakan'
            : 'Belum Mulai';

      enriched.forEach((row, idx) => {
        lines.push(
          [
            row.avg !== null ? idx + 1 : '-',
            row.p.participantNo,
            row.p.fullName,
            row.p.schoolName,
            fmtStatus(row.mat),
            row.matScore ?? '-',
            row.mat?.correctCount ?? '-',
            fmtStatus(row.bin),
            row.binScore ?? '-',
            row.bin?.correctCount ?? '-',
            row.avg ?? '-',
          ]
            .map(sanitizeCsvCell)
            .join(',')
        );
      });

      const csv = '\uFEFF' + lines.join('\r\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'rekap-gabungan-tryout.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      return;
    }

    const header = [
      'ID Peserta',
      'Nama Lengkap',
      'Asal Sekolah',
      'Mata Pelajaran',
      'Status',
      'Terjawab',
      'Benar',
      'Salah',
      'Kosong',
      'Nilai',
      'Waktu Mulai',
      'Waktu Selesai',
    ];
    const lines = [header.map(sanitizeCsvCell).join(',')];

    for (const p of store.participants) {
      const s = store.sessions.find((item) => item.participantId === p.id && item.subject === subject);
      const status = s?.submittedAt
        ? 'Selesai'
        : s?.startedAt
          ? 'Sedang Mengerjakan'
          : 'Belum Mulai';
      const fmt = (ts: number | null | undefined) =>
        ts ? new Date(ts).toLocaleString('id-ID') : '-';

      lines.push(
        [
          p.participantNo,
          p.fullName,
          p.schoolName,
          subject === 'matematika' ? 'Matematika' : 'Bahasa Indonesia',
          status,
          s ? Object.keys(s.answers).length : 0,
          s?.correctCount ?? '-',
          s?.wrongCount ?? '-',
          s?.blankCount ?? '-',
          s?.score ?? '-',
          fmt(s?.startedAt),
          fmt(s?.submittedAt),
        ]
          .map(sanitizeCsvCell)
          .join(',')
      );
    }

    const csv = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rekap-tryout-${subject}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
};
