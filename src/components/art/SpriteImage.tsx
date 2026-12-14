import type { Sprite } from "@/lib/art/sprites";

interface SpriteImageProps {
  sprite: Sprite;
  /** Size of one art pixel, in image pixels (whole numbers keep edges crisp). */
  cell: number;
  /** Image size; the sprite is centered in it. */
  size: number;
  background?: string;
}

/**
 * A pixel sprite as plain positioned divs, for `ImageResponse` (next/og),
 * which renders a subset of HTML/CSS but not SVG rects reliably.
 */
export function SpriteImage({ sprite, cell, size, background }: SpriteImageProps) {
  const left = Math.floor((size - sprite.width * cell) / 2);
  const top = Math.floor((size - sprite.height * cell) / 2);
  return (
    <div style={{ width: size, height: size, display: "flex", position: "relative", background }}>
      {sprite.cells.map((c) => (
        <div
          key={`${c.x},${c.y}`}
          style={{
            position: "absolute",
            left: left + c.x * cell,
            top: top + c.y * cell,
            width: cell,
            height: cell,
            background: c.fill,
          }}
        />
      ))}
    </div>
  );
}
