"use client";

import { useEffect, useSyncExternalStore } from "react";
import { isMuted, setMuted, subscribeMuted, unlockAudio } from "@/lib/audio/sfx";

// 8×8 pixel speaker, plus sound waves (on) or an X (muted).
const SPEAKER = [
  [0, 3], [0, 4], [1, 3], [1, 4],
  [2, 2], [2, 3], [2, 4], [2, 5],
  [3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [3, 6],
];
const WAVES = [
  [5, 3], [5, 4],
  [6, 1], [7, 2], [7, 3], [7, 4], [7, 5], [6, 6],
];
const CROSS = [
  [5, 2], [7, 2], [6, 3], [6, 4], [5, 5], [7, 5],
];

/** Mute/unmute button. Also unlocks audio on the player's first click or key. */
export function SoundToggle({ className = "" }: { className?: string }) {
  const muted = useSyncExternalStore(subscribeMuted, isMuted, () => false);

  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  return (
    <button
      type="button"
      onClick={() => setMuted(!muted)}
      aria-label="Sound effects"
      aria-pressed={!muted}
      title={muted ? "Sound off" : "Sound on"}
      className={`border-2 border-panel-border bg-panel/90 p-1.5 hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${className}`}
    >
      <svg width={24} height={24} viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true">
        {SPEAKER.map(([x, y]) => (
          <rect key={`s${x},${y}`} x={x} y={y} width={1} height={1} fill="#E8ECF8" />
        ))}
        {(muted ? CROSS : WAVES).map(([x, y]) => (
          <rect key={`w${x},${y}`} x={x} y={y} width={1} height={1} fill={muted ? "#FF7A59" : "#5EEAD4"} />
        ))}
      </svg>
    </button>
  );
}
