# Supabase

Database schema for Edge Case. Config for the Supabase CLI is in `config.jsonc`; SQL migrations are in `migrations/`.

## Tables

| Table | What it holds | Public access |
| --- | --- | --- |
| `prompts` | 7 prompts per `play_date` (America/New_York day) | Today's rows only; columns `id, play_date, position, text, category` |
| `answer_pools` | Shared answer lists for prompt variations | None |
| `answers` | Canonical name, aliases, seed/final tier; owned by one prompt **or** one pool | None |
| `answer_counts` | Accepted-answer counts per prompt × answer | None |
| `rejected_answers` | Unmatched guesses for review | None |

Server code uses the service role key, which bypasses RLS. Public (anon) queries must name columns; `select *` on `prompts` is denied.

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
