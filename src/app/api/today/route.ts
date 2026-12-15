import { connection } from "next/server";
import { serviceClient } from "@/lib/supabase/server";
import { getToday, type PromptRow } from "@/lib/today/get-today";

// GET /api/today → { date, prompts: [{ id, position }] }
// Ids and order only: question text is revealed one prompt at a time by
// POST /api/start, so the whole day can't be read ahead.
export async function GET() {
  // Always run per request: a prerendered or cached copy would serve
  // yesterday's prompts after midnight.
  await connection();

  try {
    const today = await getToday({
      async listPrompts(date) {
        const { data, error } = await serviceClient()
          .from("prompts")
          .select("id, play_date, position")
          .eq("play_date", date)
          .order("position");
        if (error) throw new Error(error.message);
        return (data ?? []) as PromptRow[];
      },
    });
    return Response.json(today, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("GET /api/today failed:", err);
    return Response.json({ error: "Couldn't load today's prompts." }, { status: 500 });
  }
}
