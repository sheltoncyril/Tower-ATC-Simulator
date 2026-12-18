import { describe, expect, it } from 'vitest';
import { BotController, playShift } from '../src/bot/controller';
import { Game } from '../src/sim/game';
import { LEVELS } from '../src/sim/levels';

/*
 * Every level can be completed by a careful controller: the bot in src/bot, which sees only what a player
 * sees and talks on the radio. Each level is played on its own seed and on one other shift (the game picks a
 * random seed per shift); `npm run soak` plays many more (see docs/BOT.md).
 */
describe('levels are completable by a careful controller', () => {
  for (const level of LEVELS.filter((l) => !l.tutorial)) {
    for (const seed of [level.seed, level.seed + 50_021]) {
      it(`${level.id} (seed ${seed})`, () => {
        const g = new Game(level, seed);
        const bot = new BotController(g);
        const r = playShift(g, { bot });
        const info = `${r.outcome} ${r.reason ?? ''} ${r.detail ?? ''} score=${r.score} done=${r.completed}/${r.goal} t=${r.t} ${(r.stuck ?? []).join(' | ')}`;
        expect(g.over, info).toBeNull();
        expect(r.outcome, info).toBe('won');
        // Everything the bot said was understood as meant (the radio box's own suggestions).
        expect(bot.radioErrors).toEqual([]);
        process.stderr.write(`${level.id}/${seed}: ${r.stars}* score=${r.score}/${r.maxScore} penalties=${r.penaltyPoints} delay=${r.delayPoints} t=${r.t}\n`);
        // A whole shift is simulated (a few seconds; longer under CI coverage instrumentation).
      }, 60_000);
    }
  }
});
