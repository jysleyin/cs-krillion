import { useEffect, useRef } from "react";
import { MAX_GUESS_LENGTH } from "@/lib/guess/limits";
import { RingTimer } from "./RingTimer";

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
 * Answer input with a ring timer beside it. Rendered inside the prompt card,
 * which sits at the top of the screen, so the phone keyboard never covers it.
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
  const input = useRef<HTMLInputElement>(null);
  // The suggestion is shown while it's still what's in the box.
  const suggesting = !!suggestion && value === suggestion;

  // Select the suggestion so Enter submits it and typing replaces it.
  useEffect(() => {
    if (suggestion) input.current?.select();
  }, [suggestion]);

  return (
    <form
      className="mt-3 flex flex-col gap-2 border-t-2 border-panel-border pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <label htmlFor="answer" className="font-pixel text-xs text-ink-muted">
        Your answer
      </label>
      <div className="flex items-center gap-3">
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
          className="min-w-0 flex-1 border-2 border-panel-border bg-sky px-3 py-2 text-ink outline-none focus:border-accent"
        />
        <RingTimer secondsLeft={secondsLeft} />
      </div>
      <p aria-live="polite" className={`min-h-5 text-sm ${suggesting ? "text-accent" : "text-danger"}`}>
        {suggesting ? "Did you mean this? Press Enter to submit." : message}
      </p>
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
