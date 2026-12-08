import { describe, expect, it } from 'vitest';
import { Game } from '../src/sim/game';
import { parseCommand } from '../src/sim/phraseology';
import { quietGame, quietLevel, runUntil } from './helpers';

/** Regressions from the independent playtest and code review (Dec 8). */

function atHoldingPoint(g: Game) {
  const d = g.spawnDeparture()!;
  g.issue({ callsign: d.callsign, kind: 'taxi' });
  expect(runUntil(g, () => d.waitReason === 'holdingPoint', 900)).toBe(true);
  return d;
}

describe('review fixes', () => {
  it('a dropped-condition readback is cleared when a take-off clearance replaces the condition (no hearback farming)', () => {
    const g = quietGame('lgw-summer', { readbackErrorChance: 1 });
    const d = atHoldingPoint(g);
    g.spawnArrival({ dist: 6000, force: true });
    g.issue({ callsign: d.callsign, kind: 'lineUpBehind' });
    expect(d.readbackError?.kind).toBe('condition');
    g.issue({ callsign: d.callsign, kind: 'clearTakeoff' });
    expect(d.readbackError ?? null).toBeNull();
    expect(g.available(d)).not.toContain('correctReadback');
  });

  it('multiplayer guests drop fields the host reset to undefined', () => {
    const host = quietGame('san-day');
    const guest = new Game(quietLevel('san-day'), 1);
    const d = host.spawnDeparture()!;
    guest.applySnapshot(JSON.parse(JSON.stringify(host.snapshot())));
    expect(guest.byCallsign(d.callsign)!.waitReason).toBe('stand');
    host.issue({ callsign: d.callsign, kind: 'taxi' });
    runUntil(host, () => d.phase === 'taxi' && d.waitReason === undefined, 30);
    guest.applySnapshot(JSON.parse(JSON.stringify(host.snapshot())));
    expect(guest.byCallsign(d.callsign)!.waitReason).toBeUndefined();
    expect(guest.available(guest.byCallsign(d.callsign)!)).toEqual(host.available(d));
  });

  it('snapshots (replay frames) do not share nested taxi state with the live game', () => {
    const g = quietGame('san-day');
    const d = g.spawnDeparture()!;
    d.expedite = { mode: 'taxi', moved: false } as typeof d.expedite;
    const snap = g.snapshot();
    d.expedite!.moved = true;
    expect(snap.aircraft[0].expedite?.moved).toBe(false);
  });

  it('a callsign that is not on frequency is not sent to the selected aircraft', () => {
    const g = quietGame('lgw-summer');
    const a = g.spawnArrival({ dist: 5000, force: true })!;
    for (const text of ['BAW999 cleared to land runway 26L', 'EZY 12 taxi', 'Speedbird 12 go around']) {
      const r = parseCommand(text, g, a.callsign);
      expect(r.ok, text).toBe(false);
    }
    // Instructions with no callsign still go to the selected aircraft.
    const ok = parseCommand('cleared to land', g, a.callsign);
    expect(ok.ok && ok.command.callsign).toBe(a.callsign);
  });

  it('"line up and wait, caution wake turbulence behind ..." is a plain line-up, not a conditional', () => {
    const g = quietGame('san-day');
    const d = atHoldingPoint(g);
    const r = parseCommand(`${d.callsign} runway 27 line up and wait caution wake turbulence behind departing boeing 757`, g);
    expect(r.ok && r.command.kind).toBe('lineUp');
  });

  it('a departure taxi clearance for the wrong runway gets "say again the runway"', () => {
    const g = quietGame('san-day');
    const d = g.spawnDeparture()!;
    const r = g.issue({ callsign: d.callsign, kind: 'taxi', runway: d.runway.name === '27' ? '09' : '27' });
    expect(r.ok).toBe(false);
    expect(d.phase).toBe('holding');
    const crossing = parseCommand(`${d.callsign} runway ${d.runway.name} taxi via B cross runway 09`, g);
    expect(crossing.ok && crossing.command.runway).toBe(d.runway.name);
  });
});

describe('determinism', () => {
  it('readback errors draw from their own random stream: the controller’s calls never change the traffic that follows', () => {
    const make = () => quietGame('san-day', { readbackErrorChance: 0.5 });
    const a = make();
    const b = make();
    const arrA = a.spawnArrival({ dist: 9000, force: true })!;
    b.spawnArrival({ dist: 9000, force: true });
    // Only game A talks to its arrival (each landing clearance may roll a readback error).
    for (let i = 0; i < 5; i++) {
      a.issue({ callsign: arrA.callsign, kind: 'clearLand' });
      arrA.landingCleared = false;
      arrA.readbackError = null;
    }
    expect(a.spawnDeparture()!.callsign).toBe(b.spawnDeparture()!.callsign);
  });
});
