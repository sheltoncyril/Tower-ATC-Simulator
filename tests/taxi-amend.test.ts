import { describe, expect, it } from 'vitest';
import type { Aircraft, Game } from '../src/sim/game';
import { parseCommand } from '../src/sim/phraseology';
import { quietGame, runUntil } from './helpers';

const atcSaid = (g: Game, ac: Aircraft) => g.log.filter((m) => m.who === 'atc' && m.callsign === ac.callsign).map((m) => m.text);
const pilotSaid = (g: Game, ac: Aircraft) => g.log.filter((m) => m.who === 'pilot' && m.callsign === ac.callsign).map((m) => m.text);
const nodeIndex = (ac: Aircraft, id: string) => ac.route.indexOf(id);

describe('taxi route choice: "taxi via" (FAA 7110.65 3-7-2 ¶1, ICAO Doc 4444 12.3.4.7)', () => {
  it('the typed route is understood', () => {
    const g = quietGame('lhr-westerly');
    const d = g.spawnDeparture()!;
    const p = parseCommand(`${d.callsign} taxi to holding point runway 27L via alpha, lima, kilo and sierra, hold short of K`, g);
    expect(p.ok && p.command.via).toEqual(['A', 'L', 'K', 'S']);
    const q = parseCommand(`${d.callsign} runway 27L at L, taxi via A L`, g);
    expect(q.ok && q.command).toMatchObject({ kind: 'taxi', intersection: 'L', via: ['A', 'L'] });
  });

  it('offers the real alternatives and follows the one named', () => {
    const g = quietGame('lhr-westerly');
    const d = g.spawnDeparture()!;
    const opts = g.routeOptions(d);
    expect(opts.length).toBeGreaterThan(1);
    expect(opts[0].length).toBeLessThanOrEqual(opts[1].length);
    const alt = opts[1];
    expect(g.issue({ callsign: d.callsign, kind: 'taxi', via: alt.via }).ok).toBe(true);
    expect(atcSaid(g, d).at(-1)).toContain(`via ${alt.label.split(' ').join(', ')}`);
    for (const t of alt.via) expect(d.route.some((n, i) => i > 0 && (g.airport.out.get(d.route[i - 1]) ?? []).some((e) => e.to === n && e.name === t))).toBe(true);
  });

  it('a route that does not exist gets "unable"', () => {
    const g = quietGame('san-day');
    const d = g.spawnDeparture()!;
    const r = g.issue({ callsign: d.callsign, kind: 'taxi', via: ['Z'] });
    expect(r.ok).toBe(false);
    expect(pilotSaid(g, d).at(-1)).toMatch(/unable via Z/);
  });
});

describe('changing a taxi clearance while taxiing', () => {
  it('FAA: full length changed to an intersection ahead: new complete clearance, read back, holds at B2', () => {
    const g = quietGame('san-day');
    const d = g.spawnDeparture()!;
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    runUntil(g, () => d.phase === 'taxi' && d.speed > 5, 60);
    expect(g.available(d)).toContain('taxi');
    expect(g.taxiEntryOptions(d).map((e) => e.name)).toContain('B2');
    const r = g.issue({ callsign: d.callsign, kind: 'taxi', intersection: 'B2' });
    expect(r.ok).toBe(true);
    expect(atcSaid(g, d).at(-1)).toMatch(/runway 27 at B2, taxi via .*B/);
    expect(pilotSaid(g, d).at(-1)).toMatch(/^Runway 27 at B2, taxi via/);
    expect(d.entry?.name).toBe('B2');
    expect(runUntil(g, () => d.waitReason === 'holdingPoint', 600)).toBe(true);
    expect(g.log.at(-1)!.text).toMatch(/holding short runway 27 at B2, ready/);
    expect(g.over).toBeNull();
  });

  it('FAA: an intersection departure changed back to full length', () => {
    const g = quietGame('san-day');
    const d = g.spawnDeparture()!;
    g.issue({ callsign: d.callsign, kind: 'taxi', intersection: 'B2' });
    runUntil(g, () => d.phase === 'taxi' && d.speed > 5, 60);
    expect(g.issue({ callsign: d.callsign, kind: 'taxi', intersection: 'FULL' }).ok).toBe(true);
    expect(d.entry).toBeNull();
    expect(atcSaid(g, d).at(-1)).toMatch(/runway 27, taxi via/);
    expect(runUntil(g, () => d.waitReason === 'holdingPoint', 600)).toBe(true);
    expect(d.route.at(-1)).toBe(d.runway.holdingPoint);
  });

  it('too late: once past the intersection (or too close to turn) the pilot says unable and keeps the old clearance', () => {
    const g = quietGame('san-day');
    const d = g.spawnDeparture()!;
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    const b2 = g.entryOptions(d).find((e) => e.name === 'B2')!;
    // Taxi on until the hold for B2 is behind the aircraft.
    runUntil(g, () => d.phase === 'taxi' && nodeIndex(d, b2.hold) >= 0 ? d.seg > nodeIndex(d, b2.hold) : d.route.slice(0, d.seg + 1).some((n) => g.airport.nodes.get(n) && Math.hypot(g.airport.nodes.get(n)!.pos.x - g.airport.nodes.get(b2.hold)!.pos.x, g.airport.nodes.get(n)!.pos.y - g.airport.nodes.get(b2.hold)!.pos.y) < 120), 600);
    const before = [...d.route];
    const r = g.issue({ callsign: d.callsign, kind: 'taxi', intersection: 'B2' });
    expect(r.ok).toBe(false);
    expect(pilotSaid(g, d).at(-1)).toMatch(/unable, (we are already past B2|we cannot make B2)/);
    expect(d.route).toEqual(before);
    expect(d.entry ?? null).toBeNull();
  });

  it('not while crossing or on a runway', () => {
    const g = quietGame('lga-crossing');
    const d = g.spawnDeparture()!;
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    expect(runUntil(g, () => !!d.waitingCross, 900)).toBe(true);
    g.issue({ callsign: d.callsign, kind: 'cross' });
    expect(g.available(d)).not.toContain('taxi');
  });

  it('ICAO: a plain "taxi" still resumes; one naming another route replaces the clearance', () => {
    const g = quietGame('lhr-westerly');
    const d = g.spawnDeparture()!;
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    runUntil(g, () => d.phase === 'taxi' && d.speed > 5, 60);
    const opts = g.routeOptions(d);
    if (opts.length > 1) {
      expect(g.issue({ callsign: d.callsign, kind: 'taxi', via: opts[1].via }).ok).toBe(true);
      expect(atcSaid(g, d).at(-1)).toMatch(/taxi to holding point runway 27L via /);
    }
    g.issue({ callsign: d.callsign, kind: 'holdPosition' });
    const route = [...d.route];
    expect(g.issue({ callsign: d.callsign, kind: 'taxi' }).ok).toBe(true);
    expect(d.route).toEqual(route);
    expect(d.heldByAtc).toBe(false);
  });
});
