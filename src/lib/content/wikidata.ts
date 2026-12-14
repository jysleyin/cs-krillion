// Turn Wikidata items into a draft answer list (scripts/import-wikidata.ts).
//
// Each item's English label (or its "mul" label, which Wikidata now uses for
// many people's names) is the canonical name; its aliases become aliases after
// filtering. Seed tiers come from sitelink counts: the number of Wikipedias
// with an article on the item, a rough stand-in for how well known it is.

import { COMMON_WORDS } from "@/lib/content/common-words";
import { LIMITS, cleanText } from "@/lib/content/parse";
import { normalize } from "@/lib/game/normalize";
import type { SeedTier } from "@/lib/game/tiers";

export interface WikidataItem {
  /** Q-id, e.g. "Q7251". */
  id: string;
  label: string;
  aliases: string[];
  sitelinks: number;
}

/** The best-known items (by sitelinks) are Student. */
export const STUDENT_COUNT = 3;

/**
 * Where each tier ends, as a share of the list ranked by sitelinks:
 * after the Students, up to the top 10% is Intern, 10–30% Junior,
 * 30–60% Senior, and the rest Edge Case.
 */
export const TIER_CUTOFFS: ReadonlyArray<readonly [SeedTier, number]> = [
  ["intern", 0.1],
  ["junior", 0.3],
  ["senior", 0.6],
];

/** Aliases shorter than this (after normalizing) are dropped. */
export const MIN_ALIAS_LENGTH = 4;

/**
 * Seed tiers for sitelink counts sorted from most to least. Ties share a
 * tier: each item is placed by the rank of the first item with its count, so
 * two equally linked names never land in different tiers.
 */
export function tiersBySitelinks(counts: readonly number[]): SeedTier[] {
  const n = counts.length;
  let groupStart = 0;
  return counts.map((count, i) => {
    if (i > 0 && count !== counts[i - 1]) groupStart = i;
    if (groupStart < STUDENT_COUNT) return "student";
    const share = groupStart / n;
    for (const [tier, cutoff] of TIER_CUTOFFS) if (share < cutoff) return tier;
    return "edge_case";
  });
}

// ---------------------------------------------------------------------------
// SPARQL results → items
// ---------------------------------------------------------------------------

type Binding = Record<string, { value: string } | undefined>;

export interface SparqlResults {
  results: { bindings: Binding[] };
}

const QID = /^Q\d+$/;

/** "http://www.wikidata.org/entity/Q7251" → "Q7251"; null if it isn't an item. */
export function entityId(uri: string): string | null {
  const id = uri.slice(uri.lastIndexOf("/") + 1);
  return QID.test(id) ? id : null;
}

/** Item IDs and sitelink counts from the user's query (?item, ?sitelinks). */
export function readItemRows(json: SparqlResults): Map<string, number> {
  const vars = json.results.bindings[0];
  if (vars && (!vars.item || !vars.sitelinks)) {
    throw new Error("The query must select ?item and ?sitelinks (wikibase:sitelinks).");
  }
  const items = new Map<string, number>();
  for (const row of json.results.bindings) {
    const id = row.item && entityId(row.item.value);
    const sitelinks = Number(row.sitelinks?.value);
    if (!id || !Number.isFinite(sitelinks)) continue;
    items.set(id, Math.max(items.get(id) ?? 0, sitelinks));
  }
  return items;
}

/**
 * Names from the label query (?item ?en ?mul ?alias, one row per alias):
 * label = English label, else the "mul" label; aliases = all distinct.
 */
export function readNameRows(json: SparqlResults): Map<string, { label: string | null; aliases: string[] }> {
  const names = new Map<string, { en: string | null; mul: string | null; aliases: Set<string> }>();
  for (const row of json.results.bindings) {
    const id = row.item && entityId(row.item.value);
    if (!id) continue;
    const entry = names.get(id) ?? { en: null, mul: null, aliases: new Set<string>() };
    entry.en ??= row.en?.value ?? null;
    entry.mul ??= row.mul?.value ?? null;
    if (row.alias?.value) entry.aliases.add(row.alias.value);
    names.set(id, entry);
  }
  return new Map(
    [...names].map(([id, n]) => [id, { label: n.en ?? n.mul, aliases: [...n.aliases] }]),
  );
}

/** The SPARQL query that fetches labels and aliases for a batch of items. */
export function nameQuery(ids: readonly string[]): string {
  return `SELECT ?item ?en ?mul ?alias WHERE {
  VALUES ?item { ${ids.map((id) => `wd:${id}`).join(" ")} }
  OPTIONAL { ?item rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?item rdfs:label ?mul FILTER(LANG(?mul) = "mul") }
  OPTIONAL { ?item skos:altLabel ?alias FILTER(LANG(?alias) = "en" || LANG(?alias) = "mul") }
}`;
}

// ---------------------------------------------------------------------------
// Items → answers
// ---------------------------------------------------------------------------

