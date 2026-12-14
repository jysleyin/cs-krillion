// Rarity scoring (CLAUDE.md → Rarity scoring).
//
//   share = (c + 200·p) / (n + 200)
//
// c = players who gave this answer, n = accepted plays of the question, both
// summed over every day the question has been played and counted BEFORE the
// current guess. Scoring against prior counts means the first player to give
// a seeded answer gets exactly its seed tier.

import { SEED_SHARE, TIER_POINTS, type SeedTier, type Tier } from "./tiers";

/** Weight of the seed share, in "virtual plays". */
export const PRIOR_WEIGHT = 200;

/** Too Clever needs this many plays of the question before it can apply. */
export const TOO_CLEVER_MIN_PLAYS = 50;
/** Real share at or above which a Junior/Senior-seeded answer is Too Clever. */
export const TOO_CLEVER_SHARE = 0.05;

/** A seeded Too Clever answer is judged on real data after this many plays… */
export const SEEDED_TOO_CLEVER_MIN_PLAYS = 200;
/** …and reverts to its share-based tier if fewer than this share give it. */
export const SEEDED_TOO_CLEVER_REVERT_SHARE = 0.01;

// Lower bounds, highest first: ≥20% Student · 5–20% Intern · 1–5% Junior ·
// 0.1–1% Senior · <0.1% Edge Case.
const SHARE_FLOORS: readonly [number, Tier][] = [
  [0.2, "student"],
  [0.05, "intern"],
  [0.01, "junior"],
  [0.001, "senior"],
];
// Absorbs floating-point error so an exact boundary (e.g. 0.05) lands in the
// tier above, as the table says.
const EPSILON = 1e-12;

export interface AnswerStats {
  seedTier: SeedTier;
  /** Times this answer was accepted for the question, before this guess. */
  count: number;
  /** Total accepted plays of the question, before this guess. */
  total: number;
}

export interface Score {
  tier: Tier;
  points: number;
  /** Blended share (0..1). */
  share: number;
}

export function blendedShare(count: number, total: number, seedTier: SeedTier): number {
  assertCounts(count, total);
  return (count + PRIOR_WEIGHT * SEED_SHARE[seedTier]) / (total + PRIOR_WEIGHT);
}

export function tierFromShare(share: number): Exclude<Tier, "too_clever"> {
  for (const [floor, tier] of SHARE_FLOORS) {
    if (share >= floor - EPSILON) return tier as Exclude<Tier, "too_clever">;
  }
  return "edge_case";
}

/**
 * Too Clever, two ways:
 * - Seeded Too Clever: Too Clever from the first play. After
 *   SEEDED_TOO_CLEVER_MIN_PLAYS plays, if fewer than 1% of players give it,
 *   the guess was wrong and it reverts to its share-based tier.
 * - Detected: seeded Junior or Senior (looked obscure), but at least 5% of
 *   real plays give it. Needs TOO_CLEVER_MIN_PLAYS plays first, or one early
 *   player would make the real share 100%.
 */
export function isTooClever({ seedTier, count, total }: AnswerStats): boolean {
  assertCounts(count, total);
  if (seedTier === "too_clever") {
    if (total < SEEDED_TOO_CLEVER_MIN_PLAYS) return true;
    return count / total >= SEEDED_TOO_CLEVER_REVERT_SHARE - EPSILON;
  }
  if (seedTier !== "junior" && seedTier !== "senior") return false;
  if (total < TOO_CLEVER_MIN_PLAYS) return false;
  return count / total >= TOO_CLEVER_SHARE - EPSILON;
}

export function scoreAnswer(stats: AnswerStats): Score {
  const share = blendedShare(stats.count, stats.total, stats.seedTier);
  const tier = isTooClever(stats) ? "too_clever" : tierFromShare(share);
  return { tier, points: TIER_POINTS[tier], share };
}

function assertCounts(count: number, total: number): void {
  if (!Number.isInteger(count) || !Number.isInteger(total) || count < 0 || total < 0) {
    throw new RangeError("count and total must be non-negative integers");
  }
  if (count > total) throw new RangeError("count cannot exceed total");
}
