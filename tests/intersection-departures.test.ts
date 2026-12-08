import { describe, expect, it } from 'vitest';
import type { Aircraft, Game } from '../src/sim/game';
import { parseCommand } from '../src/sim/phraseology';
import { departureWakeSeconds } from '../src/sim/wake';
import { quietGame, runUntil } from './helpers';

const atcSaid = (g: Game, ac: Aircraft) => g.log.filter((m) => m.who === 'atc' && m.callsign === ac.callsign).map((m) => m.text);
const pilotSaid = (g: Game, ac: Aircraft) => g.log.filter((m) => m.who === 'pilot' && m.callsign === ac.callsign).map((m) => m.text);

describe('intersection departures (FAA 3-9-10 ¶2, 3-9-7; ICAO / SERA 1.4.10 m, p, q; Doc 4444 5.8.3.2)', () => {
  it('FAA: "runway 27 at B2, taxi via ...", line up and roll from the intersection', () => {
    const g = quietGame('san-day');
    const d = g.spawnDeparture()!;
    const full = g.alongFrom(d.runway, g.airport.nodes.get(d.runway.thresholdNode)!.pos);
    expect(g.issue({ callsign: d.callsign, kind: 'taxi', intersection: 'B2' }).ok).toBe(true);
    expect(atcSaid(g, d).at(-1)).toMatch(/runway 27 at B2, taxi/);
    expect(runUntil(g, () => d.waitReason === 'holdingPoint', 900)).toBe(true);
    expect(g.log.at(-1)!.text).toMatch(/holding short runway 27 at B2, ready/);
    g.issue({ callsign: d.callsign, kind: 'lineUp' });
    expect(atcSaid(g, d).at(-1)).toMatch(/runway 27 at B2, line up and wait\./);
    runUntil(g, () => d.phase === 'lined', 120);
    expect(g.alongFrom(d.runway, d.pos)).toBeGreaterThan(full + 300);
    g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    expect(atcSaid(g, d).at(-1)).toMatch(/runway 27 at B2, .*cleared for takeoff\./);
    expect(runUntil(g, () => d.phase === 'climb', 120)).toBe(true);
    expect(g.over).toBeNull();
  });

  it('ICAO: holding point with intersection, TORA in metres, line up "intersection"', () => {
    const g = quietGame('lhr-westerly');
    let d = g.spawnDeparture({ heavy: false })!;
    for (let i = 0; i < 10 && !g.entryOptions(d).some((e) => e.ok); i++) d = g.spawnDeparture({ heavy: false })!;
    const opt = g.entryOptions(d).find((e) => e.ok)!;
    expect(opt).toBeTruthy();
    g.issue({ callsign: d.callsign, kind: 'taxi', intersection: opt.name });
    expect(atcSaid(g, d).at(-1)).toMatch(new RegExp(`holding point runway ${d.runway.name} intersection ${opt.name}.* TORA runway ${d.runway.name}, from intersection ${opt.name}, \\d+ metres\\.$`));
  });

  it('an intersection too short for the type: "unable, we need full length", no clearance stored', () => {
    const g = quietGame('san-day');
    const d = g.spawnDeparture()!;
    const short = g.entryOptions(d).find((e) => !e.ok)!;
    const r = g.issue({ callsign: d.callsign, kind: 'taxi', intersection: short.name });
    expect(r.ok).toBe(false);
    expect(pilotSaid(g, d).at(-1)).toMatch(/need full length/);
    expect(d.entry ?? null).toBeNull();
    expect(d.waitReason).toBe('stand');
  });

  it('typed forms', () => {
    const g = quietGame('san-day');
    const d = g.spawnDeparture()!;
    for (const [text, ix] of [
      [`${d.callsign} runway 27 at bravo two taxi via B`, 'B2'],
      [`${d.callsign} taxi to holding point runway 27 intersection B2`, 'B2'],
      [`${d.callsign} taxi to holding point B2`, 'B2'],
      [`${d.callsign} runway 27 full length taxi via B`, 'FULL'],
    ] as const) {
      const p = parseCommand(text, g);
      expect(p.ok && p.command).toMatchObject({ kind: 'taxi', intersection: ix });
    }
    const plain = parseCommand(`${d.callsign} runway 27 taxi via B`, g);
    expect(plain.ok && plain.command.intersection).toBeUndefined();
  });

  it('wake: one minute more behind a heavy or super from an intersection', () => {
    expect(departureWakeSeconds('FAA', 'H', 'M', true)).toBe(180);
    expect(departureWakeSeconds('FAA', 'J', 'M', true)).toBe(240);
    expect(departureWakeSeconds('ICAO', 'H', 'M', true)).toBe(180);
    expect(departureWakeSeconds('ICAO', 'H', 'M', false)).toBe(120);
    expect(departureWakeSeconds('FAA', 'M', 'M', true)).toBe(0);
  });
});

describe('FAA 3-9-4 ¶6: no line up and wait at an intersection at night', () => {
  const lineUpAt = (startHour: number) => {
    const g = quietGame('san-day', { startHour });
    const d = g.spawnDeparture({ heavy: false })!;
    g.issue({ callsign: d.callsign, kind: 'taxi', intersection: 'B2' });
    runUntil(g, () => d.waitReason === 'holdingPoint', 900);
    g.issue({ callsign: d.callsign, kind: 'lineUp' });
    return g.scoreEvents.filter((e) => e.rule === 'luawIntersectionNight').length;
  };
  it('penalised at night, fine in daylight', () => {
    expect(lineUpAt(23)).toBe(1);
    expect(lineUpAt(14)).toBe(0);
  });
});
