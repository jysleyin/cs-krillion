import type { FinalScore } from "@/lib/play/progress";

interface YesterdayScoreProps {
  provisional: number;
  final: FinalScore | null;
}

/** "Yesterday: 145 pts final" shown before today's game (CLAUDE.md: final score first). */
export function YesterdayScore({ provisional, final }: YesterdayScoreProps) {
  return (
    <section aria-label="Yesterday's score" className="border-2 border-panel-border bg-panel p-3 text-center">
      {final ? (
        <p className="font-pixel text-sm text-ink">
          Yesterday: {final.points} pts final
          {final.points !== provisional && (
            <span className="block text-xs text-ink-muted">(was {provisional} pts during the day)</span>
          )}
        </p>
      ) : (
        <p className="font-pixel text-sm text-ink-muted">
          Yesterday: {provisional} pts provisional. Final score after the nightly update.
        </p>
      )}
    </section>
  );
}
