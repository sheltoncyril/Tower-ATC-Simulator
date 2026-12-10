import type { Airport } from './airport';
import type { Aircraft, Game, RadioMsg } from './game';
import { dist, hdgDiff, headingOf, lerp, normHdg, sub } from './geom';

/*
 * Pushback from nose-in stands. Sources (see docs/RULES.md §5c):
 *
 * - ICAO phraseology, UK AMC1 SERA.14001 Appendix 1 1.4.4 (same as Doc 4444 12.3.4.6): a) pilot
 *   "[aircraft location] REQUEST PUSHBACK", b) "PUSHBACK APPROVED", c) "STAND BY", d) "PUSHBACK AT OWN
 *   DISCRETION", e) "EXPECT (number) MINUTES DELAY DUE (reason)". Only a) and b) are modelled; not
 *   answering is the game's "stand by".
 * - FAA: 7110.65 3-7-1 covers the movement area only; the gate area is a non-movement area where
 *   ramp control (an airline or the airport) approves pushes. The game has no separate ramp position,
 *   so the player approves pushes at US airports too, as "push back approved" (ramp wording, not in
 *   7110.65: an interpretation, stated in the rules file).
 * - The push crew watches for traffic: the tug does not push into an aircraft taxiing past behind
 *   (AIM 4-3-18 ¶2, the pilot's responsibility to avoid collision; the same see-and-avoid duty for the
 *   push crew). It waits until the lane behind is clear, so a push approved into traffic is delayed.
 * - Taxiing aircraft see a pushing aircraft (beacon on, tug attached) and stop short of it rather than
 *   collide (AIM 4-3-18 ¶2). The controller should have prevented that (7110.65 2-1-1: "The primary
 *   purpose of the ATC system is to prevent a collision involving aircraft operating in the system";
 *   Doc 4444 7.1.1.1 b: tower clearances prevent collisions between "aircraft operating on the
 *   manoeuvring area"), so a taxiing aircraft that has to stop for a push it was not told about costs
 *   PENALTY.groundConflict (taxi.ts).
 *
 * After the push the aircraft starts its engines on the taxilane (still blocking it) and then asks
 * for taxi. That is the classic ramp conflict: an arrival heading for a gate further down the lane
 * waits behind it unless the controller holds the push until the arrival has passed.
 */

export type PushState = 'request' | 'approved' | 'pushing' | 'held' | 'starting' | 'ready';

export interface Pushback {
  /**
   * request: at the stand asking for pushback. approved: the tug is connecting or waiting for traffic
   * behind to pass. pushing: moving backwards onto the taxilane. held: stopped by the controller
   * ("hold position") before or during the push. starting: engine start on the taxilane. ready:
   * asking for taxi.
   */
  state: PushState;
  /** Conditional push: wait for this aircraft (callsign) to pass behind first. */
  after?: string | null;
  /** Taxilane node the push ends on: the taxi route starts here. */
  node: string;
  /** 0..1 along the stand -> node push. */
  progress: number;
  /** Heading at the end of the push: the way the aircraft will taxi. */
  endHdg: number;
  /** When the current state began. */
  since: number;
  /** The crew has told the controller the push waits for traffic (said once). */
  toldWaiting?: boolean;
}

/** Pushback speed, m/s (about 3 kt: walking pace, as tug pushes are). */
export const PUSH_SPEED = 1.5;
/** Seconds from approval to the tug starting to push (tow bar connected, brakes released). */
export const TUG_CONNECT = 15;
/** Seconds for engine start on the taxilane before the crew asks for taxi. */
export const ENGINE_START = 45;
/** The tug waits while a taxiing aircraft is this close to the end of the push... */
const LANE_CLEAR = 90;
/** ...or will reach it within this route distance. */
const LANE_LOOKAHEAD = 250;

export interface PushHost {
  game: Game;
  pilot(ac: Aircraft, text: string, tone?: RadioMsg['tone']): void;
  call(ac: Aircraft, text: string, tone?: RadioMsg['tone']): void;
  /** The departure's route from its stand to its runway, if any. */
  routeFromStand(ac: Aircraft): string[] | null;
}

/** Is a push (requested, approved, under way, or the aircraft still on the lane before taxi) under way? */
export function pushing(ac: Aircraft): boolean {
  return !!ac.push && ac.push.state !== 'request' && ac.phase === 'holding' && ac.waitReason === 'stand';
}

/** The aircraft is physically moving backwards behind a tug. */
export function onTug(ac: Aircraft): boolean {
  return (ac.push?.state === 'pushing' || (ac.push?.state === 'held' && ac.push.progress > 0)) && ac.phase === 'holding';
}

