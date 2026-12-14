// Build a draft answer list from Wikidata (free Wikidata Query Service).
//
//   npm run import-wikidata -- scripts/queries/computer-scientists.rq \
//     --text "Name a famous computer scientist" --category People --dry-run
//
// The query file must select ?item and ?sitelinks; "{{MIN_SITELINKS}}" in it
// is replaced by --min-sitelinks so the server filters early. The script then
// fetches each item's English (or "mul") label and aliases, drops weak
// aliases, sets seed tiers from sitelink-count percentiles, checks the result
// with the content validator and writes a content file.
//
// Options:
//   --text "…"            prompt text (required)
//   --category "…"        prompt category (default "People")
//   --min-sitelinks N     leave out items in fewer Wikipedias (default 30)
//   --date YYYY-MM-DD     prompt date (default 2099-01-01, a placeholder)
//   --position N          prompt position 1–7 (default 1)
//   --out FILE            output (default content/_wikidata-<text>.json)
//   --dry-run             print the top 50 and tier counts; write nothing
//
// Difficulty (content/CLAUDE.md): the list is tagged easy/medium/hard from
// its well-known answers and rejected under 3. People and history prompts
// (category People or History) must be easy or medium and may not filter by
// letter or name length, in the text or the query.
//
// The output is a draft: names starting with "_" are never imported. Review
// it, then move the prompt into a day file (content/YYYY-MM-DD.json).

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseContent } from "@/lib/content/parse";
import {
  buildDraft,
  contentFile,
  nameQuery,
  readItemRows,
  readNameRows,
  type Draft,
  type SparqlResults,
  type WikidataItem,
} from "@/lib/content/wikidata";
import { assessPrompt, hasLetterOrLengthFilter, isPeopleOrHistory, type DifficultyReport } from "@/lib/content/difficulty";
import { SEED_TIERS } from "@/lib/game/tiers";

const ENDPOINT = "https://query.wikidata.org/sparql";
// Wikimedia asks scripts to identify themselves; a generic name is enough.
const USER_AGENT = "EdgeCaseContentImporter/0.1 (offline content script)";
const NAME_BATCH = 200;
const PLACEHOLDER_DATE = "2099-01-01";

interface Options {
  queryFile: string;
  text: string;
  category: string;
  minSitelinks: number;
  date: string;
  position: number;
  out: string | null;
  dryRun: boolean;
}

function usage(message: string): never {
  console.error(`${message}\n\nUsage: npm run import-wikidata -- <query.rq> --text "Name a …" [--category …] [--min-sitelinks N] [--date YYYY-MM-DD] [--position N] [--out FILE] [--dry-run]`);
  process.exit(1);
}

function parseArgs(argv: string[]): Options {
  const opts: Partial<Options> = { category: "People", minSitelinks: 30, date: PLACEHOLDER_DATE, position: 1, out: null, dryRun: false };
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => argv[++i] ?? usage(`${arg} needs a value.`);
    switch (arg) {
      case "--text": opts.text = value(); break;
      case "--category": opts.category = value(); break;
      case "--min-sitelinks": opts.minSitelinks = Number(value()); break;
      case "--date": opts.date = value(); break;
      case "--position": opts.position = Number(value()); break;
      case "--out": opts.out = value(); break;
      case "--dry-run": opts.dryRun = true; break;
      default:
        if (arg.startsWith("--")) usage(`Unknown option ${arg}.`);
        positional.push(arg);
    }
  }
  if (positional.length !== 1) usage("Give exactly one SPARQL query file.");
  if (!opts.text?.trim()) usage("--text is required.");
  if (!Number.isInteger(opts.minSitelinks) || opts.minSitelinks! < 0) usage("--min-sitelinks must be a whole number.");
  return { ...opts, queryFile: positional[0] } as Options;
}

async function sparql(query: string): Promise<SparqlResults> {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      Accept: "application/sparql-results+json",
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": USER_AGENT,
    },
    body: new URLSearchParams({ query }),
  });
  if (!res.ok) {
    const body = (await res.text()).slice(0, 500);
    throw new Error(`Wikidata Query Service answered ${res.status} ${res.statusText}\n${body}`);
  }
  return (await res.json()) as SparqlResults;
}

