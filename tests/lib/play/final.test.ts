import { describe, expect, it, vi } from "vitest";
import { fetchFinal } from "@/lib/play/api";
import { finalScore, hasScore, parseFinalResponse } from "@/lib/play/final";
import { emptyProgress, type DayProgress } from "@/lib/play/progress";

const progress: DayProgress = {
  ...emptyProgress("2027-01-04"),
  results: {
    "1": { kind: "accepted", answerId: 9, canonical: "Zig", tier: "edge_case", points: 100 },
    "2": { kind: "accepted", answerId: 7, canonical: "Python", tier: "student", points: 10 },
    "3": { kind: "missed" },
  },
  completed: true,
};

const final = {
  date: "2027-01-04",
  finalized: true,
  prompts: [
    { promptId: 1, answers: [{ answerId: 9, tier: "senior" as const, points: 85 }] },
    { promptId: 2, answers: [{ answerId: 7, tier: "student" as const, points: 10 }] },
  ],
};

describe("finalScore", () => {
  it("re-scores each accepted answer with its final tier", () => {
    expect(finalScore(progress, final)).toEqual({ points: 95, tiers: { "1": "senior", "2": "student" } });
  });

  it("keeps the provisional tier for an answer missing from the final data", () => {
    const partial = { ...final, prompts: [final.prompts[1]] };
    expect(finalScore(progress, partial)).toEqual({ points: 110, tiers: { "1": "edge_case", "2": "student" } });
  });

  it("is null until the day is finalized, or for another date", () => {
    expect(finalScore(progress, { ...final, finalized: false })).toBeNull();
    expect(finalScore(progress, { ...final, date: "2027-01-03" })).toBeNull();
  });
});

describe("hasScore", () => {
  it("is true only with an accepted answer", () => {
    expect(hasScore(progress)).toBe(true);
    expect(hasScore({ ...emptyProgress("2027-01-04"), results: { "1": { kind: "missed" } } })).toBe(false);
  });
});

describe("parseFinalResponse", () => {
  it("accepts the API shape and derives points from the tier", () => {
    const body = { ...final, prompts: [{ promptId: 1, answers: [{ answerId: 9, tier: "senior", points: 999 }] }] };
    expect(parseFinalResponse(body)?.prompts[0].answers[0].points).toBe(85);
  });

  it.each([
    null,
    "x",
    { date: "2027-01-04", finalized: "yes", prompts: [] },
    { date: "2027-01-04", finalized: true, prompts: [{ promptId: "1", answers: [] }] },
    { date: "2027-01-04", finalized: true, prompts: [{ promptId: 1, answers: [{ answerId: 1, tier: "wizard" }] }] },
  ])("rejects %j", (body) => {
    expect(parseFinalResponse(body)).toBeNull();
  });
});

describe("fetchFinal", () => {
  it("requests the day and returns the parsed body", async () => {
    const f = vi.fn(async () => Response.json(final));
    await expect(fetchFinal("2027-01-04", f)).resolves.toEqual(final);
    expect(f).toHaveBeenCalledWith("/api/final?date=2027-01-04");
  });

  it("returns null on an error status or network failure", async () => {
    await expect(fetchFinal("2027-01-04", vi.fn(async () => Response.json({}, { status: 500 })))).resolves.toBeNull();
    await expect(
      fetchFinal(
        "2027-01-04",
        vi.fn(async () => {
          throw new TypeError("offline");
        }),
      ),
    ).resolves.toBeNull();
  });
});
