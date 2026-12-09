import { type Vec, add, dirFromHeading, dist, dot, headingOf, rotateHdg, scale, sub } from './geom';

/** A point on the ground movement graph. */
export interface GNode {
  id: string;
  pos: Vec;
  /** Runways whose centreline this node lies on (two for an intersection). */
  runways: string[];
  /** Set when the node is a runway holding position (hold-short line) for that runway. */
  holdShort?: string;
  /** Set when the node is a parking stand / gate. */
  stand?: string;
}

export interface Edge {
  from: string;
  to: string;
  /** Taxiway name, e.g. "B" or "B4". Runway edges use the runway id. */
  name: string;
  oneway: boolean;
  /** True for edges running along a runway centreline. */
  runway?: string;
  length: number;
}

export interface RunwayEnd {
  /** Designator used by pilots and controllers, e.g. "27" or "25L". */
  name: string;
  /** Threshold position (start of landing / takeoff run in this direction). */
  threshold: Vec;
  /** Heading flown when using this runway end. */
  heading: number;
  thresholdNode: string;
  /** Holding point used by departures for this runway end. */
  holdingPoint: string;
}

export interface Runway {
  id: string; // "09/27"
  ends: [RunwayEnd, RunwayEnd];
  length: number;
  width: number;
  /** Runway centreline node ids ordered from ends[0] threshold to ends[1] threshold. */
  nodes: string[];
}

export interface Polygon {
  kind: 'apron' | 'terminal' | 'building' | 'water' | 'grass';
  label?: string;
  points: Vec[];
}

export interface Airport {
  icao: string;
  name: string;
  city: string;
  elevationFt: number;
  /** Phraseology style: FAA (US) or ICAO (Europe, Middle East, Asia). */
  region?: 'FAA' | 'ICAO';
  /** Magnetic variation note only used for display flavour. */
  nodes: Map<string, GNode>;
  edges: Edge[];
  /** Outgoing edges by node id (respects one-way taxiways). */
  out: Map<string, Edge[]>;
  runways: Runway[];
  stands: string[];
  polygons: Polygon[];
  tower: Vec;
  /** Default camera framing (world metres). */
  view: { center: Vec; radius: number };
}

/** Half-width of the protected runway strip used for occupancy (hold lines sit outside this). */
export const RUNWAY_STRIP_HALF_WIDTH = 60;

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------

/**
 * Airports are designed in a local frame (metres, x east, y north) and then rotated
 * so runways match their real-world headings.
 */
export class AirportBuilder {
  private nodes = new Map<string, GNode>();
  private edges: Edge[] = [];
  private runways: Runway[] = [];
  private polygons: Polygon[] = [];
  private stands: string[] = [];
  private tower: Vec = { x: 0, y: 0 };
  private rwyDefs: {
    id: string;
    a: Vec;
    b: Vec;
    names: [string, string];
    width: number;
    holding: [string, string];
    extra: { id: string; at: number }[];
  }[] = [];

  constructor(
    private info: { icao: string; name: string; city: string; elevationFt: number; region?: 'FAA' | 'ICAO' },
    /** Degrees to rotate the whole design frame (clockwise). */
    private rotation = 0,
  ) {}

  private P(x: number, y: number): Vec {
    return rotateHdg({ x, y }, this.rotation);
  }

  node(id: string, x: number, y: number, extra: Partial<GNode> = {}): this {
    if (this.nodes.has(id)) throw new Error(`duplicate node ${id}`);
    this.nodes.set(id, { id, pos: this.P(x, y), runways: [], ...extra });
    return this;
  }

  hold(id: string, x: number, y: number, runway: string): this {
    return this.node(id, x, y, { holdShort: runway });
  }

  stand(id: string, x: number, y: number, name: string): this {
    this.stands.push(id);
    return this.node(id, x, y, { stand: name });
  }

  /**
   * Define a runway between design-frame points a (ends[0] threshold) and b (ends[1] threshold).
   * `nodes` lists extra centreline node ids with their distance from `a`.
   */
  runway(
    id: string,
    a: [number, number],
    b: [number, number],
    names: [string, string],
    opts: { width?: number; holding: [string, string]; nodes?: { id: string; at: number }[] },
  ): this {
    this.rwyDefs.push({
      id,
      a: this.P(a[0], a[1]),
      b: this.P(b[0], b[1]),
      names,
      width: opts.width ?? 45,
      holding: opts.holding,
      extra: opts.nodes ?? [],
    });
    return this;
  }

  /** A chain of taxiway edges through the given node ids. */
  taxi(name: string, ids: string[], oneway = false): this {
    for (let i = 0; i < ids.length - 1; i++) this.edge(ids[i], ids[i + 1], name, oneway);
    return this;
  }

