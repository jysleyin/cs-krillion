-- Server-side support for POST /api/guess.
--
--   guess_receipts            one row per (daily prompt, device): each device
--                             is counted at most once per prompt, so replaying
--                             a guess can't inflate counts. Device IDs are
--                             stored as SHA-256 hashes. Purged after the day.
--   rate_limits               fixed-window request counters (device and IP).
--   record_accepted_answer()  count a guess atomically, return prior counts
--   record_rejected_answer()  log an unmatched guess
--   check_rate_limit()        increment a counter, say whether under limit
--   purge_guess_state()       delete old receipts and counters (nightly job)
--
-- Only service_role can use any of this.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.guess_receipts (
  prompt_id bigint not null references public.prompts (id) on delete cascade,
  device_hash text not null check (device_hash ~ '^[0-9a-f]{64}$'),
  answer_id bigint not null references public.answers (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (prompt_id, device_hash)
);

create table public.rate_limits (
  key text not null check (length(key) between 1 and 200),
  window_start timestamptz not null,
  count integer not null default 0 check (count >= 0),
  primary key (key, window_start)
);

create index rate_limits_window_start_idx on public.rate_limits (window_start);

alter table public.guess_receipts enable row level security;
alter table public.rate_limits enable row level security;

revoke all on public.guess_receipts, public.rate_limits from anon, authenticated;
grant select, insert, update, delete on public.guess_receipts, public.rate_limits to service_role;

-- ---------------------------------------------------------------------------
-- record_accepted_answer
-- ---------------------------------------------------------------------------
-- Counts the guess (unless this device was already counted for this prompt)
-- and returns the question's history BEFORE this device's contribution:
--   prior_count = times this answer was given, prior_total = accepted plays,
-- summed over every day the question has been played. Scoring against prior
-- counts gives the first player the seed tier.

create function public.record_accepted_answer(
  p_prompt_id bigint,
  p_answer_id bigint,
  p_device_hash text
)
returns table (counted boolean, prior_count integer, prior_total integer)
language plpgsql
set search_path = ''
as $$
declare
  v_question_id bigint;
  v_pool_id bigint;
  v_previous_answer bigint;
  v_counted boolean;
  v_count integer;
  v_total integer;
begin
  select p.question_id, q.pool_id
    into v_question_id, v_pool_id
  from public.prompts p
  join public.questions q on q.id = p.question_id
  where p.id = p_prompt_id;

  if v_question_id is null then
    raise exception 'unknown prompt %', p_prompt_id using errcode = 'P0002';
  end if;

  -- The answer must belong to this prompt's question or its pool.
  if not exists (
    select 1 from public.answers a
    where a.id = p_answer_id
      and (a.question_id = v_question_id or (v_pool_id is not null and a.pool_id = v_pool_id))
  ) then
    raise exception 'answer % does not belong to prompt %', p_answer_id, p_prompt_id
      using errcode = '22023';
  end if;

  insert into public.guess_receipts (prompt_id, device_hash, answer_id)
  values (p_prompt_id, p_device_hash, p_answer_id)
  on conflict (prompt_id, device_hash) do nothing;
  v_counted := found;

  if v_counted then
    insert into public.answer_counts (prompt_id, answer_id, count)
    values (p_prompt_id, p_answer_id, 1)
    on conflict (prompt_id, answer_id)
      do update set count = public.answer_counts.count + 1;
  else
    select r.answer_id into v_previous_answer
    from public.guess_receipts r
    where r.prompt_id = p_prompt_id and r.device_hash = p_device_hash;
  end if;

  select
    coalesce(sum(c.count) filter (where c.answer_id = p_answer_id), 0)::integer,
    coalesce(sum(c.count), 0)::integer
    into v_count, v_total
  from public.answer_counts c
  join public.prompts p on p.id = c.prompt_id
  where p.question_id = v_question_id;

  -- Remove this device's own counted contribution to get "prior" counts.
  v_total := v_total - 1;
  if v_counted or v_previous_answer = p_answer_id then
    v_count := v_count - 1;
  end if;

  counted := v_counted;
  prior_count := greatest(v_count, 0);
  prior_total := greatest(v_total, 0);
  return next;
end;
$$;

-- ---------------------------------------------------------------------------
-- record_rejected_answer
-- ---------------------------------------------------------------------------

create function public.record_rejected_answer(p_prompt_id bigint, p_raw_text text)
returns void
language sql
set search_path = ''
as $$
  insert into public.rejected_answers (prompt_id, raw_text)
  values (p_prompt_id, p_raw_text)
  on conflict (prompt_id, raw_text)
    do update set count = public.rejected_answers.count + 1;
$$;

-- ---------------------------------------------------------------------------
-- check_rate_limit
-- ---------------------------------------------------------------------------
-- Fixed window: increments the counter for the current window and returns
-- true while the count is within the limit.

create function public.check_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_window timestamptz;
  v_count integer;
begin
  if p_limit < 1 or p_window_seconds < 1 then
    raise exception 'limit and window must be positive' using errcode = '22023';
  end if;

  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  insert into public.rate_limits (key, window_start, count)
  values (p_key, v_window, 1)
  on conflict (key, window_start)
    do update set count = public.rate_limits.count + 1
  returning count into v_count;

  return v_count <= p_limit;
end;
$$;

-- ---------------------------------------------------------------------------
-- purge_guess_state (for the nightly job)
-- ---------------------------------------------------------------------------
-- Receipts are only needed while a prompt is playable (its New York day);
-- rate-limit counters only for their window.

create function public.purge_guess_state()
returns void
language sql
set search_path = ''
as $$
  delete from public.guess_receipts r
  using public.prompts p
  where p.id = r.prompt_id
    and p.play_date < (now() at time zone 'America/New_York')::date;

  delete from public.rate_limits
  where window_start < now() - interval '1 day';
$$;

-- ---------------------------------------------------------------------------
-- Function privileges: service_role only
-- ---------------------------------------------------------------------------

revoke all on function
  public.record_accepted_answer(bigint, bigint, text),
  public.record_rejected_answer(bigint, text),
  public.check_rate_limit(text, integer, integer),
  public.purge_guess_state()
from public, anon, authenticated;

grant execute on function
  public.record_accepted_answer(bigint, bigint, text),
  public.record_rejected_answer(bigint, text),
  public.check_rate_limit(text, integer, integer),
  public.purge_guess_state()
to service_role;
