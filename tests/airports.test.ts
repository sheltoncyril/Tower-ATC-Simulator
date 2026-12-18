import { describe, expect, it } from 'vitest';
import { findTaxiRoute, routeCrossings } from '../src/sim/airport';
import { Game } from '../src/sim/game';
import { LEVELS } from '../src/sim/levels';
import { AIRPORTS } from '../src/sim/airports';

describe('airport layouts', () => {
  for (const level of LEVELS) {
    it(`${level.id}: every gate can reach the departure holding point and arrivals can reach every gate`, () => {
      const g = new Game(level);
      const ap = g.airport;
      for (const s of ap.stands) {
        expect(findTaxiRoute(ap, s, g.depEnd.holdingPoint), `${s} -> ${g.depEnd.holdingPoint}`).not.toBeNull();
      }
      const exits = (g as any).validExits.get(`${g.arrRunway.id}|${g.arrEnd.name}`);
      expect(exits.length).toBeGreaterThan(0);
      for (const e of exits) {
        for (const s of ap.stands) expect(findTaxiRoute(ap, e.hold, s, e.runwayNode), `${e.hold} -> ${s}`).not.toBeNull();
      }
    });
  }

  it('every runway exit meets the runway beside its hold line (no exit taxiway runs along the runway)', () => {
    // Found by the bot (src/bot): Munich and Singapore exits were mirrored along the runway, so an exit's
    // runway end lay up to 2.6 km from its hold line and arrivals drove back up the runway to reach it.
    for (const [icao, make] of Object.entries(AIRPORTS)) {
      const ap = make();
      for (const e of ap.edges) {
        const a = ap.nodes.get(e.from)!;
        const b = ap.nodes.get(e.to)!;
        if (e.runway || !((a.runways.length && b.holdShort) || (b.runways.length && a.holdShort))) continue;
        expect(e.length, `${icao} ${e.name}: ${e.from} -> ${e.to}`).toBeLessThan(150);
      }
    }
  });

  it('no taxiway runs over a stand: an aircraft at the gate (or pushing back) never sits on another route', () => {
    for (const [icao, make] of Object.entries(AIRPORTS)) {
      const ap = make();
      for (const s of ap.stands) {
        const p = ap.nodes.get(s)!.pos;
        for (const e of ap.edges) {
          if (e.from === s || e.to === s) continue;
          const a = ap.nodes.get(e.from)!.pos;
          const b = ap.nodes.get(e.to)!.pos;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
          const d = Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
          expect(d, `${icao} ${s} lies on ${e.name} ${e.from}-${e.to}`).toBeGreaterThan(80);
        }
      }
    }
  });

  it('KLGA departures to runway 13 must cross runway 22', () => {
    const g = new Game(LEVELS.find((l) => l.id === 'lga-crossing')!);
    const route = findTaxiRoute(g.airport, g.airport.stands[0], 'H13')!;
    expect(routeCrossings(g.airport, route)).toEqual(['04/22']);
  });

  it('KLAX arrivals must cross runway 25R to reach the gates', () => {
    const g = new Game(LEVELS.find((l) => l.id === 'lax-south')!);
    const route = findTaxiRoute(g.airport, 'HE_Z', g.airport.stands[3], 'E2L')!;
    expect(routeCrossings(g.airport, route)).toEqual(['07L/25R']);
  });

  it('runway headings match designators', () => {
    for (const build of Object.values(AIRPORTS)) {
      const ap = build();
      for (const r of ap.runways) {
        for (const e of r.ends) {
          const num = parseInt(e.name, 10) * 10;
          const diff = Math.abs(((e.heading - num + 540) % 360) - 180);
          expect(diff, `${e.name} heading ${e.heading}`).toBeLessThan(15);
        }
      }
    }
  });
});
