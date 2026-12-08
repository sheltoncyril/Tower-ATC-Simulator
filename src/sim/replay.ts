import { Game, type GameSnapshot } from './game';

/** One recorded moment: the game state without the radio log, plus how long the log was then. */
export interface ReplayFrame {
  snap: GameSnapshot;
  logLen: number;
}

/**
 * Records the last couple of minutes of a shift so the player can watch what
 * led up to an incident. It reuses the multiplayer snapshot format, so a
 * replay is just a guest-style mirror fed from a recording instead of a peer.
 */
export class ReplayRecorder {
  readonly frames: ReplayFrame[] = [];
  private lastT = -Infinity;

  constructor(
    /** Seconds of sim time between frames. */
    readonly interval = 0.5,
    /** Seconds of sim time kept. */
    readonly keep = 120,
  ) {}

  /** Call after the sim advances; stores a frame when one is due (and always the final moment). */
  record(g: Game): void {
    const final = !!(g.over || g.won);
    if (g.t - this.lastT < this.interval && !final) return;
    if (final && this.frames.length && this.frames[this.frames.length - 1].snap.t === g.t) return;
    this.lastT = g.t;
    this.frames.push({ snap: g.snapshot(g.log.length), logLen: g.log.length });
    let drop = 0;
    while (drop < this.frames.length - 1 && g.t - this.frames[drop].snap.t > this.keep) drop++;
    if (drop) this.frames.splice(0, drop);
  }

  get start(): number {
    return this.frames[0]?.snap.t ?? 0;
  }

  get end(): number {
    return this.frames[this.frames.length - 1]?.snap.t ?? 0;
  }
}

/** Plays a recording back into a mirror game that the normal renderer can draw. */
export class ReplayPlayer {
  readonly mirror: Game;
  /** Playback position, in sim seconds. */
  t: number;

  constructor(
    readonly source: Game,
    readonly frames: ReplayFrame[],
  ) {
    if (!frames.length) throw new Error('nothing recorded');
    this.mirror = new Game(source.level, 1);
    this.mirror.aircraft = [];
    this.t = frames[0].snap.t;
    this.seek(this.t);
  }

  get start(): number {
    return this.frames[0].snap.t;
  }

  get end(): number {
    return this.frames[this.frames.length - 1].snap.t;
  }

  get done(): boolean {
    return this.t >= this.end;
  }

  /** Move playback forward by `dt` sim seconds (stops at the end). */
  advance(dt: number): void {
    this.seek(this.t + dt);
  }

  /** Show the moment `t`, interpolating aircraft between the frames on either side. */
  seek(t: number): void {
    this.t = Math.max(this.start, Math.min(this.end, t));
    let i = 0;
    // Frames are few hundred at most; a linear scan from the back is plenty.
    for (let k = this.frames.length - 1; k >= 0; k--) {
      if (this.frames[k].snap.t <= this.t) {
        i = k;
        break;
      }
    }
    const a = this.frames[i];
    const b = this.frames[i + 1];
    const m = this.mirror;
    m.applySnapshot(a.snap);
    m.log = this.source.log.slice(0, a.logLen);
    if (b && b.snap.t > a.snap.t) {
      const f = (this.t - a.snap.t) / (b.snap.t - a.snap.t);
      const next = new Map(b.snap.aircraft.map((x) => [x.id, x]));
      for (const ac of m.aircraft) {
        const n = next.get(ac.id);
        if (!n) continue;
        ac.pos = { x: lerp(ac.pos.x, n.pos.x, f), y: lerp(ac.pos.y, n.pos.y, f) };
        ac.alt = lerp(ac.alt, n.alt, f);
        ac.speed = lerp(ac.speed, n.speed, f);
        ac.hdg = lerpDeg(ac.hdg, n.hdg, f);
      }
      m.t = this.t;
    }
  }
}

const lerp = (a: number, b: number, f: number) => a + (b - a) * f;

/** Interpolate compass headings the short way round. */
export function lerpDeg(a: number, b: number, f: number): number {
  const d = ((((b - a) % 360) + 540) % 360) - 180;
  return (a + d * f + 360) % 360;
}
