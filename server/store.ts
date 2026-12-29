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
  sessionSecret: string;
  initialQuoteArtifacts: string[];
  candidates: CandidateRecord[];
  questions: ParsedQuestion[];
  attempts: ExamAttemptRecord[];
  surveyResponses: SurveyResponseRecord[];
  surveyReceipts: SurveyReceiptRecord[];
}

export type PersistenceMode = 'remote_kv' | 'local_file' | 'ephemeral_tmp';

const REMOTE_STORE_KEY = 'hnr_avaliacoes_store_v1';
const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DATA_DIR = IS_SERVERLESS
  ? path.resolve('/tmp', 'nr13-data')
  : path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

let memoryStore: StoreData | null = null;
let dirtyForRemote = false;

function getRemoteKvConfig(): { url: string; token: string } | null {
  const url = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const token = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (url && token && /^https?:\/\//i.test(url)) {
    return { url, token };
  }
  return null;
}

export function getPersistenceMode(): PersistenceMode {
  if (getRemoteKvConfig()) return 'remote_kv';
  if (IS_SERVERLESS) return 'ephemeral_tmp';
  return 'local_file';
}

function normalizeLoadedStore(parsed: Partial<StoreData>): { data: StoreData; migrated: boolean } {
  let migrated = false;
  const surveyHashSecret = parsed.surveyHashSecret || (() => {
    migrated = true;
    return crypto.randomBytes(32).toString('hex');
  })();
  const passwordCipherKey = parsed.passwordCipherKey || (() => {
    migrated = true;
    return crypto.randomBytes(32).toString('hex');
  })();
  const sessionSecret = parsed.sessionSecret || (() => {
    migrated = true;
    return crypto.randomBytes(32).toString('hex');
  })();

  const data: StoreData = {
    adminAuth: parsed.adminAuth ?? null,
    surveyHashSecret,
    passwordCipherKey,
    sessionSecret,
    initialQuoteArtifacts: Array.isArray(parsed.initialQuoteArtifacts) ? parsed.initialQuoteArtifacts : [],
    candidates: Array.isArray(parsed.candidates) ? parsed.candidates : [],
    questions: Array.isArray(parsed.questions) ? parsed.questions : [],
    attempts: Array.isArray(parsed.attempts) ? parsed.attempts : [],
    surveyResponses: Array.isArray(parsed.surveyResponses) ? parsed.surveyResponses : [],
    surveyReceipts: Array.isArray(parsed.surveyReceipts) ? parsed.surveyReceipts : [],
  };

  return { data, migrated };
}

