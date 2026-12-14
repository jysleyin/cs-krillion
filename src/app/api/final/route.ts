import { connection, type NextRequest } from "next/server";
import { getFinal } from "@/lib/finalize/final";
import { supabaseFinalizeStore } from "@/lib/supabase/finalize-store";
import { serviceClient } from "@/lib/supabase/server";

// GET /api/final?date=YYYY-MM-DD → { date, finalized, prompts: [{ promptId,
// answers: [{ answerId, tier, points }] }] } for a finished day.
export async function GET(request: NextRequest) {
  await connection();
  try {
    const result = await getFinal(supabaseFinalizeStore(serviceClient()), request.nextUrl.searchParams.get("date"));
    // A finalized day never changes, so shared caches may keep it.
    const cache =
      result.status === 200 && result.body.finalized ? "public, max-age=300, s-maxage=86400" : "no-store";
    return Response.json(result.body, { status: result.status, headers: { "Cache-Control": cache } });
  } catch (err) {
    console.error("GET /api/final failed:", err);
    return Response.json({ error: "Couldn't load final tiers." }, { status: 500 });
  }
}
