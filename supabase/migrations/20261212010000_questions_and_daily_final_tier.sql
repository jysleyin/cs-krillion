-- Split reusable question content from the daily schedule, and store final
-- tiers per day.
--
-- Why:
-- 1. answers.final_tier held one value per answer, but an answer can be
--    played on many days (shared pools, returning prompts), and each nightly
--    finalize would overwrite the previous day's tier.
-- 2. Prompts may return after a 6-month cooldown and keep their counts.
--    Counts were keyed by the daily prompt row, so a returning prompt
--    (a new row) started from zero.
--
-- New model:
--   questions      reusable content: text, category, pool, answer list
--   prompts        schedule only: play_date + position -> question
--   answers        owned by one question OR one pool
--   answer_counts  per daily prompt x answer (unchanged key) + final_tier
--
-- A question's history = sum of answer_counts over every prompt with that
-- question_id. Returning prompts keep their counts without copying them.
--
-- Written to preserve any existing rows.

-- ---------------------------------------------------------------------------
-- questions
-- ---------------------------------------------------------------------------

create table public.questions (
  id bigint generated always as identity primary key,
  text text not null unique check (length(btrim(text)) > 0),
  category text not null,
  pool_id bigint references public.answer_pools (id) on delete restrict,
  created_at timestamptz not null default now()
);

create index questions_pool_id_idx on public.questions (pool_id);

-- Move existing prompt content into questions (one per distinct text; the
-- earliest play's category/pool wins).
insert into public.questions (text, category, pool_id)
select distinct on (text) text, category, pool_id
from public.prompts
order by text, play_date;

-- ---------------------------------------------------------------------------
-- prompts: schedule only
-- ---------------------------------------------------------------------------

alter table public.prompts
  add column question_id bigint references public.questions (id) on delete restrict;

update public.prompts p
set question_id = q.id
from public.questions q
where q.text = p.text;

alter table public.prompts alter column question_id set not null;

create index prompts_question_id_idx on public.prompts (question_id);

-- ---------------------------------------------------------------------------
-- answers: owned by a question or a pool
-- ---------------------------------------------------------------------------

alter table public.answers
  add column question_id bigint references public.questions (id) on delete cascade;

update public.answers a
set question_id = p.question_id
from public.prompts p
where a.prompt_id = p.id;

alter table public.answers drop constraint answers_one_owner;
drop index public.answers_prompt_canonical_key;
alter table public.answers drop column prompt_id;

alter table public.answers
  add constraint answers_one_owner check (num_nonnulls(question_id, pool_id) = 1);

create unique index answers_question_canonical_key
  on public.answers (question_id, lower(canonical))
  where question_id is not null;

-- ---------------------------------------------------------------------------
-- Final tiers: per day, on answer_counts
-- ---------------------------------------------------------------------------

alter table public.answer_counts add column final_tier public.tier;

-- Carry over any tiers already finalized (best effort: the old column could
-- only hold the latest day's value).
update public.answer_counts c
set final_tier = a.final_tier
from public.answers a
where c.answer_id = a.id and a.final_tier is not null;

alter table public.answers drop column final_tier;

-- ---------------------------------------------------------------------------
-- Drop moved columns from prompts
-- ---------------------------------------------------------------------------

drop index if exists public.prompts_pool_id_idx;

alter table public.prompts
  drop column text,
  drop column category,
  drop column pool_id;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.questions enable row level security;
revoke all on public.questions from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- prompts: column grant changed (text/category moved; question_id added so
-- clients can join to the question). Policy unchanged: today's rows only.
revoke all on public.prompts from anon, authenticated;
grant select (id, play_date, position, question_id)
  on public.prompts to anon, authenticated;

-- questions: public can read text and category (not pool_id) of a question
-- only while it is scheduled today (America/New_York).
grant select (id, text, category)
  on public.questions to anon, authenticated;

create policy "Anyone can read today's questions"
  on public.questions
  for select
  to anon, authenticated
  using (
    exists (
      select 1
      from public.prompts p
      where p.question_id = questions.id
        and p.play_date = (now() at time zone 'America/New_York')::date
    )
  );
