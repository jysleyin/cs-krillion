# Edge Case

A daily rare-answer trivia game about computer science and tech companies, inspired by Krillion. Every player gets the same 7 prompts a day, 25 seconds each. Obvious answers score low; rare correct answers score high. Players "climb" a pixel-art tree: rarer answers reach higher tiers and catch rarer bugs.

Budget is **$0**. Use only free tiers. Never add a paid service or a live AI call during play.

## Stack

- **Frontend:** Next.js (App Router) + TypeScript + Tailwind CSS
- **Backend/DB:** Supabase (Postgres, free plan). Use `pg_trgm` for fuzzy matching.
- **Hosting:** Vercel (free plan). Nightly job via Vercel Cron or Supabase `pg_cron`.
- **No login in the MVP.** Player state lives in `localStorage`.

## Gameplay rules

| Situation | Rule |
| --- | --- |
| Wrong answer | Rejected instantly; player keeps guessing until accepted or time runs out |
| Timer runs out | Whatever is typed is auto-submitted and checked |
| Answer accepted | Show its (provisional) tier right away, then go to the next prompt |
| Daily reset | Midnight America/New_York; same 7 prompts for everyone |
| Scores | Provisional during the day; finalized after the midnight reset |
| One play per day | Enforced with a random device ID in `localStorage` (bypassable; fine for MVP) |

## Tiers ("How senior was that answer?")

| Points | Tier | Bug | Tree position | Height |
| --- | --- | --- | --- | --- |
| 10 | Student | Ant | Roots | ~1 m |
| 15 | Too Clever | Caterpillar | Lower trunk | ~9 m |
| 30 | Intern | Beetle | Trunk | ~17 m |
| 60 | Junior | Ladybug | Branch | ~26 m |
| 85 | Senior | Bee | Lower canopy | ~38 m |
| 100 | Edge Case | Butterfly | Treetop | ~50 m |

"Too Clever" = an answer that seems obscure but many players give.

## Answer checking (server only)

