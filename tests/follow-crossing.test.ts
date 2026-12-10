import { describe, expect, it } from 'vitest';
import { quietGame, runUntil } from './helpers';

/*
 * "Follow" never clears a runway crossing: each aircraft needs its own (FAA 7110.65 3-7-2 ¶3: hold
 * short instructions / crossing clearance to each aircraft; ICAO Doc 4444 7.6.3 / 12.3.4.9 CROSS RUNWAY
 * to the aircraft concerned). A follower stops at the hold line after its leader has crossed.
 */
describe('a follower does not cross on its leader\'s clearance', () => {
  for (const icao of [false, true]) {
    it(icao ? 'ICAO' : 'FAA', () => {
      const g = quietGame('lga-crossing', { readbackErrorChance: 0, blockedChance: 0 });
      if (icao) g.airport.region = 'ICAO';
      const a = g.spawnDeparture()!;
      g.issue({ callsign: a.callsign, kind: 'taxi' });
      g.advance(15);
      const b = g.spawnDeparture()!;
      g.issue({ callsign: b.callsign, kind: 'taxi' });
      runUntil(g, () => b.phase === 'taxi', 30);
      b.sequence = { kind: 'follow', cs: a.callsign };
      expect(runUntil(g, () => !!a.waitingCross, 600)).toBe(true);
      const r = a.waitingCross!;
      g.issue({ callsign: a.callsign, kind: 'cross' });
      let entered = false;
      runUntil(g, () => {
        if (!b.crossCleared.has(r) && g.airport.nodes.get(b.route[b.seg])?.runways.includes(r)) entered = true;
        return b.waitingCross === r;
      }, 600);
      expect(entered).toBe(false);
      expect(b.waitingCross).toBe(r);
      expect(b.speed).toBe(0);
      expect(g.available(b)).toContain('cross');
    });
  }
});
