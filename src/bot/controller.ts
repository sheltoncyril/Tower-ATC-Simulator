import type { Aircraft, CommandKind, Game } from '../sim/game';
import { OPS_CALLSIGN } from '../sim/game';
import { parseCommand } from '../sim/phraseology';
import { candidates, opsCandidates } from '../sim/suggest';

/*
 * An automated controller that plays a shift the way a careful player would.
 *
 * Rules it keeps to, so that what it proves holds for a human player too:
 * - It sees only what the game shows a player: the public Game API that the strips, labels, radio and
 *   scope are drawn from (aircraft state, available instructions, wake timers, runway blockers). No
 *   private fields, no `as any`, no peeking at random number generators or scheduled events.
 * - It talks on the radio. Every instruction is a typed transmission ("SWA123, runway 27, cleared to
 *   land") that goes through the same parser as the radio box, so it also checks that the phraseology
 *   the game suggests is understood. A transmission the parser reads as a different instruction is a
 *   game bug, and is recorded in `radioErrors`.
 * - It never changes the level: same traffic, weather, emergencies and penalties as a player gets.
 *
 * It is conservative rather than fast: it would rather hold a departure than risk a penalty, so its
 * scores show the floor a careful controller reaches, not the best possible one.
 */

/** Seconds between two attempts at the same instruction to the same aircraft after it was refused. */
const RETRY_AFTER = 15;
/** An arrival this close to the threshold (metres) keeps the runway for itself. */
const ARRIVAL_PROTECT_TAKEOFF = 5500;
const ARRIVAL_PROTECT_CROSS = 3500;
/** Emergencies get a wider berth: nothing goes onto their runway while they are this close. */
const EMERGENCY_PROTECT = 9000;
/** Metres clear of other aircraft needed where a crossing comes off the runway. */
const CROSS_ROOM = 120;
/** No departure off a close parallel while an arrival on it is inside this distance (metres). */
const CLOSE_PARALLEL_ARRIVAL = 7000;
/** Clear an arrival to land inside this distance from the threshold (metres). */
const LANDING_CLEARANCE_AT = 4000;

export interface BotTransmission {
  t: number;
  text: string;
  ok: boolean;
  message: string;
}

export interface BotOptions {
  /** Keep every transmission (for debugging a shift). Default false: only refused ones are kept. */
  keepAll?: boolean;
}

export class BotController {
  /** Transmissions sent (all when keepAll, else only refused ones). */
  readonly transmissions: BotTransmission[] = [];
  /** Phrases the radio parser read as something else, or could not read at all. */
  readonly radioErrors: string[] = [];
  /** Instructions the game refused, by kind. */
  readonly refused = new Map<CommandKind, number>();
  sent = 0;
  /** Seconds (bot ticks) a ready departure was held, by reason: where the bot's delays come from. */
  readonly holds = new Map<string, number>();
  private readonly lastTry = new Map<string, number>();
  /** "Taxiing aircraft>pusher" pairs where the taxiing one was told to go first. */
  private readonly released = new Set<string>();

  constructor(
    readonly g: Game,
    private readonly opts: BotOptions = {},
  ) {}

  /** Decide and transmit everything that is due now. Call about once a second of game time. */
  tick(): void {
    const g = this.g;
    if (g.over || g.won) return;
    this.ops();
    this.reTaxiAfterRunwayChange();
    for (const ac of [...g.aircraft]) {
      if (!g.aircraft.includes(ac)) continue;
      this.always(ac);
      if (ac.kind === 'arrival' && (ac.phase === 'final' || ac.phase === 'goaround')) this.arrival(ac);
      else if (ac.phase === 'landing') this.rollout(ac);
      else if (ac.phase === 'taxi') this.taxiing(ac);
      else if (ac.phase === 'holding') this.holding(ac);
      else if (ac.phase === 'lined') this.lined(ac);
    }
  }

  // ---------------------------------------------------------------------------
  // Radio
  // ---------------------------------------------------------------------------

