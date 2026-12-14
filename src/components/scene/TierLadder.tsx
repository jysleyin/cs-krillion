import { BugSprite } from "@/components/art/BugSprite";
import { TIER_COLORS } from "@/lib/art/sprites";
import { TIER_INFO, TIER_POINTS, type Tier } from "@/lib/game/tiers";
import { TIERS_BY_HEIGHT } from "@/lib/scene/world";

interface TierLadderProps {
  caught: ReadonlySet<Tier>;
  /** Tier just reached, highlighted. */
  current: Tier | null;
}

/** The six tiers top to bottom, with today's catches (desktop panel). */
export function TierLadder({ caught, current }: TierLadderProps) {
  return (
    <ol className="flex flex-col gap-1" aria-label="Tiers">
      {[...TIERS_BY_HEIGHT].reverse().map((t) => {
        const info = TIER_INFO[t];
        const got = caught.has(t);
        return (
          <li
            key={t}
            className={`flex items-center gap-2 border-2 px-2 py-1 ${t === current ? "border-accent" : "border-transparent"}`}
          >
            {/* An empty slot for uncaught tiers keeps the names lined up. */}
            {got ? <BugSprite tier={t} size={24} /> : <span aria-hidden="true" className="size-6 shrink-0" />}
            <span className="flex-1 text-xs" style={{ color: got ? TIER_COLORS[t] : "#9AA6C8" }}>
              {info.label}
              <span className="sr-only">{got ? " (caught)" : " (not caught)"}</span>
            </span>
            <span className="text-xs text-ink-muted">
              {TIER_POINTS[t]} · {info.heightMeters} m
            </span>
          </li>
        );
      })}
    </ol>
  );
}
