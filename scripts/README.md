# Scripts

- `seed.ts`: import `content/*.json` into Supabase. Run `npm run seed -- --dry-run` first. Runs automatically on every merge to `main` (`.github/workflows/seed.yml`, with `--skip-drafts`). See [content/CLAUDE.md](../content/CLAUDE.md).
- `import-wikidata.ts`: build a draft answer list from a Wikidata SPARQL query (`queries/*.rq`, must select `?item` and `?sitelinks`). Labels become canonical names, English aliases become aliases (weak ones dropped), and seed tiers come from sitelink-count percentiles. Writes `content/_wikidata-<text>.json` for review; `--dry-run` prints the top 50 and tier counts. Options are listed at the top of the file.

  ```
  npm run import-wikidata -- scripts/queries/computer-scientists.rq --text "Name a famous computer scientist" --category People --dry-run
  ```
- `difficulty.ts`: `npm run difficulty [files]` tags every prompt easy/medium/hard, checks each full day's 3/3/1 mix and flags wording that doesn't fit the tag. See the Difficulty section in [content/CLAUDE.md](../content/CLAUDE.md).
