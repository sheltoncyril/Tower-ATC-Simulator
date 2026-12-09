import { describe, expect, it } from 'vitest';
import { makeJoin, joinPoint } from '../src/sim/emergency-runway';
import { type Aircraft, type Game, SWITCH_MIN } from '../src/sim/game';
import { findRunwayEnd } from '../src/sim/airport';
import { hdgDiff } from '../src/sim/geom';
import { parseCommand } from '../src/sim/phraseology';
import { candidates } from '../src/sim/suggest';
import { quietGame, runUntil } from './helpers';

/**
 * An emergency may land on any suitable runway (14 CFR 91.3 (b); FAA JO 7110.65 10-1-2, 10-1-3;
 * ICAO Doc 4444 15.1), including against the traffic flow, where opposite-direction operations on one
 * runway are restricted except in an emergency and need a cutoff (FAA JO 7210.3 2-1-30).
 */

const LIGHT_WEST = { weather: { windDir: 270, windKt: 4, visibilitySm: 10, wet: false, tempC: 20, dewC: 10, label: 'Clear' } };

function emergency(g: Game, kind: 'engine' | 'medical' | 'fuel', dist = 8000): Aircraft {
  return g.spawnArrival({ emergency: kind, dist, force: true })!;
}

function landed(_g: Game, ac: Aircraft): boolean {
  return ac.phase !== 'final' && ac.phase !== 'goaround';
}

