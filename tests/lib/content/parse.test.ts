import { describe, expect, it } from "vitest";
import { cleanText, incompleteDays, isValidDate, parseContent } from "@/lib/content/parse";

const answer = (canonical: string, extra: Record<string, unknown> = {}) => ({
  canonical,
  seed_tier: "intern",
  ...extra,
});

const prompt = (extra: Record<string, unknown> = {}) => ({
  date: "2027-01-05",
  position: 1,
  text: "Name a programming language",
  category: "Programming languages",
  answers: [answer("JavaScript", { aliases: ["JS"] }), answer("Java")],
  ...extra,
});

const parse = (...prompts: unknown[]) => parseContent({ prompts });

describe("parseContent: valid input", () => {
  it("parses a prompt into clean entries", () => {
    const r = parse(prompt());
    expect(r.errors).toEqual([]);
    expect(r.prompts).toEqual([
      {
        index: 0,
        date: "2027-01-05",
        position: 1,
        text: "Name a programming language",
        category: "Programming languages",
        pool: null,
        answers: [
          { canonical: "JavaScript", aliases: ["JS"], seedTier: "intern" },
          { canonical: "Java", aliases: [], seedTier: "intern" },
        ],
      },
    ]);
  });

  it("allows $schema and a pool", () => {
    const r = parseContent({ $schema: "./schema.json", prompts: [prompt({ pool: "langs" })] });
    expect(r.errors).toEqual([]);
    expect(r.prompts[0].pool).toBe("langs");
  });

  it("allows answers to be left out (returning prompt)", () => {
    const r = parse(prompt({ answers: undefined }));
    expect(r.errors).toEqual([]);
    expect(r.prompts[0].answers).toEqual([]);
  });

  it("collapses whitespace in text, category and names", () => {
    const r = parse(
      prompt({ text: "  Name a\n programming   language ", category: " CS ", answers: [answer("  Visual   Basic ")] }),
    );
    expect(r.prompts[0].text).toBe("Name a programming language");
    expect(r.prompts[0].category).toBe("CS");
    expect(r.prompts[0].answers[0].canonical).toBe("Visual Basic");
  });

  it("accepts all seven positions on one day", () => {
    const r = parse(...[1, 2, 3, 4, 5, 6, 7].map((position) => prompt({ position, text: `Q${position}` })));
    expect(r.errors).toEqual([]);
    expect(r.prompts).toHaveLength(7);
  });
});

describe("parseContent: file shape errors", () => {
  it.each([
    [null, "JSON object"],
    [[], "JSON object"],
    [{}, '"prompts" must be a non-empty array'],
    [{ prompts: [] }, '"prompts" must be a non-empty array'],
    [{ prompts: {} }, '"prompts" must be a non-empty array'],
    [{ prompts: [prompt()], extra: 1 }, 'Unknown top-level key "extra"'],
  ])("rejects %j", (json, message) => {
    expect(parseContent(json).errors.join("\n")).toContain(message);
  });
});

describe("parseContent: prompt errors", () => {
  it.each([
    [{ date: "2027-1-5" }, "prompts[0].date"],
    [{ date: "2027-02-30" }, "prompts[0].date"], // not a real day
    [{ date: 20270105 }, "prompts[0].date"],
    [{ position: 0 }, "prompts[0].position"],
    [{ position: 8 }, "prompts[0].position"],
    [{ position: 1.5 }, "prompts[0].position"],
    [{ position: "1" }, "prompts[0].position"],
    [{ text: "   " }, "prompts[0].text"],
    [{ text: "x".repeat(301) }, "prompts[0].text: at most 300"],
    [{ category: "" }, "prompts[0].category"],
    [{ pool: "" }, "prompts[0].pool"],
    [{ answers: "JS" }, "prompts[0].answers: must be an array"],
    [{ prompt: "typo" }, 'prompts[0]: unknown key "prompt"'],
  ])("rejects %j", (patch, message) => {
    const r = parse(prompt(patch));
    expect(r.errors.join("\n")).toContain(message);
    expect(r.prompts).toEqual([]);
  });

  it("rejects two prompts in the same date and position", () => {
    const r = parse(prompt(), prompt({ text: "Another" }));
    expect(r.errors).toEqual(["prompts[1]: 2027-01-05 position 1 is already used by prompts[0]."]);
    expect(r.prompts).toHaveLength(1);
  });

  it("reports every bad prompt, not just the first", () => {
    const r = parse(prompt({ position: 9 }), prompt({ position: 2, date: "nope" }));
    expect(r.errors.some((e) => e.startsWith("prompts[0]"))).toBe(true);
    expect(r.errors.some((e) => e.startsWith("prompts[1]"))).toBe(true);
  });
});

