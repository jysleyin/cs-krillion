import { describe, expect, it } from "vitest";
import type { StartedPrompt } from "@/lib/guess/handle-start";
import {
  gameReducer,
  initialGameState,
  PROMPT_SECONDS,
  promptToResume,
  secondsLeft,
  type GameAction,
  type GameState,
} from "@/lib/play/game-state";
import { emptyProgress, type DayProgress } from "@/lib/play/progress";

const PROMPTS = [
  { id: 11, position: 1 },
  { id: 12, position: 2 },
];
const TEXTS: Record<number, string> = { 11: "Name a language", 12: "Name a database" };
const JS = { kind: "accepted" as const, answerId: 1, canonical: "JavaScript", tier: "student" as const, points: 10 };

/** What POST /api/start returns for a prompt. */
const revealed = (promptId: number, secondsLeft = PROMPT_SECONDS): StartedPrompt => ({
  promptId,
  text: TEXTS[promptId],
  category: "CS",
  secondsLeft,
});
const startAt = (now: number): GameAction => ({ type: "start", now, started: revealed(11) });

const run = (actions: GameAction[], from: GameState = initialGameState) => actions.reduce(gameReducer, from);
const loaded = (
  progress: DayProgress = emptyProgress("2027-01-04"),
  prompts = PROMPTS,
  started?: StartedPrompt,
): GameAction => ({
  type: "loaded",
  date: "2027-01-04",
  prompts,
  progress,
  now: 5000,
  started,
});

describe("loading", () => {
  it("shows the intro for a fresh day", () => {
    expect(run([loaded()]).phase).toBe("intro");
  });

  it("shows 'empty' when there are no prompts", () => {
    expect(run([loaded(undefined, [])]).phase).toBe("empty");
  });

  it("shows an error when loading fails", () => {
    const s = run([{ type: "loadFailed", message: "boom" }]);
    expect(s).toMatchObject({ phase: "error", message: "boom" });
  });

  it("resumes at the next unanswered prompt after a reload", () => {
    const p = { ...emptyProgress("2027-01-04"), results: { "11": JS }, startedAt: { "11": 1 } };
    expect(promptToResume(PROMPTS, p)?.id).toBe(12);
    expect(run([loaded(p, PROMPTS, revealed(12))])).toMatchObject({ phase: "playing", promptId: 12 });
  });

  it("resumes a started prompt with the server's time left", () => {
    const p = { ...emptyProgress("2027-01-04"), startedAt: { "11": 1234 } };
    expect(promptToResume(PROMPTS, p)?.id).toBe(11);
    const s = run([loaded(p, PROMPTS, revealed(11, 15))]);
    expect(s).toMatchObject({ phase: "playing", promptId: 11 });
    expect(s.progress.startedAt["11"]).toBe(5000 - 10_000); // 10 s already used
    expect(secondsLeft(s.progress, 11, 5000)).toBe(15);
  });

  it("has nothing to resume on a fresh day", () => {
    expect(promptToResume(PROMPTS, emptyProgress("2027-01-04"))).toBeUndefined();
  });

  it("shows the intro if a begun day loads without its prompt", () => {
    const p = { ...emptyProgress("2027-01-04"), startedAt: { "11": 1 } };
    expect(run([loaded(p)]).phase).toBe("intro");
  });

  it("goes straight to results when every prompt is answered", () => {
    const p = { ...emptyProgress("2027-01-04"), results: { "11": JS, "12": { kind: "missed" as const } } };
    const s = run([loaded(p)]);
    expect(s.phase).toBe("results");
    expect(s.progress.completed).toBe(true);
  });
});

