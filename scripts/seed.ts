// Import prompt content into Supabase.
//
//   npm run seed -- --dry-run                 preview all content/*.json
//   npm run seed                              import all content/*.json
//   npm run seed -- content/2027-w01.json     import specific files
//
// Files starting with "_" (like _template.json) and schema.json are skipped
// unless named explicitly. Safe to run repeatedly: see src/lib/content/import.ts.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { DryRunSeedStore, importContent, type ImportReport } from "@/lib/content/import";
import { parseContent } from "@/lib/content/parse";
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

function printReport(file: string, report: ImportReport) {
  for (const e of report.entries) {
    const mark = e.status === "error" ? "✗" : e.status === "imported" ? "+" : "=";
    console.log(`  ${mark} [${e.index}] ${e.label}`);
    if (e.error) console.log(`      error: ${e.error}`);
    for (const c of e.changes) console.log(`      ${c}`);
    for (const w of e.warnings) console.log(`      warning: ${w}`);
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes("--dry-run");
  const files = contentFiles(argv.filter((a) => !a.startsWith("--")));
  if (files.length === 0) {
    console.log("No content files found in content/.");
    return;
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local.");
    process.exit(1);
  }
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const real = supabaseSeedStore(db);
  const store = dryRun ? new DryRunSeedStore(real) : real;
  const today = gameDate();

  console.log(`${dryRun ? "DRY RUN — nothing will be written. " : ""}Today (New York): ${today}\n`);

  let errors = 0;
  let changes = 0;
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

    const report = await importContent(parsed.prompts, store, { today });
    printReport(file, report);
    errors += report.errorCount;
    changes += report.changeCount;
    console.log();
  }

  const verb = dryRun ? "would make" : "made";
  console.log(`Done: ${verb} ${changes} change${changes === 1 ? "" : "s"}, ${errors} error${errors === 1 ? "" : "s"}.`);
  if (errors > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
