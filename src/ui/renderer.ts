import type { Airport, Runway } from '../sim/airport';
import { type Aircraft, type Game, OPS_CALLSIGN } from '../sim/game';
import { FT_PER_M, KT_PER_MS, M_PER_NM, type Vec, dirFromHeading, headingOf, sub } from '../sim/geom';
import { type TagInput, type TagRect, layoutTags, offscreenLabel } from './labels';

/**
 * What the renderer needs from the UI besides the game state. Kept small so a different
 * renderer (for example a 3D tower view) can implement the same interface later.
 */
export interface ViewState {
  selected: string | null;
  hover: string | null;
  now: number; // real time in ms, for animation
}

export interface GameRenderer {
  draw(game: Game, view: ViewState): void;
  /** Aircraft under a screen point, if any. */
  pick(game: Game, sx: number, sy: number, radius?: number): Aircraft | null;
  /** The runway inspection vehicle under a screen point. */
  pickVehicle(game: Game, sx: number, sy: number, radius?: number): boolean;
  resize(w: number, h: number, dpr: number): void;
}

export class Camera {
  center: Vec = { x: 0, y: 0 };
  scale = 0.3; // px per metre
  w = 800;
  h = 600;

  toScreen(p: Vec): Vec {
    return { x: this.w / 2 + (p.x - this.center.x) * this.scale, y: this.h / 2 - (p.y - this.center.y) * this.scale };
  }
  toWorld(s: Vec): Vec {
    return { x: this.center.x + (s.x - this.w / 2) / this.scale, y: this.center.y - (s.y - this.h / 2) / this.scale };
  }
  /** Where an animated move is heading, if one is running. */
  target: { center: Vec; scale: number } | null = null;

  fit(center: Vec, radius: number): void {
    this.target = null;
    this.center = { ...center };
    this.scale = this.fitScale(radius);
  }
  fitScale(radius: number): number {
    return Math.min(this.w, this.h * 1.5) / (radius * 2);
  }
  /** Glide to a view instead of jumping, so the eye can follow where it went. */
  animateTo(center: Vec, scale: number): void {
    this.target = { center: { ...center }, scale };
  }
  /** Cancel an animated move (the user took over with a drag or the wheel). */
  stop(): void {
    this.target = null;
  }
  /** Advance an animated move by `dt` seconds. Returns true while still moving. */
  step(dt: number): boolean {
    const t = this.target;
    if (!t) return false;
    // Exponential ease: about 95 % of the way in 0.35 s, independent of frame rate.
    const k = 1 - Math.exp(-dt * 8.5);
    this.center.x += (t.center.x - this.center.x) * k;
    this.center.y += (t.center.y - this.center.y) * k;
    // Zoom in log space so zooming in and out feel the same.
    this.scale = Math.exp(Math.log(this.scale) + (Math.log(t.scale) - Math.log(this.scale)) * k);
    const px = Math.hypot(t.center.x - this.center.x, t.center.y - this.center.y) * this.scale;
    if (px < 0.5 && Math.abs(t.scale / this.scale - 1) < 0.002) {
      this.center = { ...t.center };
      this.scale = t.scale;
      this.target = null;
      return false;
    }
    return true;
  }
  /** Is a world point inside the viewport, `inset` px in from the edges? */
  inView(p: Vec, inset = 0): boolean {
    const s = this.toScreen(p);
    return s.x >= inset && s.y >= inset && s.x <= this.w - inset && s.y <= this.h - inset;
  }
  zoomAt(s: Vec, factor: number): void {
    this.target = null;
    const before = this.toWorld(s);
    this.scale = Math.max(0.02, Math.min(3, this.scale * factor));
    const after = this.toWorld(s);
    this.center.x += before.x - after.x;
    this.center.y += before.y - after.y;
  }
}

/** Map colours, shared with the guide's map key so the key matches the map. */
export const MAP_COLORS = {
  bg: '#131b18',
  grass: '#17221e',
  water: '#0f1f2e',
  waterLabel: '#3d6a94',
  apron: '#2b343d',
  terminal: '#46525e',
  terminalLabel: '#c9d4de',
  taxiway: '#39424c',
  taxiLine: '#d8b23a',
  runway: '#22262b',
  runwayEdge: '#e9edf1',
  hold: '#f1c40f',
  label: '#9fb0bf',
  arrival: '#4fd1ff',
  departure: '#ffb547',
  emergency: '#ff4d4d',
  selected: '#ffffff',
  final: 'rgba(79, 209, 255, 0.35)',
  /** An emergency's own final and join when it was given another runway. */
  emergencyFinal: 'rgba(255, 77, 77, 0.55)',
  closed: '#ff5a4f',
  vehicle: '#ffb000',
};
const C = MAP_COLORS;

