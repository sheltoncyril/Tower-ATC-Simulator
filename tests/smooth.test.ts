import { describe, expect, it } from 'vitest';
import { SnapBuffer } from '../src/net/smooth';
import { Game, type GameSnapshot } from '../src/sim/game';
import { levelById } from '../src/sim/levels';
import { botTick } from './bot';

/** A deterministic pseudo-random source, so a flaky network is the same flaky network each run. */
function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

interface Packet {
  s: GameSnapshot;
  w: number;
  recv: number;
}

/** Host at 10 snapshots a second; the link adds 40 ms plus up to `jitter` ms, in order, like a reliable channel. */
function hostRun(seconds: number, jitter: number, seed = 5): { host: Game; packets: Packet[] } {
  const host = new Game(levelById('san-day'), 11);
  const rand = rng(seed);
  const packets: Packet[] = [];
  let sent = 0;
  let lastRecv = 0;
  for (let w = 0; w <= seconds * 1000; w += 100) {
    botTick(host);
    host.advance(0.1);
    const s = JSON.parse(JSON.stringify(host.snapshot(sent))) as GameSnapshot;
    sent = host.log.length;
    lastRecv = Math.max(lastRecv, w + 40 + rand() * jitter);
    packets.push({ s, w: w + 5000, recv: lastRecv });
  }
  return { host, packets };
}

/** Play the packets on a guest at 60 frames a second; returns each moving aircraft's per-frame step sizes. */
function guestRun(packets: Packet[], smooth: boolean, until: number): { guest: Game; steps: number[] } {
  const guest = new Game(levelById('san-day'), 1);
  const buf = new SnapBuffer();
  const steps: number[] = [];
  let last = new Map<number, { x: number; y: number }>();
  let i = 0;
  for (let now = 0; now <= until; now += 1000 / 60) {
    while (i < packets.length && packets[i].recv <= now) {
      const p = packets[i++];
      if (smooth) buf.push(p.s, p.w, p.recv);
      else guest.applySnapshot(p.s);
    }
    if (smooth) buf.step(guest, now, 1000 / 60);
    const pos = new Map(guest.aircraft.map((a) => [a.id, { ...a.pos }]));
    for (const a of guest.aircraft) {
      const before = last.get(a.id);
      if (before && a.alt > 50 && a.speed > 30) steps.push(Math.hypot(a.pos.x - before.x, a.pos.y - before.y));
    }
    last = pos;
  }
  return { guest, steps };
}

describe('smooth snapshot playback', () => {
  it('moves airborne traffic a little every frame instead of in jumps', () => {
    const { packets } = hostRun(120, 120);
    const naive = guestRun(packets, false, 121_000).steps;
    const smooth = guestRun(packets, true, 121_000).steps;
    const still = (xs: number[]) => xs.filter((d) => d < 0.01).length / xs.length;
    // Mirroring snapshots as they land leaves most frames frozen and the rest leaping.
    expect(still(naive)).toBeGreaterThan(0.6);
    // Played back, airborne traffic moves on nearly every frame, by a steady amount.
    expect(still(smooth)).toBeLessThan(0.05);
    expect(Math.max(...smooth)).toBeLessThan(Math.max(...naive) / 2);
  });

  it('ends exactly in step with the host: every radio call, in order', () => {
    const { host, packets } = hostRun(90, 200);
    const { guest } = guestRun(packets, true, 93_000);
    expect(guest.log.map((m) => m.text)).toEqual(host.log.map((m) => m.text));
    expect(guest.score).toBe(host.score);
    // Once the host goes quiet the guest coasts at most a quarter second past its last snapshot.
    expect(guest.t - host.t).toBeGreaterThanOrEqual(0);
    expect(guest.t - host.t).toBeLessThanOrEqual(0.25 + 1e-9);
    expect(guest.aircraft.map((a) => a.callsign)).toEqual(host.aircraft.map((a) => a.callsign));
  });

  it('waits longer on an uneven link, and not much on a steady one', () => {
    const steady = new SnapBuffer();
    const rough = new SnapBuffer();
    const rand = rng(3);
    const s = new Game(levelById('san-day'), 1).snapshot();
    let roughRecv = 0;
    for (let w = 0; w < 4000; w += 100) {
      steady.push(s, w, w + 30);
      roughRecv = Math.max(roughRecv, w + 30 + rand() * 250);
      rough.push(s, w, roughRecv);
    }
    expect(steady.targetDelay()).toBeLessThan(140);
    expect(rough.targetDelay()).toBeGreaterThan(250);
  });

  it('coasts briefly when snapshots stop, then holds still', () => {
    const { packets } = hostRun(30, 0);
    const guest = new Game(levelById('san-day'), 1);
    const buf = new SnapBuffer();
    // Deliver everything up to 20 s, then the link goes quiet.
    const cut = packets.filter((p) => p.w <= 5000 + 20_000);
    for (const p of cut) buf.push(p.s, p.w, p.recv);
    const lastT = cut[cut.length - 1].s.t;
    buf.step(guest, cut[cut.length - 1].recv + 2000, 16);
    for (let k = 0; k < 120; k++) buf.step(guest, cut[cut.length - 1].recv + 2000 + k * 16, 16);
    expect(guest.t).toBeGreaterThan(lastT);
    expect(guest.t).toBeLessThanOrEqual(lastT + 0.25 + 1e-9);
  });
});
