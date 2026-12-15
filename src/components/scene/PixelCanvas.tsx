"use client";

import { useEffect, useRef } from "react";
import type { Rect } from "@/lib/scene/world";

interface PixelCanvasProps {
  /** Size in art pixels: the canvas holds one pixel per art pixel. */
  width: number;
  height: number;
  rects: readonly Rect[];
  /** CSS pixels per art pixel (whole number, so `pixelated` keeps edges crisp). */
  scale: number;
  className?: string;
}

/**
 * Static pixel art pre-rendered once into a small canvas (one canvas pixel per
 * art pixel) and scaled up by CSS. The GPU only scales a tiny texture, instead
 * of rasterizing thousands of SVG rects at full screen resolution.
 */
export function PixelCanvas({ width, height, rects, scale, className = "" }: PixelCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    for (const r of rects) {
      ctx.fillStyle = r.fill;
      ctx.fillRect(r.x, r.y, r.w, r.h);
    }
  }, [rects, width, height]);

  return (
    <canvas
      ref={ref}
      width={width}
      height={height}
      className={`pixelated absolute top-0 left-0 ${className}`}
      style={{ width: width * scale, height: height * scale }}
    />
  );
}
