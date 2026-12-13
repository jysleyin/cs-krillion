import { describe, expect, it } from "vitest";
import { matchAnswer, typoAllowance, type AnswerEntry } from "@/lib/game/match";

let nextId = 1;
const a = (canonical: string, aliases: string[] = []): AnswerEntry => ({
  id: nextId++,
  canonical,
  aliases,
  seedTier: "intern",
});

// "Name a programming language"
const LANGUAGES = [
  a("JavaScript", ["JS", "ECMAScript"]),
  a("TypeScript", ["TS"]),
  a("Java"),
  a("C"),
  a("C++", ["cpp"]),
  a("C#", ["C sharp", "csharp"]),
  a("F#"),
  a("Go", ["golang"]),
  a("Python", ["py"]),
  a("Rust"),
  a("Ruby"),
  a("Kotlin"),
  a("Haskell"),
  a("Objective-C", ["ObjC"]),
  a("Gödel"),
];

const canonicalOf = (input: string, answers = LANGUAGES) =>
  matchAnswer(input, answers)?.answer.canonical ?? null;

describe("matchAnswer: exact", () => {
  it.each([
    ["JavaScript", "JavaScript"],
    ["javascript", "JavaScript"],
    [" JAVA script! ", "JavaScript"],
    ["Objective C", "Objective-C"],
    ["objective-c", "Objective-C"],
  ])("matches canonical names regardless of case and punctuation: %j", (input, expected) => {
    const m = matchAnswer(input, LANGUAGES);
    expect(m?.answer.canonical).toBe(expected);
    expect(m?.method).toBe("exact");
    expect(m?.score).toBe(1);
  });

  it.each([
    ["JS", "JavaScript"],
    ["js", "JavaScript"],
    ["J.S.", "JavaScript"],
    ["ECMAScript", "JavaScript"],
    ["TS", "TypeScript"],
    ["cpp", "C++"],
    ["golang", "Go"],
    ["py", "Python"],
    ["ObjC", "Objective-C"],
  ])("matches aliases: %j → %s", (input, expected) => {
    const m = matchAnswer(input, LANGUAGES);
    expect(m?.answer.canonical).toBe(expected);
    expect(m?.method).toBe("exact");
  });

  it("tells C, C++, C# and F# apart", () => {
    expect(canonicalOf("C")).toBe("C");
    expect(canonicalOf("c++")).toBe("C++");
    expect(canonicalOf("C#")).toBe("C#");
    expect(canonicalOf("c sharp")).toBe("C#");
    expect(canonicalOf("F#")).toBe("F#");
  });

  it("prefers an exact match over a closer-looking fuzzy one", () => {
    expect(canonicalOf("Java")).toBe("Java"); // not JavaScript
    expect(canonicalOf("Go")).toBe("Go"); // short, but exact
  });

  it("matches accented names with or without accents", () => {
    expect(canonicalOf("Gödel")).toBe("Gödel");
    expect(canonicalOf("godel")).toBe("Gödel");
  });

  it("is deterministic when bad data gives two answers the same name", () => {
    const dupes = [
      { ...a("Alpha", ["shared"]), id: 20 },
      { ...a("Shared"), id: 30 },
      { ...a("Beta", ["shared"]), id: 10 },
    ];
    // A canonical-name hit beats alias hits.
    expect(matchAnswer("shared", dupes)?.answer.id).toBe(30);
    // Among alias hits only, the lowest id wins.
    expect(matchAnswer("shared", dupes.filter((d) => d.id !== 30))?.answer.id).toBe(10);
  });
});

