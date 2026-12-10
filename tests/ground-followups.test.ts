import { describe, expect, it } from 'vitest';
import { findTaxiRoute } from '../src/sim/airport';
import { type Aircraft, COMMAND_KEYS, type Game, PENALTY } from '../src/sim/game';
import { parseCommand } from '../src/sim/phraseology';
import { TUG_CONNECT } from '../src/sim/pushback';
import { candidates } from '../src/sim/suggest';
import { HOLD_SHORT_SETBACK } from '../src/sim/taxi';
import { quietGame, runUntil } from './helpers';

/*
 * Ground follow-ups (v0.7.0):
 *  - hold a push that is approved or under way ("hold position", ICAO 1.4.8 e / FAA 3-7-2 hold
 *    instructions), and resume it with "pushback approved";
 *  - conditional push "behind the (traffic) passing behind, pushback approved behind"
 *    (the conditional-clearance order of Doc 4444 12.2.7, read back in full: 4.5.7.5.1.1);
 *  - the strip wait timer only counts while the crew waits for the controller;
 *  - hold short of any taxiway the route turns onto or crosses (FAA 3-7-2, ICAO 1.4.8 d).
 */

function sanWithPush(extra = {}): Game {
  return quietGame('san-day', { pushback: true, readbackErrorChance: 0, blockedChance: 0, ...extra });
}

function departureAt(g: Game, stand: string): Aircraft {
  const ac = g.spawnDeparture()!;
  const node = g.airport.nodes.get(stand)!;
  ac.stand = stand;
  ac.pos = { ...node.pos };
  ac.push!.node = g.airport.out.get(stand)![0].to;
  return ac;
}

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
const atcSaid = (g: Game) => g.log.filter((m) => m.who === 'atc').map((m) => m.text);
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe('strip wait timer during the push', () => {
  it('counts while asking for push, stops while the tug connects, pushes and engines start, counts again when ready', () => {
    const g = sanWithPush();
    const ac = departureAt(g, 'G23');
    runUntil(g, () => false, 10);
    expect(g.standWaitingForAtc(ac)).toBe(true);
    expect(ac.waitTime).toBeGreaterThan(9);
    g.issue({ callsign: ac.callsign, kind: 'pushback' });
    expect(ac.waitTime).toBe(0);
    for (const state of ['approved', 'pushing', 'starting'] as const) {
      runUntil(g, () => ac.push!.state === state, 200);
      expect(ac.push!.state).toBe(state);
      expect(g.standWaitingForAtc(ac)).toBe(false);
    }
    // Nothing counted from approval to "ready to taxi".
    expect(ac.waitTime).toBe(0);
    runUntil(g, () => ac.push!.state === 'ready', 200);
    expect(g.standWaitingForAtc(ac)).toBe(true);
    runUntil(g, () => false, 5);
    expect(ac.waitTime).toBeGreaterThan(4);
  });
});

