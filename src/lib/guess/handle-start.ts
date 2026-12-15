// POST /api/start logic: reveal one prompt and start its timer on the server.
// Independent of Next.js and Supabase so it can be unit-tested with a fake
// store; the route wires in the Supabase store.
//
// A prompt's text is revealed only once every earlier prompt of the day has
// been answered or has run out of time for this device, so the whole day
// can't be read ahead of time.

import { gameDate } from "@/lib/game/dates";
import { PROMPT_SECONDS, secondsLeftAfter } from "@/lib/game/timer";
import { checkLimits, error, type ErrorResult, type PromptState, type RateLimitStore } from "./handle-guess";

export interface DayPrompt {
  id: number;
  position: number;
  text: string;
  category: string;
}

export interface StartStore extends RateLimitStore {
  /** Every prompt scheduled on `playDate`, with its question. */
  getDayPrompts(playDate: string): Promise<DayPrompt[]>;
  getDeviceDay(deviceHash: string, playDate: string): Promise<PromptState[]>;
  /** Start the timer if it isn't running yet; seconds since the (first) start. */
  startPrompt(promptId: number, deviceHash: string): Promise<number>;
}

export interface StartContext {
  store: StartStore;
  ip: string | null;
  now?: Date;
  hash: (value: string) => Promise<string>;
}

export interface StartedPrompt {
  promptId: number;
  text: string;
  category: string;
  /** Seconds left on the server's timer (0 if it already ran out). */
  secondsLeft: number;
}

export type StartResult = { status: 200; body: StartedPrompt } | ErrorResult;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateStart(body: unknown): { promptId: number; deviceId: string } | string {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return "Body must be a JSON object.";
  }
  const { promptId, deviceId } = body as Record<string, unknown>;
  if (typeof promptId !== "number" || !Number.isSafeInteger(promptId) || promptId < 1) {
    return "promptId must be a positive integer.";
  }
  if (typeof deviceId !== "string" || !UUID.test(deviceId)) {
    return "deviceId must be a UUID.";
  }
  return { promptId, deviceId: deviceId.toLowerCase() };
}

/** A prompt is done once it's answered or its time has run out. */
const isDone = (s: PromptState | undefined) =>
  !!s && (s.answerId !== null || (s.elapsedSeconds !== null && s.elapsedSeconds >= PROMPT_SECONDS));

export async function handleStart(body: unknown, ctx: StartContext): Promise<StartResult> {
  const input = validateStart(body);
  if (typeof input === "string") return error(400, input);

  const { store } = ctx;
  const deviceHash = await ctx.hash(input.deviceId);
  const limited = await checkLimits(store, deviceHash, ctx.ip, ctx.hash);
  if (limited) return limited;

  // Only today's prompts can be started: an unknown or past prompt id looks
  // the same, so this can't be used to read other days.
  const date = gameDate(ctx.now);
  const prompts = await store.getDayPrompts(date);
  const prompt = prompts.find((p) => p.id === input.promptId);
  if (!prompt) return error(404, "That prompt isn't open today.");

  const day = new Map((await store.getDeviceDay(deviceHash, date)).map((s) => [s.promptId, s]));
  const started = day.get(prompt.id)?.elapsedSeconds ?? null;
  // Calling again for a started prompt resumes it (after a reload) without
  // resetting the clock; only a new start has to wait its turn.
  if (started === null) {
    const waiting = prompts.some((p) => p.position < prompt.position && !isDone(day.get(p.id)));
    if (waiting) return error(409, "Finish the earlier prompts first.");
  }

  const elapsed = await store.startPrompt(prompt.id, deviceHash);
  return {
    status: 200,
    body: { promptId: prompt.id, text: prompt.text, category: prompt.category, secondsLeft: secondsLeftAfter(elapsed) },
  };
}
