import { describe, expect, it } from 'vitest';
import { Game } from '../src/sim/game';
import { levelById } from '../src/sim/levels';
import { WeatherSim, type WeatherState, significantChange } from '../src/sim/weather';
import { quietLevel, runUntil } from './helpers';

const C = { x: 0, y: 0 };
const base = { windDir: 270, windKt: 10, visibilitySm: 10, wet: false, label: 'Clear', tempC: 18, dewC: 9, qnh: 1015 };

function state(over: Partial<WeatherState> = {}): WeatherState {
  return { windDir: 270, windKt: 10, gustKt: 0, visibilityM: 9999, ceilingFt: null, precip: '', tempC: 15, dewC: 9, qnh: 1013, wet: false, label: '', ...over };
}

describe('METAR', () => {
  it('ICAO format: wind, 9999, NSC, temperatures, QNH', () => {
    const w = new WeatherSim(base, C, 1);
    expect(w.metar('EGLL', 'ICAO', 14 * 3600 + 20 * 60)).toBe('EGLL 081400Z 27010KT 9999 NSC 18/09 Q1015');
  });
  it('FAA format: statute miles, CLR and altimeter in inches', () => {
    const w = new WeatherSim(base, C, 1);
    expect(w.metar('KSAN', 'FAA', 14 * 3600 + 40 * 60)).toBe('KSAN 081430Z 27010KT 10SM CLR 18/09 A2997');
  });
  it('gusts, fractional visibility, RVR, fog and an overcast ceiling', () => {
    const w = new WeatherSim({ ...base, windKt: 22, gustKt: 34, visibilitySm: 0.25, ceilingFt: 200, label: 'Fog' }, C, 1);
    expect(w.metar('KSAN', 'FAA', 7 * 3600, '27')).toBe('KSAN 080700Z 27022G34KT 1/4SM R27/1700FT FG OVC002 18/09 A2997');
    expect(w.metar('EGLL', 'ICAO', 7 * 3600, '27R')).toBe('EGLL 080700Z 27022G34KT 0400 R27R/0525 FG OVC002 18/09 Q1015');
  });
  it('negative temperatures use M', () => {
    const w = new WeatherSim({ ...base, tempC: -3, dewC: -7 }, C, 1);
    expect(w.metar('EDDM', 'ICAO', 0)).toContain(' M03/M07 ');
  });
});

describe('significant change (SPECI criteria)', () => {
  it('small drift does not change the ATIS', () => {
    expect(significantChange(state(), state({ windDir: 290, windKt: 13 }))).toBe(false);
  });
  it('a 60 degree wind shift at 10 kt or more does', () => {
    expect(significantChange(state(), state({ windDir: 330, windKt: 12 }))).toBe(true);
  });
  it('visibility and ceiling thresholds do', () => {
    expect(significantChange(state(), state({ visibilityM: 4000 }))).toBe(true);
    expect(significantChange(state({ ceilingFt: 1200 }), state({ ceilingFt: 900 }))).toBe(true);
  });
  it('onset of a thunderstorm and a QNH change do', () => {
    expect(significantChange(state(), state({ precip: 'TSRA' }))).toBe(true);
    expect(significantChange(state(), state({ qnh: 1012 }))).toBe(true);
  });
});

