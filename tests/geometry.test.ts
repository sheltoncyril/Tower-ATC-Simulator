import { describe, expect, it } from 'vitest';
import { AirportBuilder, findTaxiRoute, inRunwayStrip, routeTaxiways, runwayCoords } from '../src/sim/airport';
import { dirFromHeading, hdgDiff, headingOf, rotateHdg } from '../src/sim/geom';
import { Rng } from '../src/sim/rng';

describe('geometry', () => {
  it('headings and directions round-trip', () => {
    for (const h of [0, 45, 90, 134, 224, 263, 359]) expect(headingOf(dirFromHeading(h))).toBeCloseTo(h, 6);
    expect(hdgDiff(350, 10)).toBe(20);
    expect(hdgDiff(10, 350)).toBe(-20);
    const r = rotateHdg({ x: 0, y: 1 }, 90);
    expect(r.x).toBeCloseTo(1);
    expect(r.y).toBeCloseTo(0);
  });

  it('rng is deterministic', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    for (let i = 0; i < 10; i++) expect(a.next()).toBe(b.next());
  });
});

describe('airport builder and routing', () => {
  const build = () => {
    const b = new AirportBuilder({ icao: 'TEST', name: 'Test', city: 'Nowhere', elevationFt: 0 });
    b.runway('09/27', [-1000, 0], [1000, 0], ['09', '27'], { holding: ['H09', 'H27'], nodes: [{ id: 'RX', at: 1000 }] });
    b.runwayNodes();
    b.hold('H09', -1000, -80, '09/27').hold('H27', 1000, -80, '09/27').hold('HXS', 0, -80, '09/27').hold('HXN', 0, 80, '09/27');
    b.node('W', -1000, -200).node('M', 0, -200).node('E', 1000, -200).node('N', 0, 200);
    b.stand('S1', 0, -300, 'Gate 1');
    b.taxi('A', ['W', 'M', 'E']).taxi('A1', ['09/27:09', 'H09', 'W']).taxi('A2', ['09/27:27', 'H27', 'E']);
    b.taxi('X', ['M', 'HXS', 'RX', 'HXN', 'N']).taxi('_s', ['M', 'S1']);
    b.taxi('OW', ['E', 'N'], true);
    return b.build({ center: [0, 0], radius: 1500 });
  };

  it('builds runway centreline edges and ends', () => {
    const ap = build();
    const r = ap.runways[0];
    expect(r.nodes).toEqual(['09/27:09', 'RX', '09/27:27']);
    expect(r.ends[0].heading).toBeCloseTo(90);
    expect(r.ends[1].heading).toBeCloseTo(270);
    expect(runwayCoords(r, { x: 0, y: 30 }).along).toBeCloseTo(1000);
    expect(inRunwayStrip(r, { x: 0, y: 30 })).toBe(true);
    expect(inRunwayStrip(r, { x: 0, y: -80 })).toBe(false);
  });

  it('routes never run along a runway and respect one-way taxiways', () => {
    const ap = build();
    const route = findTaxiRoute(ap, 'S1', 'H27')!;
    expect(route).toEqual(['S1', 'M', 'E', 'H27']);
    expect(routeTaxiways(ap, route)).toEqual(['A', 'A2']);
    // Crossing is shorter than going around via the one-way OW.
    expect(findTaxiRoute(ap, 'S1', 'N')).toEqual(['S1', 'M', 'HXS', 'RX', 'HXN', 'N']);
    // Never a U-turn back onto the runway just used.
    expect(findTaxiRoute(ap, 'HXN', 'S1', 'RX')).toBeNull();
    // Going back from N requires crossing (OW is one-way).
    expect(findTaxiRoute(ap, 'N', 'S1')).toEqual(['N', 'HXN', 'RX', 'HXS', 'M', 'S1']);
  });
});
