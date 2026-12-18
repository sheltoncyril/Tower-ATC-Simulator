/**
 * The beginner's guide: plain-language help for someone who has never seen a control tower.
 *
 * One tabbed dialog (keyboard: Left / Right or Up / Down move between pages, Home / End jump)
 * opened from the Guide button, the ? key, the map key button, the strip bay's key link, the
 * weather box's Decode button, the tutorial box and the menu. Content lives here as data so it
 * can be tested (every instruction and every strip code has an explanation) and reused.
 */
import { COMMAND_KEYS, COMMAND_LABELS, type CommandKind } from '../sim/game';
import { MAP_COLORS as C } from './renderer';

export type GuideTab = 'start' | 'map' | 'strips' | 'instructions' | 'weather' | 'words' | 'scoring' | 'keys';

export const GUIDE_TABS: readonly { id: GuideTab; label: string }[] = [
  { id: 'start', label: 'Start here' },
  { id: 'map', label: 'Map key' },
  { id: 'strips', label: 'Flight strips' },
  { id: 'instructions', label: 'Instructions' },
  { id: 'weather', label: 'Weather box' },
  { id: 'words', label: 'Words and abbreviations' },
  { id: 'scoring', label: 'Points and penalties' },
  { id: 'keys', label: 'Keyboard' },
];

