# Content workflow

Answer lists are built offline (Claude chat, Wikidata, Wikipedia lists, GitHub Linguist), reviewed by hand, saved as JSON here, then imported with `npm run seed`. Format: see `_template.json` (copy it) and `schema.json` (editor hints). The validator in `src/lib/content/parse.ts` is the source of truth; `npm test` validates every file in this folder. For "Name a famous …" lists, `npm run import-wikidata` drafts a `_wikidata-*.json` file from a SPARQL query (see `scripts/README.md`); review it by hand before moving the prompt into a day file.

## Files

- One file per day, named `YYYY-MM-DD.json`, holding up to 7 prompts for that date (a test enforces the date match). Files starting with `_` and `schema.json` are never imported.
- Top level: `{ "$schema": "./schema.json", "prompts": [ ... ] }`.
- Prompt: `date`, `position` (1–7), `text`, `category`, optional `pool`, `answers` (required for a new question; may be left out when a question returns).
- Answer: `canonical` (shown to players), optional `aliases`, `seed_tier`: `student` (~30% of players give it) · `intern` (~10%) · `junior` (~3%) · `senior` (~0.5%) · `edge_case` (~0.05%). Never `too_clever`; that comes from play data.

## Rules that aren't obvious

- Don't list case, spacing, punctuation or accent variants as aliases: normalization already covers them (`"c sharp"` = `"C#"`, `"Objective C"` = `"Objective-C"`). List real alternative names only (`"JS"`, `"Golang"`, `"Rocq"`).
- No name may match two answers after normalizing; the validator rejects it (a guess couldn't tell them apart).
- Exclude debatable non-answers on purpose (e.g. HTML/CSS for "programming language"); rejected guesses are logged in `rejected_answers` for review.

## Importing

```
npm run seed -- --dry-run         # preview everything; writes nothing
npm run seed                      # import all content/*.json
npm run seed -- content/2027-01-04.json
```

Safe to run repeatedly. Matching: question by exact text, answer by normalized canonical name, prompt by (date, position). Reruns add new answers and aliases and update changed seed tiers or categories; they never delete or remove anything (answers carry play counts). An entry is skipped, with nothing written, if its slot holds a different question, its date is in the past, or it breaks the cooldown.

Prompts may return after a 6-month cooldown (183 days) and keep their counts: reuse the exact `text` on the new date; the seed script reuses the existing `questions` row and adds a new `prompts` row. The cooldown is checked by the seed script, not the database. A question's pool can't be changed by the seed script.
