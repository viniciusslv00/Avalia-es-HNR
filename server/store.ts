import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadAttachedQuestionBank } from './questionBankLoader.ts';
import type { OptionKey, ParsedQuestion } from './validation.ts';

export interface CandidateRecord {
  id: string;
  fullName: string;
  cpf: string;
  passwordHash: string;
  passwordSalt: string;
  passwordEncrypted?: string;
  passwordVersion: number;
  allowedAttempts: number;
  failedLoginCount: number;
  lockedUntil: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AttemptQuestionOrder {
  questionId: string;
  // Mapeia alternativa exibida (0=A, 1=B, 2=C, 3=D) -> chave original do banco
  optionOrder: OptionKey[];
}

export interface ExamAttemptRecord {
  id: string;
  candidateId: string;
  attemptNumber: number;
  status: 'in_progress' | 'completed';
  questionOrder: AttemptQuestionOrder[];
  // Respostas salvas pela chave exibida ('A'|'B'|'C'|'D') para retomada idêntica
  answers: Record<string, OptionKey>;
  score: number | null;
  correctCount: number | null;
  totalQuestions: number;
  passed: boolean | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface SurveyResponseRecord {
  id: string;
  clarity: number;
  adequacy: number;
  usability: number;
  timePace: number;
  environment: number;
  leadershipSupport: number;
  workUtility: number;
  comment: string;
  // Apenas data (sem hora/minuto) para preservar o anonimato mesmo em análise temporal
  submittedDate: string;
}

export interface SurveyReceiptRecord {
  attemptIdHash: string;
  submittedDate: string;
}

export interface AdminAuthRecord {
  passwordHash: string;
  passwordSalt: string;
  updatedAt: string;
}

export interface StoreData {
  adminAuth: AdminAuthRecord | null;
  surveyHashSecret: string;
  passwordCipherKey: string;
  initialQuoteArtifacts: string[];
  candidates: CandidateRecord[];
  questions: ParsedQuestion[];
  attempts: ExamAttemptRecord[];
  surveyResponses: SurveyResponseRecord[];
  surveyReceipts: SurveyReceiptRecord[];
}

const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DATA_DIR = IS_SERVERLESS
  ? path.resolve('/tmp', 'nr13-data')
  : path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

let memoryStore: StoreData | null = null;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function getStore(): StoreData {
  if (memoryStore) return memoryStore;

  try {
    ensureDataDir();
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as StoreData;
      if (parsed && Array.isArray(parsed.questions) && Array.isArray(parsed.candidates)) {
        memoryStore = {
          adminAuth: parsed.adminAuth ?? null,
          surveyHashSecret: parsed.surveyHashSecret || crypto.randomBytes(32).toString('hex'),
          passwordCipherKey: parsed.passwordCipherKey || crypto.randomBytes(32).toString('hex'),
          initialQuoteArtifacts: Array.isArray(parsed.initialQuoteArtifacts) ? parsed.initialQuoteArtifacts : [],
          candidates: parsed.candidates || [],
          questions: parsed.questions || [],
          attempts: parsed.attempts || [],
          surveyResponses: parsed.surveyResponses || [],
          surveyReceipts: parsed.surveyReceipts || [],
        };
        if (!parsed.passwordCipherKey) {
          saveStore(memoryStore);
        }
        return memoryStore;
      }
    }
  } catch (err) {
    console.error('Falha ao ler store.json, recriando base inicial a partir do anexo:', err);
  }

  const { questions, quoteArtifactIds } = loadAttachedQuestionBank();
  memoryStore = {
    adminAuth: null,
    surveyHashSecret: crypto.randomBytes(32).toString('hex'),
    passwordCipherKey: crypto.randomBytes(32).toString('hex'),
    initialQuoteArtifacts: quoteArtifactIds,
    candidates: [],
    questions,
    attempts: [],
    surveyResponses: [],
    surveyReceipts: [],
  };
  saveStore(memoryStore);
  return memoryStore;
}

export function saveStore(data: StoreData): void {
  memoryStore = data;
  try {
    ensureDataDir();
    const tempPath = `${STORE_PATH}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tempPath, STORE_PATH);
  } catch (err) {
    console.error('Aviso: não foi possível persistir store.json em disco:', err);
  }
}

export function hashAttemptIdForSurvey(attemptId: string): string {
  const store = getStore();
  return crypto
    .createHmac('sha256', store.surveyHashSecret)
    .update(attemptId)
    .digest('hex');
}
