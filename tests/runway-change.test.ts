import { describe, expect, it } from 'vitest';
import { type Aircraft, Game, RUNWAY_CHANGE_TAILWIND } from '../src/sim/game';
import { quietGame, quietLevel, runUntil } from './helpers';

/**
 * Runway change on a wind shift (FAA JO 7110.65 3-5-1: use the runway most nearly aligned with a
 * wind of 5 kt or more; tailwind takes precedence over capacity). San Diego 27 -> 9 (Santa Ana).
 */

const EASTERLY = { weatherChanges: [{ at: 1, over: 1, windDir: 90, windKt: 10 }] };

function toHoldingPoint(g: Game, d: Aircraft): void {
  g.issue({ callsign: d.callsign, kind: 'taxi' });
  expect(runUntil(g, () => d.waitReason === 'holdingPoint', 900)).toBe(true);
}

describe('runway change on a wind shift (7110.65 3-5-1)', () => {
  it('nothing changes while the tailwind is 5 kt or less', () => {
    const g = quietGame('san-santa-ana', { weatherChanges: [{ at: 1, over: 1, windDir: 90, windKt: RUNWAY_CHANGE_TAILWIND }] });
    runUntil(g, () => false, 60);
    expect(g.tailwindNow()).toBeLessThanOrEqual(RUNWAY_CHANGE_TAILWIND);
    expect(g.runwayChange).toBeNull();
  });

  it('a tailwind above 5 kt plans the change: approach holds arrivals for the old runway', () => {
    const g = quietGame('san-santa-ana', EASTERLY);
    const atStand = g.spawnDeparture()!;
    runUntil(g, () => !!g.runwayChange, 120);
    expect(g.tailwindNow()).toBeGreaterThan(RUNWAY_CHANGE_TAILWIND);
    expect(g.runwayChange?.state).toBe('planned');
    expect(g.log.some((m) => m.who === 'sys' && /Runway change to land 09/.test(m.text))).toBe(true);
    // Not yet taxied: expects the new runway.
    expect(atStand.runway.name).toBe('09');
  });

  it('traffic already using 27 finishes on 27, then the change completes', () => {
    const g = quietGame('san-santa-ana', EASTERLY);
    const dep = g.spawnDeparture()!;
    toHoldingPoint(g, dep);
    expect(dep.runway.name).toBe('27');
    const arr = g.spawnArrival({ dist: 5000, force: true })!;
    runUntil(g, () => g.runwayChange?.state === 'planned', 60);
    expect(g.runwayChange?.state).toBe('planned');
    // The arrival lands on 27 and the departure still leaves from 27.
    g.issue({ callsign: arr.callsign, kind: 'clearLand' });
    expect(runUntil(g, () => arr.phase === 'taxi' || arr.phase === 'holding', 200)).toBe(true);
    expect(arr.runway.name).toBe('27');
    expect(g.runwayChange?.state).toBe('planned');
    g.issue({ callsign: dep.callsign, kind: 'clearTakeoff' });
    expect(runUntil(g, () => g.runwayChange?.state === 'done', 200)).toBe(true);
    expect(g.over).toBeNull();
    expect(g.arrEnd.name).toBe('09');
    expect(g.depEnd.name).toBe('09');
    expect(g.activeName.get(g.arrRunway.id)).toBe('09');
    // New arrivals come to 09.
    const next = g.spawnArrival({ dist: 9000, force: true })!;
    expect(next.runway.name).toBe('09');
  });

  it('a departure for the new runway may not line up or take off before the change is complete', () => {
    const g = quietGame('san-santa-ana', EASTERLY);
    // A departure taxiing for 27 before the wind swings keeps the old runway busy.
    const old = g.spawnDeparture()!;
    g.issue({ callsign: old.callsign, kind: 'taxi' });
    runUntil(g, () => !!g.runwayChange, 120);
    expect(old.runway.name).toBe('27');
    const d = g.spawnDeparture()!;
    expect(d.runway.name).toBe('09');
    toHoldingPoint(g, d);
    expect(g.runwayChange?.state).toBe('planned');
    for (const kind of ['lineUp', 'clearTakeoff'] as const) {
      const r = g.issue({ callsign: d.callsign, kind });
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/not in use yet/);
    }
    expect(d.phase).toBe('holding');
  });

  it('the ATIS letter changes with the runway, and departures fly the new heading', () => {
    const g = quietGame('san-santa-ana', EASTERLY);
    runUntil(g, () => !!g.runwayChange, 120);
    const before = g.wx.atisIndex;
    expect(runUntil(g, () => g.runwayChange?.state === 'done', 30)).toBe(true);
    expect(g.wx.atisIndex).toBeGreaterThan(before);
    const d = g.spawnDeparture()!;
    toHoldingPoint(g, d);
    g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    expect(runUntil(g, () => d.alt > 300, 200)).toBe(true);
    expect(d.targetHdg).toBe(95);
  });

  it('a multiplayer guest follows the new configuration', () => {
    const host = quietGame('san-santa-ana', EASTERLY);
    runUntil(host, () => host.runwayChange?.state === 'done', 200);
    const guest = new Game(quietLevel('san-santa-ana'), 1);
    guest.applySnapshot(JSON.parse(JSON.stringify(host.snapshot())));
    expect(guest.arrEnd.name).toBe('09');
    expect(guest.runwayChange?.state).toBe('done');
  });
});
