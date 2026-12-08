import { describe, expect, it } from 'vitest';
import { normalize, parseCommand } from '../src/sim/phraseology';
import { quietGame } from './helpers';

describe('phraseology parser', () => {
  const g = quietGame();
  const arr = g.spawnArrival({ dist: 9000, force: true })!;
  const tel = arr.spoken.replace(/ heavy$/, '');

  it('normalises spoken digits', () => {
    expect(normalize('Runway two seven, cleared to land')).toEqual(['runway', '27', 'cleared', 'to', 'land']);
    expect(normalize('runway 2 5 left')).toEqual(['runway', '25', 'left']);
  });

  it('parses ICAO callsign + instruction + runway', () => {
    const r = parseCommand(`${arr.callsign} cleared to land runway 27`, g);
    expect(r).toEqual({ ok: true, command: { callsign: arr.callsign, kind: 'clearLand', runway: '27' } });
  });

  it('parses telephony callsigns with spoken numbers', () => {
    const num = arr.callsign.replace(/^[A-Z]+/, '');
    const spokenNum = num.split('').map((d) => ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'][+d]).join(' ');
    const name = tel.replace(/ \d+$/, '');
    const r = parseCommand(`${name} ${spokenNum}, runway two seven, cleared to land.`, g);
    expect(r.ok && r.command).toEqual({ callsign: arr.callsign, kind: 'clearLand', runway: '27' });
  });

  it('recognises the main instructions', () => {
    const cases: [string, string][] = [
      ['go around', 'goAround'],
      ['runway 27 line up and wait', 'lineUp'],
      ['runway 27 cleared for takeoff', 'clearTakeoff'],
      ['cross runway 22', 'cross'],
      ['hold position', 'holdPosition'],
      ['continue taxi', 'continueTaxi'],
      ['taxi to the gate', 'taxi'],
      ['cancel takeoff clearance', 'cancelTakeoff'],
    ];
    for (const [text, kind] of cases) {
      const r = parseCommand(`${arr.callsign} ${text}`, g);
      expect(r.ok && r.command.kind, text).toBe(kind);
    }
  });

  it('falls back to the selected aircraft and reports unknown instructions', () => {
    expect(parseCommand('cleared to land', g, arr.callsign).ok).toBe(true);
    expect(parseCommand('cleared to land', g).ok).toBe(false);
    expect(parseCommand(`${arr.callsign} do a barrel roll`, g).ok).toBe(false);
  });

  it('parses runway designators with sides', () => {
    const r = parseCommand(`${arr.callsign} runway two five left cleared to land`, g);
    expect(r.ok && r.command.runway).toBe('25L');
  });
});
