export interface Vec {
  x: number;
  y: number;
}

export const v = (x: number, y: number): Vec => ({ x, y });
export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec, s: number): Vec => ({ x: a.x * s, y: a.y * s });
export const dot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y;
export const len = (a: Vec): number => Math.hypot(a.x, a.y);
export const dist = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a: Vec, b: Vec, t: number): Vec => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** Unit vector for a compass heading in degrees (0 = north, 90 = east). World y points north. */
export const dirFromHeading = (hdg: number): Vec => {
  const r = (hdg * Math.PI) / 180;
  return { x: Math.sin(r), y: Math.cos(r) };
};

/** Compass heading (0..360) of a vector. */
export const headingOf = (d: Vec): number => normHdg((Math.atan2(d.x, d.y) * 180) / Math.PI);

export const normHdg = (h: number): number => ((h % 360) + 360) % 360;

/** Signed smallest difference b - a in degrees, range (-180, 180]. */
export const hdgDiff = (a: number, b: number): number => {
  let d = normHdg(b) - normHdg(a);
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
};

/** Rotate a vector so that its heading increases by `deg` (clockwise on a north-up map). */
export const rotateHdg = (p: Vec, deg: number): Vec => {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: p.x * c + p.y * s, y: -p.x * s + p.y * c };
};

export const M_PER_NM = 1852;
export const FT_PER_M = 3.28084;
export const KT_PER_MS = 1.94384;
