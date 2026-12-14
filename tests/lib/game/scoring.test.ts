import { describe, expect, it } from "vitest";
import {
  blendedShare,
  isTooClever,
  scoreAnswer,
  tierFromShare,
  SEEDED_TOO_CLEVER_MIN_PLAYS,
  TOO_CLEVER_MIN_PLAYS,
} from "@/lib/game/scoring";
import { SEED_SHARE, SEED_TIERS, TIER_POINTS } from "@/lib/game/tiers";

describe("tier table", () => {
  it("matches CLAUDE.md points", () => {
    expect(TIER_POINTS).toEqual({
      student: 10,
      too_clever: 15,
      intern: 30,
      junior: 60,
      senior: 85,
      edge_case: 100,
    });
  });

  it("matches CLAUDE.md seed shares", () => {
    expect(SEED_SHARE).toEqual({
      student: 0.3,
      too_clever: 0.05,
      intern: 0.1,
      junior: 0.03,
      senior: 0.005,
      edge_case: 0.0005,
    });
  });
});

describe("blendedShare", () => {
  it("equals the seed share before anyone has played", () => {
    for (const seed of SEED_TIERS) {
      expect(blendedShare(0, 0, seed)).toBeCloseTo(SEED_SHARE[seed], 12);
    }
  });

  it("follows (c + 200p) / (n + 200)", () => {
    expect(blendedShare(30, 100, "intern")).toBeCloseTo((30 + 20) / 300, 12);
    expect(blendedShare(1, 1, "edge_case")).toBeCloseTo(1.1 / 201, 12);
  });

  it("moves toward the real share as plays grow", () => {
    const real = 0.25;
    const small = blendedShare(25, 100, "edge_case");
    const large = blendedShare(25_000, 100_000, "edge_case");
    expect(Math.abs(large - real)).toBeLessThan(Math.abs(small - real));
    expect(large).toBeCloseTo(real, 2);
  });

  it.each([
    [-1, 10],
    [1, -1],
    [1.5, 10],
    [11, 10],
    [Number.NaN, 10],
  ])("rejects invalid counts c=%d n=%d", (c, n) => {
    expect(() => blendedShare(c, n, "student")).toThrow(RangeError);
  });
});

describe("tierFromShare", () => {
  it.each([
    [1, "student"],
    [0.3, "student"],
    [0.2, "student"], // boundary belongs to the higher-share tier
    [0.1999, "intern"],
    [0.05, "intern"],
    [0.0499, "junior"],
    [0.01, "junior"],
    [0.0099, "senior"],
    [0.001, "senior"],
    [0.000999, "edge_case"],
    [0, "edge_case"],
  ] as const)("share %d → %s", (share, tier) => {
    expect(tierFromShare(share)).toBe(tier);
  });

  it("is not thrown off by floating-point error at a boundary", () => {
    expect(tierFromShare(0.1 + 0.1)).toBe("student"); // 0.2 in float math
    expect(tierFromShare(0.05 - 1e-15)).toBe("intern");
  });
});

describe("scoreAnswer", () => {
  it.each(SEED_TIERS.map((seed) => [seed]))(
    "gives the first player the seed tier (%s)",
    (seed) => {
      const s = scoreAnswer({ seedTier: seed, count: 0, total: 0 });
      expect(s.tier).toBe(seed);
      expect(s.points).toBe(TIER_POINTS[seed]);
    },
  );

  it("lands on an exact boundary reached through the formula", () => {
    // (0 + 20) / (200 + 200) = 0.05 exactly → Intern, not Junior
    expect(scoreAnswer({ seedTier: "intern", count: 0, total: 200 }).tier).toBe("intern");
  });

  it("drops a common seed tier as nobody gives it", () => {
    // Student seed, never given in 1000 plays: 60 / 1200 = 5% → Intern
    const s = scoreAnswer({ seedTier: "student", count: 0, total: 1000 });
    expect(s.tier).toBe("intern");
    expect(s.points).toBe(30);
  });

  it("raises a rare seed tier as many players give it", () => {
    // Edge Case seed, given by 100 of 1000: ≈8.3% → Intern
    expect(scoreAnswer({ seedTier: "edge_case", count: 100, total: 1000 }).tier).toBe("intern");
  });

  it("scores against prior counts: the second Edge Case giver gets Senior", () => {
    expect(scoreAnswer({ seedTier: "edge_case", count: 0, total: 0 }).tier).toBe("edge_case");
    expect(scoreAnswer({ seedTier: "edge_case", count: 1, total: 1 }).tier).toBe("senior");
  });

  it("returns the blended share", () => {
    expect(scoreAnswer({ seedTier: "junior", count: 0, total: 0 }).share).toBeCloseTo(0.03, 12);
  });
});

