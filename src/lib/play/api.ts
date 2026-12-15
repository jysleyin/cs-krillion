// Browser calls to our API routes.

import type { FinalResponse } from "@/lib/finalize/final";
import { isTier } from "@/lib/game/tiers";
import { PROMPT_SECONDS } from "@/lib/game/timer";
import type { StartedPrompt } from "@/lib/guess/handle-start";
import { parseFinalResponse } from "./final";
import type { TodayPrompt, TodayResponse } from "@/lib/today/get-today";
import type { PromptResult } from "./progress";

export type GuessOutcome =
  | { kind: "accepted"; result: Extract<PromptResult, { kind: "accepted" }> }
  | { kind: "rejected"; suggestion?: string }
  | { kind: "failed"; message: string };

export type StartOutcome = { kind: "started"; prompt: StartedPrompt } | { kind: "failed"; message: string };

const isPrompt = (p: unknown): p is TodayPrompt => {
  const r = p as Record<string, unknown>;
  return typeof r === "object" && r !== null && Number.isInteger(r.id) && Number.isInteger(r.position);
};

export async function fetchToday(fetchFn: typeof fetch = fetch): Promise<TodayResponse> {
  const res = await fetchFn("/api/today", { cache: "no-store" });
  if (!res.ok) throw new Error(`Couldn't load today's prompts (${res.status}).`);
  const body = (await res.json()) as Record<string, unknown>;
  if (typeof body.date !== "string" || !Array.isArray(body.prompts) || !body.prompts.every(isPrompt)) {
    throw new Error("Today's prompts came back in an unexpected shape.");
  }
  return { date: body.date, prompts: body.prompts.map(({ id, position }) => ({ id, position })) };
}

/** Reveal a prompt and start its timer on the server (resumes it if already started). */
export async function startPrompt(
  input: { promptId: number; deviceId: string },
  fetchFn: typeof fetch = fetch,
): Promise<StartOutcome> {
  let res: Response;
  try {
    res = await fetchFn("/api/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  } catch {
    return { kind: "failed", message: "Couldn't reach the server. Check your connection, then reload." };
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    // fall through to status handling
  }

  if (!res.ok) {
    const reason = typeof body.error === "string" ? body.error : "Something went wrong.";
    return { kind: "failed", message: `${reason} Reload to try again.` };
  }
  const { promptId, text, category, secondsLeft } = body;
  if (
    promptId !== input.promptId ||
    typeof text !== "string" ||
    typeof category !== "string" ||
    typeof secondsLeft !== "number" ||
    !(secondsLeft >= 0 && secondsLeft <= PROMPT_SECONDS)
  ) {
    return { kind: "failed", message: "Something went wrong. Reload to try again." };
  }
  return { kind: "started", prompt: { promptId, text, category, secondsLeft } };
}

/** Final tiers for a past day, or null if they couldn't be loaded. */
export async function fetchFinal(date: string, fetchFn: typeof fetch = fetch): Promise<FinalResponse | null> {
  try {
    const res = await fetchFn(`/api/final?date=${encodeURIComponent(date)}`);
    if (!res.ok) return null;
    return parseFinalResponse(await res.json());
  } catch {
    return null;
  }
}

export async function postGuess(
  input: { promptId: number; text: string; deviceId: string },
  fetchFn: typeof fetch = fetch,
): Promise<GuessOutcome> {
  let res: Response;
  try {
    res = await fetchFn("/api/guess", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  } catch {
    return { kind: "failed", message: "Couldn't reach the server. Check your connection." };
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    // fall through to status handling
  }

  if (res.status === 429) return { kind: "failed", message: "Too many guesses. Wait a moment." };
  if (res.status === 403) return { kind: "failed", message: "A new day has started. Reload to play it." };
  // The server's timer for this prompt ran out (or never started).
  if (res.status === 409) return { kind: "failed", message: typeof body.error === "string" ? body.error : "Time's up." };
  if (!res.ok) {
    return { kind: "failed", message: typeof body.error === "string" ? body.error : "Something went wrong." };
  }

  if (body.accepted === false) {
    const s = body.suggestion;
    return typeof s === "string" && s.trim() && s.length <= 100 ? { kind: "rejected", suggestion: s } : { kind: "rejected" };
  }
  if (
    body.accepted === true &&
    Number.isInteger(body.answerId) &&
    typeof body.canonical === "string" &&
    isTier(body.tier) &&
    Number.isInteger(body.points)
  ) {
    return {
      kind: "accepted",
      result: {
        kind: "accepted",
        answerId: body.answerId as number,
        canonical: body.canonical,
        tier: body.tier,
        points: body.points as number,
      },
    };
  }
  return { kind: "failed", message: "Something went wrong." };
}
