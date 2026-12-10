import { describe, expect, it } from 'vitest';
import { EXPEDITE_FREE, PENALTY } from '../src/sim/game';
import { LESSONS } from '../src/sim/debrief';
import { quietGame, runUntil } from './helpers';

/*
 * Overusing "expedite" (PENALTY.expediteOveruse). FAA Pilot/Controller Glossary, EXPEDITE: "Used by
 * ATC when prompt compliance is required to avoid the development of an imminent situation."
 * Justified: traffic on final for the runway vacated / crossed, a departure waiting for it, or aircraft
 * held up behind or waiting for this one. The first EXPEDITE_FREE unjustified ones per shift get a note.
 */

const overuse = (g: ReturnType<typeof quietGame>) => g.scoreEvents.filter((e) => e.rule === 'expediteOveruse');

function landingArrival(g: ReturnType<typeof quietGame>) {
  const a = g.spawnArrival({ dist: 2000, force: true })!;
  g.issue({ callsign: a.callsign, kind: 'clearLand' });
  runUntil(g, () => a.phase === 'landing', 120);
  return a;
}

describe('expedite overuse (P/CG "EXPEDITE")', () => {
  it('is light, and the debrief explains it', () => {
    expect(PENALTY.expediteOveruse).toBe(-5);
    expect(PENALTY.expediteOveruse).toBeGreaterThan(PENALTY.conflictingInstruction);
    expect(LESSONS.expediteOveruse.tip).toMatch(/Pilot\/Controller Glossary/);
  });

  it('expedite vacating with nothing behind: notes for the first two, then -5 each', () => {
    const g = quietGame('lgw-summer', { readbackErrorChance: 0, blockedChance: 0 });
    for (let i = 0; i < EXPEDITE_FREE + 2; i++) {
      const a = landingArrival(g);
      expect(g.expediteReason(a, 'vacate')).toBeNull();
      expect(g.issue({ callsign: a.callsign, kind: 'expedite' }).ok).toBe(true);
      if (i < EXPEDITE_FREE) {
        expect(g.log.at(-1)?.text).toMatch(/Nothing is waiting on .*"expedite" is for when prompt compliance is needed/);
        expect(overuse(g)).toHaveLength(0);
      } else expect(overuse(g)).toHaveLength(i - EXPEDITE_FREE + 1);
      runUntil(g, () => a.phase !== 'landing', 300);
    }
    expect(overuse(g).every((e) => e.points === PENALTY.expediteOveruse)).toBe(true);
  });

  it('expedite vacating with traffic on final is justified, however often', () => {
    const g = quietGame('lgw-summer', { readbackErrorChance: 0, blockedChance: 0 });
    for (let i = 0; i < EXPEDITE_FREE + 2; i++) {
      const a = landingArrival(g);
      const next = g.spawnArrival({ dist: 4 * 1852, force: true })!;
      expect(g.expediteReason(a, 'vacate')).toBe(`${next.callsign} on final`);
      g.issue({ callsign: a.callsign, kind: 'expedite' });
      runUntil(g, () => a.phase !== 'landing', 300);
      g.aircraft.splice(g.aircraft.indexOf(next), 1);
    }
    expect(overuse(g)).toHaveLength(0);
    expect(g.log.some((m) => /Nothing is waiting on/.test(m.text))).toBe(false);
  });

  it('taxi without delay with an aircraft taxiing right behind is justified', () => {
    const g = quietGame('san-day', { readbackErrorChance: 0, blockedChance: 0 });
    const a = g.spawnDeparture()!;
    g.issue({ callsign: a.callsign, kind: 'taxi' });
    g.advance(20);
    expect(g.expediteReason(a, 'taxi')).toBeNull();
    // Another aircraft on the same route, at the node a has just left.
    const b = g.spawnArrival({ force: true })!;
    b.phase = 'taxi';
    b.alt = 0;
    b.route = a.route.slice();
    b.seg = a.seg;
    b.pos = { ...g.airport.nodes.get(a.route[a.seg])!.pos };
    expect(g.expediteReason(a, 'taxi')).toBe(`${b.callsign} taxiing behind`);
  });

  it('an aircraft told to give way to it justifies expediting it', () => {
    const g = quietGame('san-day', { readbackErrorChance: 0, blockedChance: 0 });
    const a = g.spawnDeparture()!;
    g.issue({ callsign: a.callsign, kind: 'taxi' });
    g.advance(20);
    const b = g.spawnArrival({ force: true })!;
    b.sequence = { kind: 'giveWay', cs: a.callsign };
    expect(g.expediteReason(a, 'taxi')).toBe(`${b.callsign} waiting for it`);
  });
});
