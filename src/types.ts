export type SubjectId = 'matematika' | 'bahasa-indonesia';

export type QuestionType = 'PG' | 'PGK-MCMA' | 'PGK-KATEGORI';

export interface Participant {
  id: number;
  participantNo: string;
  fullName: string;
  schoolName: string;
}

export interface SubjectSummary {
  id: SubjectId;
  title: string;
  description: string;
  questionCount: number;
  durationSeconds: number;
  released: boolean;
  status: 'not_started' | 'in_progress' | 'submitted';
  answeredCount: number;
  startedAt: number | null;
  endsAt: number | null;
  submittedAt: number | null;
  score: number | null;
}

export interface QuestionOption {
  id: string;
  text: string;
}

export interface ExamQuestion {
  id: string;
  subject: SubjectId;
  number: number;
  questionType: QuestionType;
  prompt: string;
  options: QuestionOption[];
}

export interface ExamStateResponse {
  session: {
    id: number;
    subject: SubjectId;
    startedAt: number;
    endsAt: number;
    submittedAt: number | null;
  };
  serverNow: number;
  questions: ExamQuestion[];
  answers: Record<string, unknown>;
  flagged: string[];
}

export interface ResultReviewItem {
  id: string;
  number: number;
  questionType: QuestionType;
  prompt: string;
  options: QuestionOption[];
  userAnswer: unknown;
  correctAnswer: unknown;
  isCorrect: boolean;
  isBlank: boolean;
  explanation: string;
}

export interface ExamResultResponse {
  subject: SubjectId;
  title: string;
  participant: {
    participantNo: string;
    fullName: string;
    schoolName: string;
  };
  startedAt: number;
  submittedAt: number;
  score: number;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  released: boolean;
  reviewItems: ResultReviewItem[];
}

export interface AdminSubjectProgress {
  status: 'not_started' | 'in_progress' | 'submitted';
  answeredCount: number;
  totalQuestions: number;
  score: number | null;
  correctCount: number | null;
  wrongCount: number | null;
  blankCount: number | null;
  startedAt: number | null;
  submittedAt: number | null;
}

export interface AdminParticipantRow {
  id: number;
  participantNo: string;
  fullName: string;
  schoolName: string;
  active: boolean;
  matematika: AdminSubjectProgress;
  bahasaIndonesia: AdminSubjectProgress;
}

export interface AdminDashboardData {
  participants: AdminParticipantRow[];
  settings: {
    matematikaReleased: boolean;
    bahasaIndonesiaReleased: boolean;
    examDurationSeconds: number;
    questionCounts: {
      matematika: number;
      bahasaIndonesia: number;
    };
  };
  serverNow: number;
}

export interface AdminQuestionItem {
  id: string;
  number: number;
  questionType: QuestionType;
  prompt: string;
  options: QuestionOption[];
  answer: unknown;
  explanation: string;
}

export interface AdminParticipantSubjectDetail {
  subject: SubjectId;
  title: string;
  status: 'not_started' | 'in_progress' | 'submitted';
  startedAt: number | null;
  endsAt: number | null;
  submittedAt: number | null;
  score: number | null;
  correctCount: number | null;
  wrongCount: number | null;
  blankCount: number | null;
  answeredCount: number;
  totalQuestions: number;
  items: ResultReviewItem[];
}

export interface AdminParticipantDetailResponse {
  participant: Participant;
  matematika: AdminParticipantSubjectDetail;
  bahasaIndonesia: AdminParticipantSubjectDetail;
  serverNow: number;
}
