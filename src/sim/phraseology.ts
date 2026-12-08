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
  { kind: 'lineUp', patterns: [/line ?up/, /position and hold/, /lineup/] },
  { kind: 'continueTaxi', patterns: [/continue taxi/, /resume taxi/] },
  // A full taxi clearance may also mention a crossing ("taxi via B, cross runway 25R"): treat as taxi.
  { kind: 'taxi', patterns: [/^(?:\S+ )?(?:\S+ )?taxi\b/, /\btaxi (?:to|via|runway)\b/, /proceed to (?:the )?gate/] },
  { kind: 'cross', patterns: [/cross/] },
  { kind: 'holdPosition', patterns: [/hold (?:your )?position/, /hold short/, /^hold$/, /\bstop\b/] },
  { kind: 'continueTaxi', patterns: [/continue/] },
  { kind: 'taxi', patterns: [/taxi/] },
];

/** Find which aircraft the transmission is addressed to. */
function findCallsign(words: string[], game: Game): { callsign: string; used: number } | null {
  const joined = words.join(' ');
  for (const ac of game.aircraft) {
    const cs = ac.callsign.toLowerCase(); // e.g. swa1234
    const prefix = cs.replace(/\d+$/, '');
    const num = cs.slice(prefix.length);
    const tel = AIRLINES[prefix.toUpperCase()]?.tel.toLowerCase();
    const candidates = [cs, `${prefix} ${num}`];
    if (tel) candidates.push(`${tel} ${num}`, `${tel}${num}`);
    for (const c of candidates) {
      const re = new RegExp(`(^|\\s)${c.replace(/\s+/g, '\\s+')}(\\s|$)`);
      if (re.test(joined)) return { callsign: ac.callsign, used: c.split(' ').length };
    }
  }
  // Partial: flight number only, when unique and among the first words (never a runway number).
  const nums = words.slice(0, 2).filter((w, i) => /^\d{1,4}$/.test(w) && words[i - 1] !== 'runway');
  for (const n of nums) {
    const hits = game.aircraft.filter((a) => a.callsign.replace(/^[A-Z]+/, '') === n);
    if (hits.length === 1) return { callsign: hits[0].callsign, used: 1 };
  }
  return null;
}

function findRunway(words: string[]): string | undefined {
  const i = words.indexOf('runway');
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
  const found = findCallsign(words, game);
  const callsign = found?.callsign ?? selected;
  if (!callsign) return { ok: false, error: 'Who is that for? Start with a callsign, e.g. "SWA123 cleared to land runway 27".' };
  const phrase = words.join(' ');
  for (const intent of INTENTS) {
    if (intent.patterns.some((p) => p.test(phrase))) {
      return { ok: true, command: { callsign, kind: intent.kind, runway: findRunway(words) } };
    }
  }
  return { ok: false, error: `Didn't understand the instruction for ${callsign}. Try "cleared to land", "taxi", "cross runway", "line up and wait", "cleared for takeoff", "go around" or "hold position".` };
}
