"use client";

import { memo, useMemo, type CSSProperties } from "react";
import { SPARKS } from "@/lib/art/burst";
import { BUG_SPRITES, GOLDEN_BUTTERFLY } from "@/lib/art/sprites";
import { TIERS, type Tier } from "@/lib/game/tiers";
import { PAN_STEPS, useViewport } from "@/lib/scene/hooks";
import { PixelCanvas } from "./PixelCanvas";
import { buildScene, bugPosition, cameraOffset, worldLayout, type CameraTarget } from "@/lib/scene/world";

interface SceneProps {
  camera: CameraTarget;
  /** Tiers caught today, drawn as bugs; uncaught tiers aren't drawn. */
  caught: ReadonlySet<Tier>;
  /** Pan duration in ms (0 = jump, e.g. with reduced motion). */
  panMs: number;
  /**
   * Set (to the prompt ID) when an Edge Case was just caught and the camera
   * has reached the treetop: the butterfly bursts and glows gold once.
   */
  burstKey?: number | null;
}

/**
 * The just-caught butterfly, like an achievement: it pops (grows, then shrinks
 * back) and wiggles, glowing gold before it fades to its normal colors, while
 * sparks burst out. The sparks sit outside the popping group so they don't turn.
 */
function ButterflyBurst() {
  return (
    <>
      <g className="edge-pop">
        {BUG_SPRITES.edge_case.cells.map((c) => (
          <rect key={`${c.x},${c.y}`} x={c.x} y={c.y} width={1} height={1} fill={c.fill} />
        ))}
        <g className="edge-gold">
          {GOLDEN_BUTTERFLY.cells.map((c) => (
            <rect key={`${c.x},${c.y}`} x={c.x} y={c.y} width={1} height={1} fill={c.fill} />
          ))}
        </g>
      </g>
      <g className="edge-burst">
        {SPARKS.map((s, i) => (
          <rect
            key={i}
            className="edge-spark"
            x={4 - s.size / 2}
            y={4 - s.size / 2}
            width={s.size}
            height={s.size}
            fill={s.color}
            style={{ "--dx": `${s.dx}px`, "--dy": `${s.dy}px`, animationDelay: `${s.delay}ms` } as CSSProperties}
          />
        ))}
      </g>
    </>
  );
}

/**
 * Full-screen pixel forest behind the game. Decorative (aria-hidden): the
 * height meter and the cards carry the same information as text.
 */
export const Scene = memo(SceneView, sameSceneProps);

/**
 * The game re-renders every timer tick with a fresh camera object; the scene
 * only needs to re-render when what it shows actually changes.
 */
function sameSceneProps(a: SceneProps, b: SceneProps): boolean {
  return (
    sameCamera(a.camera, b.camera) &&
    a.caught === b.caught &&
    a.panMs === b.panMs &&
    (a.burstKey ?? null) === (b.burstKey ?? null)
  );
}

function sameCamera(a: CameraTarget, b: CameraTarget): boolean {
  if (a.kind === "top" || b.kind === "top") return a.kind === b.kind;
  return a.meters === b.meters;
}

function SceneView({ camera, caught, panMs, burstKey = null }: SceneProps) {
  const viewport = useViewport();
  const layout = useMemo(() => (viewport ? worldLayout(viewport) : null), [viewport]);
  const art = useMemo(() => (layout ? buildScene(layout.width) : null), [layout]);

  if (!viewport || !layout || !art) return <div aria-hidden="true" className="fixed inset-0 bg-sky-deep" />;

  const { scale } = layout;
  const pxWidth = layout.width * scale;
  const pxHeight = layout.height * scale;
  const x = -Math.floor((pxWidth - viewport.width) / 2);
  const y = -cameraOffset(camera, layout, viewport.height);
  const svgProps = {
    width: pxWidth,
    height: pxHeight,
    viewBox: `0 0 ${layout.width} ${layout.height}`,
    shapeRendering: "crispEdges",
    className: "absolute top-0 left-0 block",
  } as const;

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden bg-sky-deep">
      <div
        data-testid="scene-world"
        className="relative"
        style={{
          width: pxWidth,
          height: pxHeight,
          transform: `translate3d(${x}px, ${y}px, 0)`,
          transition: panMs > 0 ? `transform ${panMs}ms steps(${PAN_STEPS}, end)` : "none",
        }}
      >
        {/* Static art is pre-rendered into small canvases; only what animates or
            changes (stars, bugs, fireflies) stays SVG. Stars sit behind the trees. */}
        <PixelCanvas width={layout.width} height={layout.height} rects={art.sky} scale={scale} />
        <svg {...svgProps}>
          {art.stars.map((s, i) => (
            <rect key={`s${i}`} className="twinkle" style={{ animationDelay: `${s.delay}s` }} x={s.x} y={s.y} width={1} height={1} fill={s.fill} />
          ))}
        </svg>
        <PixelCanvas width={layout.width} height={layout.height} rects={art.rects} scale={scale} />
        <svg {...svgProps}>
          {TIERS.map((tier) => {
            if (!caught.has(tier)) return null; // uncaught tiers aren't drawn
            const pos = bugPosition(tier, art.centerX);
            return (
              <g key={tier} transform={`translate(${pos.x} ${pos.y})`}>
                {tier === "edge_case" && burstKey != null ? (
                  <ButterflyBurst key={burstKey} />
                ) : (
                  BUG_SPRITES[tier].cells.map((c) => (
                    <rect key={`${c.x},${c.y}`} x={c.x} y={c.y} width={1} height={1} fill={c.fill} />
                  ))
                )}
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
