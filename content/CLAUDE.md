# Content workflow

Answer lists are built offline (Claude chat, Wikidata, Wikipedia lists, GitHub Linguist), reviewed by hand, then imported with `scripts/seed.ts` from JSON:

```json
{ "date": "2027-01-05", "position": 1, "text": "Name a company acquired by Google",
  "category": "Tech companies",
  "answers": [{ "canonical": "YouTube", "aliases": ["yt"], "seed_tier": "student" }] }
```

Prompts may return after a 6-month cooldown and keep their counts: the seed script reuses the existing `questions` row (matched by text) and adds a new `prompts` row. The cooldown is checked by the seed script, not the database.
