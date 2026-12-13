# Supabase

Database schema for Edge Case. Config for the Supabase CLI is in `config.jsonc`; SQL migrations are in `migrations/`.

## Tables

| Table | What it holds | Public access |
| --- | --- | --- |
| `questions` | Reusable prompt content: text, category, optional pool | Only questions scheduled today; columns `id, text, category` |
| `prompts` | Daily schedule: 7 per `play_date` (America/New_York day), each pointing at a question | Today's rows only; columns `id, play_date, position, question_id` |
| `answer_pools` | Shared answer lists for question variations | None |
| `answers` | Canonical name, aliases, seed tier; owned by one question **or** one pool | None |
| `answer_counts` | Accepted-answer counts and final tier per daily prompt × answer | None |
| `rejected_answers` | Unmatched guesses for review | None |
| `guess_receipts` | One row per (daily prompt, hashed device), so each device is counted once per prompt; purged after the day | None |
| `rate_limits` | Per-minute request counters for `/api/guess` (keys are hashed) | None |

Server-only functions (service role only): `record_accepted_answer`, `record_rejected_answer`, `check_rate_limit`, `purge_guess_state` (call from the nightly job).

Tests: `tests/db/migrations.test.ts` applies every migration to an in-memory Postgres (PGlite) with no default privileges, like this project, and checks access rules and the functions. Run with `npm test`.

A returning prompt is a new `prompts` row for the same question. A question's history (for rarity scoring) is the sum of `answer_counts` across all its prompts.

Server code uses the service role key, which bypasses RLS. Public (anon) queries must name columns; `select *` on `prompts` or `questions` is denied. Example public query: `prompts?select=id,position,questions(text,category)`.

## Apply to your Supabase project

No Docker needed. You need your project ref and database password (Dashboard → Project Settings).

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

Or paste the migration file into the Dashboard's SQL editor.

## Adding a migration

```bash
npx supabase migration new <name>   # creates migrations/<timestamp>_<name>.sql
```

Never edit a migration that has already been pushed; add a new one.

**Grant access explicitly.** This project gives new tables no default privileges, to any role, including `service_role`. Every migration that creates a table must also enable RLS, `grant select, insert, update, delete on <table> to service_role`, and grant `anon`/`authenticated` only the columns they need. Otherwise server code gets "permission denied".
