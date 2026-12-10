/**
 * Makes browser text-to-speech sound like pilots on a tower frequency:
 * - each aircraft keeps its own voice, pitch and pace for the whole shift (chosen from the callsign),
 *   with an accent that fits the airline where the device has one (Speedbird from a UK voice,
 *   Qantas from an Australian one, Air India from an Indian one);
 * - novelty and robotic voices are skipped, and the device's natural / neural voices are preferred;
 * - text is rewritten the way it is said on the radio: runway "27R" is "two seven right", taxiway "B5"
 *   is "Bravo five", and flight numbers are in group form in the US ("Southwest twelve thirty-four",
 *   FAA JO 7110.65 2-4-20) and digit by digit elsewhere ("Speedbird two five six", ICAO Annex 10
 *   Vol II 5.2.1.4 and Doc 9432).
 *
 * Everything here is pure so it can be tested without a browser.
 */

/** The fields of `SpeechSynthesisVoice` this module reads. */
export interface VoiceLike {
  name: string;
  lang: string;
  localService?: boolean;
  default?: boolean;
}

/** How one aircraft sounds. */
export interface PilotVoice<V extends VoiceLike = VoiceLike> {
  voice: V | null;
  /** 0..2, 1 is the voice's own pitch. */
  pitch: number;
  /** 0.1..10, 1 is the voice's own pace. */
  rate: number;
}

const DIGITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'];
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** ICAO spelling alphabet (Annex 10 Vol II 5.2.1.3). */
export const PHONETIC: Record<string, string> = {
  A: 'Alpha', B: 'Bravo', C: 'Charlie', D: 'Delta', E: 'Echo', F: 'Foxtrot', G: 'Golf', H: 'Hotel', I: 'India', J: 'Juliett', K: 'Kilo', L: 'Lima', M: 'Mike',
  N: 'November', O: 'Oscar', P: 'Papa', Q: 'Quebec', R: 'Romeo', S: 'Sierra', T: 'Tango', U: 'Uniform', V: 'Victor', W: 'Whiskey', X: 'X-ray', Y: 'Yankee', Z: 'Zulu',
};

/** "0".."99" as words ("seven", "forty-two"). */
function under100(n: number): string {
  if (n < 20) return ONES[n];
  return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
}

/** Each digit on its own, the ICAO way ("2", "5", "6" is "two five six"). */
export function digitByDigit(s: string): string {
  return [...s].map((d) => DIGITS[+d]).join(' ');
}

/** Two digits of a group: "05" is "zero five", "34" is "thirty-four". */
function pair(s: string): string {
  return s[0] === '0' ? `zero ${ONES[+s[1]]}` : under100(+s);
}

/**
 * A flight number in group form (FAA JO 7110.65 2-4-20 a.2, examples in 2-4-17):
 * 52 "fifty-two", 100 "one hundred", 877 "eight seventy-seven", 405 "four zero five",
 * 1234 "twelve thirty-four", 1200 "twelve hundred", 3015 "thirty fifteen".
 */
export function groupForm(s: string): string {
  const t = s.replace(/^0+(?=\d)/, '');
  if (t.length <= 2) return under100(+t);
  if (t.length === 3) return t.slice(1) === '00' ? `${ONES[+t[0]]} hundred` : `${ONES[+t[0]]} ${pair(t.slice(1))}`;
  if (t.length === 4) {
    if (t[1] === '0' && t.slice(2) === '00') return `${ONES[+t[0]]} thousand`;
    const head = t[0] + t[1];
    return t.slice(2) === '00' ? `${under100(+head)} hundred` : `${under100(+head)} ${pair(t.slice(2))}`;
  }
  return digitByDigit(t);
}

/** "27R" is "two seven right", "09" "zero niner". */
function runwayWords(num: string, side = ''): string {
  const s = side.toUpperCase();
  const word = s === 'L' ? ' left' : s === 'R' ? ' right' : s === 'C' ? ' center' : '';
  return digitByDigit(num) + word;
}

