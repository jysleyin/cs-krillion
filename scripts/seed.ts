// Import prompt content into Supabase.
//
//   npm run seed -- --dry-run                 preview all content/*.json
//   npm run seed                              import all content/*.json
//   npm run seed -- content/2027-w01.json     import specific files
//   npm run seed -- --skip-drafts             days without all 7 prompts are skipped
//                                             quietly instead of counting as errors
//                                             (used by .github/workflows/seed.yml)
//
// Files starting with "_" (like _template.json) and schema.json are skipped
// unless named explicitly. Safe to run repeatedly: see src/lib/content/import.ts.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { assessPrompt, checkDays, type DifficultyReport } from "@/lib/content/difficulty";
import { DryRunSeedStore, importContent, type ImportReport } from "@/lib/content/import";
import { incompleteDays, parseContent } from "@/lib/content/parse";
import { supabaseSeedStore } from "@/lib/content/supabase-seed-store";
import { gameDate } from "@/lib/game/dates";

const CONTENT_DIR = path.resolve(__dirname, "../content");

function contentFiles(args: string[]): string[] {
  if (args.length > 0) return args.map((f) => path.resolve(f));
  return readdirSync(CONTENT_DIR)
    .filter((f) => f.endsWith(".json") && !f.startsWith("_") && f !== "schema.json")
    .sort()
    .map((f) => path.join(CONTENT_DIR, f));
}

function printReport(file: string, report: ImportReport, difficulty: Map<number, DifficultyReport>) {
  for (const e of report.entries) {
    const mark = e.status === "error" ? "✗" : e.status === "imported" ? "+" : "=";
    console.log(`  ${mark} [${e.index}] ${e.label}`);
    const d = difficulty.get(e.index);
    if (d) console.log(`      difficulty: ${d.tag} (${d.wellKnown} well-known)`);
    for (const f of d?.flags ?? []) console.log(`      check: ${f}`);
    if (e.error) console.log(`      error: ${e.error}`);
    for (const c of e.changes) console.log(`      ${c}`);
    for (const w of e.warnings) console.log(`      warning: ${w}`);
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes("--dry-run");
  const skipDrafts = argv.includes("--skip-drafts");
  const files = contentFiles(argv.filter((a) => !a.startsWith("--")));
  if (files.length === 0) {
    console.log("No content files found in content/.");
    return;
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error(
      "Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (in .env.local, or as repository secrets in GitHub Actions).",
    );
    process.exit(1);
  }
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const real = supabaseSeedStore(db);
  const store = dryRun ? new DryRunSeedStore(real) : real;
  const today = gameDate();

  console.log(`${dryRun ? "DRY RUN — nothing will be written. " : ""}Today (New York): ${today}\n`);

  let errors = 0;
  let changes = 0;
  let drafts = 0;
  for (const file of files) {
    console.log(path.relative(process.cwd(), file));
    let json: unknown;
    try {
      json = JSON.parse(readFileSync(file, "utf8"));
    } catch (err) {
      console.log(`  ✗ not valid JSON: ${(err as Error).message}\n`);
      errors++;
      continue;
    }

    const parsed = parseContent(json);
    for (const w of parsed.warnings) console.log(`  warning: ${w}`);
    if (parsed.errors.length > 0) {
      // Fix the file first: nothing from it is imported.
      for (const e of parsed.errors) console.log(`  ✗ ${e}`);
      console.log("  Skipped this file. Fix the errors above and run again.\n");
      errors += parsed.errors.length;
      continue;
    }

    const incomplete = incompleteDays(parsed.prompts);
    if (incomplete.length > 0) {
      for (const e of incomplete) console.log(`  ${skipDrafts ? "-" : "✗"} ${e}`);
      console.log("  Skipped this file. Finish the day and run again.\n");
      if (skipDrafts) drafts += incomplete.length;
      else errors += incomplete.length;
      continue;
    }

    // Scheduler rule: a full day must have the 3 easy / 3 medium / 1 hard mix.
    const badDays = new Set<string>();
    for (const day of checkDays(parsed.prompts)) {
      for (const w of day.warnings) console.log(`  warning: ${day.date}: ${w}`);
      if (day.errors.length === 0) continue;
      badDays.add(day.date);
      for (const e of day.errors) console.log(`  ✗ ${day.date}: ${e}`);
      console.log(`  Skipped ${day.date}: fix its difficulty mix and run again.`);
      errors += day.errors.length;
    }

    const toImport = parsed.prompts.filter((p) => !badDays.has(p.date));
    const report = await importContent(toImport, store, { today });
    const difficulty = new Map(
      // Returning prompts carry no answers here; their difficulty comes from the question.
      toImport.filter((p) => p.answers.length > 0).map((p) => [p.index, assessPrompt(p)]),
    );
    printReport(file, report, difficulty);
    errors += report.errorCount;
    changes += report.changeCount;
    console.log();
  }

  const verb = dryRun ? "would make" : "made";
  const draftNote = drafts > 0 ? `, ${drafts} draft day${drafts === 1 ? "" : "s"} skipped` : "";
  console.log(`Done: ${verb} ${changes} change${changes === 1 ? "" : "s"}, ${errors} error${errors === 1 ? "" : "s"}${draftNote}.`);
  if (errors > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
