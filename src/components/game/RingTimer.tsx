import { PROMPT_SECONDS } from "@/lib/game/timer";

interface RingTimerProps {
  secondsLeft: number;
}

const SIZE = 48;
const STROKE = 4;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * A small circular countdown: a ring that empties clockwise from the top,
 * with the whole seconds left in the middle. Turns red for the last 5 s.
 */
export function RingTimer({ secondsLeft }: RingTimerProps) {
  const seconds = Math.ceil(secondsLeft);
  const urgent = seconds <= 5;
  const fraction = Math.min(1, Math.max(0, secondsLeft / PROMPT_SECONDS));

  return (
    <div
      role="timer"
      aria-label={`${seconds} seconds left`}
      className={`relative size-12 shrink-0 ${urgent ? "text-danger" : "text-accent"}`}
    >
      <svg aria-hidden width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} className="-rotate-90">
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          strokeWidth={STROKE}
          className="stroke-panel-border"
        />
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          stroke="currentColor"
          strokeWidth={STROKE}
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - fraction)}
        />
      </svg>
      <span
        className={`absolute inset-0 flex items-center justify-center font-pixel text-base ${
          urgent ? "text-danger" : "text-ink"
        }`}
      >
        {seconds}
      </span>
    </div>
  );
}
