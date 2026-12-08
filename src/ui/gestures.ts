/** Two-finger map gestures, kept free of the DOM so they can be unit tested. */
export interface Pt {
  x: number;
  y: number;
}

/**
 * One step of a pinch: how much to zoom, around which screen point, and how far the
 * fingers' midpoint moved (two-finger pan). Returns a factor of 1 when the fingers
 * are too close together to measure reliably.
 */
export function pinchStep(a0: Pt, b0: Pt, a1: Pt, b1: Pt): { factor: number; mid: Pt; pan: Pt } {
  const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y);
  const d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y);
  const mid0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 };
  const mid = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 };
  const factor = d0 < 10 || d1 < 10 ? 1 : d1 / d0;
  return { factor, mid, pan: { x: mid.x - mid0.x, y: mid.y - mid0.y } };
}

/** Pick radius in CSS pixels: fingers need a bigger target than a mouse pointer. */
export const pickRadius = (pointerType: string): number => (pointerType === 'mouse' || pointerType === 'pen' ? 22 : 34);
