export type OptionKey = 'A' | 'B' | 'C' | 'D';

export interface AdminAuthStatus {
  envConfigured: boolean;
  needsSetup: boolean;
  minPasswordLength: number;
  googleAuthEnabled: boolean;
  allowedGoogleDomain: string;
}

export interface AdminOverview {
  totalCandidates: number;
  notStarted: number;
  inProgress: number;
  completedUsers: number;
  passedCount: number;
  completedAttemptsTotal: number;
  averageScore: number | null;
  approvalRate: number | null;
  totalQuestions: number;
  bankBelowMinimum: boolean;
  surveyResponsesCount: number;
  surveyUnlocked: boolean;
  surveyThreshold: number;
  adminPasswordFromEnv: boolean;
  persistenceMode: 'remote_kv' | 'local_file' | 'ephemeral_tmp';
  adminEmail?: string | null;
}

export interface AttemptHistoryItem {
  id?: string;
  attemptNumber: number;
  status?: 'in_progress' | 'completed';
  score?: number | null;
  correctCount?: number | null;
  totalQuestions: number;
  passed?: boolean | null;
  startedAt: string;
  finishedAt: string | null;
  surveySubmitted?: boolean;
}

export interface AdminCandidateRow {
  id: string;
  fullName: string;
  cpfObscured: string;
  password: string | null;
  status: 'nao_iniciou' | 'em_andamento' | 'concluiu';
  latestScore: number | null;
  latestPassed: boolean | null;
  lastDate: string | null;
  attemptsCount: number;
  completedAttemptsCount: number;
  allowedAttempts: number;
  canAllowRetake: boolean;
  isLocked: boolean;
  lockedUntil: string | null;
  history: AttemptHistoryItem[];
  createdAt: string;
}

export interface BankDiagnostics {
  totalQuestions: number;
  belowMinimum: boolean;
  minimumRequired: number;
  missingAnswerKeys: string[];
  duplicateIds: string[];
  duplicateTexts: string[];
  nearDuplicates: { idA: string; idB: string; similarity: number }[];
  quoteArtifacts: string[];
  correctDistribution: Record<OptionKey, number>;
}

export interface AdminQuestionItem {
  id: string;
  text: string;
  options: Record<OptionKey, string>;
  correct: OptionKey;
  updatedAt: string;
}

export interface AdminSurveyResponse {
  totalResponses: number;
  threshold: number;
  unlocked: boolean;
  averages: {
    clarity: number;
    adequacy: number;
    usability: number;
    timePace: number;
    environment: number;
    leadershipSupport: number;
    workUtility: number;
  } | null;
  overallAverage: number | null;
  comments: { id: string; text: string; date: string }[] | null;
}

export interface ExamPublicOption {
  displayKey: OptionKey;
  text: string;
}

export interface ExamPublicQuestion {
  index: number;
  questionId: string;
  text: string;
  options: ExamPublicOption[];
}

export interface ActiveAttempt {
  id: string;
  attemptNumber: number;
  startedAt: string;
  totalQuestions: number;
  questions: ExamPublicQuestion[];
  answers: Record<string, OptionKey>;
}

export interface CandidateState {
  profile: {
    fullName: string;
    cpfObscured: string;
  };
  examConfig: {
    questionCount: number;
    passingScore: number;
    availableQuestions: number;
    canStartExam: boolean;
  };
  allowedAttempts: number;
  attemptsUsed: number;
  attemptsRemaining: number;
  activeAttempt: ActiveAttempt | null;
  pendingSurveyAttemptId: string | null;
  history: AttemptHistoryItem[];
}

export interface AttemptReviewQuestion {
  index: number;
  questionId: string;
  text: string;
  options: ExamPublicOption[];
  selectedKey: OptionKey | null;
  correctKey: OptionKey;
  isCorrect: boolean;
}

export interface AttemptReviewResponse {
  attemptId: string;
  attemptNumber: number;
  score: number;
  correctCount: number;
  totalQuestions: number;
  passed: boolean;
  passingScore: number;
  finishedAt: string | null;
  questions: AttemptReviewQuestion[];
}

export const SURVEY_CRITERIA = [
  {
    key: 'clarity',
    label: 'Clareza do conteúdo',
    description: 'As informações e orientações da avaliação foram apresentadas de forma compreensível.',
  },
  {
    key: 'adequacy',
    label: 'Adequação das questões',
    description: 'As perguntas correspondem ao conteúdo técnico e à rotina de operação de caldeiras (NR-13).',
  },
  {
    key: 'usability',
    label: 'Facilidade de uso do sistema',
    description: 'Navegar entre questões, marcar alternativas e concluir a prova foi simples e direto.',
  },
  {
    key: 'timePace',
    label: 'Tempo disponível e ritmo',
    description: 'O ritmo para leitura e resposta das 20 questões foi confortável.',
  },
  {
    key: 'environment',
    label: 'Condições para fazer a prova',
    description: 'Ambiente adequado, sem interrupções ou pressão indevida durante a realização.',
  },
  {
    key: 'leadershipSupport',
    label: 'Apoio recebido da liderança',
    description: 'Suporte e organização oferecidos pela gestão para que você participasse da avaliação.',
  },
  {
    key: 'workUtility',
    label: 'Utilidade para identificar e prevenir riscos',
    description: 'A avaliação ajuda a reforçar práticas de segurança e prevenção de riscos no trabalho.',
  },
] as const;
