import { DEFAULT_QUESTIONS, DEFAULT_QUOTE_ARTIFACT_IDS } from './defaultQuestions.ts';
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

export function loadAttachedQuestionBank(): { questions: ParsedQuestion[]; quoteArtifactIds: string[] } {
  const now = new Date().toISOString();
  const questions: ParsedQuestion[] = DEFAULT_QUESTIONS.map((q) => ({
    id: q.id,
    text: q.text,
    options: {
      A: q.options.A,
      B: q.options.B,
      C: q.options.C,
      D: q.options.D,
    },
    correct: q.correct,
    updatedAt: now,
  }));

  return {
    questions,
    quoteArtifactIds: [...DEFAULT_QUOTE_ARTIFACT_IDS],
  };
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
