import crypto from 'node:crypto';

export type OptionKey = 'A' | 'B' | 'C' | 'D';
export const OPTION_KEYS: OptionKey[] = ['A', 'B', 'C', 'D'];

// Alfabeto de 8 caracteres sem os caracteres ambíguos: 0, O, 1, l, I
const SAFE_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

export function generateSecurePassword(length = 8): string {
  let result = '';
  for (let i = 0; i < length; i++) {
    const idx = crypto.randomInt(0, SAFE_PASSWORD_ALPHABET.length);
    result += SAFE_PASSWORD_ALPHABET[idx];
  }
  return result;
}

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  if (!password || !hash || !salt) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const stored = Buffer.from(hash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

export function encryptPassword(plaintext: string, keyHex: string): string {
  const key = crypto.createHash('sha256').update(keyHex).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptPassword(payload: string | undefined, keyHex: string): string | null {
  if (!payload || typeof payload !== 'string') return null;
  const parts = payload.split(':');
  if (parts.length !== 3) return null;
  try {
    const [ivHex, tagHex, encHex] = parts;
    const key = crypto.createHash('sha256').update(keyHex).digest();
    const iv = Buffer.from(ivHex, 'hex');
    const tag = Buffer.from(tagHex, 'hex');
    const encrypted = Buffer.from(encHex, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function safeEqualString(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a).digest();
  const digestB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export function normalizeCpf(input: string): string {
  return String(input || '').replace(/\D/g, '').slice(0, 11);
}

export function formatCpf(cpf: string): string {
  const digits = normalizeCpf(cpf);
  if (digits.length !== 11) return digits;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9, 11)}`;
}

export function obscureCpf(cpf: string): string {
  const digits = normalizeCpf(cpf);
  if (digits.length !== 11) return '***.***.***-**';
  return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
}

export function isValidCpf(input: string): boolean {
  const cpf = normalizeCpf(input);
  if (cpf.length !== 11) return false;
  // Bloqueia sequências repetidas como 00000000000, 11111111111, etc.
  if (/^(\d)\1{10}$/.test(cpf)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(cpf[i]) * (10 - i);
  }
  let remainder = (sum * 10) % 11;
  if (remainder === 10) remainder = 0;
  if (remainder !== Number(cpf[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(cpf[i]) * (11 - i);
  }
  remainder = (sum * 10) % 11;
  if (remainder === 10) remainder = 0;
  return remainder === Number(cpf[10]);
}

export function isValidId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

export function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function escapeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  // Protege contra injeção de fórmulas em planilhas (Excel/Sheets)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[;"\n\r,]/.test(str)) {
    str = `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function parseCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function splitCsvRecords(rawCsv: string): string[] {
  const clean = rawCsv.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const records: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '"') {
      if (inQuotes && clean[i + 1] === '"') {
        current += '""';
        i++;
      } else {
        inQuotes = !inQuotes;
        current += ch;
      }
    } else if (ch === '\n' && !inQuotes) {
      if (current.trim().length > 0) records.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim().length > 0) records.push(current);
  return records;
}

export interface ParsedQuestion {
  id: string;
  text: string;
  options: Record<OptionKey, string>;
  correct: OptionKey;
  updatedAt: string;
}

export interface CsvImportValidationResult {
  questions: ParsedQuestion[];
  errors: string[];
  warnings: string[];
}

function normalizeHeaderName(header: string): string {
  return header
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function parseQuestionsCsv(rawCsv: string): CsvImportValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const questions: ParsedQuestion[] = [];

  if (!rawCsv || !rawCsv.trim()) {
    return { questions: [], errors: ['O arquivo CSV está vazio.'], warnings: [] };
  }

  const records = splitCsvRecords(rawCsv);
  if (records.length < 2) {
    return {
      questions: [],
      errors: ['O CSV precisa conter uma linha de cabeçalho e ao menos uma questão.'],
      warnings: [],
    };
  }

  const headerLine = records[0];
  const semicolons = (headerLine.match(/;/g) || []).length;
  const commas = (headerLine.match(/,/g) || []).length;
  const delimiter = semicolons >= commas ? ';' : ',';

  const rawHeaders = parseCsvLine(headerLine, delimiter).map(normalizeHeaderName);

  const findIndex = (aliases: string[]): number =>
    rawHeaders.findIndex((h) => aliases.includes(h));

  const idxId = findIndex(['id', 'codigo', 'numero', 'num']);
  const idxText = findIndex(['enunciado', 'pergunta', 'questao', 'text', 'question']);
  const idxA = findIndex(['a', 'alternativaa', 'opcaoa', 'optiona']);
  const idxB = findIndex(['b', 'alternativab', 'opcaob', 'optionb']);
  const idxC = findIndex(['c', 'alternativac', 'opcaoc', 'optionc']);
  const idxD = findIndex(['d', 'alternativad', 'opcaod', 'optiond']);
  const idxCorrect = findIndex(['gabarito', 'correta', 'resposta', 'respostacorreta', 'correct', 'answer']);

  if (idxText === -1 || idxA === -1 || idxB === -1 || idxC === -1 || idxD === -1 || idxCorrect === -1) {
    return {
      questions: [],
      errors: [
        'Cabeçalho inválido. Use as colunas: id;enunciado;A;B;C;D;gabarito (separadas por ponto e vírgula ou vírgula).',
      ],
      warnings: [],
    };
  }

  const seenIds = new Set<string>();
  const seenTexts = new Set<string>();
  const now = new Date().toISOString();

  for (let i = 1; i < records.length; i++) {
    const rowNumber = i + 1;
    const cols = parseCsvLine(records[i], delimiter);

    const idRaw = idxId !== -1 ? (cols[idxId] || '').trim() : String(i);
    const id = idRaw.replace(/[^a-zA-Z0-9_-]/g, '');
    const text = (cols[idxText] || '').trim();
    const optA = (cols[idxA] || '').trim();
    const optB = (cols[idxB] || '').trim();
    const optC = (cols[idxC] || '').trim();
    const optD = (cols[idxD] || '').trim();
    const correctRaw = (cols[idxCorrect] || '').trim().toUpperCase();

    if (!id) {
      errors.push(`Linha ${rowNumber}: identificador (id) inválido ou ausente.`);
      continue;
    }
    if (seenIds.has(id)) {
      errors.push(`Linha ${rowNumber}: ID duplicado ("${id}").`);
      continue;
    }
    if (!text) {
      errors.push(`Linha ${rowNumber} (ID ${id}): enunciado vazio.`);
      continue;
    }
    const normText = text.toLowerCase().replace(/\s+/g, ' ');
    if (seenTexts.has(normText)) {
      errors.push(`Linha ${rowNumber} (ID ${id}): enunciado duplicado no arquivo.`);
      continue;
    }
    if (!optA || !optB || !optC || !optD) {
      errors.push(`Linha ${rowNumber} (ID ${id}): todas as quatro alternativas (A, B, C, D) são obrigatórias.`);
      continue;
    }
    if (!OPTION_KEYS.includes(correctRaw as OptionKey)) {
      errors.push(`Linha ${rowNumber} (ID ${id}): gabarito ausente ou inválido ("${correctRaw || 'vazio'}"). Use A, B, C ou D.`);
      continue;
    }

    seenIds.add(id);
    seenTexts.add(normText);

    questions.push({
      id,
      text: text.slice(0, 2000),
      options: {
        A: optA.slice(0, 1000),
        B: optB.slice(0, 1000),
        C: optC.slice(0, 1000),
        D: optD.slice(0, 1000),
      },
      correct: correctRaw as OptionKey,
      updatedAt: now,
    });
  }

  return { questions, errors, warnings };
}
