import { describe, expect, it } from 'vitest';
import type { Aircraft, Command, Game } from '../src/sim/game';
import { parseCommand } from '../src/sim/phraseology';
import { positionFor, roleCan } from '../src/sim/roles';
import { quietGame, runUntil } from './helpers';

/*
 * Ground (taxi) instructions: docs/RULES.md §5 (gap rows 16, 18) and src/sim/taxi.ts.
 *   Hold short of a taxiway: FAA 7110.65 3-7-2 ¶1 "VIA (route), HOLD SHORT OF (location)", 3-7-4;
 *     ICAO Doc 4444 12.3.4.8 / SERA App 1 1.4.8 d) "HOLD SHORT OF (position)", f) "HOLDING SHORT".
 *     Read back: FAA 2-4-3; ICAO 4.5.7.5.1.
 *   Follow / behind / give way: FAA 3-7-2 ¶1 FOLLOW, BEHIND; ICAO 7.6.3.1.1.4, 1.4.7 t, u, x.
 *   Expedite: FAA 3-7-2 ¶10 "TAXI WITHOUT DELAY", "CROSS ... WITHOUT DELAY"; ICAO 1.4.7 aa, bb, 1.4.9 c.
 *   Resume: FAA 3-7-2 ¶1 "CONTINUE TAXIING"; ICAO has no "continue taxi" (12.3.4.7): re-issue the taxi.
 *   Head-on / converging: SERA.3210(d)(1)(i)-(ii), Annex 2 3.2.2.7.1 a-b.
 */

const icaoMode = (g: Game) => {
  g.airport.region = 'ICAO';
  return g;
};

/** Put a (spawned) aircraft on a taxi route starting at the route's first node. */
function place(g: Game, ac: Aircraft, route: string[], along = 0): Aircraft {
  ac.phase = 'taxi';
  ac.waitReason = undefined;
  ac.route = route;
  ac.seg = 0;
  const a = g.airport.nodes.get(route[0])!.pos;
  const b = g.airport.nodes.get(route[1])!.pos;
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  ac.pos = { x: a.x + ((b.x - a.x) * along) / L, y: a.y + ((b.y - a.y) * along) / L };
  ac.speed = 0;
  return ac;
}

const pilotSaid = (g: Game, ac: Aircraft) => g.log.filter((m) => m.who === 'pilot' && m.callsign === ac.callsign).map((m) => m.text);
const atcSaid = (g: Game, ac: Aircraft) => g.log.filter((m) => m.who === 'atc' && m.callsign === ac.callsign).map((m) => m.text);
const gap = (a: Aircraft, b: Aircraft) => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);
const distTo = (g: Game, ac: Aircraft, node: string) => {
  const p = g.airport.nodes.get(node)!.pos;
  return Math.hypot(ac.pos.x - p.x, ac.pos.y - p.y);
};

/** KSAN head-on on taxiway B: A eastbound along B, X vacating at B4 and taxiing west on B. */
function headOnScenario(icao = false) {
  const g = quietGame('san-day', { readbackErrorChance: 0 });
  if (icao) icaoMode(g);
  const a = place(g, g.spawnDeparture()!, ['B8', 'B7', 'BW', 'B5', 'B4', 'B3'], 120);
  const x = place(g, g.spawnDeparture()!, ['HB4', 'B4', 'B5', 'BW', 'L8']);
  return { g, a, x };
}

