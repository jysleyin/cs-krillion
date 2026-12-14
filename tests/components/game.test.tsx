// @vitest-environment jsdom
// Plays the whole game in a simulated browser, with a fake server.

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Game } from "@/components/game/Game";
import { gameDate } from "@/lib/game/dates";

const TODAY = gameDate();
const PROMPTS = [
  { id: 11, position: 1, text: "Name a programming language", category: "Programming languages" },
  { id: 12, position: 2, text: "Name a database", category: "Databases" },
];

type Answers = Record<string, { answerId: number; canonical: string; tier: string; points: number }>;
const ANSWERS: Answers = {
  js: { answerId: 1, canonical: "JavaScript", tier: "junior", points: 60 },
  postgres: { answerId: 2, canonical: "PostgreSQL", tier: "student", points: 10 },
};

let guesses: { promptId: number; text: string; deviceId: string }[];
let guessStatus: number;

function fakeServer(today: unknown = { date: TODAY, prompts: PROMPTS }, todayStatus = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/today") return Response.json(today, { status: todayStatus });
      if (url === "/api/guess") {
        const body = JSON.parse(String(init?.body));
        guesses.push(body);
        if (guessStatus !== 200) return Response.json({ error: "x" }, { status: guessStatus });
        const hit = ANSWERS[body.text.trim().toLowerCase()];
        return Response.json(hit ? { accepted: true, ...hit } : { accepted: false });
      }
      return new Response("not found", { status: 404 });
    }),
  );
}

function saveDay(progress: Record<string, unknown>) {
  localStorage.setItem(
    `edgecase:day:${TODAY}`,
    JSON.stringify({ date: TODAY, results: {}, startedAt: {}, completed: false, ...progress }),
  );
}

beforeEach(() => {
  localStorage.clear();
  guesses = [];
  guessStatus = 200;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Game", () => {
  it("plays a full day: wrong guess, right guess, next prompt, results", async () => {
    fakeServer();
    const user = userEvent.setup();
    render(<Game />);

    await user.click(await screen.findByRole("button", { name: "Drop to the roots" }));
    expect(screen.getByRole("heading", { name: "Name a programming language" })).toBeTruthy();
    expect(screen.getByText("Prompt 1 of 2")).toBeTruthy();
    expect(screen.getByRole("timer").textContent).toBe("25");

    const input = screen.getByLabelText("Your answer");
    await user.type(input, "cobol{Enter}");
    expect(await screen.findByText("Not on the list. Try another.")).toBeTruthy();
    expect((input as HTMLInputElement).value).toBe("");

    await user.type(input, "JS{Enter}");
    expect(await screen.findByText("Junior")).toBeTruthy();
    expect(screen.getByText("+60 pts")).toBeTruthy();
    expect(screen.getByText("JavaScript: caught a ladybug on a branch.")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Next prompt" }));
    expect(screen.getByRole("heading", { name: "Name a database" })).toBeTruthy();
    await user.type(screen.getByLabelText("Your answer"), "postgres{Enter}");
    await user.click(await screen.findByRole("button", { name: "See results" }));

    expect(screen.getByRole("heading", { name: "Today you climbed to a branch (26 m)." })).toBeTruthy();
    expect(screen.getByText("70 pts")).toBeTruthy();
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
    expect(await screen.findByRole("heading", { name: "Today you climbed to the treetop (50 m)." })).toBeTruthy();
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
    expect(await screen.findByText("Junior", {}, { timeout: 4000 })).toBeTruthy();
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

  it("shows the streak on the intro", async () => {
    const yesterday = new Date(`${TODAY}T12:00:00Z`);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    localStorage.setItem("edgecase:completed", JSON.stringify([yesterday.toISOString().slice(0, 10)]));
    fakeServer();
    render(<Game />);
    expect(await screen.findByText("Streak: 1 day")).toBeTruthy();
  });
});
