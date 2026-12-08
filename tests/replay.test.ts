import { describe, expect, it } from 'vitest';
import { Game } from '../src/sim/game';
import { levelById } from '../src/sim/levels';
import { lerpDeg, ReplayPlayer, ReplayRecorder } from '../src/sim/replay';
import { botTick } from './bot';

function recorded(seconds: number): { g: Game; rec: ReplayRecorder } {
  const g = new Game(levelById('san-day'));
  const rec = new ReplayRecorder(0.5, 60);
  while (g.t < seconds && !g.over && !g.won) {
    botTick(g);
    g.step(0.1);
    rec.record(g);
  }
  return { g, rec };
}

describe('replay', () => {
  it('keeps only the last stretch of the shift', () => {
    const { rec } = recorded(200);
    expect(rec.frames.length).toBeLessThanOrEqual(122);
    expect(rec.end - rec.start).toBeGreaterThan(55);
    expect(rec.end - rec.start).toBeLessThanOrEqual(60.1);
  });

  it('plays back positions, radio and score as they were', () => {
    const { g, rec } = recorded(150);
    const p = new ReplayPlayer(g, rec.frames);
    expect(p.mirror.t).toBeCloseTo(rec.start, 5);
    const mid = rec.frames[Math.floor(rec.frames.length / 2)];
    p.seek(mid.snap.t);
    expect(p.mirror.log.length).toBe(mid.logLen);
    expect(p.mirror.score).toBe(mid.snap.score);
    expect(p.mirror.aircraft.map((a) => a.callsign)).toEqual(mid.snap.aircraft.map((a) => a.callsign));
    for (const a of p.mirror.aircraft) {
      const s = mid.snap.aircraft.find((x) => x.id === a.id)!;
      expect(a.pos.x).toBeCloseTo(s.pos.x, 5);
    }
    p.advance(1e6);
    expect(p.done).toBe(true);
    expect(p.mirror.log.length).toBe(g.log.length);
    // The source game is untouched by playback.
    expect(g.t).toBeGreaterThanOrEqual(p.end);
  });

  it('interpolates between frames', () => {
    const { g, rec } = recorded(120);
    const p = new ReplayPlayer(g, rec.frames);
    const [a, b] = rec.frames.slice(-3);
    p.seek((a.snap.t + b.snap.t) / 2);
    const moving = p.mirror.aircraft.find((x) => {
      const pa = a.snap.aircraft.find((y) => y.id === x.id);
      const pb = b.snap.aircraft.find((y) => y.id === x.id);
      return pa && pb && Math.abs(pa.pos.x - pb.pos.x) > 1;
    });
    if (moving) {
      const pa = a.snap.aircraft.find((y) => y.id === moving.id)!;
      const pb = b.snap.aircraft.find((y) => y.id === moving.id)!;
      expect(moving.pos.x).toBeCloseTo((pa.pos.x + pb.pos.x) / 2, 3);
    }
  });

  it('always records the final moment of a shift', () => {
    const g = new Game(levelById('san-day'));
    const rec = new ReplayRecorder(5, 60);
    g.step(0.1);
    rec.record(g);
    g.step(0.1);
    g.over = { reason: 'test', detail: 'test', callsigns: [] };
    rec.record(g);
    rec.record(g);
    expect(rec.frames.length).toBe(2);
    expect(rec.frames[1].snap.over).toBeTruthy();
  });

  it('turns the short way round', () => {
    expect(lerpDeg(350, 10, 0.5)).toBeCloseTo(0, 5);
    expect(lerpDeg(10, 350, 0.25)).toBeCloseTo(5, 5);
    expect(lerpDeg(90, 180, 0.5)).toBeCloseTo(135, 5);
  });

  it('refuses an empty recording', () => {
    expect(() => new ReplayPlayer(new Game(levelById('san-day')), [])).toThrow();
  });
});
