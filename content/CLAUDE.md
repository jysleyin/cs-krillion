# Content workflow

Answer lists are built offline (Claude chat, Wikidata, Wikipedia lists, GitHub Linguist), reviewed by hand, saved as JSON here, then imported with `npm run seed`. Format: see `_template.json` (copy it) and `schema.json` (editor hints). The validator in `src/lib/content/parse.ts` is the source of truth; `npm test` validates every file in this folder. For "Name a famous …" lists, `npm run import-wikidata` drafts a `_wikidata-*.json` file from a SPARQL query (see `scripts/README.md`); review it by hand before moving the prompt into a day file.

## Files

- One file per day, named `YYYY-MM-DD.json`, holding the 7 prompts for that date (a test enforces the date match). Every day is a full game of exactly 7: a file can be drafted a few prompts at a time, but `npm run seed` skips it until each of its days has all 7. Files starting with `_` and `schema.json` are never imported.
- Top level: `{ "$schema": "./schema.json", "prompts": [ ... ] }`.
- Prompt: `date`, `position` (1–7), `text`, `category`, optional `pool`, `answers` (required for a new question; may be left out when a question returns).
- Answer: `canonical` (shown to players), optional `aliases`, `seed_tier`: `student` (~30% of players give it) · `intern` (~10%) · `junior` (~3%) · `senior` (~0.5%) · `edge_case` (~0.05%) · `too_clever`: looks obscure but many players will give it ("Brainfuck" for programming languages). Scores Too Clever from the start; after 200 plays, if fewer than 1% of players give it, it reverts to its share-based tier. Use it sparingly, only for answers you're confident about; play data also detects Too Clever answers on its own.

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

Merging to `main` seeds automatically: `.github/workflows/seed.yml` runs the seed (with `--skip-drafts`, so unfinished days are skipped without failing the run) whenever `content/`, the seed script or `src/lib/content/` changes. It needs the repository secrets `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. A failed run (a bad day file, a cooldown clash) shows in the Actions tab; fix the file and merge again, or rerun it with "Run workflow".

Prompts may return after a 6-month cooldown (183 days) and keep their counts: reuse the exact `text` on the new date; the seed script reuses the existing `questions` row and adds a new `prompts` row. The cooldown is checked by the seed script, not the database. A question's pool can't be changed by the seed script.

## Difficulty

Every prompt is tagged easy, medium or hard, measured by how many well-known answers it has (answers above the popularity threshold: seed tier Student, Too Clever, Intern or Junior, i.e. ≥3% of players):
- easy: 20+ well-known answers
- medium: 8–19
- hard: 3–7
- under 3: reject, too hard

Daily mix: 3 easy, 3 medium, 1 hard.

History and people prompts are easy or medium only. Keep them broad (e.g. "Name a famous computer scientist", "Name a woman in computing history"). No letter or name-length filters on people.

Very broad prompts ("Name a programming language", "Name a tech company") keep their easy original. Harder versions come from filters on the same master list: medium uses clear facts (year, country, named after a person); hard uses tighter constraints (rare letters, narrow facts). Rare letters (J, Q, X, Z) count as hard.

Easy should feel answerable in 5 seconds by anyone who works in tech. Hard should feel like a fun puzzle, not obscure trivia.

Tooling (`src/lib/content/difficulty.ts`): `npm run difficulty` lists every prompt's tag, checks full days against the mix and flags prompts whose tag seems wrong for their wording. `npm test` and `npm run seed` reject a full day that breaks the mix or has a hard people/history prompt (the seed script skips that day). `npm run import-wikidata` rejects lists under 3 well-known answers, hard people lists, and letter or name-length filters on people. `/weekly-content` drafts a week following these rules.
