import type { RunwayEnd } from './airport';
import { type Vec, add, dirFromHeading, dist, dot, headingOf, lerp, scale, sub } from './geom';

/*
 * An emergency may land on any suitable runway, not only the one in use.
 *
 *  - 14 CFR 91.3 (b): in an in-flight emergency requiring immediate action, the pilot in command may
 *    deviate from any rule to the extent required to meet that emergency.
 *  - FAA JO 7110.65 10-1-1 d / 10-1-2: the controller picks the course of action that is most
 *    appropriate; the pilot "is authorized by 14 CFR Part 91 to determine a course of action".
 *    10-1-3: "Provide maximum assistance to aircraft in distress."
 *  - ICAO Doc 4444 15.1.1: priority over other traffic; 15.1.3 lets ATC and the pilot agree any manoeuvre.
 *  - FAA JO 7210.3 2-1-30 (Opposite Direction Operations): same-runway operations with opposing traffic
 *    inside the cutoff are restricted "unless an emergency situation exists"; a departure must be
 *    airborne and turned clear (or the arrival across the threshold) before the other may use the runway.
 *
 * In the game: the pilot of an engine failure asks for the longest runway when that is not the one
 * in use; the controller may give an emergency on final any runway end it can land on (long enough,
 * tailwind within limits, an exit to the gates) with "runway (number), cleared to land" or "runway
 * (number) approved, continue". The aircraft then flies a curved join onto that runway's final, or a
 * left-hand pattern (14 CFR 91.126 b: turns to the left) to reverse onto the opposite end.
 */

/** A curved path from where the aircraft was to a point on its new runway's final, as a polyline. */
export interface FinalJoin {
  pts: Vec[];
  /** Cumulative path length at each point (cum[0] = 0). */
  cum: number[];
  len: number;
  /** Distance from the threshold where the join meets the final. */
  endDist: number;
  /** Altitude when the turn started (metres): the crew descends to the final's glide path on the way. */
  alt0: number;
}

function cubic(p0: Vec, p1: Vec, p2: Vec, p3: Vec, t: number): Vec {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}

/** True when the new runway direction is more or less the reverse of the heading flown now. */
export function isReversal(fromHdg: number, end: RunwayEnd): boolean {
  return dot(dirFromHeading(fromHdg), dirFromHeading(end.heading)) < -0.5;
}

/**
 * The path from `from` (flying `fromHdg`) to the final of `end`, `endDist` metres out. A reversal
 * flies past the airport offset to the landing direction's left (a left-hand downwind), then turns
 * left onto the final; any other change is one smooth turn.
 */
export function makeJoin(from: Vec, fromHdg: number, end: RunwayEnd, endDist: number, alt0: number, offset: number): FinalJoin {
  const dOld = dirFromHeading(fromHdg);
  const dNew = dirFromHeading(end.heading);
  const J = sub(end.threshold, scale(dNew, endDist));
  const segs: [Vec, Vec, Vec, Vec][] = [];
  if (isReversal(fromHdg, end)) {
    // Downwind abeam the final, on the left of the landing direction, then a left U-turn onto it.
    const left = dirFromHeading(end.heading - 90);
    const M = add(J, scale(left, offset));
    const l = Math.max(1, dist(from, M));
    segs.push([from, add(from, scale(dOld, l / 3)), sub(M, scale(dOld, l / 3)), M]);
    const u = offset * 0.67;
    segs.push([M, add(M, scale(dOld, u)), add(J, scale(dOld, u)), J]);
  } else {
    const l = Math.max(1, dist(from, J));
    segs.push([from, add(from, scale(dOld, l / 3)), sub(J, scale(dNew, l / 3)), J]);
  }
  const pts: Vec[] = [{ ...from }];
  for (const s of segs) for (let i = 1; i <= 24; i++) pts.push(cubic(s[0], s[1], s[2], s[3], i / 24));
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  return { pts, cum, len: cum[cum.length - 1], endDist, alt0 };
}

/** Position and heading `s` metres along the join. */
export function joinPoint(j: FinalJoin, s: number): { pos: Vec; hdg: number } {
  const t = Math.max(0, Math.min(j.len, s));
  let i = 1;
  while (i < j.cum.length - 1 && j.cum[i] < t) i++;
  const a = j.pts[i - 1];
  const b = j.pts[i];
  const seg = j.cum[i] - j.cum[i - 1];
  const pos = seg > 0 ? lerp(a, b, (t - j.cum[i - 1]) / seg) : { ...b };
  return { pos, hdg: headingOf(sub(b, a)) };
}
