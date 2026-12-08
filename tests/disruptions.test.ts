import { describe, expect, it } from 'vitest';
import { findTaxiRoute, routeTaxiways } from '../src/sim/airport';
import { Game, PENALTY } from '../src/sim/game';
import { LEVELS, levelById } from '../src/sim/levels';
import { quietGame, runUntil } from './helpers';

describe('taxiway closures (NOTAM)', () => {
  it('routes never use a closed taxiway, and the shift opens with a NOTAM', () => {
    const g = quietGame('san-marine');
    expect(g.closedTaxiways.has('B4')).toBe(true);
    expect(g.log.some((m) => /NOTAM: taxiway B4 closed/.test(m.text))).toBe(true);
    for (let i = 0; i < 4; i++) {
      const d = g.spawnDeparture();
      if (!d) break;
      g.issue({ callsign: d.callsign, kind: 'taxi' });
      expect(routeTaxiways(g.airport, d.route)).not.toContain('B4');
    }
  });

  it('arrivals never vacate onto a closed exit', () => {
    const g = quietGame('san-marine');
    for (let i = 0; i < 3; i++) {
      const a = g.spawnArrival({ dist: 4000, force: true })!;
      g.issue({ callsign: a.callsign, kind: 'clearLand' });
      runUntil(g, () => a.phase !== 'final' && a.phase !== 'landing', 300);
      expect(routeTaxiways(g.airport, a.route)).not.toContain('B4');
      g.aircraft = g.aircraft.filter((x) => x !== a);
    }
  });

  it('findTaxiRoute honours the closed set', () => {
    const g = quietGame('san-day');
    const ap = g.airport;
    const from = ap.stands[0];
    const to = g.depEnd.holdingPoint;
    const open = findTaxiRoute(ap, from, to)!;
    const used = routeTaxiways(ap, open).find((n) => n !== 'apron')!;
    const closed = findTaxiRoute(ap, from, to, undefined, new Set([used]));
    if (closed) expect(routeTaxiways(ap, closed)).not.toContain(used);
  });

  it('rejects a level that closes a taxiway the airport does not have', () => {
    expect(() => new Game({ ...levelById('san-day'), closedTaxiways: ['ZZ9'] })).toThrow(/no taxiway ZZ9/);
  });

  it('every level that closes taxiways still has an exit and a route from every gate', () => {
    for (const L of LEVELS.filter((l) => l.closedTaxiways?.length)) {
      const g = new Game(L);
      for (const s of g.airport.stands) expect(findTaxiRoute(g.airport, s, g.depEnd.holdingPoint, undefined, g.closedTaxiways), `${L.id} ${s}`).not.toBeNull();
    }
  });
});

describe('runway inspections', () => {
  function birdGame(): Game {
    return quietGame('san-day', { disruptions: [{ at: 0, kind: 'birdStrike' }] });
  }
  function departAndReport(g: Game) {
    const d = g.spawnDeparture()!;
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    runUntil(g, () => g.available(d).includes('clearTakeoff'), 600);
    g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    runUntil(g, () => !!g.inspection, 300);
    return d;
  }

  it('a bird strike report closes the runway, the vehicle drives it, then it reopens', () => {
    const g = birdGame();
    const d = departAndReport(g);
    expect(g.log.some((m) => m.callsign === d.callsign && /flock of birds/.test(m.text))).toBe(true);
    expect(g.inspection!.reason).toBe('birdStrike');
    expect(g.runwayClosed(g.depRunway.id)).toBe(true);
    expect(runUntil(g, () => g.inspection?.state === 'active', 60)).toBe(true);
    expect(runUntil(g, () => g.inspection === null, 400)).toBe(true);
    expect(g.log.some((m) => /inspection complete/.test(m.text))).toBe(true);
    expect(g.runwayClosed(g.depRunway.id)).toBe(false);
    expect(g.over).toBeNull();
  });

  it('clearing an aircraft onto the closed runway is penalised', () => {
    const g = birdGame();
    departAndReport(g);
    const a = g.spawnArrival({ dist: 9000, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    expect(g.scoreEvents.some((e) => e.points === PENALTY.clearedClosed)).toBe(true);
  });

  it('landing on the runway while the vehicle is on it is a serious incident', () => {
    const g = birdGame();
    departAndReport(g);
    runUntil(g, () => g.inspection?.state === 'active', 60);
    const a = g.spawnArrival({ dist: 3000, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    runUntil(g, () => !!g.over, 200);
    expect(g.over?.reason).toBe('Runway incursion');
  });

  it('keeping the runway busy delays the inspection and costs points', () => {
    const g = birdGame();
    const d1 = g.spawnDeparture()!;
    const d2 = g.spawnDeparture()!;
    g.issue({ callsign: d1.callsign, kind: 'taxi' });
    g.issue({ callsign: d2.callsign, kind: 'taxi' });
    runUntil(g, () => g.available(d1).includes('clearTakeoff'), 600);
    g.issue({ callsign: d1.callsign, kind: 'clearTakeoff' });
    // The next departure lines up behind it, then sits there after the bird strike report.
    runUntil(g, () => g.available(d2).includes('lineUp'), 120);
    g.issue({ callsign: d2.callsign, kind: 'lineUp' });
    expect(runUntil(g, () => !!g.inspection, 300)).toBe(true);
    expect(g.inspection!.exempt).toContain(d2.callsign);
    expect(runUntil(g, () => g.scoreEvents.some((e) => e.points === PENALTY.inspectionDelayed), 200)).toBe(true);
    expect(g.inspection?.state).toBe('pending');
    // Already lined up when the strike was reported: it may still go first, without penalty.
    expect(g.runwayClosed(g.depRunway.id, d2)).toBe(false);
    g.issue({ callsign: d2.callsign, kind: 'clearTakeoff' });
    expect(g.scoreEvents.some((e) => e.points === PENALTY.clearedClosed)).toBe(false);
    expect(runUntil(g, () => g.inspection?.state === 'active', 120)).toBe(true);
  });

  it('a go-around for the closed runway is a good call', () => {
    const g = birdGame();
    departAndReport(g);
    const a = g.spawnArrival({ dist: 5000, force: true })!;
    const before = g.score;
    g.issue({ callsign: a.callsign, kind: 'goAround' });
    expect(g.score).toBeGreaterThan(before);
  });

  it('a debris report comes from an arrival after it vacates', () => {
    const g = quietGame('san-day', { disruptions: [{ at: 0, kind: 'fod' }] });
    const a = g.spawnArrival({ dist: 4000, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    expect(runUntil(g, () => !!g.inspection, 400)).toBe(true);
    expect(g.inspection!.reason).toBe('fod');
    expect(g.log.some((m) => m.callsign === a.callsign && /debris/.test(m.text))).toBe(true);
  });

  it('the inspection survives a multiplayer snapshot', () => {
    const g = birdGame();
    departAndReport(g);
    const mirror = new Game(g.level, 1);
    mirror.applySnapshot(g.snapshot());
    expect(mirror.inspection).toEqual(g.inspection);
    expect(mirror.inspection).not.toBe(g.inspection);
  });
});