describe('live weather', () => {
  it('a scripted fog change raises a new ATIS letter and puts LVP in force', () => {
    const w = new WeatherSim(base, C, 3, [{ at: 10, over: 60, visibilityM: 400, ceilingFt: 100, precip: 'FG' }]);
    expect(w.atisLetter).toBe('A');
    expect(w.lvp).toBe(false);
    for (let i = 0; i < 1000; i++) w.update(0.1);
    expect(w.atisLetter).not.toBe('A');
    expect(w.lvp).toBe(true);
    expect(w.reported.precip).toBe('FG');
  });

  it('is deterministic for a seed', () => {
    const run = () => {
      const w = new WeatherSim(base, C, 9, [], { from: 0, every: [60, 90], maxIntensity: 3 });
      for (let i = 0; i < 6000; i++) w.update(0.1);
      return JSON.stringify([w.state, w.cells]);
    };
    expect(run()).toBe(run());
  });

  it('storm cells drift downwind across the field and bring gusts and rain', () => {
    const w = new WeatherSim(base, C, 5, [], { from: 0, every: [9999, 9999], maxIntensity: 3, spread: 0 });
    w.update(0.1);
    expect(w.cells).toHaveLength(1);
    const c = w.cells[0];
    // Wind from 270 means the cell starts west of the field and moves east.
    expect(c.pos.x).toBeLessThan(-10000);
    expect(c.vel.x).toBeGreaterThan(0);
    let wet = false;
    let gusts = 0;
    for (let i = 0; i < 30000 && w.cells.length; i++) {
      w.update(0.1);
      wet ||= w.state.wet;
      gusts = Math.max(gusts, w.state.gustKt);
    }
    expect(wet).toBe(true);
    expect(gusts).toBeGreaterThan(20);
  });

  it('the runway dries about 15 minutes after the rain stops', () => {
    const w = new WeatherSim(base, C, 1, [{ at: 1, over: 1, precip: 'RA' }, { at: 60, over: 1, precip: '' }]);
    for (let i = 0; i < 600; i++) w.update(0.1);
    expect(w.state.wet).toBe(true);
    for (let i = 0; i < 6000; i++) w.update(0.1);
    expect(w.state.wet).toBe(true);
    for (let i = 0; i < 4000; i++) w.update(0.1);
    expect(w.state.wet).toBe(false);
  });

  it('wind components: headwind and crosswind for a runway', () => {
    const w = new WeatherSim({ ...base, windDir: 300, windKt: 20 }, C, 1);
    const c = w.components(270, w.reported);
    expect(c.head).toBeCloseTo(17.32, 1);
    expect(c.cross).toBeCloseTo(10, 1);
  });
});

describe('weather in the game', () => {
  it('fog thickening below the LVP visibility is reported, so low visibility procedures start (san-marine)', () => {
    expect(significantChange(state({ visibilityM: 750 }), state({ visibilityM: 550 }))).toBe(true);
    const g = new Game(quietLevel('san-marine'));
    expect(runUntil(g, () => g.wx.lvp, 700)).toBe(true);
  });

  it('pilots report the current ATIS letter', () => {
    const g = new Game(quietLevel('san-day', { weatherChanges: [{ at: 5, over: 5, windDir: 200, windKt: 20 }] }));
    g.advance(30);
    expect(g.wx.atisWord).not.toBe('Alpha');
    const dep = g.spawnDeparture()!;
    expect(g.log.some((m) => m.callsign === dep.callsign && m.text.includes(`information ${g.wx.atisWord}`))).toBe(true);
  });

  it('pilots refuse to take off into a storm cell on the departure path', () => {
    const g = new Game(quietLevel('san-day'));
    const dep = g.spawnDeparture()!;
    g.issue({ callsign: dep.callsign, kind: 'taxi' });
    expect(runUntil(g, () => dep.waitReason === 'holdingPoint', 600)).toBe(true);
    const r = g.airport.runways[0];
    const far = r.ends[0] === dep.runway ? r.ends[1] : r.ends[0];
    g.wx.cells.push({ id: 99, pos: { ...far.threshold }, radius: 2000, intensity: 3, vel: { x: 0, y: 0 } });
    const res = g.issue({ callsign: dep.callsign, kind: 'clearTakeoff' });
    expect(res.ok).toBe(false);
    expect(g.statusText(dep)).toMatch(/storm/);
  });

  it('an arrival goes around for a cell on final, without a penalty', () => {
    const g = new Game(quietLevel('san-day'));
    const arr = g.spawnArrival({ dist: 9000, force: true })!;
    g.wx.cells.push({ id: 98, pos: g.finalPos(arr.runway, 3000), radius: 1500, intensity: 2, vel: { x: 0, y: 0 } });
    expect(runUntil(g, () => arr.phase === 'goaround', 120)).toBe(true);
    expect(g.score).toBe(0);
  });

  it('LVP: a departure rolling ahead of an arrival inside 2 NM is penalised', () => {
    const g = new Game(quietLevel('san-day', { weather: { ...levelById('san-day').weather, visibilitySm: 0.25, ceilingFt: 100 } }));
    expect(g.wx.lvp).toBe(true);
    const dep = g.spawnDeparture()!;
    g.issue({ callsign: dep.callsign, kind: 'taxi' });
    expect(runUntil(g, () => dep.waitReason === 'holdingPoint', 900)).toBe(true);
    g.spawnArrival({ dist: 3200, force: true });
    g.issue({ callsign: dep.callsign, kind: 'clearTakeoff' });
    runUntil(g, () => dep.phase === 'takeoff' || g.over !== null, 60);
    expect(g.scoreEvents.some((e) => /ILS sensitive/.test(e.reason))).toBe(true);
  });
});
