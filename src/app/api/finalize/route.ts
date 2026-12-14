import { connection, type NextRequest } from "next/server";
import { isAuthorized, runFinalize } from "@/lib/finalize/finalize";
import { isValidDate } from "@/lib/content/parse";
import { supabaseFinalizeStore } from "@/lib/supabase/finalize-store";
import { serviceClient } from "@/lib/supabase/server";

// Nightly job: finalize tiers for every finished day that still needs it,
// then purge expired guess state. Vercel Cron calls GET (see vercel.json);
// POST does the same for manual runs. Both need `Authorization: Bearer
// <CRON_SECRET>`. Optional ?date=YYYY-MM-DD finalizes (or re-finalizes) one
// past day.
async function handle(request: NextRequest) {
  await connection();

  if (!isAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const date = request.nextUrl.searchParams.get("date") ?? undefined;
  if (date !== undefined && !isValidDate(date)) {
    return Response.json({ error: "date must be YYYY-MM-DD." }, { status: 400 });
  }

  try {
    const report = await runFinalize(supabaseFinalizeStore(serviceClient()), { date });
    return Response.json(report, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof RangeError) return Response.json({ error: err.message }, { status: 400 });
    console.error("/api/finalize failed:", err);
    return Response.json({ error: "Finalize failed." }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
