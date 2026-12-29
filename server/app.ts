import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import {
  clearAdminSessionCookie,
  requireAdmin,
  requireCandidate,
  setAdminSessionCookie,
  signSessionToken,
  type AuthedRequest,
} from './auth.ts';
import {
  ALLOWED_ADMIN_DOMAIN,
  verifyFirebaseGoogleIdToken,
} from './firebaseToken.ts';
import {
  analyzeQuestionBank,
  loadAttachedQuestionBank,
} from './questionBankLoader.ts';
import {
  flushStore,
  getPersistenceMode,
  getStore,
  hashAttemptIdForSurvey,
  refreshStore,
  saveStore,
  type AttemptQuestionOrder,
  type CandidateRecord,
  type ExamAttemptRecord,
  type SurveyResponseRecord,
} from './store.ts';
import {
  decryptPassword,
  encryptPassword,
  escapeCsvCell,
  formatCpf,
  generateSecurePassword,
  hashPassword,
  isValidCpf,
  isValidId,
  normalizeCpf,
  obscureCpf,
  OPTION_KEYS,
  parseQuestionsCsv,
  safeEqualString,
  shuffleArray,
  verifyPassword,
  type OptionKey,
} from './validation.ts';

const EXAM_QUESTION_COUNT = 20;
const PASSING_SCORE = 70;
const MAX_LOGIN_FAILURES = 5;
const CANDIDATE_LOCK_MS = 15 * 60 * 1000; // 15 minutos
const ADMIN_LOCK_MS = 5 * 60 * 1000; // 5 minutos
const SURVEY_MIN_RESPONSES = 5;

const adminLockouts = new Map<string, { failures: number; lockedUntil: number }>();
const unknownCpfLockouts = new Map<string, { failures: number; lockedUntil: number }>();

function getClientKey(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const rawIp = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim()
      : req.socket.remoteAddress || 'unknown';
  return crypto.createHash('sha256').update(rawIp).digest('hex').slice(0, 24);
}

function getEnvAdminPassword(): string {
  return (process.env.ADMIN_PASSWORD || '').trim();
}

function isAdminConfigured(): { envConfigured: boolean; hasFallbackHash: boolean } {
  const store = getStore();
  return {
    envConfigured: getEnvAdminPassword().length > 0,
    hasFallbackHash: Boolean(store.adminAuth?.passwordHash && store.adminAuth?.passwordSalt),
  };
}

function getCandidateStatus(candidate: CandidateRecord, attempts: ExamAttemptRecord[]) {
  const mine = attempts
    .filter((a) => a.candidateId === candidate.id)
    .sort((a, b) => a.attemptNumber - b.attemptNumber);
  const active = mine.find((a) => a.status === 'in_progress') || null;
  const completed = mine.filter((a) => a.status === 'completed');
  const latestCompleted = completed.length > 0 ? completed[completed.length - 1] : null;
  const lastActivity = active
    ? active.startedAt
    : latestCompleted
      ? latestCompleted.finishedAt || latestCompleted.startedAt
      : null;

  let status: 'nao_iniciou' | 'em_andamento' | 'concluiu' = 'nao_iniciou';
  if (active) {
    status = 'em_andamento';
  } else if (completed.length > 0) {
    status = 'concluiu';
  }

  return {
    mine,
    active,
    completed,
    latestCompleted,
    lastActivity,
    status,
  };
}

function buildPublicAttemptQuestions(
  attempt: ExamAttemptRecord,
  questionMap: Map<string, { id: string; text: string; options: Record<OptionKey, string> }>
) {
  return attempt.questionOrder.map((entry, idx) => {
    const q = questionMap.get(entry.questionId);
    const options = entry.optionOrder.map((origKey, optIdx) => ({
      displayKey: OPTION_KEYS[optIdx],
      text: q?.options[origKey] || 'Alternativa indisponível',
    }));
    return {
      index: idx + 1,
      questionId: entry.questionId,
      text: q?.text || 'Questão indisponível',
      options,
    };
  });
}

function isValidRating(val: unknown): val is number {
  return typeof val === 'number' && Number.isInteger(val) && val >= 1 && val <= 5;
}


