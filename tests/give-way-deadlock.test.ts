import { describe, expect, it } from 'vitest';
import { LESSONS } from '../src/sim/debrief';
import { COMMAND_KEYS, type Aircraft, type Game, PENALTY } from '../src/sim/game';
import { parseCommand } from '../src/sim/phraseology';
import { quietGame, runUntil } from './helpers';

/*
 * Give way / follow / behind that would leave two aircraft waiting for each other (src/sim/taxi.ts header).
 *   Pilot queries an unclear clearance: 14 CFR 91.123(a) ("shall immediately request clarification
 *   from ATC"); SERA.8015(b)(2) ("shall inform ATC if an air traffic control clearance is not
 *   satisfactory").
 *   Cancelling: a new instruction replaces the old one. FAA 7110.65 3-7-2 ¶1 "CONTINUE TAXIING";
 *   ICAO Doc 4444 12.3.4.7 has no "continue taxi", so the taxi instruction is re-issued.
 */

function place(g: Game, ac: Aircraft, route: string[], along = 0): Aircraft {
  ac.phase = 'taxi';
  ac.waitReason = undefined;
  ac.route = route;
  ac.seg = 0;
  const a = g.airport.nodes.get(route[0])!.pos;
  const b = g.airport.nodes.get(route[1])!.pos;
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  ac.pos = { x: a.x + ((b.x - a.x) * along) / L, y: a.y + ((b.y - a.y) * along) / L };
  ac.speed = 0;
  return ac;
}

/** KSAN head-on on taxiway B (same set-up as taxi-instructions.test.ts). */
function headOn(icao = false) {
  const g = quietGame('san-day', { readbackErrorChance: 0 });
  if (icao) g.airport.region = 'ICAO';
  const a = place(g, g.spawnDeparture()!, ['B8', 'B7', 'BW', 'B5', 'B4', 'B3'], 120);
  const x = place(g, g.spawnDeparture()!, ['HB4', 'B4', 'B5', 'BW', 'L8']);
  runUntil(g, () => a.headOn != null && x.headOn != null, 300);
  return { g, a, x };
}

const pilotSaid = (g: Game, ac: Aircraft) => g.log.filter((m) => m.who === 'pilot' && m.callsign === ac.callsign).map((m) => m.text);
const gap = (a: Aircraft, b: Aircraft) => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);

