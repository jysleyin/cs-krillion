// GET /api/today logic: today's prompt ids and order. No question text (that
// comes one prompt at a time from POST /api/start) and no answers.

import { gameDate } from "@/lib/game/dates";

export interface TodayPrompt {
  id: number;
  position: number;
}

export interface TodayResponse {
  date: string; // YYYY-MM-DD (America/New_York)
  prompts: TodayPrompt[];
}

export interface PromptRow {
  id: number;
  play_date: string;
  position: number;
}

export interface TodaySource {
  /** Prompts scheduled on `date`. */
  listPrompts(date: string): Promise<PromptRow[]>;
}

export async function getToday(source: TodaySource, now: Date = new Date()): Promise<TodayResponse> {
  const date = gameDate(now);
  const rows = await source.listPrompts(date);
  const prompts = rows
    .filter((r) => r.play_date === date)
    .map((r) => ({ id: r.id, position: r.position }))
    .sort((a, b) => a.position - b.position);
  return { date, prompts };
}
