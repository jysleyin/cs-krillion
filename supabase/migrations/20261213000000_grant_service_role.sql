-- Give the server (service_role) explicit access to every table.
--
-- Why: newer Supabase projects grant no privileges on new public tables by
-- default, to any API role. RLS bypass alone is not enough: service_role
-- still needs table privileges. Without these grants, server code got
-- "permission denied" on every table.
--
-- anon/authenticated access is unchanged (only the column grants on today's
-- prompts and questions from earlier migrations).
--
-- Every future migration that creates a table must grant service_role
-- access to it explicitly, the same way.

grant usage on schema public to service_role;

grant select, insert, update, delete on
  public.answer_pools,
  public.questions,
  public.prompts,
  public.answers,
  public.answer_counts,
  public.rejected_answers
to service_role;

-- Identity columns: needed to insert rows.
grant usage, select on all sequences in schema public to service_role;

-- Enum types used by the tables.
grant usage on type public.tier, public.review_status to service_role;
