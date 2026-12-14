import { describe, expect, it } from "vitest";
import {
  assessPrompt,
  checkDailyMix,
  checkDays,
  difficultyFor,
  filterLetters,
  hasLetterOrLengthFilter,
  isBroad,
  isPeopleOrHistory,
  wellKnownCount,
  type DayPrompt,
} from "@/lib/content/difficulty";
import type { SeedTier } from "@/lib/game/tiers";

/** `wellKnown` Junior answers plus `rare` Edge Case ones. */
const answers = (wellKnown: number, rare = 5) => [
  ...Array.from({ length: wellKnown }, () => ({ seedTier: "junior" as SeedTier })),
  ...Array.from({ length: rare }, () => ({ seedTier: "edge_case" as SeedTier })),
];

const prompt = (position: number, wellKnown: number, extra: Partial<DayPrompt> = {}): DayPrompt & { date: string } => ({
  date: "2027-02-01",
  position,
  text: `Name a thing number ${position}`,
  category: "Things",
  answers: answers(wellKnown),
  ...extra,
});

/** A valid day: 3 easy, 3 medium, 1 hard. */
const goodDay = () => [prompt(1, 25), prompt(2, 30), prompt(3, 20), prompt(4, 8), prompt(5, 12), prompt(6, 19), prompt(7, 5)];

describe("difficulty tags", () => {
  it("counts Student, Intern and Junior answers as well-known", () => {
    const list = (["student", "intern", "junior", "senior", "edge_case"] as SeedTier[]).map((seedTier) => ({ seedTier }));
    expect(wellKnownCount(list)).toBe(3);
  });

  it("uses the thresholds from content/CLAUDE.md", () => {
    expect(difficultyFor(20)).toBe("easy");
    expect(difficultyFor(19)).toBe("medium");
    expect(difficultyFor(8)).toBe("medium");
    expect(difficultyFor(7)).toBe("hard");
    expect(difficultyFor(3)).toBe("hard");
    expect(difficultyFor(2)).toBe("too_hard");
  });

  it("treats People and History categories as people/history", () => {
    expect(isPeopleOrHistory("People")).toBe(true);
    expect(isPeopleOrHistory(" history ")).toBe(true);
    expect(isPeopleOrHistory("Tech companies")).toBe(false);
  });
});

describe("wording", () => {
  it.each([
    "Name a computer scientist whose surname starts with K",
    "Name a language beginning with the letter Q",
    "Name a 5-letter programming language",
    "Name a database with a four letter name",
    "Name a computer scientist with a short last name",
    "Name a tool whose name is 4 characters long",
  ])("detects a letter or length filter: %s", (text) => {
    expect(hasLetterOrLengthFilter(text)).toBe(true);
  });

  it.each(["Name a famous computer scientist", "Name a woman in computing history", "Name a program written in C"])(
    "no letter filter: %s",
    (text) => {
      expect(hasLetterOrLengthFilter(text)).toBe(false);
      expect(filterLetters(text)).toEqual([]);
    },
  );

  it("finds the letters filtered on", () => {
    expect(filterLetters("Name a language starting with Q")).toEqual(["Q"]);
    expect(filterLetters("Name a language starting with a J")).toEqual(["J"]);
    expect(filterLetters("Name a framework ending in 'x'")).toEqual(["X"]);
    expect(filterLetters("Name a company beginning with the letter A")).toEqual(["A"]);
  });

  it("knows broad wording", () => {
    expect(isBroad("Name a programming language")).toBe(true);
    expect(isBroad("Name a version control system")).toBe(true);
    expect(isBroad("Name a JavaScript framework or library")).toBe(false);
    expect(isBroad("Name a language released before 2000")).toBe(false);
  });
});

describe("assessPrompt flags", () => {
  const flagsFor = (text: string, wellKnown: number, category = "Things") =>
    assessPrompt({ text, category, answers: answers(wellKnown) }).flags;

  it("has no flags when wording and difficulty agree", () => {
    expect(flagsFor("Name a programming language", 33)).toEqual([]);
    expect(flagsFor("Name a programming language starting with Z", 4)).toEqual([]);
    expect(flagsFor("Name a language from Japan", 10)).toEqual([]);
  });

  it("flags rare-letter filters that aren't hard", () => {
    expect(flagsFor("Name a language starting with Q", 12)).toEqual([
      "filters on rare letter Q, which reads hard, but computes medium",
    ]);
  });

  it("flags fact filters that compute easy", () => {
    expect(flagsFor("Name a language released before 2000", 25)[0]).toMatch(/fact filter .* computes easy/);
  });

  it("flags broad wording that computes hard or medium", () => {
    expect(flagsFor("Name a version control system", 7)[0]).toMatch(/broad wording reads easy, but only 7/);
    expect(flagsFor("Name a data structure", 18)[0]).toMatch(/computes medium \(18 well-known/);
  });

  it("flags people prompts with name filters or hard lists", () => {
    expect(flagsFor("Name a computer scientist starting with J", 25, "People")).toContain(
      "people/history prompt with a letter or name-length filter (not allowed)",
    );
    expect(flagsFor("Name a woman in computing history", 5, "History")).toContain("people/history prompts must be easy or medium");
  });

  it("flags too-hard prompts", () => {
    expect(flagsFor("Name a Lisp dialect", 2)[0]).toMatch(/too hard to use/);
  });
});

describe("daily mix", () => {
  it("accepts 3 easy, 3 medium, 1 hard", () => {
    expect(checkDailyMix(goodDay())).toEqual({ errors: [], warnings: [] });
  });

  it("rejects any other mix", () => {
    const day = goodDay();
    day[3] = prompt(4, 25); // a medium becomes easy
    expect(checkDailyMix(day).errors).toEqual(["mix is 4 easy, 2 medium, 1 hard; a day needs 3 easy, 3 medium, 1 hard"]);
  });

  it("rejects a hard people or history prompt", () => {
    const day = goodDay();
    day[6] = prompt(7, 5, { text: "Name a woman in computing history", category: "History" });
    expect(checkDailyMix(day).errors).toEqual([
      'position 7 "Name a woman in computing history" is a hard history prompt; people/history must be easy or medium',
    ]);
  });

  it("rejects too-hard prompts", () => {
    const day = goodDay();
    day[6] = prompt(7, 2);
    expect(checkDailyMix(day).errors[0]).toMatch(/position 7 .* too hard/);
  });

  it("can't check a day with returning prompts (no answers in the file)", () => {
    const day = goodDay();
    day[0] = { ...day[0], answers: [] };
    const r = checkDailyMix(day);
    expect(r.errors).toEqual([]);
    expect(r.warnings[0]).toMatch(/1 returning prompt/);
  });

  it("only checks full days", () => {
    const partial = [prompt(1, 25), prompt(2, 25)].map((p) => ({ ...p, date: "2027-02-02" }));
    const days = checkDays([...goodDay(), ...partial]);
    expect(days.map((d) => [d.date, d.count, d.checked, d.errors.length])).toEqual([
      ["2027-02-01", 7, true, 0],
      ["2027-02-02", 2, false, 0],
    ]);
  });
});