describe('emergencies may land on any suitable runway', () => {
  it('an engine failure asks for the longest runway when the one in use is clearly shorter (Dublin 28L -> 28R)', () => {
    const g = quietGame('dub-morning', LIGHT_WEST);
    const ac = emergency(g, 'engine');
    expect(ac.runway.name).toBe('28L');
    expect(ac.requestRunway).toBe('28R');
    expect(g.log.some((m) => m.who === 'pilot' && /MAYDAY.*request runway 28R, the longest runway/.test(m.text))).toBe(true);
  });

  it('the crew refuses the runway in use while the one they asked for can be had (pilot in command decides)', () => {
    const g = quietGame('dub-morning', LIGHT_WEST);
    const ac = emergency(g, 'engine');
    const r = g.issue({ callsign: ac.callsign, kind: 'clearLand' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/91\.3/);
    expect(ac.landingCleared).toBe(false);
    expect(g.log.at(-1)?.text).toMatch(/Negative, .*we need runway 28R/);
  });

  it('"runway 28R, cleared to land" turns it onto the new final and it lands there', () => {
    const g = quietGame('dub-morning', LIGHT_WEST);
    const ac = emergency(g, 'engine');
    const before = ac.finalDist;
    const r = g.issue({ callsign: ac.callsign, kind: 'clearLand', runway: '28R' });
    expect(r.ok).toBe(true);
    expect(r.message).toMatch(/runway 28R.*cleared to land/i);
    expect(ac.runway.name).toBe('28R');
    expect(ac.landingCleared).toBe(true);
    expect(ac.join).toBeTruthy();
    // The turn onto the parallel adds a little track distance.
    expect(ac.finalDist).toBeGreaterThan(before - 100);
    expect(runUntil(g, () => landed(g, ac), 400)).toBe(true);
    expect(g.over).toBeFalsy();
    expect(ac.runwayId).toBe(findRunwayEnd(g.airport, '28R').runway.id);
    expect(ac.goArounds).toBe(0);
  });

  it('the join is smooth: no jump in position and the heading ends on the runway heading', () => {
    const g = quietGame('dub-morning', LIGHT_WEST);
    const ac = emergency(g, 'medical');
    g.issue({ callsign: ac.callsign, kind: 'continueApproach', runway: '28R' });
    let last = { ...ac.pos };
    let maxStep = 0;
    runUntil(g, () => {
      const step = Math.hypot(ac.pos.x - last.x, ac.pos.y - last.y);
      maxStep = Math.max(maxStep, step);
      last = { ...ac.pos };
      return !ac.join;
    }, 300);
    expect(ac.join).toBeFalsy();
    expect(maxStep).toBeLessThan(ac.speed * 0.1 * 1.5);
    expect(Math.abs(hdgDiff(ac.hdg, ac.runway.heading))).toBeLessThan(1);
  });

  it('"runway 28R approved, continue" (ICAO: continue approach) switches without a landing clearance', () => {
    const g = quietGame('dub-morning', LIGHT_WEST);
    const ac = emergency(g, 'medical');
    const r = g.issue({ callsign: ac.callsign, kind: 'continueApproach', runway: '28R' });
    expect(r.ok).toBe(true);
    expect(r.message).toMatch(/runway 28R approved, continue approach/);
    expect(ac.runway.name).toBe('28R');
    expect(ac.landingCleared).toBe(false);
  });

  it('opposite direction on the single runway at San Diego: a left-hand pattern, approach holds 27 arrivals', () => {
    const g = quietGame('san-day', { ...LIGHT_WEST, arrivalEvery: [5, 5], goal: 99 });
    const ac = emergency(g, 'medical');
    const r = g.issue({ callsign: ac.callsign, kind: 'clearLand', runway: '09' });
    expect(r.ok).toBe(true);
    expect(ac.runway.name).toBe('09');
    expect(g.log.some((m) => m.who === 'sys' && /opposite direction to traffic on 27.*7210\.3 2-1-30/.test(m.text))).toBe(true);
    // The downwind is flown on the left of the landing direction (north of the runway for 09).
    let maxY = 0;
    runUntil(g, () => {
      maxY = Math.max(maxY, ac.pos.y);
      return landed(g, ac);
    }, 600);
    expect(maxY).toBeGreaterThan(1500);
    expect(landed(g, ac)).toBe(true);
    expect(g.over).toBeFalsy();
    // No 27 arrival was fed in while the emergency was landing the other way.
    expect(g.aircraft.filter((o) => o !== ac && o.kind === 'arrival' && o.phase === 'final' && o.spawnedAt < g.t - 1).length).toBe(0);
  });

  it('a departure rolling toward an opposite-direction arrival inside the cutoff is penalised (JO 7210.3 2-1-30)', () => {
    const g = quietGame('san-day', LIGHT_WEST);
    const dep = g.spawnDeparture()!;
    g.issue({ callsign: dep.callsign, kind: 'taxi' });
    expect(runUntil(g, () => dep.waitReason === 'holdingPoint', 900)).toBe(true);
    const ac = emergency(g, 'medical');
    g.issue({ callsign: ac.callsign, kind: 'continueApproach', runway: '09' });
    // The cutoff counts track miles: wait until the arrival is about 5 NM from touchdown.
    runUntil(g, () => ac.finalDist < 9000, 400);
    g.issue({ callsign: dep.callsign, kind: 'clearTakeoff' });
    runUntil(g, () => dep.phase === 'takeoff' || !!g.over, 120);
    expect(g.scoreEvents.some((e) => e.rule === 'oppositeDirection')).toBe(true);
  });

  it('too close in: the crew cannot turn onto another runway inside about 2 NM', () => {
    const g = quietGame('dub-morning', LIGHT_WEST);
    const ac = emergency(g, 'medical', SWITCH_MIN - 200);
    const r = g.issue({ callsign: ac.callsign, kind: 'clearLand', runway: '28R' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/too close in/);
    expect(ac.runway.name).toBe('28L');
  });

  it('a runway with too much tailwind is refused', () => {
    const g = quietGame('san-day', { weather: { windDir: 270, windKt: 15, visibilitySm: 10, wet: false, tempC: 20, dewC: 10, label: 'Windy' } });
    const ac = emergency(g, 'medical');
    const r = g.issue({ callsign: ac.callsign, kind: 'clearLand', runway: '09' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/tailwind/);
    expect(ac.runway.name).toBe('27');
  });

  it('a fuel emergency cannot afford the miles of an opposite-direction pattern', () => {
    const g = quietGame('san-day', LIGHT_WEST);
    const ac = emergency(g, 'fuel');
    const r = g.issue({ callsign: ac.callsign, kind: 'clearLand', runway: '09' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/fuel/);
    expect(ac.runway.name).toBe('27');
  });

  it('normal arrivals are not given another runway on final (approach sequences them)', () => {
    const g = quietGame('dub-morning', LIGHT_WEST);
    const ac = g.spawnArrival({ dist: 8000, force: true })!;
    const r = g.issue({ callsign: ac.callsign, kind: 'clearLand', runway: '28R' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/only an emergency/);
    expect(ac.runway.name).toBe('28L');
  });

  it('an unknown runway is refused without a transmission', () => {
    const g = quietGame('dub-morning', LIGHT_WEST);
    const ac = emergency(g, 'medical');
    const n = g.log.length;
    const r = g.issue({ callsign: ac.callsign, kind: 'clearLand', runway: '05' });
    expect(r.ok).toBe(false);
    expect(g.log.length).toBe(n);
  });

  it('typed phraseology and autocomplete offer the other runways for an emergency', () => {
    const g = quietGame('dub-morning', LIGHT_WEST);
    const ac = emergency(g, 'engine');
    const p = parseCommand(`${ac.callsign} runway 28R cleared to land`, g);
    expect(p.ok && p.command.runway).toBe('28R');
    const phrases = candidates(g, ac).map((c) => c.phrase);
    // The runway the crew asked for comes first.
    expect(phrases[0]).toBe('runway 28R, cleared to land');
    expect(phrases).toContain('runway 28L, cleared to land');
  });

  it('on a runway with no taxi route to the gates it stops and is towed clear (Dublin 28R is departure-only)', () => {
    const g = quietGame('dub-morning', LIGHT_WEST);
    const ac = emergency(g, 'medical');
    g.issue({ callsign: ac.callsign, kind: 'clearLand', runway: '28R' });
    expect(runUntil(g, () => ac.phase === 'stopped', 400)).toBe(true);
    expect(g.log.some((m) => /we need a tow/.test(m.text))).toBe(true);
    const done = g.completed;
    expect(runUntil(g, () => !g.aircraft.includes(ac), 400)).toBe(true);
    expect(g.completed).toBe(done + 1);
    expect(g.log.some((m) => /tug has towed/.test(m.text))).toBe(true);
    expect(g.over).toBeFalsy();
  });

  it('when the runway the crew asked for closes, they accept the one in use', () => {
    const g = quietGame('dub-morning', LIGHT_WEST);
    const ac = emergency(g, 'engine');
    expect(ac.requestRunway).toBe('28R');
    (g as unknown as { startInspection(r: string, k: string): void }).startInspection(findRunwayEnd(g.airport, '28R').runway.id, 'fod');
    expect(g.runwayUsable(ac, '28R')).toBe(false);
    expect(g.issue({ callsign: ac.callsign, kind: 'clearLand' }).ok).toBe(true);
  });

  it('a go-around after a switch drops the join and the aircraft comes back as an emergency', () => {
    const g = quietGame('dub-morning', LIGHT_WEST);
    const ac = emergency(g, 'medical');
    g.issue({ callsign: ac.callsign, kind: 'continueApproach', runway: '28R' });
    g.issue({ callsign: ac.callsign, kind: 'goAround' });
    expect(ac.phase).toBe('goaround');
    expect(ac.join).toBeNull();
  });
});

describe('join geometry', () => {
  it('a reversal ends on the new final, heading the new way', () => {
    const g = quietGame('san-day');
    const end = findRunwayEnd(g.airport, '09').end;
    const from = g.finalPos(findRunwayEnd(g.airport, '27').end, 8000);
    const j = makeJoin(from, 270, end, 3300, 400, 2200);
    const last = joinPoint(j, j.len);
    const target = g.finalPos(end, 3300);
    expect(Math.hypot(last.pos.x - target.x, last.pos.y - target.y)).toBeLessThan(1);
    expect(Math.abs(hdgDiff(last.hdg, end.heading))).toBeLessThan(5);
    expect(j.len).toBeGreaterThan(8000);
  });
});
