import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { verifyFirebaseGoogleIdToken } from './firebaseToken.ts';
import { getStore } from './store.ts';

export const ADMIN_COOKIE_NAME = 'hnr_admin_session';
export const ADMIN_SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 horas (bem acima do mínimo de 1 hora)

function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) return envSecret;
  // Quando ADMIN_PASSWORD existe, deriva uma chave determinística para que todas as instâncias serverless da Vercel validem a mesma sessão
  const envAdminPwd = process.env.ADMIN_PASSWORD?.trim();
  if (envAdminPwd && envAdminPwd.length > 0) {
    return crypto
      .createHash('sha256')
      .update(`hnr-avaliacoes-session-v1:${envAdminPwd}`)
      .digest('hex');
  }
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

export function signSessionToken(
  payload: Omit<SessionPayload, 'exp'>,
  ttlSeconds = ADMIN_SESSION_TTL_SECONDS
): string {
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

export function parseCookieHeader(req: Request, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw || typeof raw !== 'string') return null;
  const pairs = raw.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      const value = pair.slice(idx + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return null;
}

function isHttpsRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') return true;
  return req.secure;
}

export function setAdminSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps = isHttpsRequest(req);
  const attrs = [
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${ADMIN_SESSION_TTL_SECONDS}`,
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function clearAdminSessionCookie(req: Request, res: Response): void {
  const isHttps = isHttpsRequest(req);
  const attrs = [
    `${ADMIN_COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'Max-Age=0',
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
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
  const bearer = extractBearerToken(req);
  const cookieToken = parseCookieHeader(req, ADMIN_COOKIE_NAME);
  const token = bearer || cookieToken;

  if (!token) {
    res.status(401).json({ error: 'Acesso restrito ao administrador. Faça login novamente.' });
    return;
  }

  // 1) Tenta validar como token de sessão HMAC
  const payload = verifySessionToken(token);
  if (payload && payload.role === 'admin') {
    req.session = payload;
    next();
    return;
  }

  // 2) Se for um JWT RS256 do Firebase Google Auth (3 partes), valida diretamente via certificados públicos do Google
  //    Isso elimina deslogamentos causados por cold start / troca de instância serverless na Vercel
  if (token.split('.').length === 3) {
    verifyFirebaseGoogleIdToken(token)
      .then((verified) => {
        if (!verified.ok) {
          res.status(401).json({ error: 'Sessão expirada ou inválida. Faça login novamente.' });
          return;
        }
        req.session = {
          role: 'admin',
          sub: `google:${verified.uid}`,
          email: verified.email,
          exp: Math.floor(Date.now() / 1000) + 3600,
        };
        next();
      })
      .catch(() => {
        res.status(401).json({ error: 'Não foi possível validar sua sessão. Faça login novamente.' });
      });
    return;
  }

  res.status(401).json({ error: 'Acesso restrito ao administrador. Faça login novamente.' });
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