describe("playing", () => {
  const playing = () => run([loaded(), startAt(1000)]);

  it("starts the first prompt and its timer, keeping its text", () => {
    const s = playing();
    expect(s).toMatchObject({ phase: "playing", promptId: 11 });
    expect(s.progress.startedAt).toEqual({ "11": 1000 });
    expect(s.progress.revealed).toEqual({ "11": { text: "Name a language", category: "CS" } });
  });

  it("ignores a revealed prompt that isn't the next one", () => {
    const intro = run([loaded()]);
    expect(gameReducer(intro, { type: "start", now: 1, started: revealed(12) })).toBe(intro);
  });

  it("shows an error when the server won't reveal the prompt", () => {
    const s = run([loaded(), { type: "startFailed", message: "Finish the earlier prompts first." }]);
    expect(s).toMatchObject({ phase: "error", message: "Finish the earlier prompts first." });
  });

  it("ignores start outside the intro", () => {
    const s = playing();
    expect(gameReducer(s, startAt(9999))).toBe(s);
  });

  it("marks a guess pending, and ignores a second submit meanwhile", () => {
    const s = run([{ type: "submit" }], playing());
    expect(s.pending).toBe(true);
    expect(gameReducer(s, { type: "submit" })).toBe(s);
  });

  it("shows a suggestion instead of the 'not on the list' message", () => {
    const s = run([{ type: "submit" }, { type: "rejected", suggestion: "Merge sort" }], playing());
    expect(s).toMatchObject({ phase: "playing", pending: false, message: null, suggestion: "Merge sort" });
  });

  it("clears the suggestion on the next submit and when the prompt ends", () => {
    const shown = run([{ type: "submit" }, { type: "rejected", suggestion: "Merge sort" }], playing());
    expect(gameReducer(shown, { type: "submit" }).suggestion).toBeNull();
    expect(run([{ type: "submit" }, { type: "accepted", result: JS }], shown).suggestion).toBeNull();
    expect(run([{ type: "timeUp" }, { type: "missed" }], shown).suggestion).toBeNull();
  });

  it("turns a suggested final guess into a miss when time is up", () => {
    const s = run([{ type: "timeUp" }, { type: "submit" }, { type: "rejected", suggestion: "Merge sort" }], playing());
    expect(s.progress.results["11"]).toEqual({ kind: "missed" });
  });

  it("keeps playing after a wrong answer, with feedback", () => {
    const s = run([{ type: "submit" }, { type: "rejected" }], playing());
    expect(s).toMatchObject({ phase: "playing", pending: false, message: "Not on the list. Try another." });
    expect(s.progress.results).toEqual({});
  });

  it("clears feedback on the next submit", () => {
    const s = run([{ type: "submit" }, { type: "rejected" }, { type: "submit" }], playing());
    expect(s.message).toBeNull();
  });

  it("reveals an accepted answer and records it", () => {
    const s = run([{ type: "submit" }, { type: "accepted", result: JS }], playing());
    expect(s).toMatchObject({ phase: "reveal", promptId: 11, pending: false });
    expect(s.progress.results["11"]).toEqual(JS);
  });

  it("shows a request failure and lets the player retry", () => {
    const s = run([{ type: "submit" }, { type: "requestFailed", message: "offline" }], playing());
    expect(s).toMatchObject({ phase: "playing", pending: false, message: "offline" });
  });
});

describe("time running out", () => {
  const playing = () => run([loaded(), startAt(1000)]);

  it("records a miss when nothing was typed", () => {
    const s = run([{ type: "timeUp" }, { type: "missed" }], playing());
    expect(s.phase).toBe("reveal");
    expect(s.progress.results["11"]).toEqual({ kind: "missed" });
  });

  it("accepts a final auto-submitted guess", () => {
    const s = run([{ type: "timeUp" }, { type: "submit" }, { type: "accepted", result: JS }], playing());
    expect(s.progress.results["11"]).toEqual(JS);
  });

  it("turns a rejected final guess into a miss", () => {
    const s = run([{ type: "timeUp" }, { type: "submit" }, { type: "rejected" }], playing());
    expect(s).toMatchObject({ phase: "reveal" });
    expect(s.progress.results["11"]).toEqual({ kind: "missed" });
  });

  it("turns a failed final request into a miss", () => {
    const s = run([{ type: "timeUp" }, { type: "submit" }, { type: "requestFailed", message: "x" }], playing());
    expect(s.progress.results["11"]).toEqual({ kind: "missed" });
  });

  it("accepts a guess that was already in flight when time ran out", () => {
    const s = run([{ type: "submit" }, { type: "timeUp" }, { type: "accepted", result: JS }], playing());
    expect(s.progress.results["11"]).toEqual(JS);
  });
});

describe("moving on", () => {
  it("goes to the next prompt, then to results", () => {
    let s = run([loaded(), startAt(1000), { type: "submit" }, { type: "accepted", result: JS }]);
    expect(gameReducer(s, { type: "next", now: 2000 })).toBe(s); // waits for the server's prompt
    s = gameReducer(s, { type: "next", now: 2000, started: revealed(12) });
    expect(s).toMatchObject({ phase: "playing", promptId: 12, expired: false, message: null });
    expect(s.progress.startedAt["12"]).toBe(2000);

    s = run([{ type: "timeUp" }, { type: "missed" }, { type: "next", now: 3000 }], s);
    expect(s.phase).toBe("results");
    expect(s.progress.completed).toBe(true);
  });

  it("ignores next outside the reveal", () => {
    const s = run([loaded()]);
    expect(gameReducer(s, { type: "next", now: 1 })).toBe(s);
  });
});

describe("secondsLeft", () => {
  const p = { ...emptyProgress("2027-01-04"), startedAt: { "11": 10_000 } };
  it.each([
    [10_000, PROMPT_SECONDS],
    [20_000, 15],
    [35_000, 0],
    [99_000, 0],
  ])("at %d ms → %d s", (now, expected) => {
    expect(secondsLeft(p, 11, now)).toBe(expected);
  });

  it("never exceeds the full time (clock behind the start time)", () => {
    expect(secondsLeft(p, 11, 0)).toBe(PROMPT_SECONDS);
  });

  it("is the full time for a prompt not started yet", () => {
    expect(secondsLeft(p, 12, 99_000)).toBe(PROMPT_SECONDS);
  });
});