export function createApiApp() {
  // Inicializa e garante a carga do banco anexado na memória/disco antes do primeiro request
  getStore();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    // Bloqueia acesso HTTP direto a arquivos internos do servidor e ao arquivo bruto do gabarito
    let normalizedPath = '';
    try {
      normalizedPath = path.posix.normalize(decodeURIComponent(req.path || '')).toLowerCase();
    } catch {
      res.status(400).end();
      return;
    }
    if (
      normalizedPath === '/data' ||
      normalizedPath.startsWith('/data/') ||
      normalizedPath === '/server' ||
      normalizedPath.startsWith('/server/') ||
      normalizedPath.startsWith('/server.ts') ||
      normalizedPath.startsWith('/.env') ||
      normalizedPath.startsWith('/firestore.rules') ||
      normalizedPath.startsWith('/firebase-blueprint.json') ||
      normalizedPath.startsWith('/security_spec.md') ||
      normalizedPath.startsWith('/package.json') ||
      normalizedPath.startsWith('/package-lock.json') ||
      normalizedPath.startsWith('/public/') ||
      normalizedPath.startsWith('/assets/aistudio/') ||
      normalizedPath.startsWith('/@fs/')
    ) {
      res.status(404).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  // Sincroniza o banco compartilhado (Upstash Redis / Vercel KV quando configurado) antes de cada rota /api
  app.use('/api', (req, res, next) => {
    refreshStore()
      .then(() => next())
      .catch((err) => {
        console.error('Erro ao sincronizar dados:', err);
        res.status(503).json({ error: 'Armazenamento temporariamente indisponível. Tente novamente.' });
      });
  });

  // Healthcheck
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, persistenceMode: getPersistenceMode() });
  });

  // =========================================================
  // AUTENTICAÇÃO DO ADMINISTRADOR
  // =========================================================
  app.get('/api/admin/auth-status', (_req, res) => {
    const { envConfigured, hasFallbackHash } = isAdminConfigured();
    res.json({
      envConfigured,
      needsSetup: !envConfigured && !hasFallbackHash,
      minPasswordLength: 8,
      googleAuthEnabled: true,
      allowedGoogleDomain: ALLOWED_ADMIN_DOMAIN,
    });
  });

  // Login administrativo via conta Google verificada (@hnrengenharia.com)
  app.post('/api/admin/google-login', async (req, res) => {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    const verified = await verifyFirebaseGoogleIdToken(idToken);
    if (!verified.ok) {
      res.status(verified.status).json({ error: verified.error });
      return;
    }

    const token = signSessionToken({
      role: 'admin',
      sub: `google:${verified.uid}`,
      email: verified.email,
    });
    setAdminSessionCookie(req, res, token);
    res.json({
      token,
      email: verified.email,
      name: verified.name,
    });
  });

  // Verifica sessão administrativa ativa via cookie HttpOnly ou Bearer token
  app.get('/api/admin/session', requireAdmin, (req: AuthedRequest, res: Response) => {
    const refreshedToken = signSessionToken({
      role: 'admin',
      sub: req.session!.sub,
      ...(req.session?.email ? { email: req.session.email } : {}),
    });
    setAdminSessionCookie(req, res, refreshedToken);
    res.json({
      ok: true,
      token: refreshedToken,
      email: req.session?.email ?? null,
    });
  });

  app.post('/api/admin/logout', (req, res) => {
    clearAdminSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Primeiro acesso atômico: só funciona se ADMIN_PASSWORD estiver vazia E nenhum hash admin existir
  app.post('/api/admin/setup', async (req, res) => {
    try {
      const { envConfigured, hasFallbackHash } = isAdminConfigured();
      if (envConfigured || hasFallbackHash) {
        res.status(403).json({
          error: 'A senha administrativa já está configurada.',
        });
        return;
      }

      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const confirmPassword =
        typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

      if (password.length < 8 || password.length > 128) {
        res.status(400).json({ error: 'A senha deve ter entre 8 e 128 caracteres.' });
        return;
      }
      if (password !== confirmPassword) {
        res.status(400).json({ error: 'A confirmação da senha não confere.' });
        return;
      }

      const store = getStore();
      const { hash, salt } = hashPassword(password);
      store.adminAuth = {
        passwordHash: hash,
        passwordSalt: salt,
        updatedAt: new Date().toISOString(),
      };
      saveStore(store);
      await flushStore();

      const token = signSessionToken({ role: 'admin', sub: 'admin' });
      setAdminSessionCookie(req, res, token);
      res.status(201).json({ token });
    } catch (err) {
      console.error('Erro ao salvar senha administrativa:', err);
      res.status(500).json({ error: 'Falha ao persistir a senha administrativa.' });
    }
  });

  app.post('/api/admin/login', (req, res) => {
    const key = getClientKey(req);
    const now = Date.now();
    const lock = adminLockouts.get(key);
    if (lock && lock.lockedUntil > now) {
      const remainingSeconds = Math.ceil((lock.lockedUntil - now) / 1000);
      res.status(429).json({
        error: `Muitas tentativas incorretas. Aguarde ${Math.ceil(remainingSeconds / 60)} min para tentar novamente.`,
        remainingSeconds,
      });
      return;
    }

    const { envConfigured, hasFallbackHash } = isAdminConfigured();
    if (!envConfigured && !hasFallbackHash) {
      res.status(409).json({
        error: 'Configure a senha administrativa antes de entrar.',
        needsSetup: true,
      });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const envPwd = getEnvAdminPassword();
    const store = getStore();

    let valid = false;
    if (envConfigured) {
      // Variável de ambiente ADMIN_PASSWORD sempre tem prioridade
      valid = safeEqualString(password, envPwd);
    } else if (store.adminAuth) {
      valid = verifyPassword(password, store.adminAuth.passwordHash, store.adminAuth.passwordSalt);
    }

    if (!valid) {
      const current = adminLockouts.get(key) || { failures: 0, lockedUntil: 0 };
      const nextFailures = current.failures + 1;
      if (nextFailures >= MAX_LOGIN_FAILURES) {
        adminLockouts.set(key, { failures: 0, lockedUntil: now + ADMIN_LOCK_MS });
        res.status(429).json({
          error: 'Acesso temporariamente bloqueado por 5 minutos após 5 tentativas incorretas.',
          remainingSeconds: Math.ceil(ADMIN_LOCK_MS / 1000),
        });
        return;
      }
      adminLockouts.set(key, { failures: nextFailures, lockedUntil: 0 });
      res.status(401).json({
        error: `Senha incorreta. Tentativas restantes antes do bloqueio: ${MAX_LOGIN_FAILURES - nextFailures}.`,
      });
      return;
    }

    adminLockouts.delete(key);
    const token = signSessionToken({ role: 'admin', sub: 'admin' });
    setAdminSessionCookie(req, res, token);
    res.json({ token, envConfigured });
  });

  // =========================================================
  // ROTAS PROTEGIDAS DO PAINEL ADMINISTRATIVO
  // =========================================================
  app.get('/api/admin/overview', requireAdmin, (req: AuthedRequest, res: Response) => {
    const store = getStore();
    let notStarted = 0;
    let inProgress = 0;
    let completedUsers = 0;
    let passedCount = 0;
    let scoreSum = 0;
    let completedAttemptsTotal = 0;

    for (const c of store.candidates) {
      const info = getCandidateStatus(c, store.attempts);
      if (info.status === 'nao_iniciou') notStarted++;
      else if (info.status === 'em_andamento') inProgress++;
      else completedUsers++;

      if (info.latestCompleted && typeof info.latestCompleted.score === 'number') {
        scoreSum += info.latestCompleted.score;
        if (info.latestCompleted.passed) passedCount++;
      }
      completedAttemptsTotal += info.completed.length;
    }

    const totalResponses = store.surveyResponses.length;
    const { envConfigured } = isAdminConfigured();

    res.json({
      totalCandidates: store.candidates.length,
      notStarted,
      inProgress,
      completedUsers,
      passedCount,
      completedAttemptsTotal,
      averageScore:
        completedUsers > 0 ? Number((scoreSum / completedUsers).toFixed(1)) : null,
      approvalRate:
        completedUsers > 0 ? Number(((passedCount / completedUsers) * 100).toFixed(1)) : null,
      totalQuestions: store.questions.length,
      bankBelowMinimum: store.questions.length < EXAM_QUESTION_COUNT,
      surveyResponsesCount: totalResponses,
      surveyUnlocked: totalResponses >= SURVEY_MIN_RESPONSES,
      surveyThreshold: SURVEY_MIN_RESPONSES,
      adminPasswordFromEnv: envConfigured,
      persistenceMode: getPersistenceMode(),
      adminEmail: req.session?.email ?? null,
    });
  });

  app.get('/api/admin/candidates', requireAdmin, (req, res) => {
    const store = getStore();
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const searchDigits = normalizeCpf(search);
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
    const now = Date.now();

    const rows = store.candidates
      .map((c) => {
        const info = getCandidateStatus(c, store.attempts);
        const locked = Boolean(c.lockedUntil && new Date(c.lockedUntil).getTime() > now);
        return {
          id: c.id,
          fullName: c.fullName,
          cpfObscured: obscureCpf(c.cpf),
          password: decryptPassword(c.passwordEncrypted, store.passwordCipherKey),
          _cpfDigits: c.cpf,
          status: info.status,
          latestScore: info.latestCompleted?.score ?? null,
          latestPassed: info.latestCompleted?.passed ?? null,
          lastDate: info.lastActivity,
          attemptsCount: info.mine.length,
          completedAttemptsCount: info.completed.length,
          allowedAttempts: c.allowedAttempts,
          canAllowRetake: !info.active && info.mine.length >= c.allowedAttempts,
          isLocked: locked,
          lockedUntil: locked ? c.lockedUntil : null,
          history: info.mine.map((a) => ({
            attemptNumber: a.attemptNumber,
            status: a.status,
            score: a.score,
            correctCount: a.correctCount,
            totalQuestions: a.totalQuestions,
            passed: a.passed,
            startedAt: a.startedAt,
            finishedAt: a.finishedAt,
          })),
          createdAt: c.createdAt,
        };
      })
      .filter((row) => {
        if (statusFilter !== 'all' && row.status !== statusFilter) return false;
        if (!search) return true;
        if (row.fullName.toLowerCase().includes(search)) return true;
        if (searchDigits.length >= 3 && row._cpfDigits.includes(searchDigits)) return true;
        return false;
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR'))
      .map(({ _cpfDigits: _removed, ...rest }) => rest);

    res.json({ candidates: rows });
  });

  app.get('/api/admin/candidates/:id', requireAdmin, (req, res) => {
    const id = req.params.id;
    if (!isValidId(id)) {
      res.status(400).json({ error: 'Identificador inválido.' });
      return;
    }
    const store = getStore();
    const candidate = store.candidates.find((c) => c.id === id);
    if (!candidate) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }
    res.json({
      id: candidate.id,
      fullName: candidate.fullName,
      cpfFormatted: formatCpf(candidate.cpf),
    });
  });

  app.post('/api/admin/candidates', requireAdmin, async (req, res) => {
    try {
      const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim().replace(/\s+/g, ' ') : '';
      const cpfDigits = normalizeCpf(typeof req.body?.cpf === 'string' ? req.body.cpf : '');

      if (fullName.length < 3 || fullName.length > 160) {
        res.status(400).json({ error: 'Informe o nome completo (mínimo de 3 caracteres).' });
        return;
      }
      if (!isValidCpf(cpfDigits)) {
        res.status(400).json({ error: 'CPF inválido. Verifique os dígitos verificadores.' });
        return;
      }

      const store = getStore();
      const duplicate = store.candidates.find((c) => c.cpf === cpfDigits);
      if (duplicate) {
        res.status(409).json({ error: 'Já existe um usuário cadastrado com este CPF.' });
        return;
      }

      const generatedPassword = generateSecurePassword(8);
      const { hash, salt } = hashPassword(generatedPassword);
      const passwordEncrypted = encryptPassword(generatedPassword, store.passwordCipherKey);
      const now = new Date().toISOString();

      const record: CandidateRecord = {
        id: `cand_${crypto.randomBytes(8).toString('hex')}`,
        fullName,
        cpf: cpfDigits,
        passwordHash: hash,
        passwordSalt: salt,
        passwordEncrypted,
        passwordVersion: 1,
        allowedAttempts: 1,
        failedLoginCount: 0,
        lockedUntil: null,
        createdAt: now,
        updatedAt: now,
      };

      store.candidates.push(record);
      saveStore(store);
      await flushStore();

      res.status(201).json({
        candidate: {
          id: record.id,
          fullName: record.fullName,
          cpfObscured: obscureCpf(record.cpf),
          password: generatedPassword,
        },
      });
    } catch (err) {
      console.error('Erro ao cadastrar usuário:', err);
      res.status(500).json({ error: 'Falha ao salvar usuário no armazenamento.' });
    }
  });

  app.put('/api/admin/candidates/:id', requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim().replace(/\s+/g, ' ') : '';
      const cpfDigits = normalizeCpf(typeof req.body?.cpf === 'string' ? req.body.cpf : '');

      if (fullName.length < 3 || fullName.length > 160) {
        res.status(400).json({ error: 'Informe o nome completo (mínimo de 3 caracteres).' });
        return;
      }
      if (!isValidCpf(cpfDigits)) {
        res.status(400).json({ error: 'CPF inválido. Verifique os dígitos verificadores.' });
        return;
      }

      const store = getStore();
      const candidate = store.candidates.find((c) => c.id === id);
      if (!candidate) {
        res.status(404).json({ error: 'Usuário não encontrado.' });
        return;
      }

      const duplicate = store.candidates.find((c) => c.cpf === cpfDigits && c.id !== id);
      if (duplicate) {
        res.status(409).json({ error: 'Já existe outro usuário cadastrado com este CPF.' });
        return;
      }

      candidate.fullName = fullName;
      candidate.cpf = cpfDigits;
      candidate.updatedAt = new Date().toISOString();
      saveStore(store);
      await flushStore();

      res.json({
        candidate: {
          id: candidate.id,
          fullName: candidate.fullName,
          cpfObscured: obscureCpf(candidate.cpf),
        },
      });
    } catch (err) {
      console.error('Erro ao atualizar usuário:', err);
      res.status(500).json({ error: 'Falha ao atualizar usuário no armazenamento.' });
    }
  });

  app.delete('/api/admin/candidates/:id', requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const store = getStore();
      const exists = store.candidates.some((c) => c.id === id);
      if (!exists) {
        res.status(404).json({ error: 'Usuário não encontrado.' });
        return;
      }

      store.candidates = store.candidates.filter((c) => c.id !== id);
      // Remove apenas tentativas vinculadas ao usuário; respostas da pesquisa são anônimas e permanecem intactas
      store.attempts = store.attempts.filter((a) => a.candidateId !== id);
      saveStore(store);
      await flushStore();

      res.json({ ok: true });
    } catch (err) {
      console.error('Erro ao excluir usuário:', err);
      res.status(500).json({ error: 'Falha ao excluir usuário no armazenamento.' });
    }
  });

  app.post('/api/admin/candidates/:id/reset-password', requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const store = getStore();
      const candidate = store.candidates.find((c) => c.id === id);
      if (!candidate) {
        res.status(404).json({ error: 'Usuário não encontrado.' });
        return;
      }

      const generatedPassword = generateSecurePassword(8);
      const { hash, salt } = hashPassword(generatedPassword);
      candidate.passwordHash = hash;
      candidate.passwordSalt = salt;
      candidate.passwordEncrypted = encryptPassword(generatedPassword, store.passwordCipherKey);
      candidate.passwordVersion += 1;
      candidate.failedLoginCount = 0;
      candidate.lockedUntil = null;
      candidate.updatedAt = new Date().toISOString();
      saveStore(store);
      await flushStore();

      res.json({
        candidate: {
          id: candidate.id,
          fullName: candidate.fullName,
          cpfObscured: obscureCpf(candidate.cpf),
          password: generatedPassword,
        },
      });
    } catch (err) {
      console.error('Erro ao gerar nova senha:', err);
      res.status(500).json({ error: 'Falha ao salvar nova senha no armazenamento.' });
    }
  });

  app.post('/api/admin/candidates/:id/allow-retake', requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      if (!isValidId(id)) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const store = getStore();
      const candidate = store.candidates.find((c) => c.id === id);
      if (!candidate) {
        res.status(404).json({ error: 'Usuário não encontrado.' });
        return;
      }

      const info = getCandidateStatus(candidate, store.attempts);
      if (info.active) {
        res.status(400).json({
          error: 'Este usuário possui uma tentativa em andamento. Aguarde a conclusão antes de liberar nova tentativa.',
        });
        return;
      }

      candidate.allowedAttempts = Math.max(candidate.allowedAttempts, info.mine.length) + 1;
      candidate.updatedAt = new Date().toISOString();
      saveStore(store);
      await flushStore();

      res.json({ allowedAttempts: candidate.allowedAttempts });
    } catch (err) {
      console.error('Erro ao liberar nova tentativa:', err);
      res.status(500).json({ error: 'Falha ao liberar nova tentativa no armazenamento.' });
    }
  });

  app.get('/api/admin/export-csv', requireAdmin, (_req, res) => {
    const store = getStore();
    const headers = [
      'Nome completo',
      'CPF (mascarado LGPD)',
      'Status atual',
      'Tentativa',
      'Status da tentativa',
      'Nota (%)',
      'Acertos',
      'Total de questões',
      'Resultado',
      'Início',
      'Conclusão',
    ];

    const lines = [headers.map(escapeCsvCell).join(';')];
    const sorted = [...store.candidates].sort((a, b) =>
      a.fullName.localeCompare(b.fullName, 'pt-BR')
    );

    const statusLabel = {
      nao_iniciou: 'Não iniciou',
      em_andamento: 'Em andamento',
      concluiu: 'Concluiu',
    };

    for (const c of sorted) {
      const info = getCandidateStatus(c, store.attempts);
      if (info.mine.length === 0) {
        lines.push(
          [
            c.fullName,
            obscureCpf(c.cpf),
            statusLabel[info.status],
            0,
            'Não iniciou',
            '',
            '',
            EXAM_QUESTION_COUNT,
            '',
            '',
            '',
          ]
            .map(escapeCsvCell)
            .join(';')
        );
      } else {
        for (const a of info.mine) {
          lines.push(
            [
              c.fullName,
              obscureCpf(c.cpf),
              statusLabel[info.status],
              a.attemptNumber,
              a.status === 'completed' ? 'Concluída' : 'Em andamento',
              a.score !== null ? a.score.toFixed(1).replace('.', ',') : '',
              a.correctCount ?? '',
              a.totalQuestions,
              a.passed === null ? '' : a.passed ? 'Aprovado' : 'Reprovado',
              new Date(a.startedAt).toLocaleString('pt-BR'),
              a.finishedAt ? new Date(a.finishedAt).toLocaleString('pt-BR') : '',
            ]
              .map(escapeCsvCell)
              .join(';')
          );
        }
      }
    }

    const csv = `\uFEFF${lines.join('\r\n')}`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="resultados-nr13.csv"');
    res.send(csv);
  });

  // Relatório simples personalizado com seleção de usuários: Nome, CPF e Nota da prova
  app.post('/api/admin/export-report', requireAdmin, (req, res) => {
    const rawIds: unknown[] = Array.isArray(req.body?.candidateIds) ? req.body.candidateIds : [];
    const format = req.body?.format === 'json' ? 'json' : 'csv';
    const maskCpf = Boolean(req.body?.maskCpf);

    const uniqueIds = Array.from(
      new Set(
        rawIds.filter((id): id is string => typeof id === 'string' && isValidId(id))
      )
    ).slice(0, 5000);

    if (uniqueIds.length === 0) {
      res.status(400).json({ error: 'Selecione pelo menos um usuário para exportar o relatório.' });
      return;
    }

    const idSet = new Set(uniqueIds);
    const store = getStore();
    const selected = store.candidates
      .filter((c) => idSet.has(c.id))
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR'));

    if (selected.length === 0) {
      res.status(404).json({ error: 'Nenhum dos usuários selecionados foi encontrado.' });
      return;
    }

    const items = selected.map((c) => {
      const info = getCandidateStatus(c, store.attempts);
      const latestScore =
        info.latestCompleted && typeof info.latestCompleted.score === 'number'
          ? info.latestCompleted.score
          : null;
      const statusLabel =
        info.status === 'concluiu'
          ? 'Concluiu'
          : info.status === 'em_andamento'
            ? 'Em andamento'
            : 'Não iniciou';
      return {
        id: c.id,
        fullName: c.fullName,
        cpf: maskCpf ? obscureCpf(c.cpf) : formatCpf(c.cpf),
        score: latestScore,
        scoreDisplay:
          latestScore !== null ? `${latestScore.toFixed(1).replace('.', ',')}%` : 'Não concluiu',
        passed: info.latestCompleted?.passed ?? null,
        statusLabel,
      };
    });

    if (format === 'json') {
      res.json({
        generatedAt: new Date().toISOString(),
        maskCpf,
        items,
      });
      return;
    }

    const headers = ['Nome completo', maskCpf ? 'CPF (mascarado LGPD)' : 'CPF', 'Nota da prova'];
    const lines = [headers.map(escapeCsvCell).join(';')];
    for (const item of items) {
      lines.push(
        [item.fullName, item.cpf, item.scoreDisplay]
          .map(escapeCsvCell)
          .join(';')
      );
    }

    const csv = `\uFEFF${lines.join('\r\n')}`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="relatorio-avaliacoes-nr13.csv"');
    res.send(csv);
  });

  // =========================================================
  // BANCO DE QUESTÕES (ADMIN)
  // =========================================================
  app.get('/api/admin/questions', requireAdmin, (_req, res) => {
    const store = getStore();
    const diagnostics = analyzeQuestionBank(store.questions, store.initialQuoteArtifacts);
    res.json({
      diagnostics,
      questions: store.questions,
    });
  });

  app.post('/api/admin/questions/import-csv', requireAdmin, async (req, res) => {
    try {
      const csvContent = typeof req.body?.csvContent === 'string' ? req.body.csvContent : '';
      const mode = req.body?.mode === 'upsert' ? 'upsert' : 'replace';

      const parsed = parseQuestionsCsv(csvContent);
      if (parsed.errors.length > 0) {
        res.status(400).json({
          error: 'Foram encontrados erros no CSV. Nenhuma alteração foi aplicada.',
          errors: parsed.errors.slice(0, 30),
        });
        return;
      }

      const store = getStore();
      let nextQuestions = store.questions;

      if (mode === 'replace') {
        if (parsed.questions.length < EXAM_QUESTION_COUNT) {
          res.status(400).json({
            error: `O banco precisa ter ao menos ${EXAM_QUESTION_COUNT} questões para sortear a prova (arquivo contém ${parsed.questions.length}).`,
            errors: [],
          });
          return;
        }
        nextQuestions = parsed.questions;
      } else {
        const map = new Map(store.questions.map((q) => [q.id, q]));
        for (const incomingQ of parsed.questions) {
          map.set(incomingQ.id, incomingQ);
        }
        nextQuestions = Array.from(map.values());
      }

      // Impede duplicidade de enunciado mesmo no modo upsert
      const seenText = new Map<string, string>();
      const dupErrors: string[] = [];
      for (const q of nextQuestions) {
        const norm = q.text.toLowerCase().replace(/\s+/g, ' ').trim();
        if (seenText.has(norm) && seenText.get(norm) !== q.id) {
          dupErrors.push(`Enunciado duplicado entre ID ${seenText.get(norm)} e ID ${q.id}.`);
        } else {
          seenText.set(norm, q.id);
        }
      }
      if (dupErrors.length > 0) {
        res.status(400).json({
          error: 'A importação criaria enunciados duplicados no banco.',
          errors: dupErrors.slice(0, 20),
        });
        return;
      }

      store.questions = nextQuestions;
      store.initialQuoteArtifacts = [];
      saveStore(store);
      await flushStore();

      const diagnostics = analyzeQuestionBank(store.questions, []);
      res.json({
        importedCount: parsed.questions.length,
        totalQuestions: store.questions.length,
        diagnostics,
      });
    } catch (err) {
      console.error('Erro ao importar CSV de questões:', err);
      res.status(500).json({ error: 'Falha ao salvar o banco de questões no armazenamento.' });
    }
  });

  app.post('/api/admin/questions/reset-seed', requireAdmin, async (_req, res) => {
    try {
      const { questions, quoteArtifactIds } = loadAttachedQuestionBank();
      const store = getStore();
      store.questions = questions;
      store.initialQuoteArtifacts = quoteArtifactIds;
      saveStore(store);
      await flushStore();
      res.json({
        totalQuestions: store.questions.length,
        diagnostics: analyzeQuestionBank(store.questions, quoteArtifactIds),
      });
    } catch (err) {
      console.error('Erro ao restaurar banco de questões:', err);
      res.status(500).json({ error: 'Falha ao restaurar o banco de questões.' });
    }
  });

  app.get('/api/admin/questions/export-csv', requireAdmin, (_req, res) => {
    const store = getStore();
    const headers = ['id', 'enunciado', 'A', 'B', 'C', 'D', 'gabarito'];
    const lines = [headers.join(';')];
    for (const q of store.questions) {
      lines.push(
        [q.id, q.text, q.options.A, q.options.B, q.options.C, q.options.D, q.correct]
          .map(escapeCsvCell)
          .join(';')
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="banco-questoes-nr13.csv"');
    res.send(`\uFEFF${lines.join('\r\n')}`);
  });

  // =========================================================
  // PESQUISA DE SATISFAÇÃO (ADMIN — SOMENTE >= 5 RESPOSTAS)
  // =========================================================
  app.get('/api/admin/survey', requireAdmin, (_req, res) => {
    const store = getStore();
    const totalResponses = store.surveyResponses.length;

    if (totalResponses < SURVEY_MIN_RESPONSES) {
      // Privacidade rigorosa: nenhuma média ou comentário é enviado antes de 5 respostas
      res.json({
        totalResponses,
        threshold: SURVEY_MIN_RESPONSES,
        unlocked: false,
        averages: null,
        overallAverage: null,
        comments: null,
      });
      return;
    }

    const keys = [
      'clarity',
      'adequacy',
      'usability',
      'timePace',
      'environment',
      'leadershipSupport',
      'workUtility',
    ] as const;

    const averages: Record<(typeof keys)[number], number> = {
      clarity: 0,
      adequacy: 0,
      usability: 0,
      timePace: 0,
      environment: 0,
      leadershipSupport: 0,
      workUtility: 0,
    };

    let sumAll = 0;
    for (const key of keys) {
      const total = store.surveyResponses.reduce((acc, r) => acc + r[key], 0);
      const avg = Number((total / totalResponses).toFixed(2));
      averages[key] = avg;
      sumAll += avg;
    }

    const overallAverage = Number((sumAll / keys.length).toFixed(2));

    // Embaralha comentários para dificultar correlação por ordem de chegada
    const comments = shuffleArray(
      store.surveyResponses
        .filter((r) => r.comment && r.comment.trim().length > 0)
        .map((r) => ({
          id: r.id,
          text: r.comment,
          date: r.submittedDate,
        }))
    );

    res.json({
      totalResponses,
      threshold: SURVEY_MIN_RESPONSES,
      unlocked: true,
      averages,
      overallAverage,
      comments,
    });
  });

  // =========================================================
  // LOGIN DO AVALIADO E EXECUÇÃO DA PROVA
  // =========================================================
  app.post('/api/candidate/login', async (req, res) => {
    try {
      const cpfDigits = normalizeCpf(typeof req.body?.cpf === 'string' ? req.body.cpf : '');
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const lgpdAccepted = Boolean(req.body?.lgpdAccepted);

      if (!lgpdAccepted) {
        res.status(400).json({ error: 'Confirme a ciência do aviso de privacidade (LGPD) para acessar.' });
        return;
      }
      if (!isValidCpf(cpfDigits)) {
        res.status(400).json({ error: 'CPF inválido. Verifique os dígitos digitados.' });
        return;
      }
      if (!password) {
        res.status(400).json({ error: 'Informe sua senha de acesso.' });
        return;
      }

      const store = getStore();
      const now = Date.now();
      const candidate = store.candidates.find((c) => c.cpf === cpfDigits);

      if (!candidate) {
        const cpfKey = crypto.createHash('sha256').update(cpfDigits).digest('hex').slice(0, 24);
        const lock = unknownCpfLockouts.get(cpfKey);
        if (lock && lock.lockedUntil > now) {
          const remainingSeconds = Math.ceil((lock.lockedUntil - now) / 1000);
          res.status(429).json({
            error: `Acesso temporariamente bloqueado. Tente novamente em ${Math.ceil(remainingSeconds / 60)} min.`,
            remainingSeconds,
          });
          return;
        }
        const nextFails = (lock?.failures || 0) + 1;
        if (nextFails >= MAX_LOGIN_FAILURES) {
          unknownCpfLockouts.set(cpfKey, { failures: 0, lockedUntil: now + CANDIDATE_LOCK_MS });
          res.status(429).json({
            error: 'Acesso temporariamente bloqueado por 15 minutos após 5 tentativas incorretas.',
            remainingSeconds: Math.ceil(CANDIDATE_LOCK_MS / 1000),
          });
          return;
        }
        unknownCpfLockouts.set(cpfKey, { failures: nextFails, lockedUntil: 0 });
        res.status(401).json({
          error: `CPF ou senha incorretos. Tentativas restantes: ${MAX_LOGIN_FAILURES - nextFails}.`,
        });
        return;
      }

      if (candidate.lockedUntil && new Date(candidate.lockedUntil).getTime() > now) {
        const remainingSeconds = Math.ceil((new Date(candidate.lockedUntil).getTime() - now) / 1000);
        res.status(429).json({
          error: `Acesso temporariamente bloqueado por excesso de erros. Aguarde ${Math.ceil(remainingSeconds / 60)} min.`,
          remainingSeconds,
        });
        return;
      }

      const valid = verifyPassword(password, candidate.passwordHash, candidate.passwordSalt);
      if (!valid) {
        candidate.failedLoginCount = (candidate.failedLoginCount || 0) + 1;
        if (candidate.failedLoginCount >= MAX_LOGIN_FAILURES) {
          candidate.failedLoginCount = 0;
          candidate.lockedUntil = new Date(now + CANDIDATE_LOCK_MS).toISOString();
          candidate.updatedAt = new Date().toISOString();
          saveStore(store);
          await flushStore();
          res.status(429).json({
            error: 'Acesso bloqueado por 15 minutos após 5 tentativas incorretas.',
            remainingSeconds: Math.ceil(CANDIDATE_LOCK_MS / 1000),
          });
          return;
        }
        candidate.updatedAt = new Date().toISOString();
        saveStore(store);
        await flushStore();
        res.status(401).json({
          error: `CPF ou senha incorretos. Tentativas restantes: ${MAX_LOGIN_FAILURES - candidate.failedLoginCount}.`,
        });
        return;
      }

      candidate.failedLoginCount = 0;
      candidate.lockedUntil = null;
      candidate.updatedAt = new Date().toISOString();
      saveStore(store);
      await flushStore();

      const token = signSessionToken({
        role: 'candidate',
        sub: candidate.id,
        pv: candidate.passwordVersion,
      });

      res.json({ token });
    } catch (err) {
      console.error('Erro no login do avaliado:', err);
      res.status(500).json({ error: 'Erro interno ao processar o login.' });
    }
  });

  app.get('/api/candidate/state', requireCandidate, (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const candidate = store.candidates.find((c) => c.id === req.session!.sub)!;
    const info = getCandidateStatus(candidate, store.attempts);
    const receiptHashes = new Set(store.surveyReceipts.map((r) => r.attemptIdHash));

    const questionMap = new Map(
      store.questions.map((q) => [q.id, { id: q.id, text: q.text, options: q.options }])
    );

    const activeAttempt = info.active
      ? {
          id: info.active.id,
          attemptNumber: info.active.attemptNumber,
          startedAt: info.active.startedAt,
          totalQuestions: info.active.totalQuestions,
          questions: buildPublicAttemptQuestions(info.active, questionMap),
          answers: info.active.answers,
        }
      : null;

    // A nota, os acertos e o status de aprovação são liberados apenas após a pesquisa obrigatória
    const history = info.completed.map((a) => {
      const surveySubmitted = receiptHashes.has(hashAttemptIdForSurvey(a.id));
      return {
        id: a.id,
        attemptNumber: a.attemptNumber,
        totalQuestions: a.totalQuestions,
        startedAt: a.startedAt,
        finishedAt: a.finishedAt,
        surveySubmitted,
        ...(surveySubmitted
          ? {
              score: a.score,
              correctCount: a.correctCount,
              passed: a.passed,
            }
          : {}),
      };
    });

    const pendingSurveyAttemptId =
      history.find((h) => !h.surveySubmitted)?.id ?? null;

    const attemptsUsed = info.mine.length;
    const attemptsRemaining = Math.max(0, candidate.allowedAttempts - attemptsUsed);

    res.json({
      profile: {
        fullName: candidate.fullName,
        cpfObscured: obscureCpf(candidate.cpf),
      },
      examConfig: {
        questionCount: EXAM_QUESTION_COUNT,
        passingScore: PASSING_SCORE,
        availableQuestions: store.questions.length,
        canStartExam:
          store.questions.length >= EXAM_QUESTION_COUNT &&
          !activeAttempt &&
          !pendingSurveyAttemptId &&
          attemptsRemaining > 0,
      },
      allowedAttempts: candidate.allowedAttempts,
      attemptsUsed,
      attemptsRemaining,
      activeAttempt,
      pendingSurveyAttemptId,
      history,
    });
  });

  app.post('/api/candidate/start-exam', requireCandidate, async (req: AuthedRequest, res: Response) => {
    try {
      const store = getStore();
      const candidate = store.candidates.find((c) => c.id === req.session!.sub)!;
      const info = getCandidateStatus(candidate, store.attempts);

      if (info.active) {
        const questionMap = new Map(
          store.questions.map((q) => [q.id, { id: q.id, text: q.text, options: q.options }])
        );
        res.json({
          resumed: true,
          activeAttempt: {
            id: info.active.id,
            attemptNumber: info.active.attemptNumber,
            startedAt: info.active.startedAt,
            totalQuestions: info.active.totalQuestions,
            questions: buildPublicAttemptQuestions(info.active, questionMap),
            answers: info.active.answers,
          },
        });
        return;
      }

      const receiptHashes = new Set(store.surveyReceipts.map((r) => r.attemptIdHash));
      const hasPendingSurvey = info.completed.some(
        (a) => !receiptHashes.has(hashAttemptIdForSurvey(a.id))
      );
      if (hasPendingSurvey) {
        res.status(403).json({
          error: 'Conclua a pesquisa de satisfação obrigatória da tentativa anterior antes de iniciar outra.',
        });
        return;
      }

      if (info.mine.length >= candidate.allowedAttempts) {
        res.status(403).json({
          error: 'Prova já realizada, para nova tentativa contate o suporte através do E-mail: engenharia@hnrengenharia.com',
        });
        return;
      }

      if (store.questions.length < EXAM_QUESTION_COUNT) {
        res.status(503).json({
          error: `O banco de questões precisa ter ao menos ${EXAM_QUESTION_COUNT} questões cadastradas pelo administrador.`,
        });
        return;
      }

      // Sorteia 20 questões aleatórias e embaralha a ordem das questões e das alternativas
      const selected = shuffleArray(store.questions).slice(0, EXAM_QUESTION_COUNT);
      const questionOrder: AttemptQuestionOrder[] = selected.map((q) => ({
        questionId: q.id,
        optionOrder: shuffleArray([...OPTION_KEYS]),
      }));

      const attempt: ExamAttemptRecord = {
        id: `att_${crypto.randomBytes(8).toString('hex')}`,
        candidateId: candidate.id,
        attemptNumber: info.mine.length + 1,
        status: 'in_progress',
        questionOrder,
        answers: {},
        score: null,
        correctCount: null,
        totalQuestions: EXAM_QUESTION_COUNT,
        passed: null,
        startedAt: new Date().toISOString(),
        finishedAt: null,
      };

      store.attempts.push(attempt);
      saveStore(store);
      await flushStore();

      const questionMap = new Map(
        store.questions.map((q) => [q.id, { id: q.id, text: q.text, options: q.options }])
      );

      res.status(201).json({
        resumed: false,
        activeAttempt: {
          id: attempt.id,
          attemptNumber: attempt.attemptNumber,
          startedAt: attempt.startedAt,
          totalQuestions: attempt.totalQuestions,
          questions: buildPublicAttemptQuestions(attempt, questionMap),
          answers: attempt.answers,
        },
      });
    } catch (err) {
      console.error('Erro ao iniciar prova:', err);
      res.status(500).json({ error: 'Falha ao iniciar a avaliação no armazenamento.' });
    }
  });

  app.put('/api/candidate/answer', requireCandidate, async (req: AuthedRequest, res: Response) => {
    try {
      const questionId = typeof req.body?.questionId === 'string' ? req.body.questionId.trim() : '';
      const displayKey = typeof req.body?.option === 'string' ? req.body.option.trim().toUpperCase() : '';

      if (!questionId || !OPTION_KEYS.includes(displayKey as OptionKey)) {
        res.status(400).json({ error: 'Resposta inválida.' });
        return;
      }

      const store = getStore();
      const attempt = store.attempts.find(
        (a) => a.candidateId === req.session!.sub && a.status === 'in_progress'
      );
      if (!attempt) {
        res.status(404).json({ error: 'Nenhuma tentativa em andamento encontrada.' });
        return;
      }

      const inExam = attempt.questionOrder.some((q) => q.questionId === questionId);
      if (!inExam) {
        res.status(400).json({ error: 'Esta questão não pertence à tentativa atual.' });
        return;
      }

      attempt.answers[questionId] = displayKey as OptionKey;
      saveStore(store);
      await flushStore();

      res.json({
        saved: true,
        answeredCount: Object.keys(attempt.answers).length,
        totalQuestions: attempt.totalQuestions,
      });
    } catch (err) {
      console.error('Erro ao salvar resposta:', err);
      res.status(500).json({ error: 'Falha ao salvar a resposta. Tente novamente.' });
    }
  });

  app.post('/api/candidate/finish-exam', requireCandidate, async (req: AuthedRequest, res: Response) => {
    try {
      const store = getStore();
      const attempt = store.attempts.find(
        (a) => a.candidateId === req.session!.sub && a.status === 'in_progress'
      );
      if (!attempt) {
        res.status(404).json({ error: 'Nenhuma tentativa em andamento para finalizar.' });
        return;
      }

      const unanswered = attempt.questionOrder.filter((q) => !attempt.answers[q.questionId]);
      if (unanswered.length > 0) {
        res.status(400).json({
          error: `Responda todas as ${attempt.totalQuestions} questões antes de enviar (faltam ${unanswered.length}).`,
          missingCount: unanswered.length,
        });
        return;
      }

      const questionMap = new Map(store.questions.map((q) => [q.id, q]));
      let correctCount = 0;

      for (const item of attempt.questionOrder) {
        const q = questionMap.get(item.questionId);
        const selectedDisplayKey = attempt.answers[item.questionId];
        const displayIdx = OPTION_KEYS.indexOf(selectedDisplayKey);
        const originalChosenKey = displayIdx >= 0 ? item.optionOrder[displayIdx] : null;
        if (q && originalChosenKey === q.correct) {
          correctCount += 1;
        }
      }

      const score = Number(((correctCount / attempt.totalQuestions) * 100).toFixed(1));
      const passed = score >= PASSING_SCORE;

      attempt.correctCount = correctCount;
      attempt.score = score;
      attempt.passed = passed;
      attempt.status = 'completed';
      attempt.finishedAt = new Date().toISOString();
      saveStore(store);
      await flushStore();

      // A nota e a revisão ficam disponíveis imediatamente após o envio da pesquisa de satisfação obrigatória
      res.json({
        result: {
          id: attempt.id,
          attemptNumber: attempt.attemptNumber,
          totalQuestions: attempt.totalQuestions,
          finishedAt: attempt.finishedAt,
          surveyRequired: true,
        },
      });
    } catch (err) {
      console.error('Erro ao finalizar prova:', err);
      res.status(500).json({ error: 'Falha ao finalizar a avaliação no armazenamento.' });
    }
  });

  app.get('/api/candidate/attempts/:attemptId/review', requireCandidate, (req: AuthedRequest, res: Response) => {
    const attemptId = req.params.attemptId;
    if (!isValidId(attemptId)) {
      res.status(400).json({ error: 'Tentativa inválida.' });
      return;
    }

    const store = getStore();
    const attempt = store.attempts.find(
      (a) => a.id === attemptId && a.candidateId === req.session!.sub && a.status === 'completed'
    );
    if (!attempt) {
      res.status(404).json({ error: 'Tentativa concluída não encontrada.' });
      return;
    }

    const attemptIdHash = hashAttemptIdForSurvey(attempt.id);
    const surveySubmitted = store.surveyReceipts.some((r) => r.attemptIdHash === attemptIdHash);
    if (!surveySubmitted) {
      res.status(403).json({
        error: 'Responda à pesquisa de satisfação obrigatória antes de visualizar a nota e revisar as questões.',
      });
      return;
    }

    const questionMap = new Map(store.questions.map((q) => [q.id, q]));
    const questions = attempt.questionOrder.map((entry, idx) => {
      const q = questionMap.get(entry.questionId);
      const options = entry.optionOrder.map((origKey, optIdx) => ({
        displayKey: OPTION_KEYS[optIdx],
        text: q?.options[origKey] || 'Alternativa indisponível',
      }));
      const selectedKey = attempt.answers[entry.questionId] ?? null;
      const correctOrigIdx = q ? entry.optionOrder.indexOf(q.correct) : -1;
      const correctKey: OptionKey = correctOrigIdx >= 0 ? OPTION_KEYS[correctOrigIdx] : 'A';
      return {
        index: idx + 1,
        questionId: entry.questionId,
        text: q?.text || 'Questão indisponível',
        options,
        selectedKey,
        correctKey,
        isCorrect: Boolean(selectedKey && q && selectedKey === correctKey),
      };
    });

    res.json({
      attemptId: attempt.id,
      attemptNumber: attempt.attemptNumber,
      score: attempt.score ?? 0,
      correctCount: attempt.correctCount ?? 0,
      totalQuestions: attempt.totalQuestions,
      passed: Boolean(attempt.passed),
      passingScore: PASSING_SCORE,
      finishedAt: attempt.finishedAt,
      questions,
    });
  });

  app.post('/api/candidate/survey', requireCandidate, async (req: AuthedRequest, res: Response) => {
    try {
      const {
        attemptId,
        clarity,
        adequacy,
        usability,
        timePace,
        environment,
        leadershipSupport,
        workUtility,
        comment,
      } = req.body || {};

      if (typeof attemptId !== 'string' || !isValidId(attemptId)) {
        res.status(400).json({ error: 'Tentativa inválida.' });
        return;
      }

      if (
        !isValidRating(clarity) ||
        !isValidRating(adequacy) ||
        !isValidRating(usability) ||
        !isValidRating(timePace) ||
        !isValidRating(environment) ||
        !isValidRating(leadershipSupport) ||
        !isValidRating(workUtility)
      ) {
        res.status(400).json({ error: 'Avalie todos os 7 itens com notas de 1 a 5.' });
        return;
      }

      const cleanComment = typeof comment === 'string' ? comment.trim().slice(0, 1500) : '';

      const store = getStore();
      const attempt = store.attempts.find(
        (a) => a.id === attemptId && a.candidateId === req.session!.sub && a.status === 'completed'
      );
      if (!attempt) {
        res.status(404).json({ error: 'Tentativa concluída não encontrada para registrar a pesquisa.' });
        return;
      }

      const attemptIdHash = hashAttemptIdForSurvey(attempt.id);
      if (store.surveyReceipts.some((r) => r.attemptIdHash === attemptIdHash)) {
        res.status(409).json({ error: 'A pesquisa de satisfação desta tentativa já foi registrada.' });
        return;
      }

      const submittedDate = new Date().toISOString().slice(0, 10);

      // Registro anônimo totalmente separado de nome, CPF e tentativa
      const responseRecord: SurveyResponseRecord = {
        id: `srv_${crypto.randomBytes(6).toString('hex')}`,
        clarity,
        adequacy,
        usability,
        timePace,
        environment,
        leadershipSupport,
        workUtility,
        comment: cleanComment,
        submittedDate,
      };

      // Insere em posição aleatória para não permitir inferência por ordem de gravação
      const insertIdx = store.surveyResponses.length > 0
        ? crypto.randomInt(0, store.surveyResponses.length + 1)
        : 0;
      store.surveyResponses.splice(insertIdx, 0, responseRecord);
      store.surveyReceipts.push({ attemptIdHash, submittedDate });
      saveStore(store);
      await flushStore();

      res.status(201).json({
        ok: true,
        result: {
          id: attempt.id,
          attemptNumber: attempt.attemptNumber,
          score: attempt.score,
          correctCount: attempt.correctCount,
          totalQuestions: attempt.totalQuestions,
          passed: attempt.passed,
          finishedAt: attempt.finishedAt,
          surveySubmitted: true,
        },
      });
    } catch (err) {
      console.error('Erro ao registrar pesquisa de satisfação:', err);
      res.status(500).json({ error: 'Falha ao salvar a pesquisa de satisfação.' });
    }
  });

  return app;
}
