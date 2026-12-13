// Import validated content into the database. Safe to run any number of
// times: everything is matched before it is created, so a second run with
// the same file changes nothing.
//
//   pool      matched by name
//   question  matched by exact text (questions.text is unique)
//   answer    matched by normalized canonical name within its question/pool;
//             new aliases are added, existing ones are never removed
//   prompt    matched by (date, position)
//
// Nothing is ever deleted: answers carry play counts.
// Each entry is checked before anything is written; an entry with an error
// is skipped entirely.

import { normalize } from "@/lib/game/normalize";
import type { SeedTier } from "@/lib/game/tiers";
import type { ContentAnswer, ContentPrompt } from "./parse";

/** Prompts may repeat a question only this many days apart (~6 months). */
export const COOLDOWN_DAYS = 183;

export type Owner = { questionId: number } | { poolId: number };

export interface StoredQuestion {
  id: number;
  text: string;
  category: string;
  poolId: number | null;
}

export interface StoredAnswer {
  id: number;
  canonical: string;
  aliases: string[];
  seedTier: SeedTier;
}

export interface StoredPrompt {
  id: number;
  playDate: string;
  position: number;
  questionId: number;
}

export interface SeedStore {
  findPool(name: string): Promise<number | null>;
  createPool(name: string): Promise<number>;
  findQuestion(text: string): Promise<StoredQuestion | null>;
  createQuestion(q: Omit<StoredQuestion, "id">): Promise<number>;
  updateQuestionCategory(id: number, category: string): Promise<void>;
  listAnswers(owner: Owner): Promise<StoredAnswer[]>;
  createAnswer(owner: Owner, a: Omit<StoredAnswer, "id">): Promise<number>;
  updateAnswer(id: number, a: Pick<StoredAnswer, "aliases" | "seedTier">): Promise<void>;
  promptsForQuestion(questionId: number): Promise<StoredPrompt[]>;
  promptAt(date: string, position: number): Promise<StoredPrompt | null>;
  createPrompt(p: Omit<StoredPrompt, "id">): Promise<number>;
}

export interface EntryReport {
  index: number;
  label: string; // "2027-01-04 #1 Name a programming language"
  status: "imported" | "unchanged" | "error";
  changes: string[];
  warnings: string[];
  error?: string;
}

export interface ImportReport {
  entries: EntryReport[];
  errorCount: number;
  changeCount: number;
}

export async function importContent(
  prompts: ContentPrompt[],
  store: SeedStore,
  opts: { today: string },
): Promise<ImportReport> {
  const entries: EntryReport[] = [];
  for (const p of prompts) entries.push(await importEntry(p, store, opts.today));
  return {
    entries,
    errorCount: entries.filter((e) => e.status === "error").length,
    changeCount: entries.reduce((n, e) => n + e.changes.length, 0),
  };
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
}

async function importEntry(p: ContentPrompt, store: SeedStore, today: string): Promise<EntryReport> {
  const report: EntryReport = {
    index: p.index,
    label: `${p.date} #${p.position} ${p.text}`,
    status: "unchanged",
    changes: [],
    warnings: [],
  };
  const fail = (error: string): EntryReport => ({ ...report, status: "error", error, changes: [] });

  // ---- Checks (no writes) -------------------------------------------------
  const question = await store.findQuestion(p.text);
  const slot = await store.promptAt(p.date, p.position);

  if (slot && slot.questionId !== question?.id) {
    return fail(`${p.date} position ${p.position} is already taken by another question (prompt ${slot.id}).`);
  }
  const alreadyScheduled = slot !== null;

  if (!alreadyScheduled && p.date < today) {
    return fail(`${p.date} is in the past; only today or later can be scheduled.`);
  }

  if (question && !alreadyScheduled) {
    const others = await store.promptsForQuestion(question.id);
    const sameDay = others.find((o) => o.playDate === p.date);
    if (sameDay) {
      return fail(`This question is already on ${p.date} at position ${sameDay.position}.`);
    }
    const tooClose = others.find((o) => Math.abs(daysBetween(o.playDate, p.date)) < COOLDOWN_DAYS);
    if (tooClose) {
      return fail(
        `This question is also scheduled on ${tooClose.playDate}; repeats must be at least ${COOLDOWN_DAYS} days apart.`,
      );
    }
  }

  let poolId: number | null = question?.poolId ?? null;
  if (p.pool !== null) {
    const existingPool = await store.findPool(p.pool);
    if (question && question.poolId !== (existingPool ?? -1)) {
      return fail(
        question.poolId === null
          ? `The question exists without a pool; it can't be moved into pool "${p.pool}" here.`
          : `The question already uses a different pool; it can't be moved to "${p.pool}" here.`,
      );
    }
    poolId = existingPool;
  }

  if (!question && p.answers.length === 0 && poolId === null) {
    return fail("A new question needs at least one answer.");
  }

  // ---- Writes -------------------------------------------------------------
  if (p.pool !== null && poolId === null) {
    poolId = await store.createPool(p.pool);
    report.changes.push(`created pool "${p.pool}"`);
  }

  let questionId: number;
  if (question) {
    questionId = question.id;
    if (question.category !== p.category) {
      await store.updateQuestionCategory(questionId, p.category);
      report.changes.push(`category "${question.category}" → "${p.category}"`);
    }
  } else {
    questionId = await store.createQuestion({ text: p.text, category: p.category, poolId });
    report.changes.push("created question");
  }

  // A pooled question keeps its answers in the pool only.
  const owner: Owner = poolId !== null ? { poolId } : { questionId };
  await reconcileAnswers(p.answers, owner, store, report);

  if (!alreadyScheduled) {
    await store.createPrompt({ playDate: p.date, position: p.position, questionId });
    report.changes.push(`scheduled for ${p.date} position ${p.position}`);
  }

  if (report.changes.length > 0) report.status = "imported";
  return report;
}

