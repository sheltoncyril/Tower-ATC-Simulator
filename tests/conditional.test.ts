import { describe, expect, it } from 'vitest';
import { conditionalLineUpPhrase } from '../src/sim/conditional';
import type { Aircraft, Game } from '../src/sim/game';
import { parseCommand } from '../src/sim/phraseology';
import { roleCan } from '../src/sim/roles';
import { quietGame, runUntil } from './helpers';

/**
 * ICAO conditional line-up (Doc 4444 12.2.7, SERA.8015(ec), SERA App 1 1.4.10 j; docs/RULES.md
 * topic 4, C1–C4) and its absence in the US (JO 7110.65 3-9-4 ¶1).
 */

function atHoldingPoint(g: Game): Aircraft {
  const d = g.spawnDeparture()!;
  g.issue({ callsign: d.callsign, kind: 'taxi' });
  expect(runUntil(g, () => d.waitReason === 'holdingPoint', 900)).toBe(true);
  return d;
}
/** The next departure, taxied up behind one already at the holding point (it queues on the taxiway). */
function queuedBehind(g: Game): Aircraft {
  const d = g.spawnDeparture()!;
  g.issue({ callsign: d.callsign, kind: 'taxi' });
  runUntil(g, () => false, 600);
  return d;
}
const penalties = (g: Game, rule: string) => g.scoreEvents.filter((e) => e.rule === rule).length;
const lastPilot = (g: Game, ac: Aircraft) => [...g.log].reverse().find((m) => m.who === 'pilot' && m.callsign === ac.callsign)?.text ?? '';
const linePoint = (g: Game, d: Aircraft) => g.alongFrom(d.runway, g.airport.nodes.get(d.runway.thresholdNode)!.pos);

