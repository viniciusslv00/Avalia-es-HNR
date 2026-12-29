import crypto from 'node:crypto';

export const ALLOWED_ADMIN_DOMAIN = 'hnrengenharia.com';
const FIREBASE_PROJECT_ID =
  (process.env.FIREBASE_PROJECT_ID || '').trim() || 'gen-lang-client-0723139547';
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CachedCerts {
  certs: Record<string, string>;
  expiresAt: number;
}

let cachedCerts: CachedCerts | null = null;

interface FirebaseIdTokenHeader {
  alg?: string;
  kid?: string;
  typ?: string;
}

interface FirebaseIdTokenPayload {
  iss?: string;
  aud?: string;
  auth_time?: number;
  sub?: string;
  iat?: number;
  exp?: number;
  email?: string;
  email_verified?: boolean;
  name?: string;
  firebase?: {
    sign_in_provider?: string;
  };
}

export type VerifyGoogleTokenResult =
  | {
      ok: true;
      uid: string;
      email: string;
      name: string | null;
    }
  | {
      ok: false;
      status: 401 | 403 | 503;
      error: string;
    };

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 3600;
  const parsed = Number.parseInt(match[1], 10);
  if (!Number.isFinite(parsed) || parsed < 60) return 300;
  return Math.min(parsed, 24 * 3600);
}

async function getGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.certs;
  }

  const res = await fetch(GOOGLE_CERTS_URL, { method: 'GET' });
  if (!res.ok) {
    throw new Error(`Falha ao obter certificados públicos do Google (HTTP ${res.status}).`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const maxAgeSec = parseMaxAgeSeconds(res.headers.get('cache-control'));
  cachedCerts = {
    certs,
    expiresAt: now + maxAgeSec * 1000,
  };
  return certs;
}

function decodeJwtPart<T>(part: string): T | null {
  try {
    const raw = Buffer.from(part, 'base64url').toString('utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function isAllowedAdminEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const parts = normalized.split('@');
  if (parts.length !== 2) return false;
  const [localPart, domain] = parts;
  return Boolean(localPart) && domain === ALLOWED_ADMIN_DOMAIN;
}

/**
 * Valida criptograficamente um Firebase Auth ID Token (RS256) emitido pelo login Google
 * usando exclusivamente os certificados públicos oficiais do Google (sem necessidade de chave de conta de serviço).
 * Exige e-mail verificado do domínio exato @hnrengenharia.com.
 */
export async function verifyFirebaseGoogleIdToken(
  idToken: string
): Promise<VerifyGoogleTokenResult> {
  if (!idToken || typeof idToken !== 'string' || idToken.length > 8192) {
    return {
      ok: false,
      status: 401,
      error: 'Token de autenticação Google inválido.',
    };
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) {
    return {
      ok: false,
      status: 401,
      error: 'Formato do token de autenticação inválido.',
    };
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const header = decodeJwtPart<FirebaseIdTokenHeader>(encodedHeader);
  const payload = decodeJwtPart<FirebaseIdTokenPayload>(encodedPayload);

  if (!header || !payload || header.alg !== 'RS256' || !header.kid || typeof header.kid !== 'string') {
    return {
      ok: false,
      status: 401,
      error: 'Cabeçalho de autenticação Google inválido.',
    };
  }

  let certPem: string | undefined;
  try {
    let certs = await getGooglePublicCerts(false);
    certPem = certs[header.kid];
    if (!certPem) {
      // Atualiza o cache uma vez caso o Google tenha rotacionado a chave recentemente
      certs = await getGooglePublicCerts(true);
      certPem = certs[header.kid];
    }
  } catch (err) {
    console.error('Erro ao buscar certificados do Google:', err);
    return {
      ok: false,
      status: 503,
      error: 'Não foi possível validar a assinatura com os servidores do Google no momento.',
    };
  }

  if (!certPem) {
    return {
      ok: false,
      status: 401,
      error: 'Certificado de assinatura do token Google não encontrado.',
    };
  }

  let signatureValid = false;
  try {
    const signedData = Buffer.from(`${encodedHeader}.${encodedPayload}`, 'utf8');
    const signature = Buffer.from(encodedSignature, 'base64url');
    signatureValid = crypto.verify('RSA-SHA256', signedData, certPem, signature);
  } catch {
    signatureValid = false;
  }

  if (!signatureValid) {
    return {
      ok: false,
      status: 401,
      error: 'Assinatura do token Google inválida.',
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;

  if (payload.aud !== FIREBASE_PROJECT_ID || payload.iss !== expectedIssuer) {
    return {
      ok: false,
      status: 401,
      error: 'Token emitido para um projeto diferente.',
    };
  }

  if (
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec ||
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + 60 ||
    typeof payload.auth_time !== 'number' ||
    payload.auth_time > nowSec + 60 ||
    typeof payload.sub !== 'string' ||
    payload.sub.length === 0 ||
    payload.sub.length > 128
  ) {
    return {
      ok: false,
      status: 401,
      error: 'Sessão Google expirada ou inválida. Faça login novamente.',
    };
  }

  if (payload.firebase?.sign_in_provider !== 'google.com') {
    return {
      ok: false,
      status: 403,
      error: 'Utilize exclusivamente o login com conta Google.',
    };
  }

  if (!payload.email || typeof payload.email !== 'string' || payload.email_verified !== true) {
    return {
      ok: false,
      status: 403,
      error: 'A conta Google precisa possuir um endereço de e-mail verificado.',
    };
  }

  const email = payload.email.trim().toLowerCase();
  if (!isAllowedAdminEmail(email)) {
    return {
      ok: false,
      status: 403,
      error: `Acesso negado (${email}). Apenas contas Google do domínio @${ALLOWED_ADMIN_DOMAIN} podem acessar o painel administrativo.`,
    };
  }

  return {
    ok: true,
    uid: payload.sub,
    email,
    name: typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : null,
  };
}
