import { AIRLINES } from './fleet';
import { type Aircraft, COMMAND_KEYS, type CommandKind, type Game, OPS_CALLSIGN, OPS_SPOKEN } from './game';
import { type Role, roleCan } from './roles';

/*
 * Autocomplete for the radio box. The player types a callsign (or part of one), then an instruction
 * (or a short abbreviation such as "ctl", or the instruction's letter key), and picks a complete,
 * correctly worded transmission. Every suggestion is plain phraseology text that parseCommand
 * understands, so the text command layer (and future voice input) stays the single way in.
 *
 * Wording follows the region's phraseology:
 *   FAA 7110.65: 3-10-5 "RUNWAY (number), CLEARED TO LAND", 3-9-9 "RUNWAY (number), CLEARED FOR TAKEOFF",
 *   3-9-4 "RUNWAY (number), LINE UP AND WAIT", 3-7-2 "CROSS RUNWAY (number)", "HOLD SHORT OF (taxiway)",
 *   3-10-9 a "TURN LEFT/RIGHT (taxiway)", 3-10-1 "CONTINUE", 3-9-12 "CANCEL TAKEOFF CLEARANCE".
 *   ICAO Doc 4444 12.3 / SERA App. 1: 1.4.13 "LINE UP [AND WAIT] RUNWAY (number)", 12.2.7 conditional
 *   "BEHIND (traffic) LINE UP AND WAIT BEHIND", 1.4.20 "VACATE VIA (taxiway)", 1.4.15 "CONTINUE APPROACH",
 *   1.4.7 "GIVE WAY TO (traffic)", 1.4.10 m "TAXI TO HOLDING POINT RUNWAY (number) INTERSECTION (taxiway)".
 */

export interface Suggestion {
  /** The whole text the radio box would hold, callsign first. */
  text: string;
  /** What the list shows (the instruction part, or the callsign). */
  label: string;
  /** A short note: the instruction's key, the telephony callsign, "if able". */
  hint: string;
  /** A callsign alone (still needs an instruction) or a complete transmission. */
  complete: boolean;
  kind?: CommandKind;
  callsign: string;
}

