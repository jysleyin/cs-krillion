// Validate a content file (content/*.json) before importing it.
// Errors and warnings carry a path like `prompts[2].answers[5].seed_tier`.

import { normalize } from "@/lib/game/normalize";
import { SEED_TIERS, isSeedTier, type SeedTier } from "@/lib/game/tiers";

export interface ContentAnswer {
  canonical: string;
  aliases: string[];
  seedTier: SeedTier;
}

export interface ContentPrompt {
  /** Index in the file's prompts array, for messages. */
  index: number;
  date: string; // YYYY-MM-DD
  position: number; // 1–7
  text: string;
  category: string;
  /** Shared answer pool name; answers go to the pool instead of the question. */
  pool: string | null;
  answers: ContentAnswer[];
}

export interface ParseResult {
  prompts: ContentPrompt[];
  errors: string[];
  warnings: string[];
}

export const LIMITS = {
  text: 300,
  category: 60,
  pool: 100,
  canonical: 100,
  alias: 100,
} as const;

const TOP_KEYS = new Set(["$schema", "prompts"]);
const PROMPT_KEYS = new Set(["date", "position", "text", "category", "pool", "answers"]);
const ANSWER_KEYS = new Set(["canonical", "aliases", "seed_tier"]);

/** Trim and collapse runs of whitespace, so "Name  a\nlanguage" == "Name a language". */
export function cleanText(s: string): string {
  return s.trim().replace(/\s+/g, " ");
}

export function isValidDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export function parseContent(json: unknown): ParseResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const prompts: ContentPrompt[] = [];

  if (!isObject(json)) {
    return { prompts, errors: ['File must be a JSON object like { "prompts": [ ... ] }.'], warnings };
  }
  for (const key of Object.keys(json)) {
    if (!TOP_KEYS.has(key)) errors.push(`Unknown top-level key "${key}". Expected "prompts".`);
  }
  if (!Array.isArray(json.prompts) || json.prompts.length === 0) {
    errors.push('"prompts" must be a non-empty array.');
    return { prompts, errors, warnings };
  }

  const slots = new Map<string, number>(); // "date#position" → index

  json.prompts.forEach((raw, index) => {
    const at = `prompts[${index}]`;
    const before = errors.length;
    if (!isObject(raw)) {
      errors.push(`${at}: must be an object.`);
      return;
    }
    for (const key of Object.keys(raw)) {
      if (!PROMPT_KEYS.has(key)) errors.push(`${at}: unknown key "${key}".`);
    }

    const date = typeof raw.date === "string" ? raw.date : "";
    if (!isValidDate(date)) errors.push(`${at}.date: must be a real date as "YYYY-MM-DD".`);

    const position = raw.position;
    if (typeof position !== "number" || !Number.isInteger(position) || position < 1 || position > 7) {
      errors.push(`${at}.position: must be a whole number from 1 to 7.`);
    }

    const text = typeof raw.text === "string" ? cleanText(raw.text) : "";
    if (!text) errors.push(`${at}.text: must be a non-empty string.`);
    else if (text.length > LIMITS.text) errors.push(`${at}.text: at most ${LIMITS.text} characters.`);

    const category = typeof raw.category === "string" ? cleanText(raw.category) : "";
    if (!category) errors.push(`${at}.category: must be a non-empty string.`);
    else if (category.length > LIMITS.category) {
      errors.push(`${at}.category: at most ${LIMITS.category} characters.`);
    }

    let pool: string | null = null;
    if (raw.pool !== undefined && raw.pool !== null) {
      pool = typeof raw.pool === "string" ? cleanText(raw.pool) : "";
      if (!pool) errors.push(`${at}.pool: must be a non-empty string, or left out.`);
      else if (pool.length > LIMITS.pool) errors.push(`${at}.pool: at most ${LIMITS.pool} characters.`);
    }

    const answers = parseAnswers(raw.answers, at, errors, warnings);

    if (errors.length > before) return;

    const slot = `${date}#${position}`;
    const clash = slots.get(slot);
    if (clash !== undefined) {
      errors.push(`${at}: ${date} position ${position} is already used by prompts[${clash}].`);
      return;
    }
    slots.set(slot, index);

    prompts.push({ index, date, position: position as number, text, category, pool, answers });
  });

  return { prompts, errors, warnings };
}

