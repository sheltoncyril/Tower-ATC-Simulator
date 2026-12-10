import { describe, expect, it } from 'vitest';
import { PENALTY } from '../src/sim/game';
import { quietGame, runUntil } from './helpers';

describe('safety rules', () => {
  it('crossing a runway in front of a landing aircraft is a runway incursion (KLAX)', () => {
    const g = quietGame('lax-south');
    const arr = g.spawnArrival({ dist: 2200, force: true })!;
    g.issue({ callsign: arr.callsign, kind: 'clearLand' });
    const dep = g.spawnDeparture()!;
    g.issue({ callsign: dep.callsign, kind: 'taxi' });
    // A departure does not cross 25L at LAX, so put an arrival that needs to cross 25R
    // on the ground first and make it cross while a departure rolls on 25R.
    expect(runUntil(g, () => arr.waitReason === 'vacated', 300)).toBe(true);
    g.issue({ callsign: arr.callsign, kind: 'taxi' });
    expect(runUntil(g, () => arr.waitingCross === '07L/25R', 300)).toBe(true);
    expect(runUntil(g, () => dep.waitReason === 'holdingPoint', 900)).toBe(true);
    g.issue({ callsign: dep.callsign, kind: 'clearTakeoff' });
    expect(runUntil(g, () => dep.phase === 'takeoff', 60)).toBe(true);
    g.issue({ callsign: arr.callsign, kind: 'cross' });
    runUntil(g, () => !!g.over, 120);
    // The crossing cleared about 2 km ahead of the roll: penalised, not a collision.
    expect(g.scoreEvents.some((e) => e.rule === 'runwayIncursion' && e.callsign === arr.callsign)).toBe(true);
    expect(g.scoreEvents.some((e) => e.rule === 'crossAhead')).toBe(true);
    expect(g.over).toBeNull();
  });

  it('crossing after the departure is airborne is safe (KLAX)', () => {
    const g = quietGame('lax-south');
    const arr = g.spawnArrival({ dist: 2200, force: true })!;
    g.issue({ callsign: arr.callsign, kind: 'clearLand' });
    const dep = g.spawnDeparture()!;
    g.issue({ callsign: dep.callsign, kind: 'taxi' });
    expect(runUntil(g, () => arr.waitReason === 'vacated', 300)).toBe(true);
    g.issue({ callsign: arr.callsign, kind: 'taxi' });
    expect(runUntil(g, () => dep.waitReason === 'holdingPoint', 900)).toBe(true);
    g.issue({ callsign: dep.callsign, kind: 'clearTakeoff' });
    expect(runUntil(g, () => dep.phase === 'climb', 120)).toBe(true);
    g.issue({ callsign: arr.callsign, kind: 'cross' });
    expect(runUntil(g, () => arr.phase === 'parked', 900)).toBe(true);
    expect(g.over).toBeNull();
  });

  it('a departure rolling through the intersection while an arrival lands is an incursion (KLGA)', () => {
    const g = quietGame('lga-crossing');
    const dep = g.spawnDeparture()!;
    g.issue({ callsign: dep.callsign, kind: 'taxi' });
    expect(runUntil(g, () => dep.waitingCross !== null, 600)).toBe(true);
    g.issue({ callsign: dep.callsign, kind: 'cross' });
    expect(runUntil(g, () => dep.waitReason === 'holdingPoint', 600)).toBe(true);
    const arr = g.spawnArrival({ dist: 1000, force: true })!;
    g.issue({ callsign: arr.callsign, kind: 'clearLand' });
    g.issue({ callsign: dep.callsign, kind: 'clearTakeoff' });
    runUntil(g, () => !!g.over, 200);
    expect(g.scoreEvents.some((e) => e.rule === 'intersectingRunway')).toBe(true);
    expect(g.scoreEvents.some((e) => e.rule === 'runwayIncursion')).toBe(true);
  });

  it('a controller go-around for an occupied runway is rewarded, an unnecessary one penalised', () => {
    const g = quietGame();
    const a1 = g.spawnArrival({ dist: 6000, force: true })!;
    g.issue({ callsign: a1.callsign, kind: 'goAround' });
    expect(g.score).toBe(PENALTY.unnecessaryGoAround);
    const g2 = quietGame();
    const dep = g2.spawnDeparture()!;
    g2.issue({ callsign: dep.callsign, kind: 'taxi' });
    expect(runUntil(g2, () => dep.waitReason === 'holdingPoint', 600)).toBe(true);
    g2.issue({ callsign: dep.callsign, kind: 'lineUp' });
    expect(runUntil(g2, () => dep.phase === 'lined', 120)).toBe(true);
    // No landing clearance: with LUAW traffic that would itself break 7110.65 3-9-4 ¶3.a.1.
    const a2 = g2.spawnArrival({ dist: 4000, force: true })!;
    g2.issue({ callsign: a2.callsign, kind: 'goAround' });
    expect(g2.score).toBeGreaterThan(0);
  });

  it('a go-around followed closely by a departure loses separation', () => {
    const g = quietGame();
    const dep = g.spawnDeparture()!;
    g.issue({ callsign: dep.callsign, kind: 'taxi' });
    expect(runUntil(g, () => dep.waitReason === 'holdingPoint', 600)).toBe(true);
    const arr = g.spawnArrival({ dist: 2600, force: true })!;
    g.issue({ callsign: arr.callsign, kind: 'goAround' });
    expect(runUntil(g, () => arr.finalDist < -2000 || arr.alt > 100, 60)).toBe(true);
    g.issue({ callsign: dep.callsign, kind: 'clearTakeoff' });
    runUntil(g, () => g.stats.separationLosses > 0 || !!g.over, 300);
    expect(g.stats.separationLosses + (g.over ? 1 : 0)).toBeGreaterThan(0);
  });

  it('two departures: second rolling before first is airborne is an incursion', () => {
    const g = quietGame();
    const d1 = g.spawnDeparture()!;
    const d2 = g.spawnDeparture()!;
    g.issue({ callsign: d1.callsign, kind: 'taxi' });
    expect(runUntil(g, () => d1.waitReason === 'holdingPoint', 600)).toBe(true);
    g.issue({ callsign: d2.callsign, kind: 'taxi' });
    g.issue({ callsign: d1.callsign, kind: 'clearTakeoff' });
    expect(runUntil(g, () => d1.phase === 'takeoff', 60)).toBe(true);
    expect(runUntil(g, () => d2.waitReason === 'holdingPoint' || d1.phase === 'climb', 600)).toBe(true);
    if (d1.phase === 'takeoff') {
      g.issue({ callsign: d2.callsign, kind: 'lineUp' });
      runUntil(g, () => !!g.over, 60);
      expect(g.over?.reason).toBe('Runway incursion');
    }
  });

  it('commands that do not fit the situation are refused without side effects', () => {
    const g = quietGame();
    const arr = g.spawnArrival({ dist: 8000, force: true })!;
    const r = g.issue({ callsign: arr.callsign, kind: 'clearTakeoff' });
    expect(r.ok).toBe(false);
    expect(arr.phase).toBe('final');
    expect(g.issue({ callsign: 'XXX999', kind: 'goAround' }).ok).toBe(false);
  });

  it('taxiing aircraft keep their distance and hold position on request', () => {
    const g = quietGame();
    const d1 = g.spawnDeparture()!;
    const d2 = g.spawnDeparture()!;
    g.issue({ callsign: d1.callsign, kind: 'taxi' });
    g.issue({ callsign: d2.callsign, kind: 'taxi' });
    let minD = Infinity;
    runUntil(g, () => {
      const d = Math.hypot(d1.pos.x - d2.pos.x, d1.pos.y - d2.pos.y);
      if (d1.phase === 'taxi' && d2.phase === 'taxi') minD = Math.min(minD, d);
      return d1.waitReason === 'holdingPoint' && d2.phase === 'taxi' && d2.speed === 0;
    }, 900);
    expect(minD).toBeGreaterThan(40);
    g.issue({ callsign: d1.callsign, kind: 'clearTakeoff' });
    g.issue({ callsign: d2.callsign, kind: 'holdPosition' });
    g.advance(60);
    expect(d2.speed).toBe(0);
    g.issue({ callsign: d2.callsign, kind: 'continueTaxi' });
    expect(runUntil(g, () => d2.waitReason === 'holdingPoint', 300)).toBe(true);
  });
});

describe('emergencies (scripted)', () => {
  it('a departure engine failure returns as an emergency arrival', () => {
    const g = quietGame();
    const d = g.spawnDeparture({ emergency: 'departureEngine' })!;
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    expect(runUntil(g, () => d.waitReason === 'holdingPoint', 600)).toBe(true);
    g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    expect(runUntil(g, () => d.kind === 'arrival' && d.phase === 'final', 600)).toBe(true);
    expect(d.emergency).toBe('engine');
    g.issue({ callsign: d.callsign, kind: 'clearLand' });
    expect(runUntil(g, () => d.waitReason === 'runway', 600)).toBe(true);
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    expect(runUntil(g, () => d.phase === 'parked', 900)).toBe(true);
    expect(g.completed).toBe(1);
  });

  it('medical emergencies lose points while waiting on the ground', () => {
    const g = quietGame();
    const a = g.spawnArrival({ dist: 3000, force: true, emergency: 'medical' })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    expect(runUntil(g, () => a.waitReason === 'vacated', 300)).toBe(true);
    g.advance(60);
    expect(g.score).toBeLessThan(-30);
  });
});
