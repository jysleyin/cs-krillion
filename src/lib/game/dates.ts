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

/** The calendar day before a YYYY-MM-DD date. */
export function previousDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
