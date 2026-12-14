// Tier table from CLAUDE.md → Tiers. Ordered lowest to highest.

export const TIERS = [
  "student",
  "too_clever",
  "intern",
  "junior",
  "senior",
  "edge_case",
] as const;

export type Tier = (typeof TIERS)[number];

/**
 * Tiers an answer can be seeded with: all of them. A Too Clever seed is an
 * answer that looks obscure but that we expect many players to give.
 */
export type SeedTier = Tier;

export const SEED_TIERS: readonly SeedTier[] = [
  "student",
  "too_clever",
  "intern",
  "junior",
  "senior",
  "edge_case",
];

export const TIER_POINTS: Record<Tier, number> = {
  student: 10,
  too_clever: 15,
  intern: 30,
  junior: 60,
  senior: 85,
  edge_case: 100,
};

/**
 * Starting share `p` for each seed tier (CLAUDE.md → Rarity scoring).
 * Too Clever's 5% is the share that makes an answer Too Clever; it only
 * matters once a seeded Too Clever answer reverts (see scoring.ts).
 */
export const SEED_SHARE: Record<SeedTier, number> = {
  student: 0.3,
  too_clever: 0.05,
  intern: 0.1,
  junior: 0.03,
  senior: 0.005,
  edge_case: 0.0005,
};

export function isSeedTier(value: unknown): value is SeedTier {
  return typeof value === "string" && (SEED_TIERS as readonly string[]).includes(value);
}

export interface TierInfo {
  label: string;
  bug: string;
  /** "an ant", "a bee" */
  bugWithArticle: string;
  /** Used in share text (the game draws pixel sprites). */
  emoji: string;
  /** Where on the tree: "at the roots", "in the lower canopy". */
  place: string;
  heightMeters: number;
}

/** CLAUDE.md → Tiers ("How senior was that answer?"). */
export const TIER_INFO: Record<Tier, TierInfo> = {
  student: { label: "Student", bug: "Ant", bugWithArticle: "an ant", emoji: "🐜", place: "at the roots", heightMeters: 1 },
  too_clever: { label: "Too Clever", bug: "Caterpillar", bugWithArticle: "a caterpillar", emoji: "🐛", place: "on the lower trunk", heightMeters: 9 },
  intern: { label: "Intern", bug: "Beetle", bugWithArticle: "a beetle", emoji: "🪲", place: "on the trunk", heightMeters: 17 },
  junior: { label: "Junior", bug: "Ladybug", bugWithArticle: "a ladybug", emoji: "🐞", place: "on a branch", heightMeters: 26 },
  senior: { label: "Senior", bug: "Bee", bugWithArticle: "a bee", emoji: "🐝", place: "in the lower canopy", heightMeters: 38 },
  edge_case: { label: "Edge Case", bug: "Butterfly", bugWithArticle: "a butterfly", emoji: "🦋", place: "at the treetop", heightMeters: 50 },
};

export function isTier(value: unknown): value is Tier {
  return typeof value === "string" && (TIERS as readonly string[]).includes(value);
}