export class Canvas2DRenderer implements GameRenderer {
  readonly cam = new Camera();
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  resize(w: number, h: number, dpr: number): void {
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.cam.w = w;
    this.cam.h = h;
  }

  pick(game: Game, sx: number, sy: number, radius = 22): Aircraft | null {
    let best: Aircraft | null = null;
    let bestD = radius;
    for (const ac of game.aircraft) {
      const s = this.cam.toScreen(ac.pos);
      const d = Math.hypot(s.x - sx, s.y - sy);
      if (d < bestD) {
        bestD = d;
        best = ac;
      }
      // Clicking the data tag also selects.
      const tag = this.tagRect(ac, s);
      if (sx >= tag.x && sx <= tag.x + tag.w && sy >= tag.y && sy <= tag.y + tag.h && !best) best = ac;
    }
    return best;
  }

  /** Tag placement from the last layout (see labels.ts); the default slot if not laid out yet. */
  private tagRect(ac: Aircraft, s: Vec): TagRect {
    return this.tags.get(ac.callsign)?.rect ?? { x: s.x + 14, y: s.y - 30, w: 92, h: 32 };
  }

  private tags = new Map<string, { rect: TagRect; slot: number }>();

  /** Place every visible data tag so they do not overlap (busy holding points stay readable). */
  private layoutDataTags(game: Game, view: ViewState): void {
    const prio = (ac: Aircraft) => (view.selected === ac.callsign ? 0 : ac.emergency ? 1 : game.isAirborne(ac) ? 2 : 3);
    const items: TagInput[] = [];
    for (const ac of [...game.aircraft].sort((a, b) => prio(a) - prio(b) || a.id - b.id)) {
      const s = this.cam.toScreen(ac.pos);
      if (s.x < -60 || s.y < -60 || s.x > this.cam.w + 60 || s.y > this.cam.h + 60) continue;
      const lines = 2 + (ac.phase === 'final' ? 1 : 0) + (ac.emergency === 'fuel' && ac.fuelLeft !== Infinity ? 1 : 0);
      items.push({ id: ac.callsign, x: s.x, y: s.y, w: this.tagWidth.get(ac.callsign) ?? 92, h: lines * 11.5 + 3 });
    }
    const prev = new Map([...this.tags].map(([k, v]) => [k, v.slot]));
    this.tags = layoutTags(items, prev);
  }

  /** Measured width of each tag last frame. */
  private tagWidth = new Map<string, number>();

