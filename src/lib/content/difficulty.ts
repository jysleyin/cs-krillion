// Prompt difficulty (content/CLAUDE.md → Difficulty).
//
// A prompt's difficulty comes from how many well-known answers it has:
// answers seeded Student, Too Clever, Intern or Junior (≥3% of players
// expected to give them). 20+ is easy, 8–19 medium, 3–7 hard, under 3 too hard to use.
// Used by the seed script (tags, daily mix), the Wikidata generator and
// `npm run difficulty` (the /weekly-content check).

import type { SeedTier } from "@/lib/game/tiers";

export type Difficulty = "easy" | "medium" | "hard";
export type DifficultyTag = Difficulty | "too_hard";

/** Seed tiers that count as well-known (seed share ≥3%). */
export const WELL_KNOWN_TIERS: ReadonlySet<SeedTier> = new Set<SeedTier>(["student", "too_clever", "intern", "junior"]);

/** Fewest well-known answers for each difficulty. */
export const DIFFICULTY_MIN = { easy: 20, medium: 8, hard: 3 } as const;

/** Every full day: 3 easy, 3 medium, 1 hard. */
export const DAILY_MIX: Readonly<Record<Difficulty, number>> = { easy: 3, medium: 3, hard: 1 };

export const DIFFICULTIES: readonly Difficulty[] = ["easy", "medium", "hard"];

export function wellKnownCount(answers: ReadonlyArray<{ seedTier: SeedTier }>): number {
  return answers.filter((a) => WELL_KNOWN_TIERS.has(a.seedTier)).length;
}

export function difficultyFor(wellKnown: number): DifficultyTag {
  if (wellKnown >= DIFFICULTY_MIN.easy) return "easy";
  if (wellKnown >= DIFFICULTY_MIN.medium) return "medium";
  if (wellKnown >= DIFFICULTY_MIN.hard) return "hard";
  return "too_hard";
}

/** History and people prompts: easy or medium only, no letter or length filters. */
export function isPeopleOrHistory(category: string): boolean {
  return /^(people|history)$/i.test(category.trim());
}

// ---------------------------------------------------------------------------
// Wording
// ---------------------------------------------------------------------------

const NUMBER_WORD = "(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)";
const LETTER_OR_LENGTH_FILTER = [
  /\b(?:start|starts|starting|begin|begins|beginning|end|ends|ending)\s+(?:with|in)\b/i,
  /\bletters?\b/i,
  /\binitials?\b/i,
  new RegExp(`\\b${NUMBER_WORD}[-\\s]+(?:letters?|characters?|chars?)\\b`, "i"),
  /\b(?:letters?|characters?)\s+long\b/i,
  /\b(?:short|long)(?:er|est)?\s+(?:first\s+|last\s+)?names?\b/i,
];

/** Does the prompt filter by letters or name length ("starting with Q", "5-letter")? */
export function hasLetterOrLengthFilter(text: string): boolean {
  return LETTER_OR_LENGTH_FILTER.some((re) => re.test(text));
}

