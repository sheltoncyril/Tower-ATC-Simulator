import { describe, expect, it } from 'vitest';
import { findTaxiRoute } from '../src/sim/airport';
import { LESSONS } from '../src/sim/debrief';
import { type Aircraft, COMMAND_KEYS, type Game, PENALTY } from '../src/sim/game';
import { LEVELS, levelById } from '../src/sim/levels';
import { parseCommand } from '../src/sim/phraseology';
import { ENGINE_START, PUSH_SPEED, TUG_CONNECT } from '../src/sim/pushback';
import { candidates } from '../src/sim/suggest';
import { GROUND_CONFLICT_CHANCE, groundConflictChance, pushbackInUse } from '../src/sim/traffic';
import { quietGame, runUntil } from './helpers';

/*
 * Pushback and the ramp conflicts it creates (src/sim/pushback.ts, src/sim/traffic.ts).
 *   Phraseology: UK AMC1 SERA.14001 App 1 1.4.4 a) "[aircraft location] REQUEST PUSHBACK",
 *   b) "PUSHBACK APPROVED" (Doc 4444 12.3.4.6). US gates are non-movement areas (7110.65 3-7-1 covers
 *   the movement area), so "push back approved" is ramp wording.
 *   Pilots and push crews see and avoid (AIM 4-3-18 ¶2); preventing the conflict is the controller's
 *   job (7110.65 2-1-1; Doc 4444 7.1.1.1 b): PENALTY.groundConflict.
 */

/** KSAN: the apron lane runs one way, west to east (L8 ... L0); gate G20 hangs off L1, G23 off L4. */
function sanWithPush(extra = {}): Game {
  return quietGame('san-day', { pushback: true, readbackErrorChance: 0, blockedChance: 0, ...extra });
}

function departureAt(g: Game, stand: string): Aircraft {
  const ac = g.spawnDeparture()!;
  // Move it to the stand the test needs (the spawn picks one at random).
  const node = g.airport.nodes.get(stand)!;
  ac.stand = stand;
  ac.pos = { ...node.pos };
  ac.push!.node = g.airport.out.get(stand)![0].to;
  return ac;
}

/** An arrival taxiing in from BW to `stand`, `along` metres into the first leg. */
function arrivalTaxiing(g: Game, stand: string, from = 'BW'): Aircraft {
  const ac = g.spawnArrival({ force: true })!;
  ac.phase = 'taxi';
  ac.alt = 0;
  ac.stand = stand;
  ac.route = findTaxiRoute(g.airport, from, stand)!;
  ac.seg = 0;
  ac.pos = { ...g.airport.nodes.get(from)!.pos };
  ac.speed = 0;
  ac.landingCleared = true;
  return ac;
}

const pilotSaid = (g: Game, ac: Aircraft) => g.log.filter((m) => m.who === 'pilot' && m.callsign === ac.callsign).map((m) => m.text);
const gap = (a: Aircraft, b: Aircraft) => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);

