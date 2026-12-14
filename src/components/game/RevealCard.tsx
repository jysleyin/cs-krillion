import { TIER_INFO } from "@/lib/game/tiers";
import type { PromptResult } from "@/lib/play/progress";

interface RevealCardProps {
  result: PromptResult | undefined;
  isLast: boolean;
  onNext: () => void;
}

export function RevealCard({ result, isLast, onNext }: RevealCardProps) {
  const info = result?.kind === "accepted" ? TIER_INFO[result.tier] : null;

  return (
    <section aria-live="polite" className="flex flex-col gap-3 border-2 border-panel-border bg-panel p-4 text-center">
      {result?.kind === "accepted" && info ? (
        <>
          <p className="text-4xl" aria-hidden="true">
            {info.emoji}
          </p>
          <p className="font-pixel text-2xl text-accent">{info.label}</p>
          <p className="font-pixel text-ink">+{result.points} pts</p>
          <p className="text-ink-muted">
            {result.canonical}: caught {info.bugWithArticle} {info.place}.
          </p>
        </>
      ) : (
        <>
          <p className="font-pixel text-2xl text-danger">Time&apos;s up</p>
          <p className="text-ink-muted">No bug caught on this one. 0 pts.</p>
        </>
      )}
      <button
        type="button"
        onClick={onNext}
        autoFocus
        className="border-2 border-accent bg-accent px-4 py-2 font-pixel text-accent-ink"
      >
        {isLast ? "See results" : "Next prompt"}
      </button>
    </section>
  );
}
