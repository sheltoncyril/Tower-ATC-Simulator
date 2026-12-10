import { describe, expect, it } from 'vitest';
import { type Aircraft, BIRD_RETURN_SHARE, BIRD_STRIKE_RATE, ENGINE_FAILURE_RATE, Game, PENALTY, RETURN_ALERT_GRACE } from '../src/sim/game';
import { TYPES } from '../src/sim/fleet';
import { quietGame, quietLevel, runUntil, runUntilOps } from './helpers';

/** Taxi a departure out and clear it for takeoff. */
function depart(g: Game, ac: Aircraft): void {
  g.issue({ callsign: ac.callsign, kind: 'taxi' });
  expect(runUntil(g, () => ac.waitReason === 'holdingPoint', 900)).toBe(true);
  g.issue({ callsign: ac.callsign, kind: 'clearTakeoff' });
}

const penalties = (g: Game, rule: string) => g.scoreEvents.filter((e) => e.rule === rule).length;

describe('engine failure after takeoff', () => {
  it('declares MAYDAY, stays on frequency until you acknowledge, comes back and lands', () => {
    const g = quietGame();
    const ac = g.spawnDeparture({ emergency: 'departureEngine' })!;
    depart(g, ac);
    expect(runUntil(g, () => ac.emergency === 'engine', 300)).toBe(true);
    expect(g.log.some((m) => /MAYDAY, MAYDAY, MAYDAY, .*engine failure, climbing to 3,000 feet, request return to land, we will land overweight/.test(m.text))).toBe(true);
    // Still in the air with the tower: nothing automatic.
    expect(g.aircraft).toContain(ac);
    expect(g.statusText(ac)).toMatch(/alert fire services/);
    expect(g.available(ac)).toContain('alertFire');
    // Operations inspect the departure runway for debris.
    expect(g.inspection?.reason).toBe('fod');
    expect(g.issue({ callsign: ac.callsign, kind: 'alertFire' }).ok).toBe(true);
    expect(g.log.some((m) => m.who === 'atc' && /roger, emergency equipment will be standing by, runway 27 available/.test(m.text))).toBe(true);
    expect(g.available(ac)).not.toContain('alertFire');
    // Approach takes it, then it is back on final a few minutes later.
    // The tower lets the inspection vehicle on as soon as the runway is free.
    expect(runUntilOps(g, () => !g.aircraft.includes(ac), 300)).toBe(true);
    const gone = g.t;
    expect(runUntilOps(g, () => g.aircraft.includes(ac) && ac.phase === 'final', 600)).toBe(true);
    expect(g.t - gone).toBeGreaterThanOrEqual(170);
    expect(ac.kind).toBe('arrival');
    expect(g.log.some((m) => /returning with an engine failure/.test(m.text))).toBe(true);
    expect(runUntilOps(g, () => !g.inspection, 600)).toBe(true);
    g.issue({ callsign: ac.callsign, kind: 'clearLand' });
    expect(runUntil(g, () => ac.phase === 'stopped', 400)).toBe(true);
    expect(penalties(g, 'fireLate')).toBe(0);
    expect(g.over).toBeNull();
  });

  it('penalises fire services not alerted within the grace, even once approach has it', () => {
    const g = quietGame();
    const ac = g.spawnDeparture({ emergency: 'departureEngine' })!;
    depart(g, ac);
    expect(runUntil(g, () => !!ac.returnFire, 300)).toBe(true);
    runUntil(g, () => false, RETURN_ALERT_GRACE + 120);
    expect(penalties(g, 'fireLate')).toBe(1);
    expect(g.scoreEvents.find((e) => e.rule === 'fireLate')!.points).toBe(PENALTY.fireLate);
  });

  it('a heavy dumps fuel first and takes longer to come back', () => {
    const g = quietGame();
    const ac = g.spawnDeparture({ emergency: 'departureEngine' })!;
    ac.type = TYPES.B77W;
    depart(g, ac);
    expect(runUntil(g, () => !!ac.returnFire, 300)).toBe(true);
    expect(g.log.some((m) => /dump fuel/.test(m.text))).toBe(true);
    g.issue({ callsign: ac.callsign, kind: 'alertFire' });
    expect(runUntil(g, () => !g.aircraft.includes(ac), 300)).toBe(true);
    const gone = g.t;
    expect(runUntil(g, () => g.aircraft.includes(ac), 900)).toBe(true);
    expect(g.t - gone).toBeGreaterThanOrEqual(290);
  });
});