1. Normalize input: lowercase, remove accents, strip punctuation and spaces. Spell out meaningful symbols first so C, C++ and C# stay distinct (`+`→plus, `#`→sharp, `&`→and, leading `.`→dot).
2. Exact match against the prompt's canonical names + aliases.
3. Else fuzzy match: trigram similarity (pg_trgm's formula, computed in TypeScript; threshold 0.4) or a small typo distance (1 edit, 2 for 8+ characters). No fuzzy match for inputs under 4 characters or lengths more than 1.5× apart; reject if two answers are about equally close.
4. Else reject, and record the raw text in `rejected_answers`.

**Answer lists must never reach the browser.** Only the server route reads them with the service role key.

## Rarity scoring

Starting share `p` by seed tier: Student 30%, Intern 10%, Junior 3%, Senior 0.5%, Edge Case 0.05%.

Blended share for an answer: `share = (c + 200·p) / (n + 200)`
where `c` = players who gave this answer, `n` = total accepted plays of the prompt, both summed over every day the question has been played and counted **before** the current guess (so the first player gets the seed tier).

Tier from blended share: ≥20% Student · 5–20% Intern · 1–5% Junior · 0.1–1% Senior · <0.1% Edge Case.
Too Clever: seed tier was Junior or Senior but real share (`c/n`) ≥5%, once the question has at least 50 plays.

During the day, score with current blended shares (provisional). The nightly finalize job recomputes tiers with all of that day's answers and stores final tiers.

## Data model (Supabase)

- `answer_pools`: id, name (shared answer list for prompt variations)
- `questions`: id, text (unique), category, pool_id (nullable; variations share an answer pool). Reusable content.
- `prompts`: id, play_date (date), position (1–7), question_id. The daily schedule; a returning prompt is a new row for the same question.
- `answers`: id, question_id or pool_id (exactly one), canonical, aliases text[], seed_tier
- `answer_counts`: prompt_id, answer_id, count, final_tier (nullable). One row per daily prompt × answer; increment on each accepted answer (no per-player rows). `final_tier` is set by the nightly finalize, per day.
- `rejected_answers`: prompt_id, raw_text, count, status (`pending` | `approved` | `rejected`)

A question's history is the sum of `answer_counts` over every prompt with that `question_id`, so returning prompts keep their counts. Variations that share a pool share answers, not counts.

Row Level Security: the public (anon) role can read only today's `prompts` (id, play_date, position, question_id) and today's `questions` (id, text, category). No public access to `answer_pools`, `answers`, `answer_counts` or `rejected_answers`.

## API routes

- `GET /api/today` → today's 7 prompts (no answers)
- `POST /api/guess` `{ promptId, text, deviceId }` → `{ accepted, answerId?, canonical?, tier?, points? }`; rate-limit per device and per IP; each device is counted at most once per prompt (SHA-256-hashed receipts in `guess_receipts`, purged after the day)
- `GET /api/final?date=YYYY-MM-DD` → final tiers for that day's answers (client recomputes the final score)
- `POST /api/finalize` (cron, secret-protected) → recompute final tiers for yesterday

## Client state (localStorage)

`deviceId`, and per date: matched answer IDs, provisional points, completed flag. Streaks computed locally. Next day, fetch `/api/final` and show yesterday's final score first.

## UI and art direction

- **Pixel art, Krillion-like feel, original art.** Dark navy night sky, pixel trees, moon, stars, blinking fireflies.
- **Fonts:** Silkscreen (Google Fonts) for all prompts, labels, numbers and buttons; Inter for body text and inputs.
- **Colors:** background `#070B16` / `#0A1230`; panels `#0F1730` with `#23305A` borders; text `#E8ECF8`, muted `#9AA6C8`; accent `#5EEAD4` (buttons use dark text `#062A26`); timer/error `#FF7A59`.
- **No character sprite.** Progress is shown Krillion-style:
  1. Home shows the treetop and sky with the title and a "Drop to the roots" button; clicking pans the scene down to the ground.
  2. After an accepted answer, the scene pans up to that tier's height (CSS transform with `steps()` for a choppy pixel feel), a height meter animates to match, then a reveal card pops in: bug sprite, tier name, points, "caught a bee in the canopy".
  3. Uncaught bugs show as faint "?" outlines at their heights.
- **Phone layout (390 wide):** prompt card on top, height meter on the right edge, answer input at the bottom.
- **Website layout:** full-screen forest; prompt + input panel floats top-left, height/XP + tier ladder floats top-right.
- **Results:** "Today you climbed to <level>", each answer with its bug and points, share button, countdown.
- Bug sprites are 8×8 pixel grids (see `docs/sprites.md`); render as SVG rects with `shape-rendering="crispEdges"`.
- Accessible: real buttons/inputs with labels, 4.5:1 text contrast, keyboard must not cover the timer on phones.

## Content workflow

Answer lists are built offline (Claude chat, Wikidata, Wikipedia lists, GitHub Linguist), reviewed by hand, then imported with `scripts/seed.ts` from JSON:

```json
{ "date": "2027-01-05", "position": 1, "text": "Name a company acquired by Google",
  "category": "Tech companies",
  "answers": [{ "canonical": "YouTube", "aliases": ["yt"], "seed_tier": "student" }] }
```

Prompts may return after a 6-month cooldown and keep their counts: the seed script reuses the existing `questions` row (matched by text) and adds a new `prompts` row. The cooldown is checked by the seed script, not the database.

## Out of scope for the MVP

Logins, friend leaderboards, unlimited mode, archive, multiplayer, themed packs, ads, admin UI (use the Supabase dashboard).

## Conventions

- Secrets in `.env.local`; never commit them. The Supabase service role key is used only in server code.
- Unit-test normalization, matching and scoring.
- Keep components small; one feature per pull request.
