import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BUG_SPRITES, QUESTION_MARK, TIER_COLORS, parseGrid } from "@/lib/art/sprites";
import { TIERS, TIER_INFO } from "@/lib/game/tiers";

describe("bug sprites", () => {
  it.each(TIERS)("%s is an 8×8 sprite with cells inside it", (tier) => {
    const s = BUG_SPRITES[tier];
    expect([s.width, s.height]).toEqual([8, 8]);
    expect(s.cells.length).toBeGreaterThan(20);
    for (const c of s.cells) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x).toBeLessThan(8);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeLessThan(8);
      expect(c.fill).toMatch(/^#[0-9A-F]{6}$/);
    }
  });

  it("matches the grids and colors in docs/sprites.md", () => {
    const doc = readFileSync("docs/sprites.md", "utf8");
    // The grid block: 8 rows of 6 sprites side by side.
    const block = doc.split("```")[1].trim().split("\n").slice(1);
    const order = ["student", "too_clever", "intern", "junior", "senior", "edge_case"] as const;
    order.forEach((tier, col) => {
      const rows = block.map((line) => line.slice(col * 13, col * 13 + 8));
      const filled = rows.join("").replace(/\./g, "").length;
      expect(BUG_SPRITES[tier].cells).toHaveLength(filled);
      expect(doc).toContain(`| ${TIER_INFO[tier].label} | ${TIER_INFO[tier].bug} | ${BUG_SPRITES[tier].cells.find((c) => rows[c.y][c.x] === "#")?.fill}`);
      expect(doc).toContain(`${TIER_COLORS[tier]} |`);
    });
  });

  it("parseGrid rejects ragged rows and unknown symbols", () => {
    expect(() => parseGrid(["##", "#"], { "#": "#000000" })).toThrow("Row 1");
    expect(() => parseGrid(["#x"], { "#": "#000000" })).toThrow('No color for "x"');
  });

  it("has a question mark that fits inside a sprite with a 1-pixel frame", () => {
    expect(QUESTION_MARK.width).toBeLessThanOrEqual(6);
    expect(QUESTION_MARK.height).toBeLessThanOrEqual(7);
  });
});
