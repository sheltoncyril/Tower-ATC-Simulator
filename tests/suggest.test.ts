import { describe, expect, it } from 'vitest';
import { Game } from '../src/sim/game';
import { parseCommand } from '../src/sim/phraseology';
import { candidates, suggest } from '../src/sim/suggest';
import { botTick } from './bot';
import { LEVELS, quietGame } from './helpers';

/** The command a phrase must produce. Some instructions are the same thing under another kind. */
const SAME: Record<string, string[]> = {
  continueApproach: ['continueApproach', 'continueTaxi'], // bare FAA "continue" on final: Game.issue maps it (3-10-1)
  expedite: ['expedite', 'cross'],
};

describe('radio box autocomplete', () => {
  it('every suggested phrase parses back to the instruction it offers, at every airport', () => {
    let checked = 0;
    const kinds = new Set<string>();
    for (const level of LEVELS.filter((l) => !l.tutorial)) {
      const g = new Game(level);
      for (let i = 0; i < 12000 && !g.over; i++) {
        // The bot decides once a game second, as it is built to (src/bot/controller.ts): ticking it every
        // 0.1 s step made this test ten times slower without offering any more phrases.
        if (i % 10 === 0) botTick(g);
        g.step(0.1);
        if (i % 50) continue;
        for (const ac of g.aircraft) {
          for (const c of candidates(g, ac)) {
            const p = parseCommand(`${ac.callsign} ${c.phrase}`, g);
            expect(p.ok, `${level.id}: "${c.phrase}"`).toBe(true);
            if (!p.ok) continue;
            expect(p.command.callsign).toBe(ac.callsign);
            expect(SAME[c.kind] ?? [c.kind], `${level.id}: "${c.phrase}" gave ${p.command.kind}`).toContain(p.command.kind);
            if (c.kind === 'exitVia') expect(c.phrase.toUpperCase()).toContain(p.command.taxiway!);
            if (c.kind === 'taxi' && /intersection| at /.test(c.phrase)) expect(c.phrase.toUpperCase()).toContain(p.command.intersection!);
            if (c.kind === 'lineUpBehind' || c.kind === 'follow' || c.kind === 'behind' || c.kind === 'giveWay') expect(p.command.traffic).toBeTruthy();
            checked++;
            kinds.add(c.kind);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(500);
    for (const k of ['clearLand', 'clearTakeoff', 'lineUp', 'taxi', 'goAround', 'exitVia', 'holdPosition', 'continueApproach']) expect(kinds).toContain(k);
  }, 120_000);

  it('suggests callsigns first, then the instructions for that aircraft', () => {
    const g = quietGame('san-day');
    const a = g.spawnArrival()!;
    const d = g.spawnDeparture()!;
    const cs = suggest('', g);
    expect(cs.map((s) => s.callsign).sort()).toEqual([a.callsign, d.callsign].sort());
    expect(cs.every((s) => !s.complete && s.text.endsWith(' '))).toBe(true);
    // Part of the code, the telephony name or the flight number all find it.
    const num = d.callsign.replace(/^[A-Z]+/, '');
    expect(suggest(d.callsign.slice(0, 2).toLowerCase(), g).map((s) => s.callsign)).toContain(d.callsign);
    expect(suggest(num, g).map((s) => s.callsign)).toContain(d.callsign);
    expect(suggest(`${d.spoken.split(' ')[0].slice(0, 4)}`, g).map((s) => s.callsign)).toContain(d.callsign);
    // After the callsign: what the departure at its stand can be told.
    const after = suggest(`${d.callsign} `, g);
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((s) => s.complete && s.callsign === d.callsign && s.kind === 'taxi')).toBe(true);
    expect(after[0].text).toBe(`${d.callsign} runway 27, taxi`);
    // The spoken form works as the lead too.
    expect(suggest(`${d.spoken} `, g)[0].callsign).toBe(d.callsign);
  });

  it('abbreviations and letter keys expand into full phraseology', () => {
    const g = quietGame('san-day');
    const a = g.spawnArrival()!;
    const top = (q: string, sel?: string) => suggest(q, g, { selected: sel })[0]?.text;
    expect(top(`${a.callsign} ctl`)).toBe(`${a.callsign} runway 27, cleared to land`);
    expect(top(`${a.callsign} l`)).toBe(`${a.callsign} runway 27, cleared to land`);
    expect(top(`${a.callsign} ga`)).toBe(`${a.callsign} go around`);
    expect(top(`${a.callsign} cle`)).toBe(`${a.callsign} runway 27, cleared to land`);
    expect(top(`${a.callsign} go`)).toBe(`${a.callsign} go around`);
    // With an aircraft selected on the map, the callsign may be left out.
    expect(top('ctl', a.callsign)).toBe(`${a.callsign} runway 27, cleared to land`);
    // Nonsense gives nothing to pick.
    expect(suggest(`${a.callsign} zzz`, g)).toEqual([]);
  });

  it('offers each usable runway exit by name, the one nearest the gate first (FAA 3-10-9 a)', () => {
    const g = quietGame('san-day');
    const a = g.spawnArrival()!;
    const exits = g.exitOptions(a).filter((e) => e.valid && e.reachable);
    const s = suggest(`${a.callsign} turn`, g).filter((x) => x.kind === 'exitVia');
    expect(s.length).toBe(Math.min(exits.length, 6));
    expect(s[0].label).toMatch(new RegExp(`turn (left|right) ${g.suggestedExit(a)}$`));
  });

  it('ICAO wording at ICAO airports (Doc 4444 12.3, SERA App. 1)', () => {
    const g = quietGame('lhr-westerly');
    const a = g.spawnArrival()!;
    const d = g.spawnDeparture()!;
    const labels = (cs: string) => suggest(`${cs} `, g, { limit: 20 }).map((s) => s.label);
    expect(labels(a.callsign)).toContain('continue approach');
    expect(labels(a.callsign).some((l) => /^(if able, )?vacate via \w+$/.test(l))).toBe(true);
    expect(labels(d.callsign)[0]).toBe(`taxi to holding point runway ${d.runway.name}`);
  });

  it('respects the multiplayer role: Ground is not offered tower instructions', () => {
    const g = quietGame('san-day');
    const a = g.spawnArrival()!;
    expect(suggest(`${a.callsign} `, g, { role: 'ground' })).toEqual([]);
    expect(suggest(`${a.callsign} `, g, { role: 'tower' }).length).toBeGreaterThan(0);
  });
});
