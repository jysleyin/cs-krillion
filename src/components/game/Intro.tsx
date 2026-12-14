interface IntroProps {
  promptCount: number;
  streak: number;
  onStart: () => void;
}

export function Intro({ promptCount, streak, onStart }: IntroProps) {
  return (
    <section className="m-auto flex w-full flex-col items-center gap-6 text-center">
      <h1 className="font-pixel text-4xl text-ink">Edge Case</h1>
      <p className="text-ink-muted">
        {promptCount} prompts, 25 seconds each. Obvious answers keep you near the roots; rare
        ones climb the tree.
      </p>
      {streak > 0 && (
        <p className="font-pixel text-sm text-accent">
          Streak: {streak} day{streak === 1 ? "" : "s"}
        </p>
      )}
      <button
        type="button"
        onClick={onStart}
        autoFocus
        className="w-full border-2 border-accent bg-accent px-4 py-3 font-pixel text-accent-ink hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      >
        Drop to the roots
      </button>
    </section>
  );
}
