// The pixel-art world: a night forest with one tall tree. Everything is in
// "art pixels". The Scene pre-renders the static rects (sky, forest) into small
// canvases, keeps stars, bugs and fireflies as SVG, and scales the world
// by a whole number (so edges stay crisp) and pans a camera over it.
//
// Vertical layout (art px, y grows downward):
//   0 … ~24     sky, moon, stars
//   20 … 150    pine boughs   (Junior 26 m on the lowest, Senior 38 m, Edge Case 50 m at the tip)
//   120 … 262   trunk         (Too Clever 9 m, Intern 17 m)
//   262 … 300   ground, roots (Student 1 m)

import { TIERS, TIER_INFO, type Tier } from "@/lib/game/tiers";

export const WORLD_HEIGHT = 300;
export const GROUND_Y = 262;
export const TREETOP_Y = 30;
export const TREETOP_METERS = 50;
/** Art pixels the main tree needs across (the widest bough is 37). */
export const TREE_WIDTH = 36;
/** Roughly how many screens tall the world is (how far the camera pans). */
export const SCREENS_TALL = 3.5;

/** Art-pixel y for a height in meters (0 m = ground, 50 m = treetop). */
export function yForMeters(meters: number): number {
  const m = Math.min(Math.max(meters, 0), TREETOP_METERS);
  return GROUND_Y - (m / TREETOP_METERS) * (GROUND_Y - TREETOP_Y);
}

export interface Viewport {
  width: number;
  height: number;
}

/**
 * The viewport the scene should lay out for. A phone keyboard opening only
 * makes the viewport shorter (same width); rebuilding the scene for that
 * re-zooms and redraws the whole forest while the player types. So when a
 * keyboard is likely, a same-width, shorter viewport keeps the previous one
 * (the keyboard just covers the bottom of the scene). Any width change, or
 * the viewport growing, lays out again.
 */
export function sceneViewport(prev: Viewport | null, next: Viewport, keyboardLikely: boolean): Viewport {
  if (prev && keyboardLikely && next.width === prev.width && next.height <= prev.height) return prev;
  return next;
}

export interface WorldLayout {
  /** CSS pixels per art pixel (a whole number). */
  scale: number;
  /** World size in art pixels. */
  width: number;
  height: number;
}

/** Whole-number scale so the world is ~3.5 screens tall and the tree fits across. */
export function worldLayout(vp: Viewport): WorldLayout {
  const byHeight = Math.round((SCREENS_TALL * vp.height) / WORLD_HEIGHT);
  const byWidth = Math.floor(vp.width / (TREE_WIDTH + 4));
  const scale = Math.max(2, Math.min(byHeight, byWidth));
  return { scale, width: Math.max(TREE_WIDTH + 4, Math.ceil(vp.width / scale)), height: WORLD_HEIGHT };
}

export type CameraTarget = { kind: "top" } | { kind: "meters"; meters: number };

/** How far (CSS px) to shift the world up so the target sits mid-screen. */
export function cameraOffset(target: CameraTarget, layout: WorldLayout, viewportHeight: number): number {
  if (target.kind === "top") return 0;
  const max = Math.max(0, layout.height * layout.scale - viewportHeight);
  const y = yForMeters(target.meters) * layout.scale;
  return Math.round(Math.min(max, Math.max(0, y - viewportHeight * 0.5)));
}

/** Meters shown on the height meter for a camera target. */
export function metersFor(target: CameraTarget): number {
  return target.kind === "top" ? TREETOP_METERS : target.meters;
}

// ---------------------------------------------------------------------------
// Where each bug sits (top-left of its 8×8 sprite), relative to the trunk.
// ---------------------------------------------------------------------------

const BUG_DX: Record<Tier, number> = {
  student: -9, // on a root at the ground
  too_clever: 6, // right side of the lower trunk
  intern: -7, // left side of the trunk
  junior: 10, // out on the right branch
  senior: -9, // left of the lower canopy
  edge_case: 5, // above the treetop
};

export function bugPosition(tier: Tier, centerX: number): { x: number; y: number } {
  return {
    x: Math.round(centerX + BUG_DX[tier] - 4),
    y: Math.round(yForMeters(TIER_INFO[tier].heightMeters)) - 4,
  };
}

// ---------------------------------------------------------------------------
// Scene generation
// ---------------------------------------------------------------------------

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
}

export interface Twinkle {
  x: number;
  y: number;
  fill: string;
  /** Animation delay in seconds, so they don't blink in sync. */
  delay: number;
}

