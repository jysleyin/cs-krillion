---
name: weekly-content
description: Draft a week of Edge Case prompts (seven day files of 7 prompts) that follow the difficulty rules, flag any prompt whose computed difficulty seems wrong for its wording, and suggest 1–2 likely Too Clever answers per prompt for approval. Use when the user types /weekly-content or asks for next week's content.
argument-hint: "[start date YYYY-MM-DD]"
---

# Weekly content

Drafts `content/YYYY-MM-DD.json` for 7 consecutive days and reviews their difficulty. Writes files only; never seeds, commits or pushes unless asked.

## 1. Read the rules first

Read `content/CLAUDE.md` in full, especially **Difficulty**. In short:

- Difficulty = count of well-known answers (seed tier Student, Too Clever, Intern or Junior): easy 20+, medium 8–19, hard 3–7, under 3 rejected.
- Every day: 3 easy, 3 medium, 1 hard.
- People and history prompts (category `People` or `History`) are easy or medium only, broad, and never filtered by letter or name length.
- Broad prompts keep their easy original; medium versions filter on clear facts (year, country, named after a person); hard versions use tighter constraints (rare letters J/Q/X/Z, narrow facts). Hard should feel like a puzzle, not obscure trivia.

## 2. Pick the week

Start from the argument date, or else the first date with no `content/YYYY-MM-DD.json`. Don't overwrite an existing day file; if one exists in the week, skip that date and say so.

Don't reuse a question `text` used in the last 183 days (search `content/*.json`). Avoid repeating a category on the same day.

## 3. Draft each day

Write 7 prompts per day, positions 1–7, in the format of `content/_template.json`. Plan the mix before writing answers: decide which 3 are easy, 3 medium and 1 hard, then make the answer lists fit (enough well-known answers for the tag you want, plus a long tail of Senior and Edge Case answers).

For "Name a famous …" people lists, generate a draft with the Wikidata generator and trim it by hand:

```
npm run import-wikidata -- scripts/queries/<query>.rq --text "Name a …" --category People --dry-run
```

It rejects lists under 3 well-known answers, hard people lists, and letter or name-length filters.

## 4. Suggest Too Clever answers (don't apply them)

For each prompt, pick 1–2 answers most likely to be **Too Clever**: answers that look obscure or clever, so a player expects a high score, but that many players (5%+) will actually give. Typical signs: the famous joke or esoteric answer (Brainfuck for languages), the answer everyone gives to look clever (Haskell, Bogosort), a name that went viral or is a meme, or a well-known "fun fact" answer. Pick from the prompt's own answers, or add the answer if it's missing.

Keep each suggestion at its normal seed tier in the file (usually Junior or Senior). Never write `too_clever` yourself: the user approves each one. A seeded `too_clever` answer scores 15 points from the first play, and reverts only if under 1% of players give it after 200 plays. A wrong pick costs real players points, so suggest only answers you'd bet on. If no answer fits a prompt, say "none" rather than forcing one. Play data still catches Too Clever answers that aren't seeded.

## 5. Check difficulty

```
npm run difficulty -- content/<each new file>.json
```

- `✗` lines (wrong mix, too hard, hard people prompt) must be fixed: re-tier answers honestly, add answers, or swap the prompt. Don't re-tier just to hit the mix; a tier is how many players would give the answer.
- `⚑` lines are wording flags: the computed difficulty seems wrong for how the prompt reads (a broad prompt that comes out hard, a rare-letter prompt that comes out easy, a fact filter that comes out easy, a people prompt with a name filter).

Also read every prompt yourself and flag any whose computed tag seems wrong for its wording even if the script didn't, e.g. a prompt that reads like a 5-second answer but is tagged hard, or narrow trivia tagged easy.

Approved Too Clever answers count as well-known, so changing a Junior answer to Too Clever keeps the count, but changing a Senior one adds one. Re-run the check after the user approves.

## 6. Report

Run `npm test` (validates every file and the daily mix). Then give the user a table per day: position, prompt, category, computed difficulty (well-known / total), any flag with your suggested fix, and the Too Clever suggestions with a one-line reason each. List flagged prompts first. Leave the flagged ones for the user to decide unless the fix is clear-cut, and say which you changed.

End by asking which Too Clever suggestions to apply. For each approved one, set its `seed_tier` to `too_clever`, re-run `npm run difficulty` on the file and report any change to the day's mix.
