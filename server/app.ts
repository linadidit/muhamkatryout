import crypto from 'node:crypto';
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import {
  getStore,
  hashPasswordScrypt,
  hashSha256,
  verifyPasswordScrypt,
  type CbtStore,
  type ExamSessionRow,
  type ParticipantRow,
  type QuestionRow,
  type SubjectId,
} from './store.ts';

interface AuthenticatedRequest extends Request {
  participant?: ParticipantRow;
  tokenHash?: string;
}

const VALID_SUBJECTS: SubjectId[] = ['matematika', 'bahasa-indonesia'];

function isValidSubject(val: unknown): val is SubjectId {
  return typeof val === 'string' && (val === 'matematika' || val === 'bahasa-indonesia');
}

function extractBearerToken(req: Request): string {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    return '';
  }
  return auth.slice(7).trim();
}

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function isBlankAnswer(questionType: QuestionRow['question_type'], ans: unknown): boolean {
  if (ans === null || ans === undefined) {
    return true;
  }
  if (questionType === 'PG') {
    return typeof ans !== 'string' || ans.trim() === '';
  }
  if (questionType === 'PGK-MCMA') {
    return !Array.isArray(ans) || ans.length === 0;
  }
  if (questionType === 'PGK-KATEGORI') {
    if (typeof ans !== 'object' || Array.isArray(ans)) {
      return true;
    }
    const vals = Object.values(ans as Record<string, unknown>);
    return vals.length === 0 || vals.every((v) => v !== 'B' && v !== 'S');
  }
  return true;
}

function isCorrectAnswer(
  questionType: QuestionRow['question_type'],
  userAns: unknown,
  expectedAns: unknown
): boolean {
  if (questionType === 'PG') {
    return typeof userAns === 'string' && typeof expectedAns === 'string' && userAns === expectedAns;
  }
  if (questionType === 'PGK-MCMA') {
    if (!Array.isArray(userAns) || !Array.isArray(expectedAns)) {
      return false;
    }
    const u = [...new Set(userAns.filter((x): x is string => typeof x === 'string'))].sort();
    const e = [...new Set(expectedAns.filter((x): x is string => typeof x === 'string'))].sort();
    if (u.length !== e.length) {
      return false;
    }
    return u.every((val, idx) => val === e[idx]);
  }
  if (questionType === 'PGK-KATEGORI') {
    if (!userAns || typeof userAns !== 'object' || Array.isArray(userAns)) {
      return false;
    }
    if (!expectedAns || typeof expectedAns !== 'object' || Array.isArray(expectedAns)) {
      return false;
    }
    const uObj = userAns as Record<string, unknown>;
    const eObj = expectedAns as Record<string, unknown>;
    const keys = Object.keys(eObj);
    if (keys.length === 0) {
      return false;
    }
    return keys.every((k) => uObj[k] === eObj[k]);
  }
  return false;
}

async function gradeAndFinalizeSession(
  store: CbtStore,
  session: ExamSessionRow
): Promise<ExamSessionRow> {
  if (session.submitted_at !== null) {
    return session;
  }

  const questions = await store.listActiveQuestions(session.subject);
  const savedAnswers = await store.getSessionAnswers(session.id);

  const answerMap = new Map<string, unknown>();
  for (const row of savedAnswers) {
    try {
      answerMap.set(row.question_id, JSON.parse(row.answer_json));
    } catch {
      answerMap.set(row.question_id, null);
    }
  }

  let correctCount = 0;
  let wrongCount = 0;
  let blankCount = 0;

  for (const q of questions) {
    const userAns = answerMap.get(q.id);
    let expectedAns: unknown = null;
    try {
      expectedAns = JSON.parse(q.answer_json);
    } catch {
      expectedAns = null;
    }

    if (isBlankAnswer(q.question_type, userAns)) {
      blankCount += 1;
    } else if (isCorrectAnswer(q.question_type, userAns, expectedAns)) {
      correctCount += 1;
    } else {
      wrongCount += 1;
    }
  }

  const total = questions.length > 0 ? questions.length : 1;
  const score = Math.round((correctCount / total) * 1000) / 10;
  const submittedAt = Math.min(Date.now(), session.ends_at);

  await store.finalizeExamSession(
    session.id,
    submittedAt,
    score,
    correctCount,
    wrongCount,
    blankCount
  );

  return {
    ...session,
    submitted_at: submittedAt,
    score,
    correct_count: correctCount,
    wrong_count: wrongCount,
    blank_count: blankCount,
  };
}

function sanitizeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export interface AdminSyncEvent {
  type:
    | 'participant:login'
    | 'exam:start'
    | 'exam:answer'
    | 'exam:submit'
    | 'admin:update';
  participantId?: number;
  subject?: SubjectId;
  ts: number;
}

export async function createApiApp(): Promise<Express> {
  await getStore();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    next();
  });

  const adminStreams = new Set<Response>();

  const broadcastAdminSync = (
    type: AdminSyncEvent['type'],
    extra?: { participantId?: number; subject?: SubjectId }
  ) => {
    if (adminStreams.size === 0) return;
    const payload: AdminSyncEvent = {
      type,
      participantId: extra?.participantId,
      subject: extra?.subject,
      ts: Date.now(),
    };
    const msg = `event: sync\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const streamRes of Array.from(adminStreams)) {
      try {
        if (!streamRes.writableEnded) {
          streamRes.write(msg);
        } else {
          adminStreams.delete(streamRes);
        }
      } catch {
        adminStreams.delete(streamRes);
      }
    }
  };

  const requireParticipant = asyncHandler(
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      const token = extractBearerToken(req);
      if (!token) {
        res.status(401).json({ error: 'Sesi login diperlukan.' });
        return;
      }
      const store = await getStore();
      const tokenHash = hashSha256(token);
      const row = await store.getParticipantByTokenHash(tokenHash, Date.now());
      if (!row) {
        res.status(401).json({ error: 'Sesi login telah berakhir atau tidak valid.' });
        return;
      }
      req.participant = row;
      req.tokenHash = tokenHash;
      next();
    }
  );

  const requireAdmin = asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Sesi admin diperlukan. Silakan masuk terlebih dahulu.' });
      return;
    }
    const store = await getStore();
    const valid = await store.hasValidAdminSession(hashSha256(token), Date.now());
    if (!valid) {
      res.status(401).json({ error: 'Sesi admin berakhir atau tidak valid.' });
      return;
    }
    next();
  });

  app.get(
    '/api/health',
    asyncHandler(async (_req, res) => {
      const store = await getStore();
      res.json({
        ok: true,
        serverTime: Date.now(),
        storage: store.storage,
        persistent: store.persistent,
      });
    })
  );

  app.post(
    '/api/login',
    asyncHandler(async (req, res) => {
      const normalizeText = (val: unknown) =>
        typeof val === 'string' ? val.replace(/\s+/g, ' ').trim() : '';

      const fullName = normalizeText(req.body?.fullName);
      const schoolName = normalizeText(req.body?.schoolName);

      if (fullName.length < 2 || schoolName.length < 2) {
        res
          .status(400)
          .json({ error: 'Nama peserta dan nama sekolah wajib diisi (minimal 2 karakter).' });
        return;
      }

      if (fullName.length > 120 || schoolName.length > 120) {
        res.status(400).json({ error: 'Nama peserta atau nama sekolah maksimal 120 karakter.' });
        return;
      }

      const store = await getStore();
      const participant = await store.findOrCreateParticipant(fullName, schoolName);

      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = hashSha256(rawToken);
      const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
      await store.createAuthToken(tokenHash, participant.id, expiresAt);
      broadcastAdminSync('participant:login', { participantId: participant.id });

      res.json({
        token: rawToken,
        participant: {
          id: participant.id,
          participantNo: participant.participant_no,
          fullName: participant.full_name,
          schoolName: participant.school_name,
        },
      });
    })
  );

  app.post(
    '/api/logout',
    requireParticipant,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      if (req.tokenHash) {
        const store = await getStore();
        await store.deleteAuthToken(req.tokenHash);
      }
      res.json({ ok: true });
    })
  );

  app.get(
    '/api/me',
    requireParticipant,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const p = req.participant!;
      res.json({
        participant: {
          id: p.id,
          participantNo: p.participant_no,
          fullName: p.full_name,
          schoolName: p.school_name,
        },
        serverNow: Date.now(),
      });
    })
  );

  app.get(
    '/api/subjects',
    requireParticipant,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const p = req.participant!;
      const store = await getStore();
      const durationSeconds = Number(await store.getSetting('exam_duration_seconds', '5400')) || 5400;
      const now = Date.now();

      const subjects = await Promise.all(
        VALID_SUBJECTS.map(async (subject) => {
          const questionCount = await store.countActiveQuestions(subject);
          let session = await store.getExamSession(p.id, subject);

          if (session && session.submitted_at === null && now >= session.ends_at) {
            session = await gradeAndFinalizeSession(store, session);
          }

          const answeredCount = session ? await store.countSessionAnswers(session.id) : 0;
          const released = (await store.getSetting(`${subject}_released`, '0')) === '1';

          let status: 'not_started' | 'in_progress' | 'submitted' = 'not_started';
          if (session) {
            status = session.submitted_at !== null ? 'submitted' : 'in_progress';
          }

          return {
            id: subject,
            title: subject === 'matematika' ? 'Matematika' : 'Bahasa Indonesia',
            description:
              subject === 'matematika'
                ? 'Bilangan, operasi hitung, geometri, pengukuran, dan pengolahan data tingkat SD/MI.'
                : 'Pemahaman bacaan, kosakata, tata bahasa EYD V, karya sastra, dan penulisan efektif.',
            questionCount,
            durationSeconds,
            released,
            status,
            answeredCount,
            startedAt: session?.started_at ?? null,
            endsAt: session?.ends_at ?? null,
            submittedAt: session?.submitted_at ?? null,
            score: session?.submitted_at !== null ? session?.score ?? null : null,
          };
        })
      );

      res.json({ subjects, serverNow: now });
    })
  );

  app.post(
    '/api/exam/start',
    requireParticipant,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const p = req.participant!;
      const subject = req.body?.subject;
      if (!isValidSubject(subject)) {
        res.status(400).json({ error: 'Mata pelajaran tidak valid.' });
        return;
      }

      const store = await getStore();
      const now = Date.now();
      let session = await store.getExamSession(p.id, subject);

      if (session) {
        if (session.submitted_at === null && now >= session.ends_at) {
          session = await gradeAndFinalizeSession(store, session);
        }
        res.json({
          sessionId: session.id,
          subject,
          startedAt: session.started_at,
          endsAt: session.ends_at,
          submittedAt: session.submitted_at,
          serverNow: now,
        });
        return;
      }

      const durationSeconds = Number(await store.getSetting('exam_duration_seconds', '5400')) || 5400;
      const endsAt = now + durationSeconds * 1000;
      const created = await store.createExamSession(p.id, subject, now, endsAt);
      broadcastAdminSync('exam:start', { participantId: p.id, subject });

      res.json({
        sessionId: created.id,
        subject,
        startedAt: created.started_at,
        endsAt: created.ends_at,
        submittedAt: created.submitted_at,
        serverNow: now,
      });
    })
  );

  app.get(
    '/api/exam/current',
    requireParticipant,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const p = req.participant!;
      const subject = req.query.subject;
      if (!isValidSubject(subject)) {
        res.status(400).json({ error: 'Parameter subject tidak valid.' });
        return;
      }

      const store = await getStore();
      const now = Date.now();
      let session = await store.getExamSession(p.id, subject);

      if (!session) {
        res.status(404).json({ error: 'Sesi ujian belum dimulai.' });
        return;
      }

      if (session.submitted_at === null && now >= session.ends_at) {
        session = await gradeAndFinalizeSession(store, session);
      }

      const questionsRaw = await store.listActiveQuestions(subject);
      const questions = questionsRaw.map((q) => ({
        id: q.id,
        subject: q.subject,
        number: q.number,
        questionType: q.question_type,
        prompt: q.prompt,
        options: JSON.parse(q.options_json) as Array<{ id: string; text: string }>,
      }));

      const answerRows = await store.getSessionAnswers(session.id);
      const answers: Record<string, unknown> = {};
      for (const row of answerRows) {
        try {
          answers[row.question_id] = JSON.parse(row.answer_json);
        } catch {
          // ignore malformed
        }
      }

      const flagged = await store.getSessionFlags(session.id);

      res.json({
        session: {
          id: session.id,
          subject: session.subject,
          startedAt: session.started_at,
          endsAt: session.ends_at,
          submittedAt: session.submitted_at,
        },
        serverNow: now,
        questions,
        answers,
        flagged,
      });
    })
  );

  app.put(
    '/api/exam/answer',
    requireParticipant,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const p = req.participant!;
      const subject = req.body?.subject;
      const questionId = typeof req.body?.questionId === 'string' ? req.body.questionId.trim() : '';
      const answer = req.body?.answer;

      if (!isValidSubject(subject) || !questionId) {
        res.status(400).json({ error: 'Data jawaban tidak lengkap.' });
        return;
      }

      const store = await getStore();
      const now = Date.now();
      const session = await store.getExamSession(p.id, subject);

      if (!session) {
        res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
        return;
      }

      if (session.submitted_at !== null) {
        res.status(409).json({ error: 'Ujian sudah dikumpulkan dan tidak dapat diubah.' });
        return;
      }

      if (now > session.ends_at + 15_000) {
        await gradeAndFinalizeSession(store, session);
        res.status(409).json({ error: 'Waktu ujian telah habis dan jawaban telah dikunci.' });
        return;
      }

      const q = await store.getActiveQuestion(questionId, subject);
      if (!q) {
        res.status(404).json({ error: 'Soal tidak ditemukan.' });
        return;
      }

      if (isBlankAnswer(q.question_type, answer)) {
        await store.deleteAnswer(session.id, questionId);
        broadcastAdminSync('exam:answer', { participantId: p.id, subject });
        res.json({ savedAt: now, cleared: true });
        return;
      }

      await store.upsertAnswer(session.id, questionId, JSON.stringify(answer), now);
      broadcastAdminSync('exam:answer', { participantId: p.id, subject });
      res.json({ savedAt: now, cleared: false });
    })
  );

  app.put(
    '/api/exam/flag',
    requireParticipant,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const p = req.participant!;
      const subject = req.body?.subject;
      const questionId = typeof req.body?.questionId === 'string' ? req.body.questionId.trim() : '';
      const flagged = Boolean(req.body?.flagged);

      if (!isValidSubject(subject) || !questionId) {
        res.status(400).json({ error: 'Parameter tidak valid.' });
        return;
      }

      const store = await getStore();
      const now = Date.now();
      const session = await store.getExamSession(p.id, subject);

      if (!session || session.submitted_at !== null) {
        res.status(409).json({ error: 'Sesi tidak aktif.' });
        return;
      }

      if (now > session.ends_at + 15_000) {
        await gradeAndFinalizeSession(store, session);
        res.status(409).json({ error: 'Waktu ujian telah habis.' });
        return;
      }

      const q = await store.getActiveQuestion(questionId, subject);
      if (!q) {
        res.status(404).json({ error: 'Soal tidak ditemukan.' });
        return;
      }

      await store.setFlag(session.id, questionId, flagged);
      res.json({ ok: true, flagged, savedAt: now });
    })
  );

  app.post(
    '/api/exam/submit',
    requireParticipant,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const p = req.participant!;
      const subject = req.body?.subject;
      if (!isValidSubject(subject)) {
        res.status(400).json({ error: 'Mata pelajaran tidak valid.' });
        return;
      }

      const store = await getStore();
      const session = await store.getExamSession(p.id, subject);
      if (!session) {
        res.status(404).json({ error: 'Sesi ujian belum dimulai.' });
        return;
      }

      const finalized = await gradeAndFinalizeSession(store, session);
      broadcastAdminSync('exam:submit', { participantId: p.id, subject });
      res.json({
        subject,
        submittedAt: finalized.submitted_at,
        score: finalized.score,
        correctCount: finalized.correct_count,
        wrongCount: finalized.wrong_count,
        blankCount: finalized.blank_count,
      });
    })
  );

  app.get(
    '/api/result',
    requireParticipant,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const p = req.participant!;
      const subject = req.query.subject;
      if (!isValidSubject(subject)) {
        res.status(400).json({ error: 'Parameter subject tidak valid.' });
        return;
      }

      const store = await getStore();
      const now = Date.now();
      let session = await store.getExamSession(p.id, subject);

      if (!session) {
        res.status(404).json({ error: 'Sesi ujian belum dimulai.' });
        return;
      }

      if (session.submitted_at === null) {
        if (now >= session.ends_at) {
          session = await gradeAndFinalizeSession(store, session);
        } else {
          res.status(409).json({ error: 'Ujian belum dikumpulkan.' });
          return;
        }
      }

      const released = (await store.getSetting(`${subject}_released`, '0')) === '1';

      let reviewItems: Array<{
        id: string;
        number: number;
        questionType: string;
        prompt: string;
        options: Array<{ id: string; text: string }>;
        userAnswer: unknown;
        correctAnswer: unknown;
        isCorrect: boolean;
        isBlank: boolean;
        explanation: string;
      }> = [];

      if (released) {
        const questions = await store.listActiveQuestions(subject);
        const saved = await store.getSessionAnswers(session.id);

        const ansMap = new Map<string, unknown>();
        for (const row of saved) {
          try {
            ansMap.set(row.question_id, JSON.parse(row.answer_json));
          } catch {
            ansMap.set(row.question_id, null);
          }
        }

        reviewItems = questions.map((q) => {
          const userAnswer = ansMap.get(q.id) ?? null;
          const correctAnswer = JSON.parse(q.answer_json);
          const blank = isBlankAnswer(q.question_type, userAnswer);
          const correct = !blank && isCorrectAnswer(q.question_type, userAnswer, correctAnswer);
          return {
            id: q.id,
            number: q.number,
            questionType: q.question_type,
            prompt: q.prompt,
            options: JSON.parse(q.options_json),
            userAnswer,
            correctAnswer,
            isCorrect: correct,
            isBlank: blank,
            explanation: q.explanation,
          };
        });
      }

      res.json({
        subject,
        title: subject === 'matematika' ? 'Matematika' : 'Bahasa Indonesia',
        participant: {
          participantNo: p.participant_no,
          fullName: p.full_name,
          schoolName: p.school_name,
        },
        startedAt: session.started_at,
        submittedAt: session.submitted_at,
        score: session.score,
        correctCount: session.correct_count,
        wrongCount: session.wrong_count,
        blankCount: session.blank_count,
        released,
        reviewItems,
      });
    })
  );

  // Admin authentication & management endpoints
  app.get(
    '/api/admin/status',
    asyncHandler(async (_req, res) => {
      const store = await getStore();
      const isDefault = (await store.getSetting('admin_is_default_password', '1')) === '1';
      res.json({ isDefaultPassword: isDefault });
    })
  );

  app.post(
    '/api/admin/login',
    asyncHandler(async (req, res) => {
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!password) {
        res.status(400).json({ error: 'Password admin wajib diisi.' });
        return;
      }

      const store = await getStore();
      const storedHash = await store.getSetting('admin_password_hash', '');
      if (!storedHash || !verifyPasswordScrypt(password, storedHash)) {
        res.status(401).json({ error: 'Password admin tidak sesuai.' });
        return;
      }

      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = hashSha256(rawToken);
      const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
      await store.createAdminSession(tokenHash, expiresAt);

      const isDefault = (await store.getSetting('admin_is_default_password', '1')) === '1';
      res.json({ token: rawToken, isDefaultPassword: isDefault });
    })
  );

  app.post(
    '/api/admin/logout',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const token = extractBearerToken(req);
      if (token) {
        const store = await getStore();
        await store.deleteAdminSession(hashSha256(token));
      }
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/change-password',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const currentPassword =
        typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      const newPassword =
        typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';

      if (!currentPassword || newPassword.length < 6) {
        res
          .status(400)
          .json({ error: 'Password saat ini dan password baru (minimal 6 karakter) wajib diisi.' });
        return;
      }

      const store = await getStore();
      const storedHash = await store.getSetting('admin_password_hash', '');
      if (!storedHash || !verifyPasswordScrypt(currentPassword, storedHash)) {
        res.status(401).json({ error: 'Password saat ini tidak sesuai.' });
        return;
      }

      await store.setSetting('admin_password_hash', hashPasswordScrypt(newPassword));
      await store.setSetting('admin_is_default_password', '0');
      res.json({ ok: true });
    })
  );

  app.get('/api/admin/stream', requireAdmin, (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    adminStreams.add(res);
    res.write(`event: connected\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);

    const keepAlive = setInterval(() => {
      if (res.writableEnded) {
        clearInterval(keepAlive);
        adminStreams.delete(res);
        return;
      }
      res.write(`: keepalive ${Date.now()}\n\n`);
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      adminStreams.delete(res);
    });
  });

  app.get(
    '/api/admin/participants',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const store = await getStore();
      const now = Date.now();

      const expired = await store.listExpiredSessions(now);
      for (const s of expired) {
        await gradeAndFinalizeSession(store, s);
      }

      const [participants, sessions, matCount, binCount, matRel, binRel, durRaw] = await Promise.all([
        store.listAllParticipants(),
        store.listAllSessionsWithAnswerCount(),
        store.countActiveQuestions('matematika'),
        store.countActiveQuestions('bahasa-indonesia'),
        store.getSetting('matematika_released', '0'),
        store.getSetting('bahasa-indonesia_released', '0'),
        store.getSetting('exam_duration_seconds', '5400'),
      ]);

      const sessionMap = new Map<string, (typeof sessions)[number]>();
      for (const s of sessions) {
        sessionMap.set(`${s.participant_id}:${s.subject}`, s);
      }

      const rows = participants.map((p) => {
        const mat = sessionMap.get(`${p.id}:matematika`);
        const bin = sessionMap.get(`${p.id}:bahasa-indonesia`);
        return {
          id: p.id,
          participantNo: p.participant_no,
          fullName: p.full_name,
          schoolName: p.school_name,
          active: p.active === 1,
          matematika: mat
            ? {
                status: mat.submitted_at !== null ? 'submitted' : 'in_progress',
                answeredCount: mat.answered_count,
                totalQuestions: matCount,
                score: mat.score,
                correctCount: mat.correct_count,
                wrongCount: mat.wrong_count,
                blankCount: mat.blank_count,
                startedAt: mat.started_at,
                submittedAt: mat.submitted_at,
              }
            : {
                status: 'not_started',
                answeredCount: 0,
                totalQuestions: matCount,
                score: null,
                correctCount: null,
                wrongCount: null,
                blankCount: null,
                startedAt: null,
                submittedAt: null,
              },
          bahasaIndonesia: bin
            ? {
                status: bin.submitted_at !== null ? 'submitted' : 'in_progress',
                answeredCount: bin.answered_count,
                totalQuestions: binCount,
                score: bin.score,
                correctCount: bin.correct_count,
                wrongCount: bin.wrong_count,
                blankCount: bin.blank_count,
                startedAt: bin.started_at,
                submittedAt: bin.submitted_at,
              }
            : {
                status: 'not_started',
                answeredCount: 0,
                totalQuestions: binCount,
                score: null,
                correctCount: null,
                wrongCount: null,
                blankCount: null,
                startedAt: null,
                submittedAt: null,
              },
        };
      });

      res.json({
        participants: rows,
        settings: {
          matematikaReleased: matRel === '1',
          bahasaIndonesiaReleased: binRel === '1',
          examDurationSeconds: Number(durRaw) || 5400,
          questionCounts: { matematika: matCount, bahasaIndonesia: binCount },
        },
        serverNow: now,
      });
    })
  );

  app.get(
    '/api/admin/participants/:participantId/detail',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const participantId = Number(req.params.participantId);
      if (!Number.isInteger(participantId) || participantId <= 0) {
        res.status(400).json({ error: 'ID peserta tidak valid.' });
        return;
      }

      const store = await getStore();
      const p = await store.getParticipantById(participantId);
      if (!p) {
        res.status(404).json({ error: 'Peserta tidak ditemukan.' });
        return;
      }

      const now = Date.now();

      const buildSubjectDetail = async (subject: SubjectId) => {
        const questions = await store.listActiveQuestions(subject);
        let session = await store.getExamSession(p.id, subject);

        if (session && session.submitted_at === null && now >= session.ends_at) {
          session = await gradeAndFinalizeSession(store, session);
        }

        if (!session) {
          return {
            subject,
            title: subject === 'matematika' ? 'Matematika' : 'Bahasa Indonesia',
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

        const saved = await store.getSessionAnswers(session.id);
        const ansMap = new Map<string, unknown>();
        for (const row of saved) {
          try {
            ansMap.set(row.question_id, JSON.parse(row.answer_json));
          } catch {
            ansMap.set(row.question_id, null);
          }
        }

        const items = questions.map((q) => {
          const userAnswer = ansMap.get(q.id) ?? null;
          const correctAnswer = JSON.parse(q.answer_json);
          const blank = isBlankAnswer(q.question_type, userAnswer);
          const correct = !blank && isCorrectAnswer(q.question_type, userAnswer, correctAnswer);
          return {
            id: q.id,
            number: q.number,
            questionType: q.question_type,
            prompt: q.prompt,
            options: JSON.parse(q.options_json),
            userAnswer,
            correctAnswer,
            isCorrect: correct,
            isBlank: blank,
            explanation: q.explanation,
          };
        });

        return {
          subject,
          title: subject === 'matematika' ? 'Matematika' : 'Bahasa Indonesia',
          status: session.submitted_at !== null ? ('submitted' as const) : ('in_progress' as const),
          startedAt: session.started_at,
          endsAt: session.ends_at,
          submittedAt: session.submitted_at,
          score: session.score,
          correctCount: session.correct_count,
          wrongCount: session.wrong_count,
          blankCount: session.blank_count,
          answeredCount: saved.length,
          totalQuestions: questions.length,
          items,
        };
      };

      const [matDetail, binDetail] = await Promise.all([
        buildSubjectDetail('matematika'),
        buildSubjectDetail('bahasa-indonesia'),
      ]);

      res.json({
        participant: {
          id: p.id,
          participantNo: p.participant_no,
          fullName: p.full_name,
          schoolName: p.school_name,
        },
        matematika: matDetail,
        bahasaIndonesia: binDetail,
        serverNow: now,
      });
    })
  );

  app.delete(
    '/api/admin/participants/:participantId',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const participantId = Number(req.params.participantId);
      if (!Number.isInteger(participantId) || participantId <= 0) {
        res.status(400).json({ error: 'ID peserta tidak valid.' });
        return;
      }

      const store = await getStore();
      const deleted = await store.deleteParticipant(participantId);
      if (!deleted) {
        res.status(404).json({ error: 'Peserta tidak ditemukan.' });
        return;
      }
      broadcastAdminSync('admin:update', { participantId });
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/admin/sessions/:participantId/:subject',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const participantId = Number(req.params.participantId);
      const subject = req.params.subject;
      if (!Number.isInteger(participantId) || participantId <= 0 || !isValidSubject(subject)) {
        res.status(400).json({ error: 'Parameter reset sesi tidak valid.' });
        return;
      }

      const store = await getStore();
      await store.resetExamSession(participantId, subject);
      broadcastAdminSync('admin:update', { participantId, subject });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/release',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const subject = req.body?.subject;
      const released = Boolean(req.body?.released);
      if (!isValidSubject(subject)) {
        res.status(400).json({ error: 'Mata pelajaran tidak valid.' });
        return;
      }

      const store = await getStore();
      await store.setSetting(`${subject}_released`, released ? '1' : '0');
      broadcastAdminSync('admin:update', { subject });
      res.json({ ok: true, subject, released });
    })
  );

  app.post(
    '/api/admin/settings',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const durationMinutes = Number(req.body?.durationMinutes);
      if (!Number.isFinite(durationMinutes) || durationMinutes < 5 || durationMinutes > 240) {
        res.status(400).json({ error: 'Durasi ujian harus antara 5 hingga 240 menit.' });
        return;
      }
      const seconds = Math.round(durationMinutes * 60);
      const store = await getStore();
      await store.setSetting('exam_duration_seconds', String(seconds));
      broadcastAdminSync('admin:update');
      res.json({ ok: true, examDurationSeconds: seconds });
    })
  );

  app.get(
    '/api/admin/questions',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const subject = req.query.subject;
      if (!isValidSubject(subject)) {
        res.status(400).json({ error: 'Parameter subject tidak valid.' });
        return;
      }
      const store = await getStore();
      const rows = await store.listActiveQuestions(subject);

      res.json({
        subject,
        questions: rows.map((q) => ({
          id: q.id,
          number: q.number,
          questionType: q.question_type,
          prompt: q.prompt,
          options: JSON.parse(q.options_json),
          answer: JSON.parse(q.answer_json),
          explanation: q.explanation,
        })),
      });
    })
  );

  app.get(
    '/api/admin/export',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const subjectParam = req.query.subject;
      const store = await getStore();
      const now = Date.now();

      const expired = await store.listExpiredSessions(now);
      for (const s of expired) {
        await gradeAndFinalizeSession(store, s);
      }

      if (subjectParam === 'all') {
        const [participants, sessions] = await Promise.all([
          store.listAllParticipants(),
          store.listAllSessionsWithAnswerCount(),
        ]);

        const sessionMap = new Map<string, (typeof sessions)[number]>();
        for (const s of sessions) {
          sessionMap.set(`${s.participant_id}:${s.subject}`, s);
        }

        const enriched = participants.map((p) => {
          const mat = sessionMap.get(`${p.id}:matematika`);
          const bin = sessionMap.get(`${p.id}:bahasa-indonesia`);
          const matScore = mat && mat.submitted_at !== null ? mat.score : null;
          const binScore = bin && bin.submitted_at !== null ? bin.score : null;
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

        const fmtStatus = (s?: ExamSessionRow) =>
          s?.submitted_at !== null && s?.submitted_at !== undefined
            ? 'Selesai'
            : s?.started_at !== null && s?.started_at !== undefined
              ? 'Sedang Mengerjakan'
              : 'Belum Mulai';

        enriched.forEach((row, idx) => {
          lines.push(
            [
              row.avg !== null ? idx + 1 : '-',
              row.p.participant_no,
              row.p.full_name,
              row.p.school_name,
              fmtStatus(row.mat),
              row.matScore ?? '-',
              row.mat?.correct_count ?? '-',
              fmtStatus(row.bin),
              row.binScore ?? '-',
              row.bin?.correct_count ?? '-',
              row.avg ?? '-',
            ]
              .map(sanitizeCsvCell)
              .join(',')
          );
        });

        const csv = '\uFEFF' + lines.join('\r\n');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="rekap-gabungan-tryout.csv"');
        res.send(csv);
        return;
      }

      if (!isValidSubject(subjectParam)) {
        res.status(400).json({ error: 'Parameter subject tidak valid.' });
        return;
      }

      const participants = await store.listSubjectExportRows(subjectParam);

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

      for (const row of participants) {
        const status =
          row.submitted_at !== null && row.submitted_at !== undefined
            ? 'Selesai'
            : row.started_at !== null && row.started_at !== undefined
              ? 'Sedang Mengerjakan'
              : 'Belum Mulai';

        const formatTs = (ts: number | null | undefined) =>
          ts ? new Date(ts).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) : '-';

        lines.push(
          [
            row.participant_no,
            row.full_name,
            row.school_name,
            subjectParam === 'matematika' ? 'Matematika' : 'Bahasa Indonesia',
            status,
            row.answered_count ?? 0,
            row.correct_count ?? '-',
            row.wrong_count ?? '-',
            row.blank_count ?? '-',
            row.score ?? '-',
            formatTs(row.started_at),
            formatTs(row.submitted_at),
          ]
            .map(sanitizeCsvCell)
            .join(',')
        );
      }

      const csv = '\uFEFF' + lines.join('\r\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="rekap-tryout-${subjectParam}.csv"`
      );
      res.send(csv);
    })
  );

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('API Error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Terjadi kesalahan internal pada server.' });
    }
  });

  return app;
}