export interface SceneArt {
  width: number;
  height: number;
  /** Trunk center x. */
  centerX: number;
  /** Sky and moon, drawn behind the stars. */
  sky: Rect[];
  /** Forest, tree and ground, drawn in front of the stars. */
  rects: Rect[];
  stars: Twinkle[];
  fireflies: Twinkle[];
}

export const COLORS = {
  skyTop: "#070B16",
  skyBottom: "#0A1230",
  starBright: "#E8ECF8",
  starDim: "#9AA6C8",
  moon: "#E8ECF8",
  crater: "#C3CAE0",
  farTree: "#0F1D38",
  nearTree: "#122842",
  leafDark: "#0F3D2E",
  leafMid: "#14533A",
  leafLight: "#1D6B47",
  leafShadow: "#0A2A20",
  bark: "#4A3322",
  barkLight: "#6B4A2F",
  barkDark: "#2E1F14",
  soil: "#16110C",
  soilSpeck: "#24190F",
  grass: "#1D6B47",
  firefly: "#D9F99D",
} as const;

/** Small deterministic PRNG (mulberry32), so the scene is the same every visit. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Blend two #RRGGBB colors (t = 0 → a, 1 → b). */
export function mix(a: string, b: string, t: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const out = [0, 1, 2].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t));
  return "#" + out.map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** A filled pixel disc as one rect per row. */
export function disc(cx: number, cy: number, r: number, fill: string): Rect[] {
  const rows: Rect[] = [];
  for (let dy = -r; dy <= r; dy++) {
    const half = Math.round(Math.sqrt(r * r - dy * dy));
    rows.push({ x: cx - half, y: cy + dy, w: half * 2 + 1, h: 1, fill });
  }
  return rows;
}

