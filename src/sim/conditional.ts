import type { Aircraft, Game } from './game';
import { TYPE_NAMES } from './taxi';

/**
 * ICAO conditional line-up: "(call sign), BEHIND (the) LANDING (type) [ON SHORT FINAL], LINE UP AND
 * WAIT BEHIND." (Doc 4444 12.3.4.10 / SERA App 1). Rules (docs/RULES.md topic 4, C1–C4):
 *
 * - Doc 4444 12.2.7 / SERA.8015(ec): only when the traffic is seen by the controller and the pilot;
 *   the traffic named must be the FIRST to pass in front of the aircraft; order: call sign,
 *   condition, clearance, reiteration of the condition.
 * - Doc 4444 4.5.7.5.1.1 / SERA App 1 1.4.10 j: the pilot reads back "(condition) LINING UP (brief
 *   reiteration)".
 * - FAA JO 7110.65 3-9-4 ¶1: "Do not use conditional phrases such as 'behind landing traffic' or
 *   'after the departing aircraft.'" The FAA has no conditional line-up.
 * - Take-off clearances are never conditional (no such phraseology in Doc 4444 12.3.4.10).
 * - "Departing" traffic must actually be departing: an aircraft lined up and waiting without a
 *   take-off clearance may never go (it can be held, taxied off, or rejected), so it is not yet the
 *   traffic that will pass in front. SKYbrary (Conditional Clearance) also warns against issuing
 *   the clearance too early and against ambiguity: "only one aircraft in the vicinity should match
 *   the description". CAP 413 (as quoted on PPRuNe): a conditional clearance relates to one
 *   movement only, so a second aircraft cannot be chained behind one that holds a condition itself.
 */

/** Furthest an arrival can be and still be "in sight" for a conditional clearance (short final). */
export const CONDITION_MAX_DIST = 4 * 1852;
/** Seconds before a pilot who dropped the condition in the readback starts to line up. */
export const CONDITION_REACTION = 8;
/** Margin past the line-up point before the traffic counts as having passed. */
const PASSED_MARGIN = 60;

/** Where `dep` would line up: its runway threshold node (the point of intended holding is beside it). */
function lineUpAlong(game: Game, dep: Aircraft): number {
  return game.alongFrom(dep.runway, game.airport.nodes.get(game.lineUpNode(dep))!.pos);
}

function onRunway(o: Aircraft, dep: Aircraft): boolean {
  return o !== dep && o.runwayId === dep.runwayId && o.runway === dep.runway;
}

/** True once `o` has passed in front of `dep`'s line-up point (or left the runway). */
export function conditionPassed(game: Game, dep: Aircraft, o: Aircraft | undefined): boolean {
  if (!o) return true;
  if (o.phase === 'taxi' || o.phase === 'holding' || o.phase === 'parked' || o.phase === 'climb') return true;
  if (o.phase === 'final' && o.finalDist > 0) return false;
  return game.alongFrom(dep.runway, o.pos) > lineUpAlong(game, dep) + PASSED_MARGIN;
}

/**
 * The first aircraft to pass in front of `dep` on its runway (SERA.8015(ec)): a departure already
 * entering or on the runway goes first; then an arrival on the runway; then the nearest arrival on final.
 */
export function conditionTraffic(game: Game, dep: Aircraft): Aircraft | null {
  const mine = game.aircraft.filter((o) => onRunway(o, dep) && o.phase !== 'goaround' && !conditionPassed(game, dep, o));
  const departing = mine.find((o) => o.kind === 'departure' && (o.phase === 'takeoff' || ((o.phase === 'lineup' || o.phase === 'lined') && o.takeoffCleared)));
  if (departing) return departing;
  const landing = mine.find((o) => o.phase === 'landing' || (o.phase === 'final' && o.finalDist <= 0));
  if (landing) return landing;
  const finals = mine.filter((o) => o.phase === 'final').sort((a, b) => a.finalDist - b.finalDist);
  return finals[0] ?? null;
}

