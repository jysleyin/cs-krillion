import { describe, expect, it } from "vitest";
import { TIERS, TIER_INFO } from "@/lib/game/tiers";
import {
  GROUND_Y,
  TIERS_BY_HEIGHT,
  TREETOP_Y,
  TREE_WIDTH,
  WORLD_HEIGHT,
  buildScene,
  bugPosition,
  cameraOffset,
  disc,
  mix,
  metersFor,
  rng,
  sceneViewport,
  worldLayout,
  yForMeters,
} from "@/lib/scene/world";

describe("sceneViewport", () => {
  const phone = { width: 390, height: 844 };

  it("keeps the scene's viewport while a phone keyboard is open, and after it closes", () => {
    const withKeyboard = sceneViewport(phone, { width: 390, height: 500 }, true);
    expect(withKeyboard).toBe(phone); // same object: the scene doesn't re-render
    expect(sceneViewport(withKeyboard, { width: 390, height: 844 }, true)).toBe(phone);
    // Same zoom as before the keyboard opened.
    expect(worldLayout(withKeyboard)).toEqual(worldLayout(phone));
  });

  it("lays out again when the width changes or the viewport grows", () => {
    expect(sceneViewport(phone, { width: 844, height: 390 }, true)).toEqual({ width: 844, height: 390 }); // rotated
    expect(sceneViewport(phone, { width: 390, height: 900 }, true)).toEqual({ width: 390, height: 900 }); // toolbar hid
    expect(sceneViewport(null, phone, true)).toEqual(phone); // first measure
  });

  it("follows a shorter window when no keyboard is likely (desktop resize)", () => {
    expect(sceneViewport(phone, { width: 390, height: 500 }, false)).toEqual({ width: 390, height: 500 });
  });
});

describe("yForMeters", () => {
  it("maps 0 m to the ground and 50 m to the treetop, clamping outside", () => {
    expect(yForMeters(0)).toBe(GROUND_Y);
    expect(yForMeters(50)).toBe(TREETOP_Y);
    expect(yForMeters(-5)).toBe(GROUND_Y);
    expect(yForMeters(80)).toBe(TREETOP_Y);
  });

  it("goes up the screen as height grows", () => {
    const ys = TIERS_BY_HEIGHT.map((t) => yForMeters(TIER_INFO[t].heightMeters));
    expect([...ys].sort((a, b) => b - a)).toEqual(ys);
  });
});

describe("worldLayout", () => {
  it.each([
    ["phone", 390, 844],
    ["small phone", 320, 568],
    ["tablet", 820, 1180],
    ["desktop", 1440, 900],
    ["wide", 2560, 1080],
  ])("%s: whole-number scale, covers the screen, tree fits", (_name, width, height) => {
    const l = worldLayout({ width, height });
    expect(Number.isInteger(l.scale)).toBe(true);
    expect(l.scale).toBeGreaterThanOrEqual(2);
    expect(l.width * l.scale).toBeGreaterThanOrEqual(width);
    expect(l.width).toBeGreaterThanOrEqual(TREE_WIDTH + 4);
    expect(l.height * l.scale).toBeGreaterThan(height * 2); // room to climb
  });
});

describe("cameraOffset", () => {
  const vp = { width: 390, height: 844 };
  const layout = worldLayout(vp);
  const max = layout.height * layout.scale - vp.height;

  it("shows the top for the intro and the bottom for the roots", () => {
    expect(cameraOffset({ kind: "top" }, layout, vp.height)).toBe(0);
    expect(cameraOffset({ kind: "meters", meters: 0 }, layout, vp.height)).toBe(max);
  });

  it("never pans past either end", () => {
    for (const meters of [-10, 0, 1, 9, 17, 26, 38, 50, 99]) {
      const o = cameraOffset({ kind: "meters", meters }, layout, vp.height);
      expect(o).toBeGreaterThanOrEqual(0);
      expect(o).toBeLessThanOrEqual(max);
    }
  });

  it("puts a mid-tree height on screen", () => {
    const o = cameraOffset({ kind: "meters", meters: 26 }, layout, vp.height);
    const y = yForMeters(26) * layout.scale - o;
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(vp.height);
  });

  it("reads 50 m at the top", () => {
    expect(metersFor({ kind: "top" })).toBe(50);
    expect(metersFor({ kind: "meters", meters: 17 })).toBe(17);
  });
});

describe("bugPosition", () => {
  it.each(TIERS)("%s sits inside the narrowest world, at its height", (tier) => {
    const width = TREE_WIDTH + 4;
    const { x, y } = bugPosition(tier, Math.floor(width / 2));
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + 8).toBeLessThanOrEqual(width);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y + 8).toBeLessThanOrEqual(WORLD_HEIGHT);
    expect(Math.abs(y + 4 - yForMeters(TIER_INFO[tier].heightMeters))).toBeLessThanOrEqual(1);
  });
});

describe("buildScene", () => {
  it("is the same every time (seeded)", () => {
    expect(buildScene(60)).toEqual(buildScene(60));
    expect(buildScene(60, 1)).not.toEqual(buildScene(60, 2));
  });

  it.each([40, 44, 120, 260])("keeps everything inside a %d-wide world", (width) => {
    const s = buildScene(width);
    for (const r of [...s.sky, ...s.rects]) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(width);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.y + r.h).toBeLessThanOrEqual(WORLD_HEIGHT);
    }
    for (const p of [...s.stars, ...s.fireflies]) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThan(width);
    }
  });

  it("puts stars in the sky and fireflies near the ground", () => {
    const s = buildScene(120);
    expect(s.stars.length).toBeGreaterThan(30);
    expect(s.stars.every((p) => p.y < GROUND_Y - 60)).toBe(true);
    expect(s.fireflies.length).toBeGreaterThan(5);
    expect(s.fireflies.every((p) => p.y > 140 && p.y < GROUND_Y)).toBe(true);
  });

  it("adds a background forest only on wide screens", () => {
    const narrow = buildScene(44).rects.filter((r) => r.fill === "#0F1D38" || r.fill === "#122842");
    const wide = buildScene(200).rects.filter((r) => r.fill === "#0F1D38" || r.fill === "#122842");
    expect(narrow).toHaveLength(0);
    expect(wide.length).toBeGreaterThan(50);
    // The far layer reaches up into the canopy's heights, not just the ground.
    expect(Math.min(...wide.map((r) => r.y))).toBeLessThan(150);
  });

  it("stays a reasonable number of SVG rects", () => {
    const s = buildScene(260);
    expect(s.sky.length + s.rects.length).toBeLessThan(5000);
  });
});

describe("helpers", () => {
  it("disc is symmetric and as wide as its diameter", () => {
    const rows = disc(10, 10, 4, "#fff");
    expect(rows).toHaveLength(9);
    expect(rows[4]).toEqual({ x: 6, y: 10, w: 9, h: 1, fill: "#fff" });
    expect(rows[0].w).toBe(rows[8].w);
  });

  it("rng is deterministic and in [0, 1)", () => {
    const a = rng(42);
    const b = rng(42);
    for (let i = 0; i < 100; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe("mix", () => {
  it("blends colors", () => {
    expect(mix("#000000", "#FFFFFF", 0)).toBe("#000000");
    expect(mix("#000000", "#FFFFFF", 1)).toBe("#FFFFFF");
    expect(mix("#070B16", "#0A1230", 0.5)).toBe("#090F23");
  });
});
