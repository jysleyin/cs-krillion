"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { previousDate } from "@/lib/game/dates";
import { fetchFinal, fetchToday, postGuess } from "@/lib/play/api";
import { finalScore, hasScore } from "@/lib/play/final";
import { gameReducer, initialGameState, nextUnanswered, secondsLeft } from "@/lib/play/game-state";
import {
  completedDates,
  getDeviceId,
  loadProgress,
  saveProgress,
  streak,
  totalPoints,
  type FinalScore,
} from "@/lib/play/progress";
import { AnswerForm } from "./AnswerForm";
import { Intro } from "./Intro";
import { PromptCard } from "./PromptCard";
import { Results } from "./Results";
import { RevealCard } from "./RevealCard";
import { YesterdayScore } from "./YesterdayScore";

type Yesterday = { provisional: number; final: FinalScore | null };

/** The whole daily game: loads today's prompts, runs the timer, saves progress. */
export function Game() {
  const [state, dispatch] = useReducer(gameReducer, initialGameState);
  const [text, setText] = useState("");
  // Set from the browser clock once running (not during prerender).
  const [now, setNow] = useState(0);
  const deviceId = useRef<string | null>(null);
  const [yesterday, setYesterday] = useState<Yesterday | null>(null);

  // Load today's prompts and any saved progress.
  useEffect(() => {
    let cancelled = false;
    deviceId.current = getDeviceId(localStorage);
    fetchToday()
      .then((today) => {
        if (cancelled) return;
        setNow(Date.now());
        void loadYesterday(today.date, () => cancelled, setYesterday);
        dispatch({
          type: "loaded",
          date: today.date,
          prompts: today.prompts,
          progress: loadProgress(localStorage, today.date),
          now: Date.now(),
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) dispatch({ type: "loadFailed", message: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Save progress whenever it changes.
  useEffect(() => {
    if (state.progress.date) saveProgress(localStorage, state.progress);
  }, [state.progress]);

  // Tick the clock while a prompt is being played.
  useEffect(() => {
    if (state.phase !== "playing") return;
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [state.phase]);

  const remaining = state.promptId === null ? 0 : secondsLeft(state.progress, state.promptId, now);

  useEffect(() => {
    if (state.phase === "playing" && !state.expired && remaining <= 0) dispatch({ type: "timeUp" });
  }, [state.phase, state.expired, remaining]);

  // `guess` overrides the typed text (used when accepting a suggestion).
  const submit = useCallback(async (guess: string = text) => {
    if (state.phase !== "playing" || state.pending || state.promptId === null || !deviceId.current) return;
    if (!guess.trim() && !state.expired) return;
    dispatch({ type: "submit" });
    const outcome = await postGuess({ promptId: state.promptId, text: guess, deviceId: deviceId.current });
    if (outcome.kind === "accepted") {
      dispatch({ type: "accepted", result: outcome.result });
      setText("");
    } else if (outcome.kind === "rejected") {
      dispatch({ type: "rejected", suggestion: outcome.suggestion });
      setText("");
    } else {
      dispatch({ type: "requestFailed", message: outcome.message });
    }
  }, [state.phase, state.pending, state.promptId, state.expired, text]);

  // Time ran out: auto-submit whatever is typed, or count it as missed.
  useEffect(() => {
    if (state.phase !== "playing" || !state.expired || state.pending) return;
    if (text.trim()) void submit();
    else dispatch({ type: "missed" });
  }, [state.phase, state.expired, state.pending, text, submit]);

  const next = () => {
    setText("");
    setNow(Date.now());
    dispatch({ type: "next", now: Date.now() });
  };

  const current = state.prompts.find((p) => p.id === state.promptId);
  const index = current ? state.prompts.indexOf(current) : -1;

  return (
    <main className="mx-auto flex h-dvh w-full max-w-md flex-col gap-4 p-4">
      {state.phase === "loading" && <Status>Loading today&apos;s prompts…</Status>}
      {state.phase === "error" && <Status tone="error">{state.message}</Status>}
      {state.phase === "empty" && <Status>No prompts today. Check back tomorrow.</Status>}

      {(state.phase === "intro" || state.phase === "results") && yesterday && (
        <YesterdayScore provisional={yesterday.provisional} final={yesterday.final} />
      )}

      {state.phase === "intro" && (
        <Intro
          promptCount={state.prompts.length}
          streak={streak(completedDates(localStorage), state.date)}
          onStart={() => {
            setNow(Date.now());
            dispatch({ type: "start", now: Date.now() });
          }}
        />
      )}

      {(state.phase === "playing" || state.phase === "reveal") && current && (
        <>
          <PromptCard prompt={current} number={index + 1} total={state.prompts.length} />
          <div className="flex-1" />
          {state.phase === "playing" ? (
            <AnswerForm
              key={current.id}
              value={text}
              onChange={setText}
              onSubmit={() => void submit()}
              secondsLeft={remaining}
              pending={state.pending}
              message={state.message}
              suggestion={state.suggestion}
              onAcceptSuggestion={(s) => void submit(s)}
            />
          ) : (
            <RevealCard
              result={state.progress.results[current.id]}
              isLast={!nextUnanswered(state.prompts, state.progress)}
              onNext={next}
            />
          )}
        </>
      )}

      {state.phase === "results" && (
        <Results
          date={state.date}
          prompts={state.prompts}
          progress={state.progress}
          streak={streak([...completedDates(localStorage), state.date], state.date)}
        />
      )}
    </main>
  );
}

/**
 * Yesterday's score, finalized once the nightly job has run. The final score
 * is fetched once, then saved with that day's progress.
 */
async function loadYesterday(today: string, cancelled: () => boolean, show: (y: Yesterday) => void) {
  const progress = loadProgress(localStorage, previousDate(today));
  if (!hasScore(progress)) return;
  const provisional = totalPoints(progress);
  if (progress.final) return show({ provisional, final: progress.final });

  show({ provisional, final: null });
  const response = await fetchFinal(progress.date);
  const final = response && finalScore(progress, response);
  if (!final || cancelled()) return;
  saveProgress(localStorage, { ...progress, final });
  show({ provisional, final });
}

function Status({ children, tone }: { children: React.ReactNode; tone?: "error" }) {
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`m-auto text-center font-pixel ${tone === "error" ? "text-danger" : "text-ink-muted"}`}>
      {children}
    </p>
  );
}
