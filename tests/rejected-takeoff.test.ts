import { describe, expect, it } from 'vitest';
import { type Aircraft, FIRE_ALERT_GRACE, FIRE_RESPONSE, Game, PENALTY, REWARD, RTO_HIGH_ENERGY_KT, RTO_RATE, V1_FRACTION } from '../src/sim/game';
import { parseCommand } from '../src/sim/phraseology';
import { quietGame, quietLevel, runUntil } from './helpers';

const KT = 1.94384;

/** Taxi a departure to the holding point and clear it for takeoff. */
function rolling(g: Game, setup?: (ac: Aircraft) => void): Aircraft {
  const ac = g.spawnDeparture()!;
  setup?.(ac);
  g.issue({ callsign: ac.callsign, kind: 'taxi' });
  expect(runUntil(g, () => ac.waitReason === 'holdingPoint', 900)).toBe(true);
  g.issue({ callsign: ac.callsign, kind: 'clearTakeoff' });
  expect(runUntil(g, () => ac.phase === 'takeoff', 120)).toBe(true);
  return ac;
}

const penalties = (g: Game, rule: string) => g.scoreEvents.filter((e) => e.rule === rule).length;

describe('pilot-initiated rejected takeoffs', () => {
  it('scripted fire warning: crew asks for fire services, tow, then runway inspection', () => {
    const g = quietGame();
    const ac = g.spawnDeparture({ emergency: 'rejectedTakeoff' })!;
    g.issue({ callsign: ac.callsign, kind: 'taxi' });
    expect(runUntil(g, () => ac.waitReason === 'holdingPoint', 900)).toBe(true);
    g.issue({ callsign: ac.callsign, kind: 'clearTakeoff' });
    expect(runUntil(g, () => ac.phase === 'stopped', 200)).toBe(true);
    expect(ac.rto?.cause).toBe('fire');
    expect(ac.rto!.kt).toBeGreaterThanOrEqual(RTO_HIGH_ENERGY_KT);
    expect(g.log.some((m) => /stopping, engine fire warning, request fire services/.test(m.text))).toBe(true);
    expect(g.available(ac)).toContain('alertFire');
    // The runway is blocked: approach holds new arrivals.
    expect(g.disabledOn(ac.runwayId)).toBe(ac);
    expect(runUntil(g, () => ac.speed === 0, 60)).toBe(true);
    expect(g.issue({ callsign: ac.callsign, kind: 'alertFire' }).ok).toBe(true);
    expect(g.available(ac)).not.toContain('alertFire');
    const alertedAt = g.t;
    expect(runUntil(g, () => ac.rto?.fire === 'onScene', 300)).toBe(true);
    expect(g.t - alertedAt).toBeGreaterThanOrEqual(FIRE_RESPONSE - 0.2);
    expect(runUntil(g, () => ac.flags.has('towAfter'), 300)).toBe(true);
    expect(g.log.some((m) => /engine shut down, we need a tow back to the stand/.test(m.text))).toBe(true);
    expect(runUntil(g, () => !g.aircraft.includes(ac), 400)).toBe(true);
    expect(g.inspection?.reason).toBe('fod');
    expect(g.log.some((m) => /inspection after the rejected takeoff of/.test(m.text))).toBe(true);
    expect(penalties(g, 'fireLate')).toBe(0);
    expect(g.completed).toBe(1);
    expect(g.over).toBeNull();
  });

  it('penalises fire services alerted late, once', () => {
    const g = quietGame();
    const ac = rolling(g, (a) => {
      a.rejectAt = 100 / KT;
      a.rejectCause = 'engine';
    });
    expect(runUntil(g, () => ac.rto?.fire === 'needed', 120)).toBe(true);
    runUntil(g, () => false, FIRE_ALERT_GRACE + 60);
    expect(penalties(g, 'fireLate')).toBe(1);
    expect(g.score).toBe(PENALTY.fireLate);
    // Nobody comes until the controller raises the alarm.
    expect(ac.phase).toBe('stopped');
    expect(ac.rto?.fire).toBe('needed');
  });

  it('a low-speed reject runs the checklist and taxis back, with no fire services or inspection', () => {
    const g = quietGame();
    const ac = rolling(g, (a) => {
      a.rejectAt = 50 / KT;
      a.rejectCause = 'config';
    });
    expect(runUntil(g, () => ac.phase === 'stopped', 60)).toBe(true);
    expect(ac.rto?.highEnergy).toBe(false);
    expect(g.log.some((m) => /stopping, takeoff configuration warning/.test(m.text))).toBe(true);
    expect(runUntil(g, () => ac.waitReason === 'runway', 120)).toBe(true);
    expect(ac.rto?.fire).toBeNull();
    expect(g.available(ac)).toContain('taxi');
    g.issue({ callsign: ac.callsign, kind: 'taxi' });
    expect(runUntil(g, () => ac.waitReason === 'holdingPoint', 900)).toBe(true);
    expect(g.inspection).toBeNull();
    g.issue({ callsign: ac.callsign, kind: 'clearTakeoff' });
    expect(runUntil(g, () => g.completed === 1, 400)).toBe(true);
    expect(g.score).toBeGreaterThan(0);
  });

  it('a slow bird strike still gets the runway inspected', () => {
    const g = quietGame();
    const ac = rolling(g, (a) => {
      a.rejectAt = 60 / KT;
      a.rejectCause = 'bird';
    });
    expect(runUntil(g, () => ac.waitReason === 'runway', 200)).toBe(true);
    g.issue({ callsign: ac.callsign, kind: 'taxi' });
    expect(runUntil(g, () => !!g.inspection, 300)).toBe(true);
    expect(g.log.some((m) => /bird remains/.test(m.text))).toBe(true);
  });

  it('happens at the real rate and mix of speeds, and never in tutorials', () => {
    expect(RTO_RATE).toBeCloseTo(1 / 3000);
    const g = new Game({ ...quietLevel('san-day'), tutorial: false, rejectedTakeoffChance: 1 });
    const ac = g.spawnDeparture()!;
    const kts: number[] = [];
    for (let i = 0; i < 2000; i++) {
      ac.rejectAt = null;
      (g as any).planRandomRto(ac);
      kts.push(ac.rejectAt! * KT);
    }
    const low = kts.filter((k) => k < 80).length / kts.length;
    const high = kts.filter((k) => k > 120).length / kts.length;
    expect(low).toBeGreaterThan(0.7);
    expect(low).toBeLessThan(0.82);
    expect(high).toBeGreaterThan(0.005);
    expect(high).toBeLessThan(0.045);
    expect(Math.max(...kts)).toBeLessThan(ac.type.vR * V1_FRACTION * KT);
    const t = new Game({ ...quietLevel('san-day'), rejectedTakeoffChance: 1 });
    const b = t.spawnDeparture()!;
    (t as any).planRandomRto(b);
    expect(b.rejectAt).toBeNull();
  });
});

