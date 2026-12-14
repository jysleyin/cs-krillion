// POST /api/guess logic, independent of Next.js and Supabase so it can be
// unit-tested with a fake store. The route wires in the Supabase store.

import { gameDate } from "@/lib/game/dates";
import { matchAnswer, suggestAnswer, type AnswerEntry } from "@/lib/game/match";
import { normalize } from "@/lib/game/normalize";
import { scoreAnswer } from "@/lib/game/scoring";
import type { Tier } from "@/lib/game/tiers";

export const MAX_GUESS_LENGTH = 100;

/** Per-device and per-IP limits. IP is the backstop: device IDs are easy to fake. */
export const RATE_LIMITS = {
  device: { limit: 40, windowSeconds: 60 },
  ip: { limit: 200, windowSeconds: 60 },
} as const;

export interface PromptInfo {
  id: number;
  playDate: string; // YYYY-MM-DD
  questionId: number;
  poolId: number | null;
}

export interface AcceptedRecord {
  /** False when this device was already counted for this prompt. */
  counted: boolean;
  priorCount: number;
  priorTotal: number;
}

export interface GuessStore {
  checkRateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean>;
  getPrompt(promptId: number): Promise<PromptInfo | null>;
  getAnswers(questionId: number, poolId: number | null): Promise<AnswerEntry[]>;
  recordAccepted(promptId: number, answerId: number, deviceHash: string): Promise<AcceptedRecord>;
  recordRejected(promptId: number, rawText: string): Promise<void>;
}

export interface GuessContext {
  store: GuessStore;
  /** Client IP, if known. */
  ip: string | null;
  now?: Date;
  hash: (value: string) => Promise<string>;
}

export type GuessResponseBody =
  /** `suggestion`: a canonical name to offer as "Did you mean …?" (see suggestAnswer). */
  | { accepted: false; suggestion?: string }
  | { accepted: true; answerId: number; canonical: string; tier: Tier; points: number }
  | { error: string };

export interface GuessResult {
  status: number;
  body: GuessResponseBody;
  headers?: Record<string, string>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ValidGuess {
  promptId: number;
  text: string;
  deviceId: string;
}

export function validateGuess(body: unknown): ValidGuess | string {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return "Body must be a JSON object.";
  }
  const { promptId, text, deviceId } = body as Record<string, unknown>;
  if (typeof promptId !== "number" || !Number.isSafeInteger(promptId) || promptId < 1) {
    return "promptId must be a positive integer.";
  }
  if (typeof text !== "string") return "text must be a string.";
  if (text.length > MAX_GUESS_LENGTH) {
    return `text must be at most ${MAX_GUESS_LENGTH} characters.`;
  }
  if (typeof deviceId !== "string" || !UUID.test(deviceId)) {
    return "deviceId must be a UUID.";
  }
  return { promptId, text, deviceId: deviceId.toLowerCase() };
}

const error = (status: number, message: string, headers?: Record<string, string>): GuessResult => ({
  status,
  body: { error: message },
  headers,
});

export async function handleGuess(body: unknown, ctx: GuessContext): Promise<GuessResult> {
  const guess = validateGuess(body);
  if (typeof guess === "string") return error(400, guess);

  const { store } = ctx;
  const deviceHash = await ctx.hash(guess.deviceId);

  // Rate limits: device first, then IP (when known).
  const retry = { "Retry-After": String(RATE_LIMITS.device.windowSeconds) };
  const d = RATE_LIMITS.device;
  if (!(await store.checkRateLimit(`device:${deviceHash}`, d.limit, d.windowSeconds))) {
    return error(429, "Too many guesses. Slow down.", retry);
  }
  if (ctx.ip) {
    const i = RATE_LIMITS.ip;
    const ipHash = await ctx.hash(ctx.ip);
    if (!(await store.checkRateLimit(`ip:${ipHash}`, i.limit, i.windowSeconds))) {
      return error(429, "Too many guesses. Slow down.", retry);
    }
  }

  const prompt = await store.getPrompt(guess.promptId);
  if (!prompt) return error(404, "Unknown prompt.");
  if (prompt.playDate !== gameDate(ctx.now)) {
    return error(403, "This prompt is not open today.");
  }

  const answers = await store.getAnswers(prompt.questionId, prompt.poolId);
  const match = matchAnswer(guess.text, answers);

  if (!match) {
    // Log real attempts only; empty or symbol-only input isn't worth reviewing.
    if (normalize(guess.text)) await store.recordRejected(prompt.id, guess.text.trim());
    const suggestion = suggestAnswer(guess.text, answers);
    return {
      status: 200,
      body: suggestion ? { accepted: false, suggestion: suggestion.canonical } : { accepted: false },
    };
  }

  const record = await store.recordAccepted(prompt.id, match.answer.id, deviceHash);
  const score = scoreAnswer({
    seedTier: match.answer.seedTier,
    count: record.priorCount,
    total: record.priorTotal,
  });

  return {
    status: 200,
    body: {
      accepted: true,
      answerId: match.answer.id,
      canonical: match.answer.canonical,
      tier: score.tier,
      points: score.points,
    },
  };
}

/** SHA-256 hex digest (Web Crypto: works in Node and edge runtimes). */
export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
