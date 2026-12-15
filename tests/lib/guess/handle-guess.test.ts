import { beforeEach, describe, expect, it } from "vitest";
import type { AnswerEntry } from "@/lib/game/match";
import { GUESS_GRACE_SECONDS, PROMPT_SECONDS } from "@/lib/game/timer";
import {
  handleGuess,
  MAX_GUESS_LENGTH,
  RATE_LIMITS,
  sha256Hex,
  validateGuess,
  type GuessContext,
  type GuessStore,
  type PromptInfo,
} from "@/lib/guess/handle-guess";

const NOW = new Date("2026-12-13T17:00:00Z"); // 2026-12-13 in New York
const TODAY = "2026-12-13";
const DEVICE = "8f14e45f-ceea-4e7a-9b2c-6f1d3c2a1b00";
const OTHER_DEVICE = "0b7c1e2a-3d4f-4a5b-8c6d-7e8f9a0b1c2d";

/** In-memory store with the same semantics as the SQL functions. */
class FakeStore implements GuessStore {
  prompts = new Map<number, PromptInfo>();
  answers: (AnswerEntry & { questionId?: number; poolId?: number })[] = [];
  counts = new Map<string, number>(); // `${promptId}:${answerId}`
  receipts = new Map<string, number>(); // `${promptId}:${deviceHash}` → answerId
  rejected = new Map<string, number>(); // `${promptId}:${raw}`
  rateCounts = new Map<string, number>();
  calls: string[] = [];
  /** `${promptId}:${deviceHash}` → seconds since the device started the prompt */
  elapsed = new Map<string, number>();
  /** Elapsed seconds for prompts not in `elapsed`; null = not started. */
  defaultElapsed: number | null = 1;

  async getDeviceDay(deviceHash: string, playDate: string) {
    return [...this.prompts.values()]
      .filter((p) => p.playDate === playDate)
      .map((p) => ({
        promptId: p.id,
        elapsedSeconds: this.elapsed.get(`${p.id}:${deviceHash}`) ?? this.defaultElapsed,
        answerId: this.receipts.get(`${p.id}:${deviceHash}`) ?? null,
      }));
  }

  async checkRateLimit(key: string, limit: number) {
    this.calls.push(`rate:${key.split(":")[0]}`);
    const n = (this.rateCounts.get(key) ?? 0) + 1;
    this.rateCounts.set(key, n);
    return n <= limit;
  }
  async getPrompt(id: number) {
    return this.prompts.get(id) ?? null;
  }
  async getAnswers(questionId: number, poolId: number | null) {
    return this.answers.filter(
      (a) => a.questionId === questionId || (poolId !== null && a.poolId === poolId),
    );
  }
  async recordAccepted(promptId: number, answerId: number, deviceHash: string) {
    this.calls.push(`accept:${answerId}`);
    const rkey = `${promptId}:${deviceHash}`;
    const counted = !this.receipts.has(rkey);
    if (counted) {
      this.receipts.set(rkey, answerId);
      const ckey = `${promptId}:${answerId}`;
      this.counts.set(ckey, (this.counts.get(ckey) ?? 0) + 1);
    }
    // The answer that stands is the one on the receipt (the device's first).
    const locked = this.receipts.get(rkey)!;
    const questionId = this.prompts.get(promptId)!.questionId;
    let count = 0;
    let total = 0;
    for (const [key, n] of this.counts) {
      const [pid, aid] = key.split(":").map(Number);
      if (this.prompts.get(pid)?.questionId !== questionId) continue;
      total += n;
      if (aid === locked) count += n;
    }
    return { counted, answerId: locked, priorCount: Math.max(count - 1, 0), priorTotal: Math.max(total - 1, 0) };
  }
  async recordRejected(promptId: number, raw: string) {
    const key = `${promptId}:${raw}`;
    this.rejected.set(key, (this.rejected.get(key) ?? 0) + 1);
  }
}

let store: FakeStore;
let ctx: GuessContext;

beforeEach(() => {
  store = new FakeStore();
  store.prompts.set(1, { id: 1, playDate: TODAY, questionId: 10, poolId: null });
  store.prompts.set(2, { id: 2, playDate: "2026-12-12", questionId: 11, poolId: null });
  store.prompts.set(3, { id: 3, playDate: TODAY, questionId: 12, poolId: 5 });
  store.answers = [
    { id: 100, questionId: 10, canonical: "JavaScript", aliases: ["JS"], seedTier: "student" },
    { id: 101, questionId: 10, canonical: "Haskell", aliases: [], seedTier: "junior" },
    { id: 102, questionId: 10, canonical: "Brainfuck", aliases: ["BF"], seedTier: "edge_case" },
    { id: 200, poolId: 5, canonical: "YouTube", aliases: ["yt"], seedTier: "student" },
  ];
  ctx = { store, ip: "203.0.113.7", now: NOW, hash: sha256Hex };
});

const guess = (text: string, promptId = 1, deviceId = DEVICE) =>
  handleGuess({ promptId, text, deviceId }, ctx);

