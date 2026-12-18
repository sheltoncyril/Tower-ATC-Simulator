import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { it } from 'vitest';
import { playShift } from '../../src/bot/controller';
import { Game } from '../../src/sim/game';
import { LEVELS } from '../../src/sim/levels';

/*
 * Soak test: the bot (src/bot) plays SOAK_SEEDS shifts of every level, on seeds spread over the range the
 * game itself picks from (level seed + 0..99,999), and appends one JSON line per shift to SOAK_OUT.
 * scripts/soak-report.mjs turns that into a report. A shift that is lost or never ends is reported there,
 * not failed here, so one bad level does not hide the others.
 *
 *   SOAK_SEEDS (default 10)   shifts per level
 *   SOAK_FIRST (default 0)    index of the first shift (to continue a run with other seeds)
 *   SOAK_LEVELS               comma-separated level ids (default: all but the tutorial)
 *   SOAK_OUT                  default soak-results/results.jsonl
 */
const N = Number(process.env.SOAK_SEEDS ?? 10);
const FIRST = Number(process.env.SOAK_FIRST ?? 0);
const ONLY = process.env.SOAK_LEVELS?.split(',').filter(Boolean);
const OUT = process.env.SOAK_OUT ?? 'soak-results/results.jsonl';
mkdirSync(dirname(OUT), { recursive: true });

for (const level of LEVELS.filter((l) => !l.tutorial && (!ONLY || ONLY.includes(l.id)))) {
  it(level.id, () => {
    for (let i = FIRST; i < FIRST + N; i++) {
      // A prime stride spreads the shifts over the game's seed range.
      const seed = level.seed + ((i * 7919) % 100_000);
      appendFileSync(OUT, `${JSON.stringify(playShift(new Game(level, seed)))}\n`);
    }
  });
}
