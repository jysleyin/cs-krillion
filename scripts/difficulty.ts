// List the difficulty of every prompt in content/*.json, check each full day
// against the daily mix, and flag prompts whose computed difficulty seems
// wrong for their wording (content/CLAUDE.md → Difficulty).
//
//   npm run difficulty                        every content file, drafts included
//   npm run difficulty -- content/2027-01-04.json
//
// Exits 1 if a full day breaks the mix or a prompt is too hard; flags alone
// don't fail (they're for review). Used by the /weekly-content skill.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { assessPrompt, checkDays, mixLabel, PROMPTS_IN_DAY, type Difficulty } from "@/lib/content/difficulty";
import { parseContent, type ContentPrompt } from "@/lib/content/parse";

const CONTENT_DIR = path.resolve(__dirname, "../content");

function contentFiles(args: string[]): string[] {
  if (args.length > 0) return args.map((f) => path.resolve(f));
  return readdirSync(CONTENT_DIR)
    .filter((f) => f.endsWith(".json") && f !== "schema.json")
    .sort()
    .map((f) => path.join(CONTENT_DIR, f));
}

function main() {
  const files = contentFiles(process.argv.slice(2).filter((a) => !a.startsWith("--")));
  let problems = 0;
  let flagged = 0;

  for (const file of files) {
    const rel = path.relative(process.cwd(), file);
    const parsed = parseContent(JSON.parse(readFileSync(file, "utf8")));
    if (parsed.errors.length > 0) {
      console.log(`${rel}\n  ✗ invalid file (${parsed.errors.length} errors); run npm test\n`);
      problems++;
      continue;
    }
    const draft = path.basename(file).startsWith("_");
    console.log(`${rel}${draft ? "  (draft, never imported)" : ""}`);

    const byPos = (a: ContentPrompt, b: ContentPrompt) => a.date.localeCompare(b.date) || a.position - b.position;
    for (const p of [...parsed.prompts].sort(byPos)) {
      const where = `${p.date} #${p.position}`;
      if (p.answers.length === 0) {
        console.log(`  ${where}  ${"returning".padEnd(9)}          ${p.text}  [${p.category}]`);
        continue;
      }
      const d = assessPrompt(p);
      const count = `${d.wellKnown}/${p.answers.length}`.padStart(7);
      console.log(`  ${where}  ${d.tag.padEnd(9)} ${count}  ${p.text}  [${p.category}]`);
      for (const f of d.flags) console.log(`      ⚑ ${f}`);
      flagged += d.flags.length;
      if (d.tag === "too_hard") problems++;
    }

    if (!draft) {
      for (const day of checkDays(parsed.prompts)) {
        if (!day.checked) {
          console.log(`  ${day.date}: ${day.count} of ${PROMPTS_IN_DAY} prompts, mix not checked yet`);
          continue;
        }
        const counts: Record<Difficulty, number> = { easy: 0, medium: 0, hard: 0 };
        for (const p of parsed.prompts.filter((q) => q.date === day.date && q.answers.length > 0)) {
          const tag = assessPrompt(p).tag;
          if (tag !== "too_hard") counts[tag]++;
        }
        const ok = day.errors.length === 0;
        console.log(`  ${day.date}: ${mixLabel(counts)} ${ok ? "✓" : "✗"}`);
        for (const e of day.errors) console.log(`      ✗ ${e}`);
        for (const w of day.warnings) console.log(`      warning: ${w}`);
        problems += day.errors.length;
      }
    }
    console.log();
  }

  console.log(`Well-known = Student, Too Clever, Intern or Junior seed tier. easy 20+, medium 8–19, hard 3–7.`);
  console.log(`${problems} problem(s), ${flagged} wording flag(s).`);
  if (problems > 0) process.exitCode = 1;
}

main();
