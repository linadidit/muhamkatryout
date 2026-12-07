import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Pool as PgPool } from 'pg';
import {
  BAHASA_INDONESIA_QUESTIONS,
  MATEMATIKA_QUESTIONS,
} from '../src/data/questionBank.ts';

export type SubjectId = 'matematika' | 'bahasa-indonesia';
export type StorageMode = 'postgres' | 'sqlite' | 'memory';

export interface ParticipantRow {
  id: number;
  participant_no: string;
  full_name: string;
  school_name: string;
  access_code_hash: string;
  active: number;
}

export interface QuestionRow {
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

export interface ExamSessionRow {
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

export interface SessionWithAnswerCount extends ExamSessionRow {
  answered_count: number;
}

export interface SubjectExportRow {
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
}

export interface CbtStore {
  readonly storage: StorageMode;
  readonly persistent: boolean;
  close(): Promise<void>;
  getSetting(key: string, fallback?: string): Promise<string>;
  setSetting(key: string, value: string): Promise<void>;
  findOrCreateParticipant(fullName: string, schoolName: string): Promise<ParticipantRow>;
  createAuthToken(tokenHash: string, participantId: number, expiresAt: number): Promise<void>;
  getParticipantByTokenHash(tokenHash: string, now: number): Promise<ParticipantRow | null>;
  deleteAuthToken(tokenHash: string): Promise<void>;
  createAdminSession(tokenHash: string, expiresAt: number): Promise<void>;
  hasValidAdminSession(tokenHash: string, now: number): Promise<boolean>;
  deleteAdminSession(tokenHash: string): Promise<void>;
  listActiveQuestions(subject: SubjectId): Promise<QuestionRow[]>;
  getActiveQuestion(questionId: string, subject: SubjectId): Promise<QuestionRow | null>;
  countActiveQuestions(subject: SubjectId): Promise<number>;
  getExamSession(participantId: number, subject: SubjectId): Promise<ExamSessionRow | null>;
  createExamSession(
    participantId: number,
    subject: SubjectId,
    startedAt: number,
    endsAt: number
  ): Promise<ExamSessionRow>;
  finalizeExamSession(
    sessionId: number,
    submittedAt: number,
    score: number,
    correctCount: number,
    wrongCount: number,
    blankCount: number
  ): Promise<void>;
  getSessionAnswers(
    sessionId: number
  ): Promise<Array<{ question_id: string; answer_json: string; updated_at: number }>>;
  countSessionAnswers(sessionId: number): Promise<number>;
  upsertAnswer(
    sessionId: number,
    questionId: string,
    answerJson: string,
    updatedAt: number
  ): Promise<void>;
  deleteAnswer(sessionId: number, questionId: string): Promise<void>;
  getSessionFlags(sessionId: number): Promise<string[]>;
  setFlag(sessionId: number, questionId: string, flagged: boolean): Promise<void>;
  listExpiredSessions(now: number): Promise<ExamSessionRow[]>;
  listAllParticipants(): Promise<
    Array<Pick<ParticipantRow, 'id' | 'participant_no' | 'full_name' | 'school_name' | 'active'>>
  >;
  listAllSessionsWithAnswerCount(): Promise<SessionWithAnswerCount[]>;
  getParticipantById(
    participantId: number
  ): Promise<Pick<ParticipantRow, 'id' | 'participant_no' | 'full_name' | 'school_name'> | null>;
  deleteParticipant(participantId: number): Promise<boolean>;
  resetExamSession(participantId: number, subject: SubjectId): Promise<void>;
  listSubjectExportRows(subject: SubjectId): Promise<SubjectExportRow[]>;
}

export function hashSha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  const aBuf = Buffer.from(aHex, 'utf8');
  const bBuf = Buffer.from(bHex, 'utf8');
  if (aBuf.length !== bBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export function verifyPasswordScrypt(password: string, stored: string): boolean {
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

function toNumber(val: unknown): number {
  return typeof val === 'number' ? val : Number(val);
}

function toNullableNumber(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function mapPgSession(row: Record<string, unknown>): ExamSessionRow {
  return {
    id: toNumber(row.id),
    participant_id: toNumber(row.participant_id),
    subject: row.subject as SubjectId,
    started_at: toNumber(row.started_at),
    ends_at: toNumber(row.ends_at),
    submitted_at: toNullableNumber(row.submitted_at),
    score: toNullableNumber(row.score),
    correct_count: toNullableNumber(row.correct_count),
    wrong_count: toNullableNumber(row.wrong_count),
    blank_count: toNullableNumber(row.blank_count),
  };
}

class PostgresStore implements CbtStore {
  readonly storage: StorageMode = 'postgres';
  readonly persistent = true;
  private pool: PgPool;

  constructor(pool: PgPool) {
    this.pool = pool;
  }

  static async create(connectionString: string): Promise<PostgresStore> {
    const { Pool } = await import('pg');
    const isLocal =
      connectionString.includes('localhost') ||
      connectionString.includes('127.0.0.1') ||
      connectionString.includes('sslmode=disable');

    const pool = new Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 5_000,
      ssl: isLocal ? false : { rejectUnauthorized: false },
    });

    pool.on('error', (err) => {
      console.error('PostgreSQL pool error:', err);
    });

    const store = new PostgresStore(pool);
    try {
      await store.initSchemaAndSeed();
      return store;
    } catch (err) {
      await pool.end().catch(() => {});
      throw err;
    }
  }

  private async initSchemaAndSeed(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS participants (
        id SERIAL PRIMARY KEY,
        participant_no TEXT NOT NULL UNIQUE,
        full_name TEXT NOT NULL,
        school_name TEXT NOT NULL DEFAULT '',
        access_code_hash TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS questions (
        id TEXT PRIMARY KEY,
        subject TEXT NOT NULL CHECK(subject IN ('matematika','bahasa-indonesia')),
        number INTEGER NOT NULL,
        question_type TEXT NOT NULL CHECK(question_type IN ('PG','PGK-MCMA','PGK-KATEGORI')),
        prompt TEXT NOT NULL,
        options_json TEXT NOT NULL,
        answer_json TEXT NOT NULL,
        explanation TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1,
        UNIQUE(subject, number)
      );

      CREATE TABLE IF NOT EXISTS exam_sessions (
        id SERIAL PRIMARY KEY,
        participant_id INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
        subject TEXT NOT NULL,
        started_at BIGINT NOT NULL,
        ends_at BIGINT NOT NULL,
        submitted_at BIGINT,
        score DOUBLE PRECISION,
        correct_count INTEGER,
        wrong_count INTEGER,
        blank_count INTEGER,
        UNIQUE(participant_id, subject)
      );

      CREATE TABLE IF NOT EXISTS answers (
        session_id INTEGER NOT NULL REFERENCES exam_sessions(id) ON DELETE CASCADE,
        question_id TEXT NOT NULL REFERENCES questions(id),
        answer_json TEXT NOT NULL,
        updated_at BIGINT NOT NULL,
        PRIMARY KEY(session_id, question_id)
      );

      CREATE TABLE IF NOT EXISTS flagged_questions (
        session_id INTEGER NOT NULL REFERENCES exam_sessions(id) ON DELETE CASCADE,
        question_id TEXT NOT NULL REFERENCES questions(id),
        PRIMARY KEY(session_id, question_id)
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS auth_tokens (
        token_hash TEXT PRIMARY KEY,
        participant_id INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
        expires_at BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS admin_sessions (
        token_hash TEXT PRIMARY KEY,
        expires_at BIGINT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_participant ON exam_sessions(participant_id);
      CREATE INDEX IF NOT EXISTS idx_questions_subject ON questions(subject, number);
    `);

    await this.pool.query(`
      INSERT INTO settings(key, value) VALUES
        ('matematika_released', '0'),
        ('bahasa-indonesia_released', '0'),
        ('exam_duration_seconds', '5400'),
        ('question_count', '25')
      ON CONFLICT(key) DO NOTHING;
    `);

    const pwdRes = await this.pool.query(
      `SELECT value FROM settings WHERE key = 'admin_password_hash'`
    );
    if (pwdRes.rows.length === 0) {
      await this.pool.query(
        `INSERT INTO settings(key, value) VALUES ('admin_password_hash', $1) ON CONFLICT(key) DO NOTHING`,
        [hashPasswordScrypt('admin123')]
      );
      await this.pool.query(
        `INSERT INTO settings(key, value) VALUES ('admin_is_default_password', '1') ON CONFLICT(key) DO NOTHING`
      );
    }

    const qCountRes = await this.pool.query(`SELECT COUNT(*) AS count FROM questions`);
    const existingCount = toNumber(qCountRes.rows[0]?.count ?? 0);
    const allQuestions = [...MATEMATIKA_QUESTIONS, ...BAHASA_INDONESIA_QUESTIONS];

    if (existingCount < allQuestions.length) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        for (const q of allQuestions) {
          await client.query(
            `
            INSERT INTO questions(id, subject, number, question_type, prompt, options_json, answer_json, explanation, active)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1)
            ON CONFLICT(id) DO NOTHING
            `,
            [
              q.id,
              q.subject,
              q.number,
              q.question_type,
              q.prompt,
              JSON.stringify(q.options),
              JSON.stringify(q.answer),
              q.explanation,
            ]
          );
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async getSetting(key: string, fallback = ''): Promise<string> {
    const res = await this.pool.query(`SELECT value FROM settings WHERE key = $1`, [key]);
    return res.rows[0]?.value ?? fallback;
  }

  async setSetting(key: string, value: string): Promise<void> {
    await this.pool.query(
      `
      INSERT INTO settings(key, value) VALUES ($1, $2)
      ON CONFLICT(key) DO UPDATE SET value = EXCLUDED.value
      `,
      [key, value]
    );
  }

  async findOrCreateParticipant(fullName: string, schoolName: string): Promise<ParticipantRow> {
    const existing = await this.pool.query(
      `
      SELECT id, participant_no, full_name, school_name, access_code_hash, active
      FROM participants
      WHERE LOWER(TRIM(full_name)) = LOWER($1) AND LOWER(TRIM(school_name)) = LOWER($2) AND active = 1
      ORDER BY id ASC
      LIMIT 1
      `,
      [fullName, schoolName]
    );

    if (existing.rows[0]) {
      const row = existing.rows[0];
      return {
        id: toNumber(row.id),
        participant_no: String(row.participant_no),
        full_name: String(row.full_name),
        school_name: String(row.school_name),
        access_code_hash: String(row.access_code_hash),
        active: toNumber(row.active),
      };
    }

    const tempNo = `TMP-${crypto.randomBytes(6).toString('hex')}`;
    const randomHash = hashSha256(crypto.randomBytes(16).toString('hex'));

    const inserted = await this.pool.query(
      `
      INSERT INTO participants(participant_no, full_name, school_name, access_code_hash, active)
      VALUES ($1, $2, $3, $4, 1)
      RETURNING id
      `,
      [tempNo, fullName, schoolName, randomHash]
    );

    const newId = toNumber(inserted.rows[0].id);
    const assignedNo = `TKA-${String(newId).padStart(4, '0')}`;
    await this.pool.query(`UPDATE participants SET participant_no = $1 WHERE id = $2`, [
      assignedNo,
      newId,
    ]);

    return {
      id: newId,
      participant_no: assignedNo,
      full_name: fullName,
      school_name: schoolName,
      access_code_hash: randomHash,
      active: 1,
    };
  }

  async createAuthToken(tokenHash: string, participantId: number, expiresAt: number): Promise<void> {
    await this.pool.query(
      `INSERT INTO auth_tokens(token_hash, participant_id, expires_at) VALUES ($1, $2, $3)`,
      [tokenHash, participantId, expiresAt]
    );
  }

  async getParticipantByTokenHash(tokenHash: string, now: number): Promise<ParticipantRow | null> {
    const res = await this.pool.query(
      `
      SELECT p.id, p.participant_no, p.full_name, p.school_name, p.access_code_hash, p.active
      FROM auth_tokens t
      JOIN participants p ON p.id = t.participant_id
      WHERE t.token_hash = $1 AND t.expires_at > $2 AND p.active = 1
      `,
      [tokenHash, now]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: toNumber(row.id),
      participant_no: String(row.participant_no),
      full_name: String(row.full_name),
      school_name: String(row.school_name),
      access_code_hash: String(row.access_code_hash),
      active: toNumber(row.active),
    };
  }

  async deleteAuthToken(tokenHash: string): Promise<void> {
    await this.pool.query(`DELETE FROM auth_tokens WHERE token_hash = $1`, [tokenHash]);
  }

  async createAdminSession(tokenHash: string, expiresAt: number): Promise<void> {
    await this.pool.query(
      `INSERT INTO admin_sessions(token_hash, expires_at) VALUES ($1, $2)`,
      [tokenHash, expiresAt]
    );
  }

  async hasValidAdminSession(tokenHash: string, now: number): Promise<boolean> {
    const res = await this.pool.query(
      `SELECT token_hash FROM admin_sessions WHERE token_hash = $1 AND expires_at > $2`,
      [tokenHash, now]
    );
    return res.rows.length > 0;
  }

  async deleteAdminSession(tokenHash: string): Promise<void> {
    await this.pool.query(`DELETE FROM admin_sessions WHERE token_hash = $1`, [tokenHash]);
  }

  async listActiveQuestions(subject: SubjectId): Promise<QuestionRow[]> {
    const res = await this.pool.query(
      `
      SELECT id, subject, number, question_type, prompt, options_json, answer_json, explanation, active
      FROM questions
      WHERE subject = $1 AND active = 1
      ORDER BY number ASC
      `,
      [subject]
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      subject: r.subject as SubjectId,
      number: toNumber(r.number),
      question_type: r.question_type as QuestionRow['question_type'],
      prompt: String(r.prompt),
      options_json: String(r.options_json),
      answer_json: String(r.answer_json),
      explanation: String(r.explanation ?? ''),
      active: toNumber(r.active),
    }));
  }

  async getActiveQuestion(questionId: string, subject: SubjectId): Promise<QuestionRow | null> {
    const res = await this.pool.query(
      `
      SELECT id, subject, number, question_type, prompt, options_json, answer_json, explanation, active
      FROM questions
      WHERE id = $1 AND subject = $2 AND active = 1
      `,
      [questionId, subject]
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: String(r.id),
      subject: r.subject as SubjectId,
      number: toNumber(r.number),
      question_type: r.question_type as QuestionRow['question_type'],
      prompt: String(r.prompt),
      options_json: String(r.options_json),
      answer_json: String(r.answer_json),
      explanation: String(r.explanation ?? ''),
      active: toNumber(r.active),
    };
  }

  async countActiveQuestions(subject: SubjectId): Promise<number> {
    const res = await this.pool.query(
      `SELECT COUNT(*) AS count FROM questions WHERE subject = $1 AND active = 1`,
      [subject]
    );
    return toNumber(res.rows[0]?.count ?? 0);
  }

  async getExamSession(participantId: number, subject: SubjectId): Promise<ExamSessionRow | null> {
    const res = await this.pool.query(
      `SELECT * FROM exam_sessions WHERE participant_id = $1 AND subject = $2`,
      [participantId, subject]
    );
    return res.rows[0] ? mapPgSession(res.rows[0]) : null;
  }

  async createExamSession(
    participantId: number,
    subject: SubjectId,
    startedAt: number,
    endsAt: number
  ): Promise<ExamSessionRow> {
    await this.pool.query(
      `
      INSERT INTO exam_sessions(participant_id, subject, started_at, ends_at)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT(participant_id, subject) DO NOTHING
      `,
      [participantId, subject, startedAt, endsAt]
    );
    const created = await this.getExamSession(participantId, subject);
    if (!created) {
      throw new Error('Gagal membuat sesi ujian.');
    }
    return created;
  }

  async finalizeExamSession(
    sessionId: number,
    submittedAt: number,
    score: number,
    correctCount: number,
    wrongCount: number,
    blankCount: number
  ): Promise<void> {
    await this.pool.query(
      `
      UPDATE exam_sessions
      SET submitted_at = $1, score = $2, correct_count = $3, wrong_count = $4, blank_count = $5
      WHERE id = $6 AND submitted_at IS NULL
      `,
      [submittedAt, score, correctCount, wrongCount, blankCount, sessionId]
    );
  }

  async getSessionAnswers(
    sessionId: number
  ): Promise<Array<{ question_id: string; answer_json: string; updated_at: number }>> {
    const res = await this.pool.query(
      `SELECT question_id, answer_json, updated_at FROM answers WHERE session_id = $1`,
      [sessionId]
    );
    return res.rows.map((r) => ({
      question_id: String(r.question_id),
      answer_json: String(r.answer_json),
      updated_at: toNumber(r.updated_at),
    }));
  }

  async countSessionAnswers(sessionId: number): Promise<number> {
    const res = await this.pool.query(
      `SELECT COUNT(*) AS count FROM answers WHERE session_id = $1`,
      [sessionId]
    );
    return toNumber(res.rows[0]?.count ?? 0);
  }

  async upsertAnswer(
    sessionId: number,
    questionId: string,
    answerJson: string,
    updatedAt: number
  ): Promise<void> {
    await this.pool.query(
      `
      INSERT INTO answers(session_id, question_id, answer_json, updated_at)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT(session_id, question_id) DO UPDATE SET
        answer_json = EXCLUDED.answer_json,
        updated_at = EXCLUDED.updated_at
      `,
      [sessionId, questionId, answerJson, updatedAt]
    );
  }

  async deleteAnswer(sessionId: number, questionId: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM answers WHERE session_id = $1 AND question_id = $2`,
      [sessionId, questionId]
    );
  }

  async getSessionFlags(sessionId: number): Promise<string[]> {
    const res = await this.pool.query(
      `SELECT question_id FROM flagged_questions WHERE session_id = $1`,
      [sessionId]
    );
    return res.rows.map((r) => String(r.question_id));
  }

  async setFlag(sessionId: number, questionId: string, flagged: boolean): Promise<void> {
    if (flagged) {
      await this.pool.query(
        `
        INSERT INTO flagged_questions(session_id, question_id)
        VALUES ($1, $2)
        ON CONFLICT(session_id, question_id) DO NOTHING
        `,
        [sessionId, questionId]
      );
    } else {
      await this.pool.query(
        `DELETE FROM flagged_questions WHERE session_id = $1 AND question_id = $2`,
        [sessionId, questionId]
      );
    }
  }

  async listExpiredSessions(now: number): Promise<ExamSessionRow[]> {
    const res = await this.pool.query(
      `SELECT * FROM exam_sessions WHERE submitted_at IS NULL AND ends_at <= $1`,
      [now]
    );
    return res.rows.map(mapPgSession);
  }

  async listAllParticipants(): Promise<
    Array<Pick<ParticipantRow, 'id' | 'participant_no' | 'full_name' | 'school_name' | 'active'>>
  > {
    const res = await this.pool.query(
      `SELECT id, participant_no, full_name, school_name, active FROM participants ORDER BY id ASC`
    );
    return res.rows.map((r) => ({
      id: toNumber(r.id),
      participant_no: String(r.participant_no),
      full_name: String(r.full_name),
      school_name: String(r.school_name),
      active: toNumber(r.active),
    }));
  }

  async listAllSessionsWithAnswerCount(): Promise<SessionWithAnswerCount[]> {
    const res = await this.pool.query(`
      SELECT s.*, (SELECT COUNT(*) FROM answers a WHERE a.session_id = s.id) AS answered_count
      FROM exam_sessions s
    `);
    return res.rows.map((r) => ({
      ...mapPgSession(r),
      answered_count: toNumber(r.answered_count ?? 0),
    }));
  }

  async getParticipantById(
    participantId: number
  ): Promise<Pick<ParticipantRow, 'id' | 'participant_no' | 'full_name' | 'school_name'> | null> {
    const res = await this.pool.query(
      `SELECT id, participant_no, full_name, school_name FROM participants WHERE id = $1`,
      [participantId]
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: toNumber(r.id),
      participant_no: String(r.participant_no),
      full_name: String(r.full_name),
      school_name: String(r.school_name),
    };
  }

  async deleteParticipant(participantId: number): Promise<boolean> {
    await this.pool.query(`DELETE FROM auth_tokens WHERE participant_id = $1`, [participantId]);
    await this.pool.query(`DELETE FROM exam_sessions WHERE participant_id = $1`, [participantId]);
    const res = await this.pool.query(`DELETE FROM participants WHERE id = $1`, [participantId]);
    return (res.rowCount ?? 0) > 0;
  }

  async resetExamSession(participantId: number, subject: SubjectId): Promise<void> {
    await this.pool.query(
      `DELETE FROM exam_sessions WHERE participant_id = $1 AND subject = $2`,
      [participantId, subject]
    );
  }

  async listSubjectExportRows(subject: SubjectId): Promise<SubjectExportRow[]> {
    const res = await this.pool.query(
      `
      SELECT p.participant_no, p.full_name, p.school_name,
             s.started_at, s.submitted_at, s.score, s.correct_count, s.wrong_count, s.blank_count,
             (SELECT COUNT(*) FROM answers a WHERE a.session_id = s.id) AS answered_count
      FROM participants p
      LEFT JOIN exam_sessions s ON s.participant_id = p.id AND s.subject = $1
      ORDER BY p.id ASC
      `,
      [subject]
    );
    return res.rows.map((r) => ({
      participant_no: String(r.participant_no),
      full_name: String(r.full_name),
      school_name: String(r.school_name),
      started_at: toNullableNumber(r.started_at),
      submitted_at: toNullableNumber(r.submitted_at),
      score: toNullableNumber(r.score),
      correct_count: toNullableNumber(r.correct_count),
      wrong_count: toNullableNumber(r.wrong_count),
      blank_count: toNullableNumber(r.blank_count),
      answered_count: r.answered_count !== null && r.answered_count !== undefined ? toNumber(r.answered_count) : null,
    }));
  }
}

type SqliteDb = InstanceType<typeof import('node:sqlite').DatabaseSync>;

class SqliteStore implements CbtStore {
  readonly storage: StorageMode = 'sqlite';
  readonly persistent: boolean;
  private db: SqliteDb;

  private constructor(db: SqliteDb, persistent: boolean) {
    this.db = db;
    this.persistent = persistent;
  }

  static async create(): Promise<SqliteStore> {
    const { DatabaseSync } = await import('node:sqlite');
    const isVercel = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
    const defaultDbPath = isVercel
      ? path.join('/tmp', 'muhamka-tka.db')
      : path.resolve(process.cwd(), 'data', 'muhamka-tka.db');
    const dbPath = process.env.DB_PATH
      ? path.resolve(process.cwd(), process.env.DB_PATH)
      : defaultDbPath;

    const dbDir = path.dirname(dbPath);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }

    const db = new DatabaseSync(dbPath);
    const persistent = !isVercel;
    const store = new SqliteStore(db, persistent);
    store.initSchemaAndSeed();
    return store;
  }

  private initSchemaAndSeed(): void {
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = WAL;

      CREATE TABLE IF NOT EXISTS participants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        participant_no TEXT NOT NULL UNIQUE,
        full_name TEXT NOT NULL,
        school_name TEXT NOT NULL DEFAULT '',
        access_code_hash TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS questions (
        id TEXT PRIMARY KEY,
        subject TEXT NOT NULL CHECK(subject IN ('matematika','bahasa-indonesia')),
        number INTEGER NOT NULL,
        question_type TEXT NOT NULL CHECK(question_type IN ('PG','PGK-MCMA','PGK-KATEGORI')),
        prompt TEXT NOT NULL,
        options_json TEXT NOT NULL,
        answer_json TEXT NOT NULL,
        explanation TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1,
        UNIQUE(subject, number)
      );

      CREATE TABLE IF NOT EXISTS exam_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        participant_id INTEGER NOT NULL,
        subject TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        ends_at INTEGER NOT NULL,
        submitted_at INTEGER,
        score REAL,
        correct_count INTEGER,
        wrong_count INTEGER,
        blank_count INTEGER,
        UNIQUE(participant_id, subject),
        FOREIGN KEY(participant_id) REFERENCES participants(id)
      );

      CREATE TABLE IF NOT EXISTS answers (
        session_id INTEGER NOT NULL,
        question_id TEXT NOT NULL,
        answer_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY(session_id, question_id),
        FOREIGN KEY(session_id) REFERENCES exam_sessions(id) ON DELETE CASCADE,
        FOREIGN KEY(question_id) REFERENCES questions(id)
      );

      CREATE TABLE IF NOT EXISTS flagged_questions (
        session_id INTEGER NOT NULL,
        question_id TEXT NOT NULL,
        PRIMARY KEY(session_id, question_id),
        FOREIGN KEY(session_id) REFERENCES exam_sessions(id) ON DELETE CASCADE,
        FOREIGN KEY(question_id) REFERENCES questions(id)
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      INSERT OR IGNORE INTO settings(key, value) VALUES
        ('matematika_released', '0'),
        ('bahasa-indonesia_released', '0'),
        ('exam_duration_seconds', '5400'),
        ('question_count', '25');

      CREATE TABLE IF NOT EXISTS auth_tokens (
        token_hash TEXT PRIMARY KEY,
        participant_id INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        FOREIGN KEY(participant_id) REFERENCES participants(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS admin_sessions (
        token_hash TEXT PRIMARY KEY,
        expires_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_participant ON exam_sessions(participant_id);
      CREATE INDEX IF NOT EXISTS idx_questions_subject ON questions(subject, number);
    `);

    const existingAdminPwd = this.db
      .prepare(`SELECT value FROM settings WHERE key = 'admin_password_hash'`)
      .get() as { value: string } | undefined;

    if (!existingAdminPwd) {
      this.db
        .prepare(`INSERT OR IGNORE INTO settings(key, value) VALUES ('admin_password_hash', ?)`)
        .run(hashPasswordScrypt('admin123'));
      this.db
        .prepare(`INSERT OR IGNORE INTO settings(key, value) VALUES ('admin_is_default_password', '1')`)
        .run();
    }

    const insertQuestion = this.db.prepare(`
      INSERT OR IGNORE INTO questions(id, subject, number, question_type, prompt, options_json, answer_json, explanation, active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    for (const q of [...MATEMATIKA_QUESTIONS, ...BAHASA_INDONESIA_QUESTIONS]) {
      insertQuestion.run(
        q.id,
        q.subject,
        q.number,
        q.question_type,
        q.prompt,
        JSON.stringify(q.options),
        JSON.stringify(q.answer),
        q.explanation
      );
    }
  }

  async close(): Promise<void> {
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      this.db.close();
    } catch {
      // ignore if already closed
    }
  }

  async getSetting(key: string, fallback = ''): Promise<string> {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return row ? row.value : fallback;
  }

  async setSetting(key: string, value: string): Promise<void> {
    this.db
      .prepare(
        `
        INSERT INTO settings(key, value) VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
        `
      )
      .run(key, value);
  }

  async findOrCreateParticipant(fullName: string, schoolName: string): Promise<ParticipantRow> {
    const found = this.db
      .prepare(
        `
        SELECT * FROM participants
        WHERE LOWER(TRIM(full_name)) = LOWER(?) AND LOWER(TRIM(school_name)) = LOWER(?) AND active = 1
        ORDER BY id ASC
        LIMIT 1
        `
      )
      .get(fullName, schoolName) as ParticipantRow | undefined;

    if (found) return found;

    const tempNo = `TMP-${crypto.randomBytes(6).toString('hex')}`;
    const randomHash = hashSha256(crypto.randomBytes(16).toString('hex'));
    const info = this.db
      .prepare(
        `
        INSERT INTO participants(participant_no, full_name, school_name, access_code_hash, active)
        VALUES (?, ?, ?, ?, 1)
        `
      )
      .run(tempNo, fullName, schoolName, randomHash);

    const newId = Number(info.lastInsertRowid);
    const assignedNo = `TKA-${String(newId).padStart(4, '0')}`;
    this.db.prepare(`UPDATE participants SET participant_no = ? WHERE id = ?`).run(assignedNo, newId);

    return {
      id: newId,
      participant_no: assignedNo,
      full_name: fullName,
      school_name: schoolName,
      access_code_hash: randomHash,
      active: 1,
    };
  }

  async createAuthToken(tokenHash: string, participantId: number, expiresAt: number): Promise<void> {
    this.db
      .prepare(`INSERT INTO auth_tokens(token_hash, participant_id, expires_at) VALUES (?, ?, ?)`)
      .run(tokenHash, participantId, expiresAt);
  }

  async getParticipantByTokenHash(tokenHash: string, now: number): Promise<ParticipantRow | null> {
    const row = this.db
      .prepare(
        `
        SELECT p.*
        FROM auth_tokens t
        JOIN participants p ON p.id = t.participant_id
        WHERE t.token_hash = ? AND t.expires_at > ? AND p.active = 1
        `
      )
      .get(tokenHash, now) as ParticipantRow | undefined;
    return row ?? null;
  }

  async deleteAuthToken(tokenHash: string): Promise<void> {
    this.db.prepare('DELETE FROM auth_tokens WHERE token_hash = ?').run(tokenHash);
  }

  async createAdminSession(tokenHash: string, expiresAt: number): Promise<void> {
    this.db
      .prepare(`INSERT INTO admin_sessions(token_hash, expires_at) VALUES (?, ?)`)
      .run(tokenHash, expiresAt);
  }

  async hasValidAdminSession(tokenHash: string, now: number): Promise<boolean> {
    const row = this.db
      .prepare(`SELECT token_hash FROM admin_sessions WHERE token_hash = ? AND expires_at > ?`)
      .get(tokenHash, now) as { token_hash: string } | undefined;
    return Boolean(row);
  }

  async deleteAdminSession(tokenHash: string): Promise<void> {
    this.db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash);
  }

  async listActiveQuestions(subject: SubjectId): Promise<QuestionRow[]> {
    return this.db
      .prepare(`SELECT * FROM questions WHERE subject = ? AND active = 1 ORDER BY number ASC`)
      .all(subject) as unknown as QuestionRow[];
  }

  async getActiveQuestion(questionId: string, subject: SubjectId): Promise<QuestionRow | null> {
    const row = this.db
      .prepare(`SELECT * FROM questions WHERE id = ? AND subject = ? AND active = 1`)
      .get(questionId, subject) as QuestionRow | undefined;
    return row ?? null;
  }

  async countActiveQuestions(subject: SubjectId): Promise<number> {
    const row = this.db
      .prepare(`SELECT COUNT(*) AS count FROM questions WHERE subject = ? AND active = 1`)
      .get(subject) as { count: number };
    return row.count;
  }

  async getExamSession(participantId: number, subject: SubjectId): Promise<ExamSessionRow | null> {
    const row = this.db
      .prepare(`SELECT * FROM exam_sessions WHERE participant_id = ? AND subject = ?`)
      .get(participantId, subject) as ExamSessionRow | undefined;
    return row ?? null;
  }

  async createExamSession(
    participantId: number,
    subject: SubjectId,
    startedAt: number,
    endsAt: number
  ): Promise<ExamSessionRow> {
    const existing = await this.getExamSession(participantId, subject);
    if (existing) return existing;
    const info = this.db
      .prepare(
        `
        INSERT INTO exam_sessions(participant_id, subject, started_at, ends_at)
        VALUES (?, ?, ?, ?)
        `
      )
      .run(participantId, subject, startedAt, endsAt);
    return {
      id: Number(info.lastInsertRowid),
      participant_id: participantId,
      subject,
      started_at: startedAt,
      ends_at: endsAt,
      submitted_at: null,
      score: null,
      correct_count: null,
      wrong_count: null,
      blank_count: null,
    };
  }

  async finalizeExamSession(
    sessionId: number,
    submittedAt: number,
    score: number,
    correctCount: number,
    wrongCount: number,
    blankCount: number
  ): Promise<void> {
    this.db
      .prepare(
        `
        UPDATE exam_sessions
        SET submitted_at = ?, score = ?, correct_count = ?, wrong_count = ?, blank_count = ?
        WHERE id = ? AND submitted_at IS NULL
        `
      )
      .run(submittedAt, score, correctCount, wrongCount, blankCount, sessionId);
  }

  async getSessionAnswers(
    sessionId: number
  ): Promise<Array<{ question_id: string; answer_json: string; updated_at: number }>> {
    return this.db
      .prepare(`SELECT question_id, answer_json, updated_at FROM answers WHERE session_id = ?`)
      .all(sessionId) as unknown as Array<{
      question_id: string;
      answer_json: string;
      updated_at: number;
    }>;
  }

  async countSessionAnswers(sessionId: number): Promise<number> {
    const row = this.db
      .prepare(`SELECT COUNT(*) AS count FROM answers WHERE session_id = ?`)
      .get(sessionId) as { count: number };
    return row.count;
  }

  async upsertAnswer(
    sessionId: number,
    questionId: string,
    answerJson: string,
    updatedAt: number
  ): Promise<void> {
    this.db
      .prepare(
        `
        INSERT INTO answers(session_id, question_id, answer_json, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(session_id, question_id) DO UPDATE SET
          answer_json = excluded.answer_json,
          updated_at = excluded.updated_at
        `
      )
      .run(sessionId, questionId, answerJson, updatedAt);
  }

  async deleteAnswer(sessionId: number, questionId: string): Promise<void> {
    this.db
      .prepare('DELETE FROM answers WHERE session_id = ? AND question_id = ?')
      .run(sessionId, questionId);
  }

  async getSessionFlags(sessionId: number): Promise<string[]> {
    const rows = this.db
      .prepare(`SELECT question_id FROM flagged_questions WHERE session_id = ?`)
      .all(sessionId) as unknown as Array<{ question_id: string }>;
    return rows.map((r) => r.question_id);
  }

  async setFlag(sessionId: number, questionId: string, flagged: boolean): Promise<void> {
    if (flagged) {
      this.db
        .prepare(`INSERT OR IGNORE INTO flagged_questions(session_id, question_id) VALUES (?, ?)`)
        .run(sessionId, questionId);
    } else {
      this.db
        .prepare(`DELETE FROM flagged_questions WHERE session_id = ? AND question_id = ?`)
        .run(sessionId, questionId);
    }
  }

  async listExpiredSessions(now: number): Promise<ExamSessionRow[]> {
    return this.db
      .prepare(`SELECT * FROM exam_sessions WHERE submitted_at IS NULL AND ends_at <= ?`)
      .all(now) as unknown as ExamSessionRow[];
  }

  async listAllParticipants(): Promise<
    Array<Pick<ParticipantRow, 'id' | 'participant_no' | 'full_name' | 'school_name' | 'active'>>
  > {
    return this.db
      .prepare(`SELECT id, participant_no, full_name, school_name, active FROM participants ORDER BY id ASC`)
      .all() as unknown as Array<
      Pick<ParticipantRow, 'id' | 'participant_no' | 'full_name' | 'school_name' | 'active'>
    >;
  }

  async listAllSessionsWithAnswerCount(): Promise<SessionWithAnswerCount[]> {
    return this.db
      .prepare(
        `
        SELECT s.*, (SELECT COUNT(*) FROM answers a WHERE a.session_id = s.id) AS answered_count
        FROM exam_sessions s
        `
      )
      .all() as unknown as SessionWithAnswerCount[];
  }

  async getParticipantById(
    participantId: number
  ): Promise<Pick<ParticipantRow, 'id' | 'participant_no' | 'full_name' | 'school_name'> | null> {
    const row = this.db
      .prepare(`SELECT id, participant_no, full_name, school_name FROM participants WHERE id = ?`)
      .get(participantId) as
      | Pick<ParticipantRow, 'id' | 'participant_no' | 'full_name' | 'school_name'>
      | undefined;
    return row ?? null;
  }

  async deleteParticipant(participantId: number): Promise<boolean> {
    this.db.prepare('DELETE FROM auth_tokens WHERE participant_id = ?').run(participantId);
    this.db.prepare('DELETE FROM exam_sessions WHERE participant_id = ?').run(participantId);
    const info = this.db.prepare('DELETE FROM participants WHERE id = ?').run(participantId);
    return info.changes > 0;
  }

  async resetExamSession(participantId: number, subject: SubjectId): Promise<void> {
    this.db
      .prepare('DELETE FROM exam_sessions WHERE participant_id = ? AND subject = ?')
      .run(participantId, subject);
  }

  async listSubjectExportRows(subject: SubjectId): Promise<SubjectExportRow[]> {
    return this.db
      .prepare(
        `
        SELECT p.participant_no, p.full_name, p.school_name,
               s.started_at, s.submitted_at, s.score, s.correct_count, s.wrong_count, s.blank_count,
               (SELECT COUNT(*) FROM answers a WHERE a.session_id = s.id) AS answered_count
        FROM participants p
        LEFT JOIN exam_sessions s ON s.participant_id = p.id AND s.subject = ?
        ORDER BY p.id ASC
        `
      )
      .all(subject) as unknown as SubjectExportRow[];
  }
}

class MemoryStore implements CbtStore {
  readonly storage: StorageMode = 'memory';
  readonly persistent = false;

  private nextParticipantId = 1;
  private nextSessionId = 1;
  private participants: ParticipantRow[] = [];
  private sessions: ExamSessionRow[] = [];
  private answers = new Map<string, { session_id: number; question_id: string; answer_json: string; updated_at: number }>();
  private flags = new Set<string>();
  private authTokens = new Map<string, { participant_id: number; expires_at: number }>();
  private adminSessions = new Map<string, number>();
  private settings = new Map<string, string>([
    ['matematika_released', '0'],
    ['bahasa-indonesia_released', '0'],
    ['exam_duration_seconds', '5400'],
    ['question_count', '25'],
    ['admin_password_hash', hashPasswordScrypt('admin123')],
    ['admin_is_default_password', '1'],
  ]);
  private questions: QuestionRow[];

  constructor() {
    this.questions = [...MATEMATIKA_QUESTIONS, ...BAHASA_INDONESIA_QUESTIONS].map((q) => ({
      id: q.id,
      subject: q.subject,
      number: q.number,
      question_type: q.question_type,
      prompt: q.prompt,
      options_json: JSON.stringify(q.options),
      answer_json: JSON.stringify(q.answer),
      explanation: q.explanation,
      active: 1,
    }));
  }

  async close(): Promise<void> {}

  async getSetting(key: string, fallback = ''): Promise<string> {
    return this.settings.get(key) ?? fallback;
  }

  async setSetting(key: string, value: string): Promise<void> {
    this.settings.set(key, value);
  }

  async findOrCreateParticipant(fullName: string, schoolName: string): Promise<ParticipantRow> {
    const existing = this.participants.find(
      (p) =>
        p.active === 1 &&
        p.full_name.trim().toLowerCase() === fullName.toLowerCase() &&
        p.school_name.trim().toLowerCase() === schoolName.toLowerCase()
    );
    if (existing) return existing;

    const id = this.nextParticipantId++;
    const created: ParticipantRow = {
      id,
      participant_no: `TKA-${String(id).padStart(4, '0')}`,
      full_name: fullName,
      school_name: schoolName,
      access_code_hash: hashSha256(crypto.randomBytes(16).toString('hex')),
      active: 1,
    };
    this.participants.push(created);
    return created;
  }

  async createAuthToken(tokenHash: string, participantId: number, expiresAt: number): Promise<void> {
    this.authTokens.set(tokenHash, { participant_id: participantId, expires_at: expiresAt });
  }

  async getParticipantByTokenHash(tokenHash: string, now: number): Promise<ParticipantRow | null> {
    const t = this.authTokens.get(tokenHash);
    if (!t || t.expires_at <= now) return null;
    return this.participants.find((p) => p.id === t.participant_id && p.active === 1) ?? null;
  }

  async deleteAuthToken(tokenHash: string): Promise<void> {
    this.authTokens.delete(tokenHash);
  }

  async createAdminSession(tokenHash: string, expiresAt: number): Promise<void> {
    this.adminSessions.set(tokenHash, expiresAt);
  }

  async hasValidAdminSession(tokenHash: string, now: number): Promise<boolean> {
    const exp = this.adminSessions.get(tokenHash);
    return exp !== undefined && exp > now;
  }

  async deleteAdminSession(tokenHash: string): Promise<void> {
    this.adminSessions.delete(tokenHash);
  }

  async listActiveQuestions(subject: SubjectId): Promise<QuestionRow[]> {
    return this.questions
      .filter((q) => q.subject === subject && q.active === 1)
      .sort((a, b) => a.number - b.number);
  }

  async getActiveQuestion(questionId: string, subject: SubjectId): Promise<QuestionRow | null> {
    return (
      this.questions.find((q) => q.id === questionId && q.subject === subject && q.active === 1) ??
      null
    );
  }

  async countActiveQuestions(subject: SubjectId): Promise<number> {
    return this.questions.filter((q) => q.subject === subject && q.active === 1).length;
  }

  async getExamSession(participantId: number, subject: SubjectId): Promise<ExamSessionRow | null> {
    return (
      this.sessions.find((s) => s.participant_id === participantId && s.subject === subject) ?? null
    );
  }

  async createExamSession(
    participantId: number,
    subject: SubjectId,
    startedAt: number,
    endsAt: number
  ): Promise<ExamSessionRow> {
    const existing = await this.getExamSession(participantId, subject);
    if (existing) return existing;
    const created: ExamSessionRow = {
      id: this.nextSessionId++,
      participant_id: participantId,
      subject,
      started_at: startedAt,
      ends_at: endsAt,
      submitted_at: null,
      score: null,
      correct_count: null,
      wrong_count: null,
      blank_count: null,
    };
    this.sessions.push(created);
    return created;
  }

  async finalizeExamSession(
    sessionId: number,
    submittedAt: number,
    score: number,
    correctCount: number,
    wrongCount: number,
    blankCount: number
  ): Promise<void> {
    const s = this.sessions.find((item) => item.id === sessionId);
    if (s && s.submitted_at === null) {
      s.submitted_at = submittedAt;
      s.score = score;
      s.correct_count = correctCount;
      s.wrong_count = wrongCount;
      s.blank_count = blankCount;
    }
  }

  async getSessionAnswers(
    sessionId: number
  ): Promise<Array<{ question_id: string; answer_json: string; updated_at: number }>> {
    const result: Array<{ question_id: string; answer_json: string; updated_at: number }> = [];
    for (const val of this.answers.values()) {
      if (val.session_id === sessionId) {
        result.push({
          question_id: val.question_id,
          answer_json: val.answer_json,
          updated_at: val.updated_at,
        });
      }
    }
    return result;
  }

  async countSessionAnswers(sessionId: number): Promise<number> {
    let count = 0;
    for (const val of this.answers.values()) {
      if (val.session_id === sessionId) count += 1;
    }
    return count;
  }

  async upsertAnswer(
    sessionId: number,
    questionId: string,
    answerJson: string,
    updatedAt: number
  ): Promise<void> {
    this.answers.set(`${sessionId}:${questionId}`, {
      session_id: sessionId,
      question_id: questionId,
      answer_json: answerJson,
      updated_at: updatedAt,
    });
  }

  async deleteAnswer(sessionId: number, questionId: string): Promise<void> {
    this.answers.delete(`${sessionId}:${questionId}`);
  }

  async getSessionFlags(sessionId: number): Promise<string[]> {
    const prefix = `${sessionId}:`;
    const list: string[] = [];
    for (const key of this.flags) {
      if (key.startsWith(prefix)) list.push(key.slice(prefix.length));
    }
    return list;
  }

  async setFlag(sessionId: number, questionId: string, flagged: boolean): Promise<void> {
    const key = `${sessionId}:${questionId}`;
    if (flagged) this.flags.add(key);
    else this.flags.delete(key);
  }

  async listExpiredSessions(now: number): Promise<ExamSessionRow[]> {
    return this.sessions.filter((s) => s.submitted_at === null && s.ends_at <= now);
  }

  async listAllParticipants(): Promise<
    Array<Pick<ParticipantRow, 'id' | 'participant_no' | 'full_name' | 'school_name' | 'active'>>
  > {
    return this.participants.map((p) => ({
      id: p.id,
      participant_no: p.participant_no,
      full_name: p.full_name,
      school_name: p.school_name,
      active: p.active,
    }));
  }

  async listAllSessionsWithAnswerCount(): Promise<SessionWithAnswerCount[]> {
    const result: SessionWithAnswerCount[] = [];
    for (const s of this.sessions) {
      result.push({
        ...s,
        answered_count: await this.countSessionAnswers(s.id),
      });
    }
    return result;
  }

  async getParticipantById(
    participantId: number
  ): Promise<Pick<ParticipantRow, 'id' | 'participant_no' | 'full_name' | 'school_name'> | null> {
    const p = this.participants.find((item) => item.id === participantId);
    if (!p) return null;
    return {
      id: p.id,
      participant_no: p.participant_no,
      full_name: p.full_name,
      school_name: p.school_name,
    };
  }

  async deleteParticipant(participantId: number): Promise<boolean> {
    const prevLen = this.participants.length;
    this.participants = this.participants.filter((p) => p.id !== participantId);
    if (this.participants.length === prevLen) return false;

    const removedSessionIds = new Set(
      this.sessions.filter((s) => s.participant_id === participantId).map((s) => s.id)
    );
    this.sessions = this.sessions.filter((s) => s.participant_id !== participantId);

    for (const [k, v] of this.answers.entries()) {
      if (removedSessionIds.has(v.session_id)) this.answers.delete(k);
    }
    for (const f of Array.from(this.flags)) {
      const sid = Number(f.split(':')[0]);
      if (removedSessionIds.has(sid)) this.flags.delete(f);
    }
    for (const [t, val] of this.authTokens.entries()) {
      if (val.participant_id === participantId) this.authTokens.delete(t);
    }
    return true;
  }

  async resetExamSession(participantId: number, subject: SubjectId): Promise<void> {
    const session = this.sessions.find(
      (s) => s.participant_id === participantId && s.subject === subject
    );
    if (!session) return;
    this.sessions = this.sessions.filter((s) => s.id !== session.id);
    for (const [k, v] of this.answers.entries()) {
      if (v.session_id === session.id) this.answers.delete(k);
    }
    for (const f of Array.from(this.flags)) {
      if (f.startsWith(`${session.id}:`)) this.flags.delete(f);
    }
  }

  async listSubjectExportRows(subject: SubjectId): Promise<SubjectExportRow[]> {
    const rows: SubjectExportRow[] = [];
    for (const p of this.participants) {
      const s = this.sessions.find((item) => item.participant_id === p.id && item.subject === subject);
      rows.push({
        participant_no: p.participant_no,
        full_name: p.full_name,
        school_name: p.school_name,
        started_at: s?.started_at ?? null,
        submitted_at: s?.submitted_at ?? null,
        score: s?.score ?? null,
        correct_count: s?.correct_count ?? null,
        wrong_count: s?.wrong_count ?? null,
        blank_count: s?.blank_count ?? null,
        answered_count: s ? await this.countSessionAnswers(s.id) : null,
      });
    }
    return rows;
  }
}

let storePromise: Promise<CbtStore> | null = null;
let resolvedStore: CbtStore | null = null;

function isValidPostgresUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return (
      (parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:') &&
      Boolean(parsed.hostname)
    );
  } catch {
    return false;
  }
}

async function initStore(): Promise<CbtStore> {
  const pgUrl =
    process.env.POSTGRES_URL?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    process.env.POSTGRES_PRISMA_URL?.trim() ||
    '';

  if (isValidPostgresUrl(pgUrl)) {
    try {
      const store = await PostgresStore.create(pgUrl);
      resolvedStore = store;
      return store;
    } catch (err) {
      console.warn('PostgreSQL unavailable, falling back to SQLite/Memory:', err);
    }
  } else if (pgUrl) {
    console.warn('Ignoring invalid PostgreSQL connection URL, falling back to SQLite/Memory.');
  }

  try {
    const store = await SqliteStore.create();
    resolvedStore = store;
    return store;
  } catch (err) {
    console.warn('SQLite unavailable, falling back to in-memory store:', err);
    const store = new MemoryStore();
    resolvedStore = store;
    return store;
  }
}

export function getStore(): Promise<CbtStore> {
  if (!storePromise) {
    storePromise = initStore().catch((err) => {
      storePromise = null;
      throw err;
    });
  }
  return storePromise;
}

export async function closeStore(): Promise<void> {
  if (resolvedStore) {
    await resolvedStore.close();
    resolvedStore = null;
  }
  storePromise = null;
}
