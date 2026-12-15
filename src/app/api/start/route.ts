import type { NextRequest } from "next/server";
import { sha256Hex } from "@/lib/guess/handle-guess";
import { handleStart } from "@/lib/guess/handle-start";
import { clientIp } from "@/lib/guess/client-ip";
import { supabaseStartStore } from "@/lib/supabase/guess-store";
import { serviceClient } from "@/lib/supabase/server";

// POST /api/start { promptId, deviceId }
//   → { promptId, text, category, secondsLeft }
// Reveals one prompt and starts its timer on the server. Refuses (409) until
// every earlier prompt is answered or out of time for this device.
export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Body must be valid JSON." }, { status: 400 });
  }

  try {
    const result = await handleStart(body, {
      store: supabaseStartStore(serviceClient()),
      ip: clientIp(request),
      hash: sha256Hex,
    });
    return Response.json(result.body, {
      status: result.status,
      headers: { ...("headers" in result ? result.headers : undefined), "Cache-Control": "no-store" },
    });
  } catch (err) {
    // Never leak database details to the client.
    console.error("POST /api/start failed:", err);
    return Response.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
}
