// Applies every migration in supabase/migrations to an in-memory Postgres
// (PGlite) set up like the real project: Supabase's API roles exist, and new
// tables get NO default privileges. Then checks access rules and the guess
// functions.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");
const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const HASH_C = "c".repeat(64);

let db: PGlite;

async function as<T = Record<string, unknown>>(role: string, sql: string, params: unknown[] = []) {
  await db.exec(`set role ${role}`);
  try {
    return await db.query<T>(sql, params);
  } finally {
    await db.exec("reset role");
  }
}

async function denied(role: string, sql: string, params: unknown[] = []) {
  await expect(as(role, sql, params)).rejects.toThrow(/permission denied/);
}

beforeAll(async () => {
  db = new PGlite({ extensions: { pg_trgm } });
  await db.exec(`
    create schema extensions;
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    grant usage on schema public to anon, authenticated;
    set search_path = public, extensions;
  `);
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    await db.exec(readFileSync(path.join(MIGRATIONS, file), "utf8"));
  }
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    truncate public.answer_pools, public.questions, public.prompts, public.answers,
      public.answer_counts, public.rejected_answers, public.guess_receipts,
      public.rate_limits, public.prompt_starts restart identity cascade;

    insert into public.answer_pools (name) values ('google');                       -- pool 1
    insert into public.questions (text, category) values ('Name a language', 'CS'); -- q1
    insert into public.questions (text, category, pool_id)
      values ('Name a Google acquisition', 'Tech', 1);                              -- q2
    insert into public.prompts (play_date, position, question_id) values
      ((now() at time zone 'America/New_York')::date - 200, 1, 1),                  -- p1: earlier play of q1
      ((now() at time zone 'America/New_York')::date, 1, 1),                        -- p2: today, q1
      ((now() at time zone 'America/New_York')::date, 2, 2);                        -- p3: today, q2 (pool)
    insert into public.answers (question_id, canonical, seed_tier) values
      (1, 'JavaScript', 'student'),                                                 -- a1
      (1, 'Haskell', 'junior');                                                     -- a2
    insert into public.answers (pool_id, canonical, seed_tier) values (1, 'YouTube', 'student'); -- a3
  `);
});

type Accepted = { counted: boolean; answer_id: number; prior_count: number; prior_total: number };
const accept = (prompt: number, answer: number, hash: string) =>
  as<Accepted>("service_role", "select * from public.record_accepted_answer($1, $2, $3)", [
    prompt,
    answer,
    hash,
  ]).then((r) => r.rows[0]);

describe("record_accepted_answer", () => {
  it("counts the first guess and returns zero prior counts", async () => {
    expect(await accept(2, 1, HASH_A)).toEqual({ counted: true, answer_id: 1, prior_count: 0, prior_total: 0 });
    const r = await db.query<{ count: number }>("select count from public.answer_counts");
    expect(r.rows).toEqual([{ count: 1 }]);
  });

  it("returns prior counts from other players", async () => {
    await accept(2, 1, HASH_A);
    await accept(2, 1, HASH_B);
    expect(await accept(2, 2, HASH_C)).toEqual({ counted: true, answer_id: 2, prior_count: 0, prior_total: 2 });
    expect(await accept(2, 1, "d".repeat(64))).toMatchObject({ prior_count: 2, prior_total: 3 });
  });

  it("counts a device once per prompt, excluding its own earlier guess", async () => {
    await accept(2, 1, HASH_B);
    await accept(2, 1, HASH_A);
    // Replaying the same answer: not counted, prior excludes its own count.
    expect(await accept(2, 1, HASH_A)).toEqual({ counted: false, answer_id: 1, prior_count: 1, prior_total: 1 });
    const total = await db.query<{ n: number }>("select sum(count)::int as n from public.answer_counts");
    expect(total.rows[0].n).toBe(2);
  });

  it("locks the first answer: a later, different one returns and scores the first", async () => {
    await accept(2, 1, HASH_B);
    await accept(2, 1, HASH_A);
    // Haskell (a2) from the same device: not counted, not scored; JavaScript stands.
    expect(await accept(2, 2, HASH_A)).toEqual({ counted: false, answer_id: 1, prior_count: 1, prior_total: 1 });
    const counts = await db.query("select answer_id, count from public.answer_counts");
    expect(counts.rows).toEqual([{ answer_id: 1, count: 2 }]);
  });

  it("includes earlier days of the same question (returning prompts keep counts)", async () => {
    await accept(1, 1, HASH_A); // played 200 days ago
    await accept(1, 1, HASH_B);
    expect(await accept(2, 1, HASH_A)).toEqual({ counted: true, answer_id: 1, prior_count: 2, prior_total: 2 });
  });

  it("does not mix in counts from other questions", async () => {
    await accept(3, 3, HASH_A);
    expect(await accept(2, 1, HASH_B)).toMatchObject({ prior_total: 0 });
  });

  it("accepts pool answers for a pooled prompt", async () => {
    expect(await accept(3, 3, HASH_A)).toMatchObject({ counted: true });
  });

  it("rejects an answer from another question", async () => {
    await expect(accept(2, 3, HASH_A)).rejects.toThrow(/does not belong/);
    await expect(accept(3, 1, HASH_A)).rejects.toThrow(/does not belong/);
  });

  it("rejects an unknown prompt", async () => {
    await expect(accept(999, 1, HASH_A)).rejects.toThrow(/unknown prompt/);
  });

  it("rejects a device hash that isn't a SHA-256 hex digest", async () => {
    await expect(accept(2, 1, "raw-device-id")).rejects.toThrow(/check/);
  });
});

describe("record_rejected_answer", () => {
  it("inserts, then increments", async () => {
    const reject = (text: string) =>
      as("service_role", "select public.record_rejected_answer(2, $1)", [text]);
    await reject("Cobol");
    await reject("Cobol");
    await reject("Fortran");
    const r = await db.query("select raw_text, count, status from public.rejected_answers order by raw_text");
    expect(r.rows).toEqual([
      { raw_text: "Cobol", count: 2, status: "pending" },
      { raw_text: "Fortran", count: 1, status: "pending" },
    ]);
  });
});

describe("check_rate_limit", () => {
  const check = (key: string, limit: number) =>
    as<{ ok: boolean }>("service_role", "select public.check_rate_limit($1, $2, 60) as ok", [
      key,
      limit,
    ]).then((r) => r.rows[0].ok);

  it("allows up to the limit, then refuses", async () => {
    expect(await check("device:x", 2)).toBe(true);
    expect(await check("device:x", 2)).toBe(true);
    expect(await check("device:x", 2)).toBe(false);
  });

  it("keeps keys separate", async () => {
    await check("device:x", 1);
    expect(await check("device:y", 1)).toBe(true);
  });

  it("rejects a non-positive limit", async () => {
    await expect(check("k", 0)).rejects.toThrow(/positive/);
  });
});

const startPrompt = (prompt: number, hash: string) =>
  as<{ elapsed: number }>("service_role", "select public.start_prompt($1, $2) as elapsed", [prompt, hash]).then(
    (r) => Number(r.rows[0].elapsed),
  );
type State = { prompt_id: number; elapsed_seconds: number | null; answer_id: number | null };
const deviceDay = (hash: string) =>
  as<State>(
    "service_role",
    `select * from public.device_prompt_state($1, (now() at time zone 'America/New_York')::date)
     order by prompt_id`,
    [hash],
  ).then((r) => r.rows.map((s) => ({ ...s, prompt_id: Number(s.prompt_id) })));

describe("start_prompt", () => {
  it("starts the timer once; calling again keeps the first start", async () => {
    expect(await startPrompt(2, HASH_A)).toBeLessThan(1);
    await db.exec(`update public.prompt_starts set started_at = now() - interval '10 seconds'`);
    const elapsed = await startPrompt(2, HASH_A);
    expect(elapsed).toBeGreaterThanOrEqual(10);
    expect(elapsed).toBeLessThan(11);
    const rows = await db.query("select * from public.prompt_starts");
    expect(rows.rows).toHaveLength(1);
  });

  it("keeps devices separate", async () => {
    await startPrompt(2, HASH_A);
    await startPrompt(2, HASH_B);
    const rows = await db.query("select * from public.prompt_starts");
    expect(rows.rows).toHaveLength(2);
  });

  it("rejects a device hash that isn't a SHA-256 hex digest", async () => {
    await expect(startPrompt(2, "nope")).rejects.toThrow(/check constraint/);
  });
});

describe("device_prompt_state", () => {
  it("lists the day's prompts with this device's starts and locked answers", async () => {
    await startPrompt(2, HASH_A);
    await accept(2, 1, HASH_A);
    await accept(2, 2, HASH_A); // a later answer doesn't replace the first
    await startPrompt(3, HASH_B); // another device
    await accept(3, 3, HASH_B);
    const day = await deviceDay(HASH_A);
    expect(day.map((s) => [s.prompt_id, s.elapsed_seconds === null, s.answer_id])).toEqual([
      [2, false, 1],
      [3, true, null],
    ]);
    expect(day[0].elapsed_seconds).toBeLessThan(1);
  });
});

describe("purge_guess_state", () => {
  it("removes past receipts, starts and old counters, keeps today's", async () => {
    await accept(1, 1, HASH_A); // past prompt
    await accept(2, 1, HASH_A); // today
    await startPrompt(1, HASH_A);
    await startPrompt(2, HASH_A);
    await db.exec(`insert into public.rate_limits (key, window_start, count)
      values ('old', now() - interval '2 days', 5), ('new', now(), 1)`);
    await as("service_role", "select public.purge_guess_state()");
    const receipts = await db.query("select prompt_id from public.guess_receipts");
    expect(receipts.rows).toEqual([{ prompt_id: 2 }]);
    const starts = await db.query("select prompt_id from public.prompt_starts");
    expect(starts.rows).toEqual([{ prompt_id: 2 }]);
    const limits = await db.query("select key from public.rate_limits");
    expect(limits.rows).toEqual([{ key: "new" }]);
  });
});

describe("access rules", () => {
  const PRIVATE = [
    "answers",
    "answer_counts",
    "rejected_answers",
    "answer_pools",
    "guess_receipts",
    "rate_limits",
    "prompt_starts",
    // Question text is revealed one prompt at a time by POST /api/start,
    // so even today's prompts and questions are server-only.
    "prompts",
    "questions",
  ];

  for (const role of ["anon", "authenticated"]) {
    it(`${role} cannot read private tables`, async () => {
      for (const t of PRIVATE) await denied(role, `select count(*) from public.${t}`);
    });

    it(`${role} cannot call the guess functions`, async () => {
      await denied(role, "select * from public.record_accepted_answer(2, 1, $1)", [HASH_A]);
      await denied(role, "select public.record_rejected_answer(2, 'x')");
      await denied(role, "select public.check_rate_limit('k', 5, 60)");
      await denied(role, "select public.purge_guess_state()");
      await denied(role, "select public.start_prompt(2, $1)", [HASH_A]);
      await denied(role, "select * from public.device_prompt_state($1, current_date)", [HASH_A]);
    });

    it(`${role} cannot read even today's question text`, async () => {
      await denied(role, "select id, play_date, position, question_id from public.prompts");
      await denied(role, "select id, text, category from public.questions");
    });
  }

  it("allows any seed tier, Too Clever included", async () => {
    const r = await as<{ seed_tier: string }>(
      "service_role",
      "insert into public.answers (question_id, canonical, seed_tier) values (1, 'Brainfuck', 'too_clever') returning seed_tier",
    );
    expect(r.rows[0].seed_tier).toBe("too_clever");
  });

  it("service_role can read and write every table", async () => {
    for (const t of PRIVATE) {
      await expect(as("service_role", `select * from public.${t}`)).resolves.toBeDefined();
    }
  });
});
