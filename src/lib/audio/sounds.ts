// Sound effects as data: each sound is a list of tones that sfx.ts plays with
// the Web Audio API. Synthesized 8-bit style, so there are no audio files to
// license or host.

import { TIERS, type Tier } from "@/lib/game/tiers";

export type Wave = "square" | "triangle" | "sawtooth" | "sine";

export interface Tone {
  /** Start frequency in Hz. */
  freq: number;
  /** Slide to this frequency by the end of the tone. */
  to?: number;
  /** Start time in seconds from the start of the sound. */
  at: number;
  /** Length in seconds. */
  dur: number;
  wave: Wave;
  /** Peak gain, 0–1 (before the master volume). */
  vol: number;
}

export type SoundName = "drop" | "climb" | "next" | "wrong" | "tick" | "timeUp" | "results" | `catch_${Tier}`;

// Note frequencies (equal temperament, A4 = 440 Hz).
const C4 = 261.63;
const E4 = 329.63;
const G4 = 392.0;
const A4 = 440.0;
const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const A5 = 880.0;
const C6 = 1046.5;
const E6 = 1318.51;

/** Notes played one after another, `step` seconds apart. */
function arpeggio(notes: number[], step: number, wave: Wave, vol: number, start = 0): Tone[] {
  return notes.map((freq, i) => ({ freq, at: start + i * step, dur: step * 0.9, wave, vol }));
}

/** The jingle for catching a bug: rarer tiers get longer, higher tunes. */
const CATCH: Record<Tier, Tone[]> = {
  student: arpeggio([C5, E5], 0.08, "square", 0.12),
  // Looked clever, wasn't: a "wah-wah" down.
  too_clever: [
    { freq: E5, to: C5, at: 0, dur: 0.16, wave: "square", vol: 0.12 },
    { freq: C5, to: A4, at: 0.18, dur: 0.24, wave: "square", vol: 0.12 },
  ],
  intern: arpeggio([C5, E5, G5], 0.08, "square", 0.12),
  junior: arpeggio([C5, E5, G5, C6], 0.07, "square", 0.12),
  senior: arpeggio([C5, E5, G5, C6, E6], 0.07, "square", 0.12),
  // Fanfare, with a triangle an octave down for body.
  edge_case: [
    ...arpeggio([G4, C5, E5, G5], 0.09, "square", 0.12),
    { freq: C6, at: 0.36, dur: 0.5, wave: "square", vol: 0.12 },
    ...arpeggio([G4, C5, E5], 0.09, "triangle", 0.18).map((t) => ({ ...t, freq: t.freq / 2 })),
    { freq: C5, at: 0.36, dur: 0.5, wave: "triangle", vol: 0.18 },
  ],
};

export const SOUNDS: Record<SoundName, Tone[]> = {
  // Falling to the roots.
  drop: [{ freq: A5, to: 110, at: 0, dur: 0.6, wave: "square", vol: 0.06 }],
  // Climbing the tree.
  climb: [{ freq: 220, to: A5, at: 0, dur: 0.5, wave: "triangle", vol: 0.15 }],
  next: arpeggio([A5], 0.05, "square", 0.08),
  wrong: arpeggio([220, 185], 0.09, "square", 0.1),
  tick: [{ freq: 1000, at: 0, dur: 0.03, wave: "square", vol: 0.05 }],
  timeUp: arpeggio([G4, E4, C4], 0.12, "triangle", 0.2),
  results: arpeggio([C5, G5, E5, C6], 0.1, "square", 0.1),
  ...(Object.fromEntries(TIERS.map((t) => [`catch_${t}`, CATCH[t]])) as Record<`catch_${Tier}`, Tone[]>),
};

/** Length of a sound in seconds. */
export function soundLength(name: SoundName): number {
  return Math.max(...SOUNDS[name].map((t) => t.at + t.dur));
}