async function fetchItems(query: string): Promise<WikidataItem[]> {
  const counts = readItemRows(await sparql(query));
  const ids = [...counts.keys()];
  const items: WikidataItem[] = [];
  for (let i = 0; i < ids.length; i += NAME_BATCH) {
    const names = readNameRows(await sparql(nameQuery(ids.slice(i, i + NAME_BATCH))));
    for (const id of ids.slice(i, i + NAME_BATCH)) {
      const n = names.get(id);
      items.push({ id, label: n?.label ?? id, aliases: n?.aliases ?? [], sitelinks: counts.get(id)! });
    }
  }
  return items;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

// Name filters in a query: string tests or substrings on a variable.
const NAME_FILTER_IN_QUERY = /\b(?:STRSTARTS|STRENDS|STRLEN|SUBSTR|REGEX|CONTAINS)\s*\(/i;
const stripComments = (q: string) => q.replace(/#.*$/gm, "");

function rejectReasons(d: DifficultyReport, category: string): string[] {
  const reasons: string[] = [];
  if (d.tag === "too_hard") reasons.push(`only ${d.wellKnown} well-known answers (Student/Intern/Junior); a prompt needs at least 3. Lower --min-sitelinks or broaden the query.`);
  if (d.tag === "hard" && isPeopleOrHistory(category)) reasons.push(`hard (${d.wellKnown} well-known); ${category} prompts must be easy or medium. Broaden the query.`);
  return reasons;
}

function printDifficulty(d: DifficultyReport) {
  console.log(`Difficulty: ${d.tag} (${d.wellKnown} well-known answers)`);
  for (const f of d.flags) console.log(`  check: ${f}`);
}

function printDryRun(draft: Draft) {
  const top = draft.answers.slice(0, 50);
  console.log(`Top ${top.length} of ${draft.answers.length}:\n`);
  top.forEach((a, i) => {
    const aliases = a.aliases.length > 0 ? `  [${a.aliases.join(" | ")}]` : "";
    console.log(`${String(i + 1).padStart(3)}. ${String(a.sitelinks).padStart(4)}  ${a.seed_tier.padEnd(9)} ${a.canonical}${aliases}`);
  });
  console.log("\nTier counts:");
  for (const tier of SEED_TIERS) {
    const inTier = draft.answers.filter((a) => a.seed_tier === tier);
    const range = inTier.length > 0 ? `  (${inTier.at(-1)!.sitelinks}–${inTier[0].sitelinks} sitelinks)` : "";
    console.log(`  ${tier.padEnd(9)} ${String(inTier.length).padStart(4)}${range}`);
  }
}

function printDropped(draft: Draft) {
  if (draft.dropped.length > 0) {
    console.log(`\nLeft out ${draft.dropped.length} item(s):`);
    for (const d of draft.dropped) console.log(`  ${d.id} ${d.name}: ${d.reason}`);
  }
  if (draft.droppedAliases.length > 0) console.log(`\nDropped ${draft.droppedAliases.length} weak or ambiguous alias(es).`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!existsSync(opts.queryFile)) usage(`Query file not found: ${opts.queryFile}`);
  const query = readFileSync(opts.queryFile, "utf8").replaceAll("{{MIN_SITELINKS}}", String(opts.minSitelinks));

  // People and history lists stay broad: no letter or name-length filters,
  // in the prompt text or in the query (content/CLAUDE.md → Difficulty).
  if (isPeopleOrHistory(opts.category)) {
    if (hasLetterOrLengthFilter(opts.text)) {
      usage(`"${opts.text}" filters a ${opts.category} list by letter or name length; people and history prompts must stay broad.`);
    }
    if (NAME_FILTER_IN_QUERY.test(stripComments(query))) {
      usage(`The query filters names by letter or length (STRSTARTS, STRENDS, STRLEN, REGEX…); not allowed for ${opts.category} prompts.`);
    }
  }

  console.log(`Querying Wikidata (min ${opts.minSitelinks} sitelinks)…`);
  const items = await fetchItems(query);
  const draft = buildDraft(items, opts.minSitelinks);
  if (draft.answers.length === 0) {
    console.error("No items left after filtering. Lower --min-sitelinks or check the query.");
    process.exit(1);
  }

  const file = contentFile(
    { date: opts.date, position: opts.position, text: opts.text, category: opts.category },
    draft.answers,
  );
  // Difficulty: reject lists with too few well-known answers, and hard people lists.
  const difficulty = assessPrompt({ text: opts.text, category: opts.category, answers: draft.answers.map((a) => ({ seedTier: a.seed_tier })) });
  printDifficulty(difficulty);
  const blocking = rejectReasons(difficulty, opts.category);
  if (blocking.length > 0) {
    for (const r of blocking) console.error(`rejected: ${r}`);
    process.exit(1);
  }

  const check = parseContent(file);
  for (const w of check.warnings) console.warn(`warning: ${w}`);
  if (check.errors.length > 0) {
    for (const e of check.errors) console.error(`error: ${e}`);
    process.exit(1);
  }

  if (opts.dryRun) {
    printDryRun(draft);
    printDropped(draft);
    console.log("\nDry run: nothing written.");
    return;
  }

  const out = path.resolve(opts.out ?? path.join(__dirname, "../content", `_wikidata-${slug(opts.text)}.json`));
  writeFileSync(out, `${JSON.stringify(file, null, 2)}\n`);
  printDropped(draft);
  console.log(`\nWrote ${draft.answers.length} answers to ${path.relative(process.cwd(), out)}.`);
  if (opts.date === PLACEHOLDER_DATE) console.log(`Date is a placeholder (${PLACEHOLDER_DATE}): set it when you move the prompt into a day file.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
