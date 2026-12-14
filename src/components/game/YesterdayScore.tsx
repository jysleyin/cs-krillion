import { BugSprite } from "@/components/art/BugSprite";
import { TIER_COLORS } from "@/lib/art/sprites";
import { TIER_INFO } from "@/lib/game/tiers";
import type { DayProgress, FinalScore } from "@/lib/play/progress";

interface YesterdayScoreProps {
  progress: DayProgress;
  provisional: number;
  final: FinalScore | null;
}

/**
 * Yesterday's score, shown before today's game (CLAUDE.md: final score
 * first). Once finalized, each answer shows its final bug, and any tier that
 * changed overnight.
 */
export function YesterdayScore({ progress, provisional, final }: YesterdayScoreProps) {
  if (!final) {
    return (
      <section aria-label="Yesterday's score" className="border-2 border-panel-border bg-panel/90 p-3 text-center">
        <p className="text-sm text-ink-muted">
          Yesterday: {provisional} pts provisional. Final score after the nightly update.
        </p>
      </section>
    );
  }

  const answers = Object.entries(progress.results).flatMap(([promptId, r]) =>
    r.kind === "accepted" ? [{ promptId, canonical: r.canonical, was: r.tier, now: final.tiers[promptId] ?? r.tier }] : [],
  );

  return (
    <section aria-label="Yesterday's score" className="border-2 border-panel-border bg-panel/90 p-3">
      <p className="text-center text-sm text-ink">
        Yesterday: {final.points} pts final
        {final.points !== provisional && (
          <span className="block text-xs text-ink-muted">(was {provisional} pts during the day)</span>
        )}
      </p>
      <ul className="mt-2 flex flex-col gap-1">
        {answers.map((a) => (
          <li key={a.promptId} className="flex items-center gap-2 text-xs">
            <BugSprite tier={a.now} size={16} />
            <span className="flex-1 truncate text-ink">{a.canonical}</span>
            <span style={{ color: TIER_COLORS[a.now] }}>
              {TIER_INFO[a.now].label}
              {a.now !== a.was && <span className="text-ink-muted"> (was {TIER_INFO[a.was].label})</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
