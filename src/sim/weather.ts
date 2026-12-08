import { type Vec, add, dirFromHeading, dist, dot, scale, sub } from './geom';
import { Rng } from './rng';
import type { Region } from './wake';

/**
 * Live weather for a shift: the surface wind drifts and gusts, scripted changes (fronts, fog
 * burning off, sand rising) blend in over time, and thunderstorm cells drift across the field.
 * The observed state is reported as a METAR and an ATIS letter that only advances on a
 * significant change, using the SPECI criteria of ICAO Annex 3 (4.4.2) as the trigger.
 *
 * Pure simulation: no DOM. All randomness comes from its own seeded Rng so it is reproducible.
 */

/** Present weather, in METAR notation. */
export type Precip = '' | '-RA' | 'RA' | '+RA' | '-SHRA' | 'SHRA' | 'TSRA' | '+TSRA' | 'BR' | 'FG' | 'HZ' | 'DU' | 'BLSA' | 'SA';

/** Weather a level starts with. `visibilitySm` is statute miles (converted to metres internally). */
export interface WeatherSpec {
  windDir: number;
  windKt: number;
  gustKt?: number;
  visibilitySm: number;
  ceilingFt?: number;
  wet: boolean;
  label: string;
  precip?: Precip;
  tempC?: number;
  dewC?: number;
  qnh?: number;
}

/** A scripted change: from `at` seconds, blend to the new values over `over` seconds. */
export interface WeatherChange {
  at: number;
  over?: number;
  windDir?: number;
  windKt?: number;
  /** 0 removes gusts. */
  gustKt?: number;
  visibilityM?: number;
  /** 0 removes the ceiling. */
  ceilingFt?: number;
  precip?: Precip;
  qnh?: number;
  label?: string;
}

/** Thunderstorm cells that drift across the area. */
export interface CellSpec {
  /** First cell appears after this many seconds. */
  from: number;
  /** Seconds between cells, [min, max]. */
  every: [number, number];
  /** Strongest intensity (1 light, 2 moderate, 3 heavy with lightning). */
  maxIntensity: 1 | 2 | 3;
  /** How far either side of the field the cells' tracks may pass, metres. */
  spread?: number;
  /** Stop making new cells after this time. */
  until?: number;
}

export interface Cell {
  id: number;
  pos: Vec;
  radius: number;
  intensity: 1 | 2 | 3;
  vel: Vec;
}

export interface WeatherState {
  windDir: number;
  windKt: number;
  gustKt: number;
  visibilityM: number;
  ceilingFt: number | null;
  precip: Precip;
  tempC: number;
  dewC: number;
  qnh: number;
  wet: boolean;
  label: string;
}

/** Below these the airport is in low visibility procedures (typical LVP entry: RVR 550 m / ceiling 200 ft). */
export const LVP_VIS_M = 600;
export const LVP_CEILING_FT = 200;

const SM = 1609.34;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const PHONETIC = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel', 'India', 'Juliett', 'Kilo', 'Lima', 'Mike',
  'November', 'Oscar', 'Papa', 'Quebec', 'Romeo', 'Sierra', 'Tango', 'Uniform', 'Victor', 'Whiskey', 'X-ray', 'Yankee', 'Zulu'];

export class WeatherSim {
  /** The current (continuously varying) weather. */
  state: WeatherState;
  /** What the current ATIS broadcast says; only changes on a significant change. */
  reported: WeatherState;
  atisIndex = 0;
  cells: Cell[] = [];
  private base: WeatherState;
  private changes: WeatherChange[];
  private active: { from: WeatherState; to: Partial<WeatherState>; start: number; over: number } | null = null;
  private rng: Rng;
  private noiseT = 0;
  private dirNoise = 0;
  private spdNoise = 0;
  private nextCell: number;
  private cellId = 0;
  private dryAt: number | null = null;
  private t = 0;

  constructor(
    spec: WeatherSpec,
    private readonly center: Vec,
    seed: number,
    changes: WeatherChange[] = [],
    private readonly cellSpec?: CellSpec,
  ) {
    this.rng = new Rng(seed ^ 0x5eed);
    this.base = {
      windDir: spec.windDir,
      windKt: spec.windKt,
      gustKt: spec.gustKt ?? 0,
      visibilityM: Math.min(10 * SM, spec.visibilitySm * SM),
      ceilingFt: spec.ceilingFt ?? null,
      precip: spec.precip ?? defaultPrecip(spec),
      tempC: spec.tempC ?? 15,
      dewC: spec.dewC ?? 9,
      qnh: spec.qnh ?? 1013,
      wet: spec.wet,
      label: spec.label,
    };
    this.state = { ...this.base };
    this.reported = roundForReport(this.base);
    this.changes = [...changes].sort((a, b) => a.at - b.at);
    this.nextCell = cellSpec ? cellSpec.from : Infinity;
  }

