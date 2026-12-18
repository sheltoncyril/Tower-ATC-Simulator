import type { Airport, Edge } from './airport';
import { routeTaxiways } from './airport';
import { AIRLINES } from './fleet';
import type { Aircraft, Command, CommandKind, Game, RadioMsg } from './game';
import { dist, hdgDiff, headingOf, sub } from './geom';
import { onTug } from './pushback';

/*
 * Ground (taxi) instructions beyond the basic taxi clearance. Sources (see docs/RULES.md §5–6):
 *
 * - Hold short of a taxiway / point inside or after a taxi clearance.
 *   FAA JO 7110.65 3-7-2 ¶1 phraseology "VIA (route), HOLD SHORT OF (location)" (example "taxi via
 *   taxiway Alpha, hold short of taxiway Charlie"); 3-7-4 "HOLD SHORT OF/AT (runway number or
 *   specific point)". ICAO Doc 4444 12.3.4.8 / SERA App 1 1.4.8 d) "HOLD SHORT OF (position)",
 *   pilot reply f) "HOLDING SHORT" (ROGER or WILCO is not enough). Read back: FAA 2-4-3 ("Ensure the
 *   read back of hold short instructions, whether a part of taxi instructions or a LAHSO
 *   clearance"); ICAO 4.5.7.5.1 / 4.5.7.5.1.1.
 * - Sequencing. FAA 3-7-2 ¶1 "FOLLOW (traffic) (restrictions as necessary)" and "BEHIND (traffic)".
 *   ICAO Doc 4444 7.6.3.1.1.4 (taxi clearances include "an aircraft to follow or give way to") and
 *   12.3.4.7 / SERA App 1 1.4.7 t) "GIVE WAY TO (description and position of other aircraft)",
 *   u) pilot "GIVING WAY TO (traffic)", x) "FOLLOW (description of other aircraft or vehicle)".
 *   7110.65 has no "give way" wording, so it is never offered at FAA airports; Doc 4444 has no
 *   "behind (traffic)" taxi wording, so that is FAA only.
 * - Expedite. FAA 3-7-2 ¶10 "TAXI WITHOUT DELAY (traffic if necessary)" and "EXIT/PROCEED/CROSS
 *   (runway/taxiway) at (runway/taxiway) WITHOUT DELAY". ICAO 1.4.7 aa) "EXPEDITE TAXI [(reason)]",
 *   bb) pilot "EXPEDITING"; 1.4.9 c) "EXPEDITE CROSSING RUNWAY (number) TRAFFIC (aircraft type)
 *   (distance) KILOMETRES or MILES FINAL".
 * - Resuming. FAA 3-7-2 ¶1 "TAXI/CONTINUE TAXIING/PROCEED VIA (route)". Doc 4444 12.3.4.7 has no
 *   "continue taxi", so at ICAO airports the taxi instruction itself is re-issued.
 *
 * Head-on conflicts. Two aircraft whose remaining routes use the same taxiway in opposite
 * directions would otherwise meet nose to nose. Pilots stop clear of the other aircraft's path,
 * report the traffic and ask for instructions. The controller resolves it with give way / follow /
 * behind (the other aircraft then proceeds) or with "continue taxiing" / a re-issued taxi
 * instruction (the other aircraft then waits for it to pass).
 *
 * Cancelling a sequence. A new instruction replaces the old one: "continue taxiing" (FAA 3-7-2 ¶1)
 * or a re-issued taxi instruction (Doc 4444 12.3.4.7) also ends a follow / give way / behind, so
 * the controller can always get an aircraft moving again.
 *
 * Circular waits. Telling A to give way to B while B is already giving way to (or following, or
 * behind) A would leave both waiting for ever. A pilot who is uncertain of a clearance must ask
 * (14 CFR 91.123(a): "shall immediately request clarification from ATC"; SERA.8015(b)(2): the
 * pilot "shall inform ATC if an air traffic control clearance is not satisfactory"), so the pilot
 * queries it instead of complying and the controller is penalised a little for the conflicting
 * instruction. A circular wait that exists anyway (e.g. from an older saved shift) is reported by
 * the pilots, who ask for instructions; "continue taxiing" / a re-issued taxi resolves it.
 */

export type SequenceKind = 'follow' | 'giveWay' | 'behind';

export interface TaxiSequence {
  kind: SequenceKind;
  /** Callsign of the traffic to follow / give way to / pass behind. */
  cs: string;
  /** Set when the pilot holds because another aircraft was told to continue (not instructed itself). */
  implicit?: boolean;
}

export interface HoldShort {
  /** Taxiway name as published on the airport (e.g. "B3"). */
  twy: string;
  /** Route index of the node where the taxiway starts: the aircraft stops short of it. */
  idx: number;
  /** The pilot has reported holding short. */
  reported: boolean;
}

export interface Expedite {
  mode: 'taxi' | 'cross';
  /** The aircraft has moved since the instruction (a taxi expedite ends at the next stop). */
  moved: boolean;
}

/** Distance before the hold-short point where the aircraft stops (it must not enter the taxiway). */
export const HOLD_SHORT_SETBACK = 30;
/** How far from the other aircraft's path an aircraft holds when giving way. */
export const CONFLICT_CLEAR = 60;
/** Closer than this to the other aircraft's path, an aircraft can no longer hold clear of it. */
const COMMITTED = 25;
/** Head-on conflicts are only considered when both aircraft are this close to the shared taxiway. */
const HEAD_ON_LOOKAHEAD = 800;
/** How far ahead along its own route an aircraft looks for the traffic it gives way to / follows. */
const SEQUENCE_LOOKAHEAD = 1500;
/** Converging traffic is only considered this close to the shared node (both aircraft). */
const CONVERGE_LOOKAHEAD = 300;
/** Spacing kept behind traffic on the route ahead (same as Game.trafficAhead). */
const QUEUE_SPACING = 70;
const QUEUE_LOOKAHEAD = 250;
const QUEUE_LATERAL = 15;
/** Taxi speed multiplier when expediting. */
export const EXPEDITE_FACTOR = 1.3;
const BRAKE = 3;

export const TYPE_NAMES: Record<string, string> = {
  A320: 'Airbus 320',
  A321: 'Airbus 321',
  A359: 'Airbus 350',
  A388: 'Airbus 380',
  B737: 'Boeing 737',
  B738: 'Boeing 737',
  B739: 'Boeing 737',
  B744: 'Boeing 747',
  B77W: 'Boeing 777',
  B789: 'Boeing 787',
  E175: 'Embraer 175',
  CRJ9: 'CRJ 900',
};

/** What the simulation exposes to these rules (the radio helpers are private in Game). */
export interface TaxiHost {
  game: Game;
  atc(ac: Aircraft, text: string): void;
  pilot(ac: Aircraft, text: string, tone?: RadioMsg['tone']): void;
  call(ac: Aircraft, text: string, tone?: RadioMsg['tone']): void;
  readback(ac: Aircraft, text: string): void;
  /** Score a conflicting sequencing instruction (PENALTY.conflictingInstruction). */
  conflicting(ac: Aircraft, reason: string): void;
  /** Score a conflict the pilots had to resolve themselves (PENALTY.groundConflict). */
  groundConflict(ac: Aircraft, reason: string): void;
}

interface HeadOn {
  /** Route index (on the first aircraft) of the first node on the other aircraft's path, -1 if none ahead. */
  c: number;
  /** The aircraft can no longer hold clear of the other's path. */
  committed: boolean;
  /** Name of the shared taxiway. */
  twy: string;
}