describe('hold short of a taxiway', () => {
  it('FAA: inside the taxi clearance, read back, stops short, reports, resumes on "continue taxiing"', () => {
    const g = quietGame('san-day', { readbackErrorChance: 0 });
    const d = g.spawnDeparture()!;
    const r = g.issue({ callsign: d.callsign, kind: 'taxi', taxiway: 'B3' });
    expect(r.ok).toBe(true);
    expect(r.message).toMatch(/runway 27, taxi via .*B3.*, hold short of taxiway B3\./);
    expect(pilotSaid(g, d).at(-1)).toMatch(/hold short of taxiway B3/); // FAA 2-4-3 read back
    expect(runUntil(g, () => d.holdShort?.reported === true, 300)).toBe(true);
    // Stopped before the taxiway: L0 is where taxiway B3 starts.
    expect(d.speed).toBe(0);
    expect(d.route[d.seg + 1]).toBe('L0');
    expect(distTo(g, d, 'L0')).toBeGreaterThan(20);
    expect(pilotSaid(g, d).at(-1)).toMatch(/holding short of taxiway B3/);
    expect(g.statusText(d)).toBe('Holding short of B3');
    expect(g.needsTaxiInstruction(d)).toBe(true);
    g.advance(60);
    expect(d.speed).toBe(0);
    const cmds = g.available(d);
    expect(cmds).toContain('continueTaxi');
    expect(cmds).not.toContain('taxi');
    expect(g.issue({ callsign: d.callsign, kind: 'continueTaxi' }).ok).toBe(true);
    expect(atcSaid(g, d).at(-1)).toMatch(/continue taxiing\./); // 3-7-2 ¶1 wording
    expect(runUntil(g, () => d.waitReason === 'holdingPoint', 400)).toBe(true);
  });

  it('ICAO: "hold short of (position)", pilot "holding short", resume by re-issuing the taxi (no "continue taxi")', () => {
    const g = icaoMode(quietGame('san-day', { readbackErrorChance: 0 }));
    const d = g.spawnDeparture()!;
    const r = g.issue({ callsign: d.callsign, kind: 'taxi', taxiway: 'B3' });
    expect(r.message).toMatch(/taxi to holding point runway 27 via .*, hold short of B3, QNH \d+\./);
    expect(pilotSaid(g, d).at(-1)).toMatch(/hold short of B3, QNH/); // 4.5.7.5.1 read back
    expect(runUntil(g, () => d.holdShort?.reported === true, 300)).toBe(true);
    expect(pilotSaid(g, d).at(-1)).toMatch(/holding short of B3/);
    const cmds = g.available(d);
    expect(cmds).toContain('taxi');
    expect(cmds).not.toContain('continueTaxi');
    // A typed "continue taxi" still works, but the controller line is the ICAO taxi instruction.
    expect(g.issue({ callsign: d.callsign, kind: 'continueTaxi' }).ok).toBe(true);
    const said = atcSaid(g, d).at(-1)!;
    expect(said).toMatch(/taxi to holding point runway 27 via apron, B3, B, B1\./);
    expect(g.log.some((m) => m.who === 'atc' && /continue taxi/.test(m.text))).toBe(false);
    expect(pilotSaid(g, d).at(-1)).toMatch(/^Taxi to holding point runway 27/);
    expect(runUntil(g, () => d.waitReason === 'holdingPoint', 400)).toBe(true);
  });

  it('as a standalone instruction to a taxiing aircraft, using the suggested next taxiway', () => {
    const g = quietGame('san-day', { readbackErrorChance: 0 });
    const d = g.spawnDeparture()!;
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    g.advance(5);
    const s = g.suggestions(d);
    expect(s.holdShort).toBeTruthy();
    expect(g.available(d)).toContain('holdShortOf');
    const twy = s.holdShort!;
    expect(g.issue({ callsign: d.callsign, kind: 'holdShortOf' }).ok).toBe(true);
    expect(atcSaid(g, d).at(-1)).toBe(`${d.spoken}, hold short of taxiway ${twy}.`);
    expect(pilotSaid(g, d).at(-1)).toBe(`Hold short of taxiway ${twy}, ${d.spoken}.`);
    expect(runUntil(g, () => d.holdShort?.reported === true, 300)).toBe(true);
    expect(g.statusText(d)).toBe(`Holding short of ${twy}`);
  });

  it('a later taxiway on the route: hold short of B1 stops before the B1 connector', () => {
    const g = quietGame('san-day', { readbackErrorChance: 0 });
    const d = g.spawnDeparture()!;
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    g.advance(3);
    expect(g.issue({ callsign: d.callsign, kind: 'holdShortOf', taxiway: 'b1' }).ok).toBe(true);
    expect(runUntil(g, () => d.holdShort?.reported === true, 400)).toBe(true);
    expect(d.route[d.seg + 1]).toBe('B1');
    expect(d.waitReason).toBeUndefined();
  });

  it('refuses a point that is not on the route, without penalty and without taxiing', () => {
    const g = quietGame('san-day', { readbackErrorChance: 0 });
    const d = g.spawnDeparture()!;
    const r = g.issue({ callsign: d.callsign, kind: 'taxi', taxiway: 'B7' });
    expect(r.ok).toBe(false);
    expect(pilotSaid(g, d).at(-1)).toMatch(/unable, B7 is not on our route/);
    expect(d.phase).toBe('holding');
    expect(g.score).toBe(0);
    const r2 = g.issue({ callsign: d.callsign, kind: 'taxi', taxiway: 'Q9' });
    expect(r2.ok).toBe(false);
    expect(pilotSaid(g, d).at(-1)).toMatch(/no taxiway Q9/);
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    g.advance(3);
    expect(g.issue({ callsign: d.callsign, kind: 'holdShortOf', taxiway: 'B5' }).ok).toBe(false);
    expect(pilotSaid(g, d).at(-1)).toMatch(/unable, B5 is not on our route/);
    expect(d.holdShort ?? null).toBeNull();
    expect(g.score).toBe(0);
  });

  it('a hold short given too late to stop is refused', () => {
    const g = quietGame('san-day', { readbackErrorChance: 0 });
    const d = place(g, g.spawnDeparture()!, ['L1', 'L0', 'B3', 'B2']);
    d.speed = 14;
    d.hdg = 95;
    // 150 m to L0: stopping 30 m before it from 14 m/s needs 33 m, fine. Move to 15 m before the setback point.
    const p0 = g.airport.nodes.get('L1')!.pos;
    const p1 = g.airport.nodes.get('L0')!.pos;
    d.pos = { x: p1.x + (p0.x - p1.x) * (40 / 150), y: p1.y + (p0.y - p1.y) * (40 / 150) };
    expect(g.issue({ callsign: d.callsign, kind: 'holdShortOf', taxiway: 'B3' }).ok).toBe(false);
    expect(pilotSaid(g, d).at(-1)).toMatch(/unable to stop before B3/);
  });
});

