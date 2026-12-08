import type { Aircraft, Game, TutorialStep } from './game';

const first = (g: Game, pred: (a: Aircraft) => boolean) => g.aircraft.find(pred);

/** Step-by-step introduction at San Diego (runway 27). */
export function tutorialSteps(): TutorialStep[] {
  let arrival = '';
  let departure = '';
  let typed = '';
  return [
    {
      text:
        'Welcome to San Diego tower! You control runway 27 and the taxiways. Arrivals fly in from the east (right) and land heading west; departures also take off heading west. Scroll to zoom, drag to pan. The panel on the right lists every flight as a "strip".',
      manual: true,
    },
    {
      text:
        'An arrival is on final approach. Click the aircraft (or its strip) and choose "Cleared to land" (shortcut L). Pilots will go around if they reach 1 mile without a landing clearance.',
      onStart: (g) => {
        arrival = g.spawnArrival({ dist: 7000, force: true })!.callsign;
      },
      done: (g) => !!first(g, (a) => a.callsign === arrival && (a.landingCleared || a.phase !== 'final')),
    },
    {
      text: 'Cleared! Watch it land and roll out. It will turn off the runway at the first suitable exit and stop at the hold line. You can speed time up with the 2x/4x buttons.',
      done: (g) => !!first(g, (a) => a.callsign === arrival && a.phase === 'holding' && a.waitReason === 'vacated'),
    },
    {
      text: 'It has vacated the runway. Select it and choose "Taxi" (shortcut T) to send it to its gate.',
      done: (g) => !!first(g, (a) => a.callsign === arrival && (a.phase === 'taxi' || a.phase === 'parked')),
    },
    {
      text: 'A departure is ready at a gate. Select it and choose "Taxi". It will taxi to the holding point for runway 27 and stop at the hold line.',
      onStart: (g) => {
        departure = g.spawnDeparture({ heavy: false })!.callsign;
      },
      done: (g) => !!first(g, (a) => a.callsign === departure && a.phase !== 'holding'),
    },
    {
      text: 'While it taxis: the runway is the dangerous place. Never let an aircraft onto the runway while another one is landing or taking off on it. Wait for the departure to reach the holding point.',
      done: (g) => !!first(g, (a) => a.callsign === departure && a.phase === 'holding' && a.waitReason === 'holdingPoint'),
    },
    {
      text: 'It is holding short of runway 27, ready. The runway is clear, so choose "Line up and wait" (U). It will enter the runway and stop on the centreline.',
      done: (g) => !!first(g, (a) => a.callsign === departure && (a.phase === 'lined' || a.phase === 'takeoff' || a.phase === 'climb')),
    },
    {
      text: 'Now choose "Cleared for takeoff" (K). Departures are handed to departure control automatically once they leave the area.',
      done: (g) => !g.aircraft.some((a) => a.callsign === departure && a.phase !== 'climb') || !!first(g, (a) => a.callsign === departure && a.phase === 'climb'),
    },
    {
      text: '',
      onStart: (g) => {
        typed = g.spawnArrival({ dist: 9000, force: true })!.callsign;
        const s = g.tutorial[g.tutorialIndex];
        s.text = `You can also talk like a real controller. Click the radio box at the bottom and type: "${typed} cleared to land runway 27" (or "${g.byCallsign(typed)!.spoken} runway two seven cleared to land") and press Enter.`;
      },
      done: (g) => !!first(g, (a) => a.callsign === typed && (a.landingCleared || a.phase !== 'final')),
    },
    {
      text: 'Perfect readback! Points are lost for bad calls: go-arounds you cause, aircraft waiting too long, and loss of separation. A serious incident (two aircraft on a runway during a takeoff or landing, or a collision) ends the shift immediately. Taxi both arrivals to their gates to finish.',
      done: (g) => g.completed >= 3,
    },
  ];
}
