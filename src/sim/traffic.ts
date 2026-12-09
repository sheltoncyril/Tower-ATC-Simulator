import type { LevelDef } from './levels';

/*
 * Traffic director: how often the shift's traffic is arranged so that ground flows get in each
 * other's way. Nothing here is a failure or an emergency (those keep their real-world rates); it is
 * how a busy ramp works. At a hub, gates turn round quickly, arrivals are given gates next to
 * aircraft about to push, and departures call for push back while arrivals are taxiing in.
 *
 * Three things are arranged, each with the level's chance:
 * - an arrival is given a gate whose route passes a departure waiting to push, pushing, or starting
 *   engines on the taxilane (Game.freeStandFor);
 * - a new departure is parked at a gate on the route of an arrival that is taxiing in
 *   (Game.freeStand);
 * - when an arrival starts taxiing in, a departure due soon calls a little earlier, so it asks to push
 *   while the arrival is on its way (Game.commandTaxi).
 *
 * The player has to sequence it: hold the push until the arrival has passed, or tell the arrival to
 * hold position / give way to the pushing aircraft. Pilots stop rather than collide (taxi.ts).
 */

/** Chance each of the arrangements above is made, by difficulty. */
export const GROUND_CONFLICT_CHANCE: Record<LevelDef['difficulty'], number> = {
  Tutorial: 0,
  Easy: 0.2,
  Medium: 0.45,
  Hard: 0.65,
  Expert: 0.8,
};

export function groundConflictChance(level: LevelDef): number {
  if (level.groundConflicts !== undefined) return level.groundConflicts;
  if (level.tutorial) return 0;
  return GROUND_CONFLICT_CHANCE[level.difficulty];
}

/**
 * Nose-in stands with pushback from Medium up. Easy shifts use taxi-out stands (the aircraft taxis
 * straight out under its own power), which some aprons have, so a first shift has one call less per
 * departure. Tutorials do not push unless the level says so.
 */
export function pushbackInUse(level: LevelDef): boolean {
  if (level.pushback !== undefined) return level.pushback;
  if (level.tutorial) return false;
  return level.difficulty !== 'Easy';
}

/** How much earlier (s) a departure due within PULL_WINDOW calls when an arrival starts taxiing in. */
export const PULL_WINDOW = 120;