/**
 * Why no conditional line-up can be given to `dep` (at its holding point) right now, or null. These
 * are the edge cases where the traffic a player sees is not a legal condition:
 * - someone is lining up or lined up on the runway without a take-off clearance: it is not
 *   "departing" yet, and nothing will pass in front until it is cleared (Doc 4444 12.2.7);
 * - another aircraft at the same holding point already holds a conditional line-up: it moves next,
 *   so it (not the traffic it waits for) is the next movement, and a condition may not be chained
 *   (one movement only, CAP 413).
 * FAA mode is handled by the caller (7110.65 3-9-4 ¶1: no conditional phrases at all).
 */
export function conditionBlocked(game: Game, dep: Aircraft): string | null {
  const node = game.lineUpNode(dep);
  const waiting = game.aircraft.find((o) => o !== dep && o.runwayId === dep.runwayId && o.phase === 'holding' && !!o.lineUpBehind && game.lineUpNode(o) === node);
  if (waiting) {
    return `${waiting.callsign} is already cleared to line up behind ${waiting.lineUpBehind!.callsign} here. A condition can't be chained: wait until ${waiting.callsign} is departing, then "behind the departing" is possible.`;
  }
  const inPos = game.aircraft.find((o) => o !== dep && o.runwayId === dep.runwayId && o.kind === 'departure' && (o.phase === 'lineup' || o.phase === 'lined') && !o.takeoffCleared);
  if (inPos) {
    return `${inPos.callsign} is lined up and waiting, not departing yet. Clear it for take-off first; then "behind the departing ${typeName(inPos)}" names traffic that will pass in front (Doc 4444 12.2.7).`;
  }
  return null;
}

/**
 * Why the traffic cannot be seen by both controller and pilot, or null if it can. `rule` is true
 * when the weather makes it impossible (SERA.8015(ec) broken: penalised); false for the game's
 * 4 NM spotting limit, where the pilot simply cannot pick the traffic out yet (no penalty).
 */
export function notInSight(game: Game, dep: Aircraft, o: Aircraft): { why: string; rule: boolean } | null {
  const wx = game.wx.state;
  if (game.wx.lvp) return { why: 'low visibility procedures are in force', rule: true };
  const d = Math.hypot(o.pos.x - dep.pos.x, o.pos.y - dep.pos.y);
  if (d > wx.visibilityM) return { why: 'the traffic is beyond the visibility', rule: true };
  if (o.phase === 'final' && wx.ceilingFt !== null && o.alt > wx.ceilingFt * 0.3048) return { why: 'the traffic is above the cloud base', rule: true };
  if (o.phase === 'final' && o.finalDist > CONDITION_MAX_DIST) return { why: 'the pilot cannot pick the traffic out that far out yet', rule: false };
  return null;
}

function typeName(o: Aircraft): string {
  return TYPE_NAMES[o.type.icao] ?? o.type.icao;
}

/** The condition as the controller says it: "behind the landing Airbus 320 on short final". */
export function conditionPhrase(o: Aircraft): string {
  if (o.kind === 'departure') return `behind the departing ${typeName(o)}`;
  if (o.phase !== 'final' || o.finalDist <= 0) return `behind the landing ${typeName(o)}`;
  if (o.finalDist < 2 * 1852) return `behind the landing ${typeName(o)} on short final`;
  const nm = Math.round(o.finalDist / 1852);
  return `behind the landing ${typeName(o)} on ${nm} mile final`;
}

/** Controller: call sign, condition, clearance, reiteration (Doc 4444 12.2.7). */
export function conditionalLineUpPhrase(dep: Aircraft, o: Aircraft): string {
  return `${dep.spoken}, ${conditionPhrase(o)}, runway ${dep.runway.name}, line up and wait behind.`;
}

/** Pilot readback, SERA App 1 1.4.10 j: "(condition) LINING UP (brief reiteration)". */
export function conditionalReadback(dep: Aircraft, o: Aircraft): string {
  const cond = o.kind === 'departure' ? `Behind the departing ${typeName(o)}` : `Behind the landing ${typeName(o)}`;
  return `${cond}, lining up runway ${dep.runway.name} behind, ${dep.spoken}.`;
}