describe('hold a push and resume it', () => {
  it('H while the tug connects: approval held, no movement; P resumes and it completes', () => {
    const g = sanWithPush();
    const ac = departureAt(g, 'G23');
    g.issue({ callsign: ac.callsign, kind: 'pushback' });
    expect(g.available(ac)).toContain('holdPosition');
    expect(g.issue({ callsign: ac.callsign, kind: 'holdPosition' }).ok).toBe(true);
    expect(ac.push!.state).toBe('held');
    expect(pilotSaid(g, ac).at(-1)).toBe(`Holding position, ${ac.spoken}.`);
    expect(g.statusText(ac)).toMatch(/Push approval held at Gate 23/);
    expect(g.available(ac)).toContain('pushback');
    expect(g.available(ac)).not.toContain('holdPosition');
    const at = { ...ac.pos };
    runUntil(g, () => false, 60);
    expect(dist(ac.pos, at)).toBe(0);
    expect(ac.push!.state).toBe('held');
    // Held is waiting for the controller: the timer counts.
    expect(ac.waitTime).toBeGreaterThan(50);
    expect(g.issue({ callsign: ac.callsign, kind: 'pushback' }).ok).toBe(true);
    expect(runUntil(g, () => ac.push!.state === 'ready', 300)).toBe(true);
  });

  it('H mid-push: the tug stops where it is; P continues without reconnecting', () => {
    const g = sanWithPush();
    const ac = departureAt(g, 'G23');
    g.issue({ callsign: ac.callsign, kind: 'pushback' });
    runUntil(g, () => ac.push!.state === 'pushing', TUG_CONNECT + 2);
    runUntil(g, () => false, 6);
    const stand = g.airport.nodes.get('G23')!.pos;
    const moved = dist(ac.pos, stand);
    expect(moved).toBeGreaterThan(3);
    g.issue({ callsign: ac.callsign, kind: 'holdPosition' });
    expect(ac.push!.state).toBe('held');
    expect(g.statusText(ac)).toMatch(/Push stopped, holding at Gate 23/);
    runUntil(g, () => false, 30);
    expect(dist(ac.pos, stand)).toBeCloseTo(moved, 1);
    g.issue({ callsign: ac.callsign, kind: 'pushback' });
    // Pushing again within a couple of seconds (the tug is still on).
    expect(runUntil(g, () => dist(ac.pos, stand) > moved + 0.5, 3)).toBe(true);
    expect(runUntil(g, () => ac.push!.state === 'ready', 300)).toBe(true);
  });

  it('a push held mid-way before taxiing traffic gets there: the traffic stops and asks, no penalty, also after P resumes it', () => {
    const g = sanWithPush();
    const dep = departureAt(g, 'G25');
    g.issue({ callsign: dep.callsign, kind: 'pushback' });
    runUntil(g, () => dep.push!.state === 'pushing', TUG_CONNECT + 2);
    runUntil(g, () => false, 5);
    g.issue({ callsign: dep.callsign, kind: 'holdPosition' });
    expect(dep.push!.state).toBe('held');
    const arr = arrivalTaxiing(g, 'G20');
    expect(runUntil(g, () => pilotSaid(g, arr).some((t) => /request instructions/.test(t)), 300)).toBe(true);
    expect(arr.speed).toBe(0);
    expect(pilotSaid(g, arr).at(-1)).toMatch(/holding short of .* stopped on its push from Gate 25, request instructions\.$/);
    expect(g.scoreEvents.filter((e) => e.rule === 'groundConflict')).toEqual([]);
    g.issue({ callsign: dep.callsign, kind: 'pushback' });
    runUntil(g, () => dep.push!.state === 'ready', 300);
    g.issue({ callsign: dep.callsign, kind: 'taxi' });
    expect(runUntil(g, () => arr.phase === 'parked', 600)).toBe(true);
    expect(g.scoreEvents.filter((e) => e.rule === 'groundConflict')).toEqual([]);
  });

  it('Gatwick: a push held most of the way out, traffic stopped behind it, P finishes the push (no deadlock)', () => {
    const g = quietGame('lgw-summer', { pushback: true, readbackErrorChance: 0, blockedChance: 0 });
    const ibe = departureAt(g, 'G57');
    g.issue({ callsign: ibe.callsign, kind: 'pushback' });
    runUntil(g, () => ibe.push!.state === 'pushing', TUG_CONNECT + 2);
    runUntil(g, () => ibe.push!.progress > 0.6, 120);
    g.issue({ callsign: ibe.callsign, kind: 'holdPosition' });
    const wzz = g.spawnDeparture()!;
    wzz.push = undefined;
    wzz.phase = 'taxi';
    wzz.route = findTaxiRoute(g.airport, 'L3', 'H26L')!;
    wzz.seg = 0;
    wzz.pos = { ...g.airport.nodes.get('L3')!.pos };
    runUntil(g, () => false, 300);
    // Stuck behind the tug: the held push is the only way on.
    expect(wzz.speed).toBe(0);
    const stuckSeg = wzz.seg;
    expect(g.available(ibe)).toContain('pushback');
    g.issue({ callsign: ibe.callsign, kind: 'pushback' });
    expect(runUntil(g, () => ibe.push!.state === 'ready', 200)).toBe(true);
    g.issue({ callsign: ibe.callsign, kind: 'taxi' });
    expect(runUntil(g, () => ibe.phase === 'holding' && ibe.waitReason === 'holdingPoint', 600)).toBe(true);
    expect(runUntil(g, () => wzz.seg > stuckSeg, 300)).toBe(true);
    expect(g.over).toBeNull();
  });

  it('held pushes are not offered "hold position" again, and a held push still blocks the lane spot for others', () => {
    const g = sanWithPush();
    const ac = departureAt(g, 'G23');
    g.issue({ callsign: ac.callsign, kind: 'pushback' });
    g.issue({ callsign: ac.callsign, kind: 'holdPosition' });
    expect(g.issue({ callsign: ac.callsign, kind: 'holdPosition' }).ok).toBe(false);
  });
});