describe("Too Clever", () => {
  it("applies to a Junior seed given by ≥5% of players", () => {
    const s = scoreAnswer({ seedTier: "junior", count: 5, total: 100 }); // exactly 5%
    expect(s.tier).toBe("too_clever");
    expect(s.points).toBe(15);
  });

  it("applies to a Senior seed given by ≥5% of players", () => {
    expect(scoreAnswer({ seedTier: "senior", count: 3, total: 50 }).tier).toBe("too_clever");
  });

  it("does not apply just under 5%", () => {
    const s = scoreAnswer({ seedTier: "junior", count: 4, total: 100 }); // 4%
    expect(s.tier).toBe("junior"); // (4 + 6) / 300 ≈ 3.3%
  });

  it("overrides even a Student-level blended share", () => {
    // Junior seed given by 30%: blended ≈ 25.5% (Student), but Too Clever wins
    expect(scoreAnswer({ seedTier: "junior", count: 300, total: 1000 }).tier).toBe("too_clever");
  });

  it(`needs ${TOO_CLEVER_MIN_PLAYS} plays first`, () => {
    // One early player would otherwise make the real share 100%.
    expect(isTooClever({ seedTier: "junior", count: 1, total: 1 })).toBe(false);
    expect(isTooClever({ seedTier: "senior", count: 49, total: TOO_CLEVER_MIN_PLAYS - 1 })).toBe(false);
    expect(isTooClever({ seedTier: "senior", count: 3, total: TOO_CLEVER_MIN_PLAYS })).toBe(true);
  });

  it.each(["student", "intern", "edge_case"] as const)(
    "never applies to a %s seed",
    (seed) => {
      expect(isTooClever({ seedTier: seed, count: 500, total: 1000 })).toBe(false);
      expect(scoreAnswer({ seedTier: seed, count: 500, total: 1000 }).tier).not.toBe("too_clever");
    },
  );
});

describe("seeded Too Clever", () => {
  const score = (count: number, total: number) => scoreAnswer({ seedTier: "too_clever", count, total });

  it("scores Too Clever from the first play", () => {
    expect(score(0, 0)).toMatchObject({ tier: "too_clever", points: 15 });
  });

  it(`stays Too Clever before ${SEEDED_TOO_CLEVER_MIN_PLAYS} plays, however few give it`, () => {
    expect(score(0, SEEDED_TOO_CLEVER_MIN_PLAYS - 1).tier).toBe("too_clever");
  });

  it("stays Too Clever when at least 1% give it", () => {
    expect(score(2, 200).tier).toBe("too_clever"); // exactly 1%
    expect(score(80, 200).tier).toBe("too_clever"); // 40%: still Too Clever, never Student
  });

  it("reverts to its share-based tier when under 1% give it after 200 plays", () => {
    // (1 + 200·0.05) / (200 + 200) = 2.75% → Junior
    expect(score(1, 200)).toMatchObject({ tier: "junior", points: 60 });
    // (0 + 10) / (5000 + 200) ≈ 0.19% → Senior
    expect(score(0, 5000).tier).toBe("senior");
  });

  it("is judged on real share, so it can come back", () => {
    expect(score(1, 200).tier).toBe("junior");
    expect(score(30, 1000).tier).toBe("too_clever"); // 3%
  });
});
