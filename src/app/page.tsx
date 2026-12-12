// Placeholder home page: shows the fonts and color tokens. No game features yet.
export default function Home() {
  return (
    <main className="flex flex-1 items-center justify-center bg-linear-to-b from-sky-deep to-sky p-6">
      <section className="w-full max-w-sm border-2 border-panel-border bg-panel p-6">
        <h1 className="font-pixel text-3xl text-ink">Edge Case</h1>
        <p className="mt-3 text-ink-muted">
          A daily rare-answer trivia game. Coming soon.
        </p>
        <p className="mt-4 font-pixel text-sm text-danger">00:25</p>
        <button
          type="button"
          disabled
          className="mt-6 w-full bg-accent px-4 py-3 text-accent-ink disabled:opacity-90"
        >
          Drop to the roots
        </button>
      </section>
    </main>
  );
}
