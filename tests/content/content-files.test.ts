// Every JSON file in content/ must pass the seed validator, so mistakes are
// caught by `npm test` before anything is imported.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseContent } from "@/lib/content/parse";

const DIR = path.resolve(__dirname, "../../content");
const files = readdirSync(DIR).filter((f) => f.endsWith(".json") && f !== "schema.json");

describe("content files", () => {
  it("includes the template and at least one real file", () => {
    expect(files).toContain("_template.json");
    expect(files.filter((f) => !f.startsWith("_")).length).toBeGreaterThan(0);
  });

  it.each(files)("%s is valid", (file) => {
    const json = JSON.parse(readFileSync(path.join(DIR, file), "utf8"));
    const r = parseContent(json);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  it.each(files.filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)))(
    "%s only schedules prompts on the date in its name",
    (file) => {
      const r = parseContent(JSON.parse(readFileSync(path.join(DIR, file), "utf8")));
      expect(new Set(r.prompts.map((p) => p.date))).toEqual(new Set([file.slice(0, 10)]));
    },
  );
});
