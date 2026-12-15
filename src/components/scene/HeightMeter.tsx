"use client";

import { useEffect, useRef, useState } from "react";
import { TIER_INFO } from "@/lib/game/tiers";
import { PAN_STEPS } from "@/lib/scene/hooks";
import { TIERS_BY_HEIGHT, TREETOP_METERS } from "@/lib/scene/world";

interface HeightMeterProps {
  meters: number;
  /** Climb animation length; 0 jumps straight to the value. */
  durationMs: number;
  className?: string;
}

/** Vertical height meter: fills and counts up in steps, in time with the camera. */
export function HeightMeter({ meters, durationMs, className = "" }: HeightMeterProps) {
  const [counted, setCounted] = useState(meters);
  const last = useRef(meters);
  // While jumping, keep the count in step so the next climb starts from here.
  if (durationMs <= 0 && counted !== meters) setCounted(meters);

  useEffect(() => {
    if (durationMs <= 0) {
      // Jumped (no animation): the next climb counts up from here.
      last.current = meters;
      return;
    }
    const from = last.current;
    if (from === meters) return;
    let step = 0;
    const id = setInterval(() => {
      step += 1;
      const value = step >= PAN_STEPS ? meters : Math.round(from + ((meters - from) * step) / PAN_STEPS);
      last.current = value;
      setCounted(value);
      if (step >= PAN_STEPS) clearInterval(id);
    }, durationMs / PAN_STEPS);
    return () => clearInterval(id);
  }, [meters, durationMs]);

  const shown = durationMs <= 0 ? meters : counted;
  const fill = Math.min(100, (meters / TREETOP_METERS) * 100);

  return (
    <div className={`flex flex-col items-center gap-1 ${className}`}>
      <p className="font-pixel text-xs text-ink" aria-live="polite">
        <span className="sr-only">Height: </span>
        {shown} m
      </p>
      <div className="relative w-3 flex-1 border-2 border-panel-border bg-sky-deep/80">
        <div
          className="absolute inset-x-0 bottom-0 bg-accent"
          style={{
            height: `${fill}%`,
            transition: durationMs > 0 ? `height ${durationMs}ms steps(${PAN_STEPS}, end)` : "none",
          }}
        />
        {TIERS_BY_HEIGHT.map((t) => (
          <span
            key={t}
            aria-hidden="true"
            className="absolute -left-1 h-0.5 w-1"
            style={{ bottom: `${(TIER_INFO[t].heightMeters / TREETOP_METERS) * 100}%`, background: "#9AA6C8" }}
          />
        ))}
      </div>
    </div>
  );
}