describe('head-on on a taxiway', () => {
  it('both pilots stop clear of each other and ask for instructions instead of passing through', () => {
    const { g, a, x } = headOnScenario();
    let minGap = Infinity;
    runUntil(g, () => {
      minGap = Math.min(minGap, gap(a, x));
      return a.headOn != null && x.headOn != null;
    }, 300);
    expect(a.headOn).toBe(x.id);
    expect(x.headOn).toBe(a.id);
    g.advance(60);
    expect(a.speed).toBe(0);
    expect(x.speed).toBe(0);
    expect(minGap).toBeGreaterThan(150);
    expect(pilotSaid(g, a).some((t) => /San Diego Ground, .*traffic head-on on B, .*request instructions/.test(t))).toBe(true);
    expect(g.statusText(a)).toBe('Traffic head-on, request instructions');
    expect(g.suggestions(a).traffic).toBe(x.callsign);
    // FAA: no "give way" wording (7110.65 has none): "behind" instead. Traffic coming toward us
    // can't be followed, so "follow" is not offered (TaxiManager.relation).
    expect(g.available(a)).toEqual(expect.arrayContaining(['behind', 'continueTaxi']));
    expect(g.available(a)).not.toContain('giveWay');
    expect(g.available(a)).not.toContain('follow');
  });

  it('FAA "behind": the told aircraft holds until the traffic has passed, the other goes ahead', () => {
    const { g, a, x } = headOnScenario();
    runUntil(g, () => a.headOn != null && x.headOn != null, 300);
    const r = g.issue({ callsign: x.callsign, kind: 'behind', traffic: a.callsign });
    expect(r.ok).toBe(true);
    expect(atcSaid(g, x).at(-1)).toMatch(/continue taxiing behind the .* opposite direction on B\./);
    expect(pilotSaid(g, x).at(-1)).toMatch(/^Behind the /);
    expect(a.headOn).toBeNull();
    let minGap = Infinity;
    let xMovedWhileConflict = false;
    runUntil(g, () => {
      minGap = Math.min(minGap, gap(a, x));
      if (x.speed > 0.5 && a.phase === 'taxi' && a.route.indexOf('B4') > a.seg) xMovedWhileConflict = true;
      return x.phase !== 'taxi';
    }, 600);
    expect(xMovedWhileConflict).toBe(false);
    expect(minGap).toBeGreaterThan(40);
    expect(x.waitReason).toBe('holdingPoint');
    expect(runUntil(g, () => a.phase === 'holding', 300)).toBe(true);
  });

  it('ICAO "give way to": phrase, "giving way" read back, resolves; FAA "behind" is not offered', () => {
    const { g, a, x } = headOnScenario(true);
    runUntil(g, () => a.headOn != null && x.headOn != null, 300);
    expect(g.available(x)).toContain('giveWay');
    expect(g.available(x)).not.toContain('behind');
    expect(g.available(x)).not.toContain('continueTaxi');
    expect(g.issue({ callsign: x.callsign, kind: 'giveWay' }).ok).toBe(true);
    expect(atcSaid(g, x).at(-1)).toMatch(/give way to the .*opposite direction on B\./);
    expect(pilotSaid(g, x).at(-1)).toMatch(/^Giving way to the /);
    expect(runUntil(g, () => x.phase !== 'taxi' && a.phase !== 'taxi', 900)).toBe(true);
  });

  it('typed "behind" at an ICAO airport becomes "give way", and "give way" at an FAA airport becomes "behind"', () => {
    const { g, a, x } = headOnScenario(true);
    runUntil(g, () => a.headOn != null && x.headOn != null, 300);
    expect(g.issue({ callsign: x.callsign, kind: 'behind', traffic: a.callsign }).ok).toBe(true);
    expect(x.sequence?.kind).toBe('giveWay');
    const f = headOnScenario();
    runUntil(f.g, () => f.x.headOn != null, 300);
    expect(f.g.issue({ callsign: f.x.callsign, kind: 'giveWay', traffic: f.a.callsign }).ok).toBe(true);
    expect(f.x.sequence?.kind).toBe('behind');
  });

  it('"continue taxiing" to one gives it priority: the other waits for it to pass', () => {
    const { g, a, x } = headOnScenario();
    runUntil(g, () => a.headOn != null && x.headOn != null, 300);
    expect(g.issue({ callsign: a.callsign, kind: 'continueTaxi' }).ok).toBe(true);
    expect(x.sequence).toEqual({ kind: 'behind', cs: a.callsign, implicit: true });
    expect(x.headOn).toBeNull();
    let minGap = Infinity;
    runUntil(g, () => {
      minGap = Math.min(minGap, gap(a, x));
      return a.phase !== 'taxi' && x.phase !== 'taxi';
    }, 900);
    expect(minGap).toBeGreaterThan(40);
    expect(a.phase).toBe('holding');
    expect(x.phase).toBe('holding');
  });

  it('an aircraft already on the taxiway cannot hold clear: "unable", and the other must give way', () => {
    const g = quietGame('san-day', { readbackErrorChance: 0 });
    const a = place(g, g.spawnDeparture()!, ['B5', 'B4', 'B3'], 60);
    a.hdg = 95;
    const x = place(g, g.spawnDeparture()!, ['HB4', 'B4', 'B5', 'BW', 'L8']);
    runUntil(g, () => x.headOn != null, 120);
    expect(x.headOn).toBe(a.id);
    expect(a.headOn ?? null).toBeNull(); // A is committed and keeps going
    const before = g.score;
    const r = g.issue({ callsign: a.callsign, kind: 'behind', traffic: x.callsign });
    expect(r.ok).toBe(false);
    expect(pilotSaid(g, a).at(-1)).toMatch(/already on B facing the .* it will have to give way/);
    expect(g.score).toBe(before);
    // X, still clear of B, gives way.
    expect(g.issue({ callsign: x.callsign, kind: 'behind', traffic: a.callsign }).ok).toBe(true);
    expect(runUntil(g, () => x.phase !== 'taxi', 600)).toBe(true);
  });

  it('the test bot resolves head-on conflicts by itself', async () => {
    const { botTick } = await import('./bot');
    for (const icao of [false, true]) {
      const { g, a, x } = headOnScenario(icao);
      let next = 0;
      let minGap = Infinity;
      runUntil(g, () => {
        if (g.t >= next) {
          botTick(g);
          next = g.t + 1;
        }
        minGap = Math.min(minGap, gap(a, x));
        return a.phase !== 'taxi' && x.phase !== 'taxi';
      }, 900);
      expect(a.phase).not.toBe('taxi');
      expect(x.phase).not.toBe('taxi');
      expect(minGap).toBeGreaterThan(40);
    }
  });
});

