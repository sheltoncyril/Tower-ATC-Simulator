import { describe, expect, it } from 'vitest';
import { parseCommand } from '../src/sim/phraseology';
import { quietGame, runUntil } from './helpers';

describe('review regressions', () => {
  it('a returning engine-failure departure does not keep its old gate', () => {
    const g = quietGame();
    const d = g.spawnDeparture({ emergency: 'departureEngine' })!;
    const gate = d.stand;
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    runUntil(g, () => d.waitReason === 'holdingPoint', 600);
    g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    runUntil(g, () => d.kind === 'arrival', 600);
    expect(d.stand).toBeNull();
    expect(gate).not.toBeNull();
  });

  it('time waiting at the gate counts as delay', () => {
    const g = quietGame();
    const d = g.spawnDeparture()!;
    g.advance(300);
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    runUntil(g, () => d.waitReason === 'holdingPoint', 600);
    g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    runUntil(g, () => g.completed === 1, 400);
    expect(g.score).toBeLessThan(100);
    expect(g.stats.totalDelay).toBeGreaterThan(290);
  });

  it('runway numbers are never mistaken for a flight number', () => {
    const g = quietGame('lax-south');
    const a = g.spawnArrival({ dist: 9000, force: true })!;
    const r = parseCommand('runway two five left cleared to land', g, a.callsign);
    expect(r.ok && r.command.callsign).toBe(a.callsign);
  });

  it('a taxi clearance that mentions a crossing is a taxi command; "hold short" holds', () => {
    const g = quietGame();
    const a = g.spawnArrival({ dist: 9000, force: true })!;
    const r = parseCommand(`${a.callsign} taxi to runway 25R via B, cross runway 25R`, g);
    expect(r.ok && r.command.kind).toBe('taxi');
    const h = parseCommand(`${a.callsign} hold short`, g);
    expect(h.ok && h.command.kind).toBe('holdPosition');
  });

  it('a wrong-runway readback keeps the callsign intact', () => {
    const g = quietGame();
    const a = g.spawnArrival({ dist: 9000, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand', runway: '09' });
    const atc = g.log.filter((m) => m.who === 'atc').pop()!;
    expect(atc.text.startsWith(a.spoken)).toBe(true);
    expect(atc.text).toContain('runway 09');
  });

  it('emergencies are counted once even after a go-around', () => {
    const g = quietGame();
    const a = g.spawnArrival({ dist: 6000, force: true, emergency: 'engine' })!;
    g.issue({ callsign: a.callsign, kind: 'goAround' });
    runUntil(g, () => a.phase === 'final' && a.goArounds === 1, 900);
    expect(g.stats.emergencies).toBe(1);
  });
});
