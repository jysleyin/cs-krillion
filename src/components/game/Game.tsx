"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { HeightMeter } from "@/components/scene/HeightMeter";
import { playSound } from "@/lib/audio/sfx";
import { Scene } from "@/components/scene/Scene";
import { TierLadder } from "@/components/scene/TierLadder";
import { previousDate } from "@/lib/game/dates";
import { fetchFinal, fetchToday, postGuess, startPrompt } from "@/lib/play/api";
import { finalScore, hasScore } from "@/lib/play/final";
import { gameReducer, initialGameState, nextUnanswered, promptToResume, secondsLeft } from "@/lib/play/game-state";
import {
  completedDates,
  getDeviceId,
  loadProgress,
  saveProgress,
  streak,
  totalPoints,
  type DayProgress,
  type FinalScore,
} from "@/lib/play/progress";
import { cameraFor, caughtTiers, currentTier } from "@/lib/scene/climb";
import { PAN_MS, useIsPhone, useReducedMotion } from "@/lib/scene/hooks";
import { metersFor } from "@/lib/scene/world";
import { AnswerForm } from "./AnswerForm";
import { Intro } from "./Intro";
import { PromptCard } from "./PromptCard";
import { Results } from "./Results";
import { RevealCard } from "./RevealCard";
import { SoundToggle } from "./SoundToggle";
import { YesterdayScore } from "./YesterdayScore";

export type Yesterday = { progress: DayProgress; provisional: number; final: FinalScore | null };