  /** Transmit an instruction from the radio box's own suggestions (or `phrase`), parsed like typed text. */
  private say(ac: Aircraft | string, kind: CommandKind, opts: { phrase?: string; runway?: string; traffic?: string } = {}): boolean {
    const g = this.g;
    const cs = typeof ac === 'string' ? ac : ac.callsign;
    const key = `${cs}:${kind}:${opts.runway ?? ''}:${opts.traffic ?? ''}`;
    const last = this.lastTry.get(key);
    if (last !== undefined && g.t - last < RETRY_AFTER) return false;
    let phrase = opts.phrase;
    if (!phrase && typeof ac !== 'string') {
      const c = candidates(g, ac).filter((x) => x.kind === kind);
      const plain = c.filter((x) => !/without delay|if able/.test(x.phrase));
      // A named runway must be in the phrase; otherwise the plainest wording (the first one offered).
      const pick = opts.runway ? c.find((x) => new RegExp(`\\b${opts.runway}\\b`).test(x.phrase)) : (plain[0] ?? c[0]);
      phrase = pick?.phrase;
    }
    if (!phrase) return false;
    const text = `${cs}, ${phrase}`;
    const parsed = parseCommand(text, g);
    if (!parsed.ok || parsed.command.kind !== kind || parsed.command.callsign !== cs) {
      this.radioErrors.push(`${text} -> ${parsed.ok ? `${parsed.command.callsign} ${parsed.command.kind}` : parsed.error}`);
      this.lastTry.set(key, g.t);
      return false;
    }
    const res = g.issue(parsed.command);
    this.sent++;
    if (!res.ok) {
      this.lastTry.set(key, g.t);
      this.refused.set(kind, (this.refused.get(kind) ?? 0) + 1);
    } else this.lastTry.delete(key);
    if (this.opts.keepAll || !res.ok) this.transmissions.push({ t: g.t, text, ok: res.ok, message: res.message });
    return res.ok;
  }

  // ---------------------------------------------------------------------------
  // What the scope shows
  // ---------------------------------------------------------------------------

  /** Runways that share pavement (same runway, or crossing ones). */
  private conflicts(a: string, b: string): boolean {
    if (a === b) return true;
    const ra = this.g.airport.runways.find((r) => r.id === a);
    const rb = this.g.airport.runways.find((r) => r.id === b);
    return !!ra && !!rb && ra.nodes.some((n) => rb.nodes.includes(n));
  }

  /** Something is on, entering, or cleared onto the runway (or a runway crossing it). */
  private runwayBusy(rid: string, self?: Aircraft): boolean {
    const g = this.g;
    if (g.runwayBlocker(rid, self)) return true;
    for (const o of g.aircraft) {
      if (o === self || !this.conflicts(o.runwayId, rid)) continue;
      if (o.phase === 'takeoff' || o.phase === 'lineup' || o.phase === 'lined' || o.phase === 'landing' || o.phase === 'stopped') return true;
      if (o.phase === 'holding' && o.waitReason === 'runway') return true;
      if (o.takeoffCleared && o.phase !== 'climb') return true;
    }
    for (const o of g.aircraft) {
      if (o !== self && o.phase === 'taxi' && [...o.crossCleared].some((r) => this.conflicts(r, rid))) return true;
    }
    if (g.vehicleBlocks(rid)) return true;
    return false;
  }

  /** An arrival for this runway (or one crossing it) is closer than `within` metres. */
  private arrivalSoon(rid: string, within: number): boolean {
    return this.g.aircraft.some(
      (f) => f.kind === 'arrival' && f.phase === 'final' && this.conflicts(f.runwayId, rid) && f.finalDist < (f.emergency ? Math.max(within, EMERGENCY_PROTECT) : within),
    );
  }

  /** Taxiing traffic that will pass the end of this aircraft's push soon and is not told to wait for it. */
  private pushInTheWay(ac: Aircraft): boolean {
    const g = this.g;
    const node = g.airport.nodes.get(ac.push!.node);
    if (!node) return false;
    return g.aircraft.some((o) => {
      if (o === ac || o.phase !== 'taxi' || o.sequence?.cs === ac.callsign || ac.push!.after === o.callsign) return false;
      if (this.waitsAnyway(o, ac)) return false;
      const i = o.route.indexOf(ac.push!.node, o.seg + 1);
      return i >= 0 && Math.hypot(o.pos.x - node.pos.x, o.pos.y - node.pos.y) < (o.emergency ? 1500 : 400);
    });
  }

