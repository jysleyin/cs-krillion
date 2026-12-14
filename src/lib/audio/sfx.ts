// Plays the sounds in sounds.ts with the Web Audio API, and keeps the
// player's mute choice in localStorage. Everything is a no-op where there's no
// AudioContext (server rendering, tests, very old browsers).

import { SOUNDS, type SoundName } from "./sounds";

const MUTE_KEY = "edgecase:muted";
const MASTER_VOLUME = 0.5;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

function context(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = MASTER_VOLUME;
    master.connect(ctx.destination);
  }
  return ctx;
}

/**
 * Browsers start audio suspended until the player interacts with the page.
 * Call this from a click or key press so later sounds (timers, reveals) play.
 */
export function unlockAudio(): void {
  const c = context();
  if (c?.state === "suspended") void c.resume();
}

export function playSound(name: SoundName): void {
  if (isMuted()) return;
  const c = context();
  if (!c || !master) return;
  if (c.state === "suspended") void c.resume();
  const t0 = c.currentTime + 0.01;
  for (const tone of SOUNDS[name]) {
    const start = t0 + tone.at;
    const end = start + tone.dur;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = tone.wave;
    osc.frequency.setValueAtTime(tone.freq, start);
    if (tone.to) osc.frequency.exponentialRampToValueAtTime(tone.to, end);
    // Quick attack, then decay to silence (no clicks at either end).
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(tone.vol, start + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(gain).connect(master);
    osc.start(start);
    osc.stop(end + 0.02);
  }
}

// --- Mute setting -----------------------------------------------------------

const listeners = new Set<() => void>();
// Used when localStorage is blocked: the choice then lasts until reload.
let mutedInMemory = false;

export function isMuted(): boolean {
  try {
    const saved = localStorage.getItem(MUTE_KEY);
    return saved === null ? mutedInMemory : saved === "1";
  } catch {
    return mutedInMemory;
  }
}

export function setMuted(muted: boolean): void {
  mutedInMemory = muted;
  try {
    localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    // Storage blocked: mutedInMemory carries it.
  }
  listeners.forEach((l) => l());
}

/** For useSyncExternalStore. */
export function subscribeMuted(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