export interface TaxiSuggestions {
  /** Next taxiway on the route that the aircraft can still stop short of. */
  holdShort: string | null;
  /** Nearest taxiing aircraft in conflict (head-on, or about to cross / join the route ahead). */
  traffic: string | null;
}

function edgeBetween(ap: Airport, a: string, b: string): Edge | undefined {
  // A re-taxi after a runway change may run against a one-way taxiway (findTaxiRoute twoWay).
  return (ap.out.get(a) ?? []).find((e) => e.to === b) ?? (ap.out.get(b) ?? []).find((e) => e.to === a);
}

function named(e: Edge | undefined): string | null {
  return e && !e.runway && !e.name.startsWith('_') ? e.name : null;
}

/** At its stand with a push asked for or under way, or pushed and not yet taxiing (pushback.ts). */
function atStandPushing(ac: Aircraft): boolean {
  return !!ac.push && ac.phase === 'holding' && ac.waitReason === 'stand';
}

/** Traffic a follow / give way / behind may name: taxiing, or pushing back onto a taxilane. */
function isGroundTraffic(ac: Aircraft): boolean {
  return ac.phase === 'taxi' || atStandPushing(ac);
}

export class TaxiRules {
  /** Head-on conflict that is stopping each aircraft this step (aircraft id -> other aircraft). */
  private pendingHeadOn = new Map<number, Aircraft>();
  /** Converging traffic each aircraft is giving way to this step (aircraft id -> other aircraft id). */
  private converging = new Map<number, number>();
  /** Aircraft that have reported a circular wait (aircraft id). Not saved: re-reported after a load. */
  private deadlockReported = new Map<number, boolean>();
  /** A pushing aircraft each taxiing aircraft is stopping for this step (aircraft id -> pushing aircraft). */
  private pendingPush = new Map<number, Aircraft>();
  /** Conflicts already reported and scored, "a-b" by aircraft id (head-on pairs, push stops). */
  private conflictReported = new Set<string>();

  constructor(private host: TaxiHost) {}

  private get g(): Game {
    return this.host.game;
  }

  private get ap(): Airport {
    return this.host.game.airport;
  }

  // -------------------------------------------------------------------------
  // Geometry along routes
  // -------------------------------------------------------------------------

  /** Distance from the aircraft to each route node ahead (index -> metres; 0 for nodes behind). */
  private cumulative(ac: Aircraft): number[] {
    // Asked for many times per step (every pair of taxiing aircraft): compute once per step.
    const c = this.cumCache.get(ac.id);
    if (c && c.t === this.g.t && c.route === ac.route && c.seg === ac.seg && c.x === ac.pos.x && c.y === ac.pos.y) return c.d;
    const d: number[] = new Array(ac.route.length).fill(0);
    let p = ac.pos;
    let acc = 0;
    for (let i = ac.seg + 1; i < ac.route.length; i++) {
      const n = this.ap.nodes.get(ac.route[i]);
      if (!n) break;
      acc += dist(p, n.pos);
      p = n.pos;
      d[i] = acc;
    }
    this.cumCache.set(ac.id, { t: this.g.t, route: ac.route, seg: ac.seg, x: ac.pos.x, y: ac.pos.y, d });
    return d;
  }
  private readonly cumCache = new Map<number, { t: number; route: string[]; seg: number; x: number; y: number; d: number[] }>();

  /** Nodes the aircraft still has to pass (including the node it is standing on). */
  private pathNodes(ac: Aircraft): Set<string> {
    // An aircraft at its stand with a push under way (or asked for) will come out onto its taxilane spot.
    if (atStandPushing(ac)) return new Set([ac.push!.node]);
    const s = new Set(ac.route.slice(ac.seg + 1));
    const here = this.ap.nodes.get(ac.route[ac.seg]);
    if (here && dist(here.pos, ac.pos) < 5) s.add(here.id);
    return s;
  }

  private brakingDistance(ac: Aircraft): number {
    return (ac.speed * ac.speed) / (2 * BRAKE);
  }

  /** Taxiway the aircraft is on now, if it has a published name. */
  currentTaxiway(ac: Aircraft): string | null {
    if (ac.seg >= ac.route.length - 1) return null;
    return named(edgeBetween(this.ap, ac.route[ac.seg], ac.route[ac.seg + 1]));
  }

  /**
   * Route index where the aircraft enters taxiway `twy` (case-insensitive), searching edges from
   * `from` on. Only an entry counts (the previous edge has another name), and never one that starts
   * on a runway (holding short there would mean stopping on the runway).
   */
  private entryIndex(route: string[], from: number, twy: string): number {
    const want = twy.toUpperCase();
    for (let i = Math.max(1, from); i < route.length - 1; i++) {
      const name = named(edgeBetween(this.ap, route[i], route[i + 1]));
      if (!name || name.toUpperCase() !== want) continue;
      const prev = named(edgeBetween(this.ap, route[i - 1], route[i]));
      if (prev && prev.toUpperCase() === want) continue;
      if (this.ap.nodes.get(route[i])?.runways.length) continue;
      return i;
    }
    return -1;
  }

  /**
   * Route index of the first node (from `from` on) where the route crosses taxiway `twy` without
   * turning onto it: another edge of that name meets the node, and neither the edge in nor the edge
   * out has that name. Never a node on a runway.
   */
  private crossingIndex(route: string[], from: number, twy: string): number {
    const want = twy.toUpperCase();
    for (let i = Math.max(1, from); i < route.length - 1; i++) {
      const n = route[i];
      if (this.ap.nodes.get(n)?.runways.length) continue;
      const along = (a: string, b: string) => named(edgeBetween(this.ap, a, b))?.toUpperCase() === want;
      if (along(route[i - 1], n) || along(n, route[i + 1])) continue;
      if ((this.ap.out.get(n) ?? []).some((e) => named(e)?.toUpperCase() === want)) return i;
    }
    return -1;
  }

  /**
   * Every taxiway ahead the aircraft can still stop short of, nearest first: the ones the route turns
   * onto and the ones it crosses at an intersection (FAA 3-7-2 "HOLD SHORT OF (location)", ICAO
   * 1.4.8 d "HOLD SHORT OF (position)"). The first is the default for the O key.
   */
  holdShortOptions(ac: Aircraft): string[] {
    if (ac.phase !== 'taxi') return [];
    const cum = this.cumulative(ac);
    const cur = this.currentTaxiway(ac);
    const out: string[] = [];
    for (let i = ac.seg + 1; i < ac.route.length - 1 && out.length < 8; i++) {
      if (cum[i] - HOLD_SHORT_SETBACK < this.brakingDistance(ac) + 2) continue;
      const n = ac.route[i];
      if (this.ap.nodes.get(n)?.runways.length) continue;
      const inName = named(edgeBetween(this.ap, ac.route[i - 1], n));
      const outName = named(edgeBetween(this.ap, n, ac.route[i + 1]));
      const here: string[] = [];
      if (outName && outName !== inName && outName !== cur && !this.closedOrApron(outName)) here.push(outName);
      for (const e of this.ap.out.get(n) ?? []) {
        const name = named(e);
        if (name && name !== inName && name !== outName && name !== cur && !this.closedOrApron(name)) here.push(name);
      }
      for (const name of here) {
        if (out.includes(name)) continue;
        // The pilot would stop at the first place the name appears ahead: only offer it there.
        const r = this.checkHoldShort(ac, ac.route, ac.seg + 1, name);
        if (!('error' in r) && r.idx === i) out.push(name);
      }
    }
    return out;
  }

  /** Never offered as a hold-short point: taxiways closed by NOTAM, and the unnamed apron lane. */
  private closedOrApron(name: string): boolean {
    return name === 'apron' || this.g.closedTaxiways.has(name);
  }

