"use client";

import { useSyncExternalStore } from "react";
import { sceneViewport, type Viewport } from "./world";

// Viewport size for the scene. Null on the server (the scene renders only in
// the browser). Ignores the phone keyboard (see sceneViewport).
let cachedKey = "";
let cachedViewport: Viewport | null = null;

/** A touch screen, or a focused text field: a resize may be an on-screen keyboard. */
function keyboardLikely(): boolean {
  const el = document.activeElement;
  const typing = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
  const touch = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  return typing || touch;
}

function viewportSnapshot(): Viewport | null {
  const key = `${window.innerWidth}x${window.innerHeight}`;
  if (key !== cachedKey) {
    cachedKey = key;
    cachedViewport = sceneViewport(
      cachedViewport,
      { width: window.innerWidth, height: window.innerHeight },
      keyboardLikely(),
    );
  }
  return cachedViewport;
}

function subscribeResize(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}

export function useViewport(): Viewport | null {
  return useSyncExternalStore(subscribeResize, viewportSnapshot, () => null);
}

// prefers-reduced-motion. True where it can't be read (server, tests), so
// nothing waits on an animation that won't play.
const QUERY = "(prefers-reduced-motion: reduce)";

function reducedMotionSnapshot(): boolean {
  return typeof window.matchMedia !== "function" || window.matchMedia(QUERY).matches;
}

function subscribeReducedMotion(onChange: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const mq = window.matchMedia(QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, reducedMotionSnapshot, () => true);
}

/** How long camera pans take; 0 with reduced motion. */
export const PAN_MS = 1400;
/** Number of jumps in a pan (CSS `steps()`), for the choppy pixel feel. */
export const PAN_STEPS = 14;

// Phone layout (below Tailwind's `lg`). False on the server.
const PHONE_QUERY = "(max-width: 1023px)";

function phoneSnapshot(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(PHONE_QUERY).matches;
}

function subscribePhone(onChange: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const mq = window.matchMedia(PHONE_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribePhone, phoneSnapshot, () => false);
}