async function reconcileAnswers(
  answers: ContentAnswer[],
  owner: Owner,
  store: SeedStore,
  report: EntryReport,
): Promise<void> {
  if (answers.length === 0) return;
  const existing = await store.listAnswers(owner);

  // Every normalized name already taken, by answer id.
  const nameOwner = new Map<string, number>();
  for (const e of existing) {
    for (const name of [e.canonical, ...e.aliases]) {
      const k = normalize(name);
      if (k && !nameOwner.has(k)) nameOwner.set(k, e.id);
    }
  }
  const byCanonical = new Map(existing.map((e) => [normalize(e.canonical), e]));

  let added = 0;
  for (const a of answers) {
    const match = byCanonical.get(normalize(a.canonical));
    const ownId = match?.id;

    // Keep only aliases that aren't already used by a different answer.
    const freshAliases: string[] = [];
    for (const alias of a.aliases) {
      const k = normalize(alias);
      const taken = nameOwner.get(k);
      if (taken !== undefined && taken !== ownId) {
        report.warnings.push(`alias "${alias}" for "${a.canonical}" is already used by another answer; skipped.`);
        continue;
      }
      if (taken === undefined) freshAliases.push(alias);
    }

    if (!match) {
      const canonicalTaken = nameOwner.get(normalize(a.canonical));
      if (canonicalTaken !== undefined) {
        report.warnings.push(`"${a.canonical}" is already an alias of another answer; skipped.`);
        continue;
      }
      const id = await store.createAnswer(owner, {
        canonical: a.canonical,
        aliases: freshAliases,
        seedTier: a.seedTier,
      });
      for (const name of [a.canonical, ...freshAliases]) nameOwner.set(normalize(name), id);
      added++;
      continue;
    }

    const tierChanged = match.seedTier !== a.seedTier;
    if (freshAliases.length > 0 || tierChanged) {
      await store.updateAnswer(match.id, {
        aliases: [...match.aliases, ...freshAliases],
        seedTier: a.seedTier,
      });
      for (const alias of freshAliases) nameOwner.set(normalize(alias), match.id);
      if (freshAliases.length > 0) {
        report.changes.push(`"${match.canonical}": added aliases ${freshAliases.map((x) => `"${x}"`).join(", ")}`);
      }
      if (tierChanged) {
        report.changes.push(`"${match.canonical}": seed tier ${match.seedTier} → ${a.seedTier}`);
      }
    }
  }
  if (added > 0) report.changes.push(`added ${added} answer${added === 1 ? "" : "s"}`);
}

// ---------------------------------------------------------------------------
// In-memory store (tests) and dry-run wrapper
// ---------------------------------------------------------------------------

export class InMemorySeedStore implements SeedStore {
  pools: { id: number; name: string }[] = [];
  questions: StoredQuestion[] = [];
  answers: (StoredAnswer & { questionId: number | null; poolId: number | null })[] = [];
  prompts: StoredPrompt[] = [];
  private nextId = 1;

