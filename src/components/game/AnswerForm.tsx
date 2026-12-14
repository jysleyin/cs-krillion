import { useEffect, useRef } from "react";
import { MAX_GUESS_LENGTH } from "@/lib/guess/limits";

interface AnswerFormProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  secondsLeft: number;
  pending: boolean;
  message: string | null;
  /** "Did you mean …?" for the last rejected guess; the Game puts it in the box. */
  suggestion?: string | null;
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
}: AnswerFormProps) {
  const seconds = Math.ceil(secondsLeft);
  const urgent = seconds <= 5;
  const input = useRef<HTMLInputElement>(null);
  // The suggestion is shown while it's still what's in the box.
  const suggesting = !!suggestion && value === suggestion;

  // Select the suggestion so Enter submits it and typing replaces it.
  useEffect(() => {
    if (suggestion) input.current?.select();
  }, [suggestion]);

  return (
    <form
      className="flex flex-col gap-2 border-2 border-panel-border bg-panel/90 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <p aria-live="polite" className={`min-h-5 text-sm ${suggesting ? "text-accent" : "text-danger"}`}>
        {suggesting ? "Did you mean this? Press Enter to submit." : message}
      </p>
      <div className="flex items-end gap-2">
        <div className="flex flex-1 flex-col gap-1">
          <label htmlFor="answer" className="font-pixel text-xs text-ink-muted">
            Your answer
          </label>
          <input
            id="answer"
            ref={input}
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
