import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const defaultDbPath = path.resolve(process.cwd(), 'data', 'muhamka-tka.db');
const dbPath = process.env.DB_PATH
  ? path.resolve(process.cwd(), process.env.DB_PATH)
  : defaultDbPath;

const dbDir = path.dirname(dbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

export const db = new DatabaseSync(dbPath);

export function closeDatabase(): void {
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    db.close();
  } catch {
    // ignore if already closed
  }
}

export function initDatabase(): void {
  db.exec(`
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
}