describe("validateGuess", () => {
  it.each([
    [null, "object"],
    [[], "object"],
    ["text", "object"],
    [{ promptId: "1", text: "x", deviceId: DEVICE }, "promptId"],
    [{ promptId: 0, text: "x", deviceId: DEVICE }, "promptId"],
    [{ promptId: 1.5, text: "x", deviceId: DEVICE }, "promptId"],
    [{ promptId: 1, text: 42, deviceId: DEVICE }, "text"],
    [{ promptId: 1, text: "x".repeat(MAX_GUESS_LENGTH + 1), deviceId: DEVICE }, "at most"],
    [{ promptId: 1, text: "x", deviceId: "not-a-uuid" }, "deviceId"],
    [{ promptId: 1, text: "x" }, "deviceId"],
  ])("rejects %j", (body, message) => {
    const result = validateGuess(body);
    expect(typeof result).toBe("string");
    expect(result).toContain(message);
  });

  it("accepts a valid body and lowercases the device ID", () => {
    expect(validateGuess({ promptId: 1, text: "JS", deviceId: DEVICE.toUpperCase() })).toEqual({
      promptId: 1,
      text: "JS",
      deviceId: DEVICE,
    });
  });

  it("allows text of exactly the maximum length", () => {
    const body = { promptId: 1, text: "x".repeat(MAX_GUESS_LENGTH), deviceId: DEVICE };
    expect(typeof validateGuess(body)).toBe("object");
  });
});

