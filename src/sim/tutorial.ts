import type { Aircraft, Game, TutorialStep } from './game';

const first = (g: Game, pred: (a: Aircraft) => boolean) => g.aircraft.find(pred);

/**
 * Step-by-step introduction at San Diego (runway 27), written for someone who has never seen a
 * tower: every term is explained the first time it appears, and reading steps pause the clock.
 */
export function tutorialSteps(): TutorialStep[] {
  let arrival = '';
  let departure = '';
  let typed = '';
  return [
    {
      text:
        'Welcome to San Diego tower! You are the controller: no aircraft may land, take off, or drive onto or across the runway until you say so. Here there is one runway, 27 (it points west, 270 degrees). Scroll to zoom and drag to move the map. The clock is paused while you read. Press Next.',
      manual: true,
    },
    {
      text:
        'Reading the map: the long white strip is the runway. The grey lines with yellow names (B, B3...) are taxiways, the roads aircraft drive on. The double yellow bars are hold lines: aircraft stop there before the runway until you clear them. The dashed line off the right end is the final approach, with a dot every mile. Blue aircraft are arriving, amber ones are departing, red is an emergency. The Map key button (top right) explains every symbol.',
      manual: true,
      guide: 'map',
      onStart: (g) => {
        arrival = g.spawnArrival({ dist: 8000, force: true })!.callsign;
      },
    },
    {
      text:
        'An arrival has called you and its strip has appeared on the right: callsign, aircraft type, runway, what it is doing, and buttons for what you can tell it. "Action" means it is waiting for you. Hover any button to see what it does, or open the guide for every part of a strip.',
      manual: true,
      guide: 'strips',
    },
    {
      text: 'The runway is empty, so it is safe to land. Click the aircraft (or its strip) and choose "Cleared to land" (or press L). Pilots go around (abandon the landing and come back) if they reach 1 mile without a landing clearance.',
      guide: 'instructions',
      done: (g) => !!first(g, (a) => a.callsign === arrival && (a.landingCleared || a.phase !== 'final')),
    },
    {
      text: 'Cleared! Watch it land and slow down. It will turn off the runway at the first suitable exit and stop just past the hold line, so the runway is free again. The 2x and 4x buttons at the top speed time up.',
      done: (g) => !!first(g, (a) => a.callsign === arrival && a.phase === 'holding' && a.waitReason === 'vacated'),
    },
    {
      text: 'It has left the runway: its strip says CLR RWY (clear of the runway). Select it and choose "Taxi" (T) to send it along the taxiways to its gate.',
      guide: 'strips',
      done: (g) => !!first(g, (a) => a.callsign === arrival && (a.phase === 'taxi' || a.phase === 'parked')),
    },
    {
      text: 'A departure (amber) is ready at a gate. Select it and choose "Taxi". It will drive to the end of runway 27 and stop at the hold line there.',
      onStart: (g) => {
        departure = g.spawnDeparture({ heavy: false })!.callsign;
      },
      done: (g) => !!first(g, (a) => a.callsign === departure && a.phase !== 'holding'),
    },
    {
      text: 'While it taxis: the runway is the dangerous place. Never let an aircraft onto the runway while another one is landing or taking off on it. Wait for the departure to reach the hold line.',
      done: (g) => !!first(g, (a) => a.callsign === departure && a.phase === 'holding' && a.waitReason === 'holdingPoint'),
    },
    {
      text: 'It is holding short of runway 27 (stopped at the hold line), ready: its strip says RDY 27. Nobody is landing, so choose "Line up and wait" (U). It will roll onto the runway and wait there, pointing down the centre line.',
      done: (g) => !!first(g, (a) => a.callsign === departure && (a.phase === 'lined' || a.phase === 'takeoff' || a.phase === 'climb')),
    },
    {
      text: 'Now choose "Cleared for takeoff" (K). Once airborne it is handed to the departure controller automatically.',
      done: (g) => !g.aircraft.some((a) => a.callsign === departure && a.phase !== 'climb') || !!first(g, (a) => a.callsign === departure && a.phase === 'climb'),
    },
    {
      text: '',
      guide: 'instructions',
      onStart: (g) => {
        typed = g.spawnArrival({ dist: 9000, force: true })!.callsign;
        const s = g.tutorial[g.tutorialIndex];
        s.text = `You can also talk like a real controller. Click the radio box at the bottom (or press Enter) and type: "${typed} cleared to land runway 27" (or "${g.byCallsign(typed)!.spoken} runway two seven cleared to land") and press Enter. Suggestions appear as you type.`;
      },
      done: (g) => !!first(g, (a) => a.callsign === typed && (a.landingCleared || a.phase !== 'final')),
    },
    {
      text: 'Perfect readback (the pilot repeated your instruction back, as real pilots do). You lose points for go-arounds you cause, aircraft kept waiting, and aircraft getting too close. A serious incident, like two aircraft on the runway during a takeoff or landing, ends the shift at once. Taxi both arrivals to their gates to finish. The guide (? key) has everything else.',
      guide: 'scoring',
      done: (g) => g.completed >= 3,
    },
  ];
}
