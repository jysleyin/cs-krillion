# Edge Case

A daily rare-answer trivia game about computer science and tech companies, inspired by Krillion. Every player gets the same 7 prompts a day, 25 seconds each. Obvious answers score low; rare correct answers score high. Players "climb" a pixel-art tree: rarer answers reach higher tiers and catch rarer bugs.

Budget is **$0**. Use only free tiers. Never add a paid service or a live AI call during play.

## Stack

- **Frontend:** Next.js (App Router) + TypeScript + Tailwind CSS
- **Backend/DB:** Supabase (Postgres, free plan). Use `pg_trgm` for fuzzy matching.
- **Hosting:** Vercel (free plan). Nightly job via Vercel Cron (`vercel.json`, 05:00 UTC; Hobby fires anytime in that hour, at most once a day, best effort).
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
4. Else reject, and record the raw text in `rejected_answers`. A rejection may carry a "Did you mean …?" suggestion (`suggestAnswer`): the guess (4+ characters) is a run of whole words of a name covering ≥⅓ of it ("merge" → Merge sort) or the start of a name covering ≥½ ("quick" → Quicksort); none if 5+ answers fit (generic words like "sort") or the best fit doesn't beat the next by 0.15. Never auto-accepted: the player confirms, which submits the canonical name as a normal guess. Keep these limits tight; each suggestion reveals one answer name.

**Answer lists must never reach the browser.** Only the server route reads them with the service role key.

## Rarity scoring

Starting share `p` by seed tier: Student 30%, Intern 10%, Junior 3%, Senior 0.5%, Edge Case 0.05%, Too Clever 5%.

Blended share for an answer: `share = (c + 200·p) / (n + 200)`
where `c` = players who gave this answer, `n` = total accepted plays of the prompt, both summed over every day the question has been played and counted **before** the current guess (so the first player gets the seed tier).

Tier from blended share: ≥20% Student · 5–20% Intern · 1–5% Junior · 0.1–1% Senior · <0.1% Edge Case.
Too Clever: seed tier was Junior or Senior but real share (`c/n`) ≥5%, once the question has at least 50 plays. An answer can also be seeded Too Clever: it scores Too Clever from the start, and reverts to its share-based tier if its real share is under 1% once the question has 200 plays.

During the day, score with current blended shares (provisional). The nightly finalize job recomputes tiers with all of that day's answers and stores final tiers in `answer_counts.final_tier`. Final scoring leaves one copy of the answer out (`c − 1`, `n − 1`, history up to and including that day), so it scores what everyone *else* said: a lone rare answer keeps its seed tier instead of dropping a tier overnight, and everyone who gave an answer gets the same final tier.

## Data model (Supabase)

Schema source of truth: `supabase/migrations/`. Questions are reusable content; prompts are the daily schedule (a returning prompt is a new row for the same question).

A question's history is the sum of `answer_counts` over every prompt with that `question_id`, so returning prompts keep their counts. Variations that share a pool share answers, not counts.

Row Level Security: the public (anon) role can read nothing, not even today's `prompts` or `questions`: question text is revealed one prompt at a time by `POST /api/start`, so the day can't be read ahead. Every route reads with the service role key on the server.

## API routes

- `GET /api/today` → `{ date, prompts: [{ id, position }] }`: ids and order only, no question text and no answers; never cached (`no-store`)
- `POST /api/start` `{ promptId, deviceId }` → `{ promptId, text, category, secondsLeft }`: reveals one prompt and starts its 25 s timer on the server (`prompt_starts`, purged after the day). 409 until every earlier prompt is answered or out of time for that device. Calling it again resumes (after a reload) and never resets the clock. The client calls it only after the drop/return pan finishes
- `POST /api/guess` `{ promptId, text, deviceId }` → `{ accepted, answerId?, canonical?, tier?, points?, suggestion? }`; 409 if the device hasn't started the prompt or more than 25 + 5 s (latency grace) have passed; rate-limit per device and per IP (shared with `/api/start`); each device is counted at most once per prompt (SHA-256-hashed receipts in `guess_receipts`, purged after the day), and its first accepted answer is locked: every later guess for that prompt returns that same answer without checking the new text, so the route can't be used to rate other answers
- `GET /api/final?date=YYYY-MM-DD` → `{ date, finalized, prompts: [{ promptId, answers: [{ answerId, tier, points }] }] }` for a past day (IDs only, never answer names; client recomputes the final score)
- `GET`/`POST /api/finalize` (Vercel Cron sends GET; needs `Authorization: Bearer <CRON_SECRET>`) → finalize every past day that still has unscored answers (catches up on missed runs; safe to rerun), then `purge_guess_state()`. Optional `?date=` re-finalizes one past day