/** Words of a radio call that are never taxiways (abbreviations spoken as they are). */
const KEEP = new Set(['I', 'ILS', 'QNH', 'PAN', 'MAYDAY', 'KLM', 'CRJ', 'OK', 'ATIS', 'VFR', 'IFR', 'RNAV', 'SID', 'GPS', 'APU', 'ATC']);

export interface RadioTextOptions {
  /** ICAO phraseology (digit-by-digit flight numbers); false for the FAA (group form). */
  icao: boolean;
  /** The aircraft's callsign as written on the strip, e.g. "SWA1234": its flight number is read the airline's way. */
  callsign?: string;
}

/**
 * Rewrites a pilot call into the words a pilot would say, so the speech engine does not read
 * "Southwest 1234" as "one thousand two hundred thirty-four" or "B5" as "bee five".
 */
export function radioText(text: string, opts: RadioTextOptions): string {
  let s = text;
  // Runways first: "runway 27R", "runways 25L and 25R", "on 27".
  s = s.replace(/\b(runways?|rwy) (\d{1,2})([LRC])?\b/gi, (_m, w: string, n: string, side = '') => `${w} ${runwayWords(n.padStart(2, '0'), side)}`);
  s = s.replace(/\b(tailwind on|request|requesting) (\d{2})([LRC])?\b/gi, (_m, w: string, n: string, side = '') => `${w} ${runwayWords(n, side)}`);
  // The flight number after the airline's telephony name.
  const num = opts.callsign?.match(/^[A-Z]{3}(\d+)$/)?.[1];
  if (num) {
    const spoken = opts.icao ? digitByDigit(num) : groupForm(num);
    s = s.replace(new RegExp(`(?<!\\b(?:Gate|Stand|runway|Runway|QNH|final|miles?|Airbus|Boeing|CRJ) )\\b${num}\\b(?! (?:mile|miles|and a half|knots|feet))`, 'g'), spoken);
  }
  // QNH and squawk codes are always digit by digit.
  s = s.replace(/\b(QNH|squawk(?:ing)?) (\d{3,4})\b/gi, (_m, w: string, n: string) => `${w} ${digitByDigit(n)}`);
  // Taxiways and holding points: "B5" "Bravo five", "HR" "Hotel Romeo", a lone "B" "Bravo".
  // Stands and gates keep their numbers natural ("Gate Bravo fifteen").
  s = s.replace(/(?<![\p{L}\d])([A-Z]{1,2})(\d{0,3})(?![\p{L}\d])/gu, (m, letters: string, digits: string, off: number, all: string) => {
    if (!digits && KEEP.has(letters)) return m;
    const before = all.slice(Math.max(0, off - 7), off);
    const isStand = /\b(?:Gate|Stand) $/.test(before);
    const spokenLetters = [...letters].map((c) => PHONETIC[c]).join(' ');
    if (!digits) return spokenLetters;
    return `${spokenLetters} ${isStand && digits[0] !== '0' ? (digits.length <= 2 ? under100(+digits) : digitByDigit(digits)) : digitByDigit(digits)}`;
  });
  s = s.replace(/\bAirbus (3\d\d)\b/g, (_m, n: string) => `Airbus ${ONES[+n[0]]} ${pair(n.slice(1))}`);
  s = s.replace(/\bBoeing (7\d7)\b/g, (_m, n: string) => `Boeing ${ONES[+n[0]]} ${pair(n.slice(1))}`);
  s = s.replace(/\bCRJ (\d)00\b/g, (_m, n: string) => `C R J ${ONES[+n]} hundred`);
  s = s.replace(/\bPAN PAN\b/g, 'pan-pan');
  s = s.replace(/\btake-off\b/g, 'takeoff');
  return s;
}

/** A stable 32-bit hash of a string (FNV-1a). */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A number in [0, 1) drawn from a hash and a salt, so one callsign always gets the same draw. */
function draw(h: number, salt: number): number {
  return hashString(`${h}:${salt}`) / 0x100000000;
}

