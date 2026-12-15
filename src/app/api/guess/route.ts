import type { NextRequest } from "next/server";
import { clientIp } from "@/lib/guess/client-ip";
import { handleGuess, sha256Hex } from "@/lib/guess/handle-guess";
import { supabaseGuessStore } from "@/lib/supabase/guess-store";
import { serviceClient } from "@/lib/supabase/server";

// POST /api/guess { promptId, text, deviceId }
//   → { accepted: false } | { accepted: true, answerId, canonical, tier, points }
// 409 when the prompt wasn't started (POST /api/start) or its time is up.
export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Body must be valid JSON." }, { status: 400 });
  }

  try {
    const result = await handleGuess(body, {
      store: supabaseGuessStore(serviceClient()),
      ip: clientIp(request),
      hash: sha256Hex,
    });
    return Response.json(result.body, { status: result.status, headers: result.headers });
  } catch (err) {
    // Never leak database details to the client.
    console.error("POST /api/guess failed:", err);
    return Response.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
}