/** Letters the prompt filters on: "starting with Q", "the letter X", "ending in 'z'". */
export function filterLetters(text: string): string[] {
  const letters = new Set<string>();
  const patterns = [
    /\bletter\s+["'“‘]?([a-z])["'”’]?(?![a-z])/gi,
    // Only after start/begin/end, so "written in C" isn't a letter filter.
    /\b(?:start|starts|starting|begin|begins|beginning|end|ends|ending)\s+(?:with|in)\s+(?:an?\s+)?["'“‘]?([a-z])["'”’]?(?![a-z])/gi,
  ];
  for (const re of patterns) for (const m of text.matchAll(re)) letters.add(m[1].toUpperCase());
  return [...letters];
}

/** Rare letters count as hard (content/CLAUDE.md). */
export const RARE_LETTERS: ReadonlySet<string> = new Set(["J", "Q", "X", "Z"]);

/** Clear-fact filters that make a medium version of a broad prompt. */
const FACT_FILTER = [
  /\b(?:before|after|since|in|from|during)\s+(?:the\s+)?(?:\d{4}s?|\d{2}s)\b/i,
  /\b(?:\d{4}s?|\d{2}s)\b/,
  /\bnamed\s+after\b/i,
  /\bfrom\s+(?:the\s+)?[A-Z][a-z]+/, // a country or place: "from Japan"
];

export function hasFactFilter(text: string): boolean {
  return FACT_FILTER.some((re) => re.test(text));
}

/** "Name a version control system": a bare noun phrase of up to 3 words. */
export function isBroad(text: string): boolean {
  const m = /^name\s+(?:an?|any|one)\s+(.+?)[.?!]?$/i.exec(text.trim());
  if (!m) return false;
  const words = m[1].split(/\s+/);
  return words.length <= 3 && !hasFactFilter(text) && !hasLetterOrLengthFilter(text) && !/\d/.test(text);
}

export interface PromptLike {
  text: string;
  category: string;
  answers: ReadonlyArray<{ seedTier: SeedTier }>;
}

export interface DifficultyReport {
  wellKnown: number;
  tag: DifficultyTag;
  /** Reasons the computed tag looks wrong for the wording, or breaks a rule. */
  flags: string[];
}

/**
 * Tag a prompt and flag where its computed difficulty doesn't fit its
 * wording. Heuristic: a flag means "look at this", not "wrong".
 */
export function assessPrompt(p: PromptLike): DifficultyReport {
  const wellKnown = wellKnownCount(p.answers);
  const tag = difficultyFor(wellKnown);
  const flags: string[] = [];
  const people = isPeopleOrHistory(p.category);
  const letters = filterLetters(p.text);
  const rare = letters.filter((l) => RARE_LETTERS.has(l));

  if (tag === "too_hard") flags.push(`only ${wellKnown} well-known answers (need ${DIFFICULTY_MIN.hard}+): too hard to use`);
  if (people && hasLetterOrLengthFilter(p.text)) flags.push("people/history prompt with a letter or name-length filter (not allowed)");
  if (people && tag === "hard") flags.push("people/history prompts must be easy or medium");

  if (rare.length > 0 && tag !== "hard" && tag !== "too_hard") {
    flags.push(`filters on rare letter ${rare.join("/")}, which reads hard, but computes ${tag}`);
  } else if (hasLetterOrLengthFilter(p.text) && tag === "easy") {
    flags.push(`has a letter or length filter but computes easy (${wellKnown} well-known)`);
  }
  if (hasFactFilter(p.text) && tag === "easy") {
    flags.push(`has a fact filter (year, country, named after) but computes easy (${wellKnown} well-known); medium expected`);
  }
  if (isBroad(p.text) && (tag === "hard" || tag === "too_hard")) {
    flags.push(`broad wording reads easy, but only ${wellKnown} well-known answers; add answers or reword`);
  } else if (isBroad(p.text) && tag === "medium") {
    flags.push(`broad wording reads easy, but computes medium (${wellKnown} well-known; easy needs ${DIFFICULTY_MIN.easy})`);
  }
  return { wellKnown, tag, flags };
}

// ---------------------------------------------------------------------------
// Daily mix (the scheduler rule)
// ---------------------------------------------------------------------------

export interface DayPrompt extends PromptLike {
  position: number;
}

/**
 * Problems with one full day of prompts: the 3/3/1 mix, too-hard prompts and
 * hard people/history prompts. Prompts with no answers (returning questions)
 * can't be tagged from the file, so the mix isn't checked for that day.
 */
export function checkDailyMix(prompts: readonly DayPrompt[]): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const counts: Record<Difficulty, number> = { easy: 0, medium: 0, hard: 0 };
  let unknown = 0;
  for (const p of prompts) {
    if (p.answers.length === 0) {
      unknown++;
      continue;
    }
    const tag = difficultyFor(wellKnownCount(p.answers));
    if (tag === "too_hard") errors.push(`position ${p.position} "${p.text}" is too hard (under ${DIFFICULTY_MIN.hard} well-known answers)`);
    else counts[tag]++;
    if (tag === "hard" && isPeopleOrHistory(p.category)) {
      errors.push(`position ${p.position} "${p.text}" is a hard ${p.category.toLowerCase()} prompt; people/history must be easy or medium`);
    }
  }
  if (unknown > 0) {
    warnings.push(`${unknown} returning prompt(s) carry no answers here, so the ${mixLabel(DAILY_MIX)} mix wasn't checked`);
  } else if (DIFFICULTIES.some((d) => counts[d] !== DAILY_MIX[d])) {
    errors.push(`mix is ${mixLabel(counts)}; a day needs ${mixLabel(DAILY_MIX)}`);
  }
  return { errors, warnings };
}

/** Prompts in a full day. */
export const PROMPTS_IN_DAY = DIFFICULTIES.reduce((n, d) => n + DAILY_MIX[d], 0);

export interface DayCheck {
  date: string;
  count: number;
  /** A full day was checked against the mix; partial days are drafts. */
  checked: boolean;
  errors: string[];
  warnings: string[];
}

/** Group prompts by date and check every full day. */
export function checkDays<P extends DayPrompt & { date: string }>(prompts: readonly P[]): DayCheck[] {
  const byDate = new Map<string, P[]>();
  for (const p of prompts) byDate.set(p.date, [...(byDate.get(p.date) ?? []), p]);
  return [...byDate].sort(([a], [b]) => a.localeCompare(b)).map(([date, day]) => {
    if (day.length < PROMPTS_IN_DAY) return { date, count: day.length, checked: false, errors: [], warnings: [] };
    return { date, count: day.length, checked: true, ...checkDailyMix(day) };
  });
}

export function mixLabel(counts: Readonly<Record<Difficulty, number>>): string {
  return DIFFICULTIES.map((d) => `${counts[d]} ${d}`).join(", ");
}