  /**
   * Traffic that the push does not hold up: it is taxiing to this very stand (it needs the push to happen),
   * or it has been stopped for a while on its own account (queued), so the push can go first.
   */
  private waitsAnyway(o: Aircraft, pusher: Aircraft): boolean {
    return (!!o.stand && o.stand === pusher.stand) || (o.speed < 0.5 && o.waitTime > 30);
  }

  /** A go-around in progress, or an arrival close in whose runway is still occupied (it may go around). */
  private goAroundRisk(dep: Aircraft): boolean {
    const g = this.g;
    return g.aircraft.some((a) => {
      if (a.kind !== 'arrival' || a === dep) return false;
      if (a.phase === 'goaround') return true;
      if (a.phase !== 'final' || a.finalDist > 4000) return false;
      const b = g.runwayBlocker(a.runwayId, a);
      return !!b && b !== dep && !this.landedAheadFaa(a, b);
    });
  }

  /**
   * There is room on the far side of the runway: no aircraft waiting near where the crossing comes off it,
   * so the crossing aircraft won't stop in the queue with its tail still over the runway.
   */
  private roomBeyond(ac: Aircraft, rid: string): boolean {
    const g = this.g;
    const nodes = g.airport.nodes;
    let onRunway = false;
    for (let i = ac.seg + 1; i < ac.route.length; i++) {
      const n = nodes.get(ac.route[i]);
      if (!n) return true;
      if (n.runways.includes(rid)) onRunway = true;
      else if (onRunway) {
        return !g.aircraft.some((o) => o !== ac && o.phase !== 'parked' && !g.isAirborne(o) && Math.hypot(o.pos.x - n.pos.x, o.pos.y - n.pos.y) < CROSS_ROOM);
      }
    }
    return true;
  }

  /** A departure from this runway is still low over it (or just airborne): no new roll yet. */
  private airborneAhead(ac: Aircraft): boolean {
    return this.g.aircraft.some((o) => o !== ac && o.phase === 'climb' && o.runwayId === ac.runwayId && o.alt < 250);
  }

  private remaining(ac: Aircraft): number {
    const nodes = this.g.airport.nodes;
    let d = 0;
    let p = ac.pos;
    for (let i = ac.seg + 1; i < ac.route.length; i++) {
      const n = nodes.get(ac.route[i]);
      if (!n) break;
      d += Math.hypot(n.pos.x - p.x, n.pos.y - p.y);
      p = n.pos;
    }
    return d;
  }

  /** Who `a` ends up waiting for along follow / give way / behind instructions. */
  private waitsForChain(a: Aircraft, first: Aircraft): boolean {
    let x: Aircraft | undefined = first;
    for (let i = 0; x && i < 12; i++) {
      if (x === a) return true;
      x = x.sequence ? this.g.byCallsign(x.sequence.cs) : undefined;
    }
    return false;
  }

  // ---------------------------------------------------------------------------
  // Decisions
  // ---------------------------------------------------------------------------

  /** Things that are answered at once, whatever the phase. */
  private always(ac: Aircraft): void {
    const cmds = this.g.available(ac);
    if (cmds.includes('alertFire')) this.say(ac, 'alertFire');
    // A careful controller listens to every readback.
    if (ac.readbackError && cmds.includes('correctReadback')) this.say(ac, 'correctReadback');
  }