/** What the guide needs to know about the shift it is opened from (or none, from the menu). */
export interface GuideContext {
  /** ICAO (non-US) phraseology and rules. */
  icao: boolean;
  /** Landing and departure runway names, for the examples. */
  arr: string;
  dep: string;
  /** The current METAR, decoded on the weather page. */
  metar?: string;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

// ---------------------------------------------------------------------------
// Instructions in plain English
// ---------------------------------------------------------------------------

/** What each instruction does and when to use it, for someone new. Shown in the guide and as button tooltips. */
export const COMMAND_HELP: Record<CommandKind, string> = {
  clearLand: 'Lets an arriving aircraft land. Give it once you are sure the runway will be free when it gets there. Without it the pilot gives up and goes around at about 1 mile out (closer to the runway outside the US).',
  goAround: 'Tells an arrival to abandon the landing, climb away and come back for another try. Use it when the runway will not be clear in time. It costs time, but it is always safe.',
  taxi: 'Sends an aircraft along the taxiways: a departure to the waiting point beside its runway, an arrival to its gate. It stops by itself at every hold line before a runway.',
  holdPosition: 'Stop where you are, now. Use it to stop two aircraft on the taxiways from meeting.',
  continueTaxi: 'Cancels a stop you gave earlier and lets the aircraft carry on along its route.',
  cross: 'Lets a taxiing aircraft that is waiting at a hold line drive across a runway. Only when nobody is landing or taking off on that runway.',
  lineUp: 'The departure drives onto the runway and waits there, lined up, for its takeoff clearance. It saves time, but never leave it there long with an arrival coming.',
  lineUpBehind: 'Outside the US: line up, but only after a named aircraft (landing, or already cleared for takeoff) has passed. The pilot must be able to see that traffic. One aircraft that is just lined up and waiting is not a condition: clear it for takeoff first.',
  clearTakeoff: 'Lets the departure take off. Only when the runway ahead is clear and any wake timer on its strip has run out.',
  cancelTakeoff: 'Stops a departure: before it starts rolling, or in a real emergency during the roll. Stopping a fast aircraft is risky, so use it only to prevent a collision.',
  alertFire: 'Calls the airport fire and rescue crews to an aircraft that has stopped on the runway after an emergency.',
  correctReadback: 'Pilots repeat every instruction back. If one gets it wrong (the wrong runway, or forgets to stop at a hold line), say "negative" and give it again.',
  holdShortOf: 'Stop before a named taxiway on the route, for example to let other traffic pass in front.',
  follow: 'Fall in behind an aircraft going your way (already ahead of you, or joining your route) and keep a safe gap. Not for traffic crossing your route or coming toward you.',
  giveWay: 'Outside the US: stop short of where your route meets a named aircraft (crossing, joining, or coming toward you), let it pass, then carry on.',
  behind: 'US: stop short of where your route meets a named aircraft (crossing, joining, or coming toward you), let it pass, then carry on behind it.',
  expedite: 'Taxi faster. Use it when someone else is waiting for this aircraft to get out of the way.',
  continueApproach: 'Tells an arrival you know it is there and will clear it to land later. It still goes around if the clearance never comes.',
  exitVia: 'Asks an arrival to turn off the runway at a particular exit. Left and Right arrow keys pick the exit.',
  pushback: 'Lets an aircraft at a gate be pushed backwards by a tug onto the taxiway. Check that nobody is taxiing behind it first.',
  pushbackBehind: 'Push back, but only once the named aircraft has passed behind the gate.',
  opsEnter: 'Lets the airport operations vehicle drive onto the runway to inspect it. The runway is closed while it is there.',
  opsHold: 'Keeps the operations vehicle waiting short of the runway.',
  opsVacate: 'Tells the operations vehicle to leave the runway so it can be used again.',
};

/** Button tooltip: the label, its key, and what it means. */
export function commandTitle(k: CommandKind, label = COMMAND_LABELS[k]): string {
  return `${label} (${COMMAND_KEYS[k]}). ${COMMAND_HELP[k]}`;
}

// ---------------------------------------------------------------------------
// Strip and data tag codes
// ---------------------------------------------------------------------------

/**
 * Every short status word on a strip or a data tag (renderer.shortStatus and the tag lines),
 * with what it means. "27" and "B3" stand for whatever runway or taxiway is shown.
 */
export const STATUS_CODES: readonly { code: string; meaning: string }[] = [
  { code: 'GATE', meaning: 'Parked at its gate, not ready yet.' },
  { code: 'REQ PUSH', meaning: 'Asking to be pushed back from the gate. Give pushback (P).' },
  { code: 'PUSH', meaning: 'Being pushed back by a tug.' },
  { code: 'PUSH HOLD', meaning: 'Told to wait at the gate before pushing.' },
  { code: 'START', meaning: 'Starting engines after the push.' },
  { code: 'RDY TAXI', meaning: 'Ready to taxi. Give it a taxi instruction (T).' },
  { code: 'TAXI', meaning: 'Taxiing along its route.' },
  { code: 'TAXI EXP', meaning: 'Taxiing faster because you asked it to expedite.' },
  { code: 'HOLD', meaning: 'Stopped because you told it to hold position.' },
  { code: 'HS 27', meaning: 'Holding short: stopped at the hold line before runway 27 (or taxiway B3) and waiting for you.' },
  { code: 'FOLLOW', meaning: 'Waiting behind the aircraft you told it to follow.' },
  { code: 'GIVE WAY', meaning: 'Waiting for the aircraft it must give way to (or stay behind).' },
  { code: 'HEAD-ON', meaning: 'Nose to nose with another aircraft on a taxiway. Move one of them.' },
  { code: 'RDY 27', meaning: 'At the end of runway 27, ready to go. Line it up (U) or clear it for takeoff (K).' },
  { code: 'LINE UP', meaning: 'Moving onto the runway.' },
  { code: 'LUAW 27', meaning: 'Line up and wait: on runway 27, waiting for takeoff clearance.' },
  { code: 'CLRD T/O', meaning: 'Cleared for takeoff.' },
  { code: 'T/O 140kt', meaning: 'Taking off, at this speed.' },
  { code: 'NO CLNC 3.2NM', meaning: 'Arrival with no landing clearance yet, 3.2 nautical miles from the runway.' },
  { code: 'CLRD LAND 27', meaning: 'Arrival cleared to land on runway 27.' },
  { code: 'ROLL 90kt', meaning: 'Just landed, slowing down on the runway.' },
  { code: 'X B3', meaning: 'The exit (taxiway B3) you asked it to leave the runway by.' },
  { code: 'CLR RWY', meaning: 'Clear of the runway: it has turned off and stopped. Taxi it to its gate (T).' },
  { code: 'ON RWY', meaning: 'Stopped on a runway. Get it off before anyone uses that runway.' },
  { code: 'RTO', meaning: 'Rejected takeoff: the pilot aborted the takeoff. It may need the fire crews.' },
  { code: 'STOPPED', meaning: 'Stopped after a problem.' },
  { code: 'PARKED', meaning: 'At its gate. Flight done.' },
  { code: 'FUEL 300s', meaning: 'Emergency: about this many seconds of fuel left. Land it first.' },
];

/** The parts of a strip, in the order they appear. */
const STRIP_PARTS: readonly { part: string; meaning: string }[] = [
  { part: 'Colour bar', meaning: 'Blue: an arrival (coming to land here). Amber: a departure (leaving). Red: an emergency.' },
  { part: 'AAL1631', meaning: 'The callsign: airline code and flight number. On the radio it is said "American 1631". Click it to select the aircraft.' },
  { part: 'B738/M', meaning: 'Aircraft type (B738 is a Boeing 737-800) and its wake turbulence class: M medium, H heavy (big jets), J super (the A380). Bigger aircraft leave stronger turbulence behind them.' },
  { part: 'ACTION', meaning: 'This flight is waiting for an instruction from you. Deal with these first.' },
  { part: '27', meaning: 'The runway it will land on or take off from.' },
  { part: 'MAYDAY / PAN PAN', meaning: 'An emergency (MAYDAY) or an urgent problem (PAN PAN). Give it priority and keep the runway clear for it.' },
  { part: 'WAKE 1:30', meaning: 'Wake turbulence timer: the time still to wait before this departure may take off behind a big jet.' },
  { part: 'Status line', meaning: 'What it is doing now, in words. The codes are explained below.' },
  { part: '012 · 142kt', meaning: 'For aircraft in the air: altitude in hundreds of feet (012 is 1,200 ft) and speed in knots.' },
  { part: '45s', meaning: 'How long it has been waiting for you. It turns red after 90 seconds, and long waits cost points.' },
  { part: 'Buttons', meaning: 'The instructions it can take right now. Hover one (or read the Instructions page) to see what it does.' },
];

// ---------------------------------------------------------------------------
// Glossary
// ---------------------------------------------------------------------------

export const GLOSSARY: readonly { term: string; meaning: string }[] = [
  { term: 'ATC', meaning: 'Air traffic control. You are the tower controller: you own the runways and, here, the taxiways too.' },
  { term: 'Tower (TWR)', meaning: 'The controller for the runways: landings, takeoffs and runway crossings. The number by the radio box is its frequency.' },
  { term: 'Ground (GND)', meaning: 'The controller for the taxiways. In multiplayer one player can be Ground.' },
  { term: 'Callsign', meaning: 'The name of a flight on the radio: airline plus flight number, like "Southwest 123" (SWA123).' },
  { term: 'Runway', meaning: 'The long strip used to land and take off. Its number is its direction divided by ten: runway 27 points at 270 degrees, west. The other end of the same strip is runway 09.' },
  { term: 'Threshold', meaning: 'The start of the usable runway, where arrivals touch down. The runway number is painted there.' },
  { term: 'Taxiway', meaning: 'The roads aircraft drive on between gates and runways. Each has a letter or letter and number, like B or B3.' },
  { term: 'Hold line / holding point', meaning: 'The double yellow line before a runway. Aircraft must stop there and wait until you clear them onto or across the runway.' },
  { term: 'Hold short', meaning: 'Stop at the hold line (or before a taxiway) and do not go further.' },
  { term: 'Final (approach)', meaning: 'The last straight part of a landing, lined up with the runway. Shown as a dashed line with a dot every mile.' },
  { term: 'Go around', meaning: 'An abandoned landing: the aircraft climbs away and comes round again.' },
  { term: 'LUAW', meaning: 'Line up and wait: on the runway, waiting for takeoff clearance. Outside the US just "line up".' },
  { term: 'Vacate', meaning: 'Leave the runway.' },
  { term: 'Readback', meaning: 'The pilot repeating your instruction to show it was understood. Correct a wrong one with "negative".' },
  { term: 'Separation', meaning: 'The safe gap between two aircraft. Loss of separation costs points; two aircraft on one runway at once ends the shift.' },
  { term: 'Runway incursion', meaning: 'Someone on a runway who should not be there. The most dangerous mistake in a tower.' },
  { term: 'Wake turbulence', meaning: 'Spinning air left behind a large aircraft. Lighter aircraft must wait (2 minutes behind a heavy, 3 behind an A380) before taking off behind one.' },
  { term: 'Heavy / Super', meaning: 'Large jets (H) and the A380 (J). Pilots of heavies add "heavy" to their callsign.' },
  { term: 'Pushback', meaning: 'A tug pushing an aircraft backwards out of a nose-in gate.' },
  { term: 'Gate / stand', meaning: 'A parking spot at the terminal.' },
  { term: 'Apron / ramp', meaning: 'The paved area around the gates.' },
  { term: 'Intersection departure', meaning: 'Taking off from a taxiway part-way along the runway instead of from the very end.' },
  { term: 'NM', meaning: 'Nautical mile, 1.85 km. Distances in aviation are in nautical miles.' },
  { term: 'kt', meaning: 'Knots: nautical miles per hour. 140 kt is about 260 km/h.' },
  { term: 'MAYDAY', meaning: 'Distress: an aircraft in serious danger (engine fire, fuel running out). It has priority over everything.' },
  { term: 'PAN PAN', meaning: 'Urgency: a problem that needs priority but is not yet a distress (a sick passenger, a bird strike).' },
  { term: 'RTO', meaning: 'Rejected takeoff: the pilot braked to a stop during the takeoff run.' },
  { term: 'ATIS', meaning: 'A recorded broadcast of the current weather and runways. Each update gets the next letter (Alpha, Bravo...).' },
  { term: 'METAR', meaning: 'The coded weather report. Press Decode on the weather box to read it in plain words.' },
  { term: 'NOTAM', meaning: 'A notice to pilots, here a taxiway or runway that is closed.' },
  { term: 'LVP', meaning: 'Low visibility procedures: fog. Expect more spacing and slower traffic.' },
  { term: 'FAA / ICAO', meaning: 'US rules and wording (FAA) or the international ones used elsewhere (ICAO). The game follows the right set for each airport.' },
];

// ---------------------------------------------------------------------------
// METAR decoding
// ---------------------------------------------------------------------------

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const compass = (deg: number) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

const WEATHER: Record<string, string> = {
  RA: 'rain',
  SHRA: 'rain showers',
  TSRA: 'thunderstorm with rain',
  BR: 'mist',
  FG: 'fog',
  HZ: 'haze',
  DU: 'dust',
  SA: 'sand',
  BLSA: 'blowing sand',
};

const CLOUD: Record<string, string> = { FEW: 'a few clouds', SCT: 'scattered cloud', BKN: 'broken cloud (mostly covered)', OVC: 'overcast (fully covered)' };

const temp = (t: string) => (t.startsWith('M') ? -Number(t.slice(1)) : Number(t));

/**
 * Splits a METAR, as the game writes it (weather.ts), into groups with a plain-language meaning.
 * Unknown groups are kept with an empty meaning rather than dropped.
 */
export function decodeMetar(metar: string): { code: string; meaning: string }[] {
  const raw = metar.trim().split(/\s+/).filter(Boolean);
  // "1 1/2SM" is one visibility group written as two words.
  const tokens: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (/^\d$/.test(raw[i]) && /^\d\/\dSM$/.test(raw[i + 1] ?? '')) {
      tokens.push(`${raw[i]} ${raw[i + 1]}`);
      i++;
    } else tokens.push(raw[i]);
  }
  return tokens.map((code, i) => ({ code, meaning: meaningOf(code, i) }));
}