export class PushRules {
  constructor(private host: PushHost) {}

  private get g(): Game {
    return this.host.game;
  }

  private get ap(): Airport {
    return this.host.game.airport;
  }

  /** The taxilane node a stand's push ends on. */
  laneNode(stand: string): string {
    return this.ap.out.get(stand)![0].to;
  }

  /** A departure appears nose-in at its stand, asking for pushback. */
  init(ac: Aircraft): void {
    const stand = this.ap.nodes.get(ac.stand!)!;
    const node = this.laneNode(ac.stand!);
    // Nose in: facing away from the taxilane, towards the terminal.
    ac.hdg = headingOf(sub(stand.pos, this.ap.nodes.get(node)!.pos));
    ac.push = { state: 'request', node, progress: 0, endHdg: ac.hdg, since: this.g.t };
  }

  /**
   * "Pushback approved": the tug connects and the push starts once the lane behind is clear. Also
   * resumes a held push (the tug is already connected then). `after`: a conditional push that
   * waits for that aircraft to pass behind first.
   */
  approve(ac: Aircraft, after: Aircraft | null = null): void {
    const p = ac.push!;
    const resuming = p.state === 'held';
    p.state = 'approved';
    // A resumed push needs no new tug connection.
    p.since = resuming ? this.g.t - TUG_CONNECT : this.g.t;
    p.after = after?.callsign ?? null;
    p.toldWaiting = false;
    ac.waitTime = 0;
    if (resuming) return;
    // Tail towards where the taxi will not go: the nose ends up pointing along the route.
    const route = this.host.routeFromStand(ac);
    const lane = this.ap.nodes.get(p.node)!.pos;
    const next = route && route[1] === p.node && route[2] ? this.ap.nodes.get(route[2])?.pos : undefined;
    p.endHdg = next ? headingOf(sub(next, lane)) : normHdg(ac.hdg + 180);
  }

  /** The taxiing aircraft the tug is waiting for, if any. */
  blockingTraffic(ac: Aircraft): Aircraft | null {
    const p = ac.push!;
    const end = this.ap.nodes.get(p.node)!.pos;
    for (const o of this.g.aircraft) {
      if (o === ac || o.phase === 'parked' || this.g.isAirborne(o)) continue;
      // Another aircraft already on (or pushing onto) the same spot.
      if (o.push && pushing(o) && o.push.node === p.node && (o.push.state === 'pushing' || o.push.state === 'held' || o.push.state === 'starting' || o.push.state === 'ready')) return o;
      if (o.phase !== 'taxi') continue;
      // Taxiing traffic told to give way to / follow this aircraft holds for it: push.
      if (o.sequence?.cs === ac.callsign) continue;
      // A push resumed part-way: the aircraft is already partly in the taxilane, so stopped traffic
      // is waiting for it (it cannot pass): finish the push rather than wait for each other for ever.
      if (p.progress > 0 && o.speed < 0.5) continue;
      if (dist(o.pos, end) < LANE_CLEAR) return o;
      if (o.speed < 0.5) continue;
      const ahead = this.routeDistanceTo(o, p.node);
      if (ahead !== null && ahead < LANE_LOOKAHEAD) return o;
    }
    return null;
  }

  /**
   * Taxiing traffic whose route still passes behind this stand (through the push's end point), nearest
   * first: the traffic a push now would get in the way of. Shown on the strip so the controller can
   * decide who goes first; nothing is decided for them.
   */
  crossingTraffic(ac: Aircraft): Aircraft | null {
    const p = ac.push;
    if (!p) return null;
    let best: Aircraft | null = null;
    let bestD = Infinity;
    for (const o of this.g.aircraft) {
      if (o === ac || o.phase !== 'taxi' || o.sequence?.cs === ac.callsign) continue;
      const d = this.routeDistanceTo(o, p.node);
      if (d !== null && d < bestD) {
        bestD = d;
        best = o;
      }
    }
    return best;
  }

  /** `x` has yet to pass behind the stand: the spot is on its route ahead, or it is still close to it. */
  stillToPass(x: Aircraft, node: string): boolean {
    if (x.phase !== 'taxi') return false;
    return this.routeDistanceTo(x, node) !== null || dist(x.pos, this.ap.nodes.get(node)!.pos) < 40;
  }

  /** "Hold position" to an aircraft whose push is approved or under way: the tug stops. */
  hold(ac: Aircraft): void {
    const p = ac.push!;
    p.state = 'held';
    p.since = this.g.t;
    p.after = null;
    ac.speed = 0;
    ac.waitTime = 0;
  }

