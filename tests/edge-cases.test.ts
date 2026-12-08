import { describe, expect, it } from 'vitest';
import type { Aircraft, Game } from '../src/sim/game';
import { quietGame, runUntil } from './helpers';

const atcSaid = (g: Game, ac: Aircraft) => g.log.filter((m) => m.who === 'atc' && m.callsign === ac.callsign).map((m) => m.text);
const pilotSaid = (g: Game, ac: Aircraft) => g.log.filter((m) => m.who === 'pilot' && m.callsign === ac.callsign).map((m) => m.text);
const penalties = (g: Game, rule: string) => g.scoreEvents.filter((e) => e.rule === rule).length;

function atHoldingPoint(g: Game, opts: { heavy?: boolean; intersection?: string } = {}): Aircraft {
  const d = g.spawnDeparture({ heavy: opts.heavy ?? false })!;
  g.issue({ callsign: d.callsign, kind: 'taxi', ...(opts.intersection ? { intersection: opts.intersection } : {}) });
  expect(runUntil(g, () => d.waitReason === 'holdingPoint', 900)).toBe(true);
  return d;
}

describe('arrival behind a departure that has just lifted off (ICAO 7.10.1, FAA 3-10-3 ¶1.b)', () => {
  it('ICAO: the departure is still over the runway: the arrival goes around', () => {
    const g = quietGame('lgw-summer');
    const d = atHoldingPoint(g);
    g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    expect(runUntil(g, () => d.phase === 'climb', 200)).toBe(true);
    const a = g.spawnArrival({ dist: 250, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    runUntil(g, () => a.phase !== 'final', 30);
    expect(a.phase).toBe('goaround');
    expect(penalties(g, 'occupiedGoAround')).toBe(1);
  });

  it('a controller go-around for it is a good call, not "unnecessary"', () => {
    const g = quietGame('lgw-summer');
    const d = atHoldingPoint(g);
    g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    runUntil(g, () => d.phase === 'climb', 200);
    const a = g.spawnArrival({ dist: 1500, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'goAround' });
    expect(penalties(g, 'unnecessaryGoAround')).toBe(0);
    expect(g.scoreEvents.some((e) => /Good call/.test(e.reason))).toBe(true);
  });

  it('FAA daylight: once the departure is airborne and 6,000 ft ahead the arrival may land', () => {
    const g = quietGame('san-day');
    const d = atHoldingPoint(g);
    g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    const thr = g.alongFrom(d.runway, g.airport.nodes.get(d.runway.thresholdNode)!.pos);
    expect(runUntil(g, () => d.phase === 'climb' && g.alongFrom(d.runway, d.pos) - thr > 1900, 200)).toBe(true);
    const a = g.spawnArrival({ dist: 150, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    runUntil(g, () => a.phase !== 'final', 30);
    expect(a.phase).toBe('landing');
  });
});

describe('line up and wait: one aircraft at a time (FAA 3-9-4 ¶6, ¶8)', () => {
  it('two at the same point: "unable, traffic in position"', () => {
    const g = quietGame('san-day');
    const d1 = atHoldingPoint(g);
    g.issue({ callsign: d1.callsign, kind: 'lineUp' });
    runUntil(g, () => d1.phase === 'lined', 60);
    const d2 = atHoldingPoint(g);
    expect(g.issue({ callsign: d2.callsign, kind: 'lineUp' }).ok).toBe(false);
    expect(pilotSaid(g, d2).at(-1)).toMatch(/traffic in position/);
    expect(g.over).toBeNull();
  });

  it('FAA: a second one at an intersection is penalised (no local assist position)', () => {
    const g = quietGame('san-day');
    const d1 = atHoldingPoint(g);
    g.issue({ callsign: d1.callsign, kind: 'lineUp' });
    runUntil(g, () => d1.phase === 'lined', 60);
    const d2 = atHoldingPoint(g, { intersection: 'B2' });
    expect(g.issue({ callsign: d2.callsign, kind: 'lineUp' }).ok).toBe(true);
    expect(penalties(g, 'luawMultiple')).toBe(1);
  });
});

describe('traffic wording (FAA 3-9-4 ¶4, 3-10-3 ¶2)', () => {
  it('line up and wait names the closest arrival within 6 miles', () => {
    const g = quietGame('san-day');
    const d = atHoldingPoint(g);
    g.spawnArrival({ dist: 7000, force: true });
    g.issue({ callsign: d.callsign, kind: 'lineUp' });
    expect(atcSaid(g, d).at(-1)).toMatch(/line up and wait, traffic .+, 4 mile final\.$/);
  });

  it('close parallels: landing clearance carries "caution wake turbulence" for a heavy departing the other runway', () => {
    const g = quietGame('lax-south');
    const d = atHoldingPoint(g, { heavy: true });
    expect(g.closeParallel(d.runwayId, g.arrRunway.id)).toBe(true);
    g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    runUntil(g, () => d.phase === 'takeoff', 60);
    const a = g.spawnArrival({ dist: 6000, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    expect(atcSaid(g, a).at(-1)).toMatch(/cleared to land, caution wake turbulence, (heavy|super) .+ departing runway 25R\.$/);
  });
});

describe('crossing ahead of runway traffic (FAA 3-7-2 ¶7)', () => {
  it('crossing in front of a departure on its takeoff roll is penalised', () => {
    const g = quietGame('lax-south');
    const a = g.spawnArrival({ dist: 1500, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    runUntil(g, () => a.waitReason === 'vacated', 200);
    g.issue({ callsign: a.callsign, kind: 'taxi' });
    expect(runUntil(g, () => !!a.waitingCross, 300)).toBe(true);
    const d = atHoldingPoint(g);
    g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    runUntil(g, () => d.phase === 'takeoff', 60);
    g.issue({ callsign: a.callsign, kind: 'cross' });
    runUntil(g, () => penalties(g, 'crossAhead') > 0 || !!g.over, 60);
    expect(penalties(g, 'crossAhead')).toBe(1);
  });
});

describe('crossing ahead of a landing aircraft still rolling (FAA 3-7-2 ¶7.b)', () => {
  it('LGA: crossing the landing runway ahead of a lander that will not turn off before that point is penalised', () => {
    const g = quietGame('lga-crossing');
    let d: Aircraft | null = null;
    for (let i = 0; i < 12 && !d; i++) {
      const x = g.spawnDeparture({ heavy: false });
      if (!x) break;
      g.issue({ callsign: x.callsign, kind: 'taxi' });
      if (runUntil(g, () => x.waitingCross === g.arrRunway.id || x.waitReason === 'holdingPoint', 600) && x.waitingCross === g.arrRunway.id) d = x;
    }
    expect(d).not.toBeNull();
    const dep = d!;
    const a = g.spawnArrival({ dist: 400, force: true, heavy: false })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    runUntil(g, () => a.phase === 'landing', 60);
    const cross = g.alongFrom(a.runway, dep.pos);
    expect(g.alongFrom(a.runway, a.pos)).toBeLessThan(cross);
    // Its exit (pilot's choice) is beyond the crossing point.
    expect(g.alongFrom(a.runway, g.airport.nodes.get(a.route[a.route.length - 2])!.pos)).toBeGreaterThan(cross);
    g.issue({ callsign: dep.callsign, kind: 'cross' });
    runUntil(g, () => penalties(g, 'crossAhead') > 0 || !!g.over, 60);
    expect(penalties(g, 'crossAhead')).toBe(1);
  });

  it('LGA: crossing once the lander has passed the crossing point is fine', () => {
    const g = quietGame('lga-crossing');
    const x = g.spawnDeparture({ heavy: false })!;
    g.issue({ callsign: x.callsign, kind: 'taxi' });
    expect(runUntil(g, () => x.waitingCross === g.arrRunway.id, 600)).toBe(true);
    const a = g.spawnArrival({ dist: 400, force: true, heavy: false })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    const cross = g.alongFrom(a.runway, x.pos);
    runUntil(g, () => a.phase === 'landing' && g.alongFrom(a.runway, a.pos) > cross + 200, 60);
    g.issue({ callsign: x.callsign, kind: 'cross' });
    runUntil(g, () => !x.crossCleared.size || !!g.over, 90);
    expect(penalties(g, 'crossAhead')).toBe(0);
    expect(g.over).toBeNull();
  });
});
