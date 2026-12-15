// @vitest-environment jsdom
// Plays the whole game in a simulated browser, with a fake server.

import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Game } from "@/components/game/Game";
import { gameDate, previousDate } from "@/lib/game/dates";

const TODAY = gameDate();
const PROMPTS = [
  { id: 11, position: 1 },
  { id: 12, position: 2 },
];
/** Revealed one at a time by POST /api/start. */
const QUESTIONS: Record<number, { text: string; category: string }> = {
  11: { text: "Name a programming language", category: "Programming languages" },
  12: { text: "Name a database", category: "Databases" },
};

type Answers = Record<string, { answerId: number; canonical: string; tier: string; points: number }>;
const ANSWERS: Answers = {
  js: { answerId: 1, canonical: "JavaScript", tier: "junior", points: 60 },
  postgres: { answerId: 2, canonical: "PostgreSQL", tier: "student", points: 10 },
  "merge sort": { answerId: 3, canonical: "Merge sort", tier: "student", points: 10 },
};
const SUGGESTIONS: Record<string, string> = { merge: "Merge sort" };

let guesses: { promptId: number; text: string; deviceId: string }[];
let guessStatus: number;
let finalBody: unknown; // what GET /api/final returns (undefined → 404)
let finalRequests: string[];
/** The server's timers: promptId → epoch ms when this device started it. */
let serverStarts: Map<number, number>;
let startRequests: number[];
let startRefusal: string | null; // POST /api/start answers 409 with this
let canvasFills: number; // fillRect calls on the scene's pre-rendered canvases

// jsdom has no canvas: a stub context that counts what the scene draws.
function fakeCanvas() {
  canvasFills = 0;
  const ctx = { clearRect() {}, fillRect: () => void canvasFills++, fillStyle: "" };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
}

function fakeServer(today: unknown = { date: TODAY, prompts: PROMPTS }, todayStatus = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/today") return Response.json(today, { status: todayStatus });
      if (url === "/api/start") {
        const { promptId } = JSON.parse(String(init?.body));
        startRequests.push(promptId);
        if (startRefusal) return Response.json({ error: startRefusal }, { status: 409 });
        if (!serverStarts.has(promptId)) serverStarts.set(promptId, Date.now());
        const elapsed = (Date.now() - serverStarts.get(promptId)!) / 1000;
        const secondsLeft = Math.min(25, Math.max(0, 25 - elapsed));
        return Response.json({ promptId, ...QUESTIONS[promptId], secondsLeft });
      }
      if (url === "/api/guess") {
        const body = JSON.parse(String(init?.body));
        guesses.push(body);
        if (guessStatus !== 200) return Response.json({ error: "x" }, { status: guessStatus });
        const key = body.text.trim().toLowerCase();
        const hit = ANSWERS[key];
        if (hit) return Response.json({ accepted: true, ...hit });
        return Response.json(SUGGESTIONS[key] ? { accepted: false, suggestion: SUGGESTIONS[key] } : { accepted: false });
      }
      if (url.startsWith("/api/final?")) {
        finalRequests.push(url);
        return finalBody === undefined ? new Response("no", { status: 404 }) : Response.json(finalBody);
      }
      return new Response("not found", { status: 404 });
    }),
  );
}

/** Saved progress from earlier in the day; its started timers are on the server too. */
function saveDay(progress: Record<string, unknown>) {
  const startedAt = (progress.startedAt ?? {}) as Record<string, number>;
  for (const [id, ms] of Object.entries(startedAt)) serverStarts.set(Number(id), ms);
  localStorage.setItem(
    `edgecase:day:${TODAY}`,
    JSON.stringify({ date: TODAY, results: {}, startedAt: {}, completed: false, ...progress }),
  );
}

/** Pretend the player does (or doesn't) prefer reduced motion: no pans, no waits. */
function reducedMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduce && query.includes("reduce"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
}

