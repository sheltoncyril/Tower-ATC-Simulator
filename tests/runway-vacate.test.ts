import { describe, expect, it } from 'vitest';
import { runwayById, runwayCoords } from '../src/sim/airport';
import type { Aircraft, Game } from '../src/sim/game';
import { quietGame, runUntil } from './helpers';

const pilotSaid = (g: Game, ac: Aircraft) => g.log.filter((m) => m.who === 'pilot' && m.callsign === ac.callsign).map((m) => m.text);

/** Land an arrival on the quiet KSAN runway 27 and let it vacate at `exit`. */
function landAndVacate(g: Game, exit: string, dist = 4000): Aircraft {
  const a = g.spawnArrival({ dist, force: true })!;
  g.issue({ callsign: a.callsign, kind: 'clearLand' });
  g.issue({ callsign: a.callsign, kind: 'exitVia', taxiway: exit });
  expect(runUntil(g, () => a.waitReason === 'vacated', 400)).toBe(true);
  return a;
}

describe('vacating the runway: exits blocked by traffic (pilots never taxi into what they can see)', () => {
  it('a second arrival given the exit where the first one waits takes the next free exit instead', () => {
    const g = quietGame('san-day');
    const a = landAndVacate(g, 'B5');
    const b = g.spawnArrival({ dist: 6000, force: true })!;
    runUntil(g, () => b.phase === 'final', 300);
    g.issue({ callsign: b.callsign, kind: 'clearLand' });
    expect(g.issue({ callsign: b.callsign, kind: 'exitVia', taxiway: 'B5' }).ok).toBe(true);
    let closest = Infinity;
    runUntil(g, () => {
      if (b.phase === 'landing') closest = Math.min(closest, Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y));
      return b.waitReason === 'vacated' || !!g.over;
    }, 400);
    expect(g.over).toBeNull();
    expect(closest).toBeGreaterThan(45);
    expect(pilotSaid(g, b).some((t) => new RegExp(`traffic ${a.callsign} on B5, we'll vacate at B\\d`).test(t))).toBe(true);
  });

  it('with no other exit left, it stops on the runway short of the traffic, says so, and vacates once it moves', () => {
    const g = quietGame('san-day');
    const a = landAndVacate(g, 'B5');
    const b = g.spawnArrival({ dist: 6000, force: true })!;
    runUntil(g, () => b.phase === 'final', 300);
    g.issue({ callsign: b.callsign, kind: 'clearLand' });
    // b rolls to the far end (B8); park a at the end of B8 once b can no longer make any other exit.
    expect(runUntil(g, () => b.phase === 'landing' && b.speed < 20, 300)).toBe(true);
    const planned = () => (g as any).edgeName(b.route[b.route.length - 2], b.route[b.route.length - 1]) as string;
    expect(runUntil(g, () => g.exitOptions(b).every((e) => !e.valid || !e.reachable || e.name === planned()), 120)).toBe(true);
    const hold = g.airport.nodes.get(b.route[b.route.length - 1])!.pos;
    a.pos = { ...hold };
    expect(runUntil(g, () => b.speed === 0 && b.flags.has('exitBlocked'), 120)).toBe(true);
    expect(g.over).toBeNull();
    expect(pilotSaid(g, b).at(-1)).toMatch(/unable to vacate, traffic on B\d, holding on the runway\./);
    expect(Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y)).toBeGreaterThan(45);
    expect(g.runwayBlocker(b.runwayId)).toBe(b);
    // The blocking aircraft taxis away: b follows its exit off the runway.
    a.pos = { x: hold.x + 2000, y: hold.y + 2000 };
    expect(runUntil(g, () => b.waitReason === 'vacated', 120)).toBe(true);
    expect(g.over).toBeNull();
  });
});

describe('what counts as clear of the runway (FAA P/CG "CLEAR OF THE RUNWAY"; ICAO runway vacated)', () => {
  /** An arrival placed on its exit leg `across` metres from the centreline, taxiing away from it. */
  function exiting(g: Game, across: number, speed = 10): Aircraft {
    const a = g.spawnArrival({ dist: 4000, force: true })!;
    const r = runwayById(g.airport, a.runwayId);
    // Moving but outside the movement logic, so the test controls where it is.
    a.phase = 'holding';
    a.waitReason = 'vacated';
    a.alt = 0;
    a.speed = speed;
    const along = r.length / 2;
    const base = r.ends[0].threshold;
    const hdg = r.ends[0].heading;
    const d = { x: Math.sin((hdg * Math.PI) / 180), y: Math.cos((hdg * Math.PI) / 180) };
    // Right of the centreline when looking along ends[0]: across > 0 in runwayCoords.
    const n = { x: d.y, y: -d.x };
    a.pos = { x: base.x + d.x * along + n.x * across, y: base.y + d.y * along + n.y * across };
    a.hdg = (hdg + 90) % 360;
    expect(Math.round(runwayCoords(r, a.pos).across)).toBe(across);
    return a;
  }

  it('FAA: an exiting aircraft is clear once all of it is beyond the runway edge, even inside the strip', () => {
    const g = quietGame('san-day');
    const r = runwayById(g.airport, g.arrEnd ? g.spawnDeparture()!.runwayId : '');
    const a = exiting(g, 50);
    expect(50 - a.type.span / 2).toBeGreaterThan(r.width / 2);
    expect(g.clearOfRunway(r, a)).toBe(true);
    expect(g.runwayBlocker(r.id)).toBeNull();
    // Still over the edge with a wingtip: not clear.
    a.pos = exiting(g, 30).pos;
    expect(g.clearOfRunway(r, a)).toBe(false);
  });

  it('FAA: an aircraft stopped inside the strip, or heading onto the runway, is not clear', () => {
    const g = quietGame('san-day');
    const a = exiting(g, 50, 0);
    const r = runwayById(g.airport, a.runwayId);
    expect(g.clearOfRunway(r, a)).toBe(false);
    a.speed = 8;
    a.hdg = (a.hdg + 180) % 360;
    expect(g.clearOfRunway(r, a)).toBe(false);
  });

  it('ICAO: the runway is not vacated until the aircraft is past the runway-holding position', () => {
    const g = quietGame('lgw-summer');
    const a = exiting(g, 50);
    expect(g.runwayBlocker(a.runwayId)).toBe(a);
  });

  it('a takeoff while the previous arrival turns off beyond the runway edge is not an incursion', () => {
    const g = quietGame('san-day');
    const a = exiting(g, 52, 10);
    const d = g.spawnDeparture()!;
    d.phase = 'takeoff';
    d.pos = { ...d.runway.threshold };
    d.hdg = d.runway.heading;
    d.speed = 30;
    g.step(0.1);
    expect(g.over).toBeNull();
    void a;
  });

  it('a collision report names both aircraft, what they were doing and where', () => {
    const g = quietGame('san-day');
    const a = landAndVacate(g, 'B5');
    const b = g.spawnDeparture()!;
    b.phase = 'holding';
    b.speed = 16;
    b.pos = { x: a.pos.x + 10, y: a.pos.y };
    g.step(0.1);
    expect(g.over?.reason).toBe('Collision');
    expect(g.over?.detail).toMatch(new RegExp(`${a.callsign} \\(runway vacated, request taxi\\) and ${b.callsign} \\(.+\\) collided on (taxiway|the) `));
  });
});
