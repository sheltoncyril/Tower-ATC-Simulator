import { describe, expect, it } from 'vitest';
import { type CommandKind, COMMAND_LABELS, Game } from '../src/sim/game';
import { LEVELS } from '../src/sim/levels';
import { parseCommand } from '../src/sim/phraseology';
import { Rng } from '../src/sim/rng';

/**
 * Robustness: a "monkey" controller issues random (often nonsensical) instructions on every
 * shift. Incidents are expected and fine; what must never happen is an exception, a NaN
 * position, duplicate aircraft or a score that is not a number.
 */
const KINDS = Object.keys(COMMAND_LABELS) as CommandKind[];

function checkInvariants(g: Game): void {
  const ids = new Set<string>();
  for (const ac of g.aircraft) {
    expect(Number.isFinite(ac.pos.x) && Number.isFinite(ac.pos.y), `${ac.callsign} position`).toBe(true);
    expect(Number.isFinite(ac.alt), `${ac.callsign} altitude`).toBe(true);
    expect(Number.isFinite(ac.speed), `${ac.callsign} speed`).toBe(true);
    expect(ids.has(ac.callsign), `duplicate ${ac.callsign}`).toBe(false);
    ids.add(ac.callsign);
  }
  expect(Number.isFinite(g.score)).toBe(true);
}

describe('monkey controller', () => {
  for (const level of LEVELS) {
    it(`survives random commands at ${level.id}`, () => {
      for (const seed of [1, 2, 3]) {
        const rng = new Rng(seed * 7919 + level.seed);
        const g = new Game({ ...level, seed: level.seed + seed });
        const runways = [level.arrivalRunway, level.departureRunway, '01', '36C'];
        for (let i = 0; i < 6000 && !g.over && !g.won; i++) {
          g.step(0.1);
          if (i % 25 === 0 && g.aircraft.length) {
            const ac = g.aircraft[Math.floor(rng.next() * g.aircraft.length)];
            const kind = KINDS[Math.floor(rng.next() * KINDS.length)];
            const runway = rng.next() < 0.3 ? runways[Math.floor(rng.next() * runways.length)] : undefined;
            const res = g.issue({ callsign: ac.callsign, kind, runway });
            expect(typeof res.message).toBe('string');
          }
          if (i % 100 === 0) checkInvariants(g);
        }
        checkInvariants(g);
        // Stepping and issuing after the shift ends is harmless.
        g.step(1);
        if ((g.over || g.won) && g.aircraft[0]) {
          expect(g.issue({ callsign: g.aircraft[0].callsign, kind: 'taxi' }).ok).toBe(false);
        }
      }
    });
  }
});

describe('parser fuzz', () => {
  const vocab = ['runway', 'two', 'seven', 'left', 'right', 'cleared', 'to', 'land', 'taxi', 'via', 'cross', 'hold', 'short',
    'position', 'line', 'up', 'and', 'wait', 'go', 'around', 'takeoff', 'cancel', 'niner', 'heavy', 'speedbird', 'ryanair',
    '123', '27R', '', '!!', 'continue', 'zero', 'one'];
  it('never throws on random word salad', () => {
    const g = new Game({ ...LEVELS[1], seed: 5 });
    g.advance(120);
    const rng = new Rng(42);
    for (let i = 0; i < 3000; i++) {
      const n = Math.floor(rng.next() * 10);
      const words = Array.from({ length: n }, () => vocab[Math.floor(rng.next() * vocab.length)]);
      const res = parseCommand(words.join(' '), g, rng.next() < 0.5 ? g.aircraft[0]?.callsign : undefined);
      expect(typeof res.ok).toBe('boolean');
    }
  });
  it('never throws on random characters', () => {
    const g = new Game({ ...LEVELS[1], seed: 5 });
    const rng = new Rng(7);
    for (let i = 0; i < 2000; i++) {
      const s = Array.from({ length: Math.floor(rng.next() * 40) }, () => String.fromCharCode(32 + Math.floor(rng.next() * 95))).join('');
      expect(() => parseCommand(s, g)).not.toThrow();
    }
  });
});
