// Turning GET /api/final into the player's final score for a past day.

import type { FinalResponse } from "@/lib/finalize/final";
import { TIER_POINTS, isTier, type Tier } from "@/lib/game/tiers";
import type { DayProgress, FinalScore } from "./progress";

/** Validate the /api/final body; null if it isn't the expected shape. */
export function parseFinalResponse(body: unknown): FinalResponse | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  if (typeof b.date !== "string" || typeof b.finalized !== "boolean" || !Array.isArray(b.prompts)) return null;
  const prompts: FinalResponse["prompts"] = [];
  for (const p of b.prompts as unknown[]) {
    const pr = p as Record<string, unknown>;
    if (typeof pr !== "object" || pr === null || !Number.isInteger(pr.promptId) || !Array.isArray(pr.answers)) return null;
    const answers: FinalResponse["prompts"][number]["answers"] = [];
    for (const a of pr.answers as unknown[]) {
      const ar = a as Record<string, unknown>;
      if (typeof ar !== "object" || ar === null || !Number.isInteger(ar.answerId) || !isTier(ar.tier)) return null;
      answers.push({ answerId: ar.answerId as number, tier: ar.tier, points: TIER_POINTS[ar.tier] });
    }
    prompts.push({ promptId: pr.promptId as number, answers });
  }
  return { date: b.date, finalized: b.finalized, prompts };
}

/**
 * The player's final score: each accepted answer re-scored with its final
 * tier. An answer missing from the final data keeps its provisional tier.
 * Null until the day is finalized.
 */
export function finalScore(progress: DayProgress, final: FinalResponse): FinalScore | null {
  if (!final.finalized || final.date !== progress.date) return null;
  const tierOf = new Map<string, Tier>();
  for (const p of final.prompts) for (const a of p.answers) tierOf.set(`${p.promptId}:${a.answerId}`, a.tier);

  const tiers: Record<string, Tier> = {};
  let points = 0;
  for (const [promptId, r] of Object.entries(progress.results)) {
    if (r.kind !== "accepted") continue;
    const tier = tierOf.get(`${promptId}:${r.answerId}`) ?? r.tier;
    tiers[promptId] = tier;
    points += TIER_POINTS[tier];
  }
  return { points, tiers };
}

/** Did the player get any answer accepted that day (so there's a score to finalize)? */
export function hasScore(progress: DayProgress): boolean {
  return Object.values(progress.results).some((r) => r.kind === "accepted");
}