  private ops(): void {
    const g = this.g;
    const ops = g.opsAvailable();
    const insp = this.inspectionRunway();
    const emergencyInbound = (rid: string) => g.aircraft.some((a) => a.emergency && a.kind === 'arrival' && (a.phase === 'final' || a.phase === 'goaround') && this.conflicts(a.runwayId, rid));
    if (ops.includes('opsVacate') && insp && emergencyInbound(insp)) {
      const c = opsCandidates(g).find((x) => x.kind === 'opsVacate');
      if (c) this.say(OPS_CALLSIGN, 'opsVacate', { phrase: c.phrase });
      return;
    }
    if (ops.includes('opsEnter') && g.inspectionRunwayFree() && !(insp && emergencyInbound(insp))) {
      const c = opsCandidates(g).find((x) => x.kind === 'opsEnter');
      if (c) this.say(OPS_CALLSIGN, 'opsEnter', { phrase: c.phrase });
    }
  }

  /** The runway the inspection vehicle wants or is on (from its strip). */
  private inspectionRunway(): string | null {
    const g = this.g;
    // The strip names the runway ("Requesting runway 27 ..."): the inspection closes it and crossing ones.
    const m = /runway (\S+)/.exec(g.opsStatus());
    if (!m) return null;
    return g.airport.runways.find((r) => r.ends.some((e) => e.name === m[1]))?.id ?? null;
  }

  private arrival(ac: Aircraft): void {
    const g = this.g;
    if (ac.phase !== 'final') return;
    const cmds = g.available(ac);
    // An emergency crew asking for another runway gets it (14 CFR 91.3) while it can still turn onto it.
    if (ac.requestRunway && ac.requestRunway !== ac.runway.name && g.canSwitchRunway(ac) && g.runwayUsable(ac, ac.requestRunway)) {
      if (this.say(ac, 'continueApproach', { runway: ac.requestRunway, phrase: g.icao ? `continue approach runway ${ac.requestRunway}` : `runway ${ac.requestRunway}, continue` })) return;
    }
    const closed = g.runwayClosed(ac.runwayId);
    if (closed && !ac.landingCleared && ac.finalDist < 3000 && cmds.includes('goAround')) {
      this.say(ac, 'goAround');
      return;
    }
    if (!closed && cmds.includes('clearLand') && ac.finalDist < LANDING_CLEARANCE_AT) {
      // ICAO Doc 4444 7.10.2: not before the preceding landing aircraft has crossed the threshold.
      const ahead = g.aircraft.some((o) => o !== ac && o.kind === 'arrival' && o.phase === 'final' && o.runwayId === ac.runwayId && o.finalDist < ac.finalDist);
      if (!ahead) this.say(ac, 'clearLand', { runway: ac.runway.name });
    }
    // Traffic close behind (or waiting to depart): the first exit it can make without firm braking.
    if (ac.landingCleared && !ac.assignedExit && cmds.includes('exitVia') && this.runwayWanted(ac)) this.earlyExit(ac);
    // Runway still occupied on short final: send it around.
    if (ac.landingCleared && ac.finalDist < 300 && ac.finalDist > 120 && cmds.includes('goAround')) {
      const b = g.runwayBlocker(ac.runwayId, ac);
      if (b && !this.landedAheadFaa(ac, b)) this.say(ac, 'goAround');
    }
  }

  /** Someone needs this arrival's runway soon after it lands. */
  private runwayWanted(ac: Aircraft): boolean {
    const g = this.g;
    return g.aircraft.some(
      (o) =>
        o !== ac &&
        this.conflicts(o.runwayId, ac.runwayId) &&
        ((o.kind === 'arrival' && o.phase === 'final' && (o.emergency || o.finalDist < ac.finalDist + 9000)) ||
          (o.kind === 'departure' && o.phase === 'holding' && o.waitReason === 'holdingPoint') ||
          (o.phase === 'taxi' && o.waitingCross !== null)),
    );
  }

  /** Assign the first exit the crew can make with normal braking (it vacates soonest). */
  private earlyExit(ac: Aircraft): void {
    const g = this.g;
    const e = g.exitOptions(ac).find((x) => x.valid && x.reachable && !x.firm);
    if (!e) return;
    const c = candidates(g, ac).find((x) => x.kind === 'exitVia' && x.phrase.endsWith(` ${e.name}`) && !x.phrase.startsWith('if able'));
    if (c) this.say(ac, 'exitVia', { phrase: c.phrase, traffic: e.name });
  }

