import { describe, expect, it } from "vitest";
import { getFinal, type FinalRow } from "@/lib/finalize/final";

const NOW = new Date("2027-01-05T15:00:00Z"); // Jan 5 in New York
const source = (rows: FinalRow[]) => ({ rowsOn: async () => rows });

describe("getFinal", () => {
  it("returns final tiers and points grouped by prompt, sorted", async () => {
    const r = await getFinal(
      source([
        { promptId: 2, answerId: 7, finalTier: "student" },
        { promptId: 1, answerId: 9, finalTier: "edge_case" },
        { promptId: 1, answerId: 3, finalTier: "too_clever" },
      ]),
      "2027-01-04",
      NOW,
    );
    expect(r).toEqual({
      status: 200,
      body: {
        date: "2027-01-04",
        finalized: true,
        prompts: [
          {
            promptId: 1,
            answers: [
              { answerId: 3, tier: "too_clever", points: 15 },
              { answerId: 9, tier: "edge_case", points: 100 },
            ],
          },
          { promptId: 2, answers: [{ answerId: 7, tier: "student", points: 10 }] },
        ],
      },
    });
  });

  it("is not finalized while any answer lacks a final tier, and shows nothing", async () => {
    const r = await getFinal(
      source([
        { promptId: 1, answerId: 9, finalTier: "edge_case" },
        { promptId: 1, answerId: 3, finalTier: null },
      ]),
      "2027-01-04",
      NOW,
    );
    expect(r).toEqual({ status: 200, body: { date: "2027-01-04", finalized: false, prompts: [] } });
  });

  it("is not finalized for a day nobody played", async () => {
    const r = await getFinal(source([]), "2027-01-04", NOW);
    expect(r.status === 200 && r.body.finalized).toBe(false);
  });

  it("never includes answer names", async () => {
    const r = await getFinal(source([{ promptId: 1, answerId: 9, finalTier: "senior" }]), "2027-01-04", NOW);
    expect(JSON.stringify(r.body)).not.toMatch(/canonical|alias|text/);
  });

  it.each([null, "", "2027-1-4", "2027-02-30", "yesterday"])("rejects date %j", async (date) => {
    expect((await getFinal(source([]), date, NOW)).status).toBe(400);
  });

  it.each(["2027-01-05", "2027-01-06"])("rejects today and later (%s)", async (date) => {
    const r = await getFinal(source([]), date, NOW);
    expect(r).toMatchObject({ status: 400, body: { error: expect.stringContaining("after the day ends") } });
  });
});
