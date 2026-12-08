import { describe, expect, it } from 'vitest';
import { PENALTY, REWARD } from '../src/sim/game';
import { parseCommand } from '../src/sim/phraseology';
import { quietGame, runUntil } from './helpers';

describe('readback errors (hearback)', () => {
  it('a pilot who drops the hold short crosses the runway if nobody corrects it', () => {
    const g = quietGame('lax-south', { readbackErrorChance: 1 });
    const arr = g.spawnArrival({ dist: 3000, force: true })!;
    g.issue({ callsign: arr.callsign, kind: 'clearLand' });
    g.issue({ callsign: arr.callsign, kind: 'correctReadback' }); // fix the landing readback
    expect(runUntil(g, () => g.available(arr).includes('taxi'), 300)).toBe(true);
    g.issue({ callsign: arr.callsign, kind: 'taxi' });
    expect(arr.readbackError?.kind).toBe('holdShort');
    const last = g.log.filter((m) => m.who === 'pilot' && m.callsign === arr.callsign).at(-1)!;
    expect(last.text).not.toMatch(/hold short/);
    runUntil(g, () => g.scoreEvents.some((e) => e.points === PENALTY.missedReadback), 600);
    expect(g.scoreEvents.some((e) => e.points === PENALTY.missedReadback)).toBe(true);
    expect(arr.waitingCross).toBeNull();
  });

  it('"negative" fixes it: the pilot reads back the hold short and stops', () => {
    const g = quietGame('lax-south', { readbackErrorChance: 1 });
    const arr = g.spawnArrival({ dist: 3000, force: true })!;
    g.issue({ callsign: arr.callsign, kind: 'clearLand' });
    g.issue({ callsign: arr.callsign, kind: 'correctReadback' });
    expect(runUntil(g, () => g.available(arr).includes('taxi'), 300)).toBe(true);
    g.issue({ callsign: arr.callsign, kind: 'taxi' });
    const before = g.score;
    const p = parseCommand(`${arr.callsign} negative, hold short of runway 25R`, g);
    expect(p.ok && p.command.kind).toBe('correctReadback');
    if (p.ok) g.issue(p.command);
    expect(g.score - before).toBe(REWARD.hearback);
    expect(arr.readbackError).toBeNull();
    expect(runUntil(g, () => arr.waitingCross !== null, 600)).toBe(true);
  });

  it('a wrong landing runway readback costs points if not corrected within 20 s', () => {
    const g = quietGame('lax-south', { readbackErrorChance: 1 });
    const arr = g.spawnArrival({ dist: 9000, force: true })!;
    g.issue({ callsign: arr.callsign, kind: 'clearLand' });
    expect(arr.readbackError?.kind).toBe('runway');
    expect(g.log.at(-1)!.text).toMatch(/runway 25R/);
    g.advance(21);
    expect(g.scoreEvents.some((e) => e.points === PENALTY.missedReadback)).toBe(true);
  });

  it('saying "negative" to a correct readback is harmless', () => {
    const g = quietGame('san-day', { readbackErrorChance: 0 });
    const arr = g.spawnArrival({ dist: 9000, force: true })!;
    g.issue({ callsign: arr.callsign, kind: 'clearLand' });
    expect(g.available(arr)).toContain('correctReadback');
    expect(g.issue({ callsign: arr.callsign, kind: 'correctReadback' }).ok).toBe(true);
    expect(g.score).toBe(0);
    g.advance(25);
    expect(g.available(arr)).not.toContain('correctReadback');
  });
});