describe('follow and converging traffic', () => {
  it('follow: stays behind the traffic on the same route', () => {
    const g = quietGame('san-day', { readbackErrorChance: 0 });
    const lead = place(g, g.spawnDeparture()!, ['L4', 'L3', 'L2', 'L1', 'L0', 'B3', 'B2', 'B1', 'H27'], 0);
    const trail = place(g, g.spawnDeparture()!, ['L6', 'L5', 'L4', 'L3', 'L2', 'L1', 'L0', 'B3', 'B2', 'B1', 'H27'], 0);
    g.advance(2);
    expect(g.issue({ callsign: trail.callsign, kind: 'follow', traffic: lead.callsign }).ok).toBe(true);
    expect(atcSaid(g, trail).at(-1)).toMatch(/follow the .* on apron\./);
    expect(pilotSaid(g, trail).at(-1)).toMatch(/^Follow the /);
    let minGap = Infinity;
    runUntil(g, () => {
      minGap = Math.min(minGap, gap(lead, trail));
      return lead.phase !== 'taxi';
    }, 600);
    expect(lead.waitReason).toBe('holdingPoint');
    g.step(0.1);
    expect(trail.sequence ?? null).toBeNull(); // the traffic is no longer taxiing: done
    g.issue({ callsign: lead.callsign, kind: 'clearTakeoff' });
    runUntil(g, () => {
      if (lead.phase !== 'climb') minGap = Math.min(minGap, gap(lead, trail));
      return trail.phase !== 'taxi';
    }, 600);
    expect(minGap).toBeGreaterThan(55);
    expect(trail.waitReason).toBe('holdingPoint');
  });

  it('converging at a junction: the aircraft that has the other on its right gives way (SERA.3210(d)(1)(ii))', () => {
    const g = quietGame('san-day', { readbackErrorChance: 0 });
    // East along B from BW (300 m to B5) and south down the B5 connector (110 m to B5).
    const east = place(g, g.spawnDeparture()!, ['BW', 'B5', 'B4', 'B3'], 50);
    east.hdg = 95;
    east.speed = 14;
    const south = place(g, g.spawnDeparture()!, ['HB5', 'B5', 'B4', 'B3']);
    south.hdg = 185;
    let minGap = Infinity;
    let southPassedFirst = false;
    let southWaited = false;
    runUntil(g, () => {
      minGap = Math.min(minGap, gap(east, south));
      if (south.seg >= 1 && east.seg < 1) southPassedFirst = true;
      if (south.speed === 0 && east.seg < 1 && south.seg < 1) southWaited = true;
      return east.seg >= 2 && south.seg >= 2;
    }, 300);
    expect(southPassedFirst).toBe(false);
    expect(southWaited).toBe(true);
    expect(minGap).toBeGreaterThan(40);
  });

  it('converging, mirrored: westbound on B has the southbound aircraft on its right and gives way', () => {
    const g = quietGame('san-day', { readbackErrorChance: 0 });
    const west = place(g, g.spawnDeparture()!, ['B4', 'B5', 'BW', 'B7'], 470);
    west.hdg = 275;
    west.speed = 10;
    const south = place(g, g.spawnDeparture()!, ['HB5', 'B5', 'BW', 'B7']);
    south.hdg = 185;
    let westWaited = false;
    let minGap = Infinity;
    runUntil(g, () => {
      minGap = Math.min(minGap, gap(west, south));
      if (west.speed === 0 && south.seg < 1) westWaited = true;
      return west.seg >= 2 && south.seg >= 2;
    }, 300);
    expect(westWaited).toBe(true);
    expect(south.seg).toBeGreaterThanOrEqual(2);
    expect(minGap).toBeGreaterThan(40);
  });
});

