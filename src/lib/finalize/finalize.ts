// Nightly finalize (CLAUDE.md → Rarity scoring): after a game day ends,
// recompute each answer's tier with ALL of that day's plays and store it in
// answer_counts.final_tier.
//
// Final share for answer a on day D uses the question's history up to and
// including D, leaving one copy of a out: c = times a was given − 1,
// n = accepted plays − 1. Everyone who gave a that day gets the same final
// tier. Later returns of the same question never change an earlier day's
// final tiers.
//
// Safe to run repeatedly and to miss runs (Vercel Cron is best effort): each
// run finalizes every past day that still has unscored answers, and
// recomputing a finalized day gives the same result.

import { gameDate } from "@/lib/game/dates";
import { scoreAnswer } from "@/lib/game/scoring";
import type { SeedTier, Tier } from "@/lib/game/tiers";

export interface DayPrompt {
  id: number;
  questionId: number;
}

export interface HistoryRow {
  promptId: number;
  answerId: number;
  questionId: number;
  count: number;
}

export interface FinalTier {
  promptId: number;
  answerId: number;
  tier: Tier;
}

export interface FinalizeStore {
  /** Past dates (before `today`) with at least one answer_counts row lacking a final tier. */
  pendingDates(today: string): Promise<string[]>;
  promptsOn(date: string): Promise<DayPrompt[]>;
  /** answer_counts rows for these questions' prompts dated on or before `upTo`. */
  history(questionIds: number[], upTo: string): Promise<HistoryRow[]>;
  seedTiers(answerIds: number[]): Promise<Map<number, SeedTier>>;
  setFinalTiers(rows: FinalTier[]): Promise<void>;
  /** Delete expired device receipts and rate-limit counters. */
  purge(): Promise<void>;
}

/** Pure: final tier for every answer given on the day's prompts. */
export function computeFinalTiers(
  prompts: DayPrompt[],
  history: HistoryRow[],
  seedTiers: Map<number, SeedTier>,
): FinalTier[] {
  // Per question: total plays, and plays per answer, through the day.
  const totals = new Map<number, number>();
  const perAnswer = new Map<string, number>(); // `${questionId}:${answerId}`
  for (const h of history) {
    totals.set(h.questionId, (totals.get(h.questionId) ?? 0) + h.count);
    const key = `${h.questionId}:${h.answerId}`;
    perAnswer.set(key, (perAnswer.get(key) ?? 0) + h.count);
  }

  const out: FinalTier[] = [];
  for (const p of prompts) {
    for (const h of history) {
      if (h.promptId !== p.id) continue; // only answers given on this day's prompt
      const seedTier = seedTiers.get(h.answerId);
      if (!seedTier) continue; // answer deleted since; nothing to score
      // Leave one copy of the answer out: an answer is scored on what everyone
      // ELSE said, like the provisional score (counted before the guess). With
      // the player's own play included, a lone Edge Case answer would drop to
      // Senior overnight (c=1, n=1 → 0.55% share).
      const count = perAnswer.get(`${p.questionId}:${h.answerId}`) ?? 0;
      const total = totals.get(p.questionId) ?? 0;
      const { tier } = scoreAnswer({
        seedTier,
        count: Math.max(0, count - 1),
        total: Math.max(0, total - 1),
      });
      out.push({ promptId: p.id, answerId: h.answerId, tier });
    }
  }
  return out;
}

export interface FinalizeReport {
  today: string;
  days: { date: string; prompts: number; answers: number }[];
}

export async function runFinalize(
  store: FinalizeStore,
  opts: { now?: Date; date?: string } = {},
): Promise<FinalizeReport> {
  const today = gameDate(opts.now);
  if (opts.date !== undefined && opts.date >= today) {
    throw new RangeError(`Only days before ${today} can be finalized.`);
  }

  const dates = opts.date !== undefined ? [opts.date] : await store.pendingDates(today);
  const report: FinalizeReport = { today, days: [] };

  for (const date of [...new Set(dates)].sort()) {
    const prompts = await store.promptsOn(date);
    const questionIds = [...new Set(prompts.map((p) => p.questionId))];
    const history = questionIds.length > 0 ? await store.history(questionIds, date) : [];
    const answerIds = [...new Set(history.filter((h) => prompts.some((p) => p.id === h.promptId)).map((h) => h.answerId))];
    const seeds = answerIds.length > 0 ? await store.seedTiers(answerIds) : new Map<number, SeedTier>();
    const finals = computeFinalTiers(prompts, history, seeds);
    if (finals.length > 0) await store.setFinalTiers(finals);
    report.days.push({ date, prompts: prompts.length, answers: finals.length });
  }

  await store.purge();
  return report;
}

/** Constant-time check of `Authorization: Bearer <secret>`. */
export function isAuthorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  const expected = `Bearer ${secret}`;
  if (header.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= header.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}
