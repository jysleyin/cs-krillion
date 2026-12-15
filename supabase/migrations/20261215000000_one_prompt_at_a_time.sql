-- Reveal one prompt at a time, with the timer kept on the server.
--
-- Before: the public (anon) role could read today's prompts and questions, and
-- GET /api/today sent all 7 question texts at once, so a player could read the
-- whole day in DevTools before the first timer started.
--
-- After:
--   * anon/authenticated can't read prompts or questions at all; the API
--     routes read them with the service role.
--   * prompt_starts records when each device started each prompt.
--     POST /api/start reveals a prompt's text only once every earlier prompt
--     is answered or out of time, and POST /api/guess refuses guesses for a
--     prompt that wasn't started or whose time is up.
--
--   start_prompt()         start a prompt's timer (idempotent), return elapsed
--   device_prompt_state()  a device's starts and answers for one day
--   purge_guess_state()    now also deletes past starts
--
-- Elapsed times are computed with the database clock, so the server's and the
-- database's clocks never have to agree.

-- ---------------------------------------------------------------------------
-- No public access to prompts or questions
-- ---------------------------------------------------------------------------

drop policy if exists "Anyone can read today's prompts" on public.prompts;
drop policy if exists "Anyone can read today's questions" on public.questions;
revoke all on public.prompts, public.questions from anon, authenticated;

-- ---------------------------------------------------------------------------
-- prompt_starts
-- ---------------------------------------------------------------------------

create table public.prompt_starts (
  prompt_id bigint not null references public.prompts (id) on delete cascade,
  device_hash text not null check (device_hash ~ '^[0-9a-f]{64}$'),
  started_at timestamptz not null default now(),
  primary key (prompt_id, device_hash)
);

alter table public.prompt_starts enable row level security;
revoke all on public.prompt_starts from anon, authenticated;
grant select, insert, update, delete on public.prompt_starts to service_role;

-- ---------------------------------------------------------------------------
-- start_prompt
-- ---------------------------------------------------------------------------
-- Starts the timer the first time; later calls return the original start, so
-- reloading or calling again never resets the clock.

create function public.start_prompt(p_prompt_id bigint, p_device_hash text)
returns double precision -- seconds since the start
language plpgsql
set search_path = ''
as $$
declare
  v_started timestamptz;
begin
  insert into public.prompt_starts (prompt_id, device_hash)
  values (p_prompt_id, p_device_hash)
  on conflict (prompt_id, device_hash) do nothing;

  select s.started_at into v_started
  from public.prompt_starts s
  where s.prompt_id = p_prompt_id and s.device_hash = p_device_hash;

  return extract(epoch from now() - v_started);
end;
$$;

-- ---------------------------------------------------------------------------
-- device_prompt_state
-- ---------------------------------------------------------------------------
-- One row per prompt of the day: seconds since this device started it (null
-- if not started) and whether the device has an accepted answer for it.

create function public.device_prompt_state(p_device_hash text, p_play_date date)
returns table (prompt_id bigint, elapsed_seconds double precision, answered boolean)
language sql
stable
set search_path = ''
as $$
  select
    p.id,
    extract(epoch from now() - s.started_at)::double precision,
    exists (
      select 1 from public.guess_receipts r
      where r.prompt_id = p.id and r.device_hash = p_device_hash
    )
  from public.prompts p
  left join public.prompt_starts s
    on s.prompt_id = p.id and s.device_hash = p_device_hash
  where p.play_date = p_play_date;
$$;

-- ---------------------------------------------------------------------------
-- purge_guess_state: also delete past starts
-- ---------------------------------------------------------------------------

create or replace function public.purge_guess_state()
returns void
language sql
set search_path = ''
as $$
  delete from public.guess_receipts r
  using public.prompts p
  where p.id = r.prompt_id
    and p.play_date < (now() at time zone 'America/New_York')::date;

  delete from public.prompt_starts s
  using public.prompts p
  where p.id = s.prompt_id
    and p.play_date < (now() at time zone 'America/New_York')::date;

  delete from public.rate_limits
  where window_start < now() - interval '1 day';
$$;

-- ---------------------------------------------------------------------------
-- Function privileges: service_role only
-- ---------------------------------------------------------------------------

revoke all on function
  public.start_prompt(bigint, text),
  public.device_prompt_state(text, date)
from public, anon, authenticated;

grant execute on function
  public.start_prompt(bigint, text),
  public.device_prompt_state(text, date)
to service_role;
