// GET /api/today logic: today's prompts, no answers.

import { gameDate } from "@/lib/game/dates";

export interface TodayPrompt {
  id: number;
  position: number;
  text: string;
  category: string;
}

export interface TodayResponse {
  date: string; // YYYY-MM-DD (America/New_York)
  prompts: TodayPrompt[];
}

export interface PromptRow {
  id: number;
  play_date: string;
  position: number;
  questions: { text: string; category: string } | null;
}

export interface TodaySource {
  /** Prompts visible to the public role (Row Level Security limits them to today). */
  listPrompts(): Promise<PromptRow[]>;
}

export async function getToday(source: TodaySource, now: Date = new Date()): Promise<TodayResponse> {
  const date = gameDate(now);
  const rows = await source.listPrompts();
  const prompts = rows
    // RLS already filters by the database's clock; this also guards the
    // seconds around midnight when the two clocks could disagree.
    .filter((r) => r.play_date === date && r.questions)
    .map((r) => ({ id: r.id, position: r.position, text: r.questions!.text, category: r.questions!.category }))
    .sort((a, b) => a.position - b.position);
  return { date, prompts };
}
