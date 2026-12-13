import { beforeEach, describe, expect, it } from "vitest";
import {
  COOLDOWN_DAYS,
  DryRunSeedStore,
  importContent,
  InMemorySeedStore,
} from "@/lib/content/import";
import { parseContent, type ContentPrompt } from "@/lib/content/parse";

const TODAY = "2027-01-01";

function content(prompts: Record<string, unknown>[]): ContentPrompt[] {
  const r = parseContent({ prompts });
  if (r.errors.length) throw new Error(r.errors.join("\n"));
  return r.prompts;
}

const langs = (extra: Record<string, unknown> = {}) => ({
  date: "2027-01-04",
  position: 1,
  text: "Name a programming language",
  category: "Programming languages",
  answers: [
    { canonical: "JavaScript", aliases: ["JS"], seed_tier: "student" },
    { canonical: "Haskell", seed_tier: "junior" },
  ],
  ...extra,
});

let store: InMemorySeedStore;
const run = (prompts: Record<string, unknown>[], s = store as InMemorySeedStore | DryRunSeedStore) =>
  importContent(content(prompts), s, { today: TODAY });
const snapshot = () => JSON.stringify([store.pools, store.questions, store.answers, store.prompts]);

beforeEach(() => {
  store = new InMemorySeedStore();
});

describe("importContent: first run", () => {
  it("creates the question, its answers and the prompt", async () => {
    const r = await run([langs()]);
    expect(r.errorCount).toBe(0);
    expect(r.entries[0].status).toBe("imported");
    expect(r.entries[0].changes).toEqual([
      "created question",
      "added 2 answers",
      "scheduled for 2027-01-04 position 1",
    ]);
    expect(store.questions).toHaveLength(1);
    expect(store.answers.map((a) => [a.canonical, a.aliases, a.seedTier])).toEqual([
      ["JavaScript", ["JS"], "student"],
      ["Haskell", [], "junior"],
    ]);
    expect(store.prompts).toEqual([
      { id: expect.any(Number), playDate: "2027-01-04", position: 1, questionId: store.questions[0].id },
    ]);
  });

  it("allows scheduling for today", async () => {
    expect((await run([langs({ date: TODAY })])).errorCount).toBe(0);
  });
});

describe("importContent: safe to run twice", () => {
  it("changes nothing the second time", async () => {
    const file = [langs(), langs({ position: 2, text: "Name a database", answers: [{ canonical: "Postgres", seed_tier: "student" }] })];
    await run(file);
    const after = snapshot();
    const second = await run(file);
    expect(second.changeCount).toBe(0);
    expect(second.errorCount).toBe(0);
    expect(second.entries.map((e) => e.status)).toEqual(["unchanged", "unchanged"]);
    expect(snapshot()).toBe(after);
  });

  it("is still a no-op when names differ only in case or spacing", async () => {
    await run([langs()]);
    const after = snapshot();
    const r = await run([
      langs({
        text: "  Name a   programming language ",
        answers: [
          { canonical: "javascript", aliases: ["js"], seed_tier: "student" },
          { canonical: "HASKELL", seed_tier: "junior" },
        ],
      }),
    ]);
    expect(r.changeCount).toBe(0);
    expect(snapshot()).toBe(after);
  });

  it("adds only what's new: an extra answer and an extra alias", async () => {
    await run([langs()]);
    const r = await run([
      langs({
        answers: [
          { canonical: "JavaScript", aliases: ["JS", "ECMAScript"], seed_tier: "student" },
          { canonical: "Haskell", seed_tier: "junior" },
          { canonical: "OCaml", seed_tier: "senior" },
        ],
      }),
    ]);
    expect(r.entries[0].changes).toEqual(['"JavaScript": added aliases "ECMAScript"', "added 1 answer"]);
    expect(store.answers).toHaveLength(3);
    expect(store.answers[0].aliases).toEqual(["JS", "ECMAScript"]);
    expect(store.prompts).toHaveLength(1);
  });

  it("never removes answers or aliases missing from the file", async () => {
    await run([langs()]);
    const r = await run([langs({ answers: [{ canonical: "JavaScript", seed_tier: "student" }] })]);
    expect(r.changeCount).toBe(0);
    expect(store.answers).toHaveLength(2);
    expect(store.answers[0].aliases).toEqual(["JS"]);
  });

  it("updates a changed seed tier and category", async () => {
    await run([langs()]);
    const r = await run([
      langs({
        category: "Languages",
        answers: [{ canonical: "Haskell", seed_tier: "senior" }],
      }),
    ]);
    expect(r.entries[0].changes).toEqual([
      'category "Programming languages" → "Languages"',
      '"Haskell": seed tier junior → senior',
    ]);
    expect(store.answers.find((a) => a.canonical === "Haskell")!.seedTier).toBe("senior");
  });
});

