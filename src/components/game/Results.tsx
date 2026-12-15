"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { BugSprite } from "@/components/art/BugSprite";
import { TIER_COLORS } from "@/lib/art/sprites";
import { TIER_INFO, TIER_POINTS } from "@/lib/game/tiers";
import { totalPoints, type DayProgress } from "@/lib/play/progress";
import { formatCountdown, highestTier, msUntilNextGameDay, shareText } from "@/lib/play/summary";
import type { TodayPrompt } from "@/lib/today/get-today";

interface ResultsProps {
  date: string;
  prompts: TodayPrompt[];
  progress: DayProgress;
  streak: number;
}

export function Results({ date, prompts, progress, streak }: ResultsProps) {
  const score = totalPoints(progress);
  const maxScore = prompts.length * TIER_POINTS.edge_case;
  const top = highestTier(progress);

  return (
    <section className="flex flex-col gap-4">
      <header className="flex flex-col items-center gap-2 border-2 border-panel-border bg-panel/90 px-3 py-5 text-center">
        <h1 className="text-sm text-ink-muted">today you climbed</h1>
        <p className="leading-none">
          {/* Counts up in pixel steps (globals.css → .score-count); readers get the plain number. */}
          <span
            aria-hidden="true"
            className="score-count block text-accent"
            style={{ fontSize: "clamp(36px, 10vw, 48px)", "--score": score } as CSSProperties}
          />
          <span className="sr-only">
            {score} out of {maxScore} XP
          </span>
        </p>
        <p aria-hidden="true" className="text-lg text-ink-muted">
          / {maxScore} XP
        </p>
        <p className="flex items-center gap-2 text-sm" style={{ color: top ? TIER_COLORS[top] : undefined }}>
          <BugSprite tier={top} size={32} className="shrink-0" />
          <span className={top ? undefined : "text-ink-muted"}>{top ? `${TIER_INFO[top].label} level` : "No bugs caught"}</span>
        </p>
        {streak > 0 && (
          <p className="text-xs text-ink-muted">
            Streak: {streak} day{streak === 1 ? "" : "s"}
          </p>
        )}
      </header>

      <ol className="flex flex-col gap-2">
        {prompts.map((p, i) => {
          const r = progress.results[p.id];
          const info = r?.kind === "accepted" ? TIER_INFO[r.tier] : null;
          return (
            <li key={p.id} className="flex items-center gap-3 border-2 border-panel-border bg-panel p-3">
              <BugSprite tier={r?.kind === "accepted" ? r.tier : null} size={32} className="shrink-0" />
              <span className="flex-1">
                <span className="block text-xs text-ink-muted">{progress.revealed[p.id]?.text ?? `Prompt ${i + 1}`}</span>
                <span className="block text-sm text-ink">{r?.kind === "accepted" ? r.canonical : "Missed"}</span>
              </span>
              <span className="text-right text-sm">
                <span className="block text-ink">{r?.kind === "accepted" ? `+${r.points}` : "0"}</span>
                <span className="block text-xs" style={{ color: r?.kind === "accepted" ? TIER_COLORS[r.tier] : undefined }}>
                  {info ? info.label : ""}
                </span>
              </span>
            </li>
          );
        })}
      </ol>

      <ShareButton text={shareText(date, prompts, progress)} />
      <Countdown />
    </section>
  );
}

function ShareButton({ text }: { text: string }) {
  const [status, setStatus] = useState<string | null>(null);

  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setStatus("Copied to clipboard.");
    } catch {
      setStatus("Couldn't share. Try copying instead.");
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <button type="button" onClick={share} className="border-2 border-accent bg-accent px-4 py-3 text-accent-ink">
        Share
      </button>
      <p aria-live="polite" className="min-h-5 text-center text-xs text-ink-muted">
        {status}
      </p>
    </div>
  );
}

function Countdown() {
  const [ms, setMs] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setMs(msUntilNextGameDay(new Date()));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <p className="border-2 border-panel-border bg-panel/90 p-2 text-center text-sm text-ink-muted">
      Next prompts in <span className="text-ink">{ms === null ? "--:--:--" : formatCountdown(ms)}</span>
    </p>
  );
}