/** The whole daily game: loads today's prompts, runs the timer, saves progress. */
export function Game() {
  const [state, dispatch] = useReducer(gameReducer, initialGameState);
  const [text, setText] = useState("");
  // Set from the browser clock once running (not during prerender).
  const [now, setNow] = useState(0);
  const deviceId = useRef<string | null>(null);
  const [yesterday, setYesterday] = useState<Yesterday | null>(null);

  // Camera pans (skipped with reduced motion). Timers start only after a pan,
  // so panning never eats into the 25 seconds.
  const panMs = useReducedMotion() ? 0 : PAN_MS;
  // Phones skip the pan back down between prompts (it lags and glitches there):
  // the tree snaps back to the roots instead.
  const isPhone = useIsPhone();
  const [dropping, setDropping] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [revealedId, setRevealedId] = useState<number | null>(null);
  const timeouts = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = useCallback((ms: number, fn: () => void) => {
    timeouts.current.push(setTimeout(fn, ms));
  }, []);
  useEffect(() => {
    const list = timeouts.current;
    return () => list.forEach(clearTimeout);
  }, []);

  // Load today's prompt list and any saved progress. Mid-game (after a
  // reload), the server re-reveals the current prompt with its time left.
  useEffect(() => {
    let cancelled = false;
    const device = getDeviceId(localStorage);
    deviceId.current = device;
    (async () => {
      const today = await fetchToday();
      if (cancelled) return;
      void loadYesterday(today.date, () => cancelled, setYesterday);
      const progress = loadProgress(localStorage, today.date);
      const resume = promptToResume(today.prompts, progress);
      const outcome = resume ? await startPrompt({ promptId: resume.id, deviceId: device }) : null;
      if (cancelled) return;
      if (outcome?.kind === "failed") return dispatch({ type: "loadFailed", message: outcome.message });
      setNow(Date.now());
      dispatch({
        type: "loaded",
        date: today.date,
        prompts: today.prompts,
        progress,
        now: Date.now(),
        started: outcome?.prompt,
      });
    })().catch((err: unknown) => {
      if (!cancelled) dispatch({ type: "loadFailed", message: err instanceof Error ? err.message : String(err) });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  /** Ask the server for the next prompt (starting its timer), then play it. */
  const reveal = useCallback(
    async (kind: "start" | "next") => {
      const target = nextUnanswered(state.prompts, state.progress);
      if (!target || !deviceId.current) return dispatch({ type: "next", now: Date.now() });
      const outcome = await startPrompt({ promptId: target.id, deviceId: deviceId.current });
      setNow(Date.now());
      if (outcome.kind === "failed") return dispatch({ type: "startFailed", message: outcome.message });
      dispatch({ type: kind, now: Date.now(), started: outcome.prompt });
    },
    [state.prompts, state.progress],
  );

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

  const submit = useCallback(async () => {
    const guess = text;
    if (state.phase !== "playing" || state.pending || state.promptId === null || !deviceId.current) return;
    if (!guess.trim() && !state.expired) return;
    dispatch({ type: "submit" });
    const outcome = await postGuess({ promptId: state.promptId, text: guess, deviceId: deviceId.current });
    if (outcome.kind === "accepted") {
      playSound("climb");
      dispatch({ type: "accepted", result: outcome.result });
      setText("");
    } else if (outcome.kind === "rejected") {
      playSound("wrong");
      dispatch({ type: "rejected", suggestion: outcome.suggestion });
      // Krillion-style: put the suggestion in the box; Enter submits it.
      setText(outcome.suggestion ?? "");
    } else {
      dispatch({ type: "requestFailed", message: outcome.message });
    }
  }, [state.phase, state.pending, state.promptId, state.expired, text]);

  // Time ran out: auto-submit whatever is typed, or count it as missed.
  useEffect(() => {
    if (state.phase !== "playing" || !state.expired || state.pending) return;
    if (text.trim()) void submit();
    else {
      playSound("timeUp");
      dispatch({ type: "missed" });
    }
  }, [state.phase, state.expired, state.pending, text, submit]);

  const tier = currentTier(state);
  const climbed = state.phase === "reveal" && tier !== null;

  // An accepted answer: pan up first, then pop in the reveal card.
  useEffect(() => {
    if (state.phase !== "reveal" || !climbed || panMs === 0) return;
    const id = setTimeout(() => setRevealedId(state.promptId), panMs);
    return () => clearTimeout(id);
  }, [state.phase, state.promptId, climbed, panMs]);
  const showReveal = !climbed || panMs === 0 || revealedId === state.promptId;
  // Caught the butterfly: it bursts once the camera reaches the treetop.
  const burstKey = climbed && tier === "edge_case" && showReveal ? state.promptId : null;

  // Sounds: the catch jingle when the reveal card pops in (once per prompt),
  // ticks for the last 5 seconds, and a jingle on reaching the results.
  const jingled = useRef<number | null>(null);
  useEffect(() => {
    if (state.phase !== "reveal" || !showReveal || !tier || jingled.current === state.promptId) return;
    jingled.current = state.promptId;
    playSound(`catch_${tier}`);
  }, [state.phase, showReveal, tier, state.promptId]);
  const secs = Math.ceil(remaining);
  useEffect(() => {
    if (state.phase === "playing" && secs > 0 && secs <= 5) playSound("tick");
  }, [state.phase, secs]);
  const lastPhase = useRef(state.phase);
  useEffect(() => {
    if (state.phase === "results" && lastPhase.current === "reveal") playSound("results");
    lastPhase.current = state.phase;
  }, [state.phase]);

  // The prompt is requested only once the pan is over: the server starts its
  // timer when it reveals the text.
  const start = () => {
    if (dropping) return;
    playSound("drop");
    setDropping(true);
    const go = () => void reveal("start").finally(() => setDropping(false));
    if (panMs === 0) return go();
    later(panMs, go);
  };

  const next = () => {
    if (leaving) return;
    const isLast = !nextUnanswered(state.prompts, state.progress);
    if (isLast) return dispatch({ type: "next", now: Date.now() });
    playSound("next");
    setLeaving(true);
    const go = () => {
      setText("");
      void reveal("next").finally(() => setLeaving(false));
    };
    // Back down to the roots before the next timer starts (phones snap instead).
    if (panMs === 0 || isPhone || !climbed) return go();
    later(panMs, go);
  };

  const caught = useMemo(() => caughtTiers(state.progress), [state.progress]);
  const camera = cameraFor(state, { dropping, leaving });
  const meters = metersFor(camera);
  // On phones the reset to the roots jumps: while leaving (the next prompt is
  // being fetched) and while playing, when the camera only moves for that reset.
  const moveMs = isPhone && (leaving || state.phase === "playing") ? 0 : panMs;
  const inGame = state.phase === "playing" || state.phase === "reveal" || state.phase === "results";
  const onResults = state.phase === "results";

  const current = state.prompts.find((p) => p.id === state.promptId);
  const index = current ? state.prompts.indexOf(current) : -1;
  const revealed = current ? state.progress.revealed[current.id] : undefined;

  return (
    <>
      <Scene camera={camera} caught={caught} panMs={moveMs} burstKey={burstKey} />

      <main
        className={`relative mx-auto flex h-dvh w-full flex-col gap-4 p-4 ${
          onResults
            ? "max-w-[600px] overflow-y-auto pt-14 lg:pt-6" // one centered column, phone and desktop
            : `max-w-md ${inGame ? "pr-12 lg:mx-6 lg:h-auto lg:max-h-dvh lg:pt-6 lg:pr-4" : ""}`
        }`}
      >
        {state.phase === "loading" && <Status>Loading today&apos;s prompts…</Status>}
        {state.phase === "error" && <Status tone="error">{state.message}</Status>}
        {state.phase === "empty" && <Status>No prompts today. Check back tomorrow.</Status>}

        {(state.phase === "intro" || state.phase === "results") && yesterday && (
          <YesterdayScore progress={yesterday.progress} provisional={yesterday.provisional} final={yesterday.final} />
        )}

        {state.phase === "intro" && (
          <Intro
            promptCount={state.prompts.length}
            streak={streak(completedDates(localStorage), state.date)}
            onStart={start}
            busy={dropping}
          />
        )}

        {(state.phase === "playing" || state.phase === "reveal") && current && revealed && (
          <>
            {/* Prompt, timer and input share one panel at the top: the phone keyboard can't cover it. */}
            <PromptCard prompt={revealed} number={index + 1} total={state.prompts.length}>
              {state.phase === "playing" && (
                <AnswerForm
                  key={current.id}
                  value={text}
                  onChange={setText}
                  onSubmit={() => void submit()}
                  secondsLeft={remaining}
                  pending={state.pending}
                  message={state.message}
                  suggestion={state.suggestion}
                />
              )}
            </PromptCard>
            {state.phase === "reveal" && (
              <>
                <div className="flex-1 lg:hidden" />
                {showReveal && (
                  <RevealCard
                    result={state.progress.results[current.id]}
                    isLast={!nextUnanswered(state.prompts, state.progress)}
                    onNext={next}
                    busy={leaving}
                  />
                )}
              </>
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

      {inGame && (
        <>
          {/* Phone: height meter on the right edge (not on results: the score hero replaces it). */}
          {!onResults && (
            <HeightMeter
              meters={meters}
              durationMs={moveMs}
              className="fixed top-1/2 right-2 h-[40dvh] -translate-y-1/2 lg:hidden"
            />
          )}
          {/* Desktop: height, points and the tier ladder, top right. */}
          <aside
            aria-label="Your climb"
            // On results it waits for xl: between 1024 and 1280 it would overlap the centered column.
            className={`fixed top-6 right-6 hidden w-72 gap-3 border-2 border-panel-border bg-panel/90 p-3 ${onResults ? "xl:flex" : "lg:flex"}`}
          >
            <HeightMeter meters={meters} durationMs={moveMs} />
            <div className="flex flex-1 flex-col gap-2">
              <p className="flex justify-between text-xs text-ink-muted">
                <span>Today</span>
                <span className="text-accent">{totalPoints(state.progress)} XP</span>
              </p>
              <TierLadder caught={caught} current={tier} />
            </div>
          </aside>
        </>
      )}

      {/* Phone: top-right, above the height meter. Desktop: bottom-right, below the climb panel. */}
      <SoundToggle className="fixed top-2 right-2 lg:top-auto lg:right-6 lg:bottom-6" />
    </>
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
  if (progress.final) return show({ progress, provisional, final: progress.final });

  show({ progress, provisional, final: null });
  const response = await fetchFinal(progress.date);
  const final = response && finalScore(progress, response);
  if (!final || cancelled()) return;
  saveProgress(localStorage, { ...progress, final });
  show({ progress, provisional, final });
}

function Status({ children, tone }: { children: React.ReactNode; tone?: "error" }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={`m-auto border-2 border-panel-border bg-panel/90 p-3 text-center ${tone === "error" ? "text-danger" : "text-ink-muted"}`}
    >
      {children}
    </p>
  );
}