  /** Landing roll: hurry it off when an emergency, or an arrival close behind, needs the runway. */
  private rollout(ac: Aircraft): void {
    const g = this.g;
    const cmds = g.available(ac);
    if (!ac.assignedExit && cmds.includes('exitVia') && this.runwayWanted(ac)) this.earlyExit(ac);
    const urgent = g.aircraft.some((o) => o.kind === 'arrival' && o.phase === 'final' && o.runwayId === ac.runwayId && (o.emergency ? o.finalDist < 9000 : o.finalDist < 2500));
    if (urgent && !ac.expediteVacate && cmds.includes('expedite') && g.expediteReason(ac, 'vacate')) this.say(ac, 'expedite');
  }

  /** FAA 3-10-3: a landed arrival far enough down the runway in daylight is not a reason to go around. */
  private landedAheadFaa(ac: Aircraft, o: Aircraft): boolean {
    const g = this.g;
    if (g.icao || !g.daylight || o.kind !== 'arrival' || g.isAirborne(o) || o.runwayId !== ac.runwayId) return false;
    return g.alongFrom(ac.runway, o.pos) >= 1830;
  }

  /**
   * After a runway change: crews that can't take the old runway's tailwind are re-taxied, and so is
   * everyone queued behind them for the old runway (they could not get past). Last in the queue turns
   * first, one at a time, so nobody turns into an aircraft still coming up behind it. A crew still
   * rolling can't turn around: it is stopped first ("hold position") and re-taxied once it has stopped.
   */
  private reTaxiAfterRunwayChange(): void {
    const g = this.g;
    const old = g.aircraft.filter((a) => a.kind === 'departure' && g.canReTaxi(a) && g.departureRunwayOptions(a)[0] === a.runway.name);
    const wants = old.filter((a) => a.requestRunway && a.requestRunway !== a.runway.name);
    if (!wants.length) return;
    const front = Math.min(...wants.map((a) => this.remaining(a)));
    const target = g.departureRunwayOptions(wants[0]).find((n) => n !== wants[0].runway.name)!;
    const queue = old.filter((a) => this.remaining(a) >= front).sort((a, b) => this.remaining(b) - this.remaining(a));
    for (const a of queue) {
      if (a.phase === 'taxi' && a.speed > 0.5) {
        if (!a.heldByAtc) this.say(a, 'holdPosition');
        return;
      }
      if (!this.say(a, 'taxi', { runway: target })) return;
    }
  }

  private holding(ac: Aircraft): void {
    const g = this.g;
    const cmds = g.available(ac);
    if (ac.waitReason === 'holdingPoint') {
      this.departure(ac);
      return;
    }
    // A push approved earlier that has not started yet, with traffic now about to pass behind the stand:
    // hold it, so the traffic is not stopped by the tug coming out in front of it.
    if (ac.waitReason === 'stand' && ac.push && ac.push.progress === 0 && cmds.includes('holdPosition') && this.pushInTheWay(ac)) {
      this.say(ac, 'holdPosition');
      return;
    }
    if (ac.waitReason === 'stand' && ac.push && cmds.includes('pushback')) {
      // Pushback (pushback.ts): only once no taxiing aircraft will pass behind the stand.
      const x = g.pushCrossingTraffic(ac);
      if ((!x || this.waitsAnyway(x, ac)) && !this.pushInTheWay(ac)) this.say(ac, 'pushback');
      return;
    }
    if (cmds.includes('taxi')) this.say(ac, 'taxi');
  }