  /** The published spelling of a taxiway name, or null if the airport has none by that name. */
  canonicalTaxiway(twy: string): string | null {
    const want = twy.toUpperCase();
    const e = this.ap.edges.find((x) => !x.runway && !x.name.startsWith('_') && x.name.toUpperCase() === want);
    return e ? e.name : null;
  }

  // -------------------------------------------------------------------------
  // Conflicts
  // -------------------------------------------------------------------------

  /**
   * Head-on conflict of `a` with `o`: an edge `a` still has to taxi along that `o` will taxi along in
   * the opposite direction, both within HEAD_ON_LOOKAHEAD.
   */
  headOnWith(a: Aircraft, o: Aircraft): HeadOn | null {
    if (a === o || a.phase !== 'taxi' || o.phase !== 'taxi') return null;
    const co = this.cumulative(o);
    // o's edges within the lookahead: route[j] -> route[j + 1] for j in [o.seg, oEnd).
    let oEnd = o.seg;
    while (oEnd < o.route.length - 1 && co[oEnd] <= HEAD_ON_LOOKAHEAD) oEnd++;
    if (oEnd === o.seg) return null;
    const ca = this.cumulative(a);
    let k = -1;
    search: for (let i = a.seg; i < a.route.length - 1; i++) {
      if (ca[i] > HEAD_ON_LOOKAHEAD) break;
      for (let j = o.seg; j < oEnd; j++) {
        if (o.route[j] === a.route[i + 1] && o.route[j + 1] === a.route[i]) {
          k = i;
          break search;
        }
      }
    }
    if (k < 0) return null;
    const oNodes = this.pathNodes(o);
    let c = -1;
    for (let j = a.seg + 1; j <= k; j++) {
      if (oNodes.has(a.route[j])) {
        c = j;
        break;
      }
    }
    const twy = named(edgeBetween(this.ap, a.route[k], a.route[k + 1])) ?? 'the taxiway';
    return { c, committed: c < 0 || ca[c] < COMMITTED, twy };
  }

  /**
   * How ground traffic `o` relates to `ac`'s route, to decide which sequencing words make sense:
   * - 'ahead': already on our route in front of us, going our way. Only "follow" fits: there is no
   *   junction where it still has to pass in front of us (FAA 3-7-2 "FOLLOW (traffic)",
   *   Doc 4444 SERA App 1 1.4.7 t "FOLLOW (description of other aircraft or vehicle)").
   * - 'merging': joins our route at a junction ahead and goes on our way: "follow" or
   *   "give way to" / "behind" both fit.
   * - 'crossing': passes through a junction ahead and leaves our route, or is pushing back onto it.
   *   Only "give way to" (ICAO 1.4.7 x) / "behind" (FAA 3-7-2) fit: we can't follow it.
   * - 'headOn': coming toward us. Only give way / behind (one holds clear for the other to pass).
   * - null: no conflict.
   */
  relation(ac: Aircraft, o: Aircraft): 'ahead' | 'merging' | 'crossing' | 'headOn' | null {
    if (ac.phase !== 'taxi' || o === ac) return null;
    if (atStandPushing(o)) return 'crossing';
    if (o.phase !== 'taxi') return null;
    if (ac.headOn === o.id || this.headOnWith(ac, o)) return 'headOn';
    const a = o.route[o.seg];
    const b = o.route[o.seg + 1];
    if (a !== undefined && b !== undefined) {
      for (let i = ac.seg; i < ac.route.length - 1; i++) {
        if (ac.route[i] === a && ac.route[i + 1] === b) {
          // On our own edge it must be in front of us; behind us it is no traffic to sequence.
          if (i === ac.seg && this.behindOnOurEdge(o, ac)) return null;
          return 'ahead';
        }
      }
    }
    const c = this.sequenceConflict(ac, o);
    if (c < 0) return null;
    const oi = o.route.indexOf(ac.route[c], o.seg);
    return oi >= 0 && c + 1 < ac.route.length && o.route[oi + 1] === ac.route[c + 1] ? 'merging' : 'crossing';
  }

  /** Route index of the first node ahead of `y` that `x` still has to pass, or -1. */
  private sequenceConflict(y: Aircraft, x: Aircraft): number {
    if (!isGroundTraffic(x)) return -1;
    // The traffic has come round behind us on our own taxiway: it can only pass once we move, so the
    // give way / follow is over (otherwise both would wait for ever).
    if (this.behindOnOurEdge(x, y)) return -1;
    const xNodes = this.pathNodes(x);
    const cy = this.cumulative(y);
    for (let j = y.seg + 1; j < y.route.length; j++) {
      if (cy[j] > SEQUENCE_LOOKAHEAD) break;
      if (xNodes.has(y.route[j])) return j;
    }
    return -1;
  }

  /** `x` is taxiing behind `y` along the edge `y` is on (same direction), farther from its end. */
  private behindOnOurEdge(x: Aircraft, y: Aircraft): boolean {
    if (x.phase !== 'taxi' || y.phase !== 'taxi' || y.seg >= y.route.length - 1) return false;
    const a = y.route[y.seg];
    const b = y.route[y.seg + 1];
    const end = this.ap.nodes.get(b)?.pos;
    if (!end) return false;
    for (let i = x.seg; i < Math.min(x.route.length - 1, x.seg + 3); i++) {
      if (x.route[i] === a && x.route[i + 1] === b) return dist(x.pos, end) > dist(y.pos, end) + 1;
    }
    return false;
  }

  /** `o` holds clear of `ac`'s path for it, so `ac` may pass it (used by the traffic-ahead check). */
  yieldsTo(o: Aircraft, ac: Aircraft): boolean {
    if (o.sequence?.cs === ac.callsign || this.converging.get(o.id) === ac.id) return true;
    if (o.headOn === ac.id && o.speed < 0.5) {
      const h = this.headOnWith(o, ac);
      return !!h && !h.committed;
    }
    return false;
  }

  /**
   * The chain of aircraft `ac` waits for through follow / give way / behind, if it leads back to
   * `ac` (a circular wait: nobody in it can move). `first` is the traffic `ac` would wait for;
   * default: its current sequence.
   */
  circularWait(ac: Aircraft, first?: Aircraft): Aircraft[] | null {
    const chain: Aircraft[] = [];
    let next: Aircraft | undefined = first ?? this.waitsFor(ac);
    while (next && chain.length < 12) {
      if (next === ac) return chain;
      if (chain.includes(next)) return null;
      const after = this.waitsFor(next);
      if (!after) return null;
      chain.push(next);
      next = after;
    }
    return null;
  }

  /**
   * Who an aircraft is told to wait for: a taxiing aircraft's follow / give way / behind, or the
   * traffic a conditional push ("behind the ... passing behind, pushback approved") waits for.
   */
  private waitsFor(a: Aircraft): Aircraft | undefined {
    if (a.phase === 'taxi') return a.sequence ? this.g.byCallsign(a.sequence.cs) : undefined;
    if (atStandPushing(a) && a.push!.state === 'approved' && a.push!.after) return this.g.byCallsign(a.push!.after);
    return undefined;
  }

  /** Stopped in a circular wait (see circularWait) and so waiting for the controller. */
  private deadlocked(ac: Aircraft): boolean {
    return ac.phase === 'taxi' && ac.speed < 0.5 && !!this.circularWait(ac);
  }

  /** Stopped for a follow / give way / behind (the controller may cancel it with a resume). */
  waitingForTraffic(ac: Aircraft): boolean {
    return ac.phase === 'taxi' && !!ac.sequence && ac.speed < 0.5;
  }

