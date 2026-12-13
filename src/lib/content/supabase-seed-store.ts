// SeedStore backed by Supabase. Used only by scripts/seed.ts (offline, with
// the service role key); never imported by app code.

import type { SupabaseClient } from "@supabase/supabase-js";
import { isSeedTier, type SeedTier } from "@/lib/game/tiers";
import type { Owner, SeedStore, StoredAnswer, StoredPrompt, StoredQuestion } from "./import";

function check<T>(label: string, res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(`${label}: ${res.error.message}`);
  return res.data;
}

/** id of the row an insert returned; throws if none came back. */
function insertedId(label: string, res: { data: { id: number } | null; error: { message: string } | null }): number {
  const row = check(label, res);
  if (!row) throw new Error(`${label}: insert returned no row`);
  return row.id;
}

const toAnswer = (r: { id: number; canonical: string; aliases: string[] | null; seed_tier: string }): StoredAnswer => {
  if (!isSeedTier(r.seed_tier)) throw new Error(`answer ${r.id} has unexpected seed tier ${r.seed_tier}`);
  return { id: r.id, canonical: r.canonical, aliases: r.aliases ?? [], seedTier: r.seed_tier as SeedTier };
};

const toPrompt = (r: { id: number; play_date: string; position: number; question_id: number }): StoredPrompt => ({
  id: r.id,
  playDate: r.play_date,
  position: r.position,
  questionId: r.question_id,
});

export function supabaseSeedStore(db: SupabaseClient): SeedStore {
  return {
    async findPool(name) {
      const row = check("findPool", await db.from("answer_pools").select("id").eq("name", name).maybeSingle());
      return row?.id ?? null;
    },
    async createPool(name) {
      return insertedId("createPool", await db.from("answer_pools").insert({ name }).select("id").single());
    },
    async findQuestion(text): Promise<StoredQuestion | null> {
      const row = check(
        "findQuestion",
        await db.from("questions").select("id, text, category, pool_id").eq("text", text).maybeSingle(),
      );
      return row ? { id: row.id, text: row.text, category: row.category, poolId: row.pool_id } : null;
    },
    async createQuestion(q) {
      return insertedId("createQuestion",
        await db
          .from("questions")
          .insert({ text: q.text, category: q.category, pool_id: q.poolId })
          .select("id")
          .single());
    },
    async updateQuestionCategory(id, category) {
      check("updateQuestionCategory", await db.from("questions").update({ category }).eq("id", id));
    },
    async listAnswers(owner: Owner) {
      const query = db.from("answers").select("id, canonical, aliases, seed_tier").order("id");
      const rows = check(
        "listAnswers",
        "poolId" in owner ? await query.eq("pool_id", owner.poolId) : await query.eq("question_id", owner.questionId),
      );
      return (rows ?? []).map(toAnswer);
    },
    async createAnswer(owner, a) {
      return insertedId("createAnswer",
        await db
          .from("answers")
          .insert({
            question_id: "questionId" in owner ? owner.questionId : null,
            pool_id: "poolId" in owner ? owner.poolId : null,
            canonical: a.canonical,
            aliases: a.aliases,
            seed_tier: a.seedTier,
          })
          .select("id")
          .single());
    },
    async updateAnswer(id, a) {
      check("updateAnswer", await db.from("answers").update({ aliases: a.aliases, seed_tier: a.seedTier }).eq("id", id));
    },
    async promptsForQuestion(questionId) {
      const rows = check(
        "promptsForQuestion",
        await db.from("prompts").select("id, play_date, position, question_id").eq("question_id", questionId),
      );
      return (rows ?? []).map(toPrompt);
    },
    async promptAt(date, position) {
      const row = check(
        "promptAt",
        await db
          .from("prompts")
          .select("id, play_date, position, question_id")
          .eq("play_date", date)
          .eq("position", position)
          .maybeSingle(),
      );
      return row ? toPrompt(row) : null;
    },
    async createPrompt(p) {
      return insertedId("createPrompt",
        await db
          .from("prompts")
          .insert({ play_date: p.playDate, position: p.position, question_id: p.questionId })
          .select("id")
          .single());
    },
  };
}