  private edge(from: string, to: string, name: string, oneway: boolean, runway?: string): void {
    const a = this.nodes.get(from);
    const b = this.nodes.get(to);
    if (!a || !b) throw new Error(`edge ${from}->${to}: unknown node`);
    this.edges.push({ from, to, name, oneway, runway, length: dist(a.pos, b.pos) });
  }

  poly(kind: Polygon['kind'], pts: [number, number][], label?: string): this {
    this.polygons.push({ kind, label, points: pts.map(([x, y]) => this.P(x, y)) });
    return this;
  }

  setTower(x: number, y: number): this {
    this.tower = this.P(x, y);
    return this;
  }

  /** Create runway centreline nodes first so taxiways can reference them. */
  runwayNodes(): this {
    for (const r of this.rwyDefs) {
      const length = dist(r.a, r.b);
      const dir = scale(sub(r.b, r.a), 1 / length);
      const thrA = `${r.id}:${r.names[0]}`;
      const thrB = `${r.id}:${r.names[1]}`;
      const list = [
        { id: thrA, at: 0 },
        ...r.extra,
        { id: thrB, at: length },
      ];
      for (const n of list) {
        const pos = add(r.a, scale(dir, n.at));
        const existing = this.nodes.get(n.id);
        if (existing) {
          // Shared intersection node: snap to this runway's centreline too.
          existing.runways.push(r.id);
        } else {
          this.nodes.set(n.id, { id: n.id, pos, runways: [r.id] });
        }
      }
    }
    return this;
  }

