// Results screen helpers: how high the player climbed, share text, and the
// countdown to the next game day.

import { gameDate } from "@/lib/game/dates";
import { TIER_INFO, type Tier } from "@/lib/game/tiers";
import type { TodayPrompt } from "@/lib/today/get-today";
import { totalPoints, type DayProgress } from "./progress";

/** Highest tier reached today (by tree height), or null if nothing was accepted. */
export function highestTier(progress: DayProgress): Tier | null {
  let best: Tier | null = null;
  for (const r of Object.values(progress.results)) {
    if (r.kind !== "accepted") continue;
    if (!best || TIER_INFO[r.tier].heightMeters > TIER_INFO[best].heightMeters) best = r.tier;
  }
  return best;
}

export function climbLine(progress: DayProgress): string {
  const tier = highestTier(progress);
  if (!tier) return "Today you stayed on the ground.";
  const { place, heightMeters } = TIER_INFO[tier];
  // "at the treetop" → "the treetop"; "on a branch" → "a branch"
  return `Today you climbed to ${place.replace(/^(at|on|in) /, "")} (${heightMeters} m).`;
}

export const MISSED_EMOJI = "⬛";

export function shareText(date: string, prompts: TodayPrompt[], progress: DayProgress, url?: string): string {
  const row = prompts
    .map((p) => {
      const r = progress.results[p.id];
      return r?.kind === "accepted" ? TIER_INFO[r.tier].emoji : MISSED_EMOJI;
    })
    .join("");
  const lines = [`Edge Case ${date}`, `${row} ${totalPoints(progress)} pts`, climbLine(progress)];
  if (url) lines.push(url);
  return lines.join("\n");
}

/**
 * Milliseconds until the next America/New_York midnight. Steps by the hour
 * around the estimate, so 23- and 25-hour DST days come out right.
 */
export function msUntilNextGameDay(now: Date): number {
  const today = gameDate(now);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const sinceMidnight = (get("hour") * 3600 + get("minute") * 60 + get("second")) * 1000 + now.getMilliseconds();

  let next = now.getTime() + 86_400_000 - sinceMidnight;
  const HOUR = 3_600_000;
  while (gameDate(new Date(next)) === today) next += HOUR; // 25-hour day
  while (gameDate(new Date(next - HOUR)) !== today) next -= HOUR; // 23-hour day
  return Math.max(0, next - now.getTime());
}

export function formatCountdown(ms: number): string {
  const s = Math.floor(ms / 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}
