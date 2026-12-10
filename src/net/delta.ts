import type { AircraftSnapshot, GameSnapshot } from '../sim/game';

/**
 * Compact multiplayer snapshots: the host sends only what changed since the snapshot it last sent.
 *
 * A full snapshot of a busy airport is about 6.5 KB of JSON, but between two snapshots a tenth of
 * a second apart almost everything is the same: an aircraft's callsign, type, route and stand do
 * not change, only its position, heading, speed and a few timers. So the encoder remembers what it
 * last sent, field by field, and sends a field again only when its value changed. Numbers are
 * rounded first (centimetres, hundredths of a degree), which also stops tiny float noise from
 * counting as a change. The data channel is reliable and ordered, so every delta arrives, in order,
 * and the decoder rebuilds the full snapshot exactly as the encoder saw it.
 *
 * Both ends must start fresh together: one encoder and one decoder per connection.
 *
 * Deltas never accumulate: a changed field is sent whole (a position, not a movement), so nothing can
 * drift. Still, as a safety net against any bug, the host sends a keyframe (the whole snapshot, `k`)
 * every few seconds, and the decoder replaces everything it holds with it.
 */

export interface SnapDelta {
  /** A keyframe: the whole snapshot. The decoder drops everything it had first. */
  k?: true;
  /** Changed top-level fields (everything but aircraft). */
  g: Record<string, unknown>;
  /** Aircraft ids, in the host's order. Left out when unchanged. */
  ids?: number[];
  /** Per aircraft id: changed fields, and fields that no longer exist. */
  a: Record<number, { s?: Record<string, unknown>; d?: string[] }>;
}

/** Round a number to what a guest can see: 2 decimals, or 4 below 1 (fractions such as progress). */
function round(v: number): number {
  if (Number.isInteger(v) || !Number.isFinite(v)) return v;
  const k = Math.abs(v) < 1 ? 1e4 : 1e2;
  return Math.round(v * k) / k;
}

/** JSON text of a value, numbers rounded. Used as the "has it changed" key and as the value sent. */
function enc(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (typeof x === 'number' ? round(x) : x)) ?? 'null';
}

/** Fields that already travel as deltas, or that the decoder handles itself. */
const ALWAYS = new Set(['log', 'logFrom']);

export class SnapEncoder {
  private top = new Map<string, string>();
  private ac = new Map<number, Map<string, string>>();
  private ids = '';

  /** `keyframe`: send everything, as if the guest held nothing. */
  encode(s: GameSnapshot, keyframe = false): SnapDelta {
    if (keyframe) {
      this.top.clear();
      this.ac.clear();
      this.ids = '';
    }
    const out: SnapDelta = keyframe ? { k: true, g: {}, a: {} } : { g: {}, a: {} };
    for (const [k, v] of Object.entries(s)) {
      if (k === 'aircraft') continue;
      const e = enc(v);
      if (ALWAYS.has(k) || this.top.get(k) !== e) {
        out.g[k] = JSON.parse(e);
        this.top.set(k, e);
      }
    }
    const ids = s.aircraft.map((a) => a.id);
    const idKey = ids.join(',');
    if (idKey !== this.ids) {
      out.ids = ids;
      this.ids = idKey;
    }
    const live = new Set(ids);
    for (const id of [...this.ac.keys()]) if (!live.has(id)) this.ac.delete(id);
    for (const a of s.aircraft) {
      const prev = this.ac.get(a.id) ?? new Map<string, string>();
      this.ac.set(a.id, prev);
      const set: Record<string, unknown> = {};
      const del: string[] = [];
      let n = 0;
      for (const [k, v] of Object.entries(a)) {
        if (v === undefined) continue;
        const e = enc(v);
        if (prev.get(k) !== e) {
          set[k] = JSON.parse(e);
          prev.set(k, e);
          n++;
        }
      }
      for (const k of [...prev.keys()]) {
        if ((a as unknown as Record<string, unknown>)[k] === undefined) {
          del.push(k);
          prev.delete(k);
        }
      }
      if (n || del.length) out.a[a.id] = { ...(n ? { s: set } : {}), ...(del.length ? { d: del } : {}) };
    }
    return out;
  }
}

export class SnapDecoder {
  private top: Record<string, unknown> = {};
  private ac = new Map<number, Record<string, unknown>>();
  private ids: number[] = [];

  /** Rebuild the full snapshot. Each call returns new objects, so earlier snapshots stay as they were. */
  decode(d: SnapDelta): GameSnapshot {
    if (d.k) {
      this.top = {};
      this.ac.clear();
    }
    Object.assign(this.top, d.g);
    if (d.ids) {
      this.ids = d.ids;
      const live = new Set(d.ids);
      for (const id of [...this.ac.keys()]) if (!live.has(id)) this.ac.delete(id);
    }
    for (const [key, ch] of Object.entries(d.a)) {
      const id = Number(key);
      const cur = { ...(this.ac.get(id) ?? {}), ...(ch.s ?? {}) };
      for (const k of ch.d ?? []) delete cur[k];
      this.ac.set(id, cur);
    }
    const aircraft = this.ids.map((id) => ({ ...this.ac.get(id) }) as unknown as AircraftSnapshot);
    // Radio log entries arrive only once: never hand the same list to two snapshots.
    return { ...this.top, log: d.g.log ?? [], aircraft } as GameSnapshot;
  }
}
