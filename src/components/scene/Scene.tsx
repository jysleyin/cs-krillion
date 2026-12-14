"use client";

import { useMemo } from "react";
import { BUG_SPRITES, QUESTION_MARK } from "@/lib/art/sprites";
import { TIERS, type Tier } from "@/lib/game/tiers";
import { PAN_STEPS, useViewport } from "@/lib/scene/hooks";
import { buildScene, bugPosition, cameraOffset, worldLayout, type CameraTarget } from "@/lib/scene/world";

interface SceneProps {
  camera: CameraTarget;
  /** Tiers caught today: drawn as bugs; the rest are faint "?" outlines. */
  caught: ReadonlySet<Tier>;
  /** Pan duration in ms (0 = jump, e.g. with reduced motion). */
  panMs: number;
}

/**
 * Full-screen pixel forest behind the game. Decorative (aria-hidden): the
 * height meter and the cards carry the same information as text.
 */
export function Scene({ camera, caught, panMs }: SceneProps) {
  const viewport = useViewport();
  const layout = useMemo(() => (viewport ? worldLayout(viewport) : null), [viewport]);
  const art = useMemo(() => (layout ? buildScene(layout.width) : null), [layout]);

  if (!viewport || !layout || !art) return <div aria-hidden="true" className="fixed inset-0 bg-sky-deep" />;

  const { scale } = layout;
  const pxWidth = layout.width * scale;
  const pxHeight = layout.height * scale;
  const x = -Math.floor((pxWidth - viewport.width) / 2);
  const y = -cameraOffset(camera, layout, viewport.height);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden bg-sky-deep">
      <div
        data-testid="scene-world"
        style={{
          width: pxWidth,
          height: pxHeight,
          transform: `translate3d(${x}px, ${y}px, 0)`,
          transition: panMs > 0 ? `transform ${panMs}ms steps(${PAN_STEPS}, end)` : "none",
        }}
      >
        <svg
          width={pxWidth}
          height={pxHeight}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          shapeRendering="crispEdges"
          className="block"
        >
          {art.sky.map((r, i) => (
            <rect key={`k${i}`} x={r.x} y={r.y} width={r.w} height={r.h} fill={r.fill} />
          ))}
          {art.stars.map((s, i) => (
            <rect key={`s${i}`} className="twinkle" style={{ animationDelay: `${s.delay}s` }} x={s.x} y={s.y} width={1} height={1} fill={s.fill} />
          ))}
          {art.rects.map((r, i) => (
            <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} fill={r.fill} />
          ))}
          {TIERS.map((tier) => {
            const pos = bugPosition(tier, art.centerX);
            return caught.has(tier) ? (
              <g key={tier} transform={`translate(${pos.x} ${pos.y})`}>
                {BUG_SPRITES[tier].cells.map((c) => (
                  <rect key={`${c.x},${c.y}`} x={c.x} y={c.y} width={1} height={1} fill={c.fill} />
                ))}
              </g>
            ) : (
              <g key={tier} transform={`translate(${pos.x} ${pos.y})`} opacity={0.35}>
                <rect x={0} y={0} width={8} height={1} fill="#9AA6C8" />
                <rect x={0} y={7} width={8} height={1} fill="#9AA6C8" />
                <rect x={0} y={1} width={1} height={6} fill="#9AA6C8" />
                <rect x={7} y={1} width={1} height={6} fill="#9AA6C8" />
                {QUESTION_MARK.cells.map((c) => (
                  <rect key={`${c.x},${c.y}`} x={c.x + 2} y={c.y + 1} width={1} height={1} fill={c.fill} />
                ))}
              </g>
            );
          })}
          {art.fireflies.map((f, i) => (
            <rect key={`f${i}`} className="firefly" style={{ animationDelay: `${f.delay}s` }} x={f.x} y={f.y} width={1} height={1} fill={f.fill} />
          ))}
        </svg>
      </div>
    </div>
  );
}
