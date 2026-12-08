import { describe, expect, it } from 'vitest';
import { routeCrossings } from '../src/sim/airport';
import type { Aircraft, Game } from '../src/sim/game';
import { quietGame, runUntil } from './helpers';

const remaining = (g: Game, d: Aircraft) => {
  let m = Math.hypot(g.airport.nodes.get(d.route[d.seg + 1])!.pos.x - d.pos.x, g.airport.nodes.get(d.route[d.seg + 1])!.pos.y - d.pos.y);
  for (let i = d.seg + 2; i < d.route.length; i++) {
    const a = g.airport.nodes.get(d.route[i - 1])!.pos;
    const b = g.airport.nodes.get(d.route[i])!.pos;
    m += Math.hypot(a.x - b.x, a.y - b.y);
  }
  return m;
};

describe('take-off clearance before the holding point (FAA 3-9-10 ¶4, ICAO Doc 4444 7.9.3)', () => {
  it('far from the runway: refused with the reason, no clearance stored', () => {
    const g = quietGame('san-day');
    const d = g.spawnDeparture()!;
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    runUntil(g, () => d.phase === 'taxi' && d.speed > 3, 60);
    expect(remaining(g, d)).toBeGreaterThan(600);
    expect(g.available(d)).not.toContain('clearTakeoff');
    const r = g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/too far/);
    expect(d.takeoffCleared).toBe(false);
  });

  it('approaching the holding point with the runway clear: cleared, it rolls without stopping to call ready', () => {
    const g = quietGame('san-day');
    const d = g.spawnDeparture()!;
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    expect(runUntil(g, () => d.phase === 'taxi' && g.available(d).includes('clearTakeoff'), 600)).toBe(true);
    expect(g.issue({ callsign: d.callsign, kind: 'clearTakeoff' }).ok).toBe(true);
    expect(runUntil(g, () => d.phase === 'takeoff' || d.waitReason === 'holdingPoint', 300)).toBe(true);
    expect(d.phase).toBe('takeoff');
    expect(g.log.some((m) => m.callsign === d.callsign && /ready for departure/.test(m.text))).toBe(false);
    expect(g.over).toBeNull();
  });

  it('a runway still to cross on the way: no take-off clearance until it is crossed (FAA 3-9-10 ¶4)', () => {
    const g = quietGame('lga-crossing');
    let d: Aircraft | null = null;
    for (let i = 0; i < 12 && !d; i++) {
      const x = g.spawnDeparture();
      if (!x) break;
      g.issue({ callsign: x.callsign, kind: 'taxi' });
      if (routeCrossings(g.airport, x.route).length) d = x;
    }
    expect(d).not.toBeNull();
    const dep = d!;
    // Put it just short of its last crossing, within 600 m of the holding point if the layout allows.
    runUntil(g, () => !!dep.waitingCross || dep.phase !== 'taxi', 600);
    expect(g.takeoffWhileTaxiing(dep)).toMatch(/still to cross first|too far/);
    expect(g.available(dep)).not.toContain('clearTakeoff');
  });
});
