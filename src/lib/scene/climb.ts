// What the scene shows for a game state: which bugs are caught, where the
// camera points, which tier is highlighted. Pure, so it's easy to test.

import type { Tier } from "@/lib/game/tiers";
import { TIER_INFO } from "@/lib/game/tiers";
import type { GameState } from "@/lib/play/game-state";
import type { DayProgress } from "@/lib/play/progress";
import { highestTier } from "@/lib/play/summary";
import type { CameraTarget } from "./world";

export const TOP: CameraTarget = { kind: "top" };
export const GROUND: CameraTarget = { kind: "meters", meters: 0 };
const at = (tier: Tier): CameraTarget => ({ kind: "meters", meters: TIER_INFO[tier].heightMeters });

/** Tiers caught so far today. */
export function caughtTiers(progress: DayProgress): Set<Tier> {
  const caught = new Set<Tier>();
  for (const r of Object.values(progress.results)) if (r.kind === "accepted") caught.add(r.tier);
  return caught;
}

/** The tier just revealed (or the best of the day on the results screen). */
export function currentTier(state: GameState): Tier | null {
  if (state.phase === "results") return highestTier(state.progress);
  if (state.phase === "reveal" && state.promptId !== null) {
    const r = state.progress.results[state.promptId];
    return r?.kind === "accepted" ? r.tier : null;
  }
  return null;
}

export interface Motion {
  /** "Drop to the roots" was pressed; the camera is panning down. */
  dropping: boolean;
  /** "Next prompt" was pressed; the camera is panning back to the roots. */
  leaving: boolean;
}

export function cameraFor(state: GameState, motion: Motion): CameraTarget {
  if (motion.leaving) return GROUND;
  switch (state.phase) {
    case "intro":
      return motion.dropping ? GROUND : TOP;
    case "playing":
      return GROUND;
    case "reveal":
    case "results": {
      const tier = currentTier(state);
      return tier ? at(tier) : GROUND;
    }
    default:
      return TOP;
  }
}
