-- Edge Case: initial schema.
-- Tables follow CLAUDE.md → Data model. Answer lists are server-only:
-- the anon/authenticated roles can read today's prompts and nothing else.

-- ---------------------------------------------------------------------------
-- Extensions
-- ---------------------------------------------------------------------------

-- Fuzzy answer matching (similarity()). Supabase keeps extensions in their
-- own schema; it is on the search path for the API and SQL editor.
create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------

-- Tiers, lowest to highest. 'too_clever' is never a seed tier; it is only
-- assigned from real play data.
create type public.tier as enum (
  'student',
  'too_clever',
  'intern',
  'junior',
  'senior',
  'edge_case'
);

create type public.review_status as enum ('pending', 'approved', 'rejected');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- A shared answer list for prompt variations
-- (e.g. "Name a company Google acquired" / "... bought by Alphabet").
create table public.answer_pools (
  id bigint generated always as identity primary key,
  name text not null unique,
  created_at timestamptz not null default now()
);

create table public.prompts (
  id bigint generated always as identity primary key,
  play_date date not null,
  position smallint not null check (position between 1 and 7),
  text text not null check (length(btrim(text)) > 0),
  category text not null,
  pool_id bigint references public.answer_pools (id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (play_date, position)
);

create index prompts_pool_id_idx on public.prompts (pool_id);

-- Each answer belongs to exactly one prompt or one pool.
create table public.answers (
  id bigint generated always as identity primary key,
  prompt_id bigint references public.prompts (id) on delete cascade,
  pool_id bigint references public.answer_pools (id) on delete cascade,
  canonical text not null check (length(btrim(canonical)) > 0),
  aliases text[] not null default '{}',
  seed_tier public.tier not null check (seed_tier <> 'too_clever'),
  final_tier public.tier,
  created_at timestamptz not null default now(),
  constraint answers_one_owner check (num_nonnulls(prompt_id, pool_id) = 1)
);

-- No duplicate canonical names within one prompt or one pool.
create unique index answers_prompt_canonical_key
  on public.answers (prompt_id, lower(canonical))
  where prompt_id is not null;

create unique index answers_pool_canonical_key
  on public.answers (pool_id, lower(canonical))
  where pool_id is not null;

-- Aggregate counts only; no per-player rows.
create table public.answer_counts (
  prompt_id bigint not null references public.prompts (id) on delete cascade,
  answer_id bigint not null references public.answers (id) on delete cascade,
  count integer not null default 0 check (count >= 0),
  primary key (prompt_id, answer_id)
);

create index answer_counts_answer_id_idx on public.answer_counts (answer_id);

-- Unmatched guesses, for reviewing and growing answer lists.
create table public.rejected_answers (
  id bigint generated always as identity primary key,
  prompt_id bigint not null references public.prompts (id) on delete cascade,
  raw_text text not null,
  count integer not null default 1 check (count >= 1),
  status public.review_status not null default 'pending',
  created_at timestamptz not null default now(),
  unique (prompt_id, raw_text)
);

create index rejected_answers_status_idx
  on public.rejected_answers (status)
  where status = 'pending';

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
-- RLS on every table. The service role bypasses RLS, so server code keeps
-- full access. Supabase grants table privileges to anon/authenticated by
-- default, so revoke them explicitly too.

alter table public.answer_pools enable row level security;
alter table public.prompts enable row level security;
alter table public.answers enable row level security;
alter table public.answer_counts enable row level security;
alter table public.rejected_answers enable row level security;

revoke all on
  public.answer_pools,
  public.prompts,
  public.answers,
  public.answer_counts,
  public.rejected_answers
from anon, authenticated;

revoke all on all sequences in schema public from anon, authenticated;

-- Public: today's prompts only, and only these columns (no pool_id).
-- Queries must list columns explicitly; `select *` is denied.
grant select (id, play_date, position, text, category)
  on public.prompts to anon, authenticated;

-- "Today" is the America/New_York calendar day (daily reset at midnight ET).
create policy "Anyone can read today's prompts"
  on public.prompts
  for select
  to anon, authenticated
  using (play_date = (now() at time zone 'America/New_York')::date);

-- No policies on answer_pools, answers, answer_counts, rejected_answers:
-- with RLS on and no policy, anon/authenticated see nothing.
