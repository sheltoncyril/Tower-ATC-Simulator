import { describe, expect, it } from 'vitest';
import { Game } from '../src/sim/game';
import { isSave, makeSave, restoreSave } from '../src/sim/save';
import { botTick } from './bot';
import { LEVELS } from './helpers';

/** Play like the browser does: uneven frame times, 1/60 s fixed steps, instructions between frames. */
function play(g: Game, seconds: number, seed = 1) {
  let x = seed;
  const end = g.t + seconds;
  while (g.t < end && !g.over && !g.won) {
    x = (x * 1103515245 + 12345) % 2147483648;
    g.advance(0.008 + (x % 1000) / 1000 / 25); // 8-48 ms frames
    if (x % 7 === 0) botTick(g);
  }
}

const state = (g: Game) => ({
  t: g.t.toFixed(6),
  score: g.score,
  completed: g.completed,
  log: g.log.length,
  aircraft: g.aircraft.map((a) => `${a.callsign}:${a.phase}:${a.pos.x.toFixed(3)},${a.pos.y.toFixed(3)}`),
});

describe('save and resume a shift', () => {
  for (const id of ['san-day', 'lga-crossing', 'dub-morning']) {
    it(`${id}: the rebuilt shift is identical to the one saved`, () => {
      const level = LEVELS.find((l) => l.id === id)!;
      const g = new Game(level, level.seed + 77);
      g.stepDt = 1 / 60;
      play(g, 900);
      expect(g.inputs.length).toBeGreaterThan(5);
      const save = JSON.parse(JSON.stringify(makeSave(g, 'test')));
      expect(isSave(save)).toBe(true);
      const t0 = performance.now();
      const { game, ok } = restoreSave(level, save);
      console.log(id, 'restore of', save.steps, 'steps took', Math.round(performance.now() - t0), 'ms');
      expect(ok).toBe(true);
      expect(state(game)).toEqual(state(g));
      // And it carries on the same way.
      play(g, 120, 5);
      play(game, 120, 5);
      expect(state(game)).toEqual(state(g));
    }, 60_000);
  }

  it('a save that does not replay to the same score is flagged', () => {
    const level = LEVELS.find((l) => l.id === 'san-day')!;
    const g = new Game(level, 5);
    g.stepDt = 1 / 60;
    play(g, 300);
    const save = makeSave(g, 'test');
    save.score += 1;
    expect(restoreSave(level, save).ok).toBe(false);
  });

  it('rejects malformed data', () => {
    expect(isSave(null)).toBe(false);
    expect(isSave({ levelId: 'x' })).toBe(false);
  });
});