function meaningOf(t: string, i: number): string {
  if (i === 0 && /^[A-Z]{4}$/.test(t)) return `Airport code (${t}).`;
  let m = /^(\d{2})(\d{2})(\d{2})Z$/.exec(t);
  if (m) return `Observed on day ${Number(m[1])} of the month at ${m[2]}:${m[3]} UTC.`;
  if (t === '00000KT') return 'Calm: no wind.';
  m = /^(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?KT$/.exec(t);
  if (m) {
    const from = m[1] === 'VRB' ? 'Light wind from varying directions' : `Wind from ${Number(m[1])} degrees (the ${compass(Number(m[1]))})`;
    return `${from} at ${Number(m[2])} knots${m[3] ? `, gusting to ${Number(m[3])}` : ''}. Aircraft land and take off into the wind.`;
  }
  if (t === '10SM') return 'Visibility 10 statute miles or more: clear.';
  if (t === '9999') return 'Visibility 10 km or more: clear.';
  m = /^(?:(\d) )?(?:(\d+)|(\d)\/(\d))SM$/.exec(t);
  if (m) {
    const sm = (m[1] ? Number(m[1]) : 0) + (m[2] ? Number(m[2]) : 0) + (m[3] ? Number(m[3]) / Number(m[4]) : 0);
    return `Visibility ${sm} statute mile${sm === 1 ? '' : 's'} (about ${(sm * 1.609).toFixed(1)} km).`;
  }
  if (/^\d{4}$/.test(t)) return `Visibility ${Number(t)} metres.`;
  m = /^R(\d{2}[LCR]?)\/(\d+)(FT)?$/.exec(t);
  if (m) return `Runway visual range on runway ${m[1]}: pilots can see ${Number(m[2])} ${m[3] ? 'feet' : 'metres'} along it.`;
  m = /^([-+]?)(TS|SH)?([A-Z]{2})$/.exec(t);
  if (m && WEATHER[(m[2] ?? '') + m[3]]) {
    const what = WEATHER[(m[2] ?? '') + m[3]];
    return `${m[1] === '-' ? 'Light ' : m[1] === '+' ? 'Heavy ' : ''}${m[1] ? what : what[0].toUpperCase() + what.slice(1)}.`;
  }
  if (t === 'BLSA') return 'Blowing sand.';
  if (t === 'CLR' || t === 'SKC') return 'No cloud below 12,000 ft.';
  if (t === 'NSC') return 'No significant cloud.';
  if (t === 'CAVOK') return 'Ceiling and visibility OK: good weather.';
  m = /^(FEW|SCT|BKN|OVC)(\d{3})(CB)?$/.exec(t);
  if (m) return `${CLOUD[m[1]][0].toUpperCase()}${CLOUD[m[1]].slice(1)} at ${(Number(m[2]) * 100).toLocaleString('en-US')} ft${m[3] ? ', with thunderstorm clouds (CB)' : ''}.`;
  m = /^(M?\d{2})\/(M?\d{2})$/.exec(t);
  if (m) return `Temperature ${temp(m[1])} °C, dew point ${temp(m[2])} °C${temp(m[1]) - temp(m[2]) <= 2 ? ' (close together: fog or mist likely)' : ''}.`;
  m = /^A(\d{4})$/.exec(t);
  if (m) return `Air pressure ${(Number(m[1]) / 100).toFixed(2)} inches of mercury. Pilots set it so their altimeters read the right height.`;
  m = /^Q(\d{3,4})$/.exec(t);
  if (m) return `Air pressure ${Number(m[1])} hectopascals (QNH). Pilots set it so their altimeters read the right height.`;
  return '';
}

// ---------------------------------------------------------------------------
// Penalties (also the menu's Penalties panel)
// ---------------------------------------------------------------------------

export function penaltiesHtml(): string {
  return `<table class="dtable">
    <tr><td>Go-around because an arrival had no landing clearance</td><td class="num">-150</td></tr>
    <tr><td>Runway not clear when the arrival reaches the threshold</td><td class="num">-200</td></tr>
    <tr><td>Loss of separation</td><td class="num">-250</td></tr>
    <tr><td>Wake turbulence: departing less than 2 min behind a heavy, 3 min behind an A380, one minute more from an intersection; in the UK a heavy also needs 4 NM behind a heavy (the strip shows a WAKE timer)</td><td class="num">-100</td></tr>
    <tr><td>Line up and wait over 90 s with an arrival close in</td><td class="num">-60</td></tr>
    <tr><td>Missing a wrong readback (pilots sometimes drop a hold short or read back the wrong runway: press <kbd>N</kbd> or say "negative" within 20 s)</td><td class="num">-120</td></tr>
  </table>
  <p>Long delays also eat into each flight's +100.</p>
  <p><b>Game over:</b> two aircraft on a runway (or intersection) during a takeoff or landing, a collision, a near mid-air, or an emergency aircraft running out of fuel.</p>`;
}

// ---------------------------------------------------------------------------
// Map key pictures (drawn with the map's own colours)
// ---------------------------------------------------------------------------

const PLANE = 'M0,-10 L1.2,-7.5 L1.2,-2 L9.5,2 L9.5,3.5 L1.2,1.5 L1,7 L3.8,9 L3.8,10 L0,9 L-3.8,10 L-3.8,9 L-1,7 L-1.2,1.5 L-9.5,3.5 L-9.5,2 L-1.2,-2 L-1.2,-7.5 Z';
const pic = (body: string) => `<svg class="gk-pic" viewBox="0 0 64 32" aria-hidden="true">${body}</svg>`;
const plane = (color: string, extra = '') => pic(`<g transform="translate(32 16) rotate(90)"><path d="${PLANE}" fill="${color}"/></g>${extra}`);

function mapKeyRows(): { pic: string; name: string; meaning: string }[] {
  return [
    { pic: plane(C.arrival), name: 'Arrival', meaning: 'An aircraft coming in to land here. Blue everywhere: map, strips and lists.' },
    { pic: plane(C.departure), name: 'Departure', meaning: 'An aircraft leaving: from its gate to the runway and away.' },
    { pic: plane(C.emergency), name: 'Emergency', meaning: 'Red and flashing: a MAYDAY or PAN PAN. Give it priority.' },
    { pic: plane(C.departure, `<circle cx="32" cy="16" r="13" fill="none" stroke="${C.selected}" stroke-width="1.5"/>`), name: 'Selected', meaning: 'The aircraft you have picked. Its instructions appear in a box beside it, and its planned route is drawn as a faint dashed line.' },
    {
      pic: pic(`<rect x="2" y="3" width="60" height="26" fill="rgba(10,13,15,0.9)"/><text x="5" y="13" fill="${C.arrival}" font-size="9" font-weight="700" font-family="monospace">AAL12</text><text x="5" y="24" fill="${C.taxiLine}" font-size="7.5" font-family="monospace">NO CLNC</text>`),
      name: 'Data tag',
      meaning: 'The label next to each aircraft: callsign; then altitude (hundreds of feet), speed, type; then for arrivals NO CLNC (no landing clearance yet, with miles to go) or CLRD LAND. Click it to select the aircraft.',
    },
    {
      pic: pic(`<rect x="2" y="9" width="60" height="14" fill="${C.runway}" stroke="${C.runwayEdge}" stroke-width="1"/><line x1="8" y1="16" x2="56" y2="16" stroke="white" stroke-width="1" stroke-dasharray="5 4"/>`),
      name: 'Runway',
      meaning: 'White outline with a dashed centre line and its number at each end. Its edge turns red-orange while an aircraft is on it, as a warning that it is in use.',
    },
    { pic: pic(`<line x1="2" y1="16" x2="62" y2="16" stroke="${C.taxiway}" stroke-width="8"/><line x1="2" y1="16" x2="62" y2="16" stroke="${C.taxiLine}" stroke-width="1"/><rect x="24" y="2" width="16" height="10" fill="#111"/><text x="32" y="10" fill="#f5d142" font-size="8" text-anchor="middle" font-family="sans-serif">B3</text>`), name: 'Taxiway', meaning: 'The roads between gates and runways, with a yellow centre line and their name in a yellow tag. Arrows mark one-way taxiways.' },
    { pic: pic(`<line x1="2" y1="16" x2="62" y2="16" stroke="${C.taxiway}" stroke-width="8"/><line x1="32" y1="6" x2="32" y2="26" stroke="${C.hold}" stroke-width="1.5"/><line x1="36" y1="6" x2="36" y2="26" stroke="${C.hold}" stroke-width="1.5"/>`), name: 'Hold line', meaning: 'Double yellow bars where a taxiway meets a runway. Aircraft stop here and wait until you clear them onto or across the runway.' },
    { pic: pic(`<line x1="2" y1="16" x2="62" y2="16" stroke="${C.final}" stroke-dasharray="6 6"/><circle cx="16" cy="16" r="2.5" fill="${C.arrival}"/><circle cx="40" cy="16" r="1.8" fill="${C.arrival}"/>`), name: 'Final approach', meaning: 'The dashed line off the end of the landing runway that arrivals fly down. A dot marks every nautical mile; the bigger dot is 1 mile, where pilots go around without a landing clearance.' },
    { pic: pic(`<line x1="2" y1="16" x2="62" y2="16" stroke="${C.closed}" stroke-width="2" stroke-dasharray="4 3"/><path d="M26 10l12 12M38 10l-12 12" stroke="${C.closed}" stroke-width="2"/>`), name: 'Closed', meaning: 'Red dashes and an X: a taxiway (or runway) closed by a NOTAM or an inspection. Nobody can use it.' },
    { pic: pic(`<rect x="10" y="6" width="44" height="20" fill="${C.apron}"/><rect x="26" y="10" width="12" height="12" fill="none" stroke="#56616d"/>`), name: 'Gate', meaning: 'Small squares at the terminal: parking spots. Departures start here and arrivals park here.' },
    { pic: pic(`<path d="M44 16 L28 8 L28 24 Z" fill="${C.arrival}"/>`), name: 'Edge arrow', meaning: 'An aircraft off the edge of the screen, with its distance. Its strip or the inbound list takes you to it; Home brings you back to the airport.' },
    { pic: pic(`<rect x="28" y="10" width="8" height="14" fill="${C.vehicle}"/><circle cx="32" cy="17" r="10" fill="${C.vehicle}" opacity="0.3"/>`), name: 'Vehicle', meaning: 'The airport operations car (OPS 1). It asks to drive onto a runway to check it; the runway is closed while it is there.' },
    { pic: pic(`<circle cx="32" cy="14" r="4" fill="#d0d8e0"/><text x="32" y="28" fill="${C.label}" font-size="8" text-anchor="middle" font-family="sans-serif">TWR</text>`), name: 'Tower', meaning: 'Where you are sitting.' },
    { pic: pic(`<text x="32" y="20" fill="#ff6b6b" font-size="12" font-weight="700" text-anchor="middle" font-family="sans-serif">-150</text>`), name: 'Score pop-up', meaning: 'Points gained (green) or lost (red), shown where it happened.' },
  ];
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

const kbd = (k: string) => `<kbd>${k}</kbd>`;

function startPage(ctx: GuideContext): string {
  return `
    <p class="g-lede">You are the controller in an airport's control tower. Pilots may not land, take off, or drive onto or across a runway until you say so. Your job is to keep them apart and keep them moving.</p>
    <h3>An arriving flight</h3>
    <ol class="g-steps">
      <li>It appears on <b>final approach</b>: lined up with the runway, a few miles out, shown in <span class="g-arr">blue</span>.</li>
      <li>When the runway will be free, give <b>Cleared to land</b> ${kbd('L')}. If you don't, it goes around at about 1 mile.</li>
      <li>It lands, slows down, turns off and stops just past the hold line. Its strip says <code>CLR RWY</code>.</li>
      <li>Give <b>Taxi</b> ${kbd('T')}. It drives to its gate and the flight is done: +100 points.</li>
    </ol>
    <h3>A departing flight</h3>
    <ol class="g-steps">
      <li>It waits at a gate, shown in <span class="g-dep">amber</span>. On harder shifts it first asks to <b>push back</b> ${kbd('P')}.</li>
      <li>Give <b>Taxi</b> ${kbd('T')}. It drives to the runway and stops at the hold line. Its strip says <code>RDY ${esc(ctx.dep)}</code>.</li>
      <li>When nobody is landing or taking off: <b>Line up and wait</b> ${kbd('U')} (it rolls onto the runway and waits), then <b>Cleared for takeoff</b> ${kbd('K')}.</li>
      <li>It takes off and leaves your frequency: +100 points.</li>
    </ol>
    <h3>The one rule that matters most</h3>
    <p>Only <b>one aircraft at a time</b> on a runway while someone is landing or taking off on it. Don't line up or cross while an arrival is about to land, and don't clear an arrival to land while someone is still on the runway. Two aircraft on a runway ends the shift.</p>
    <h3>Three ways to give an instruction</h3>
    <ul class="g-list">
      <li><b>Click</b> an aircraft, its tag or its strip, then a button. Hover any button to see what it does.</li>
      <li><b>Keyboard</b>: ${kbd('↓')} ${kbd('↑')} pick an aircraft, then its letter (shown on each button). See the Keyboard page.</li>
      <li><b>Type</b> what a real controller would say in the radio box: <code>SWA123 runway ${esc(ctx.arr)} cleared to land</code>. Suggestions appear as you type.</li>
    </ul>
    <h3>Getting stuck?</h3>
    <ul class="g-list">
      <li>Strips marked <span class="g-act">Action</span> are waiting for you. Work from the top.</li>
      <li>Pause any time with ${kbd('Space')}. Nothing moves while this guide is open.</li>
      <li>The <b>Map key</b> button by the zoom controls, the <b>What do these mean?</b> link under the strips and <b>Decode</b> on the weather box open the matching page here. ${kbd('?')} opens this guide.</li>
      <li>Start with the <b>Tutorial</b> shift: it walks you through each step.</li>
    </ul>`;
}

function mapPage(): string {
  return `<p class="g-lede">The map is the airport seen from above, north up. Scroll or pinch to zoom, drag to move, ${kbd('Home')} to come back. The small radar in the corner shows the airspace around it.</p>
    <dl class="g-key">${mapKeyRows()
      .map((r) => `<div class="gk-row">${r.pic}<dt>${r.name}</dt><dd>${r.meaning}</dd></div>`)
      .join('')}</dl>
    <h3>Inbound list</h3>
    <p>The buttons at the bottom left of the map list arrivals on final, nearest first, with miles to the runway. A <span class="g-warn">yellow</span> dot means no landing clearance yet; <span class="g-ok">green</span> means cleared. Click one to jump to it.</p>`;
}

function stripsPage(): string {
  const mock = `<div class="strip arrival needs g-mock" aria-hidden="true">
      <div class="s-row"><span class="s-cs">AAL1631</span><span class="s-type">B738/M</span><span class="s-act">Action</span><span class="s-rwy">27</span></div>
      <div class="s-row s-sub"><span>Final 27, 3.5 NM</span><span class="s-info">012 · 142kt · <span>45s</span></span></div>
      <div class="s-cmds"><span class="btn cmd sm">Cleared to land 27</span><span class="btn cmd sm">Continue</span><span class="btn cmd sm">Go around</span></div>
    </div>`;
  return `<p class="g-lede">Every flight you control has a strip in the bay on the right, like the paper strips real controllers use. Strips are grouped: arrivals in the air, aircraft on the ground, departures in the air.</p>
    ${mock}
    <dl class="g-defs">${STRIP_PARTS.map((p) => `<dt>${esc(p.part)}</dt><dd>${esc(p.meaning)}</dd>`).join('')}</dl>
    <h3>Status codes</h3>
    <p>The short words on strips and data tags. Numbers stand for whatever runway, taxiway, speed or distance applies.</p>
    <dl class="g-defs g-codes">${STATUS_CODES.map((s) => `<dt><code>${esc(s.code)}</code></dt><dd>${esc(s.meaning)}</dd>`).join('')}</dl>`;
}

function instructionsPage(ctx: GuideContext): string {
  const kinds = (Object.keys(COMMAND_LABELS) as CommandKind[]).filter((k) => k !== (ctx.icao ? 'behind' : 'giveWay') && !(k === 'lineUpBehind' && !ctx.icao));
  const a = ctx.arr;
  const d = ctx.dep;
  return `<p class="g-lede">Only the instructions that make sense for an aircraft right now show on its strip and in its box. The letter is its key.</p>
    <table class="g-cmds">${kinds.map((k) => `<tr><td>${kbd(COMMAND_KEYS[k])}</td><th scope="row">${esc(COMMAND_LABELS[k])}</th><td>${esc(COMMAND_HELP[k])}</td></tr>`).join('')}</table>
    <h3>Saying it on the radio</h3>
    <p>Start with the callsign (code like <code>SWA123</code> or spoken like <code>Southwest 123</code>), then the instruction. Numbers can be digits or words ("two seven"). Short forms work: <code>ctl</code> (cleared to land), <code>cto</code> (cleared for takeoff), <code>luaw</code> (line up and wait), <code>ga</code> (go around).</p>
    <ul class="g-list g-examples">
      <li><code>${ctx.icao ? `BAW123 wind 250 degrees 10 knots runway ${a} cleared to land` : `SWA123 runway ${a} cleared to land`}</code></li>
      <li><code>SWA123 taxi to the gate</code></li>
      <li><code>DAL45 runway ${d} taxi</code></li>
      <li><code>DAL45 cross runway …</code></li>
      <li><code>DAL45 runway ${d} line up and wait</code></li>
      ${ctx.icao ? `<li><code>DAL45 behind the landing UAL9, runway ${d} line up and wait behind</code> (only with the traffic in sight, and it must be the first to pass)</li>` : ''}
      <li><code>DAL45 runway ${d} cleared for takeoff</code></li>
      <li><code>UAL9 go around</code> · <code>UAL9 hold position</code> · <code>${ctx.icao ? 'UAL9 taxi to holding point (resume)' : 'UAL9 continue taxiing'}</code></li>
      <li><code>DAL45 ${ctx.icao ? `taxi to holding point runway ${d} via K, hold short of Z` : `runway ${d} taxi via B, hold short of B3`}</code> · <code>DAL45 hold short of B3</code></li>
      <li><code>DAL45 follow UAL9</code> · <code>${ctx.icao ? 'DAL45 give way to UAL9' : 'DAL45 behind UAL9'}</code> · <code>${ctx.icao ? 'DAL45 expedite taxi' : 'DAL45 taxi without delay'}</code></li>
    </ul>`;
}

function weatherPage(ctx: GuideContext): string {
  const decoded = ctx.metar
    ? `<h3>Right now</h3><p class="g-metar"><code>${esc(ctx.metar)}</code></p>
      <dl class="g-defs g-codes">${decodeMetar(ctx.metar)
        .map((g) => `<dt><code>${esc(g.code)}</code></dt><dd>${esc(g.meaning || 'Not decoded.')}</dd>`)
        .join('')}</dl>`
    : '<p>Open this page during a shift to see the current report decoded.</p>';
  return `<p class="g-lede">The box at the top left of the map is the weather and runway plan, as a tower would see it.</p>
    <dl class="g-defs">
      <dt>Letter in a box</dt><dd>The current ATIS information letter. It moves on (A, B, C...) whenever the weather or runways change.</dd>
      <dt>Coded line</dt><dd>The METAR weather report, decoded below.</dd>
      <dt>Wind 270/7</dt><dd>The wind right now: from 270 degrees at 7 knots. <code>G</code> adds gusts.</dd>
      <dt>27 head 7 · x 1L</dt><dd>How that wind hits each runway in use: headwind (good: aircraft land and take off into the wind), tailwind (bad above 5 knots: the runway may need to change), and crosswind (x) from the left or right.</dd>
      <dt>Land 27 · Depart 27</dt><dd>Which runways arrivals and departures are using.</dd>
      <dt>Yellow and red tags</dt><dd>Closures and changes: a closed taxiway, a runway inspection, a planned runway change, low visibility (LVP), a wet runway.</dd>
    </dl>
    ${decoded}`;
}

function wordsPage(): string {
  return `<p class="g-lede">Aviation has a word for everything. These are the ones you will meet in the game.</p>
    <dl class="g-defs">${GLOSSARY.map((g) => `<dt>${esc(g.term)}</dt><dd>${esc(g.meaning)}</dd>`).join('')}</dl>`;
}

function scoringPage(): string {
  return `<p class="g-lede">Every flight you handle well earns up to +100. Mistakes cost points, and a serious one ends the shift.</p>
    ${penaltiesHtml()}
    <p>After a shift, the debrief explains each penalty, and the replay shows the last moments again.</p>`;
}

function keysPage(): string {
  const rows: [string, string][] = [
    [`${kbd('↓')} ${kbd('↑')} or ${kbd(']')} ${kbd('[')}`, 'Next / previous aircraft'],
    ['Letter keys', 'Give that instruction to the selected aircraft (the letter is on each button)'],
    [`${kbd('←')} ${kbd('→')}`, `Pick the exit for ${kbd('R')} (arrivals) or the intersection for ${kbd('T')} (departures)`],
    [`${kbd('Shift')} + ${kbd('←')} ${kbd('→')}`, 'Pick the taxi route, an emergency\'s landing runway, or after a runway change the runway to re-taxi to'],
    [kbd('Enter'), `Type on the radio (suggestions: ${kbd('↑')} ${kbd('↓')} pick, ${kbd('Tab')} fill in, ${kbd('Enter')} send)`],
    [kbd('Esc'), 'Deselect, or close a dialog'],
    [kbd('Space'), 'Pause / resume'],
    [`${kbd('1')}-${kbd('4')}`, 'Simulation speed'],
    [`${kbd('+')} ${kbd('-')}`, 'Zoom'],
    [`${kbd(',')} ${kbd('.')}`, 'Volume down / up (the speaker button in the top bar has the slider)'],
    [`${kbd('Shift')} + ${kbd('M')}`, 'Mute / unmute'],
    [`${kbd('Shift')} + ${kbd('A')}`, 'Autoplay: the bot runs the tower while you watch, press again to take over (the shift then does not count for best scores)'],
    [kbd('Home'), 'Back to the airport'],
    [`${kbd('PgUp')} ${kbd('PgDn')} ${kbd('End')}`, 'Scroll the radio log, back to the latest'],
    [kbd('?'), 'This guide'],
    [kbd('I'), 'Game info (version, connection, diagnostics)'],
    [kbd('V'), 'Speak an instruction (where the browser supports it)'],
    [kbd('Tab'), 'Move between buttons and fields'],
  ];
  return `<table class="g-cmds g-keys">${rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table>
    <p>In this guide: ${kbd('←')} ${kbd('→')} move between pages, ${kbd('Esc')} closes it.</p>`;
}

const PAGES: Record<GuideTab, (ctx: GuideContext) => string> = {
  start: startPage,
  map: mapPage,
  strips: stripsPage,
  instructions: instructionsPage,
  weather: weatherPage,
  words: wordsPage,
  scoring: scoringPage,
  keys: keysPage,
};

/** The guide's markup: a heading, a tab list and one panel per page (only `tab` visible). */
export function guideHtml(ctx: GuideContext, tab: GuideTab = 'start'): string {
  return `<h2>Beginner's guide</h2>
    <div class="g-wrap">
      <div class="g-tabs" role="tablist" aria-label="Guide pages" aria-orientation="vertical">
        ${GUIDE_TABS.map((t) => `<button type="button" role="tab" id="gt-${t.id}" aria-controls="gp-${t.id}" aria-selected="${t.id === tab}" tabindex="${t.id === tab ? 0 : -1}" data-gtab="${t.id}">${t.label}</button>`).join('')}
      </div>
      ${GUIDE_TABS.map((t) => `<section class="g-panel${t.id === tab ? '' : ' hidden'}" role="tabpanel" id="gp-${t.id}" aria-labelledby="gt-${t.id}" tabindex="0">${PAGES[t.id](ctx)}</section>`).join('')}
    </div>`;
}

/** Tab switching by click and by keyboard (arrows, Home, End), as the WAI-ARIA tabs pattern. */
export function wireGuide(card: HTMLElement): void {
  const tabs = [...card.querySelectorAll<HTMLButtonElement>('[role=tab][data-gtab]')];
  const show = (i: number, focus: boolean) => {
    tabs.forEach((t, j) => {
      const on = i === j;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      card.querySelector(`#gp-${t.dataset.gtab}`)?.classList.toggle('hidden', !on);
    });
    if (focus) tabs[i].focus();
    card.querySelector(`#gp-${tabs[i].dataset.gtab}`)?.scrollTo?.(0, 0);
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => show(i, false));
    t.addEventListener('keydown', (e) => {
      const n = tabs.length;
      const next = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
      if (next < 0) return;
      e.preventDefault();
      e.stopPropagation();
      show(next, true);
    });
  });
}
