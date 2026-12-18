import { it } from 'vitest';
import { BotController } from '../../src/bot/controller';
import { Game } from '../../src/sim/game';
import { LEVELS } from '../../src/sim/levels';

/*
 * Replay one shift to see what happened (a soak failure, say):
 *
 *   LEVEL=lax-rush SEED=8525 npx vitest run -c tests/soak/vitest.config.ts watch
 *
 * Prints the radio log (GREP: a regex to filter it; FROM: first second) and, at the end, every aircraft
 * still on frequency. BOT: the bot stops playing at this time; T: stop the shift here; CMDS: a JSON list of
 * commands to issue then (to try another instruction by hand); AFTER: seconds to run after them.
 */
it('watch', () => {
  const level = LEVELS.find((l) => l.id === process.env.LEVEL);
  if (!level) throw new Error(`LEVEL must be one of: ${LEVELS.map((l) => l.id).join(', ')}`);
  const g = new Game(level, Number(process.env.SEED ?? level.seed));
  const bot = new BotController(g, { keepAll: true });
  const T = Number(process.env.T ?? 4 * 3600);
  const B = Number(process.env.BOT ?? T);
  let next = 0;
  while (!g.over && !g.won && g.t < T) {
    if (g.t >= next && g.t < B) {
      bot.tick();
      next = g.t + 1;
    }
    g.step(0.1);
  }
  for (const c of JSON.parse(process.env.CMDS ?? '[]')) console.log('issue', JSON.stringify(c), JSON.stringify(g.issue(c)));
  for (let i = 0; i < Number(process.env.AFTER ?? 0) * 10; i++) g.step(0.1);
  const re = new RegExp(process.env.GREP ?? '.');
  const from = Number(process.env.FROM ?? 0);
  for (const m of g.log) if (m.t >= from && re.test(`${m.callsign ?? ''} ${m.text}`)) console.log(`${Math.round(m.t)} ${m.who} ${m.callsign ?? ''}: ${m.text}`);
  for (const a of g.aircraft) console.log(`${a.callsign} ${a.kind} ${a.phase}${a.waitReason ? `/${a.waitReason}` : ''} [${g.available(a).join(',')}] ${g.statusText(a)}`);
  console.log(g.over ? `OVER ${g.over.reason}: ${g.over.detail}` : g.won ? 'WON' : 'NOT FINISHED', `t=${Math.round(g.t)} score=${Math.round(g.score)}`);
});
