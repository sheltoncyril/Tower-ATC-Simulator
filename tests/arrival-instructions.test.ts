import { describe, expect, it } from 'vitest';
import type { Aircraft, Game } from '../src/sim/game';
import { parseCommand } from '../src/sim/phraseology';
import { LEVELS, quietGame, runUntil } from './helpers';

const pilotSaid = (g: Game, ac: Aircraft) => g.log.filter((m) => m.who === 'pilot' && m.callsign === ac.callsign).map((m) => m.text);
const atcSaid = (g: Game, ac: Aircraft) => g.log.filter((m) => m.who === 'atc' && m.callsign === ac.callsign).map((m) => m.text);
const exitTaken = (g: Game, a: Aircraft) => {
  runUntil(g, () => a.waitReason === 'vacated' || !!g.over, 300);
  return /at (\S+), request taxi/.exec(pilotSaid(g, a).at(-1) ?? '')?.[1];
};

describe('continue approach (FAA 3-10-1 a, ICAO 12.3.4.15 d)', () => {
  it('FAA: "continue" with the number and the traffic ahead; the pilot stops asking for landing clearance', () => {
    const g = quietGame('san-day');
    const lead = g.spawnArrival({ dist: 5000, force: true })!;
    const a = g.spawnArrival({ dist: 12000, force: true })!;
    expect(g.available(a)).toContain('continueApproach');
    expect(g.issue({ callsign: a.callsign, kind: 'continueApproach' }).ok).toBe(true);
    expect(atcSaid(g, a).at(-1)).toMatch(/number 2, following .+, \d mile final, runway 27, continue\./);
    expect(pilotSaid(g, a).at(-1)).toMatch(/^Continue, /);
    expect(g.available(a)).not.toContain('continueApproach');
    expect(g.statusText(a)).toMatch(/^Continuing/);
    g.issue({ callsign: lead.callsign, kind: 'clearLand' });
    runUntil(g, () => a.finalDist < 4000, 300);
    expect(pilotSaid(g, a).some((t) => /request landing clearance/.test(t))).toBe(false);
    // Continue is not a landing clearance: without one the pilot still goes around (3-10-8: don't withhold it).
    runUntil(g, () => a.phase !== 'final', 200);
    expect(a.phase).toBe('goaround');
    expect(g.scoreEvents.some((e) => e.rule === 'noClearance')).toBe(true);
  });

  it('ICAO: "continue approach", and a go-around clears the instruction', () => {
    const g = quietGame('lgw-summer');
    const a = g.spawnArrival({ dist: 9000, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'continueApproach' });
    expect(atcSaid(g, a).at(-1)).toMatch(/, continue approach\.$/);
    expect(pilotSaid(g, a).at(-1)).toMatch(/^Continuing approach, /);
    g.issue({ callsign: a.callsign, kind: 'goAround' });
    expect(a.continuing).toBe(false);
  });

  it('typed: "continue" to an aircraft on final is continue approach, not continue taxiing', () => {
    const g = quietGame('san-day');
    const a = g.spawnArrival({ dist: 9000, force: true })!;
    const p = parseCommand(`${a.callsign} continue`, g);
    expect(p.ok && g.issue(p.command).ok).toBe(true);
    expect(a.continuing).toBe(true);
    const q = parseCommand(`${a.callsign} continue approach`, g);
    expect(q.ok && q.command.kind).toBe('continueApproach');
  });
});

