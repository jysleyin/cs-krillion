// Player state kept in localStorage (no login in the MVP).
//
//   edgecase:device          random device ID (UUID)
//   edgecase:day:YYYY-MM-DD  that day's progress
//   edgecase:completed       list of dates the player finished (for streaks)

import { previousDate } from "@/lib/game/dates";
import { isTier, type Tier } from "@/lib/game/tiers";

export type PromptResult =
  | { kind: "accepted"; answerId: number; canonical: string; tier: Tier; points: number }
  | { kind: "missed" };

export interface DayProgress {
  date: string;
  /** promptId → result */
  results: Record<string, PromptResult>;
  /** promptId → epoch ms when its timer started (from the server's time left) */
  startedAt: Record<string, number>;
  /** promptId → the prompt's text, kept as the server reveals it (for results) */
  revealed: Record<string, RevealedPrompt>;
  completed: boolean;
  /** Filled in the next day from GET /api/final. */
  final?: FinalScore;
}

export interface RevealedPrompt {
  text: string;
  category: string;
}

export interface FinalScore {
  points: number;
  /** promptId → final tier of the answer the player gave */
  tiers: Record<string, Tier>;
}

/** The subset of the Web Storage API we use (lets tests pass a fake). */
export type KeyValueStore = Pick<Storage, "getItem" | "setItem">;

const DEVICE_KEY = "edgecase:device";
const COMPLETED_KEY = "edgecase:completed";
const dayKey = (date: string) => `edgecase:day:${date}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function emptyProgress(date: string): DayProgress {
  return { date, results: {}, startedAt: {}, revealed: {}, completed: false };
}

export function getDeviceId(store: KeyValueStore, newId: () => string = () => crypto.randomUUID()): string {
  const existing = store.getItem(DEVICE_KEY);
  if (existing && UUID.test(existing)) return existing;
  const id = newId();
  store.setItem(DEVICE_KEY, id);
  return id;
}

function parseResult(v: unknown): PromptResult | null {
  if (typeof v !== "object" || v === null) return null;
  const r = v as Record<string, unknown>;
  if (r.kind === "missed") return { kind: "missed" };
  if (
    r.kind === "accepted" &&
    Number.isInteger(r.answerId) &&
    typeof r.canonical === "string" &&
    isTier(r.tier) &&
    Number.isInteger(r.points)
  ) {
    return { kind: "accepted", answerId: r.answerId as number, canonical: r.canonical, tier: r.tier, points: r.points as number };
  }
  return null;
}

/** Load a day's progress; anything missing or malformed starts fresh. */
export function loadProgress(store: KeyValueStore, date: string): DayProgress {
  let raw: unknown;
  try {
    raw = JSON.parse(store.getItem(dayKey(date)) ?? "null");
  } catch {
    return emptyProgress(date);
  }
  if (typeof raw !== "object" || raw === null) return emptyProgress(date);
  const r = raw as Record<string, unknown>;
  if (r.date !== date) return emptyProgress(date);

  const progress = emptyProgress(date);
  if (typeof r.results === "object" && r.results !== null) {
    for (const [id, v] of Object.entries(r.results)) {
      const result = parseResult(v);
      if (result) progress.results[id] = result;
    }
  }
  if (typeof r.startedAt === "object" && r.startedAt !== null) {
    for (const [id, v] of Object.entries(r.startedAt)) {
      if (typeof v === "number" && Number.isFinite(v)) progress.startedAt[id] = v;
    }
  }
  if (typeof r.revealed === "object" && r.revealed !== null) {
    for (const [id, v] of Object.entries(r.revealed)) {
      const p = v as Record<string, unknown> | null;
      if (p && typeof p.text === "string" && typeof p.category === "string") {
        progress.revealed[id] = { text: p.text, category: p.category };
      }
    }
  }
  progress.completed = r.completed === true;
  const final = parseFinal(r.final);
  if (final) progress.final = final;
  return progress;
}

function parseFinal(v: unknown): FinalScore | null {
  if (typeof v !== "object" || v === null) return null;
  const f = v as Record<string, unknown>;
  if (!Number.isInteger(f.points) || typeof f.tiers !== "object" || f.tiers === null) return null;
  const tiers: Record<string, Tier> = {};
  for (const [id, t] of Object.entries(f.tiers)) if (isTier(t)) tiers[id] = t;
  return { points: f.points as number, tiers };
}
export function saveProgress(store: KeyValueStore, progress: DayProgress): void {
  store.setItem(dayKey(progress.date), JSON.stringify(progress));
  if (progress.completed) markCompleted(store, progress.date);
}

export function completedDates(store: KeyValueStore): string[] {
  try {
    const raw = JSON.parse(store.getItem(COMPLETED_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((d): d is string => typeof d === "string" && DATE.test(d)) : [];
  } catch {
    return [];
  }
}

function markCompleted(store: KeyValueStore, date: string): void {
  const dates = completedDates(store);
  if (!dates.includes(date)) store.setItem(COMPLETED_KEY, JSON.stringify([...dates, date].sort()));
}

/**
 * Consecutive days finished, counting back from today — or from yesterday if
 * today isn't finished yet (an unfinished today doesn't break the streak).
 */
export function streak(dates: readonly string[], today: string): number {
  const done = new Set(dates);
  let day = done.has(today) ? today : previousDate(today);
  let count = 0;
  while (done.has(day)) {
    count++;
    day = previousDate(day);
  }
  return count;
}

export function totalPoints(progress: DayProgress): number {
  return Object.values(progress.results).reduce((sum, r) => sum + (r.kind === "accepted" ? r.points : 0), 0);
}
