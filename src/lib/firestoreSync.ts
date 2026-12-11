import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import defaultHeroImageAsset from '../assets/images/cbt_sd_hero_illustration_1796615167725.jpg';
import {
  DEFAULT_QUESTIONS,
  getDefaultQuestionsByLevel,
} from '../data/defaultQuestions';
import {
  ALL_SUBJECTS_VALUE,
  OPTION_LETTERS,
  normalizeEducationLevel,
  type ActiveExamSession,
  type CbtQuestion,
  type CbtResult,
  type CbtSettings,
  type EducationLevel,
} from '../types/cbt';
import { db, handleFirestoreError, OperationType } from './firebase';

export const DEFAULT_EXAM_DURATION_MINUTES = 30;
export const DEFAULT_APP_TITLE = 'Ujian Pintar';
export const DEFAULT_GURU_PIN = '1234';
export const CURRENT_MATH_PACK_VERSION = 5;
export const DEFAULT_HERO_IMAGE_URL = defaultHeroImageAsset;

export function isValidHeroImageUrl(url?: string | null): boolean {
  const trimmed = url?.trim() || '';
  if (!trimmed || trimmed.length > 450000) return false;
  return (
    (trimmed.length <= 2048 && /^https:\/\/.+/i.test(trimmed)) ||
    (trimmed.length <= 512 && /^\/[a-zA-Z0-9_./-]+$/.test(trimmed)) ||
    /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)
  );
}

export function sanitizeHeroImageUrl(url?: string | null): string {
  const trimmed = url?.trim() || '';
  return isValidHeroImageUrl(trimmed) ? trimmed : DEFAULT_HERO_IMAGE_URL;
}

export function createSafeClientId(prefix: string): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    const compact = globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    return `${prefix}-${Date.now()}-${compact}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now()}-${rand}`;
}

const PIN_HASH_PREFIX = 'pbkdf2_v1';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function derivePinDigestHex(
  pin: string,
  salt: Uint8Array
): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API tidak tersedia.');
  }
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    encoder.encode(pin.trim()),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const saltCopy = new Uint8Array(salt.byteLength);
  saltCopy.set(salt);
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltCopy,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

async function hashGuruPin(pin: string): Promise<string> {
  const salt = new Uint8Array(16);
  globalThis.crypto.getRandomValues(salt);
  const digest = await derivePinDigestHex(pin, salt);
  return `${PIN_HASH_PREFIX}:${bytesToHex(salt)}:${digest}`;
}

async function verifyPinAgainstHash(
  pin: string,
  storedHash: string
): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== PIN_HASH_PREFIX) return false;
  const salt = hexToBytes(parts[1]);
  if (!salt || parts[2].length !== 64) return false;
  const digest = await derivePinDigestHex(pin, salt);
  if (digest.length !== parts[2].length) return false;
  let diff = 0;
  for (let i = 0; i < digest.length; i++) {
    diff |= digest.charCodeAt(i) ^ parts[2].charCodeAt(i);
  }
  return diff === 0;
}

