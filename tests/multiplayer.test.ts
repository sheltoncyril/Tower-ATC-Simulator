import { describe, expect, it } from 'vitest';
import { Game } from '../src/sim/game';
import { levelById } from '../src/sim/levels';
import { positionFor, roleCan } from '../src/sim/roles';
import { botTick } from './bot';
import { quietGame, runUntil } from './helpers';

describe('controller positions', () => {
  it('Ground taxis, Tower owns the runways', () => {
    expect(roleCan('ground', 'taxi')).toBe(true);
    expect(roleCan('ground', 'holdPosition')).toBe(true);
    expect(roleCan('ground', 'clearLand')).toBe(false);
    expect(roleCan('ground', 'cross')).toBe(false);
    expect(roleCan('tower', 'cross')).toBe(true);
    expect(roleCan('tower', 'clearTakeoff')).toBe(true);
    expect(roleCan('tower', 'taxi')).toBe(false);
    expect(roleCan('solo', 'taxi') && roleCan('solo', 'clearLand')).toBe(true);
  });

  it('the game refuses a command from the wrong position', () => {
    const g = quietGame();
    const dep = g.spawnDeparture()!;
    const r = g.issue({ callsign: dep.callsign, kind: 'taxi' }, 'tower');
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Ground's job/);
    expect(g.issue({ callsign: dep.callsign, kind: 'taxi' }, 'ground').ok).toBe(true);
    expect(g.log.some((m) => m.who === 'atc' && m.by === 'ground')).toBe(true);
  });

  it('aircraft move from Ground to Tower at the holding point', () => {
    const g = quietGame();
    const dep = g.spawnDeparture()!;
    expect(positionFor(g, dep)).toBe('ground');
    g.issue({ callsign: dep.callsign, kind: 'taxi' });
    expect(runUntil(g, () => dep.waitReason === 'holdingPoint', 600)).toBe(true);
    expect(positionFor(g, dep)).toBe('tower');
  });
});

describe('snapshots', () => {
  it('a guest mirror matches the host after a JSON round trip', () => {
    const host = new Game(levelById('lga-storm'), 77);
    const guest = new Game(levelById('lga-storm'), 1);
    let sent = 0;
    for (let i = 0; i < 400; i++) {
      botTick(host);
      host.advance(1);
      if (i % 3 === 0) {
        const snap = JSON.parse(JSON.stringify(host.snapshot(sent)));
        sent = host.log.length;
        guest.applySnapshot(snap);
      }
    }
    guest.applySnapshot(JSON.parse(JSON.stringify(host.snapshot(sent))));
    expect(guest.t).toBe(host.t);
    expect(guest.score).toBe(host.score);
    expect(guest.log.map((m) => m.text)).toEqual(host.log.map((m) => m.text));
    expect(guest.metar).toBe(host.metar);
    expect(guest.aircraft.map((a) => a.callsign)).toEqual(host.aircraft.map((a) => a.callsign));
    for (const a of host.aircraft) {
      const b = guest.byCallsign(a.callsign)!;
      expect(guest.statusText(b)).toBe(host.statusText(a));
      expect(guest.available(b)).toEqual(host.available(a));
      expect(b.type.wake).toBe(a.type.wake);
      expect(b.runway.name).toBe(a.runway.name);
    }
  });
});
