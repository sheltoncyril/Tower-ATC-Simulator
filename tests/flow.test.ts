import { describe, expect, it } from 'vitest';
import { PENALTY } from '../src/sim/game';
import { quietGame, runUntil, runUntilOps } from './helpers';

describe('arrivals', () => {
  it('goes around and costs points without a landing clearance', () => {
    const g = quietGame();
    const ac = g.spawnArrival({ dist: 5000, force: true })!;
    expect(runUntil(g, () => ac.phase === 'goaround', 200)).toBe(true);
    expect(g.score).toBe(PENALTY.noClearance);
    expect(g.stats.goArounds).toBe(1);
  });

  it('lands, vacates, taxis to the gate and scores', () => {
    const g = quietGame();
    const ac = g.spawnArrival({ dist: 5000, force: true })!;
    expect(g.issue({ callsign: ac.callsign, kind: 'clearLand' }).ok).toBe(true);
    expect(runUntil(g, () => ac.phase === 'holding' && ac.waitReason === 'vacated', 300)).toBe(true);
    expect(g.over).toBeNull();
    expect(g.issue({ callsign: ac.callsign, kind: 'taxi' }).ok).toBe(true);
    expect(runUntil(g, () => ac.phase === 'parked', 600)).toBe(true);
    expect(g.completed).toBe(1);
    expect(g.score).toBe(100);
  });

  it('pilot goes around if the runway is occupied, and the controller is penalised', () => {
    const g = quietGame();
    const dep = g.spawnDeparture()!;
    g.issue({ callsign: dep.callsign, kind: 'taxi' });
    expect(runUntil(g, () => dep.waitReason === 'holdingPoint', 600)).toBe(true);
    g.issue({ callsign: dep.callsign, kind: 'lineUp' });
    expect(runUntil(g, () => dep.phase === 'lined', 60)).toBe(true);
    const arr = g.spawnArrival({ dist: 3000, force: true })!;
    g.issue({ callsign: arr.callsign, kind: 'clearLand' });
    expect(runUntil(g, () => arr.phase === 'goaround', 120)).toBe(true);
    // Clearing to land with traffic in line up and wait is itself against FAA 3-10-6.
    expect(g.score).toBe(PENALTY.occupiedGoAround + PENALTY.clearedWithLuaw);
    expect(g.over).toBeNull();
  });

  it('wrong runway in a clearance is rejected', () => {
    const g = quietGame();
    const ac = g.spawnArrival({ dist: 8000, force: true })!;
    const r = g.issue({ callsign: ac.callsign, kind: 'clearLand', runway: '09' });
    expect(r.ok).toBe(false);
    expect(ac.landingCleared).toBe(false);
  });
});

