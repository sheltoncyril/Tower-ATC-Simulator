import { describe, expect, it } from 'vitest';
import { type Aircraft, type Game, PENALTY, REWARD } from '../src/sim/game';
import { quietGame, runUntil } from './helpers';

const KT = 1.94384;

/** A departure rolling at `kt`, and another aircraft put on the runway ahead of it. */
function incursion(kt: number, id = 'san-day'): { g: Game; dep: Aircraft; intruder: Aircraft } {
  const g = quietGame(id);
  const dep = g.spawnDeparture()!;
  g.issue({ callsign: dep.callsign, kind: 'taxi' });
  expect(runUntil(g, () => dep.waitReason === 'holdingPoint', 900)).toBe(true);
  g.issue({ callsign: dep.callsign, kind: 'clearTakeoff' });
  expect(runUntil(g, () => dep.phase === 'takeoff' && dep.speed * KT >= kt, 120)).toBe(true);
  const intruder = g.spawnDeparture()!;
  // On the runway about 700 m ahead or more (a runway node, as if it had crossed the hold line there).
  const here = g.alongFrom(dep.runway, dep.pos);
  const node = dep.route.map((n) => g.airport.nodes.get(n)!.pos).find((p) => g.alongFrom(dep.runway, p) - here > 700)!;
  intruder.pos = { ...node };
  g.step(0.1);
  return { g, dep, intruder };
}

describe('runway incursion ahead of a takeoff', () => {
  it('is penalised at once, with a warning to stop the takeoff', () => {
    const { g, intruder } = incursion(40);
    expect(g.over).toBeNull();
    const ev = g.scoreEvents.filter((e) => e.rule === 'runwayIncursion');
    expect(ev).toHaveLength(1);
    expect(ev[0].points).toBe(PENALTY.runwayIncursion);
    expect(ev[0].callsign).toBe(intruder.callsign);
    expect(g.log.some((m) => /RUNWAY INCURSION: .* Stop the takeoff now \(S\)!/.test(m.text))).toBe(true);
  });

  it('stopped in time, it is a save: the shift goes on', () => {
    const { g, dep, intruder } = incursion(60);
    g.issue({ callsign: dep.callsign, kind: 'cancelTakeoff' });
    expect(g.log.some((m) => m.who === 'atc' && /cancel takeoff clearance, traffic on the runway/.test(m.text))).toBe(true);
    expect(g.scoreEvents.some((e) => e.points === REWARD.goodStop)).toBe(true);
    expect(runUntil(g, () => dep.speed === 0, 120)).toBe(true);
    g.step(0.1);
    expect(g.over).toBeNull();
    expect(g.log.some((m) => new RegExp(`${dep.callsign} stopped \\d+ m short of ${intruder.callsign}: collision avoided`).test(m.text))).toBe(true);
    expect(g.scoreEvents.filter((e) => e.rule === 'runwayIncursion')).toHaveLength(1);
    runUntil(g, () => !!g.over, 120);
    expect(g.over).toBeNull();
  });

  it('not stopped, reaching the traffic is a serious incident', () => {
    const { g } = incursion(40);
    runUntil(g, () => !!g.over, 200);
    expect(g.over?.reason).toBe('Runway incursion');
    expect(g.over?.detail).toMatch(/overflew|reached/);
  });

  it('traffic clearing just ahead of a fast departure is a near collision, not a save', () => {
    const { g, dep, intruder } = incursion(40);
    const ahead = () => g.alongFrom(dep.runway, intruder.pos) - g.alongFrom(dep.runway, dep.pos);
    expect(runUntil(g, () => ahead() < 250, 120)).toBe(true);
    expect(g.over).toBeNull();
    // It leaves the runway (moved clear), with the departure about 250 m away at speed.
    intruder.pos = { ...g.airport.nodes.get(intruder.stand!)!.pos };
    g.step(0.1);
    expect(g.over?.reason).toBe('Runway incursion');
    expect(g.over?.detail).toMatch(/narrowly avoided/);
  });

  it('a landing aircraft with traffic on the runway is still an immediate serious incident', () => {
    const g = quietGame();
    const arr = g.spawnArrival({ dist: 3000, force: true })!;
    g.issue({ callsign: arr.callsign, kind: 'clearLand' });
    expect(runUntil(g, () => arr.phase === 'landing', 120)).toBe(true);
    const other = g.spawnDeparture()!;
    other.pos = { ...g.airport.nodes.get(arr.route[Math.min(arr.route.length - 1, arr.seg + 2)])!.pos };
    g.step(0.1);
    expect(g.over?.reason).toBe('Runway incursion');
  });
});