describe('runway exits (FAA 3-10-9 a, ICAO 1.4.20 c, e)', () => {
  it('without an instruction the pilot picks the first exit it can make (AIM 4-3-21)', () => {
    const g = quietGame('san-day');
    const a = g.spawnArrival({ dist: 3000, force: true })!;
    const first = g.exitOptions(a).find((e) => e.valid && !e.firm)!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    expect(exitTaken(g, a)).toBe(first.name);
  });

  it('FAA: "turn left B8" sends the arrival to that exit, read back', () => {
    const g = quietGame('san-day');
    const a = g.spawnArrival({ dist: 3000, force: true })!;
    const last = g.exitOptions(a).filter((e) => e.valid).at(-1)!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    expect(g.issue({ callsign: a.callsign, kind: 'exitVia', taxiway: last.name }).ok).toBe(true);
    expect(atcSaid(g, a).at(-1)).toBe(`${a.spoken}, turn ${last.side} ${last.name}.`);
    expect(pilotSaid(g, a).at(-1)).toMatch(new RegExp(`^${last.side === 'left' ? 'Left' : 'Right'} ${last.name}, `));
    expect(exitTaken(g, a)).toBe(last.name);
  });

  it('an exit too close to the threshold gets "unable" and no penalty; a dead-end or unknown one too', () => {
    const g = quietGame('san-day');
    const a = g.spawnArrival({ dist: 6000, force: true })!;
    const early = g.exitOptions(a).find((e) => e.valid && !e.reachable)!;
    const score = g.score;
    const r = g.issue({ callsign: a.callsign, kind: 'exitVia', taxiway: early.name });
    expect(r.ok).toBe(false);
    expect(pilotSaid(g, a).at(-1)).toMatch(/^Unable /);
    expect(a.assignedExit ?? null).toBeNull();
    expect(g.issue({ callsign: a.callsign, kind: 'exitVia', taxiway: 'Q9' }).ok).toBe(false);
    expect(g.score).toBe(score);
  });

  it('an exit that needs firm braking is offered as "if able" and the pilot brakes harder to make it', () => {
    const g = quietGame('lgw-summer');
    const a = g.spawnArrival({ dist: 3000, force: true })!;
    const firm = g.exitOptions(a).find((e) => e.valid && e.reachable && e.firm)!;
    expect(firm).toBeTruthy();
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    g.issue({ callsign: a.callsign, kind: 'exitVia', taxiway: firm.name });
    // ICAO 1.4.20 e: "TAKE (or TURN) FIRST (or SECOND...) LEFT (or RIGHT)".
    expect(atcSaid(g, a).at(-1)).toMatch(new RegExp(`take (first|second|third) ${firm.side}\\.$`));
    expect(exitTaken(g, a)).toBe(firm.name);
    expect(g.over).toBeNull();
  });

  it('ICAO "take second right" resolves to the second exit on that side', () => {
    const g = quietGame('lgw-summer');
    const a = g.spawnArrival({ dist: 6000, force: true })!;
    const second = g.exitOptions(a).filter((e) => e.side === 'right')[1];
    const p = parseCommand(`${a.callsign} take second right`, g);
    expect(p.ok && p.command.kind === 'exitVia' && p.command.taxiway).toBe(second.name);
  });

  it('typed FAA forms: "turn left bravo seven", "if able", "exit at B7 without delay"', () => {
    const g = quietGame('san-day');
    const a = g.spawnArrival({ dist: 6000, force: true })!;
    for (const [text, extra] of [
      [`${a.callsign} turn left bravo seven`, {}],
      [`${a.callsign} if able turn left B7`, { ifAble: true }],
      [`${a.callsign} vacate via B7`, {}],
      [`${a.callsign} exit runway 27 at B7 without delay`, { expedite: true }],
    ] as const) {
      const p = parseCommand(text, g);
      expect(p.ok && p.command).toMatchObject({ kind: 'exitVia', taxiway: 'B7', ...extra });
    }
  });

  it('expedite vacating during the landing roll shortens runway occupancy', () => {
    const time = (expedite: boolean) => {
      const g = quietGame('lgw-summer');
      const a = g.spawnArrival({ dist: 2000, force: true })!;
      g.issue({ callsign: a.callsign, kind: 'clearLand' });
      runUntil(g, () => a.phase === 'landing', 120);
      const t0 = g.t;
      if (expedite) {
        expect(g.available(a)).toContain('expedite');
        expect(g.issue({ callsign: a.callsign, kind: 'expedite' }).ok).toBe(true);
        expect(atcSaid(g, a).at(-1)).toMatch(/expedite vacating\.$/);
        expect(pilotSaid(g, a).at(-1)).toMatch(/^Expediting, /);
      }
      runUntil(g, () => a.waitReason === 'vacated', 300);
      return g.t - t0;
    };
    expect(time(true)).toBeLessThan(time(false));
  });

  it('during the landing roll an exit can still be given: the pilot takes it if it can slow down in time', () => {
    const g = quietGame('san-day');
    const a = g.spawnArrival({ dist: 2000, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    runUntil(g, () => a.phase === 'landing' && a.speed < 40, 120);
    const opts = g.exitOptions(a).filter((e) => e.valid && e.reachable);
    expect(g.available(a)).toContain('exitVia');
    const last = opts.at(-1)!;
    expect(g.issue({ callsign: a.callsign, kind: 'exitVia', taxiway: last.name }).ok).toBe(true);
    expect(exitTaken(g, a)).toBe(last.name);
    // Exits already behind it are not offered.
    const b = g.spawnArrival({ dist: 2000, force: true })!;
    g.issue({ callsign: b.callsign, kind: 'clearLand' });
    runUntil(g, () => b.phase === 'landing' && g.alongFrom(b.runway, b.pos) > 1200, 120);
    expect(g.exitOptions(b).every((e) => e.along > 1200)).toBe(true);
  });

  it('in multiplayer, expedite vacating is Tower\'s job', () => {
    const g = quietGame('lgw-summer');
    const a = g.spawnArrival({ dist: 1000, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    runUntil(g, () => a.phase === 'landing', 120);
    expect(g.issue({ callsign: a.callsign, kind: 'expedite' }, 'ground').ok).toBe(false);
    expect(g.issue({ callsign: a.callsign, kind: 'expedite' }, 'tower').ok).toBe(true);
  });
});

describe('a go-around only the controller can give (low visibility)', () => {
  const setup = (vis: number) => {
    const base = LEVELS.find((l) => l.id === 'lgw-summer')!.weather;
    const g = quietGame('lgw-summer', { weather: { ...base, visibilitySm: vis / 1609.34, ceilingFt: vis < 1000 ? 200 : undefined } });
    const a = g.spawnArrival({ dist: 300, force: true })!;
    const b = g.spawnArrival({ dist: 1700, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    g.issue({ callsign: b.callsign, kind: 'clearLand' });
    return { g, a, b };
  };

  it('in good visibility the crew sees the traffic on the runway and goes around itself (penalised)', () => {
    const { g, b } = setup(10000);
    runUntil(g, () => b.phase !== 'final' || !!g.over, 120);
    expect(b.phase).toBe('goaround');
    expect(g.scoreEvents.some((e) => e.rule === 'occupiedGoAround')).toBe(true);
    expect(g.over).toBeNull();
  });

  it('in fog the crew cannot see it and lands: a runway incursion unless the controller sends it around', () => {
    const { g, b } = setup(300);
    runUntil(g, () => b.phase === 'goaround' || b.waitReason === 'vacated' || !!g.over, 180);
    expect(g.over?.reason).toBe('Runway incursion');
    expect(g.over?.detail).toMatch(/could not see .*you had to send it around/);
  });

  it('in fog, a go-around from the controller in time is a good call', () => {
    const { g, b } = setup(300);
    runUntil(g, () => b.finalDist < 600, 120);
    g.issue({ callsign: b.callsign, kind: 'goAround' });
    runUntil(g, () => !!g.over, 60);
    expect(g.over).toBeNull();
    expect(g.scoreEvents.some((e) => /Good call/.test(e.reason))).toBe(true);
  });
});
