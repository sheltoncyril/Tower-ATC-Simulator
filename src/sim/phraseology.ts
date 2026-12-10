import { AIRLINES } from './fleet';
import { type Command, type CommandKind, type Game, OPS_CALLSIGN } from './game';

/*
 * Text command parser. Accepts controller phraseology typed by the player, e.g.
 *   "SWA1234 cleared to land runway 27"
 *   "Southwest 1234, runway two seven, cleared for takeoff"
 *   "american 12 taxi"            "dal45 cross runway 22"
 * It is deliberately tolerant so a speech-to-text engine (e.g. a local Whisper model) can feed it
 * transcripts directly: spoken digits ("two seven", "niner"), filler words and punctuation are fine.
 */

const NUMBER_WORDS: Record<string, string> = {
  zero: '0', oh: '0', one: '1', wun: '1', two: '2', too: '2', to: '2', three: '3', tree: '3', four: '4', fower: '4', for: '4',
  five: '5', fife: '5', six: '6', seven: '7', eight: '8', ait: '8', nine: '9', niner: '9',
};

const SIDE_WORDS: Record<string, string> = { left: 'L', right: 'R', center: 'C', centre: 'C' };

/** Lower-case, strip punctuation, convert spoken digits to numerals and join adjacent digits. */
export function normalize(text: string): string[] {
  const raw = text
    .toLowerCase()
    .replace(/[.,;:!?'"()]/g, ' ')
    .replace(/-/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    let w = raw[i];
    // "to" / "for" are only digits when sandwiched between other digits.
    if ((w === 'to' || w === 'too' || w === 'for') && !(isDigitish(raw[i - 1]) && isDigitish(raw[i + 1]))) {
      out.push(w);
      continue;
    }
    if (NUMBER_WORDS[w] !== undefined) w = NUMBER_WORDS[w];
    const prevSingle = raw[i - 1] !== undefined && (NUMBER_WORDS[raw[i - 1]] !== undefined || /^\d$/.test(raw[i - 1]));
    if (/^\d$/.test(w) && out.length && /^\d+$/.test(out[out.length - 1]) && prevSingle && isDigitish(raw[i - 1])) {
      out[out.length - 1] += w;
      continue;
    }
    out.push(w);
  }
  return out;
}

function isDigitish(w: string | undefined): boolean {
  if (!w) return false;
  return /^\d+$/.test(w) || (NUMBER_WORDS[w] !== undefined && w !== 'to' && w !== 'for' && w !== 'too');
}

export type ParseResult = { ok: true; command: Command } | { ok: false; error: string };

const INTENTS: { kind: CommandKind; patterns: RegExp[] }[] = [
  { kind: 'correctReadback', patterns: [/\bnegative\b/, /\bverify (?:your )?readback\b/, /\bread ?back\b/] },
  // Crash alarm after a rejected takeoff: "fire services alerted", "emergency equipment is on the way".
  { kind: 'alertFire', patterns: [/\bfire (?:services?|crews?|trucks?|brigade|rescue)\b/, /\bcrash alarm\b/, /\bemergency (?:services|equipment|vehicles)\b/, /\b(?:arff|rffs)\b/] },
  { kind: 'cancelTakeoff', patterns: [/cancel (?:your )?take[ -]?off/, /stop immediately/, /abort/, /reject/] },
  // SERA App 1 1.4.4 b "PUSHBACK APPROVED" (US ramp wording "push back approved").
  // Conditional push: "behind the 737 passing behind, pushback approved behind" (condition first, Doc 4444 12.2.7 order).
  { kind: 'pushbackBehind', patterns: [/\b(?:behind|after)\b.*\bpush ?-?back\b/, /\bpush ?-?back\b.*\b(?:behind|after)\b/] },
  { kind: 'pushback', patterns: [/\bpush ?-?back\b/, /\bpush (?:approved|at your discretion)\b/] },
  { kind: 'clearTakeoff', patterns: [/clear(?:ed)? (?:for )?take[ -]?off/, /take ?off clear/] },
  { kind: 'clearLand', patterns: [/clear(?:ed)? (?:to )?land/, /clear(?:ed)? for (?:the )?landing/] },
  { kind: 'goAround', patterns: [/go ?around/, /missed approach/] },
  // ICAO conditional line-up (Doc 4444 12.2.7): "behind the landing A320, line up and wait behind".
  // The condition comes first ("behind the landing X") or the clearance ends with the reiteration
  // ("... line up and wait behind"). "Line up and wait, caution wake turbulence behind ..." is not one.
  {
    kind: 'lineUpBehind',
    patterns: [
      /\b(?:behind|after) (?:the )?(?:landing|departing|arriving)\b.*\bline ?up\b/,
      /\bline ?up(?: and wait)? behind$/,
    ],
  },
  { kind: 'lineUp', patterns: [/line ?up/, /position and hold/, /lineup/] },
  // Runway exits (FAA 3-10-9 a "TURN LEFT/RIGHT (taxiway)"; ICAO 1.4.20 c "EXPEDITE VACATING", e "TAKE FIRST LEFT").
  {
    kind: 'exitVia',
    patterns: [
      /\b(?:vacate|exit)(?: the)?(?: runway)?(?: \d+[lrc]?)? (?:via|at)\b/,
      /\bturn (?:left|right)\b/,
      /\b(?:take|turn) (?:the )?(?:first|second|third|fourth|1st|2nd|3rd|4th|next|convenient) (?:left|right)\b/,
    ],
  },
  // FAA 3-10-1 a "CONTINUE"; ICAO 12.3.4.15 d / SERA 1.4.15 d "CONTINUE APPROACH". Bare "continue" to an
  // aircraft on final is mapped in Game.issue.
  { kind: 'continueApproach', patterns: [/\bcontinue approach\b/, /\bcontinue,? (?:you are |you're )?number \d\b/, /\bnumber \d\b.*\bcontinue$/] },
  // Taxi sequencing (ICAO 1.4.7 t, x; FAA 3-7-2 FOLLOW / BEHIND). The sim maps give way <-> behind by region.
  { kind: 'giveWay', patterns: [/\bgiv(?:e|ing) way\b/] },
  { kind: 'behind', patterns: [/\bbehind\b/] },
  { kind: 'follow', patterns: [/\bfollow\b/] },
  // "Expedite taxi" / "taxi without delay" (FAA 3-7-2 ¶10, ICAO 1.4.7 aa). With "cross" see parseCommand.
  { kind: 'expedite', patterns: [/\bexpedite\b(?! cross)/, /\bwithout delay\b/] },
  { kind: 'continueTaxi', patterns: [/continue taxi/, /resume taxi/] },
  // A full taxi clearance may also mention a crossing ("taxi via B, cross runway 25R"): treat as taxi.
  { kind: 'taxi', patterns: [/^(?:\S+ )?(?:\S+ )?taxi\b/, /\btaxi (?:to|via|runway)\b/, /proceed to (?:the )?gate/] },
  { kind: 'cross', patterns: [/cross/] },
  { kind: 'holdPosition', patterns: [/hold (?:your )?position/, /hold short/, /^hold$/, /\bstop\b/] },
  { kind: 'continueTaxi', patterns: [/continue/] },
  { kind: 'taxi', patterns: [/taxi/] },
];

/** Every callsign mentioned in the transmission, in the order they are said (`at` = word index). */
function findCallsigns(words: string[], game: Game): { callsign: string; used: number; at: number }[] {
  const joined = words.join(' ');
  const hits: { callsign: string; used: number; at: number }[] = [];
  for (const ac of game.aircraft) {
    const cs = ac.callsign.toLowerCase(); // e.g. swa1234
    const prefix = cs.replace(/\d+$/, '');
    const num = cs.slice(prefix.length);
    const tel = AIRLINES[prefix.toUpperCase()]?.tel.toLowerCase();
    const candidates = [cs, `${prefix} ${num}`];
    if (tel) candidates.push(`${tel} ${num}`, `${tel}${num}`);
    for (const c of candidates) {
      const m = new RegExp(`(^|\\s)${c.replace(/\s+/g, '\\s+')}(\\s|$)`).exec(joined);
      if (m) {
        const at = joined.slice(0, m.index + m[1].length).split(' ').filter(Boolean).length;
        hits.push({ callsign: ac.callsign, used: c.split(' ').length, at });
        break;
      }
    }
  }
  return hits.sort((p, q) => p.at - q.at);
}

/** Find which aircraft the transmission is addressed to: the first callsign said. */
function findCallsign(words: string[], game: Game, before = Infinity): { callsign: string; used: number } | null {
  const first = findCallsigns(words, game).find((h) => h.at < before);
  if (first) return first;
  // Partial: flight number only, when unique and among the first words (never a runway number).
  const nums = words.slice(0, 2).filter((w, i) => /^\d{1,4}$/.test(w) && words[i - 1] !== 'runway');
  for (const n of nums) {
    const hits = game.aircraft.filter((a) => a.callsign.replace(/^[A-Z]+/, '') === n);
    if (hits.length === 1) return { callsign: hits[0].callsign, used: 1 };
  }
  return null;
}

const TELEPHONY = new Set(Object.values(AIRLINES).map((a) => a.tel.toLowerCase()));

/** A callsign-like start of a transmission ("BAW999", "Speedbird 12", "EZY 12") that matched no aircraft. */
export function unknownCallsign(words: string[]): string | null {
  const [w0, w1] = words;
  if (!w0) return null;
  if (/^[a-z]{3}\d{1,4}[a-z]?$/.test(w0)) return w0.toUpperCase();
  if ((TELEPHONY.has(w0) || (/^[a-z]{3}$/.test(w0) && AIRLINES[w0.toUpperCase()])) && /^\d{1,4}[a-z]?$/.test(w1 ?? '')) return `${w0} ${w1}`;
  if (TELEPHONY.has(w0)) return w0;
  return null;
}

const PHONETIC: Record<string, string> = {
  alpha: 'A', alfa: 'A', bravo: 'B', charlie: 'C', delta: 'D', echo: 'E', foxtrot: 'F', golf: 'G', hotel: 'H', india: 'I',
  juliet: 'J', juliett: 'J', kilo: 'K', lima: 'L', mike: 'M', november: 'N', oscar: 'O', papa: 'P', quebec: 'Q', romeo: 'R',
  sierra: 'S', tango: 'T', uniform: 'U', victor: 'V', whiskey: 'W', whisky: 'W', xray: 'X', yankee: 'Y', zulu: 'Z',
};

/**
 * The taxiway in "hold short [of] [taxiway] B3" ("bravo three", "b 3" too). Null for a runway hold
 * short or when none is named. Names the airport publishes win ("B 3" -> "B3" if B3 exists).
 */
export function findHoldShortTaxiway(words: string[], game: Game): string | null {
  const i = words.findIndex((w, k) => w === 'hold' && words[k + 1] === 'short');
  if (i < 0) return null;
  return taxiwayAt(words, i + 2, game);
}

/**
 * The runway exit in "vacate via B3", "exit at B3", "turn left B3" / "turn left at bravo three"
 * (FAA 7110.65 3-10-9 a). Null when none is named.
 */
export function findExitTaxiway(words: string[], game: Game): string | null {
  const i = words.findIndex((w, k) => ((w === 'vacate' || w === 'exit') && ['via', 'at', 'the', 'runway'].includes(words[k + 1] ?? '')) || (w === 'turn' && (words[k + 1] === 'left' || words[k + 1] === 'right')));
  if (i < 0) return null;
  let j = i + 1;
  for (;;) {
    if (['via', 'at', 'the', 'runway', 'left', 'right', 'onto', 'on'].includes(words[j])) j++;
    else if (words[j - 1] === 'runway' && /^\d{1,2}[lrc]?$/.test(words[j] ?? '')) j += SIDE_WORDS[words[j + 1] ?? ''] ? 2 : 1;
    else break;
  }
  return taxiwayAt(words, j, game);
}

const ORDINALS: Record<string, number> = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, next: 1 };

/** ICAO 1.4.20 e: "take (or turn) first (or second, or convenient) left (or right)". */
export function findExitOrdinal(words: string[]): { n: number | 'convenient'; side: 'left' | 'right' } | null {
  for (let k = 0; k < words.length - 2; k++) {
    if (words[k] !== 'take' && words[k] !== 'turn') continue;
    let j = k + 1;
    if (words[j] === 'the') j++;
    const n = words[j] === 'convenient' ? 'convenient' : ORDINALS[words[j]];
    const side = words[j + 1];
    if (n && (side === 'left' || side === 'right')) return { n, side };
  }
  return null;
}

/**
 * Intersection departure in a taxi clearance: FAA "runway 27 at B5, taxi via ..." (3-9-10 ¶2 form),
 * ICAO "taxi to holding point runway 27 intersection B5" (SERA 1.4.10 m) or "holding point B5".
 * "Full length" gives "FULL". Null when none is named.
 */
export function findIntersection(words: string[], game: Game): string | null {
  const joined = words.join(' ');
  if (/\bfull length\b/.test(joined)) return 'FULL';
  const i = words.indexOf('intersection');
  if (i >= 0) return taxiwayAt(words, i + 1, game);
  for (let k = 0; k < words.length - 2; k++) {
    if (words[k] !== 'runway' || !/^\d{1,2}[lrc]?$/.test(words[k + 1])) continue;
    const j = k + 2 + (SIDE_WORDS[words[k + 2]] ? 1 : 0);
    if (words[j] === 'at') return taxiwayAt(words, j + 1, game);
  }
  const h = words.findIndex((w, k) => w === 'holding' && words[k + 1] === 'point');
  if (h >= 0 && words[h + 2] !== 'runway') return taxiwayAt(words, h + 2, game);
  return null;
}

/**
 * The route in a taxi clearance: the taxiways after "via" ("taxi via alpha, bravo", "via A B4"), up to the
 * next part of the clearance (hold short, cross, follow, behind ...). Empty when none is named.
 */
export function findVia(words: string[], game: Game): string[] {
  const i = words.indexOf('via');
  if (i < 0) return [];
  const stop = new Set(['hold', 'cross', 'crossing', 'follow', 'behind', 'give', 'giving', 'runway', 'to', 'intersection', 'qnh', 'then', 'expedite', 'without', 'contact', 'monitor', 'at']);
  const out: string[] = [];
  let j = i + 1;
  while (j < words.length && !stop.has(words[j])) {
    if (words[j] === 'and' || words[j] === 'taxiway') {
      j++;
      continue;
    }
    const t = taxiwayAt(words, j, game);
    if (!t) break;
    out.push(t);
    // Skip the words the name took ("bravo 4" is two).
    j += /^\d{1,2}$/.test(words[j + 1] ?? '') && t.endsWith(words[j + 1]) ? 2 : 1;
  }
  return out;
}

/** A taxiway name starting at word `j`, skipping filler words. */
function taxiwayAt(words: string[], j: number, game: Game): string | null {
  while (['of', 'at', 'the', 'taxiway'].includes(words[j])) j++;
  const w = words[j];
  if (!w || w === 'runway' || w === 'rwy') return null;
  const names = new Set(game.airport.edges.filter((e) => !e.runway && !e.name.startsWith('_')).map((e) => e.name.toUpperCase()));
  // A taxiway the airport names in full ("hold short of Apron").
  if (!PHONETIC[w] && !/^[a-z]{1,2}\d{0,2}$/.test(w) && names.has(w.toUpperCase())) return w.toUpperCase();
  const letter = PHONETIC[w] ?? (/^[a-z]{1,2}\d{0,2}$/.test(w) ? w.toUpperCase() : null);
  if (!letter) return null;
  const digits = /^\d{1,2}$/.test(words[j + 1] ?? '') ? words[j + 1] : '';
  for (const c of [letter + digits, letter]) if (names.has(c)) return c;
  // Unknown name: keep it if it looks like a taxiway ("Z", "K9"), so the pilot can say "unable".
  return /\d/.test(letter + digits) || letter.length === 1 ? letter + digits : null;
}

/** The runway the instruction is for. With `own`, skip runways to cross or hold short of (taxi clearances). */
function findRunway(words: string[], own = false): string | undefined {
  const i = words.findIndex((w, k) => w === 'runway' && !(own && ['cross', 'short', 'of', 'crossing'].includes(words[k - 1] ?? '')));
  if (i < 0) return undefined;
  const n = words[i + 1];
  if (!n || !/^\d{1,2}[lrc]?$/.test(n)) return undefined;
  let rw = n.toUpperCase();
  const side = SIDE_WORDS[words[i + 2] ?? ''];
  if (side && /^\d+$/.test(rw)) rw += side;
  return rw.length === 1 ? `0${rw}` : rw;
}

/** Where "Ops 1" / "Operations 1" / "OPS1" starts in the transmission, and how many words it takes. */
function findOps(words: string[]): { at: number; used: number } | null {
  for (let k = 0; k < words.length; k++) {
    if (words[k] === 'ops1') return { at: k, used: 1 };
    if ((words[k] === 'ops' || words[k] === 'operations' || words[k] === 'op') && words[k + 1] === '1') return { at: k, used: 2 };
  }
  return null;
}

/**
 * An instruction to the runway inspection vehicle: addressed "Ops 1, ...", or to the selected vehicle.
 * FAA 7110.65 3-7-1 b 2 "PROCEED ON RUNWAY (number)", 3-7-2 ¶1 "HOLD SHORT OF (runway)", ¶10 "EXIT (runway)
 * WITHOUT DELAY"; ICAO "ENTER RUNWAY (number), REPORT VACATED", "VACATE RUNWAY".
 */
function parseOps(words: string[], game: Game, selected?: string): ParseResult | null {
  const found = findOps(words);
  // Addressed to an aircraft first ("SWA12 hold short, ops 1 on the runway" is for the aircraft).
  if (found && found.at > 1) return null;
  if (!found && (selected !== OPS_CALLSIGN || findCallsign(words, game) || unknownCallsign(words))) return null;
  if (found && !game.inspection) return { ok: false, error: 'Ops 1 is not on frequency: no runway inspection is under way.' };
  const rest = words.slice(found ? found.at + found.used : 0);
  const phrase = rest.join(' ');
  const runway = findRunway(rest);
  const command: Command = { callsign: OPS_CALLSIGN, kind: 'opsEnter' };
  if (runway) command.runway = runway;
  if (/\b(?:enter|entering|proceed|proceeding|cross|go ahead|approved)\b/.test(phrase)) return { ok: true, command };
  if (/\b(?:vacate|exit|leave|get off)\b/.test(phrase)) return { ok: true, command: { ...command, kind: 'opsVacate' } };
  if (/\bhold\b/.test(phrase)) return { ok: true, command: { ...command, kind: 'opsHold' } };
  return { ok: false, error: 'Didn\'t understand the instruction for Ops 1. Try "Ops 1, proceed on runway 27" (ICAO: "enter runway 27, report vacated"), "hold short of runway 27" or "vacate runway 27".' };
}

export function parseCommand(text: string, game: Game, selected?: string): ParseResult {
  const words = normalize(text);
  if (!words.length) return { ok: false, error: 'Say again? (empty transmission)' };
  const ops = parseOps(words, game, selected);
  if (ops) return ops;
  // "follow / give way to / behind (traffic)": a callsign after the keyword is the traffic, not the addressee.
  const seqAt = words.findIndex((w, k) => w === 'follow' || w === 'behind' || w === 'after' || ((w === 'give' || w === 'giving') && words[k + 1] === 'way'));
  const found = findCallsign(words, game, seqAt < 0 ? Infinity : seqAt);
  // A callsign was said but nobody by that name is on frequency: never hand it to the selected aircraft.
  const sel = selected ? game.byCallsign(selected) : undefined;
  const selTel = sel ? AIRLINES[sel.callsign.replace(/\d+$/, '')]?.tel.toLowerCase() : undefined;
  let unknown = found ? null : unknownCallsign(words);
  if (unknown && unknown === selTel) unknown = null; // "Speedbird, cleared to land" to the selected Speedbird

  if (unknown) return { ok: false, error: `${unknown}: no such aircraft on frequency. Say again the callsign?` };
  const callsign = found?.callsign ?? selected;
  if (!callsign) return { ok: false, error: 'Who is that for? Start with a callsign, e.g. "SWA123 cleared to land runway 27".' };
  const phrase = words.join(' ');
  for (const intent of INTENTS) {
    if (intent.patterns.some((p) => p.test(phrase))) {
      const command: Command = { callsign, kind: intent.kind, runway: findRunway(words, intent.kind === 'taxi') };
      if (command.kind === 'exitVia') {
        const ord = findExitOrdinal(words);
        const exit = findExitTaxiway(words, game) ?? (ord ? game.exitByOrdinal(callsign, ord.n, ord.side) : null);
        if (!exit) return { ok: false, error: ord ? `There is no ${ord.n === 1 ? 'first' : ord.n === 'convenient' ? 'convenient' : `number ${ord.n}`} ${ord.side} exit for ${callsign}.` : 'Which exit? e.g. "vacate via B3", "turn left B3" or "take second left".' };
        command.taxiway = exit;
        if (/\bif able\b/.test(phrase)) command.ifAble = true;
        if (/\bexpedite\b|\bwithout delay\b/.test(phrase)) command.expedite = true;
        if (command.runway === undefined) delete command.runway;
        return { ok: true, command };
      }
      const twy = findHoldShortTaxiway(words, game);
      if (twy && (command.kind === 'taxi' || command.kind === 'continueTaxi')) command.taxiway = twy;
      if (twy && command.kind === 'holdPosition') {
        command.kind = 'holdShortOf';
        command.taxiway = twy;
      }
      if (command.kind === 'follow' || command.kind === 'giveWay' || command.kind === 'behind' || command.kind === 'lineUpBehind' || command.kind === 'pushbackBehind') {
        const traffic = findCallsigns(words.slice(seqAt), game).find((h) => h.callsign !== callsign);
        if (traffic) command.traffic = traffic.callsign;
      }
      if (command.kind === 'taxi') {
        const ix = findIntersection(words, game);
        if (ix) command.intersection = ix;
        const via = findVia(seqAt < 0 ? words : words.slice(0, seqAt), game);
        if (via.length) command.via = via;
      }
      // "Runway 13, taxi via B, follow the Delta 737": one taxi clearance with the sequence in it.
      if ((command.kind === 'follow' || command.kind === 'giveWay' || command.kind === 'behind') && words.slice(0, seqAt).includes('taxi')) {
        command.sequence = command.kind;
        command.kind = 'taxi';
        command.runway = findRunway(words.slice(0, seqAt), true);
        if (twy) command.taxiway = twy;
      }
      // "Cross runway 22 without delay" / "expedite crossing runway 22" (FAA 3-7-2 ¶10, ICAO 1.4.9 c).
      if ((command.kind === 'cross' || command.kind === 'expedite') && /\bcross/.test(phrase) && /\bexpedite\b|\bwithout delay\b/.test(phrase)) {
        const ac = game.byCallsign(callsign);
        if (ac && ac.crossCleared.size > 0) command.kind = 'expedite';
        else {
          command.kind = 'cross';
          command.expedite = true;
        }
      }
      if (command.runway === undefined) delete command.runway;
      return { ok: true, command };
    }
  }
  return { ok: false, error: `Didn't understand the instruction for ${callsign}. Try "cleared to land", "taxi", "cross runway", "line up and wait", "cleared for takeoff", "go around", "hold position", "hold short of B3", "follow (callsign)" or "expedite".` };
}