  private taxiing(ac: Aircraft): void {
    const g = this.g;
    const cmds = g.available(ac);
    // Head-on on a taxiway: tell this one to give way (ICAO) / pass behind (FAA). If it cannot (already on
    // the taxiway), the other aircraft gets the instruction on its own turn.
    if (ac.headOn != null) {
      const traffic = g.aircraft.find((o) => o.id === ac.headOn);
      const seq = cmds.find((k) => k === 'giveWay' || k === 'behind');
      const done = !!seq && !!traffic && !this.waitsForChain(ac, traffic) && this.say(ac, seq, { traffic: traffic.callsign, phrase: `${seq === 'giveWay' ? 'give way to' : 'behind'} ${traffic.callsign}` });
      if (!done && traffic?.phase !== 'taxi') this.say(ac, g.icao ? 'taxi' : 'continueTaxi');
      return;
    }
    // Traffic coming the other way along our route: sequence it before the two meet nose to nose. This one
    // holds clear if it still can; if it is already committed, the other one is told on its own turn.
    if (!ac.sequence) {
      const seq = cmds.find((k) => k === 'giveWay' || k === 'behind');
      for (const o of g.aircraft) {
        if (!seq || o === ac || o.phase !== 'taxi' || o.sequence?.cs === ac.callsign) continue;
        if (g.taxiRelation(ac, o) !== 'headOn' || this.waitsForChain(ac, o)) continue;
        if (this.say(ac, seq, { traffic: o.callsign, phrase: `${seq === 'giveWay' ? 'give way to' : 'behind'} ${o.callsign}` })) return;
      }
    }
    // Waiting for a push that has not started, whose crew is in turn waiting for traffic to pass behind it
    // (traffic that may be queued behind this very aircraft): let this one go first.
    const x = ac.sequence ? g.byCallsign(ac.sequence.cs) : undefined;
    if (x?.push && x.push.progress === 0 && x.phase === 'holding' && ac.speed < 0.5 && ac.waitTime > 20) {
      const resume = cmds.find((k) => k === 'continueTaxi' || k === 'taxi');
      if (resume && this.say(ac, resume)) this.released.add(`${ac.callsign}>${x.callsign}`);
      return;
    }
    // An aircraft pushing back (or pushed, starting engines) on the route ahead: give way to it.
    if (!ac.sequence) {
      const t = g.suggestions(ac).traffic;
      const o = t ? g.byCallsign(t) : undefined;
      const seq = cmds.find((k) => k === 'giveWay' || k === 'behind');
      if (o?.push && o.phase === 'holding' && o.push.state !== 'request' && o.push.state !== 'held' && !(o.push.progress === 0 && this.released.has(`${ac.callsign}>${o.callsign}`))) {
        // An emergency goes first: stop the push if the tug has not moved yet.
        if (ac.emergency && o.push.progress === 0 && g.available(o).includes('holdPosition')) this.say(o, 'holdPosition');
        else if (seq) this.say(ac, seq, { traffic: o.callsign, phrase: `${seq === 'giveWay' ? 'give way to' : 'behind'} ${o.callsign}` });
      }
    }
    if (ac.waitingCross && cmds.includes('cross')) {
      const r = ac.waitingCross;
      if (!g.runwayClosed(r) && !this.runwayBusy(r, ac) && !this.arrivalSoon(r, ARRIVAL_PROTECT_CROSS) && this.roomBeyond(ac, r)) this.say(ac, 'cross');
    }
  }

  private lined(ac: Aircraft): void {
    if (this.g.available(ac).includes('clearTakeoff')) this.departure(ac);
  }

  /** At the holding point or lined up: clear for takeoff when everything allows it. */
  private departure(ac: Aircraft): void {
    const why = this.departureHold(ac);
    if (why) {
      this.holds.set(why, (this.holds.get(why) ?? 0) + 1);
      return;
    }
    this.say(ac, 'clearTakeoff', { runway: ac.runway.name });
  }

