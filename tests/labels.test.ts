import { describe, expect, it } from 'vitest';
import { TAG_SLOTS, type TagRect, layoutTags } from '../src/ui/labels';

const overlaps = (a: TagRect, b: TagRect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('data tag layout', () => {
  it('a lone aircraft gets the classic right-above tag', () => {
    const r = layoutTags([{ id: 'A', x: 100, y: 100, w: 90, h: 26 }]);
    expect(r.get('A')).toEqual({ rect: { x: 114, y: 70, w: 90, h: 26 }, slot: 0 });
  });

  it('a queue of aircraft at a holding point gets tags that do not overlap', () => {
    // Six aircraft 12 px apart in a line, like the LAX 25R queue.
    const items = Array.from({ length: 6 }, (_, i) => ({ id: `Q${i}`, x: 200 + i * 12, y: 200 + i * 6, w: 90, h: 26 }));
    const r = [...layoutTags(items).values()].map((v) => v.rect);
    for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) expect(overlaps(r[i], r[j]), `${i}/${j}`).toBe(false);
  });

  it('keeps last frame’s slot while it is still free (no jumping)', () => {
    const r = layoutTags([{ id: 'A', x: 100, y: 100, w: 90, h: 26 }], new Map([['A', 3]]));
    expect(r.get('A')!.slot).toBe(3);
  });

  it('when every slot is taken it picks the least overlap rather than failing', () => {
    const many = Array.from({ length: TAG_SLOTS.length + 3 }, (_, i) => ({ id: `X${i}`, x: 300, y: 300, w: 90, h: 26 }));
    const r = layoutTags(many);
    expect(r.size).toBe(many.length);
  });
});
