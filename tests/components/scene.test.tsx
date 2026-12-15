// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Scene } from "@/components/scene/Scene";
import type { Tier } from "@/lib/game/tiers";
import type { CameraTarget } from "@/lib/scene/world";

// Count the scene's renders: it reads the viewport once per render.
const viewportReads = vi.hoisted(() => ({ n: 0 }));
vi.mock("@/lib/scene/hooks", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/scene/hooks")>();
  return {
    ...real,
    useViewport: () => {
      viewportReads.n++;
      return real.useViewport();
    },
  };
});

beforeEach(() => {
  // jsdom has no canvas; the scene only needs a context to draw into.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ clearRect() {}, fillRect() {} } as never);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Scene", () => {
  it("re-renders only when what it shows changes, not on every game tick", () => {
    const caught = new Set<Tier>(["junior"]);
    const view = (camera: CameraTarget, panMs = 1400) => <Scene camera={camera} caught={caught} panMs={panMs} />;

    const { rerender } = render(view({ kind: "meters", meters: 26 }));
    const first = viewportReads.n;
    // The game builds a fresh camera object every tick: same place, no re-render.
    rerender(view({ kind: "meters", meters: 26 }));
    rerender(view({ kind: "meters", meters: 26 }));
    expect(viewportReads.n).toBe(first);

    rerender(view({ kind: "meters", meters: 38 })); // moved
    expect(viewportReads.n).toBe(first + 1);
    rerender(view({ kind: "top" }));
    expect(viewportReads.n).toBe(first + 2);
    rerender(view({ kind: "top" }, 0)); // pan speed changed
    expect(viewportReads.n).toBe(first + 3);
  });
});