  get atisLetter(): string {
    return LETTERS[this.atisIndex % 26];
  }

  get atisWord(): string {
    return PHONETIC[this.atisIndex % 26];
  }

  /** Low visibility procedures in force (based on the reported weather). */
  get lvp(): boolean {
    return this.reported.visibilityM < LVP_VIS_M || (this.reported.ceilingFt !== null && this.reported.ceilingFt < LVP_CEILING_FT);
  }

  /**
   * Advance the weather. Returns true when a new ATIS letter became current (a significant change).
   */
  update(dt: number): boolean {
    this.t += dt;
    // Scripted changes.
    while (this.changes.length && this.changes[0].at <= this.t) {
      const c = this.changes.shift()!;
      this.finishActive();
      const to: Partial<WeatherState> = {};
      if (c.windDir !== undefined) to.windDir = c.windDir;
      if (c.windKt !== undefined) to.windKt = c.windKt;
      if (c.gustKt !== undefined) to.gustKt = c.gustKt;
      if (c.visibilityM !== undefined) to.visibilityM = c.visibilityM;
      if (c.ceilingFt !== undefined) to.ceilingFt = c.ceilingFt || null;
      if (c.qnh !== undefined) to.qnh = c.qnh;
      if (c.precip !== undefined) to.precip = c.precip;
      if (c.label !== undefined) to.label = c.label;
      this.active = { from: { ...this.base }, to, start: this.t, over: Math.max(1, c.over ?? 120) };
    }
    if (this.active) {
      const k = Math.min(1, (this.t - this.active.start) / this.active.over);
      const { from, to } = this.active;
      const lerp = (a: number, b: number | undefined) => (b === undefined ? a : a + (b - a) * k);
      this.base.windDir = to.windDir === undefined ? from.windDir : normDeg(from.windDir + angleDiff(from.windDir, to.windDir) * k);
      this.base.windKt = lerp(from.windKt, to.windKt);
      this.base.gustKt = lerp(from.gustKt, to.gustKt);
      this.base.visibilityM = lerp(from.visibilityM, to.visibilityM);
      if (to.ceilingFt !== undefined) {
        if (to.ceilingFt === null) this.base.ceilingFt = k >= 1 ? null : from.ceilingFt;
        else this.base.ceilingFt = lerp(from.ceilingFt ?? 5000, to.ceilingFt);
      }
      this.base.qnh = lerp(from.qnh, to.qnh);
      // Discrete things switch halfway through the change.
      if (k >= 0.5) {
        if (to.precip !== undefined) this.base.precip = to.precip;
        if (to.label !== undefined) this.base.label = to.label;
      }
      if (k >= 1) this.active = null;
    }
    // Small random drift in the wind, re-sampled every 15 s and mean-reverting.
    this.noiseT -= dt;
    if (this.noiseT <= 0) {
      this.noiseT = 15;
      this.dirNoise = this.dirNoise * 0.6 + this.rng.range(-6, 6);
      this.spdNoise = this.spdNoise * 0.6 + this.rng.range(-1.5, 1.5);
    }
    this.updateCells(dt);
    // Combine the base weather with storm cells near the field.
    const s: WeatherState = { ...this.base };
    s.windDir = normDeg(this.base.windDir + this.dirNoise);
    s.windKt = Math.max(0, this.base.windKt + this.spdNoise);
    const near = this.cellNearField();
    if (near) {
      const k = near.factor;
      s.gustKt = Math.max(s.gustKt, s.windKt + 10 * near.cell.intensity * k);
      s.windKt += 4 * near.cell.intensity * k;
      s.visibilityM = Math.min(s.visibilityM, [16000, 6000, 3000, 1500][near.cell.intensity] / Math.max(0.35, k));
      s.precip = near.cell.intensity === 3 ? '+TSRA' : near.cell.intensity === 2 ? 'TSRA' : 'SHRA';
      s.ceilingFt = Math.min(s.ceilingFt ?? 99999, 2500 - 400 * near.cell.intensity);
    }
    // Rain wets the runway; it dries about 15 minutes after the rain stops.
    if (isRain(s.precip)) {
      s.wet = true;
      this.dryAt = null;
    } else if (this.state.wet && !this.base.wet) {
      if (this.dryAt === null) this.dryAt = this.t + 900;
      s.wet = this.t < this.dryAt;
    }
    this.state = s;
    if (significantChange(this.reported, s)) {
      this.reported = roundForReport(s);
      this.atisIndex++;
      return true;
    }
    return false;
  }

  private finishActive(): void {
    if (!this.active) return;
    const { to } = this.active;
    Object.assign(this.base, to);
    this.active = null;
  }

