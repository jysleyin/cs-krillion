import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FinalRow, FinalSource } from "@/lib/finalize/final";
import type { DayPrompt, FinalizeStore, FinalTier, HistoryRow } from "@/lib/finalize/finalize";
import { isSeedTier, isTier, type SeedTier, type Tier } from "@/lib/game/tiers";

const PAGE = 1000; // PostgREST's default maximum rows per response
const CHUNK = 200; // ids per `in (...)` filter, to keep URLs short

type Result<T> = { data: T[] | null; error: { message: string } | null };

/** Fetch every page of a query (built fresh per page by `page(from, to)`). */
async function all<T>(label: string, page: (from: number, to: number) => PromiseLike<Result<T>>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(`${label}: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

function chunks<T>(items: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

type JoinedPrompt = { play_date: string; question_id: number };

export function supabaseFinalizeStore(db: SupabaseClient): FinalizeStore & FinalSource {
  return {
    async pendingDates(today) {
      const rows = await all<{ prompts: JoinedPrompt }>("pendingDates", (from, to) =>
        db
          .from("answer_counts")
          .select("prompt_id, answer_id, prompts!inner(play_date, question_id)")
          .is("final_tier", null)
          .lt("prompts.play_date", today)
          .order("prompt_id")
          .order("answer_id") // unique order, so pages don't skip or repeat rows
          .range(from, to) as unknown as PromiseLike<Result<{ prompts: JoinedPrompt }>>,
      );
      return [...new Set(rows.map((r) => r.prompts.play_date))].sort();
    },

    async promptsOn(date): Promise<DayPrompt[]> {
      const { data, error } = await db.from("prompts").select("id, question_id").eq("play_date", date);
      if (error) throw new Error(`promptsOn: ${error.message}`);
      return (data ?? []).map((r) => ({ id: r.id, questionId: r.question_id }));
    },

    async history(questionIds, upTo): Promise<HistoryRow[]> {
      const out: HistoryRow[] = [];
      for (const ids of chunks(questionIds)) {
        type Row = { prompt_id: number; answer_id: number; count: number; prompts: JoinedPrompt };
        const rows = await all<Row>("history", (from, to) =>
          db
            .from("answer_counts")
            .select("prompt_id, answer_id, count, prompts!inner(play_date, question_id)")
            .in("prompts.question_id", ids)
            .lte("prompts.play_date", upTo)
            .order("prompt_id")
            .order("answer_id")
            .range(from, to) as unknown as PromiseLike<Result<Row>>,
        );
        for (const r of rows) {
          out.push({ promptId: r.prompt_id, answerId: r.answer_id, questionId: r.prompts.question_id, count: r.count });
        }
      }
      return out;
    },

    async seedTiers(answerIds) {
      const map = new Map<number, SeedTier>();
      for (const ids of chunks(answerIds)) {
        const { data, error } = await db.from("answers").select("id, seed_tier").in("id", ids);
        if (error) throw new Error(`seedTiers: ${error.message}`);
        for (const r of data ?? []) if (isSeedTier(r.seed_tier)) map.set(r.id, r.seed_tier);
      }
      return map;
    },

    async setFinalTiers(rows: FinalTier[]) {
      // One update per (prompt, tier) group keeps this to a handful of requests.
      const groups = new Map<string, { promptId: number; tier: Tier; answerIds: number[] }>();
      for (const r of rows) {
        const key = `${r.promptId}:${r.tier}`;
        const g = groups.get(key) ?? { promptId: r.promptId, tier: r.tier, answerIds: [] };
        g.answerIds.push(r.answerId);
        groups.set(key, g);
      }
      for (const g of groups.values()) {
        for (const ids of chunks(g.answerIds)) {
          const { error } = await db
            .from("answer_counts")
            .update({ final_tier: g.tier })
            .eq("prompt_id", g.promptId)
            .in("answer_id", ids);
          if (error) throw new Error(`setFinalTiers: ${error.message}`);
        }
      }
    },

    async purge() {
      const { error } = await db.rpc("purge_guess_state");
      if (error) throw new Error(`purge_guess_state: ${error.message}`);
    },

    async rowsOn(date): Promise<FinalRow[]> {
      type Row = { prompt_id: number; answer_id: number; final_tier: string | null };
      const rows = await all<Row>("rowsOn", (from, to) =>
        db
          .from("answer_counts")
          .select("prompt_id, answer_id, final_tier, prompts!inner(play_date)")
          .eq("prompts.play_date", date)
          .order("prompt_id")
          .order("answer_id")
          .range(from, to) as unknown as PromiseLike<Result<Row>>,
      );
      return rows.map((r) => ({
        promptId: r.prompt_id,
        answerId: r.answer_id,
        finalTier: isTier(r.final_tier) ? r.final_tier : null,
      }));
    },
  };
}
