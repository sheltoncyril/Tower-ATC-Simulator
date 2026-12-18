import {
  type Airport,
  type Runway,
  type RunwayEnd,
  findRunwayEnd,
  findTaxiRoute,
  inRunwayStrip,
  routeCrossings,
  routeTaxiways,
  runwayById,
  runwayCoords,
} from './airport';
import { AIRPORTS } from './airports';
import { type FinalJoin, isReversal, joinPoint, makeJoin } from './emergency-runway';
import { AIRLINES, type AircraftType, TYPES, type Wake, spellDigits } from './fleet';
import { type Vec, add, dirFromHeading, dist, hdgDiff, headingOf, normHdg, scale, sub } from './geom';
import type { DisruptionKind, EmergencyKind, LevelDef } from './levels';
import { Rng } from './rng';
import { type Region, approachSpacingMetres, departureWakeNm, departureWakeSeconds, wakeMeasuredAirborne, wakeSuffix } from './wake';
import { type Role, roleCan, ROLE_NAMES } from './roles';
import { CONDITION_MAX_DIST, CONDITION_REACTION, conditionBlocked, conditionPassed, conditionTraffic, conditionalLineUpPhrase, conditionalReadback, notInSight } from './conditional';
import { type Pushback, PushRules } from './pushback';
import { PULL_WINDOW, groundConflictChance, pushbackInUse } from './traffic';
import { type Expedite, type HoldShort, type TaxiSequence, type TaxiSuggestions, TaxiRules } from './taxi';
import { type Cell, WeatherSim, type WeatherState } from './weather';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type Phase =
  | 'final' // airborne on final approach
  | 'goaround' // missed approach, climbing out
  | 'landing' // touchdown and rollout, then turning off
  | 'taxi' // following a ground route
  | 'holding' // stationary, waiting for an instruction (see `waitReason`)
  | 'lineup' // entering the runway to line up
  | 'lined' // lined up and waiting
  | 'takeoff' // takeoff roll
  | 'climb' // airborne departure
  | 'stopped' // stopped / braking on the runway (rejected takeoff, disabled aircraft)
  | 'parked'; // arrived at the gate

export type WaitReason = 'stand' | 'vacated' | 'holdingPoint' | 'runway';

/**
 * Runway change after a wind shift. planned: approach stops sending arrivals to the old runway,
 * departures already taxiing for it still leave from it, departures not yet taxiing are told to
 * expect the new runway; done (once the old runway's traffic has gone): the new configuration is in use.
 */
export interface RunwayChange {
  state: 'planned' | 'done';
  since: number;
  from: { arrival: string; departure: string };
  to: { arrival: string; departure: string };
  lastReminder: number;
}

/** FAA 7110.65 3-5-1: most nearly into a wind of 5 kt or more. A tailwind above this triggers a change. */
export const RUNWAY_CHANGE_TAILWIND = 5;

/**
 * Most airliners are certified for takeoff with up to 10 kt of tailwind (the usual AFM limit; some types
 * have a 15 kt option). Above it no crew takes the old runway after a runway change.
 */
export const TAILWIND_LIMIT = 10;

/**
 * Share of crews, within the tailwind limit, that ask to keep the old runway after a runway change rather
 * than taxi to the new one (the rest find the takeoff performance does not work: hot day, weight). A game
 * estimate: the pilot decides (7110.65 3-5-1 "If a pilot prefers to use a runway different from that
 * specified, the pilot is expected to advise ATC").
 */
export const KEEP_RUNWAY_CHANCE = 0.5;

/** 'bird': a departure returning after a bird strike (PAN PAN, precautionary landing). */
export type Emergency = 'medical' | 'fuel' | 'engine' | 'bird' | null;

/**
 * Why a takeoff was rejected. Low-speed rejects (most of them) are for warnings and cautions; the
 * high-speed ones are for engine failures, fire warnings, tyre failures and bird strikes
 * (FAA Takeoff Safety Training Aid 2.2.4). 'atc': the controller stopped it.
 */
export type RtoCause = 'config' | 'caution' | 'bird' | 'tyre' | 'engine' | 'fire' | 'atc';

/** A rejected takeoff in progress or just finished (see Game.beginRto). */
export interface RejectedTakeoff {
  /** Speed when the reject began, knots. */
  kt: number;
  cause: RtoCause;
  /** 80 kt or more: hot brakes, fire services check, a tow and a runway inspection. */
  highEnergy: boolean;
  /** Fire services: needed (the crew asked), alerted (on their way), onScene. */
  fire: 'needed' | 'alerted' | 'onScene' | null;
  /** When the crew asked for fire services; when the trucks reach the aircraft. */
  calledAt: number;
  arriveAt: number;
  /** The controller took too long to alert fire services (penalised once). */
  late: boolean;
  /** The aircraft has come to a stop. */
  stopped: boolean;
}

export interface Aircraft {
  id: number;
  callsign: string; // e.g. SWA1234
  spoken: string; // e.g. Southwest 1234
  type: AircraftType;
  kind: 'arrival' | 'departure';
  phase: Phase;
  waitReason?: WaitReason;
  pos: Vec;
  hdg: number;
  /** Ground speed / airspeed in m/s. */
  speed: number;
  /** Altitude above the airport in metres. */
  alt: number;
  runway: RunwayEnd; // assigned runway end
  runwayId: string;
  // Final approach
  finalDist: number; // metres to threshold along the approach (negative once past it)
  landingCleared: boolean;
  // Ground movement
  route: string[];
  seg: number; // moving from route[seg] to route[seg+1]
  crossCleared: Set<string>;
  heldByAtc: boolean;
  blockedBy: number | null;
  waitingCross: string | null;
  stand: string | null;
  // Departure
  takeoffCleared: boolean;
  lineupTarget: boolean;
  // Free flight
  targetHdg: number;
  targetAlt: number;
  targetSpeed: number;
  // Emergencies
  emergency: Emergency;
  fuelLeft: number; // seconds, only for fuel emergencies
  stoppedUntil: number;
  rejectAt: number | null; // takeoff roll speed at which a rejected takeoff happens
  /** Why the planned reject at `rejectAt` happens. */
  rejectCause?: RtoCause;
  /** A rejected takeoff in progress (stopped on the runway) or the one this aircraft had. */
  rto?: RejectedTakeoff | null;
  /** What the runway inspection after this aircraft leaves the runway is for ("the engine failure of X"). */
  inspectWhy?: string;
  /** The runway section the inspection after this aircraft should cover (metres from the ends[0] threshold). */
  inspectSpan?: [number, number];
  engineFailAt: number | null; // altitude (m) at which a departure loses an engine
  /** Altitude (m) at which a departure hits birds, and whether the crew then returns to land. */
  birdStrikeAt?: number | null;
  birdReturn?: boolean;
  /**
   * A departure that declared an emergency after takeoff and is coming back: the tower alerts the fire
   * services (calledAt: the declaration; late: penalised once).
   */
  returnFire?: { calledAt: number; alerted: boolean; late: boolean } | null;
  // Bookkeeping
  waitTime: number; // current wait, for display
  totalWait: number; // all waiting over the flight, for scoring
  medicalPenalty?: number;
  spawnedAt: number;
  goArounds: number;
  requested: boolean; // has made its current request call
  doneAt: number | null;
  lastCall: number;
  /** When the aircraft stopped in line up and wait. */
  linedAt?: number;
  /** Last time the pilot read back an instruction (the controller can correct it for a while). */
  readbackAt?: number;
  /** An incorrect readback the controller has not corrected yet. */
  readbackError?: ReadbackError | null;
  // Taxi instructions beyond the route (see taxi.ts)
  /** Hold short of a taxiway inside the taxi clearance (FAA 3-7-2 / ICAO 1.4.8 d). */
  holdShort?: HoldShort | null;
  /** Follow / give way to / behind another aircraft (FAA 3-7-2, ICAO 1.4.7 t, x). */
  sequence?: TaxiSequence | null;
  /** Id of the aircraft met head-on: stopped and asking for instructions. */
  headOn?: number | null;
  /** Expedite taxi / crossing (FAA 3-7-2 ¶10, ICAO 1.4.7 aa, 1.4.9 c). */
  expedite?: Expedite | null;
  /** ICAO conditional line-up: line up once this aircraft has passed (Doc 4444 12.2.7, conditional.ts). */
  lineUpBehind?: { id: number; callsign: string } | null;
  /** Told to continue the approach: no landing clearance yet, the pilot stops asking (FAA 3-10-1, ICAO 12.3.4.15 d). */
  continuing?: boolean;
  /** Runway the crew of an emergency asked for (14 CFR 91.3: the pilot in command decides), if not the one in use. */
  requestRunway?: string | null;
  /** Turning onto another runway's final after the controller gave an emergency that runway (emergency-runway.ts). */
  join?: FinalJoin | null;
  /** Runway exit the controller assigned (FAA 3-10-9 a, ICAO 1.4.20 e); otherwise the pilot picks one. */
  assignedExit?: string | null;
  /** "Expedite vacating" / "exit without delay" (ICAO 1.4.20 c, FAA 3-7-2 ¶10). */
  expediteVacate?: boolean;
  /** Intersection departure: where it enters the runway and the take-off run available from there. */
  entry?: { name: string; hold: string; runwayNode: string; tora: number } | null;
  /** Pushback from a nose-in stand (pushback.ts). Absent at stands the aircraft taxis out of. */
  push?: Pushback | null;
  flags: Set<string>;
}

export interface RadioMsg {
  t: number;
  who: 'atc' | 'pilot' | 'sys';
  callsign?: string;
  text: string;
  tone?: 'normal' | 'warn' | 'bad' | 'good' | 'emergency';
  /** In multiplayer, which controller position transmitted. */
  by?: Role;
}

/** Everything a remote player needs to draw and interact with the host's game. */
export interface GameSnapshot {
  t: number;
  score: number;
  completed: number;
  stats: Game['stats'];
  over: GameOver | null;
  won: boolean;
  scoreEvents: ScoreEvent[];
  aircraft: AircraftSnapshot[];
  wx: { state: WeatherState; reported: WeatherState; atisIndex: number; cells: Cell[] };
  liftoffs: Liftoff[];
  inspection: Inspection | null;
  runways: { arrival: string; departure: string; change: RunwayChange | null };
  logFrom: number;
  log: RadioMsg[];
}

export type AircraftSnapshot = Omit<Aircraft, 'type' | 'runway' | 'crossCleared' | 'flags' | 'fuelLeft'> & {
  type: string;
  wake: Wake;
  runway: string;
  crossCleared: string[];
  flags: string[];
  fuelLeft: number | null;
};

export interface ScoreEvent {
  t: number;
  points: number;
  reason: string;
  /** Which rule a penalty was for (see PENALTY), used by the debrief. */
  rule?: PenaltyRule;
  callsign?: string;
  pos?: Vec;
}

export type PenaltyRule = keyof typeof PENALTY;

export type CommandKind =
  | 'clearLand'
  | 'goAround'
  | 'taxi'
  | 'holdPosition'
  | 'continueTaxi'
  | 'cross'
  | 'lineUp'
  | 'lineUpBehind'
  | 'clearTakeoff'
  | 'cancelTakeoff'
  | 'alertFire'
  | 'correctReadback'
  | 'holdShortOf'
  | 'follow'
  | 'giveWay'
  | 'behind'
  | 'expedite'
  | 'continueApproach'
  | 'exitVia'
  | 'pushback'
  | 'pushbackBehind'
  | 'opsEnter'
  | 'opsHold'
  | 'opsVacate';

/** The airport operations vehicle that inspects runways (callsign as typed, and as said on the radio). */
export const OPS_CALLSIGN = 'OPS1';
export const OPS_SPOKEN = 'Ops 1';
/** Instructions to the inspection vehicle (Game.opsAvailable). */
export const OPS_COMMANDS: readonly CommandKind[] = ['opsEnter', 'opsHold', 'opsVacate'];

export interface Command {
  callsign: string;
  kind: CommandKind;
  /** Runway the controller named, if any (validated against the aircraft's situation). */
  runway?: string;
  /** Taxiway to hold short of (taxi, continue taxiing, hold short of). Default: the next one on the route. */
  taxiway?: string;
  /** Traffic callsign for follow / give way / behind. Default: the nearest conflicting aircraft. */
  traffic?: string;
  /** "Cross runway X without delay" / "expedite crossing". */
  expedite?: boolean;
  /** Sequencing inside a taxi clearance ("taxi via B, follow the Delta 737"); `traffic` names who. */
  sequence?: 'follow' | 'giveWay' | 'behind';
  /** "If able, turn left B3" (FAA 3-10-9 a): the pilot may decline. */
  ifAble?: boolean;
  /** Intersection departure: the taxiway to enter the runway by (FAA 3-9-10 ¶2, ICAO / SERA 1.4.10 m). */
  intersection?: string;
  /** Taxi route: the taxiways to follow, in order ("taxi via A, B": FAA 3-7-2 ¶1, ICAO 12.3.4.7). */
  via?: string[];
}

export interface CommandResult {
  ok: boolean;
  message: string;
}

export const COMMAND_LABELS: Record<CommandKind, string> = {
  clearLand: 'Cleared to land',
  goAround: 'Go around',
  taxi: 'Taxi',
  holdPosition: 'Hold position',
  continueTaxi: 'Continue taxiing',
  cross: 'Cross runway',
  lineUp: 'Line up and wait',
  lineUpBehind: 'Behind (traffic), line up and wait behind (ICAO)',
  clearTakeoff: 'Cleared for takeoff',
  cancelTakeoff: 'Cancel takeoff / stop',
  alertFire: 'Alert fire services (crash alarm)',
  correctReadback: 'Negative (correct the readback)',
  holdShortOf: 'Hold short of (taxiway)',
  follow: 'Follow (traffic)',
  giveWay: 'Give way to (traffic) (ICAO)',
  behind: 'Behind (traffic) (FAA)',
  expedite: 'Expedite / without delay',
  continueApproach: 'Continue approach (landing clearance later)',
  exitVia: 'Exit the runway at (taxiway)',
  pushback: 'Pushback approved',
  pushbackBehind: 'Behind (traffic), pushback approved',
  opsEnter: 'Ops vehicle: enter / proceed on the runway',
  opsHold: 'Ops vehicle: hold short of the runway',
  opsVacate: 'Ops vehicle: vacate the runway',
};

export const COMMAND_KEYS: Record<CommandKind, string> = {
  clearLand: 'L',
  goAround: 'G',
  taxi: 'T',
  holdPosition: 'H',
  continueTaxi: 'C',
  cross: 'X',
  lineUp: 'U',
  lineUpBehind: 'Y',
  clearTakeoff: 'K',
  cancelTakeoff: 'S',
  alertFire: 'M',
  correctReadback: 'N',
  holdShortOf: 'O',
  follow: 'F',
  giveWay: 'W',
  behind: 'B',
  expedite: 'E',
  continueApproach: 'A',
  exitVia: 'R',
  pushback: 'P',
  // Same letter as the conditional line-up: Y is "behind (traffic) ..." wherever the aircraft is.
  pushbackBehind: 'Y',
  // The inspection vehicle uses the letters of the matching aircraft instructions: X lets it onto
  // the runway (as "cross"), H holds it short (as "hold position"), R takes it off (as "exit").
  opsEnter: 'X',
  opsHold: 'H',
  opsVacate: 'R',
};

// ---------------------------------------------------------------------------
// Tunables
// ---------------------------------------------------------------------------

export const SIM_DT = 0.1;
const GLIDE = Math.tan((3 * Math.PI) / 180);
const FINAL_SPAWN_DIST = 11000; // ~6 NM
// Pilots go around without a landing clearance at about 1 NM (FAA) or at decision altitude, about
// 0.6 NM (ICAO, where late landing clearances are normal because the runway must be clear first).
const CLEARANCE_LIMIT_FAA = 1852;
const CLEARANCE_LIMIT_ICAO = 1100;
const LUAW_LIMIT = 90; // 7110.65 3-9-4: no more than 90 s in line up and wait without further instructions
const DEPARTURE_HANDOFF = 926; // 3-9-3: contact departure about 1/2 mile beyond the runway end
// Arrivals must not cross the threshold until the runway is clear (7110.65 3-10-3); the pilot
// goes around at about 50 ft if it is not.
const RUNWAY_CHECK = 80;
const TOUCHDOWN = 300; // metres past the threshold
/** An emergency on final can still be given another runway this far out (about 2.2 NM); closer in, only a go-around. */
export const SWITCH_MIN = 4000;
/** Where the turn onto the new runway's final ends (about 1.8 NM out). */
const JOIN_FINAL = 3300;
/** Lateral offset of the left-hand downwind flown to reverse onto the opposite runway end. */
const REVERSE_OFFSET = 2200;
/** Most tailwind a crew accepts for landing, knots (the usual airliner limit). */
const MAX_LANDING_TAILWIND = 10;
/** Most crosswind a crew accepts for landing, knots (about the demonstrated value of airliners). */
const MAX_LANDING_CROSSWIND = 35;
/** Opposite-direction cutoff (JO 7210.3 2-1-30): no departure toward an arrival on final inside this. */
const OPPOSITE_CUTOFF = 5 * 1852;
const TAXI_SPEED = 14;
const LINEUP_SPEED = 6;
const EXIT_SPEED = 13;
/** Distance a landing aircraft stops short of traffic blocking its exit (centre to centre). */
const EXIT_STOP_GAP = 50;
/**
 * An arrival stopped on the runway after an engine failure: fire services inspect it before it may taxi
 * (it vacates under its own power afterwards), then airport operations inspect the runway for debris.
 * Real checks take several minutes; compressed a little for the game. A PAN PAN alone never closes a runway.
 */
const ENGINE_STOP_SECONDS = 180;
/** An aircraft that cannot taxi off the runway it landed on (no route to the gates) waits this long for a tug. */
const TOW_SECONDS = 150;
/** Once on scene, fire services check the engine and the hot brakes on the runway (compressed). */
const RTO_STOP_SECONDS = 90;
/**
 * Rejected takeoffs (FAA Takeoff Safety Training Aid, 1993, 2.2.1): about one takeoff in 3,000 ends in a
 * reject; over 75% start at 80 kt or less and about 2% above 120 kt.
 */
export const RTO_RATE = 1 / 3000;
/** At or above this speed a reject is a high-energy stop: hot brakes, fire services, tow, runway inspection. */
export const RTO_HIGH_ENERGY_KT = 80;
/** Above this speed the tyres' fuse plugs are likely to melt and deflate them: the aircraft needs a tow. */
const RTO_TYRES_KT = 120;
/** V1 as a fraction of rotation speed: past V1 the crew continues the takeoff whatever the controller says. */
export const V1_FRACTION = 0.95;
/** A low-speed reject: the crew runs the checklist on the runway, then asks to taxi. */
const RTO_LOW_STOP = 30;
/**
 * Fire services reach the runway this long after the alarm. ICAO Annex 14 Vol I 9.2 and 14 CFR 139.319 (i)
 * require 3 minutes at most, with 2 minutes as the ICAO objective; the game uses 90 s.
 */
export const FIRE_RESPONSE = 90;
/** The controller should press the crash alarm within this many seconds of the crew's request. */
export const FIRE_ALERT_GRACE = 30;
const KT = 1.94384;
/** Traffic leaving the runway less than this far ahead of a fast departure is a near collision, not a save. */
const NEAR_MISS_GAP = 300;
/**
 * Bird strikes on the climb-out. FAA/USDA Wildlife Strike Report 1990–2025: 47.2 strikes per 100,000
 * movements at Part 139 airports in 2025, 34% of bird strikes during departure, 71% below 500 ft: about
 * one departure in 3,000.
 */
export const BIRD_STRIKE_RATE = 1 / 3000;
/**
 * Share of those that come back. The report counts precautionary or emergency landings in 3% of all strike
 * reports, many of which are carcasses found later; of strikes a climbing crew notices, more return. Game estimate.
 */
export const BIRD_RETURN_SHARE = 0.1;
/**
 * An engine failure on the climb-out. Modern turbofans shut down in flight roughly once per 100,000 to
 * 1,000,000 engine hours, concentrated at high power; about one twin-engine departure in 250,000. Game estimate.
 */
export const ENGINE_FAILURE_RATE = 1 / 250000;
/** The crew must be told fire services are alerted within this many seconds of an after-takeoff emergency. */
export const RETURN_ALERT_GRACE = 60;
/**
 * Time with approach before the aircraft is back on final: checklists, and for a heavy a fuel dump to the
 * landing weight; a narrow-body usually lands overweight instead. Compressed from 10–30 min in reality.
 */
const RETURN_DELAY = { engine: 180, engineHeavy: 300, bird: 180 };
/** Firmest braking a pilot accepts to make an assigned exit, as a multiple of normal (else "unable"). */
const MAX_EXIT_BRAKE = 1.5;
/** A taxiing departure this close to its holding point (metres of route) may be cleared for take-off. */
const TAKEOFF_APPROACHING = 600;
const HANDOFF_DIST = 9500;
const SEP_H = 1300; // separation minima (tower environment, simplified)
const SEP_V = 150;
const NMAC_H = 250;
const NMAC_V = 60;
/** One nautical mile in metres. */
const NM = 1852;
const COLLISION_DIST = 35;
const DELAY_GRACE = 90;

/** What the crew says when it rejects. */
const RTO_REASON: Record<RtoCause, string> = {
  config: 'takeoff configuration warning',
  caution: 'master caution',
  bird: 'bird strike',
  tyre: 'tyre burst',
  engine: 'engine failure',
  fire: 'engine fire warning',
  atc: 'as instructed',
};

/** Expedites without a reason that only get a note, per shift (PENALTY.expediteOveruse after). */
export const EXPEDITE_FREE = 2;
/** Traffic on final closer than this (NM) justifies expediting off or across its runway. */
export const EXPEDITE_FINAL_NM = 6;
/** A taxiing aircraft this close (m, along its route) behind justifies "taxi without delay". */
export const EXPEDITE_QUEUE = 400;

export const PENALTY = {
  noClearance: -150,
  /** JO 7210.3 2-1-30: a takeoff toward an arrival landing the opposite way on the same runway, inside the cutoff. */
  oppositeDirection: -200,
  /** A landing, takeoff, line-up or crossing clearance on a runway closed for inspection. */
  clearedClosed: -100,
  /** Kept using a runway that airport operations needed to inspect. */
  inspectionDelayed: -60,
  /**
   * Let the inspection vehicle onto a runway that was not free: traffic on it, cleared onto it, or landing
   * or taking off (FAA 7110.65 3-1-5 a: the runway must be free of vehicles before a takeoff or landing).
   */
  vehicleIncursion: -150,
  /** Traffic taking off, landing or low overhead within 400 m of the inspection vehicle (not close enough to end the shift). */
  vehicleCloseCall: -150,
  /**
   * FAA 7110.65 3-9-11: once the roll has started, cancel a takeoff clearance only for safety. A stop with
   * nothing in the way, below 80 kt.
   */
  unnecessaryStop: -60,
  /** The same at 80 kt or more: a high-energy stop risks an overrun, burst tyres and a brake fire. */
  unnecessaryHighSpeedStop: -150,
  /** Traffic on the runway ahead of a rolling departure (stopped in time; reaching it is a serious incident). */
  runwayIncursion: -150,
  /** The crew asked for fire services and the controller did not alert them within 30 s. */
  fireLate: -100,
  /** FAA 3-10-6: no anticipating separation while traffic is in line up and wait. */
  clearedWithLuaw: -60,
  /** ICAO Doc 4444 7.10.2: no landing clearance until a preceding landing aircraft has crossed the threshold. */
  clearedOccupied: -40,
  /**
   * Line up in front of a landing aircraft. ICAO Doc 4444 7.6.3.1.3.2: not until the landing aircraft
   * has passed the point of intended holding. FAA 7110.65 3-9-4 ¶3.a.2: no LUAW once an aircraft has
   * been cleared to land on the same runway (no safety-logic credit is assumed).
   */
  lineUpLanding: -80,
  /**
   * Conditional line-up misused: FAA (7110.65 3-9-4 ¶1 forbids conditional phrases), traffic not the
   * first to pass, or not seen by controller and pilot (ICAO Doc 4444 12.2.7 / SERA.8015(ec)).
   */
  conditionalMisuse: -60,
  /**
   * Taxi sequencing that leaves aircraft waiting for each other (A gives way to B, B to A). The pilot
   * queries it (14 CFR 91.123(a), SERA.8015(b)(2)) and does not comply; a small penalty.
   */
  conflictingInstruction: -20,
  /**
   * "Expedite" / "without delay" with nothing to justify it, past the first EXPEDITE_FREE of a shift.
   * P/CG "EXPEDITE": "used by ATC when prompt compliance is required to avoid the development of an
   * imminent situation"; said all the time it stops meaning anything. Light on purpose.
   */
  expediteOveruse: -5,
  /**
   * A taxiing aircraft had to stop on its own to avoid another (see and avoid, AIM 4-3-18 ¶2): met
   * head-on, or a push back across its path that it was not told about. Preventing that is the
   * controller's job (7110.65 2-1-1; Doc 4444 7.1.1.1 b).
   */
  groundConflict: -30,
  /**
   * FAA intersecting runways: a departure rolling (3-9-8 ¶2) or an arrival crossing the threshold
   * (3-10-4 ¶1) while a preceding aircraft on the crossing runway has not yet met the conditions
   * (passed the intersection, airborne and turning, clear of its runway, or landing roll completed
   * with an exit before the intersection).
   */
  intersectingRunway: -80,
  /** Departure roll behind a departure that has not crossed the runway end (ICAO 7.9.2) or is not 6,000 ft ahead (FAA 3-9-6). */
  departureRunwaySep: -60,
  /**
   * FAA 7110.65 3-9-4 ¶6 (f): line up and wait at an intersection between sunset and sunrise only under a
   * facility directive on a departure-only runway. The sim assumes no such directive.
   */
  luawIntersectionNight: -60,
  /**
   * FAA 7110.65 3-9-4 ¶8: no simultaneous line up and wait on one runway in daylight unless a local
   * assist / local monitor position is staffed (never, working alone); ¶6: one at a time at night.
   * ICAO allows multiple line-up at different points (SERA App 1 1.4.10 q).
   */
  luawMultiple: -60,
  /**
   * FAA 7110.65 3-7-2 ¶7: a crossing may not enter a runway ahead of a departure that has not passed the
   * crossing point or turned (¶7.a), or ahead of a landing aircraft still rolling towards it (¶7.b).
   */
  crossAhead: -80,
  /** 3-9-4: more than 90 s in line up and wait with an arrival close in. */
  luawTooLong: -60,
  /** A wrong readback the controller did not catch. */
  missedReadback: -120,
  /** LVP: departure ahead of an arrival inside 2 NM disturbs the ILS signal. */
  ilsSensitive: -75,
  occupiedGoAround: -200,
  unnecessaryGoAround: -75,
  separation: -250,
  wake: -100,
  emergencyGoAround: -200,
  emergencyDelayPerSec: -1,
};

export const REWARD = {
  flight: 100,
  emergency: 150,
  goodGoAround: 25,
  /** Stopped a rolling departure for a real hazard on the runway. */
  goodStop: 25,
  /** Caught and corrected a wrong readback. */
  hearback: 30,
};

/** Seconds the controller has to correct a readback. */
const READBACK_WINDOW = 20;
/** FAA 3-10-3 / 3-9-6: 6,000 ft when either aircraft is Category III (every jet in the game). */
const FAA_CAT3_DIST = 1829;

/**
 * Pilots sometimes read back an instruction wrongly; catching it ("hearback") is a core tower
 * skill. Uncorrected hold-short readback errors are a classic cause of runway incursions.
 */
export interface ReadbackError {
  /** wrongAircraft: this pilot took a clearance meant for a similar callsign. */
  kind: 'holdShort' | 'runway' | 'wrongAircraft' | 'condition';
  /** Runway the pilot should have read back (active name), or for wrongAircraft the callsign the instruction was for. */
  correct: string;
  /** Runway id for hold-short errors. */
  runwayId?: string;
  at: number;
}

/**
 * Airport operations inspecting a runway after a bird strike or debris report. The vehicle (Ops 1) waits
 * beside the runway and asks the tower to enter; it goes on only when the controller lets it.
 * FAA 7110.65 3-1-3 / 3-7-2 ¶5 note ("a clearance is required for vehicles to operate on any active,
 * inactive, or closed runway"), 3-7-1 b 2 ("PROCEED ON RUNWAY (number)", never an unconditional
 * instruction for airfield checks); ICAO: "ENTER RUNWAY (number), REPORT VACATED" (Doc 4444 ch. 7 and 12,
 * e.g. CASA AC 139-14 radiotelephony manual for ground operators 3.7.3).
 */
export interface Inspection {
  runwayId: string;
  reason: DisruptionKind;
  /**
   * request: holding short, asking to enter; held: told to hold short; active: on the runway, driving
   * it; vacating: told to vacate, leaving the runway (it asks again once off).
   */
  state: 'request' | 'held' | 'active' | 'vacating';
  since: number;
  /** When the vehicle last called the tower (it reminds the controller if nobody answers). */
  calledAt: number;
  /** Seconds the runway was free while the vehicle waited without being let on. */
  freeFor: number;
  /** Where the vehicle waits beside the runway. */
  holdPos: Vec;
  /** Metres driven along the inspected section. */
  progress: number;
  /**
   * The section to inspect, in metres from the ends[0] threshold, widened to the taxiways either side:
   * operations check where the debris or birds can be, not always the whole runway.
   */
  from: number;
  to: number;
  /** Where the section starts and ends, for the radio: a taxiway ("B2") or a threshold ("the 09 threshold"). */
  fromName: string;
  toName: string;
  pos: Vec;
  hdg: number;
  delayed: boolean;
  /** Aircraft already lined up when the inspection was called: they may still depart first. */
  exempt: string[];
}

/** Inspection vehicle speed along the runway (about 40 kt, a careful look). */
const INSPECTION_SPEED = 20;
/** How long the controller has to give the runway to airport operations before it counts as delayed. */
const INSPECTION_GRACE = 180;
/** How far a departure must be beyond the vehicle's entry point before Ops 1 may go on behind it. */
const DEPARTED_PAST_M = 300;
/** Seconds of a free runway, with the vehicle waiting for it, before that counts as a delayed inspection. */
const INSPECTION_IDLE = 45;
/** The vehicle asks again when it has heard nothing for this long (longer once told to hold short). */
const OPS_REMIND = 60;
const OPS_REMIND_HELD = 120;
/** How far beside the runway edge the vehicle waits, and how fast it drives off when told to vacate. */
const OPS_STANDOFF = 45;
const OPS_VACATE_SPEED = 8;
/** Beyond a crossing runway's edge, how much of the inspected section still counts as at the intersection. */
const INTERSECTION_MARGIN = 150;
/**
 * Aircraft against the inspection vehicle. Contact: inside about half a narrow-body's wingspan plus the
 * vehicle, on the ground or within 50 ft of it. Near collision: a takeoff, landing or low aircraft (below
 * 200 ft) passing within 150 m. Close call: the same within 400 m, or anything below 300 ft overhead within
 * 400 m. These are game thresholds (ICAO Doc 9870 classes incursions by severity, A to E, without fixed
 * distances).
 */
const VEHICLE_CONTACT_M = 40;
const VEHICLE_NEAR_M = 150;
const VEHICLE_CLOSE_M = 400;
/** Below this height (m, about 300 ft) an aircraft passing within VEHICLE_CLOSE_M is a close call. */
const VEHICLE_LOW_ALT = 90;

/** A heavy or super lifting off, remembered for departure wake intervals. */
export interface Liftoff {
  t: number;
  runwayId: string;
  wake: Wake;
  callsign: string;
  type: string;
}

export interface GameOver {
  reason: string;
  detail: string;
  callsigns: string[];
  pos?: Vec;
}

export interface TutorialStep {
  text: string;
  /** Show a "Next" button instead of waiting for a condition. */
  manual?: boolean;
  /** Guide page the step's "Open the guide" button opens (ui/guide.ts GuideTab; default the start page). */
  guide?: string;
  onStart?: (g: Game) => void;
  done?: (g: Game) => boolean;
}

// ---------------------------------------------------------------------------
// Game
// ---------------------------------------------------------------------------

export class Game {
  readonly airport: Airport;
  readonly rng: Rng;
  readonly wx: WeatherSim;
  t = 0;
  aircraft: Aircraft[] = [];
  log: RadioMsg[] = [];
  scoreEvents: ScoreEvent[] = [];
  score = 0;
  completed = 0;
  spawned = 0;
  over: GameOver | null = null;
  won = false;
  stats = { goArounds: 0, separationLosses: 0, arrivals: 0, departures: 0, emergencies: 0, totalDelay: 0, blocked: 0 };
  tutorial: TutorialStep[] = [];
  tutorialIndex = 0;

  arrEnd: RunwayEnd;
  arrRunway: Runway;
  depEnd: RunwayEnd;
  depRunway: Runway;
  runwayChange: RunwayChange | null = null;
  readonly activeName = new Map<string, string>();
  private nextId = 1;
  private nextArrival: number;
  private nextDeparture: number;
  private inbound: { at: number; priority: boolean; ac?: Aircraft; emergency?: Emergency }[] = [];
  private pendingEmergencies: { at: number; kind: EmergencyKind }[];
  private emergencyForNextDeparture: EmergencyKind | null = null;
  private liftoffs: Liftoff[] = [];
  private sepPairs = new Map<string, number>();
  /**
   * Traffic on the runway ahead of a departure that is already rolling: the controller can still stop the
   * takeoff (7110.65 3-9-11; Doc 4444 7.4.1.4.1). Keyed "rolling id-intruder id".
   */
  private incursions = new Map<string, { a: number; b: number; t: number; gap: number }>();
  private validExits = new Map<string, { runwayNode: string; hold: string }[]>();
  private usedCallsigns = new Set<string>();

