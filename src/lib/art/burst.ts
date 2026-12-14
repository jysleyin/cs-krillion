// Pixel sparks for the Edge Case catch: two rings bursting out of the
// butterfly. Fixed layout (no randomness), so the burst is the same every
// time. Units are art pixels in the scene.

export const SPARK_COLORS = ["#FFC83D", "#FFF1B8", "#FF7A59", "#E8ECF8"];

export interface Spark {
  /** Where the spark ends up, from the butterfly's center. */
  dx: number;
  dy: number;
  size: number;
  color: string;
  /** Start delay in ms. */
  delay: number;
}

const RINGS = [
  { count: 8, dist: 12, size: 2, delay: 0, offset: 0 },
  { count: 12, dist: 20, size: 1, delay: 120, offset: 15 },
];

export const SPARKS: readonly Spark[] = RINGS.flatMap((ring, r) =>
  Array.from({ length: ring.count }, (_, i) => {
    const angle = ((i * 360) / ring.count + ring.offset) * (Math.PI / 180);
    return {
      dx: Math.round(Math.cos(angle) * ring.dist),
      dy: Math.round(Math.sin(angle) * ring.dist),
      size: ring.size,
      color: SPARK_COLORS[(i + r) % SPARK_COLORS.length],
      delay: ring.delay + (i % 3) * 40,
    };
  }),
);