describe('give way to each other: the pilot queries it (14 CFR 91.123(a), SERA.8015(b)(2))', () => {
  for (const icao of [false, true]) {
    const kind = icao ? 'giveWay' : 'behind';
    it(`${icao ? 'ICAO' : 'FAA'}: second "${kind}" is queried, not obeyed, and costs a little`, () => {
      const { g, a, x } = headOn(icao);
      expect(g.issue({ callsign: x.callsign, kind, traffic: a.callsign }).ok).toBe(true);
      const before = g.score;
      const r = g.issue({ callsign: a.callsign, kind, traffic: x.callsign });
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(icao ? /re-issue .* taxi instruction/ : /"continue taxiing"/);
      expect(pilotSaid(g, a).at(-1)).toMatch(/Ground, .*confirm (give way to|hold for) the .*\? We understood the .* was told to (give way to|hold for) us\./);
      expect(a.sequence ?? null).toBeNull();
      expect(g.score).toBe(before + PENALTY.conflictingInstruction);
      expect(g.scoreEvents.at(-1)?.rule).toBe('conflictingInstruction');
      // The first instruction stands, so traffic flows.
      expect(runUntil(g, () => a.phase !== 'taxi' && x.phase !== 'taxi', 900)).toBe(true);
    });
  }

  it('head-on traffic cannot be followed: not offered, and typed "follow" is queried', () => {
    const { g, a, x } = headOn();
    expect(g.available(a)).not.toContain('follow');
    const before = g.score;
    expect(g.issue({ callsign: a.callsign, kind: 'follow', traffic: x.callsign }).ok).toBe(false);
    expect(pilotSaid(g, a).at(-1)).toMatch(/can't follow the .*, it is coming toward us\. Behind it\?/);
    expect(a.sequence ?? null).toBeNull();
    expect(g.score).toBe(before);
  });

  it('a hold only implied by "continue taxiing" to the other is not queried: the order swaps', () => {
    const { g, a, x } = headOn();
    expect(g.issue({ callsign: a.callsign, kind: 'continueTaxi' }).ok).toBe(true);
    expect(x.sequence?.implicit).toBe(true);
    const before = g.score;
    expect(g.issue({ callsign: a.callsign, kind: 'behind', traffic: x.callsign }).ok).toBe(true);
    expect(x.sequence ?? null).toBeNull();
    expect(g.score).toBe(before);
  });

  it('a lesson explains it in the debrief', () => {
    expect(LESSONS.conflictingInstruction.tip).toMatch(/91\.123\(a\)/);
  });
});

describe('a give way can always be cancelled', () => {
  it('FAA: "continue taxiing" (C) cancels a give way; the other aircraft then holds for it', () => {
    const { g, a, x } = headOn();
    expect(g.issue({ callsign: x.callsign, kind: 'behind', traffic: a.callsign }).ok).toBe(true);
    runUntil(g, () => x.speed < 0.5, 60);
    expect(g.available(x)).toContain('continueTaxi');
    expect(COMMAND_KEYS.continueTaxi).toBe('C');
    const p = parseCommand(`${x.callsign} continue taxiing`, g);
    expect(p.ok && p.command.kind).toBe('continueTaxi');
    expect(g.issue({ callsign: x.callsign, kind: 'continueTaxi' }).ok).toBe(true);
    expect(x.sequence ?? null).toBeNull();
    expect(a.sequence).toMatchObject({ cs: x.callsign, implicit: true });
    let minGap = Infinity;
    runUntil(g, () => {
      minGap = Math.min(minGap, gap(a, x));
      return a.phase !== 'taxi' && x.phase !== 'taxi';
    }, 900);
    expect(minGap).toBeGreaterThan(40);
    expect(x.phase).toBe('holding');
    expect(a.phase).toBe('holding');
  });

  it('ICAO: a re-issued taxi instruction cancels a give way', () => {
    const { g, a, x } = headOn(true);
    expect(g.issue({ callsign: x.callsign, kind: 'giveWay', traffic: a.callsign }).ok).toBe(true);
    runUntil(g, () => x.speed < 0.5, 60);
    expect(g.available(x)).toContain('taxi');
    expect(g.issue({ callsign: x.callsign, kind: 'taxi' }).ok).toBe(true);
    expect(x.sequence ?? null).toBeNull();
    expect(runUntil(g, () => a.phase !== 'taxi' && x.phase !== 'taxi', 900)).toBe(true);
  });
});

describe('an existing circular wait (e.g. an older saved shift) recovers', () => {
  for (const icao of [false, true]) {
    it(`${icao ? 'ICAO' : 'FAA'}: pilots report it and ask; the resume instruction breaks it`, () => {
      const { g, a, x } = headOn(icao);
      const k = icao ? 'giveWay' : 'behind';
      // Forced directly, as the old version allowed.
      a.sequence = { kind: k, cs: x.callsign };
      x.sequence = { kind: k, cs: a.callsign };
      a.headOn = null;
      x.headOn = null;
      g.advance(20);
      expect(a.speed).toBe(0);
      expect(x.speed).toBe(0);
      const calls = g.log.filter((m) => /appears to be holding for us, request instructions/.test(m.text));
      expect(calls).toHaveLength(1);
      expect(g.needsTaxiInstruction(a)).toBe(true);
      expect(g.statusText(a)).toMatch(/request instructions/);
      const resume = icao ? 'taxi' : 'continueTaxi';
      expect(g.available(a)).toContain(resume);
      expect(g.issue({ callsign: a.callsign, kind: resume }).ok).toBe(true);
      expect(a.sequence ?? null).toBeNull();
      expect(x.sequence?.cs).toBe(a.callsign);
      let minGap = Infinity;
      runUntil(g, () => {
        minGap = Math.min(minGap, gap(a, x));
        return a.phase !== 'taxi' && x.phase !== 'taxi';
      }, 900);
      expect(minGap).toBeGreaterThan(40);
      expect(a.phase).toBe('holding');
      expect(x.phase).toBe('holding');
    });
  }

});

describe('which sequencing words are offered depends on how the traffic meets the route', () => {
  it('traffic ahead on the same taxiway, same direction: only "follow" (nothing left to pass in front)', () => {
    for (const icao of [false, true]) {
      const g = quietGame('san-day', { readbackErrorChance: 0 });
      if (icao) g.airport.region = 'ICAO';
      const x = place(g, g.spawnDeparture()!, ['BW', 'B5', 'B4', 'B3'], 250);
      const a = place(g, g.spawnDeparture()!, ['BW', 'B5', 'B4', 'B3'], 100);
      expect(g.taxiRelation(a, x)).toBe('ahead');
      expect(g.suggestions(a).traffic).toBe(x.callsign);
      expect(g.available(a)).toContain('follow');
      expect(g.available(a)).not.toContain(icao ? 'giveWay' : 'behind');
      expect(g.issue({ callsign: a.callsign, kind: 'follow', traffic: x.callsign }).ok).toBe(true);
    }
  });

  it('traffic joining the route at a junction and going the same way: "follow" and "behind" / "give way"', () => {
    const g = quietGame('san-day', { readbackErrorChance: 0 });
    const x = place(g, g.spawnDeparture()!, ['HB4', 'B4', 'B3']);
    const a = place(g, g.spawnDeparture()!, ['B5', 'B4', 'B3'], 300);
    expect(g.taxiRelation(a, x)).toBe('merging');
    expect(g.suggestions(a).traffic).toBe(x.callsign);
    expect(g.available(a)).toEqual(expect.arrayContaining(['follow', 'behind']));
  });

  it('typed instructions are checked against the traffic they name, not the default one', () => {
    const g = quietGame('san-day', { readbackErrorChance: 0 });
    const lead = place(g, g.spawnDeparture()!, ['BW', 'B5', 'B4', 'B3'], 250);
    const a = place(g, g.spawnDeparture()!, ['BW', 'B5', 'B4', 'B3'], 100);
    const joining = place(g, g.spawnDeparture()!, ['HB4', 'B4', 'B3']);
    expect(g.taxiRelation(a, joining)).toBe('merging');
    // "Behind" the joining aircraft works even though the nearest traffic (the lead) only offers follow.
    expect(g.issue({ callsign: a.callsign, kind: 'behind', traffic: joining.callsign }).ok).toBe(true);
    expect(a.sequence?.cs).toBe(joining.callsign);
    // Traffic behind us is no traffic to follow: queried, nothing set.
    expect(g.issue({ callsign: lead.callsign, kind: 'follow', traffic: a.callsign }).ok).toBe(false);
    expect(pilotSaid(g, lead).at(-1)).toMatch(/is not on our way/);
    expect(lead.sequence ?? null).toBeNull();
  });
});