describe("parseContent: Too Clever seeds", () => {
  it("accepts too_clever as a seed tier", () => {
    const r = parse(prompt({ answers: [answer("Brainfuck", { seed_tier: "too_clever" })] }));
    expect(r.errors).toEqual([]);
    expect(r.prompts[0].answers[0].seedTier).toBe("too_clever");
  });
});

describe("parseContent: answer errors", () => {
  const errorsFor = (answers: unknown[]) => parse(prompt({ answers })).errors.join("\n");

  it.each([
    [[answer("")], "answers[0].canonical: must be a non-empty string"],
    [[answer("!!!")], "has no letters or digits"],
    [[{ canonical: "X" }], "answers[0].seed_tier: must be one of student, too_clever, intern, junior, senior, edge_case"],
    [[answer("X", { seed_tier: "tooClever" })], "seed_tier: must be one of"],
    [[answer("X", { seed_tier: "Senior" })], "seed_tier: must be one of"],
    [[answer("X", { aliases: "x" })], "aliases: must be an array of strings"],
    [[answer("X", { aliases: [1] })], "aliases: must be an array of strings"],
    [[answer("X", { seedTier: "senior" })], 'unknown key "seedTier" (did you mean "seed_tier"?)'],
    [[answer("X", { alias: ["y"] })], 'unknown key "alias" (did you mean "aliases"?)'],
    [["JavaScript"], "answers[0]: must be an object"],
  ])("rejects %j", (answers, message) => {
    expect(errorsFor(answers)).toContain(message);
  });

  it("rejects duplicate answers that only differ in case or punctuation", () => {
    expect(errorsFor([answer("Objective-C"), answer("objective c")])).toContain(
      'answers[1].canonical: "objective c" matches answers[0] "Objective-C"',
    );
  });

  it("keeps C, C++ and C# as different answers", () => {
    expect(errorsFor([answer("C"), answer("C++"), answer("C#")])).toBe("");
  });

  it("rejects an alias that matches another answer", () => {
    expect(errorsFor([answer("Java"), answer("JavaScript", { aliases: ["java"] })])).toContain(
      'answers[1].aliases: "java" matches answers[0] "Java"',
    );
    expect(errorsFor([answer("JavaScript", { aliases: ["JS"] }), answer("Jscript", { aliases: ["js"] })])).toContain(
      'answers[1].aliases: "js" matches answers[0] alias "JS"',
    );
  });

  it("rejects a canonical name that matches an earlier alias", () => {
    expect(errorsFor([answer("JavaScript", { aliases: ["JS"] }), answer("JS")])).toContain(
      'answers[1].canonical: "JS" matches answers[0] alias "JS"',
    );
  });

  it("skips, with a warning, an alias equal to its own canonical name", () => {
    const r = parse(prompt({ answers: [answer("C#", { aliases: ["C sharp", "csharp"] })] }));
    expect(r.errors).toEqual([]);
    expect(r.prompts[0].answers[0].aliases).toEqual([]);
    expect(r.warnings.join("\n")).toContain('"C sharp" is the same as the canonical name');
  });

  it("drops duplicate aliases silently", () => {
    const r = parse(prompt({ answers: [answer("Go", { aliases: ["golang", "GoLang"] })] }));
    expect(r.prompts[0].answers[0].aliases).toEqual(["golang"]);
  });

  it("skips symbol-only aliases with a warning", () => {
    const r = parse(prompt({ answers: [answer("Go", { aliases: ["--"] })] }));
    expect(r.errors).toEqual([]);
    expect(r.warnings.join("\n")).toContain("no letters or digits");
  });
});

describe("helpers", () => {
  it.each([
    ["2027-01-05", true],
    ["2028-02-29", true], // leap year
    ["2027-02-29", false],
    ["2027-13-01", false],
    ["27-01-05", false],
    ["", false],
  ])("isValidDate(%j) = %s", (s, ok) => {
    expect(isValidDate(s)).toBe(ok);
  });

  it("cleanText trims and collapses whitespace", () => {
    expect(cleanText("  a \n\t b  ")).toBe("a b");
  });
});

describe("incompleteDays", () => {
  const day = (date: string, n: number) =>
    Array.from({ length: n }, (_, i) => ({ index: i, date, position: i + 1, text: `Q${i}`, category: "c", pool: null, answers: [] }));

  it("accepts a full day of 7", () => {
    expect(incompleteDays(day("2026-12-14", 7))).toEqual([]);
  });

  it("names each day that is short", () => {
    const msgs = incompleteDays([...day("2026-12-14", 7), ...day("2026-12-15", 3)]);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toContain("2026-12-15 has 3 of 7");
  });
});