/** Novelty and effect voices (macOS, iOS, eSpeak variants) that sound nothing like a pilot. */
const NOVELTY =
  /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|deranged|hysterical|pipe organ|ralph|fred|junior|kathy|princess|grandma|grandpa|rocko|shelley|flo|reed|sandy|eddy)\b/i;
/** Voices that sound natural: Edge/Windows "Online (Natural)", Apple "Enhanced"/"Premium", Google. */
const QUALITY = /natural|neural|online|enhanced|premium|siri|google|wavenet/i;
/** Robotic engines kept only as a last resort. */
const ROBOTIC = /espeak|mbrola|festival|pico/i;

/** Accents that fit an airline's home country, in order of preference. */
const ACCENTS: Record<string, string[]> = {
  BAW: ['en-GB'], VIR: ['en-GB'], EZY: ['en-GB'], TOM: ['en-GB'],
  EIN: ['en-IE', 'en-GB'], RYR: ['en-IE', 'en-GB'],
  QFA: ['en-AU', 'en-NZ'], JSA: ['en-SG', 'en-AU'],
  AIC: ['en-IN'], IGO: ['en-IN'], AKJ: ['en-IN'], AXB: ['en-IN'],
  SIA: ['en-SG', 'en-GB'], TGW: ['en-SG', 'en-GB'], MAS: ['en-MY', 'en-SG', 'en-GB'], AXM: ['en-MY', 'en-SG'],
  CPA: ['en-HK', 'en-GB'], UAE: ['en-GB', 'en-AU', 'en-IN'], ETD: ['en-GB', 'en-IN'], FDB: ['en-IN', 'en-GB'],
  SWA: ['en-US'], ASA: ['en-US'], AAL: ['en-US'], UAL: ['en-US'], DAL: ['en-US'], JBU: ['en-US'], SKW: ['en-US'], RPA: ['en-US'], EDV: ['en-US'],
};

const langOf = (v: VoiceLike) => v.lang.replace('_', '-').toLowerCase();

/**
 * The English voices worth using, best first: natural voices if the device has at least two,
 * otherwise every English voice that is not a novelty voice (robotic engines only if nothing else).
 */
export function usableVoices<V extends VoiceLike>(all: readonly V[], broken: ReadonlySet<string> = new Set()): V[] {
  const english = all.filter((v) => langOf(v).startsWith('en') && !NOVELTY.test(v.name) && !broken.has(v.name));
  const decent = english.filter((v) => !ROBOTIC.test(v.name));
  const quality = decent.filter((v) => QUALITY.test(v.name));
  const pool = quality.length >= 2 ? quality : decent.length ? decent : english;
  // Stable order so the same callsign gets the same voice on every visit.
  return [...pool].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * The voice, pitch and pace of one aircraft. The same callsign always sounds the same; different
 * callsigns spread over the device's voices, and pitch and pace vary so that two aircraft on the
 * same voice still sound like two people.
 */
export function pilotVoice<V extends VoiceLike>(callsign: string, voices: readonly V[]): PilotVoice<V> {
  const h = hashString(callsign);
  const airline = callsign.match(/^[A-Z]{3}/)?.[0] ?? '';
  const wanted = ACCENTS[airline];
  let pool: readonly V[] = voices;
  if (wanted) {
    for (const lang of wanted) {
      const fit = voices.filter((v) => langOf(v) === lang.toLowerCase());
      if (fit.length) {
        pool = fit;
        break;
      }
    }
  }
  const voice = pool.length ? pool[h % pool.length] : null;
  // Wider pitch spread when the device has few voices, so aircraft still differ.
  const spread = voices.length >= 6 ? 0.12 : 0.2;
  const pitch = 1 + (draw(h, 1) * 2 - 1) * spread;
  // A clear radio pace close to the voice's own: 0.93x to 1.05x. Real pilots are brisk, but browser
  // voices run words together when pushed, and 1.05x to 1.3x was too fast to follow; 0.88x to 1x a tad slow.
  const rate = 0.93 + draw(h, 2) * 0.12;
  return { voice, pitch: round2(pitch), rate: round2(rate) };
}

const round2 = (x: number) => Math.round(x * 100) / 100;
