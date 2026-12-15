import { describe, expect, it, vi } from "vitest";
import { fetchToday, postGuess, startPrompt } from "@/lib/play/api";

const json = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));

const GUESS = { promptId: 11, text: "JS", deviceId: "11111111-2222-4333-8444-555555555555" };

describe("fetchToday", () => {
  it("returns today's prompt ids and order", async () => {
    const body = { date: "2027-01-04", prompts: [{ id: 1, position: 1 }] };
    const f = json(200, body);
    await expect(fetchToday(f)).resolves.toEqual(body);
    expect(f).toHaveBeenCalledWith("/api/today", { cache: "no-store" });
  });

  it("keeps only id and position", async () => {
    const f = json(200, { date: "2027-01-04", prompts: [{ id: 1, position: 1, extra: "x" }] });
    expect((await fetchToday(f)).prompts).toEqual([{ id: 1, position: 1 }]);
  });

  it("throws on an error status", async () => {
    await expect(fetchToday(json(500, { error: "x" }))).rejects.toThrow("(500)");
  });

  it("throws on an unexpected shape", async () => {
    await expect(fetchToday(json(200, { date: "2027-01-04", prompts: [{ id: "1" }] }))).rejects.toThrow("unexpected shape");
  });
});

describe("startPrompt", () => {
  const START = { promptId: 11, deviceId: GUESS.deviceId };
  const STARTED = { promptId: 11, text: "Name a language", category: "CS", secondsLeft: 25 };

  it("posts the prompt and device, and returns the revealed prompt", async () => {
    const f = json(200, STARTED);
    await expect(startPrompt(START, f)).resolves.toEqual({ kind: "started", prompt: STARTED });
    expect(f).toHaveBeenCalledWith("/api/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(START),
    });
  });

  it("passes on the server's reason for refusing", async () => {
    const r = await startPrompt(START, json(409, { error: "Finish the earlier prompts first." }));
    expect(r).toEqual({ kind: "failed", message: "Finish the earlier prompts first. Reload to try again." });
  });

  it.each([
    ["another prompt", { ...STARTED, promptId: 12 }],
    ["no text", { ...STARTED, text: undefined }],
    ["too much time", { ...STARTED, secondsLeft: 99 }],
  ])("fails on a bad response (%s)", async (_, body) => {
    expect((await startPrompt(START, json(200, body))).kind).toBe("failed");
  });

  it("fails when the network is down", async () => {
    const f = vi.fn(async () => {
      throw new TypeError("offline");
    });
    expect((await startPrompt(START, f)).kind).toBe("failed");
  });
});

describe("postGuess", () => {
  it("reports the server's time-up refusal", async () => {
    const r = await postGuess(GUESS, json(409, { error: "Time's up for this prompt." }));
    expect(r).toEqual({ kind: "failed", message: "Time's up for this prompt." });
  });

  it("sends the guess as JSON", async () => {
    const f = json(200, { accepted: false });
    await postGuess(GUESS, f);
    expect(f).toHaveBeenCalledWith("/api/guess", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(GUESS),
    });
  });

  it("returns an accepted result", async () => {
    const f = json(200, { accepted: true, answerId: 5, canonical: "JavaScript", tier: "senior", points: 85 });
    await expect(postGuess(GUESS, f)).resolves.toEqual({
      kind: "accepted",
      result: { kind: "accepted", answerId: 5, canonical: "JavaScript", tier: "senior", points: 85 },
    });
  });

  it("returns rejected", async () => {
    await expect(postGuess(GUESS, json(200, { accepted: false }))).resolves.toEqual({ kind: "rejected" });
  });

  it("passes on a suggestion, ignoring a malformed one", async () => {
    await expect(postGuess(GUESS, json(200, { accepted: false, suggestion: "Merge sort" }))).resolves.toEqual({
      kind: "rejected",
      suggestion: "Merge sort",
    });
    for (const suggestion of [42, "", "x".repeat(101)]) {
      await expect(postGuess(GUESS, json(200, { accepted: false, suggestion }))).resolves.toEqual({ kind: "rejected" });
    }
  });

  it.each([
    [429, {}, "Too many guesses"],
    [403, { error: "This prompt is not open today." }, "new day has started"],
    [500, { error: "Something went wrong. Try again." }, "Something went wrong. Try again."],
    [400, {}, "Something went wrong."],
    [200, { accepted: true, tier: "wizard" }, "Something went wrong."],
  ])("maps status %d to a readable failure", async (status, body, message) => {
    const r = await postGuess(GUESS, json(status, body));
    expect(r.kind).toBe("failed");
    expect(r.kind === "failed" && r.message).toContain(message);
  });

  it("reports a network failure", async () => {
    const f = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(postGuess(GUESS, f)).resolves.toEqual({
      kind: "failed",
      message: "Couldn't reach the server. Check your connection.",
    });
  });
});