  /** Why this departure can't be cleared for takeoff yet (null: clear it). */
  private departureHold(ac: Aircraft): string | null {
    const g = this.g;
    if (!g.available(ac).includes('clearTakeoff')) return 'unavailable';
    if (g.runwayClosed(ac.runwayId, ac)) return 'closed';
    if (ac.phase !== 'lined' && this.runwayBusy(ac.runwayId, ac)) return 'runway busy';
    if (this.arrivalSoon(ac.runwayId, ARRIVAL_PROTECT_TAKEOFF)) return 'arrival';
    if (g.wakeWait(ac).seconds > 0) return 'wake';
    if (this.airborneAhead(ac)) return 'airborne ahead';
    if (g.weatherOnDeparture(ac)) return 'weather';
    if (g.intersectingConflict(ac)) return 'intersecting';
    // A go-around climbs out toward the departure path: keep departures on the ground until it is clear,
    // and don't release one while an arrival on short final may have to go around (its runway still occupied).
    if (this.goAroundRisk(ac)) return 'go-around risk';
    // A close parallel (under 2,500 ft / 762 m apart, Game.closeParallel) is treated like one runway: with no
    // vectors to give, a go-around off it would climb out beside the departure (a bot choice, not a game rule).
    if (g.aircraft.some((a) => a.kind === 'arrival' && a.phase === 'final' && g.closeParallel(a.runwayId, ac.runwayId) && a.finalDist < CLOSE_PARALLEL_ARRIVAL)) return 'close parallel arrival';
    // An emergency waiting to cross this runway goes first (7110.65 2-1-4: emergencies have priority).
    if (g.aircraft.some((o) => o.emergency && o.phase === 'taxi' && o.waitingCross && this.conflicts(o.waitingCross, ac.runwayId))) return 'emergency crossing';
    return null;
  }
}

export interface ShiftResult {
  level: string;
  seed: number;
  outcome: 'won' | 'over' | 'stuck';
  reason?: string;
  detail?: string;
  score: number;
  maxScore: number;
  stars: number;
  completed: number;
  goal: number;
  t: number;
  penalties: Record<string, number>;
  penaltyPoints: number;
  /** The first few penalties, with the game's reason and time. */
  penaltyLog: string[];
  delayPoints: number;
  goArounds: number;
  sent: number;
  refused: Record<string, number>;
  radioErrors: string[];
  /** For a stuck shift: what each aircraft left was doing. */
  stuck?: string[];
}

/** Play a whole shift with the bot. `maxSeconds` bounds a shift that never ends (a stuck aircraft). */
export function playShift(g: Game, opts: { maxSeconds?: number; bot?: BotController } = {}): ShiftResult {
  const bot = opts.bot ?? new BotController(g);
  const maxSeconds = opts.maxSeconds ?? 4 * 3600;
  let next = 0;
  while (!g.over && !g.won && g.t < maxSeconds) {
    if (g.t >= next) {
      bot.tick();
      next = g.t + 1;
    }
    g.step(0.1);
  }
  return summarize(g, bot);
}

export function summarize(g: Game, bot: BotController): ShiftResult {
  const penalties: Record<string, number> = {};
  let penaltyPoints = 0;
  let delayPoints = 0;
  const penaltyLog: string[] = [];
  for (const e of g.scoreEvents) {
    if (e.points < 0) {
      penalties[e.rule ?? 'other'] = (penalties[e.rule ?? 'other'] ?? 0) + 1;
      penaltyPoints += e.points;
      if (penaltyLog.length < 12) penaltyLog.push(`${Math.round(e.t)}s ${e.points} ${e.reason}`);
    }
    const m = /delay -(\d+)/.exec(e.reason);
    if (m) delayPoints -= Number(m[1]);
  }
  const outcome = g.over ? 'over' : g.won ? 'won' : 'stuck';
  return {
    level: g.level.id,
    seed: g.seed,
    outcome,
    reason: g.over?.reason,
    detail: g.over?.detail,
    score: Math.round(g.score),
    maxScore: g.maxScore,
    stars: g.stars(),
    completed: g.completed,
    goal: g.level.goal,
    t: Math.round(g.t),
    penalties,
    penaltyPoints,
    penaltyLog,
    delayPoints,
    goArounds: g.stats.goArounds,
    sent: bot.sent,
    refused: Object.fromEntries(bot.refused),
    radioErrors: [...new Set(bot.radioErrors)].slice(0, 10),
    stuck: outcome === 'stuck' ? g.aircraft.map((a) => `${a.callsign} ${a.kind} ${a.phase}${a.waitReason ? `/${a.waitReason}` : ''}: ${g.statusText(a)}`) : undefined,
  };
}
