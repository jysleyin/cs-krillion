import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AnswerEntry } from "@/lib/game/match";
import { isSeedTier } from "@/lib/game/tiers";
import type { AcceptedRecord, GuessStore, PromptInfo, PromptState } from "@/lib/guess/handle-guess";
import type { DayPrompt, StartStore } from "@/lib/guess/handle-start";

/** The store methods POST /api/guess and POST /api/start share. */
function sharedMethods(db: SupabaseClient) {
  return {
    async checkRateLimit(key: string, limit: number, windowSeconds: number) {
      const { data, error } = await db.rpc("check_rate_limit", {
        p_key: key,
        p_limit: limit,
        p_window_seconds: windowSeconds,
      });
      if (error) throw new Error(`check_rate_limit: ${error.message}`);
      return data === true;
    },

    async getDeviceDay(deviceHash: string, playDate: string): Promise<PromptState[]> {
      const { data, error } = await db.rpc("device_prompt_state", {
        p_device_hash: deviceHash,
        p_play_date: playDate,
      });
      if (error) throw new Error(`device_prompt_state: ${error.message}`);
      type Row = { prompt_id: number; elapsed_seconds: number | null; answer_id: number | null };
      return ((data ?? []) as Row[]).map((r) => ({
        promptId: Number(r.prompt_id),
        elapsedSeconds: r.elapsed_seconds === null ? null : Number(r.elapsed_seconds),
        answerId: r.answer_id === null ? null : Number(r.answer_id),
      }));
    },
  };
}

/** StartStore backed by Supabase (service role). */
export function supabaseStartStore(db: SupabaseClient): StartStore {
  return {
    ...sharedMethods(db),

    async getDayPrompts(playDate): Promise<DayPrompt[]> {
      const { data, error } = await db
        .from("prompts")
        .select("id, position, questions(text, category)")
        .eq("play_date", playDate)
        .order("position");
      if (error) throw new Error(`getDayPrompts: ${error.message}`);
      return (data ?? []).flatMap((row) => {
        const q = row.questions as unknown as { text: string; category: string } | null;
        return q ? [{ id: row.id, position: row.position, text: q.text, category: q.category }] : [];
      });
    },

    async startPrompt(promptId, deviceHash) {
      const { data, error } = await db.rpc("start_prompt", { p_prompt_id: promptId, p_device_hash: deviceHash });
      if (error) throw new Error(`start_prompt: ${error.message}`);
      const elapsed = Number(data);
      if (!Number.isFinite(elapsed)) throw new Error("start_prompt returned no time");
      return elapsed;
    },
  };
}

/** GuessStore backed by Supabase (service role). */
export function supabaseGuessStore(db: SupabaseClient): GuessStore {
  return {
    ...sharedMethods(db),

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
      return {
        counted: row.counted,
        answerId: Number(row.answer_id),
        priorCount: row.prior_count,
        priorTotal: row.prior_total,
      };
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