  /** May `y` be told to hold for `x`? Not when `y` already stands on `x`'s path and `x` could hold instead. */
  private canHoldFor(y: Aircraft, x: Aircraft): { ok: true } | { ok: false; twy: string } {
    const h = this.headOnWith(y, x);
    if (!h?.committed) return { ok: true };
    const other = this.headOnWith(x, y);
    // Both already nose to nose: nobody can hold clear, so the instruction stands (the game cannot reverse aircraft).
    if (other?.committed) return { ok: true };
    return { ok: false, twy: h.twy };
  }

  // -------------------------------------------------------------------------
  // Per-step hooks (called from Game.updateTaxi)
  // -------------------------------------------------------------------------

  /** Distance the aircraft may still taxi before it must stop for a taxi instruction or conflict. */
  stopDistance(ac: Aircraft): number {
    this.pendingHeadOn.delete(ac.id);
    let d = Infinity;
    const cum = this.cumulative(ac);
    const hs = ac.holdShort;
    if (hs) {
      if (ac.seg >= hs.idx) ac.holdShort = null; // ran past it (could not stop): the instruction lapses
      else d = Math.min(d, Math.max(0, cum[hs.idx] - HOLD_SHORT_SETBACK));
    }
    if (ac.headOn != null) d = 0;
    const seq = ac.sequence;
    if (seq) {
      const x = this.g.byCallsign(seq.cs);
      const c = x ? this.sequenceConflict(ac, x) : -1;
      if (c < 0) ac.sequence = null;
      else d = Math.min(d, Math.max(0, cum[c] - CONFLICT_CLEAR));
    }
    for (const o of this.g.aircraft) {
      if (o === ac || o.phase !== 'taxi') continue;
      if (ac.sequence?.cs === o.callsign || o.sequence?.cs === ac.callsign) continue;
      const h = this.headOnWith(ac, o);
      if (!h) continue;
      let stop: number;
      if (!h.committed) stop = Math.max(0, cum[h.c] - CONFLICT_CLEAR);
      else if (this.headOnWith(o, ac)?.committed) stop = 0;
      else continue; // we are already on it and the other aircraft can hold clear: keep going
      if (stop < d) d = stop;
      if (!this.pendingHeadOn.has(ac.id)) this.pendingHeadOn.set(ac.id, o);
    }
    const conv = this.convergingStop(ac, cum);
    if (conv) d = Math.min(d, conv.stop);
    const push = this.pushStop(ac, cum);
    if (push) d = Math.min(d, push.stop);
    d = Math.min(d, this.queueStop(ac));
    return d;
  }

  /**
   * An aircraft pushing back onto our route ahead (beacon on, tug attached): stop CONFLICT_CLEAR
   * short of where it comes out (see and avoid, AIM 4-3-18 ¶2), unless already too close to stop.
   * The push crew does not start a push with us that close (pushback.ts), so that only happens when
   * we were cleared through after the push had begun.
   */
  private pushStop(ac: Aircraft, cum: number[]): { stop: number; other: Aircraft } | null {
    this.pendingPush.delete(ac.id);
    let best: { stop: number; other: Aircraft } | null = null;
    for (const o of this.g.aircraft) {
      if (o === ac || !onTug(o) || ac.sequence?.cs === o.callsign) continue;
      const j = ac.route.indexOf(o.push!.node, ac.seg + 1);
      if (j < 0) continue;
      const stop = Math.max(0, cum[j] - CONFLICT_CLEAR);
      if (stop < this.brakingDistance(ac) - 1 && stop > 0) continue; // committed: past before it comes out
      if (!best || stop < best.stop) best = { stop, other: o };
    }
    // Reported only once the aircraft has actually stopped for it (not for a runway hold short nearby).
    if (best && best.stop < 3) this.pendingPush.set(ac.id, best.other);
    return best;
  }

  /** Report a conflict the pilots resolved on their own, once per pair, and score it. */
  private seeAndAvoid(ac: Aircraft, o: Aircraft, reason: string): void {
    const key = `${Math.min(ac.id, o.id)}-${Math.max(ac.id, o.id)}`;
    if (this.conflictReported.has(key)) return;
    this.conflictReported.add(key);
    this.host.groundConflict(ac, reason);
  }

  /**
   * Keep spacing behind traffic standing or moving on our route ahead, round corners too (the
   * 90 m forward-cone check in Game.trafficAhead only sees it once lined up behind it). Two
   * aircraft that each have the other on their route ahead are head-on and both stop (SERA.3210
   * (d)(1)(i) / Annex 2 3.2.2.7.1 a: "each shall stop"). Traffic holding clear for us is ignored.
   */
  private queueStop(ac: Aircraft): number {
    let best = Infinity;
    for (const o of this.g.aircraft) {
      if (o === ac || o.phase === 'parked' || this.g.isAirborne(o) || this.yieldsTo(o, ac)) continue;
      if (dist(o.pos, ac.pos) > QUEUE_LOOKAHEAD + 50) continue;
      const along = this.alongRoute(ac, o.pos);
      if (along === null || along < 1) continue;
      best = Math.min(best, Math.max(0, along - QUEUE_SPACING));
    }
    return best;
  }

  /** Route distance ahead of `ac` to the point of its route nearest `p`, if `p` lies on the route. */
  private alongRoute(ac: Aircraft, p: { x: number; y: number }): number | null {
    let acc = 0;
    let a = ac.pos;
    for (let i = ac.seg + 1; i < ac.route.length && acc <= QUEUE_LOOKAHEAD; i++) {
      const b = this.ap.nodes.get(ac.route[i])?.pos;
      if (!b) break;
      const seg = sub(b, a);
      const L = Math.hypot(seg.x, seg.y);
      if (L > 0.01) {
        const t = Math.max(0, Math.min(1, ((p.x - a.x) * seg.x + (p.y - a.y) * seg.y) / (L * L)));
        const q = { x: a.x + seg.x * t, y: a.y + seg.y * t };
        if (dist(p, q) < QUEUE_LATERAL && acc + t * L <= QUEUE_LOOKAHEAD) return acc + t * L;
      }
      acc += L;
      a = b;
    }
    return null;
  }

  /**
   * Converging traffic (Doc 4444 / Annex 2 3.2.2.7.1 b; SERA.3210(d)(1)(ii)): "when two aircraft
   * are on a converging course, the one which has the other on its right shall give way". Both
   * routes run into the same node ahead from different directions; the aircraft that gives way
   * stops CONFLICT_CLEAR short of it until the other has passed. Only moving traffic counts
   * (an aircraft stopped elsewhere is not converging), and nobody gives way once too close to stop.
   */
  private convergingStop(ac: Aircraft, cum: number[]): { stop: number; other: Aircraft } | null {
    this.converging.delete(ac.id);
    let best: { stop: number; other: Aircraft } | null = null;
    for (const o of this.g.aircraft) {
      if (o === ac || o.phase !== 'taxi' || o.speed < 0.5) continue;
      if (ac.sequence?.cs === o.callsign || o.sequence?.cs === ac.callsign || this.converging.get(o.id) === ac.id) continue;
      if (this.headOnWith(ac, o)) continue;
      const n = this.convergeNode(ac, o, cum);
      if (!n) continue;
      if (!this.givesWayAtMerge(ac, o, n)) continue;
      const stop = Math.max(0, n.dA - CONFLICT_CLEAR);
      if (stop < this.brakingDistance(ac) - 1) continue; // committed: keep going
      if (!best || stop < best.stop) best = { stop, other: o };
    }
    if (best) this.converging.set(ac.id, best.other.id);
    return best;
  }