describe('bird strikes on the climb-out', () => {
  it('most crews report it and continue: the runway is inspected', () => {
    const g = quietGame();
    const ac = g.spawnDeparture()!;
    ac.birdStrikeAt = 80;
    ac.birdReturn = false;
    depart(g, ac);
    expect(runUntil(g, () => !!g.inspection, 300)).toBe(true);
    expect(g.inspection!.reason).toBe('birdStrike');
    expect(g.log.some((m) => /hit some birds on the climb out, engines look normal, continuing/.test(m.text))).toBe(true);
    expect(ac.emergency).toBeNull();
    expect(g.available(ac)).not.toContain('alertFire');
  });

  it('some return with PAN PAN, land normally and taxi in', () => {
    const g = quietGame();
    const ac = g.spawnDeparture()!;
    ac.birdStrikeAt = 80;
    ac.birdReturn = true;
    depart(g, ac);
    expect(runUntil(g, () => ac.emergency === 'bird', 300)).toBe(true);
    expect(g.log.some((m) => /PAN PAN, PAN PAN, PAN PAN, .*bird strike/.test(m.text))).toBe(true);
    g.issue({ callsign: ac.callsign, kind: 'alertFire' });
    expect(g.log.some((m) => m.who === 'atc' && /roger, emergency equipment will be standing by/.test(m.text))).toBe(true);
    expect(runUntilOps(g, () => g.aircraft.includes(ac) && ac.phase === 'final', 900)).toBe(true);
    expect(runUntilOps(g, () => !g.inspection, 600)).toBe(true);
    g.issue({ callsign: ac.callsign, kind: 'clearLand' });
    expect(runUntil(g, () => ac.phase === 'holding' && ac.waitReason === 'vacated', 400)).toBe(true);
    g.issue({ callsign: ac.callsign, kind: 'taxi' });
    expect(runUntil(g, () => ac.phase === 'parked', 900)).toBe(true);
    expect(penalties(g, 'fireLate')).toBe(0);
    expect(g.scoreEvents.some((e) => e.reason === 'Emergency handled safely')).toBe(true);
  });

  it('ICAO wording acknowledges the PAN', () => {
    const g = quietGame('dub-morning');
    const ac = g.spawnDeparture()!;
    ac.birdStrikeAt = 80;
    ac.birdReturn = true;
    depart(g, ac);
    expect(runUntil(g, () => ac.emergency === 'bird', 300)).toBe(true);
    g.issue({ callsign: ac.callsign, kind: 'alertFire' });
    expect(g.log.some((m) => m.who === 'atc' && /roger PAN, fire services alerted, runway .* available/.test(m.text))).toBe(true);
  });
});

describe('rates', () => {
  it('are the real ones by default, and never in tutorials', () => {
    expect(BIRD_STRIKE_RATE).toBeCloseTo(1 / 3000);
    expect(BIRD_RETURN_SHARE).toBe(0.1);
    expect(ENGINE_FAILURE_RATE).toBeLessThan(1 / 100000);
    const g = new Game({ ...quietLevel('san-day'), tutorial: false, birdStrikeChance: 1 });
    const ac = g.spawnDeparture()!;
    let low = 0;
    let back = 0;
    for (let i = 0; i < 2000; i++) {
      ac.birdStrikeAt = null;
      (g as any).planClimbEvents(ac);
      if (ac.birdStrikeAt! < 150) low++;
      if (ac.birdReturn) back++;
    }
    expect(low / 2000).toBeGreaterThan(0.65);
    expect(low / 2000).toBeLessThan(0.77);
    expect(back / 2000).toBeGreaterThan(0.07);
    expect(back / 2000).toBeLessThan(0.13);
    const t = new Game({ ...quietLevel('san-day'), birdStrikeChance: 1, engineFailureChance: 1 });
    const b = t.spawnDeparture()!;
    (t as any).planClimbEvents(b);
    expect(b.birdStrikeAt ?? null).toBeNull();
    expect(b.engineFailAt).toBeNull();
  });
});
