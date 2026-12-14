import { describe, expect, it } from "vitest";
import { gameDate, previousDate } from "@/lib/game/dates";

describe("gameDate (America/New_York)", () => {
  it.each([
    // Winter (EST, UTC−5): midnight ET is 05:00 UTC
    ["2026-12-13T04:59:59Z", "2026-12-12"],
    ["2026-12-13T05:00:00Z", "2026-12-13"],
    // Summer (EDT, UTC−4): midnight ET is 04:00 UTC
    ["2026-07-01T03:59:59Z", "2026-06-30"],
    ["2026-07-01T04:00:00Z", "2026-07-01"],
    // DST start (2026-03-08) and end (2026-11-01) days
    ["2026-03-08T04:59:59Z", "2026-03-07"],
    ["2026-03-08T05:00:00Z", "2026-03-08"],
    ["2026-11-01T03:59:59Z", "2026-10-31"],
    ["2026-11-01T04:00:00Z", "2026-11-01"],
    // Year boundary
    ["2027-01-01T04:59:59Z", "2026-12-31"],
    ["2027-01-01T05:00:00Z", "2027-01-01"],
  ])("%s → %s", (iso, expected) => {
    expect(gameDate(new Date(iso))).toBe(expected);
  });

  it("returns YYYY-MM-DD", () => {
    expect(gameDate()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("previousDate", () => {
  it.each([
    ["2027-01-04", "2027-01-03"],
    ["2027-01-01", "2026-12-31"],
    ["2028-03-01", "2028-02-29"], // leap year
    ["2027-03-15", "2027-03-14"], // day after DST starts
  ])("%s → %s", (date, expected) => {
    expect(previousDate(date)).toBe(expected);
  });
});