beforeEach(() => {
  reducedMotion(true);
  localStorage.clear();
  guesses = [];
  guessStatus = 200;
  finalBody = undefined;
  finalRequests = [];
  serverStarts = new Map();
  startRequests = [];
  startRefusal = null;
  fakeCanvas();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Game", () => {
  it("plays a full day: wrong guess, right guess, next prompt, results", async () => {
    fakeServer();
    const user = userEvent.setup();
    render(<Game />);

    const drop = await screen.findByRole("button", { name: "Drop to the roots" });
    // Nothing is revealed before the drop: no prompt asked for, no question text.
    expect(startRequests).toEqual([]);
    expect(screen.queryByText("Name a programming language")).toBeNull();

    await user.click(drop);
    expect(await screen.findByRole("heading", { name: "Name a programming language" })).toBeTruthy();
    expect(screen.getByText("Prompt 1 of 2")).toBeTruthy();
    expect(startRequests).toEqual([11]); // only the first one
    expect(screen.getByRole("timer").textContent).toBe("25");

    const input = screen.getByLabelText("Your answer");
    await user.type(input, "cobol{Enter}");
    expect(await screen.findByText("Not on the list. Try another.")).toBeTruthy();
    expect((input as HTMLInputElement).value).toBe("");

    await user.type(input, "JS{Enter}");
    expect(within(await screen.findByRole("region", { name: "Result" })).getByText("Junior")).toBeTruthy();
    expect(screen.getByText("+60 pts")).toBeTruthy();
    expect(screen.getByText("JavaScript: caught a ladybug on a branch.")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Next prompt" }));
    expect(await screen.findByRole("heading", { name: "Name a database" })).toBeTruthy();
    await user.type(screen.getByLabelText("Your answer"), "postgres{Enter}");
    await user.click(await screen.findByRole("button", { name: "See results" }));

    expect(screen.getByRole("heading", { name: "today you climbed" })).toBeTruthy();
    // Results list the questions as they were revealed.
    expect(screen.getByText("Name a programming language")).toBeTruthy();
    expect(screen.getByText("Name a database")).toBeTruthy();
    expect(screen.getByText("70 out of 200 XP")).toBeTruthy(); // 2 prompts × 100
    expect(screen.getByText("Junior level")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Share" })).toBeTruthy();
    expect(screen.getByText(/Next prompts in/)).toBeTruthy();

    // Every guess carried the prompt and a stable device UUID.
    expect(guesses.map((g) => [g.promptId, g.text])).toEqual([
      [11, "cobol"],
      [11, "JS"],
      [12, "postgres"],
    ]);
    expect(new Set(guesses.map((g) => g.deviceId)).size).toBe(1);
    expect(guesses[0].deviceId).toMatch(/^[0-9a-f-]{36}$/);

    // Progress and the finished day are saved.
    const saved = JSON.parse(localStorage.getItem(`edgecase:day:${TODAY}`)!);
    expect(saved.completed).toBe(true);
    expect(saved.results["11"]).toMatchObject({ kind: "accepted", tier: "junior", points: 60 });
    expect(JSON.parse(localStorage.getItem("edgecase:completed")!)).toEqual([TODAY]);
  });

  it("disables Submit until something is typed", async () => {
    fakeServer();
    const user = userEvent.setup();
    render(<Game />);
    await user.click(await screen.findByRole("button", { name: "Drop to the roots" }));
    const submit = screen.getByRole("button", { name: "Submit" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    await user.type(screen.getByLabelText("Your answer"), "   ");
    expect(submit.disabled).toBe(true);
    await user.type(screen.getByLabelText("Your answer"), "x");
    expect(submit.disabled).toBe(false);
  });

  it("resumes at the next prompt after a reload, skipping the intro", async () => {
    saveDay({
      results: { "11": { kind: "accepted", answerId: 1, canonical: "JavaScript", tier: "junior", points: 60 } },
      startedAt: { "11": Date.now() - 60_000 },
    });
    fakeServer();
    render(<Game />);
    expect(await screen.findByRole("heading", { name: "Name a database" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Drop to the roots" })).toBeNull();
  });

  it("takes the time left from the server, not the saved progress", async () => {
    saveDay({ startedAt: { "11": Date.now() } }); // the page thinks it has the full time…
    serverStarts.set(11, Date.now() - 20_000); // …but the server started it 20 s ago
    fakeServer();
    render(<Game />);
    await screen.findByRole("heading", { name: "Name a programming language" });
    expect(Number(screen.getByRole("timer").textContent)).toBeLessThanOrEqual(5);
  });

  it("shows the server's reason when it won't reveal the next prompt", async () => {
    startRefusal = "Finish the earlier prompts first.";
    fakeServer();
    const user = userEvent.setup();
    render(<Game />);
    await user.click(await screen.findByRole("button", { name: "Drop to the roots" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Finish the earlier prompts first.");
  });

  it("shows results straight away for a finished day", async () => {
    saveDay({
      results: {
        "11": { kind: "accepted", answerId: 1, canonical: "JavaScript", tier: "edge_case", points: 100 },
        "12": { kind: "missed" },
      },
      completed: true,
    });
    fakeServer();
    render(<Game />);
    expect(await screen.findByText("Edge Case level")).toBeTruthy();
    expect(screen.getByText("Missed")).toBeTruthy();
  });

  it("counts a prompt as missed when its time ran out before a reload", async () => {
    saveDay({ startedAt: { "11": Date.now() - 30_000 } });
    fakeServer();
    render(<Game />);
    expect(await screen.findByText("Time's up")).toBeTruthy();
    expect(guesses).toEqual([]); // nothing typed, nothing sent
  });

  it("auto-submits what's typed when time runs out", async () => {
    saveDay({ startedAt: { "11": Date.now() - 23_500 } }); // ~1.5 s left
    fakeServer();
    const user = userEvent.setup();
    render(<Game />);
    await user.type(await screen.findByLabelText("Your answer"), "JS"); // no Enter
    expect(within(await screen.findByRole("region", { name: "Result" }, { timeout: 4000 })).getByText("Junior")).toBeTruthy();
    expect(guesses).toEqual([expect.objectContaining({ promptId: 11, text: "JS" })]);
  });

  it("turns a wrong auto-submitted guess into a miss", async () => {
    saveDay({ startedAt: { "11": Date.now() - 23_500 } });
    fakeServer();
    const user = userEvent.setup();
    render(<Game />);
    await user.type(await screen.findByLabelText("Your answer"), "cobol");
    expect(await screen.findByText("Time's up", {}, { timeout: 4000 })).toBeTruthy();
  });

  it("puts the suggestion in the box; Enter submits it", async () => {
    fakeServer();
    const user = userEvent.setup();
    render(<Game />);
    await user.click(await screen.findByRole("button", { name: "Drop to the roots" }));

    const input = screen.getByLabelText("Your answer") as HTMLInputElement;
    await user.type(input, "merge{Enter}");
    expect(await screen.findByText("Did you mean this? Press Enter to submit.")).toBeTruthy();
    expect(input.value).toBe("Merge sort");
    expect(screen.queryByText("Not on the list. Try another.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Yes" })).toBeNull();
    // Selected, so typing would replace it.
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, "Merge sort".length]);

    await user.keyboard("{Enter}");
    expect(await screen.findByText("+10 pts")).toBeTruthy();
    expect(guesses.map((g) => g.text)).toEqual(["merge", "Merge sort"]);
  });

  it("typing replaces the suggestion and hides the hint", async () => {
    fakeServer();
    const user = userEvent.setup();
    render(<Game />);
    await user.click(await screen.findByRole("button", { name: "Drop to the roots" }));
    const input = screen.getByLabelText("Your answer") as HTMLInputElement;
    await user.type(input, "merge{Enter}");
    await screen.findByText(/Did you mean/);

    await user.keyboard("cobol"); // replaces the selected suggestion
    expect(input.value).toBe("cobol");
    expect(screen.queryByText(/Did you mean/)).toBeNull();
    await user.keyboard("{Enter}");
    expect(await screen.findByText("Not on the list. Try another.")).toBeTruthy();
    expect(guesses.map((g) => g.text)).toEqual(["merge", "cobol"]);
  });

  it("shows a rate-limit message and lets the player keep going", async () => {
    guessStatus = 429;
    fakeServer();
    const user = userEvent.setup();
    render(<Game />);
    await user.click(await screen.findByRole("button", { name: "Drop to the roots" }));
    await user.type(screen.getByLabelText("Your answer"), "JS{Enter}");
    expect(await screen.findByText("Too many guesses. Wait a moment.")).toBeTruthy();
    expect(screen.getByLabelText("Your answer")).toBeTruthy();
  });

  it("says so when there are no prompts today", async () => {
    fakeServer({ date: TODAY, prompts: [] });
    render(<Game />);
    expect(await screen.findByText("No prompts today. Check back tomorrow.")).toBeTruthy();
  });

  it("shows an error when today's prompts can't load", async () => {
    fakeServer({ error: "x" }, 500);
    render(<Game />);
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load today's prompts");
  });

  describe("yesterday's score", () => {
    const yesterday = previousDate(TODAY);
    const saveYesterday = () =>
      localStorage.setItem(
        `edgecase:day:${yesterday}`,
        JSON.stringify({
          date: yesterday,
          results: {
            "5": { kind: "accepted", answerId: 9, canonical: "Zig", tier: "edge_case", points: 100 },
            "6": { kind: "accepted", answerId: 7, canonical: "Python", tier: "student", points: 10 },
          },
          startedAt: {},
          completed: true,
        }),
      );

    it("shows the final score first, and saves it so it's fetched once", async () => {
      saveYesterday();
      finalBody = {
        date: yesterday,
        finalized: true,
        prompts: [
          { promptId: 5, answers: [{ answerId: 9, tier: "senior", points: 85 }] },
          { promptId: 6, answers: [{ answerId: 7, tier: "student", points: 10 }] },
        ],
      };
      fakeServer();
      render(<Game />);
      expect(await screen.findByText(/Yesterday: 95 pts final/)).toBeTruthy();
      expect(screen.getByText("(was 110 pts during the day)")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Drop to the roots" })).toBeTruthy();
      expect(finalRequests).toEqual([`/api/final?date=${yesterday}`]);

      const saved = JSON.parse(localStorage.getItem(`edgecase:day:${yesterday}`)!);
      expect(saved.final).toEqual({ points: 95, tiers: { "5": "senior", "6": "student" } });

      cleanup();
      render(<Game />);
      expect(await screen.findByText(/Yesterday: 95 pts final/)).toBeTruthy();
      expect(finalRequests).toHaveLength(1); // not fetched again
    });

    it("shows the provisional score until the nightly job has run", async () => {
      saveYesterday();
      finalBody = { date: yesterday, finalized: false, prompts: [] };
      fakeServer();
      render(<Game />);
      expect(await screen.findByText(/Yesterday: 110 pts provisional/)).toBeTruthy();
    });

    it("shows nothing when the player didn't score yesterday", async () => {
      fakeServer();
      render(<Game />);
      await screen.findByRole("button", { name: "Drop to the roots" });
      expect(screen.queryByText(/Yesterday/)).toBeNull();
      expect(finalRequests).toEqual([]);
    });
  });

  it("shows the streak on the intro", async () => {
    const yesterday = new Date(`${TODAY}T12:00:00Z`);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    localStorage.setItem("edgecase:completed", JSON.stringify([yesterday.toISOString().slice(0, 10)]));
    fakeServer();
    render(<Game />);
    expect(await screen.findByText("Streak: 1 day")).toBeTruthy();
  });
});

describe("Game with motion (camera pans)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts the timer only after dropping, and reveals only after climbing", async () => {
    reducedMotion(false);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fakeServer();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Game />);

    await user.click(await screen.findByRole("button", { name: "Drop to the roots" }));
    expect(screen.getByRole("button", { name: "Dropping…" })).toBeTruthy();
    expect(screen.queryByLabelText("Your answer")).toBeNull();
    const saved = () => JSON.parse(localStorage.getItem(`edgecase:day:${TODAY}`) ?? "{}");
    expect(saved().startedAt ?? {}).toEqual({}); // no timer running during the drop

    await act(() => vi.advanceTimersByTimeAsync(1400));
    expect(screen.getByRole("heading", { name: "Name a programming language" })).toBeTruthy();
    expect(Object.keys(saved().startedAt)).toEqual(["11"]);

    await user.type(screen.getByLabelText("Your answer"), "JS{Enter}");
    await waitFor(() => expect(guesses).toHaveLength(1));
    // Climbing: no card yet.
    expect(screen.queryByRole("region", { name: "Result" })).toBeNull();

    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(within(screen.getByRole("region", { name: "Result" })).getByText("Junior")).toBeTruthy();
    expect(screen.getAllByText("26 m").length).toBeGreaterThan(0); // height meter climbed

    // Next: back down to the roots before the next timer starts.
    await user.click(screen.getByRole("button", { name: "Next prompt" }));
    expect(screen.queryByRole("heading", { name: "Name a database" })).toBeNull();
    expect(saved().startedAt["12"]).toBeUndefined();
    await act(() => vi.advanceTimersByTimeAsync(1400));
    expect(screen.getByRole("heading", { name: "Name a database" })).toBeTruthy();
    expect(saved().startedAt["12"]).toBeTypeOf("number");
  });

  it("shows a missed prompt's card right away (nothing to climb)", async () => {
    reducedMotion(false);
    saveDay({ startedAt: { "11": Date.now() - 30_000 } });
    fakeServer();
    render(<Game />);
    expect(await screen.findByText("Time's up")).toBeTruthy();
  });
});

describe("Scene", () => {
  it("draws caught bugs only", async () => {
    saveDay({
      results: {
        "11": { kind: "accepted", answerId: 1, canonical: "JavaScript", tier: "junior", points: 60 },
        "12": { kind: "missed" },
      },
      completed: true,
    });
    fakeServer();
    const { container } = render(<Game />);
    await screen.findByRole("heading", { name: "today you climbed" });

    const world = screen.getByTestId("scene-world");
    expect(world.closest("[aria-hidden='true']")).toBeTruthy(); // decorative
    expect(world.querySelector("svg")?.getAttribute("shape-rendering")).toBe("crispEdges");
    // Sky and forest are pre-rendered into two small canvases, not SVG rects.
    expect(world.querySelectorAll("canvas")).toHaveLength(2);
    expect(canvasFills).toBeGreaterThan(100);
    // 6 tier spots: only the 1 caught bug is drawn; uncaught tiers leave nothing.
    expect(world.querySelectorAll("g[transform^='translate(']")).toHaveLength(1);
    expect(container.querySelectorAll(".firefly").length).toBeGreaterThan(5);

    // Results list uses sprites, labelled by the text beside them.
    expect(screen.getByText("JavaScript")).toBeTruthy();
    expect(screen.getByText("Missed")).toBeTruthy();
  });
});