describe('expedite', () => {
  it('FAA "taxi without delay" / ICAO "expedite taxi": faster for the current leg, ends at the next stop', () => {
    for (const icao of [false, true]) {
      const g = quietGame('san-day', { readbackErrorChance: 0 });
      if (icao) icaoMode(g);
      const d = g.spawnDeparture()!;
      g.issue({ callsign: d.callsign, kind: 'taxi' });
      g.advance(15);
      expect(g.available(d)).toContain('expedite');
      expect(g.issue({ callsign: d.callsign, kind: 'expedite' }).ok).toBe(true);
      expect(atcSaid(g, d).at(-1)).toBe(icao ? `${d.spoken}, expedite taxi.` : `${d.spoken}, taxi without delay.`);
      expect(pilotSaid(g, d).at(-1)).toBe(icao ? `Expediting, ${d.spoken}.` : `Without delay, ${d.spoken}.`);
      expect(g.available(d)).not.toContain('expedite');
      let top = 0;
      runUntil(g, () => {
        top = Math.max(top, d.speed);
        return d.phase !== 'taxi';
      }, 400);
      expect(top).toBeGreaterThan(15);
      expect(d.expedite ?? null).toBeNull();
    }
  });

  it('crossing: "cross runway X without delay" (FAA) / "expedite crossing runway X, traffic ..." (ICAO)', () => {
    for (const icao of [false, true]) {
      const g = quietGame('lga-crossing', { readbackErrorChance: 0 });
      if (icao) icaoMode(g);
      const d = g.spawnDeparture()!;
      g.issue({ callsign: d.callsign, kind: 'taxi' });
      expect(runUntil(g, () => !!d.waitingCross, 600)).toBe(true);
      const rw = g.activeName.get(d.waitingCross!)!;
      g.spawnArrival({ dist: 7000, force: true });
      const p = parseCommand(icao ? `${d.callsign} cross runway ${rw}, expedite crossing runway ${rw}` : `${d.callsign} cross runway ${rw} without delay`, g);
      expect(p.ok && p.command).toMatchObject({ kind: 'cross', expedite: true });
      if (!p.ok) return;
      expect(g.issue(p.command).ok).toBe(true);
      expect(atcSaid(g, d).at(-1)).toBe(
        icao ? `${d.spoken}, cross runway ${rw}, expedite crossing runway ${rw}, traffic ${atcSaid(g, d).at(-1)!.match(/traffic (.*) final/)![1]} final.` : `${d.spoken}, cross runway ${rw} without delay.`,
      );
      if (icao) expect(atcSaid(g, d).at(-1)).toMatch(/traffic [A-Z][\w ]+ \d+ miles? final\.$/);
      expect(d.expedite?.mode).toBe('cross');
      expect(pilotSaid(g, d).at(-1)).toMatch(icao ? /expediting/ : /without delay/);
      expect(runUntil(g, () => d.crossCleared.size === 0, 120)).toBe(true);
      g.step(0.1);
      expect(d.expedite ?? null).toBeNull();
    }
  });
});

