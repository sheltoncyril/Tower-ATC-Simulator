import { describe, expect, it } from 'vitest';
import { type Aircraft, type Game, TAILWIND_LIMIT } from '../src/sim/game';
import { parseCommand } from '../src/sim/phraseology';
import { suggest } from '../src/sim/suggest';
import { quietGame, runUntil } from './helpers';

/**
 * Re-taxi after a runway change (FAA 7110.65 3-5-1, 3-5-3, 3-7-2; ICAO Doc 4444 12.3.4.7). San Diego 27 -> 9:
 * departures already taxiing for 27 are re-taxied to 9 by the controller, or, if the crew accepts the tailwind
 * ("If a pilot prefers to use a runway different from that specified, the pilot is expected to advise ATC"),
 * leave from 27 before the change completes. Above TAILWIND_LIMIT no crew takes 27.
 */

const EASTERLY = { weatherChanges: [{ at: 1, over: 1, windDir: 90, windKt: 9 }] };
const STRONG = { weatherChanges: [{ at: 1, over: 1, windDir: 90, windKt: TAILWIND_LIMIT + 8 }] };

function atHoldingPoint(g: Game, decision?: 'tailwindOk' | 'tailwindNo'): Aircraft {
  const d = g.spawnDeparture()!;
  if (decision) d.flags.add(decision);
  g.issue({ callsign: d.callsign, kind: 'taxi' });
  expect(runUntil(g, () => d.waitReason === 'holdingPoint', 900)).toBe(true);
  return d;
}

function planChange(g: Game): void {
  expect(runUntil(g, () => g.runwayChange?.state === 'planned', 120)).toBe(true);
}

const said = (g: Game, cs: string, re: RegExp) => g.log.some((m) => m.who === 'pilot' && m.callsign === cs && re.test(m.text));

