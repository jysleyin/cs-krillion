interface IntroProps {
  promptCount: number;
  streak: number;
  onStart: () => void;
  /** The camera is dropping to the roots. */
  busy?: boolean;
}

/** Home: the treetop and sky behind, title and "Drop to the roots". */
export function Intro({ promptCount, streak, onStart, busy = false }: IntroProps) {
  return (
    <section className="m-auto flex w-full flex-col items-center gap-6 text-center">
      <h1 className="text-4xl text-ink drop-shadow-[0_2px_0_#070B16]">Edge Case</h1>
      <p className="border-2 border-panel-border bg-panel/90 p-3 text-sm leading-relaxed text-ink-muted">
        {promptCount} prompts, 25 seconds each. Obvious answers keep you near the roots; rare ones climb the tree.
      </p>
      {streak > 0 && (
        <p className="text-sm text-accent">
          Streak: {streak} day{streak === 1 ? "" : "s"}
        </p>
      )}
      <button
        type="button"
        onClick={onStart}
        disabled={busy}
        autoFocus
        className="w-full border-2 border-accent bg-accent px-4 py-3 text-accent-ink hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-60"
      >
        {busy ? "Dropping…" : "Drop to the roots"}
      </button>
    </section>
  );
}
