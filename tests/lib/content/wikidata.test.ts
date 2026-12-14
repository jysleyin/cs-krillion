import { describe, expect, it } from "vitest";
import { parseContent } from "@/lib/content/parse";
import {
  buildDraft,
  contentFile,
  entityId,
  readItemRows,
  readNameRows,
  tiersBySitelinks,
  type WikidataItem,
} from "@/lib/content/wikidata";

const item = (id: string, label: string, sitelinks: number, aliases: string[] = []): WikidataItem => ({
  id,
  label,
  aliases,
  sitelinks,
});

const uri = (id: string) => ({ value: `http://www.wikidata.org/entity/${id}` });

describe("tiersBySitelinks", () => {
  it("makes the top 3 Student, then splits the rest by percentile", () => {
    const counts = Array.from({ length: 100 }, (_, i) => 1000 - i);
    const tiers = tiersBySitelinks(counts);
    expect(tiers.slice(0, 3)).toEqual(["student", "student", "student"]);
    expect(tiers[3]).toBe("intern");
    expect(tiers[9]).toBe("intern");
    expect(tiers[10]).toBe("junior");
    expect(tiers[29]).toBe("junior");
    expect(tiers[30]).toBe("senior");
    expect(tiers[59]).toBe("senior");
    expect(tiers[60]).toBe("edge_case");
    expect(tiers[99]).toBe("edge_case");
  });

  it("puts equal counts in the same tier (the higher one)", () => {
    const counts = [100, 90, 80, 80, ...Array.from({ length: 16 }, (_, i) => 50 - i)];
    expect(tiersBySitelinks(counts).slice(0, 4)).toEqual(["student", "student", "student", "student"]);
  });

  it("handles short lists", () => {
    expect(tiersBySitelinks([])).toEqual([]);
    expect(tiersBySitelinks([5, 4])).toEqual(["student", "student"]);
  });
});

describe("SPARQL rows", () => {
  it("reads item IDs and sitelinks, skipping non-items", () => {
    const rows = readItemRows({
      results: {
        bindings: [
          { item: uri("Q7251"), sitelinks: { value: "193" } },
          { item: { value: "http://www.wikidata.org/entity/P31" }, sitelinks: { value: "5" } },
        ],
      },
    });
    expect([...rows]).toEqual([["Q7251", 193]]);
  });

  it("requires ?item and ?sitelinks", () => {
    expect(() => readItemRows({ results: { bindings: [{ person: uri("Q1") }] } })).toThrow(/\?item and \?sitelinks/);
  });

  it("prefers the English label, falls back to mul, and gathers aliases", () => {
    const names = readNameRows({
      results: {
        bindings: [
          { item: uri("Q1"), en: { value: "Alan Turing" }, mul: { value: "Alan Turing" }, alias: { value: "Turing" } },
          { item: uri("Q1"), en: { value: "Alan Turing" }, alias: { value: "A. M. Turing" } },
          { item: uri("Q2"), mul: { value: "Richard Stallman" } },
          { item: uri("Q3") },
        ],
      },
    });
    expect(names.get("Q1")).toEqual({ label: "Alan Turing", aliases: ["Turing", "A. M. Turing"] });
    expect(names.get("Q2")).toEqual({ label: "Richard Stallman", aliases: [] });
    expect(names.get("Q3")).toEqual({ label: null, aliases: [] });
  });

  it("extracts entity IDs", () => {
    expect(entityId("http://www.wikidata.org/entity/Q42")).toBe("Q42");
    expect(entityId("http://www.wikidata.org/entity/L1")).toBeNull();
  });
});

describe("buildDraft", () => {
  it("drops items under the minimum and sorts by sitelinks", () => {
    const d = buildDraft([item("Q1", "Ada Lovelace", 50), item("Q2", "Alan Turing", 90), item("Q3", "Nobody Known", 5)], 10);
    expect(d.answers.map((a) => a.canonical)).toEqual(["Alan Turing", "Ada Lovelace"]);
  });

  it("drops weak aliases: short, common words, lone first names, non-Latin, same as the name", () => {
    const d = buildDraft(
      [
        item("Q1", "Bill Gates", 100, ["BG", "Gates", "Bill", "William Gates", "bill gates", "Father", "Билл Гейтс"]),
        item("Q2", "Grace Hopper", 90, ["Hopper", "Amazing Grace"]),
      ],
      0,
    );
    expect(d.answers[0].aliases).toEqual(["Gates", "William Gates"]);
    expect(d.answers[1].aliases).toEqual(["Hopper", "Amazing Grace"]);
    const reasons = Object.fromEntries(d.droppedAliases.map((x) => [x.name, x.reason]));
    expect(reasons).toEqual({
      BG: "shorter than 4 characters",
      Bill: "first name only",
      Father: "common word",
      "Билл Гейтс": "not in Latin letters",
    });
  });

  it("drops aliases two items share or that name another item", () => {
    const d = buildDraft(
      [
        item("Q1", "John McCarthy", 100, ["McCarthy", "Lisp Father Figure"]),
        item("Q2", "Eugene McCarthy", 90, ["McCarthy", "John McCarthy"]),
      ],
      0,
    );
    expect(d.answers[0].aliases).toEqual(["Lisp Father Figure"]);
    expect(d.answers[1].aliases).toEqual([]);
  });

  it("keeps the better-known item when two share a name, and skips unnamed ones", () => {
    const d = buildDraft([item("Q1", "John Smith", 40), item("Q2", "John Smith", 60), item("Q3", "Q3", 99)], 0);
    expect(d.answers.map((a) => a.id)).toEqual(["Q2"]);
    expect(d.dropped.map((x) => x.reason)).toEqual(["no English name", "same name as Q2"]);
  });

  it("produces a content file the validator accepts", () => {
    const d = buildDraft(
      [item("Q1", "Alan Turing", 190, ["Turing"]), item("Q2", "C. A. R. Hoare", 60, ["Tony Hoare"]), item("Q3", "Barbara Liskov", 50)],
      0,
    );
    const file = contentFile({ date: "2099-01-01", position: 1, text: "Name a famous computer scientist", category: "People" }, d.answers);
    const r = parseContent(file);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(file.prompts[0].answers[2]).toEqual({ canonical: "Barbara Liskov", seed_tier: "student" });
  });
});