describe('pushback (SERA App 1 1.4.4, Doc 4444 12.3.4.6)', () => {
  it('a departure at a nose-in stand asks for pushback, faces the terminal and cannot taxi yet', () => {
    const g = sanWithPush();
    const ac = departureAt(g, 'G23');
    expect(pilotSaid(g, ac)[0]).toMatch(/request push back/);
    expect(g.available(ac)).toContain('pushback');
    expect(g.available(ac)).not.toContain('taxi');
    expect(g.statusText(ac)).toMatch(/^Request pushback at Gate 23/);
    // Nose in: pointing away from the taxilane.
    const lane = g.airport.nodes.get('L4')!.pos;
    const stand = g.airport.nodes.get('G23')!.pos;
    const towardsLane = (Math.atan2(lane.x - stand.x, lane.y - stand.y) * 180) / Math.PI;
    expect(Math.abs(((ac.hdg - towardsLane + 540) % 360) - 180)).toBeGreaterThan(170);
  });

  it('ICAO wording: "request pushback" and "pushback approved"', () => {
    const g = sanWithPush();
    g.airport.region = 'ICAO';
    const ac = g.spawnDeparture()!;
    expect(pilotSaid(g, ac)[0]).toMatch(/Gate \d+, information \w+, request pushback\.$/);
    g.issue({ callsign: ac.callsign, kind: 'pushback' });
    expect(g.log.filter((m) => m.who === 'atc').at(-1)?.text).toMatch(/, pushback approved\.$/);
    expect(pilotSaid(g, ac).at(-1)).toBe(`Pushback approved, ${ac.spoken}.`);
  });

  it('push, engine start on the taxilane, then a request for taxi from there', () => {
    const g = sanWithPush();
    const ac = departureAt(g, 'G23');
    expect(g.issue({ callsign: ac.callsign, kind: 'pushback' }).ok).toBe(true);
    expect(pilotSaid(g, ac).at(-1)).toBe(`Push back approved, ${ac.spoken}.`);
    expect(g.statusText(ac)).toMatch(/tug connecting/);
    runUntil(g, () => ac.push!.state === 'pushing', TUG_CONNECT + 2);
    expect(ac.push!.state).toBe('pushing');
    const L = Math.hypot(g.airport.nodes.get('G23')!.pos.x - g.airport.nodes.get('L4')!.pos.x, g.airport.nodes.get('G23')!.pos.y - g.airport.nodes.get('L4')!.pos.y);
    runUntil(g, () => ac.push!.state === 'starting', L / PUSH_SPEED + 5);
    expect(ac.push!.state).toBe('starting');
    const lane = g.airport.nodes.get('L4')!.pos;
    expect(gap(ac, { pos: lane } as Aircraft)).toBeLessThan(1);
    // Nose along the lane the way it will taxi (east, towards L3).
    const l3 = g.airport.nodes.get('L3')!.pos;
    expect(ac.hdg).toBeCloseTo((Math.atan2(l3.x - lane.x, l3.y - lane.y) * 180) / Math.PI, 3);
    expect(g.available(ac)).not.toContain('taxi');
    runUntil(g, () => ac.push!.state === 'ready', ENGINE_START + 2);
    expect(pilotSaid(g, ac).at(-1)).toBe(`${ac.spoken}, ready to taxi.`);
    expect(g.available(ac)).toContain('taxi');
    expect(g.issue({ callsign: ac.callsign, kind: 'taxi' }).ok).toBe(true);
    expect(ac.route[0]).toBe('L4');
    expect(runUntil(g, () => ac.phase === 'holding' && ac.waitReason === 'holdingPoint', 600)).toBe(true);
  });

  it('the strip warns of traffic that will pass behind before the push is approved', () => {
    const g = sanWithPush();
    const dep = departureAt(g, 'G23');
    const arr = arrivalTaxiing(g, 'G20');
    expect(g.pushCrossingTraffic(dep)).toBe(arr);
    expect(g.statusText(dep)).toMatch(new RegExp(`${arr.callsign} taxiing behind`));
  });

  it('the ground crew does not push into an aircraft taxiing past behind: the push waits', () => {
    const g = sanWithPush();
    const dep = departureAt(g, 'G23');
    const arr = arrivalTaxiing(g, 'G20');
    // Let the arrival get going and close in on L4.
    runUntil(g, () => g.pushCrossingTraffic(dep) === arr && (g as any).push.routeDistanceTo(arr, 'L4') < 200, 120);
    g.issue({ callsign: dep.callsign, kind: 'pushback' });
    runUntil(g, () => g.t > 0 && dep.push!.state !== 'approved', TUG_CONNECT + 3);
    expect(dep.push!.state).toBe('approved');
    expect(g.statusText(dep)).toBe('Push waiting for traffic behind');
    runUntil(g, () => dep.push!.state === 'pushing', 200);
    expect(pilotSaid(g, dep).some((t) => /holding the push for the .* passing behind/.test(t))).toBe(true);
    // The arrival is past by the time the push starts, and nobody was penalised.
    expect((g as any).push.routeDistanceTo(arr, 'L4')).toBeNull();
    expect(g.scoreEvents.filter((e) => e.rule === 'groundConflict')).toEqual([]);
  });

  it('a taxiing aircraft stops short of a push across its path, reports it and costs the controller', () => {
    const g = sanWithPush();
    const dep = departureAt(g, 'G25');
    g.issue({ callsign: dep.callsign, kind: 'pushback' });
    runUntil(g, () => dep.push!.state === 'pushing', TUG_CONNECT + 2);
    // Cleared through after the push has started.
    const arr = arrivalTaxiing(g, 'G20');
    expect(runUntil(g, () => g.scoreEvents.some((e) => e.rule === 'groundConflict'), 120)).toBe(true);
    expect(arr.speed).toBe(0);
    expect(gap(arr, dep)).toBeGreaterThan(40);
    expect(pilotSaid(g, arr).at(-1)).toMatch(/Ground, .*holding, .* pushing back from Gate 25 across our path\./);
    const ev = g.scoreEvents.filter((e) => e.rule === 'groundConflict');
    expect(ev).toHaveLength(1);
    expect(ev[0].points).toBe(PENALTY.groundConflict);
    // It waits behind the pushed aircraft and gets to its gate once that one has taxied.
    runUntil(g, () => dep.push!.state === 'ready', 200);
    g.issue({ callsign: dep.callsign, kind: 'taxi' });
    expect(runUntil(g, () => arr.phase === 'parked', 600)).toBe(true);
    expect(g.over).toBeNull();
    expect(g.scoreEvents.filter((e) => e.rule === 'groundConflict')).toHaveLength(1);
  });

  for (const icao of [false, true]) {
    it(`${icao ? 'ICAO "give way to"' : 'FAA "behind"'} a pushing aircraft: no stop call, no penalty`, () => {
      const g = sanWithPush();
      if (icao) g.airport.region = 'ICAO';
      const dep = departureAt(g, 'G25');
      g.issue({ callsign: dep.callsign, kind: 'pushback' });
      runUntil(g, () => dep.push!.state === 'pushing', TUG_CONNECT + 2);
      const arr = arrivalTaxiing(g, 'G20');
      // The suggested traffic for the button is the pushing aircraft.
      expect(g.suggestions(arr).traffic).toBe(dep.callsign);
      const kind = icao ? 'giveWay' : 'behind';
      expect(g.available(arr)).toContain(kind);
      expect(g.issue({ callsign: arr.callsign, kind }).ok).toBe(true);
      expect(pilotSaid(g, arr).at(-1)).toMatch(/pushing back from Gate 25/);
      runUntil(g, () => dep.push!.state === 'ready', 200);
      g.issue({ callsign: dep.callsign, kind: 'taxi' });
      expect(runUntil(g, () => arr.phase === 'parked', 600)).toBe(true);
      expect(g.scoreEvents.filter((e) => e.rule === 'groundConflict')).toEqual([]);
    });
  }

  it('a give way to traffic that has come round behind on our own taxiway lapses (no deadlock)', () => {
    const g = sanWithPush();
    const y = arrivalTaxiing(g, 'G20', 'L7');
    y.pos = { x: (g.airport.nodes.get('L7')!.pos.x + g.airport.nodes.get('L6')!.pos.x) / 2, y: g.airport.nodes.get('L7')!.pos.y };
    const x = arrivalTaxiing(g, 'G21', 'L8');
    y.sequence = { kind: 'giveWay', cs: x.callsign };
    // x is behind y on L7 -> L6: it can only pass once y moves, so y goes (x does not drive through it).
    let closest = Infinity;
    expect(
      runUntil(g, () => {
        if (y.phase === 'taxi' && x.phase === 'taxi') closest = Math.min(closest, gap(x, y));
        return y.phase === 'parked' && x.phase === 'parked';
      }, 300),
    ).toBe(true);
    expect(closest).toBeGreaterThan(40);
  });

  it('hold position before reaching the push: no penalty', () => {
    const g = sanWithPush();
    const dep = departureAt(g, 'G25');
    g.issue({ callsign: dep.callsign, kind: 'pushback' });
    runUntil(g, () => dep.push!.state === 'pushing', TUG_CONNECT + 2);
    const arr = arrivalTaxiing(g, 'G20');
    g.issue({ callsign: arr.callsign, kind: 'holdPosition' });
    runUntil(g, () => dep.push!.state === 'ready', 200);
    expect(g.scoreEvents.filter((e) => e.rule === 'groundConflict')).toEqual([]);
  });

  it('keyboard: P approves the push, typed "push back approved" parses, the suggestion box offers it', () => {
    expect(COMMAND_KEYS.pushback).toBe('P');
    expect(Object.values(COMMAND_KEYS).filter((k) => k === 'P')).toHaveLength(1);
    const g = sanWithPush();
    const ac = g.spawnDeparture()!;
    for (const text of [`${ac.callsign} push back approved`, `${ac.callsign} pushback approved`]) {
      const r = parseCommand(text, g);
      expect(r.ok && r.command.kind).toBe('pushback');
    }
    expect(candidates(g, ac).map((c) => c.phrase)).toContain('push back approved');
  });

  it('the debrief explains the penalty', () => {
    expect(LESSONS.groundConflict.tip).toMatch(/AIM 4-3-18/);
    expect(LESSONS.groundConflict.tip).toMatch(/2-1-1/);
  });
});

