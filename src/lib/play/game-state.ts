// The game screen's state machine. Pure: the Game component does the side
// effects (fetching, timers, localStorage) and dispatches these actions.
//
//   loading → intro → playing ⇄ reveal → results
//                 ↘ empty (no prompts today), error

import type { TodayPrompt } from "@/lib/today/get-today";
import { emptyProgress, type DayProgress, type PromptResult } from "./progress";

export const PROMPT_SECONDS = 25;

export type Phase = "loading" | "error" | "empty" | "intro" | "playing" | "reveal" | "results";

export interface GameState {
  phase: Phase;
  message: string | null; // error text or guess feedback
  date: string;
  prompts: TodayPrompt[];
  progress: DayProgress;
  /** Prompt being played, or just revealed. */
  promptId: number | null;
  pending: boolean; // a guess is in flight
  expired: boolean; // the current prompt's timer ran out
  /** "Did you mean …?" offered for the last rejected guess. */
  suggestion: string | null;
}

export type GameAction =
  | { type: "loadFailed"; message: string }
  | { type: "loaded"; date: string; prompts: TodayPrompt[]; progress: DayProgress; now: number }
  | { type: "start"; now: number }
  | { type: "submit" }
  | { type: "rejected"; suggestion?: string }
  | { type: "accepted"; result: Extract<PromptResult, { kind: "accepted" }> }
  | { type: "requestFailed"; message: string }
  | { type: "timeUp" }
  | { type: "missed" }
  | { type: "next"; now: number };

export const initialGameState: GameState = {
  phase: "loading",
  message: null,
  date: "",
  prompts: [],
  progress: emptyProgress(""),
  promptId: null,
  pending: false,
  expired: false,
  suggestion: null,
};

export function nextUnanswered(prompts: TodayPrompt[], progress: DayProgress): TodayPrompt | undefined {
  return prompts.find((p) => !progress.results[p.id]);
}

/** Seconds left on a prompt's timer (0 when out of time or not started). */
export function secondsLeft(progress: DayProgress, promptId: number, now: number): number {
  const started = progress.startedAt[promptId];
  if (started === undefined) return PROMPT_SECONDS;
  return Math.min(PROMPT_SECONDS, Math.max(0, PROMPT_SECONDS - (now - started) / 1000));
}

function startPrompt(state: GameState, promptId: number, now: number): GameState {
  const startedAt = state.progress.startedAt[promptId] !== undefined
    ? state.progress.startedAt
    : { ...state.progress.startedAt, [promptId]: now };
  return {
    ...state,
    phase: "playing",
    promptId,
    message: null,
    pending: false,
    expired: false,
    suggestion: null,
    progress: { ...state.progress, startedAt },
  };
}

function record(state: GameState, result: PromptResult): GameState {
  if (state.promptId === null) return state;
  return {
    ...state,
    phase: "reveal",
    pending: false,
    message: null,
    suggestion: null,
    progress: { ...state.progress, results: { ...state.progress.results, [state.promptId]: result } },
  };
}

function finish(state: GameState): GameState {
  return { ...state, phase: "results", promptId: null, message: null, progress: { ...state.progress, completed: true } };
}

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case "loadFailed":
      return { ...state, phase: "error", message: action.message };

    case "loaded": {
      const base: GameState = {
        ...initialGameState,
        date: action.date,
        prompts: action.prompts,
        progress: action.progress,
      };
      if (action.prompts.length === 0) return { ...base, phase: "empty" };
      const next = nextUnanswered(action.prompts, action.progress);
      if (!next) return finish(base);
      // Resume mid-game after a reload; otherwise show the intro.
      const begun = Object.keys(action.progress.results).length > 0 || action.progress.startedAt[next.id] !== undefined;
      return begun ? startPrompt(base, next.id, action.now) : { ...base, phase: "intro" };
    }

    case "start": {
      if (state.phase !== "intro") return state;
      const next = nextUnanswered(state.prompts, state.progress);
      return next ? startPrompt(state, next.id, action.now) : finish(state);
    }

    case "submit":
      return state.phase === "playing" && !state.pending
        ? { ...state, pending: true, message: null, suggestion: null }
        : state;

    case "rejected":
      if (state.phase !== "playing") return state;
      // A rejected final guess (after time ran out) ends the prompt.
      if (state.expired) return record(state, { kind: "missed" });
      return action.suggestion
        ? { ...state, pending: false, message: null, suggestion: action.suggestion }
        : { ...state, pending: false, message: "Not on the list. Try another." };

    case "accepted":
      return state.phase === "playing" ? record(state, action.result) : state;

    case "requestFailed":
      if (state.phase !== "playing") return state;
      if (state.expired) return record(state, { kind: "missed" });
      return { ...state, pending: false, message: action.message };

    case "timeUp":
      return state.phase === "playing" ? { ...state, expired: true } : state;

    case "missed":
      return state.phase === "playing" ? record(state, { kind: "missed" }) : state;

    case "next": {
      if (state.phase !== "reveal") return state;
      const next = nextUnanswered(state.prompts, state.progress);
      return next ? startPrompt(state, next.id, action.now) : finish(state);
    }
  }
}
