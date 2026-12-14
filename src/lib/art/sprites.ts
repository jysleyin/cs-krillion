// Bug sprites from docs/sprites.md: 8×8 grids, `#` main color, `o` accent,
// `x` third color, `.` empty. Rendered as SVG rects (crispEdges).

import { TIERS, type Tier } from "@/lib/game/tiers";

export interface PixelCell {
  x: number;
  y: number;
  fill: string;
}

export interface Sprite {
  width: number;
  height: number;
  cells: PixelCell[];
}

type Palette = {
  "#": string;
  o: string;
  x?: string;
  /** Text color for the tier name (readable on the dark panels). */
  label: string;
};

const PALETTES: Record<Tier, Palette> = {
  student: { "#": "#E07A3F", o: "#F2B48A", label: "#F2B48A" },
  too_clever: { "#": "#8BD450", o: "#D9F99D", label: "#B5E48C" },
  intern: { "#": "#7C9CFF", o: "#C7D2FE", label: "#A5B8FF" },
  junior: { "#": "#F0524D", o: "#2B0A0A", x: "#FBCFCF", label: "#F78A86" },
  senior: { "#": "#FCD34D", o: "#DBEAFE", x: "#3A2A05", label: "#FCD34D" },
  edge_case: { "#": "#FF7A59", o: "#FFD3C4", x: "#E8ECF8", label: "#FF7A59" },
};

const GRIDS: Record<Tier, string[]> = {
  student: ["o.......", ".o......", ".##..##.", "###o####", ".##..###", ".o.o.o..", "o..o..o.", "........"],
  too_clever: ["........", "......o.", ".....##.", "..##.###", ".#######", "########", "o.o.o.o.", "........"],
  intern: [".o....o.", "..o##o..", "..####..", "o##oo##o", ".##oo##.", "o######o", ".######.", "..####.."],
  junior: ["...xx...", "..####..", ".#o##o#.", "########", "#o####o#", "########", ".#o##o#.", "..####.."],
  senior: [".oo..oo.", "oooooooo", "..####..", ".#x#x#x.", "##x#x#x#", ".#x#x#x.", "..####..", "........"],
  edge_case: [".x....x.", "##x..x##", "#o#xx#o#", "#ooxxoo#", ".##xx##.", "#o#xx#o#", "##.xx.##", "...xx..."],
};

/** Turn a grid of symbols into filled cells; throws on a malformed grid. */
export function parseGrid(rows: readonly string[], colors: Readonly<Partial<Record<string, string>>>): Sprite {
  const width = rows[0]?.length ?? 0;
  const cells: PixelCell[] = [];
  rows.forEach((row, y) => {
    if (row.length !== width) throw new Error(`Row ${y} is ${row.length} wide, expected ${width}.`);
    Array.from(row).forEach((ch, x) => {
      if (ch === ".") return;
      const fill = colors[ch];
      if (!fill) throw new Error(`No color for "${ch}" at ${x},${y}.`);
      cells.push({ x, y, fill });
    });
  });
  return { width, height: rows.length, cells };
}

export const BUG_SPRITES: Record<Tier, Sprite> = Object.fromEntries(
  TIERS.map((t) => [t, parseGrid(GRIDS[t], PALETTES[t])]),
) as Record<Tier, Sprite>;

/** The Edge Case butterfly in gold, shown briefly when it is caught. */
export const GOLDEN_BUTTERFLY: Sprite = parseGrid(GRIDS.edge_case, { "#": "#FFC83D", o: "#FFF1B8", x: "#FFFBEA" });

/** Readable label color for a tier's name. */
export const TIER_COLORS: Record<Tier, string> = Object.fromEntries(
  TIERS.map((t) => [t, PALETTES[t].label]),
) as Record<Tier, string>;

/** "?" for bugs not caught yet (5×7, drawn faint over an outline). */
export const QUESTION_MARK: Sprite = parseGrid(
  [".###.", "#...#", "....#", "...#.", "..#..", ".....", "..#.."],
  { "#": "#9AA6C8" },
);
