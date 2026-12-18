import { BotController, playShift } from '../src/bot/controller';
import type { Game } from '../src/sim/game';

/*
 * The automated controller lives in src/bot (it plays through the radio, like a player). These helpers
 * keep one bot per game, so tests can drive a shift a tick at a time.
 */
const bots = new WeakMap<Game, BotController>();

export function botFor(g: Game): BotController {
  let b = bots.get(g);
  if (!b) {
    b = new BotController(g);
    bots.set(g, b);
  }
  return b;
}

/** One bot decision round (call about once a second of game time). */
export function botTick(g: Game): void {
  botFor(g).tick();
}

/** Play the shift to its end (or `maxSeconds`). */
export function botPlay(g: Game, maxSeconds = 4 * 3600): void {
  playShift(g, { maxSeconds, bot: botFor(g) });
}