  build(view: { center: [number, number]; radius: number }): Airport {
    // Runway edges + metadata.
    for (const r of this.rwyDefs) {
      const length = dist(r.a, r.b);
      const dir = scale(sub(r.b, r.a), 1 / length);
      const ids = [...this.nodes.values()]
        .filter((n) => n.runways.includes(r.id))
        .map((n) => ({ id: n.id, t: dot(sub(n.pos, r.a), dir) }))
        .sort((p, q) => p.t - q.t)
        .map((p) => p.id);
      for (let i = 0; i < ids.length - 1; i++) this.edge(ids[i], ids[i + 1], r.id, false, r.id);
      const hdgAB = headingOf(dir);
      this.runways.push({
        id: r.id,
        length,
        width: r.width,
        nodes: ids,
        ends: [
          {
            name: r.names[0],
            threshold: r.a,
            heading: hdgAB,
            thresholdNode: ids[0],
            holdingPoint: r.holding[0],
          },
          {
            name: r.names[1],
            threshold: r.b,
            heading: (hdgAB + 180) % 360,
            thresholdNode: ids[ids.length - 1],
            holdingPoint: r.holding[1],
          },
        ],
      });
    }
    const out = new Map<string, Edge[]>();
    for (const id of this.nodes.keys()) out.set(id, []);
    for (const e of this.edges) {
      out.get(e.from)!.push(e);
      if (!e.oneway) out.get(e.to)!.push({ ...e, from: e.to, to: e.from });
    }
    return {
      ...this.info,
      nodes: this.nodes,
      edges: this.edges,
      out,
      runways: this.runways,
      stands: this.stands,
      polygons: this.polygons,
      tower: this.tower,
      view: { center: this.P(view.center[0], view.center[1]), radius: view.radius },
    };
  }
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export function findRunwayEnd(ap: Airport, name: string): { runway: Runway; end: RunwayEnd; index: 0 | 1 } {
  for (const runway of ap.runways) {
    for (const index of [0, 1] as const) {
      if (runway.ends[index].name === name) return { runway, end: runway.ends[index], index };
    }
  }
  throw new Error(`unknown runway ${name}`);
}

export function runwayById(ap: Airport, id: string): Runway {
  const r = ap.runways.find((x) => x.id === id);
  if (!r) throw new Error(`unknown runway ${id}`);
  return r;
}

/** Position relative to a runway: along = metres from ends[0] threshold, across = signed lateral offset. */
export function runwayCoords(r: Runway, p: Vec): { along: number; across: number } {
  const a = r.ends[0].threshold;
  const d = dirFromHeading(r.ends[0].heading);
  const rel = sub(p, a);
  return { along: dot(rel, d), across: rel.x * d.y - rel.y * d.x };
}

/** True if a ground position is inside the runway's protected strip. */
export function inRunwayStrip(r: Runway, p: Vec, margin = 0): boolean {
  const c = runwayCoords(r, p);
  return (
    Math.abs(c.across) <= RUNWAY_STRIP_HALF_WIDTH + margin &&
    c.along >= -40 - margin &&
    c.along <= r.length + 40 + margin
  );
}

/**
 * Shortest taxi route between nodes. Runway centreline edges are never used for taxiing
 * (runways can only be crossed), and U-turns are not allowed.
 * `avoidFirst` forbids the first step going to that node (e.g. back onto the runway just vacated).
 * `via`: taxiways the route must follow, in that order (a controller's "taxi via A, B", FAA 7110.65 3-7-2 ¶1,
 * ICAO Doc 4444 12.3.4.7 "TAXI VIA"). Short connectors between them are fine; other taxiways cost extra so the
 * route sticks to the ones named.
 */
/**
 * Shortest taxi route. `twoWay`: one-way taxiways may be used against their flow, at a cost (a controller's
 * re-taxi after a runway change: the one-way flows in these models are local procedures, not pavement limits).
 */
export function findTaxiRoute(
  ap: Airport,
  from: string,
  to: string,
  avoidFirst?: string,
  closed?: ReadonlySet<string>,
  via: readonly string[] = [],
  twoWay = false,
): string[] | null {
  if (from === to && !via.length) return [from];
  const want = via.map((v) => v.toUpperCase());
  // Dijkstra over (node, prev, taxiways of `via` reached) states; the prev forbids immediate reversals.
  type St = { node: string; prev: string | null; k: number; cost: number };
  const best = new Map<string, number>();
  const parent = new Map<string, string | null>();
  const key = (n: string, p: string | null, k: number) => `${n}|${p ?? ''}|${k}`;
  const open: St[] = [{ node: from, prev: null, k: 0, cost: 0 }];
  best.set(key(from, null, 0), 0);
  parent.set(key(from, null, 0), null);
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].cost < open[bi].cost) bi = i;
    const cur = open.splice(bi, 1)[0];
    const ck = key(cur.node, cur.prev, cur.k);
    if (cur.cost > (best.get(ck) ?? Infinity)) continue;
    if (cur.node === to && cur.k === want.length) {
      const path: string[] = [];
      let k: string | null = ck;
      while (k) {
        path.push(k.split('|')[0]);
        k = parent.get(k) ?? null;
      }
      return path.reverse();
    }
    const against = twoWay ? ap.edges.filter((x) => x.oneway && x.to === cur.node).map((x) => ({ ...x, from: x.to, to: x.from, against: true })) : [];
    for (const e of [...(ap.out.get(cur.node) ?? []), ...against]) {
      if (e.runway) continue;
      if (closed?.has(e.name)) continue;
      if (e.to === cur.prev) continue;
      if (cur.prev === null && avoidFirst && e.to === avoidFirst) continue;
      let k = cur.k;
      let extra = 0;
      if (want.length) {
        const name = e.name.toUpperCase();
        if (k < want.length && name === want[k]) k++;
        else if (!(k > 0 && name === want[k - 1]) && !e.name.startsWith('_') && e.length > 120) extra = 300 + e.length * 3;
      }
      const nk = key(e.to, cur.node, k);
      // Small penalty for runway crossings so routes prefer staying off runways.
      const crossPenalty = ap.nodes.get(e.to)!.runways.length ? 400 : 0;
      const nc = cur.cost + e.length + crossPenalty + extra + ('against' in e ? 200 + e.length : 0);
      if (nc < (best.get(nk) ?? Infinity)) {
        best.set(nk, nc);
        parent.set(nk, ck);
        open.push({ node: e.to, prev: cur.node, k, cost: nc });
      }
    }
  }
  return null;
}

/** Taxiway names along a route, de-duplicated, for phraseology ("via B, B4"). */
export function routeTaxiways(ap: Airport, route: string[]): string[] {
  const names: string[] = [];
  for (let i = 0; i < route.length - 1; i++) {
    const e = (ap.out.get(route[i]) ?? []).find((x) => x.to === route[i + 1]) ?? (ap.out.get(route[i + 1]) ?? []).find((x) => x.to === route[i]);
    if (!e || e.runway || e.name.startsWith('_')) continue;
    if (names[names.length - 1] !== e.name) names.push(e.name);
  }
  return names;
}

/** Runways a route crosses, in order (each entry = runway id). */
export function routeCrossings(ap: Airport, route: string[]): string[] {
  const res: string[] = [];
  for (let i = 1; i < route.length; i++) {
    const prev = ap.nodes.get(route[i - 1])!;
    const n = ap.nodes.get(route[i])!;
    for (const r of n.runways) if (!prev.runways.includes(r) && res[res.length - 1] !== r) res.push(r);
  }
  return res;
}

/** Name a runway by both designators, e.g. "09/27" -> used in crossing phraseology the active end name. */
export function runwayDisplayName(r: Runway): string {
  return `${r.ends[0].name}/${r.ends[1].name}`;
}
