// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RingTimer } from "@/components/game/RingTimer";

afterEach(cleanup);

/** The progress ring's dash offset as a fraction of its length (0 = full, 1 = empty). */
function emptied(): number {
  const ring = screen.getByRole("timer").querySelectorAll("circle")[1];
  return Number(ring.getAttribute("stroke-dashoffset")) / Number(ring.getAttribute("stroke-dasharray"));
}

describe("RingTimer", () => {
  it("shows whole seconds left, rounded up, with an accessible label", () => {
    render(<RingTimer secondsLeft={12.3} />);
    const timer = screen.getByRole("timer");
    expect(timer.textContent).toBe("13");
    expect(timer.getAttribute("aria-label")).toBe("13 seconds left");
  });

  it("empties the ring as time runs out", () => {
    const { rerender } = render(<RingTimer secondsLeft={25} />);
    expect(emptied()).toBeCloseTo(0);
    rerender(<RingTimer secondsLeft={12.5} />);
    expect(emptied()).toBeCloseTo(0.5);
    rerender(<RingTimer secondsLeft={0} />);
    expect(emptied()).toBeCloseTo(1);
  });

  it("turns red for the last 5 seconds", () => {
    const { rerender } = render(<RingTimer secondsLeft={6} />);
    expect(screen.getByRole("timer").className).toContain("text-accent");
    rerender(<RingTimer secondsLeft={5} />);
    expect(screen.getByRole("timer").className).toContain("text-danger");
  });
});