export function buildScene(width: number, seed = 7): SceneArt {
  const H = WORLD_HEIGHT;
  const cx = Math.floor(width / 2);
  const rand = rng(seed);
  const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));

  // Clip to the world's edges (shapes near the sides may hang over).
  const clip = (into: Rect[]) => (...rs: Rect[]) => {
    for (const r of rs) {
      const x0 = Math.max(0, r.x);
      const x1 = Math.min(width, r.x + r.w);
      if (x1 > x0) into.push({ ...r, x: x0, w: x1 - x0 });
    }
  };
  const sky: Rect[] = [];
  const rects: Rect[] = [];
  const back = clip(sky);
  const add = clip(rects);

  // Sky: darker at the top, in 8 bands too close in color to show edges.
  const SKY_BANDS = 8;
  const band = Math.ceil(GROUND_Y / SKY_BANDS);
  for (let i = 0; i < SKY_BANDS; i++) {
    back({ x: 0, y: i * band, w: width, h: band, fill: mix(COLORS.skyTop, COLORS.skyBottom, i / (SKY_BANDS - 1)) });
  }
  back(...disc(9, 13, 5, COLORS.moon));
  back({ x: 7, y: 11, w: 2, h: 1, fill: COLORS.crater }, { x: 10, y: 15, w: 2, h: 2, fill: COLORS.crater });

  // Stars (drawn by the Scene between the sky and everything else).
  const stars: Twinkle[] = [];
  const starCount = Math.round(width * 0.6);
  for (let i = 0; i < starCount; i++) {
    stars.push({
      x: int(0, width - 1),
      y: int(1, 170),
      fill: rand() < 0.3 ? COLORS.starBright : COLORS.starDim,
      delay: Math.round(rand() * 40) / 10,
    });
  }

  // Background forest on wide screens: a tall far layer, then a near layer.
  // Silhouette pines: a tapering triangle with notched edges (like the main
  // tree), on a 1-pixel trunk below the boughs.
  const pine = (x: number, top: number, maxHalf: number, fill: string) => {
    const boughsEnd = Math.min(GROUND_Y, top + maxHalf * 12);
    for (let y = top; y < boughsEnd; y += 2) {
      const t = (y - top) / (boughsEnd - top);
      const half = Math.max(0, Math.round(t * maxHalf) - ((y - top) % 8 === 6 ? 1 : 0));
      add({ x: x - half, y, w: half * 2 + 1, h: 2, fill });
    }
    if (boughsEnd < GROUND_Y) add({ x, y: boughsEnd, w: 1, h: GROUND_Y - boughsEnd, fill });
  };
  const clear = (x: number) => Math.abs(x - cx) >= 24; // keep the main tree visible
  for (let x = 4; x < width - 2; x += int(10, 15)) if (clear(x)) pine(x, int(70, 150), int(3, 5), COLORS.farTree);
  for (let x = 2; x < width - 2; x += int(9, 13)) if (clear(x)) pine(x, int(165, 215), int(3, 4), COLORS.nearTree);

  // Trunk (visible below the boughs), flaring at the base.
  for (let y = 120; y < GROUND_Y; y += 2) {
    const flare = y > 248 ? Math.floor((y - 248) / 4) : 0;
    add({ x: cx - 3 - flare, y, w: 7 + flare * 2, h: 2, fill: COLORS.bark });
    add({ x: cx - 3 - flare, y, w: 1, h: 2, fill: COLORS.barkLight });
    add({ x: cx + 3 + flare, y, w: 1, h: 2, fill: COLORS.barkDark });
  }
  add({ x: cx - 1, y: 200, w: 2, h: 2, fill: COLORS.barkDark }, { x: cx + 1, y: 172, w: 1, h: 2, fill: COLORS.barkDark });
  // A bare stub branch low on the left.
  for (let i = 0; i < 7; i++) add({ x: cx - 4 - i, y: 168 - Math.floor(i / 2), w: 1, h: 2, fill: COLORS.bark });

  // The pine: jagged tiers from the tip (Edge Case) down to the lowest bough
  // (Junior, "on a branch"). Lower tiers first so upper ones overlap them.
  const tiers: [top: number, bottom: number, half: number][] = [
    [106, 150, 18],
    [82, 124, 16],
    [58, 100, 13],
    [36, 74, 10],
    [20, 50, 7],
  ];
  for (const [top, bottom, maxHalf] of tiers) {
    for (let y = top; y <= bottom; y++) {
      const t = (y - top) / (bottom - top);
      let half = Math.round(1 + t * (maxHalf - 1));
      if ((y - top) % 4 === 3) half -= 1; // sawtooth bough edges
      add({ x: cx - half, y, w: half * 2 + 1, h: 1, fill: COLORS.leafDark });
      if (half > 1) add({ x: cx - half + 1, y, w: Math.round(half * 1.2), h: 1, fill: COLORS.leafMid });
      if (half > 2 && y % 2 === 0) add({ x: cx - half + 1, y, w: 1, h: 1, fill: COLORS.leafLight });
    }
    // Shadow under each tier, onto the one below.
    add({ x: cx - maxHalf + 3, y: bottom + 1, w: maxHalf * 2 - 5, h: 1, fill: COLORS.leafShadow });
  }

  // Ground, grass and roots.
  add({ x: 0, y: GROUND_Y, w: width, h: H - GROUND_Y, fill: COLORS.soil });
  add({ x: 0, y: GROUND_Y, w: width, h: 2, fill: COLORS.grass });
  for (let i = 0; i < width / 3; i++) add({ x: int(0, width - 1), y: GROUND_Y - 1, w: 1, h: 1, fill: COLORS.grass });
  for (let i = 0; i < width / 2; i++) add({ x: int(0, width - 1), y: int(GROUND_Y + 4, H - 2), w: 1, h: 1, fill: COLORS.soilSpeck });
  const roots: [number, number, number][] = [
    [-1, 14, 2],
    [1, 13, 2],
    [-1, 8, 1],
    [1, 9, 1],
  ];
  for (const [dir, length, drop] of roots) {
    for (let i = 0; i < length; i++) {
      add({ x: cx + dir * (3 + i), y: GROUND_Y + 2 + Math.floor((i * drop) / 2), w: 1, h: 1, fill: COLORS.barkDark });
    }
  }

  // Fireflies around the lower trunk.
  const fireflies: Twinkle[] = [];
  const fireflyCount = 8 + Math.round(width / 12);
  for (let i = 0; i < fireflyCount; i++) {
    fireflies.push({
      x: int(1, width - 2),
      y: int(150, GROUND_Y - 4),
      fill: COLORS.firefly,
      delay: Math.round(rand() * 30) / 10,
    });
  }

  return { width, height: H, centerX: cx, sky, rects, stars, fireflies };
}

/** Tiers in the order they appear going up the tree. */
export const TIERS_BY_HEIGHT: Tier[] = [...TIERS].sort(
  (a, b) => TIER_INFO[a].heightMeters - TIER_INFO[b].heightMeters,
);
