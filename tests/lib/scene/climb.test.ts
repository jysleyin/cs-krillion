import { describe, expect, it } from "vitest";
import { initialGameState, type GameState } from "@/lib/play/game-state";
import { emptyProgress, type DayProgress } from "@/lib/play/progress";
import { GROUND, TOP, cameraFor, caughtTiers, currentTier } from "@/lib/scene/climb";

const accepted = (tier: "student" | "junior" | "edge_case") => ({
  kind: "accepted" as const,
  answerId: 1,
  canonical: "X",
  tier,
  points: 10,
});

const progress: DayProgress = {
  ...emptyProgress("2027-01-04"),
  results: { "1": accepted("junior"), "2": { kind: "missed" }, "3": accepted("student"), "4": accepted("junior") },
};

const state = (patch: Partial<GameState>): GameState => ({ ...initialGameState, progress, ...patch });
const still = { dropping: false, leaving: false };

describe("caughtTiers", () => {
  it("collects each tier caught once", () => {
    expect([...caughtTiers(progress)].sort()).toEqual(["junior", "student"]);
    expect(caughtTiers(emptyProgress("2027-01-04")).size).toBe(0);
  });
});

describe("currentTier", () => {
  it("is the revealed answer's tier, or null for a miss", () => {
    expect(currentTier(state({ phase: "reveal", promptId: 3 }))).toBe("student");
    expect(currentTier(state({ phase: "reveal", promptId: 2 }))).toBeNull();
  });

  it("is the day's best on the results screen", () => {
    expect(currentTier(state({ phase: "results" }))).toBe("junior");
  });

  it("is null while playing", () => {
    expect(currentTier(state({ phase: "playing", promptId: 1 }))).toBeNull();
  });
});

describe("cameraFor", () => {
  it("starts at the treetop and drops to the roots", () => {
    expect(cameraFor(state({ phase: "intro" }), still)).toEqual(TOP);
    expect(cameraFor(state({ phase: "intro" }), { dropping: true, leaving: false })).toEqual(GROUND);
  });

  it("plays at the roots and climbs to the revealed tier", () => {
    expect(cameraFor(state({ phase: "playing", promptId: 5 }), still)).toEqual(GROUND);
    expect(cameraFor(state({ phase: "reveal", promptId: 1 }), still)).toEqual({ kind: "meters", meters: 26 });
    expect(cameraFor(state({ phase: "reveal", promptId: 2 }), still)).toEqual(GROUND);
  });

  it("heads back down when moving to the next prompt", () => {
    expect(cameraFor(state({ phase: "reveal", promptId: 1 }), { dropping: false, leaving: true })).toEqual(GROUND);
  });

  it("shows the best height on the results screen, the top otherwise", () => {
    expect(cameraFor(state({ phase: "results" }), still)).toEqual({ kind: "meters", meters: 26 });
    expect(cameraFor(state({ phase: "results", progress: emptyProgress("2027-01-04") }), still)).toEqual(GROUND);
    expect(cameraFor(state({ phase: "loading" }), still)).toEqual(TOP);
  });
});
