import { describe, expect, it } from "vitest";
import { editDistance, trigramSimilarity, trigrams } from "@/lib/game/similarity";

describe("trigrams", () => {
  it("pads words like pg_trgm (show_trgm('cat'))", () => {
    expect([...trigrams("cat")].sort()).toEqual(["  c", " ca", "at ", "cat"].sort());
  });

  it("lowercases and splits on non-alphanumerics", () => {
    expect(trigrams("Cat")).toEqual(trigrams("cat"));
    expect(trigrams("a-b").size).toBe(trigrams("a b").size);
  });

  it("returns an empty set for empty or symbol-only input", () => {
    expect(trigrams("").size).toBe(0);
    expect(trigrams("!!").size).toBe(0);
  });
});

describe("trigramSimilarity", () => {
  it("matches pg_trgm's documented example", () => {
    // SELECT similarity('word', 'two words') → 0.36363637
    expect(trigramSimilarity("word", "two words")).toBeCloseTo(0.36363637, 6);
  });

  it("is 1 for identical strings and 0 for unrelated ones", () => {
    expect(trigramSimilarity("javascript", "javascript")).toBe(1);
    expect(trigramSimilarity("abc", "xyz")).toBe(0);
  });

  it("is 0 when either side is empty", () => {
    expect(trigramSimilarity("", "java")).toBe(0);
    expect(trigramSimilarity("java", "")).toBe(0);
    expect(trigramSimilarity("", "")).toBe(0);
  });

  it("is symmetric", () => {
    expect(trigramSimilarity("javascript", "typescript")).toBe(
      trigramSimilarity("typescript", "javascript"),
    );
  });

  it("scores a dropped letter above the 0.4 threshold", () => {
    expect(trigramSimilarity("javascrip", "javascript")).toBeGreaterThan(0.4);
  });

  it("scores a transposition in a short word below 0.4 (why edit distance exists)", () => {
    expect(trigramSimilarity("dijsktra", "dijkstra")).toBeLessThan(0.4);
  });
});

describe("editDistance", () => {
  it.each([
    ["", "", 0],
    ["abc", "", 3],
    ["", "abc", 3],
    ["java", "java", 0],
    ["kitten", "sitting", 3],
    ["kotln", "kotlin", 1], // deletion
    ["pythonn", "python", 1], // insertion
    ["rubt", "ruby", 1], // substitution
    ["ab", "ba", 1], // transposition
    ["dijsktra", "dijkstra", 1],
    ["javascirpt", "javascript", 1],
    ["café", "cafe", 1], // counts characters, not bytes
  ])("editDistance(%j, %j) = %d", (a, b, expected) => {
    expect(editDistance(a, b)).toBe(expected);
    expect(editDistance(b, a)).toBe(expected);
  });
});
