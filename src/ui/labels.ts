/**
 * Data-block placement: each aircraft's tag goes to the first of a few positions around the symbol
 * that does not overlap a tag already placed, keeping last frame's position while it stays free so
 * tags do not jump about. Busy holding points (LAX, Dubai) stay readable.
 */

export interface TagRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TagInput {
  id: string;
  /** Aircraft symbol on screen. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Offsets of the tag's top-left corner from the symbol: right-above first (the classic radar tag). */
export const TAG_SLOTS: readonly ((w: number, h: number) => { dx: number; dy: number })[] = [
  () => ({ dx: 14, dy: -30 }),
  (w) => ({ dx: -14 - w, dy: -30 }),
  () => ({ dx: 14, dy: 8 }),
  (w) => ({ dx: -14 - w, dy: 8 }),
  (_w, h) => ({ dx: 14, dy: -34 - h }),
  (w, h) => ({ dx: -14 - w, dy: -34 - h }),
  (_w, h) => ({ dx: 14, dy: 12 + h }),
  (w, h) => ({ dx: -14 - w, dy: 12 + h }),
];

function overlap(a: TagRect, b: TagRect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Place tags in priority order (the caller sorts: selected first, then emergencies, ...).
 * `previous` holds last frame's slot per id. Returns the rectangle and slot per id.
 */
export function layoutTags(items: readonly TagInput[], previous: ReadonlyMap<string, number> = new Map()): Map<string, { rect: TagRect; slot: number }> {
  const placed: TagRect[] = [];
  const out = new Map<string, { rect: TagRect; slot: number }>();
  for (const it of items) {
    const rectFor = (slot: number): TagRect => {
      const o = TAG_SLOTS[slot](it.w, it.h);
      return { x: it.x + o.dx, y: it.y + o.dy, w: it.w, h: it.h };
    };
    const cost = (r: TagRect) => placed.reduce((sum, p) => sum + overlap(r, p), 0);
    const prev = previous.get(it.id);
    let best = prev !== undefined && prev < TAG_SLOTS.length && cost(rectFor(prev)) === 0 ? prev : -1;
    if (best < 0) {
      let bestCost = Infinity;
      for (let slot = 0; slot < TAG_SLOTS.length; slot++) {
        const c = cost(rectFor(slot));
        if (c < bestCost) {
          bestCost = c;
          best = slot;
          if (c === 0) break;
        }
      }
    }
    const rect = rectFor(best);
    placed.push(rect);
    out.set(it.id, { rect, slot: best });
  }
  return out;
}

/**
 * Text beside the arrow at the map edge for an aircraft that is off-screen. Arrivals on final
 * show the same figure as their strip and the inbound list: nautical miles along the approach to
 * the runway threshold. Everyone else shows nautical miles from the airport, never from the middle
 * of the screen, which moves as you pan and so disagreed with the strip.
 */
export function offscreenLabel(
  ac: { callsign: string; phase: string; finalDist: number; pos: { x: number; y: number } },
  field: { x: number; y: number },
): string {
  if (ac.phase === 'final') return `${ac.callsign} ${(Math.max(0, ac.finalDist) / 1852).toFixed(1)}NM final`;
  const d = Math.hypot(ac.pos.x - field.x, ac.pos.y - field.y);
  return `${ac.callsign} ${(d / 1852).toFixed(1)}NM from field`;
}
