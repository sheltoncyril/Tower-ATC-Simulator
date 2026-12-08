import { describe, expect, it } from 'vitest';
import type { Aircraft, Game } from '../src/sim/game';
import { quietGame, runUntil } from './helpers';

/** A departure waiting at the holding point of its runway. */
function atHoldingPoint(g: Game): Aircraft {
  const d = g.spawnDeparture()!;
  g.issue({ callsign: d.callsign, kind: 'taxi' });
  expect(runUntil(g, () => d.waitReason === 'holdingPoint', 900)).toBe(true);
  return d;
}
const linePoint = (g: Game, d: Aircraft) => g.airport.nodes.get(d.runway.thresholdNode)!.pos;
const penalties = (g: Game, rule: string) => g.scoreEvents.filter((e) => e.rule === rule).length;

describe('line up versus landing traffic', () => {
  // Gatwick: arrivals and departures share 26L, ICAO rules.
  it('ICAO 7.6.3.1.3.2: lining up before the landing aircraft has passed the line-up point is an error', () => {
    const g = quietGame('lgw-summer');
    const d = atHoldingPoint(g);
    const a = g.spawnArrival({ dist: 400, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    expect(runUntil(g, () => a.finalDist <= 0, 30)).toBe(true);
    expect(g.alongFrom(a.runway, a.pos)).toBeLessThan(g.alongFrom(a.runway, linePoint(g, d)) + 60);
    g.issue({ callsign: d.callsign, kind: 'lineUp' });
    expect(penalties(g, 'lineUpLanding')).toBe(1);
  });

  it('ICAO: lining up behind a landing aircraft that has passed is legal, even while it is still rolling fast', () => {
    const g = quietGame('lgw-summer');
    const d = atHoldingPoint(g);
    const a = g.spawnArrival({ dist: 400, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    expect(runUntil(g, () => a.phase === 'landing' && g.alongFrom(a.runway, a.pos) > g.alongFrom(a.runway, linePoint(g, d)) + 200, 60)).toBe(true);
    expect(a.speed).toBeGreaterThan(20);
    g.issue({ callsign: d.callsign, kind: 'lineUp' });
    expect(penalties(g, 'lineUpLanding')).toBe(0);
    runUntil(g, () => d.phase === 'lined' || !!g.over, 120);
    expect(g.over).toBeNull();
    expect(d.phase).toBe('lined');
  });

  it('entering the runway in front of a landing aircraft is still a runway incursion', () => {
    const g = quietGame('lgw-summer');
    const d = atHoldingPoint(g);
    const a = g.spawnArrival({ dist: 1500, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    g.issue({ callsign: d.callsign, kind: 'lineUp' });
    runUntil(g, () => !!g.over || a.phase === 'goaround', 120);
    // Either the arrival goes around at the threshold check or it would land into the lined-up aircraft.
    expect(g.over?.reason === 'Runway incursion' || a.phase === 'goaround').toBe(true);
  });

  // San Diego: arrivals and departures share 27, FAA rules.
  it('FAA 3-9-4 ¶3.a.2: no line up and wait once an arrival is cleared to land on that runway', () => {
    const g = quietGame('san-day');
    const d = atHoldingPoint(g);
    const a = g.spawnArrival({ dist: 9000, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    g.issue({ callsign: d.callsign, kind: 'lineUp' });
    expect(penalties(g, 'lineUpLanding')).toBe(1);
  });

  it('FAA: line up and wait with an arrival on final that is not yet cleared is legal', () => {
    const g = quietGame('san-day');
    const d = atHoldingPoint(g);
    g.spawnArrival({ dist: 9000, force: true });
    g.issue({ callsign: d.callsign, kind: 'lineUp' });
    expect(penalties(g, 'lineUpLanding')).toBe(0);
  });
});

describe('arrival behind a landed aircraft (FAA 3-10-3)', () => {
  function setup(startHour: number) {
    const g = quietGame('san-day', { startHour });
    const lead = g.spawnArrival({ dist: 200, force: true })!;
    g.issue({ callsign: lead.callsign, kind: 'clearLand' });
    runUntil(g, () => lead.phase === 'landing', 30);
    const next = g.spawnArrival({ dist: 3000, force: true })!;
    return { g, lead, next };
  }

  it('in daylight, a landed aircraft 6,000 ft down the runway does not stop the next arrival', () => {
    const { g, lead, next } = setup(12);
    expect(g.daylight).toBe(true);
    lead.pos = { ...g.finalPos(lead.runway, -1900) };
    expect((g as unknown as { faaLandedAhead(a: Aircraft, b: Aircraft): boolean }).faaLandedAhead(next, lead)).toBe(true);
    lead.pos = { ...g.finalPos(lead.runway, -1500) };
    expect((g as unknown as { faaLandedAhead(a: Aircraft, b: Aircraft): boolean }).faaLandedAhead(next, lead)).toBe(false);
  });

  it('at night the runway must be clear: the distance alternative is daylight only', () => {
    const { g, lead, next } = setup(23);
    expect(g.daylight).toBe(false);
    lead.pos = { ...g.finalPos(lead.runway, -2500) };
    expect((g as unknown as { faaLandedAhead(a: Aircraft, b: Aircraft): boolean }).faaLandedAhead(next, lead)).toBe(false);
  });

  it('ICAO has no distance alternative (Doc 4444 7.10.1; reduced minima not authorised)', () => {
    const g = quietGame('lgw-summer', { startHour: 12 });
    const lead = g.spawnArrival({ dist: 200, force: true })!;
    const next = g.spawnArrival({ dist: 3000, force: true })!;
    lead.pos = { ...g.finalPos(lead.runway, -2500) };
    lead.finalDist = -2500;
    expect((g as unknown as { faaLandedAhead(a: Aircraft, b: Aircraft): boolean }).faaLandedAhead(next, lead)).toBe(false);
  });
});

describe('departure behind a departure', () => {
  type Priv = { departureAheadTooClose(x: Aircraft): Aircraft | null };
  /** b lined up at the threshold, a airborne `past` metres beyond b's position along the runway. */
  function place(id: string, along: number) {
    const g = quietGame(id);
    const a = g.spawnDeparture()!;
    const b = g.spawnDeparture()!;
    const thr = g.airport.nodes.get(b.runway.thresholdNode)!.pos;
    b.phase = 'lined';
    b.pos = { ...thr };
    a.phase = 'climb';
    a.alt = 100;
    const dir = { x: Math.sin((b.runway.heading * Math.PI) / 180), y: Math.cos((b.runway.heading * Math.PI) / 180) };
    a.pos = { x: thr.x + dir.x * along, y: thr.y + dir.y * along };
    return { g, a, b, len: g.airport.runways.find((r) => r.id === b.runwayId)!.length };
  }

  it('ICAO 7.9.2: the next may not roll until the previous has crossed the runway end', () => {
    const len = place('lgw-summer', 0).len;
    const { g, a, b } = place('lgw-summer', len - 300);
    expect((g as unknown as Priv).departureAheadTooClose(b)).toBe(a);
  });

  it('ICAO: past the runway end it may', () => {
    const len = place('lgw-summer', 0).len;
    const { g, b } = place('lgw-summer', len + 200);
    expect((g as unknown as Priv).departureAheadTooClose(b)).toBeNull();
  });

  it('FAA 3-9-6: airborne and 6,000 ft ahead is enough, even before the runway end', () => {
    const near = place('san-day', 1500);
    expect((near.g as unknown as Priv).departureAheadTooClose(near.b)).toBe(near.a);
    const far = place('san-day', 1900);
    expect(far.len).toBeGreaterThan(1900);
    expect((far.g as unknown as Priv).departureAheadTooClose(far.b)).toBeNull();
  });

  it('rolling too close behind a departure is penalised when the roll starts', () => {
    const { g, b } = place('lgw-summer', 600);
    b.takeoffCleared = true;
    (g as unknown as { startTakeoffRoll(x: Aircraft): void }).startTakeoffRoll(b);
    expect(penalties(g, 'departureRunwaySep')).toBe(1);
  });
});

describe('FAA 3-9-4 ¶3.a.1: landing clearance with line up and wait traffic', () => {
  it('is penalised while the departure is still taxiing onto the runway, not only once lined up', () => {
    const g = quietGame('san-day');
    const d = atHoldingPoint(g);
    const a = g.spawnArrival({ dist: 9000, force: true })!;
    g.issue({ callsign: d.callsign, kind: 'lineUp' });
    expect(d.phase).toBe('lineup');
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    expect(penalties(g, 'clearedWithLuaw')).toBe(1);
  });

  it('is fine once the departure has been cleared for takeoff', () => {
    const g = quietGame('san-day');
    const d = atHoldingPoint(g);
    const a = g.spawnArrival({ dist: 9000, force: true })!;
    g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    expect(penalties(g, 'clearedWithLuaw')).toBe(0);
  });
});

describe('FAA intersecting runways at LaGuardia (7110.65 3-9-8 ¶2, 3-10-4 ¶1)', () => {
  /** Taxi to the holding point, crossing runway 22 on the way. */
  function atHoldingPoint(g: Game): Aircraft {
    const d = g.spawnDeparture()!;
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    const ok = runUntil(g, () => {
      if (d.waitingCross) g.issue({ callsign: d.callsign, kind: 'cross' });
      return d.waitReason === 'holdingPoint';
    }, 900);
    expect(ok).toBe(true);
    return d;
  }

  // Land 22, depart 13: the runways cross.
  function setup() {
    const g = quietGame('lga-crossing');
    const d = atHoldingPoint(g);
    g.issue({ callsign: d.callsign, kind: 'lineUp' });
    expect(runUntil(g, () => d.phase === 'lined', 120)).toBe(true);
    const a = g.spawnArrival({ dist: 500, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    const node = (g as unknown as { intersectionNode(a: string, b: string): string }).intersectionNode(d.runwayId, a.runwayId);
    const x = g.airport.nodes.get(node)!.pos;
    return { g, d, a, xAlong: () => g.alongFrom(a.runway, x) };
  }

  it('3-9-8: no takeoff roll while a landing aircraft on the crossing runway is still rolling towards the intersection', () => {
    const { g, d, a, xAlong } = setup();
    expect(runUntil(g, () => a.phase === 'landing', 60)).toBe(true);
    expect(g.alongFrom(a.runway, a.pos)).toBeLessThan(xAlong());
    expect(a.route).toContain((g as unknown as { intersectionNode(a: string, b: string): string }).intersectionNode(d.runwayId, a.runwayId));
    g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    expect(penalties(g, 'intersectingRunway')).toBe(1);
  });

  it('3-9-8: rolling once the arrival has passed the intersection is fine', () => {
    const { g, d, a, xAlong } = setup();
    expect(runUntil(g, () => g.alongFrom(a.runway, a.pos) > xAlong() + 60 || a.phase !== 'landing' && a.phase !== 'final', 120)).toBe(true);
    g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    expect(penalties(g, 'intersectingRunway')).toBe(0);
  });

  it('3-10-4: an arrival may not cross the threshold while a departure on the crossing runway is rolling short of the intersection', () => {
    const g = quietGame('lga-crossing');
    const d = atHoldingPoint(g);
    g.issue({ callsign: d.callsign, kind: 'lineUp' });
    expect(runUntil(g, () => d.phase === 'lined', 120)).toBe(true);
    const a = g.spawnArrival({ dist: 1500, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    runUntil(g, () => a.finalDist < 400, 60);
    g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    expect(d.phase).toBe('takeoff');
    expect(penalties(g, 'intersectingRunway')).toBe(0); // the arrival is still airborne: 3-9-8 does not apply yet
    expect(runUntil(g, () => a.finalDist <= 0 || !!g.over, 30)).toBe(true);
    expect(penalties(g, 'intersectingRunway')).toBeGreaterThanOrEqual(1);
    expect(g.scoreEvents.some((e) => e.rule === 'intersectingRunway' && /3-10-4/.test(e.reason))).toBe(true);
  });

  it('ICAO airports are not checked by the FAA paragraph', () => {
    const g = quietGame('lgw-summer');
    const d = atHoldingPoint(g);
    expect(g.intersectingConflict(d)).toBeNull();
  });
});