describe("handleGuess", () => {
  it("returns 400 for an invalid body without touching the store", async () => {
    const r = await handleGuess({ promptId: 1 }, ctx);
    expect(r.status).toBe(400);
    expect(store.calls).toEqual([]);
  });

  it("accepts an exact answer and returns its tier and points", async () => {
    const r = await guess("JavaScript");
    expect(r).toEqual({
      status: 200,
      body: { accepted: true, answerId: 100, canonical: "JavaScript", tier: "student", points: 10 },
    });
    expect(store.counts.get("1:100")).toBe(1);
  });

  it("accepts aliases and typos", async () => {
    expect((await guess("js")).body).toMatchObject({ accepted: true, canonical: "JavaScript" });
    expect((await guess("Haskel", 1, OTHER_DEVICE)).body).toMatchObject({
      accepted: true,
      canonical: "Haskell",
    });
  });

  it("gives the first player of a rare answer its seed tier", async () => {
    expect((await guess("BF")).body).toMatchObject({ tier: "edge_case", points: 100 });
  });

  it("uses pool answers for pooled prompts", async () => {
    expect((await guess("yt", 3)).body).toMatchObject({ accepted: true, answerId: 200 });
  });

  it("rejects a wrong answer and logs the trimmed raw text", async () => {
    const r = await guess("  Cobol  ");
    expect(r).toEqual({ status: 200, body: { accepted: false } });
    expect(store.rejected.get("1:Cobol")).toBe(1);
    await guess("Cobol", 1, OTHER_DEVICE);
    expect(store.rejected.get("1:Cobol")).toBe(2);
  });

  it("offers a suggestion for a partial answer, still logs it, and doesn't count it", async () => {
    const r = await guess("Brain");
    expect(r).toEqual({ status: 200, body: { accepted: false, suggestion: "Brainfuck" } });
    expect(store.rejected.get("1:Brain")).toBe(1);
    expect(store.counts.size).toBe(0);
  });

  it("accepts the suggested answer when the player confirms it", async () => {
    expect((await guess("Brainfuck")).body).toMatchObject({ accepted: true, answerId: 102 });
  });

  it("doesn't suggest for a short or unrelated guess", async () => {
    expect((await guess("Java")).body).toEqual({ accepted: false }); // 4 of 10 letters: too little
    expect((await guess("Cobol")).body).toEqual({ accepted: false });
  });

  it("does not log empty or symbol-only guesses", async () => {
    for (const text of ["", "   ", "???"]) {
      expect((await guess(text)).body).toEqual({ accepted: false });
    }
    expect(store.rejected.size).toBe(0);
  });

  it("counts a device only once per prompt", async () => {
    await guess("JavaScript");
    const replay = await guess("JavaScript");
    expect(replay.body).toMatchObject({ accepted: true, tier: "student" });
    expect(store.counts.get("1:100")).toBe(1);
  });

  describe("locking the first accepted answer", () => {
    const JS_RESULT = { accepted: true, answerId: 100, canonical: "JavaScript", tier: "student", points: 10 };

    it("returns the first answer for a later, different answer, without rating it", async () => {
      await guess("JavaScript");
      expect((await guess("Brainfuck")).body).toEqual(JS_RESULT); // not edge_case
      expect(store.counts.get("1:102")).toBeUndefined();
    });

    it("doesn't check a locked device's new text at all (no testing answers)", async () => {
      await guess("JavaScript");
      store.calls = [];
      // Wrong, partial and right answers all get the same reply.
      for (const text of ["Cobol", "Brain", "Haskell"]) {
        expect((await guess(text)).body).toEqual(JS_RESULT);
      }
      expect(store.rejected.size).toBe(0); // not logged as rejected
      expect(store.calls.filter((c) => c.startsWith("accept:"))).toEqual(["accept:100", "accept:100", "accept:100"]);
    });

    it("keeps the lock per prompt and per device", async () => {
      await guess("JavaScript");
      expect((await guess("yt", 3)).body).toMatchObject({ answerId: 200 }); // another prompt
      expect((await guess("BF", 1, OTHER_DEVICE)).body).toMatchObject({ answerId: 102, tier: "edge_case" });
    });

    it("scores the stored answer when another request won a race", async () => {
      await guess("JavaScript");
      // This request read the device's state before the first was recorded.
      const real = store.getDeviceDay.bind(store);
      store.getDeviceDay = async (h, d) => (await real(h, d)).map((s) => ({ ...s, answerId: null }));
      expect((await guess("BF")).body).toEqual(JS_RESULT);
    });
  });

  it("scores against prior counts from other players", async () => {
    // 60 other devices answer JavaScript first.
    for (let i = 0; i < 60; i++) {
      const id = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
      await guess("JavaScript", 1, id);
    }
    // Haskell: prior count 0 of 60 → (0 + 6) / 260 ≈ 2.3% → Junior
    expect((await guess("Haskell")).body).toMatchObject({ tier: "junior", points: 60 });
  });

  it("returns 404 for an unknown prompt", async () => {
    expect((await guess("JavaScript", 999)).status).toBe(404);
  });

  it("returns 403 for a prompt from another day, without logging", async () => {
    const r = await guess("anything", 2);
    expect(r.status).toBe(403);
    expect(store.rejected.size).toBe(0);
  });

  it("uses the New York date, not UTC", async () => {
    // 03:00 UTC on Dec 14 is still Dec 13 in New York.
    ctx.now = new Date("2026-12-14T03:00:00Z");
    expect((await guess("JavaScript")).status).toBe(200);
    ctx.now = new Date("2026-12-14T05:00:00Z");
    expect((await guess("JavaScript")).status).toBe(403);
  });

  describe("server-side timer", () => {
    it("refuses a guess for a prompt the device hasn't started", async () => {
      store.defaultElapsed = null;
      const r = await guess("JavaScript");
      expect(r).toEqual({ status: 409, body: { error: "Start this prompt first." }, headers: undefined });
      expect(store.counts.size).toBe(0);
    });

    it(`accepts a guess up to ${PROMPT_SECONDS + GUESS_GRACE_SECONDS} s after the start (latency grace)`, async () => {
      store.elapsed.set(`1:${await sha256Hex(DEVICE)}`, PROMPT_SECONDS + GUESS_GRACE_SECONDS);
      expect((await guess("JavaScript")).body).toMatchObject({ accepted: true });
    });

    it("refuses a guess once time is up, without counting or logging it", async () => {
      store.elapsed.set(`1:${await sha256Hex(DEVICE)}`, PROMPT_SECONDS + GUESS_GRACE_SECONDS + 0.5);
      for (const text of ["JavaScript", "Cobol"]) {
        expect(await guess(text)).toMatchObject({ status: 409, body: { error: "Time's up for this prompt." } });
      }
      expect(store.counts.size).toBe(0);
      expect(store.rejected.size).toBe(0);
    });

    it("keeps each device's clock separate", async () => {
      store.elapsed.set(`1:${await sha256Hex(DEVICE)}`, 60);
      expect((await guess("JavaScript", 1, OTHER_DEVICE)).status).toBe(200);
    });
  });

  describe("rate limiting", () => {
    it(`allows ${RATE_LIMITS.device.limit} guesses per device per window, then 429`, async () => {
      for (let i = 0; i < RATE_LIMITS.device.limit; i++) {
        expect((await guess("nope")).status).toBe(200);
      }
      const r = await guess("JavaScript");
      expect(r.status).toBe(429);
      expect(r.headers?.["Retry-After"]).toBe(String(RATE_LIMITS.device.windowSeconds));
      expect(store.counts.size).toBe(0); // a blocked guess is never counted
    });

    it("limits by IP across devices", async () => {
      for (let i = 0; i < RATE_LIMITS.ip.limit; i++) {
        const id = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
        expect((await guess("nope", 1, id)).status).toBe(200);
      }
      expect((await guess("nope", 1, OTHER_DEVICE)).status).toBe(429);
    });

    it("skips the IP limit when the IP is unknown", async () => {
      ctx.ip = null;
      await guess("JavaScript");
      expect(store.calls.filter((c) => c.startsWith("rate:"))).toEqual(["rate:device"]);
    });

    it("stores hashes, never the raw device ID or IP", async () => {
      await guess("JavaScript");
      const keys = [...store.rateCounts.keys(), ...store.receipts.keys()].join(" ");
      expect(keys).not.toContain(DEVICE);
      expect(keys).not.toContain("203.0.113.7");
      expect(keys).toContain(await sha256Hex(DEVICE));
    });
  });
});

describe("sha256Hex", () => {
  it("matches a known digest", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});
