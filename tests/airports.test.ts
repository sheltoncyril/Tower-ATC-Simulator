import { describe, expect, it } from 'vitest';
import { findTaxiRoute, routeCrossings } from '../src/sim/airport';
import { Game } from '../src/sim/game';
import { LEVELS } from '../src/sim/levels';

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
    for (const id of ['san-day', 'lga-crossing', 'lax-south']) {
      const g = new Game(LEVELS.find((l) => l.id === id)!);
      for (const r of g.airport.runways) {
        for (const e of r.ends) {
          const num = parseInt(e.name, 10) * 10;
          const diff = Math.abs(((e.heading - num + 540) % 360) - 180);
          expect(diff, `${e.name} heading ${e.heading}`).toBeLessThan(15);
        }
      }
    }
  });
});
