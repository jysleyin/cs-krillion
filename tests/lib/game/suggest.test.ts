import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { matchAnswer, suggestAnswer, type AnswerEntry } from "@/lib/game/match";
import type { SeedTier } from "@/lib/game/tiers";

// Real answer lists, so these tests describe what players actually see.
type RawAnswer = { canonical: string; aliases?: string[]; seed_tier: SeedTier };
const day = JSON.parse(readFileSync("content/2026-12-13.json", "utf8")) as {
  prompts: { text: string; answers: RawAnswer[] }[];
};
const list = (text: string): AnswerEntry[] =>
  day.prompts
    .find((p) => p.text === text)!
    .answers.map((a, i) => ({ id: i + 1, canonical: a.canonical, aliases: a.aliases ?? [], seedTier: a.seed_tier }));

const SORTS = list("Name a sorting algorithm");
const DATABASES = list("Name a database");
const DISTROS = list("Name a Linux distribution");

const suggest = (input: string, answers: AnswerEntry[]) => suggestAnswer(input, answers)?.canonical ?? null;

describe("suggestAnswer: offers the answer the player was reaching for", () => {
  it.each([
    ["merge", "Merge sort"], // the reported case; beats Merge-insertion sort clearly
    ["Merge", "Merge sort"],
    ["bubble", "Bubble sort"],
    ["insertion", "Insertion sort"],
    ["quick", "Quicksort"], // start of a one-word name
    ["shaker", "Cocktail shaker sort"],
    ["cocktail shaker", "Cocktail shaker sort"],
    ["pancake", "Pancake sort"],
    ["counting", "Counting sort"],
  ])("sorting: %j → %s", (input, expected) => {
    expect(suggest(input, SORTS)).toBe(expected);
  });

  it.each([
    ["postgre", "PostgreSQL"],
    ["post", "PostgreSQL"], // half of the alias "Postgres"
    ["maria", "MariaDB"],
    ["elastic search engine", null], // extra words: not a fit
    ["server", "Microsoft SQL Server"],
    ["cockroach", "CockroachDB"],
    ["timescale", "TimescaleDB"],
    ["foundation", "FoundationDB"],
  ])("databases: %j → %s", (input, expected) => {
    expect(suggest(input, DATABASES)).toBe(expected);
  });

  it.each([
    ["elementary", "elementary OS"],
    ["raspberry pi", "Raspberry Pi OS"],
    ["linux from", "Linux From Scratch"],
    ["hannah montana", "Hannah Montana Linux"],
  ])("distros: %j → %s", (input, expected) => {
    expect(suggest(input, DISTROS)).toBe(expected);
  });
});

describe("suggestAnswer: never gives answers away", () => {
  it.each([
    ["sort", SORTS], // generic: fits dozens
    ["linux", DISTROS],
    ["amazon", DATABASES],
    ["google", DATABASES],
    ["cloud", DATABASES],
    ["apache", DATABASES],
    ["microsoft", DATABASES], // SQL Server vs Access: no clear winner
    ["os", DISTROS], // too short
    ["red", DISTROS],
    ["data", DATABASES], // starts no answer, and isn't a word of one
    ["base", DATABASES], // end of a word (Couchbase), not a whole word
    ["merg", SORTS], // not a whole word, too little of the name
    ["cobol", DATABASES],
    ["", SORTS],
  ])("%j → nothing", (input, answers) => {
    expect(suggest(input, answers)).toBeNull();
  });

  it("never suggests for a guess that already matches", () => {
    for (const input of ["merge sort", "mergesort", "Postgres", "arch"]) {
      const answers = [...SORTS, ...DATABASES, ...DISTROS];
      if (matchAnswer(input, answers)) continue; // accepted outright: no suggestion needed
      throw new Error(`${input} should match`);
    }
  });

  it("is deterministic and ignores case, accents and punctuation", () => {
    expect(suggest("MERGE!", SORTS)).toBe("Merge sort");
    expect(suggest("  bubble  ", SORTS)).toBe("Bubble sort");
  });
});

describe("suggestAnswer: unit cases", () => {
  const a = (id: number, canonical: string, aliases: string[] = []): AnswerEntry => ({
    id,
    canonical,
    aliases,
    seedTier: "junior",
  });

  it("uses aliases too", () => {
    expect(suggestAnswer("patience", [a(1, "Patience sorting", ["Patience sort"])])?.id).toBe(1);
  });

  it("splits words on hyphens and dashes", () => {
    // "johnson" is a whole word of "Ford–Johnson algorithm" (7 of 20 letters ≥ 1/3).
    expect(suggestAnswer("johnson", [a(1, "Merge-insertion sort", ["Ford–Johnson algorithm"])])?.id).toBe(1);
    expect(suggestAnswer("insertion", [a(1, "Merge-insertion sort")])?.id).toBe(1);
  });

  it("rejects ties between two answers", () => {
    expect(suggestAnswer("alpha", [a(1, "Alpha one"), a(2, "Alpha two")])).toBeNull();
  });

  it("treats a word that fits many answers as generic", () => {
    // Clear winner (80% vs 40%), but 3 answers fit.
    const answers = [a(1, "Zeta x"), a(2, "Zeta yyyyyy"), a(3, "Zeta yyyyyyy")];
    expect(suggestAnswer("zeta", answers)?.id).toBe(1);
    expect(suggestAnswer("zeta", answers, { maxCandidates: 3 })).toBeNull();
  });
});

describe("partial names are suggested, never fuzzy-accepted", () => {
  const ALL = [...SORTS, ...DATABASES, ...DISTROS];

  it.each([
    ["linux", DISTROS], // was accepted as "MX Linux" (Senior) by trigram 0.4
    ["elementary", DISTROS],
    ["server", DATABASES],
    ["shaker", SORTS],
  ])("%j is not accepted outright", (input, answers) => {
    expect(matchAnswer(input, answers)).toBeNull();
  });

  it("'linux' gets neither a match nor a suggestion", () => {
    expect(matchAnswer("linux", DISTROS)).toBeNull();
    expect(suggestAnswer("linux", DISTROS)).toBeNull();
  });

  it.each([
    ["postgre", "PostgreSQL"], // dropped letter: still a typo
    ["Javscript", null],
    ["Ubunto", "Ubuntu"],
    ["Elastisearch", "Elasticsearch"],
    ["mx linux", "MX Linux"],
    ["arch", "Arch Linux"], // exact alias
  ])("typos and full names still match: %j → %s", (input, expected) => {
    expect(matchAnswer(input, ALL)?.answer.canonical ?? null).toBe(expected);
  });
});
