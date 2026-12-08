import { describe, expect, it } from 'vitest';
import { pickRadius, pinchStep } from '../src/ui/gestures';

describe('pinch gestures', () => {
  it('spreading the fingers zooms in around their midpoint', () => {
    const r = pinchStep({ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 50, y: 100 }, { x: 250, y: 100 });
    expect(r.factor).toBeCloseTo(2);
    expect(r.mid).toEqual({ x: 150, y: 100 });
    expect(r.pan).toEqual({ x: 0, y: 0 });
  });

  it('pinching zooms out', () => {
    expect(pinchStep({ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 50, y: 0 }, { x: 150, y: 0 }).factor).toBeCloseTo(0.5);
  });

  it('moving both fingers together pans without zooming', () => {
    const r = pinchStep({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 30, y: 40 }, { x: 130, y: 40 });
    expect(r.factor).toBeCloseTo(1);
    expect(r.pan).toEqual({ x: 30, y: 40 });
  });

  it('ignores fingers too close together to measure', () => {
    expect(pinchStep({ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 0, y: 0 }, { x: 50, y: 0 }).factor).toBe(1);
  });

  it('touch gets a bigger pick radius than a mouse', () => {
    expect(pickRadius('touch')).toBeGreaterThan(pickRadius('mouse'));
  });
});