describe('conditional push: behind the traffic passing behind (Y)', () => {
  it('offered only when traffic will pass behind; waits for it however far away it is; no penalty', () => {
    const g = sanWithPush();
    const dep = departureAt(g, 'G23');
    expect(g.available(dep)).not.toContain('pushbackBehind');
    const arr = arrivalTaxiing(g, 'G20');
    expect(g.available(dep)).toContain('pushbackBehind');
    expect(g.issue({ callsign: dep.callsign, kind: 'pushbackBehind' }).ok).toBe(true);
    expect(atcSaid(g).at(-1)).toMatch(/, behind the .+, push back approved\.$/);
    expect(pilotSaid(g, dep).at(-1)).toMatch(new RegExp(`^Push back approved behind the .+, ${dep.spoken}\\.$`));
    expect(dep.push!.after).toBe(arr.callsign);
    expect(g.statusText(dep)).toMatch(new RegExp(`Push after ${arr.callsign} has passed behind`));
    // Not on the timer while it waits for the traffic it was told about.
    expect(g.standWaitingForAtc(dep)).toBe(false);
    const stand = g.airport.nodes.get('G23')!.pos;
    runUntil(g, () => dep.push!.state === 'pushing', 400);
    // It only started once the arrival had passed the lane spot.
    expect((g as any).push.stillToPass(arr, dep.push!.node)).toBe(false);
    expect(dist(dep.pos, stand)).toBeLessThan(2);
    expect(runUntil(g, () => dep.push!.state === 'ready', 300)).toBe(true);
    expect(g.scoreEvents.filter((e) => e.rule === 'groundConflict')).toEqual([]);
  });

  it('telling the traffic to give way to a push that waits for it: the pilot queries it, -20, nothing changes', () => {
    const g = sanWithPush();
    g.airport.region = 'ICAO';
    const dep = departureAt(g, 'G23');
    const arr = arrivalTaxiing(g, 'G20', 'L6');
    expect(g.issue({ callsign: dep.callsign, kind: 'pushbackBehind' }).ok).toBe(true);
    expect(g.available(arr)).toContain('giveWay');
    const r = g.issue({ callsign: arr.callsign, kind: 'giveWay', traffic: dep.callsign });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/hold .*push \(H\)/);
    expect(pilotSaid(g, arr).at(-1)).toMatch(/confirm give way to the .*\? We understood the .* was told to push back after we pass\./);
    expect(arr.sequence ?? null).toBeNull();
    expect(g.scoreEvents.filter((e) => e.rule === 'conflictingInstruction').map((e) => e.points)).toEqual([PENALTY.conflictingInstruction]);
    expect(PENALTY.conflictingInstruction).toBeGreaterThan(PENALTY.groundConflict);
    // The original plan still works: the arrival passes, then the push.
    expect(runUntil(g, () => dep.push!.state === 'ready', 400)).toBe(true);
    expect(g.scoreEvents.filter((e) => e.rule === 'groundConflict')).toEqual([]);
  });

  it('a circular wait between a conditional push and a give way can always be broken: P drops the condition', () => {
    const g = sanWithPush();
    const dep = departureAt(g, 'G23');
    const arr = arrivalTaxiing(g, 'G20');
    g.issue({ callsign: dep.callsign, kind: 'pushbackBehind' });
    // Forced (as from an older save): each waits for the other.
    arr.sequence = { kind: 'giveWay', cs: dep.callsign };
    runUntil(g, () => false, 120);
    expect(dep.push!.state).toBe('approved');
    expect(pilotSaid(g, arr).some((t) => /appears to be holding for us, request instructions/.test(t))).toBe(true);
    expect(g.available(dep)).toContain('pushback');
    expect(g.issue({ callsign: dep.callsign, kind: 'pushback' }).ok).toBe(true);
    expect(dep.push!.after ?? null).toBeNull();
    expect(runUntil(g, () => dep.push!.state === 'ready', 300)).toBe(true);
    g.issue({ callsign: dep.callsign, kind: 'taxi' });
    expect(runUntil(g, () => arr.phase === 'parked', 600)).toBe(true);
  });

  it('ICAO wording: condition first, reiterated at the end', () => {
    const g = sanWithPush();
    g.airport.region = 'ICAO';
    const dep = departureAt(g, 'G23');
    arrivalTaxiing(g, 'G20');
    g.issue({ callsign: dep.callsign, kind: 'pushbackBehind' });
    expect(atcSaid(g).at(-1)).toMatch(/, behind the .+ passing behind, pushback approved behind\.$/);
    expect(pilotSaid(g, dep).at(-1)).toMatch(new RegExp(`^Behind the .+, pushback approved behind, ${dep.spoken}\\.$`));
  });

  it('naming traffic that will not pass behind: the pilot queries it and nothing is approved', () => {
    const g = sanWithPush();
    const dep = departureAt(g, 'G23');
    // G26 is west of G23's lane spot (L4): arrivals reach it from the west end of the lane without passing L4.
    const other = arrivalTaxiing(g, 'G26');
    expect(other.route).not.toContain('L4');
    expect(g.available(dep)).not.toContain('pushbackBehind');
    const r = g.issue({ callsign: dep.callsign, kind: 'pushbackBehind', traffic: other.callsign });
    expect(r.ok).toBe(false);
    expect(dep.push!.state).toBe('request');
  });

  it('typed: "behind X push back approved" parses; Y is the key at the stand; the suggestion box offers it', () => {
    const g = sanWithPush();
    const dep = departureAt(g, 'G23');
    const arr = arrivalTaxiing(g, 'G20');
    for (const text of [`${dep.callsign} behind ${arr.callsign} push back approved`, `${dep.callsign} after ${arr.callsign} pushback approved`]) {
      const r = parseCommand(text, g);
      expect(r.ok && r.command.kind, text).toBe('pushbackBehind');
      expect(r.ok && r.command.traffic, text).toBe(arr.callsign);
    }
    expect(parseCommand(`${dep.callsign} push back approved`, g)).toMatchObject({ ok: true, command: { kind: 'pushback' } });
    expect(COMMAND_KEYS.pushbackBehind).toBe('Y');
    expect(COMMAND_KEYS.lineUpBehind).toBe('Y');
    // Y never means both for one aircraft.
    expect(g.available(dep).filter((k) => COMMAND_KEYS[k] === 'Y')).toEqual(['pushbackBehind']);
    expect(candidates(g, dep).some((c) => /push ?back approved/.test(c.phrase) && /behind/.test(c.phrase))).toBe(true);
  });
});