  /** First node ahead that both aircraft reach soon, entering it from different nodes. */
  private convergeNode(ac: Aircraft, o: Aircraft, cum: number[]): { node: string; dA: number; dO: number; from: string } | null {
    const co = this.cumulative(o);
    const oIdx = new Map<string, number>();
    for (let i = o.seg + 1; i < o.route.length && co[i] <= CONVERGE_LOOKAHEAD; i++) oIdx.set(o.route[i], i);
    for (let j = ac.seg + 1; j < ac.route.length && cum[j] <= CONVERGE_LOOKAHEAD; j++) {
      const i = oIdx.get(ac.route[j]);
      if (i === undefined) continue;
      // Same previous node: one behind the other on the same taxiway (overtaking / following, not converging).
      if (o.route[i - 1] === ac.route[j - 1]) return null;
      return { node: ac.route[j], dA: cum[j], dO: co[i], from: ac.route[j - 1] };
    }
    return null;
  }

  private givesWayAtMerge(ac: Aircraft, o: Aircraft, n: { node: string; dA: number; dO: number; from: string }): boolean {
    const rightOf = (me: Aircraft, other: Aircraft) => {
      const rel = hdgDiff(me.hdg, headingOf(sub(other.pos, me.pos)));
      return rel > 0 && rel < 180;
    };
    const a = rightOf(ac, o);
    const b = rightOf(o, ac);
    if (a !== b) return a;
    // Both or neither have the other on the right (e.g. a junction behind a bend): the later one waits.
    return n.dA > n.dO || (n.dA === n.dO && ac.id > o.id);
  }

  /** Speed multiplier for an expedite instruction. */
  speedFactor(ac: Aircraft): number {
    return ac.expedite ? EXPEDITE_FACTOR : 1;
  }

  /** After the aircraft moved this step: reports and the end of expedite instructions. */
  afterMove(ac: Aircraft): void {
    const ex = ac.expedite;
    if (ex) {
      if (ac.speed > 2) ex.moved = true;
      if (ex.mode === 'taxi' && ex.moved && ac.speed === 0) ac.expedite = null;
      if (ex.mode === 'cross' && ac.crossCleared.size === 0) ac.expedite = null;
    }
    if (ac.speed !== 0) return;
    const hs = ac.holdShort;
    if (hs && !hs.reported && this.cumulative(ac)[hs.idx] - HOLD_SHORT_SETBACK <= 2) {
      hs.reported = true;
      this.host.call(ac, `${ac.spoken}, holding short of ${this.twyWord()}${hs.twy}.`);
    }
    const o = this.pendingHeadOn.get(ac.id);
    if (o && ac.headOn == null) {
      ac.headOn = o.id;
      const twy = this.headOnWith(ac, o)?.twy ?? this.currentTaxiway(ac) ?? 'the taxiway';
      this.host.call(ac, `${this.station()}, ${ac.spoken}, traffic head-on on ${twy}, ${this.describe(o)}, request instructions.`, 'warn');
      this.seeAndAvoid(ac, o, `${ac.callsign} and ${o.callsign} met head-on on ${twy} and had to stop (sequence them before their routes meet)`);
    }
    const pu = this.pendingPush.get(ac.id);
    const puKey = pu ? `${Math.min(ac.id, pu.id)}-${Math.max(ac.id, pu.id)}` : '';
    if (pu && !ac.heldByAtc && !this.conflictReported.has(puKey)) {
      const gate = this.ap.nodes.get(pu.stand ?? '')?.stand ?? 'the gate';
      if (pu.push?.state === 'held') {
        // The controller stopped the push before we got there: the tug is standing still, partly in
        // the taxilane, so we stop short of a known, stationary obstruction and ask (no see-and-avoid
        // conflict, no penalty). Resuming the push later, with us already stopped, is not one either.
        this.conflictReported.add(puKey);
        this.host.call(ac, `${this.station()}, ${ac.spoken}, holding short of ${this.describe(pu)}, request instructions.`);
      } else {
        this.host.call(ac, `${this.station()}, ${ac.spoken}, holding, ${this.describe(pu)} across our path.`, 'warn');
        this.seeAndAvoid(ac, pu, `${ac.callsign} had to stop for ${pu.callsign} pushing back from ${gate} across its path (hold the push before ${ac.callsign} gets there, or tell ${ac.callsign} to hold or give way)`);
      }
    }
    const loop = ac.sequence ? this.circularWait(ac) : null;
    if (!loop) this.deadlockReported.delete(ac.id);
    else if (!this.deadlockReported.has(ac.id)) {
      // One call per circular wait: the first aircraft in it to stop reports for both.
      const first = !loop.some((o) => this.deadlockReported.has(o.id));
      this.deadlockReported.set(ac.id, first);
      if (first) {
        const x = loop[0];
        this.host.call(ac, `${this.station()}, ${ac.spoken}, ${this.waitingWord(ac)} the ${this.describe(x)}, it appears to be holding for us, request instructions.`, 'warn');
      }
    } else if (this.deadlockReported.get(ac.id) && this.g.t - ac.lastCall > 75 && ac.headOn == null && !ac.holdShort?.reported) {
      this.host.pilot(ac, `${ac.spoken}, still holding for the ${this.describe(loop[0])}, request instructions.`, 'warn');
    }
    if (ac.holdShort?.reported && ac.headOn == null && this.g.t - ac.lastCall > 75) {
      this.host.pilot(ac, `${ac.spoken}, still holding short of ${this.twyWord()}${ac.holdShort.twy}.`, 'warn');
    }
    if (ac.headOn != null && this.g.t - ac.lastCall > 75) {
      const other = this.g.aircraft.find((a) => a.id === ac.headOn);
      this.host.pilot(ac, `${ac.spoken}, still holding for the ${other ? this.describe(other) : 'traffic'}, request instructions.`, 'warn');
    }
  }

  /** Clear every taxi instruction (new taxi clearance, end of taxi). */
  reset(ac: Aircraft): void {
    ac.holdShort = null;
    ac.sequence = null;
    ac.headOn = null;
    ac.expedite = null;
    this.pendingHeadOn.delete(ac.id);
    this.converging.delete(ac.id);
    this.deadlockReported.delete(ac.id);
    this.pendingPush.delete(ac.id);
  }

  /** Stopped for a taxi instruction and waiting for the controller. */
  needsInstruction(ac: Aircraft): boolean {
    return ac.phase === 'taxi' && (ac.headOn != null || !!ac.holdShort?.reported || this.deadlocked(ac));
  }

