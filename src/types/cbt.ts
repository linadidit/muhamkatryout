export type OptionLetter = 'A' | 'B' | 'C' | 'D';

export const OPTION_LETTERS: OptionLetter[] = ['A', 'B', 'C', 'D'];

export const ALL_SUBJECTS_VALUE = 'ALL';

export interface CbtQuestion {
  id: string;
  question: string;
  options: [string, string, string, string];
  correctAnswer: OptionLetter;
  subject: string;
  orderIndex?: number;
  updatedAt?: string;
}

export interface CbtResult {
  id: string;
  studentName: string;
  schoolName: string;
  identityKey: string;
  subject: string;
  score: number;
  correctCount: number;
  wrongCount: number;
  totalQuestions: number;
  submittedAt: string;
}

export interface CbtSettings {
  appTitle?: string;
  durationMinutes: number;
  guruPin?: string;
  defaultSeeded: boolean;
  updatedAt: string;
}

export interface ActiveExamSession {
  id: string;
  studentName: string;
  schoolName: string;
  identityKey: string;
  selectedSubject: string;
  startedAt: number;
  durationMinutes: number;
  answeredCount: number;
  doubtfulCount: number;
  totalQuestions: number;
  status: 'in_progress';
  lastUpdatedAt: string;
}

export interface StudentSession {
  sessionId: string;
  studentName: string;
  schoolName: string;
  identityKey: string;
  selectedSubject: string;
  startedAt: number;
  durationMinutes: number;
  answers: Record<string, OptionLetter>;
  doubtful: Record<string, boolean>;
}

export interface ExamReviewItem {
  questionId: string;
  question: string;
  subject: string;
  options: [string, string, string, string];
  selectedAnswer?: OptionLetter;
  correctAnswer: OptionLetter;
  isCorrect: boolean;
}

export interface CompletedExamPayload {
  result: CbtResult;
  review: ExamReviewItem[];
}

export type AppRoute = '/' | '/exam' | '/result' | '/guru';