export interface DraftAnswer {
  canonical: string;
  aliases: string[];
  seed_tier: SeedTier;
  /** Kept out of the content file; for the dry-run listing. */
  id: string;
  sitelinks: number;
}

export interface Dropped {
  id: string;
  name: string;
  reason: string;
}

export interface Draft {
  answers: DraftAnswer[];
  /** Items left out (no English name, duplicate name, …). */
  dropped: Dropped[];
  /** Aliases left out, with the reason; for review. */
  droppedAliases: Dropped[];
}

const NON_LATIN_LETTER = /(?![\p{Script=Latin}])\p{L}/u;

/** Why an alias is too weak to keep, or null to keep it. */
function weakAlias(alias: string, key: string, givenNames: ReadonlySet<string>): string | null {
  if (key.length < MIN_ALIAS_LENGTH) return `shorter than ${MIN_ALIAS_LENGTH} characters`;
  if (alias.length > LIMITS.alias) return `over ${LIMITS.alias} characters`;
  // "mul" aliases include native scripts (Cyrillic, Han…) that players won't type.
  if (NON_LATIN_LETTER.test(alias)) return "not in Latin letters";
  if (COMMON_WORDS.has(key)) return "common word";
  // A lone first name ("Bill", "Grace") would match far too many guesses.
  if (!/\s/.test(alias) && givenNames.has(key)) return "first name only";
  return null;
}

export function buildDraft(items: readonly WikidataItem[], minSitelinks: number): Draft {
  const dropped: Dropped[] = [];
  const droppedAliases: Dropped[] = [];

  // Most-linked first; ties by name so the output is stable.
  const sorted = items
    .filter((it) => it.sitelinks >= minSitelinks)
    .map((it) => ({ ...it, label: cleanText(it.label) }))
    .sort((a, b) => b.sitelinks - a.sitelinks || a.label.localeCompare(b.label));

  // Canonical names: skip unnamed items and repeats (keep the better-known one).
  const kept: (WikidataItem & { key: string })[] = [];
  const canonicalOwner = new Map<string, string>(); // normalized → id
  for (const it of sorted) {
    const key = normalize(it.label);
    if (!key || QID.test(it.label)) {
      dropped.push({ id: it.id, name: it.label, reason: "no English name" });
    } else if (it.label.length > LIMITS.canonical) {
      dropped.push({ id: it.id, name: it.label, reason: `name over ${LIMITS.canonical} characters` });
    } else if (canonicalOwner.has(key)) {
      dropped.push({ id: it.id, name: it.label, reason: `same name as ${canonicalOwner.get(key)}` });
    } else {
      canonicalOwner.set(key, it.id);
      kept.push({ ...it, key });
    }
  }

  const givenNames = new Set(
    kept.map((it) => normalize(it.label.split(" ")[0] ?? "")).filter(Boolean),
  );

  // Each item's own usable aliases, keyed by normalized form.
  const candidates = kept.map((it) => {
    const own = new Map<string, string>();
    for (const raw of it.aliases) {
      const alias = cleanText(raw);
      const key = normalize(alias);
      if (!key || key === it.key || own.has(key)) continue; // normalization covers it
      const weak = weakAlias(alias, key, givenNames);
      if (weak) droppedAliases.push({ id: it.id, name: alias, reason: weak });
      else own.set(key, alias);
    }
    return own;
  });

  // An alias two items share, or another item's name, can't pick one answer.
  const aliasUses = new Map<string, number>();
  for (const own of candidates) for (const key of own.keys()) aliasUses.set(key, (aliasUses.get(key) ?? 0) + 1);

  const tiers = tiersBySitelinks(kept.map((it) => it.sitelinks));
  const answers = kept.map((it, i) => {
    const aliases: string[] = [];
    for (const [key, alias] of candidates[i]) {
      const owner = canonicalOwner.get(key);
      if (owner && owner !== it.id) droppedAliases.push({ id: it.id, name: alias, reason: `name of ${owner}` });
      else if ((aliasUses.get(key) ?? 0) > 1) droppedAliases.push({ id: it.id, name: alias, reason: "shared by several items" });
      else aliases.push(alias);
    }
    return { canonical: it.label, aliases, seed_tier: tiers[i], id: it.id, sitelinks: it.sitelinks };
  });

  return { answers, dropped, droppedAliases };
}

export interface PromptMeta {
  date: string;
  position: number;
  text: string;
  category: string;
}

/** The content file (content/*.json) for a draft. */
export function contentFile(meta: PromptMeta, answers: readonly DraftAnswer[]) {
  return {
    $schema: "./schema.json",
    prompts: [
      {
        ...meta,
        answers: answers.map(({ canonical, aliases, seed_tier }) =>
          aliases.length > 0 ? { canonical, aliases, seed_tier } : { canonical, seed_tier },
        ),
      },
    ],
  };
}
