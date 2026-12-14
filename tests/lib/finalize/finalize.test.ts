import { describe, expect, it } from "vitest";
import {
  computeFinalTiers,
  isAuthorized,
  runFinalize,
  type DayPrompt,
  type FinalizeStore,
  type FinalTier,
  type HistoryRow,
} from "@/lib/finalize/finalize";
import type { SeedTier } from "@/lib/game/tiers";

const seeds = (entries: [number, SeedTier][]) => new Map(entries);

describe("computeFinalTiers", () => {
  const day = [{ id: 10, questionId: 1 }];

  it("keeps a lone rare answer at its seed tier (own play left out)", () => {
    const history: HistoryRow[] = [{ promptId: 10, answerId: 100, questionId: 1, count: 1 }];
    expect(computeFinalTiers(day, history, seeds([[100, "edge_case"]]))).toEqual([
      { promptId: 10, answerId: 100, tier: "edge_case" },
    ]);
  });

  it("gives everyone who gave an answer the same tier, from what others said", () => {
    // 2 of 10 players said the edge-case answer: c = 1, n = 9 → (1 + 0.1) / 209 = 0.53% → Senior.
    const history: HistoryRow[] = [
      { promptId: 10, answerId: 100, questionId: 1, count: 2 },
      { promptId: 10, answerId: 101, questionId: 1, count: 8 },
    ];
    const out = computeFinalTiers(day, history, seeds([[100, "edge_case"], [101, "student"]]));
    expect(out).toEqual([
      { promptId: 10, answerId: 100, tier: "senior" },
      { promptId: 10, answerId: 101, tier: "student" },
    ]);
  });

  it("counts earlier days of the same question (returning prompts)", () => {
    // Day 1 (prompt 9): 300 people said answer 100. Today (prompt 10): 1 more.
    const history: HistoryRow[] = [
      { promptId: 9, answerId: 100, questionId: 1, count: 300 },
      { promptId: 9, answerId: 101, questionId: 1, count: 700 },
      { promptId: 10, answerId: 100, questionId: 1, count: 1 },
    ];
    // c = 301 − 1 = 300, n = 1001 − 1 = 1000 → (300 + 0.1) / 1200 = 25% → Student.
    expect(computeFinalTiers(day, history, seeds([[100, "edge_case"], [101, "student"]]))).toEqual([
      { promptId: 10, answerId: 100, tier: "student" },
    ]);
  });

  it("only scores answers given on the day's own prompts", () => {
    const history: HistoryRow[] = [
      { promptId: 9, answerId: 101, questionId: 1, count: 5 }, // earlier day only
      { promptId: 10, answerId: 100, questionId: 1, count: 1 },
    ];
    expect(computeFinalTiers(day, history, seeds([[100, "intern"], [101, "intern"]])).map((r) => r.answerId)).toEqual([
      100,
    ]);
  });

  it("marks Too Clever: a Junior answer most players give", () => {
    const history: HistoryRow[] = [
      { promptId: 10, answerId: 100, questionId: 1, count: 31 },
      { promptId: 10, answerId: 101, questionId: 1, count: 30 },
    ];
    // c = 30, n = 60 ≥ 50, real share 50% ≥ 5%.
    expect(computeFinalTiers(day, history, seeds([[100, "junior"], [101, "student"]]))[0].tier).toBe("too_clever");
  });

  it("skips answers that no longer exist", () => {
    const history: HistoryRow[] = [{ promptId: 10, answerId: 100, questionId: 1, count: 1 }];
    expect(computeFinalTiers(day, history, seeds([]))).toEqual([]);
  });

  it("scores several prompts with different questions independently", () => {
    const prompts: DayPrompt[] = [
      { id: 10, questionId: 1 },
      { id: 11, questionId: 2 },
    ];
    const history: HistoryRow[] = [
      { promptId: 10, answerId: 100, questionId: 1, count: 1 },
      { promptId: 11, answerId: 200, questionId: 2, count: 1 },
    ];
    expect(computeFinalTiers(prompts, history, seeds([[100, "junior"], [200, "senior"]]))).toEqual([
      { promptId: 10, answerId: 100, tier: "junior" },
      { promptId: 11, answerId: 200, tier: "senior" },
    ]);
  });
});

class FakeStore implements FinalizeStore {
  prompts: (DayPrompt & { date: string })[] = [];
  rows: (HistoryRow & { finalTier?: string })[] = [];
  seeds = new Map<number, SeedTier>();
  purged = 0;
  writes: FinalTier[][] = [];

