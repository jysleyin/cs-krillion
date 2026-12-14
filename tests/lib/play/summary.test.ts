import { describe, expect, it } from "vitest";
import { gameDate } from "@/lib/game/dates";
import { emptyProgress, type DayProgress } from "@/lib/play/progress";
import { climbLine, formatCountdown, highestTier, msUntilNextGameDay, shareText } from "@/lib/play/summary";

const accepted = (tier: "student" | "too_clever" | "junior" | "edge_case", points: number) => ({
  kind: "accepted" as const,
  answerId: 1,
  canonical: "X",
  tier,
  points,
});

const progress = (results: DayProgress["results"]): DayProgress => ({ ...emptyProgress("2027-01-04"), results });

describe("highestTier and climbLine", () => {
  it("picks the highest tier by tree height", () => {
    const p = progress({ "1": accepted("student", 10), "2": accepted("junior", 60), "3": { kind: "missed" } });
    expect(highestTier(p)).toBe("junior");
    expect(climbLine(p)).toBe("Today you climbed to a branch (26 m).");
  });

  it("ranks Too Clever above Student", () => {
    expect(highestTier(progress({ "1": accepted("student", 10), "2": accepted("too_clever", 15) }))).toBe("too_clever");
  });

  it("reaches the treetop", () => {
    expect(climbLine(progress({ "1": accepted("edge_case", 100) }))).toBe("Today you climbed to the treetop (50 m).");
  });

  it("handles a day with no accepted answers", () => {
    expect(highestTier(progress({ "1": { kind: "missed" } }))).toBeNull();
    expect(climbLine(progress({}))).toBe("Today you stayed on the ground.");
  });
});

describe("shareText", () => {
  const prompts = [1, 2, 3].map((id) => ({ id, position: id, text: `Q${id}`, category: "CS" }));

  it("shows one emoji per prompt in order, points and height", () => {
    const p = progress({ "1": accepted("edge_case", 100), "3": accepted("student", 10), "2": { kind: "missed" } });
    expect(shareText("2027-01-04", prompts, p)).toBe(
      "Edge Case 2027-01-04\n🦋⬛🐜 110 pts\nToday you climbed to the treetop (50 m).",
    );
  });

  it("appends a URL when given and never includes answers", () => {
    const p = progress({ "1": accepted("junior", 60) });
    const text = shareText("2027-01-04", prompts, p, "https://example.test");
    expect(text.endsWith("\nhttps://example.test")).toBe(true);
    expect(text).not.toContain("X"); // canonical answer stays private
  });
});

describe("msUntilNextGameDay", () => {
  it.each([
    // [now, expected next midnight ET]
    ["2027-01-04T15:00:00Z", "2027-01-05T05:00:00Z"], // EST
    ["2027-07-04T15:00:00Z", "2027-07-05T04:00:00Z"], // EDT
    ["2027-01-05T04:59:59Z", "2027-01-05T05:00:00Z"], // one second before midnight
    ["2027-01-05T05:00:00Z", "2027-01-06T05:00:00Z"], // exactly midnight
    ["2027-03-14T05:30:00Z", "2027-03-15T04:00:00Z"], // DST starts: 23-hour day
    ["2027-11-07T04:30:00Z", "2027-11-08T05:00:00Z"], // DST ends: 25-hour day
  ])("from %s → %s", (now, expected) => {
    const from = new Date(now);
    const ms = msUntilNextGameDay(from);
    expect(new Date(from.getTime() + ms).toISOString()).toBe(new Date(expected).toISOString());
    // And the game date actually changes there.
    expect(gameDate(new Date(from.getTime() + ms))).not.toBe(gameDate(from));
    expect(gameDate(new Date(from.getTime() + ms - 1))).toBe(gameDate(from));
  });
});

describe("formatCountdown", () => {
  it.each([
    [0, "00:00:00"],
    [999, "00:00:00"],
    [61_000, "00:01:01"],
    [3_723_000, "01:02:03"],
    [86_399_000, "23:59:59"],
  ])("%d ms → %s", (ms, expected) => {
    expect(formatCountdown(ms)).toBe(expected);
  });
});
