"use client";

import { useEffect, useState } from "react";
import { BugSprite } from "@/components/art/BugSprite";
import { TIER_COLORS } from "@/lib/art/sprites";
import { TIER_INFO } from "@/lib/game/tiers";
import { totalPoints, type DayProgress } from "@/lib/play/progress";
import { climbLine, formatCountdown, msUntilNextGameDay, shareText } from "@/lib/play/summary";
import type { TodayPrompt } from "@/lib/today/get-today";

interface ResultsProps {
  date: string;
  prompts: TodayPrompt[];
  progress: DayProgress;
  streak: number;
}

export function Results({ date, prompts, progress, streak }: ResultsProps) {
  return (
    <section className="flex flex-col gap-4">
      <header className="border-2 border-panel-border bg-panel/90 p-3 text-center">
        <h1 className="text-xl leading-snug text-ink">{climbLine(progress)}</h1>
        <p className="mt-2 text-accent">{totalPoints(progress)} pts</p>
        <p className="mt-1 text-xs leading-relaxed text-ink-muted">
          Provisional: final tiers are set after midnight (New York time).
          {streak > 0 && ` Streak: ${streak} day${streak === 1 ? "" : "s"}.`}
        </p>
      </header>

      <ol className="flex flex-col gap-2">
        {prompts.map((p) => {
          const r = progress.results[p.id];
          const info = r?.kind === "accepted" ? TIER_INFO[r.tier] : null;
          return (
            <li key={p.id} className="flex items-center gap-3 border-2 border-panel-border bg-panel p-3">
              <BugSprite tier={r?.kind === "accepted" ? r.tier : null} size={32} className="shrink-0" />
              <span className="flex-1">
                <span className="block text-xs text-ink-muted">{p.text}</span>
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
