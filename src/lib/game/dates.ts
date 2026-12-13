// The game day is the calendar day in America/New_York (reset at midnight ET).

const NEW_YORK_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Today's game date as YYYY-MM-DD. */
export function gameDate(now: Date = new Date()): string {
  return NEW_YORK_DATE.format(now); // en-CA formats as YYYY-MM-DD
}
