import { connection } from "next/server";
import { publicClient } from "@/lib/supabase/public";
import { getToday, type PromptRow } from "@/lib/today/get-today";

// GET /api/today → { date, prompts: [{ id, position, text, category }] }
// Uses the public key: Row Level Security limits it to today's prompts, and
// answer lists are never reachable from here.
export async function GET() {
  // Always run per request: a prerendered or cached copy would serve
  // yesterday's prompts after midnight.
  await connection();

  try {
    const today = await getToday({
      async listPrompts() {
        const { data, error } = await publicClient()
          .from("prompts")
          .select("id, play_date, position, questions(text, category)")
          .order("position");
        if (error) throw new Error(error.message);
        return (data ?? []) as unknown as PromptRow[];
      },
    });
    return Response.json(today, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("GET /api/today failed:", err);
    return Response.json({ error: "Couldn't load today's prompts." }, { status: 500 });
  }
}
