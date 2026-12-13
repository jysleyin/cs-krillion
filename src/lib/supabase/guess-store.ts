import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AnswerEntry } from "@/lib/game/match";
import { isSeedTier } from "@/lib/game/tiers";
import type { AcceptedRecord, GuessStore, PromptInfo } from "@/lib/guess/handle-guess";

/** GuessStore backed by Supabase (service role). */
export function supabaseGuessStore(db: SupabaseClient): GuessStore {
  return {
    async checkRateLimit(key, limit, windowSeconds) {
      const { data, error } = await db.rpc("check_rate_limit", {
        p_key: key,
        p_limit: limit,
        p_window_seconds: windowSeconds,
      });
      if (error) throw new Error(`check_rate_limit: ${error.message}`);
      return data === true;
    },

    async getPrompt(promptId): Promise<PromptInfo | null> {
      const { data, error } = await db
        .from("prompts")
        .select("id, play_date, question_id, questions(pool_id)")
        .eq("id", promptId)
        .maybeSingle();
      if (error) throw new Error(`getPrompt: ${error.message}`);
      if (!data) return null;
      const question = data.questions as unknown as { pool_id: number | null } | null;
      return {
        id: data.id,
        playDate: data.play_date,
        questionId: data.question_id,
        poolId: question?.pool_id ?? null,
      };
    },

    async getAnswers(questionId, poolId): Promise<AnswerEntry[]> {
      let query = db.from("answers").select("id, canonical, aliases, seed_tier");
      // Both ids are validated integers from our own database.
      query =
        poolId === null
          ? query.eq("question_id", questionId)
          : query.or(`question_id.eq.${questionId},pool_id.eq.${poolId}`);
      const { data, error } = await query;
      if (error) throw new Error(`getAnswers: ${error.message}`);
      return (data ?? []).flatMap((row) =>
        isSeedTier(row.seed_tier)
          ? [{ id: row.id, canonical: row.canonical, aliases: row.aliases ?? [], seedTier: row.seed_tier }]
          : [],
      );
    },

    async recordAccepted(promptId, answerId, deviceHash): Promise<AcceptedRecord> {
      const { data, error } = await db.rpc("record_accepted_answer", {
        p_prompt_id: promptId,
        p_answer_id: answerId,
        p_device_hash: deviceHash,
      });
      if (error) throw new Error(`record_accepted_answer: ${error.message}`);
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) throw new Error("record_accepted_answer returned no row");
      return { counted: row.counted, priorCount: row.prior_count, priorTotal: row.prior_total };
    },

    async recordRejected(promptId, rawText) {
      const { error } = await db.rpc("record_rejected_answer", {
        p_prompt_id: promptId,
        p_raw_text: rawText,
      });
      if (error) throw new Error(`record_rejected_answer: ${error.message}`);
    },
  };
}