  private updateCells(dt: number): void {
    const spec = this.cellSpec;
    if (spec && this.t >= this.nextCell && (spec.until === undefined || this.t < spec.until)) {
      this.nextCell = this.t + this.rng.range(spec.every[0], spec.every[1]);
      // Cells drift downwind with the steering flow (from the wind direction), at about 20 knots.
      const toward = dirFromHeading(this.base.windDir + 180);
      const across = { x: -toward.y, y: toward.x };
      const offset = this.rng.range(-(spec.spread ?? 5000), spec.spread ?? 5000);
      const start = add(sub(this.center, scale(toward, 16000)), scale(across, offset));
      const intensity = Math.min(spec.maxIntensity, 1 + Math.floor(this.rng.range(0, spec.maxIntensity))) as 1 | 2 | 3;
      this.cells.push({ id: ++this.cellId, pos: start, radius: this.rng.range(1600, 2600), intensity, vel: scale(toward, this.rng.range(8, 12)) });
    }
    for (const c of this.cells) c.pos = add(c.pos, scale(c.vel, dt));
    this.cells = this.cells.filter((c) => dist(c.pos, this.center) < 20000);
  }

  /** The strongest cell close enough to affect the field's weather, with how strongly (0..1). */
  private cellNearField(): { cell: Cell; factor: number } | null {
    let best: { cell: Cell; factor: number } | null = null;
    for (const c of this.cells) {
      const d = dist(c.pos, this.center);
      const reach = c.radius + 2500;
      if (d > reach) continue;
      const factor = Math.min(1, (reach - d) / 2500);
      if (!best || c.intensity * factor > best.cell.intensity * best.factor) best = { cell: c, factor };
    }
    return best;
  }

  /** The strongest cell (intensity >= min) touching the segment a→b, if any. */
  cellOnPath(a: Vec, b: Vec, minIntensity = 2): Cell | null {
    let best: Cell | null = null;
    for (const c of this.cells) {
      if (c.intensity < minIntensity) continue;
      if (distToSegment(c.pos, a, b) < c.radius && (!best || c.intensity > best.intensity)) best = c;
    }
    return best;
  }

  /** Headwind (+) / tailwind (-) and crosswind (+ from the right) components for a runway heading, knots. */
  components(heading: number, w: WeatherState = this.state): { head: number; cross: number; gustHead: number; gustCross: number } {
    const rel = ((w.windDir - heading + 540) % 360) - 180;
    const r = (rel * Math.PI) / 180;
    return {
      head: w.windKt * Math.cos(r),
      cross: w.windKt * Math.sin(r),
      gustHead: (w.gustKt || w.windKt) * Math.cos(r),
      gustCross: (w.gustKt || w.windKt) * Math.sin(r),
    };
  }

  /** Coded METAR for the reported weather. `runway` adds an RVR group in low visibility. */
  metar(icao: string, region: Region, clockSec: number, runway?: string, w: WeatherState = this.reported): string {
    const day = 8;
    const obs = Math.floor(clockSec / 1800) * 1800;
    const hh = Math.floor(obs / 3600) % 24;
    const mm = Math.floor(obs / 60) % 60;
    const parts = [icao, `${pad(day, 2)}${pad(hh, 2)}${pad(mm, 2)}Z`, windGroup(w)];
    parts.push(region === 'FAA' ? visSm(w.visibilityM) : visMetres(w.visibilityM));
    if (runway && w.visibilityM < 1500) {
      const rvr = Math.max(50, Math.round(Math.min(2000, w.visibilityM * 1.3) / 25) * 25);
      parts.push(region === 'FAA' ? `R${runway}/${Math.round((rvr * 3.28084) / 100) * 100}FT` : `R${runway}/${pad(rvr, 4)}`);
    }
    if (w.precip) parts.push(w.precip);
    parts.push(cloudGroup(w, region));
    parts.push(`${tempGroup(w.tempC)}/${tempGroup(w.dewC)}`);
    parts.push(region === 'FAA' ? `A${Math.round(w.qnh * 2.953)}` : `Q${Math.round(w.qnh)}`);
    return parts.join(' ');
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function defaultPrecip(spec: WeatherSpec): Precip {
  const l = spec.label.toLowerCase();
  if (l.includes('thunder')) return 'TSRA';
  if (l.includes('sand')) return 'BLSA';
  if (l.includes('dust')) return 'DU';
  if (l.includes('fog')) return 'FG';
  if (l.includes('mist') || l.includes('marine')) return 'BR';
  if (l.includes('haze')) return 'HZ';
  if (l.includes('shower')) return 'SHRA';
  if (l.includes('heavy rain')) return '+RA';
  if (l.includes('rain')) return spec.gustKt ? 'RA' : '-RA';
  return '';
}

function isRain(p: Precip): boolean {
  return p.includes('RA');
}

function normDeg(d: number): number {
  return ((d % 360) + 360) % 360;
}

function angleDiff(a: number, b: number): number {
  return ((b - a + 540) % 360) - 180;
}

function pad(n: number, w: number): string {
  return String(Math.round(n)).padStart(w, '0');
}

function distToSegment(p: Vec, a: Vec, b: Vec): number {
  const ab = sub(b, a);
  const len2 = dot(ab, ab);
  const t = len2 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / len2)) : 0;
  return dist(p, add(a, scale(ab, t)));
}

