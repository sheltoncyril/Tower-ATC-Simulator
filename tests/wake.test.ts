import { describe, expect, it } from 'vitest';
import { TYPES } from '../src/sim/fleet';
import type { Aircraft, Game } from '../src/sim/game';
import { approachSpacingMetres, departureWakeNm, departureWakeSeconds, wakeMeasuredAirborne } from '../src/sim/wake';
import { quietGame, runUntil } from './helpers';

const NM = 1852;

/**
 * Wake turbulence audit (2026-12-09). Sources:
 *  - FAA JO 7110.65BB 3-9-6 f, 3-9-7 a.3, 5-5-4 TBL 5-5-4 (CWT categories, JO 7110.126A).
 *  - ICAO Doc 4444 Amendment 9: 5.8.3.1, 5.8.3.3, 8.7.3.4.
 *  - UK CAA CAP 493 Section 1 Chapter 3 ¶9F.1, ¶9F.2, Table 4 (departures).
 */
describe('wake turbulence minima follow the published tables', () => {
  it('FAA 3-9-6 f: B–I behind CWT A 3 min, behind B 2 min (heavies included), none behind F/G', () => {
    expect(departureWakeSeconds('FAA', 'J', 'H')).toBe(180);
    expect(departureWakeSeconds('FAA', 'J', 'M')).toBe(180);
    expect(departureWakeSeconds('FAA', 'H', 'H')).toBe(120);
    expect(departureWakeSeconds('FAA', 'H', 'M')).toBe(120);
    expect(departureWakeSeconds('FAA', 'J', 'J')).toBe(0);
    expect(departureWakeSeconds('FAA', 'M', 'M')).toBe(0);
  });
  it('FAA 3-9-7 a.3: intersection departures 4 min behind A, 3 min behind B', () => {
    expect(departureWakeSeconds('FAA', 'J', 'M', true)).toBe(240);
    expect(departureWakeSeconds('FAA', 'J', 'H', true)).toBe(240);
    expect(departureWakeSeconds('FAA', 'H', 'M', true)).toBe(180);
    expect(departureWakeSeconds('FAA', 'H', 'H', true)).toBe(180);
  });
  it('FAA TBL 5-5-4: A→B 5, A→F 7, B→B 3, B→F 5 NM, otherwise 3 NM', () => {
    expect(approachSpacingMetres('FAA', 'J', 'H')).toBeCloseTo(5 * NM);
    expect(approachSpacingMetres('FAA', 'J', 'M')).toBeCloseTo(7 * NM);
    expect(approachSpacingMetres('FAA', 'H', 'H')).toBeCloseTo(3 * NM);
    expect(approachSpacingMetres('FAA', 'H', 'M')).toBeCloseTo(5 * NM);
    expect(approachSpacingMetres('FAA', 'M', 'J')).toBeCloseTo(3 * NM);
  });
  it('ICAO 5.8.3.1 / 5.8.3.3: 2 / 3 min behind SUPER and HEAVY, one minute more from an intermediate point', () => {
    expect(departureWakeSeconds('ICAO', 'J', 'H')).toBe(120);
    expect(departureWakeSeconds('ICAO', 'J', 'M')).toBe(180);
    expect(departureWakeSeconds('ICAO', 'H', 'M')).toBe(120);
    expect(departureWakeSeconds('ICAO', 'H', 'H')).toBe(0);
    expect(departureWakeSeconds('ICAO', 'J', 'H', true)).toBe(180);
    expect(departureWakeSeconds('ICAO', 'J', 'M', true)).toBe(240);
    expect(departureWakeSeconds('ICAO', 'H', 'M', true)).toBe(180);
    expect(departureWakeNm('ICAO', 'H', 'H')).toBe(0);
  });
  it('ICAO 8.7.3.4: SUPER→HEAVY 5, SUPER→MEDIUM 7, HEAVY→HEAVY 4, HEAVY→MEDIUM 5 NM', () => {
    expect(approachSpacingMetres('ICAO', 'J', 'H')).toBeCloseTo(5 * NM);
    expect(approachSpacingMetres('ICAO', 'J', 'M')).toBeCloseTo(7 * NM);
    expect(approachSpacingMetres('ICAO', 'H', 'H')).toBeCloseTo(4 * NM);
    expect(approachSpacingMetres('ICAO', 'H', 'M')).toBeCloseTo(5 * NM);
    expect(approachSpacingMetres('ICAO', 'M', 'H')).toBeCloseTo(3 * NM);
  });
  it('UK CAP 493 Table 4: as ICAO, plus HEAVY behind HEAVY 4 NM, measured airborne (¶9F.1)', () => {
    expect(departureWakeSeconds('UK', 'J', 'H')).toBe(120);
    expect(departureWakeSeconds('UK', 'J', 'M')).toBe(180);
    expect(departureWakeSeconds('UK', 'H', 'M')).toBe(120);
    expect(departureWakeSeconds('UK', 'J', 'M', true)).toBe(240);
    expect(departureWakeSeconds('UK', 'H', 'M', true)).toBe(180);
    expect(departureWakeNm('UK', 'H', 'H')).toBe(4);
    expect(departureWakeNm('UK', 'J', 'H')).toBe(0);
    expect(departureWakeNm('UK', 'J', 'J')).toBe(0);
    expect(wakeMeasuredAirborne('UK')).toBe(true);
    expect(wakeMeasuredAirborne('FAA')).toBe(false);
    expect(wakeMeasuredAirborne('ICAO')).toBe(false);
  });
});

/**
 * Two departures on the same runway: the leader lines up and waits while the follower taxis to the
 * holding point; then the leader is cleared and lifts off, with the follower ready behind it.
 */
