import { describe, expect, it } from "vitest";
import { getToday, type PromptRow } from "@/lib/today/get-today";

const NOW = new Date("2027-01-04T15:00:00Z"); // Jan 4 in New York

const row = (id: number, position: number, play_date = "2027-01-04"): PromptRow => ({
  id,
  play_date,
  position,
  questions: { text: `Q${id}`, category: "CS" },
});

const source = (rows: PromptRow[]) => ({ listPrompts: async () => rows });

describe("getToday", () => {
  it("returns today's prompts in position order, without play_date", async () => {
    const r = await getToday(source([row(3, 2), row(1, 1)]), NOW);
    expect(r).toEqual({
      date: "2027-01-04",
      prompts: [
        { id: 1, position: 1, text: "Q1", category: "CS" },
        { id: 3, position: 2, text: "Q3", category: "CS" },
      ],
    });
  });

  it("drops rows from another day (clock skew around midnight)", async () => {
    const r = await getToday(source([row(1, 1, "2027-01-03"), row(2, 1)]), NOW);
    expect(r.prompts.map((p) => p.id)).toEqual([2]);
  });

  it("drops rows whose question isn't visible", async () => {
    const r = await getToday(source([{ ...row(1, 1), questions: null }]), NOW);
    expect(r.prompts).toEqual([]);
  });

  it("uses the New York date", async () => {
    const r = await getToday(source([]), new Date("2027-01-05T04:30:00Z"));
    expect(r.date).toBe("2027-01-04");
  });

  it("returns only id, position, text and category (no answers)", async () => {
    const r = await getToday(source([row(1, 1)]), NOW);
    expect(Object.keys(r.prompts[0]).sort()).toEqual(["category", "id", "position", "text"]);
  });
});