  /** The push is approved but not finished: the controller may still stop it. */
  canHold(ac: Aircraft): boolean {
    return ac.push?.state === 'approved' || ac.push?.state === 'pushing';
  }

  /**
   * The crew is waiting for the controller (counts on the strip's wait timer): asking for push,
   * held by the controller, or ready to taxi. Not while the tug connects, pushes or engines start.
   */
  waitingForAtc(ac: Aircraft): boolean {
    const s = ac.push?.state;
    return s === undefined || s === 'request' || s === 'held' || s === 'ready';
  }

  /** Route distance from `o` to `node` if it lies on its route ahead. */
  routeDistanceTo(o: Aircraft, node: string): number | null {
    let acc = 0;
    let p = o.pos;
    for (let i = o.seg + 1; i < o.route.length; i++) {
      const n = this.ap.nodes.get(o.route[i]);
      if (!n) return null;
      acc += dist(p, n.pos);
      if (o.route[i] === node) return acc;
      p = n.pos;
      if (acc > 2000) return null;
    }
    return null;
  }

  /** Per step while the aircraft is at (or behind the tug next to) its stand. */
  update(ac: Aircraft, dt: number): void {
    const p = ac.push;
    if (!p) return;
    const t = this.g.t;
    switch (p.state) {
      case 'request':
      case 'ready':
        return;
      case 'held':
        ac.speed = 0;
        return;
      case 'approved': {
        if (t - p.since < TUG_CONNECT) return;
        // Conditional push: the named aircraft first passes behind.
        if (p.after) {
          const x = this.g.byCallsign(p.after);
          if (x && this.stillToPass(x, p.node)) return;
          p.after = null;
        }
        const o = this.blockingTraffic(ac);
        if (o) {
          if (!p.toldWaiting && t - p.since > TUG_CONNECT + 5) {
            p.toldWaiting = true;
            this.host.pilot(ac, `${ac.spoken}, the ground crew is holding the push for the ${this.g.describeTraffic(o)} passing behind.`, 'warn');
          }
          return;
        }
        p.state = 'pushing';
        p.since = t;
        return;
      }
      case 'pushing': {
        const from = this.ap.nodes.get(ac.stand!)!.pos;
        const to = this.ap.nodes.get(p.node)!.pos;
        const L = Math.max(1, dist(from, to));
        p.progress = Math.min(1, p.progress + (PUSH_SPEED * dt) / L);
        ac.pos = lerp(from, to, p.progress);
        ac.speed = PUSH_SPEED;
        // Straight back, then the tug swings the tail round for the last part of the push.
        const noseIn = headingOf(sub(from, to));
        const swing = Math.max(0, (p.progress - 0.55) / 0.45);
        ac.hdg = normHdg(noseIn + hdgDiff(noseIn, p.endHdg) * swing);
        if (p.progress >= 1) {
          ac.pos = { ...to };
          ac.hdg = p.endHdg;
          ac.speed = 0;
          p.state = 'starting';
          p.since = t;
        }
        return;
      }
      case 'starting':
        if (t - p.since < ENGINE_START) return;
        p.state = 'ready';
        p.since = t;
        ac.waitTime = 0;
        this.host.call(ac, this.g.icao ? `${ac.spoken}, request taxi.` : `${ac.spoken}, ready to taxi.`);
        return;
    }
  }

  /** Strip status at the stand. */
  status(ac: Aircraft): string | null {
    const p = ac.push;
    if (!p) return null;
    const gate = this.ap.nodes.get(ac.stand!)?.stand ?? 'gate';
    switch (p.state) {
      case 'request': {
        const o = this.crossingTraffic(ac);
        return `Request pushback at ${gate}${o ? `, ${o.callsign} taxiing behind` : ''}`;
      }
      case 'approved':
        if (p.after) return `Push after ${p.after} has passed behind`;
        if (this.g.t - p.since < TUG_CONNECT) return 'Pushback approved, tug connecting';
        return 'Push waiting for traffic behind';
      case 'held':
        return p.progress > 0 ? `Push stopped, holding at ${gate}` : `Push approval held at ${gate}`;
      case 'pushing':
        return `Pushing back from ${gate}`;
      case 'starting':
        return 'Pushed back, starting engines';
      case 'ready':
        return `Ready to taxi, pushed from ${gate}`;
    }
  }

  /** The reminder a waiting crew makes. */
  reminder(ac: Aircraft): string | null {
    const p = ac.push;
    if (!p) return null;
    if (p.state === 'request') return `${ac.spoken}, still waiting for pushback.`;
    if (p.state === 'held') return `${ac.spoken}, still holding on the push.`;
    if (p.state === 'ready') return `${ac.spoken}, still waiting for taxi clearance.`;
    return '';
  }
}
