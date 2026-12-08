import { describe, expect, it } from 'vitest';
import { Camera } from '../src/ui/renderer';

const cam = () => {
  const c = new Camera();
  c.w = 800;
  c.h = 600;
  c.fit({ x: 0, y: 0 }, 2000);
  return c;
};

describe('camera glide back to the airport', () => {
  it('arrives at the target view and stops', () => {
    const c = cam();
    const home = { center: { ...c.center }, scale: c.scale };
    c.center = { x: 30000, y: -12000 };
    c.scale = home.scale * 0.1;
    c.animateTo(home.center, home.scale);
    let frames = 0;
    while (c.step(1 / 60)) frames++;
    expect(frames).toBeLessThan(120); // under two seconds at 60 fps
    expect(c.center).toEqual(home.center);
    expect(c.scale).toBe(home.scale);
    expect(c.target).toBeNull();
  });

  it('moves the same way at any frame rate', () => {
    const a = cam();
    const b = cam();
    for (const c of [a, b]) c.animateTo({ x: 5000, y: 5000 }, c.scale * 2);
    for (let i = 0; i < 6; i++) a.step(0.05);
    for (let i = 0; i < 18; i++) b.step(0.05 / 3);
    expect(a.center.x).toBeCloseTo(b.center.x, 3);
    expect(a.scale).toBeCloseTo(b.scale, 6);
  });

  it('a drag or wheel zoom by the user cancels the glide', () => {
    const c = cam();
    c.animateTo({ x: 5000, y: 0 }, c.scale);
    c.zoomAt({ x: 400, y: 300 }, 1.2);
    expect(c.target).toBeNull();
    c.animateTo({ x: 5000, y: 0 }, c.scale);
    c.stop();
    expect(c.step(0.1)).toBe(false);
  });

  it('knows when a point is off-screen', () => {
    const c = cam();
    expect(c.inView({ x: 0, y: 0 })).toBe(true);
    expect(c.inView({ x: 100000, y: 0 })).toBe(false);
  });
});
