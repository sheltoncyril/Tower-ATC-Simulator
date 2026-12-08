import { it } from 'vitest';
import { Game } from '../src/sim/game';
import { levelById } from '../src/sim/levels';
import { botTick } from './bot';
it('dbg', () => {
  const g = new Game(levelById('fra-west'));
  let seen = 0;
  while (!g.over && g.t < 760) { botTick(g); g.step(0.1);
    const n = g.log.length; for (const m of g.log.slice(seen)) if (/going around|MAYDAY/.test(m.text)) { console.log(Math.round(m.t), m.text); for (const a of g.aircraft) if (!g.isAirborne(a) || a.phase==='final') console.log('   ', a.callsign, a.phase, a.waitReason, Math.round(a.finalDist), a.runwayId, Math.round(a.speed), a.type.icao); } seen = n; }
});