describe("matchAnswer: fuzzy", () => {
  it.each([
    ["Javascirpt", "JavaScript"], // swapped letters
    ["javscript", "JavaScript"], // missing letter
    ["Javascrip", "JavaScript"], // cut short
    ["Typescrpit", "TypeScript"],
    ["Pyhton", "Python"],
    ["Pythonn", "Python"],
    ["Kotln", "Kotlin"],
    ["Haskel", "Haskell"],
    ["Rsut", "Rust"], // shortest length allowed to fuzzy-match
    ["Objectve-C", "Objective-C"],
  ])("accepts the near-miss %j as %s", (input, expected) => {
    const m = matchAnswer(input, LANGUAGES);
    expect(m?.answer.canonical).toBe(expected);
    expect(m?.method).toBe("fuzzy");
    expect(m!.score).toBeGreaterThan(0);
    expect(m!.score).toBeLessThan(1);
  });

  it("catches transpositions that trigram similarity alone would miss", () => {
    const algorithms = [a("Dijkstra"), a("Bellman-Ford"), a("A*", ["A star"])];
    expect(canonicalOf("Dijsktra", algorithms)).toBe("Dijkstra");
    expect(canonicalOf("Djikstra", algorithms)).toBe("Dijkstra");
  });

  it.each([
    "Banana",
    "Javelin",
    "Pascal",
    "Assembly",
    "Rubyist on Rails",
    "Lisp",
  ])("rejects the wrong answer %j", (input) => {
    expect(matchAnswer(input, LANGUAGES)).toBeNull();
  });

  it("rejects \"C+\" rather than guessing C++ (spelled out it is 5 vs 9 letters)", () => {
    // Deliberate trade-off of the length guard: a rejected guess costs a
    // retype; a wrong accept would corrupt counts.
    expect(matchAnswer("C+", LANGUAGES)).toBeNull();
  });

  it("never fuzzy-matches inputs shorter than 4 characters", () => {
    expect(matchAnswer("Gp", LANGUAGES)).toBeNull(); // not "Go"
    expect(matchAnswer("Rus", LANGUAGES)).toBeNull(); // not "Rust"
    expect(matchAnswer("Jav", LANGUAGES)).toBeNull(); // not "Java"
  });

  it("never fuzzy-matches names shorter than 4 characters", () => {
    expect(matchAnswer("Goo!", [a("Go")])).toBeNull();
  });

  it("rejects when two different answers are about equally close", () => {
    const versions = [a("Python 2"), a("Python 3")];
    expect(matchAnswer("Python", versions)).toBeNull();
    // ...but an exact version still matches.
    expect(canonicalOf("python3", versions)).toBe("Python 3");
  });

  it("uses aliases as fuzzy targets too", () => {
    expect(canonicalOf("golnag")).toBe("Go");
  });

  it("respects a custom threshold", () => {
    // Only trigram similarity accepts this one (too many edits for typo rules).
    expect(canonicalOf("JavaScriptLang")).toBe("JavaScript");
    expect(matchAnswer("JavaScriptLang", LANGUAGES, { threshold: 0.7 })).toBeNull();
  });

  it("respects a custom minimum length", () => {
    expect(matchAnswer("Rsut", LANGUAGES, { minFuzzyLength: 5 })).toBeNull();
  });
});

describe("matchAnswer: edge cases", () => {
  it.each(["", "   ", "!!!", "🙂", "\n"])("returns null for empty input %j", (input) => {
    expect(matchAnswer(input, LANGUAGES)).toBeNull();
  });

  it("returns null for an empty answer list", () => {
    expect(matchAnswer("JavaScript", [])).toBeNull();
  });

  it("ignores aliases that normalize to nothing", () => {
    expect(matchAnswer("!!!", [a("Real", ["!!!"])])).toBeNull();
    expect(canonicalOf("real", [a("Real", ["!!!"])])).toBe("Real");
  });

  it.each(["JavaScriptJavaScript", "PythonPythonPython", "Rust programming language"])(
    "rejects padded or repeated input %j (trigrams ignore length)",
    (input) => {
      expect(matchAnswer(input, LANGUAGES)).toBeNull();
    },
  );

  it("still accepts a modestly longer input", () => {
    expect(canonicalOf("JavaScriptLang")).toBe("JavaScript"); // 14 vs 10 chars
  });

  it("handles very long input quickly and rejects it", () => {
    const long = "javascript".repeat(100);
    const start = performance.now();
    expect(matchAnswer(long, LANGUAGES)).toBeNull();
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("typoAllowance", () => {
  it.each([
    [4, 1],
    [7, 1],
    [8, 2],
    [20, 2],
  ])("allows %d characters → %d typo(s)", (length, expected) => {
    expect(typoAllowance(length)).toBe(expected);
  });
});