describe("importContent: scheduling rules", () => {
  it("refuses a slot taken by another question, writing nothing", async () => {
    await run([langs()]);
    const before = snapshot();
    const r = await run([
      { date: "2027-01-04", position: 1, text: "Name a database", category: "DB", answers: [{ canonical: "Postgres", seed_tier: "student" }] },
    ]);
    expect(r.entries[0].status).toBe("error");
    expect(r.entries[0].error).toContain("already taken by another question");
    expect(snapshot()).toBe(before); // the new question wasn't created either
  });

  it("refuses dates in the past for new prompts", async () => {
    const r = await run([langs({ date: "2026-12-31" })]);
    expect(r.entries[0].error).toContain("in the past");
    expect(store.questions).toHaveLength(0);
  });

  it("accepts an existing past prompt on rerun (no change)", async () => {
    await importContent(content([langs({ date: "2026-12-31" })]), store, { today: "2026-12-01" });
    const r = await run([langs({ date: "2026-12-31" })]);
    expect(r.errorCount).toBe(0);
    expect(r.changeCount).toBe(0);
  });

  it("refuses the same question twice on one day", async () => {
    await run([langs()]);
    const r = await run([langs({ position: 2 })]);
    expect(r.entries[0].error).toContain("already on 2027-01-04 at position 1");
  });

  it(`refuses a repeat within ${COOLDOWN_DAYS} days`, async () => {
    await run([langs()]);
    const r = await run([langs({ date: "2027-06-01" })]); // 148 days later
    expect(r.entries[0].error).toContain(`at least ${COOLDOWN_DAYS} days apart`);
    expect(store.prompts).toHaveLength(1);
  });

  it("checks the cooldown in both directions", async () => {
    await run([langs({ date: "2027-08-01" })]);
    const r = await run([langs({ date: "2027-03-01" })]);
    expect(r.entries[0].error).toContain("days apart");
  });

  it("reuses the question and its answers when it returns after the cooldown", async () => {
    await run([langs()]);
    const r = await run([langs({ date: "2027-07-06", answers: undefined })]); // 183 days later
    expect(r.errorCount).toBe(0);
    expect(r.entries[0].changes).toEqual(["scheduled for 2027-07-06 position 1"]);
    expect(store.questions).toHaveLength(1);
    expect(store.answers).toHaveLength(2);
    expect(store.prompts.map((p) => p.questionId)).toEqual([store.questions[0].id, store.questions[0].id]);
  });

  it("refuses a new question with no answers", async () => {
    const r = await run([langs({ answers: [] })]);
    expect(r.entries[0].error).toContain("needs at least one answer");
  });

  it("imports the good entries in a file even if one fails", async () => {
    const r = await run([langs({ date: "2026-01-01" }), langs({ position: 2 })]);
    expect(r.entries.map((e) => e.status)).toEqual(["error", "imported"]);
    expect(r.errorCount).toBe(1);
  });
});

describe("importContent: pools", () => {
  const google = (extra: Record<string, unknown> = {}) => ({
    date: "2027-01-04",
    position: 3,
    text: "Name a company acquired by Google",
    category: "Tech companies",
    pool: "google-acquisitions",
    answers: [{ canonical: "YouTube", aliases: ["yt"], seed_tier: "student" }],
    ...extra,
  });

  it("puts answers in the pool and shares them across questions", async () => {
    await run([
      google(),
      google({ position: 4, text: "Name a company Alphabet bought", answers: [{ canonical: "Fitbit", seed_tier: "intern" }] }),
    ]);
    expect(store.pools).toHaveLength(1);
    expect(store.questions.every((q) => q.poolId === store.pools[0].id)).toBe(true);
    expect(store.answers.map((a) => [a.canonical, a.poolId, a.questionId])).toEqual([
      ["YouTube", store.pools[0].id, null],
      ["Fitbit", store.pools[0].id, null],
    ]);
  });

  it("allows a new pooled question with no answers of its own", async () => {
    await run([google()]);
    const r = await run([google({ position: 5, text: "Name a Google purchase", answers: undefined })]);
    expect(r.errorCount).toBe(0);
  });

  it("is a no-op on rerun", async () => {
    await run([google()]);
    const after = snapshot();
    expect((await run([google()])).changeCount).toBe(0);
    expect(snapshot()).toBe(after);
  });

  it("refuses to move an existing question into a different pool", async () => {
    await run([langs()]);
    const r = await run([langs({ position: 2, date: "2027-08-01", pool: "langs" })]);
    expect(r.entries[0].error).toContain("can't be moved into pool");
  });
});

describe("importContent: conflicts with existing answers", () => {
  it("skips an alias already used by another answer, with a warning", async () => {
    await run([langs()]);
    const r = await run([langs({ answers: [{ canonical: "Haskell", aliases: ["js"], seed_tier: "junior" }] })]);
    expect(r.entries[0].warnings).toEqual(['alias "js" for "Haskell" is already used by another answer; skipped.']);
    expect(store.answers.find((a) => a.canonical === "Haskell")!.aliases).toEqual([]);
  });

  it("skips a new answer whose name is an existing alias", async () => {
    await run([langs()]);
    const r = await run([langs({ answers: [{ canonical: "JS", seed_tier: "senior" }] })]);
    expect(r.entries[0].warnings[0]).toContain('"JS" is already an alias of another answer');
    expect(store.answers).toHaveLength(2);
  });
});

describe("DryRunSeedStore", () => {
  it("reports the same changes as a real run without writing", async () => {
    const file = [langs(), langs({ position: 2, text: "Name a database", answers: [{ canonical: "Postgres", seed_tier: "student" }] })];
    const dry = await run(file, new DryRunSeedStore(store));
    expect(store.questions).toHaveLength(0);
    expect(store.prompts).toHaveLength(0);

    const real = await run(file);
    expect(dry.entries.map((e) => e.changes)).toEqual(real.entries.map((e) => e.changes));
  });

  it("reports nothing to do after a real run", async () => {
    await run([langs()]);
    const after = snapshot();
    const dry = await run([langs()], new DryRunSeedStore(store));
    expect(dry.changeCount).toBe(0);
    expect(snapshot()).toBe(after);
  });

  it("reports updates to existing rows without writing them", async () => {
    await run([langs()]);
    const after = snapshot();
    const dry = await run(
      [langs({ answers: [{ canonical: "JavaScript", aliases: ["ES6"], seed_tier: "intern" }] })],
      new DryRunSeedStore(store),
    );
    expect(dry.entries[0].changes).toEqual([
      '"JavaScript": added aliases "ES6"',
      '"JavaScript": seed tier student → intern',
    ]);
    expect(snapshot()).toBe(after);
  });
});