function pair(level: string, leaderType: string, followerType: string): { g: Game; lead: Aircraft; next: Aircraft } {
  const g = quietGame(level);
  const lead = g.spawnDeparture({ heavy: true })!;
  lead.type = TYPES[leaderType];
  const next = g.spawnDeparture({ heavy: false })!;
  next.type = TYPES[followerType];
  g.issue({ callsign: lead.callsign, kind: 'taxi' });
  expect(runUntil(g, () => lead.waitReason === 'holdingPoint', 900)).toBe(true);
  g.issue({ callsign: lead.callsign, kind: 'lineUp' });
  expect(runUntil(g, () => lead.phase === 'lined', 300)).toBe(true);
  g.issue({ callsign: next.callsign, kind: 'taxi' });
  expect(runUntil(g, () => next.waitReason === 'holdingPoint', 900)).toBe(true);
  g.issue({ callsign: lead.callsign, kind: 'clearTakeoff' });
  expect(runUntil(g, () => lead.phase === 'climb', 300)).toBe(true);
  return { g, lead, next };
}

const wakePenalties = (g: Game) => g.scoreEvents.filter((e) => e.rule === 'wake');

describe('wake turbulence in play', () => {
  it('the airports use their own rules: FAA in the US, CAP 493 in the UK, ICAO elsewhere', () => {
    expect(quietGame('lax-south').region).toBe('FAA');
    expect(quietGame('lhr-westerly').region).toBe('UK');
    expect(quietGame('lgw-summer').region).toBe('UK');
    expect(quietGame('dxb-night').region).toBe('ICAO');
  });

  it('UK: a heavy behind a heavy waits for 4 NM; rolling early is penalised when it gets airborne', () => {
    const { g, next } = pair('lhr-westerly', 'B77W', 'B789');
    const w = g.wakeWait(next);
    expect(w.nm).toBe(4);
    expect(w.seconds).toBeGreaterThan(0);
    g.issue({ callsign: next.callsign, kind: 'clearTakeoff' });
    expect(runUntil(g, () => next.phase === 'climb', 300)).toBe(true);
    expect(wakePenalties(g).map((e) => e.reason).join()).toMatch(/NM required \(CAP 493 9F\)/);
  });

  it('UK: rolling once the WAKE timer has run out keeps 4 NM, no penalty', () => {
    const { g, lead, next } = pair('lhr-westerly', 'B77W', 'B789');
    expect(runUntil(g, () => g.wakeWait(next).seconds === 0, 600)).toBe(true);
    g.issue({ callsign: next.callsign, kind: 'clearTakeoff' });
    expect(runUntil(g, () => next.phase === 'climb', 300)).toBe(true);
    expect(Math.hypot(lead.pos.x - next.pos.x, lead.pos.y - next.pos.y)).toBeGreaterThanOrEqual(4 * NM);
    expect(wakePenalties(g)).toEqual([]);
  });

  it('UK: the 2 minutes behind a heavy run to the follower getting airborne, so its own roll counts', () => {
    const { g, next } = pair('lhr-westerly', 'B77W', 'A320');
    const w = g.wakeWait(next);
    expect(w.required).toBe(120);
    const leaderOff = (w.behind as { t: number }).t;
    expect(runUntil(g, () => g.wakeWait(next).seconds === 0, 300)).toBe(true);
    // Cleared from the holding point before 2 min had passed since the heavy lifted off...
    expect(g.t - leaderOff).toBeLessThan(120);
    g.issue({ callsign: next.callsign, kind: 'clearTakeoff' });
    expect(runUntil(g, () => next.phase === 'climb', 300)).toBe(true);
    // ...and airborne after it, keeping speed from the line-up into the roll: legal.
    expect(g.t - leaderOff).toBeGreaterThanOrEqual(120);
    expect(wakePenalties(g)).toEqual([]);
  });

  it('UK: the WAKE timer also holds for an aircraft already lined up and standing', () => {
    const { g, next } = pair('lhr-westerly', 'B77W', 'A320');
    const leaderOff = (g.wakeWait(next).behind as { t: number }).t;
    g.issue({ callsign: next.callsign, kind: 'lineUp' });
    expect(runUntil(g, () => next.phase === 'lined' && next.speed === 0, 120)).toBe(true);
    expect(runUntil(g, () => g.wakeWait(next).seconds === 0, 300)).toBe(true);
    g.issue({ callsign: next.callsign, kind: 'clearTakeoff' });
    expect(runUntil(g, () => next.phase === 'climb', 300)).toBe(true);
    expect(g.t - leaderOff).toBeGreaterThanOrEqual(120);
    expect(wakePenalties(g)).toEqual([]);
  });

  it('UK: a heavy that returns as an arrival after an engine failure no longer sets the 4 NM', () => {
    const { g, lead, next } = pair('lhr-westerly', 'B77W', 'B789');
    expect(g.wakeWait(next).nm).toBe(4);
    lead.kind = 'arrival';
    expect(g.wakeWait(next).seconds).toBe(0);
  });

  it('ICAO (Dublin): no wake interval for a heavy behind a heavy', () => {
    const { g, next } = pair('dub-morning', 'B77W', 'B789');
    expect(g.wakeWait(next).seconds).toBe(0);
  });

  it('FAA: a heavy behind a heavy waits 2 minutes from the leader lifting off to its own roll', () => {
    const { g, next } = pair('lax-south', 'B77W', 'B789');
    const w = g.wakeWait(next);
    expect(w.required).toBe(120);
    g.issue({ callsign: next.callsign, kind: 'clearTakeoff' });
    expect(runUntil(g, () => next.phase === 'takeoff', 120)).toBe(true);
    expect(wakePenalties(g).map((e) => e.reason).join()).toMatch(/2 min required/);
  });
});
