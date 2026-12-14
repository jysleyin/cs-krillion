import { describe, expect, it } from "vitest";
import { SOUNDS, soundLength, type SoundName } from "@/lib/audio/sounds";
import { TIERS, TIER_POINTS } from "@/lib/game/tiers";

const names = Object.keys(SOUNDS) as SoundName[];

describe("sound recipes", () => {
  it("has a catch jingle for every tier", () => {
    for (const t of TIERS) expect(SOUNDS[`catch_${t}`].length).toBeGreaterThan(0);
  });

  it.each(names)("%s: audible, short, not too loud", (name) => {
    for (const tone of SOUNDS[name]) {
      expect(tone.freq).toBeGreaterThanOrEqual(50);
      expect(tone.freq).toBeLessThanOrEqual(5000);
      if (tone.to !== undefined) expect(tone.to).toBeGreaterThan(0); // exponential ramps can't reach 0
      expect(tone.at).toBeGreaterThanOrEqual(0);
      expect(tone.dur).toBeGreaterThan(0);
      expect(tone.vol).toBeGreaterThan(0);
      expect(tone.vol).toBeLessThanOrEqual(0.3);
    }
    expect(soundLength(name)).toBeLessThanOrEqual(1);
  });

  it("gives rarer tiers longer jingles (Too Clever aside)", () => {
    const ranked = TIERS.filter((t) => t !== "too_clever").sort((a, b) => TIER_POINTS[a] - TIER_POINTS[b]);
    const lengths = ranked.map((t) => soundLength(`catch_${t}`));
    for (let i = 1; i < lengths.length; i++) expect(lengths[i]).toBeGreaterThanOrEqual(lengths[i - 1]);
  });

  it("ticks stay quiet and short", () => {
    expect(soundLength("tick")).toBeLessThan(0.1);
  });
});