  draw(game: Game, view: ViewState): void {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, this.cam.w, this.cam.h);
    this.drawAirport(game.airport, game);
    this.drawCells(game, (p) => this.cam.toScreen(p), this.cam.toScreen({ x: 1000, y: 0 }).x - this.cam.toScreen({ x: 0, y: 0 }).x);
    this.drawFinal(game);
    // Fog / sand veil in poor visibility: the picture is now mostly ground radar.
    const vis = game.wx.state.visibilityM;
    if (vis < 3000) {
      ctx.fillStyle = `rgba(150,160,170,${(0.28 * (1 - vis / 3000)).toFixed(3)})`;
      ctx.fillRect(0, 0, this.cam.w, this.cam.h);
    }
    this.drawInspection(game, view);
    this.layoutDataTags(game, view);
    for (const ac of game.aircraft) if (!game.isAirborne(ac)) this.drawAircraft(game, ac, view);
    for (const ac of game.aircraft) if (game.isAirborne(ac)) this.drawAircraft(game, ac, view);
    this.drawOffscreen(game, view);
    this.drawScorePopups(game);
    if (game.over?.pos) this.drawIncident(game.over.pos, view.now);
    this.drawMinimap(game, view);
    this.drawScaleBar();
  }

  // ---- Airport -------------------------------------------------------------

  private poly(pts: Vec[]): void {
    const ctx = this.ctx;
    ctx.beginPath();
    pts.forEach((p, i) => {
      const s = this.cam.toScreen(p);
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    });
    ctx.closePath();
  }

  private drawAirport(ap: Airport, game: Game): void {
    const ctx = this.ctx;
    const k = this.cam.scale;
    for (const p of ap.polygons) {
      this.poly(p.points);
      ctx.fillStyle = p.kind === 'water' ? C.water : p.kind === 'apron' ? C.apron : p.kind === 'terminal' ? C.terminal : C.grass;
      ctx.fill();
      if (p.label) {
        const c = centroid(p.points);
        const s = this.cam.toScreen(c);
        ctx.fillStyle = p.kind === 'water' ? C.waterLabel : C.terminalLabel;
        ctx.font = `${p.kind === 'water' ? 'italic ' : ''}${Math.max(10, Math.min(14, 40 * k))}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.label, s.x, s.y);
      }
    }
    // Taxiways.
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = C.taxiway;
    ctx.lineWidth = Math.max(3, 23 * k);
    for (const e of ap.edges) {
      if (e.runway) continue;
      const a = this.cam.toScreen(ap.nodes.get(e.from)!.pos);
      const b = this.cam.toScreen(ap.nodes.get(e.to)!.pos);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    // Runways.
    for (const r of ap.runways) this.drawRunway(r, game);
    // Taxiway centrelines + one-way arrows.
    ctx.strokeStyle = C.taxiLine;
    ctx.lineWidth = Math.max(0.6, 1.2 * k * 2);
    ctx.globalAlpha = 0.7;
    for (const e of ap.edges) {
      if (e.runway) continue;
      const a = this.cam.toScreen(ap.nodes.get(e.from)!.pos);
      const b = this.cam.toScreen(ap.nodes.get(e.to)!.pos);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      if (e.oneway && k > 0.12) {
        const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        ctx.save();
        ctx.translate(m.x, m.y);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(5, 0);
        ctx.lineTo(-3, -4);
        ctx.moveTo(5, 0);
        ctx.lineTo(-3, 4);
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
    // Taxiways closed by NOTAM: red dashes and an X, like the barricades on the field.
    if (game.closedTaxiways.size) {
      ctx.save();
      ctx.strokeStyle = C.closed;
      ctx.lineWidth = Math.max(2, 6 * k);
      ctx.setLineDash([Math.max(3, 20 * k), Math.max(3, 14 * k)]);
      for (const e of ap.edges) {
        if (!game.closedTaxiways.has(e.name)) continue;
        const a = this.cam.toScreen(ap.nodes.get(e.from)!.pos);
        const b = this.cam.toScreen(ap.nodes.get(e.to)!.pos);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        this.cross({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, Math.max(4, 14 * k), C.closed);
      }
      ctx.restore();
    }
    // Hold-short lines.
    ctx.strokeStyle = C.hold;
    for (const n of ap.nodes.values()) {
      if (!n.holdShort) continue;
      const r = ap.runways.find((x) => x.id === n.holdShort)!;
      const along = dirFromHeading(r.ends[0].heading);
      const s = this.cam.toScreen(n.pos);
      const half = Math.max(5, 16 * k);
      ctx.lineWidth = Math.max(1, 1.5 * k * 2);
      for (const off of [-2, 2]) {
        // Line parallel to the runway, offset slightly.
        const nx = -along.y * off;
        const ny = -along.x * off;
        ctx.beginPath();
        ctx.moveTo(s.x - along.x * half + nx, s.y + along.y * half + ny);
        ctx.lineTo(s.x + along.x * half + nx, s.y - along.y * half + ny);
        ctx.stroke();
      }
    }
    // Taxiway labels (once per name, on the longest edge).
    if (k > 0.1) {
      const best = new Map<string, { len: number; a: Vec; b: Vec }>();
      for (const e of ap.edges) {
        if (e.runway || e.name.startsWith('_')) continue;
        const cur = best.get(e.name);
        if (!cur || e.length > cur.len) best.set(e.name, { len: e.length, a: ap.nodes.get(e.from)!.pos, b: ap.nodes.get(e.to)!.pos });
      }
      ctx.font = `bold ${Math.max(9, Math.min(12, 30 * k))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const [name, e] of best) {
        const m = this.cam.toScreen({ x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 });
        const w = ctx.measureText(name).width + 6;
        ctx.fillStyle = '#111';
        ctx.fillRect(m.x - w / 2, m.y - 7, w, 14);
        ctx.fillStyle = '#f5d142';
        ctx.fillText(name, m.x, m.y + 0.5);
      }
    }
    // Gates.
    if (k > 0.15) {
      ctx.font = `${Math.max(8, Math.min(11, 26 * k))}px system-ui, sans-serif`;
      ctx.fillStyle = C.label;
      for (const id of ap.stands) {
        const n = ap.nodes.get(id)!;
        const s = this.cam.toScreen(n.pos);
        ctx.strokeStyle = '#56616d';
        ctx.lineWidth = 1;
        ctx.strokeRect(s.x - 18 * k, s.y - 18 * k, 36 * k, 36 * k);
        ctx.fillText(n.stand!.replace('Gate ', ''), s.x, s.y + 30 * k + 6);
      }
    }
    // Tower.
    const t = this.cam.toScreen(ap.tower);
    ctx.fillStyle = '#d0d8e0';
    ctx.beginPath();
    ctx.arc(t.x, t.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.label;
    ctx.font = '10px system-ui, sans-serif';
    ctx.fillText('TWR', t.x, t.y + 13);
  }

  /** An X (closure marking) centred on a screen point. */
  private cross(c: Vec, half: number, color: string): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.setLineDash([]);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, half / 3);
    ctx.beginPath();
    ctx.moveTo(c.x - half, c.y - half);
    ctx.lineTo(c.x + half, c.y + half);
    ctx.moveTo(c.x + half, c.y - half);
    ctx.lineTo(c.x - half, c.y + half);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Runway inspection: X markings near each end (amber while the vehicle waits, red once it is on and the
   * runway is closed), and the ops vehicle itself, waiting beside the runway or driving along it.
   */
  private drawInspection(game: Game, view: ViewState): void {
    const insp = game.inspection;
    if (!insp) return;
    const r = game.airport.runways.find((x) => x.id === insp.runwayId);
    if (!r) return;
    const k = this.cam.scale;
    const on = game.vehicleOnRunway();
    for (const end of r.ends) {
      const d = dirFromHeading(end.heading);
      const p = this.cam.toScreen({ x: end.threshold.x + d.x * 300, y: end.threshold.y + d.y * 300 });
      // Closed from the moment operations ask for it, not only once the vehicle is on (see RULES.md 8e).
      this.cross(p, Math.max(6, (r.width / 2) * k), C.closed);
    }
    const ctx = this.ctx;
    // The section to be checked: a band along the centreline.
    const along = (m: number) => {
      const [a, b] = r.ends;
      const f = Math.max(0, Math.min(1, m / r.length));
      return this.cam.toScreen({ x: a.threshold.x + (b.threshold.x - a.threshold.x) * f, y: a.threshold.y + (b.threshold.y - a.threshold.y) * f });
    };
    const p0 = along(insp.from);
    const p1 = along(insp.to);
    ctx.save();
    ctx.strokeStyle = C.closed;
    ctx.globalAlpha = on ? 0.32 : 0.22;
    ctx.lineWidth = Math.max(4, r.width * k);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
    ctx.restore();
    const s = this.cam.toScreen(insp.pos);
    const sz = Math.max(4, 8 * k);
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate((insp.hdg * Math.PI) / 180);
    ctx.fillStyle = C.vehicle;
    ctx.fillRect(-sz / 2, -sz, sz, sz * 2);
    ctx.restore();
    // Rotating beacon.
    if (Math.floor(view.now / 400) % 2 === 0) {
      ctx.fillStyle = C.vehicle;
      ctx.beginPath();
      ctx.arc(s.x, s.y, sz * 1.4, 0, Math.PI * 2);
      ctx.globalAlpha = 0.35;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    const sel = view.selected === OPS_CALLSIGN || view.hover === OPS_CALLSIGN;
    if (sel) {
      ctx.strokeStyle = view.selected === OPS_CALLSIGN ? C.selected : 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(s.x, s.y, sz * 2 + 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    const waiting = insp.state === 'request' || insp.state === 'held';
    const tag = insp.state === 'request' ? 'OPS 1 REQ RWY' : insp.state === 'held' ? 'OPS 1 HOLD' : insp.state === 'vacating' ? 'OPS 1 VACATING' : 'OPS 1';
    ctx.fillStyle = waiting && insp.state === 'request' && Math.floor(view.now / 600) % 2 === 0 ? C.selected : C.vehicle;
    ctx.font = `bold ${Math.max(10, Math.min(12, 30 * k))}px system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, s.x + sz + 6, s.y);
  }

  /** True when a screen point is on the inspection vehicle (or its label). */
  pickVehicle(game: Game, sx: number, sy: number, radius = 22): boolean {
    const insp = game.inspection;
    if (!insp) return false;
    const s = this.cam.toScreen(insp.pos);
    return Math.hypot(s.x - sx, s.y - sy) < radius || (sx > s.x && sx < s.x + 110 && Math.abs(sy - s.y) < 9);
  }

  private drawRunway(r: Runway, game: Game): void {
    const ctx = this.ctx;
    const k = this.cam.scale;
    const a = r.ends[0].threshold;
    const b = r.ends[1].threshold;
    const d = dirFromHeading(r.ends[0].heading);
    const n = { x: -d.y, y: d.x };
    const hw = r.width / 2;
    const corners = [
      { x: a.x + n.x * hw, y: a.y + n.y * hw },
      { x: b.x + n.x * hw, y: b.y + n.y * hw },
      { x: b.x - n.x * hw, y: b.y - n.y * hw },
      { x: a.x - n.x * hw, y: a.y - n.y * hw },
    ];
    this.poly(corners);
    const blocked = game.runwayBlocker(r.id);
    ctx.fillStyle = C.runway;
    ctx.fill();
    ctx.strokeStyle = blocked ? 'rgba(255,120,80,0.9)' : C.runwayEdge;
    ctx.lineWidth = blocked ? 2 : 1;
    ctx.stroke();
    // Centreline dashes.
    const sa = this.cam.toScreen(a);
    const sb = this.cam.toScreen(b);
    ctx.save();
    ctx.setLineDash([Math.max(2, 36 * k), Math.max(2, 24 * k)]);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = Math.max(0.5, 1 * k * 2);
    ctx.beginPath();
    ctx.moveTo(sa.x, sa.y);
    ctx.lineTo(sb.x, sb.y);
    ctx.stroke();
    ctx.restore();
    // Threshold bars and designators.
    for (const end of r.ends) {
      const dir = dirFromHeading(end.heading);
      const thr = end.threshold;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = Math.max(0.5, 2 * k);
      for (let i = -3; i <= 3; i++) {
        if (i === 0) continue;
        const off = (i / 3.5) * hw;
        const p1 = this.cam.toScreen({ x: thr.x + n.x * off + dir.x * 10, y: thr.y + n.y * off + dir.y * 10 });
        const p2 = this.cam.toScreen({ x: thr.x + n.x * off + dir.x * 55, y: thr.y + n.y * off + dir.y * 55 });
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }
      const lp = this.cam.toScreen({ x: thr.x + dir.x * 110, y: thr.y + dir.y * 110 });
      ctx.save();
      ctx.translate(lp.x, lp.y);
      ctx.rotate((end.heading * Math.PI) / 180);
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${Math.max(10, Math.min(20, 45 * k))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(end.name, 0, 0);
      ctx.restore();
    }
  }

  /** The path an emergency flies to another runway: what is left of its join, then that runway's final. */
  private drawEmergencyFinals(game: Game): void {
    const ctx = this.ctx;
    for (const ac of game.aircraft) {
      if (ac.phase !== 'final' || ac.runway === game.arrEnd) continue;
      const end = ac.runway;
      const dir = dirFromHeading(end.heading);
      const pts = [end.threshold, sub(end.threshold, { x: dir.x * 3 * M_PER_NM, y: dir.y * 3 * M_PER_NM })];
      const j = ac.join;
      const path: { x: number; y: number }[] = [];
      if (j) {
        // Points of the join still ahead of the aircraft, nearest first.
        const done = j.len - (ac.finalDist - j.endDist);
        path.push(ac.pos);
        for (let i = 0; i < j.pts.length; i++) if (j.cum[i] > done) path.push(j.pts[i]);
      }
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = C.emergencyFinal;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      const a = this.cam.toScreen(pts[1]);
      const b = this.cam.toScreen(pts[0]);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      if (path.length > 1) {
        const p0 = this.cam.toScreen(path[0]);
        ctx.moveTo(p0.x, p0.y);
        for (const p of path.slice(1)) {
          const q = this.cam.toScreen(p);
          ctx.lineTo(q.x, q.y);
        }
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawFinal(game: Game): void {
    this.drawEmergencyFinals(game);
    const ctx = this.ctx;
    const end = game.arrEnd;
    const dir = dirFromHeading(end.heading);
    const far = sub(end.threshold, { x: dir.x * 12 * M_PER_NM, y: dir.y * 12 * M_PER_NM });
    const a = this.cam.toScreen(end.threshold);
    const b = this.cam.toScreen(far);
    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = C.final;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(79,209,255,0.6)';
    ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = 'left';
    for (let nm = 1; nm <= 10; nm++) {
      const p = this.cam.toScreen(sub(end.threshold, { x: dir.x * nm * M_PER_NM, y: dir.y * nm * M_PER_NM }));
      ctx.beginPath();
      ctx.arc(p.x, p.y, nm === 1 ? 3 : 1.8, 0, Math.PI * 2);
      ctx.fill();
      if (nm === 1 || nm % 2 === 0) ctx.fillText(`${nm}`, p.x + 5, p.y - 5);
    }
    ctx.restore();
  }

  // ---- Aircraft --------------------------------------------------------------

  colorFor(ac: Aircraft): string {
    if (ac.emergency) return C.emergency;
    return ac.kind === 'arrival' ? C.arrival : C.departure;
  }

  private drawAircraft(game: Game, ac: Aircraft, view: ViewState): void {
    const ctx = this.ctx;
    const s = this.cam.toScreen(ac.pos);
    if (s.x < -60 || s.y < -60 || s.x > this.cam.w + 60 || s.y > this.cam.h + 60) return;
    const color = this.colorFor(ac);
    const flash = ac.emergency && Math.floor(view.now / 400) % 2 === 0;
    const size = Math.max(9, ac.type.span * this.cam.scale * 0.55);
    const air = game.isAirborne(ac);
    ctx.save();
    // Shadow for airborne aircraft.
    if (air && ac.alt > 3) {
      ctx.globalAlpha = 0.25;
      this.planeShape(s.x + 3 + Math.min(10, ac.alt / 60), s.y + 3 + Math.min(10, ac.alt / 60), ac.hdg, size, '#000');
      ctx.globalAlpha = 1;
    }
    this.planeShape(s.x, s.y, ac.hdg, size, flash ? '#fff' : color);
    if (view.selected === ac.callsign || view.hover === ac.callsign) {
      ctx.strokeStyle = view.selected === ac.callsign ? C.selected : 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(s.x, s.y, size + 6, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Route preview for the selected aircraft.
    if (view.selected === ac.callsign && (ac.phase === 'taxi' || ac.phase === 'lineup')) {
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      for (let i = ac.seg + 1; i < ac.route.length; i++) {
        const p = this.cam.toScreen(game.airport.nodes.get(ac.route[i])!.pos);
        ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Data tag.
    const tag = this.tagRect(ac, s);
    // Leader line from the symbol to the nearest side of the tag.
    const right = tag.x >= s.x;
    const lx = right ? tag.x - 3 : tag.x + tag.w + 3;
    const ly = Math.max(tag.y + 4, Math.min(tag.y + tag.h - 4, s.y));
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(s.x + (right ? size : -size) * 0.6, s.y + (ly < s.y ? -size : size) * 0.6);
    ctx.lineTo(lx, ly);
    ctx.stroke();
    // Lines of the data block, drawn on a dark backing so they stay legible over taxiway labels.
    const bold = 'bold 11px ui-monospace, Menlo, Consolas, monospace';
    const small = '10px ui-monospace, Menlo, Consolas, monospace';
    const line2 = air
      ? `${String(Math.round((ac.alt * FT_PER_M) / 100)).padStart(3, '0')} ${Math.round(ac.speed * KT_PER_MS)}kt ${ac.type.icao}${ac.type.wake !== 'M' ? `/${ac.type.wake}` : ''}${ac.phase === 'final' && ac.assignedExit ? ` X${ac.assignedExit}` : ''}`
      : `${ac.type.icao}${ac.type.wake !== 'M' ? `/${ac.type.wake}` : ''} ${shortStatus(game, ac)}`;
    const lines: { text: string; color: string; font: string }[] = [
      { text: ac.callsign + (ac.emergency ? ` ${ac.emergency === 'medical' || ac.emergency === 'bird' ? 'PAN' : 'MAYDAY'}` : ''), color, font: bold },
      { text: line2, color: '#d6dee6', font: small },
    ];
    if (ac.phase === 'final') {
      lines.push(
        ac.landingCleared
          ? { text: `CLRD LAND ${ac.runway.name}`, color: '#6be38b', font: small }
          : { text: `NO CLNC ${(ac.finalDist / M_PER_NM).toFixed(1)}NM`, color: '#ffcf5a', font: small },
      );
    }
    if (ac.emergency === 'fuel' && ac.fuelLeft !== Infinity) lines.push({ text: `FUEL ${Math.max(0, Math.round(ac.fuelLeft))}s`, color: C.emergency, font: small });
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    let w = 0;
    for (const l of lines) {
      ctx.font = l.font;
      w = Math.max(w, ctx.measureText(l.text).width);
    }
    this.tagWidth.set(ac.callsign, Math.ceil(w) + 6);
    ctx.fillStyle = 'rgba(10, 13, 15, 0.72)';
    ctx.fillRect(tag.x - 3, tag.y - 1, w + 6, lines.length * 11 + 3);
    lines.forEach((l, i) => {
      ctx.font = l.font;
      ctx.fillStyle = l.color;
      ctx.fillText(l.text, tag.x, tag.y + 10 + i * 11.5);
    });
    ctx.restore();
  }

  private planeShape(x: number, y: number, hdg: number, size: number, color: string): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((hdg * Math.PI) / 180);
    ctx.fillStyle = color;
    ctx.beginPath();
    const s = size;
    // Simple airliner silhouette pointing up (north) before rotation.
    ctx.moveTo(0, -s);
    ctx.lineTo(s * 0.12, -s * 0.75);
    ctx.lineTo(s * 0.12, -s * 0.2);
    ctx.lineTo(s * 0.95, s * 0.2);
    ctx.lineTo(s * 0.95, s * 0.35);
    ctx.lineTo(s * 0.12, s * 0.15);
    ctx.lineTo(s * 0.1, s * 0.7);
    ctx.lineTo(s * 0.38, s * 0.9);
    ctx.lineTo(s * 0.38, s);
    ctx.lineTo(0, s * 0.9);
    ctx.lineTo(-s * 0.38, s);
    ctx.lineTo(-s * 0.38, s * 0.9);
    ctx.lineTo(-s * 0.1, s * 0.7);
    ctx.lineTo(-s * 0.12, s * 0.15);
    ctx.lineTo(-s * 0.95, s * 0.35);
    ctx.lineTo(-s * 0.95, s * 0.2);
    ctx.lineTo(-s * 0.12, -s * 0.2);
    ctx.lineTo(-s * 0.12, -s * 0.75);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawOffscreen(game: Game, view: ViewState): void {
    const ctx = this.ctx;
    const m = 18;
    for (const ac of game.aircraft) {
      const s = this.cam.toScreen(ac.pos);
      if (s.x >= 0 && s.y >= 0 && s.x <= this.cam.w && s.y <= this.cam.h) continue;
      const cx = this.cam.w / 2;
      const cy = this.cam.h / 2;
      const dx = s.x - cx;
      const dy = s.y - cy;
      const t = Math.min((cx - m) / Math.abs(dx || 1e-6), (cy - m) / Math.abs(dy || 1e-6));
      const ex = cx + dx * t;
      const ey = cy + dy * t;
      const ang = Math.atan2(dy, dx);
      const color = this.colorFor(ac);
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(ang);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(-6, -7);
      ctx.lineTo(-6, 7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      const label = offscreenLabel(ac, game.airport.view.center);
      ctx.font = 'bold 11px ui-monospace, Menlo, Consolas, monospace';
      ctx.fillStyle = color;
      ctx.textAlign = ex > cx ? 'right' : 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, ex + (ex > cx ? -14 : 14), ey + (ey > cy ? -12 : 12));
      if (view.selected === ac.callsign) {
        ctx.strokeStyle = '#fff';
        ctx.beginPath();
        ctx.arc(ex, ey, 13, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  private drawScorePopups(game: Game): void {
    const ctx = this.ctx;
    for (const e of game.scoreEvents) {
      const age = game.t - e.t;
      if (age > 4 || !e.pos) continue;
      const s = this.cam.toScreen(e.pos);
      ctx.globalAlpha = 1 - age / 4;
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = e.points >= 0 ? '#6be38b' : '#ff6b6b';
      ctx.fillText(`${e.points > 0 ? '+' : ''}${Math.round(e.points)}`, s.x, s.y - 20 - age * 12);
      ctx.globalAlpha = 1;
    }
  }

  private drawIncident(p: Vec, now: number): void {
    const ctx = this.ctx;
    const s = this.cam.toScreen(p);
    const r = 20 + ((now / 20) % 30);
    ctx.strokeStyle = 'rgba(255,60,60,0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  /** Weather radar returns: green (light), yellow (moderate) and red (heavy) storm cells. `pxPerKm` scales radii. */
  private drawCells(game: Game, tp: (p: Vec) => Vec, pxPerKm: number): void {
    const ctx = this.ctx;
    const colors = ['', '80,200,100', '240,210,60', '240,70,60'];
    for (const c of game.wx.cells) {
      const s = tp(c.pos);
      const r = (c.radius / 1000) * pxPerKm;
      for (let lvl = 1; lvl <= c.intensity; lvl++) {
        const rr = r * (1 - (lvl - 1) * 0.3);
        const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, rr);
        g.addColorStop(0, `rgba(${colors[lvl]},0.42)`);
        g.addColorStop(0.7, `rgba(${colors[lvl]},0.22)`);
        g.addColorStop(1, `rgba(${colors[lvl]},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(s.x, s.y, rr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** Side of the area overview in px, 0 when hidden (phone-sized maps: it would cover a third of the airport). */
  minimapSize(): number {
    return this.cam.w < 520 || this.cam.h < 360 ? 0 : Math.min(180, this.cam.w * 0.22);
  }

  private drawMinimap(game: Game, view: ViewState): void {
    const size = this.minimapSize();
    if (!size) return;
    const ctx = this.ctx;
    const x0 = 12;
    const y0 = this.cam.h - size - 12;
    const range = 13000;
    const c = game.airport.view.center;
    const k = size / (2 * range);
    const tp = (p: Vec) => ({ x: x0 + size / 2 + (p.x - c.x) * k, y: y0 + size / 2 - (p.y - c.y) * k });
    ctx.save();
    ctx.fillStyle = 'rgba(5,12,8,0.82)';
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.rect(x0, y0, size, size);
    ctx.fill();
    ctx.stroke();
    ctx.clip();
    this.drawCells(game, tp, 1000 * k);
    // Range rings.
    ctx.strokeStyle = 'rgba(120,200,140,0.18)';
    for (const nm of [2, 4, 6]) {
      ctx.beginPath();
      ctx.arc(x0 + size / 2, y0 + size / 2, nm * M_PER_NM * k, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Runways and final.
    ctx.strokeStyle = '#cfd6dc';
    ctx.lineWidth = 2;
    for (const r of game.airport.runways) {
      const a = tp(r.ends[0].threshold);
      const b = tp(r.ends[1].threshold);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    const end = game.arrEnd;
    const dir = dirFromHeading(end.heading);
    const fa = tp(end.threshold);
    const fb = tp(sub(end.threshold, { x: dir.x * 12 * M_PER_NM, y: dir.y * 12 * M_PER_NM }));
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = C.final;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(fa.x, fa.y);
    ctx.lineTo(fb.x, fb.y);
    ctx.stroke();
    ctx.setLineDash([]);
    // Camera view box.
    const tl = this.cam.toWorld({ x: 0, y: 0 });
    const br = this.cam.toWorld({ x: this.cam.w, y: this.cam.h });
    const a = tp(tl);
    const b = tp(br);
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
    for (const ac of game.aircraft) {
      const p = tp(ac.pos);
      ctx.fillStyle = this.colorFor(ac);
      ctx.beginPath();
      ctx.arc(p.x, p.y, view.selected === ac.callsign ? 3.5 : 2.5, 0, Math.PI * 2);
      ctx.fill();
      if (game.isAirborne(ac)) {
        const d = dirFromHeading(ac.hdg);
        ctx.strokeStyle = this.colorFor(ac);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + d.x * 7, p.y - d.y * 7);
        ctx.stroke();
      }
    }
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Area · 7 NM', x0 + 5, y0 + 12);
  }

  private drawScaleBar(): void {
    const ctx = this.ctx;
    const metres = niceLength(120 / this.cam.scale);
    const px = metres * this.cam.scale;
    const x = this.cam.w - px - 20;
    const y = this.cam.h - 18;
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y - 4);
    ctx.lineTo(x, y);
    ctx.lineTo(x + px, y);
    ctx.lineTo(x + px, y - 4);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const ft = metres * FT_PER_M;
    ctx.fillText(ft >= 6000 ? `${(metres / M_PER_NM).toFixed(1)} NM` : `${Math.round(ft)} ft`, x + px / 2, y - 6);
  }
}

function centroid(pts: Vec[]): Vec {
  let x = 0;
  let y = 0;
  for (const p of pts) {
    x += p.x;
    y += p.y;
  }
  return { x: x / pts.length, y: y / pts.length };
}

function niceLength(m: number): number {
  const p = 10 ** Math.floor(Math.log10(m));
  for (const f of [1, 2, 5, 10]) if (f * p >= m) return f * p;
  return 10 * p;
}

/** Data-block word at the stand: asking for push, pushing, engines starting, or ready to taxi. */
function pushLabel(ac: Aircraft): string {
  switch (ac.push?.state) {
    case 'request':
      return 'REQ PUSH';
    case 'approved':
    case 'pushing':
      return 'PUSH';
    case 'held':
      return 'PUSH HOLD';
    case 'starting':
      return 'START';
    case 'ready':
      return 'RDY TAXI';
    default:
      return 'GATE';
  }
}

export function shortStatus(game: Game, ac: Aircraft): string {
  switch (ac.phase) {
    case 'taxi':
      if (ac.heldByAtc) return 'HOLD';
      if (ac.waitingCross) return `HS ${game.activeName.get(ac.waitingCross)}`;
      if (ac.headOn != null) return 'HEAD-ON';
      if (ac.holdShort?.reported) return `HS ${ac.holdShort.twy}`;
      if (ac.sequence && ac.speed < 0.5) return ac.sequence.kind === 'follow' ? 'FOLLOW' : 'GIVE WAY';
      return ac.expedite ? 'TAXI EXP' : 'TAXI';
    case 'holding':
      return ac.waitReason === 'holdingPoint' ? `RDY ${ac.runway.name}` : ac.waitReason === 'vacated' ? 'CLR RWY' : ac.waitReason === 'runway' ? 'ON RWY' : pushLabel(ac);
    case 'lineup':
      return 'LINE UP';
    case 'lined':
      return ac.takeoffCleared ? 'CLRD T/O' : `LUAW ${ac.runway.name}`;
    case 'takeoff':
      return `T/O ${Math.round(ac.speed * KT_PER_MS)}kt`;
    case 'landing':
      return `ROLL ${Math.round(ac.speed * KT_PER_MS)}kt${ac.assignedExit ? ` X${ac.assignedExit}` : ''}`;
    case 'stopped':
      if (ac.rto && ac.speed > 0) return `RTO ${Math.round(ac.speed * KT_PER_MS)}kt`;
      if (ac.rto?.fire === 'needed') return 'RTO NEEDS FIRE';
      if (ac.rto?.fire) return 'RTO FIRE SVC';
      return ac.rto ? 'RTO STOPPED' : 'STOPPED';
    case 'parked':
      return 'PARKED';
    default:
      return '';
  }
}

export { headingOf };
