# Edge Case

A daily rare-answer trivia game about computer science and tech companies. See [CLAUDE.md](CLAUDE.md) for the full spec.

## Setup

Requires Node 20.9+.

```bash
npm install
cp .env.example .env.local   # fill in Supabase keys (later)
npm run dev                  # http://localhost:3000
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Production build |
| `npm run lint` | ESLint |
| `npm test` | Vitest (unit tests) |

## Structure

```
src/app/            routes, layout, global styles (design tokens in globals.css)
src/app/api/        server-only API routes
src/components/     scene/, game/, ui/
src/lib/            game/ (pure logic), supabase/ (server-only), storage/ (localStorage)
src/types/          shared types
scripts/            offline tools (seed.ts)
content/            prompt JSON
supabase/migrations SQL migrations
docs/               sprite grids, notes
tests/              unit tests
```
