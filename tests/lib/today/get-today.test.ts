import { describe, expect, it } from "vitest";
import { getToday, type PromptRow } from "@/lib/today/get-today";

const NOW = new Date("2027-01-04T15:00:00Z"); // Jan 4 in New York

const row = (id: number, position: number, play_date = "2027-01-04"): PromptRow => ({ id, play_date, position });

describe("getToday", () => {
  it("returns today's prompts in position order, without play_date", async () => {
    const r = await getToday({ listPrompts: async () => [row(3, 2), row(1, 1)] }, NOW);
    expect(r).toEqual({
      date: "2027-01-04",
      prompts: [
        { id: 1, position: 1 },
        { id: 3, position: 2 },
      ],
    });
  });

  it("asks for the New York date", async () => {
    const asked: string[] = [];
    const r = await getToday(
      { listPrompts: async (date) => (asked.push(date), []) },
      new Date("2027-01-05T04:30:00Z"),
    );
    expect(r.date).toBe("2027-01-04");
    expect(asked).toEqual(["2027-01-04"]);
  });

  it("drops rows from another day", async () => {
    const r = await getToday({ listPrompts: async () => [row(1, 1, "2027-01-03"), row(2, 1)] }, NOW);
    expect(r.prompts.map((p) => p.id)).toEqual([2]);
  });

  it("returns only id and position: no question text, no answers", async () => {
    const r = await getToday({ listPrompts: async () => [{ ...row(1, 1), text: "secret" } as PromptRow] }, NOW);
    expect(Object.keys(r.prompts[0]).sort()).toEqual(["id", "position"]);
  });
});
