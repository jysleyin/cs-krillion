import { beforeEach, describe, expect, it } from "vitest";
import {
  completedDates,
  emptyProgress,
  getDeviceId,
  loadProgress,
  saveProgress,
  streak,
  totalPoints,
  type DayProgress,
  type KeyValueStore,
} from "@/lib/play/progress";

class MemoryStore implements KeyValueStore {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

let store: MemoryStore;
beforeEach(() => {
  store = new MemoryStore();
});

const progress = (patch: Partial<DayProgress> = {}): DayProgress => ({
  ...emptyProgress("2027-01-04"),
  ...patch,
});

describe("getDeviceId", () => {
  it("creates an ID once and reuses it", () => {
    const id = getDeviceId(store, () => "11111111-2222-4333-8444-555555555555");
    expect(id).toBe("11111111-2222-4333-8444-555555555555");
    expect(getDeviceId(store, () => "99999999-9999-4999-8999-999999999999")).toBe(id);
  });

  it("replaces a corrupted ID", () => {
    store.setItem("edgecase:device", "not-a-uuid");
    expect(getDeviceId(store, () => "11111111-2222-4333-8444-555555555555")).toBe(
      "11111111-2222-4333-8444-555555555555",
    );
  });
});

describe("loadProgress / saveProgress", () => {
  it("round-trips a day's progress", () => {
    const p = progress({
      results: {
        "11": { kind: "accepted", answerId: 5, canonical: "JS", tier: "junior", points: 60 },
        "12": { kind: "missed" },
      },
      startedAt: { "11": 1000, "12": 2000 },
      revealed: { "11": { text: "Name a language", category: "CS" } },
    });
    saveProgress(store, p);
    expect(loadProgress(store, "2027-01-04")).toEqual(p);
  });

  it("starts fresh when nothing is saved", () => {
    expect(loadProgress(store, "2027-01-04")).toEqual(emptyProgress("2027-01-04"));
  });

  it.each([
    ["not json", "{oops"],
    ["null", "null"],
    ["wrong date", JSON.stringify({ ...progress(), date: "2027-01-03" })],
  ])("starts fresh on bad data (%s)", (_label, raw) => {
    store.setItem("edgecase:day:2027-01-04", raw);
    expect(loadProgress(store, "2027-01-04")).toEqual(emptyProgress("2027-01-04"));
  });

  it("drops malformed results but keeps good ones", () => {
    store.setItem(
      "edgecase:day:2027-01-04",
      JSON.stringify({
        date: "2027-01-04",
        results: {
          "1": { kind: "accepted", answerId: 1, canonical: "A", tier: "wizard", points: 10 },
          "2": { kind: "accepted", answerId: 2, canonical: "B", tier: "senior", points: 85 },
          "3": "nope",
        },
        startedAt: { "1": "soon", "2": 5 },
        revealed: { "1": { text: "Q" }, "2": { text: "Name a sort", category: "CS" }, "3": null },
        completed: "yes",
      }),
    );
    expect(loadProgress(store, "2027-01-04")).toEqual({
      date: "2027-01-04",
      results: { "2": { kind: "accepted", answerId: 2, canonical: "B", tier: "senior", points: 85 } },
      startedAt: { "2": 5 },
      revealed: { "2": { text: "Name a sort", category: "CS" } },
      completed: false,
    });
  });

  it("records completed days once, sorted", () => {
    saveProgress(store, { ...emptyProgress("2027-01-05"), completed: true });
    saveProgress(store, { ...emptyProgress("2027-01-04"), completed: true });
    saveProgress(store, { ...emptyProgress("2027-01-04"), completed: true });
    saveProgress(store, emptyProgress("2027-01-06")); // not completed
    expect(completedDates(store)).toEqual(["2027-01-04", "2027-01-05"]);
  });

  it("ignores a corrupted completed list", () => {
    store.setItem("edgecase:completed", '["2027-01-04", 5, "bad"]');
    expect(completedDates(store)).toEqual(["2027-01-04"]);
    store.setItem("edgecase:completed", "{oops");
    expect(completedDates(store)).toEqual([]);
  });
});

describe("streak", () => {
  it.each([
    [[], "2027-01-04", 0],
    [["2027-01-04"], "2027-01-04", 1],
    [["2027-01-02", "2027-01-03", "2027-01-04"], "2027-01-04", 3],
    [["2027-01-02", "2027-01-03"], "2027-01-04", 2], // today not finished yet: streak holds
    [["2027-01-01", "2027-01-02"], "2027-01-04", 0], // missed yesterday: broken
    [["2027-01-01", "2027-01-03", "2027-01-04"], "2027-01-04", 2], // gap
    [["2026-12-31", "2027-01-01"], "2027-01-01", 2], // across the year
  ])("streak(%j, %s) = %d", (dates, today, expected) => {
    expect(streak(dates, today)).toBe(expected);
  });
});

describe("totalPoints", () => {
  it("adds accepted points and ignores misses", () => {
    expect(
      totalPoints(
        progress({
          results: {
            "1": { kind: "accepted", answerId: 1, canonical: "A", tier: "edge_case", points: 100 },
            "2": { kind: "missed" },
            "3": { kind: "accepted", answerId: 3, canonical: "C", tier: "student", points: 10 },
          },
        }),
      ),
    ).toBe(110);
  });
});
