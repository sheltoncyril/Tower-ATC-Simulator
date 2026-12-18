import { describe, expect, it } from 'vitest';
import { Autoplay } from '../src/bot/autoplay';
import { Game } from '../src/sim/game';
import { LEVELS } from '../src/sim/levels';

// Autoplay drives the bot from the screen's frame loop: 1/60 s steps and frames of any length.
describe('autoplay', () => {
  it('decides once per game second whatever the frame length', () => {
    const lv = LEVELS.find((l) => !l.tutorial)!;
    const g = new Game(lv, lv.seed);
    g.stepDt = 1 / 60;
    const ap = new Autoplay(g);
    const ticks: number[] = [];
    const tick = ap.bot.tick.bind(ap.bot);
    ap.bot.tick = () => {
      ticks.push(g.t);
      tick();
    };
    // Frames as at 8x and 1x speed, and a slow frame.
    for (const dt of [0.8, 0.8, 0.13, 0.017, 2.5, 0.8]) ap.advance(dt);
    for (let i = 1; i < ticks.length; i++) expect(ticks[i] - ticks[i - 1]).toBeGreaterThan(0.99);
    expect(ticks.length).toBeGreaterThanOrEqual(5);
    expect(ticks.length).toBeLessThanOrEqual(7);
  });

  it.each(['san-day', 'dub-morning'])('wins %s at screen step size with uneven frames', (id) => {
    const lv = LEVELS.find((l) => l.id === id)!;
    const g = new Game(lv, lv.seed + 777);
    g.stepDt = 1 / 60;
    const ap = new Autoplay(g);
    for (let n = 0; !g.won && !g.over && g.t < 4 * 3600; n++) ap.advance(n % 3 === 0 ? 0.8 : 0.27);
    expect(g.over).toBeNull();
    expect(g.won).toBe(true);
    expect(ap.bot.radioErrors).toEqual([]);
  }, 60_000);
});
