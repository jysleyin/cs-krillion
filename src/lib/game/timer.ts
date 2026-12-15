// Prompt timer rules, shared by the client and the server.

/** Seconds a player has for each prompt. */
export const PROMPT_SECONDS = 25;

/**
 * Extra seconds the server allows past PROMPT_SECONDS before refusing a
 * guess: covers network latency and the auto-submit when the timer hits 0.
 */
export const GUESS_GRACE_SECONDS = 5;

/** Seconds left on a prompt the server says started `elapsed` seconds ago. */
export function secondsLeftAfter(elapsed: number): number {
  return Math.min(PROMPT_SECONDS, Math.max(0, PROMPT_SECONDS - elapsed));
}
