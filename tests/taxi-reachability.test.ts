import { describe, expect, it } from 'vitest';
import { findRunwayEnd, findTaxiRoute } from '../src/sim/airport';
import type { Aircraft, Game } from '../src/sim/game';
import { LEVELS } from '../src/sim/levels';
import { AIRPORTS } from '../src/sim/airports';
import { quietGame, runUntil } from './helpers';

/**
 * No aircraft may be left with no way to taxi. Emergencies can land on any runway end (emergency-runway.ts),
 * so an arrival can vacate anywhere an exit leads off a runway; it must then be given a gate it can reach.
 */

/** An arrival placed as if it had just vacated runway `end` by the exit from `runwayNode` to `hold`. */
function vacatedAt(g: Game, end: string, runwayNode: string, hold: string): Aircraft {
  const ac = g.spawnArrival({ dist: 9000, force: true })!;
  const { runway, end: e } = findRunwayEnd(g.airport, end);
  ac.runway = e;
  ac.runwayId = runway.id;
  ac.phase = 'holding';
  ac.waitReason = 'vacated';
  ac.route = [runwayNode, hold];
  ac.seg = 1;
  ac.pos = { ...g.airport.nodes.get(hold)!.pos };
  ac.alt = 0;
  ac.speed = 0;
  return ac;
}

describe('every aircraft has a taxi route', () => {
  it('a PAN PAN medical landing on the departure runway (Heathrow 27L) is given a Terminal 4 stand and taxis in', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const g = quietGame('lhr-westerly', { seed });
      const ac = g.spawnArrival({ emergency: 'medical', dist: 8000, force: true })!;
      expect(g.issue({ callsign: ac.callsign, kind: 'clearLand', runway: '27L' }).ok).toBe(true);
      expect(runUntil(g, () => ac.phase === 'holding' && ac.waitReason === 'vacated', 400)).toBe(true);
      const r = g.issue({ callsign: ac.callsign, kind: 'taxi' });
      expect(r.ok, r.message).toBe(true);
      expect(['G401', 'G403', 'G405']).toContain(ac.stand);
      expect(runUntil(g, () => ac.phase === 'parked', 600)).toBe(true);
      expect(g.over).toBeFalsy();
    }
  });

  it('the taxi route options offered after vacating lead to a gate it can reach', () => {
    const g = quietGame('lhr-westerly');
    const ac = vacatedAt(g, '27L', 'X_T4IN', 'HS_T4IN');
    expect(g.routeOptions(ac).length).toBeGreaterThan(0);
  });

  it('with every reachable gate taken, it is given one a departure is about to leave, never one it cannot reach', () => {
    const g = quietGame('lhr-westerly');
    const deps: Aircraft[] = [];
    for (let i = 0; i < 40 && deps.filter((d) => ['G401', 'G403', 'G405'].includes(d.stand!)).length < 3; i++) {
      const d = g.spawnDeparture();
      if (d) deps.push(d);
    }
    const ac = vacatedAt(g, '27L', 'X_T4IN', 'HS_T4IN');
    const r = g.issue({ callsign: ac.callsign, kind: 'taxi' });
    expect(r.ok, r.message).toBe(true);
    expect(['G401', 'G403', 'G405']).toContain(ac.stand);
  });

  for (const [icao, make] of Object.entries(AIRPORTS)) {
    it(`${icao}: every drawn runway is joined to the gates by taxiways`, () => {
      const ap = make();
      for (const r of ap.runways) {
        // Departures: some gate reaches the holding point of one of its ends.
        const depart = r.ends.some((e) => ap.stands.some((s) => findTaxiRoute(ap, s, e.holdingPoint)));
        // Landings: some exit off one of its ends leads to a gate.
        const land = r.ends.some((_, idx) => {
          const order = idx === 0 ? [...r.nodes] : [...r.nodes].reverse();
          return order.slice(1).some((id) =>
            (ap.out.get(id) ?? []).some((e) => !e.runway && ap.nodes.get(e.to)!.holdShort === r.id && ap.stands.some((s) => findTaxiRoute(ap, e.to, s, id))),
          );
        });
        expect(depart || land, `${icao} runway ${r.id} has no taxi route to or from any gate`).toBe(true);
      }
    });
  }

  it('Frankfurt 07R/25L and Dublin 16/34 take landings and departures both ways', () => {
    for (const [icao, id] of [['EDDF', '07R/25L'], ['EIDW', '16/34']]) {
      const ap = AIRPORTS[icao]();
      const r = ap.runways.find((x) => x.id === id)!;
      r.ends.forEach((e, idx) => {
        expect(ap.stands.every((s) => findTaxiRoute(ap, s, e.holdingPoint)), `${icao} ${e.name} departures`).toBe(true);
        const order = idx === 0 ? [...r.nodes] : [...r.nodes].reverse();
        const exits = order.slice(1).flatMap((n) => (ap.out.get(n) ?? []).filter((x) => !x.runway && ap.nodes.get(x.to)!.holdShort === id).map((x) => ({ n, hold: x.to })));
        expect(exits.some((x) => ap.stands.every((s) => findTaxiRoute(ap, x.hold, s, x.n))), `${icao} ${e.name} landings`).toBe(true);
      });
    }
  });

  for (const level of LEVELS) {
    it(`${level.id}: from every exit of every runway an emergency could land on, taxi to the gate works`, () => {
      const g0 = quietGame(level.id);
      const ends = g0.airport.runways.flatMap((r) => r.ends.map((e) => ({ r, e })));
      let checked = 0;
      for (const { r, e } of ends) {
        const exits = (g0 as unknown as { validExits: Map<string, { runwayNode: string; hold: string }[]> }).validExits.get(`${r.id}|${e.name}`) ?? [];
        for (const x of exits) {
          const g = quietGame(level.id);
          const ac = vacatedAt(g, e.name, x.runwayNode, x.hold);
          const res = g.issue({ callsign: ac.callsign, kind: 'taxi' });
          expect(res.ok, `${e.name} exit ${x.hold}: ${res.message}`).toBe(true);
          expect(findTaxiRoute(g.airport, x.hold, ac.stand!, x.runwayNode), `${e.name} ${x.hold} -> ${ac.stand}`).not.toBeNull();
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(0);
    });

    it(`${level.id}: every gate reaches the holding point of every departure runway the level uses`, () => {
      const g = quietGame(level.id);
      const ap = g.airport;
      const names = [level.departureRunway, level.runwayChange?.departureRunway].filter((n): n is string => !!n);
      for (const name of names) {
        const end = findRunwayEnd(ap, name).end;
        for (const s of ap.stands) {
          expect(findTaxiRoute(ap, s, end.holdingPoint), `${s} -> ${name} (${end.holdingPoint})`).not.toBeNull();
        }
      }
    });
  }
});
