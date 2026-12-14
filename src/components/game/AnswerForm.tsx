import { MAX_GUESS_LENGTH } from "@/lib/guess/limits";

interface AnswerFormProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  secondsLeft: number;
  pending: boolean;
  message: string | null;
  /** "Did you mean …?" for the last rejected guess. */
  suggestion?: string | null;
  onAcceptSuggestion?: (suggestion: string) => void;
}

/**
 * Answer input with the timer beside it. Both sit at the bottom of the
 * screen, so the phone keyboard never covers the timer.
 */
export function AnswerForm({
  value,
  onChange,
  onSubmit,
  secondsLeft,
  pending,
  message,
  suggestion,
  onAcceptSuggestion,
}: AnswerFormProps) {
  const seconds = Math.ceil(secondsLeft);
  const urgent = seconds <= 5;

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <div aria-live="polite" className="min-h-5 text-sm">
        {suggestion ? (
          <p className="flex flex-wrap items-center gap-2 text-ink">
            <span>
              Did you mean <strong className="font-pixel text-accent">{suggestion}</strong>?
            </span>
            <button
              type="button"
              onClick={() => onAcceptSuggestion?.(suggestion)}
              disabled={pending}
              className="border-2 border-accent px-2 py-0.5 font-pixel text-xs text-accent hover:bg-accent hover:text-accent-ink disabled:opacity-50"
            >
              Yes
            </button>
          </p>
        ) : (
          <p className="text-danger">{message}</p>
        )}
      </div>
      <div className="flex items-end gap-2">
        <div className="flex flex-1 flex-col gap-1">
          <label htmlFor="answer" className="font-pixel text-xs text-ink-muted">
            Your answer
          </label>
          <input
            id="answer"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            maxLength={MAX_GUESS_LENGTH}
            autoFocus
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="send"
            className="w-full border-2 border-panel-border bg-sky px-3 py-2 text-ink outline-none focus:border-accent"
          />
        </div>
        <p
          role="timer"
          aria-label={`${seconds} seconds left`}
          className={`w-12 py-2 text-center font-pixel text-lg ${urgent ? "text-danger" : "text-ink"}`}
        >
          {seconds}
        </p>
      </div>
      <button
        type="submit"
        disabled={pending || !value.trim()}
        className="border-2 border-accent bg-accent px-4 py-2 font-pixel text-accent-ink disabled:opacity-50"
      >
        {pending ? "Checking…" : "Submit"}
      </button>
    </form>
  );
}
