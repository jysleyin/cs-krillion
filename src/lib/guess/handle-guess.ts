// POST /api/guess logic, independent of Next.js and Supabase so it can be
// unit-tested with a fake store. The route wires in the Supabase store.

import { gameDate } from "@/lib/game/dates";
import { matchAnswer, suggestAnswer, type AnswerEntry } from "@/lib/game/match";
import { normalize } from "@/lib/game/normalize";
import { scoreAnswer } from "@/lib/game/scoring";
import type { Tier } from "@/lib/game/tiers";
import { GUESS_GRACE_SECONDS, PROMPT_SECONDS } from "@/lib/game/timer";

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
  /** The answer that stands: the device's first accepted answer for the prompt. */
  answerId: number;
  /** History for that answer, without this device's own count. */
  priorCount: number;
  priorTotal: number;
}

/** One of the day's prompts, as one device has played it so far. */
export interface PromptState {
  promptId: number;
  /** Seconds since this device started the prompt (database clock); null if not started. */
  elapsedSeconds: number | null;
  /** The device's locked (first accepted) answer; null if none yet. */
  answerId: number | null;
}

export interface RateLimitStore {
  checkRateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean>;
}

export interface GuessStore extends RateLimitStore {
  getPrompt(promptId: number): Promise<PromptInfo | null>;
  /** Every prompt on `playDate`, with this device's start and answer. */
  getDeviceDay(deviceHash: string, playDate: string): Promise<PromptState[]>;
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

export interface ErrorResult {
  status: number;
  body: { error: string };
  headers?: Record<string, string>;
}

export const error = (status: number, message: string, headers?: Record<string, string>): ErrorResult => ({
  status,
  body: { error: message },
  headers,
});

/** Per-device, then per-IP (when known) rate limits: a 429 result, or null when under both. */
export async function checkLimits(
  store: RateLimitStore,
  deviceHash: string,
  ip: string | null,
  hash: (value: string) => Promise<string>,
): Promise<ErrorResult | null> {
  const retry = { "Retry-After": String(RATE_LIMITS.device.windowSeconds) };
  const d = RATE_LIMITS.device;
  if (!(await store.checkRateLimit(`device:${deviceHash}`, d.limit, d.windowSeconds))) {
    return error(429, "Too many guesses. Slow down.", retry);
  }
  if (ip) {
    const i = RATE_LIMITS.ip;
    const ipHash = await hash(ip);
    if (!(await store.checkRateLimit(`ip:${ipHash}`, i.limit, i.windowSeconds))) {
      return error(429, "Too many guesses. Slow down.", retry);
    }
  }
  return null;
}

export async function handleGuess(body: unknown, ctx: GuessContext): Promise<GuessResult> {
  const guess = validateGuess(body);
  if (typeof guess === "string") return error(400, guess);

  const { store } = ctx;
  const deviceHash = await ctx.hash(guess.deviceId);

  const limited = await checkLimits(store, deviceHash, ctx.ip, ctx.hash);
  if (limited) return limited;

  const prompt = await store.getPrompt(guess.promptId);
  if (!prompt) return error(404, "Unknown prompt.");
  if (prompt.playDate !== gameDate(ctx.now)) {
    return error(403, "This prompt is not open today.");
  }

  // The timer lives on the server: a guess counts only while this device's
  // clock for the prompt is running, plus a little grace for latency.
  const day = await store.getDeviceDay(deviceHash, prompt.playDate);
  const state = day.find((s) => s.promptId === prompt.id);
  const elapsed = state?.elapsedSeconds ?? null;
  if (elapsed === null) return error(409, "Start this prompt first.");
  if (elapsed > PROMPT_SECONDS + GUESS_GRACE_SECONDS) return error(409, "Time's up for this prompt.");

  const answers = await store.getAnswers(prompt.questionId, prompt.poolId);

  // One answer per device per prompt: once one is accepted, every later guess
  // gets that same answer back. The new text isn't checked at all, so
  // "accepted" vs "rejected" can't be used to test other answers either.
  const locked = state?.answerId != null ? answers.find((a) => a.id === state.answerId) : undefined;
  if (locked) return accepted(answers, await store.recordAccepted(prompt.id, locked.id, deviceHash));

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

  // If another request from this device was accepted first (a race), the
  // record names that answer, and that's the one scored and returned.
  return accepted(answers, await store.recordAccepted(prompt.id, match.answer.id, deviceHash));
}

/** The response for the answer that stands, scored against everyone else's history. */
function accepted(answers: AnswerEntry[], record: AcceptedRecord): GuessResult {
  const answer = answers.find((a) => a.id === record.answerId);
  if (!answer) throw new Error(`answer ${record.answerId} is not in this prompt's list`);
  const score = scoreAnswer({ seedTier: answer.seedTier, count: record.priorCount, total: record.priorTotal });
  return {
    status: 200,
    body: { accepted: true, answerId: answer.id, canonical: answer.canonical, tier: score.tier, points: score.points },
  };
}

/** SHA-256 hex digest (Web Crypto: works in Node and edge runtimes). */
export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
