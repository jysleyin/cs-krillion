-- Lock each device's first accepted answer per prompt.
--
-- Before: a device's second, different accepted answer wasn't counted, but it
-- was still scored and its tier returned, so calling POST /api/guess directly
-- could rate every answer and reveal which one was rarest.
--
-- After:
--   record_accepted_answer()  returns the answer that stands (the device's
--                             first) and scores that one, never the new one,
--                             so even two racing requests can't rate two
--   device_prompt_state()     returns the locked answer id instead of a flag,
--                             so POST /api/guess can answer a locked device
--                             without checking (or revealing) its new text
--
-- Both change their return type, so they are dropped and recreated.

drop function public.record_accepted_answer(bigint, bigint, text);

create function public.record_accepted_answer(
  p_prompt_id bigint,
  p_answer_id bigint,
  p_device_hash text
)
returns table (counted boolean, answer_id bigint, prior_count integer, prior_total integer)
language plpgsql
set search_path = ''
as $$
-- The output column answer_id shares its name with table columns; in SQL
-- statements the name means the column.
#variable_conflict use_column
declare
  v_question_id bigint;
  v_pool_id bigint;
  v_answer bigint;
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
  end if;

  -- The answer that stands: the one on the device's receipt (its first).
  select r.answer_id into v_answer
  from public.guess_receipts r
  where r.prompt_id = p_prompt_id and r.device_hash = p_device_hash;

  select
    coalesce(sum(c.count) filter (where c.answer_id = v_answer), 0)::integer,
    coalesce(sum(c.count), 0)::integer
    into v_count, v_total
  from public.answer_counts c
  join public.prompts p on p.id = c.prompt_id
  where p.question_id = v_question_id;

  -- Remove this device's own counted answer to get "prior" counts.
  counted := v_counted;
  answer_id := v_answer;
  prior_count := greatest(v_count - 1, 0);
  prior_total := greatest(v_total - 1, 0);
  return next;
end;
$$;

drop function public.device_prompt_state(text, date);

-- One row per prompt of the day: seconds since this device started it (null
-- if not started) and the device's locked answer (null if none yet).
create function public.device_prompt_state(p_device_hash text, p_play_date date)
returns table (prompt_id bigint, elapsed_seconds double precision, answer_id bigint)
language sql
stable
set search_path = ''
as $$
  select
    p.id,
    extract(epoch from now() - s.started_at)::double precision,
    r.answer_id
  from public.prompts p
  left join public.prompt_starts s
    on s.prompt_id = p.id and s.device_hash = p_device_hash
  left join public.guess_receipts r
    on r.prompt_id = p.id and r.device_hash = p_device_hash
  where p.play_date = p_play_date;
$$;

revoke all on function
  public.record_accepted_answer(bigint, bigint, text),
  public.device_prompt_state(text, date)
from public, anon, authenticated;

grant execute on function
  public.record_accepted_answer(bigint, bigint, text),
  public.device_prompt_state(text, date)
to service_role;
