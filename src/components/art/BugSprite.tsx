import { BUG_SPRITES, QUESTION_MARK } from "@/lib/art/sprites";
import { TIER_INFO, type Tier } from "@/lib/game/tiers";

interface BugSpriteProps {
  /** Tier whose bug to draw; null draws a faint "?" (not caught). */
  tier: Tier | null;
  /** Rendered size in CSS pixels (a multiple of 8 keeps pixels even). */
  size?: number;
  /** Accessible name; leave out when the text beside it already says it. */
  title?: string;
  className?: string;
}

/** An 8×8 bug sprite as SVG rects (docs/sprites.md). */
export function BugSprite({ tier, size = 32, title, className }: BugSpriteProps) {
  const label = title ?? (tier ? TIER_INFO[tier].bug : "Not caught");
  const decorative = title === undefined;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 8 8"
      shapeRendering="crispEdges"
      className={className}
      role={decorative ? undefined : "img"}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : label}
    >
      {tier ? (
        BUG_SPRITES[tier].cells.map((c) => <rect key={`${c.x},${c.y}`} x={c.x} y={c.y} width={1} height={1} fill={c.fill} />)
      ) : (
        <g opacity={0.6}>
          <rect x={0.5} y={0.5} width={7} height={7} fill="none" stroke="#9AA6C8" strokeWidth={0.25} strokeDasharray="0.75 0.5" />
          {QUESTION_MARK.cells.map((c) => (
            <rect key={`${c.x},${c.y}`} x={c.x + 1.5} y={c.y + 0.5} width={1} height={1} fill={c.fill} />
          ))}
        </g>
      )}
    </svg>
  );
}
