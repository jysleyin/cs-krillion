// GET /api/final?date=YYYY-MM-DD: final tiers for a finished day's answers.
// Only answer IDs, tiers and points: the browser maps them onto the answers
// it matched. Canonical names are never included, so this can't leak an
// answer list.

import { isValidDate } from "@/lib/content/parse";
import { gameDate } from "@/lib/game/dates";
import { TIER_POINTS, type Tier } from "@/lib/game/tiers";

export interface FinalRow {
  promptId: number;
  answerId: number;
  finalTier: Tier | null;
}

export interface FinalSource {
  /** answer_counts rows for prompts played on `date`. */
  rowsOn(date: string): Promise<FinalRow[]>;
}

export interface FinalResponse {
  date: string;
  /** False until the nightly job has scored every answer of the day. */
  finalized: boolean;
  prompts: { promptId: number; answers: { answerId: number; tier: Tier; points: number }[] }[];
}

export type FinalResult =
  | { status: 200; body: FinalResponse }
  | { status: 400; body: { error: string } };

export async function getFinal(source: FinalSource, date: string | null, now?: Date): Promise<FinalResult> {
  if (!date || !isValidDate(date)) {
    return { status: 400, body: { error: "date must be YYYY-MM-DD." } };
  }
  if (date >= gameDate(now)) {
    return { status: 400, body: { error: "Final tiers are available after the day ends (midnight New York time)." } };
  }

  const rows = await source.rowsOn(date);
  const finalized = rows.length > 0 && rows.every((r) => r.finalTier !== null);
  const byPrompt = new Map<number, FinalResponse["prompts"][number]>();
  if (finalized) {
    for (const r of rows) {
      const entry = byPrompt.get(r.promptId) ?? { promptId: r.promptId, answers: [] };
      entry.answers.push({ answerId: r.answerId, tier: r.finalTier!, points: TIER_POINTS[r.finalTier!] });
      byPrompt.set(r.promptId, entry);
    }
  }
  const prompts = [...byPrompt.values()]
    .sort((a, b) => a.promptId - b.promptId)
    .map((p) => ({ ...p, answers: p.answers.sort((a, b) => a.answerId - b.answerId) }));

  return { status: 200, body: { date, finalized, prompts } };
}
