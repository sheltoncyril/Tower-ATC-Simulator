import type { AircraftSnapshot, Game, GameSnapshot } from '../sim/game';
import { hdgDiff, normHdg } from '../sim/geom';

/**
 * Smooth playback of the host's snapshots on the guest.
 *
 * The host sends about twenty snapshots a second, each stamped with the host's own clock. Drawing
 * each one the moment it lands makes traffic step and stutter, worse over a relay, where packets
 * arrive in uneven bunches. So the guest plays the host's game back a little in the past: it
 * holds snapshots in a short jitter buffer, applies each one (radio, scores, phases) when the
 * playback clock reaches it, and between two snapshots slides aircraft smoothly from one to the
 * next. The delay adapts: one snapshot interval plus however uneven arrivals have been lately.
 * When the buffer runs dry, aircraft coast on their last velocity for a moment instead of freezing.
 *
 * The host stays authoritative: this changes only where the guest draws things between snapshots.
 */

interface Timed {
  s: GameSnapshot;
  /** Host clock when sent, ms. */
  w: number;
}

/** How many recent arrivals to judge the link's delay and jitter by (about 3 s at 20 Hz). */
const WINDOW = 60;
/** Never play back closer than this to the newest snapshot, or later than this behind it, ms. */
const MIN_DELAY = 60;
const MAX_DELAY = 600;
/** How long aircraft keep moving on their own when snapshots stop arriving, ms. */
const MAX_COAST = 250;
/** A move bigger than this between snapshots is a jump (a new slot, a reset), not motion, metres. */
const JUMP = 3000;

export class SnapBuffer {
  private queue: Timed[] = [];
  private cur: Timed | null = null;
  private prev: Timed | null = null;
  /** host clock − guest clock at each arrival: the largest is the least delayed packet. */
  private offsets: number[] = [];
  private gaps: number[] = [];
  private lastW = -Infinity;
  /** The playback delay now in use, ms (eases towards the target so playback never lurches). */
  delay = 150;

  /** A snapshot arrived: `w` is the host's send time, `recv` the guest's arrival time (ms). */
  push(s: GameSnapshot, w: number, recv: number): void {
    if (w <= this.lastW) return; // the channel is ordered; a stale stamp means a restarted host
    if (Number.isFinite(this.lastW)) this.gaps.push(w - this.lastW);
    this.lastW = w;
    this.offsets.push(w - recv);
    if (this.offsets.length > WINDOW) this.offsets.shift();
    if (this.gaps.length > WINDOW) this.gaps.shift();
    this.queue.push({ s, w });
  }

  /** Forget what the link's timing looked like (after it dropped and came back); keep the snapshots. */
  resetTiming(): void {
    this.offsets = [];
    this.gaps = [];
  }

  /** Snapshots received but not yet played. */
  get pending(): number {
    return this.queue.length;
  }

  /** The delay the link calls for: one send interval plus the recent spread of arrival delays. */
  targetDelay(): number {
    if (this.offsets.length < 2) return this.delay;
    const gap = median(this.gaps);
    const spread = Math.max(...this.offsets) - Math.min(...this.offsets);
    return clamp(gap + spread + 20, MIN_DELAY, MAX_DELAY);
  }

  /** Bring `g` to the moment the guest should show at guest time `now` (ms). */
  step(g: Game, now: number, dtMs: number): void {
    if (!this.offsets.length) return;
    // Ease the delay: a sudden change would fast-forward or rewind the picture.
    const target = this.targetDelay();
    const k = Math.min(1, dtMs / 1000);
    this.delay += (target - this.delay) * (target > this.delay ? Math.min(1, 4 * k) : k);
    const playW = now + Math.max(...this.offsets) - this.delay;

    // Apply every snapshot that is due, in order: radio messages travel as deltas.
    while (this.queue.length && this.queue[0].w <= playW) {
      this.prev = this.cur;
      this.cur = this.queue.shift()!;
      g.applySnapshot(this.cur.s);
    }
    if (!this.cur) return;

    const next = this.queue[0];
    if (next) {
      const f = clamp((playW - this.cur.w) / (next.w - this.cur.w), 0, 1);
      blend(g, this.cur.s, next.s, f);
    } else if (this.prev && this.cur.w > this.prev.w) {
      // Starved: coast briefly on the last known velocity.
      const ahead = Math.min(MAX_COAST, Math.max(0, playW - this.cur.w));
      blend(g, this.prev.s, this.cur.s, 1 + ahead / (this.cur.w - this.prev.w));
    }
  }
}

/** Set `g`'s clock and moving things to fraction `f` of the way from snapshot `a` to `b` (f > 1 extrapolates). */
function blend(g: Game, a: GameSnapshot, b: GameSnapshot, f: number): void {
  if (b.t < a.t) return;
  // The snapshot the game holds now is `a` (or `b` when coasting): mirror its clock forward.
  g.t = a.t + (b.t - a.t) * f;
  const from = new Map<number, AircraftSnapshot>(a.aircraft.map((x) => [x.id, x]));
  const to = new Map<number, AircraftSnapshot>(b.aircraft.map((x) => [x.id, x]));
  for (const ac of g.aircraft) {
    const p = from.get(ac.id);
    const q = to.get(ac.id);
    if (!p || !q) continue;
    if (Math.hypot(q.pos.x - p.pos.x, q.pos.y - p.pos.y) > JUMP) continue;
    ac.pos = { x: p.pos.x + (q.pos.x - p.pos.x) * f, y: p.pos.y + (q.pos.y - p.pos.y) * f };
    ac.hdg = normHdg(p.hdg + hdgDiff(p.hdg, q.hdg) * Math.min(f, 1));
    ac.alt = Math.max(0, p.alt + (q.alt - p.alt) * f);
    ac.speed = Math.max(0, p.speed + (q.speed - p.speed) * Math.min(f, 1));
  }
  const ia = a.inspection;
  const ib = b.inspection;
  if (g.inspection && ia && ib && Math.hypot(ib.pos.x - ia.pos.x, ib.pos.y - ia.pos.y) < JUMP) {
    g.inspection.pos = { x: ia.pos.x + (ib.pos.x - ia.pos.x) * f, y: ia.pos.y + (ib.pos.y - ia.pos.y) * f };
    g.inspection.hdg = normHdg(ia.hdg + hdgDiff(ia.hdg, ib.hdg) * Math.min(f, 1));
  }
}

function median(xs: number[]): number {
  const s = [...xs].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)] ?? 100;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}