function parseAnswers(
  raw: unknown,
  at: string,
  errors: string[],
  warnings: string[],
): ContentAnswer[] {
  // Answers may be left out for a returning prompt (the question already has them).
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    errors.push(`${at}.answers: must be an array.`);
    return [];
  }

  const answers: ContentAnswer[] = [];
  // normalized name → "answers[i] (canonical|alias)" for collision messages
  const owners = new Map<string, { answer: number; label: string }>();

  raw.forEach((a, i) => {
    const aat = `${at}.answers[${i}]`;
    if (!isObject(a)) {
      errors.push(`${aat}: must be an object.`);
      return;
    }
    for (const key of Object.keys(a)) {
      if (!ANSWER_KEYS.has(key)) {
        const hint = key === "seedTier" ? ' (did you mean "seed_tier"?)' : key === "alias" ? ' (did you mean "aliases"?)' : "";
        errors.push(`${aat}: unknown key "${key}"${hint}.`);
      }
    }

    const canonical = typeof a.canonical === "string" ? cleanText(a.canonical) : "";
    if (!canonical) {
      errors.push(`${aat}.canonical: must be a non-empty string.`);
      return;
    }
    if (canonical.length > LIMITS.canonical) {
      errors.push(`${aat}.canonical: at most ${LIMITS.canonical} characters.`);
      return;
    }
    const key = normalize(canonical);
    if (!key) {
      errors.push(`${aat}.canonical: "${canonical}" has no letters or digits.`);
      return;
    }

    if (!isSeedTier(a.seed_tier)) {
      errors.push(`${aat}.seed_tier: must be one of ${SEED_TIERS.join(", ")}.`);
      return;
    }

    const clash = owners.get(key);
    if (clash) {
      errors.push(`${aat}.canonical: "${canonical}" matches ${clash.label} (same after normalizing).`);
      return;
    }
    owners.set(key, { answer: i, label: `answers[${i}] "${canonical}"` });

    const aliases: string[] = [];
    if (a.aliases !== undefined) {
      if (!Array.isArray(a.aliases) || a.aliases.some((x) => typeof x !== "string")) {
        errors.push(`${aat}.aliases: must be an array of strings.`);
        return;
      }
      for (const rawAlias of a.aliases as string[]) {
        const alias = cleanText(rawAlias);
        const akey = normalize(alias);
        if (!akey) {
          warnings.push(`${aat}.aliases: "${rawAlias}" has no letters or digits; skipped.`);
          continue;
        }
        if (alias.length > LIMITS.alias) {
          errors.push(`${aat}.aliases: "${alias.slice(0, 20)}…" is over ${LIMITS.alias} characters.`);
          continue;
        }
        const owner = owners.get(akey);
        if (owner?.answer === i) {
          // Same as its own canonical name or an earlier alias: harmless.
          if (akey === key) warnings.push(`${aat}.aliases: "${alias}" is the same as the canonical name; skipped.`);
          continue;
        }
        if (owner) {
          errors.push(`${aat}.aliases: "${alias}" matches ${owner.label}; a guess couldn't tell them apart.`);
          continue;
        }
        owners.set(akey, { answer: i, label: `answers[${i}] alias "${alias}"` });
        aliases.push(alias);
      }
    }

    answers.push({ canonical, aliases, seedTier: a.seed_tier });
  });

  return answers;
}

/** Every day is a full game: the seed script imports a day only when it has this many prompts. */
export const PROMPTS_PER_DAY = 7;

/**
 * Days in a file with too few prompts, as messages. Checked by the seed
 * script, not by parseContent: a file can be drafted a few prompts at a time,
 * but nothing is imported until its day is complete.
 */
export function incompleteDays(prompts: readonly ContentPrompt[]): string[] {
  const byDate = new Map<string, number>();
  for (const p of prompts) byDate.set(p.date, (byDate.get(p.date) ?? 0) + 1);
  return [...byDate]
    .filter(([, n]) => n < PROMPTS_PER_DAY)
    .map(([date, n]) => `${date} has ${n} of ${PROMPTS_PER_DAY} prompts; a day is imported only when it has all ${PROMPTS_PER_DAY}`);
}