## Client state (localStorage)

`deviceId`, and per date: matched answer IDs, provisional points, each prompt's revealed text (for results), completed flag. The timer's time left comes from the server, not from `localStorage`. Streaks computed locally. Next day, fetch `/api/final` and show yesterday's final score first.

## UI and art direction

- **Pixel art, Krillion-like feel, original art.** Dark navy night sky, pixel trees, moon, stars, blinking fireflies.
- **Font:** Silkscreen (Google Fonts) for everything, inputs included; one font keeps the game consistent (Inter was dropped).
- **Colors:** background `#070B16` / `#0A1230`; panels `#0F1730` with `#23305A` borders; text `#E8ECF8`, muted `#9AA6C8`; accent `#5EEAD4` (buttons use dark text `#062A26`); timer/error `#FF7A59`.
- **No character sprite.** Progress is shown Krillion-style:
  1. Home shows the treetop and sky with the title and a "Drop to the roots" button; clicking pans the scene down to the ground.
  2. After an accepted answer, the scene pans up to that tier's height (CSS transform with `steps()` for a choppy pixel feel), a height meter animates to match, then a reveal card pops in: bug sprite, tier name, points, "caught a bee in the canopy".
  3. Only caught bugs are drawn: uncaught tiers show nothing on the tree or in the tier ladder (a missed prompt still shows a "?" on its result row).
  4. Timers start only after a pan finishes (drop, and back down between prompts), so pans never eat the 25 seconds. On phones (below `lg`) the scene snaps back to the roots between prompts instead of panning (the pan lagged there). With `prefers-reduced-motion`, pans and blinking are skipped.
- **Scene** (`src/lib/scene/world.ts`): one tall pixel pine (tip = 50 m, lowest bough = Junior's "branch"), drawn in art pixels and scaled by a whole number so edges stay crisp; sky and forest are pre-rendered once into small canvases (`image-rendering: pixelated`), only animated or caught things (stars, fireflies, bugs) are SVG, and the scene is memoized so timer ticks don't re-render it; world ≈ 3.5 screens tall. Generated from a fixed seed, so it looks the same every visit. Wide screens add a background forest.
- **Typing layout:** prompt, timer and input share one compact panel; the timer is a ~48 px ring countdown beside the input (`RingTimer`), red for the last 5 s.
- **Phone layout (390 wide):** that panel on top (so the keyboard can't cover the timer), height meter on the right edge, reveal card at the bottom.
- **Website layout:** full-screen forest; prompt + input panel floats top-left, height/XP + tier ladder floats top-right.
- **Results:** "Today you climbed to <level>", each answer with its bug and points, share button, countdown.
- Bug sprites are 8×8 pixel grids (see `docs/sprites.md`); render as SVG rects with `shape-rendering="crispEdges"`.
- Accessible: real buttons/inputs with labels, 4.5:1 text contrast, keyboard must not cover the timer on phones.

## Content workflow

Seed JSON format, sourcing and the 6-month cooldown rule: see `content/CLAUDE.md` (read it before working on `scripts/seed.ts` or prompt files).

## Out of scope for the MVP

Logins, friend leaderboards, unlimited mode, archive, multiplayer, themed packs, ads, admin UI (use the Supabase dashboard).

## Conventions

- Secrets in `.env.local`; never commit them. The Supabase service role key is used only in server code.
- Unit-test normalization, matching and scoring.
- Keep components small; one feature per pull request.