describe('re-taxi departures after a runway change', () => {
  it('a crew that cannot take the tailwind asks for the new runway and refuses takeoff on the old one', () => {
    const g = quietGame('san-santa-ana', EASTERLY);
    const d = atHoldingPoint(g, 'tailwindNo');
    planChange(g);
    expect(d.requestRunway).toBe('09');
    expect(said(g, d.callsign, /Unable the tailwind on 27, request runway 09/)).toBe(true);
    expect(g.statusText(d)).toMatch(/requests 09/);
    const r = g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/re-taxi it to runway 09/);
    expect(d.phase).toBe('holding');
    // The change waits for it, and the reminder says what to do.
    runUntil(g, () => false, 200);
    expect(g.runwayChange?.state).toBe('planned');
    expect(g.log.some((m) => m.who === 'sys' && /waiting for .*re-taxi it/.test(m.text))).toBe(true);
  });

  it('re-taxied from the holding point, it turns around, taxis to 09, and the change completes', () => {
    const g = quietGame('san-santa-ana', EASTERLY);
    const d = atHoldingPoint(g, 'tailwindNo');
    planChange(g);
    expect(g.available(d)).toContain('taxi');
    const r = g.issue({ callsign: d.callsign, kind: 'taxi', runway: '09' });
    expect(r.ok).toBe(true);
    expect(r.message).toMatch(/runway 09, taxi via/);
    expect(d.phase).toBe('taxi');
    expect(d.runway.name).toBe('09');
    expect(d.requestRunway).toBeNull();
    // Nothing is left on 27: the change completes.
    expect(runUntil(g, () => g.runwayChange?.state === 'done', 30)).toBe(true);
    expect(runUntil(g, () => d.waitReason === 'holdingPoint', 1200)).toBe(true);
    expect(d.route[d.route.length - 1]).toBe(d.runway.holdingPoint);
    expect(g.issue({ callsign: d.callsign, kind: 'clearTakeoff' }).ok).toBe(true);
    expect(runUntil(g, () => d.phase === 'climb', 200)).toBe(true);
    expect(g.over).toBeNull();
  });

  it('a crew within its tailwind limit may ask to keep 27 and leaves from it before the change completes', () => {
    const g = quietGame('san-santa-ana', EASTERLY);
    const d = atHoldingPoint(g, 'tailwindOk');
    planChange(g);
    expect(d.requestRunway).toBe('27');
    expect(said(g, d.callsign, /accept the \d+ knot tailwind, request departure runway 27/)).toBe(true);
    expect(g.statusText(d)).toMatch(/asks to keep 27/);
    expect(g.issue({ callsign: d.callsign, kind: 'clearTakeoff' }).ok).toBe(true);
    expect(runUntil(g, () => g.runwayChange?.state === 'done', 300)).toBe(true);
    expect(g.over).toBeNull();
  });

  it('the controller may still send a crew that asked to keep 27 to the new runway', () => {
    const g = quietGame('san-santa-ana', EASTERLY);
    const d = atHoldingPoint(g, 'tailwindOk');
    planChange(g);
    expect(g.issue({ callsign: d.callsign, kind: 'taxi', runway: '09' }).ok).toBe(true);
    expect(d.runway.name).toBe('09');
  });

  it(`above ${TAILWIND_LIMIT} kt of tailwind no crew accepts the old runway`, () => {
    const g = quietGame('san-santa-ana', STRONG);
    const d = atHoldingPoint(g, 'tailwindOk');
    planChange(g);
    expect(g.tailwindNow(d.runway)).toBeGreaterThan(TAILWIND_LIMIT);
    expect(d.requestRunway).toBe('09');
    expect(g.issue({ callsign: d.callsign, kind: 'clearTakeoff' }).ok).toBe(false);
  });

  it('a departure sent to 09 cannot be sent back to 27 if it cannot take the tailwind', () => {
    const g = quietGame('san-santa-ana', EASTERLY);
    const d = atHoldingPoint(g, 'tailwindNo');
    planChange(g);
    g.issue({ callsign: d.callsign, kind: 'taxi', runway: '09' });
    const r = g.issue({ callsign: d.callsign, kind: 'taxi', runway: '27' });
    expect(r.ok).toBe(false);
    expect(said(g, d.callsign, /tailwind on 27 is beyond our limits/)).toBe(true);
    expect(d.runway.name).toBe('09');
  });

  it('a runway that is not in use is refused', () => {
    const g = quietGame('san-santa-ana', EASTERLY);
    const d = atHoldingPoint(g, 'tailwindNo');
    planChange(g);
    const r = g.issue({ callsign: d.callsign, kind: 'taxi', runway: '18' });
    expect(r.ok).toBe(false);
    expect(d.runway.name).toBe('27');
  });

  it('a plain taxi at the holding point asks for the runway', () => {
    const g = quietGame('san-santa-ana', EASTERLY);
    const d = atHoldingPoint(g, 'tailwindNo');
    planChange(g);
    const r = g.issue({ callsign: d.callsign, kind: 'taxi' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/runway 09, taxi/);
    expect(d.phase).toBe('holding');
  });

  it('a taxiing aircraft is re-taxied from where it can turn; once stopped it may turn around', () => {
    const g = quietGame('san-santa-ana', EASTERLY);
    const d = g.spawnDeparture()!;
    d.flags.add('tailwindNo');
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    runUntil(g, () => d.phase === 'taxi' && d.speed > 3, 120);
    planChange(g);
    expect(d.phase).toBe('taxi');
    expect(d.requestRunway).toBe('09');
    expect(g.available(d)).toContain('taxi');
    let r = g.issue({ callsign: d.callsign, kind: 'taxi', runway: '09' });
    if (!r.ok) {
      // No route ahead: stop it, then it can turn around.
      g.issue({ callsign: d.callsign, kind: 'holdPosition' });
      expect(runUntil(g, () => d.speed < 0.1, 60)).toBe(true);
      r = g.issue({ callsign: d.callsign, kind: 'taxi', runway: '09' });
    }
    expect(r.ok).toBe(true);
    expect(d.runway.name).toBe('09');
    expect(runUntil(g, () => d.waitReason === 'holdingPoint', 1500)).toBe(true);
    expect(d.runway.name).toBe('09');
    expect(g.over).toBeNull();
  });

  it('FAA: "runway 09, taxi" to an aircraft held on its route re-taxis it (not "continue taxiing")', () => {
    // Found by the bot (src/bot): a held aircraft's "taxi" meant "continue taxiing" even when it named the
    // other runway, so it carried on toward 27 and met the queue turning around, nose to nose.
    const g = quietGame('san-santa-ana', EASTERLY);
    const d = g.spawnDeparture()!;
    d.flags.add('tailwindNo');
    g.issue({ callsign: d.callsign, kind: 'taxi' });
    runUntil(g, () => d.phase === 'taxi' && d.speed > 3, 120);
    planChange(g);
    g.issue({ callsign: d.callsign, kind: 'holdPosition' });
    expect(runUntil(g, () => d.speed < 0.1, 60)).toBe(true);
    expect(d.heldByAtc).toBe(true);
    const p = parseCommand(`${d.callsign}, runway 09, taxi`, g);
    expect(p.ok && p.command).toMatchObject({ kind: 'taxi', runway: '09' });
    if (!p.ok) return;
    const r = g.issue(p.command);
    expect(r.ok).toBe(true);
    expect(r.message).toMatch(/runway 09, taxi/);
    expect(d.runway.name).toBe('09');
    expect(runUntil(g, () => d.waitReason === 'holdingPoint', 1500)).toBe(true);
    expect(g.over).toBeNull();
  });

  it('typed: "runway 9, taxi" is understood, and the radio box suggests it', () => {
    const g = quietGame('san-santa-ana', EASTERLY);
    const d = atHoldingPoint(g, 'tailwindNo');
    planChange(g);
    const p = parseCommand(`${d.callsign} runway 9 taxi`, g);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.command).toMatchObject({ kind: 'taxi', runway: '09' });
    expect(suggest(`${d.callsign} runway`, g).some((s) => s.label === 'runway 09, taxi' && s.hint === 'requested')).toBe(true);
    expect(g.issue(p.command).ok).toBe(true);
    expect(d.runway.name).toBe('09');
  });

  it('without a runway change nothing changes: no re-taxi at the holding point', () => {
    const g = quietGame('san-day');
    const d = atHoldingPoint(g);
    expect(g.departureRunwayOptions(d)).toEqual([]);
    expect(g.available(d)).not.toContain('taxi');
  });
});
