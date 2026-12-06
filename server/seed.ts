import crypto from 'node:crypto';
import {
  BAHASA_INDONESIA_QUESTIONS,
  MATEMATIKA_QUESTIONS,
} from '../src/data/questionBank.ts';
import { db } from './db.ts';

export function hashSha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function seedDatabase(): void {
  // Seed default admin password ('admin123') only if not yet configured
  const existingAdminPwd = db
    .prepare(`SELECT value FROM settings WHERE key = 'admin_password_hash'`)
    .get() as { value: string } | undefined;

  if (!existingAdminPwd) {
    db.prepare(`INSERT OR IGNORE INTO settings(key, value) VALUES ('admin_password_hash', ?)`).run(
      hashPasswordScrypt('admin123')
    );
    db.prepare(`INSERT OR IGNORE INTO settings(key, value) VALUES ('admin_is_default_password', '1')`).run();
  }

  const insertQuestion = db.prepare(`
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
