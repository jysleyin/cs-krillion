import { BugSprite } from "@/components/art/BugSprite";
import { TIER_COLORS } from "@/lib/art/sprites";
import { TIER_INFO } from "@/lib/game/tiers";
import type { PromptResult } from "@/lib/play/progress";

interface RevealCardProps {
  result: PromptResult | undefined;
  isLast: boolean;
  onNext: () => void;
  /** The camera is heading back down. */
  busy?: boolean;
}

export function RevealCard({ result, isLast, onNext, busy = false }: RevealCardProps) {
  const info = result?.kind === "accepted" ? TIER_INFO[result.tier] : null;

  return (
    <section aria-label="Result" aria-live="polite" className="pop-in flex flex-col items-center gap-3 border-2 border-panel-border bg-panel p-4 text-center">
      {result?.kind === "accepted" && info ? (
        <>
          <BugSprite tier={result.tier} size={64} />
          <p className="text-2xl" style={{ color: TIER_COLORS[result.tier] }}>
            {info.label}
          </p>
          <p className="text-ink">+{result.points} pts</p>
          <p className="text-sm leading-relaxed text-ink-muted">
            {result.canonical}: caught {info.bugWithArticle} {info.place}.
          </p>
        </>
      ) : (
        <>
          <BugSprite tier={null} size={64} />
          <p className="text-2xl text-danger">Time&apos;s up</p>
          <p className="text-sm text-ink-muted">No bug caught on this one. 0 pts.</p>
        </>
      )}
      <button
        type="button"
        onClick={onNext}
        disabled={busy}
        autoFocus
        className="w-full border-2 border-accent bg-accent px-4 py-2 text-accent-ink disabled:opacity-60"
      >
        {isLast ? "See results" : "Next prompt"}
      </button>
    </section>
  );
}
