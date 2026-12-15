-- Answers may now be seeded Too Clever (CLAUDE.md → Rarity scoring): an
-- answer that looks obscure but that many players are expected to give.
-- It scores Too Clever from the start and reverts to its share-based tier if
-- fewer than 1% of players give it once the question has 200 plays (in
-- src/lib/game/scoring.ts). Play data still detects Too Clever on its own.

-- if exists: the live database had this constraint dropped by hand already.
alter table public.answers drop constraint if exists answers_seed_tier_check;

comment on type public.tier is
  'Tiers, lowest to highest. Any tier can be a seed tier; too_clever is also assigned from play data.';
