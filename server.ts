import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { closeDatabase, db, initDatabase } from './server/db.ts';
import { hashPasswordScrypt, hashSha256, seedDatabase } from './server/seed.ts';

type SubjectId = 'matematika' | 'bahasa-indonesia';

interface ParticipantRow {
  id: number;
  participant_no: string;
  full_name: string;
  school_name: string;
  access_code_hash: string;
  active: number;
}

interface QuestionRow {
  id: string;
  subject: SubjectId;
  number: number;
  question_type: 'PG' | 'PGK-MCMA' | 'PGK-KATEGORI';
  prompt: string;
  options_json: string;
  answer_json: string;
  explanation: string;
  active: number;
}

interface ExamSessionRow {
  id: number;
  participant_id: number;
  subject: SubjectId;
  started_at: number;
  ends_at: number;
  submitted_at: number | null;
  score: number | null;
  correct_count: number | null;
  wrong_count: number | null;
  blank_count: number | null;
}

interface AuthenticatedRequest extends Request {
  participant?: ParticipantRow;
  tokenHash?: string;
}

const VALID_SUBJECTS: SubjectId[] = ['matematika', 'bahasa-indonesia'];

function isValidSubject(val: unknown): val is SubjectId {
  return typeof val === 'string' && (val === 'matematika' || val === 'bahasa-indonesia');
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  const aBuf = Buffer.from(aHex, 'utf8');
  const bBuf = Buffer.from(bHex, 'utf8');
  if (aBuf.length !== bBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function getSetting(key: string, fallback = ''): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

function setSetting(key: string, value: string): void {
  db.prepare(`
    INSERT INTO settings(key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, value);
}

function verifyPasswordScrypt(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) {
    return false;
  }
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return timingSafeHexEqual(derived, expectedHex);
}

function extractBearerToken(req: Request): string {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    return '';
  }
  return auth.slice(7).trim();
}

function requireParticipant(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Sesi login diperlukan.' });
    return;
  }
  const tokenHash = hashSha256(token);
  const now = Date.now();
  const row = db.prepare(`
    SELECT p.*
    FROM auth_tokens t
    JOIN participants p ON p.id = t.participant_id
    WHERE t.token_hash = ? AND t.expires_at > ? AND p.active = 1
  `).get(tokenHash, now) as ParticipantRow | undefined;

  if (!row) {
    res.status(401).json({ error: 'Sesi login telah berakhir atau tidak valid.' });
    return;
  }

  req.participant = row;
  req.tokenHash = tokenHash;
  next();
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Sesi admin diperlukan. Silakan masuk terlebih dahulu.' });
    return;
  }
  const tokenHash = hashSha256(token);
  const now = Date.now();
  const row = db
    .prepare(`SELECT token_hash FROM admin_sessions WHERE token_hash = ? AND expires_at > ?`)
    .get(tokenHash, now) as { token_hash: string } | undefined;

  if (!row) {
    res.status(401).json({ error: 'Sesi admin berakhir atau tidak valid.' });
    return;
  }
  next();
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

function isCorrectAnswer(questionType: QuestionRow['question_type'], userAns: unknown, expectedAns: unknown): boolean {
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

function gradeAndFinalizeSession(session: ExamSessionRow): ExamSessionRow {
  if (session.submitted_at !== null) {
    return session;
  }

  const questions = db.prepare(`
    SELECT * FROM questions
    WHERE subject = ? AND active = 1
    ORDER BY number ASC
  `).all(session.subject) as unknown as QuestionRow[];

  const savedAnswers = db.prepare(`
    SELECT question_id, answer_json FROM answers WHERE session_id = ?
  `).all(session.id) as unknown as Array<{ question_id: string; answer_json: string }>;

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

  db.prepare(`
    UPDATE exam_sessions
    SET submitted_at = ?, score = ?, correct_count = ?, wrong_count = ?, blank_count = ?
    WHERE id = ?
  `).run(submittedAt, score, correctCount, wrongCount, blankCount, session.id);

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

async function startServer(): Promise<void> {
  initDatabase();
  seedDatabase();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, serverTime: Date.now() });
  });

  // Participant Login
  app.post('/api/login', (req, res) => {
    const participantNo = typeof req.body?.participantNo === 'string'
      ? req.body.participantNo.trim().toUpperCase()
      : '';
    const accessCode = typeof req.body?.accessCode === 'string'
      ? req.body.accessCode.trim()
      : '';

    if (!participantNo || !accessCode) {
      res.status(400).json({ error: 'Nomor peserta dan kode akses wajib diisi.' });
      return;
    }

    const participant = db.prepare(`
      SELECT * FROM participants WHERE UPPER(participant_no) = ? AND active = 1
    `).get(participantNo) as ParticipantRow | undefined;

    if (!participant) {
      res.status(401).json({ error: 'Nomor peserta atau kode akses tidak sesuai.' });
      return;
    }

    const candidateHash = hashSha256(accessCode);
    if (!timingSafeHexEqual(candidateHash, participant.access_code_hash)) {
      res.status(401).json({ error: 'Nomor peserta atau kode akses tidak sesuai.' });
      return;
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashSha256(rawToken);
    const expiresAt = Date.now() + 24 * 60 * 60 * 1000;

    db.prepare(`
      INSERT INTO auth_tokens(token_hash, participant_id, expires_at)
      VALUES (?, ?, ?)
    `).run(tokenHash, participant.id, expiresAt);

    res.json({
      token: rawToken,
      participant: {
        id: participant.id,
        participantNo: participant.participant_no,
        fullName: participant.full_name,
        schoolName: participant.school_name,
      },
    });
  });

  app.post('/api/logout', requireParticipant, (req: AuthenticatedRequest, res) => {
    if (req.tokenHash) {
      db.prepare('DELETE FROM auth_tokens WHERE token_hash = ?').run(req.tokenHash);
    }
    res.json({ ok: true });
  });

  app.get('/api/me', requireParticipant, (req: AuthenticatedRequest, res) => {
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
  });

  app.get('/api/subjects', requireParticipant, (req: AuthenticatedRequest, res) => {
    const p = req.participant!;
    const durationSeconds = Number(getSetting('exam_duration_seconds', '5400')) || 5400;
    const now = Date.now();

    const subjects = VALID_SUBJECTS.map((subject) => {
      const qCountRow = db.prepare(`
        SELECT COUNT(*) AS count FROM questions WHERE subject = ? AND active = 1
      `).get(subject) as { count: number };

      let session = db.prepare(`
        SELECT * FROM exam_sessions WHERE participant_id = ? AND subject = ?
      `).get(p.id, subject) as ExamSessionRow | undefined;

      if (session && session.submitted_at === null && now >= session.ends_at) {
        session = gradeAndFinalizeSession(session);
      }

      let answeredCount = 0;
      if (session) {
        const ansRow = db.prepare(`
          SELECT COUNT(*) AS count FROM answers WHERE session_id = ?
        `).get(session.id) as { count: number };
        answeredCount = ansRow.count;
      }

      const released = getSetting(`${subject}_released`, '0') === '1';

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
        questionCount: qCountRow.count,
        durationSeconds,
        released,
        status,
        answeredCount,
        startedAt: session?.started_at ?? null,
        endsAt: session?.ends_at ?? null,
        submittedAt: session?.submitted_at ?? null,
        score: session?.submitted_at !== null ? session?.score ?? null : null,
      };
    });

    res.json({ subjects, serverNow: now });
  });

  app.post('/api/exam/start', requireParticipant, (req: AuthenticatedRequest, res) => {
    const p = req.participant!;
    const subject = req.body?.subject;
    if (!isValidSubject(subject)) {
      res.status(400).json({ error: 'Mata pelajaran tidak valid.' });
      return;
    }

    const now = Date.now();
    let session = db.prepare(`
      SELECT * FROM exam_sessions WHERE participant_id = ? AND subject = ?
    `).get(p.id, subject) as ExamSessionRow | undefined;

    if (session) {
      if (session.submitted_at === null && now >= session.ends_at) {
        session = gradeAndFinalizeSession(session);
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

    const durationSeconds = Number(getSetting('exam_duration_seconds', '5400')) || 5400;
    const endsAt = now + durationSeconds * 1000;

    const info = db.prepare(`
      INSERT INTO exam_sessions(participant_id, subject, started_at, ends_at)
      VALUES (?, ?, ?, ?)
    `).run(p.id, subject, now, endsAt);

    res.json({
      sessionId: Number(info.lastInsertRowid),
      subject,
      startedAt: now,
      endsAt,
      submittedAt: null,
      serverNow: now,
    });
  });

  app.get('/api/exam/current', requireParticipant, (req: AuthenticatedRequest, res) => {
    const p = req.participant!;
    const subject = req.query.subject;
    if (!isValidSubject(subject)) {
      res.status(400).json({ error: 'Parameter subject tidak valid.' });
      return;
    }

    const now = Date.now();
    let session = db.prepare(`
      SELECT * FROM exam_sessions WHERE participant_id = ? AND subject = ?
    `).get(p.id, subject) as ExamSessionRow | undefined;

    if (!session) {
      res.status(404).json({ error: 'Sesi ujian belum dimulai.' });
      return;
    }

    if (session.submitted_at === null && now >= session.ends_at) {
      session = gradeAndFinalizeSession(session);
    }

    // Never return answer_json or explanation to the exam client
    const questionsRaw = db.prepare(`
      SELECT id, subject, number, question_type, prompt, options_json
      FROM questions
      WHERE subject = ? AND active = 1
      ORDER BY number ASC
    `).all(subject) as unknown as Array<Omit<QuestionRow, 'answer_json' | 'explanation' | 'active'>>;

    const questions = questionsRaw.map((q) => ({
      id: q.id,
      subject: q.subject,
      number: q.number,
      questionType: q.question_type,
      prompt: q.prompt,
      options: JSON.parse(q.options_json) as Array<{ id: string; text: string }>,
    }));

    const answerRows = db.prepare(`
      SELECT question_id, answer_json, updated_at FROM answers WHERE session_id = ?
    `).all(session.id) as unknown as Array<{ question_id: string; answer_json: string; updated_at: number }>;

    const answers: Record<string, unknown> = {};
    for (const row of answerRows) {
      try {
        answers[row.question_id] = JSON.parse(row.answer_json);
      } catch {
        // ignore malformed
      }
    }

    const flagRows = db.prepare(`
      SELECT question_id FROM flagged_questions WHERE session_id = ?
    `).all(session.id) as unknown as Array<{ question_id: string }>;
    const flagged = flagRows.map((r) => r.question_id);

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
  });

  app.put('/api/exam/answer', requireParticipant, (req: AuthenticatedRequest, res) => {
    const p = req.participant!;
    const subject = req.body?.subject;
    const questionId = typeof req.body?.questionId === 'string' ? req.body.questionId.trim() : '';
    const answer = req.body?.answer;

    if (!isValidSubject(subject) || !questionId) {
      res.status(400).json({ error: 'Data jawaban tidak lengkap.' });
      return;
    }

    const now = Date.now();
    const session = db.prepare(`
      SELECT * FROM exam_sessions WHERE participant_id = ? AND subject = ?
    `).get(p.id, subject) as ExamSessionRow | undefined;

    if (!session) {
      res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
      return;
    }

    if (session.submitted_at !== null) {
      res.status(409).json({ error: 'Ujian sudah dikumpulkan dan tidak dapat diubah.' });
      return;
    }

    if (now > session.ends_at + 15_000) {
      gradeAndFinalizeSession(session);
      res.status(409).json({ error: 'Waktu ujian telah habis dan jawaban telah dikunci.' });
      return;
    }

    const q = db.prepare(`
      SELECT id, question_type FROM questions WHERE id = ? AND subject = ? AND active = 1
    `).get(questionId, subject) as { id: string; question_type: QuestionRow['question_type'] } | undefined;

    if (!q) {
      res.status(404).json({ error: 'Soal tidak ditemukan.' });
      return;
    }

    if (isBlankAnswer(q.question_type, answer)) {
      db.prepare('DELETE FROM answers WHERE session_id = ? AND question_id = ?').run(session.id, questionId);
      res.json({ savedAt: now, cleared: true });
      return;
    }

    db.prepare(`
      INSERT INTO answers(session_id, question_id, answer_json, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(session_id, question_id) DO UPDATE SET
        answer_json = excluded.answer_json,
        updated_at = excluded.updated_at
    `).run(session.id, questionId, JSON.stringify(answer), now);

    res.json({ savedAt: now, cleared: false });
  });

  app.put('/api/exam/flag', requireParticipant, (req: AuthenticatedRequest, res) => {
    const p = req.participant!;
    const subject = req.body?.subject;
    const questionId = typeof req.body?.questionId === 'string' ? req.body.questionId.trim() : '';
    const flagged = Boolean(req.body?.flagged);

    if (!isValidSubject(subject) || !questionId) {
      res.status(400).json({ error: 'Parameter tidak valid.' });
      return;
    }

    const now = Date.now();
    const session = db.prepare(`
      SELECT * FROM exam_sessions WHERE participant_id = ? AND subject = ?
    `).get(p.id, subject) as ExamSessionRow | undefined;

    if (!session || session.submitted_at !== null) {
      res.status(409).json({ error: 'Sesi tidak aktif.' });
      return;
    }

    if (now > session.ends_at + 15_000) {
      gradeAndFinalizeSession(session);
      res.status(409).json({ error: 'Waktu ujian telah habis.' });
      return;
    }

    const q = db.prepare(`
      SELECT id FROM questions WHERE id = ? AND subject = ? AND active = 1
    `).get(questionId, subject) as { id: string } | undefined;

    if (!q) {
      res.status(404).json({ error: 'Soal tidak ditemukan.' });
      return;
    }

    if (flagged) {
      db.prepare(`
        INSERT OR IGNORE INTO flagged_questions(session_id, question_id) VALUES (?, ?)
      `).run(session.id, questionId);
    } else {
      db.prepare(`
        DELETE FROM flagged_questions WHERE session_id = ? AND question_id = ?
      `).run(session.id, questionId);
    }

    res.json({ ok: true, flagged, savedAt: now });
  });

  app.post('/api/exam/submit', requireParticipant, (req: AuthenticatedRequest, res) => {
    const p = req.participant!;
    const subject = req.body?.subject;
    if (!isValidSubject(subject)) {
      res.status(400).json({ error: 'Mata pelajaran tidak valid.' });
      return;
    }

    const session = db.prepare(`
      SELECT * FROM exam_sessions WHERE participant_id = ? AND subject = ?
    `).get(p.id, subject) as ExamSessionRow | undefined;

    if (!session) {
      res.status(404).json({ error: 'Sesi ujian belum dimulai.' });
      return;
    }

    const finalized = gradeAndFinalizeSession(session);
    res.json({
      subject,
      submittedAt: finalized.submitted_at,
      score: finalized.score,
      correctCount: finalized.correct_count,
      wrongCount: finalized.wrong_count,
      blankCount: finalized.blank_count,
    });
  });

  app.get('/api/result', requireParticipant, (req: AuthenticatedRequest, res) => {
    const p = req.participant!;
    const subject = req.query.subject;
    if (!isValidSubject(subject)) {
      res.status(400).json({ error: 'Parameter subject tidak valid.' });
      return;
    }

    const now = Date.now();
    let session = db.prepare(`
      SELECT * FROM exam_sessions WHERE participant_id = ? AND subject = ?
    `).get(p.id, subject) as ExamSessionRow | undefined;

    if (!session) {
      res.status(404).json({ error: 'Sesi ujian belum dimulai.' });
      return;
    }

    if (session.submitted_at === null) {
      if (now >= session.ends_at) {
        session = gradeAndFinalizeSession(session);
      } else {
        res.status(409).json({ error: 'Ujian belum dikumpulkan.' });
        return;
      }
    }

    const released = getSetting(`${subject}_released`, '0') === '1';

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
      const questions = db.prepare(`
        SELECT * FROM questions WHERE subject = ? AND active = 1 ORDER BY number ASC
      `).all(subject) as unknown as QuestionRow[];

      const saved = db.prepare(`
        SELECT question_id, answer_json FROM answers WHERE session_id = ?
      `).all(session.id) as unknown as Array<{ question_id: string; answer_json: string }>;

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
  });

  // Admin authentication with changeable password (default seeded on first run)
  app.get('/api/admin/status', (_req, res) => {
    const isDefault = getSetting('admin_is_default_password', '1') === '1';
    res.json({ isDefaultPassword: isDefault });
  });

  app.post('/api/admin/login', (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password) {
      res.status(400).json({ error: 'Password admin wajib diisi.' });
      return;
    }

    const storedHash = getSetting('admin_password_hash', '');
    if (!storedHash || !verifyPasswordScrypt(password, storedHash)) {
      res.status(401).json({ error: 'Password admin tidak sesuai.' });
      return;
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashSha256(rawToken);
    const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
    db.prepare(`INSERT INTO admin_sessions(token_hash, expires_at) VALUES (?, ?)`).run(
      tokenHash,
      expiresAt
    );

    const isDefault = getSetting('admin_is_default_password', '1') === '1';
    res.json({ token: rawToken, isDefaultPassword: isDefault });
  });

  app.post('/api/admin/logout', requireAdmin, (req, res) => {
    const token = extractBearerToken(req);
    if (token) {
      db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(hashSha256(token));
    }
    res.json({ ok: true });
  });

  app.post('/api/admin/change-password', requireAdmin, (req, res) => {
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';

    if (!currentPassword || newPassword.length < 6) {
      res.status(400).json({ error: 'Password saat ini dan password baru (minimal 6 karakter) wajib diisi.' });
      return;
    }

    const storedHash = getSetting('admin_password_hash', '');
    if (!storedHash || !verifyPasswordScrypt(currentPassword, storedHash)) {
      res.status(401).json({ error: 'Password saat ini tidak sesuai.' });
      return;
    }

    setSetting('admin_password_hash', hashPasswordScrypt(newPassword));
    setSetting('admin_is_default_password', '0');
    res.json({ ok: true });
  });

  // Admin protected endpoints
  app.get('/api/admin/participants', requireAdmin, (_req, res) => {
    const now = Date.now();

    // Auto-finalize any expired sessions before reporting
    const expired = db.prepare(`
      SELECT * FROM exam_sessions WHERE submitted_at IS NULL AND ends_at <= ?
    `).all(now) as unknown as ExamSessionRow[];
    for (const s of expired) {
      gradeAndFinalizeSession(s);
    }

    const participants = db.prepare(`
      SELECT id, participant_no, full_name, school_name, active
      FROM participants
      ORDER BY id ASC
    `).all() as unknown as Array<Omit<ParticipantRow, 'access_code_hash'>>;

    const sessions = db.prepare(`
      SELECT s.*, (SELECT COUNT(*) FROM answers a WHERE a.session_id = s.id) AS answered_count
      FROM exam_sessions s
    `).all() as unknown as Array<ExamSessionRow & { answered_count: number }>;

    const sessionMap = new Map<string, ExamSessionRow & { answered_count: number }>();
    for (const s of sessions) {
      sessionMap.set(`${s.participant_id}:${s.subject}`, s);
    }

    const matCount = (db.prepare(`SELECT COUNT(*) AS c FROM questions WHERE subject = 'matematika' AND active = 1`).get() as { c: number }).c;
    const binCount = (db.prepare(`SELECT COUNT(*) AS c FROM questions WHERE subject = 'bahasa-indonesia' AND active = 1`).get() as { c: number }).c;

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
        matematikaReleased: getSetting('matematika_released', '0') === '1',
        bahasaIndonesiaReleased: getSetting('bahasa-indonesia_released', '0') === '1',
        examDurationSeconds: Number(getSetting('exam_duration_seconds', '5400')) || 5400,
        questionCounts: { matematika: matCount, bahasaIndonesia: binCount },
      },
      serverNow: now,
    });
  });

  app.post('/api/admin/participants', requireAdmin, (req, res) => {
    const participantNo = typeof req.body?.participantNo === 'string'
      ? req.body.participantNo.trim().toUpperCase()
      : '';
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const schoolName = typeof req.body?.schoolName === 'string' ? req.body.schoolName.trim() : '';
    const accessCode = typeof req.body?.accessCode === 'string' ? req.body.accessCode.trim() : '';

    if (!participantNo || !fullName || accessCode.length < 4) {
      res.status(400).json({ error: 'Nomor peserta, nama lengkap, dan kode akses (min 4 karakter) wajib diisi.' });
      return;
    }

    const exists = db.prepare('SELECT id FROM participants WHERE UPPER(participant_no) = ?').get(participantNo);
    if (exists) {
      res.status(409).json({ error: 'Nomor peserta sudah terdaftar.' });
      return;
    }

    const hash = hashSha256(accessCode);
    const info = db.prepare(`
      INSERT INTO participants(participant_no, full_name, school_name, access_code_hash, active)
      VALUES (?, ?, ?, ?, 1)
    `).run(participantNo, fullName, schoolName, hash);

    res.status(201).json({
      id: Number(info.lastInsertRowid),
      participantNo,
      fullName,
      schoolName,
    });
  });

  app.delete('/api/admin/sessions/:participantId/:subject', requireAdmin, (req, res) => {
    const participantId = Number(req.params.participantId);
    const subject = req.params.subject;
    if (!Number.isInteger(participantId) || participantId <= 0 || !isValidSubject(subject)) {
      res.status(400).json({ error: 'Parameter reset sesi tidak valid.' });
      return;
    }

    db.prepare('DELETE FROM exam_sessions WHERE participant_id = ? AND subject = ?').run(participantId, subject);
    res.json({ ok: true });
  });

  app.post('/api/admin/release', requireAdmin, (req, res) => {
    const subject = req.body?.subject;
    const released = Boolean(req.body?.released);
    if (!isValidSubject(subject)) {
      res.status(400).json({ error: 'Mata pelajaran tidak valid.' });
      return;
    }

    setSetting(`${subject}_released`, released ? '1' : '0');
    res.json({ ok: true, subject, released });
  });

  app.post('/api/admin/settings', requireAdmin, (req, res) => {
    const durationMinutes = Number(req.body?.durationMinutes);
    if (!Number.isFinite(durationMinutes) || durationMinutes < 5 || durationMinutes > 240) {
      res.status(400).json({ error: 'Durasi ujian harus antara 5 hingga 240 menit.' });
      return;
    }
    const seconds = Math.round(durationMinutes * 60);
    setSetting('exam_duration_seconds', String(seconds));
    res.json({ ok: true, examDurationSeconds: seconds });
  });

  app.get('/api/admin/questions', requireAdmin, (req, res) => {
    const subject = req.query.subject;
    if (!isValidSubject(subject)) {
      res.status(400).json({ error: 'Parameter subject tidak valid.' });
      return;
    }
    const rows = db.prepare(`
      SELECT * FROM questions WHERE subject = ? AND active = 1 ORDER BY number ASC
    `).all(subject) as unknown as QuestionRow[];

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
  });

  app.get('/api/admin/export', requireAdmin, (req, res) => {
    const subject = req.query.subject;
    if (!isValidSubject(subject)) {
      res.status(400).json({ error: 'Parameter subject tidak valid.' });
      return;
    }

    const participants = db.prepare(`
      SELECT p.participant_no, p.full_name, p.school_name,
             s.started_at, s.submitted_at, s.score, s.correct_count, s.wrong_count, s.blank_count,
             (SELECT COUNT(*) FROM answers a WHERE a.session_id = s.id) AS answered_count
      FROM participants p
      LEFT JOIN exam_sessions s ON s.participant_id = p.id AND s.subject = ?
      ORDER BY p.id ASC
    `).all(subject) as unknown as Array<{
      participant_no: string;
      full_name: string;
      school_name: string;
      started_at: number | null;
      submitted_at: number | null;
      score: number | null;
      correct_count: number | null;
      wrong_count: number | null;
      blank_count: number | null;
      answered_count: number | null;
    }>;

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

    for (const row of participants) {
      const status = row.submitted_at !== null && row.submitted_at !== undefined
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
          subject === 'matematika' ? 'Matematika' : 'Bahasa Indonesia',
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
    res.setHeader('Content-Disposition', `attachment; filename="rekap-tryout-${subject}.csv"`);
    res.send(csv);
  });

  // Vite dev middleware or production static build
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`MUHAMKA Tryout TKA SD server running on http://0.0.0.0:${port}`);
  });

  const shutdown = () => {
    server.close(() => {
      closeDatabase();
      process.exit(0);
    });
    setTimeout(() => {
      closeDatabase();
      process.exit(1);
    }, 5000).unref();
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
