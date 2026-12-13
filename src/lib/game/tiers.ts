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

/** Tiers an answer can be seeded with. Too Clever only comes from play data. */
export type SeedTier = Exclude<Tier, "too_clever">;

export const SEED_TIERS: readonly SeedTier[] = [
  "student",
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

/** Starting share `p` for each seed tier (CLAUDE.md → Rarity scoring). */
export const SEED_SHARE: Record<SeedTier, number> = {
  student: 0.3,
  intern: 0.1,
  junior: 0.03,
  senior: 0.005,
  edge_case: 0.0005,
};

export function isSeedTier(value: unknown): value is SeedTier {
  return typeof value === "string" && (SEED_TIERS as readonly string[]).includes(value);
}
