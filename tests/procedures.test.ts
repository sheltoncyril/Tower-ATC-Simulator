import { describe, expect, it } from 'vitest';
import { PENALTY } from '../src/sim/game';
import { approachSpacingMetres, departureWakeSeconds, wakeSuffix } from '../src/sim/wake';
import { quietGame, runUntil } from './helpers';

const NM = 1852;

describe('wake turbulence tables', () => {
  it('FAA CWT departure intervals: 3 min behind an A380, 2 min behind heavies, heavies included', () => {
    expect(departureWakeSeconds('FAA', 'J', 'M')).toBe(180);
    expect(departureWakeSeconds('FAA', 'J', 'H')).toBe(180);
    expect(departureWakeSeconds('FAA', 'H', 'M')).toBe(120);
    expect(departureWakeSeconds('FAA', 'H', 'H')).toBe(120);
    expect(departureWakeSeconds('FAA', 'M', 'M')).toBe(0);
    expect(departureWakeSeconds('FAA', 'H', 'J')).toBe(0);
  });
  it('ICAO departure intervals: behind J 2 min for H and 3 min for M; behind H 2 min for M only', () => {
    expect(departureWakeSeconds('ICAO', 'J', 'H')).toBe(120);
    expect(departureWakeSeconds('ICAO', 'J', 'M')).toBe(180);
    expect(departureWakeSeconds('ICAO', 'H', 'M')).toBe(120);
    expect(departureWakeSeconds('ICAO', 'H', 'H')).toBe(0);
  });
  it('approach spacing follows the published distance minima', () => {
    expect(approachSpacingMetres('ICAO', 'H', 'M')).toBeCloseTo(5 * NM);
    expect(approachSpacingMetres('ICAO', 'H', 'H')).toBeCloseTo(4 * NM);
    expect(approachSpacingMetres('ICAO', 'J', 'M')).toBeCloseTo(7 * NM);
    expect(approachSpacingMetres('ICAO', 'M', 'M')).toBeCloseTo(3 * NM);
    expect(approachSpacingMetres('FAA', 'J', 'M')).toBeCloseTo(7 * NM);
    expect(approachSpacingMetres('FAA', 'H', 'M')).toBeCloseTo(5 * NM);
    expect(approachSpacingMetres('FAA', 'M', 'H')).toBeCloseTo(3 * NM);
  });
  it('A380s call themselves "super"', () => {
    expect(wakeSuffix('J')).toBe(' super');
    expect(wakeSuffix('H')).toBe(' heavy');
    expect(wakeSuffix('M')).toBe('');
  });
});

describe('aerodrome procedures', () => {
  it('ICAO: a landing clearance may anticipate the runway being clear (Doc 4444 7.10.2)', () => {
    const g = quietGame('dub-morning');
    const arr = g.spawnArrival({ dist: 9000, force: true })!;
    const blocker = g.spawnArrival({ dist: 200, force: true })!;
    runUntil(g, () => blocker.phase === 'landing', 30);
    const before = g.score;
    g.issue({ callsign: arr.callsign, kind: 'clearLand' });
    expect(g.score - before).toBe(0);
  });

  it('ICAO: but not before the preceding arrival has crossed the threshold (Doc 4444 7.10.2)', () => {
    const g = quietGame('dub-morning');
    const lead = g.spawnArrival({ dist: 3000, force: true })!;
    const arr = g.spawnArrival({ dist: 9000, force: true })!;
    const before = g.score;
    g.issue({ callsign: arr.callsign, kind: 'clearLand' });
    expect(g.score - before).toBe(PENALTY.clearedOccupied);
    expect(lead.phase).toBe('final');
  });

  it('ICAO: clearing to land once the runway is free costs nothing', () => {
    const g = quietGame('dub-morning');
    const arr = g.spawnArrival({ dist: 6000, force: true })!;
    g.issue({ callsign: arr.callsign, kind: 'clearLand' });
    expect(g.score).toBe(0);
  });

  it('FAA: line up and wait for over 90 s with an arrival close in is penalised once', () => {
    const g = quietGame();
    const dep = g.spawnDeparture()!;
    g.issue({ callsign: dep.callsign, kind: 'taxi' });
    expect(runUntil(g, () => dep.waitReason === 'holdingPoint', 600)).toBe(true);
    g.issue({ callsign: dep.callsign, kind: 'lineUp' });
    expect(runUntil(g, () => dep.phase === 'lined', 60)).toBe(true);
    g.spawnArrival({ dist: 12000, force: true });
    runUntil(g, () => g.scoreEvents.some((e) => e.points === PENALTY.luawTooLong), 140);
    expect(g.scoreEvents.filter((e) => e.points === PENALTY.luawTooLong)).toHaveLength(1);
  });

  it('departures are told to contact departure about half a mile past the runway end', () => {
    const g = quietGame();
    const dep = g.spawnDeparture()!;
    g.issue({ callsign: dep.callsign, kind: 'taxi' });
    expect(runUntil(g, () => dep.waitReason === 'holdingPoint', 600)).toBe(true);
    g.issue({ callsign: dep.callsign, kind: 'clearTakeoff' });
    expect(runUntil(g, () => dep.flags.has('handedOff'), 300)).toBe(true);
    expect(g.aircraft).toContain(dep);
    expect(g.log.some((m) => m.who === 'atc' && /contact departure/.test(m.text))).toBe(true);
  });

  it('a departure behind an A380 must wait 3 minutes (FAA)', () => {
    const g = quietGame('lax-south');
    const heavy = g.spawnDeparture({ heavy: true })!;
    heavy.type = { ...heavy.type, wake: 'J', icao: 'A388' };
    const next = g.spawnDeparture({ heavy: false })!;
    g.issue({ callsign: heavy.callsign, kind: 'taxi' });
    expect(runUntil(g, () => heavy.waitReason === 'holdingPoint', 900)).toBe(true);
    g.issue({ callsign: heavy.callsign, kind: 'clearTakeoff' });
    g.issue({ callsign: next.callsign, kind: 'taxi' });
    expect(runUntil(g, () => heavy.phase === 'climb' && next.waitReason === 'holdingPoint', 900)).toBe(true);
    const w = g.wakeWait(next);
    expect(w.required).toBe(180);
    expect(w.seconds).toBeGreaterThan(0);
  });
});

describe('debrief', () => {
  it('groups penalties by rule, worst first, with a lesson for each', async () => {
    const { debrief, LESSONS } = await import('../src/sim/debrief');
    const ev = [
      { t: 1, points: -100, reason: 'w', rule: 'wake' as const },
      { t: 2, points: -150, reason: 'n', rule: 'noClearance' as const },
      { t: 3, points: -100, reason: 'w', rule: 'wake' as const },
      { t: 4, points: 100, reason: 'flight' },
    ];
    const d = debrief(ev);
    expect(d.map((l) => l.rule)).toEqual(['wake', 'noClearance']);
    expect(d[0].count).toBe(2);
    expect(d[0].points).toBe(-200);
    expect(Object.keys(LESSONS).sort()).toEqual(Object.keys(PENALTY).sort());
  });
});
