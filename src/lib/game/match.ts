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

function names(answer: AnswerEntry): { name: string; raw: string; isCanonical: boolean }[] {
  return [
    { name: normalize(answer.canonical), raw: answer.canonical, isCanonical: true },
    ...answer.aliases.map((a) => ({ name: normalize(a), raw: a, isCanonical: false })),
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
    for (const { name, raw } of names(answer)) {
      // Part of a longer name isn't a typo of it: "linux" must not fuzzy-match
      // "MX Linux" (trigram 0.4). Partial answers get a suggestion instead.
      if (isWordRun(guess, raw)) continue;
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

// ---------------------------------------------------------------------------
// "Did you mean …?" for a rejected guess (Krillion-style).
//
// Offered, never auto-accepted: the player confirms, and the confirmed guess
// is checked and scored like any other. To avoid handing out answers, a
// suggestion needs:
//   - a guess of at least `minLength` normalized characters;
//   - the guess to be a run of whole words of an answer's name
//     ("merge" → Merge sort, "shaker" → Cocktail shaker sort) covering at
//     least `minWordCoverage` of it, or the start of the name covering at
//     least `minPrefixCoverage` ("quick" → Quicksort);
//   - fewer than `maxCandidates` answers fitting (generic words such as
//     "sort" or "linux" fit dozens; "amazon" or "cloud" fit a few about
//     equally, which the next rule catches);
//   - one clear winner: the best fit must cover `margin` more of its name
//     than the next answer does ("merge": Merge sort 56% vs Merge-insertion
//     sort 28%).
// ---------------------------------------------------------------------------

export interface SuggestOptions {
  minLength?: number;
  minWordCoverage?: number;
  minPrefixCoverage?: number;
  maxCandidates?: number;
  margin?: number;
}

export const DEFAULT_SUGGEST_OPTIONS: Required<SuggestOptions> = {
  minLength: 4,
  minWordCoverage: 1 / 3,
  minPrefixCoverage: 0.5,
  maxCandidates: 5,
  margin: 0.15,
};

/** Normalized whole words of a name: "Merge-insertion sort" → [merge, insertion, sort]. */
function words(name: string): string[] {
  return name
    .split(/[\s\-‐‑‒–—_/]+/u)
    .map(normalize)
    .filter(Boolean);
}

/**
 * Is `guess` (normalized) a run of consecutive whole words of a longer name?
 * "merge" and "cocktail shaker" are; "merg" and the full name aren't.
 */
function isWordRun(guess: string, rawName: string): boolean {
  if (!guess || normalize(rawName) === guess) return false;
  const w = words(rawName);
  for (let i = 0; i < w.length; i++) {
    let run = "";
    for (let j = i; j < w.length && run.length < guess.length; j++) {
      run += w[j];
      if (run === guess) return true;
    }
  }
  return false;
}

/** How much of `name` the guess covers, if it fits as whole words or a prefix (else 0). */
function coverage(guess: string, rawName: string, opts: Required<SuggestOptions>): number {
  const full = normalize(rawName);
  if (!full || full === guess) return 0;
  const share = Array.from(guess).length / Array.from(full).length;
  if (isWordRun(guess, rawName)) return share >= opts.minWordCoverage ? share : 0;
  return full.startsWith(guess) && share >= opts.minPrefixCoverage ? share : 0;
}

export function suggestAnswer(
  input: string,
  answers: readonly AnswerEntry[],
  options: SuggestOptions = {},
): AnswerEntry | null {
  const opts = { ...DEFAULT_SUGGEST_OPTIONS, ...options };
  const guess = normalize(input);
  if (Array.from(guess).length < opts.minLength) return null;

  const fits: { answer: AnswerEntry; coverage: number }[] = [];
  for (const answer of answers) {
    const best = Math.max(0, ...[answer.canonical, ...answer.aliases].map((n) => coverage(guess, n, opts)));
    if (best > 0) fits.push({ answer, coverage: best });
  }
  if (fits.length === 0 || fits.length >= opts.maxCandidates) return null;

  fits.sort((a, b) => b.coverage - a.coverage || a.answer.id - b.answer.id);
  const [first, second] = fits;
  if (second && first.coverage - second.coverage < opts.margin) return null;
  return first.answer;
}