/** Round to the precision a report uses: wind to 10 degrees and whole knots, visibility to report steps. */
function roundForReport(w: WeatherState): WeatherState {
  return {
    ...w,
    windDir: (Math.round(w.windDir / 10) * 10) % 360 || 360,
    windKt: Math.round(w.windKt),
    gustKt: w.gustKt >= Math.round(w.windKt) + 10 ? Math.round(w.gustKt) : 0,
    visibilityM: roundVis(w.visibilityM),
    ceilingFt: w.ceilingFt === null ? null : Math.round(w.ceilingFt / 100) * 100,
    qnh: Math.round(w.qnh),
  };
}

function roundVis(m: number): number {
  if (m >= 9999) return Math.min(10 * SM, Math.round(m / 1000) * 1000);
  if (m >= 5000) return Math.round(m / 1000) * 1000;
  if (m >= 800) return Math.round(m / 100) * 100;
  return Math.round(m / 50) * 50;
}

const VIS_STEPS = [800, 1500, 3000, 5000];
const CEIL_STEPS = [100, 200, 500, 1000, 1500];
const crossed = (steps: number[], a: number, b: number) => steps.some((s) => (a < s) !== (b < s));

/**
 * Significant change, after the SPECI criteria of ICAO Annex 3: mean wind direction change of 60
 * degrees or more with 10 kt or more; mean speed change of 10 kt; gusts up by 10 kt; visibility or
 * ceiling crossing an operational threshold; onset or end of thunderstorm, fog or moderate/heavy
 * precipitation. A QNH change of 1 hPa also prompts a new ATIS.
 */
export function significantChange(reported: WeatherState, now: WeatherState): boolean {
  const n = roundForReport(now);
  const r = reported;
  if (Math.abs(angleDiff(r.windDir, n.windDir)) >= 60 && Math.max(r.windKt, n.windKt) >= 10) return true;
  if (Math.abs(r.windKt - n.windKt) >= 10) return true;
  if (n.gustKt >= Math.max(r.gustKt, r.windKt) + 10) return true;
  if (crossed(VIS_STEPS, r.visibilityM, n.visibilityM)) return true;
  // Entering or leaving low visibility procedures always needs a new report (else the ATIS never says LVP).
  if (crossed([LVP_VIS_M], r.visibilityM, n.visibilityM)) return true;
  if (crossed(CEIL_STEPS, r.ceilingFt ?? 99999, n.ceilingFt ?? 99999)) return true;
  const sig = (p: Precip) => (p.includes('TS') ? 'TS' : p === 'FG' ? 'FG' : p === 'RA' || p === '+RA' || p === 'SHRA' ? 'RA' : '');
  if (sig(r.precip) !== sig(n.precip)) return true;
  if (Math.abs(r.qnh - n.qnh) >= 1) return true;
  return false;
}

function windGroup(w: WeatherState): string {
  if (w.windKt < 1) return '00000KT';
  const dir = w.windKt < 3 ? 'VRB' : pad(w.windDir, 3);
  return `${dir}${pad(w.windKt, 2)}${w.gustKt ? `G${pad(w.gustKt, 2)}` : ''}KT`;
}

function visMetres(m: number): string {
  return m >= 9999 ? '9999' : pad(m, 4);
}

function visSm(m: number): string {
  const sm = m / SM;
  if (sm >= 10) return '10SM';
  if (sm >= 3) return `${Math.round(sm)}SM`;
  const quarters = Math.max(1, Math.round(sm * 4));
  const whole = Math.floor(quarters / 4);
  const frac = quarters % 4;
  const fracStr = frac === 0 ? '' : frac === 2 ? '1/2' : `${frac}/4`;
  return `${whole ? whole : ''}${whole && fracStr ? ' ' : ''}${fracStr}SM`;
}

function cloudGroup(w: WeatherState, region: Region): string {
  const cb = w.precip.includes('TS') ? 'CB' : '';
  if (w.ceilingFt === null) return cb ? 'SCT040CB' : region === 'FAA' ? 'CLR' : 'NSC';
  const h = pad(Math.max(1, Math.round(w.ceilingFt / 100)), 3);
  return `${w.ceilingFt < 1000 ? 'OVC' : 'BKN'}${h}${cb}`;
}

function tempGroup(c: number): string {
  const r = Math.round(c);
  return r < 0 ? `M${pad(-r, 2)}` : pad(r, 2);
}
