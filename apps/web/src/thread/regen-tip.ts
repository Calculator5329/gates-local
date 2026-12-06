import { useSyncExternalStore } from "react";

// external: Chromium fires mouseover on a button that lands under a still pointer, reopening its tip
const SLOP_PX = 2;
let clickAt: { readonly x: number; readonly y: number } | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function moved(e: { clientX: number; clientY: number }): void {
  if (clickAt === null || Math.hypot(e.clientX - clickAt.x, e.clientY - clickAt.y) <= SLOP_PX) return;
  clickAt = null;
  document.removeEventListener("pointermove", moved);
  emit();
}

// why: a key press (detail 0) has no pointer to wait on, and its focus tip is the person's own
export function quietRegenTip(e: { readonly detail: number; readonly clientX: number; readonly clientY: number }): void {
  if (e.detail === 0) return;
  clickAt = { x: e.clientX, y: e.clientY };
  document.addEventListener("pointermove", moved);
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const quiet = () => clickAt !== null;
const loud = () => false;

export const useRegenTipQuiet = (): boolean => useSyncExternalStore(subscribe, quiet, loud);
