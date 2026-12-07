import {
  collection,
  deleteDoc,
  doc,
  getDoc,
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
import { DEFAULT_QUESTIONS } from '../data/defaultQuestions';
import type {
  ActiveExamSession,
  CbtQuestion,
  CbtResult,
  CbtSettings,
} from '../types/cbt';
import { db, handleFirestoreError, OperationType } from './firebase';

export const DEFAULT_EXAM_DURATION_MINUTES = 30;
export const DEFAULT_APP_TITLE = 'Ujian Pintar SD/MI';
export const DEFAULT_GURU_PIN = '1234';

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
      const settingsSnap = await getDoc(settingsRef);
      if (settingsSnap.exists()) {
        return;
      }

      const existingQuestionsSnap = await getDocs(
        query(collection(db, 'questions'), limit(1))
      );

      const batch = writeBatch(db);
      const now = new Date().toISOString();

      if (existingQuestionsSnap.empty) {
        DEFAULT_QUESTIONS.forEach((q, idx) => {
          const qRef = doc(db, 'questions', q.id);
          batch.set(qRef, {
            id: q.id,
            subject: q.subject.slice(0, 80),
            question: q.question.slice(0, 2000),
            options: [
              q.options[0].slice(0, 500),
              q.options[1].slice(0, 500),
              q.options[2].slice(0, 500),
              q.options[3].slice(0, 500),
            ],
            correctAnswer: q.correctAnswer,
            orderIndex: idx,
            updatedAt: now,
          });
        });
      }

      batch.set(settingsRef, {
        appTitle: DEFAULT_APP_TITLE,
        durationMinutes: DEFAULT_EXAM_DURATION_MINUTES,
        guruPin: DEFAULT_GURU_PIN,
        defaultSeeded: true,
        updatedAt: now,
      });

      await batch.commit();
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
    limit(200)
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
          ...data,
          appTitle: data.appTitle?.trim() || DEFAULT_APP_TITLE,
          guruPin: data.guruPin?.trim() || DEFAULT_GURU_PIN,
        });
      } else {
        onData({
          appTitle: DEFAULT_APP_TITLE,
          durationMinutes: DEFAULT_EXAM_DURATION_MINUTES,
          guruPin: DEFAULT_GURU_PIN,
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
    limit(200)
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
    limit(300)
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

export async function verifyGuruPin(inputPin: string): Promise<boolean> {
  const path = 'settings/exam';
  try {
    const snap = await getDoc(doc(db, 'settings', 'exam'));
    const activePin = snap.exists()
      ? ((snap.data() as CbtSettings).guruPin?.trim() || DEFAULT_GURU_PIN)
      : DEFAULT_GURU_PIN;
    return inputPin.trim() === activePin;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateExamSettings(params: {
  appTitle: string;
  durationMinutes: number;
  guruPin?: string;
}): Promise<void> {
  const sanitizedTitle = (params.appTitle.trim() || DEFAULT_APP_TITLE).slice(0, 100);
  const sanitizedDuration = Math.min(
    300,
    Math.max(1, Math.round(params.durationMinutes))
  );
  const path = 'settings/exam';
  try {
    let pinToSave = params.guruPin?.trim();
    if (!pinToSave) {
      const snap = await getDoc(doc(db, 'settings', 'exam'));
      pinToSave = snap.exists()
        ? ((snap.data() as CbtSettings).guruPin?.trim() || DEFAULT_GURU_PIN)
        : DEFAULT_GURU_PIN;
    }

    await setDoc(doc(db, 'settings', 'exam'), {
      appTitle: sanitizedTitle,
      durationMinutes: sanitizedDuration,
      guruPin: pinToSave.slice(0, 20),
      defaultSeeded: true,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function upsertQuestion(question: CbtQuestion): Promise<void> {
  const path = `questions/${question.id}`;
  try {
    await setDoc(doc(db, 'questions', question.id), {
      id: question.id,
      subject: question.subject.trim().slice(0, 80),
      question: question.question.trim().slice(0, 2000),
      options: [
        question.options[0].trim().slice(0, 500),
        question.options[1].trim().slice(0, 500),
        question.options[2].trim().slice(0, 500),
        question.options[3].trim().slice(0, 500),
      ],
      correctAnswer: question.correctAnswer,
      orderIndex: question.orderIndex ?? Date.now() % 10000,
      updatedAt: new Date().toISOString(),
    });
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
  startOrderIndex = 0
): Promise<void> {
  const path = 'questions';
  try {
    const operations: Array<
      | { type: 'delete'; id: string }
      | { type: 'set'; question: CbtQuestion; orderIndex: number }
    > = [];

    if (replaceExisting) {
      const existingSnap = await getDocs(query(collection(db, path), limit(300)));
      existingSnap.docs.forEach((d) => {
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
          batch.set(ref, {
            id: op.question.id,
            subject: op.question.subject.trim().slice(0, 80),
            question: op.question.question.trim().slice(0, 2000),
            options: [
              op.question.options[0].trim().slice(0, 500),
              op.question.options[1].trim().slice(0, 500),
              op.question.options[2].trim().slice(0, 500),
              op.question.options[3].trim().slice(0, 500),
            ],
            correctAnswer: op.question.correctAnswer,
            orderIndex: Math.min(10000, Math.max(0, op.orderIndex)),
            updatedAt: now,
          });
        }
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function resetQuestionsToDefault(): Promise<void> {
  const path = 'questions';
  try {
    const existingSnap = await getDocs(query(collection(db, path), limit(300)));
    const batch = writeBatch(db);
    existingSnap.docs.forEach((d) => batch.delete(d.ref));

    const now = new Date().toISOString();
    DEFAULT_QUESTIONS.forEach((q, idx) => {
      batch.set(doc(db, 'questions', q.id), {
        id: q.id,
        subject: q.subject,
        question: q.question,
        options: q.options,
        correctAnswer: q.correctAnswer,
        orderIndex: idx,
        updatedAt: now,
      });
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function findCompletedResultByIdentity(
  studentName: string,
  schoolName: string
): Promise<CbtResult | null> {
  const identityKey = makeIdentityKey(studentName, schoolName);
  const path = 'results';
  try {
    const q = query(
      collection(db, path),
      where('identityKey', '==', identityKey),
      limit(1)
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;
    return snap.docs[0].data() as CbtResult;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createActiveSessionDoc(
  session: ActiveExamSession
): Promise<void> {
  const path = `active_sessions/${session.id}`;
  try {
    await setDoc(doc(db, 'active_sessions', session.id), {
      ...session,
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
    const snap = await getDocs(query(collection(db, path), limit(300)));
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
