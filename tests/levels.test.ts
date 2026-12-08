import { describe, expect, it } from 'vitest';
import { Game } from '../src/sim/game';
import { LEVELS } from '../src/sim/levels';
import { botPlay } from './bot';

describe('levels are completable by a careful controller', () => {
  for (const level of LEVELS.filter((l) => !l.tutorial)) {
    it(level.id, () => {
      const g = new Game(level);
      botPlay(g);
      const info = `${g.over?.reason ?? ''} ${g.over?.detail ?? ''} score=${Math.round(g.score)} done=${g.completed}/${level.goal} t=${Math.round(g.t)}`;
      expect(g.over, info).toBeNull();
      expect(g.won, info).toBe(true);
      process.stderr.write(`${level.id}: ${info} goArounds=${g.stats.goArounds} sep=${g.stats.separationLosses}\n`);
      // A whole shift is simulated (about 3 s locally, over 5 s under CI coverage instrumentation).
    }, 30_000);
  }
});