describe('typed phraseology', () => {
  const g = quietGame('san-day', { readbackErrorChance: 0 });
  const d = g.spawnDeparture()!;
  const o = g.spawnDeparture()!;
  const tel = d.spoken;
  const num = d.callsign.replace(/^[A-Z]+/, '');
  const spokenNum = num.split('').map((c) => ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'][+c]).join(' ');
  const name = tel.replace(/ \d+$/, '');

  it('hold short forms', () => {
    const cases: [string, object][] = [
      [`${d.callsign} hold short of B3`, { kind: 'holdShortOf', taxiway: 'B3' }],
      [`${d.callsign} hold short of taxiway B3`, { kind: 'holdShortOf', taxiway: 'B3' }],
      [`${d.callsign} hold short B3`, { kind: 'holdShortOf', taxiway: 'B3' }],
      [`${name} ${spokenNum}, hold short of bravo three`, { kind: 'holdShortOf', taxiway: 'B3' }],
      [`${d.callsign} hold short of b 3`, { kind: 'holdShortOf', taxiway: 'B3' }],
      [`${d.callsign} runway 27 taxi via B, hold short of B3`, { kind: 'taxi', taxiway: 'B3', runway: '27' }],
      [`${d.callsign} taxi to holding point runway 27 via B hold short of B1`, { kind: 'taxi', taxiway: 'B1' }],
      [`${d.callsign} continue taxiing, hold short of B1`, { kind: 'continueTaxi', taxiway: 'B1' }],
      [`${d.callsign} hold short of runway 27`, { kind: 'holdPosition' }],
      [`${d.callsign} hold short`, { kind: 'holdPosition' }],
      [`${d.callsign} hold short of zulu`, { kind: 'holdShortOf', taxiway: 'Z' }],
    ];
    for (const [text, want] of cases) {
      const r = parseCommand(text, g);
      expect(r.ok, text).toBe(true);
      if (r.ok) expect(r.command, text).toMatchObject({ callsign: d.callsign, ...want });
    }
  });

  it('traffic instructions name the traffic after the keyword, not the addressee', () => {
    const cases: [string, object][] = [
      [`${d.callsign} follow ${o.callsign}`, { kind: 'follow', traffic: o.callsign }],
      [`${d.callsign} give way to ${o.spoken}`, { kind: 'giveWay', traffic: o.callsign }],
      [`${d.callsign} continue taxiing behind ${o.callsign}`, { kind: 'behind', traffic: o.callsign }],
      [`${d.callsign} give way to the Boeing 737`, { kind: 'giveWay' }],
      [`${d.callsign} expedite taxi`, { kind: 'expedite' }],
      [`${d.callsign} taxi without delay`, { kind: 'expedite' }],
      [`${d.callsign} continue taxiing`, { kind: 'continueTaxi' }],
    ];
    for (const [text, want] of cases) {
      const r = parseCommand(text, g);
      expect(r.ok, text).toBe(true);
      if (r.ok) expect(r.command, text).toMatchObject({ callsign: d.callsign, ...want });
    }
    // With the aircraft selected, "follow X" is still for the selected aircraft.
    const r = parseCommand(`follow ${o.callsign}`, g, d.callsign);
    expect(r.ok && r.command).toMatchObject({ callsign: d.callsign, kind: 'follow', traffic: o.callsign });
    // Line-up phrases with "behind" are the Tower's conditional line-up, not a taxi instruction.
    const lu = parseCommand(`${d.callsign} behind the landing traffic line up and wait behind`, g);
    expect(lu.ok && lu.command.kind).toBe('lineUpBehind');
  });
});

describe('hold position replies', () => {
  it('ICAO pilots answer "holding" (1.4.8 e), FAA "holding position"', () => {
    for (const icao of [false, true]) {
      const g = quietGame('san-day', { readbackErrorChance: 0 });
      if (icao) icaoMode(g);
      const d = g.spawnDeparture()!;
      g.issue({ callsign: d.callsign, kind: 'taxi' });
      g.advance(5);
      g.issue({ callsign: d.callsign, kind: 'holdPosition' });
      expect(pilotSaid(g, d).at(-1)).toBe(`${icao ? 'Holding' : 'Holding position'}, ${d.spoken}.`);
    }
  });
});

describe('roles and positions', () => {
  it('Ground owns taxi sequencing and hold short; Tower owns expediting a runway crossing', () => {
    for (const k of ['holdShortOf', 'follow', 'giveWay', 'behind', 'expedite'] as const) expect(roleCan('ground', k)).toBe(true);
    for (const k of ['holdShortOf', 'follow', 'giveWay', 'behind'] as const) expect(roleCan('tower', k)).toBe(false);
    const g = quietGame('lga-crossing', { readbackErrorChance: 0 });
    const d = g.spawnDeparture()!;
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    g.advance(20);
    expect(positionFor(g, d)).toBe('ground');
    expect(g.issue({ callsign: d.callsign, kind: 'holdShortOf' }, 'tower').ok).toBe(false);
    expect(g.issue({ callsign: d.callsign, kind: 'expedite' }, 'tower').message).toMatch(/Ground's job/);
    expect(runUntil(g, () => !!d.waitingCross, 600)).toBe(true);
    g.issue({ callsign: d.callsign, kind: 'cross' }, 'tower');
    g.step(0.1);
    expect(g.issue({ callsign: d.callsign, kind: 'expedite' }, 'ground').message).toMatch(/Tower's job/);
    expect(g.issue({ callsign: d.callsign, kind: 'expedite' }, 'tower').ok).toBe(true);
  });
});

describe('sequence inside a taxi clearance (FAA 3-7-2 FOLLOW / BEHIND, ICAO 1.4.7 t, x)', () => {
  it('"runway 27, taxi via B, follow (traffic)" is one clearance: the route plus the sequence, read back together', () => {
    const g = quietGame('san-day');
    const lead = g.spawnDeparture()!;
    g.issue({ callsign: lead.callsign, kind: 'taxi' });
    runUntil(g, () => lead.phase === 'taxi', 5);
    const d = g.spawnDeparture()!;
    const r = parseCommand(`${d.callsign} runway 27 taxi via B follow ${lead.callsign}`, g);
    expect(r.ok && r.command).toMatchObject({ kind: 'taxi', sequence: 'follow', traffic: lead.callsign, runway: '27' });
    const res = g.issue((r as { command: Command }).command);
    expect(res.ok).toBe(true);
    expect(d.phase).toBe('taxi');
    expect(d.sequence).toMatchObject({ kind: 'follow', cs: lead.callsign });
    expect(atcSaid(g, d).at(-1)).toMatch(/taxi via .*, follow the /);
    expect(pilotSaid(g, d).at(-1)).toMatch(/follow the /i);
  });

  it('ICAO: "give way" wording; traffic not taxiing is queried and nothing is cleared', () => {
    const g = quietGame('lgw-summer');
    const parked = g.spawnDeparture()!;
    const d = g.spawnDeparture()!;
    const r = g.issue({ callsign: d.callsign, kind: 'taxi', sequence: 'behind', traffic: parked.callsign });
    expect(r.ok).toBe(false);
    expect(d.phase).toBe('holding');
    g.issue({ callsign: parked.callsign, kind: 'taxi' });
    runUntil(g, () => parked.phase === 'taxi', 5);
    const ok = g.issue({ callsign: d.callsign, kind: 'taxi', sequence: 'behind', traffic: parked.callsign });
    expect(ok.ok).toBe(true);
    expect(d.sequence?.kind).toBe('giveWay');
    expect(atcSaid(g, d).at(-1)).toMatch(/give way to the /);
  });
});