describe('when pushback is used', () => {
  it('Medium and up push back; Easy stands are taxi-out; tutorials never', () => {
    for (const l of LEVELS) {
      const want = !l.tutorial && l.difficulty !== 'Easy';
      expect(pushbackInUse(l), l.id).toBe(want);
    }
  });

  it('an Easy shift departure taxis straight out, as before', () => {
    const g = quietGame('san-day');
    const ac = g.spawnDeparture()!;
    expect(ac.push ?? null).toBeNull();
    expect(g.available(ac)).toContain('taxi');
  });
});

describe('traffic director (traffic.ts): ramp conflicts scaled by difficulty, never failures', () => {
  it('the chance grows with difficulty and is zero in tutorials', () => {
    expect(GROUND_CONFLICT_CHANCE.Tutorial).toBe(0);
    const order = ['Easy', 'Medium', 'Hard', 'Expert'] as const;
    for (let i = 1; i < order.length; i++) expect(GROUND_CONFLICT_CHANCE[order[i]]).toBeGreaterThan(GROUND_CONFLICT_CHANCE[order[i - 1]]);
    expect(groundConflictChance(levelById('tutorial'))).toBe(0);
    expect(groundConflictChance({ ...levelById('lax-rush'), groundConflicts: 0.3 })).toBe(0.3);
  });

  it('with the director on, an arrival is given a gate past a departure waiting to push', () => {
    const g = sanWithPush({ groundConflicts: 1 });
    const dep = departureAt(g, 'G24');
    // L5: the lane spot of G24. Arrivals come in from the west (L8), so any gate east of L5 passes it.
    for (let i = 0; i < 10; i++) {
      const arr = g.spawnArrival({ force: true })!;
      arr.phase = 'holding';
      arr.waitReason = 'vacated';
      arr.alt = 0;
      arr.route = ['HB7', 'B7'];
      arr.seg = 1;
      arr.pos = { ...g.airport.nodes.get('B7')!.pos };
      g.issue({ callsign: arr.callsign, kind: 'taxi' });
      expect(arr.route.slice(0, -2), `${arr.stand}`).toContain(dep.push!.node);
      g.aircraft.splice(g.aircraft.indexOf(arr), 1);
    }
  });

  it('with the director off, the same draws give the old random gates', () => {
    const a = sanWithPush({ groundConflicts: 0 });
    const b = sanWithPush({ groundConflicts: 0 });
    const s1 = [1, 2, 3, 4].map(() => a.spawnDeparture()!.stand);
    const s2 = [1, 2, 3, 4].map(() => b.spawnDeparture()!.stand);
    expect(s1).toEqual(s2);
  });
});