describe('controller-initiated stops (7110.65 3-9-11, Doc 4444 12.3.4.11)', () => {
  it('FAA: "cancel takeoff clearance" with nothing in the way costs points', () => {
    const g = quietGame();
    const ac = rolling(g);
    expect(runUntil(g, () => ac.speed * KT > 40, 60)).toBe(true);
    expect(g.available(ac)).toContain('cancelTakeoff');
    expect(g.issue({ callsign: ac.callsign, kind: 'cancelTakeoff' }).ok).toBe(true);
    expect(g.log.some((m) => m.who === 'atc' && /cancel takeoff clearance\.$/.test(m.text))).toBe(true);
    expect(g.log.some((m) => m.who === 'pilot' && /^Stopping/.test(m.text))).toBe(true);
    expect(ac.phase).toBe('stopped');
    expect(penalties(g, 'unnecessaryStop')).toBe(1);
    expect(runUntil(g, () => ac.waitReason === 'runway', 120)).toBe(true);
  });

  it('a high-speed stop means hot brakes: fire services and a tow', () => {
    const g = quietGame();
    const ac = rolling(g);
    expect(runUntil(g, () => ac.speed * KT > 100, 90)).toBe(true);
    g.issue({ callsign: ac.callsign, kind: 'cancelTakeoff' });
    expect(penalties(g, 'unnecessaryHighSpeedStop')).toBe(1);
    expect(runUntil(g, () => ac.rto?.fire === 'needed', 60)).toBe(true);
    expect(g.log.some((m) => /hot brakes, request fire services/.test(m.text))).toBe(true);
    g.issue({ callsign: ac.callsign, kind: 'alertFire' });
    expect(runUntil(g, () => ac.flags.has('towAfter'), 400)).toBe(true);
    expect(g.log.some((m) => /brakes too hot to taxi/.test(m.text))).toBe(true);
  });

  it('past V1 the crew continues', () => {
    const g = quietGame();
    const ac = rolling(g);
    expect(runUntil(g, () => ac.speed >= ac.type.vR * V1_FRACTION, 90)).toBe(true);
    const r = g.issue({ callsign: ac.callsign, kind: 'cancelTakeoff' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/past V1/);
    expect(g.log.some((m) => /^Unable, .*continuing takeoff/.test(m.text))).toBe(true);
    expect(runUntil(g, () => ac.phase === 'climb', 30)).toBe(true);
  });

  it('stopping for traffic on the runway is a good call, and says why', () => {
    const g = quietGame();
    const ac = rolling(g);
    expect(runUntil(g, () => ac.speed * KT > 30, 60)).toBe(true);
    expect(g.stopReason(ac)).toBeNull();
    // Something appears on the runway ahead (an incursion near the far end).
    const other = g.spawnDeparture()!;
    other.pos = { ...g.airport.nodes.get(ac.route[ac.route.length - 1])!.pos };
    expect(g.stopReason(ac)).toBe('traffic on the runway');
    g.issue({ callsign: ac.callsign, kind: 'cancelTakeoff' });
    expect(g.log.some((m) => m.who === 'atc' && /cancel takeoff clearance, traffic on the runway/.test(m.text))).toBe(true);
    expect(g.scoreEvents.some((e) => e.points === REWARD.goodStop)).toBe(true);
    expect(penalties(g, 'unnecessaryStop')).toBe(0);
  });

  it('ICAO: "stop immediately", callsign repeated', () => {
    const g = quietGame('dub-morning');
    const ac = rolling(g);
    expect(runUntil(g, () => ac.speed * KT > 30, 60)).toBe(true);
    g.issue({ callsign: ac.callsign, kind: 'cancelTakeoff' });
    const said = g.log.filter((m) => m.who === 'atc').at(-1)!.text;
    expect(said).toBe(`${ac.spoken}, stop immediately, I say again, ${ac.spoken} stop immediately.`);
  });
});

describe('fire services by text and keyboard', () => {
  it('parses crash-alarm phraseology', () => {
    const g = quietGame();
    const ac = g.spawnDeparture()!;
    for (const t of ['fire services alerted', 'emergency equipment is on the way', 'crash alarm']) {
      const r = parseCommand(`${ac.callsign} ${t}`, g);
      expect(r.ok && r.command.kind).toBe('alertFire');
    }
  });
});
