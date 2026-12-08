import { Game } from './game';
import type { LevelDef } from './levels';
import { tutorialSteps } from './tutorial';

/**
 * A shift in progress, saved as its seed plus every instruction and the step it was given at.
 * The simulation is deterministic with a fixed step (Game.stepDt), so replaying the instructions
 * rebuilds the exact same shift. Small (a few KB) and independent of the game's internal state.
 */
export interface SaveData {
  /** Build that wrote it: a different build may simulate differently, so it cannot be resumed. */
  build: string;
  levelId: string;
  seed: number;
  stepDt: number;
  steps: number;
  /** Time left over below one step (Game.acc), so the resumed shift steps at the same moments. */
  acc?: number;
  inputs: Game['inputs'];
  /** For the menu, and to check the rebuild. */
  t: number;
  score: number;
  completed: number;
  savedAt: number;
}

export function makeSave(g: Game, build: string, now = Date.now()): SaveData {
  return {
    build,
    levelId: g.level.id,
    seed: g.seed,
    stepDt: g.stepDt,
    steps: g.stepCount,
    acc: g.acc,
    inputs: g.inputs.map((i) => ({ ...i, cmd: { ...i.cmd } })),
    t: g.t,
    score: g.score,
    completed: g.completed,
    savedAt: now,
  };
}

/** Rebuild the shift. `ok` is false if the replay did not land on the saved score (a sim change). */
export function restoreSave(level: LevelDef, s: SaveData): { game: Game; ok: boolean } {
  const g = new Game(level, s.seed);
  if (level.tutorial) g.startTutorial(tutorialSteps());
  g.stepDt = s.stepDt;
  for (const input of s.inputs) {
    while (g.stepCount < input.n && !g.over && !g.won) g.step(g.stepDt);
    g.issue(input.cmd, input.role);
  }
  while (g.stepCount < s.steps && !g.over && !g.won) g.step(g.stepDt);
  g.acc = s.acc ?? 0;
  const ok = g.stepCount === s.steps && g.score === s.score && g.completed === s.completed && !g.over;
  return { game: g, ok };
}

/** Basic shape check for data read back from storage. */
export function isSave(x: unknown): x is SaveData {
  const s = x as SaveData;
  return !!s && typeof s.levelId === 'string' && typeof s.seed === 'number' && typeof s.stepDt === 'number' && Array.isArray(s.inputs) && typeof s.steps === 'number' && typeof s.build === 'string';
}