  constructor(readonly level: LevelDef, readonly seed = level.seed) {
    this.airport = AIRPORTS[level.airport]();
    this.rng = new Rng(seed);
    // Rare radio events draw from their own stream so they never reshuffle the traffic.
    this.rareRng = new Rng((seed * 2654435761) >>> 0 || 1);
    // Random rejected takeoffs too (one draw per takeoff roll).
    this.rtoRng = new Rng((seed * 2246822519 + 3266489917) >>> 0 || 1);
    this.climbRng = new Rng((seed * 3266489917 + 668265263) >>> 0 || 1);
    this.tailwindRng = new Rng((seed * 1597334677 + 2654435761) >>> 0 || 1);
    this.sceneRng = new Rng((seed * 2654435769 + 374761393) >>> 0 || 1);
    this.pushbackInUse = pushbackInUse(level);
    this.similarAt = this.rareRng.chance(this.chanceOf('similarCallsignChance')) ? this.rareRng.int(3, Math.max(4, Math.floor(level.goal * 0.6))) : -1;
    const a = findRunwayEnd(this.airport, level.arrivalRunway);
    const d = findRunwayEnd(this.airport, level.departureRunway);
    this.arrEnd = a.end;
    this.arrRunway = a.runway;
    this.depEnd = d.end;
    this.depRunway = d.runway;
    for (const r of this.airport.runways) this.activeName.set(r.id, r.ends[1].name);
    this.activeName.set(d.runway.id, d.end.name);
    this.activeName.set(a.runway.id, a.end.name);
    this.closedTaxiways = new Set(level.closedTaxiways ?? []);
    for (const name of this.closedTaxiways) {
      if (!this.airport.edges.some((e) => e.name === name)) throw new Error(`${this.airport.icao}: no taxiway ${name} to close`);
    }
    this.computeExits();
    if (!this.validExits.get(`${a.runway.id}|${a.end.name}`)?.length) throw new Error(`${this.airport.icao}: runway ${a.end.name} has no exit that leads to a gate`);
    this.nextArrival = level.tutorial ? Infinity : 5;
    this.nextDeparture = level.tutorial ? Infinity : 15;
    this.pendingEmergencies = [...(level.emergencies ?? [])].sort((p, q) => p.at - q.at);
    this.pendingDisruptions = [...(level.disruptions ?? [])].sort((p, q) => p.at - q.at);
    this.wx = new WeatherSim(
      { ...level.weather, qnh: level.weather.qnh ?? 1000 + (level.seed % 27) },
      this.airport.view.center,
      seed,
      level.weatherChanges,
      level.cells,
    );
    const w = this.wx.reported;
    this.sys(`${this.airport.name} (${this.airport.icao}) tower is open. Landing runway ${a.end.name}, departing runway ${d.end.name}. Wind ${pad3(w.windDir)} at ${w.windKt}${w.gustKt ? ` gusting ${w.gustKt}` : ''} knots. Information ${this.wx.atisWord} is current.`);
    if (this.wx.lvp) this.sys('Low visibility procedures are in force.', 'warn');
    if (this.closedTaxiways.size) {
      const list = [...this.closedTaxiways];
      this.sys(`NOTAM: taxiway${list.length > 1 ? 's' : ''} ${list.join(', ')} closed (works in progress). Routes avoid ${list.length > 1 ? 'them' : 'it'}.`, 'warn');
    }
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  get maxScore(): number {
    return this.level.goal * REWARD.flight;
  }

  byCallsign(cs: string): Aircraft | undefined {
    const c = cs.toUpperCase();
    return this.aircraft.find((a) => a.callsign === c);
  }

  /** Advance the simulation by `seconds` using fixed steps. */
  /**
   * Fixed step used by advance(). Equal steps make a shift reproducible from its seed and the
   * instructions given (see save.ts); the browser uses 1/60 s so motion stays smooth.
   */
  stepDt = SIM_DT;
  /** Real time advanced but not yet simulated (less than one step). Saved so a resumed shift steps in phase. */
  acc = 0;
  /** Steps simulated so far. */
  stepCount = 0;
  /** Every instruction issued, with the step it was issued at: with the seed, enough to rebuild the shift. */
  readonly inputs: { n: number; cmd: Command; role: Role }[] = [];

  advance(seconds: number): void {
    this.acc += seconds;
    while (this.acc >= this.stepDt - 1e-9 && !this.over && !this.won) {
      this.step(this.stepDt);
      this.acc -= this.stepDt;
    }
    if (this.over || this.won) this.acc = 0;
  }

  step(dt: number): void {
    if (this.over || this.won) return;
    this.stepCount++;
    this.t += dt;
    if (this.wx.update(dt)) this.onAtisChange();
    this.spawnLogic();
    this.updateDisruptions(dt);
    this.updateReturnFire();
    this.updateRunwayChange();
    for (const ac of [...this.aircraft]) this.updateAircraft(ac, dt);
    this.aircraft = this.aircraft.filter((a) => !(a.phase === 'parked' && a.doneAt !== null && this.t - a.doneAt > 6));
    for (const a of this.aircraft) if (a.phase === 'taxi' && a.crossCleared.size) this.checkCrossEntry(a);
    this.checkSafety();
    this.updateTutorial();
    if (!this.over && this.completed >= this.level.goal && !this.level.tutorial) {
      this.won = true;
      this.sys(`Shift complete! ${this.completed} flights handled.`, 'good');
    }
  }

  /** Commands that make sense for an aircraft right now. */
  available(ac: Aircraft): CommandKind[] {
    const res: CommandKind[] = [];
    // "Negative ..." is possible for a while after any readback, so the button gives nothing away.
    if (ac.readbackAt !== undefined && this.t - ac.readbackAt < READBACK_WINDOW && ac.phase !== 'parked') res.push('correctReadback');
    // A departure coming back with an emergency: acknowledge it and alert the fire services.
    if (ac.returnFire && !ac.returnFire.alerted && ac.phase !== 'parked') res.push('alertFire');
    switch (ac.phase) {
      case 'final':
        if (!ac.landingCleared) res.push('clearLand');
        if (!ac.landingCleared && !ac.continuing) res.push('continueApproach');
        res.push('goAround');
        if (!ac.emergency && this.exitOptions(ac).some((e) => e.valid)) res.push('exitVia');
        break;
      case 'landing':
        if (!ac.flags.has('disabledStop')) {
          // Once down and slowing, an exit can still be given (FAA 3-10-9 a, ICAO 1.4.20 e "take next left").
          if (this.exitOptions(ac).some((e) => e.valid && e.reachable)) res.push('exitVia');
          if (!ac.expediteVacate) res.push('expedite');
        }
        break;
      case 'holding':
        if (ac.waitReason === 'holdingPoint') {
          res.push('lineUp');
          if (this.icao && !ac.lineUpBehind && !conditionBlocked(this, ac) && conditionTraffic(this, ac)) res.push('lineUpBehind');
          res.push('clearTakeoff');
          // After a runway change: a new taxi clearance to the new runway (turning around at the holding point).
          if (this.canReTaxi(ac)) res.push('taxi');
        } else if (ac.waitReason === 'stand' && ac.push && ac.push.state !== 'ready') {
          const p = ac.push.state;
          // A plain "pushback approved" also replaces a conditional one (the condition is dropped).
          if (p === 'request' || p === 'held' || (p === 'approved' && ac.push.after)) res.push('pushback');
          if (p === 'request' && this.push.crossingTraffic(ac)) res.push('pushbackBehind');
          if (this.push.canHold(ac)) res.push('holdPosition');
        } else res.push('taxi');
        break;
      case 'taxi':
        if (this.nextCrossing(ac)) res.push('cross');
        // Resume: FAA "continue taxiing", ICAO re-issued taxi instruction (taxi.ts).
        // Also cancels a follow / give way / behind the aircraft is stopped for (taxi.ts header).
        if (ac.heldByAtc || this.taxi.needsInstruction(ac) || this.taxi.waitingForTraffic(ac)) res.push(this.taxi.resumeKind());
        if (!ac.heldByAtc) res.push('holdPosition');
        // A new taxi clearance replacing the one being followed (another route or intersection).
        if (!res.includes('taxi') && (this.canAmendTaxi(ac) || this.canReTaxi(ac))) res.push('taxi');
        res.push(...this.taxi.available(ac));
        if (this.takeoffWhileTaxiing(ac) === true) res.push('clearTakeoff');
        break;
      case 'lineup':
      case 'lined':
        if (!ac.takeoffCleared) res.push('clearTakeoff');
        else res.push('cancelTakeoff');
        break;
      case 'takeoff':
        // Possible until lift-off; past V1 the crew will not stop (see issue).
        res.push('cancelTakeoff');
        break;
      case 'stopped':
        if (ac.rto?.fire === 'needed') res.push('alertFire');
        break;
    }
    return res;
  }

  /** Taxiways ahead the aircraft can still hold short of, nearest first (taxi.ts). */
  holdShortOptions(ac: Aircraft): string[] {
    return this.taxi.holdShortOptions(ac);
  }

  /** Defaults for parameterised taxi commands: next taxiway to hold short of, nearest conflicting traffic. */
  suggestions(ac: Aircraft): TaxiSuggestions {
    return this.taxi.suggestions(ac);
  }

  /** A taxiing aircraft stopped for a taxi instruction (hold short reached, head-on) and waiting for you. */
  needsTaxiInstruction(ac: Aircraft): boolean {
    return this.taxi.needsInstruction(ac);
  }

  /**
   * Why "line up behind" is not offered to an aircraft at its holding point, when the player could
   * reasonably expect it (traffic on or about to use the runway). Null when it is offered, or when
   * nothing is around (a plain line-up needs no condition). Shown in the instruction popup.
   */
  lineUpBehindUnavailable(ac: Aircraft): string | null {
    if (ac.phase !== 'holding' || ac.waitReason !== 'holdingPoint' || ac.lineUpBehind) return null;
    if (!this.icao) {
      const busy = this.aircraft.some((o) => o !== ac && o.runwayId === ac.runwayId && (o.phase === 'lineup' || o.phase === 'lined' || o.phase === 'takeoff' || o.phase === 'landing' || (o.phase === 'final' && o.finalDist < CONDITION_MAX_DIST)));
      return busy ? 'No "line up behind" in the US: 7110.65 3-9-4 ¶1 bans conditional phrases. Line up and wait once the runway is free, with a traffic advisory.' : null;
    }
    return conditionBlocked(this, ac);
  }

  /** How ground traffic `o` meets `ac`'s taxi route (taxi.ts relation()): decides follow vs behind / give way. */
  taxiRelation(ac: Aircraft, o: Aircraft): 'ahead' | 'merging' | 'crossing' | 'headOn' | null {
    return this.taxi.relation(ac, o);
  }

  /** The traffic an ICAO conditional line-up would name: the first to pass in front (conditional.ts). */
  conditionTrafficFor(ac: Aircraft): Aircraft | null {
    return conditionTraffic(this, ac);
  }

  /** Short traffic description, e.g. "Southwest Boeing 737". */
  describeTraffic(ac: Aircraft): string {
    return this.taxi.describe(ac);
  }

  issue(cmd: Command, role: Role = 'solo'): CommandResult {
    if (this.over || this.won) return { ok: false, message: 'The shift has ended.' };
    this.inputs.push({ n: this.stepCount, cmd: { ...cmd }, role });
    if (cmd.callsign === OPS_CALLSIGN || OPS_COMMANDS.includes(cmd.kind)) {
      if (cmd.callsign !== OPS_CALLSIGN) return { ok: false, message: `"${COMMAND_LABELS[cmd.kind]}" is for the inspection vehicle, Ops 1.` };
      if (!roleCan(role, cmd.kind)) return { ok: false, message: `Runway vehicles are Tower's job: you are working ${ROLE_NAMES[role]}.` };
      this.issuer = role === 'solo' ? undefined : role;
      try {
        return this.issueOps(cmd);
      } finally {
        this.issuer = undefined;
      }
    }
    const ac = this.byCallsign(cmd.callsign);
    if (!ac) return { ok: false, message: `No aircraft ${cmd.callsign} on frequency.` };
    cmd = this.taxi.normalize(ac, cmd);
    // A bare "continue" to an aircraft on final is FAA 3-10-1 "CONTINUE", not "continue taxiing".
    if (cmd.kind === 'continueTaxi' && ac.phase === 'final') cmd = { ...cmd, kind: 'continueApproach' };
    const owner = cmd.kind === 'expedite' && role !== 'solo' ? this.taxi.expediteOwner(ac) : null;
    if (!roleCan(role, cmd.kind) || (owner && owner !== role)) {
      const other = role === 'tower' ? 'Ground' : 'Tower';
      return { ok: false, message: `"${COMMAND_LABELS[cmd.kind]}" is ${other}'s job: you are working ${ROLE_NAMES[role]}.` };
    }
    this.issuer = role === 'solo' ? undefined : role;
    try {
      return this.issueChecked(cmd, ac);
    } finally {
      this.issuer = undefined;
    }
  }

  private issuer: Role | undefined;
  /** While re-taxiing after a runway change, routes may run against one-way taxiways (findTaxiRoute twoWay). */
  private twoWayTaxi = false;
  private readonly taxi = new TaxiRules({
    game: this,
    atc: (ac, text) => this.atc(ac, text),
    pilot: (ac, text, tone) => this.pilot(ac, text, tone),
    call: (ac, text, tone) => this.call(ac, text, tone),
    readback: (ac, text) => this.readback(ac, text),
    conflicting: (ac, reason) => this.penalize(ac, 'conflictingInstruction', reason),
    groundConflict: (ac, reason) => this.penalize(ac, 'groundConflict', reason),
  });
  private readonly push = new PushRules({
    game: this,
    pilot: (ac, text, tone) => this.pilot(ac, text, tone),
    call: (ac, text, tone) => this.call(ac, text, tone),
    routeFromStand: (ac) => findTaxiRoute(this.airport, ac.stand!, this.holdFor(ac), undefined, this.closedTaxiways),
  });
  /** Departures push back from nose-in stands (pushback.ts); otherwise they taxi straight out. */
  readonly pushbackInUse: boolean;
  /** Draws for the traffic director (gate choice, departure timing) only, so the traffic stream is unchanged without it. */
  private readonly sceneRng: Rng;
  inspection: Inspection | null = null;
  private pendingDisruptions: { at: number; kind: DisruptionKind }[];
  /** A disruption that will happen to the next suitable aircraft. */
  private armedDisruption: DisruptionKind | null = null;
  /** Taxiways closed by NOTAM for this shift (works in progress); never routed through. */
  readonly closedTaxiways: ReadonlySet<string>;
  private readonly rareRng: Rng;
  private readonly rtoRng: Rng;
  private readonly climbRng: Rng;
  /** Crews' tailwind decisions after a runway change (own stream: other random events keep their order). */
  private readonly tailwindRng: Rng;
  /** Spawn number at which a similar callsign joins (-1: not this shift). */
  private readonly similarAt: number;
  similarPair: [string, string] | null = null;
  private similarConfused = false;

  private issueChecked(cmd: Command, ac: Aircraft): CommandResult {
    if (cmd.kind === 'lineUpBehind' && !this.icao && ac.phase === 'holding' && ac.waitReason === 'holdingPoint') {
      const o = (cmd.traffic && this.byCallsign(cmd.traffic)) || conditionTraffic(this, ac);
      this.atc(ac, o ? conditionalLineUpPhrase(ac, o) : `${ac.spoken}, behind the traffic, line up and wait behind.`);
      this.pilot(ac, `${ac.spoken}, say again, are we cleared to line up and wait runway ${ac.runway.name}?`, 'warn');
      this.penalize(ac, 'conditionalMisuse', 'Conditional line-up used in the US: 7110.65 3-9-4 ¶1 forbids "behind landing traffic" phrases');
      return { ok: false, message: 'No conditional line-up in the US (7110.65 3-9-4 ¶1). Give "line up and wait" once the runway is free, with a traffic advisory.' };
    }
    // After a runway change: a taxi clearance naming the other departure runway re-taxis the aircraft there.
    if (cmd.kind === 'taxi' && cmd.runway && cmd.runway.toUpperCase() !== ac.runway.name && this.canReTaxi(ac)) return this.reTaxi(ac, cmd);
    if (cmd.kind === 'taxi' && ac.phase === 'holding' && ac.waitReason === 'holdingPoint' && this.canReTaxi(ac)) {
      return { ok: false, message: `${ac.callsign} is already at runway ${ac.runway.name}. To move it, name the other runway: "runway ${this.departureRunwayOptions(ac).find((n) => n !== ac.runway.name)}, taxi".` };
    }
    // A new taxi clearance naming an intersection or route always gets a considered answer (amendTaxi says why not).
    const amending = cmd.kind === 'taxi' && ac.phase === 'taxi' && (cmd.intersection !== undefined || !!cmd.via?.length);
    // Another runway for an aircraft on final: a new landing clearance or "runway (number) approved, continue".
    const switching = (cmd.kind === 'clearLand' || cmd.kind === 'continueApproach') && ac.phase === 'final' && !!cmd.runway && cmd.runway.toUpperCase() !== ac.runway.name;
    // "Follow" traffic that can't be followed (crossing, head-on) gets the pilot's reason (taxi.ts relation()).
    // A typed sequencing instruction naming its traffic is checked against that traffic, not against
    // the default offer for the nearest one.
    const following = ac.phase === 'taxi' && (cmd.kind === 'follow' || (!!cmd.traffic && (cmd.kind === 'behind' || cmd.kind === 'giveWay')));
    if (!amending && !following && !(switching && ac.emergency) && !this.available(ac).includes(cmd.kind)) {
      if (cmd.kind === 'clearTakeoff' && ac.phase === 'taxi' && ac.kind === 'departure' && !ac.takeoffCleared) {
        const why = this.takeoffWhileTaxiing(ac);
        this.atc(ac, this.phraseFor(ac, cmd.kind));
        this.pilot(ac, `${ac.spoken}, say again, we are still taxiing${typeof why === 'string' && why.startsWith('runway') ? ` and have ${why.replace(/ \(.*\)$/, '')}` : ''}.`, 'warn');
        return { ok: false, message: `${ac.callsign}: ${why}.` };
      }
      if (cmd.kind === 'lineUpBehind' && ac.phase === 'holding' && ac.waitReason === 'holdingPoint' && !ac.lineUpBehind) {
        const blocked = conditionBlocked(this, ac);
        if (blocked) return { ok: false, message: blocked };
        return { ok: false, message: 'No traffic will pass in front: no condition is needed. A plain "line up and wait" is fine (Doc 4444 7.6.3.1.3.2).' };
      }
      this.atc(ac, this.taxi.phrase(ac, cmd) ?? this.phraseFor(ac, cmd.kind));
      this.pilot(ac, `Unable, ${this.statusText(ac).toLowerCase()}.`, 'warn');
      return { ok: false, message: `${ac.callsign} cannot "${COMMAND_LABELS[cmd.kind]}" now.` };
    }
    if ((cmd.kind === 'lineUp' || cmd.kind === 'lineUpBehind' || cmd.kind === 'clearTakeoff') && this.runwayNotYetInUse(ac)) {
      this.atc(ac, this.phraseFor(ac, cmd.kind));
      this.pilot(ac, `${ac.spoken}, confirm runway ${ac.runway.name} is in use? We see traffic still using ${this.arrEnd.name}.`, 'warn');
      return { ok: false, message: `Runway ${ac.runway.name} is not in use yet: the change completes once runway ${this.runwayChange!.from.arrival} traffic has gone.` };
    }
    // The old runway after a change: only crews that can accept the tailwind will take it (the pilot decides).
    if ((cmd.kind === 'lineUp' || cmd.kind === 'lineUpBehind' || cmd.kind === 'clearTakeoff') && (ac.phase === 'holding' || ac.phase === 'taxi') && this.onOldRunway(ac) && !this.acceptsTailwind(ac)) {
      const to = this.runwayChange!.to.departure;
      this.atc(ac, this.phraseFor(ac, cmd.kind));
      this.pilot(ac, `Unable, ${ac.spoken}, the tailwind is beyond our limits on runway ${ac.runway.name}. Request runway ${to}.`, 'warn');
      ac.requestRunway = to;
      return { ok: false, message: `${ac.callsign} can't accept a ${Math.round(this.tailwindNow(ac.runway))} kt tailwind: re-taxi it to runway ${to} ("runway ${to}, taxi").` };
    }
    // Someone already in position on this runway (line up and wait, or lining up).
    if ((cmd.kind === 'lineUp' || cmd.kind === 'clearTakeoff') && ac.phase === 'holding' && ac.waitReason === 'holdingPoint') {
      const inPos = this.aircraft.find((o) => o !== ac && o.runwayId === ac.runwayId && (o.phase === 'lineup' || o.phase === 'lined'));
      if (inPos && this.lineUpNode(inPos) === this.lineUpNode(ac)) {
        this.atc(ac, this.phraseFor(ac, cmd.kind));
        this.pilot(ac, `Unable, ${ac.spoken}, traffic in position on the runway.`, 'warn');
        return { ok: false, message: `${inPos.callsign} is already in position at that point: one aircraft at a time.` };
      }
      // Someone at this holding point already has a conditional line-up: it moves first.
      const pending = this.aircraft.find((o) => o !== ac && o.runwayId === ac.runwayId && o.phase === 'holding' && !!o.lineUpBehind && this.lineUpNode(o) === this.lineUpNode(ac));
      if (pending) {
        this.atc(ac, this.phraseFor(ac, cmd.kind));
        this.pilot(ac, `Unable, ${ac.spoken}, ${pending.spoken} is lining up there next.`, 'warn');
        return { ok: false, message: `${pending.callsign} is already cleared to line up there behind ${pending.lineUpBehind!.callsign}: one aircraft at a time. Let it line up first, or give it a new instruction.` };
      }
      if (inPos && !this.icao && cmd.kind === 'lineUp') {
        this.penalize(
          ac,
          'luawMultiple',
          `${ac.callsign} and ${inPos.callsign} in line up and wait on one runway (7110.65 3-9-4 ¶8: not without a local assist position; ¶6 at night: one at a time)`,
        );
      }
    }
    // An emergency may be given any runway it can use (14 CFR 91.3, 7110.65 10-1-2, emergency-runway.ts).
    let switched = false;
    if (switching && ac.emergency) {
      const refused = this.switchRunway(ac, cmd);
      if (refused) return refused;
      switched = true;
    }
    // The crew asked for another runway: they will not take the one in use while that one can be had.
    // Inside about 2 NM it is too late to change: they take the runway they are on.
    if (
      (cmd.kind === 'clearLand' || cmd.kind === 'continueApproach') &&
      this.canSwitchRunway(ac) &&
      ac.requestRunway &&
      ac.requestRunway !== ac.runway.name &&
      this.runwayUsable(ac, ac.requestRunway)
    ) {
      this.atc(ac, this.phraseFor(ac, cmd.kind));
      this.pilot(ac, `Negative, ${ac.spoken}, we need runway ${ac.requestRunway}, the longest runway.`, 'warn');
      return {
        ok: false,
        message: `${ac.callsign} needs runway ${ac.requestRunway}: in an emergency the pilot in command decides (14 CFR 91.3). Give it with "runway ${ac.requestRunway}, cleared to land".`,
      };
    }
    // Runway named by the controller must match the situation.
    const expected = this.relevantRunway(ac, cmd.kind);
    if (cmd.runway && expected && cmd.runway.toUpperCase() !== expected) {
      this.atc(ac, this.phraseFor(ac, cmd.kind, cmd.runway.toUpperCase()));
      this.pilot(ac, `Say again the runway? We are ${ac.kind === 'arrival' ? 'landing' : 'departing'} runway ${expected}.`, 'warn');
      const why = switching ? ' Approach sequences normal arrivals to the runway in use; only an emergency can be given another runway on final.' : '';
      return { ok: false, message: `Wrong runway: ${ac.callsign} expects runway ${expected}.${why}` };
    }
    let phrase = this.arrivalPhrase(ac, cmd) ?? this.taxi.phrase(ac, cmd) ?? this.phraseFor(ac, cmd.kind);
    if (switched && cmd.kind === 'continueApproach') phrase = `${ac.spoken}, runway ${ac.runway.name} approved, ${this.icao ? 'continue approach' : 'continue'}.`;
    // Log the condition the controller actually gave, even if it named the wrong traffic.
    const said = cmd.kind === 'lineUpBehind' && cmd.traffic ? this.byCallsign(cmd.traffic) : undefined;
    if (said) phrase = conditionalLineUpPhrase(ac, said);
    const routine = !ac.emergency && ac.phase !== 'stopped' && cmd.kind !== 'goAround' && cmd.kind !== 'cancelTakeoff' && cmd.kind !== 'alertFire' && cmd.kind !== 'correctReadback';
    if (routine && this.aircraft.length > 1 && this.rareRng.chance(this.chanceOf('blockedChance'))) {
      // Two stations keyed up at once: nobody copied the instruction.
      this.atc(ac, cmd.kind === 'taxi' ? `${ac.spoken}, taxi to runway ${ac.runway.name}…` : phrase);
      this.sys('Transmission blocked: another station transmitted at the same time.', 'warn');
      this.pilot(ac, this.icao ? `Blocked, say again for ${ac.spoken}.` : `${ac.spoken}, you were blocked, say again.`, 'warn');
      this.stats.blocked++;
      return { ok: false, message: `Blocked transmission: ${ac.callsign} did not copy. Say it again.` };
    }
    const twin = routine ? this.confusedTwin(ac) : null;
    if (twin) {
      if (cmd.kind !== 'taxi') this.atc(ac, phrase);
      else this.atc(ac, `${ac.spoken}, taxi to runway ${ac.runway.name}.`);
      twin.readbackError = { kind: 'wrongAircraft', correct: ac.callsign, at: this.t };
      this.readback(twin, `${this.readbackSummary(ac, cmd.kind)}, ${twin.spoken}.`);
      return { ok: true, message: phrase };
    }
    if (cmd.kind !== 'taxi') this.atc(ac, phrase);
    if (cmd.kind === 'clearTakeoff' && this.weatherOnDeparture(ac)) {
      this.pilot(ac, `Unable, ${ac.spoken}, there's a cell on the departure path. We'll wait for it to pass.`, 'warn');
      return { ok: false, message: `${ac.callsign} won't take off into the storm cell on the departure path.` };
    }
    this.checkClosedRunway(ac, cmd.kind);
    switch (cmd.kind) {
      case 'clearLand': {
        ac.landingCleared = true;
        const wrong = this.maybeReadbackError(ac) ? this.otherRunwayName(ac.runway.name) : null;
        if (wrong) ac.readbackError = { kind: 'runway', correct: ac.runway.name, at: this.t };
        this.readback(ac, `Cleared to land runway ${wrong ?? ac.runway.name}, ${ac.spoken}.`);
        this.checkLandingClearance(ac);
        break;
      }
      case 'correctReadback':
        this.correctReadback(ac);
        break;
      case 'goAround': {
        const justified = this.goAroundJustified(ac);
        this.pilot(ac, `Going around, ${ac.spoken}.`);
        this.startGoAround(ac, null);
        if (ac.emergency) this.penalize(ac, 'emergencyGoAround', 'Sent an emergency aircraft around');
        else if (justified) this.reward(ac, REWARD.goodGoAround, 'Good call: go-around for traffic');
        else this.penalize(ac, 'unnecessaryGoAround', 'Unnecessary go-around');
        break;
      }
      case 'taxi': {
        const p = this.commandTaxi(ac, cmd);
        if ('error' in p) return { ok: false, message: p.error };
        phrase = p.phrase;
        break;
      }
      case 'pushback':
        if (ac.push?.state === 'approved') ac.push.after = null; // drops the condition; the tug stays on
        else this.push.approve(ac);
        // SERA App 1 1.4.4 b "PUSHBACK APPROVED": acknowledged by the pilot.
        this.pilot(ac, this.icao ? `Pushback approved, ${ac.spoken}.` : `Push back approved, ${ac.spoken}.`);
        break;
      case 'pushbackBehind': {
        const x = (cmd.traffic && this.byCallsign(cmd.traffic)) || this.push.crossingTraffic(ac);
        if (!x || !this.push.stillToPass(x, ac.push!.node)) {
          this.pilot(ac, `${ac.spoken}, say again, we see no traffic${x ? ` ${x.spoken}` : ''} passing behind.`, 'warn');
          return { ok: false, message: `${x ? x.callsign : 'No traffic'} will not pass behind ${ac.callsign}: give a plain "pushback approved" (P).` };
        }
        this.push.approve(ac, x);
        const d = this.taxi.describe(x);
        // Condition, clearance, brief reiteration (the order of Doc 4444 12.2.7), read back in full (4.5.7.5.1.1).
        this.pilot(ac, this.icao ? `Behind the ${d}, pushback approved behind, ${ac.spoken}.` : `Push back approved behind the ${d}, ${ac.spoken}.`);
        break;
      }
      case 'holdPosition':
        if (ac.phase === 'holding' && this.push.canHold(ac)) {
          this.push.hold(ac);
          this.pilot(ac, `${this.icao ? 'Holding' : 'Holding position'}, ${ac.spoken}.`);
          break;
        }
        ac.heldByAtc = true;
        // ICAO 1.4.8 e: "HOLDING" (ROGER / WILCO is not enough).
        this.pilot(ac, `${this.icao ? 'Holding' : 'Holding position'}, ${ac.spoken}.`);
        break;
      case 'continueApproach':
        ac.continuing = true;
        if (switched) this.readback(ac, `Runway ${ac.runway.name}, ${this.icao ? 'continuing approach' : 'continue'}, ${ac.spoken}.`);
        else this.pilot(ac, this.icao ? `Continuing approach, ${ac.spoken}.` : `Continue, ${ac.spoken}.`);
        break;
      case 'exitVia': {
        const err = this.assignExit(ac, cmd);
        if (err) return { ok: false, message: err };
        break;
      }
      case 'continueTaxi':
      case 'holdShortOf':
      case 'follow':
      case 'giveWay':
      case 'behind':
      case 'expedite': {
        if (ac.phase === 'landing') {
          ac.expediteVacate = true;
          this.pilot(ac, this.icao ? `Expediting, ${ac.spoken}.` : `Without delay, ${ac.spoken}.`);
          this.noteExpedite(ac, 'vacate');
          break;
        }
        const err = this.taxi.issue(ac, cmd);
        if (err) return { ok: false, message: err };
        if (cmd.kind === 'expedite' && ac.expedite) this.noteExpedite(ac, ac.expedite.mode);
        break;
      }
      case 'cross': {
        const r = this.nextCrossing(ac)!;
        ac.crossCleared.add(r);
        if (cmd.expedite) ac.expedite = { mode: 'cross', moved: false };
        this.pilot(ac, `Cross runway ${this.activeName.get(r)}${cmd.expedite ? (this.icao ? ', expediting' : ' without delay') : ''}, ${ac.spoken}.`);
        if (cmd.expedite) this.noteExpedite(ac, 'cross');
        if (ac.waitingCross === r) ac.waitingCross = null;
        break;
      }
      case 'lineUpBehind': {
        const r = this.conditionalLineUp(ac, cmd);
        if (r) return r;
        break;
      }
      case 'lineUp': {
        this.clearCondition(ac);
        if (!this.icao && ac.entry && !this.daylight) {
          this.penalize(ac, 'luawIntersectionNight', `Line up and wait at intersection ${ac.entry.name} at night (7110.65 3-9-4 ¶6: only under a facility directive, departure-only runway)`);
        }
        const lander = this.lineUpConflict(ac);
        if (lander) {
          this.penalize(
            ac,
            'lineUpLanding',
            this.icao
              ? `Lined up ${ac.callsign} before landing ${lander.callsign} had passed its line-up point (Doc 4444 7.6.3.1.3.2)`
              : `Line up and wait for ${ac.callsign} with ${lander.callsign} cleared to land on the same runway (7110.65 3-9-4)`,
          );
        }
        this.startLineup(ac, false);
        this.pilot(ac, `Line up and wait runway ${ac.runway.name}, ${ac.spoken}.`);
        break;
      }
      case 'clearTakeoff':
        ac.takeoffCleared = true;
        this.clearCondition(ac);
        this.pilot(ac, `Cleared for ${this.icao ? 'take-off' : 'takeoff'} runway ${ac.runway.name}, ${ac.spoken}.`);
        if (ac.phase === 'holding') this.startLineup(ac, true);
        else if (ac.phase === 'lined') this.startTakeoffRoll(ac);
        break;
      case 'cancelTakeoff':
        if (ac.phase === 'takeoff') {
          const r = this.stopTakeoff(ac);
          if (r) return r;
          break;
        }
        ac.takeoffCleared = false;
        // ICAO 12.3.4.11 / FAA 3-9-11: the crew holds where it is.
        this.pilot(ac, this.icao ? `Holding, ${ac.spoken}.` : `Holding in position, ${ac.spoken}.`);
        break;
      case 'alertFire':
        if (ac.rto) this.alertFire(ac);
        else this.alertReturnFire(ac);
        break;
    }
    ac.requested = true;
    return { ok: true, message: phrase };
  }

  /**
   * ICAO conditional line-up (Doc 4444 12.2.7 / SERA.8015(ec), docs/RULES.md C1–C4). Returns a
   * result when the clearance is refused; null when the pilot accepted it.
   */
  private conditionalLineUp(ac: Aircraft, cmd: Command): CommandResult | null {
    const first = conditionTraffic(this, ac)!;
    const named = cmd.traffic ? this.byCallsign(cmd.traffic) : first;
    if (!named || named !== first) {
      this.pilot(ac, `${ac.spoken}, unable, ${first.spoken} is the first traffic to pass in front of us. Confirm the condition?`, 'warn');
      this.penalize(ac, 'conditionalMisuse', `Conditional line-up behind ${cmd.traffic ?? 'traffic'}, but ${first.callsign} passes first (Doc 4444 12.2.7)`);
      return { ok: false, message: `The condition must name the first aircraft to pass in front: ${first.callsign}.` };
    }
    const sight = notInSight(this, ac, first);
    if (sight) {
      this.pilot(ac, `${ac.spoken}, unable, traffic not in sight.`, 'warn');
      if (sight.rule) this.penalize(ac, 'conditionalMisuse', `Conditional line-up for ${ac.callsign} but ${sight.why}: both pilot and controller must see the traffic (SERA.8015(ec))`);
      return { ok: false, message: `Conditional clearances need the traffic in sight of both pilot and controller: ${sight.why}.` };
    }
    ac.lineUpBehind = { id: first.id, callsign: first.callsign };
    if (this.maybeReadbackError(ac)) {
      // C4: the condition dropped from the readback. Uncorrected, the pilot lines up straight away.
      ac.readbackError = { kind: 'condition', correct: first.callsign, at: this.t };
      this.readback(ac, `Lining up runway ${ac.runway.name}, ${ac.spoken}.`);
    } else this.readback(ac, conditionalReadback(ac, first));
    return null;
  }

  /** Line up once the condition is met; a go-around by the traffic cancels it. */
  private updateConditional(ac: Aircraft): void {
    const c = ac.lineUpBehind!;
    if (ac.phase !== 'holding') {
      this.clearCondition(ac);
      return;
    }
    const o = this.aircraft.find((a) => a.id === c.id);
    if (o?.phase === 'goaround') {
      this.clearCondition(ac);
      this.call(ac, `${ac.spoken}, traffic going around, holding short runway ${ac.runway.name}.`, 'warn');
      return;
    }
    const err = ac.readbackError?.kind === 'condition' ? ac.readbackError : null;
    if (err && this.t - err.at >= CONDITION_REACTION && !conditionPassed(this, ac, o)) {
      this.clearCondition(ac);
      this.penalize(ac, 'missedReadback', `${ac.callsign} dropped the condition "behind ${c.callsign}" in its readback and lined up ahead of it`);
      this.startLineup(ac, false);
      return;
    }
    if (!conditionPassed(this, ac, o)) return;
    this.clearCondition(ac);
    // The pilot will not line up into an occupied spot (see and avoid): the condition lapses.
    const inPos = this.aircraft.find((x) => x !== ac && x.runwayId === ac.runwayId && (x.phase === 'lineup' || x.phase === 'lined') && this.lineUpNode(x) === this.lineUpNode(ac));
    if (inPos) {
      this.call(ac, `${ac.spoken}, traffic in position on the runway, holding short runway ${ac.runway.name}.`, 'warn');
      return;
    }
    this.startLineup(ac, false);
  }

  /** Drop a conditional line-up together with any uncorrected readback of it. */
  private clearCondition(ac: Aircraft): void {
    ac.lineUpBehind = null;
    if (ac.readbackError?.kind === 'condition') {
      ac.readbackError = null;
      ac.readbackAt = undefined;
    }
  }

  /**
   * Callsign for a pilot's first call to the tower. ICAO (SERA.14090 / Doc 4444): "HEAVY" / "SUPER"
   * only in the initial radiotelephony contact. FAA 7110.65 2-4-14 ¶2–3: in all communications,
   * so it is already part of `spoken` there.
   */
  private firstContact(ac: Aircraft): string {
    return this.icao ? `${ac.spoken}${wakeSuffix(ac.type.wake)}` : ac.spoken;
  }

  /** Short state text for strips and labels. */
  statusText(ac: Aircraft): string {
    switch (ac.phase) {
      case 'final': {
        const exit = ac.assignedExit ? `, exit ${ac.assignedExit}` : '';
        const req = ac.requestRunway && ac.requestRunway !== ac.runway.name ? `, requests ${ac.requestRunway}` : '';
        if (ac.join) return `${ac.landingCleared ? 'Cleared to land, turning' : 'Turning'} onto final ${ac.runway.name}, ${(ac.finalDist / 1852).toFixed(1)} NM${exit}`;
        return ac.landingCleared
          ? `Cleared to land ${ac.runway.name}${exit}`
          : `${ac.continuing ? 'Continuing, final' : 'Final'} ${ac.runway.name}, ${(ac.finalDist / 1852).toFixed(1)} NM${exit}${req}`;
      }
      case 'goaround':
        return 'Going around';
      case 'landing':
        return ac.flags.has('exitBlocked') ? 'Stopped on runway, exit blocked' : `Landing rollout${ac.assignedExit ? `, exit ${ac.assignedExit}` : ''}`;
      case 'taxi':
        if (ac.heldByAtc) return 'Holding position';
        if (ac.waitingCross) return `Holding short of ${this.activeName.get(ac.waitingCross)}`;
        return this.taxi.status(ac) ?? (ac.kind === 'arrival' && ac.stand ? `Taxi to ${this.airport.nodes.get(ac.stand)!.stand}` : `Taxi to ${ac.runway.name}${ac.entry ? ` at ${ac.entry.name}` : ''}${this.runwayRequestText(ac)}`);
      case 'holding':
        switch (ac.waitReason) {
          case 'stand':
            return this.push.status(ac) ?? `Ready to taxi at ${this.airport.nodes.get(ac.stand!)?.stand ?? 'gate'}`;
          case 'vacated':
            return 'Runway vacated, request taxi';
          case 'holdingPoint':
            if (ac.lineUpBehind) return `Line up behind ${ac.lineUpBehind.callsign}`;
            if (this.weatherOnDeparture(ac)) return 'Ready, but storm on the departure path';
            return `${this.icao ? `Holding point ${ac.runway.name}, ready` : `Holding short ${ac.runway.name}, ready`}${this.runwayRequestText(ac)}`;
          case 'runway':
            return 'Stopped on runway, request taxi';

        }
        return 'Holding';
      case 'lineup':
        return ac.takeoffCleared ? 'Entering runway for takeoff' : 'Lining up';
      case 'lined':
        return ac.takeoffCleared ? 'Cleared for takeoff' : `Lined up ${ac.runway.name}`;
      case 'takeoff':
        return 'Takeoff roll';
      case 'climb':
        if (ac.flags.has('returning')) return ac.returnFire?.alerted ? 'Returning to land, fire services alerted' : `Returning to land (${ac.emergency === 'bird' ? 'PAN' : 'MAYDAY'}): alert fire services`;
        return 'Departing';
      case 'stopped':
        if (ac.emergency === 'engine' && ac.kind === 'arrival') return 'Disabled on runway (fire crews)';
        if (ac.rto) {
          if (ac.speed > 0) return `Rejecting takeoff, ${Math.round(ac.speed * KT)} kt`;
          if (ac.rto.fire === 'needed') return 'Rejected takeoff: needs fire services';
          if (ac.rto.fire === 'alerted') return `Fire services on the way (${Math.max(0, Math.ceil(ac.rto.arriveAt - this.t))} s)`;
          if (ac.rto.fire === 'onScene') return 'Fire services checking';
          if (ac.flags.has('towAfter')) return 'Waiting for a tug';
          return 'Rejected takeoff, running checklist';
        }
        return 'Stopped on runway';
      case 'parked':
        return 'At gate';
    }
  }

  // -------------------------------------------------------------------------
  // Spawning
  // -------------------------------------------------------------------------

  private newCallsign(heavy: boolean): { callsign: string; spoken: string; type: AircraftType } {
    if (this.spawned + 1 === this.similarAt) {
      const s = this.similarCallsign();
      if (s) return s;
    }
    const pool = heavy && this.level.heavyAirlines.length ? this.level.heavyAirlines : this.level.airlines;
    for (let i = 0; i < 50; i++) {
      const al = AIRLINES[this.rng.pick(pool)];
      const n = this.rng.int(al.numbers[0], al.numbers[1]);
      const callsign = `${al.icao}${n}`;
      if (this.usedCallsigns.has(callsign)) continue;
      this.usedCallsigns.add(callsign);
      const typeId = this.rng.pick(al.fleet);
      const type = TYPES[typeId];
      return { callsign, spoken: `${al.tel} ${n}${this.icao ? '' : wakeSuffix(type.wake)}`, type };
    }
    throw new Error('ran out of callsigns');
  }

  /**
   * A callsign that sounds like one already on frequency: same airline, digits swapped
   * (SWA2231 / SWA2213). Real controllers warn both crews ("caution, similar callsign").
   */
  private similarCallsign(): { callsign: string; spoken: string; type: AircraftType } | null {
    const k = this.aircraft.length ? this.rareRng.int(0, this.aircraft.length - 1) : 0;
    for (const other of [...this.aircraft.slice(k), ...this.aircraft.slice(0, k)]) {
      const m = /^([A-Z]+?)(\d{3,4})$/.exec(other.callsign);
      const al = Object.values(AIRLINES).find((a) => a.icao === m?.[1]);
      if (!m || !al || other.emergency) continue;
      const d = m[2];
      const i = d.length - 2;
      if (d[i] === d[i + 1]) continue;
      const n = d.slice(0, i) + d[i + 1] + d[i];
      const callsign = `${al.icao}${n}`;
      if (n.startsWith('0') || this.usedCallsigns.has(callsign)) continue;
      this.usedCallsigns.add(callsign);
      const type = TYPES[this.rareRng.pick(al.fleet)];
      this.similarPair = [other.callsign, callsign];
      return { callsign, spoken: `${al.tel} ${+n}${this.icao ? '' : wakeSuffix(type.wake)}`, type };
    }
    return null;
  }

  /** Per-level chance of a rare radio event, defaulting by difficulty. */
  private chanceOf(key: 'blockedChance' | 'similarCallsignChance'): number {
    const L = this.level;
    if (L[key] !== undefined) return L[key]!;
    if (L.tutorial) return 0;
    const table = {
      // Per instruction. Busy frequencies see a blocked call every so often; a shift is short.
      blockedChance: { Tutorial: 0, Easy: 0, Medium: 0.004, Hard: 0.007, Expert: 0.009 },
      // Per shift: two near-identical callsigns on one frequency at once.
      similarCallsignChance: { Tutorial: 0, Easy: 0, Medium: 0, Hard: 0.06, Expert: 0.1 },
    };
    return table[key][L.difficulty];
  }

  private baseAircraft(kind: 'arrival' | 'departure', heavy: boolean): Aircraft {
    const { callsign, spoken, type } = this.newCallsign(heavy);
    let end = kind === 'arrival' ? this.arrEnd : this.depEnd;
    let rwy = kind === 'arrival' ? this.arrRunway : this.depRunway;
    if (kind === 'departure' && this.runwayChange?.state === 'planned') ({ end, runway: rwy } = findRunwayEnd(this.airport, this.runwayChange.to.departure));
    return {
      id: this.nextId++,
      callsign,
      spoken,
      type,
      kind,
      phase: 'holding',
      pos: { x: 0, y: 0 },
      hdg: end.heading,
      speed: 0,
      alt: 0,
      runway: end,
      runwayId: rwy.id,
      finalDist: 0,
      landingCleared: false,
      route: [],
      seg: 0,
      crossCleared: new Set(),
      heldByAtc: false,
      blockedBy: null,
      waitingCross: null,
      stand: null,
      takeoffCleared: false,
      lineupTarget: false,
      targetHdg: end.heading,
      targetAlt: 0,
      targetSpeed: 0,
      emergency: null,
      fuelLeft: Infinity,
      stoppedUntil: 0,
      rejectAt: null,
      engineFailAt: null,
      waitTime: 0,
      totalWait: 0,
      spawnedAt: this.t,
      goArounds: 0,
      requested: false,
      doneAt: null,
      lastCall: this.t,
      flags: new Set(),
    };
  }

  /** Put an arrival on final. Returns null if there is no room. */
  spawnArrival(opts: { dist?: number; emergency?: Emergency; heavy?: boolean; force?: boolean; ac?: Aircraft } = {}): Aircraft | null {
    const d = opts.dist ?? FINAL_SPAWN_DIST;
    if (!opts.force && !this.finalHasRoom(d, opts.ac?.type.wake ?? (opts.heavy ? 'H' : 'M'))) return null;
    const ac = opts.ac ?? this.baseAircraft('arrival', opts.heavy ?? this.rng.chance(this.level.heavyChance));
    if (!opts.ac) this.spawned++;
    // Queued before a runway change: approach vectors it to the runway in use now.
    if (ac.kind === 'arrival' && ac.runway !== this.arrEnd) {
      ac.runway = this.arrEnd;
      ac.runwayId = this.arrRunway.id;
    }
    ac.phase = 'final';
    ac.finalDist = d;
    ac.landingCleared = false;
    ac.hdg = ac.runway.heading;
    ac.speed = ac.type.vApp;
    ac.alt = d * GLIDE + 15;
    ac.pos = this.finalPos(ac.runway, d);
    ac.requested = false;
    ac.route = [];
    ac.waitTime = 0;
    if (opts.emergency !== undefined && opts.emergency !== null) {
      ac.emergency = opts.emergency;
      if (opts.emergency === 'fuel' && ac.fuelLeft === Infinity) ac.fuelLeft = d / ac.speed + 75;
    }
    ac.join = null;
    // An engine failure wants the longest runway it can have (stopping distance with less thrust and braking).
    ac.requestRunway = ac.emergency === 'engine' ? this.preferredRunway(ac) : null;
    this.aircraft.push(ac);
    const nm = Math.round(d / 1852);
    if (ac.emergency === 'medical') {
      this.pilot(ac, `PAN PAN, PAN PAN, PAN PAN, ${this.airport.name} tower, ${this.firstContact(ac)}, medical emergency on board, ${nm} mile final runway ${ac.runway.name}, request priority and medical services at the gate.`, 'emergency');
    } else if (ac.emergency === 'fuel') {
      this.pilot(ac, `MAYDAY, MAYDAY, MAYDAY, ${this.firstContact(ac)}, minimum fuel, declaring emergency, ${nm} mile final runway ${ac.runway.name}. We have fuel for this approach only.`, 'emergency');
    } else if (ac.emergency === 'bird') {
      this.pilot(ac, `PAN PAN, ${this.firstContact(ac)}, returning after a bird strike, ${nm} mile final runway ${ac.runway.name}, request priority.`, 'emergency');
    } else if (ac.emergency === 'engine') {
      this.pilot(ac, `MAYDAY, MAYDAY, MAYDAY, ${this.firstContact(ac)}, ${ac.flags.has('returned') ? 'returning with an ' : ''}engine failure, ${nm} mile final runway ${ac.runway.name}, ${ac.requestRunway ? `request runway ${ac.requestRunway}, the longest runway, ` : ''}we will stop on the runway, request fire services.`, 'emergency');
    } else {
      this.pilot(ac, this.icao ? `${this.towerName} Tower, ${this.firstContact(ac)}, established ILS runway ${ac.runway.name}, ${nm} miles.` : `${this.airport.name} tower, ${this.firstContact(ac)}, ${nm} mile final runway ${ac.runway.name}.`);
    }
    if (ac.emergency && !ac.flags.has('emergencyCounted')) {
      ac.flags.add('emergencyCounted');
      this.stats.emergencies++;
    }
    return ac;
  }

  /** Put a departure at a free gate. Returns null if all gates are taken. */
  spawnDeparture(opts: { heavy?: boolean; emergency?: EmergencyKind | null } = {}): Aircraft | null {
    const stand = this.freeStand();
    if (!stand) return null;
    const ac = this.baseAircraft('departure', opts.heavy ?? this.rng.chance(this.level.heavyChance));
    this.spawned++;
    const node = this.airport.nodes.get(stand)!;
    ac.stand = stand;
    ac.pos = { ...node.pos };
    // Face the taxilane.
    const lane = this.airport.out.get(stand)![0];
    ac.hdg = headingOf(sub(this.airport.nodes.get(lane.to)!.pos, node.pos));
    ac.phase = 'holding';
    ac.waitReason = 'stand';
    if (this.pushbackInUse) this.push.init(ac);
    if (opts.emergency === 'rejectedTakeoff') {
      // Scripted: an engine fire warning at about 90 kt, a high-energy stop.
      ac.rejectAt = ac.type.vR * 0.65;
      ac.rejectCause = 'fire';
    }
    if (opts.emergency === 'departureEngine') ac.engineFailAt = 320;
    this.aircraft.push(ac);
    // SERA App 1 1.4.4 a: "[aircraft location] REQUEST PUSHBACK".
    if (ac.push) this.pilot(ac, this.icao ? `${this.towerName} Ground, ${this.firstContact(ac)}, ${node.stand}, information ${this.wx.atisWord}, request pushback.` : `Ground, ${this.firstContact(ac)}, ${node.stand}, request push back, information ${this.wx.atisWord}.`);
    else this.pilot(ac, this.icao ? `${this.towerName} Tower, ${this.firstContact(ac)}, ${node.stand}, information ${this.wx.atisWord}, request taxi.` : `Tower, ${this.firstContact(ac)}, ${node.stand}, ready to taxi, information ${this.wx.atisWord}.`);
    ac.requested = true;
    return ac;
  }

  private freeStand(): string | null {
    const taken = new Set(this.aircraft.map((a) => a.stand).filter(Boolean));
    const free = this.airport.stands.filter((s) => !taken.has(s));
    if (!free.length) return null;
    const pick = this.rng.pick(free);
    // Traffic director (traffic.ts): a gate on the way of an arrival taxiing in.
    if (this.sceneRng.chance(this.groundConflicts)) {
      const busy = free.filter((s) => this.aircraft.some((a) => a.kind === 'arrival' && a.phase === 'taxi' && this.push.routeDistanceTo(a, this.push.laneNode(s)) !== null));
      if (busy.length) return this.sceneRng.pick(busy);
    }
    return pick;
  }

  /** Chance the traffic director arranges a ground conflict (traffic.ts). */
  get groundConflicts(): number {
    return groundConflictChance(this.level);
  }

  /** Approach control only feeds an arrival in with the in-trail and wake spacing for its category. */
  private finalHasRoom(d: number, wake: Wake, extra = 0): boolean {
    for (const o of this.aircraft) {
      if (o.phase !== 'final' || o.runway !== this.arrEnd) continue;
      const gap = d - o.finalDist;
      const wakeNeed = gap > 0 ? approachSpacingMetres(this.region, o.type.wake, wake) : approachSpacingMetres(this.region, wake, o.type.wake);
      // In low visibility, approach spaces arrivals so each can vacate the ILS sensitive area in time.
      const need = extra + Math.max(wakeNeed, this.wx.lvp ? 6 * 1852 : 0);
      if (Math.abs(gap) < need) return false;
    }
    return true;
  }

  /** Wake turbulence rules in force: FAA, ICAO, or the UK's CAP 493 at UK (EG**) airports. */
  get region(): Region {
    if (!this.icao) return 'FAA';
    return this.airport.icao.startsWith('EG') ? 'UK' : 'ICAO';
  }

  /**
   * Seconds this departure must still wait before starting its takeoff roll for wake turbulence behind
   * aircraft that lifted off from its runway (0 when it may roll). `behind` names the aircraft that sets
   * the wait; `required` is the interval in seconds, or `nm` the distance (UK heavy behind heavy). Where
   * the minima are measured airborne (UK, CAP 493 ¶9F.1), the follower's own ground roll counts towards
   * the interval.
   */
  wakeWait(ac: Aircraft): { seconds: number; behind: Liftoff | null; required: number; nm: number } {
    let best: { seconds: number; behind: Liftoff | null; required: number; nm: number } = { seconds: 0, behind: null, required: 0, nm: 0 };
    const roll = wakeMeasuredAirborne(this.region) ? this.timeToLiftoff(ac) : 0;
    for (const l of this.liftoffs) {
      if (l.runwayId !== ac.runwayId) continue;
      const need = departureWakeSeconds(this.region, l.wake, ac.type.wake, !!ac.entry);
      const left = need - (this.t + roll - l.t);
      if (left > best.seconds) best = { seconds: left, behind: l, required: need, nm: 0 };
      const nm = departureWakeNm(this.region, l.wake, ac.type.wake);
      if (nm) {
        const left = this.wakeDistanceWait(ac, l, nm);
        if (left > best.seconds) best = { seconds: left, behind: l, required: 0, nm };
      }
    }
    return best;
  }

  /**
   * Seconds until `ac` could start rolling and still be `nm` behind the departed leader `l` when it
   * becomes airborne: the leader keeps flying away while the follower runs to rotation.
   */
  private wakeDistanceWait(ac: Aircraft, l: Liftoff, nm: number): number {
    const leader = this.departedLeader(l);
    if (!leader) return 0;
    const start = this.airport.nodes.get(this.lineUpNode(ac))!.pos;
    const v0 = this.rollStartSpeed(ac);
    const roll = this.timeToLiftoff(ac);
    const rollDist = (ac.type.vR * ac.type.vR - v0 * v0) / (2 * ac.type.accel);
    const v = Math.max(leader.speed, 1);
    const sepAtLiftoff = dist(leader.pos, start) + v * roll - rollDist;
    return Math.max(0, (nm * NM - sepAtLiftoff) / v);
  }

  /**
   * The aircraft that made liftoff `l`, while it is still that departure: a departure that returns
   * after an engine failure becomes an arrival with the same callsign and no longer counts.
   */
  private departedLeader(l: Liftoff): Aircraft | undefined {
    return this.aircraft.find((o) => o.callsign === l.callsign && o.kind === 'departure');
  }

  /**
   * Speed a departure starts its takeoff roll at: a lined-up aircraft from where it stands; one still
   * lining up (or cleared from the holding point) keeps up to the line-up speed into the roll.
   */
  private rollStartSpeed(ac: Aircraft): number {
    return ac.phase === 'lined' ? ac.speed : Math.max(ac.speed, LINEUP_SPEED);
  }

  /** Seconds from the start of the takeoff roll to liftoff (rotation speed). */
  private timeToLiftoff(ac: Aircraft): number {
    return Math.max(0, ac.type.vR - this.rollStartSpeed(ac)) / ac.type.accel;
  }

  /** UK (CAP 493 ¶9F.1): wake minima are checked when the follower becomes airborne. */
  private checkWakeAirborne(ac: Aircraft): void {
    for (const l of this.liftoffs) {
      if (l.runwayId !== ac.runwayId) continue;
      const need = departureWakeSeconds(this.region, l.wake, ac.type.wake, !!ac.entry);
      const gap = this.t - l.t;
      if (need && gap < need) {
        this.penalize(ac, 'wake', `Wake turbulence: airborne ${Math.round(gap)} s behind ${l.callsign} (${l.type}), ${need / 60} min required (CAP 493 9F)`);
        return;
      }
      const nm = departureWakeNm(this.region, l.wake, ac.type.wake);
      const leader = nm ? this.departedLeader(l) : undefined;
      if (leader && dist(leader.pos, ac.pos) < nm * NM) {
        this.penalize(ac, 'wake', `Wake turbulence: airborne ${(dist(leader.pos, ac.pos) / NM).toFixed(1)} NM behind ${l.callsign} (${l.type}), ${nm} NM required (CAP 493 9F)`);
        return;
      }
    }
  }

  private spawnLogic(): void {
    const L = this.level;
    // Scripted emergencies.
    while (this.pendingEmergencies.length && this.pendingEmergencies[0].at <= this.t) {
      const e = this.pendingEmergencies.shift()!;
      if (e.kind === 'rejectedTakeoff' || e.kind === 'departureEngine') {
        this.emergencyForNextDeparture = e.kind;
        if (this.spawned < L.goal) {
          this.spawnDeparture({ emergency: e.kind });
          this.emergencyForNextDeparture = null;
        }
      } else if (this.spawned < L.goal) {
        this.spawned++;
        const ac = this.baseAircraft('arrival', false);
        ac.emergency = e.kind;
        this.inbound.unshift({ at: this.t, priority: true, ac, emergency: e.kind });
      }
    }
    if (L.tutorial) {
      this.releaseInbound();
      return;
    }
    if (this.t >= this.nextArrival && this.spawned < L.goal) {
      this.spawned++;
      this.inbound.push({ at: this.t, priority: false });
      this.nextArrival = this.t + this.rng.range(L.arrivalEvery[0], L.arrivalEvery[1]);
    }
    if (this.t >= this.nextDeparture && this.spawned < L.goal) {
      const waiting = this.aircraft.filter((a) => a.kind === 'departure' && a.phase === 'holding' && a.waitReason === 'stand').length;
      if (waiting < 3) {
        const ac = this.spawnDeparture({ emergency: this.emergencyForNextDeparture });
        if (ac) this.emergencyForNextDeparture = null;
      }
      this.nextDeparture = this.t + this.rng.range(L.departureEvery[0], L.departureEvery[1]);
    }
    this.releaseInbound();
  }

  private releaseInbound(): void {
    // First due entry, priority (emergency) entries first.
    const due = this.inbound.filter((e) => e.at <= this.t);
    if (!due.length) return;
    // Approach holds normal arrivals while the landing runway is closed for an inspection.
    // Approach also stops feeding the old runway once a runway change is planned.
    const closed =
      (!!this.inspection && this.inspectionAffects(this.arrRunway.id)) ||
      this.runwayChange?.state === 'planned' ||
      !!this.oppositeEmergency(this.arrRunway.id, this.arrEnd) ||
      !!this.disabledOn(this.arrRunway.id);
    // An emergency waits only while the inspection vehicle is actually on the landing runway.
    const vehicleOn = this.vehicleBlocks(this.arrRunway.id);
    const next = (vehicleOn ? undefined : due.find((e) => e.priority)) ?? (closed ? undefined : due[0]);
    if (!next) return;
    if (!next.ac) next.ac = this.baseAircraft('arrival', this.rng.chance(this.level.heavyChance));
    // Emergencies get a shorter final when approach can squeeze them in.
    const dist = next.priority ? 8000 : FINAL_SPAWN_DIST;
    // Approach gives an emergency extra room so it is not followed or led too closely.
    if (!this.finalHasRoom(dist, next.ac.type.wake, next.priority ? 2800 : 0)) return;
    this.inbound.splice(this.inbound.indexOf(next), 1);
    this.spawnArrival({ dist, ac: next.ac, force: true, emergency: next.emergency ?? next.ac.emergency });
  }

  // -------------------------------------------------------------------------
  // Runway change on a wind shift (FAA 7110.65 3-5-1, 3-5-3)
  // -------------------------------------------------------------------------

  /** Reported tailwind on the landing runway, knots (positive = tailwind), gusts included. */
  tailwindNow(end: RunwayEnd = this.arrEnd): number {
    const c = this.wx.components(end.heading, this.wx.reported);
    return -Math.min(c.head, c.gustHead);
  }

  private updateRunwayChange(): void {
    const plan = this.level.runwayChange;
    if (!plan) return;
    const rc = this.runwayChange;
    if (!rc) {
      if (this.tailwindNow() <= RUNWAY_CHANGE_TAILWIND) return;
      const to = { arrival: plan.arrivalRunway, departure: plan.departureRunway };
      if (to.arrival === this.arrEnd.name && to.departure === this.depEnd.name) return;
      this.runwayChange = { state: 'planned', since: this.t, from: { arrival: this.arrEnd.name, departure: this.depEnd.name }, to, lastReminder: this.t };
      const w = this.windNow();
      this.sys(
        `Supervisor: wind ${pad3(w.windDir)} at ${w.windKt}${w.gustKt ? ` gusting ${w.gustKt}` : ''}, a ${Math.round(this.tailwindNow())} knot tailwind on runway ${this.arrEnd.name}. Runway change to land ${to.arrival}, depart ${to.departure}. Approach has stopped sending arrivals to ${this.arrEnd.name}. Finish its traffic. Departures already taxiing for ${this.depEnd.name}: re-taxi them to ${to.departure} ("runway ${to.departure}, taxi"), or let them leave from ${this.depEnd.name} if the crew accepts the tailwind. New departures taxi to ${to.departure} and wait there until the change is complete.`,
        'warn',
      );
      this.askCrewsAboutTailwind();
      // Departures that have not taxied yet are told to expect the new runway.
      const next = findRunwayEnd(this.airport, to.departure);
      for (const ac of this.aircraft) {
        if (ac.kind === 'departure' && ac.phase === 'holding' && ac.waitReason === 'stand') {
          ac.runway = next.end;
          ac.runwayId = next.runway.id;
        }
      }
      return;
    }
    if (rc.state !== 'planned') return;
    const busy = this.oldRunwayTraffic();
    if (busy) {
      if (this.t - rc.lastReminder > 150) {
        rc.lastReminder = this.t;
        const retaxi = busy.kind === 'departure' && busy.requestRunway === rc.to.departure ? `: it needs runway ${rc.to.departure}, re-taxi it` : '';
        this.sys(`Runway change to ${rc.to.arrival} is waiting for ${busy.callsign} (runway ${busy.runway.name})${retaxi}.`, 'warn');
      }
      return;
    }
    this.applyRunwayConfig(rc.to.arrival, rc.to.departure);
    rc.state = 'done';
    rc.since = this.t;
    this.wx.atisIndex++;
    this.sys(`Runway change complete: landing ${this.arrEnd.name}, departing ${this.depEnd.name}. Information ${this.wx.atisWord} is current.`, 'good');
  }

  /**
   * When the change is announced, crews taxiing for (or waiting at) the old departure runway say what they
   * want: keep it if the tailwind is within their limits and the performance works, else the new runway
   * (7110.65 3-5-1: "If a pilot prefers to use a runway different from that specified, the pilot is expected
   * to advise ATC"). Nothing moves until the controller re-taxis them.
   */
  private askCrewsAboutTailwind(): void {
    const rc = this.runwayChange!;
    for (const ac of this.aircraft) {
      if (!this.onOldRunway(ac) || ac.takeoffCleared || !(ac.phase === 'taxi' || (ac.phase === 'holding' && ac.waitReason === 'holdingPoint'))) continue;
      const tw = Math.round(this.tailwindNow(ac.runway));
      if (this.acceptsTailwind(ac)) {
        ac.requestRunway = ac.runway.name;
        this.call(ac, `${ac.spoken}, copy the runway change. We can accept the ${tw} knot tailwind, request departure runway ${ac.runway.name}.`);
      } else {
        ac.requestRunway = rc.to.departure;
        this.call(ac, `${ac.spoken}, copy the runway change. Unable the tailwind on ${ac.runway.name}, request runway ${rc.to.departure}.`);
      }
    }
  }

  /** A departure still assigned the old departure runway while a runway change is planned. */
  private onOldRunway(ac: Aircraft): boolean {
    const rc = this.runwayChange;
    return !!rc && rc.state === 'planned' && ac.kind === 'departure' && ac.runway === this.depEnd && ac.runway.name === rc.from.departure && rc.to.departure !== rc.from.departure;
  }

  /**
   * Whether the crew will take off with the tailwind on `end` (default: its runway). Above TAILWIND_LIMIT
   * nobody does; within it, each crew decides once (KEEP_RUNWAY_CHANCE).
   */
  acceptsTailwind(ac: Aircraft, end: RunwayEnd = ac.runway): boolean {
    const tw = this.tailwindNow(end);
    if (tw <= 0) return true;
    if (tw > TAILWIND_LIMIT) return false;
    if (!ac.flags.has('tailwindOk') && !ac.flags.has('tailwindNo')) ac.flags.add(this.tailwindRng.chance(KEEP_RUNWAY_CHANCE) ? 'tailwindOk' : 'tailwindNo');
    return ac.flags.has('tailwindOk');
  }

  /** ", requests 09" / ", asks to keep 27" on a departure's strip after a runway change. */
  private runwayRequestText(ac: Aircraft): string {
    if (ac.kind !== 'departure' || !ac.requestRunway || !this.runwayChange || this.runwayChange.state !== 'planned') return '';
    return ac.requestRunway === ac.runway.name ? `, asks to keep ${ac.runway.name}` : `, requests ${ac.requestRunway}`;
  }

  /**
   * Departure runways a departure may be given now: during a planned runway change, the old one (still in use
   * until its traffic has gone) and the new one. Empty otherwise, or once it is on the runway or cleared for
   * takeoff.
   */
  departureRunwayOptions(ac: Aircraft): string[] {
    const rc = this.runwayChange;
    if (rc?.state !== 'planned' || ac.kind !== 'departure' || ac.takeoffCleared) return [];
    // At the stand a departure was already given the new runway when the change was planned.
    if (!(ac.phase === 'taxi' || (ac.phase === 'holding' && ac.waitReason === 'holdingPoint'))) return [];
    if (ac.crossCleared.size || this.airport.runways.some((r) => inRunwayStrip(r, ac.pos))) return [];
    const names = [...new Set([rc.from.departure, rc.to.departure])];
    return names.length > 1 && names.includes(ac.runway.name) ? names : [];
  }

  /** A departure that can be sent to the other departure runway now (see departureRunwayOptions). */
  canReTaxi(ac: Aircraft): boolean {
    return this.departureRunwayOptions(ac).length > 1;
  }

  /**
   * A new taxi clearance to the other departure runway during a runway change (FAA 7110.65 3-7-2: a taxi
   * clearance names the runway and route; ICAO Doc 4444 12.3.4.7). At the holding point the aircraft turns
   * around (run-up / holding bay); a taxiing aircraft takes the route from the next turn it can make, or,
   * when stopped, turns around. Sending a crew to the old runway needs them to accept its tailwind.
   */
  private reTaxi(ac: Aircraft, cmd: Command): CommandResult {
    const name = cmd.runway!.toUpperCase();
    const rc = this.runwayChange!;
    const phrase = this.icao ? `${ac.spoken}, taxi to holding point runway ${name}.` : `${ac.spoken}, runway ${name}, taxi.`;
    if (!this.departureRunwayOptions(ac).includes(name)) {
      this.atc(ac, phrase);
      this.pilot(ac, `${ac.spoken}, say again the runway? Is runway ${name} in use?`, 'warn');
      return { ok: false, message: `Runway ${name} is not a departure runway now: use ${this.departureRunwayOptions(ac).join(' or ')}.` };
    }
    const target = findRunwayEnd(this.airport, name);
    if (name === rc.from.departure && !this.acceptsTailwind(ac, target.end)) {
      this.atc(ac, phrase);
      this.pilot(ac, `Unable, ${ac.spoken}, the tailwind on ${name} is beyond our limits. Request runway ${rc.to.departure}.`, 'warn');
      ac.requestRunway = rc.to.departure;
      return { ok: false, message: `${ac.callsign} can't accept the ${Math.round(this.tailwindNow(target.end))} kt tailwind on ${name}.` };
    }
    const saved = { runway: ac.runway, runwayId: ac.runwayId, entry: ac.entry };
    ac.runway = target.end;
    ac.runwayId = target.runway.id;
    ac.entry = null;
    this.twoWayTaxi = true;
    let p: { phrase: string } | { error: string };
    try {
      p = ac.phase === 'taxi' ? this.amendTaxi(ac, cmd, true) : this.commandTaxi(ac, cmd);
    } finally {
      this.twoWayTaxi = false;
    }
    if ('error' in p) {
      ac.runway = saved.runway;
      ac.runwayId = saved.runwayId;
      ac.entry = saved.entry;
      return { ok: false, message: p.error };
    }
    ac.lineUpBehind = null;
    ac.requestRunway = null;
    return { ok: true, message: p.phrase };
  }

  /** Traffic still using the old configuration: arrivals on final or landing, departures not yet airborne. */
  private oldRunwayTraffic(): Aircraft | undefined {
    return this.aircraft.find(
      (o) =>
        (o.runway === this.arrEnd && (o.phase === 'final' || o.phase === 'landing')) ||
        (o.kind === 'departure' && o.runway === this.depEnd && o.phase !== 'climb' && !(o.phase === 'holding' && o.waitReason === 'stand')),
    );
  }

  /** During a planned change, a departure for the new runway may not use it yet (opposite-direction traffic). */
  private runwayNotYetInUse(ac: Aircraft): boolean {
    const rc = this.runwayChange;
    return !!rc && rc.state === 'planned' && ac.kind === 'departure' && ac.runway.name === rc.to.departure && ac.runway !== this.depEnd;
  }

  /** Departure and missed-approach headings for the runway configuration in use. */
  private headings(): { departure?: number; missed?: number } {
    const plan = this.level.runwayChange;
    if (plan && this.runwayChange?.state === 'done') return { departure: plan.departureHeading, missed: plan.missedHeading };
    return { departure: this.level.departureHeading, missed: this.level.missedHeading };
  }

  private applyRunwayConfig(arrival: string, departure: string): void {
    const a = findRunwayEnd(this.airport, arrival);
    const d = findRunwayEnd(this.airport, departure);
    this.arrEnd = a.end;
    this.arrRunway = a.runway;
    this.depEnd = d.end;
    this.depRunway = d.runway;
    this.activeName.set(d.runway.id, d.end.name);
    this.activeName.set(a.runway.id, a.end.name);
  }

  // -------------------------------------------------------------------------
  // Disruptions: bird strikes and debris close a runway for an inspection
  // -------------------------------------------------------------------------

  private updateDisruptions(dt: number): void {
    // After an engine failure on the runway: once the aircraft is clear, Ops inspect for debris.
    const disabled = this.aircraft.find((a) => a.flags.has('inspectAfter') && a.phase !== 'stopped' && !inRunwayStrip(runwayById(this.airport, a.runwayId), a.pos));
    if (disabled && !this.inspection) {
      disabled.flags.delete('inspectAfter');
      this.startInspection(disabled.runwayId, 'fod', disabled.inspectWhy ?? `the engine failure of ${disabled.callsign} (possible debris)`, disabled.inspectSpan);
    }
    while (this.pendingDisruptions.length && this.pendingDisruptions[0].at <= this.t) {
      this.armedDisruption = this.pendingDisruptions.shift()!.kind;
    }
    if (this.armedDisruption && !this.inspection) {
      if (this.armedDisruption === 'birdStrike') {
        const ac = this.aircraft.find((a) => a.kind === 'departure' && a.phase === 'climb' && a.alt > 60 && a.alt < 400 && !a.emergency);
        if (ac) {
          this.pilot(ac, `${ac.spoken}, we hit a flock of birds on the climb out, engines look normal, continuing.`, 'warn');
          this.startInspection(ac.runwayId, 'birdStrike', undefined, this.spanFor(runwayById(this.airport, ac.runwayId), 'liftoff', ac));
        }
      } else {
        const ac = this.aircraft.find(
          (a) => a.flags.has('fodWitness') && !this.isAirborne(a) && a.phase !== 'landing' && !inRunwayStrip(runwayById(this.airport, a.runwayId), a.pos),
        );
        if (ac) {
          ac.flags.delete('fodWitness');
          this.pilot(ac, `Tower, ${ac.spoken}, be advised, there's debris on runway ${ac.runway.name}, looks like a piece of metal around midfield.`, 'warn');
          this.startInspection(ac.runwayId, 'fod', undefined, this.spanFor(runwayById(this.airport, ac.runwayId), 'midfield'));
        }
      }
    }
    const insp = this.inspection;
    if (!insp) return;
    const r = runwayById(this.airport, insp.runwayId);
    const name = this.activeName.get(r.id);
    if (insp.state === 'request' || insp.state === 'held') {
      if (this.runwayFreeForInspection(insp.runwayId)) insp.freeFor += dt;
      if (!insp.delayed && (insp.freeFor > INSPECTION_IDLE || this.t - insp.since > INSPECTION_GRACE)) {
        insp.delayed = true;
        this.penalize(
          null,
          'inspectionDelayed',
          insp.freeFor > INSPECTION_IDLE ? `Runway ${name} inspection delayed: Ops 1 was kept waiting with the runway free` : `Runway ${name} inspection delayed: the runway was kept in use for over 3 minutes`,
        );
      }
      if (this.t - insp.calledAt > (insp.state === 'held' ? OPS_REMIND_HELD : OPS_REMIND)) {
        insp.state = 'request';
        insp.calledAt = this.t;
        this.opsSay(`Tower, ${OPS_SPOKEN}, still holding short of runway ${name}, ${this.opsRequestWords(name, insp)} for the inspection.`, 'warn');
      }
      return;
    }
    if (insp.state === 'vacating') {
      const d = sub(insp.holdPos, insp.pos);
      const len = Math.hypot(d.x, d.y);
      const step = OPS_VACATE_SPEED * dt;
      if (len <= step) {
        insp.pos = { ...insp.holdPos };
        insp.state = 'held';
        insp.calledAt = this.t;
        this.opsSay(
          this.icao
            ? `${OPS_SPOKEN}, runway ${name} vacated, inspection not complete, holding short.`
            : `Tower, ${OPS_SPOKEN} is clear of runway ${name}, inspection not complete, holding short.`,
        );
        this.sys(`Ops 1 is off runway ${name} but has not finished. Let it back on (X) when the runway is free.`, 'warn');
      } else insp.pos = { x: insp.pos.x + (d.x / len) * step, y: insp.pos.y + (d.y / len) * step };
      return;
    }
    insp.progress = Math.min(insp.to - insp.from, insp.progress + INSPECTION_SPEED * dt);
    insp.pos = this.runwayPoint(r, insp.from + insp.progress);
    if (insp.progress >= insp.to - insp.from) {
      this.inspection = null;
      // Debris is not always found (a reported "piece of metal" may have blown off); bird remains usually are.
      const found = insp.reason === 'birdStrike' ? 'bird remains removed' : Math.floor(this.t) % 3 === 0 ? 'nothing found' : 'debris found and removed';
      const sect = this.inspectionSection(insp);
      this.opsSay(
        this.icao
          ? `${OPS_SPOKEN}, runway ${name} vacated, inspection ${sect ? `${sect} ` : ''}complete, ${found}, runway is available.`
          : `Tower, ${OPS_SPOKEN} is clear of runway ${name}, inspection ${sect ? `${sect} ` : ''}complete, ${found}, runway is open.`,
        'good',
      );
      this.sys(`Inspection complete. Runway ${name} is open again.`, 'good');
    }
  }

  /** How the vehicle asks for the runway: ICAO "request enter runway", FAA "request to proceed on runway". */
  private opsRequestWords(name: string | undefined, insp: Inspection): string {
    const sect = this.inspectionSection(insp);
    return `${this.icao ? `request enter runway ${name}` : `request to proceed on runway ${name}`}${sect ? ` ${sect}` : ''}`;
  }

  /** "from B2 to B4", or '' for the full length. */
  inspectionSection(insp: Inspection): string {
    const r = runwayById(this.airport, insp.runwayId);
    if (insp.from <= 1 && insp.to >= r.length - 1) return '';
    return `from ${insp.fromName} to ${insp.toName}`;
  }

  /** The point on the centreline `s` metres from the ends[0] threshold. */
  private runwayPoint(r: Runway, s: number): Vec {
    const [a, b] = r.ends;
    const f = Math.max(0, Math.min(1, s / r.length));
    return { x: a.threshold.x + (b.threshold.x - a.threshold.x) * f, y: a.threshold.y + (b.threshold.y - a.threshold.y) * f };
  }

  /** Metres from the ends[0] threshold along the centreline. */
  private runwayAlong(r: Runway, p: Vec): number {
    return this.alongFrom(r.ends[0], p);
  }

  private accessCache = new Map<string, { s: number; name: string; side: Vec }[]>();

  /** Where taxiways join the runway, in metres from the ends[0] threshold, with the taxiway's name. */
  runwayAccess(r: Runway): { s: number; name: string; side: Vec }[] {
    const hit = this.accessCache.get(r.id);
    if (hit) return hit;
    const onRunway = new Set(r.nodes);
    const out: { s: number; name: string; side: Vec }[] = [];
    for (const id of r.nodes) {
      const e = this.airport.edges.find((x) => (x.from === id || x.to === id) && !x.runway && !x.name.startsWith('_') && !onRunway.has(x.from === id ? x.to : x.from));
      const n = this.airport.nodes.get(id);
      const other = e && this.airport.nodes.get(e.from === id ? e.to : e.from);
      if (!e || !n || !other) continue;
      const s = this.runwayAlong(r, n.pos);
      if (s > 30 && s < r.length - 30) out.push({ s, name: e.name, side: other.pos });
    }
    out.sort((p, q) => p.s - q.s);
    this.accessCache.set(r.id, out);
    return out;
  }

  /**
   * The section operations will check, from a rough span of where the debris or birds may be (metres from
   * the ends[0] threshold): widened to the taxiway joining the runway on either side, or to the threshold.
   */
  private inspectionSpan(r: Runway, span?: [number, number]): Pick<Inspection, 'from' | 'to' | 'fromName' | 'toName'> {
    const full = { from: 0, to: r.length, fromName: `the ${r.ends[0].name} threshold`, toName: `the ${r.ends[1].name} threshold` };
    if (!span) return full;
    const lo = Math.max(0, Math.min(span[0], span[1]));
    const hi = Math.min(r.length, Math.max(span[0], span[1]));
    const acc = this.runwayAccess(r);
    const before = [...acc].reverse().find((x) => x.s <= lo);
    const after = acc.find((x) => x.s >= hi);
    const res = {
      from: before ? before.s : 0,
      fromName: before ? before.name : full.fromName,
      to: after ? after.s : r.length,
      toName: after ? after.name : full.toName,
    };
    // Too short to be worth naming (or nothing between): check the whole runway.
    return res.to - res.from < 200 ? full : res;
  }

  /**
   * Where to look, from what happened (a game simplification of a targeted check: the area the report points
   * to, not always the whole runway). A strike on the climb-out leaves remains around rotation and lift-off.
   */
  private spanFor(r: Runway, kind: 'liftoff' | 'midfield' | 'stop', ac?: Aircraft): [number, number] {
    // Direction of travel: +1 along ends[0] -> ends[1].
    const dir = ac && ac.runway === r.ends[1] ? -1 : 1;
    const L = r.length;
    const fromStart = (a: number, b: number): [number, number] => (dir > 0 ? [a, b] : [L - b, L - a]);
    if (kind === 'liftoff') return fromStart(0.4 * L, L);
    if (kind === 'midfield') return [0.3 * L, 0.7 * L];
    const s = ac ? this.runwayAlong(r, ac.pos) : L / 2;
    // A stop: debris (tyre, engine parts) lies along the deceleration, up to where it stopped.
    return dir > 0 ? [s - 1100, s + 100] : [s - 100, s + 1100];
  }

  /** A transmission from the inspection vehicle. */
  private opsSay(text: string, tone: RadioMsg['tone'] = 'normal'): void {
    this.log.push({ t: this.t, who: 'pilot', callsign: OPS_CALLSIGN, text, tone });
  }

  /** A controller transmission to the inspection vehicle. */
  private opsAtc(text: string): void {
    this.log.push({ t: this.t, who: 'atc', callsign: OPS_CALLSIGN, text, ...(this.issuer ? { by: this.issuer } : {}) });
  }

  /** The inspection vehicle is physically on the runway (driving it, or still leaving it). */
  vehicleOnRunway(): boolean {
    const insp = this.inspection;
    if (!insp) return false;
    if (insp.state === 'active') return true;
    return insp.state === 'vacating' && inRunwayStrip(runwayById(this.airport, insp.runwayId), insp.pos);
  }

  /**
   * Whether the inspection closes this runway: the inspected runway itself, or a runway crossing it inside
   * the inspected section (the vehicle will drive through that intersection). A crossing runway whose
   * intersection lies outside the section stays usable: the vehicle never reaches it.
   */
  inspectionAffects(runwayId: string): boolean {
    const insp = this.inspection;
    if (!insp) return false;
    if (runwayId === insp.runwayId) return true;
    if (!this.runwaysConflict(runwayId, insp.runwayId)) return false;
    const r = runwayById(this.airport, insp.runwayId);
    const x = runwayById(this.airport, runwayId);
    const node = r.nodes.find((n) => x.nodes.includes(n));
    const p = node ? this.airport.nodes.get(node)?.pos : undefined;
    if (!p) return true;
    const s = this.runwayAlong(r, p);
    const margin = x.width / 2 + INTERSECTION_MARGIN;
    return s >= insp.from - margin && s <= insp.to + margin;
  }

  /**
   * The vehicle is on this runway now: driving the inspected runway, or at the intersection of a crossing
   * one (in its strip). FAA 7110.65 3-1-5 a: the runway must be free of vehicles before a departure starts
   * its takeoff or an arrival crosses the threshold.
   */
  vehicleBlocks(runwayId: string): boolean {
    const insp = this.inspection;
    if (!insp || !this.vehicleOnRunway()) return false;
    return runwayId === insp.runwayId || inRunwayStrip(runwayById(this.airport, runwayId), insp.pos);
  }

  /** Instructions the inspection vehicle can be given now (keys X, H, R). */
  opsAvailable(): CommandKind[] {
    switch (this.inspection?.state) {
      case 'request':
        return ['opsEnter', 'opsHold'];
      case 'held':
        return ['opsEnter'];
      case 'active':
        return ['opsVacate'];
      default:
        return [];
    }
  }

  /** The vehicle's strip status line. */
  opsStatus(): string {
    const insp = this.inspection;
    if (!insp) return '';
    const name = this.activeName.get(insp.runwayId);
    switch (insp.state) {
      case 'request':
        return `Requesting runway ${name} for an inspection ${this.inspectionSection(insp) || 'full length'}`;
      case 'held':
        return `Holding short of runway ${name}`;
      case 'active':
        return `Inspecting runway ${name}${this.inspectionSection(insp) ? ` ${this.inspectionSection(insp)}` : ''} (${Math.round((100 * insp.progress) / Math.max(1, insp.to - insp.from))}%)`;
      case 'vacating':
        return `Vacating runway ${name}`;
    }
  }

  /** True when the inspection vehicle could go onto its runway now without conflicting with traffic. */
  inspectionRunwayFree(): boolean {
    return !!this.inspection && this.runwayFreeForInspection(this.inspection.runwayId);
  }

  /** What is in the way on (or about to use) the runway, for the penalty message. */
  private inspectionBlocker(runwayId: string): string {
    const r = runwayById(this.airport, runwayId);
    for (const o of this.aircraft) {
      if (o.phase === 'parked' || !this.inspectionAffects(o.runwayId)) continue;
      if (o.phase === 'final' && o.landingCleared) return `${o.callsign} cleared to land`;
      if (o.phase === 'takeoff') return `${o.callsign} taking off`;
      if (o.phase === 'landing') return `${o.callsign} landing`;
      if (o.kind === 'departure' && o.takeoffCleared && !this.isAirborne(o)) return `${o.callsign} cleared for takeoff`;
      if (o.phase === 'lineup' || o.phase === 'lined') return `${o.callsign} lined up`;
      if (this.lowDeparture(o)) return `${o.callsign} still low over it after takeoff`;
    }
    const on = this.aircraft.find((o) => o.phase !== 'parked' && !this.isAirborne(o) && inRunwayStrip(r, o.pos));
    if (on) return `${on.callsign} on it`;
    const x = this.aircraft.find((o) => o.phase === 'taxi' && o.crossCleared.has(runwayId) && this.nextCrossing(o) === runwayId);
    return x ? `${x.callsign} cleared to cross` : 'traffic on it';
  }

  /** An instruction to the inspection vehicle (callsign OPS1). */
  private issueOps(cmd: Command): CommandResult {
    const insp = this.inspection;
    if (!insp) return { ok: false, message: `${OPS_SPOKEN} is not on frequency: no runway inspection is under way.` };
    const r = runwayById(this.airport, insp.runwayId);
    const name = this.activeName.get(r.id) ?? r.ends[0].name;
    const names = r.ends.map((e) => e.name);
    if (cmd.runway && !names.includes(cmd.runway.toUpperCase())) {
      this.opsSay(`Say again the runway for ${OPS_SPOKEN}? We are inspecting runway ${name}.`, 'warn');
      return { ok: false, message: `Wrong runway: Ops 1 is inspecting runway ${name}.` };
    }
    if (!this.opsAvailable().includes(cmd.kind)) {
      const why =
        insp.state === 'active'
          ? `Ops 1 is already on runway ${name}. To get it off, tell it to vacate (R).`
          : insp.state === 'vacating'
            ? `Ops 1 is already vacating runway ${name}.`
            : cmd.kind === 'opsVacate'
              ? `Ops 1 is not on the runway: it is holding short of ${name}.`
              : cmd.kind === 'opsHold'
                ? `Ops 1 is already holding short of runway ${name}.`
                : `That is not an instruction for Ops 1. Try "enter runway ${name}", "hold short" or "vacate runway".`;
      return { ok: false, message: why };
    }
    const cs = OPS_SPOKEN;
    switch (cmd.kind) {
      case 'opsEnter': {
        const free = this.runwayFreeForInspection(insp.runwayId);
        const blocker = free ? '' : this.inspectionBlocker(insp.runwayId);
        // FAA 7110.65 3-7-1 b 2: "PROCEED ON RUNWAY (number)"; ICAO: "ENTER RUNWAY (number), REPORT VACATED".
        // Where it goes on: the taxiway at the start of its section (first time only; after vacating it resumes where it left).
        const at = insp.progress === 0 && insp.from > 1 ? ` at ${insp.fromName}` : '';
        const phrase = this.icao ? `${cs}, enter runway ${name}${at}, report vacated.` : `${cs}, proceed on runway ${name}${at}, report clear of the runway.`;
        this.opsAtc(phrase);
        this.opsSay(this.icao ? `Entering runway ${name}${at}, report vacated, ${cs}.` : `Proceeding on runway ${name}${at}, ${cs}.`);
        if (!free) this.penalize(null, 'vehicleIncursion', `Let Ops 1 onto runway ${name} with ${blocker}`);
        insp.state = 'active';
        insp.pos = this.runwayPoint(r, insp.from + insp.progress);
        insp.hdg = headingOf(sub(r.ends[1].threshold, r.ends[0].threshold));
        this.sys(`Ops 1 is on runway ${name}. Runway ${name} is closed until it reports vacated.`, 'warn');
        return { ok: true, message: phrase };
      }
      case 'opsHold': {
        const phrase = `${cs}, hold short of runway ${name}.`;
        this.opsAtc(phrase);
        this.opsSay(`Holding short of runway ${name}, ${cs}.`);
        insp.state = 'held';
        insp.calledAt = this.t;
        this.sys(`Runway ${name} stays closed while Ops 1 holds short: only traffic already landing or rolling may finish. Then let Ops 1 on (X).`, 'warn');
        return { ok: true, message: phrase };
      }
      default: {
        // FAA 7110.65 3-7-2 ¶10: "EXIT (runway) ... WITHOUT DELAY"; ICAO "VACATE RUNWAY, REPORT VACATED".
        const phrase = this.icao ? `${cs}, vacate runway ${name} immediately, report vacated.` : `${cs}, exit runway ${name} without delay, report clear of the runway.`;
        this.opsAtc(phrase);
        this.opsSay(this.icao ? `Vacating runway ${name}, ${cs}.` : `Exiting runway ${name}, ${cs}.`);
        insp.state = 'vacating';
        const here = insp.from + insp.progress;
        const near = [...this.runwayAccess(r)].sort((p, q) => Math.abs(p.s - here) - Math.abs(q.s - here))[0];
        insp.holdPos = this.opsSidePoint(r, insp.pos, near?.side);
        return { ok: true, message: phrase };
      }
    }
  }

  /** A point beside the runway, off the strip, level with `p`. */
  private opsSidePoint(r: Runway, p: Vec, toward?: Vec): Vec {
    const [a, b] = r.ends;
    const d = sub(b.threshold, a.threshold);
    const len = Math.hypot(d.x, d.y) || 1;
    const n = { x: -d.y / len, y: d.x / len };
    // The side the taxiway is on, when there is one.
    const sign = toward && (toward.x - p.x) * n.x + (toward.y - p.y) * n.y < 0 ? -1 : 1;
    const off = (r.width / 2 + OPS_STANDOFF) * sign;
    return { x: p.x + n.x * off, y: p.y + n.y * off };
  }

  private startInspection(runwayId: string, reason: DisruptionKind, cause?: string, span?: [number, number]): void {
    if (this.inspection) return;
    this.armedDisruption = null;
    const r = runwayById(this.airport, runwayId);
    const d = sub(r.ends[1].threshold, r.ends[0].threshold);
    const sect = this.inspectionSpan(r, span);
    const entry = this.runwayAccess(r).find((x) => x.s === sect.from);
    const holdPos = this.opsSidePoint(r, this.runwayPoint(r, Math.max(sect.from, 60)), entry?.side);
    this.inspection = { runwayId, reason, state: 'request', since: this.t, calledAt: this.t, freeFor: 0, holdPos, progress: 0, ...sect, pos: { ...holdPos }, hdg: headingOf(d), delayed: false, exempt: [] };
    this.inspection.exempt = this.aircraft.filter((o) => (o.phase === 'lineup' || o.phase === 'lined') && this.inspectionAffects(o.runwayId)).map((o) => o.callsign);
    const name = this.activeName.get(runwayId);
    const why = cause ?? (reason === 'birdStrike' ? 'a reported bird strike' : 'reported debris');
    this.opsSay(`Tower, ${OPS_SPOKEN}, holding short of runway ${name}, ${this.opsRequestWords(name, this.inspection)} for a runway inspection after ${why}.`, 'warn');
    this.sys(
      `Runway ${name} is closed: airport operations need it inspected. Do not clear anything onto it until Ops 1 reports vacated. Select OPS 1 (top of the strips): X lets it on once the runway is free, H holds it short. Approach is holding new arrivals.`,
      'warn',
    );
  }

  /** Nothing on, cleared onto, or about to use the runway (or one that intersects it). */
  private runwayFreeForInspection(runwayId: string): boolean {
    const r = runwayById(this.airport, runwayId);
    const insp = this.inspection?.runwayId === runwayId ? this.inspection : null;
    for (const o of this.aircraft) {
      if (o.phase === 'parked') continue;
      // A departure already past the vehicle's entry point and going away: the vehicle may go on behind it,
      // as an aircraft may line up behind departing traffic (Doc 4444 7.6.3.1.3.2; FAA 7110.65 3-1-5 a is
      // about vehicles ahead of a takeoff, not behind it).
      if (insp && this.departedPast(o, insp.holdPos)) continue;
      if (!this.isAirborne(o) && inRunwayStrip(r, o.pos)) return false;
      if (!(this.inspection?.runwayId === runwayId ? this.inspectionAffects(o.runwayId) : this.runwaysConflict(o.runwayId, runwayId))) continue;
      if (o.phase === 'final' && o.landingCleared) return false;
      if (o.phase === 'lineup' || o.phase === 'lined' || o.phase === 'takeoff' || o.phase === 'landing' || o.phase === 'stopped') return false;
      if (o.kind === 'departure' && o.takeoffCleared && !this.isAirborne(o)) return false;
      // Just airborne and still low over the runway, short of the vehicle's entry point: it would pass over
      // the vehicle (a vehicleCloseCall). Found by the bot (src/bot).
      if (this.lowDeparture(o)) return false;
    }
    // Cleared to cross but not across yet.
    return !this.aircraft.some((o) => o.phase === 'taxi' && o.crossCleared.has(runwayId) && this.nextCrossing(o) === runwayId);
  }

  /** A departure climbing out below VEHICLE_LOW_ALT (the close-call height) and not yet past the vehicle's entry point. */
  private lowDeparture(o: Aircraft): boolean {
    const insp = this.inspection;
    return !!insp && o.kind === 'departure' && o.phase === 'climb' && o.alt < VEHICLE_LOW_ALT && this.inspectionAffects(o.runwayId) && !this.departedPast(o, insp.holdPos);
  }

  /**
   * A departure on its take-off roll or climb out that is well beyond point `p` on its runway (by
   * DEPARTED_PAST_M along the take-off direction) and still accelerating away: nothing behind it is in its way.
   */
  departedPast(o: Aircraft, p: Vec): boolean {
    if (o.kind !== 'departure' || !o.takeoffCleared || o.rto) return false;
    if (o.phase !== 'takeoff' && !this.isAirborne(o)) return false;
    return this.alongFrom(o.runway, o.pos) - this.alongFrom(o.runway, p) > DEPARTED_PAST_M;
  }

  /** Clearances onto a runway closed for inspection are a serious error. */
  private checkClosedRunway(ac: Aircraft, kind: CommandKind): void {
    const insp = this.inspection;
    if (!insp) return;
    if (kind === 'clearTakeoff' && !this.vehicleOnRunway() && insp.exempt.includes(ac.callsign)) return;
    const onto =
      kind === 'clearLand' || kind === 'clearTakeoff' || kind === 'lineUp' || kind === 'lineUpBehind'
        ? this.inspectionAffects(ac.runwayId)
        : kind === 'cross' && this.nextCrossing(ac) === insp.runwayId;
    if (onto) this.penalize(ac, 'clearedClosed', `Cleared ${ac.callsign} onto runway ${this.activeName.get(insp.runwayId)} while it was closed for inspection`);
  }

  /**
   * An aircraft stuck on (or across) this runway for a while: fire services after a rejected takeoff or an
   * engine failure, or waiting for a tug. Approach holds new arrivals for it, as for an inspection.
   */
  disabledOn(runwayId: string): Aircraft | null {
    return (
      this.aircraft.find(
        (a) => a.phase === 'stopped' && this.runwaysConflict(a.runwayId, runwayId) && (a.rto?.highEnergy || a.rto?.fire || a.flags.has('towAfter') || a.stoppedUntil - this.t > 60),
      ) ?? null
    );
  }

  /** True while a runway is closed or waiting to close for an inspection (for the UI and bots). */
  runwayClosed(runwayId: string, ac?: Aircraft): boolean {
    const insp = this.inspection;
    if (!insp || !this.inspectionAffects(runwayId)) return false;
    return !(ac && !this.vehicleOnRunway() && insp.exempt.includes(ac.callsign));
  }

  // -------------------------------------------------------------------------
  // Per-aircraft update
  // -------------------------------------------------------------------------

  private updateAircraft(ac: Aircraft, dt: number): void {
    this.checkReadbackDeadline(ac);
    const groundWait =
      ((ac.phase === 'holding' && this.push.waitingForAtc(ac)) || ac.phase === 'lined' || (ac.phase === 'taxi' && ac.speed < 0.5)) && ac.phase !== ('parked' as Phase);
    if (groundWait) {
      ac.waitTime += dt;
      ac.totalWait += dt;
    }
    if (ac.emergency === 'medical' && groundWait && ac.waitTime > 20) {
      this.score += PENALTY.emergencyDelayPerSec * dt;
      ac.medicalPenalty = (ac.medicalPenalty ?? 0) + PENALTY.emergencyDelayPerSec * dt;
      if (ac.medicalPenalty <= -25) {
        this.scoreEvents.push({ t: this.t, points: Math.round(ac.medicalPenalty), reason: 'Medical emergency kept waiting', rule: 'emergencyDelayPerSec', callsign: ac.callsign, pos: { ...ac.pos } });
        ac.medicalPenalty = 0;
      }
    }
    if (ac.fuelLeft !== Infinity && ac.alt > 0) {
      ac.fuelLeft -= dt;
      if (ac.fuelLeft <= 0) {
        this.gameOver('Fuel exhaustion', `${ac.callsign} ran out of fuel and crashed short of the airport. Low-fuel emergencies must land on their first approach.`, [ac], ac.pos);
        return;
      }
    }
    switch (ac.phase) {
      case 'final':
        return this.updateFinal(ac, dt);
      case 'goaround':
        return this.updateGoAround(ac, dt);
      case 'climb':
        return this.updateClimb(ac, dt);
      case 'landing':
        return this.updateLanding(ac, dt);
      case 'taxi':
        return this.updateTaxi(ac, dt);
      case 'lineup':
        return this.updateLineup(ac, dt);
      case 'takeoff':
        return this.updateTakeoff(ac, dt);
      case 'stopped':
        return this.updateStopped(ac, dt);
      case 'holding':
      case 'lined':
        if (ac.push && ac.phase === 'holding' && ac.waitReason === 'stand') this.push.update(ac, dt);
        if (ac.lineUpBehind) this.updateConditional(ac);
        this.checkLuaw(ac);
        this.maybeRemind(ac);
        return;
      case 'parked':
        return;
    }
  }

  private maybeRemind(ac: Aircraft): void {
    if (this.t - ac.lastCall > 75) {
      if (ac.phase === 'lined') this.pilot(ac, `${ac.spoken}, still lined up runway ${ac.runway.name}, waiting for takeoff clearance.`, 'warn');
      else if (ac.waitReason === 'holdingPoint') this.pilot(ac, `${ac.spoken}, still holding short runway ${ac.runway.name}, ready.`, 'warn');
      else if (ac.waitReason === 'vacated') this.pilot(ac, `${ac.spoken}, clear of the runway, still waiting for taxi.`, 'warn');
      else if (ac.waitReason === 'stand' && ac.push) {
        const r = this.push.reminder(ac);
        if (r) this.pilot(ac, r, 'warn');
        else ac.lastCall = this.t;
      } else if (ac.waitReason === 'stand') this.pilot(ac, `${ac.spoken}, still waiting for taxi clearance.`, 'warn');
      else if (ac.waitReason === 'runway') this.pilot(ac, `${ac.spoken}, still on the runway, request taxi.`, 'warn');

    }
  }

  // -------------------------------------------------------------------------
  // Emergencies: any suitable runway (14 CFR 91.3, 7110.65 10-1-2 / 10-1-3, Doc 4444 15.1; emergency-runway.ts)
  // -------------------------------------------------------------------------

  /** Every runway end this arrival could land on now, and why not where it cannot. */
  landingRunwayOptions(ac: Aircraft): { name: string; runwayId: string; length: number; head: number; ok: boolean; why?: string }[] {
    const need = TOUCHDOWN + (ac.type.vApp * ac.type.vApp - EXIT_SPEED * EXIT_SPEED) / (2 * this.decelFor(ac));
    const res: { name: string; runwayId: string; length: number; head: number; ok: boolean; why?: string }[] = [];
    for (const r of this.airport.runways) {
      for (const end of r.ends) {
        const c = this.wx.components(end.heading, this.wx.reported);
        const tail = -Math.min(c.head, c.gustHead);
        let why: string | undefined;
        if (this.runwayClosed(r.id)) why = 'it is closed for an inspection';
        else if (r.length < need) why = 'the runway is too short';
        else if (tail > MAX_LANDING_TAILWIND) why = `${Math.round(tail)} knots of tailwind`;
        else if (Math.max(Math.abs(c.cross), Math.abs(c.gustCross)) > MAX_LANDING_CROSSWIND) why = `${Math.round(Math.max(Math.abs(c.cross), Math.abs(c.gustCross)))} knots of crosswind`;
        res.push({ name: end.name, runwayId: r.id, length: r.length, head: c.head, ok: !why, why });
      }
    }
    return res;
  }

  /** True when the arrival could land on this runway end now. */
  runwayUsable(ac: Aircraft, name: string): boolean {
    return !!this.landingRunwayOptions(ac).find((o) => o.name === name)?.ok;
  }

  /** The runway an emergency could still be switched to: on final and far enough out to turn onto another final. */
  canSwitchRunway(ac: Aircraft): boolean {
    return !!ac.emergency && ac.kind === 'arrival' && ac.phase === 'final' && ac.finalDist >= SWITCH_MIN;
  }

  /** The longest usable runway (most headwind first), when it is clearly longer (10 %) than the assigned one. */
  private preferredRunway(ac: Aircraft): string | null {
    const cur = runwayById(this.airport, ac.runwayId);
    const best = this.landingRunwayOptions(ac)
      .filter((o) => o.ok && o.runwayId !== ac.runwayId)
      .sort((a, b) => b.length - a.length || b.head - a.head)[0];
    return best && best.length > cur.length * 1.1 ? best.name : null;
  }

  /** An emergency on final for the opposite end of this runway (JO 7210.3 2-1-30), if any. */
  oppositeEmergency(runwayId: string, end: RunwayEnd): Aircraft | null {
    return this.aircraft.find((o) => o.kind === 'arrival' && !!o.emergency && (o.phase === 'final' || o.phase === 'landing') && o.runwayId === runwayId && o.runway !== end) ?? null;
  }

  /** Give an emergency on final another runway. Returns the refusal, or null once it is turning onto the new final. */
  private switchRunway(ac: Aircraft, cmd: Command): CommandResult | null {
    const name = cmd.runway!.toUpperCase();
    const opt = this.landingRunwayOptions(ac).find((o) => o.name === name);
    if (!opt) return { ok: false, message: `There is no runway ${name} at ${this.airport.name}.` };
    const said =
      cmd.kind === 'clearLand'
        ? `${ac.spoken}, runway ${name}, cleared to land.`
        : `${ac.spoken}, runway ${name} approved, ${this.icao ? 'continue approach' : 'continue'}.`;
    const refuse = (pilot: string, message: string): CommandResult => {
      this.atc(ac, said);
      this.pilot(ac, pilot, 'warn');
      return { ok: false, message };
    };
    if (ac.finalDist < SWITCH_MIN) {
      return refuse(
        `Unable, ${ac.spoken}, too close in to change runways.`,
        `${ac.callsign} is too close in (inside about 2 NM) to turn onto another runway: land it on ${ac.runway.name} or send it around.`,
      );
    }
    if (!opt.ok) return refuse(`Unable runway ${name}, ${ac.spoken}, ${opt.why}.`, `${ac.callsign} can't land on runway ${name}: ${opt.why}.`);
    const { runway, end } = findRunwayEnd(this.airport, name);
    const join = makeJoin(ac.pos, ac.hdg, end, JOIN_FINAL, ac.alt, REVERSE_OFFSET);
    const total = JOIN_FINAL + join.len;
    if (ac.emergency === 'fuel' && total / ac.speed > ac.fuelLeft - 20) {
      return refuse(
        `Unable, ${ac.spoken}, we don't have the fuel for the extra miles. We need to land straight in on ${ac.runway.name}.`,
        `${ac.callsign} has fuel for this approach only: the turn onto runway ${name} adds ${((total - ac.finalDist) / 1852).toFixed(1)} NM.`,
      );
    }
    const reverse = isReversal(ac.hdg, end);
    ac.join = join;
    ac.finalDist = total;
    ac.runway = end;
    ac.runwayId = runway.id;
    ac.assignedExit = null;
    ac.landingCleared = false;
    ac.continuing = false;
    const inUse = runway.id === this.arrRunway.id || runway.id === this.depRunway.id;
    const active = this.activeName.get(runway.id);
    if (inUse && active !== name) {
      this.sys(
        `${ac.callsign} lands runway ${name}, opposite direction to traffic on ${active}. Approach is holding ${active} arrivals. Stop departures on ${active} and keep it clear until ${ac.callsign} has landed (JO 7210.3 2-1-30).`,
        'warn',
      );
    } else if (reverse) {
      this.sys(`${ac.callsign} turns onto a left-hand downwind to reverse onto runway ${name}.`);
    }
    return null;
  }

  finalPos(end: RunwayEnd, d: number): Vec {
    return sub(end.threshold, scale(dirFromHeading(end.heading), d));
  }

  private updateFinal(ac: Aircraft, dt: number): void {
    const before = ac.finalDist;
    ac.finalDist -= ac.speed * dt;
    const d = ac.finalDist;
    if (ac.join) {
      // Turning onto another runway's final (emergency-runway.ts): fly the join, descending to the glide path.
      const j = ac.join;
      if (d > j.endDist) {
        const s = j.len - (d - j.endDist);
        const p = joinPoint(j, s);
        ac.pos = p.pos;
        ac.hdg = p.hdg;
        ac.alt = j.alt0 + (j.endDist * GLIDE + 15 - j.alt0) * Math.min(1, Math.max(0, s / j.len));
        return;
      }
      ac.join = null;
      if (!ac.landingCleared && !ac.continuing) this.pilot(ac, `${ac.spoken}, established final runway ${ac.runway.name}, request landing clearance.`);
    }
    ac.pos = this.finalPos(ac.runway, d);
    ac.hdg = ac.runway.heading;
    ac.alt = d > 0 ? d * GLIDE + 15 : Math.max(0, 15 * (1 + d / TOUCHDOWN));
    // Remind controller of missing landing clearance at 2.5 NM.
    if (!ac.landingCleared && !ac.continuing && before > 4600 && d <= 4600) this.pilot(ac, `${ac.spoken}, 2 and a half mile final runway ${ac.runway.name}, request landing clearance.`, 'warn');
    const limit = this.icao ? CLEARANCE_LIMIT_ICAO : CLEARANCE_LIMIT_FAA;
    if (!ac.landingCleared && before > limit && d <= limit) {
      this.pilot(ac, `${ac.spoken}, no landing clearance, going around.`, 'bad');
      this.penalize(ac, 'noClearance', 'No landing clearance: pilot went around');
      this.startGoAround(ac, 'noclearance');
      return;
    }
    if (ac.landingCleared && before > RUNWAY_CHECK && d <= RUNWAY_CHECK) {
      const blocker = this.runwayBlocker(ac.runwayId, ac);
      if (blocker && !this.faaLandedAhead(ac, blocker) && !this.pilotCanSee(ac, blocker)) {
        // Low visibility: the crew cannot see traffic further down the runway and land. Only the
        // controller's go-around (ICAO 7.10.1, FAA 3-10-3 / 3-10-5) would have saved it.
        ac.flags.add('blindLanding');
      } else if (blocker && !this.faaLandedAhead(ac, blocker)) {
        this.pilot(ac, `${ac.spoken}, going around, traffic on the runway!`, 'bad');
        this.penalize(ac, 'occupiedGoAround', `Runway not clear at the threshold (${blocker.callsign})`);
        this.startGoAround(ac, 'occupied');
        return;
      }
    }
    // The inspection vehicle on this runway (or crossing it at an intersection) at the threshold check: a crew
    // that can see it goes around, as for traffic on the runway; in poor visibility nobody sees it in time.
    const veh = this.inspection;
    if (ac.landingCleared && before > RUNWAY_CHECK && d <= RUNWAY_CHECK && veh && this.vehicleBlocks(ac.runwayId) && dist(ac.pos, veh.pos) <= this.wx.state.visibilityM) {
      this.pilot(ac, `${ac.spoken}, going around, vehicle on the runway!`, 'bad');
      this.penalize(ac, 'occupiedGoAround', `Runway not clear at the threshold (Ops 1 on runway ${this.activeName.get(veh.runwayId)})`);
      this.startGoAround(ac, 'occupied');
      return;
    }
    if (!ac.emergency && !ac.flags.has('wxChecked') && before > 6000 && d <= 6000) {
      ac.flags.add('wxChecked');
      const cell = this.weatherOnFinal(ac);
      if (cell) {
        this.pilot(ac, `${ac.spoken}, heavy weather on final, we're going around, request vectors around the cell.`, 'warn');
        this.sys(`${ac.callsign} went around for a storm cell on final (not your fault).`);
        this.startGoAround(ac, 'weather');
        return;
      }
    }
    // A random, unpenalised windshear go-around never decides the shift: a low-fuel emergency (which
    // must land on its first approach) is spared it.
    if (ac.landingCleared && before > 300 && d <= 300 && this.rng.chance(this.windshearChance()) && ac.emergency !== 'fuel') {
      this.pilot(ac, `${ac.spoken}, windshear, going around.`, 'warn');
      this.sys(`${ac.callsign} went around for windshear (not your fault).`);
      this.startGoAround(ac, 'windshear');
      return;
    }
    if (before > 0 && d <= 0) this.checkIntersecting(ac, 'threshold');
    if (d <= -TOUCHDOWN) this.touchdown(ac);
  }

  private touchdown(ac: Aircraft): void {
    ac.phase = 'landing';
    ac.alt = 0;
    const r = runwayById(this.airport, ac.runwayId);
    const fromEnd0 = r.ends[0] === ac.runway;
    const order = fromEnd0 ? [...r.nodes] : [...r.nodes].reverse();
    const decel = this.decelFor(ac);
    const stopDist = (ac.speed * ac.speed - EXIT_SPEED * EXIT_SPEED) / (2 * decel);
    const exits = this.validExits.get(`${r.id}|${ac.runway.name}`) ?? [];
    const along = (id: string) => {
      const c = runwayCoords(r, this.airport.nodes.get(id)!.pos).along;
      return fromEnd0 ? c : r.length - c;
    };
    if (!exits.length) {
      // An emergency on a runway with no taxi route to the gates (a departure-only runway, one-way
      // taxiways): it stops on the runway and a tug tows it clear.
      ac.route = order;
      ac.seg = 0;
      while (ac.seg < order.length - 2 && along(order[ac.seg + 1]) < TOUCHDOWN) ac.seg++;
      ac.pos = add(ac.runway.threshold, scale(dirFromHeading(ac.runway.heading), TOUCHDOWN));
      ac.flags.add('disabledStop');
      ac.flags.add('towAfter');
      return;
    }
    const free = (e: { hold: string }) =>
      !this.aircraft.some((o) => o !== ac && !this.isAirborne(o) && dist(o.pos, this.airport.nodes.get(e.hold)!.pos) < 60);
    let exit = exits.find((e) => along(e.runwayNode) >= TOUCHDOWN + stopDist && free(e));
    // An exit the controller assigned wins (checked as reachable when it was given).
    const assigned = ac.assignedExit ? exits.find((e) => this.edgeName(e.runwayNode, e.hold) === ac.assignedExit) : undefined;
    if (assigned) exit = assigned;
    if (!exit) exit = exits[exits.length - 1];
    const exitIdx = order.indexOf(exit.runwayNode);
    ac.route = [...order.slice(0, exitIdx + 1), exit.hold];
    // Find the segment we're on.
    ac.seg = 0;
    while (ac.seg < exitIdx && along(order[ac.seg + 1]) < TOUCHDOWN) ac.seg++;
    ac.pos = add(ac.runway.threshold, scale(dirFromHeading(ac.runway.heading), TOUCHDOWN));
    if (ac.emergency === 'engine') ac.flags.add('disabledStop');
    if (this.armedDisruption === 'fod') ac.flags.add('fodWitness');
  }

  /**
   * The nearest aircraft on the ground ahead on this arrival's exit (its leg off the runway, or at the
   * hold node it ends at), with the distance to it along the remaining route.
   */
  private exitBlocker(ac: Aircraft, remain: number): { o: Aircraft; at: number } | null {
    const n = ac.route.length;
    const R = this.airport.nodes.get(ac.route[n - 2])!.pos;
    const H = this.airport.nodes.get(ac.route[n - 1])!.pos;
    const leg = dist(R, H);
    const dir = scale(sub(H, R), 1 / Math.max(1, leg));
    let best: { o: Aircraft; at: number } | null = null;
    for (const o of this.aircraft) {
      if (o === ac || o.phase === 'parked' || this.isAirborne(o)) continue;
      const rel = sub(o.pos, R);
      const t = rel.x * dir.x + rel.y * dir.y;
      const lateral = Math.abs(rel.x * dir.y - rel.y * dir.x);
      const onLeg = t > 0 && t < leg + 40 && lateral < 30;
      if (!onLeg && dist(o.pos, H) > 45) continue;
      const at = remain - (leg - Math.min(t, leg));
      if (at > 0 && (!best || at < best.at)) best = { o, at };
    }
    return best;
  }

  /** The assigned (or planned) exit is blocked: take the next free one the crew can still slow down for. */
  private swapBlockedExit(ac: Aircraft, traffic: Aircraft): boolean {
    const r = runwayById(this.airport, ac.runwayId);
    const n = ac.route.length;
    const old = this.edgeName(ac.route[n - 2], ac.route[n - 1]);
    const exits = this.validExits.get(`${r.id}|${ac.runway.name}`) ?? [];
    for (const o of this.exitOptions(ac)) {
      if (!o.valid || !o.reachable || o.name === old) continue;
      const e = exits.find((x) => this.edgeName(x.runwayNode, x.hold) === o.name);
      const hold = e && this.airport.nodes.get(e.hold)!.pos;
      if (!hold || this.aircraft.some((x) => x !== ac && !this.isAirborne(x) && x.phase !== 'parked' && dist(x.pos, hold) < 60)) continue;
      const before = ac.route;
      this.rerouteToExit(ac, o.name);
      if (ac.route === before) continue;
      if (ac.assignedExit) ac.assignedExit = o.name;
      this.pilot(ac, `${ac.spoken}, traffic ${traffic.callsign} on ${old}, we'll vacate at ${o.name}.`, 'warn');
      return true;
    }
    return false;
  }

  private decelFor(ac: Aircraft): number {
    return ac.type.decel * (this.wx.state.wet ? 0.8 : 1);
  }

  private updateLanding(ac: Aircraft, dt: number): void {
    const decel = this.decelFor(ac);
    const remain = this.routeRemaining(ac);
    // Disabled aircraft stop straight ahead on the runway.
    if (ac.flags.has('disabledStop')) {
      ac.speed = Math.max(0, ac.speed - decel * 1.2 * dt);
      this.moveAlongRoute(ac, ac.speed * dt);
      if (ac.speed <= 0) {
        ac.flags.delete('disabledStop');
        ac.phase = 'stopped';
        if (ac.flags.has('towAfter') && ac.emergency !== 'engine') {
          ac.stoppedUntil = this.t + TOW_SECONDS;
          this.pilot(ac, `${ac.spoken}, stopped on the runway, no taxi route to the gates from here, we need a tow.`, 'emergency');
          return;
        }
        // Fire services check the aircraft where it stopped before it may taxi (a few minutes in reality).
        ac.stoppedUntil = this.t + ENGINE_STOP_SECONDS;
        ac.flags.add('inspectAfter');
        ac.inspectSpan = this.spanFor(runwayById(this.airport, ac.runwayId), 'stop', ac);
        this.pilot(ac, `${ac.spoken}, stopped on the runway, fire services inspecting.`, 'emergency');
      }
      return;
    }
    const onExitLeg = ac.seg >= ac.route.length - 2;
    // Expedite vacating: a faster turn-off and a brisk taxi clear of the hold line.
    const quick = ac.expediteVacate ? 1.3 : 1;
    const target = (onExitLeg ? TAXI_SPEED : EXIT_SPEED) * quick;
    // Traffic on the exit (an earlier arrival still waiting at its end): the crew takes the next free exit if
    // they can still make it, otherwise they stop short of the traffic on the runway and say so. Pilots
    // never taxi into an aircraft they can see.
    let blocked = this.exitBlocker(ac, remain);
    if (blocked && !onExitLeg && this.swapBlockedExit(ac, blocked.o)) blocked = this.exitBlocker(ac, this.routeRemaining(ac));
    const room = blocked ? Math.max(0, blocked.at - EXIT_STOP_GAP) : remain;
    if (blocked && ac.speed < 0.5 && !ac.flags.has('exitBlocked')) {
      ac.flags.add('exitBlocked');
      const name = this.edgeName(ac.route[ac.route.length - 2], ac.route[ac.route.length - 1]);
      this.pilot(ac, `${ac.spoken}, unable to vacate, traffic on ${name}, holding on the runway.`, 'warn');
    }
    if (!blocked && ac.flags.has('exitBlocked')) {
      // The way is clear again: roll on and vacate.
      ac.flags.delete('exitBlocked');
    }
    const stopLimit = Math.sqrt(2 * 2.0 * room);
    let brake = decel;
    if (!onExitLeg && ac.assignedExit) {
      // An early assigned exit needs firmer braking (up to MAX_EXIT_BRAKE x normal) to make the turn.
      const n = ac.route.length;
      const leg = dist(this.airport.nodes.get(ac.route[n - 2])!.pos, this.airport.nodes.get(ac.route[n - 1])!.pos);
      const toTurn = Math.max(1, remain - leg);
      brake = Math.min(decel * MAX_EXIT_BRAKE, Math.max(decel, (ac.speed * ac.speed - target * target) / (2 * toTurn)));
    }
    // Never faster than now, except picking up taxi speed again after stopping for traffic.
    const cap = ac.speed < target ? ac.speed + 1.5 * dt : ac.speed;
    ac.speed = Math.min(Math.max(target, ac.speed - brake * dt), stopLimit, cap);
    const arrived = this.moveAlongRoute(ac, ac.speed * dt);
    if (arrived) {
      ac.speed = 0;
      ac.phase = 'holding';
      ac.waitReason = 'vacated';
      ac.waitTime = 0;
      this.call(ac, `${ac.spoken}, clear of runway ${ac.runway.name} at ${this.edgeName(ac.route[ac.route.length - 2], ac.route[ac.route.length - 1])}, request taxi to the gate.`);
    }
  }

  private updateStopped(ac: Aircraft, dt: number): void {
    this.updateRto(ac);
    if (ac.speed > 0) {
      // Maximum braking on a high-energy reject (about 0.4 g).
      ac.speed = Math.max(0, ac.speed - (ac.rto?.highEnergy ? 4 : 3) * dt);
      this.moveAlongRoute(ac, ac.speed * dt);
      return;
    }
    if (this.t >= ac.stoppedUntil && ac.flags.has('towAfter')) {
      this.sys(`A tug has towed ${ac.callsign} clear of runway ${ac.runway.name} to the ${ac.kind === 'departure' ? 'stand' : 'gate'}.`, 'good');
      this.completeFlight(ac);
      this.aircraft = this.aircraft.filter((a) => a !== ac);
      if (ac.flags.has('inspectAfter') && !this.inspection) this.startInspection(ac.runwayId, 'fod', ac.inspectWhy ?? `the engine failure of ${ac.callsign} (possible debris)`, ac.inspectSpan);
      return;
    }
    if (this.t >= ac.stoppedUntil) {
      ac.phase = 'holding';
      ac.waitReason = 'runway';
      ac.waitTime = 0;
      if (ac.kind === 'arrival') this.call(ac, `${ac.spoken}, fire services complete, we can taxi clear of the runway under our own power, request taxi to the gate.`, 'emergency');
      else this.call(ac, `${ac.spoken}, stopped on the runway after the rejected takeoff, request taxi back to the holding point.`, 'warn');
    }
  }

  private updateGoAround(ac: Aircraft, dt: number): void {
    this.flyFree(ac, dt, 2.5);
    const r = ac.runway;
    const past = runwayCoords(runwayById(this.airport, ac.runwayId), ac.pos);
    const alongFromThr = r === runwayById(this.airport, ac.runwayId).ends[0] ? past.along : runwayById(this.airport, ac.runwayId).length - past.along;
    if (alongFromThr > runwayById(this.airport, ac.runwayId).length + 1500) ac.targetHdg = this.headings().missed ?? r.heading;
    if (dist(ac.pos, this.airport.view.center) > HANDOFF_DIST) {
      // Back to approach control for another try.
      this.aircraft = this.aircraft.filter((a) => a !== ac);
      this.inbound.unshift({ at: this.t + (ac.emergency ? 20 : 70), priority: !!ac.emergency, ac, emergency: ac.emergency });
      this.atc(ac, `${ac.spoken}, contact approach, good day.`);
    }
  }

  private updateClimb(ac: Aircraft, dt: number): void {
    this.flyFree(ac, dt, 3);
    if (ac.alt > 180) ac.targetHdg = this.headings().departure ?? ac.runway.heading;
    if (ac.engineFailAt !== null && ac.alt >= ac.engineFailAt) {
      ac.engineFailAt = null;
      this.declareAfterTakeoff(ac, 'engine');
    }
    if (ac.birdStrikeAt != null && ac.alt >= ac.birdStrikeAt) {
      ac.birdStrikeAt = null;
      if (ac.birdReturn) this.declareAfterTakeoff(ac, 'bird');
      else {
        this.pilot(ac, `${ac.spoken}, we hit some birds on the climb out, engines look normal, continuing.`, 'warn');
        this.startInspection(ac.runwayId, 'birdStrike', undefined, this.spanFor(runwayById(this.airport, ac.runwayId), 'liftoff', ac));
      }
    }
    if (ac.flags.has('returning')) {
      // Straight ahead to a safe altitude on the departure route, then approach vectors it back.
      ac.targetAlt = Math.min(ac.targetAlt, 900);
      if (dist(ac.pos, this.airport.view.center) > HANDOFF_DIST) this.handReturnToApproach(ac);
      return;
    }
    if (!ac.flags.has('handedOff') && ac.engineFailAt === null && this.pastRunwayEnd(ac) > DEPARTURE_HANDOFF) {
      ac.flags.add('handedOff');
      this.atc(ac, `${ac.spoken}, contact departure, good day.`);
      this.pilot(ac, `Contact departure, ${ac.spoken}, good day.`);
    }
    if (dist(ac.pos, this.airport.view.center) > HANDOFF_DIST) {
      if (!ac.flags.has('handedOff')) this.atc(ac, `${ac.spoken}, contact departure, good day.`);
      this.completeFlight(ac);
      this.aircraft = this.aircraft.filter((a) => a !== ac);
    }
  }

  /** Metres flown beyond the departure end of the aircraft's runway (negative before it). */
  private pastRunwayEnd(ac: Aircraft): number {
    const r = runwayById(this.airport, ac.runwayId);
    const along = runwayCoords(r, ac.pos).along;
    return r.ends[0] === ac.runway ? along - r.length : -along;
  }

  private flyFree(ac: Aircraft, dt: number, turnRate: number): void {
    const dh = hdgDiff(ac.hdg, ac.targetHdg);
    ac.hdg = normHdg(ac.hdg + Math.max(-turnRate * dt, Math.min(turnRate * dt, dh)));
    if (ac.speed < ac.targetSpeed) ac.speed = Math.min(ac.targetSpeed, ac.speed + 2 * dt);
    if (ac.alt < ac.targetAlt) ac.alt = Math.min(ac.targetAlt, ac.alt + ac.type.climb * dt);
    ac.pos = add(ac.pos, scale(dirFromHeading(ac.hdg), ac.speed * dt));
  }

  private startGoAround(ac: Aircraft, _why: string | null): void {
    ac.phase = 'goaround';
    ac.join = null;
    ac.landingCleared = false;
    ac.continuing = false;
    ac.assignedExit = null;
    ac.goArounds++;
    this.stats.goArounds++;
    ac.targetHdg = ac.runway.heading;
    ac.targetAlt = 600;
    ac.targetSpeed = ac.type.vApp + 15;
    ac.alt = Math.max(ac.alt, 10);
  }

  private goAroundJustified(ac: Aircraft): boolean {
    if (this.runwayBlocker(ac.runwayId, ac)) return true;
    if (this.inspection && this.inspectionAffects(ac.runwayId)) return true;
    // Traffic about to use the runway or an intersecting runway.
    for (const o of this.aircraft) {
      if (o === ac) continue;
      if ((o.phase === 'lineup' || o.phase === 'lined' || o.phase === 'takeoff') && this.runwaysConflict(o.runwayId, ac.runwayId)) return true;
      if (o.crossCleared.size && [...o.crossCleared].some((r) => r === ac.runwayId)) return true;
      if (o.phase === 'final' && o.runway === ac.runway && o.finalDist < ac.finalDist && ac.finalDist - o.finalDist < 2500) return true;
    }
    return false;
  }

  /** The node where two different runways cross, or null if they do not. */
  private intersectionNode(a: string, b: string): string | null {
    if (a === b) return null;
    const rb = runwayById(this.airport, b);
    return runwayById(this.airport, a).nodes.find((n) => rb.nodes.includes(n)) ?? null;
  }

  /**
   * The aircraft on a crossing runway that keeps `ac` from rolling or crossing its threshold
   * (FAA 7110.65 3-9-8 ¶2, 3-10-4 ¶1), or null when every preceding aircraft meets a condition.
   */
  intersectingConflict(ac: Aircraft): Aircraft | null {
    if (this.icao) return null;
    for (const o of this.aircraft) {
      if (o === ac) continue;
      const node = this.intersectionNode(ac.runwayId, o.runwayId);
      if (!node) continue;
      const x = this.airport.nodes.get(node)!.pos;
      const passed = this.alongFrom(o.runway, o.pos) > this.alongFrom(o.runway, x) + 30;
      if (o.kind === 'departure' && (o.phase === 'takeoff' || o.phase === 'climb')) {
        // "Has departed and passed the intersection or is turning to avert any conflict."
        const turning = o.phase === 'climb' && Math.abs(hdgDiff(o.hdg, o.runway.heading)) > 15;
        if (!passed && !turning) return o;
      } else if (o.kind === 'arrival' && (this.isLanding(o) || o.phase === 'stopped')) {
        // Clear of the runway (taxi/holding is not checked), passed the intersection, or landing
        // roll completed with its exit before the intersection.
        const exitsBefore = !o.route.slice(o.seg + 1).includes(node);
        const rollDone = o.phase === 'landing' && o.speed <= EXIT_SPEED + 0.5;
        if (!passed && !(rollDone && exitsBefore)) return o;
      }
    }
    return null;
  }

  private checkIntersecting(ac: Aircraft, moment: 'roll' | 'threshold'): void {
    const o = this.intersectingConflict(ac);
    if (!o) return;
    const rule = moment === 'roll' ? '3-9-8' : '3-10-4';
    const what = moment === 'roll' ? 'started its takeoff roll' : 'crossed the landing threshold';
    this.penalize(
      ac,
      'intersectingRunway',
      `${ac.callsign} ${what} while ${o.callsign} on the crossing runway ${this.activeName.get(o.runwayId)} had not passed the intersection (7110.65 ${rule})`,
    );
  }

  /** Parallel runways less than 2,500 ft (762 m) apart (FAA 3-9-6, 3-10-3 ¶2 wake rules). */
  closeParallel(a: string, b: string): boolean {
    if (a === b) return false;
    const ra = runwayById(this.airport, a);
    const rb = runwayById(this.airport, b);
    if (Math.abs(hdgDiff(ra.ends[0].heading, rb.ends[0].heading)) > 5 && Math.abs(hdgDiff(ra.ends[0].heading, rb.ends[1].heading)) > 5) return false;
    // Lateral distance from rb's first threshold to ra's centreline.
    const d = dirFromHeading(ra.ends[0].heading);
    const v = sub(rb.ends[0].threshold, ra.ends[0].threshold);
    return Math.abs(v.x * d.y - v.y * d.x) < 762;
  }

  /**
   * FAA 3-10-3 ¶2 / 3-9-4 ¶4 traffic wording added to a landing or line-up clearance:
   * "caution wake turbulence, heavy Boeing 777 departing runway 25R" for a heavy or super departing a
   * close parallel; the closest arrival within 6 miles for line up and wait.
   */
  private clearanceAdvisory(ac: Aircraft, kind: CommandKind): string {
    if (this.icao) return '';
    if (kind === 'clearLand') {
      const dep = this.aircraft.find(
        (o) => o.kind === 'departure' && o.type.wake !== 'M' && this.closeParallel(o.runwayId, ac.runwayId) && (o.phase === 'lined' || o.phase === 'takeoff' || this.departureStillOverRunway(o)),
      );
      return dep ? `, caution wake turbulence, ${dep.type.wake === 'J' ? 'super' : 'heavy'} ${this.describeTraffic(dep)} departing runway ${dep.runway.name}` : '';
    }
    if (kind === 'lineUp') {
      const arr = this.aircraft
        .filter((o) => o.phase === 'final' && o.runwayId === ac.runwayId && o.finalDist < 6 * 1852)
        .sort((a, b) => a.finalDist - b.finalDist)[0];
      return arr ? `, traffic ${this.describeTraffic(arr)}, ${Math.max(1, Math.round(arr.finalDist / 1852))} mile final` : '';
    }
    return '';
  }

  private runwaysConflict(a: string, b: string): boolean {
    if (a === b) return true;
    const ra = runwayById(this.airport, a);
    const rb = runwayById(this.airport, b);
    return ra.nodes.some((n) => rb.nodes.includes(n));
  }

  /** Ground aircraft (other than `self`) inside the runway strip. */
  private readbackErrorChance(): number {
    const L = this.level;
    if (L.readbackErrorChance !== undefined) return L.readbackErrorChance;
    if (L.tutorial) return 0;
    return { Tutorial: 0, Easy: 0.03, Medium: 0.05, Hard: 0.07, Expert: 0.08 }[L.difficulty];
  }

  private maybeReadbackError(ac: Aircraft): boolean {
    // Own random stream: whether a pilot mishears never changes the traffic that follows.
    return !ac.emergency && !ac.readbackError && this.rareRng.chance(this.readbackErrorChance());
  }

  /** A plausible wrong runway: the parallel / other runway in use, or the opposite end. */
  private otherRunwayName(name: string): string | null {
    const candidates = [this.arrEnd.name, this.depEnd.name].filter((n) => n !== name);
    if (candidates.length) return candidates[0];
    const r = this.airport.runways.find((x) => x.ends.some((e) => e.name === name));
    const opp = r?.ends.find((e) => e.name !== name);
    return opp?.name ?? null;
  }

  /** The similar-callsign aircraft that grabs this instruction, at most once per shift. */
  private confusedTwin(ac: Aircraft): Aircraft | null {
    const pair = this.similarPair;
    if (!pair || this.similarConfused || !pair.includes(ac.callsign)) return null;
    const twin = this.byCallsign(pair[0] === ac.callsign ? pair[1] : pair[0]);
    if (!twin || twin.emergency || twin.readbackError || twin.phase === 'parked') return null;
    if (!this.rareRng.chance(0.4)) return null;
    this.similarConfused = true;
    return twin;
  }

  /** What a pilot would read back of an instruction. */
  private readbackSummary(ac: Aircraft, kind: CommandKind): string {
    const rw = ac.runway.name;
    switch (kind) {
      case 'clearLand':
        return `Cleared to land runway ${rw}`;
      case 'clearTakeoff':
        return `Cleared for ${this.icao ? 'take-off' : 'takeoff'} runway ${rw}`;
      case 'lineUp':
        return `Line up and wait runway ${rw}`;
      case 'lineUpBehind':
        return 'Lining up behind';
      case 'taxi':
        return `Taxi to runway ${rw}`;
      case 'cross':
        return `Cross runway ${this.activeName.get(this.nextCrossing(ac) ?? '') ?? rw}`;
      case 'holdPosition':
        return 'Holding position';
      default:
        return 'Continuing';
    }
  }

  /** A pilot readback; opens the window in which the controller can say "negative". */
  private readback(ac: Aircraft, text: string): void {
    this.pilot(ac, text);
    ac.readbackAt = this.t;
  }

  private correctReadback(ac: Aircraft): void {
    const err = ac.readbackError;
    if (!err) {
      this.pilot(ac, `${ac.spoken}, that's what we have, ${this.statusText(ac).toLowerCase()}.`);
      return;
    }
    ac.readbackError = null;
    ac.readbackAt = undefined;
    if (err.kind === 'wrongAircraft') {
      const other = this.byCallsign(err.correct);
      this.pilot(ac, `Sorry, ${ac.spoken}, disregarding.`);
      if (other) this.pilot(other, `${other.spoken}, was that for us?`);
      this.reward(ac, REWARD.hearback, `Good hearback: ${ac.callsign} took a call meant for ${err.correct}`);
      return;
    }
    if (err.kind === 'condition') {
      const o = this.byCallsign(err.correct);
      this.pilot(ac, o ? conditionalReadback(ac, o).replace(/\.$/, ', correction.') : `Holding short, ${ac.spoken}.`);
      this.reward(ac, REWARD.hearback, 'Good hearback: the dropped condition was caught');
      return;
    }
    if (err.kind === 'holdShort') this.pilot(ac, `Hold short of runway ${err.correct}, ${ac.spoken}, sorry about that.`);
    else this.pilot(ac, `Runway ${err.correct}, cleared to land, ${ac.spoken}, correction.`);
    this.reward(ac, REWARD.hearback, 'Good hearback: wrong readback corrected');
  }

  /** A wrong landing-runway readback that is still uncorrected when the window closes costs points. */
  private checkReadbackDeadline(ac: Aircraft): void {
    const err = ac.readbackError;
    if (err?.kind === 'wrongAircraft' && this.t - err.at >= READBACK_WINDOW) {
      ac.readbackError = null;
      const other = this.byCallsign(err.correct);
      if (other) this.pilot(other, `${other.spoken}, was that last call for us? We heard ${ac.callsign.replace(/\d+$/, '')} answer it.`, 'warn');
      this.penalize(ac, 'missedReadback', `${ac.callsign} answered a call meant for ${err.correct} (similar callsigns) and it was not caught`);
      return;
    }
    if (err?.kind !== 'runway' || this.t - err.at < READBACK_WINDOW) return;
    ac.readbackError = null;
    this.pilot(ac, `${ac.spoken}, confirm we're cleared to land runway ${err.correct}? We have the wrong runway set up.`, 'warn');
    this.penalize(ac, 'missedReadback', `${ac.callsign} read back the wrong runway and it was not corrected`);
  }

  /** Procedural checks on a landing clearance that was just issued. */
  private checkLandingClearance(ac: Aircraft): void {
    // ICAO Doc 4444 7.10.2: a landing clearance may anticipate the runway being clear, but not
    // before a preceding landing aircraft has crossed the threshold.
    if (this.icao) {
      const ahead = this.aircraft.find((o) => o !== ac && o.phase === 'final' && o.runwayId === ac.runwayId && o.finalDist > 0 && o.finalDist < ac.finalDist);
      if (ahead) this.penalize(ac, 'clearedOccupied', `Cleared ${ac.callsign} to land before ${ahead.callsign} ahead had crossed the threshold (Doc 4444 7.10.2)`);
    }
    // FAA 3-9-4 ¶3.a.1 / 3-10-6 ¶2: no landing clearance while a departure is holding in position or
    // taxiing to line up and wait on the same runway (anticipated separation not allowed with LUAW).
    if (this.icao) return;
    const luaw = this.aircraft.find(
      (o) => o !== ac && o.runwayId === ac.runwayId && (o.phase === 'lined' || (o.phase === 'lineup' && !o.takeoffCleared)),
    );
    if (luaw) this.penalize(ac, 'clearedWithLuaw', `Cleared to land with ${luaw.callsign} in line up and wait (FAA: no anticipated separation with LUAW)`);
  }

  /** A departure left in line up and wait too long while an arrival closes in (the LAX 1991 scenario). */
  private checkLuaw(ac: Aircraft): void {
    if (ac.phase !== 'lined' || ac.flags.has('luawWarned')) return;
    if (this.t - (ac.linedAt ?? this.t) < LUAW_LIMIT) return;
    const arrival = this.aircraft.find((o) => o.phase === 'final' && o.runwayId === ac.runwayId && o.finalDist < 3 * 1852);
    if (!arrival) return;
    ac.flags.add('luawWarned');
    this.pilot(ac, `${ac.spoken}, we've been in position for a while, traffic on final, confirm we are still number one?`, 'warn');
    this.penalize(ac, 'luawTooLong', `${ac.callsign} left in line up and wait over 90 s with ${arrival.callsign} on final`);
  }

  /**
   * FAA 3-10-3 ¶1.a: between sunrise and sunset an arrival may cross the threshold behind a
   * preceding arrival that has landed and is 6,000 ft (Category III) down the runway.
   */
  private faaLandedAhead(ac: Aircraft, o: Aircraft): boolean {
    if (this.icao || !this.daylight || o.kind !== 'arrival' || this.isAirborne(o) || o.runwayId !== ac.runwayId) return false;
    return this.alongFrom(ac.runway, o.pos) >= FAA_CAT3_DIST;
  }

  /** Distance of `p` past `end`'s threshold, measured in that end's landing / takeoff direction. */
  alongFrom(end: RunwayEnd, p: Vec): number {
    const d = dirFromHeading(end.heading);
    return (p.x - end.threshold.x) * d.x + (p.y - end.threshold.y) * d.y;
  }

  /** Between sunrise and sunset by the shift's clock (FAA 3-10-3 / 3-9-6 distance alternatives). */
  get daylight(): boolean {
    const [rise, set] = this.level.sun ?? [6.5, 19.5];
    const h = (this.clock / 3600) % 24;
    return h >= rise && h < set;
  }

  /** On the runway in the landing phase: crossed the threshold, not yet slowed to taxi speed and off. */
  private isLanding(o: Aircraft): boolean {
    return (o.phase === 'final' && o.finalDist <= 0) || o.phase === 'landing';
  }

  /**
   * Landing aircraft on `dep`'s runway that have not yet passed the point where `dep` lines up
   * (ICAO Doc 4444 7.6.3.1.3.2), or, FAA, any aircraft holding a landing clearance for it (3-9-4 ¶3.a.2).
   */
  lineUpConflict(dep: Aircraft): Aircraft | null {
    const point = this.airport.nodes.get(this.lineUpNode(dep))!.pos;
    for (const o of this.aircraft) {
      if (o === dep || o.runwayId !== dep.runwayId) continue;
      if (!this.icao && o.phase === 'final' && o.landingCleared) return o;
      if (this.isLanding(o) && this.alongFrom(o.runway, o.pos) < this.alongFrom(o.runway, point) + 60) return o;
    }
    return null;
  }

  /**
   * Same-runway departure separation at the start of the roll for a preceding departure.
   * ICAO 7.9.2: it must have crossed the end of the runway (or turned). FAA 3-9-6 ¶1: crossed the
   * runway end, or (distances judged by landmarks) airborne and 6,000 ft ahead for Category III.
   */
  private departureAheadTooClose(ac: Aircraft): Aircraft | null {
    for (const o of this.aircraft) {
      if (o === ac || o.kind !== 'departure' || o.runwayId !== ac.runwayId) continue;
      if (o.phase !== 'climb') continue; // still on the ground: the incursion check covers it
      if (this.pastRunwayEnd(o) > 0) continue;
      if (!this.icao && this.alongFrom(ac.runway, o.pos) - this.alongFrom(ac.runway, ac.pos) >= FAA_CAT3_DIST) continue;
      return o;
    }
    return null;
  }

  /**
   * A departure that has lifted off but not yet crossed the runway end or turned away. An arrival may
   * not cross the threshold behind it (ICAO Doc 4444 7.10.1: "crossed the end of the runway-in-use or
   * has started a turn"; FAA 7110.65 3-10-3 ¶1.b "departed and crossed the runway end", or in daylight
   * airborne and 6,000 ft ahead for Category III). A crossing must also wait for it (FAA 3-7-2 ¶7.a).
   */
  departureStillOverRunway(o: Aircraft, from?: Aircraft): boolean {
    if (o.phase !== 'climb' || o.kind !== 'departure') return false;
    if (this.pastRunwayEnd(o) > 0) return false;
    if (Math.abs(hdgDiff(o.hdg, o.runway.heading)) > 15) return false;
    if (!this.icao && this.daylight && from && from.runwayId === o.runwayId && from.kind === 'arrival') {
      const ahead = this.alongFrom(from.runway, o.pos) - Math.max(0, this.alongFrom(from.runway, from.pos));
      if (ahead >= FAA_CAT3_DIST) return false;
    }
    return true;
  }

  /**
   * FAA 7110.65 3-7-2 ¶7, checked as a crossing aircraft enters the runway: no departure still to pass
   * the crossing point (unless turned away, ¶7.a) and no landing aircraft still rolling towards it
   * (¶7.b: it must have finished its roll and be exiting before that point). The incursion check in
   * checkSafety still ends the shift if they actually meet.
   */
  private checkCrossEntry(ac: Aircraft): void {
    if (this.icao) return;
    for (const rid of ac.crossCleared) {
      const key = `crossIn:${rid}`;
      const r = runwayById(this.airport, rid);
      if (ac.flags.has(key) || !inRunwayStrip(r, ac.pos)) continue;
      ac.flags.add(key);
      for (const o of this.aircraft) {
        if (o === ac || o.runwayId !== rid) continue;
        const ahead = (end: RunwayEnd) => this.alongFrom(end, ac.pos) - this.alongFrom(end, o.pos);
        // "Passed" means the whole aircraft is past the crossing point: allow for its length.
        if ((o.phase === 'takeoff' || this.departureStillOverRunway(o)) && ahead(o.runway) > -60) {
          this.penalize(ac, 'crossAhead', `${ac.callsign} crossed runway ${this.activeName.get(rid)} ahead of departing ${o.callsign} (7110.65 3-7-2 ¶7.a)`);
          return;
        }
        if (o.phase === 'landing' && ahead(o.runway) > -60) {
          const exitNode = this.airport.nodes.get(o.route[o.route.length - 2]);
          const exitBefore = exitNode && this.alongFrom(o.runway, exitNode.pos) < this.alongFrom(o.runway, ac.pos) - 60;
          if (!exitBefore) {
            this.penalize(ac, 'crossAhead', `${ac.callsign} crossed runway ${this.activeName.get(rid)} ahead of landing ${o.callsign}, which had not turned off before that point (7110.65 3-7-2 ¶7.b)`);
            return;
          }
        }
      }
    }
  }

  /** Can the crew of `ac` see `o` (for a pilot-initiated go-around)? Limited by the actual visibility. */
  private pilotCanSee(ac: Aircraft, o: Aircraft): boolean {
    return dist(ac.pos, o.pos) <= this.wx.state.visibilityM;
  }

  runwayBlocker(runwayId: string, self?: Aircraft): Aircraft | null {
    const r = runwayById(this.airport, runwayId);
    for (const o of this.aircraft) {
      if (o === self || o.phase === 'parked') continue;
      if (this.isAirborne(o)) {
        // Aircraft about to touch down ahead on the same runway.
        if (o.phase === 'final' && o.runwayId === runwayId && o.finalDist < 150) return o;
        // A departure just airborne, still over the runway (FAA 3-10-3 ¶1.b, ICAO 7.10.1).
        if (o.phase === 'climb' && o.runwayId === runwayId && this.departureStillOverRunway(o, self)) return o;
        continue;
      }
      if (this.icao ? inRunwayStrip(r, o.pos) : !this.clearOfRunway(r, o)) return o;
    }
    return null;
  }

  /** Any part of a ground aircraft over the paved runway (centre position plus half its span). */
  private overRunway(r: Runway, o: Aircraft): boolean {
    const c = runwayCoords(r, o.pos);
    const half = o.type.span / 2;
    return c.along > -half && c.along < r.length + half && Math.abs(c.across) - half < r.width / 2;
  }

  /** Taxiing away from the runway centreline (vacating or finishing a crossing). */
  private leavingRunway(r: Runway, o: Aircraft): boolean {
    if (o.speed < 0.5) return false;
    const c = runwayCoords(r, o.pos);
    const d = dirFromHeading(r.ends[0].heading);
    const h = dirFromHeading(o.hdg);
    // Unit normal pointing away from the centreline on the aircraft's side.
    const away = Math.sign(c.across) || 1;
    return (h.x * d.y - h.y * d.x) * away > 0.2;
  }

  /**
   * FAA P/CG "CLEAR OF THE RUNWAY": a taxiing aircraft approaching the runway is clear while held short of the
   * holding position marking (outside the protected strip here); one exiting or crossing is clear once all
   * parts are beyond the runway edge and nothing stops it moving on. At ICAO airports a runway counts as vacated only
   * once the whole aircraft is past the runway-holding position (the "REPORT RUNWAY VACATED" report of Doc 4444
   * chapter 12; Doc 9870 Runway Incursion Manual; UK CAP 413): that stricter test stays in runwayBlocker there.
   * A serious incident (checkSafety) needs an aircraft physically in the way at both.
   */
  clearOfRunway(r: Runway, o: Aircraft): boolean {
    if (!inRunwayStrip(r, o.pos)) return true;
    return this.leavingRunway(r, o) && !this.overRunway(r, o);
  }

  /** Where something is, for the incident report: "on runway 27", "on taxiway B5". */
  placeName(p: Vec): string {
    for (const r of this.airport.runways) if (this.overRunwayAt(r, p)) return `on runway ${this.activeName.get(r.id) ?? r.id}`;
    let best: { name: string; d: number } | null = null;
    for (const e of this.airport.edges) {
      if (e.runway || e.name.startsWith('_')) continue;
      const a = this.airport.nodes.get(e.from)!.pos;
      const b = this.airport.nodes.get(e.to)!.pos;
      const ab = sub(b, a);
      const len2 = Math.max(1, ab.x * ab.x + ab.y * ab.y);
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / len2));
      const d = dist(p, add(a, scale(ab, t)));
      if (!best || d < best.d) best = { name: e.name, d };
    }
    if (!best || best.d > 80) return 'on the airfield';
    return /^[A-Z]{1,2}\d{0,2}$/.test(best.name) ? `on taxiway ${best.name}` : `on the ${best.name.toLowerCase()}`;
  }

  private overRunwayAt(r: Runway, p: Vec): boolean {
    const c = runwayCoords(r, p);
    return c.along > 0 && c.along < r.length && Math.abs(c.across) < r.width / 2;
  }

  /** "SWA123 (landing rollout)" for incident reports. */
  private who(a: Aircraft): string {
    const s = this.statusText(a);
    return `${a.callsign} (${s.charAt(0).toLowerCase()}${s.slice(1)})`;
  }

  isAirborne(ac: Aircraft): boolean {
    return ac.phase === 'final' || ac.phase === 'goaround' || ac.phase === 'climb';
  }

  // ---- Ground movement ---------------------------------------------------

  private routeRemaining(ac: Aircraft): number {
    let d = 0;
    let p = ac.pos;
    for (let i = ac.seg + 1; i < ac.route.length; i++) {
      const n = this.airport.nodes.get(ac.route[i])!.pos;
      d += dist(p, n);
      p = n;
    }
    return d;
  }

  /** Move along the route. Returns true once the end of the route is reached. */
  private moveAlongRoute(ac: Aircraft, step: number): boolean {
    while (step > 0 && ac.seg < ac.route.length - 1) {
      const target = this.airport.nodes.get(ac.route[ac.seg + 1])!.pos;
      const d = dist(ac.pos, target);
      if (d > 0.01) ac.hdg = headingOf(sub(target, ac.pos));
      if (step < d) {
        ac.pos = add(ac.pos, scale(sub(target, ac.pos), step / d));
        return false;
      }
      ac.pos = { ...target };
      step -= d;
      ac.seg++;
      this.onNodeReached(ac);
    }
    return ac.seg >= ac.route.length - 1;
  }

  private onNodeReached(ac: Aircraft): void {
    const node = this.airport.nodes.get(ac.route[ac.seg])!;
    // Drop crossing clearances for runways we have left.
    for (const r of [...ac.crossCleared]) {
      if (!node.runways.includes(r) && this.wasOnRunwayBefore(ac, r)) ac.crossCleared.delete(r);
    }
  }

  private wasOnRunwayBefore(ac: Aircraft, r: string): boolean {
    for (let i = ac.seg - 1; i >= 0 && i >= ac.seg - 3; i--) {
      if (this.airport.nodes.get(ac.route[i])!.runways.includes(r)) return true;
    }
    return false;
  }

  /** Index of the next route node that enters a runway without a crossing clearance. */
  private nextStopIndex(ac: Aircraft): { idx: number; runway: string | null } {
    for (let i = ac.seg; i < ac.route.length - 1; i++) {
      const cur = this.airport.nodes.get(ac.route[i])!;
      const nxt = this.airport.nodes.get(ac.route[i + 1])!;
      for (const r of nxt.runways) {
        if (!cur.runways.includes(r) && !ac.crossCleared.has(r)) return { idx: i, runway: r };
      }
    }
    return { idx: ac.route.length - 1, runway: null };
  }

  /** The next runway this aircraft will need a crossing clearance for. */
  /**
   * Can a taxiing departure be cleared for take-off now? True, or why not.
   * FAA 7110.65 3-9-10 ¶4: every runway on the taxi route must be crossed first. ICAO Doc 4444 7.9.3:
   * a take-off clearance may be issued before the aircraft enters the runway; the sim takes "approaching"
   * as the last TAKEOFF_APPROACHING metres to the holding point, so the clearance fits what is on the
   * runway when the aircraft gets there.
   */
  takeoffWhileTaxiing(ac: Aircraft): true | string {
    if (ac.kind !== 'departure' || ac.phase !== 'taxi' || ac.takeoffCleared) return 'not a departure taxiing to the runway';
    if (ac.route[ac.route.length - 1] !== this.holdFor(ac)) return 'not taxiing to its departure runway';
    const left = routeCrossings(this.airport, ac.route.slice(ac.seg));
    if (left.length) return `runway ${this.activeName.get(left[0])} still to cross first (7110.65 3-9-10 ¶4)`;
    if (this.routeRemaining(ac) > TAKEOFF_APPROACHING) return 'still too far from the runway: clear it for take-off once it is approaching the holding point';
    return true;
  }

  nextCrossing(ac: Aircraft): string | null {
    if (ac.phase !== 'taxi') return null;
    const s = this.nextStopIndex(ac);
    return s.runway;
  }

  private distToNode(ac: Aircraft, idx: number): number {
    if (idx <= ac.seg) return 0;
    let d = 0;
    let p = ac.pos;
    for (let i = ac.seg + 1; i <= idx; i++) {
      const n = this.airport.nodes.get(ac.route[i])!.pos;
      d += dist(p, n);
      p = n;
    }
    return d;
  }

  private trafficAhead(ac: Aircraft): Aircraft | null {
    let best: Aircraft | null = null;
    let bestD = 90;
    const fwd = dirFromHeading(ac.hdg);
    for (const o of this.aircraft) {
      if (o === ac || this.isAirborne(o) || o.phase === 'parked') continue;
      const rel = sub(o.pos, ac.pos);
      const d = Math.hypot(rel.x, rel.y);
      if (d > bestD || d < 0.1) continue;
      const cos = (rel.x * fwd.x + rel.y * fwd.y) / d;
      if (cos < Math.cos((40 * Math.PI) / 180)) continue;
      // Mutual block: the aircraft that has waited less gives way.
      if (o.blockedBy === ac.id && o.id > ac.id) continue;
      // Holding clear of our path for us (give way / follow / head-on hold).
      if (this.taxi.yieldsTo(o, ac)) continue;
      best = o;
      bestD = d;
    }
    return best;
  }

  private updateTaxi(ac: Aircraft, dt: number): void {
    const stop = this.nextStopIndex(ac);
    let dStop = this.distToNode(ac, stop.idx);
    const ahead = this.trafficAhead(ac);
    ac.blockedBy = ahead ? ahead.id : null;
    if (ahead) dStop = Math.min(dStop, Math.max(0, dist(ac.pos, ahead.pos) - 70));
    dStop = Math.min(dStop, this.taxi.stopDistance(ac));
    if (ac.heldByAtc) dStop = 0;
    const fast = this.taxi.speedFactor(ac);
    const vMax = Math.min(TAXI_SPEED * (this.wx.lvp ? 0.6 : 1) * fast, Math.sqrt(2 * 1.5 * Math.max(0, dStop)));
    if (ac.speed < vMax) ac.speed = Math.min(vMax, ac.speed + 1.5 * fast * dt);
    else ac.speed = Math.max(vMax, ac.speed - 3 * dt);
    let atEnd: boolean;
    if (dStop < 1 && ac.speed < 1) {
      // Creep the last bit onto the stop point.
      ac.speed = 0;
      atEnd = this.moveAlongRoute(ac, dStop);
    } else {
      atEnd = this.moveAlongRoute(ac, ac.speed * dt);
    }
    // An uncorrected hold-short readback error: the pilot believes the route includes the crossing.
    const err = ac.readbackError;
    if (err?.kind === 'holdShort' && stop.runway === err.runwayId && this.distToNode(ac, stop.idx) < 120) {
      ac.readbackError = null;
      ac.crossCleared.add(err.runwayId!);
      this.pilot(ac, `${ac.spoken}, crossing runway ${err.correct}.`, 'bad');
      this.penalize(ac, 'missedReadback', `${ac.callsign} crossed runway ${err.correct} without clearance: its readback left out the hold short and was not corrected`);
    }
    // Holding short of a runway that needs clearance.
    if (stop.runway && ac.seg === stop.idx && ac.speed === 0) {
      if (ac.waitingCross !== stop.runway) {
        ac.waitingCross = stop.runway;
        this.call(ac, `${ac.spoken}, holding short runway ${this.activeName.get(stop.runway)} at ${this.edgeName(ac.route[ac.seg - 1] ?? ac.route[ac.seg], ac.route[ac.seg])}.`);
      }
    } else if (ac.waitingCross && ac.speed > 0) {
      ac.waitingCross = null;
    }
    this.taxi.afterMove(ac);
    if (atEnd) this.onTaxiComplete(ac);
  }

  private onTaxiComplete(ac: Aircraft): void {
    this.airport.nodes.delete(`__here${ac.id}`);
    ac.speed = 0;
    ac.waitingCross = null;
    this.taxi.reset(ac);
    if (ac.kind === 'arrival') {
      ac.phase = 'parked';
      ac.doneAt = this.t;
      const node = this.airport.nodes.get(ac.stand!)!;
      this.pilot(ac, `${ac.spoken}, on the gate at ${node.stand}. Thanks for the help!`, 'good');
      this.completeFlight(ac);
    } else {
      if (ac.takeoffCleared) {
        // Cleared for take-off on the way: straight on to the runway, no "ready" call.
        this.startLineup(ac, true);
        return;
      }
      ac.phase = 'holding';
      ac.waitReason = 'holdingPoint';
      ac.waitTime = 0;
      ac.hdg = headingOf(sub(this.airport.nodes.get(this.lineUpNode(ac))!.pos, ac.pos));
      const at = ac.entry ? ` ${this.icao ? 'intersection' : 'at'} ${ac.entry.name}` : '';
      this.call(ac, this.icao ? `${ac.spoken}, holding point runway ${ac.runway.name}${at}, ready for departure.` : `${ac.spoken}, holding short runway ${ac.runway.name}${at}, ready for departure.`);
    }
  }

  /** Issues the taxi clearance; returns the controller phrase used. */
  private commandTaxi(ac: Aircraft, cmd: Command): { phrase: string } | { error: string } {
    // Already taxiing: a new route or intersection replaces the clearance; otherwise ICAO re-issues the taxi
    // instruction to resume (Doc 4444 12.3.4.7).
    if (ac.phase === 'taxi') return cmd.via?.length || cmd.intersection !== undefined || this.taxi.resumeKind() !== 'taxi' ? this.amendTaxi(ac, cmd) : this.taxi.resume(ac, cmd);
    const ap = this.airport;
    let start = ac.route[ac.route.length - 1];
    let prefix: string[] = [];
    let avoid: string | undefined;
    if (ac.phase === 'holding' && ac.waitReason === 'stand') {
      start = this.departFrom(ac);
      if (start !== ac.stand) avoid = ac.stand!;
    } else if (ac.waitReason === 'vacated') {
      avoid = ac.route[ac.route.length - 2];

    } else if (ac.waitReason === 'runway') {
      // Roll ahead to the next usable exit and vacate.
      prefix = this.vacatePrefix(ac, ac.kind === 'arrival' ? null : this.holdFor(ac));
      if (!prefix.length) {
        this.atc(ac, this.phraseFor(ac, 'taxi'));
        this.pilot(ac, `${ac.spoken}, unable to vacate, no exit available.`, 'warn');
        return { error: `${ac.callsign} has no exit to vacate by.` };
      }
      start = prefix[prefix.length - 1];
      avoid = prefix[prefix.length - 2];
    }
    let dest: string;
    if (ac.kind === 'arrival') {
      if (!ac.stand) {
        ac.stand = this.freeStandFor(ac, start, avoid);
        // Traffic director: a departure due soon calls now, while this arrival taxis in (traffic.ts).
        const L = this.level;
        if (!L.tutorial && this.spawned < L.goal && this.nextDeparture - this.t < PULL_WINDOW && this.sceneRng.chance(this.groundConflicts)) this.nextDeparture = this.t + 10;
      }
      dest = ac.stand!;
    } else {
      // Full length unless an intersection is named (FAA 3-9-10 ¶2; ICAO / SERA 1.4.10 m).
      if (cmd.intersection !== undefined && ac.waitReason === 'stand') {
        const e = this.resolveEntry(ac, cmd.intersection);
        if ('error' in e) {
          this.atc(ac, this.phraseFor(ac, 'taxi'));
          this.pilot(ac, `${ac.spoken}, ${e.pilot}.`, 'warn');
          return { error: `${ac.callsign}: ${e.error}` };
        }
        ac.entry = e.entry;
      }
      dest = this.holdFor(ac);
    }
    const route = findTaxiRoute(ap, start, dest, avoid, this.closedTaxiways, cmd.via, this.twoWayTaxi);
    if (!route) {
      this.atc(ac, this.phraseFor(ac, 'taxi'));
      if (cmd.via?.length) {
        this.pilot(ac, `${ac.spoken}, unable via ${cmd.via.join(', ')}, say again the route.`, 'warn');
        return { error: `${ac.callsign}: no route via ${cmd.via.join(', ')} to ${ac.kind === 'arrival' ? 'the gate' : `runway ${ac.runway.name}`}.` };
      }
      this.pilot(ac, `${ac.spoken}, unable to find a route, holding.`, 'warn');
      return { error: `${ac.callsign} could not find a taxi route.` };
    }
    const full = prefix.length ? [...prefix, ...route.slice(1)] : route;
    // Optional hold short of a taxiway (FAA 3-7-2 "VIA (route), HOLD SHORT OF (location)"; ICAO 1.4.8 d).
    const twyHs = cmd.taxiway ? this.taxi.holdShortInClearance(ac, full, cmd.taxiway) : null;
    if (twyHs && 'error' in twyHs) {
      this.atc(ac, this.phraseFor(ac, 'taxi').replace(/\.$/, `, hold short of ${cmd.taxiway!.toUpperCase()}.`));
      this.pilot(ac, `${ac.spoken}, ${twyHs.error}.`, 'warn');
      return { error: `${ac.callsign}: ${twyHs.error}.` };
    }
    const seq = this.taxi.sequenceInClearance(ac, cmd);
    if (seq && 'error' in seq) {
      this.atc(ac, this.phraseFor(ac, 'taxi'));
      this.pilot(ac, `${ac.spoken}, ${seq.error}.`, 'warn');
      return { error: `${ac.callsign}: ${seq.error}.` };
    }
    const twyText = (twyHs ? twyHs.text : '') + (seq ? seq.text : '');
    const fromStand = ac.waitReason === 'stand';
    ac.route = full;
    ac.seg = 0;
    ac.phase = 'taxi';
    ac.waitReason = undefined;
    ac.heldByAtc = false;
    ac.waitingCross = null;
    this.taxi.reset(ac);
    if (!fromStand && ac.kind === 'departure') ac.takeoffCleared = false;
    const via = routeTaxiways(ap, route).join(', ');
    const crossings = routeCrossings(ap, route).map((r) => this.activeName.get(r));
    const where = ac.kind === 'arrival' ? ap.nodes.get(dest)!.stand : `runway ${ac.runway.name}`;
    const hs = crossings.length ? `, hold short of runway ${crossings[0]}` : '';
    const clearance = this.icao
      ? ac.kind === 'arrival'
        ? `taxi to ${where}${via ? ` via ${via}` : ''}${twyText}${hs}`
        : `taxi to holding point runway ${ac.runway.name}${ac.entry ? ` intersection ${ac.entry.name}` : ''}${via ? ` via ${via}` : ''}${twyText}${hs}, QNH ${this.qnh}`
      : ac.kind === 'arrival'
        ? `taxi to ${where}${via ? ` via ${via}` : ''}${twyText}${hs}`
        : `runway ${ac.runway.name}${ac.entry ? ` at ${ac.entry.name}` : ''}, taxi${via ? ` via ${via}` : ''}${twyText}${hs}`;
    // ICAO / SERA 1.4.10 p: "TORA RUNWAY (number), FROM INTERSECTION (name), (distance) METRES" when ATC offers one.
    const tora = this.icao && ac.kind === 'departure' && ac.entry ? ` TORA runway ${ac.runway.name}, from intersection ${ac.entry.name}, ${Math.floor(ac.entry.tora / 10) * 10} metres.` : '';
    const atcPhrase = `${ac.spoken}, ${clearance}.${tora}`;
    this.atc(ac, atcPhrase);
    // The classic hearback trap: the pilot reads back the route but drops the hold short.
    let rb = clearance;
    const firstCrossing = routeCrossings(ap, route)[0];
    if (hs && firstCrossing && this.maybeReadbackError(ac)) {
      rb = clearance.replace(hs, '');
      ac.readbackError = { kind: 'holdShort', correct: crossings[0] ?? '', runwayId: firstCrossing, at: this.t };
    }
    if (twyHs) this.taxi.armHoldShort(ac, twyHs);
    seq?.set();
    this.readback(ac, `${rb.charAt(0).toUpperCase()}${rb.slice(1)}, ${ac.spoken}.`);
    return { phrase: atcPhrase };
  }

  /**
   * Route from the aircraft's current spot on the runway to the next exit ahead that leads to
   * `dest` (or to any gate when dest is null). The first id is a synthetic node at the current position.
   */
  private vacatePrefix(ac: Aircraft, dest: string | null): string[] {
    const ap = this.airport;
    const r = runwayById(ap, ac.runwayId);
    const endIdx: 0 | 1 = r.ends[0] === ac.runway ? 0 : 1;
    const order = endIdx === 0 ? [...r.nodes] : [...r.nodes].reverse();
    const along = (p: Vec) => {
      const c = runwayCoords(r, p).along;
      return endIdx === 0 ? c : r.length - c;
    };
    const my = along(ac.pos);
    const ok = (hold: string, rn: string) =>
      dest ? !!findTaxiRoute(ap, hold, dest, rn, this.closedTaxiways) : ap.stands.some((s) => findTaxiRoute(ap, hold, s, rn, this.closedTaxiways));
    const exits = this.allExits(r.id, endIdx).filter((e) => ok(e.hold, e.runwayNode));
    const exit = exits.find((e) => along(ap.nodes.get(e.runwayNode)!.pos) >= my - 1) ?? exits[exits.length - 1];
    if (!exit) return [];
    const here = `__here${ac.id}`;
    ap.nodes.set(here, { id: here, pos: { ...ac.pos }, runways: [r.id] });
    const exitIdx = order.indexOf(exit.runwayNode);
    const ahead = order.filter((id, i) => i <= exitIdx && along(ap.nodes.get(id)!.pos) > my + 0.5);
    const behind = exitIdx >= 0 && along(ap.nodes.get(exit.runwayNode)!.pos) < my - 1;
    return behind ? [here, exit.runwayNode, exit.hold] : [here, ...ahead, exit.hold];
  }

  /** Short tower name, e.g. "Heathrow" for "London Heathrow". */
  get towerName(): string {
    const special: Record<string, string> = { LFPG: 'De Gaulle', EDDF: 'Frankfurt', VOBL: 'Bengaluru', OMDB: 'Dubai', EDDM: 'München', WSSS: 'Changi' };
    if (special[this.airport.icao]) return special[this.airport.icao];
    const n = this.airport.name.replace(/ International$/, '');
    return n.startsWith('London ') ? n.slice(7) : n;
  }

  // -------------------------------------------------------------------------
  // Multiplayer snapshots (host-authoritative: the host simulates, guests mirror)
  // -------------------------------------------------------------------------

  /** The state a guest needs, with radio messages from index `logFrom` on. */
  snapshot(logFrom = 0): GameSnapshot {
    return {
      t: this.t,
      score: this.score,
      completed: this.completed,
      stats: { ...this.stats },
      over: this.over,
      won: this.won,
      scoreEvents: this.scoreEvents.slice(-30),
      aircraft: this.aircraft.map((a) => ({
        ...a,
        type: a.type.icao,
        wake: a.type.wake,
        runway: a.runway.name,
        crossCleared: [...a.crossCleared],
        flags: [...a.flags],
        fuelLeft: Number.isFinite(a.fuelLeft) ? a.fuelLeft : null,
        pos: { ...a.pos },
        route: [...a.route],
        // Nested state that taxi.ts updates in place: copy, so replay frames keep their moment.
        holdShort: a.holdShort ? { ...a.holdShort } : a.holdShort,
        sequence: a.sequence ? { ...a.sequence } : a.sequence,
        rto: a.rto ? { ...a.rto } : a.rto,
        expedite: a.expedite ? { ...a.expedite } : a.expedite,
        lineUpBehind: a.lineUpBehind ? { ...a.lineUpBehind } : a.lineUpBehind,
        push: a.push ? { ...a.push } : a.push,
        entry: a.entry ? { ...a.entry } : a.entry,
        readbackError: a.readbackError ? { ...a.readbackError } : a.readbackError,
      })),
      wx: { state: { ...this.wx.state }, reported: { ...this.wx.reported }, atisIndex: this.wx.atisIndex, cells: this.wx.cells.map((c) => ({ ...c })) },
      liftoffs: [...this.liftoffs],
      inspection: this.inspection ? { ...this.inspection, pos: { ...this.inspection.pos }, holdPos: { ...this.inspection.holdPos }, exempt: [...this.inspection.exempt] } : null,
      runways: { arrival: this.arrEnd.name, departure: this.depEnd.name, change: this.runwayChange ? { ...this.runwayChange } : null },
      logFrom,
      log: this.log.slice(logFrom),
    };
  }

  /** Mirror a host's snapshot (guests never step their own simulation). */
  applySnapshot(s: GameSnapshot): void {
    this.t = s.t;
    this.score = s.score;
    this.completed = s.completed;
    this.stats = { ...s.stats };
    this.over = s.over;
    this.won = s.won;
    this.scoreEvents = s.scoreEvents;
    const prev = new Map(this.aircraft.map((a) => [a.id, a]));
    this.aircraft = s.aircraft.map((a) => {
      const type = TYPES[a.type] ?? { ...TYPES.A320, icao: a.type };
      const ac: Aircraft = {
        ...a,
        type: type.wake === a.wake ? type : { ...type, wake: a.wake },
        runway: findRunwayEnd(this.airport, a.runway).end,
        crossCleared: new Set(a.crossCleared),
        flags: new Set(a.flags),
        fuelLeft: a.fuelLeft ?? Infinity,
      };
      // Keep object identity where possible so UI selections survive.
      const old = prev.get(a.id);
      if (!old) return ac;
      // JSON drops keys whose value is undefined: clear them here too, or stale values linger.
      for (const k of Object.keys(old) as (keyof Aircraft)[]) if (!(k in ac)) delete old[k];
      return Object.assign(old, ac);
    });
    this.wx.state = s.wx.state;
    this.wx.reported = s.wx.reported;
    this.wx.atisIndex = s.wx.atisIndex;
    this.wx.cells = s.wx.cells;
    this.liftoffs = s.liftoffs;
    this.inspection = s.inspection ? { ...s.inspection, pos: { ...s.inspection.pos }, holdPos: { ...s.inspection.holdPos }, exempt: [...s.inspection.exempt] } : null;
    if (s.runways.arrival !== this.arrEnd.name || s.runways.departure !== this.depEnd.name) this.applyRunwayConfig(s.runways.arrival, s.runways.departure);
    this.runwayChange = s.runways.change ? { ...s.runways.change } : null;
    this.log.length = Math.min(this.log.length, s.logFrom);
    this.log.push(...s.log);
  }

  get qnh(): number {
    return Math.round(this.wx.reported.qnh);
  }

  /** The wind as the tower reads it off the anemometer: 10-degree steps, whole knots, gusts when 10 kt above the mean. */
  windNow(): { windDir: number; windKt: number; gustKt: number } {
    const s = this.wx.state;
    const windKt = Math.round(s.windKt);
    return { windDir: (Math.round(s.windDir / 10) * 10) % 360 || 360, windKt, gustKt: s.gustKt >= windKt + 10 ? Math.round(s.gustKt) : 0 };
  }

  /** Chance that a cleared arrival meets windshear on short final (pilot go-around, not penalised). */
  private windshearChance(): number {
    const base = this.windNow().gustKt ? (this.level.windshearChance ?? 0) : 0;
    // Outflow from a storm cell close to the threshold (what LLWAS alerts on).
    let cell = 0;
    for (const c of this.wx.cells) {
      if (dist(c.pos, this.arrEnd.threshold) < c.radius + 3000) cell = Math.max(cell, 0.12 * c.intensity);
    }
    return Math.min(0.5, base + cell);
  }

  /** Local clock time of the shift, seconds since midnight. */
  get clock(): number {
    return (this.level.startHour ?? 14) * 3600 + this.t;
  }

  /** Current METAR for the field. */
  get metar(): string {
    return this.wx.metar(this.airport.icao, this.region, this.clock, this.arrEnd.name);
  }

  private wasLvp = false;

  private onAtisChange(): void {
    this.sys(`Information ${this.wx.atisWord} is now current: ${this.metar}`, 'warn');
    if (this.wx.lvp !== this.wasLvp) {
      this.wasLvp = this.wx.lvp;
      this.sys(
        this.wx.lvp
          ? 'Low visibility procedures in force: arrivals are spaced further apart, keep the ILS sensitive area clear (no departure ahead of an arrival inside 2 NM) and expect slower taxiing.'
          : 'Low visibility procedures cancelled.',
        'warn',
      );
    }
  }

  /** A storm cell over the departure path of this aircraft's runway (pilots will not take off into it). */
  weatherOnDeparture(ac: Aircraft): Cell | null {
    const r = runwayById(this.airport, ac.runwayId);
    const far = r.ends[0] === ac.runway ? r.ends[1] : r.ends[0];
    const end = far.threshold;
    const out = add(end, scale(dirFromHeading(this.headings().departure ?? ac.runway.heading), 9000));
    return this.wx.cellOnPath(end, out);
  }

  /** A storm cell over the final approach ahead of this arrival. */
  weatherOnFinal(ac: Aircraft): Cell | null {
    return this.wx.cellOnPath(ac.pos, ac.runway.threshold);
  }

  /** At the stand, waiting for the controller (not while the tug connects, pushes or engines start). */
  standWaitingForAtc(ac: Aircraft): boolean {
    return this.push.waitingForAtc(ac);
  }

  /** Taxiing traffic that will pass behind this aircraft's stand (where a push would block it), if any. */
  pushCrossingTraffic(ac: Aircraft): Aircraft | null {
    return this.push.crossingTraffic(ac);
  }

  /** Where a departure's taxi starts: its stand, or the taxilane spot it was pushed back to. */
  departFrom(ac: Aircraft): string {
    return ac.push && ac.push.state !== 'request' ? ac.push.node : ac.stand!;
  }

  /** The stands an aircraft can taxi to from `start` (an arrival that vacated on the far side of the field reaches only some). */
  private reachableStands(start: string, avoid?: string): string[] {
    return this.airport.stands.filter((s) => !!findTaxiRoute(this.airport, start, s, avoid, this.closedTaxiways, [], this.twoWayTaxi));
  }

  private freeStandFor(ac: Aircraft, start: string, avoid?: string): string {
    const taken = new Set(this.aircraft.filter((a) => a !== ac).map((a) => a.stand).filter(Boolean));
    // Only gates the aircraft can taxi to from where it is: an arrival that vacated a runway on the far side of
    // the airfield (an emergency landing on the departure runway, say) can reach only the stands on that side.
    const reachable = this.reachableStands(start, avoid);
    const pool = reachable.length ? reachable : this.airport.stands;
    const free = pool.filter((s) => !taken.has(s));
    if (!free.length) {
      // Every gate it can reach is taken: one held by a departure that has yet to leave frees up soonest.
      const leaving = pool.find((s) => this.aircraft.some((a) => a !== ac && a.kind === 'departure' && a.stand === s));
      return leaving ?? pool[0];
    }
    const pick = this.rng.pick(free);
    // Traffic director (traffic.ts): a gate whose route passes a departure about to push or on the taxilane.
    if (this.sceneRng.chance(this.groundConflicts)) {
      const lanes = new Set(this.aircraft.filter((a) => a.kind === 'departure' && a.phase === 'holding' && a.waitReason === 'stand' && a.stand).map((a) => this.push.laneNode(a.stand!)));
      const busy = lanes.size
        ? free.filter((s) => {
            const r = findTaxiRoute(this.airport, start, s, avoid, this.closedTaxiways);
            return !!r && r.slice(0, -2).some((n) => lanes.has(n));
          })
        : [];
      if (busy.length) return this.sceneRng.pick(busy);
    }
    return pick;
  }

  private startLineup(ac: Aircraft, takeoff: boolean): void {
    ac.phase = 'lineup';
    ac.waitReason = undefined;
    ac.takeoffCleared = takeoff;
    ac.route = [this.holdFor(ac), this.lineUpNode(ac)];
    ac.seg = 0;
  }

  private updateLineup(ac: Aircraft, dt: number): void {
    ac.speed = Math.min(LINEUP_SPEED, ac.speed + 1.5 * dt);
    if (this.moveAlongRoute(ac, ac.speed * dt)) {
      ac.hdg = ac.runway.heading;
      if (ac.takeoffCleared) {
        this.startTakeoffRoll(ac);
      } else {
        ac.speed = 0;
        ac.phase = 'lined';
        ac.lastCall = this.t;
        ac.linedAt = this.t;
      }
    }
  }

  private startTakeoffRoll(ac: Aircraft): void {
    if (this.weatherOnDeparture(ac)) {
      // Pilots check the weather radar before rolling.
      ac.takeoffCleared = false;
      ac.phase = 'lined';
      ac.speed = 0;
      ac.linedAt ??= this.t;
      this.pilot(ac, `${ac.spoken}, unable to depart, weather on the departure path, holding in position.`, 'warn');
      return;
    }
    if (this.wx.lvp) {
      const arrival = this.aircraft.find((o) => o.phase === 'final' && o.runwayId === ac.runwayId && o.finalDist < 2 * 1852);
      if (arrival) this.penalize(ac, 'ilsSensitive', `LVP: ${ac.callsign} departed with ${arrival.callsign} inside 2 NM (ILS sensitive area)`);
    }
    const r = runwayById(this.airport, ac.runwayId);
    const order = r.ends[0] === ac.runway ? [...r.nodes] : [...r.nodes].reverse();
    // From the intersection, the roll starts there (the runway behind it is not used).
    const from = Math.max(0, order.indexOf(this.lineUpNode(ac)));
    ac.route = order.slice(from);
    ac.seg = 0;
    ac.pos = { ...this.airport.nodes.get(ac.route[0])!.pos };
    ac.hdg = ac.runway.heading;
    ac.phase = 'takeoff';
    this.checkIntersecting(ac, 'roll');
    const opp = this.aircraft.find((o) => o.kind === 'arrival' && o.phase === 'final' && o.runwayId === ac.runwayId && o.runway !== ac.runway && o.finalDist < OPPOSITE_CUTOFF);
    if (opp) {
      this.penalize(
        ac,
        'oppositeDirection',
        `${ac.callsign} took off toward ${opp.callsign}, landing the opposite way on runway ${opp.runway.name} ${(opp.finalDist / 1852).toFixed(1)} NM out (JO 7210.3 2-1-30: stop departures once an opposite-direction arrival is inside the cutoff)`,
      );
    }
    const leader = this.departureAheadTooClose(ac);
    if (leader) {
      this.penalize(
        ac,
        'departureRunwaySep',
        this.icao
          ? `${ac.callsign} rolled before ${leader.callsign} had crossed the runway end (Doc 4444 7.9.2)`
          : `${ac.callsign} rolled with ${leader.callsign} less than 6,000 ft ahead and not past the runway end (7110.65 3-9-6)`,
      );
    }
    const w = wakeMeasuredAirborne(this.region) ? { behind: null, seconds: 0, required: 0 } : this.wakeWait(ac);
    if (w.behind && w.seconds > 0) {
      const mins = w.required / 60;
      this.penalize(ac, 'wake', `Wake turbulence: rolled ${Math.round(this.t - w.behind.t)} s behind ${w.behind.callsign} (${w.behind.type}), ${mins} min required`);
    }
    this.planRandomRto(ac);
  }

  // -------------------------------------------------------------------------
  // Rejected takeoffs
  // -------------------------------------------------------------------------

  /**
   * About one takeoff in 3,000 is rejected (FAA Takeoff Safety Training Aid 2.2.1): over 75% at 80 kt or
   * less, about 2% above 120 kt. Low-speed rejects are mostly warnings and cautions; high-speed ones
   * engine failures, tyre failures, bird strikes and fire warnings (2.2.4). Never in tutorials.
   */
  private planRandomRto(ac: Aircraft): void {
    if (ac.rejectAt !== null || ac.rto || this.level.tutorial) return;
    if (!this.rtoRng.chance(this.level.rejectedTakeoffChance ?? RTO_RATE)) return;
    const v1 = ac.type.vR * V1_FRACTION * KT;
    const u = this.rtoRng.next();
    const kt = u < 0.76 ? this.rtoRng.range(30, RTO_HIGH_ENERGY_KT - 1) : u < 0.98 ? this.rtoRng.range(RTO_HIGH_ENERGY_KT, RTO_TYRES_KT) : this.rtoRng.range(RTO_TYRES_KT, v1);
    const low: RtoCause[] = ['config', 'config', 'caution', 'caution', 'caution', 'bird'];
    const high: RtoCause[] = ['engine', 'engine', 'tyre', 'tyre', 'bird', 'fire'];
    ac.rejectAt = Math.min(kt, v1 - 3) / KT;
    ac.rejectCause = this.rtoRng.pick(kt < RTO_HIGH_ENERGY_KT ? low : high);
  }

  /** The aircraft starts to stop on the runway: the crew rejected the takeoff, or the controller stopped it. */
  private beginRto(ac: Aircraft, cause: RtoCause): void {
    const kt = ac.speed * KT;
    ac.rejectAt = null;
    ac.phase = 'stopped';
    ac.takeoffCleared = false;
    // Until the crew or the fire services say otherwise (finite: snapshots travel as JSON).
    ac.stoppedUntil = 1e9;
    ac.rto = { kt, cause, highEnergy: kt >= RTO_HIGH_ENERGY_KT, fire: null, calledAt: 0, arriveAt: 0, late: false, stopped: false };
    if (cause === 'atc') return;
    this.stats.emergencies++;
    // A fire warning: the crew wants the fire services at once.
    if (cause === 'fire') {
      ac.rto.fire = 'needed';
      ac.rto.calledAt = this.t;
    }
    const tone = ac.rto.highEnergy || cause === 'fire' ? 'emergency' : 'warn';
    this.pilot(ac, `${ac.spoken}, stopping, ${RTO_REASON[cause]}${cause === 'fire' ? ', request fire services' : ''}.`, tone);
  }

  /**
   * A hazard ahead of a rolling departure that justifies stopping it (7110.65 3-9-11 "only for the purpose
   * of safety"; Doc 4444 7.4.1.4.1 runway incursion or obstruction), as a reason to give the pilot.
   */
  stopReason(ac: Aircraft): string | null {
    const here = this.alongFrom(ac.runway, ac.pos);
    const ahead = (p: Vec) => this.alongFrom(ac.runway, p) > here - 60;
    const b = this.runwayBlocker(ac.runwayId, ac);
    if (b && b.phase === 'final') return 'traffic landing on the runway';
    if (b && !this.isAirborne(b) && ahead(b.pos)) return 'traffic on the runway';
    const insp = this.inspection;
    if (insp && this.vehicleBlocks(ac.runwayId)) return 'vehicle on the runway';
    for (const o of this.aircraft) {
      if (o === ac) continue;
      if (o.phase === 'taxi' && o.crossCleared.has(ac.runwayId) && this.nextCrossing(o) === ac.runwayId) return 'traffic crossing the runway';
      if (o.runwayId !== ac.runwayId && this.runwaysConflict(o.runwayId, ac.runwayId) && (o.phase === 'takeoff' || this.isLanding(o) || (o.phase === 'final' && o.finalDist < 1500)))
        return 'traffic on the crossing runway';
      if (o.kind === 'arrival' && o.phase === 'final' && o.runwayId === ac.runwayId && o.runway !== ac.runway && o.finalDist < OPPOSITE_CUTOFF) return 'opposite direction traffic';
    }
    return null;
  }

  /** "Cancel takeoff clearance" / "stop immediately" to an aircraft on its takeoff roll. */
  private stopTakeoff(ac: Aircraft): CommandResult | null {
    const kt = Math.round(ac.speed * KT);
    const why = this.stopReason(ac);
    const v1 = Math.round(ac.type.vR * V1_FRACTION * KT);
    if (ac.speed >= ac.type.vR * V1_FRACTION) {
      // Past V1 the captain continues: stopping could no longer be done on the runway (Annex 6 4.5.1).
      this.pilot(ac, `Unable, ${ac.spoken}, continuing ${this.icao ? 'take-off' : 'takeoff'}.`, 'warn');
      if (!why) this.penalize(ac, 'unnecessaryHighSpeedStop', `Told ${ac.callsign} to stop at ${kt} kt, past V1, with nothing on the runway (7110.65 3-9-11: once rolling, only for safety)`);
      return { ok: false, message: `${ac.callsign} was past V1 (about ${v1} kt): the crew continues the takeoff.` };
    }
    // Doc 4444 12.3.4.11: the pilot replies "STOPPING".
    this.pilot(ac, `Stopping, ${ac.spoken}.`, 'warn');
    this.beginRto(ac, 'atc');
    if (why) this.reward(ac, REWARD.goodStop, `Good call: stopped ${ac.callsign} for ${why}`);
    else
      this.penalize(
        ac,
        kt >= RTO_HIGH_ENERGY_KT ? 'unnecessaryHighSpeedStop' : 'unnecessaryStop',
        `Stopped ${ac.callsign} at ${kt} kt with nothing in the way (7110.65 3-9-11: once the roll has started, cancel only for safety)`,
      );
    return null;
  }

  /** Crash alarm: fire services leave for the aircraft and reach it FIRE_RESPONSE seconds later. */
  private alertFire(ac: Aircraft): void {
    const rto = ac.rto;
    if (!rto) return;
    rto.fire = 'alerted';
    rto.arriveAt = this.t + FIRE_RESPONSE;
    this.pilot(ac, `Roger, ${ac.spoken}.`);
    this.sys(`Crash alarm: fire services are on their way to ${ac.callsign} on runway ${ac.runway.name}, about ${Math.round(FIRE_RESPONSE / 60 * 2) / 2} minutes.`, 'warn');
  }

  /**
   * Bird strikes and engine failures on the climb-out, drawn once at lift-off at their real (rare) rates.
   * Never in tutorials, and not on top of a scripted event.
   */
  private planClimbEvents(ac: Aircraft): void {
    if (this.level.tutorial || ac.engineFailAt !== null || ac.rto || ac.emergency) return;
    const L = this.level;
    if (this.climbRng.chance(L.engineFailureChance ?? ENGINE_FAILURE_RATE)) {
      ac.engineFailAt = this.climbRng.range(60, 400);
      return;
    }
    if (this.climbRng.chance(L.birdStrikeChance ?? BIRD_STRIKE_RATE)) {
      // 71% of strikes are below 500 ft (150 m).
      ac.birdStrikeAt = this.climbRng.chance(0.71) ? this.climbRng.range(15, 150) : this.climbRng.range(150, 450);
      ac.birdReturn = this.climbRng.chance(L.birdReturnShare ?? BIRD_RETURN_SHARE);
    }
  }

  /**
   * A departure declares an emergency after takeoff and wants to come back (7110.65 10-1-1, 10-2-1;
   * Doc 4444 15.1.2). It keeps climbing on the departure route to a safe altitude while the crew runs its
   * checklists; the tower acknowledges, alerts the fire services and has the runway inspected for debris.
   */
  private declareAfterTakeoff(ac: Aircraft, kind: 'engine' | 'bird'): void {
    const heavy = ac.type.wake === 'H' || ac.type.wake === 'J';
    ac.emergency = kind;
    ac.flags.add('returning');
    ac.returnFire = { calledAt: this.t, alerted: false, late: false };
    if (!ac.flags.has('emergencyCounted')) {
      ac.flags.add('emergencyCounted');
      this.stats.emergencies++;
    }
    if (kind === 'engine') {
      const weight = heavy ? 'we will need to dump fuel first' : 'we will land overweight';
      this.pilot(ac, `MAYDAY, MAYDAY, MAYDAY, ${ac.spoken}, engine failure, climbing to 3,000 feet, request return to land, ${weight}.`, 'emergency');
      this.startInspection(ac.runwayId, 'fod', `the engine failure of ${ac.callsign} after takeoff (possible debris)`, this.spanFor(runwayById(this.airport, ac.runwayId), 'liftoff', ac));
    } else {
      this.pilot(ac, `PAN PAN, PAN PAN, PAN PAN, ${ac.spoken}, bird strike, vibration on the left engine, request return to land.`, 'emergency');
      this.startInspection(ac.runwayId, 'birdStrike', undefined, this.spanFor(runwayById(this.airport, ac.runwayId), 'liftoff', ac));
    }
    this.sys(`${ac.callsign} is coming back. Acknowledge it and alert the fire services (M); approach will vector it back to final in a few minutes.`, 'warn');
  }

  /** Out of the tower's area: approach vectors the returning aircraft back to final. */
  private handReturnToApproach(ac: Aircraft): void {
    const heavy = ac.type.wake === 'H' || ac.type.wake === 'J';
    const delay = ac.emergency === 'bird' ? RETURN_DELAY.bird : heavy ? RETURN_DELAY.engineHeavy : RETURN_DELAY.engine;
    this.atc(ac, `${ac.spoken}, contact departure, they will vector you back.`);
    this.aircraft = this.aircraft.filter((a) => a !== ac);
    // Becomes an arrival for the arrival runway.
    ac.kind = 'arrival';
    ac.runway = this.arrEnd;
    ac.runwayId = this.arrRunway.id;
    ac.takeoffCleared = false;
    ac.stand = null;
    ac.route = [];
    ac.seg = 0;
    ac.crossCleared.clear();
    ac.flags.delete('returning');
    ac.flags.add('returned');
    this.inbound.unshift({ at: this.t + delay, priority: true, ac, emergency: ac.emergency });
  }

  /** "Roger MAYDAY, fire services alerted": they stand by at the runway for the landing. */
  private alertReturnFire(ac: Aircraft): void {
    if (!ac.returnFire) return;
    ac.returnFire.alerted = true;
    this.pilot(ac, `Roger, ${ac.spoken}.`);
    this.sys(`Crash alarm: fire services are taking up positions by runway ${ac.runway.name} for ${ac.callsign}.`, 'warn');
  }

  /** Fire services not alerted in time for a returning emergency (also while it is with approach). */
  private updateReturnFire(): void {
    const all = [...this.aircraft, ...this.inbound.map((e) => e.ac).filter((a): a is Aircraft => !!a)];
    for (const ac of all) {
      const f = ac.returnFire;
      if (!f || f.alerted || f.late || this.t - f.calledAt <= RETURN_ALERT_GRACE) continue;
      f.late = true;
      this.penalize(ac, 'fireLate', `Fire services not alerted within ${RETURN_ALERT_GRACE} s of ${ac.callsign}'s ${ac.emergency === 'bird' ? 'PAN' : 'MAYDAY'} after takeoff`);
    }
  }

  /** The aircraft has come to a stop after a rejected takeoff: what the crew needs now. */
  private rtoStopped(ac: Aircraft): void {
    const rto = ac.rto!;
    const rw = ac.runway.name;
    if (rto.highEnergy || ['bird', 'tyre', 'engine', 'fire'].includes(rto.cause)) {
      // Possible debris, tyre fragments or bird remains: operations inspect the runway once it is clear.
      ac.flags.add('inspectAfter');
      ac.inspectWhy = `the rejected takeoff of ${ac.callsign} (${rto.cause === 'bird' ? 'bird remains' : 'possible debris'})`;
      ac.inspectSpan = this.spanFor(runwayById(this.airport, ac.runwayId), 'stop', ac);
    }
    if (rto.highEnergy || rto.cause === 'fire') {
      if (rto.fire === null) {
        rto.fire = 'needed';
        rto.calledAt = this.t;
      }
      const what = rto.cause === 'fire' ? 'engine fire warning' : 'hot brakes';
      if (rto.fire === 'needed') this.pilot(ac, `${ac.spoken}, stopped on runway ${rw}, ${what}, request fire services.`, 'emergency');
      else this.pilot(ac, `${ac.spoken}, stopped on runway ${rw}, ${what}, waiting for the fire services.`, 'emergency');
      this.sys(`Runway ${rw} is blocked by ${ac.callsign}. Approach is holding new arrivals for it.`, 'warn');
      return;
    }
    ac.stoppedUntil = this.t + (rto.cause === 'atc' ? 15 : RTO_LOW_STOP);
    if (rto.cause !== 'atc') this.pilot(ac, `${ac.spoken}, stopped on runway ${rw}, ${RTO_REASON[rto.cause]}, running the checklist.`, 'warn');
  }

  /** Rejected-takeoff duties while the aircraft stops and waits on the runway. */
  private updateRto(ac: Aircraft): void {
    const rto = ac.rto;
    if (!rto) return;
    if (rto.fire === 'needed' && !rto.late && this.t - rto.calledAt > FIRE_ALERT_GRACE) {
      rto.late = true;
      this.penalize(ac, 'fireLate', `Fire services not alerted for ${ac.callsign} within ${FIRE_ALERT_GRACE} s of the crew's request`);
      this.pilot(ac, `${ac.spoken}, we need the fire services, are they on the way?`, 'emergency');
    }
    if (ac.speed > 0) return;
    if (!rto.stopped) {
      rto.stopped = true;
      this.rtoStopped(ac);
    }
    if (rto.fire === 'alerted' && this.t >= rto.arriveAt) {
      rto.fire = 'onScene';
      ac.stoppedUntil = this.t + RTO_STOP_SECONDS;
      this.sys(`Fire services are with ${ac.callsign} on runway ${ac.runway.name}, checking the ${rto.cause === 'fire' ? 'engine and the brakes' : 'brakes and tyres'}.`, 'warn');
    }
    if (rto.fire === 'onScene' && this.t >= ac.stoppedUntil && !ac.flags.has('towAfter')) {
      // After a high-energy stop or an engine problem the aircraft does not taxi: hot brakes, deflated
      // tyres (fuse plugs) or a shut-down engine. A tug takes it back to the stand.
      rto.fire = null;
      ac.flags.add('towAfter');
      ac.stoppedUntil = this.t + TOW_SECONDS;
      const why = rto.kt >= RTO_TYRES_KT || rto.cause === 'tyre' ? 'tyres deflated' : rto.cause === 'fire' || rto.cause === 'engine' ? 'engine shut down' : 'brakes too hot to taxi';
      this.pilot(ac, `${ac.spoken}, fire services complete, ${why}, we need a tow back to the stand.`, 'emergency');
    }
  }

  private updateTakeoff(ac: Aircraft, dt: number): void {
    ac.speed += ac.type.accel * dt;
    if (ac.rejectAt !== null && ac.speed >= ac.rejectAt) {
      this.beginRto(ac, ac.rejectCause ?? 'fire');
      return;
    }
    this.moveAlongRoute(ac, ac.speed * dt);
    if (ac.speed >= ac.type.vR) {
      ac.phase = 'climb';
      this.planClimbEvents(ac);
      ac.alt = 1;
      ac.targetAlt = 1500;
      ac.targetSpeed = 110;
      ac.targetHdg = ac.runway.heading;
      if (wakeMeasuredAirborne(this.region)) this.checkWakeAirborne(ac);
      if (ac.type.wake !== 'M') {
        this.liftoffs.push({ t: this.t, runwayId: ac.runwayId, wake: ac.type.wake, callsign: ac.callsign, type: ac.type.icao });
        // Only the last few minutes matter.
        this.liftoffs = this.liftoffs.filter((l) => this.t - l.t < 240);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Safety
  // -------------------------------------------------------------------------

  private highSpeedRunwayOp(ac: Aircraft): boolean {
    if (ac.phase === 'takeoff') return true;
    if (ac.phase === 'landing' && ac.speed > 20) return true;
    if (ac.phase === 'stopped' && ac.speed > 20) return true;
    if (ac.phase === 'final' && ac.finalDist < 0) return true;
    return false;
  }

  private checkSafety(): void {
    const acs = this.aircraft;
    const insp = this.inspection;
    if (insp && this.vehicleOnRunway()) {
      const r = runwayById(this.airport, insp.runwayId);
      const name = this.activeName.get(r.id);
      for (const a of acs) {
        if (a.phase === 'parked') continue;
        // A departure ahead of the vehicle, rolling or climbing away from it, is not in its way.
        if (a.kind === 'departure' && a.runwayId === insp.runwayId && this.alongFrom(a.runway, a.pos) - this.alongFrom(a.runway, insp.pos) > 80 && a.phase !== 'stopped' && !a.rto) continue;
        const near = dist(a.pos, insp.pos);
        const air = this.isAirborne(a);
        const fast = this.highSpeedRunwayOp(a);
        // Contact: an aircraft and the vehicle in the same place.
        if (near < VEHICLE_CONTACT_M && (!air || a.alt < 15)) {
          this.gameOver('Collision', `${a.callsign} hit the inspection vehicle Ops 1 ${this.placeName(insp.pos)}. A vehicle on a runway must be kept clear of all traffic.`, [a], insp.pos);
          return;
        }
        // Landing or taking off on the runway being inspected, anywhere along it.
        if (fast && a.runwayId === insp.runwayId && !air) {
          this.gameOver(
            'Runway incursion',
            `${a.callsign} was on runway ${name} while the inspection vehicle was on it. A runway closed for inspection must not be used until operations report it clear.`,
            [a],
            insp.pos,
          );
          return;
        }
        // Only traffic using a runway the inspection closes (this one, or one crossing it inside the section),
        // or over this runway's strip, comes near the vehicle: a landing or takeoff on a parallel runway, which
        // stays open (runwayClosed), passes it at the runway spacing as in normal operations (found by the bot,
        // src/bot: LAX 25L arrivals were penalised while Ops 1 inspected 25R).
        const affected = this.inspectionAffects(a.runwayId) || inRunwayStrip(r, a.pos);
        // Near collision: a takeoff, landing or low aircraft passing close to the vehicle (at an intersection, say).
        if (near < VEHICLE_NEAR_M && affected && (fast || (air && a.alt < 60) || (!air && inRunwayStrip(r, a.pos)))) {
          this.gameOver(
            'Runway incursion',
            `${a.callsign} passed ${Math.round(near)} m from the inspection vehicle Ops 1 ${this.placeName(insp.pos)}. Keep traffic off any runway or intersection the vehicle is on.`,
            [a],
            insp.pos,
          );
          return;
        }
        if (near < VEHICLE_CLOSE_M && affected && (fast || (air && a.alt < VEHICLE_LOW_ALT)) && !a.flags.has('opsCloseCall')) {
          a.flags.add('opsCloseCall');
          this.penalize(a, 'vehicleCloseCall', `Close call: ${a.callsign} passed ${Math.round(near)} m from Ops 1 on runway ${name}`);
        }
      }
    }
    // Runway incursions during takeoff or landing.
    for (const a of acs) {
      if (!this.highSpeedRunwayOp(a)) continue;
      const ra = runwayById(this.airport, a.runwayId);
      for (const b of acs) {
        if (b === a || this.isAirborne(b) || b.phase === 'parked') continue;
        // Only traffic ahead of the landing or departing aircraft is in its way: lining up behind a
        // lander that has passed (Doc 4444 7.6.3.1.3.2) or behind a departing aircraft is legal.
        const gap = this.alongFrom(a.runway, b.pos) - this.alongFrom(a.runway, a.pos);
        if (gap < -80) continue;
        // FAA 3-10-3: landing behind a landed arrival far enough ahead in daylight.
        if (a.kind === 'arrival' && a.runwayId === ra.id && this.faaLandedAhead(a, b) && gap > 300) continue;
        // In the way: any part over the runway, or inside the protected strip and not leaving it (an
        // aircraft past the hold line on its way in is an incursion; one turning off beyond the edge is not).
        if (this.overRunway(ra, b) || (inRunwayStrip(ra, b.pos) && !this.leavingRunway(ra, b))) {
          // A takeoff can still be stopped: a penalty now, a serious incident only if it reaches the traffic.
          if (a.kind === 'departure' && (a.phase === 'takeoff' || a.phase === 'stopped')) {
            const key = `${a.id}-${b.id}`;
            if (!this.incursions.has(key)) {
              this.incursions.set(key, { a: a.id, b: b.id, t: this.t, gap });
              this.penalize(b, 'runwayIncursion', `Runway incursion: ${b.callsign} on runway ${this.activeName.get(ra.id)} ahead of ${a.callsign}, which is ${a.phase === 'takeoff' ? 'taking off' : 'stopping'}`);
              if (a.phase === 'takeoff') this.sys(`RUNWAY INCURSION: ${b.callsign} is on the runway ${Math.round(Math.max(0, gap))} m ahead of ${a.callsign}. Stop the takeoff now (S)!`, 'bad');
            }
            continue;
          }
          const what = a.phase === 'takeoff' ? 'taking off' : 'landing';
          const blind = a.flags.has('blindLanding')
            ? ` In ${Math.round(this.wx.state.visibilityM)} m visibility the crew of ${a.callsign} could not see ${b.callsign}: you had to send it around.`
            : '';
          this.gameOver(
            'Runway incursion',
            `${this.who(b)} was ${this.overRunway(ra, b) ? 'on' : 'inside the protected area of'} runway ${this.activeName.get(ra.id)}, ${this.placeName(b.pos)}, ${Math.round(Math.max(0, gap))} m ahead of ${a.callsign}, which was ${what}. Only one aircraft may use a runway (including intersections) during a takeoff or landing.${blind}`,
            [a, b],
            b.pos,
          );
          return;
        }
      }
    }
    if (this.resolveIncursions()) return;
    // Collisions and airborne separation.
    for (let i = 0; i < acs.length; i++) {
      for (let j = i + 1; j < acs.length; j++) {
        const a = acs[i];
        const b = acs[j];
        if (a.phase === 'parked' || b.phase === 'parked') continue;
        const h = dist(a.pos, b.pos);
        const airA = this.isAirborne(a) && a.alt > 5;
        const airB = this.isAirborne(b) && b.alt > 5;
        if (airA && airB) {
          const vsep = Math.abs(a.alt - b.alt);
          if (h < NMAC_H && vsep < NMAC_V) {
            this.gameOver('Mid-air collision risk', `${a.callsign} and ${b.callsign} passed within ${Math.round(h)} m. Keep departures and go-arounds apart.`, [a, b], a.pos);
            return;
          }
          if (h < SEP_H && vsep < SEP_V && !this.exemptPair(a, b)) {
            const key = `${Math.min(a.id, b.id)}-${Math.max(a.id, b.id)}`;
            if (!this.sepPairs.has(key) || this.t - this.sepPairs.get(key)! > 60) {
              this.sepPairs.set(key, this.t);
              this.stats.separationLosses++;
              this.penalize(a, 'separation', `Loss of separation: ${a.callsign} / ${b.callsign}`);
            }
          }
        } else if (!airA && !airB && h < COLLISION_DIST) {
          const onRunway = this.airport.runways.some((r) => inRunwayStrip(r, a.pos) || inRunwayStrip(r, b.pos));
          if (onRunway || a.speed > 15 || b.speed > 15) {
            const mid = scale(add(a.pos, b.pos), 0.5);
            this.gameOver('Collision', `${this.who(a)} and ${this.who(b)} collided ${this.placeName(mid)}.`, [a, b], mid);
            return;
          }
        }
      }
    }
  }

  /**
   * Follow each incursion ahead of a takeoff: stopped short of the traffic is a save, the traffic clearing
   * the runway in time ends it, and reaching the traffic (on the ground or overflying it below 200 ft) is a
   * serious incident. Returns true when the game ended.
   */
  private resolveIncursions(): boolean {
    for (const [key, inc] of this.incursions) {
      const a = this.aircraft.find((x) => x.id === inc.a);
      const b = this.aircraft.find((x) => x.id === inc.b);
      if (!a || !b) {
        this.incursions.delete(key);
        continue;
      }
      const ra = runwayById(this.airport, a.runwayId);
      const gap = this.alongFrom(a.runway, b.pos) - this.alongFrom(a.runway, a.pos);
      const inWay = !this.isAirborne(b) && b.phase !== 'parked' && (this.overRunway(ra, b) || (inRunwayStrip(ra, b.pos) && !this.leavingRunway(ra, b)));
      if (a.phase === 'stopped' && a.speed === 0 && gap > 0) {
        this.incursions.delete(key);
        this.sys(`${a.callsign} stopped ${Math.round(gap)} m short of ${b.callsign}: collision avoided.`, 'good');
        continue;
      }
      if (!inWay) {
        this.incursions.delete(key);
        // Cleared only just in front of a fast-moving departure: a collision narrowly avoided (ICAO severity A).
        // Measured to where the traffic was on the runway.
        const last = inc.gap - a.speed * this.stepDt;
        if (last > 0 && last < NEAR_MISS_GAP && a.speed > 20 && !(this.isAirborne(a) && a.alt >= 60)) {
          this.gameOver(
            'Runway incursion',
            `${this.who(b)} cleared runway ${this.activeName.get(ra.id)} only ${Math.round(last)} m ahead of ${a.callsign} at ${Math.round(a.speed * KT)} kt: a collision narrowly avoided. Once traffic is on the runway ahead of a takeoff, stop it: "cancel takeoff clearance" / "stop immediately" (7110.65 3-9-11, Doc 4444 12.3.4.11).`,
            [a, b],
            b.pos,
          );
          return true;
        }
        this.sys(`${b.callsign} is clear of runway ${this.activeName.get(ra.id)}.`, 'warn');
        continue;
      }
      inc.gap = gap;
      if (gap <= 40) {
        if (this.isAirborne(a) && a.alt >= 60) {
          this.incursions.delete(key);
          continue;
        }
        const how = this.isAirborne(a) ? `overflew ${b.callsign} at ${Math.round(a.alt * 3.28084)} ft` : `reached ${b.callsign} on the runway`;
        this.gameOver(
          'Runway incursion',
          `${this.who(b)} was on runway ${this.activeName.get(ra.id)}, ${this.placeName(b.pos)}, and ${a.callsign}, taking off, ${how}. Once traffic is on the runway ahead of a takeoff, stop it: "cancel takeoff clearance" / "stop immediately" (7110.65 3-9-11, Doc 4444 12.3.4.11).`,
          [a, b],
          b.pos,
        );
        return true;
      }
    }
    return false;
  }

  /** Aircraft on their own published procedures to/from different runways are separated by design. */
  private exemptPair(a: Aircraft, b: Aircraft): boolean {
    const proc = (x: Aircraft) => x.phase === 'final' || (x.phase === 'climb' && x.kind === 'departure');
    return proc(a) && proc(b) && a.runwayId !== b.runwayId;
  }

  gameOver(reason: string, detail: string, acs: Aircraft[], pos?: Vec): void {
    if (this.over) return;
    this.over = { reason, detail, callsigns: acs.map((a) => a.callsign), pos };
    this.sys(`SERIOUS INCIDENT: ${reason}. ${detail}`, 'bad');
  }

  // -------------------------------------------------------------------------
  // Scoring
  // -------------------------------------------------------------------------

  private completeFlight(ac: Aircraft): void {
    this.completed++;
    if (ac.kind === 'arrival') this.stats.arrivals++;
    else this.stats.departures++;
    this.stats.totalDelay += ac.totalWait;
    const delayPen = Math.min(80, Math.max(0, (ac.totalWait - DELAY_GRACE) / 3));
    const pts = Math.round(REWARD.flight - delayPen);
    this.reward(ac, pts, delayPen > 0 ? `Flight complete (delay -${Math.round(delayPen)})` : 'Flight complete');
    if (ac.emergency) this.reward(ac, REWARD.emergency, 'Emergency handled safely');
  }

  /** Expedites this shift that nothing justified (see expediteReason). */
  private idleExpedites = 0;

  /**
   * What makes an expedite worth saying (P/CG "EXPEDITE": prompt compliance needed to avoid an
   * imminent situation): traffic on final within EXPEDITE_FINAL_NM for the runway being vacated or
   * crossed, a departure lined up or waiting at that runway, or, for taxi, aircraft held up behind
   * or waiting for this one. Null when there is none.
   */
  expediteReason(ac: Aircraft, mode: 'vacate' | 'cross' | 'taxi'): string | null {
    const runways = mode === 'vacate' ? [ac.runwayId] : [...ac.crossCleared];
    for (const r of runways) {
      for (const o of this.aircraft) {
        if (o === ac || o.runwayId !== r) continue;
        if (o.phase === 'final' && o.finalDist < EXPEDITE_FINAL_NM * 1852) return `${o.callsign} on final`;
        if (o.kind === 'departure' && (o.phase === 'lined' || o.phase === 'takeoff' || (o.phase === 'holding' && o.waitReason === 'holdingPoint'))) return `${o.callsign} waiting to depart`;
      }
    }
    if (mode === 'vacate') return null;
    const next = ac.route[ac.seg + 1];
    for (const o of this.aircraft) {
      if (o === ac) continue;
      if (o.sequence?.cs === ac.callsign || o.push?.after === ac.callsign) return `${o.callsign} waiting for it`;
      if (o.push && this.push.blockingTraffic(o) === ac) return `${o.callsign} waiting to push`;
      if (o.phase === 'taxi' && next) {
        const d = this.push.routeDistanceTo(o, next);
        if (d !== null && d < EXPEDITE_QUEUE) return `${o.callsign} taxiing behind`;
      }
    }
    return null;
  }

  /** Count an expedite; past the free ones, an unjustified one costs PENALTY.expediteOveruse. */
  private noteExpedite(ac: Aircraft, mode: 'vacate' | 'cross' | 'taxi'): void {
    if (this.expediteReason(ac, mode)) return;
    this.idleExpedites++;
    if (this.idleExpedites <= EXPEDITE_FREE) {
      this.sys(`Nothing is waiting on ${ac.callsign}: "expedite" is for when prompt compliance is needed (P/CG). Used routinely it costs points.`, 'warn');
      return;
    }
    this.penalize(ac, 'expediteOveruse', `Expedite to ${ac.callsign} with no traffic waiting on it (${this.idleExpedites} this shift)`);
  }

  private penalize(ac: Aircraft | null, rule: PenaltyRule, reason: string): void {
    const points = PENALTY[rule];
    this.score += points;
    this.scoreEvents.push({ t: this.t, points, reason, rule, callsign: ac?.callsign, pos: ac ? { ...ac.pos } : undefined });
    this.sys(`${points} ${reason}`, 'bad');
  }

  private reward(ac: Aircraft | null, points: number, reason: string): void {
    this.score += points;
    this.scoreEvents.push({ t: this.t, points, reason, callsign: ac?.callsign, pos: ac ? { ...ac.pos } : undefined });
  }

  stars(): number {
    if (this.over) return 0;
    const f = this.score / this.maxScore;
    return f >= 0.9 ? 3 : f >= 0.7 ? 2 : f > 0.4 ? 1 : 0;
  }

  // -------------------------------------------------------------------------
  // Radio helpers
  // -------------------------------------------------------------------------

  private atc(ac: Aircraft, text: string): void {
    this.log.push({ t: this.t, who: 'atc', callsign: ac.callsign, text, ...(this.issuer ? { by: this.issuer } : {}) });
  }

  private pilot(ac: Aircraft, text: string, tone: RadioMsg['tone'] = 'normal'): void {
    this.log.push({ t: this.t, who: 'pilot', callsign: ac.callsign, text, tone: ac.emergency && tone === 'normal' ? 'emergency' : tone });
    ac.lastCall = this.t;
  }

  /** A pilot request; resets the reminder timer. */
  private call(ac: Aircraft, text: string, tone: RadioMsg['tone'] = 'normal'): void {
    this.pilot(ac, text, tone);
    ac.requested = false;
  }

  sys(text: string, tone: RadioMsg['tone'] = 'normal'): void {
    this.log.push({ t: this.t, who: 'sys', text, tone });
  }

  private edgeName(a: string, b: string): string {
    const e = (this.airport.out.get(a) ?? []).find((x) => x.to === b) ?? (this.airport.out.get(b) ?? []).find((x) => x.to === a);
    return e && !e.name.startsWith('_') ? e.name : 'the hold line';
  }

  private relevantRunway(ac: Aircraft, kind: CommandKind): string | null {
    if (kind === 'cross') {
      const r = this.nextCrossing(ac);
      return r ? this.activeName.get(r) ?? null : null;
    }
    if (kind === 'clearLand' || kind === 'lineUp' || kind === 'lineUpBehind' || kind === 'clearTakeoff') return ac.runway.name;
    if (kind === 'continueApproach' && ac.phase === 'final') return ac.runway.name;
    // A departure's taxi clearance names its departure runway (FAA 3-7-2 "RUNWAY (number), TAXI VIA").
    if (kind === 'taxi' && ac.kind === 'departure' && ac.waitReason === 'stand') return ac.runway.name;
    return null;
  }

  /** Controller phraseology (FAA style) for a command. */
  /** ICAO (Europe/Asia/Middle East) or FAA (US) phraseology. */
  get icao(): boolean {
    return this.airport.region === 'ICAO';
  }

  phraseFor(ac: Aircraft, kind: CommandKind, runwayOverride?: string): string {
    const cs = ac.spoken;
    const rw = runwayOverride ?? ac.runway.name;
    const w = this.windNow();
    const wind = this.icao
      ? `wind ${pad3(w.windDir)} degrees ${w.windKt} knots${w.gustKt ? ` gusting ${w.gustKt}` : ''}`
      : `wind ${pad3(w.windDir)} at ${w.windKt}${w.gustKt ? ` gust ${w.gustKt}` : ''}`;
    if (this.icao) {
      switch (kind) {
        case 'clearLand':
          return `${cs}, ${wind}, runway ${rw}, cleared to land.`;
        case 'goAround':
          return `${cs}, go around, I say again, go around. Climb to altitude 3000 feet.`;
        case 'clearTakeoff':
          return `${cs}, ${wind}, runway ${rw}, cleared for take-off.`;
        case 'cancelTakeoff':
          // Doc 4444 12.3.4.11: "(call sign) STOP IMMEDIATELY [(repeat call sign) STOP IMMEDIATELY]".
          return ac.phase === 'takeoff' ? `${cs}, stop immediately, I say again, ${cs} stop immediately.` : `${cs}, hold position, cancel take-off, I say again, cancel take-off.`;
        case 'alertFire':
          if (ac.returnFire) return `${cs}, roger ${ac.emergency === 'bird' ? 'PAN' : 'MAYDAY'}, fire services alerted, runway ${rw} available.`;
          return `${cs}, fire services alerted, on their way.`;
        case 'taxi':
          return ac.kind === 'arrival' ? `${cs}, taxi to stand.` : `${cs}, taxi to holding point runway ${rw}.`;
        case 'pushback':
          return `${cs}, pushback approved.`;
        case 'pushbackBehind': {
          const x = this.push.crossingTraffic(ac);
          return `${cs}, behind the ${x ? this.taxi.describe(x) : 'traffic'} passing behind, pushback approved behind.`;
        }
      }
    }
    switch (kind) {
      case 'clearLand':
        return `${cs}, runway ${rw}, ${wind}, cleared to land${this.clearanceAdvisory(ac, 'clearLand')}.`;
      case 'goAround':
        return `${cs}, go around, fly runway heading, climb and maintain 2000.`;
      case 'taxi':
        return ac.kind === 'arrival' ? `${cs}, taxi to the gate.` : `${cs}, runway ${rw}, taxi via the published route.`;
      case 'holdPosition':
        return `${cs}, hold position.`;
      case 'pushback':
        // Ramp-control wording at US airports (the gate area is a non-movement area; pushback.ts).
        return `${cs}, push back approved.`;
      case 'pushbackBehind': {
        const x = this.push.crossingTraffic(ac);
        return `${cs}, behind the ${x ? this.taxi.describe(x) : 'traffic'}, push back approved.`;
      }
      case 'continueTaxi':
        // 7110.65 3-7-2 ¶1: "TAXI/CONTINUE TAXIING/PROCEED VIA (route)".
        return `${cs}, continue taxiing.`;
      case 'cross': {
        const r = this.nextCrossing(ac);
        return `${cs}, cross runway ${runwayOverride ?? (r ? this.activeName.get(r) : '')}.`;
      }
      case 'lineUp':
        // FAA 3-9-4 "RUNWAY (number) AT (taxiway), LINE UP AND WAIT"; ICAO / SERA 1.4.10 q "... INTERSECTION (name)".
        if (ac.entry) return this.icao ? `${cs}, line up and wait runway ${rw}, intersection ${ac.entry.name}.` : `${cs}, runway ${rw} at ${ac.entry.name}, line up and wait${this.clearanceAdvisory(ac, 'lineUp')}.`;
        return `${cs}, runway ${rw}, line up and wait${this.clearanceAdvisory(ac, 'lineUp')}.`;
      case 'lineUpBehind': {
        const o = conditionTraffic(this, ac);
        return o ? conditionalLineUpPhrase(ac, o) : `${cs}, behind the traffic, runway ${rw}, line up and wait behind.`;
      }
      case 'clearTakeoff':
        // FAA 3-9-10 ¶2: "RUNWAY (number) AT (taxiway designator) CLEARED FOR TAKEOFF."
        return `${cs}, runway ${rw}${ac.entry ? ` at ${ac.entry.name}` : ''}, ${wind}, cleared for takeoff.`;
      case 'cancelTakeoff': {
        // 7110.65 3-9-11: "CANCEL TAKEOFF CLEARANCE (reason)".
        if (ac.phase !== 'takeoff') return `${cs}, hold position, cancel takeoff clearance.`;
        const why = this.stopReason(ac);
        return `${cs}, cancel takeoff clearance${why ? `, ${why}` : ''}.`;
      }
      case 'alertFire':
        if (ac.returnFire) return `${cs}, roger, emergency equipment will be standing by, runway ${rw} available.`;
        return `${cs}, emergency equipment is on the way.`;
      case 'correctReadback': {
        const err = ac.readbackError;
        if (err?.kind === 'holdShort') return `${cs}, negative, hold short of runway ${err.correct}.`;
        if (err?.kind === 'runway') return `${cs}, negative, runway ${err.correct}, cleared to land.`;
        if (err?.kind === 'wrongAircraft') return `${cs}, negative, that was for ${this.byCallsign(err.correct)?.spoken ?? err.correct}. Caution, similar callsign.`;
        return `${cs}, verify readback.`;
      }
      case 'holdShortOf':
      case 'follow':
      case 'giveWay':
      case 'behind':
      case 'expedite':
        return this.arrivalPhrase(ac, { callsign: ac.callsign, kind }) ?? this.taxi.phrase(ac, { callsign: ac.callsign, kind }) ?? `${cs}, ${COMMAND_LABELS[kind].toLowerCase()}.`;
      case 'continueApproach':
      case 'exitVia':
        return this.arrivalPhrase(ac, { callsign: ac.callsign, kind }) ?? `${cs}, ${COMMAND_LABELS[kind].toLowerCase()}.`;
      case 'opsEnter':
      case 'opsHold':
      case 'opsVacate':
        // Instructions to the inspection vehicle are worded in issueOps.
        return `${cs}, ${COMMAND_LABELS[kind].toLowerCase()}.`;
    }
  }

  // -------------------------------------------------------------------------
  // Arrivals: continue approach, runway exits, expedite vacating
  // -------------------------------------------------------------------------

  /** The holding point a departure taxis to: its intersection, or the full-length one. */
  /**
   * Taxi routes worth offering from where the aircraft is (or would start): the shortest first, then the
   * genuinely different ones along another main taxiway, up to 1.8x as long. `via` is what to say.
   */
  routeOptions(ac: Aircraft, intersection?: string): { via: string[]; label: string; length: number }[] {
    // Several route searches: cached while the aircraft is on the same leg (available() asks every frame).
    const ck = `${ac.id}|${ac.phase}|${ac.waitReason}|${ac.seg}|${ac.route.length}|${ac.entry?.name}|${intersection}|${[...this.closedTaxiways].join()}|${Math.floor(this.t)}`;
    const hit = this.routeOptionCache.get(ac.id);
    if (hit?.key === ck) return hit.value;
    const value = this.computeRouteOptions(ac, intersection);
    this.routeOptionCache.set(ac.id, { key: ck, value });
    return value;
  }

  private routeOptionCache = new Map<number, { key: string; value: { via: string[]; label: string; length: number }[] }>();

  private computeRouteOptions(ac: Aircraft, intersection?: string): { via: string[]; label: string; length: number }[] {
    const from = this.taxiStart(ac);
    if (!from) return [];
    let dest: string;
    if (ac.kind === 'arrival') dest = ac.stand ?? this.reachableStands(from.node, from.avoid)[0] ?? this.airport.stands[0];
    else {
      const e = intersection === undefined ? ac.entry : intersection === 'FULL' ? null : this.entryOptions(ac).find((x) => x.name === intersection);
      dest = e ? e.hold : ac.runway.holdingPoint;
    }
    const len = (r: string[]) => {
      let d = 0;
      for (let i = 1; i < r.length; i++) d += dist(this.airport.nodes.get(r[i - 1])!.pos, this.airport.nodes.get(r[i])!.pos);
      return d;
    };
    const base = findTaxiRoute(this.airport, from.node, dest, from.avoid, this.closedTaxiways);
    if (!base) return [];
    const seen = new Set<string>();
    const out: { via: string[]; label: string; length: number }[] = [];
    const add = (r: string[] | null) => {
      if (!r) return;
      const names = routeTaxiways(this.airport, [...from.prefix, ...r.slice(1)]);
      const key = names.join(',');
      if (seen.has(key)) return;
      seen.add(key);
      // The main taxiways (single letters, e.g. A, B) are what a controller names; stubs and apron lanes follow.
      const main = names.filter((n) => /^[A-Z]{1,2}$/.test(n));
      out.push({ via: main.length ? main : names, label: names.join(' '), length: len(r) });
    };
    add(base);
    const mains = [...new Set(this.airport.edges.filter((e) => !e.runway && /^[A-Z]{1,2}$/.test(e.name) && !this.closedTaxiways.has(e.name)).map((e) => e.name))];
    for (const m of mains) {
      const r = findTaxiRoute(this.airport, from.node, dest, from.avoid, this.closedTaxiways, [m]);
      if (r && len(r) <= len(base) * 1.8 + 200) add(r);
    }
    return out.sort((a, b) => a.length - b.length).slice(0, 4);
  }

  /** Where a new taxi route would begin: the stand, the end of the exit, or a node ahead the pilot can still turn at. */
  private taxiStart(ac: Aircraft): { node: string; avoid?: string; prefix: string[] } | null {
    if (ac.phase === 'holding' && ac.waitReason === 'stand') {
      const node = this.departFrom(ac);
      return { node, avoid: node !== ac.stand ? ac.stand! : undefined, prefix: [] };
    }
    if (ac.phase === 'holding' && ac.waitReason === 'vacated') return { node: ac.route[ac.route.length - 1], avoid: ac.route[ac.route.length - 2], prefix: [] };
    if (ac.phase !== 'taxi') return null;
    // Turns happen at nodes. The next one is usable if the pilot can still slow for the turn; otherwise the one after.
    let i = ac.seg + 1;
    if (i >= ac.route.length) return null;
    const toNext = dist(ac.pos, this.airport.nodes.get(ac.route[i])!.pos);
    if (toNext < this.taxiTurnDistance(ac) && i + 1 < ac.route.length) i++;
    return { node: ac.route[i], avoid: ac.route[i - 1], prefix: ac.route.slice(ac.seg + 1, i) };
  }

  /** Distance a taxiing aircraft needs to slow to turning speed: v^2 / 2a with a gentle 1 m/s^2, plus a margin. */
  private taxiTurnDistance(ac: Aircraft): number {
    return (ac.speed * ac.speed) / 2 + 15;
  }

  /**
   * Intersections a departure can be sent to now: long enough for it, and reachable from its stand or, when
   * already taxiing, from where it can still turn (no U-turns).
   */
  taxiEntryOptions(ac: Aircraft): { name: string; tora: number }[] {
    if (ac.kind !== 'departure') return [];
    const atStand = ac.phase === 'holding' && ac.waitReason === 'stand';
    if (!atStand && ac.phase !== 'taxi') return [];
    // Route searches: cached for a second on the same leg (the strips ask every frame).
    const ck = `e|${ac.phase}|${ac.seg}|${ac.route.length}|${[...this.closedTaxiways].join()}|${Math.floor(this.t)}`;
    const hit = this.entryOptionCache.get(ac.id);
    if (hit?.key === ck) return hit.value;
    if (atStand) {
      const value = this.entryOptions(ac).filter((e) => e.ok);
      this.entryOptionCache.set(ac.id, { key: ck, value });
      return value;
    }
    const start = this.taxiStart(ac);
    const need = this.toraNeeded(ac);
    const value = start
      ? this.entryOptions(ac).filter((e) => e.tora >= need && (e.hold === start.node || findTaxiRoute(this.airport, start.node, e.hold, start.avoid, this.closedTaxiways)))
      : [];
    this.entryOptionCache.set(ac.id, { key: ck, value });
    return value;
  }

  private entryOptionCache = new Map<number, { key: string; value: { name: string; tora: number }[] }>();

  /** A taxiing aircraft can still be given another route or intersection (not mid-crossing, not at the runway). */
  private canAmendTaxi(ac: Aircraft): boolean {
    if (ac.phase !== 'taxi' || ac.crossCleared.size) return false;
    // Stopped and waiting for "continue taxiing": that is the button. A new route can still be typed.
    if (ac.heldByAtc || this.taxi.needsInstruction(ac)) return false;
    if (this.airport.runways.some((r) => inRunwayStrip(r, ac.pos))) return false;
    if (ac.kind === 'departure' && (ac.entry || this.taxiEntryOptions(ac).some((e) => e.name !== ac.entry?.name))) return true;
    return this.routeOptions(ac).length > 1;
  }

  /**
   * Replace the taxi clearance of an aircraft already taxiing: another intersection (or full length), or
   * another route. Issued as a complete new clearance (FAA 7110.65 3-7-2: the clearance includes the specific
   * route; ICAO Doc 4444 12.3.4.7). The pilot says unable if the new point is behind it or it cannot turn in time.
   */
  private amendTaxi(ac: Aircraft, cmd: Command, turnAround = false): { phrase: string } | { error: string } {
    const ap = this.airport;
    const unable = (atc: string, why: string, tip: string) => {
      this.atc(ac, `${ac.spoken}, ${atc}.`);
      this.pilot(ac, `${ac.spoken}, unable, ${why}.`, 'warn');
      return { error: `${ac.callsign}: ${tip}` };
    };
    const headFor = (entry: string | null) =>
      ac.kind === 'arrival'
        ? `taxi to ${ap.nodes.get(ac.stand!)?.stand ?? 'the gate'}`
        : this.icao
          ? `taxi to holding point runway ${ac.runway.name}${entry ? ` intersection ${entry}` : ''}`
          : `runway ${ac.runway.name}${entry ? ` at ${entry}` : ''}, taxi`;
    if (ac.crossCleared.size || ap.runways.some((r) => inRunwayStrip(r, ac.pos))) return unable(headFor(ac.entry?.name ?? null), 'we are on the runway', 'wait until it is clear of the runway.');
    // A complete new clearance: full length unless it names an intersection.
    let entry: Aircraft['entry'] = null;
    if (ac.kind === 'departure' && cmd.intersection !== undefined) {
      const name = cmd.intersection.toUpperCase();
      if (name !== 'FULL') {
        const o = this.entryOptions(ac).find((e) => e.name.toUpperCase() === name);
        if (!o) return unable(headFor(name), `${name} is not an intersection for runway ${ac.runway.name}`, `${name} is not an intersection for runway ${ac.runway.name}.`);
        if (o.tora < this.toraNeeded(ac)) return unable(headFor(name), `we need full length`, `${Math.round(o.tora * 3.28084)} ft (${Math.round(o.tora)} m) from ${name} is too short for a ${ac.type.icao}.`);
        entry = { name: o.name, hold: o.hold, runwayNode: o.runwayNode, tora: o.tora };
      }
    }
    const start = this.taxiStart(ac);
    const dest = ac.kind === 'arrival' ? ac.stand! : entry?.hold ?? ac.runway.holdingPoint;
    const route = start && findTaxiRoute(ap, start.node, dest, start.avoid, this.closedTaxiways, cmd.via, this.twoWayTaxi);
    const head = headFor(entry?.name ?? null);
    // Re-taxi to another runway: a stopped aircraft may turn around and go back the way it came.
    const back =
      !route && turnAround && ac.speed < 0.5 && ac.seg + 1 < ac.route.length ? findTaxiRoute(ap, ac.route[ac.seg], dest, undefined, this.closedTaxiways, cmd.via, this.twoWayTaxi) : null;
    if ((!start || !route) && !back) {
      const passed = ac.kind === 'departure' && entry && !ac.route.slice(ac.seg + 1).includes(entry.hold) && ac.route.slice(0, ac.seg + 1).some((n) => n === entry!.hold || n === entry!.runwayNode);
      const what = cmd.via?.length ? `via ${cmd.via.join(', ')}` : entry ? entry.name : 'that';
      return unable(`${head}${cmd.via?.length ? ` via ${cmd.via.join(', ')}` : ''}`, passed ? `we are already past ${entry!.name}` : `we cannot make ${what} from here without turning around`, passed ? `${entry!.name} is behind ${ac.callsign} now.` : `no route ${what} ahead of ${ac.callsign}: too late to turn, or it needs a U-turn.`);
    }
    const full = back ? [ac.route[ac.seg + 1], ...back] : [ac.route[ac.seg], ...start!.prefix, ...route!];
    const via = routeTaxiways(ap, full).join(', ');
    const crossings = routeCrossings(ap, full).map((r) => this.activeName.get(r));
    const hs = crossings.length ? `, hold short of runway ${crossings[0]}` : '';
    // Optional hold short of a taxiway (FAA 3-7-2 "VIA (route), HOLD SHORT OF (location)"; ICAO 1.4.8 d).
    const twyHs = cmd.taxiway ? this.taxi.holdShortInClearance(ac, full, cmd.taxiway) : null;
    if (twyHs && 'error' in twyHs) return unable(`${head} via ${via}, hold short of ${cmd.taxiway!.toUpperCase()}`, twyHs.error, `${twyHs.error}.`);
    const clearance = `${head}${via ? ` via ${via}` : ''}${twyHs ? twyHs.text : ''}${hs}`;
    const tora = this.icao && ac.kind === 'departure' && entry ? ` TORA runway ${ac.runway.name}, from intersection ${entry.name}, ${Math.floor(entry.tora / 10) * 10} metres.` : '';
    ac.entry = entry;
    ac.route = full;
    ac.seg = 0;
    ac.heldByAtc = false;
    ac.waitingCross = null;
    ac.takeoffCleared = false;
    this.taxi.reset(ac);
    if (twyHs) this.taxi.armHoldShort(ac, twyHs);
    const phrase = `${ac.spoken}, ${clearance}.${tora}`;
    this.atc(ac, phrase);
    this.readback(ac, `${clearance.charAt(0).toUpperCase()}${clearance.slice(1)}, ${ac.spoken}.`);
    return { phrase };
  }

  holdFor(ac: Aircraft): string {
    return ac.entry?.hold ?? ac.runway.holdingPoint;
  }

  /** Where a departure lines up: the runway node at its intersection, or the threshold. */
  lineUpNode(ac: Aircraft): string {
    return ac.entry?.runwayNode ?? ac.runway.thresholdNode;
  }

  /** Take-off run the aircraft needs, with a margin (game model: ground roll to rotation x 1.15). */
  toraNeeded(ac: Aircraft): number {
    return ((ac.type.vR * ac.type.vR) / (2 * ac.type.accel)) * 1.15;
  }

  /**
   * Intersections a departure could enter its runway by, in order from the threshold, with the take-off
   * run available from each (FAA 3-7-1 ¶4 measures to the runway end; ICAO TORA). `ok`: enough for this
   * aircraft and reachable from its stand.
   */
  entryOptions(ac: Aircraft): { name: string; hold: string; runwayNode: string; tora: number; ok: boolean }[] {
    if (ac.kind !== 'departure') return [];
    const r = runwayById(this.airport, ac.runwayId);
    const idx = r.ends[0] === ac.runway ? 0 : 1;
    const need = this.toraNeeded(ac);
    const seen = new Set<string>();
    const res: ReturnType<Game['entryOptions']> = [];
    for (const e of this.allExits(r.id, idx)) {
      if (e.hold === ac.runway.holdingPoint || e.runwayNode === ac.runway.thresholdNode) continue;
      const name = this.edgeName(e.runwayNode, e.hold);
      if (name === 'the hold line' || seen.has(name)) continue;
      seen.add(name);
      const tora = r.length - this.alongFrom(ac.runway, this.airport.nodes.get(e.runwayNode)!.pos);
      if (tora < 600) continue; // the far end: nobody departs from there
      const from = ac.stand ? this.departFrom(ac) : ac.route[ac.route.length - 1];
      const ok = tora >= need && !!from && !!findTaxiRoute(this.airport, from, e.hold, undefined, this.closedTaxiways);
      res.push({ name, hold: e.hold, runwayNode: e.runwayNode, tora, ok });
    }
    return res;
  }

  private resolveEntry(ac: Aircraft, name: string): { entry: Aircraft['entry'] } | { error: string; pilot: string } {
    const n = name.toUpperCase();
    if (!n || n === 'FULL') return { entry: null };
    const o = this.entryOptions(ac).find((e) => e.name.toUpperCase() === n);
    if (!o) return { error: `${n} is not an intersection for runway ${ac.runway.name}.`, pilot: `unable intersection ${n}, say again` };
    if (o.tora < this.toraNeeded(ac))
      return { error: `${Math.round(o.tora * 3.28084)} ft (${Math.round(o.tora)} m) from ${n} is too short for a ${ac.type.icao}: full length needed.`, pilot: `unable ${n}, we need full length` };
    if (!o.ok) return { error: `no taxi route to ${n}.`, pilot: `unable ${n}, no route` };
    return { entry: { name: o.name, hold: o.hold, runwayNode: o.runwayNode, tora: o.tora } };
  }

  /**
   * The runway exits ahead of the touchdown point for an arrival, in the order the pilot meets them.
   * `valid`: it leads to the gates. `reachable`: the pilot can slow down for it with at most
   * MAX_EXIT_BRAKE x normal braking. `firm`: it needs more than normal braking ("if able").
   */
  exitOptions(ac: Aircraft): { name: string; side: 'left' | 'right'; ordinal: number; along: number; valid: boolean; reachable: boolean; firm: boolean }[] {
    if (ac.kind !== 'arrival') return [];
    const r = runwayById(this.airport, ac.runwayId);
    const idx = r.ends[0] === ac.runway ? 0 : 1;
    const valid = new Set((this.validExits.get(`${r.id}|${ac.runway.name}`) ?? []).map((e) => `${e.runwayNode}|${e.hold}`));
    const dir = dirFromHeading(ac.runway.heading);
    const rolling = ac.phase === 'landing';
    const v = ac.phase === 'final' || rolling ? ac.speed : ac.type.vApp;
    const stop = (decel: number) => Math.max(0, v * v - EXIT_SPEED * EXIT_SPEED) / (2 * decel);
    // On final the roll starts at the touchdown point; during the roll, from where the aircraft is now.
    const here = rolling ? this.alongFrom(ac.runway, ac.pos) : TOUCHDOWN;
    const turning = rolling && ac.seg >= ac.route.length - 2;
    const decel = this.decelFor(ac);
    const counts = { left: 0, right: 0 };
    const seen = new Set<string>();
    const res: ReturnType<Game['exitOptions']> = [];
    for (const e of this.allExits(r.id, idx)) {
      const p = this.airport.nodes.get(e.runwayNode)!.pos;
      const h = this.airport.nodes.get(e.hold)!.pos;
      const along = runwayCoords(r, p).along;
      const a = idx === 0 ? along : r.length - along;
      if (a < here + (rolling ? 30 : 0) || turning) continue;
      const name = this.edgeName(e.runwayNode, e.hold);
      if (name === 'the hold line' || seen.has(name)) continue;
      seen.add(name);
      // Cross product of the runway direction and the exit direction: positive = left.
      const side = dir.x * (h.y - p.y) - dir.y * (h.x - p.x) > 0 ? 'left' : 'right';
      counts[side]++;
      res.push({
        name,
        side,
        ordinal: counts[side],
        along: a,
        valid: valid.has(`${e.runwayNode}|${e.hold}`),
        reachable: a >= here + stop(decel * MAX_EXIT_BRAKE),
        firm: a < here + stop(decel),
      });
    }
    return res;
  }

  /** ICAO "take second left": the exit it means, by name. "Convenient": the first one the pilot can make. */
  exitByOrdinal(callsign: string, n: number | 'convenient', side: 'left' | 'right'): string | null {
    const ac = this.byCallsign(callsign);
    if (!ac) return null;
    const on = this.exitOptions(ac).filter((e) => e.side === side);
    if (n === 'convenient') return (on.find((e) => e.valid && !e.firm) ?? on.find((e) => e.valid))?.name ?? null;
    return on.find((e) => e.ordinal === n)?.name ?? null;
  }

  /** The exit for the popup's buttons and the R key: the usable exit with the shortest taxi to the gate. */
  suggestedExit(ac: Aircraft): string | null {
    const opts = this.exitOptions(ac).filter((e) => e.valid && e.reachable);
    if (!opts.length) return null;
    const r = runwayById(this.airport, ac.runwayId);
    const idx = r.ends[0] === ac.runway ? 0 : 1;
    const exits = this.allExits(r.id, idx);
    const stand = ac.stand ?? this.airport.stands[0];
    let best: { name: string; cost: number } | null = null;
    for (const o of opts) {
      const e = exits.find((x) => this.edgeName(x.runwayNode, x.hold) === o.name);
      const route = e ? findTaxiRoute(this.airport, e.hold, stand, e.runwayNode, this.closedTaxiways) : null;
      if (!route) continue;
      let len = r.length - o.along;
      for (let i = 1; i < route.length; i++) len += dist(this.airport.nodes.get(route[i - 1])!.pos, this.airport.nodes.get(route[i])!.pos);
      // Runway time matters more than taxi time: weigh the remaining roll lightly.
      const cost = len + o.along * 0.3;
      if (!best || cost < best.cost) best = { name: o.name, cost };
    }
    return best?.name ?? opts[0].name;
  }

  /** Controller phrase for continue approach, exits and expedite vacating; null for other commands. */
  private arrivalPhrase(ac: Aircraft, cmd: Command): string | null {
    const cs = ac.spoken;
    switch (cmd.kind) {
      case 'continueApproach': {
        const traffic = this.approachTraffic(ac);
        // FAA 3-10-1 a: "CONTINUE", normally with additional information. ICAO 12.3.4.15 d "CONTINUE APPROACH".
        return this.icao ? `${cs}, continue approach${traffic ? `, ${traffic}` : ''}.` : `${cs}, ${traffic ? `${traffic}, ` : ''}runway ${ac.runway.name}, continue.`;
      }
      case 'exitVia': {
        const name = (cmd.taxiway ?? this.suggestedExit(ac) ?? '').toUpperCase();
        const o = this.exitOptions(ac).find((e) => e.name.toUpperCase() === name);
        const side = o?.side ?? 'left';
        if (this.icao) {
          // ICAO 1.4.20 e: "TAKE (or TURN) FIRST (or SECOND, or CONVENIENT) LEFT (or RIGHT)"; c: "EXPEDITE VACATING".
          const nth = ['first', 'second', 'third', 'fourth', 'fifth'][(o?.ordinal ?? 1) - 1] ?? 'next';
          return `${cs}, take ${nth} ${side}${cmd.expedite ? ', expedite vacating' : ''}.`;
        }
        // FAA 3-10-9 a: "TURN LEFT/RIGHT (taxiway)" or "IF ABLE, TURN ..."; 3-7-2 ¶10 "EXIT (runway) AT (taxiway) WITHOUT DELAY".
        if (cmd.expedite) return `${cs}, exit runway ${ac.runway.name} at ${name} without delay.`;
        return `${cs}, ${cmd.ifAble || o?.firm ? 'if able, ' : ''}turn ${side} ${name}.`;
      }
      case 'expedite':
        if (ac.phase !== 'landing') return null;
        return this.icao ? `${cs}, expedite vacating.` : `${cs}, exit the runway without delay.`;
      default:
        return null;
    }
  }

  /**
   * Traffic information to go with "continue" (FAA 3-10-1 NOTE, 3-10-6 example "number two following
   * a United Seven-Thirty-Seven two mile final"): the arrival ahead, or what is on the runway.
   */
  private approachTraffic(ac: Aircraft): string {
    const ahead = this.aircraft
      .filter((o) => o !== ac && o.phase === 'final' && o.runwayId === ac.runwayId && o.finalDist < ac.finalDist)
      .sort((a, b) => b.finalDist - a.finalDist);
    if (ahead.length) {
      const o = ahead[0];
      const miles = Math.max(1, Math.round(o.finalDist / 1852));
      const d = this.describeTraffic(o);
      return this.icao ? `number ${ahead.length + 1}, traffic ${d} ${miles} miles final` : `number ${ahead.length + 1}, following ${d}, ${miles} mile final`;
    }
    const dep = this.aircraft.find((o) => o.runwayId === ac.runwayId && (o.phase === 'lineup' || o.phase === 'lined' || o.phase === 'takeoff'));
    if (dep) return `traffic ${this.describeTraffic(dep)} departing runway ${dep.runway.name}`;
    const lander = this.aircraft.find((o) => o !== ac && o.runwayId === ac.runwayId && (o.phase === 'landing' || (o.phase === 'holding' && o.waitReason === 'runway')));
    if (lander) return `traffic ${this.describeTraffic(lander)} landing ahead`;
    return '';
  }

  /** During the roll: swap the exit at the end of the landing route for the assigned one. */
  private rerouteToExit(ac: Aircraft, name: string): void {
    const r = runwayById(this.airport, ac.runwayId);
    const exits = this.validExits.get(`${r.id}|${ac.runway.name}`) ?? [];
    const e = exits.find((x) => this.edgeName(x.runwayNode, x.hold) === name);
    if (!e) return;
    const order = r.ends[0] === ac.runway ? [...r.nodes] : [...r.nodes].reverse();
    const idx = order.indexOf(e.runwayNode);
    // The route so far is the runway in landing order, so the prefix and ac.seg stay valid.
    if (idx <= ac.seg) return;
    ac.route = [...order.slice(0, idx + 1), e.hold];
  }

  /** "Turn left B3": check the exit, then the pilot reads it back (or says unable). Returns an error text. */
  private assignExit(ac: Aircraft, cmd: Command): string | null {
    const name = (cmd.taxiway ?? this.suggestedExit(ac) ?? '').toUpperCase();
    const o = this.exitOptions(ac).find((e) => e.name.toUpperCase() === name);
    const unable = (why: string, tip: string) => {
      this.pilot(ac, `Unable ${name || 'that exit'}, ${why}, ${ac.spoken}.`, 'warn');
      return `${ac.callsign}: ${tip}`;
    };
    if (!name) return unable('no exit', 'no runway exit to assign.');
    if (this.closedTaxiways.has(name)) return unable('it is closed', `${name} is closed by NOTAM.`);
    if (!o) return unable('not an exit off our runway', `${name} is not an exit ahead of the touchdown point on runway ${ac.runway.name}.`);
    if (!o.valid) return unable('no way to the ramp from there', `${name} does not lead to the gates.`);
    if (!o.reachable) return unable('too close to the threshold to make it', `${name} comes too early for a ${ac.type.icao} to slow down for (FAA 3-10-9: pilots may decline; "if able" lets them).`);
    ac.assignedExit = o.name;
    if (cmd.expedite) ac.expediteVacate = true;
    if (ac.phase === 'landing') this.rerouteToExit(ac, o.name);
    const what = this.icao ? `${['First', 'Second', 'Third', 'Fourth', 'Fifth'][o.ordinal - 1] ?? 'Next'} ${o.side}` : `${o.side === 'left' ? 'Left' : 'Right'} ${o.name}`;
    this.pilot(ac, `${what}${cmd.expedite ? (this.icao ? ', expediting' : ', without delay') : ''}, ${ac.spoken}.`);
    if (cmd.expedite) this.noteExpedite(ac, 'vacate');
    return null;
  }

  // -------------------------------------------------------------------------
  // Exits
  // -------------------------------------------------------------------------

  private allExits(runwayId: string, endIdx: 0 | 1): { runwayNode: string; hold: string }[] {
    const ap = this.airport;
    const r = runwayById(ap, runwayId);
    const order = endIdx === 0 ? [...r.nodes] : [...r.nodes].reverse();
    const res: { runwayNode: string; hold: string }[] = [];
    for (const id of order.slice(1)) {
      for (const e of ap.out.get(id) ?? []) {
        if (e.runway || this.closedTaxiways.has(e.name)) continue;
        const to = ap.nodes.get(e.to)!;
        if (to.holdShort === runwayId) res.push({ runwayNode: id, hold: e.to });
      }
    }
    return res;
  }

  private computeExits(): void {
    for (const r of this.airport.runways) {
      for (const idx of [0, 1] as const) {
        const exits = this.allExits(r.id, idx).filter((e) =>
          this.airport.stands.some((s) => findTaxiRoute(this.airport, e.hold, s, e.runwayNode, this.closedTaxiways)),
        );
        this.validExits.set(`${r.id}|${r.ends[idx].name}`, exits);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Tutorial
  // -------------------------------------------------------------------------

  private updateTutorial(): void {
    if (!this.level.tutorial || !this.tutorial.length) return;
    const step = this.tutorial[this.tutorialIndex];
    if (!step) return;
    if (step.done?.(this)) this.advanceTutorial();
  }

  startTutorial(steps: TutorialStep[]): void {
    this.tutorial = steps;
    this.tutorialIndex = 0;
    steps[0]?.onStart?.(this);
  }

  advanceTutorial(): void {
    this.tutorialIndex++;
    const step = this.tutorial[this.tutorialIndex];
    if (step) step.onStart?.(this);
    else {
      this.won = true;
      this.sys('Tutorial complete! You are ready for a real shift.', 'good');
    }
  }
}

function pad3(n: number): string {
  return String(Math.round(n)).padStart(3, '0');
}

export { spellDigits };
