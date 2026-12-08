import type { Wake } from './fleet';

/**
 * Wake turbulence rules, by phraseology region.
 *
 * FAA: Consolidated Wake Turbulence (CWT, JO 7110.126A and JO 7110.65 3-9-6 / 5-5-4). Our types map to
 * CWT Category A (A380, "super"), B (upper heavy: B747, B777, B787, A350) and F (upper large: A320,
 * B737, E175, CRJ900). Departures: 3 min behind A, 2 min behind B, for every follower in Categories
 * B–I, so heavies also wait behind heavies. Final approach: A→B 5 NM, A→F 7 NM, B→B 3 NM, B→F 5 NM,
 * otherwise 3 NM. (2.5 NM is allowed inside 10 NM of the runway only where average runway occupancy
 * is proven at 50 s or less; the simulated exits are slower than that, so 3 NM is used.)
 *
 * ICAO: categories J (A380), H and M (Doc 4444 5.8 and 8.7.3.4). Departures: behind J, 2 min for H
 * and 3 min for M; behind H, 2 min for M. Final approach: J→H 5 NM, J→M 7 NM, H→H 4 NM, H→M 5 NM,
 * otherwise 3 NM.
 */
export type Region = 'FAA' | 'ICAO';

const NM = 1852;

/**
 * Minimum time (seconds) a `follower` must wait to start its takeoff roll after `leader` lifted off from
 * the same runway. `intersection`: the follower departs from an intermediate part of the runway, one
 * minute more (FAA 7110.65 3-9-7: 4 min behind Cat A, 3 min behind B/D; ICAO Doc 4444 5.8.3.2: 3 min
 * behind HEAVY). The ICAO value behind an A380 (J) from an intersection is UNVERIFIED (+1 min assumed).
 */
export function departureWakeSeconds(region: Region, leader: Wake, follower: Wake, intersection = false): number {
  const extra = intersection ? 60 : 0;
  if (region === 'FAA') {
    if (follower === 'J') return 0;
    if (leader === 'J') return 180 + extra;
    if (leader === 'H') return 120 + extra;
    return 0;
  }
  if (leader === 'J') return follower === 'H' ? 120 + extra : follower === 'M' ? 180 + extra : 0;
  if (leader === 'H') return follower === 'M' ? 120 + extra : 0;
  return 0;
}

/** Minimum in-trail distance (metres) between a `leader` and `follower` on the same final. */
export function approachSpacingMetres(region: Region, leader: Wake, follower: Wake): number {
  const nm = region === 'FAA' ? faaApproachNm(leader, follower) : icaoApproachNm(leader, follower);
  return nm * NM;
}

function faaApproachNm(leader: Wake, follower: Wake): number {
  if (leader === 'J') return follower === 'J' ? 3 : follower === 'H' ? 5 : 7;
  if (leader === 'H') return follower === 'M' ? 5 : 3;
  return 3;
}

function icaoApproachNm(leader: Wake, follower: Wake): number {
  if (leader === 'J') return follower === 'J' ? 3 : follower === 'H' ? 5 : 7;
  if (leader === 'H') return follower === 'M' ? 5 : follower === 'H' ? 4 : 3;
  return 3;
}

/** Radio suffix for the wake category: "super" for the A380, "heavy" for heavies (FAA and ICAO). */
export function wakeSuffix(w: Wake): string {
  return w === 'J' ? ' super' : w === 'H' ? ' heavy' : '';
}

/** True for anything that is not a medium: heavies and supers. */
export function isHeavy(w: Wake): boolean {
  return w !== 'M';
}
