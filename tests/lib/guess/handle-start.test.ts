import { beforeEach, describe, expect, it } from "vitest";
import { PROMPT_SECONDS } from "@/lib/game/timer";
import { RATE_LIMITS, sha256Hex, type PromptState } from "@/lib/guess/handle-guess";
import { handleStart, validateStart, type DayPrompt, type StartContext, type StartStore } from "@/lib/guess/handle-start";

const NOW = new Date("2026-12-13T17:00:00Z"); // 2026-12-13 in New York
const TODAY = "2026-12-13";
const DEVICE = "8f14e45f-ceea-4e7a-9b2c-6f1d3c2a1b00";
const OTHER_DEVICE = "0b7c1e2a-3d4f-4a5b-8c6d-7e8f9a0b1c2d";

/** In-memory store with the same semantics as the SQL functions. */
class FakeStore implements StartStore {
  days = new Map<string, DayPrompt[]>();
  /** `${promptId}:${deviceHash}` → seconds since start (advance with `tick`) */
  starts = new Map<string, number>();
  answers = new Map<string, number>(); // `${promptId}:${deviceHash}` → locked answer
  rateCounts = new Map<string, number>();
  calls: string[] = [];

  async checkRateLimit(key: string, limit: number) {
    const n = (this.rateCounts.get(key) ?? 0) + 1;
    this.rateCounts.set(key, n);
    return n <= limit;
  }
  async getDayPrompts(playDate: string) {
    this.calls.push("prompts");
    return this.days.get(playDate) ?? [];
  }
  async getDeviceDay(deviceHash: string, playDate: string): Promise<PromptState[]> {
    return (this.days.get(playDate) ?? []).map((p) => ({
      promptId: p.id,
      elapsedSeconds: this.starts.get(`${p.id}:${deviceHash}`) ?? null,
      answerId: this.answers.get(`${p.id}:${deviceHash}`) ?? null,
    }));
  }
  async startPrompt(promptId: number, deviceHash: string) {
    const key = `${promptId}:${deviceHash}`;
    if (!this.starts.has(key)) this.starts.set(key, 0);
    return this.starts.get(key)!;
  }
  tick(seconds: number) {
    for (const [k, v] of this.starts) this.starts.set(k, v + seconds);
  }
}

let store: FakeStore;
let ctx: StartContext;
let deviceHash: string;

beforeEach(async () => {
  store = new FakeStore();
  store.days.set(TODAY, [
    { id: 1, position: 1, text: "Name a language", category: "CS" },
    { id: 2, position: 2, text: "Name a database", category: "CS" },
    { id: 3, position: 3, text: "Name a sort", category: "CS" },
  ]);
  store.days.set("2026-12-12", [{ id: 9, position: 1, text: "Yesterday", category: "CS" }]);
  ctx = { store, ip: "203.0.113.7", now: NOW, hash: sha256Hex };
  deviceHash = await sha256Hex(DEVICE);
});

const start = (promptId: number, deviceId = DEVICE) => handleStart({ promptId, deviceId }, ctx);

describe("validateStart", () => {
  it.each([
    [null, "object"],
    [{ promptId: "1", deviceId: DEVICE }, "promptId"],
    [{ promptId: 0, deviceId: DEVICE }, "promptId"],
    [{ promptId: 1, deviceId: "nope" }, "deviceId"],
  ])("rejects %j", (body, message) => {
    expect(validateStart(body)).toContain(message);
  });

  it("lowercases the device ID", () => {
    expect(validateStart({ promptId: 1, deviceId: DEVICE.toUpperCase() })).toEqual({ promptId: 1, deviceId: DEVICE });
  });
});

describe("handleStart", () => {
  it("reveals the first prompt with the full time and starts its timer", async () => {
    expect(await start(1)).toEqual({
      status: 200,
      body: { promptId: 1, text: "Name a language", category: "CS", secondsLeft: PROMPT_SECONDS },
    });
    expect(store.starts.get(`1:${deviceHash}`)).toBe(0);
  });

  it("refuses a later prompt while an earlier one isn't done, without revealing it", async () => {
    const r = await start(2);
    expect(r).toEqual({ status: 409, body: { error: "Finish the earlier prompts first." }, headers: undefined });
    expect(store.starts.size).toBe(0);

    await start(1);
    store.tick(10); // prompt 1 still running
    expect((await start(2)).status).toBe(409);
  });

  it("can't skip ahead past a prompt that was never started", async () => {
    await start(1);
    store.answers.set(`1:${deviceHash}`, 100);
    expect((await start(3)).status).toBe(409);
  });

  it("opens the next prompt once the earlier one is answered", async () => {
    await start(1);
    store.answers.set(`1:${deviceHash}`, 100);
    expect((await start(2)).body).toMatchObject({ promptId: 2, text: "Name a database" });
  });

  it("opens the next prompt once the earlier one ran out of time", async () => {
    await start(1);
    store.tick(PROMPT_SECONDS);
    expect((await start(2)).status).toBe(200);
  });

  it("resumes a started prompt with the time left, never resetting the clock", async () => {
    await start(1);
    store.tick(10);
    expect((await start(1)).body).toMatchObject({ promptId: 1, secondsLeft: PROMPT_SECONDS - 10 });
    store.tick(60);
    expect((await start(1)).body).toMatchObject({ promptId: 1, secondsLeft: 0 });
  });

  it("keeps each device's progress separate", async () => {
    await start(1);
    store.answers.set(`1:${deviceHash}`, 100);
    expect((await start(2, OTHER_DEVICE)).status).toBe(409);
  });

  it("returns 404 for an unknown prompt or one from another day", async () => {
    expect((await start(999)).status).toBe(404);
    expect((await start(9)).status).toBe(404);
  });

  it("uses the New York date", async () => {
    ctx.now = new Date("2026-12-14T03:00:00Z"); // still Dec 13 in New York
    expect((await start(1)).status).toBe(200);
  });

  it("returns 400 for an invalid body without touching the store", async () => {
    expect((await handleStart({ promptId: 1 }, ctx)).status).toBe(400);
    expect(store.calls).toEqual([]);
  });

  it("shares the guess rate limits", async () => {
    for (let i = 0; i < RATE_LIMITS.device.limit; i++) await start(1);
    const r = await start(1);
    expect(r.status).toBe(429);
    expect("headers" in r && r.headers?.["Retry-After"]).toBe(String(RATE_LIMITS.device.windowSeconds));
  });
});