describe('ICAO conditional line-up (Gatwick, Doc 4444 12.2.7)', () => {
  it('is offered at the holding point only with traffic to pass in front', () => {
    const g = quietGame('lgw-summer');
    const d = atHoldingPoint(g);
    expect(g.available(d)).not.toContain('lineUpBehind');
    g.spawnArrival({ dist: 4000, force: true });
    expect(g.available(d)).toContain('lineUpBehind');
  });

  it('phrase order is call sign, condition, clearance, reiteration; the pilot reads back the condition (SERA App 1 1.4.10 j)', () => {
    const g = quietGame('lgw-summer');
    const d = atHoldingPoint(g);
    const a = g.spawnArrival({ dist: 3000, force: true })!;
    const phrase = conditionalLineUpPhrase(d, a);
    expect(phrase).toContain('on short final');
    expect(phrase.startsWith(d.spoken)).toBe(true);
    expect(phrase.indexOf('behind the landing')).toBeLessThan(phrase.indexOf('line up and wait'));
    expect(phrase.endsWith('line up and wait behind.')).toBe(true);
    const r = g.issue({ callsign: d.callsign, kind: 'lineUpBehind' });
    expect(r.ok).toBe(true);
    expect(lastPilot(g, d)).toMatch(/^Behind the landing .*, lining up runway \S+ behind, /);
    expect(d.lineUpBehind?.callsign).toBe(a.callsign);
    expect(penalties(g, 'conditionalMisuse')).toBe(0);
  });

  it('the pilot waits until the landing aircraft has passed, then lines up without another call (C2)', () => {
    const g = quietGame('lgw-summer');
    const d = atHoldingPoint(g);
    const a = g.spawnArrival({ dist: 3000, force: true })!;
    g.issue({ callsign: a.callsign, kind: 'clearLand' });
    g.issue({ callsign: d.callsign, kind: 'lineUpBehind' });
    // Never moves while the lander is still in front of the line-up point.
    let early = false;
    const passed = runUntil(g, () => {
      if (d.phase !== 'holding' && g.alongFrom(a.runway, a.pos) <= linePoint(g, d) + 60) early = true;
      return d.phase === 'lineup';
    }, 200);
    expect(passed).toBe(true);
    expect(early).toBe(false);
    expect(runUntil(g, () => d.phase === 'lined' || !!g.over, 120)).toBe(true);
    expect(g.over).toBeNull();
    expect(penalties(g, 'lineUpLanding')).toBe(0);
  });

  it('a go-around by the traffic cancels the condition and the pilot keeps holding', () => {
    const g = quietGame('lgw-summer');
    const d = atHoldingPoint(g);
    const a = g.spawnArrival({ dist: 3000, force: true })!;
    g.issue({ callsign: d.callsign, kind: 'lineUpBehind' });
    g.issue({ callsign: a.callsign, kind: 'goAround' });
    runUntil(g, () => !d.lineUpBehind, 5);
    expect(d.lineUpBehind).toBeNull();
    runUntil(g, () => false, 120);
    expect(d.phase).toBe('holding');
    expect(g.log.some((m) => m.callsign === d.callsign && /traffic going around, holding short/.test(m.text))).toBe(true);
  });

  it('naming traffic that is not the first to pass is refused and penalised', () => {
    const g = quietGame('lgw-summer');
    const d = atHoldingPoint(g);
    const first = g.spawnArrival({ dist: 3000, force: true })!;
    const second = g.spawnArrival({ dist: 6500, force: true })!;
    const r = g.issue({ callsign: d.callsign, kind: 'lineUpBehind', traffic: second.callsign });
    expect(r.ok).toBe(false);
    expect(d.lineUpBehind).toBeFalsy();
    expect(lastPilot(g, d)).toContain(first.spoken);
    expect(penalties(g, 'conditionalMisuse')).toBe(1);
  });

  it('traffic beyond about 4 NM: the pilot cannot pick it out yet (refused, but no rule broken)', () => {
    const g = quietGame('lgw-summer');
    const d = atHoldingPoint(g);
    g.spawnArrival({ dist: 9500, force: true });
    const r = g.issue({ callsign: d.callsign, kind: 'lineUpBehind' });
    expect(r.ok).toBe(false);
    expect(lastPilot(g, d)).toMatch(/traffic not in sight/);
    expect(penalties(g, 'conditionalMisuse')).toBe(0);
  });

  it('traffic above the cloud base cannot be seen: refused and penalised (SERA.8015(ec))', () => {
    const g = quietGame('lgw-summer', {
      weather: { windDir: 240, windKt: 6, visibilitySm: 6, ceilingFt: 400, wet: false, tempC: 12, dewC: 9, label: 'Low cloud' },
    });
    expect(g.wx.lvp).toBe(false);
    const d = atHoldingPoint(g);
    g.spawnArrival({ dist: 6000, force: true });
    const r = g.issue({ callsign: d.callsign, kind: 'lineUpBehind' });
    expect(r.ok).toBe(false);
    expect(penalties(g, 'conditionalMisuse')).toBe(1);
  });

  it('with nobody to pass in front, it explains that a plain line-up is legal', () => {
    const g = quietGame('lgw-summer');
    const d = atHoldingPoint(g);
    expect(g.lineUpBehindUnavailable(d)).toBeNull();
    const r = g.issue({ callsign: d.callsign, kind: 'lineUpBehind' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/plain "line up and wait"/);
  });

  it('is never valid in low visibility procedures (traffic cannot be seen)', () => {
    const g = quietGame('lgw-summer', {
      weather: { windDir: 240, windKt: 4, visibilitySm: 0.2, ceilingFt: 100, wet: false, tempC: 8, dewC: 8, label: 'Fog' },
    });
    expect(g.wx.lvp).toBe(true);
    const d = atHoldingPoint(g);
    g.spawnArrival({ dist: 1500, force: true });
    const r = g.issue({ callsign: d.callsign, kind: 'lineUpBehind' });
    expect(r.ok).toBe(false);
    expect(penalties(g, 'conditionalMisuse')).toBe(1);
  });

  it('behind a departure: not while it only waits lined up; offered once it is cleared for take-off', () => {
    const g = quietGame('lgw-summer');
    const lead = atHoldingPoint(g);
    g.issue({ callsign: lead.callsign, kind: 'lineUp' });
    const d = atHoldingPoint(g);
    runUntil(g, () => lead.phase === 'lined', 120);
    // Lined up and waiting is not "departing": it may never go, so it cannot be the condition (Doc 4444 12.2.7).
    expect(g.conditionTrafficFor(d)).toBeNull();
    expect(g.available(d)).not.toContain('lineUpBehind');
    expect(g.lineUpBehindUnavailable(d)).toMatch(/lined up and waiting, not departing yet/);
    const r = g.issue({ callsign: d.callsign, kind: 'lineUpBehind' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Clear it for take-off first/);
    expect(penalties(g, 'conditionalMisuse')).toBe(0);
    g.issue({ callsign: lead.callsign, kind: 'clearTakeoff' });
    expect(g.conditionTrafficFor(d)).toBe(lead);
    expect(g.available(d)).toContain('lineUpBehind');
    expect(g.lineUpBehindUnavailable(d)).toBeNull();
    g.issue({ callsign: d.callsign, kind: 'lineUpBehind' });
    expect(lastPilot(g, d)).toMatch(/^Behind the departing /);
    expect(runUntil(g, () => d.phase === 'lineup' || d.phase === 'lined', 120)).toBe(true);
    expect(g.over).toBeNull();
  });

  it('a second aircraft at the same holding point cannot be chained behind a conditional one (one movement only)', () => {
    const g = quietGame('lgw-summer');
    const d1 = atHoldingPoint(g);
    // Normally the next departure queues on the taxiway behind; force it to the holding point too
    // (as at a holding point shared by two taxiways) to check the guard.
    const d2 = queuedBehind(g);
    d2.phase = 'holding';
    d2.waitReason = 'holdingPoint';
    expect(g.lineUpNode(d2)).toBe(g.lineUpNode(d1));
    const a = g.spawnArrival({ dist: 3000, force: true })!;
    expect(g.issue({ callsign: d1.callsign, kind: 'lineUpBehind' }).ok).toBe(true);
    expect(g.available(d2)).not.toContain('lineUpBehind');
    expect(g.lineUpBehindUnavailable(d2)).toMatch(new RegExp(`${d1.callsign} is already cleared to line up behind ${a.callsign}`));
    const r = g.issue({ callsign: d2.callsign, kind: 'lineUpBehind' });
    expect(r.ok).toBe(false);
    // A plain line-up or take-off clearance would jump the queue in front of the conditional aircraft.
    for (const kind of ['lineUp', 'clearTakeoff'] as const) {
      const p = g.issue({ callsign: d2.callsign, kind });
      expect(p.ok).toBe(false);
      expect(p.message).toMatch(/one aircraft at a time/);
    }
    expect(d2.phase).toBe('holding');
    expect(penalties(g, 'conditionalMisuse')).toBe(0);
  });

  it('a pilot whose condition is met never lines up into an occupied spot: the condition lapses', () => {
    const g = quietGame('lgw-summer');
    const lead = atHoldingPoint(g);
    const d1 = queuedBehind(g);
    d1.phase = 'holding';
    d1.waitReason = 'holdingPoint';
    const d2 = queuedBehind(g);
    g.issue({ callsign: lead.callsign, kind: 'clearTakeoff' });
    const r1 = g.issue({ callsign: d1.callsign, kind: 'lineUpBehind' });
    expect(r1.ok).toBe(true);
    // The lead is airborne (condition met) and, in the same moment, a third aircraft is in position
    // at the same point (forced: a path the game itself refuses).
    lead.phase = 'climb';
    lead.alt = 300;
    lead.pos = { ...g.airport.nodes.get(lead.runway.thresholdNode)!.pos, y: -5000 };
    d2.phase = 'lined';
    d2.waitReason = undefined;
    d2.pos = { ...g.airport.nodes.get(g.lineUpNode(d2))!.pos };
    const lapsed = runUntil(g, () => !d1.lineUpBehind, 5);
    expect(lapsed).toBe(true);
    expect(d1.phase).toBe('holding');
    expect(g.log.some((m) => m.callsign === d1.callsign && /traffic in position on the runway, holding short/.test(m.text))).toBe(true);
  });

  it('C4: a dropped condition caught with "negative" earns a hearback and the pilot still waits', () => {
    const g = quietGame('lgw-summer', { readbackErrorChance: 1 });
    const d = atHoldingPoint(g);
    const a = g.spawnArrival({ dist: 3000, force: true })!;
    g.issue({ callsign: d.callsign, kind: 'lineUpBehind' });
    expect(d.readbackError?.kind).toBe('condition');
    expect(lastPilot(g, d)).toMatch(/^Lining up runway/);
    g.issue({ callsign: d.callsign, kind: 'correctReadback' });
    expect(lastPilot(g, d)).toMatch(/^Behind the landing .*correction\.$/);
    runUntil(g, () => false, 20);
    expect(d.phase).toBe('holding');
    expect(d.lineUpBehind?.callsign).toBe(a.callsign);
    expect(penalties(g, 'missedReadback')).toBe(0);
  });

  it('C4: an uncaught dropped condition makes the pilot line up straight away, in front of the lander', () => {
    const g = quietGame('lgw-summer', { readbackErrorChance: 1 });
    const d = atHoldingPoint(g);
    g.spawnArrival({ dist: 3000, force: true });
    g.issue({ callsign: d.callsign, kind: 'lineUpBehind' });
    expect(runUntil(g, () => d.phase === 'lineup', 15)).toBe(true);
    expect(penalties(g, 'missedReadback')).toBe(1);
  });

  it('a plain take-off clearance replaces the condition (take-off clearances are never conditional)', () => {
    const g = quietGame('lgw-summer');
    const d = atHoldingPoint(g);
    g.spawnArrival({ dist: 6000, force: true });
    g.issue({ callsign: d.callsign, kind: 'lineUpBehind' });
    g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    expect(d.lineUpBehind).toBeNull();
    expect(d.takeoffCleared).toBe(true);
  });

  it('is a Tower instruction', () => {
    expect(roleCan('tower', 'lineUpBehind')).toBe(true);
    expect(roleCan('ground', 'lineUpBehind')).toBe(false);
  });
});

describe('FAA: no conditional line-up (7110.65 3-9-4 ¶1)', () => {
  it('is not offered and, if said anyway, the pilot queries it and it is penalised', () => {
    const g = quietGame('san-day');
    const d = atHoldingPoint(g);
    g.spawnArrival({ dist: 3000, force: true });
    expect(g.available(d)).not.toContain('lineUpBehind');
    expect(g.lineUpBehindUnavailable(d)).toMatch(/3-9-4 ¶1/);
    const r = g.issue({ callsign: d.callsign, kind: 'lineUpBehind' });
    expect(r.ok).toBe(false);
    expect(d.phase).toBe('holding');
    expect(lastPilot(g, d)).toMatch(/say again/);
    expect(penalties(g, 'conditionalMisuse')).toBe(1);
  });
});

describe('typed conditional line-up', () => {
  it('parses the condition and the traffic callsign', () => {
    const g = quietGame('lgw-summer');
    const d = atHoldingPoint(g);
    const a = g.spawnArrival({ dist: 3000, force: true })!;
    const r = parseCommand(`${d.callsign} behind the landing ${a.callsign} runway ${d.runway.name} line up and wait behind`, g);
    expect(r.ok && r.command).toMatchObject({ callsign: d.callsign, kind: 'lineUpBehind', traffic: a.callsign });
    const plain = parseCommand(`${d.callsign} runway ${d.runway.name} line up and wait`, g);
    expect(plain.ok && plain.command.kind).toBe('lineUp');
  });
});
