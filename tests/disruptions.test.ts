import { describe, expect, it } from 'vitest';
import { findTaxiRoute, routeTaxiways } from '../src/sim/airport';
import { dirFromHeading } from '../src/sim/geom';
import { Game, PENALTY } from '../src/sim/game';
import { LEVELS, levelById } from '../src/sim/levels';
import { parseCommand } from '../src/sim/phraseology';
import { suggest } from '../src/sim/suggest';
import { quietGame, runUntil, runUntilOps } from './helpers';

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

  it('a bird strike report: the vehicle asks to enter and waits for the tower, drives the runway, then reports', () => {
    const g = birdGame();
    const d = departAndReport(g);
    expect(g.log.some((m) => m.callsign === d.callsign && /flock of birds/.test(m.text))).toBe(true);
    expect(g.inspection!.reason).toBe('birdStrike');
    expect(g.inspection!.state).toBe('request');
    expect(g.log.some((m) => m.callsign === 'OPS1' && m.who === 'pilot' && /Tower, Ops 1, holding short of runway 27, request to proceed on runway 27 from the 09 threshold to B4 for a runway inspection/.test(m.text))).toBe(true);
    expect(g.runwayClosed(g.depRunway.id)).toBe(true);
    // Nothing happens until the controller lets it on, however long it waits.
    runUntil(g, () => false, 30);
    expect(g.inspection!.state).toBe('request');
    expect(g.vehicleOnRunway()).toBe(false);
    expect(g.opsAvailable()).toEqual(['opsEnter', 'opsHold']);
    const r = g.issue({ callsign: 'OPS1', kind: 'opsEnter' });
    expect(r.ok).toBe(true);
    expect(r.message).toBe('Ops 1, proceed on runway 27, report clear of the runway.');
    expect(g.log.some((m) => m.callsign === 'OPS1' && m.who === 'pilot' && /Proceeding on runway 27, Ops 1/.test(m.text))).toBe(true);
    expect(g.inspection!.state).toBe('active');
    expect(g.vehicleOnRunway()).toBe(true);
    expect(g.opsAvailable()).toEqual(['opsVacate']);
    expect(runUntil(g, () => g.inspection === null, 400)).toBe(true);
    expect(g.log.some((m) => m.callsign === 'OPS1' && /is clear of runway 27, inspection from the 09 threshold to B4 complete, bird remains removed, runway is open/.test(m.text))).toBe(true);
    expect(g.runwayClosed(g.depRunway.id)).toBe(false);
    expect(g.scoreEvents.some((e) => e.rule === 'vehicleIncursion' || e.rule === 'inspectionDelayed')).toBe(false);
    expect(g.over).toBeNull();
  });

  it('a bird strike on the climb-out is checked where the aircraft lifted off, not the whole runway', () => {
    const g = birdGame();
    departAndReport(g);
    const insp = g.inspection!;
    // Departing 27, it lifts off toward the 09 end: from that threshold up to the taxiway B4.
    expect([insp.from, insp.fromName, insp.toName]).toEqual([0, 'the 09 threshold', 'B4']);
    expect(insp.to).toBeLessThan(g.depRunway.length * 0.8);
    expect(g.opsStatus()).toBe('Requesting runway 27 for an inspection from the 09 threshold to B4');
    g.issue({ callsign: 'OPS1', kind: 'opsEnter' });
    const t0 = g.t;
    expect(runUntil(g, () => !g.inspection, 400)).toBe(true);
    // Shorter than driving the full length at 20 m/s.
    expect(g.t - t0).toBeLessThan(g.depRunway.length / 20);
  });

  it('a debris report from a landing aircraft is checked around midfield, entering at a taxiway', () => {
    const g = quietGame('san-day', { disruptions: [{ at: 0, kind: 'fod' }] });
    const a = g.spawnArrival({ dist: 4000, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    expect(runUntil(g, () => !!g.inspection, 400)).toBe(true);
    const insp = g.inspection!;
    expect(insp.fromName).toBe('B7');
    expect(insp.toName).toBe('B2');
    expect(g.log.some((m) => m.callsign === 'OPS1' && /request to proceed on runway 27 from B7 to B2/.test(m.text))).toBe(true);
    runUntil(g, () => g.inspectionRunwayFree(), 300);
    expect(g.issue({ callsign: 'OPS1', kind: 'opsEnter' }).message).toBe('Ops 1, proceed on runway 27 at B7, report clear of the runway.');
    expect(runUntil(g, () => !g.inspection, 400)).toBe(true);
  });

  it('clearing an aircraft onto the closed runway is penalised', () => {
    const g = birdGame();
    departAndReport(g);
    const a = g.spawnArrival({ dist: 9000, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    expect(g.scoreEvents.some((e) => e.points === PENALTY.clearedClosed)).toBe(true);
  });

  it('cleared to land with the vehicle on the runway: the crew sees it and goes around', () => {
    const g = birdGame();
    departAndReport(g);
    g.issue({ callsign: 'OPS1', kind: 'opsEnter' });
    const a = g.spawnArrival({ dist: 3000, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    expect(runUntil(g, () => a.phase === 'goaround', 200)).toBe(true);
    expect(g.log.some((m) => m.callsign === a.callsign && /going around, vehicle on the runway/.test(m.text))).toBe(true);
    expect(g.scoreEvents.some((e) => e.rule === 'occupiedGoAround')).toBe(true);
    expect(g.over).toBeNull();
  });

  it('in fog nobody sees the vehicle: landing on it is a serious incident', () => {
    const L = levelById('san-day');
    const g = quietGame('san-day', { disruptions: [{ at: 0, kind: 'birdStrike' }], weather: { ...L.weather, visibilitySm: 0.12, label: 'Fog' } });
    departAndReport(g);
    g.issue({ callsign: 'OPS1', kind: 'opsEnter' });
    expect(g.wx.state.visibilityM).toBeLessThan(400);
    const a = g.spawnArrival({ dist: 3000, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    runUntil(g, () => !!g.over, 200);
    expect(g.over?.reason).toMatch(/Runway incursion|Collision/);
  });

  it('letting the vehicle onto a runway with traffic lined up is penalised, and a takeoff into it ends the shift', () => {
    const g = birdGame();
    const d1 = g.spawnDeparture()!;
    const d2 = g.spawnDeparture()!;
    g.issue({ callsign: d1.callsign, kind: 'taxi' });
    g.issue({ callsign: d2.callsign, kind: 'taxi' });
    runUntil(g, () => g.available(d1).includes('clearTakeoff'), 600);
    g.issue({ callsign: d1.callsign, kind: 'clearTakeoff' });
    runUntil(g, () => g.available(d2).includes('lineUp'), 120);
    g.issue({ callsign: d2.callsign, kind: 'lineUp' });
    expect(runUntil(g, () => !!g.inspection, 300)).toBe(true);
    runUntil(g, () => d2.phase === 'lined', 60);
    expect(g.inspectionRunwayFree()).toBe(false);
    g.issue({ callsign: 'OPS1', kind: 'opsEnter' });
    const e = g.scoreEvents.find((x) => x.rule === 'vehicleIncursion');
    expect(e?.points).toBe(PENALTY.vehicleIncursion);
    expect(e?.reason).toMatch(new RegExp(`${d2.callsign} lined up`));
    // The departure was exempt while the vehicle waited; with it on the runway, it is not.
    expect(g.runwayClosed(g.depRunway.id, d2)).toBe(true);
    g.issue({ callsign: d2.callsign, kind: 'clearTakeoff' });
    runUntil(g, () => !!g.over, 120);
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
    expect(g.inspection?.state).toBe('request');
    // It kept asking.
    expect(g.log.filter((m) => m.callsign === 'OPS1' && /still holding short of runway 27/.test(m.text)).length).toBeGreaterThan(0);
    // Already lined up when the strike was reported: it may still go first, without penalty.
    expect(g.runwayClosed(g.depRunway.id, d2)).toBe(false);
    g.issue({ callsign: d2.callsign, kind: 'clearTakeoff' });
    expect(g.scoreEvents.some((e) => e.points === PENALTY.clearedClosed)).toBe(false);
    expect(runUntilOps(g, () => g.inspection?.state === 'active', 120)).toBe(true);
    expect(g.scoreEvents.some((e) => e.rule === 'vehicleIncursion')).toBe(false);
  });

  it('the vehicle may go on behind a departure once it is past the entry point, not before', () => {
    const g = birdGame();
    const d1 = g.spawnDeparture()!;
    const d2 = g.spawnDeparture()!;
    g.issue({ callsign: d1.callsign, kind: 'taxi' });
    g.issue({ callsign: d2.callsign, kind: 'taxi' });
    runUntil(g, () => g.available(d1).includes('clearTakeoff'), 600);
    g.issue({ callsign: d1.callsign, kind: 'clearTakeoff' });
    runUntil(g, () => g.available(d2).includes('lineUp'), 120);
    g.issue({ callsign: d2.callsign, kind: 'lineUp' });
    expect(runUntil(g, () => !!g.inspection, 300)).toBe(true);
    runUntil(g, () => g.available(d2).includes('clearTakeoff'), 120);
    g.issue({ callsign: d2.callsign, kind: 'clearTakeoff' });
    expect(runUntil(g, () => d2.phase === 'takeoff', 60)).toBe(true);
    // Rolling toward the vehicle's entry point: the runway is not free.
    expect(g.inspectionRunwayFree()).toBe(false);
    expect(runUntil(g, () => g.departedPast(d2, g.inspection!.holdPos), 120)).toBe(true);
    expect(g.inspectionRunwayFree()).toBe(true);
    g.issue({ callsign: 'OPS1', kind: 'opsEnter' });
    expect(g.scoreEvents.some((e) => e.rule === 'vehicleIncursion')).toBe(false);
    runUntil(g, () => false, 60);
    expect(g.over).toBeFalsy();
    expect(g.scoreEvents.some((e) => e.rule === 'vehicleCloseCall' || e.rule === 'clearedClosed')).toBe(false);
  });

  it('holding Ops 1 short does not reopen the runway', () => {
    const g = birdGame();
    departAndReport(g);
    g.issue({ callsign: 'OPS1', kind: 'opsHold' });
    expect(g.runwayClosed(g.depRunway.id)).toBe(true);
    expect(g.log.some((m) => /stays closed while Ops 1 holds short/.test(m.text))).toBe(true);
    const d = g.spawnDeparture()!;
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    runUntil(g, () => g.available(d).includes('clearTakeoff'), 600);
    g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    expect(g.scoreEvents.some((e) => e.rule === 'clearedClosed')).toBe(true);
  });

  it('leaving the vehicle waiting with the runway free delays the inspection', () => {
    const g = birdGame();
    departAndReport(g);
    runUntil(g, () => g.inspectionRunwayFree(), 60);
    runUntil(g, () => false, 50);
    const e = g.scoreEvents.find((x) => x.rule === 'inspectionDelayed');
    expect(e?.reason).toMatch(/kept waiting with the runway free/);
  });

  it('hold short, then vacate for traffic: the vehicle leaves, asks again and finishes from where it stopped', () => {
    const g = birdGame();
    departAndReport(g);
    expect(g.issue({ callsign: 'OPS1', kind: 'opsHold' }).message).toBe('Ops 1, hold short of runway 27.');
    expect(g.inspection!.state).toBe('held');
    expect(g.log.some((m) => m.callsign === 'OPS1' && /Holding short of runway 27, Ops 1/.test(m.text))).toBe(true);
    expect(g.issue({ callsign: 'OPS1', kind: 'opsHold' }).ok).toBe(false);
    expect(g.issue({ callsign: 'OPS1', kind: 'opsVacate' }).ok).toBe(false);
    g.issue({ callsign: 'OPS1', kind: 'opsEnter' });
    runUntil(g, () => false, 20);
    const progress = g.inspection!.progress;
    expect(progress).toBeGreaterThan(0);
    expect(g.issue({ callsign: 'OPS1', kind: 'opsVacate' }).message).toBe('Ops 1, exit runway 27 without delay, report clear of the runway.');
    expect(g.inspection!.state).toBe('vacating');
    expect(g.vehicleOnRunway()).toBe(true);
    expect(runUntil(g, () => g.inspection!.state === 'held', 30)).toBe(true);
    expect(g.vehicleOnRunway()).toBe(false);
    expect(g.log.some((m) => m.callsign === 'OPS1' && /clear of runway 27, inspection not complete/.test(m.text))).toBe(true);
    expect(g.inspection!.progress).toBe(progress);
    g.issue({ callsign: 'OPS1', kind: 'opsEnter' });
    expect(runUntil(g, () => !g.inspection, 400)).toBe(true);
    expect(g.over).toBeNull();
  });

  it('ICAO wording: enter runway, report vacated', () => {
    const g = quietGame('dub-morning', { disruptions: [{ at: 0, kind: 'birdStrike' }] });
    const d = g.spawnDeparture()!;
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    runUntil(g, () => g.available(d).includes('clearTakeoff'), 900);
    g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    expect(runUntil(g, () => !!g.inspection, 300)).toBe(true);
    const rw = g.activeName.get(g.inspection!.runwayId);
    expect(g.log.some((m) => m.callsign === 'OPS1' && new RegExp(`request enter runway ${rw}`).test(m.text))).toBe(true);
    runUntil(g, () => g.inspectionRunwayFree(), 60);
    expect(g.issue({ callsign: 'OPS1', kind: 'opsEnter' }).message).toBe(`Ops 1, enter runway ${rw}, report vacated.`);
    expect(runUntil(g, () => !g.inspection, 600)).toBe(true);
    expect(g.log.some((m) => m.callsign === 'OPS1' && new RegExp(`Ops 1, runway ${rw} vacated, inspection complete`).test(m.text))).toBe(true);
  });

  it('only Tower may move the vehicle, and only while an inspection is under way', () => {
    const g = birdGame();
    expect(g.issue({ callsign: 'OPS1', kind: 'opsEnter' }).ok).toBe(false);
    departAndReport(g);
    expect(g.issue({ callsign: 'OPS1', kind: 'opsEnter' }, 'ground').ok).toBe(false);
    expect(g.issue({ callsign: 'OPS1', kind: 'opsEnter', runway: '09' }, 'tower').ok).toBe(true);
  });

  it('typed phraseology to Ops 1', () => {
    const g = birdGame();
    expect(parseCommand('ops 1 proceed on runway 27', g).ok).toBe(false);
    departAndReport(g);
    const cmd = (t: string, sel?: string) => {
      const p = parseCommand(t, g, sel);
      return p.ok ? p.command : p.error;
    };
    expect(cmd('Ops 1, proceed on runway 27')).toEqual({ callsign: 'OPS1', kind: 'opsEnter', runway: '27' });
    expect(cmd('ops one enter runway two seven report vacated')).toEqual({ callsign: 'OPS1', kind: 'opsEnter', runway: '27' });
    expect(cmd('OPS1 hold short of runway 27')).toEqual({ callsign: 'OPS1', kind: 'opsHold', runway: '27' });
    expect(cmd('operations 1, vacate runway 27 immediately')).toEqual({ callsign: 'OPS1', kind: 'opsVacate', runway: '27' });
    expect(cmd('exit runway 27 without delay', 'OPS1')).toEqual({ callsign: 'OPS1', kind: 'opsVacate', runway: '27' });
    expect(cmd('hold short', 'OPS1')).toEqual({ callsign: 'OPS1', kind: 'opsHold' });
    const a = g.spawnArrival({ dist: 9000, force: true })!;
    // An aircraft named while the vehicle is selected: the instruction is for the aircraft.
    expect((parseCommand(`${a.callsign} go around`, g, 'OPS1') as { command: { callsign: string } }).command.callsign).toBe(a.callsign);
  });

  it('autocomplete offers the vehicle and its instructions', () => {
    const g = birdGame();
    departAndReport(g);
    expect(suggest('op', g).some((s) => s.callsign === 'OPS1' && !s.complete)).toBe(true);
    const list = suggest('Ops 1 ', g);
    expect(list.map((s) => s.text)).toEqual(['Ops 1 proceed on runway 27', 'Ops 1 hold short of runway 27']);
    for (const s of list) expect(parseCommand(s.text, g).ok).toBe(true);
    expect(suggest('x', g, { selected: 'OPS1' })[0].text).toBe('Ops 1 proceed on runway 27');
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

  describe('the vehicle and crossing runways (KLGA 13 / 22)', () => {
    function lgaInspection(span?: [number, number]): Game {
      const g = quietGame('lga-crossing');
      (g as any).startInspection(g.depRunway.id, 'birdStrike', undefined, span);
      return g;
    }
    /** Puts the inspection vehicle on runway 13 at the intersection with runway 22. */
    function vehicleAtIntersection(g: Game) {
      const insp = g.inspection!;
      g.issue({ callsign: 'OPS1', kind: 'opsEnter' });
      const r = g.depRunway;
      const n = r.nodes.find((x) => g.arrRunway.nodes.includes(x))!;
      const s = (g as any).runwayAlong(r, g.airport.nodes.get(n)!.pos) as number;
      insp.progress = s - insp.from;
      g.step(0.1);
      expect(g.vehicleBlocks(g.arrRunway.id)).toBe(true);
    }

    it('a crossing runway is closed only if the inspected section reaches its intersection', () => {
      expect(lgaInspection().inspectionAffects('04/22')).toBe(true);
      const g = lgaInspection([1300, 2134]);
      expect(g.inspection!.fromName).toBe('A2');
      expect(g.inspectionAffects('04/22')).toBe(false);
      expect(g.inspectionAffects('13/31')).toBe(true);
      expect(g.runwayClosed('04/22')).toBe(false);
    });

    it('the vehicle at the intersection blocks the crossing runway: an arrival that sees it goes around', () => {
      const g = lgaInspection();
      vehicleAtIntersection(g);
      const a = g.spawnArrival({ dist: 2500, force: true })!;
      g.issue({ callsign: a.callsign, kind: 'clearLand' });
      expect(g.scoreEvents.some((e) => e.rule === 'clearedClosed')).toBe(true);
      // Keep the vehicle at the intersection (it would otherwise drive on and finish).
      const hold = g.inspection!.progress;
      expect(
        runUntil(
          g,
          () => {
            g.inspection!.progress = hold;
            return a.phase === 'goaround' || !!g.over;
          },
          200,
        ),
      ).toBe(true);
      expect(g.over).toBeNull();
      expect(g.log.some((m) => /going around, vehicle on the runway/.test(m.text))).toBe(true);
    });

    it('a low aircraft passing right by the vehicle ends the shift; a little further away it is a close call', () => {
      const g = lgaInspection();
      vehicleAtIntersection(g);
      const v = g.inspection!.pos;
      const a = g.spawnArrival({ dist: 9000, force: true })!;
      a.phase = 'goaround';
      a.alt = 75;
      a.pos = { x: v.x + 300, y: v.y };
      g.step(0.1);
      expect(g.over).toBeNull();
      const e = g.scoreEvents.filter((x) => x.rule === 'vehicleCloseCall');
      expect(e).toHaveLength(1);
      expect(e[0].points).toBe(PENALTY.vehicleCloseCall);
      g.step(0.1);
      expect(g.scoreEvents.filter((x) => x.rule === 'vehicleCloseCall')).toHaveLength(1);
      a.alt = 40;
      a.pos = { x: v.x + 100, y: v.y };
      g.step(0.1);
      expect(g.over?.reason).toBe('Runway incursion');
      expect(g.over?.detail).toMatch(/from the inspection vehicle Ops 1/);
    });

    it('a landing on an open parallel runway passes the vehicle without a close call (LAX 25L / 25R)', () => {
      // Found by the bot (src/bot): every 25L landing past Ops 1 on 25R cost 150 points.
      const g = quietGame('lax-south');
      expect(g.arrRunway.id).not.toBe(g.depRunway.id);
      (g as any).startInspection(g.depRunway.id, 'birdStrike');
      g.issue({ callsign: 'OPS1', kind: 'opsEnter' });
      expect(g.runwayClosed(g.arrRunway.id)).toBe(false);
      const a = g.spawnArrival({ dist: 6000, force: true })!;
      expect(g.issue({ callsign: a.callsign, kind: 'clearLand' }).ok).toBe(true);
      let closest = Infinity;
      runUntil(
        g,
        () => {
          if (g.inspection) closest = Math.min(closest, Math.hypot(a.pos.x - g.inspection.pos.x, a.pos.y - g.inspection.pos.y));
          return a.phase === 'taxi' || !!g.over;
        },
        300,
      );
      expect(closest).toBeLessThan(400);
      expect(g.over).toBeNull();
      expect(g.scoreEvents.filter((x) => x.rule === 'vehicleCloseCall')).toHaveLength(0);
    });

    it('a departure still low over the runway, short of the vehicle, keeps the runway from being free', () => {
      // Found by the bot (src/bot): Ops 1 was let on (no vehicleIncursion) and the climbing departure then
      // passed over it for a vehicleCloseCall.
      const g = quietGame('lax-south');
      const r = g.depRunway;
      (g as any).startInspection(r.id, 'birdStrike', undefined, [r.length / 2, r.length]);
      const d = g.spawnDeparture()!;
      d.runway = g.depEnd;
      d.runwayId = r.id;
      d.takeoffCleared = true;
      d.phase = 'climb';
      d.alt = 30;
      const hold = g.inspection!.holdPos;
      const along = g.alongFrom(d.runway, hold);
      const at = (s: number) => {
        const t = d.runway.threshold;
        const u = dirFromHeading(d.runway.heading);
        d.pos = { x: t.x + u.x * s, y: t.y + u.y * s };
      };
      at(along - 300);
      expect(g.alongFrom(d.runway, d.pos)).toBeCloseTo(along - 300, -1);
      expect(g.inspectionRunwayFree()).toBe(false);
      // Past the entry point by DEPARTED_PAST_M, or high enough, it is no longer in the way.
      at(along + 400);
      expect(g.inspectionRunwayFree()).toBe(true);
      at(along - 300);
      d.alt = 200;
      expect(g.inspectionRunwayFree()).toBe(true);
    });

    it('an aircraft on the ground running into the vehicle is a collision', () => {
      const g = lgaInspection();
      vehicleAtIntersection(g);
      const a = g.spawnArrival({ dist: 9000, force: true })!;
      a.phase = 'stopped';
      a.stoppedUntil = g.t + 100;
      a.alt = 0;
      a.speed = 0;
      a.pos = { ...g.inspection!.pos, x: g.inspection!.pos.x + 20 };
      g.step(0.1);
      expect(g.over?.reason).toBe('Collision');
    });
  });
});