/** Short forms players may type, on top of each instruction's letter key and its initials. */
const ABBREVIATIONS: Partial<Record<CommandKind, string[]>> = {
  clearLand: ['ctl', 'cl', 'land'],
  clearTakeoff: ['ctf', 'cto', 'cft', 'to', 'tko'],
  lineUp: ['luaw', 'lu', 'pah'],
  lineUpBehind: ['lub', 'luawb'],
  goAround: ['ga'],
  taxi: ['tx'],
  holdPosition: ['hp'],
  continueTaxi: ['ct', 'cont'],
  cross: ['cr', 'xr'],
  cancelTakeoff: ['ctc', 'stop', 'abort'],
  alertFire: ['fire', 'afs', 'crash'],
  correctReadback: ['neg'],
  holdShortOf: ['hs', 'hso'],
  follow: ['fol'],
  giveWay: ['gw'],
  behind: ['bh'],
  expedite: ['exp', 'wd'],
  continueApproach: ['ca', 'cont'],
  exitVia: ['ex', 'vac', 'tl', 'tr'],
  pushback: ['pb', 'push'],
  pushbackBehind: ['pbb', 'pushb'],
  opsEnter: ['enter', 'proceed', 'pr'],
  opsHold: ['hs', 'hold'],
  opsVacate: ['vac', 'exit'],
};

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[.,;:!?'"()]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** The ways a player may start a transmission to this aircraft: "SWA123", "SWA 123", "Southwest 123". */
function callsignForms(ac: Aircraft): string[][] {
  const cs = ac.callsign.toLowerCase();
  const prefix = cs.replace(/\d+[a-z]?$/, '');
  const num = cs.slice(prefix.length);
  const forms = [[cs], [prefix, num]];
  const tel = AIRLINES[prefix.toUpperCase()]?.tel;
  if (tel) forms.push([...words(tel), num]);
  return forms;
}

interface Candidate {
  kind: CommandKind;
  /** The instruction, without the callsign. */
  phrase: string;
  hint?: string;
}

/** The instructions that make sense for this aircraft now, as complete phrases with real parameters. */
export function candidates(game: Game, ac: Aircraft, role: Role = 'solo'): Candidate[] {
  const rw = ac.runway.name;
  const out: Candidate[] = [];
  for (const k of game.available(ac)) {
    if (!roleCan(role, k)) continue;
    switch (k) {
      case 'clearLand': {
        // An emergency may be given any runway it can use (14 CFR 91.3, 7110.65 10-1-2): the one the crew
        // asked for first, then the one it is lined up for, then the rest.
        const names = game.canSwitchRunway(ac) ? game.landingRunwayOptions(ac).filter((o) => o.ok).map((o) => o.name) : [];
        const order = [...new Set([ac.requestRunway ?? rw, rw, ...names])].filter((n) => n === rw || names.includes(n));
        for (const n of order) out.push({ kind: k, phrase: `runway ${n}, cleared to land`, hint: n === ac.requestRunway ? 'requested' : n === rw ? undefined : 'other runway' });
        break;
      }
      case 'clearTakeoff':
        out.push({ kind: k, phrase: `runway ${rw}, cleared for takeoff` });
        break;
      case 'lineUp':
        out.push({ kind: k, phrase: game.icao ? `line up and wait runway ${rw}` : `runway ${rw}, line up and wait` });
        break;
      case 'lineUpBehind': {
        const t = game.conditionTrafficFor(ac);
        if (t) out.push({ kind: k, phrase: `behind the ${t.kind === 'arrival' ? 'landing' : 'departing'} ${t.callsign}, line up and wait runway ${rw} behind` });
        break;
      }
      case 'continueApproach':
        out.push({ kind: k, phrase: game.icao ? 'continue approach' : `runway ${rw}, continue` });
        break;
      case 'goAround':
        out.push({ kind: k, phrase: 'go around' });
        break;
      case 'cancelTakeoff':
        out.push({ kind: k, phrase: ac.phase === 'takeoff' ? (game.icao ? 'stop immediately' : 'cancel takeoff clearance') : 'cancel takeoff clearance' });
        break;
      case 'alertFire':
        out.push({ kind: k, phrase: game.icao ? 'fire services alerted' : 'emergency equipment on the way' });
        break;
      case 'correctReadback':
        out.push({ kind: k, phrase: 'negative, verify readback' });
        break;
      case 'pushback':
        out.push({ kind: k, phrase: game.icao ? 'pushback approved' : 'push back approved' });
        break;
      case 'pushbackBehind': {
        const t = game.pushCrossingTraffic(ac);
        if (t) out.push({ kind: k, phrase: game.icao ? `behind ${t.callsign}, pushback approved behind` : `behind ${t.callsign}, push back approved` });
        break;
      }
      case 'holdPosition':
        out.push({ kind: k, phrase: 'hold position' });
        break;
      case 'continueTaxi':
        out.push({ kind: k, phrase: 'continue taxiing' });
        break;
      case 'holdShortOf': {
        const t = game.suggestions(ac).holdShort;
        if (t) out.push({ kind: k, phrase: `hold short of ${t}` });
        break;
      }
      case 'follow':
      case 'giveWay':
      case 'behind': {
        const t = game.suggestions(ac).traffic;
        if (t) out.push({ kind: k, phrase: k === 'follow' ? `follow ${t}` : k === 'giveWay' ? `give way to ${t}` : `behind ${t}` });
        break;
      }
      case 'cross': {
        const r = game.nextCrossing(ac);
        const name = r ? game.activeName.get(r) : undefined;
        if (name) {
          out.push({ kind: k, phrase: `cross runway ${name}` });
          out.push({ kind: k, phrase: `cross runway ${name} without delay` });
        }
        break;
      }
      case 'expedite':
        if (ac.phase === 'landing') out.push({ kind: k, phrase: game.icao ? 'expedite vacating' : 'exit without delay' });
        else if (ac.crossCleared.size) out.push({ kind: k, phrase: game.icao ? 'expedite crossing' : 'cross without delay' });
        else out.push({ kind: k, phrase: game.icao ? 'expedite taxi' : 'taxi without delay' });
        break;
      case 'exitVia': {
        const exits = game.exitOptions(ac).filter((e) => e.valid && e.reachable);
        const best = game.suggestedExit(ac);
        exits.sort((a, b) => (a.name === best ? -1 : b.name === best ? 1 : 0));
        for (const e of exits) {
          const able = e.firm ? 'if able, ' : '';
          out.push({ kind: k, phrase: game.icao ? `${able}vacate via ${e.name}` : `${able}turn ${e.side} ${e.name}`, hint: e.firm ? 'firm braking' : e.name === best ? 'nearest the gate' : undefined });
        }
        break;
      }
      case 'taxi': {
        // After a runway change: re-taxi a departure to the other departure runway (7110.65 3-7-2, Doc 4444 12.3.4.7).
        if (ac.kind === 'departure') {
          for (const n of game.departureRunwayOptions(ac)) {
            if (n !== ac.runway.name) out.push({ kind: k, phrase: game.icao ? `taxi to holding point runway ${n}` : `runway ${n}, taxi`, hint: n === ac.requestRunway ? 'requested' : 'other runway' });
          }
          if (ac.phase === 'holding' && ac.waitReason === 'holdingPoint') break;
        }
        // Full length or an intersection, along the shortest route or another one (FAA 3-7-2 ¶1, 3-9-10 ¶2;
        // ICAO 12.3.4.7, SERA 1.4.10 m). For an aircraft already taxiing these replace its clearance.
        const head = (entry: string) =>
          ac.kind === 'arrival'
            ? game.icao
              ? 'taxi to stand'
              : 'taxi to the gate'
            : game.icao
              ? `taxi to holding point runway ${rw}${entry ? ` intersection ${entry}` : ''}`
              : `runway ${rw}${entry ? ` at ${entry}` : ''}, taxi`;
        const len = (m: number) => (game.icao ? `${Math.floor(m / 10) * 10} m` : `${Math.floor((m * 3.28084) / 50) * 50} ft`);
        const entries: { name: string; hint?: string }[] = [{ name: '' }];
        if (ac.kind === 'departure') for (const e of game.taxiEntryOptions(ac)) entries.push({ name: e.name, hint: `${len(e.tora)} available` });
        // Already taxiing at an ICAO airport, a plain "taxi" resumes: say full length explicitly to change it.
        if (ac.phase === 'taxi' && ac.entry && game.icao) entries[0] = { name: '', hint: 'full length' };
        for (const e of entries) {
          let phrase = head(e.name);
          if (ac.phase === 'taxi' && ac.entry && !e.name) phrase = game.icao ? `${phrase} full length` : phrase;
          out.push({ kind: k, phrase, hint: e.hint });
        }
        const routes = game.routeOptions(ac, ac.kind === 'departure' ? ac.entry?.name ?? 'FULL' : undefined);
        for (const r of routes.slice(1)) out.push({ kind: k, phrase: `${head(ac.entry?.name ?? '')} via ${r.via.join(', ')}`, hint: 'other route' });
        break;
      }
    }
  }
  return out;
}

/** Instructions to the runway inspection vehicle (FAA 3-7-1 b 2 "PROCEED ON RUNWAY", ICAO "ENTER RUNWAY ... REPORT VACATED"). */
export function opsCandidates(game: Game, role: Role = 'solo'): Candidate[] {
  const insp = game.inspection;
  if (!insp) return [];
  const rw = game.activeName.get(insp.runwayId) ?? '';
  const out: Candidate[] = [];
  for (const k of game.opsAvailable()) {
    if (!roleCan(role, k)) continue;
    const at = insp.progress === 0 && insp.from > 1 ? ` at ${insp.fromName}` : '';
    if (k === 'opsEnter') out.push({ kind: k, phrase: game.icao ? `enter runway ${rw}${at}, report vacated` : `proceed on runway ${rw}${at}` });
    if (k === 'opsHold') out.push({ kind: k, phrase: `hold short of runway ${rw}` });
    if (k === 'opsVacate') out.push({ kind: k, phrase: game.icao ? `vacate runway ${rw} immediately, report vacated` : `exit runway ${rw} without delay` });
  }
  return out;
}

/** "Ops 1", "ops1", "operations 1" at the start of the text: how many words it took. */
function leadingOps(typed: string[], complete: boolean): number {
  if (typed[0] === 'ops1' && (complete || typed.length > 1)) return 1;
  if ((typed[0] === 'ops' || typed[0] === 'operations') && typed[1] === '1' && (complete || typed.length > 2)) return 2;
  return 0;
}

/** The first letters of an instruction's words, numbers and taxiway names left out: "cleared to land" -> "ctl". */
function initials(phrase: string): string {
  return words(phrase)
    .filter((w) => w !== 'runway' && !/\d/.test(w))
    .map((w) => w[0])
    .join('');
}

/** How well the typed instruction matches a candidate: 0 = not at all. */
function score(query: string[], c: Candidate): number {
  if (!query.length) return 1;
  const compact = query.join('');
  const key = COMMAND_KEYS[c.kind].toLowerCase();
  const abbr = [key, ...(ABBREVIATIONS[c.kind] ?? [])];
  if (abbr.includes(compact)) return 4;
  if (query.length === 1 && initials(c.phrase).startsWith(compact) && compact.length > 1) return 3;
  // Each typed word starts a word of the phrase, in order (words may be skipped).
  const pw = words(c.phrase);
  let j = 0;
  let skipped = 0;
  for (const q of query) {
    while (j < pw.length && !pw[j].startsWith(q)) {
      j++;
      skipped++;
    }
    if (j >= pw.length) return 0;
    j++;
  }
  return 2 - Math.min(skipped, 9) / 10;
}

/** Which aircraft the text starts with, and how many words that took. Longest form wins. */
function leadingCallsign(game: Game, typed: string[], complete: boolean): { ac: Aircraft; used: number } | null {
  let best: { ac: Aircraft; used: number } | null = null;
  for (const ac of game.aircraft) {
    for (const f of callsignForms(ac)) {
      if (f.length > typed.length || (f.length === typed.length && !complete)) continue;
      if (f.every((w, i) => typed[i] === w) && (!best || f.length > best.used)) best = { ac, used: f.length };
    }
  }
  return best;
}

/** Aircraft waiting for something come first, then the rest; the selected one leads. */
function attentionOrder(game: Game, role: Role, selected?: string): Aircraft[] {
  const needs = (a: Aircraft) => game.available(a).some((k) => k !== 'correctReadback' && roleCan(role, k));
  return [...game.aircraft].sort((a, b) => Number(b.callsign === selected) - Number(a.callsign === selected) || Number(needs(b)) - Number(needs(a)));
}

/**
 * Suggestions for what the player has typed so far. `selected`: the aircraft picked on the map, used when
 * the text starts with an instruction instead of a callsign (as parseCommand does).
 */
export function suggest(input: string, game: Game, opts: { selected?: string; role?: Role; limit?: number } = {}): Suggestion[] {
  const role = opts.role ?? 'solo';
  const limit = opts.limit ?? 6;
  const typed = words(input);
  const trailing = /\s$/.test(input);
  const instructionsFor = (ac: Aircraft, query: string[]): Suggestion[] =>
    candidates(game, ac, role)
      .map((c, i) => ({ c, s: score(query, c), i }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || a.i - b.i)
      .map(({ c }) => ({ text: `${ac.callsign} ${c.phrase}`, label: c.phrase, hint: c.hint ?? COMMAND_KEYS[c.kind], complete: true, kind: c.kind, callsign: ac.callsign }));

  const opsFor = (query: string[]): Suggestion[] =>
    opsCandidates(game, role)
      .map((c, i) => ({ c, s: score(query, c), i }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || a.i - b.i)
      .map(({ c }) => ({ text: `${OPS_SPOKEN} ${c.phrase}`, label: c.phrase, hint: COMMAND_KEYS[c.kind], complete: true, kind: c.kind, callsign: OPS_CALLSIGN }));
  const opsUsed = game.inspection ? leadingOps(typed, trailing) : 0;
  if (opsUsed) return opsFor(typed.slice(opsUsed)).slice(0, limit);

  const lead = leadingCallsign(game, typed, trailing || typed.length > 1);
  if (lead) return instructionsFor(lead.ac, typed.slice(lead.used)).slice(0, limit);

  const out: Suggestion[] = [];
  const sel = opts.selected ? game.byCallsign(opts.selected) : undefined;
  if (sel && typed.length) out.push(...instructionsFor(sel, typed));
  if (opts.selected === OPS_CALLSIGN && typed.length) out.push(...opsFor(typed));
  // The vehicle itself, while it is on frequency.
  const q0 = typed.join('');
  if (game.inspection && typed.length && typed.length <= 2 && !(typed.length === 2 && trailing) && ('ops1'.startsWith(q0) || 'operations1'.startsWith(q0)) && opsCandidates(game, role).length)
    out.push({ text: `${OPS_SPOKEN} `, label: OPS_CALLSIGN, hint: 'runway inspection vehicle', complete: false, callsign: OPS_CALLSIGN });
  if (typed.length <= 2 && !(typed.length === 2 && trailing)) {
    const q = typed.join('');
    for (const ac of attentionOrder(game, role, opts.selected)) {
      const num = ac.callsign.replace(/^[A-Z]+/, '');
      const hit = callsignForms(ac).some((f) => f.join('').startsWith(q)) || (/^\d+$/.test(q) && num.startsWith(q));
      if (hit) out.push({ text: `${ac.callsign} `, label: ac.callsign, hint: ac.spoken, complete: false, callsign: ac.callsign });
    }
  }
  return out.slice(0, limit);
}
