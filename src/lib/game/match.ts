// Answer matching (CLAUDE.md → Answer checking, steps 2–3).
//
// 1. Exact: normalized input equals a normalized canonical name or alias.
// 2. Fuzzy: otherwise, the closest answer by trigram similarity (pg_trgm's
//    formula, threshold 0.4) or by a small typo distance, with safeguards:
//    - inputs shorter than `minFuzzyLength` never fuzzy-match ("Go" ≠ "Io");
//    - if two different answers are about equally close, reject rather than
//      guess.

import { normalize } from "./normalize";
import { editDistance, trigramSimilarity } from "./similarity";
import type { SeedTier } from "./tiers";

export interface AnswerEntry {
  id: number;
  canonical: string;
  aliases: readonly string[];
  seedTier: SeedTier;
}

export interface Match {
  answer: AnswerEntry;
  method: "exact" | "fuzzy";
  /** 1 for exact matches; similarity (0..1) for fuzzy ones. */
  score: number;
}

export interface MatchOptions {
  /** Minimum trigram similarity for a fuzzy match. */
  threshold?: number;
  /** Normalized inputs (and names) shorter than this never fuzzy-match. */
  minFuzzyLength?: number;
  /** The best fuzzy match must beat the next different answer by this much. */
  ambiguityMargin?: number;
  /**
   * Skip fuzzy matching when one string is more than this many times longer
   * than the other. Trigram sets ignore length and repetition, so without
   * this "javascriptjavascript…" would score 0.85 against "javascript".
   */
  maxLengthRatio?: number;
}

export const DEFAULT_MATCH_OPTIONS: Required<MatchOptions> = {
  threshold: 0.4,
  minFuzzyLength: 4,
  ambiguityMargin: 0.1,
  maxLengthRatio: 1.5,
};

/** Typos allowed by edit distance: 1 for short inputs, 2 for 8+ characters. */
export function typoAllowance(length: number): number {
  return length >= 8 ? 2 : 1;
}

export function matchAnswer(
  input: string,
  answers: readonly AnswerEntry[],
  options: MatchOptions = {},
): Match | null {
  const opts = { ...DEFAULT_MATCH_OPTIONS, ...options };
  const guess = normalize(input);
  if (!guess) return null;

  return exactMatch(guess, answers) ?? fuzzyMatch(guess, answers, opts);
}

function names(answer: AnswerEntry): { name: string; isCanonical: boolean }[] {
  return [
    { name: normalize(answer.canonical), isCanonical: true },
    ...answer.aliases.map((a) => ({ name: normalize(a), isCanonical: false })),
  ].filter((n) => n.name.length > 0);
}

function exactMatch(guess: string, answers: readonly AnswerEntry[]): Match | null {
  // If bad data lets two answers share a name, prefer a canonical-name hit,
  // then the lowest id, so the result is always deterministic.
  let best: { answer: AnswerEntry; isCanonical: boolean } | null = null;
  for (const answer of answers) {
    for (const n of names(answer)) {
      if (n.name !== guess) continue;
      if (
        !best ||
        (n.isCanonical && !best.isCanonical) ||
        (n.isCanonical === best.isCanonical && answer.id < best.answer.id)
      ) {
        best = { answer, isCanonical: n.isCanonical };
      }
    }
  }
  return best ? { answer: best.answer, method: "exact", score: 1 } : null;
}

function fuzzyMatch(
  guess: string,
  answers: readonly AnswerEntry[],
  opts: Required<MatchOptions>,
): Match | null {
  const guessLength = Array.from(guess).length;
  if (guessLength < opts.minFuzzyLength) return null;
  const allowance = typoAllowance(guessLength);

  // Best score per answer across its canonical name and aliases.
  const scored: { answer: AnswerEntry; score: number; accepted: boolean }[] = [];
  for (const answer of answers) {
    let best = { score: 0, accepted: false };
    for (const { name } of names(answer)) {
      const nameLength = Array.from(name).length;
      if (nameLength < opts.minFuzzyLength) continue;
      const ratio = Math.max(guessLength, nameLength) / Math.min(guessLength, nameLength);
      if (ratio > opts.maxLengthRatio) continue;
      const tri = trigramSimilarity(guess, name);
      const dist = editDistance(guess, name);
      const withinTypos = dist <= allowance;
      const accepted = tri >= opts.threshold || withinTypos;
      // Edit-distance similarity only counts when it's within the typo
      // allowance; otherwise long unrelated names would look "close".
      const score = withinTypos
        ? Math.max(tri, 1 - dist / Math.max(guessLength, nameLength))
        : tri;
      if (score > best.score || (score === best.score && accepted && !best.accepted)) {
        best = { score, accepted };
      }
    }
    if (best.score > 0) scored.push({ answer, ...best });
  }

  scored.sort((x, y) => y.score - x.score || x.answer.id - y.answer.id);
  const [first, second] = scored;
  if (!first?.accepted) return null;
  if (second && first.score - second.score < opts.ambiguityMargin) return null;
  return { answer: first.answer, method: "fuzzy", score: first.score };
}
