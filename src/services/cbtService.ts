import { ApiError, apiRequest } from '../api.ts';
import {
  BAHASA_INDONESIA_QUESTIONS,
  INITIAL_PARTICIPANTS,
  MATEMATIKA_QUESTIONS,
  type QuestionSeed,
} from '../data/questionBank.ts';
import type {
  AdminDashboardData,
  AdminQuestionItem,
  ExamResultResponse,
  ExamStateResponse,
  Participant,
  QuestionType,
  SubjectId,
  SubjectSummary,
} from '../types.ts';

const LOCAL_STORE_KEY = 'muhamka_tka_cbt_v1';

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

let serverAvailablePromise: Promise<boolean> | null = null;

async function isServerAvailable(): Promise<boolean> {
  if (!serverAvailablePromise) {
    serverAvailablePromise = (async () => {
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        const ct = res.headers.get('content-type') ?? '';
        if (!res.ok || !ct.includes('application/json')) return false;
        const data = (await res.json()) as { ok?: boolean };
        return data?.ok === true;
      } catch {
        return false;
      }
    })();
  }
  return serverAvailablePromise;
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

  const now = Date.now();
  const participants: LocalParticipant[] = [];
  let idCounter = 1;
  for (const p of INITIAL_PARTICIPANTS) {
    participants.push({
      id: idCounter++,
      participantNo: p.participantNo,
      fullName: p.fullName,
      schoolName: p.schoolName,
      accessCodeHash: await sha256Hex(p.defaultCode),
      active: true,
    });
  }

  const bagasAnswers: Record<string, unknown> = {};
  for (let i = 0; i < 8; i++) {
    const q = MATEMATIKA_QUESTIONS[i];
    if (q) bagasAnswers[q.id] = q.answer;
  }

  const store: LocalStore = {
    nextParticipantId: idCounter,
    nextSessionId: 5,
    participants,
    sessions: [
      {
        id: 1,
        participantId: 1,
        subject: 'matematika',
        startedAt: now - 7200_000,
        endsAt: now - 1800_000,
        submittedAt: now - 2400_000,
        score: 88.0,
        correctCount: 22,
        wrongCount: 3,
        blankCount: 0,
        answers: {},
        flagged: [],
      },
      {
        id: 2,
        participantId: 1,
        subject: 'bahasa-indonesia',
        startedAt: now - 14000_000,
        endsAt: now - 8600_000,
        submittedAt: now - 9500_000,
        score: 92.0,
        correctCount: 23,
        wrongCount: 2,
        blankCount: 0,
        answers: {},
        flagged: [],
      },
      {
        id: 3,
        participantId: 2,
        subject: 'matematika',
        startedAt: now - 1200_000,
        endsAt: now + 4200_000,
        submittedAt: null,
        score: null,
        correctCount: null,
        wrongCount: null,
        blankCount: null,
        answers: bagasAnswers,
        flagged: [],
      },
      {
        id: 4,
        participantId: 3,
        subject: 'matematika',
        startedAt: now - 6000_000,
        endsAt: now - 600_000,
        submittedAt: now - 1200_000,
        score: 76.0,
        correctCount: 19,
        wrongCount: 5,
        blankCount: 1,
        answers: {},
        flagged: [],
      },
    ],
    settings: {
      matematikaReleased: false,
      bahasaIndonesiaReleased: false,
      examDurationSeconds: 5400,
    },
    adminPasswordHash: await sha256Hex('admin123'),
    adminIsDefaultPassword: true,
  };

  saveLocalStore(store);
  return store;
}

function saveLocalStore(store: LocalStore): void {
  window.localStorage.setItem(LOCAL_STORE_KEY, JSON.stringify(store));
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
  async loginParticipant(
    participantNo: string,
    accessCode: string
  ): Promise<{ token: string; participant: Participant }> {
    if (await isServerAvailable()) {
      return apiRequest<{ token: string; participant: Participant }>('/api/login', {
        method: 'POST',
        body: { participantNo, accessCode },
      });
    }

    const store = await loadLocalStore();
    const normNo = participantNo.trim().toUpperCase();
    const trimmedCode = accessCode.trim();
    if (!normNo || !trimmedCode) {
      throw new Error('Nomor peserta dan kode akses wajib diisi.');
    }

    const found = store.participants.find(
      (p) => p.active && p.participantNo.toUpperCase() === normNo
    );
    const hash = await sha256Hex(trimmedCode);
    if (!found || found.accessCodeHash !== hash) {
      throw new Error('Nomor peserta atau kode akses tidak sesuai.');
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
    if (await isServerAvailable()) {
      await apiRequest('/api/logout', { method: 'POST', token });
    }
  },

  async getSubjects(token: string): Promise<{ subjects: SubjectSummary[] }> {
    if (await isServerAvailable()) {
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
    if (await isServerAvailable()) {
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
    if (await isServerAvailable()) {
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
    if (await isServerAvailable()) {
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
    if (await isServerAvailable()) {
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
    if (await isServerAvailable()) {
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
    if (await isServerAvailable()) {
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
    if (await isServerAvailable()) {
      return apiRequest<{ isDefaultPassword: boolean }>('/api/admin/status');
    }
    const store = await loadLocalStore();
    return { isDefaultPassword: store.adminIsDefaultPassword !== false };
  },

  async loginAdmin(password: string): Promise<{ token: string; isDefaultPassword: boolean }> {
    if (await isServerAvailable()) {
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
    if (await isServerAvailable()) {
      await apiRequest('/api/admin/logout', { method: 'POST', token: adminToken });
    }
  },

  async changeAdminPassword(
    adminToken: string,
    currentPassword: string,
    newPassword: string
  ): Promise<void> {
    if (await isServerAvailable()) {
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
    if (await isServerAvailable()) {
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

  async addParticipant(
    adminToken: string,
    payload: {
      participantNo: string;
      fullName: string;
      schoolName: string;
      accessCode: string;
    }
  ): Promise<void> {
    if (await isServerAvailable()) {
      await apiRequest('/api/admin/participants', {
        method: 'POST',
        token: adminToken,
        body: payload,
      });
      return;
    }

    if (!adminToken) {
      throw new ApiError('Sesi admin diperlukan.', 401);
    }

    const store = await loadLocalStore();
    const normNo = payload.participantNo.trim().toUpperCase();
    const fullName = payload.fullName.trim();
    const schoolName = payload.schoolName.trim();
    const accessCode = payload.accessCode.trim();

    if (!normNo || !fullName || accessCode.length < 4) {
      throw new Error('Nomor peserta, nama lengkap, dan kode akses (min 4 karakter) wajib diisi.');
    }

    if (store.participants.some((p) => p.participantNo.toUpperCase() === normNo)) {
      throw new Error('Nomor peserta sudah terdaftar.');
    }

    store.participants.push({
      id: store.nextParticipantId++,
      participantNo: normNo,
      fullName,
      schoolName,
      accessCodeHash: await sha256Hex(accessCode),
      active: true,
    });
    saveLocalStore(store);
  },

  async resetSession(adminToken: string, participantId: number, subject: SubjectId): Promise<void> {
    if (await isServerAvailable()) {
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
    if (await isServerAvailable()) {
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
    if (await isServerAvailable()) {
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
    if (await isServerAvailable()) {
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

  async downloadExportCsv(adminToken: string, subject: SubjectId): Promise<void> {
    if (await isServerAvailable()) {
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
      a.download = `rekap-tryout-${subject}.csv`;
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
    const header = [
      'No Peserta',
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