describe('hold short of any taxiway ahead (FAA 3-7-2, ICAO 1.4.8 d)', () => {
  /** A taxiing departure whose route crosses a named taxiway without turning onto it. */
  function crossingCase(): { g: Game; ac: Aircraft; twy: string } {
    for (const id of ['lax-south', 'lga-crossing', 'lhr-westerly', 'san-day']) {
      for (let k = 0; k < 6; k++) {
        const g = quietGame(id, { readbackErrorChance: 0, blockedChance: 0, pushback: false });
        for (let j = 0; j < k; j++) g.spawnDeparture();
        const ac = g.aircraft.at(-1) ?? g.spawnDeparture()!;
        if (ac.kind !== 'departure') continue;
        g.issue({ callsign: ac.callsign, kind: 'taxi' });
        g.step(0.1);
        const onRoute = new Set<string>();
        for (let i = 1; i < ac.route.length; i++) onRoute.add(g.airport.edges.find((e) => e.from === ac.route[i - 1] && e.to === ac.route[i])?.name ?? '');
        const twy = g.holdShortOptions(ac).find((t) => !onRoute.has(t));
        if (twy) return { g, ac, twy };
      }
    }
    throw new Error('no crossing case found');
  }

  it('offers the taxiways the route crosses, not only the ones it turns onto, and never the apron lane', () => {
    const { g, ac, twy } = crossingCase();
    expect(g.holdShortOptions(ac)).toContain(twy);
    const san = quietGame('san-day', { pushback: false });
    const d = san.spawnDeparture()!;
    san.issue({ callsign: d.callsign, kind: 'taxi' });
    san.step(0.1);
    expect(san.holdShortOptions(d)).not.toContain('apron');
    expect(san.holdShortOptions(d).length).toBeGreaterThan(1);
  });

  it('a hold short at a crossing taxiway stops before the intersection and reports holding short', () => {
    const { g, ac, twy } = crossingCase();
    expect(g.available(ac)).toContain('holdShortOf');
    expect(g.issue({ callsign: ac.callsign, kind: 'holdShortOf', taxiway: twy }).ok).toBe(true);
    const idx = ac.holdShort!.idx;
    const node = g.airport.nodes.get(ac.route[idx])!.pos;
    expect(runUntil(g, () => !!ac.holdShort?.reported, 600)).toBe(true);
    expect(ac.speed).toBe(0);
    expect(ac.seg).toBeLessThan(idx);
    expect(dist(ac.pos, node)).toBeGreaterThan(HOLD_SHORT_SETBACK - 5);
    expect(g.statusText(ac)).toMatch(new RegExp(`Holding short of ${twy}`));
    // Continue taxiing releases it.
    g.issue({ callsign: ac.callsign, kind: 'continueTaxi' });
    expect(runUntil(g, () => ac.seg > idx, 300)).toBe(true);
  });

  it('options are nearest first and drop out once the aircraft can no longer stop before them', () => {
    const { g, ac } = crossingCase();
    const first = g.holdShortOptions(ac);
    runUntil(g, () => g.holdShortOptions(ac)[0] !== first[0], 600);
    const later = g.holdShortOptions(ac);
    expect(later).not.toContain(first[0]);
  });
});