  async findPool(name: string) {
    return this.pools.find((p) => p.name === name)?.id ?? null;
  }
  async createPool(name: string) {
    if (this.pools.some((p) => p.name === name)) throw new Error(`duplicate pool ${name}`);
    const id = this.nextId++;
    this.pools.push({ id, name });
    return id;
  }
  async findQuestion(text: string) {
    const q = this.questions.find((x) => x.text === text);
    return q ? { ...q } : null;
  }
  async createQuestion(q: Omit<StoredQuestion, "id">) {
    if (this.questions.some((x) => x.text === q.text)) throw new Error(`duplicate question ${q.text}`);
    const id = this.nextId++;
    this.questions.push({ id, ...q });
    return id;
  }
  async updateQuestionCategory(id: number, category: string) {
    this.questions.find((q) => q.id === id)!.category = category;
  }
  async listAnswers(owner: Owner) {
    return this.answers
      .filter((a) => ("poolId" in owner ? a.poolId === owner.poolId : a.questionId === owner.questionId))
      .map(({ id, canonical, aliases, seedTier }) => ({ id, canonical, aliases: [...aliases], seedTier }));
  }
  async createAnswer(owner: Owner, a: Omit<StoredAnswer, "id">) {
    const questionId = "questionId" in owner ? owner.questionId : null;
    const poolId = "poolId" in owner ? owner.poolId : null;
    // Mirrors the database's unique index on (owner, lower(canonical)).
    if (
      this.answers.some(
        (x) => x.questionId === questionId && x.poolId === poolId &&
          x.canonical.toLowerCase() === a.canonical.toLowerCase(),
      )
    ) {
      throw new Error(`duplicate answer ${a.canonical}`);
    }
    const id = this.nextId++;
    this.answers.push({ id, questionId, poolId, ...a, aliases: [...a.aliases] });
    return id;
  }
  async updateAnswer(id: number, a: Pick<StoredAnswer, "aliases" | "seedTier">) {
    const row = this.answers.find((x) => x.id === id)!;
    row.aliases = [...a.aliases];
    row.seedTier = a.seedTier;
  }
  async promptsForQuestion(questionId: number) {
    return this.prompts.filter((p) => p.questionId === questionId).map((p) => ({ ...p }));
  }
  async promptAt(date: string, position: number) {
    const p = this.prompts.find((x) => x.playDate === date && x.position === position);
    return p ? { ...p } : null;
  }
  async createPrompt(p: Omit<StoredPrompt, "id">) {
    if (this.prompts.some((x) => x.playDate === p.playDate && x.position === p.position)) {
      throw new Error(`duplicate prompt ${p.playDate}#${p.position}`);
    }
    const id = this.nextId++;
    this.prompts.push({ id, ...p });
    return id;
  }
}

/**
 * Reads from a real store; writes go to an in-memory layer on top, so a dry
 * run reports exactly what a real run would do without changing anything.
 * New rows get negative ids.
 */
export class DryRunSeedStore implements SeedStore {
  private overlay = new InMemorySeedStore();
  private nextId = -1;
  private updatedQuestions = new Map<number, string>(); // id → category
  private updatedAnswers = new Map<number, Pick<StoredAnswer, "aliases" | "seedTier">>();

  constructor(private readonly base: SeedStore) {}

  private fake<T extends { id: number }>(rows: T[]): T {
    const row = rows[rows.length - 1];
    row.id = this.nextId--;
    return row;
  }

  async findPool(name: string) {
    return (await this.overlay.findPool(name)) ?? this.base.findPool(name);
  }
  async createPool(name: string) {
    await this.overlay.createPool(name);
    return this.fake(this.overlay.pools).id;
  }
  async findQuestion(text: string) {
    const q = (await this.overlay.findQuestion(text)) ?? (await this.base.findQuestion(text));
    if (q && this.updatedQuestions.has(q.id)) q.category = this.updatedQuestions.get(q.id)!;
    return q;
  }
  async createQuestion(q: Omit<StoredQuestion, "id">) {
    await this.overlay.createQuestion(q);
    return this.fake(this.overlay.questions).id;
  }
  async updateQuestionCategory(id: number, category: string) {
    if (id < 0) await this.overlay.updateQuestionCategory(id, category);
    else this.updatedQuestions.set(id, category);
  }
  async listAnswers(owner: Owner) {
    const ownerId = "poolId" in owner ? owner.poolId : owner.questionId;
    const real = ownerId > 0 ? await this.base.listAnswers(owner) : [];
    const patched = real.map((a) => ({ ...a, ...(this.updatedAnswers.get(a.id) ?? {}) }));
    return [...patched, ...(await this.overlay.listAnswers(owner))];
  }
  async createAnswer(owner: Owner, a: Omit<StoredAnswer, "id">) {
    await this.overlay.createAnswer(owner, a);
    return this.fake(this.overlay.answers).id;
  }
  async updateAnswer(id: number, a: Pick<StoredAnswer, "aliases" | "seedTier">) {
    if (id < 0) await this.overlay.updateAnswer(id, a);
    else this.updatedAnswers.set(id, { aliases: [...a.aliases], seedTier: a.seedTier });
  }
  async promptsForQuestion(questionId: number) {
    const real = questionId > 0 ? await this.base.promptsForQuestion(questionId) : [];
    return [...real, ...(await this.overlay.promptsForQuestion(questionId))];
  }
  async promptAt(date: string, position: number) {
    return (await this.overlay.promptAt(date, position)) ?? this.base.promptAt(date, position);
  }
  async createPrompt(p: Omit<StoredPrompt, "id">) {
    await this.overlay.createPrompt(p);
    return this.fake(this.overlay.prompts).id;
  }
}
