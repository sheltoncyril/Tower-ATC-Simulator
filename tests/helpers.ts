import { Game } from '../src/sim/game';
import { LEVELS, type LevelDef, levelById } from '../src/sim/levels';

/** A quiet copy of a level: no automatic traffic, no scripted emergencies. */
export function quietLevel(id: string, extra: Partial<LevelDef> = {}): LevelDef {
  const l = levelById(id);
  return { ...l, tutorial: true, emergencies: [], windshearChance: 0, goal: 99, ...extra };
}

export function quietGame(id = 'san-day', extra: Partial<LevelDef> = {}): Game {
  return new Game(quietLevel(id, extra));
}

/** Run until predicate holds or timeout (sim seconds). Returns whether it held. */
export function runUntil(g: Game, pred: () => boolean, maxSeconds = 600): boolean {
  const end = g.t + maxSeconds;
  while (g.t < end) {
    if (pred()) return true;
    if (g.over) return pred();
    g.step(0.1);
  }
  return pred();
}

export { LEVELS };