  private dateOf(promptId: number) {
    return this.prompts.find((p) => p.id === promptId)!.date;
  }
  async pendingDates(today: string) {
    return [...new Set(this.rows.filter((r) => !r.finalTier).map((r) => this.dateOf(r.promptId)))]
      .filter((d) => d < today)
      .sort();
  }
  async promptsOn(date: string) {
    return this.prompts.filter((p) => p.date === date).map(({ id, questionId }) => ({ id, questionId }));
  }
  async history(questionIds: number[], upTo: string) {
    return this.rows
      .filter((r) => questionIds.includes(r.questionId) && this.dateOf(r.promptId) <= upTo)
      .map(({ promptId, answerId, questionId, count }) => ({ promptId, answerId, questionId, count }));
  }
  async seedTiers(ids: number[]) {
    return new Map([...this.seeds].filter(([id]) => ids.includes(id)));
  }
  async setFinalTiers(rows: FinalTier[]) {
    this.writes.push(rows);
    for (const w of rows) {
      const r = this.rows.find((x) => x.promptId === w.promptId && x.answerId === w.answerId)!;
      r.finalTier = w.tier;
    }
  }
  async purge() {
    this.purged++;
  }
}

describe("runFinalize", () => {
  const NOW = new Date("2027-01-06T15:00:00Z"); // Jan 6 in New York

  function store() {
    const s = new FakeStore();
    s.prompts = [
      { id: 1, questionId: 1, date: "2027-01-04" },
      { id: 2, questionId: 2, date: "2027-01-05" },
      { id: 3, questionId: 3, date: "2027-01-06" }, // today: never finalized
      { id: 4, questionId: 1, date: "2027-01-20" }, // future return of question 1
    ];
    s.rows = [
      { promptId: 1, answerId: 10, questionId: 1, count: 1 },
      { promptId: 2, answerId: 20, questionId: 2, count: 1 },
      { promptId: 3, answerId: 30, questionId: 3, count: 1 },
    ];
    s.seeds = new Map([
      [10, "edge_case"],
      [20, "junior"],
      [30, "student"],
    ]);
    return s;
  }

  it("finalizes every past day still pending (catches up on missed runs), then purges", async () => {
    const s = store();
    const report = await runFinalize(s, { now: NOW });
    expect(report).toEqual({
      today: "2027-01-06",
      days: [
        { date: "2027-01-04", prompts: 1, answers: 1 },
        { date: "2027-01-05", prompts: 1, answers: 1 },
      ],
    });
    expect(s.rows.map((r) => r.finalTier)).toEqual(["edge_case", "junior", undefined]);
    expect(s.purged).toBe(1);
  });

  it("does nothing on a second run (idempotent) but still purges", async () => {
    const s = store();
    await runFinalize(s, { now: NOW });
    const report = await runFinalize(s, { now: NOW });
    expect(report.days).toEqual([]);
    expect(s.writes).toHaveLength(2);
    expect(s.purged).toBe(2);
  });

  it("re-finalizes one chosen past day", async () => {
    const s = store();
    await runFinalize(s, { now: NOW });
    const report = await runFinalize(s, { now: NOW, date: "2027-01-04" });
    expect(report.days).toEqual([{ date: "2027-01-04", prompts: 1, answers: 1 }]);
  });

  it("refuses today or a future day", async () => {
    await expect(runFinalize(store(), { now: NOW, date: "2027-01-06" })).rejects.toThrow(RangeError);
    await expect(runFinalize(store(), { now: NOW, date: "2027-02-01" })).rejects.toThrow(RangeError);
  });

  it("reports a day with no plays without writing", async () => {
    const s = store();
    s.prompts.push({ id: 5, questionId: 5, date: "2027-01-03" });
    const report = await runFinalize(s, { now: NOW, date: "2027-01-03" });
    expect(report.days).toEqual([{ date: "2027-01-03", prompts: 1, answers: 0 }]);
    expect(s.writes).toEqual([]);
  });

  it("finalizes just after midnight New York time", async () => {
    const s = store();
    const report = await runFinalize(s, { now: new Date("2027-01-07T05:00:30Z") }); // 00:00:30 EST
    expect(report.days.map((d) => d.date)).toEqual(["2027-01-04", "2027-01-05", "2027-01-06"]);
  });
});

describe("isAuthorized", () => {
  it.each([
    ["Bearer s3cret-value", "s3cret-value", true],
    ["Bearer wrong-value!", "s3cret-value", false],
    ["s3cret-value", "s3cret-value", false],
    ["bearer s3cret-value", "s3cret-value", false],
    [null, "s3cret-value", false],
    ["Bearer ", "", false], // missing secret never authorizes
    ["Bearer undefined", undefined, false],
  ])("%j with secret %j → %s", (header, secret, expected) => {
    expect(isAuthorized(header, secret)).toBe(expected);
  });
});
