import { AIRLINES } from './fleet';
import type { Command, CommandKind, Game } from './game';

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
  { kind: 'cancelTakeoff', patterns: [/cancel (?:your )?take[ -]?off/, /stop immediately/, /abort/, /reject/] },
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
  let j = i + 2;
  while (['of', 'at', 'the', 'taxiway'].includes(words[j])) j++;
  const w = words[j];
  if (!w || w === 'runway' || w === 'rwy') return null;
  const letter = PHONETIC[w] ?? (/^[a-z]{1,2}\d{0,2}$/.test(w) ? w.toUpperCase() : null);
  if (!letter) return null;
  const digits = /^\d{1,2}$/.test(words[j + 1] ?? '') ? words[j + 1] : '';
  const names = new Set(game.airport.edges.filter((e) => !e.runway && !e.name.startsWith('_')).map((e) => e.name.toUpperCase()));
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

export function parseCommand(text: string, game: Game, selected?: string): ParseResult {
  const words = normalize(text);
  if (!words.length) return { ok: false, error: 'Say again? (empty transmission)' };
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
      const twy = findHoldShortTaxiway(words, game);
      if (twy && (command.kind === 'taxi' || command.kind === 'continueTaxi')) command.taxiway = twy;
      if (twy && command.kind === 'holdPosition') {
        command.kind = 'holdShortOf';
        command.taxiway = twy;
      }
      if (command.kind === 'follow' || command.kind === 'giveWay' || command.kind === 'behind' || command.kind === 'lineUpBehind') {
        const traffic = findCallsigns(words.slice(seqAt), game).find((h) => h.callsign !== callsign);
        if (traffic) command.traffic = traffic.callsign;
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
