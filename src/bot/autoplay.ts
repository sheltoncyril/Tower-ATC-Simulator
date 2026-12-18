import type { Game } from '../sim/game';
import { BotController } from './controller';

/**
 * Autoplay: the bot runs the tower while the player watches. Wraps Game.advance so the bot decides once
 * per second of game time at any speed (frames at 8x cover several seconds), the same rhythm as the
 * soak tests in tests/soak.
 */
export class Autoplay {
  readonly bot: BotController;
  private next: number;

  constructor(readonly g: Game) {
    this.bot = new BotController(g);
    this.next = g.t;
  }

  /** Move the clock on by `seconds`, letting the bot transmit each time a game second comes due. */
  advance(seconds: number): void {
    const g = this.g;
    let remain = seconds;
    // Floating sums of 1/60 s steps land a hair short of the due time: allow for that.
    const eps = 1e-6;
    while (remain > eps && !g.over && !g.won) {
      if (g.t >= this.next - eps) {
        this.bot.tick();
        this.next = g.t + 1;
      }
      const chunk = Math.min(remain, Math.max(g.stepDt, this.next - g.t));
      g.advance(chunk);
      remain -= chunk;
    }
    // A frame that ended exactly on the due time decides now, not one frame late.
    if (!g.over && !g.won && g.t >= this.next - eps) {
      this.bot.tick();
      this.next = g.t + 1;
    }
  }
}
