import { describe, expect, it } from 'vitest';
import { Game, PENALTY, REWARD } from '../src/sim/game';
import { levelById } from '../src/sim/levels';
import { parseCommand } from '../src/sim/phraseology';
import { quietGame, quietLevel, runUntil } from './helpers';

describe('blocked transmissions', () => {
  it('a blocked instruction is not copied and the pilot asks to say again', () => {
    const g = quietGame('san-day', { blockedChance: 1 });
    const a = g.spawnArrival({ dist: 9000, force: true })!;
    g.spawnDeparture();
    const r = g.issue({ callsign: a.callsign, kind: 'clearLand' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Blocked/);
    expect(a.landingCleared).toBe(false);
    expect(g.stats.blocked).toBe(1);
    expect(g.log.at(-1)!.text).toMatch(/blocked, say again/i);
  });

  it('never blocks a go-around, a stop, or an emergency aircraft', () => {
    const g = quietGame('san-day', { blockedChance: 1 });
    const a = g.spawnArrival({ dist: 6000, force: true })!;
    g.spawnDeparture();
    expect(g.issue({ callsign: a.callsign, kind: 'goAround' }).ok).toBe(true);
    const e = g.spawnArrival({ dist: 9000, force: true, emergency: 'medical' })!;
    expect(g.issue({ callsign: e.callsign, kind: 'clearLand' }).ok).toBe(true);
  });

  it('is off on easy shifts and rare elsewhere', () => {
    const easy = new Game(levelById('san-day'));
    const hard = new Game(levelById('lax-south'));
    const chance = (g: Game) => (g as unknown as { chanceOf(k: string): number }).chanceOf('blockedChance');
    expect(chance(easy)).toBe(0);
    expect(chance(hard)).toBeGreaterThan(0);
    expect(chance(hard)).toBeLessThan(0.02);
  });
});

describe('similar callsigns', () => {
  function pairGame(seed = 1): { g: Game; a: ReturnType<Game['spawnArrival']> & {}; b: ReturnType<Game['spawnArrival']> & {} } {
    const g = new Game(quietLevel('san-day', { similarCallsignChance: 1 }), seed);
    (g as unknown as { similarAt: number }).similarAt = 2;
    const a = g.spawnArrival({ dist: 6000, force: true })!;
    const b = g.spawnArrival({ dist: 14000, force: true })!;
    return { g, a, b };
  }

  it('a second aircraft joins with the digits swapped', () => {
    const { g, a, b } = pairGame();
    expect(g.similarPair).toEqual([a.callsign, b.callsign]);
    expect(b.callsign.replace(/\d+$/, '')).toBe(a.callsign.replace(/\d+$/, ''));
    expect([...b.callsign].sort().join('')).toBe([...a.callsign].sort().join(''));
    expect(b.callsign).not.toBe(a.callsign);
  });

  it('the wrong pilot may answer; "negative" catches it and earns a hearback', () => {
    let caught = false;
    for (let i = 0; i < 30 && !caught; i++) {
      const { g, a, b } = pairGame(i + 1);
      // Try both, as the confusion is random (and happens at most once).
      g.issue({ callsign: a.callsign, kind: 'clearLand' });
      const twin = b.readbackError?.kind === 'wrongAircraft' ? b : null;
      if (!twin) continue;
      expect(a.landingCleared).toBe(false);
      expect(g.log.at(-1)!.callsign).toBe(b.callsign);
      const before = g.score;
      const p = parseCommand(`${b.callsign} negative`, g);
      expect(p.ok && p.command.kind).toBe('correctReadback');
      if (p.ok) g.issue(p.command);
      expect(g.score - before).toBe(REWARD.hearback);
      expect(g.log.some((m) => /similar callsign/i.test(m.text))).toBe(true);
      expect(g.issue({ callsign: a.callsign, kind: 'clearLand' }).ok).toBe(true);
      expect(a.landingCleared).toBe(true);
      caught = true;
    }
    expect(caught).toBe(true);
  });

  it('an uncaught mix-up costs points when the real addressee asks', () => {
    for (let i = 0; i < 30; i++) {
      const { g, a, b } = pairGame(i + 1);
      g.issue({ callsign: a.callsign, kind: 'clearLand' });
      if (b.readbackError?.kind !== 'wrongAircraft') continue;
      runUntil(g, () => g.scoreEvents.some((e) => e.points === PENALTY.missedReadback), 30);
      expect(g.scoreEvents.some((e) => e.points === PENALTY.missedReadback)).toBe(true);
      expect(g.log.some((m) => m.callsign === a.callsign && /was that last call for us/.test(m.text))).toBe(true);
      return;
    }
    throw new Error('no mix-up in 30 tries');
  });
});
