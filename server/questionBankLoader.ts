import fs from 'node:fs';
import path from 'node:path';
import { OPTION_KEYS, type OptionKey, type ParsedQuestion } from './validation.ts';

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

const ATTACHED_BANK_PATH = path.resolve(process.cwd(), 'public/assets/aistudio/quest_es_385b03c6.md');

function cleanDoubleQuotesArtifact(value: string): string {
  // Normaliza apenas aspas duplas duplicadas de exportação CSV (""termo"" -> "termo")
  return value.replace(/""/g, '"').trim();
}

export function loadAttachedQuestionBank(): { questions: ParsedQuestion[]; quoteArtifactIds: string[] } {
  const raw = fs.readFileSync(ATTACHED_BANK_PATH, 'utf8').replace(/^\uFEFF/, '').trim();
  const match = raw.match(/const\s+QUESTIONS\s*=\s*(\[[\s\S]*\])\s*;?$/);
  if (!match) {
    throw new Error('Não foi possível interpretar o arquivo de questões anexado.');
  }

  const parsed = JSON.parse(match[1]) as Array<{
    id?: string;
    text?: string;
    options?: Record<string, string>;
    correct?: string;
  }>;

  const now = new Date().toISOString();
  const quoteArtifactIds: string[] = [];

  const questions: ParsedQuestion[] = parsed.map((q) => {
    const id = String(q.id || '').trim();
    const rawText = String(q.text || '');
    const rawOpts = q.options || {};
    const hasArtifact =
      rawText.includes('""') ||
      OPTION_KEYS.some((k) => String(rawOpts[k] || '').includes('""'));
    if (hasArtifact) {
      quoteArtifactIds.push(id);
    }

    const correctUpper = String(q.correct || '').trim().toUpperCase();
    return {
      id,
      text: cleanDoubleQuotesArtifact(rawText),
      options: {
        A: cleanDoubleQuotesArtifact(String(rawOpts.A || '')),
        B: cleanDoubleQuotesArtifact(String(rawOpts.B || '')),
        C: cleanDoubleQuotesArtifact(String(rawOpts.C || '')),
        D: cleanDoubleQuotesArtifact(String(rawOpts.D || '')),
      },
      correct: OPTION_KEYS.includes(correctUpper as OptionKey) ? (correctUpper as OptionKey) : ('A' as OptionKey),
      updatedAt: now,
    };
  });

  return { questions, quoteArtifactIds };
}

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 3)
  );
}

export function analyzeQuestionBank(
  questions: ParsedQuestion[],
  quoteArtifacts: string[] = []
): BankDiagnostics {
  const seenIds = new Set<string>();
  const duplicateIds: string[] = [];
  const seenTexts = new Map<string, string>();
  const duplicateTexts: string[] = [];
  const missingAnswerKeys: string[] = [];
  const correctDistribution: Record<OptionKey, number> = { A: 0, B: 0, C: 0, D: 0 };

  for (const q of questions) {
    if (seenIds.has(q.id)) duplicateIds.push(q.id);
    seenIds.add(q.id);

    const norm = q.text.toLowerCase().replace(/\s+/g, ' ').trim();
    if (seenTexts.has(norm)) {
      duplicateTexts.push(`ID ${q.id} (igual ao ID ${seenTexts.get(norm)})`);
    } else {
      seenTexts.set(norm, q.id);
    }

    if (!OPTION_KEYS.includes(q.correct)) {
      missingAnswerKeys.push(q.id);
    } else {
      correctDistribution[q.correct] += 1;
    }
  }

  const nearDuplicates: { idA: string; idB: string; similarity: number }[] = [];
  const tokens = questions.map((q) => ({ id: q.id, set: tokenize(q.text) }));
  for (let i = 0; i < tokens.length; i++) {
    for (let j = i + 1; j < tokens.length; j++) {
      const a = tokens[i].set;
      const b = tokens[j].set;
      let inter = 0;
      for (const word of a) {
        if (b.has(word)) inter++;
      }
      const union = a.size + b.size - inter;
      if (union > 0) {
        const sim = inter / union;
        if (sim >= 0.65) {
          nearDuplicates.push({
            idA: tokens[i].id,
            idB: tokens[j].id,
            similarity: Number(sim.toFixed(2)),
          });
        }
      }
    }
  }

  return {
    totalQuestions: questions.length,
    belowMinimum: questions.length < 20,
    minimumRequired: 20,
    missingAnswerKeys,
    duplicateIds,
    duplicateTexts,
    nearDuplicates,
    quoteArtifacts,
    correctDistribution,
  };
}