function serializeQuestionPayload(
  q: CbtQuestion,
  orderIndex: number,
  now: string
) {
  const isTf =
    q.questionType === 'true_false_table' &&
    Array.isArray(q.statements) &&
    q.statements.length > 0;
  const isMulti =
    !isTf &&
    q.questionType === 'multiple_response' &&
    Array.isArray(q.correctAnswers) &&
    q.correctAnswers.length > 0;

  const sortedMultiKeys = isMulti
    ? OPTION_LETTERS.filter((letter) => q.correctAnswers?.includes(letter))
    : [];

  const trimmedQuestionHtml = q.questionHtml?.trim().slice(0, 100000);
  const cleanOptions = [
    (q.options?.[0] || '-').trim().slice(0, 500) || '-',
    (q.options?.[1] || '-').trim().slice(0, 500) || '-',
    (q.options?.[2] || '-').trim().slice(0, 500) || '-',
    (q.options?.[3] || '-').trim().slice(0, 500) || '-',
  ];

  const payload: Record<string, unknown> = {
    id: q.id,
    level: normalizeEducationLevel(q.level),
    subject: q.subject.trim().slice(0, 80),
    question: (q.question.trim() || '-').slice(0, 2000),
    questionType: isTf
      ? ('true_false_table' as const)
      : isMulti
        ? ('multiple_response' as const)
        : ('multiple_choice' as const),
    options: cleanOptions,
    correctAnswer:
      isMulti && sortedMultiKeys.length > 0
        ? sortedMultiKeys[0]
        : q.correctAnswer || 'A',
    orderIndex: Math.min(10000, Math.max(0, orderIndex)),
    updatedAt: now,
  };

  if (trimmedQuestionHtml) {
    payload.questionHtml = trimmedQuestionHtml;
  }

  if (
    !isTf &&
    Array.isArray(q.optionsHtml) &&
    q.optionsHtml.length === 4
  ) {
    const cleanOptsHtml = [
      (q.optionsHtml[0]?.trim() || cleanOptions[0]).slice(0, 20000) || '-',
      (q.optionsHtml[1]?.trim() || cleanOptions[1]).slice(0, 20000) || '-',
      (q.optionsHtml[2]?.trim() || cleanOptions[2]).slice(0, 20000) || '-',
      (q.optionsHtml[3]?.trim() || cleanOptions[3]).slice(0, 20000) || '-',
    ];
    payload.optionsHtml = cleanOptsHtml;
  }

  if (isTf && q.statements) {
    payload.statements = q.statements.slice(0, 6).map((s, idx) => {
      const item: Record<string, string> = {
        label: (s.label || String.fromCharCode(97 + idx)).trim().slice(0, 16),
        text: (s.text.trim() || '-').slice(0, 500),
        correctAnswer: s.correctAnswer === 'Salah' ? 'Salah' : 'Benar',
      };
      const stmtHtml = s.textHtml?.trim().slice(0, 5000);
      if (stmtHtml) {
        item.textHtml = stmtHtml;
      }
      return item;
    });
  }

  if (isMulti && sortedMultiKeys.length > 0) {
    payload.correctAnswers = sortedMultiKeys;
  }

  return payload;
}

export function makeIdentityKey(studentName: string, schoolName: string): string {
  const normName = studentName.trim().replace(/\s+/g, ' ').toLowerCase();
  const normSchool = schoolName.trim().replace(/\s+/g, ' ').toLowerCase();
  return `${normName}__${normSchool}`.slice(0, 280);
}

let initPromise: Promise<void> | null = null;

export async function ensureDefaultExamData(): Promise<void> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const settingsRef = doc(db, 'settings', 'exam');
    try {
      let settingsSnap = await getDoc(settingsRef);
      if (!settingsSnap.exists()) {
        try {
          settingsSnap = await getDocFromServer(settingsRef);
        } catch {
          // Proceed with cache state if server check fails
        }
      }
      const now = new Date().toISOString();

      if (!settingsSnap.exists()) {
        const existingQuestionsSnap = await getDocs(
          query(collection(db, 'questions'), limit(1))
        );

        const batch = writeBatch(db);

        if (existingQuestionsSnap.empty) {
          DEFAULT_QUESTIONS.forEach((q, idx) => {
            batch.set(
              doc(db, 'questions', q.id),
              serializeQuestionPayload(q, idx, now)
            );
          });
        }

        batch.set(settingsRef, {
          appTitle: DEFAULT_APP_TITLE,
          durationMinutes: DEFAULT_EXAM_DURATION_MINUTES,
          defaultSeeded: true,
          mathPackVersion: CURRENT_MATH_PACK_VERSION,
          updatedAt: now,
        });

        const guruPinHash = await hashGuruPin(DEFAULT_GURU_PIN);
        batch.set(doc(db, 'settings', 'guru_auth'), {
          guruPinHash,
          updatedAt: now,
        });

        await batch.commit();
        return;
      }
    } catch (error) {
      initPromise = null;
      handleFirestoreError(error, OperationType.WRITE, 'settings/exam');
    }
  })();

  return initPromise;
}

