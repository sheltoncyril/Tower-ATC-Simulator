import { describe, expect, it } from 'vitest';
import { SnapDecoder, SnapEncoder } from '../src/net/delta';
import { Game, type GameSnapshot } from '../src/sim/game';
import { levelById } from '../src/sim/levels';
import { botTick } from './bot';

/** Run a busy level for `seconds`, sending 10 snapshots a second both ways; returns byte counts. */
function run(level: string, seconds: number) {
  const host = new Game(levelById(level), 77);
  const guest = new Game(levelById(level), 1);
  const enc = new SnapEncoder();
  const dec = new SnapDecoder();
  let sent = 0;
  let full = 0;
  let delta = 0;
  let maxDelta = 0;
  const decoded: { snap: GameSnapshot; json: string }[] = [];
  for (let i = 0; i < seconds * 10; i++) {
    if (i % 10 === 0) botTick(host);
    host.advance(0.1);
    const s = host.snapshot(sent);
    sent = host.log.length;
    const f = JSON.stringify({ t: 'snap', s, w: i * 100 });
    const d = JSON.stringify({ t: 'snapd', d: enc.encode(s), w: i * 100 });
    full += f.length;
    delta += d.length;
    maxDelta = Math.max(maxDelta, d.length);
    const snap = dec.decode(JSON.parse(d).d);
    if (i % 50 === 0) decoded.push({ snap, json: JSON.stringify(snap) });
    guest.applySnapshot(snap);
  }
  return { host, guest, full, delta, maxDelta, decoded, n: seconds * 10 };
}

describe('compact snapshots', () => {
  // One five-minute busy shift serves the first two tests (it takes a few seconds under coverage).
  let busy: ReturnType<typeof run> | undefined;
  const storm = () => (busy ??= run('lga-storm', 300));

  it('the guest mirrors the host exactly through deltas', { timeout: 30_000 }, () => {
    const { host, guest } = storm();
    expect(guest.score).toBe(host.score);
    expect(guest.log.map((m) => m.text)).toEqual(host.log.map((m) => m.text));
    expect(guest.metar).toBe(host.metar);
    expect(guest.aircraft.map((a) => a.callsign)).toEqual(host.aircraft.map((a) => a.callsign));
    for (const a of host.aircraft) {
      const b = guest.byCallsign(a.callsign)!;
      expect(guest.statusText(b)).toBe(host.statusText(a));
      expect(guest.available(b)).toEqual(host.available(a));
      expect(Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y)).toBeLessThan(0.01);
      expect(b.runway.name).toBe(a.runway.name);
      // Fields the host has cleared are cleared on the guest too.
      for (const k of Object.keys(b)) if (k !== 'wake' && (a as unknown as Record<string, unknown>)[k] === undefined) expect(k).toBe('(none)');
    }
  });

  it('is several times smaller than full snapshots', { timeout: 30_000 }, () => {
    const { full, delta, maxDelta, n } = storm();
    // Busy storm level: about 6.5 KB a snapshot sent whole.
    expect(delta / full).toBeLessThan(0.25);
    // Per hour of play at 10 a second.
    const mbPerHour = ((delta / n) * 10 * 3600) / 1e6;
    expect(mbPerHour).toBeLessThan(60);
    expect(maxDelta).toBeLessThan(16_000);
  });

  it('never changes a snapshot it already handed out', { timeout: 30_000 }, () => {
    const { decoded } = run('san-day', 120);
    for (const d of decoded) expect(JSON.stringify(d.snap)).toBe(d.json);
  });

  it('a keyframe repairs a guest copy that went wrong', { timeout: 30_000 }, () => {
    const host = new Game(levelById('lga-storm'), 5);
    const enc = new SnapEncoder();
    const dec = new SnapDecoder();
    let sent = 0;
    let snap: GameSnapshot | undefined;
    for (let i = 0; i < 1200; i++) {
      if (i % 10 === 0) botTick(host);
      host.advance(0.1);
      const s = host.snapshot(sent);
      sent = host.log.length;
      const d = JSON.parse(JSON.stringify(enc.encode(s, i === 1199)));
      // Lose a stretch of deltas: something no reliable channel should do, but a bug might.
      if (i >= 400 && i < 900) continue;
      snap = dec.decode(d);
    }
    // Only the keyframe at the end brings the guest's copy back in line with the host.
    const want = JSON.parse(JSON.stringify(host.snapshot(sent)));
    expect(snap!.aircraft.map((a) => a.callsign)).toEqual(want.aircraft.map((a: { callsign: string }) => a.callsign));
    for (const [i, a] of snap!.aircraft.entries()) {
      const b = want.aircraft[i];
      expect(Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y)).toBeLessThan(0.01);
      expect(a.phase).toBe(b.phase);
      expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());
    }
    expect(snap!.score).toBe(want.score);
  });
});