  /** Strip / label status while taxiing, or null to use the default. */
  status(ac: Aircraft): string | null {
    if (ac.phase !== 'taxi') return null;
    if (ac.headOn != null) return 'Traffic head-on, request instructions';
    if (ac.holdShort?.reported) return `Holding short of ${ac.holdShort.twy}`;
    if (ac.sequence && this.deadlocked(ac)) return `Waiting for ${ac.sequence.cs}, who waits for us: request instructions`;
    if (ac.sequence && ac.speed < 0.5) {
      const what = ac.sequence.kind === 'follow' ? 'Following' : ac.sequence.kind === 'behind' ? 'Holding for' : 'Giving way to';
      return `${what} ${ac.sequence.cs}`;
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // Commands
  // -------------------------------------------------------------------------

  /** Defaults for the parameterised taxi commands (what the buttons use). */
  suggestions(ac: Aircraft): TaxiSuggestions {
    const res: TaxiSuggestions = { holdShort: null, traffic: null };
    if (ac.phase !== 'taxi') return res;
    const cum = this.cumulative(ac);
    res.holdShort = this.holdShortOptions(ac)[0] ?? null;
    const headOn = ac.headOn != null ? this.g.aircraft.find((a) => a.id === ac.headOn && a.phase === 'taxi') : undefined;
    if (headOn) {
      res.traffic = headOn.callsign;
      return res;
    }
    let best = Infinity;
    for (const o of this.g.aircraft) {
      if (o === ac || o.phase !== 'taxi') continue;
      const h = this.headOnWith(ac, o);
      let d: number;
      if (h) d = h.c >= 0 ? cum[h.c] : 0;
      else {
        const c = this.sequenceConflict(ac, o);
        if (c < 0 || cum[c] > 400) continue;
        // Only traffic that reaches the shared node soon is a conflict.
        const co = this.cumulative(o);
        const oi = o.route.indexOf(ac.route[c], o.seg);
        if (oi < 0 || co[oi] > 400) continue;
        d = cum[c];
      }
      if (d < best) {
        best = d;
        res.traffic = o.callsign;
      }
    }
    // An aircraft pushing back (or about to) onto the route ahead.
    for (const o of this.g.aircraft) {
      if (o === ac || !atStandPushing(o) || o.push!.state === 'request') continue;
      const j = ac.route.indexOf(o.push!.node, ac.seg + 1);
      if (j < 0 || cum[j] > 600 || cum[j] >= best) continue;
      best = cum[j];
      res.traffic = o.callsign;
    }
    return res;
  }

  /** Extra commands for a taxiing aircraft (added to Game.available). */
  available(ac: Aircraft): CommandKind[] {
    const res: CommandKind[] = [];
    if (ac.phase !== 'taxi') return res;
    const s = this.suggestions(ac);
    const stoppedForAtc = ac.heldByAtc || ac.headOn != null || !!ac.holdShort?.reported;
    if (!stoppedForAtc && this.holdShortOptions(ac).some((t) => t !== ac.holdShort?.twy)) res.push('holdShortOf');
    const x = s.traffic && ac.sequence?.cs !== s.traffic ? this.g.byCallsign(s.traffic) : undefined;
    // Offer only the words that fit how the traffic meets our route (relation()).
    const rel = x ? this.relation(ac, x) : null;
    if (rel === 'ahead' || rel === 'merging') res.push('follow');
    if (rel === 'merging' || rel === 'crossing' || rel === 'headOn') res.push(this.g.icao ? 'giveWay' : 'behind');
    if (!ac.expedite && !stoppedForAtc && !ac.waitingCross && (ac.speed > 2 || ac.crossCleared.size > 0)) res.push('expedite');
    return res;
  }

  /** The resume instruction: FAA "continue taxiing" (3-7-2 ¶1), ICAO re-issued taxi instruction. */
  resumeKind(): CommandKind {
    return this.g.icao ? 'taxi' : 'continueTaxi';
  }

  /** Map an instruction to the region's phrase: no "continue taxi" at ICAO airports (12.3.4.7). */
  normalize(ac: Aircraft, cmd: Command): Command {
    if (cmd.sequence === 'behind' && this.g.icao) cmd = { ...cmd, sequence: 'giveWay' };
    if (cmd.sequence === 'giveWay' && !this.g.icao) cmd = { ...cmd, sequence: 'behind' };
    // 7110.65 has no "give way"; Doc 4444 has no taxi "behind (traffic)": use the region's own wording.
    if (this.g.icao && cmd.kind === 'behind') return { ...cmd, kind: 'giveWay' };
    if (!this.g.icao && cmd.kind === 'giveWay') return { ...cmd, kind: 'behind' };
    if (ac.phase !== 'taxi') return cmd;
    if (this.g.icao && cmd.kind === 'continueTaxi') return { ...cmd, kind: 'taxi' };
    // FAA: a bare "taxi" to an aircraft stopped on its route means "continue taxiing"; one naming an
    // intersection, a route or another runway (a re-taxi after a runway change), or to an aircraft still
    // rolling, is a new clearance (Game.amendTaxi, Game.reTaxi).
    const otherRunway = !!cmd.runway && cmd.runway.toUpperCase() !== ac.runway.name;
    if (!this.g.icao && cmd.kind === 'taxi' && cmd.intersection === undefined && !cmd.via?.length && !otherRunway && (ac.heldByAtc || this.needsInstruction(ac) || this.waitingForTraffic(ac))) return { ...cmd, kind: 'continueTaxi' };
    return cmd;
  }

  /**
   * Sequencing given inside a taxi clearance (FAA 3-7-2 "FOLLOW (traffic)" / "BEHIND (traffic)";
   * ICAO 1.4.7 t, x "FOLLOW" / "GIVE WAY TO"). Returns the clearance text and the sequence to set.
   */
  sequenceInClearance(ac: Aircraft, cmd: Command): { text: string; set: () => void } | { error: string } | null {
    if (!cmd.sequence) return null;
    const x = cmd.traffic ? this.g.byCallsign(cmd.traffic) : undefined;
    if (!x || x === ac) return { error: 'say again the traffic' };
    if (!isGroundTraffic(x)) return { error: `we don't see ${x.spoken} taxiing` };
    const kind = cmd.sequence;
    const loop = this.circularWait(ac, x);
    const last = loop?.[loop.length - 1];
    if (last && !last.sequence?.implicit) {
      this.host.conflicting(ac, `Conflicting taxi instructions: ${[ac, ...loop!].map((a) => a.callsign).join(' → ')} would all wait for each other`);
      return { error: `confirm ${kind === 'follow' ? 'follow' : kind === 'giveWay' ? 'give way to' : 'behind'} the ${this.describe(x)}? We understood it is waiting for us` };
    }
    const d = this.describe(x);
    const text = kind === 'follow' ? `, follow the ${d}` : kind === 'giveWay' ? `, give way to the ${d}` : `, behind the ${d}`;
    return {
      text,
      set: () => {
        ac.sequence = { kind, cs: x.callsign };
        // Traffic only holding because we were told to continue goes ahead now.
        if (last?.sequence?.implicit) last.sequence = null;
      },
    };
  }

  /** Which position owns an expedite: Tower for a runway crossing (3-1-3), Ground otherwise. */
  expediteOwner(ac: Aircraft): 'tower' | 'ground' {
    // Expedite vacating after landing is Tower's too: the aircraft is still on the runway.
    return ac.crossCleared.size > 0 || ac.phase === 'landing' ? 'tower' : 'ground';
  }

  private twyWord(): string {
    return this.g.icao ? '' : 'taxiway ';
  }

  private station(): string {
    return `${this.g.towerName} Ground`;
  }

  /** "Southwest Boeing 737", for traffic descriptions (Doc 4444 1.4.7 t: description and position). */
  describe(o: Aircraft, forAc?: Aircraft): string {
    const airline = AIRLINES[o.callsign.replace(/\d+$/, '')]?.tel;
    const type = TYPE_NAMES[o.type.icao] ?? o.type.icao;
    let where = '';
    const gate = this.ap.nodes.get(o.stand ?? '')?.stand ?? 'the gate';
    if (atStandPushing(o) && o.push!.state === 'held' && o.push!.progress > 0) where = ` stopped on its push from ${gate}`;
    else if (atStandPushing(o) && o.push!.state !== 'request') where = ` pushing back from ${gate}`;
    else if (forAc) {
      const h = this.headOnWith(forAc, o);
      const twy = h?.twy ?? this.currentTaxiway(o);
      if (h) where = ` opposite direction on ${twy}`;
      else if (twy) where = ` on ${twy}`;
    }
    return `${airline ? `${airline} ` : ''}${type}${where}`;
  }

  /** The traffic a sequencing command refers to: the one named, or the suggested conflict. */
  private trafficFor(ac: Aircraft, cmd: Command): Aircraft | undefined {
    if (cmd.traffic) return this.g.byCallsign(cmd.traffic);
    const s = this.suggestions(ac).traffic;
    return s ? this.g.byCallsign(s) : undefined;
  }

  /** Controller phrase for the commands handled here, or null to use Game.phraseFor. */
  phrase(ac: Aircraft, cmd: Command): string | null {
    const cs = ac.spoken;
    switch (cmd.kind) {
      case 'holdShortOf': {
        const t = this.canonicalTaxiway(cmd.taxiway ?? '') ?? cmd.taxiway?.toUpperCase() ?? this.suggestions(ac).holdShort ?? 'the taxiway';
        return `${cs}, hold short of ${this.twyWord()}${t}.`;
      }
      case 'follow':
      case 'giveWay':
      case 'behind': {
        const x = this.trafficFor(ac, cmd);
        const d = x ? `the ${this.describe(x, ac)}` : 'the traffic';
        if (cmd.kind === 'follow') return `${cs}, follow ${d}.`;
        if (cmd.kind === 'giveWay') return `${cs}, give way to ${d}.`;
        return `${cs}, continue taxiing behind ${d}.`;
      }
      case 'expedite': {
        const r = [...ac.crossCleared][0];
        if (r) {
          const name = this.g.activeName.get(r);
          return this.g.icao ? `${cs}, expedite crossing runway ${name}${this.finalTraffic(r)}.` : `${cs}, cross runway ${name} without delay.`;
        }
        return this.g.icao ? `${cs}, expedite taxi.` : `${cs}, taxi without delay.`;
      }
      case 'cross': {
        if (!cmd.expedite) return null;
        const r = this.g.nextCrossing(ac);
        const name = r ? this.g.activeName.get(r) : (cmd.runway ?? '');
        return this.g.icao ? `${cs}, cross runway ${name}, expedite crossing runway ${name}${r ? this.finalTraffic(r) : ''}.` : `${cs}, cross runway ${name} without delay.`;
      }
      case 'continueTaxi':
        if (!cmd.taxiway || this.g.icao) return null;
        return `${cs}, continue taxiing, hold short of taxiway ${this.canonicalTaxiway(cmd.taxiway) ?? cmd.taxiway.toUpperCase()}.`;
      default:
        return null;
    }
  }

  /** ICAO 1.4.9 c: ", traffic (type) (distance) miles final" for the nearest arrival to that runway. */
  private finalTraffic(runwayId: string): string {
    const fin = this.g.aircraft.filter((a) => a.phase === 'final' && a.runwayId === runwayId).sort((p, q) => p.finalDist - q.finalDist)[0];
    if (!fin) return '';
    const nm = Math.max(1, Math.round(fin.finalDist / 1852));
    return `, traffic ${TYPE_NAMES[fin.type.icao] ?? fin.type.icao} ${nm} mile${nm === 1 ? '' : 's'} final`;
  }

  /**
   * Validate a hold-short point against a route. Returns the route index or the pilot's "unable"
   * reason. `from` is the first route index the aircraft has not passed.
   */
  private checkHoldShort(ac: Aircraft, route: string[], from: number, twy: string): { idx: number; twy: string } | { error: string } {
    const canon = this.canonicalTaxiway(twy);
    const label = canon ?? twy.toUpperCase();
    if (!canon) return { error: `unable, we have no taxiway ${label} on our chart` };
    // The first place the route meets it: turning onto it, or crossing it at an intersection.
    const entry = this.entryIndex(route, from, canon);
    const crossing = this.crossingIndex(route, from, canon);
    const idx = entry < 0 ? crossing : crossing < 0 ? entry : Math.min(entry, crossing);
    if (idx < 0) {
      const cur = route === ac.route ? this.currentTaxiway(ac) : null;
      return { error: cur === canon ? `unable, we are already on ${label}` : `unable, ${label} is not on our route` };
    }
    if (route === ac.route) {
      const d = this.cumulative(ac)[idx] - HOLD_SHORT_SETBACK;
      if (d < this.brakingDistance(ac) - 1) return { error: `unable to stop before ${label}` };
    }
    return { idx, twy: canon };
  }

  /**
   * Hold short of a taxiway inside a new taxi clearance (called from Game.commandTaxi before it
   * commits the route). Returns the phrase fragment or the pilot's reason for "unable".
   */
  holdShortInClearance(ac: Aircraft, route: string[], twy: string): { idx: number; twy: string; text: string } | { error: string } {
    const r = this.checkHoldShort(ac, route, 1, twy);
    if ('error' in r) return r;
    return { ...r, text: `, hold short of ${this.twyWord()}${r.twy}` };
  }

  /** Arm a hold short validated by holdShortInClearance (after the route is committed). */
  armHoldShort(ac: Aircraft, hs: { idx: number; twy: string }): void {
    ac.holdShort = { twy: hs.twy, idx: hs.idx, reported: false };
  }

  /**
   * Re-issued taxi instruction for an aircraft that is already taxiing (ICAO resume, Doc 4444
   * 12.3.4.7: there is no "continue taxi"). Keeps the route and restates what is left of it.
   */
  resume(ac: Aircraft, cmd: Command): { phrase: string } | { error: string } {
    const ap = this.ap;
    const rest = ac.route.slice(ac.seg);
    const via = routeTaxiways(ap, rest).join(', ');
    // Doc 4444 7.6.3.1.1.2: a taxi limit beyond a runway needs a hold short (or a crossing clearance).
    const next = this.g.nextCrossing(ac);
    const rwyHs = next ? `, hold short of runway ${this.g.activeName.get(next)}` : '';
    let hs: { idx: number; twy: string } | null = null;
    let hsText = '';
    if (cmd.taxiway) {
      const r = this.checkHoldShort(ac, ac.route, ac.seg + 1, cmd.taxiway);
      if ('error' in r) {
        this.host.atc(ac, `${ac.spoken}, ${this.clearanceHead(ac)}${via ? ` via ${via}` : ''}, hold short of ${this.twyWord()}${cmd.taxiway.toUpperCase()}.`);
        this.host.pilot(ac, `${ac.spoken}, ${r.error}.`, 'warn');
        return { error: `${ac.callsign}: ${r.error}.` };
      }
      hs = r;
      hsText = `, hold short of ${this.twyWord()}${r.twy}`;
    }
    const prio = this.takePriority(ac);
    const clearance = `${this.clearanceHead(ac)}${via ? ` via ${via}` : ''}${hsText}${rwyHs}`;
    const phrase = `${ac.spoken}, ${clearance}.`;
    this.host.atc(ac, phrase);
    if ('error' in prio) {
      this.host.pilot(ac, `${ac.spoken}, ${prio.error}.`, 'warn');
      return { error: `${ac.callsign}: ${prio.error}.` };
    }
    this.release(ac);
    if (hs) this.armHoldShort(ac, hs);
    this.host.readback(ac, `${clearance.charAt(0).toUpperCase()}${clearance.slice(1)}, ${ac.spoken}.`);
    return { phrase };
  }

  private clearanceHead(ac: Aircraft): string {
    if (ac.kind === 'arrival') return `taxi to ${ac.stand ? (this.ap.nodes.get(ac.stand)?.stand ?? 'stand') : 'stand'}`;
    return this.g.icao ? `taxi to holding point runway ${ac.runway.name}` : `runway ${ac.runway.name}, taxi`;
  }

  /** Clear the stops a resume instruction releases. */
  private release(ac: Aircraft): void {
    ac.heldByAtc = false;
    ac.holdShort = null;
    ac.headOn = null;
    // The new instruction replaces any follow / give way / behind (see the header).
    ac.sequence = null;
    this.deadlockReported.delete(ac.id);
  }

  /**
   * An aircraft told to continue while in a head-on conflict gets priority: the other aircraft holds
   * clear until it has passed. Refused when we already face traffic that cannot hold clear of us.
   */
  private takePriority(ac: Aircraft): { ok: true } | { error: string } {
    // The resume cancels this aircraft's own follow / give way / behind (release), so it no longer
    // waits for that traffic: if they are head-on, the traffic now holds clear instead.
    const skip = (o: Aircraft) => o === ac || o.phase !== 'taxi' || o.sequence?.cs === ac.callsign;
    for (const o of this.g.aircraft) {
      if (skip(o)) continue;
      const mine = this.headOnWith(ac, o);
      if (!mine) continue;
      const theirs = this.headOnWith(o, ac);
      if (theirs?.committed && !mine.committed) return { error: `unable, the ${this.describe(o)} is already on ${mine.twy} opposite direction` };
    }
    ac.sequence = null;
    for (const o of this.g.aircraft) {
      if (skip(o) || !this.headOnWith(ac, o)) continue;
      o.sequence = { kind: this.g.icao ? 'giveWay' : 'behind', cs: ac.callsign, implicit: true };
      o.headOn = null;
    }
    return { ok: true };
  }

  /** "giving way to" / "following" / "holding for", for the aircraft's own sequence. */
  private waitingWord(ac: Aircraft): string {
    const k = ac.sequence?.kind;
    return k === 'follow' ? 'following' : k === 'giveWay' ? 'giving way to' : 'holding for';
  }

  /**
   * The instruction would close a circular wait: the pilot queries it (14 CFR 91.123(a), SERA.8015
   * (b)(2)) and does not comply. Small penalty: the controller issued conflicting instructions.
   */
  private queryCircular(ac: Aircraft, x: Aircraft, loop: Aircraft[], kind: SequenceKind): string {
    const last = loop[loop.length - 1];
    const told = last.push?.after ? 'to push back after we pass' : last.sequence?.kind === 'follow' ? 'to follow us' : last.sequence?.kind === 'giveWay' ? 'to give way to us' : 'to hold for us';
    const asked = kind === 'follow' ? 'follow' : kind === 'giveWay' ? 'give way to' : 'hold for';
    const who = last === x ? `the ${this.describe(x)} was told ${told}` : `the ${this.describe(last)} was told ${told}, and it is waiting for the ${this.describe(x)}`;
    this.host.pilot(ac, `${this.station()}, ${ac.spoken}, confirm ${asked} the ${this.describe(x)}? We understood ${who}.`, 'warn');
    const names = [ac, ...loop].map((a) => a.callsign).join(' → ');
    this.host.conflicting(ac, `Conflicting taxi instructions: ${names} would all wait for each other`);
    if (last.push?.after) return `${ac.callsign} queried it: ${last.callsign} is already waiting to push until ${ac.callsign} has passed. To change the order, hold ${last.callsign}'s push (H) first.`;
    const fix = this.g.icao ? `re-issue ${last.callsign}'s taxi instruction` : `tell ${last.callsign} "continue taxiing"`;
    return `${ac.callsign} queried it: ${last.callsign} is already waiting for ${ac.callsign}. To change the order, ${fix} first, which cancels its ${last.sequence?.kind === 'follow' ? 'follow' : this.g.icao ? 'give way' : 'hold'}.`;
  }

  /** Apply one of the taxi commands handled here. Returns an error message, or null on success. */
  issue(ac: Aircraft, cmd: Command): string | null {
    const cs = ac.spoken;
    const unable = (why: string): string => {
      this.host.pilot(ac, `${cs}, ${why}.`, 'warn');
      return `${ac.callsign}: ${why}.`;
    };
    switch (cmd.kind) {
      case 'holdShortOf': {
        const twy = cmd.taxiway ?? this.suggestions(ac).holdShort;
        if (!twy) return unable('say again the taxiway to hold short of');
        if (ac.holdShort?.reported) return unable(`we are holding short of ${ac.holdShort.twy}, request taxi instructions`);
        const r = this.checkHoldShort(ac, ac.route, ac.seg + 1, twy);
        if ('error' in r) return unable(r.error);
        this.armHoldShort(ac, r);
        // FAA 2-4-3: hold short read back. ICAO 1.4.8 f: "HOLDING SHORT" (ROGER / WILCO not enough).
        this.host.readback(ac, this.g.icao ? `Holding short of ${r.twy}, ${cs}.` : `Hold short of taxiway ${r.twy}, ${cs}.`);
        return null;
      }
      case 'follow':
      case 'giveWay':
      case 'behind': {
        const x = this.trafficFor(ac, cmd);
        if (!x || x === ac) return unable('say again the traffic');
        if (!isGroundTraffic(x)) return unable(`we don't see ${x.spoken} taxiing`);
        const ok = this.canHoldFor(ac, x);
        if (!ok.ok) return unable(`we are already on ${ok.twy} facing the ${this.describe(x)}, it will have to give way`);
        // "Follow" needs traffic going our way; one crossing our route or coming toward us can't be followed.
        const rel = this.relation(ac, x);
        if (!rel) return unable(`the ${this.describe(x)} is not on our way`);
        if (cmd.kind === 'follow' && (rel === 'crossing' || rel === 'headOn')) return unable(`we can't follow the ${this.describe(x)}, it is ${rel === 'headOn' ? 'coming toward us' : 'crossing our route'}. ${this.g.icao ? 'Give way to it' : 'Behind it'}?`);
        const loop = this.circularWait(ac, x);
        if (loop) {
          const last = loop[loop.length - 1];
          // The traffic was only holding because we were told to continue: it is released now.
          if (last.sequence?.implicit) last.sequence = null;
          else return this.queryCircular(ac, x, loop, cmd.kind);
        }
        const d = this.describe(x);
        ac.sequence = { kind: cmd.kind, cs: x.callsign };
        ac.headOn = null;
        // The other pilot hears it on frequency and goes ahead.
        if (x.headOn === ac.id) x.headOn = null;
        if (cmd.kind === 'behind') {
          // FAA "continue taxiing ... behind (traffic)" also releases a hold.
          ac.heldByAtc = false;
          if (ac.holdShort?.reported) ac.holdShort = null;
        }
        const rb = cmd.kind === 'follow' ? `Follow the ${d}` : cmd.kind === 'giveWay' ? `Giving way to the ${d}` : `Behind the ${d}`;
        this.host.readback(ac, `${rb}, ${cs}.`);
        return null;
      }
      case 'expedite': {
        ac.expedite = { mode: ac.crossCleared.size > 0 ? 'cross' : 'taxi', moved: false };
        this.host.pilot(ac, this.g.icao ? `Expediting, ${cs}.` : `Without delay, ${cs}.`);
        return null;
      }
      case 'continueTaxi': {
        let hs: { idx: number; twy: string } | null = null;
        if (cmd.taxiway) {
          const r = this.checkHoldShort(ac, ac.route, ac.seg + 1, cmd.taxiway);
          if ('error' in r) return unable(r.error);
          hs = r;
        }
        const prio = this.takePriority(ac);
        if ('error' in prio) return unable(prio.error);
        this.release(ac);
        if (hs) {
          this.armHoldShort(ac, hs);
          this.host.readback(ac, `Continue taxiing, hold short of taxiway ${hs.twy}, ${cs}.`);
        } else this.host.pilot(ac, `Continuing, ${cs}.`);
        return null;
      }
      default:
        return null;
    }
  }
}
