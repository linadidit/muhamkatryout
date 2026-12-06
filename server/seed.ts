import crypto from 'node:crypto';
import {
  BAHASA_INDONESIA_QUESTIONS,
  INITIAL_PARTICIPANTS,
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

  const insertParticipant = db.prepare(`
    INSERT OR IGNORE INTO participants(participant_no, full_name, school_name, access_code_hash, active)
    VALUES (?, ?, ?, ?, 1)
  `);

  const demoRow = db.prepare(`SELECT id FROM participants WHERE participant_no = 'DEMO001'`).get() as
    | { id: number }
    | undefined;
  if (demoRow) {
    db.prepare(`DELETE FROM exam_sessions WHERE participant_id = ?`).run(demoRow.id);
    db.prepare(`DELETE FROM auth_tokens WHERE participant_id = ?`).run(demoRow.id);
    db.prepare(`DELETE FROM participants WHERE id = ?`).run(demoRow.id);
  }

  for (const p of INITIAL_PARTICIPANTS) {
    insertParticipant.run(p.participantNo, p.fullName, p.schoolName, hashSha256(p.defaultCode));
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

  const sessionCountRow = db
    .prepare(`SELECT COUNT(*) AS count FROM exam_sessions`)
    .get() as { count: number };
  if (sessionCountRow.count === 0) {
    const now = Date.now();
    const getParticipant = db.prepare(`SELECT id FROM participants WHERE participant_no = ?`);
    const p2 = getParticipant.get('2026002') as { id: number } | undefined;
    const p3 = getParticipant.get('2026003') as { id: number } | undefined;
    const p4 = getParticipant.get('2026004') as { id: number } | undefined;

    const insertSession = db.prepare(`
      INSERT OR IGNORE INTO exam_sessions(participant_id, subject, started_at, ends_at, submitted_at, score, correct_count, wrong_count, blank_count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    if (p2) {
      insertSession.run(p2.id, 'matematika', now - 7200_000, now - 1800_000, now - 2400_000, 88.0, 22, 3, 0);
      insertSession.run(p2.id, 'bahasa-indonesia', now - 14000_000, now - 8600_000, now - 9500_000, 92.0, 23, 2, 0);
    }

    if (p3) {
      const res = insertSession.run(
        p3.id,
        'matematika',
        now - 1200_000,
        now + 4200_000,
        null,
        null,
        null,
        null,
        null
      );
      const sessionId = Number(res.lastInsertRowid);
      const insertAns = db.prepare(`
        INSERT OR IGNORE INTO answers(session_id, question_id, answer_json, updated_at)
        VALUES (?, ?, ?, ?)
      `);
      for (let i = 1; i <= 8; i++) {
        const q = MATEMATIKA_QUESTIONS[i - 1];
        if (q) {
          insertAns.run(sessionId, q.id, JSON.stringify(q.answer), now - 600_000);
        }
      }
    }

    if (p4) {
      insertSession.run(p4.id, 'matematika', now - 6000_000, now - 600_000, now - 1200_000, 76.0, 19, 5, 1);
    }
  }
}