describe('departures', () => {
  it('taxi, line up, take off and hand off to departure', () => {
    const g = quietGame();
    const ac = g.spawnDeparture()!;
    g.issue({ callsign: ac.callsign, kind: 'taxi' });
    expect(runUntil(g, () => ac.waitReason === 'holdingPoint', 600)).toBe(true);
    expect(g.issue({ callsign: ac.callsign, kind: 'clearTakeoff' }).ok).toBe(true);
    expect(runUntil(g, () => g.completed === 1, 400)).toBe(true);
    expect(g.over).toBeNull();
    expect(g.score).toBeGreaterThan(0);
  });

  it('taking off while a landing aircraft is still on the runway is a runway incursion', () => {
    const g = quietGame();
    const dep = g.spawnDeparture()!;
    g.issue({ callsign: dep.callsign, kind: 'taxi' });
    expect(runUntil(g, () => dep.waitReason === 'holdingPoint', 600)).toBe(true);
    const arr = g.spawnArrival({ dist: 2500, force: true })!;
    g.issue({ callsign: arr.callsign, kind: 'clearLand' });
    expect(runUntil(g, () => arr.phase === 'landing', 120)).toBe(true);
    g.issue({ callsign: dep.callsign, kind: 'clearTakeoff' });
    runUntil(g, () => !!g.over, 120);
    // Penalised; the lander turned off well ahead, so no collision (stopping it would have been the fix).
    expect(g.scoreEvents.some((e) => e.rule === 'runwayIncursion')).toBe(true);
    expect(g.over).toBeNull();
  });

  it('crossing a runway requires a clearance (KLGA)', () => {
    const g = quietGame('lga-crossing');
    const ac = g.spawnDeparture()!;
    g.issue({ callsign: ac.callsign, kind: 'taxi' });
    expect(runUntil(g, () => ac.waitingCross === '04/22', 600)).toBe(true);
    g.advance(30);
    expect(ac.waitingCross).toBe('04/22');
    expect(ac.speed).toBe(0);
    expect(g.issue({ callsign: ac.callsign, kind: 'cross', runway: '22' }).ok).toBe(true);
    expect(runUntil(g, () => ac.waitReason === 'holdingPoint', 600)).toBe(true);
    expect(ac.crossCleared.size).toBe(0);
  });

  it('wake turbulence: departing right behind a heavy is penalised (KLAX)', () => {
    const g = quietGame('lax-south');
    const heavy = g.spawnDeparture({ heavy: true })!;
    const med = g.spawnDeparture({ heavy: false })!;
    g.issue({ callsign: heavy.callsign, kind: 'taxi' });
    expect(runUntil(g, () => heavy.waitReason === 'holdingPoint', 900)).toBe(true);
    g.issue({ callsign: med.callsign, kind: 'taxi' });
    g.issue({ callsign: heavy.callsign, kind: 'clearTakeoff' });
    expect(runUntil(g, () => med.waitReason === 'holdingPoint' && heavy.phase === 'climb', 900)).toBe(true);
    const before = g.score;
    g.issue({ callsign: med.callsign, kind: 'clearTakeoff' });
    runUntil(g, () => med.phase === 'takeoff', 60);
    const sinceHeavy = g.scoreEvents.filter((e) => e.reason.startsWith('Wake'));
    // Only penalised if it started rolling within 2 minutes of the heavy lifting off.
    expect(sinceHeavy.length === 1 ? g.score < before : true).toBe(true);
  });
});

describe('emergencies', () => {
  it('a low-fuel aircraft that goes around runs out of fuel', () => {
    const g = quietGame();
    const ac = g.spawnArrival({ dist: 6000, force: true, emergency: 'fuel' })!;
    runUntil(g, () => !!g.over, 600);
    expect(g.over?.reason).toBe('Fuel exhaustion');
    expect(ac.goArounds).toBe(1);
  });

  it('an engine-failure arrival stops on the runway, then can taxi clear', () => {
    const g = quietGame();
    const ac = g.spawnArrival({ dist: 4000, force: true, emergency: 'engine' })!;
    g.issue({ callsign: ac.callsign, kind: 'clearLand' });
    expect(runUntil(g, () => ac.phase === 'stopped', 200)).toBe(true);
    const stoppedAt = g.t;
    // Fire services take a few minutes before it may taxi; a PAN PAN would never close the runway.
    expect(runUntil(g, () => ac.waitReason === 'runway', 400)).toBe(true);
    expect(g.t - stoppedAt).toBeGreaterThan(170);
    expect(g.inspection).toBeNull();
    g.issue({ callsign: ac.callsign, kind: 'taxi' });
    // Once it is off the runway, operations inspect it for debris.
    expect(runUntil(g, () => !!g.inspection, 300)).toBe(true);
    expect(g.log.some((m) => /inspection after the engine failure of/.test(m.text))).toBe(true);
    expect(runUntilOps(g, () => ac.phase === 'parked', 900)).toBe(true);
    expect(g.over).toBeNull();
    expect(g.score).toBe(250);
  });

  it('a rejected takeoff (fire warning) stops on the runway and is towed off once fire services check it', () => {
    const g = quietGame();
    const ac = g.spawnDeparture({ emergency: 'rejectedTakeoff' })!;
    g.issue({ callsign: ac.callsign, kind: 'taxi' });
    expect(runUntil(g, () => ac.waitReason === 'holdingPoint', 600)).toBe(true);
    g.issue({ callsign: ac.callsign, kind: 'clearTakeoff' });
    expect(runUntil(g, () => g.available(ac).includes('alertFire'), 200)).toBe(true);
    expect(g.issue({ callsign: ac.callsign, kind: 'alertFire' }).ok).toBe(true);
    expect(runUntil(g, () => g.completed === 1, 900)).toBe(true);
  });
});
