import type { PenaltyRule, ScoreEvent } from './game';

/**
 * After-shift debrief: groups penalties by the rule broken and explains the real-world procedure
 * behind each, worst first, so a shift ends with something to learn.
 */
export const LESSONS: Record<PenaltyRule, { title: string; tip: string }> = {
  oppositeDirection: {
    title: 'Departure toward an opposite-direction landing',
    tip: 'An emergency may land on any suitable runway, even against the traffic flow (14 CFR 91.3, 7110.65 10-1-2). Opposite-direction operations on one runway need a cutoff (JO 7210.3 2-1-30): once the arrival is inside it, no departure may roll toward it. Stop departures on that runway until the emergency has landed and vacated.',
  },
  lineUpLanding: {
    title: 'Lined up in front of landing traffic',
    tip: 'ICAO (Doc 4444 7.6.3.1.3.2): no line-up until the landing aircraft has passed the point where the departure lines up. FAA (7110.65 3-9-4): no line up and wait once another aircraft is cleared to land on that runway. Line up behind the lander once it has passed, or hold the departure.',
  },
  expediteOveruse: {
    title: 'Expedite with nothing waiting',
    tip: '"Expedite" / "without delay" is for when prompt compliance is needed to avoid a developing situation (FAA Pilot/Controller Glossary): traffic on final for the runway being vacated or crossed, a departure waiting for it, or aircraft held up behind. Said routinely it stops meaning anything to pilots. The first two in a shift only get a note.',
  },
  conflictingInstruction: {
    title: 'Conflicting taxi instructions',
    tip: 'Two aircraft told to give way to (or follow, or hold for) each other would wait for ever, so the pilot queries it (14 CFR 91.123(a), SERA.8015(b)(2)). Decide who goes first: give that one "continue taxiing" (FAA 3-7-2) or re-issue its taxi instruction (ICAO Doc 4444 12.3.4.7), which cancels its give way, and keep the other one giving way.',
  },
  groundConflict: {
    title: 'Pilots had to stop for traffic on the ground',
    tip: 'Pilots stop rather than collide (AIM 4-3-18 ¶2), but keeping aircraft apart on the ground is your job (7110.65 2-1-1, Doc 4444 7.1.1.1 b). Before two routes meet head-on, or before an aircraft pushes back across a taxilane, decide who goes first: hold the push until the taxiing aircraft has passed (P only when the lane behind is clear), or tell the taxiing aircraft to hold position (H) or give way / pass behind (W/B) before it gets there.',
  },
  conditionalMisuse: {
    title: 'Conditional line-up used wrongly',
    tip: 'ICAO (Doc 4444 12.2.7, SERA.8015(ec)): "behind the landing A320, line up and wait behind" only when pilot and controller both see the traffic, and it must be the first aircraft to pass in front. Never in low visibility. The US has no conditional line-up (7110.65 3-9-4 ¶1): wait until the runway is free, then "line up and wait".',
  },
  intersectingRunway: {
    title: 'Crossing runway not yet clear',
    tip: 'US crossing runways (7110.65 3-9-8, 3-10-4): a departure may not start its roll, and an arrival may not cross the threshold, until traffic on the crossing runway has passed the intersection, is airborne and turning away, is clear of its runway, or has finished its landing roll and will turn off before the intersection.',
  },
  luawMultiple: {
    title: 'Two aircraft in line up and wait on one runway',
    tip: 'US (7110.65 3-9-4 ¶8): only one aircraft in line up and wait on a runway unless a local assist position is staffed, and one at a time at night (¶6). Elsewhere multiple line-up at different intersections is allowed (SERA 1.4.10 q). Never two at the same point.',
  },
  crossAhead: {
    title: 'Crossing ahead of runway traffic',
    tip: 'US (7110.65 3-7-2 ¶7): a crossing waits until a departure has passed the crossing point or turned, and until a landing aircraft has finished its roll and will exit before the crossing point (assign the exit if needed).',
  },
  luawIntersectionNight: {
    title: 'Line up and wait at an intersection at night',
    tip: 'US (7110.65 3-9-4 ¶6): between sunset and sunrise an aircraft may line up and wait at an intersection only where a facility directive allows it on a departure-only runway. Hold it short and clear it for takeoff when the runway is free, or use the full length.',
  },
  departureRunwaySep: {
    title: 'Departures released too close together',
    tip: 'The next departure may not start its roll until the previous one has crossed the runway end (ICAO Doc 4444 7.9.2), or in the US is airborne and 6,000 ft ahead (7110.65 3-9-6).',
  },
  clearedClosed: {
    title: 'Clearances onto a closed runway',
    tip: 'Once airport operations need a runway for an inspection, no landing, takeoff, line-up or crossing clearances on it until the vehicle reports it vacated. Send close-in arrivals around and hold departures at the holding point.',
  },
  unnecessaryStop: {
    title: 'Rolling departure stopped without a reason',
    tip: 'Once the takeoff roll has started, cancel a takeoff clearance only for safety (FAA 7110.65 3-9-11). A reject is risky in itself: the crew may be close to V1. Stop a rolling aircraft only for something in its way: traffic or a vehicle on the runway, crossing traffic, or traffic on a crossing runway. Say why: "cancel takeoff clearance, traffic on the runway". ICAO: "(call sign) STOP IMMEDIATELY (call sign) STOP IMMEDIATELY" (Doc 4444 12.3.4.11).',
  },
  unnecessaryHighSpeedStop: {
    title: 'High-speed stop without a reason',
    tip: 'Only about 2% of rejected takeoffs start above 120 kt, but they cause most of the overruns (FAA Takeoff Safety Training Aid). Above 80 kt a stop means hot brakes, possible tyre deflation, a tow and a runway inspection. Past V1 the crew will continue whatever you say. Stop a fast aircraft only for a real hazard ahead.',
  },
  runwayIncursion: {
    title: 'Runway incursion ahead of a takeoff',
    tip: 'Only one aircraft may use a runway during a takeoff. Keep crossings and line-ups away from a runway with a departure rolling, and catch hold-short readback errors. If traffic does get onto the runway ahead of a rolling aircraft, stop the takeoff at once (S): "cancel takeoff clearance, traffic on the runway" (7110.65 3-9-11) or "stop immediately, I say again, stop immediately" (Doc 4444 12.3.4.11). Stopped short of the traffic, it is a save; reaching it ends the shift.',
  },
  fireLate: {
    title: 'Fire services alerted late',
    tip: 'When a crew stops with a fire warning or hot brakes and asks for fire services, the tower raises the crash alarm at once (key M). The same goes for a departure that declares MAYDAY or PAN PAN after takeoff and wants to come back: acknowledge it and alert them within a minute. Fire crews must reach the runway within 3 minutes of the alarm (ICAO Annex 14 9.2, 14 CFR 139.319), so every second you wait adds to theirs.',
  },
  inspectionDelayed: {
    title: 'Runway inspection delayed',
    tip: 'After a bird strike or debris report the runway must be checked before the next aircraft uses it. Give it up promptly: stop clearing aircraft onto it, and as soon as it is free let the vehicle on (select OPS 1, press X: "Ops 1, proceed on runway 27" in the US, "enter runway 27, report vacated" elsewhere).',
  },
  vehicleCloseCall: {
    title: 'Close call with the inspection vehicle',
    tip: 'While Ops 1 is on a runway, that runway and any intersection the vehicle drives through are occupied (FAA 7110.65 3-1-5 a). Hold departures and send arrivals around on a crossing runway until the vehicle is past the intersection, or hold the vehicle short (H) or get it off (R) first.',
  },
  vehicleIncursion: {
    title: 'Vehicle let onto a busy runway',
    tip: 'A vehicle needs the tower\'s clearance to go onto any runway (FAA 7110.65 3-7-2 ¶5), and the runway must be free of vehicles before a takeoff or landing (3-1-5 a). Before letting Ops 1 on, check nothing is on the runway, lined up, cleared to land, cleared for takeoff or cleared to cross. If traffic needs the runway, hold the vehicle short (H), or tell it to vacate (R) if it is already on.',
  },
  noClearance: {
    title: 'Landing clearances too late',
    tip: 'Pilots need a landing clearance by about 1 NM (US) or decision altitude (elsewhere), or they must go around. Clear each arrival as soon as you know the runway will be free.',
  },
  occupiedGoAround: {
    title: 'Runway not clear for landing traffic',
    tip: 'An arrival may not cross the threshold until the preceding aircraft has vacated or the departure is airborne (FAA 7110.65 3-10-3). Hold the departure or crossing, or send the arrival around early, not at 50 ft.',
  },
  unnecessaryGoAround: {
    title: 'Unnecessary go-arounds',
    tip: 'Every go-around costs about ten minutes and fuel. Only send an arrival around when the runway will not be clear in time.',
  },
  separation: {
    title: 'Airborne separation',
    tip: 'Keep departures and go-arounds apart. Do not launch a departure while an arrival on short final might go around into it.',
  },
  wake: {
    title: 'Wake turbulence',
    tip: 'Departures wait 2 minutes behind a heavy and 3 behind an A380 (in the US, heavies wait behind heavies too). Watch the WAKE timer on the strip.',
  },
  emergencyGoAround: {
    title: 'Emergency aircraft sent around',
    tip: 'A MAYDAY aircraft gets the runway. Clear the way: hold departures and crossings and let it land first.',
  },
  emergencyDelayPerSec: {
    title: 'Medical emergency delayed',
    tip: 'A PAN PAN medical flight should taxi straight to its gate; give it priority over other ground traffic.',
  },
  clearedWithLuaw: {
    title: 'Landing clearance with traffic in line up and wait',
    tip: 'In the US, anticipated separation is not allowed while an aircraft is in line up and wait on the landing runway (7110.65 3-10-6). Launch or clear the departure first.',
  },
  clearedOccupied: {
    title: 'Landing clearance issued too early',
    tip: 'ICAO (Doc 4444 7.10.2): a landing clearance may anticipate the runway being clear, but not before the preceding landing aircraft has crossed the threshold. Until then the arrival continues its approach.',
  },
  luawTooLong: {
    title: 'Too long in line up and wait',
    tip: 'No more than 90 seconds in line up and wait without further instructions, especially with an arrival on final (the 1991 Los Angeles collision).',
  },
  ilsSensitive: {
    title: 'ILS sensitive area in low visibility',
    tip: 'In low visibility procedures, an aircraft on the runway ahead of an arrival disturbs the ILS. No departure once the arrival is inside 2 NM.',
  },
  missedReadback: {
    title: 'Wrong readbacks not caught',
    tip: 'Listen to every readback. If a pilot drops a hold short or names the wrong runway, say "negative" (N) at once.',
  },
};

export interface Lesson {
  rule: PenaltyRule;
  title: string;
  tip: string;
  count: number;
  points: number;
}

/** Penalties grouped by rule, worst total first. */
export function debrief(events: ScoreEvent[]): Lesson[] {
  const by = new Map<PenaltyRule, Lesson>();
  for (const e of events) {
    if (e.points >= 0 || !e.rule) continue;
    const l = by.get(e.rule) ?? { rule: e.rule, ...LESSONS[e.rule], count: 0, points: 0 };
    l.count++;
    l.points += e.points;
    by.set(e.rule, l);
  }
  return [...by.values()].sort((a, b) => a.points - b.points);
}