export function subscribeQuestions(
  onData: (questions: CbtQuestion[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = 'questions';
  const q = query(
    collection(db, path),
    orderBy('orderIndex', 'asc'),
    limit(500)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as CbtQuestion);
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeExamSettings(
  onData: (settings: CbtSettings) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = 'settings/exam';
  return onSnapshot(
    doc(db, 'settings', 'exam'),
    (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data() as CbtSettings;
        onData({
          appTitle: data.appTitle?.trim() || DEFAULT_APP_TITLE,
          durationMinutes: data.durationMinutes,
          heroImageUrl: data.heroImageUrl
            ? sanitizeHeroImageUrl(data.heroImageUrl)
            : undefined,
          defaultSeeded: Boolean(data.defaultSeeded),
          mathPackVersion: data.mathPackVersion,
          updatedAt: data.updatedAt || new Date().toISOString(),
        });
      } else {
        onData({
          appTitle: DEFAULT_APP_TITLE,
          durationMinutes: DEFAULT_EXAM_DURATION_MINUTES,
          defaultSeeded: false,
          updatedAt: new Date().toISOString(),
        });
      }
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeActiveSessions(
  onData: (sessions: ActiveExamSession[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = 'active_sessions';
  const q = query(
    collection(db, path),
    orderBy('startedAt', 'desc'),
    limit(500)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as ActiveExamSession);
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeResults(
  onData: (results: CbtResult[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = 'results';
  const q = query(
    collection(db, path),
    orderBy('submittedAt', 'desc'),
    limit(1000)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as CbtResult);
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

interface LegacyExamSettingsDoc extends CbtSettings {
  guruPin?: string;
}

interface GuruAuthDoc {
  guruPinHash?: string;
  updatedAt?: string;
}

async function scrubLegacyPinFromExamSettings(
  existingExam: LegacyExamSettingsDoc | null
): Promise<void> {
  if (!existingExam || !('guruPin' in existingExam)) return;
  const nextDoc: Record<string, unknown> = {
    appTitle: existingExam.appTitle?.trim() || DEFAULT_APP_TITLE,
    durationMinutes: existingExam.durationMinutes || DEFAULT_EXAM_DURATION_MINUTES,
    defaultSeeded: Boolean(existingExam.defaultSeeded),
    mathPackVersion:
      existingExam.mathPackVersion ?? CURRENT_MATH_PACK_VERSION,
    updatedAt: new Date().toISOString(),
  };
  if (existingExam.heroImageUrl && isValidHeroImageUrl(existingExam.heroImageUrl)) {
    nextDoc.heroImageUrl = existingExam.heroImageUrl.trim();
  }
  await setDoc(doc(db, 'settings', 'exam'), nextDoc);
}

export async function verifyGuruPin(inputPin: string): Promise<boolean> {
  const path = 'settings/guru_auth';
  const trimmedInput = inputPin.trim();
  if (!trimmedInput) return false;

  try {
    const authSnap = await getDoc(doc(db, 'settings', 'guru_auth'));
    if (authSnap.exists()) {
      const authData = authSnap.data() as GuruAuthDoc;
      if (authData.guruPinHash) {
        return await verifyPinAgainstHash(trimmedInput, authData.guruPinHash);
      }
    }

    // Legacy fallback: check settings/exam once and migrate transparently to hashed storage
    const examSnap = await getDoc(doc(db, 'settings', 'exam'));
    const examData = examSnap.exists()
      ? (examSnap.data() as LegacyExamSettingsDoc)
      : null;
    const legacyPin = examData?.guruPin?.trim() || DEFAULT_GURU_PIN;
    if (trimmedInput !== legacyPin) {
      return false;
    }

    const migratedHash = await hashGuruPin(legacyPin);
    await setDoc(doc(db, 'settings', 'guru_auth'), {
      guruPinHash: migratedHash,
      updatedAt: new Date().toISOString(),
    });
    await scrubLegacyPinFromExamSettings(examData);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateGuruPin(newPin: string): Promise<void> {
  const trimmedNew = newPin.trim().slice(0, 20);
  if (trimmedNew.length < 4) {
    throw new Error('PIN minimal 4 karakter.');
  }
  const path = 'settings/guru_auth';
  try {
    const guruPinHash = await hashGuruPin(trimmedNew);
    await setDoc(doc(db, 'settings', 'guru_auth'), {
      guruPinHash,
      updatedAt: new Date().toISOString(),
    });

    const examSnap = await getDoc(doc(db, 'settings', 'exam'));
    if (examSnap.exists()) {
      await scrubLegacyPinFromExamSettings(
        examSnap.data() as LegacyExamSettingsDoc
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateExamSettings(params: {
  appTitle: string;
  durationMinutes: number;
}): Promise<void> {
  const sanitizedTitle = (params.appTitle.trim() || DEFAULT_APP_TITLE).slice(
    0,
    100
  );
  const sanitizedDuration = Math.min(
    300,
    Math.max(1, Math.round(params.durationMinutes))
  );
  const path = 'settings/exam';
  const settingsRef = doc(db, 'settings', 'exam');
  try {
    const snap = await getDoc(settingsRef);
    const existingData = snap.exists()
      ? (snap.data() as LegacyExamSettingsDoc)
      : null;
    const now = new Date().toISOString();

    if (snap.exists() && existingData && !('guruPin' in existingData)) {
      await updateDoc(settingsRef, {
        appTitle: sanitizedTitle,
        durationMinutes: sanitizedDuration,
        defaultSeeded: true,
        mathPackVersion:
          existingData.mathPackVersion ?? CURRENT_MATH_PACK_VERSION,
        updatedAt: now,
      });
      return;
    }

    const nextDoc: Record<string, unknown> = {
      appTitle: sanitizedTitle,
      durationMinutes: sanitizedDuration,
      defaultSeeded: true,
      mathPackVersion:
        existingData?.mathPackVersion ?? CURRENT_MATH_PACK_VERSION,
      updatedAt: now,
    };
    if (
      existingData?.heroImageUrl &&
      isValidHeroImageUrl(existingData.heroImageUrl)
    ) {
      nextDoc.heroImageUrl = existingData.heroImageUrl.trim();
    }

    await setDoc(settingsRef, nextDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateHeroImage(heroImageUrl: string | null): Promise<void> {
  const path = 'settings/exam';
  const trimmed = heroImageUrl?.trim() || '';
  const shouldUseDefault = !trimmed || trimmed === DEFAULT_HERO_IMAGE_URL;

  if (!shouldUseDefault && !isValidHeroImageUrl(trimmed)) {
    throw new Error(
      'Format gambar tidak valid atau ukurannya terlalu besar (gunakan HTTPS atau file PNG/JPG/WebP).'
    );
  }

  const settingsRef = doc(db, 'settings', 'exam');
  try {
    const snap = await getDoc(settingsRef);
    const existingData = snap.exists()
      ? (snap.data() as LegacyExamSettingsDoc)
      : null;
    const now = new Date().toISOString();

    if (snap.exists() && existingData && !('guruPin' in existingData)) {
      await updateDoc(settingsRef, {
        heroImageUrl: shouldUseDefault ? deleteField() : trimmed,
        updatedAt: now,
      });
    } else {
      const nextDoc: Record<string, unknown> = {
        appTitle: existingData?.appTitle?.trim() || DEFAULT_APP_TITLE,
        durationMinutes:
          existingData?.durationMinutes || DEFAULT_EXAM_DURATION_MINUTES,
        defaultSeeded: true,
        mathPackVersion:
          existingData?.mathPackVersion ?? CURRENT_MATH_PACK_VERSION,
        updatedAt: now,
      };

      if (!shouldUseDefault) {
        nextDoc.heroImageUrl = trimmed;
      }

      await setDoc(settingsRef, nextDoc);
    }

    if (!shouldUseDefault) {
      const verifySnap = await getDocFromServer(settingsRef);
      const savedHero = verifySnap.exists()
        ? (verifySnap.data() as CbtSettings).heroImageUrl
        : undefined;
      if (!savedHero || savedHero.trim() !== trimmed) {
        throw new Error(
          'Gambar belum tersimpan di server. Silakan coba lagi atau gunakan ukuran gambar lebih kecil.'
        );
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function upsertQuestion(question: CbtQuestion): Promise<void> {
  const path = `questions/${question.id}`;
  try {
    await setDoc(
      doc(db, 'questions', question.id),
      serializeQuestionPayload(
        question,
        question.orderIndex ?? Date.now() % 10000,
        new Date().toISOString()
      )
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteQuestionDoc(questionId: string): Promise<void> {
  const path = `questions/${questionId}`;
  try {
    await deleteDoc(doc(db, 'questions', questionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function importQuestionsBatch(
  questionsToImport: CbtQuestion[],
  replaceExisting: boolean,
  startOrderIndex = 0,
  replaceScopeLevel?: EducationLevel
): Promise<void> {
  const path = 'questions';
  try {
    const operations: Array<
      | { type: 'delete'; id: string }
      | { type: 'set'; question: CbtQuestion; orderIndex: number }
    > = [];

    if (replaceExisting) {
      const existingSnap = await getDocs(query(collection(db, path), limit(500)));
      existingSnap.docs.forEach((d) => {
        if (replaceScopeLevel) {
          const docLevel = normalizeEducationLevel(
            (d.data() as CbtQuestion).level
          );
          if (docLevel !== replaceScopeLevel) return;
        }
        operations.push({ type: 'delete', id: d.id });
      });
    }

    const baseIndex = replaceExisting ? 0 : startOrderIndex;
    questionsToImport.forEach((q, idx) => {
      operations.push({
        type: 'set',
        question: q,
        orderIndex: baseIndex + idx,
      });
    });

    const CHUNK_SIZE = 400;
    const now = new Date().toISOString();
    for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
      const chunk = operations.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, 'questions', op.type === 'delete' ? op.id : op.question.id);
        if (op.type === 'delete') {
          batch.delete(ref);
        } else {
          batch.set(ref, serializeQuestionPayload(op.question, op.orderIndex, now));
        }
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function seedStarterQuestionsForLevel(
  level: EducationLevel,
  startOrderIndex: number
): Promise<number> {
  const starter = getDefaultQuestionsByLevel(level);
  await importQuestionsBatch(starter, false, startOrderIndex);
  return starter.length;
}

export async function resetQuestionsToDefault(
  level?: EducationLevel
): Promise<void> {
  const path = 'questions';
  try {
    const existingSnap = await getDocs(query(collection(db, path), limit(500)));
    const ops: Array<
      | { type: 'delete'; id: string }
      | { type: 'set'; question: CbtQuestion; orderIndex: number }
    > = [];

    existingSnap.docs.forEach((d) => {
      if (level) {
        const docLevel = normalizeEducationLevel(
          (d.data() as CbtQuestion).level
        );
        if (docLevel !== level) return;
      }
      ops.push({ type: 'delete', id: d.id });
    });

    const defaults = level ? getDefaultQuestionsByLevel(level) : DEFAULT_QUESTIONS;
    defaults.forEach((q, idx) => {
      ops.push({ type: 'set', question: q, orderIndex: idx });
    });

    const CHUNK_SIZE = 400;
    const now = new Date().toISOString();
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const chunk = ops.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(
          db,
          'questions',
          op.type === 'delete' ? op.id : op.question.id
        );
        if (op.type === 'delete') {
          batch.delete(ref);
        } else {
          batch.set(ref, serializeQuestionPayload(op.question, op.orderIndex, now));
        }
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function normalizeSubjectKey(subject?: string | null): string {
  const trimmed = (subject || '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (!trimmed || trimmed === ALL_SUBJECTS_VALUE.toLowerCase()) {
    return 'semua mata pelajaran';
  }
  return trimmed;
}

export async function findCompletedResultsByIdentity(
  studentName: string,
  schoolName: string
): Promise<CbtResult[]> {
  const identityKey = makeIdentityKey(studentName, schoolName);
  const path = 'results';
  try {
    const q = query(
      collection(db, path),
      where('identityKey', '==', identityKey),
      limit(50)
    );
    const snap = await getDocs(q);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as CbtResult);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function findCompletedResultByIdentity(
  studentName: string,
  schoolName: string,
  subject?: string,
  level?: EducationLevel
): Promise<CbtResult | null> {
  const list = await findCompletedResultsByIdentity(studentName, schoolName);
  if (list.length === 0) return null;

  if (!subject) {
    return list[0];
  }

  const targetSubjectKey = normalizeSubjectKey(
    subject === ALL_SUBJECTS_VALUE ? 'Semua Mata Pelajaran' : subject
  );
  const targetLevel = level ? normalizeEducationLevel(level) : null;

  return (
    list.find((item) => {
      const sameSubject =
        normalizeSubjectKey(item.subject) === targetSubjectKey;
      const sameLevel =
        !targetLevel || normalizeEducationLevel(item.level) === targetLevel;
      return sameSubject && sameLevel;
    }) ?? null
  );
}

export async function createActiveSessionDoc(
  session: ActiveExamSession
): Promise<void> {
  const path = `active_sessions/${session.id}`;
  try {
    await setDoc(doc(db, 'active_sessions', session.id), {
      ...session,
      level: normalizeEducationLevel(session.level),
      studentName: session.studentName.trim().slice(0, 120),
      schoolName: session.schoolName.trim().slice(0, 160),
      identityKey: session.identityKey.slice(0, 280),
      selectedSubject: session.selectedSubject.slice(0, 80),
      lastUpdatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateActiveSessionProgress(
  sessionId: string,
  answeredCount: number,
  doubtfulCount: number
): Promise<void> {
  const path = `active_sessions/${sessionId}`;
  try {
    await updateDoc(doc(db, 'active_sessions', sessionId), {
      answeredCount,
      doubtfulCount,
      lastUpdatedAt: new Date().toISOString(),
    });
  } catch {
    // Session doc might have been cleared by teacher or completed concurrently; ignore silently.
  }
}

export async function deleteActiveSessionDoc(sessionId: string): Promise<void> {
  const path = `active_sessions/${sessionId}`;
  try {
    await deleteDoc(doc(db, 'active_sessions', sessionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function submitResultAndClearSession(
  result: CbtResult,
  sessionId: string
): Promise<void> {
  const path = `results/${result.id}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'results', result.id), {
      ...result,
      level: normalizeEducationLevel(result.level),
      studentName: result.studentName.trim().slice(0, 120),
      schoolName: result.schoolName.trim().slice(0, 160),
      identityKey: result.identityKey.slice(0, 280),
      subject: result.subject.slice(0, 80),
    });
    batch.delete(doc(db, 'active_sessions', sessionId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteResultDoc(resultId: string): Promise<void> {
  const path = `results/${resultId}`;
  try {
    await deleteDoc(doc(db, 'results', resultId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearAllResultsDocs(): Promise<void> {
  const path = 'results';
  try {
    const snap = await getDocs(query(collection(db, path), limit(1000)));
    if (snap.empty) return;
    const CHUNK_SIZE = 400;
    for (let i = 0; i < snap.docs.length; i += CHUNK_SIZE) {
      const chunk = snap.docs.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      chunk.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
