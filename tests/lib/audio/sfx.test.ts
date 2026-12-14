// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isMuted, playSound, setMuted, subscribeMuted } from "@/lib/audio/sfx";

describe("mute setting", () => {
  beforeEach(() => localStorage.clear());

  it("defaults to sound on, and remembers muting", () => {
    expect(isMuted()).toBe(false);
    setMuted(true);
    expect(isMuted()).toBe(true);
    expect(localStorage.getItem("edgecase:muted")).toBe("1");
    setMuted(false);
    expect(isMuted()).toBe(false);
  });

  it("tells subscribers when it changes", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeMuted(listener);
    setMuted(true);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    setMuted(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("playSound", () => {
  it("does nothing where there's no AudioContext (jsdom)", () => {
    expect(() => playSound("catch_edge_case")).not.toThrow();
  });
});
