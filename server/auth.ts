import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getStore } from './store.ts';

function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) return envSecret;
  // Reaproveita segredo persistido no store compartilhado para que tokens funcionem entre instâncias serverless
  return getStore().sessionSecret;
}

export interface SessionPayload {
  role: 'admin' | 'candidate';
  sub: string;
  email?: string;
  pv?: number;
  exp: number;
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>, ttlSeconds = 8 * 60 * 60): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = base64UrlEncode(JSON.stringify(fullPayload));
  const signature = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(base64UrlDecode(encoded)) as SessionPayload;
    if (!payload || typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    if (payload.role !== 'admin' && payload.role !== 'candidate') return null;
    if (!payload.sub || typeof payload.sub !== 'string') return null;
    return payload;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

export interface AuthedRequest extends Request {
  session?: SessionPayload;
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const payload = token ? verifySessionToken(token) : null;
  if (!payload || payload.role !== 'admin') {
    res.status(401).json({ error: 'Acesso restrito ao administrador. Faça login novamente.' });
    return;
  }
  req.session = payload;
  next();
}

export function requireCandidate(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const payload = token ? verifySessionToken(token) : null;
  if (!payload || payload.role !== 'candidate') {
    res.status(401).json({ error: 'Sessão expirada ou inválida. Faça login com CPF e senha.' });
    return;
  }

  const store = getStore();
  const candidate = store.candidates.find((c) => c.id === payload.sub);
  if (!candidate || candidate.passwordVersion !== payload.pv) {
    res.status(401).json({ error: 'Sua sessão foi invalidada. Faça login novamente.' });
    return;
  }

  req.session = payload;
  next();
}
