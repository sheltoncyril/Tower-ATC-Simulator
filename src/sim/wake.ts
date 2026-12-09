import type { Wake } from './fleet';

/**
 * Wake turbulence rules, by region. Audited 2026-12-09 against the sources below; every value here is
 * pinned by tests/wake.test.ts with the same citations.
 *
 * FAA: Consolidated Wake Turbulence (CWT), JO 7110.65BB 3-9-6, 3-9-7 and 5-5-4 TBL 5-5-4 (JO 7110.126A
 * for the type categories). Our types map to CWT Category A (A388, "super"), B (upper heavy: B744, B77W,
 * B789, A359) and F/G (A320 family, B737 family, E175, CRJ900). F and G get the same minima behind A and
 * B, so the game does not split them.
 *  - Departures, same runway or parallels < 2,500 ft (3-9-6 f): B–I behind A 3 min; B–I behind B 2 min,
 *    so heavies also wait behind heavies. Intersection departures (3-9-7 a.3): 4 min behind A, 3 min
 *    behind B. The follower may not start its takeoff roll until the time after the leader took off.
 *  - Final approach (TBL 5-5-4): A→B 5 NM, A→F/G 7 NM, B→B 3 NM, B→F/G 5 NM, otherwise the 3 NM radar
 *    minimum. (2.5 NM, 5-5-4 ¶10, needs a documented average runway occupancy of 50 s or less; the
 *    simulated exits are slower, so 3 NM is used.)
 *
 * ICAO: categories J (SUPER, A388), H and M, Doc 4444 as amended by Amendment 9 (2020).
 *  - Departures (5.8.3.1): H behind J 2 min, M behind J 3 min, M behind H 2 min, none behind M or
 *    for H behind H. Intermediate part of the runway (5.8.3.3): H behind J 3 min, M behind J 4 min,
 *    M behind H 3 min.
 *  - Final approach (8.7.3.4): J→H 5 NM, J→M 7 NM, H→H 4 NM, H→M 5 NM, otherwise 3 NM.
 *
 * UK (London airports, EG**): CAA CAP 493 (MATS Part 1) Section 1 Chapter 3 ¶9F, Table 4, and AIC
 * P 092/2017. The UK departure table matches ICAO except that a HEAVY following a HEAVY needs
 * "4 nm or time equivalent", and the minima are "measured at the time aircraft are airborne" (¶9F.1:
 * the airborne time interval), not from the start of the follower's roll. Approach spacing uses the
 * ICAO values (the UK final approach table could not be checked against the current CAP 493).
 */
export type Region = 'FAA' | 'ICAO' | 'UK';

const NM = 1852;

/**
 * Minimum time (seconds) between `leader` lifting off and `follower` departing the same runway.
 * FAA and ICAO: to the start of the follower's takeoff roll. UK: to the follower becoming airborne.
 * `intersection`: the follower departs from an intermediate part of the runway, one minute more
 * (FAA 3-9-7 a.3; ICAO Doc 4444 5.8.3.3; CAP 493 Table 4).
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

/**
 * Minimum distance (NM) a departing `follower` needs behind a `leader` that departed the same runway,
 * when the rule is a distance: UK HEAVY behind HEAVY, "4 nm or time equivalent" (CAP 493 Table 4, also
 * from an intermediate point). 0 when no distance rule applies. Measured when the follower is airborne.
 */
export function departureWakeNm(region: Region, leader: Wake, follower: Wake): number {
  return region === 'UK' && leader === 'H' && follower === 'H' ? 4 : 0;
}

/** Whether departure wake minima are measured when the follower is airborne (UK) or at its roll (FAA, ICAO). */
export function wakeMeasuredAirborne(region: Region): boolean {
  return region === 'UK';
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
