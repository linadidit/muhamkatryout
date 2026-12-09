export type OptionLetter = 'A' | 'B' | 'C' | 'D';

export const OPTION_LETTERS: OptionLetter[] = ['A', 'B', 'C', 'D'];

export const ALL_SUBJECTS_VALUE = 'ALL';

export type EducationLevel = 'SD/MI' | 'SMP/MTs';

export const EDUCATION_LEVELS: EducationLevel[] = ['SD/MI', 'SMP/MTs'];

export function normalizeEducationLevel(level?: string | null): EducationLevel {
  return level === 'SMP/MTs' ? 'SMP/MTs' : 'SD/MI';
}

export type QuestionType =
  | 'multiple_choice'
  | 'multiple_response'
  | 'true_false_table';

export type TrueFalseValue = 'Benar' | 'Salah';

export interface TrueFalseStatement {
  label: string;
  text: string;
  textHtml?: string;
  correctAnswer: TrueFalseValue;
}

export interface CbtQuestion {
  id: string;
  level?: EducationLevel;
  question: string;
  questionHtml?: string;
  questionType?: QuestionType;
  options: [string, string, string, string];
  optionsHtml?: [string, string, string, string];
  correctAnswer: OptionLetter;
  correctAnswers?: OptionLetter[];
  statements?: TrueFalseStatement[];
  subject: string;
  orderIndex?: number;
  updatedAt?: string;
}

export interface CbtResult {
  id: string;
  level?: EducationLevel;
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
  heroImageUrl?: string;
  defaultSeeded: boolean;
  mathPackVersion?: number;
  updatedAt: string;
}

export interface ActiveExamSession {
  id: string;
  level?: EducationLevel;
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
  level?: EducationLevel;
  studentName: string;
  schoolName: string;
  identityKey: string;
  selectedSubject: string;
  startedAt: number;
  durationMinutes: number;
  answers: Record<string, OptionLetter>;
  multiAnswers?: Record<string, OptionLetter[]>;
  trueFalseAnswers?: Record<string, Record<number, TrueFalseValue>>;
  doubtful: Record<string, boolean>;
}

export interface ExamReviewItem {
  questionId: string;
  level?: EducationLevel;
  question: string;
  questionHtml?: string;
  questionType?: QuestionType;
  subject: string;
  options: [string, string, string, string];
  optionsHtml?: [string, string, string, string];
  selectedAnswer?: OptionLetter;
  selectedAnswers?: OptionLetter[];
  correctAnswer: OptionLetter;
  correctAnswers?: OptionLetter[];
  statements?: TrueFalseStatement[];
  selectedTrueFalse?: Record<number, TrueFalseValue>;
  isCorrect: boolean;
}

export interface StudentCompletionReceipt {
  id: string;
  level?: EducationLevel;
  studentName: string;
  schoolName: string;
  subject: string;
  totalQuestions: number;
  submittedAt: string;
}

export interface CompletedExamPayload {
  receipt?: StudentCompletionReceipt;
  result?: Partial<CbtResult> &
    Pick<
      CbtResult,
      'studentName' | 'schoolName' | 'subject' | 'totalQuestions' | 'submittedAt'
    >;
}

export type AppRoute = '/' | '/exam' | '/result' | '/guru';