function createInitialStore(): StoreData {
  const { questions, quoteArtifactIds } = loadAttachedQuestionBank();
  return {
    adminAuth: null,
    surveyHashSecret: crypto.randomBytes(32).toString('hex'),
    passwordCipherKey: crypto.randomBytes(32).toString('hex'),
    sessionSecret: crypto.randomBytes(32).toString('hex'),
    initialQuoteArtifacts: quoteArtifactIds,
    candidates: [],
    questions,
    attempts: [],
    surveyResponses: [],
    surveyReceipts: [],
  };
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function writeLocalFile(data: StoreData): void {
  try {
    ensureDataDir();
    const tempPath = `${STORE_PATH}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tempPath, STORE_PATH);
  } catch (err) {
    console.error('Aviso: não foi possível persistir store.json em disco:', err);
  }
}

function readLocalFile(): StoreData | null {
  try {
    ensureDataDir();
    if (!fs.existsSync(STORE_PATH)) return null;
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    if (parsed && Array.isArray(parsed.questions) && Array.isArray(parsed.candidates)) {
      const { data, migrated } = normalizeLoadedStore(parsed);
      if (migrated) writeLocalFile(data);
      return data;
    }
  } catch (err) {
    console.error('Falha ao ler store.json local:', err);
  }
  return null;
}

async function fetchRemoteStore(): Promise<StoreData | null> {
  const kv = getRemoteKvConfig();
  if (!kv) return null;
  const res = await fetch(`${kv.url}/get/${encodeURIComponent(REMOTE_STORE_KEY)}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${kv.token}` },
  });
  if (!res.ok) {
    throw new Error(`Falha ao consultar armazenamento remoto (HTTP ${res.status}).`);
  }
  const json = (await res.json()) as { result?: string | null };
  if (!json.result || typeof json.result !== 'string') {
    return null;
  }
  const parsed = JSON.parse(json.result) as Partial<StoreData>;
  if (!parsed || !Array.isArray(parsed.questions) || !Array.isArray(parsed.candidates)) {
    return null;
  }
  const { data } = normalizeLoadedStore(parsed);
  return data;
}

async function pushRemoteStore(data: StoreData): Promise<void> {
  const kv = getRemoteKvConfig();
  if (!kv) return;
  const res = await fetch(`${kv.url}/set/${encodeURIComponent(REMOTE_STORE_KEY)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${kv.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    throw new Error(`Falha ao salvar no armazenamento remoto (HTTP ${res.status}).`);
  }
}

/**
 * Sincroniza memoryStore a partir do banco remoto (Upstash Redis / Vercel KV) quando configurado.
 * Deve ser chamado no início de cada requisição /api/* para garantir consistência entre instâncias e computadores.
 */
export async function refreshStore(): Promise<StoreData> {
  const kv = getRemoteKvConfig();
  if (kv) {
    try {
      const remote = await fetchRemoteStore();
      if (remote) {
        memoryStore = remote;
        dirtyForRemote = false;
        return memoryStore;
      }
      // Primeira inicialização do banco remoto: migra base local existente (se houver) ou cria base inicial com as 100 questões
      const seed = memoryStore || readLocalFile() || createInitialStore();
      memoryStore = seed;
      await pushRemoteStore(seed);
      dirtyForRemote = false;
      return memoryStore;
    } catch (err) {
      console.error('Erro ao sincronizar com armazenamento remoto KV/Redis:', err);
      if (!memoryStore) {
        memoryStore = readLocalFile() || createInitialStore();
      }
      return memoryStore;
    }
  }

  // Modo arquivo local (desenvolvimento / servidor único)
  if (!memoryStore) {
    const local = readLocalFile();
    if (local) {
      memoryStore = local;
    } else {
      memoryStore = createInitialStore();
      writeLocalFile(memoryStore);
    }
  } else if (!IS_SERVERLESS) {
    // Em ambiente local/container persistente, mantém sincronizado caso o arquivo tenha sido atualizado
    const local = readLocalFile();
    if (local) {
      memoryStore = local;
    }
  }
  return memoryStore;
}

export function getStore(): StoreData {
  if (memoryStore) return memoryStore;
  const local = readLocalFile();
  if (local) {
    memoryStore = local;
    return memoryStore;
  }
  memoryStore = createInitialStore();
  writeLocalFile(memoryStore);
  return memoryStore;
}

export function saveStore(data: StoreData): void {
  memoryStore = data;
  dirtyForRemote = Boolean(getRemoteKvConfig());
  writeLocalFile(data);
}

/**
 * Garante que qualquer alteração realizada na requisição atual foi persistida
 * no armazenamento remoto antes de enviar a resposta HTTP (crítico em Vercel Serverless).
 */
export async function flushStore(): Promise<void> {
  if (!dirtyForRemote || !memoryStore) return;
  const kv = getRemoteKvConfig();
  if (!kv) {
    dirtyForRemote = false;
    return;
  }
  await pushRemoteStore(memoryStore);
  dirtyForRemote = false;
}

export function hashAttemptIdForSurvey(attemptId: string): string {
  const store = getStore();
  return crypto
    .createHmac('sha256', store.surveyHashSecret)
    .update(attemptId)
    .digest('hex');
}
