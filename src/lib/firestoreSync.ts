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
import {
  OPTION_LETTERS,
  type ActiveExamSession,
  type CbtQuestion,
  type CbtResult,
  type CbtSettings,
} from '../types/cbt';
import { db, handleFirestoreError, OperationType } from './firebase';

export const DEFAULT_EXAM_DURATION_MINUTES = 30;
export const DEFAULT_APP_TITLE = 'Ujian Pintar SD/MI';
export const DEFAULT_GURU_PIN = '1234';
export const CURRENT_MATH_PACK_VERSION = 5;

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
      const settingsSnap = await getDoc(settingsRef);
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
          guruPin: DEFAULT_GURU_PIN,
          defaultSeeded: true,
          mathPackVersion: CURRENT_MATH_PACK_VERSION,
          updatedAt: now,
        });

        await batch.commit();
        return;
      }

      const existingSettings = settingsSnap.data() as CbtSettings;
      if ((existingSettings.mathPackVersion ?? 1) < CURRENT_MATH_PACK_VERSION) {
        const existingSnap = await getDocs(
          query(collection(db, 'questions'), limit(300))
        );
        const batch = writeBatch(db);

        const mathQuestions = DEFAULT_QUESTIONS.filter(
          (q) => q.subject === 'Matematika'
        );

        let nonMathOrder = mathQuestions.length;
        existingSnap.docs.forEach((docSnap) => {
          const data = docSnap.data() as CbtQuestion;
          if (data.subject?.trim().toLowerCase() === 'matematika') {
            batch.delete(docSnap.ref);
          } else {
            batch.update(docSnap.ref, {
              orderIndex: Math.min(10000, nonMathOrder++),
            });
          }
        });

        mathQuestions.forEach((q, idx) => {
          batch.set(
            doc(db, 'questions', q.id),
            serializeQuestionPayload(q, idx, now)
          );
        });

        batch.set(settingsRef, {
          appTitle: existingSettings.appTitle?.trim() || DEFAULT_APP_TITLE,
          durationMinutes:
            existingSettings.durationMinutes || DEFAULT_EXAM_DURATION_MINUTES,
          guruPin: existingSettings.guruPin?.trim() || DEFAULT_GURU_PIN,
          defaultSeeded: true,
          mathPackVersion: CURRENT_MATH_PACK_VERSION,
          updatedAt: now,
        });

        await batch.commit();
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
    const snap = await getDoc(doc(db, 'settings', 'exam'));
    const existingData = snap.exists() ? (snap.data() as CbtSettings) : null;
    const pinToSave =
      params.guruPin?.trim() ||
      existingData?.guruPin?.trim() ||
      DEFAULT_GURU_PIN;

    await setDoc(doc(db, 'settings', 'exam'), {
      appTitle: sanitizedTitle,
      durationMinutes: sanitizedDuration,
      guruPin: pinToSave.slice(0, 20),
      defaultSeeded: true,
      mathPackVersion:
        existingData?.mathPackVersion ?? CURRENT_MATH_PACK_VERSION,
      updatedAt: new Date().toISOString(),
    });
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
          batch.set(ref, serializeQuestionPayload(op.question, op.orderIndex, now));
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
      batch.set(
        doc(db, 'questions', q.id),
        serializeQuestionPayload(q, idx, now)
      );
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
