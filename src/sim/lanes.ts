import type { MapData, Road, RoadClass } from '../geo/mapdata';
import { offsetLine } from '../geo/geom';
import type { Elevation } from '../world/bridges';
import type { World } from '../world/collision';
import type { SignalStop } from './signals';

// The streets as traffic drives them: lanes, junctions and the curves between the two.
//
// Mapped streets aren't drawn for driving. Ways stop a metre short of the road they join or cross it
// with no node in common; one crossing of two wide roads is four junctions with stubs of road between
// them; a street changes its tags every few metres; some run through a building. So before any lanes
// are laid out the network is put in order:
//   1. loose ends are joined to the street they stop at,
//   2. ways are cut at the nodes they share, and stretches that only differ in name put back together,
//   3. junctions a few metres apart become one, and the stubs between them go,
//   4. lanes stop short of the junction, and every way through it is a curve of its own,
//   5. lanes something stands in are moved over, or left out,
//   6. lanes that only lead into a dead end are marked, so nobody goes there without a reason.

export const SPEED: Partial<Record<RoadClass, number>> = {
  motorway: 24, trunk: 18, primary: 14, secondary: 12.5, tertiary: 11, unclassified: 9, residential: 8, living_street: 5, service: 5,
};
/** cars per metre of lane, before the neighbourhood factor */
const RHO: Partial<Record<RoadClass, number>> = {
  motorway: 1 / 28, trunk: 1 / 32, primary: 1 / 38, secondary: 1 / 50, tertiary: 1 / 65, unclassified: 1 / 120, residential: 1 / 140, living_street: 1 / 260, service: 1 / 400,
};
/** who goes first where nothing says otherwise */
const RANK: Partial<Record<RoadClass, number>> = {
  motorway: 8, trunk: 7, primary: 6, secondary: 5, tertiary: 4, unclassified: 3, residential: 3, living_street: 2, service: 1,
};

/** sideways pull people put up with in a corner, and how hard they brake for one (m/s²) */
const A_LAT = 3.2, A_CORNER = 2.4;

/** anything driven along: a lane, or a turn through a junction */
export interface Path<C> {
  id: number;
  isTurn: boolean;
  /** xyz triples, the length up to each, and how fast each can be taken */
  p: Float32Array; cum: Float32Array; lim: Float32Array;
  len: number;
  /** heights come from the points (a bridge), not the ground */
  deck: boolean;
  /** who's on it, nearest the end last */
  cars: C[];
  stamp: number;
}

export interface Lane<C> extends Path<C> {
  isTurn: false;
  road: Road;
  speed: number; rho: number; rank: number;
  /** sideways place in the road (right positive), half the road's width, and the lane's own width */
  off: number; half: number; wid: number;
  mx: number; mz: number;
  /** same road, same way: the lane to the left and to the right */
  left: Lane<C> | null; right: Lane<C> | null;
  /** the nearest lane coming the other way (two-way roads) */
  against: Lane<C> | null;
  /** the junction it comes to (null: the edge of the map) */
  into: Junction<C> | null;
  turns: Turn<C>[];
  /** leads on somewhere, rather than only to a dead end */
  good: boolean;
  /** on a roundabout: has the right of way */
  round: boolean;
  /** traffic lights at the end of the lane */
  stop: SignalStop | null;
}

export interface Turn<C> extends Path<C> {
  isTurn: true;
  from: Lane<C>; to: Lane<C>; j: Junction<C>;
  /** radians, right positive */
  angle: number;
  /** straight on along the same road, or the only way there is */
  main: boolean;
  uturn: boolean;
  /** something stands in the way */
  blocked: boolean;
  /** where it crosses the junction's other turns: the stretch of this one that's in the way of each */
  conf: Map<Turn<C>, [number, number]> | null;
}

export interface Junction<C> {
  id: number;
  x: number; z: number;
  nodes: number[];
  into: Lane<C>[];
  /** those let in: on their way through, or committed to */
  users: C[];
  arms: number;
}

interface Edge { road: Road; x: number[]; z: number[]; y: number[]; a: number; b: number; len: number; one: boolean; per: number; half: number; deck: boolean; round: boolean; dead?: boolean }
interface Arm { e: Edge; end: 0 | 1; x: number; z: number; dx: number; dz: number; node: number; trim: number }

const lineLen = (x: number[], z: number[]) => { let l = 0; for (let i = 1; i < x.length; i++) l += Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]); return l; };

/** heading change from one direction to another, right positive (x east, z south) */
const bend = (ax: number, az: number, bx: number, bz: number) => Math.atan2(ax * bz - az * bx, ax * bx + az * bz);

/** a stretch of line between two distances along it */
function cutLine(x: number[], z: number[], y: number[], s0: number, s1: number) {
  const X: number[] = [], Z: number[] = [], Y: number[] = [];
  let s = 0;
  const put = (i: number, t: number) => { X.push(x[i] + (x[i + 1] - x[i]) * t); Z.push(z[i] + (z[i + 1] - z[i]) * t); Y.push(y[i] + (y[i + 1] - y[i]) * t); };
  for (let i = 0; i + 1 < x.length; i++) {
    const l = Math.hypot(x[i + 1] - x[i], z[i + 1] - z[i]), e = s + l;
    if (l > 1e-6) {
      if (!X.length && e > s0) put(i, Math.max(0, (s0 - s) / l));
      if (X.length) { if (e >= s1) { put(i, (s1 - s) / l); break; } put(i, 1); }
    }
    s = e;
  }
  return { x: X, z: Z, y: Y };
}

/** corners rounded off, as wide as `room` lets the line wander from them */
function round(x: number[], z: number[], y: number[], room: number) {
  const X = [x[0]], Z = [z[0]], Y = [y[0]], n = x.length;
  for (let i = 1; i < n - 1; i++) {
    const ax = x[i] - x[i - 1], az = z[i] - z[i - 1], bx = x[i + 1] - x[i], bz = z[i + 1] - z[i], la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
    const a = Math.abs(bend(ax, az, bx, bz));
    if (a < 0.03 || la < 0.01 || lb < 0.01) { X.push(x[i]); Z.push(z[i]); Y.push(y[i]); continue; }
    // (how far back the curve starts: the radius that fits the room, no more than half of either side)
    const R = Math.min(30, room / Math.max(1e-3, 1 / Math.cos(Math.min(1.4, a / 2)) - 1)), t = Math.min(R * Math.tan(Math.min(1.4, a / 2)), la * 0.48, lb * 0.48);
    const m = a < 0.25 ? 2 : a < 0.8 ? 3 : 5;
    for (let k = 0; k <= m; k++) {
      const u = k / m, v = 1 - u, sx = x[i] - (ax / la) * t, sz = z[i] - (az / la) * t, ex = x[i] + (bx / lb) * t, ez = z[i] + (bz / lb) * t;
      X.push(v * v * sx + 2 * u * v * x[i] + u * u * ex); Z.push(v * v * sz + 2 * u * v * z[i] + u * u * ez);
      Y.push(y[i] + ((v * v * (y[i - 1] - y[i])) / la) * t + ((u * u * (y[i + 1] - y[i])) / lb) * t);
    }
  }
  X.push(x[n - 1]); Z.push(z[n - 1]); Y.push(y[n - 1]);
  return { x: X, z: Z, y: Y };
}

/** points into a path: lengths, and the speed each bend allows */
function measure(P: { p: Float32Array; cum: Float32Array; lim: Float32Array; len: number }, x: number[], z: number[], y: number[], speed: number) {
  // (points on top of each other have no direction)
  const X: number[] = [], Z: number[] = [], Y: number[] = [];
  for (let i = 0; i < x.length; i++) if (!i || Math.hypot(x[i] - X[X.length - 1], z[i] - Z[Z.length - 1]) > 0.05) { X.push(x[i]); Z.push(z[i]); Y.push(y[i]); }
  const n = X.length;
  P.p = new Float32Array(n * 3); P.cum = new Float32Array(n); P.lim = new Float32Array(n).fill(speed);
  for (let i = 0; i < n; i++) { P.p[i * 3] = X[i]; P.p[i * 3 + 1] = Y[i]; P.p[i * 3 + 2] = Z[i]; if (i) P.cum[i] = P.cum[i - 1] + Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1]); }
  P.len = P.cum[n - 1] ?? 0;
  for (let i = 1; i < n - 1; i++) {
    const a = Math.abs(bend(X[i] - X[i - 1], Z[i] - Z[i - 1], X[i + 1] - X[i], Z[i + 1] - Z[i])), l = (P.cum[i + 1] - P.cum[i - 1]) / 2;
    if (a > 0.01) P.lim[i] = Math.min(speed, Math.max(2.6, Math.sqrt((A_LAT * Math.max(l, 1.2)) / a)));
  }
  for (let i = n - 2; i >= 0; i--) P.lim[i] = Math.min(P.lim[i], Math.sqrt(P.lim[i + 1] ** 2 + 2 * A_CORNER * (P.cum[i + 1] - P.cum[i])));
}

export interface Net<C> { lanes: Lane<C>[]; turns: number; junctions: Junction<C>[]; mended: number; moved: number; doubled: number; /** where lanes had to be left out */ holes: [number, number][] }

/** a roundabout, tagged or drawn: a one-way ring small enough to be one */
function isRound(r: Road) {
  if (!r.oneway || r.pts.length < 10) return false;
  const n = r.pts.length / 2, d = Math.hypot(r.pts[0] - r.pts[n * 2 - 2], r.pts[1] - r.pts[n * 2 - 1]);
  let t = 0, len = 0;
  for (let i = 1; i < n; i++) {
    const ax = r.pts[i * 2] - r.pts[i * 2 - 2], az = r.pts[i * 2 + 1] - r.pts[i * 2 - 1];
    len += Math.hypot(ax, az);
    if (i < n - 1) t += bend(ax, az, r.pts[i * 2 + 2] - r.pts[i * 2], r.pts[i * 2 + 3] - r.pts[i * 2 + 1]);
  }
  return len < 420 && Math.abs(t) > 2.4 && (d < 1 || Math.abs(t) / len > 0.02);
}

export function* buildNet<C>(md: MapData, world: World, el: Elevation, left: boolean): Generator<void, Net<C>> {
  const edge = world.half - 3;
  const onEdge = (x: number, z: number) => Math.abs(x) > edge || Math.abs(z) > edge;

  // ---- 1. a copy of the drivable ways, with loose ends joined up
  const ways = md.roads.filter((r) => r.car && !r.closed && SPEED[r.cls] !== undefined && r.pts.length >= 4).map((road) => {
    const n = road.pts.length / 2, ys = el.roadY.get(road);
    const x: number[] = [], z: number[] = [], y: number[] = [];
    for (let i = 0; i < n; i++) { x.push(road.pts[i * 2]); z.push(road.pts[i * 2 + 1]); y.push(ys ? ys[i] : world.terrainAt(x[i], z[i])); }
    return { road, x, z, y, nodes: road.nodes.slice(), deck: el.decks.has(road), add: [] as { i: number; t: number; node: number }[] };
  });
  type Way = (typeof ways)[number];
  const use = new Map<number, number>();
  for (const w of ways) for (const n of w.nodes) if (n) use.set(n, (use.get(n) ?? 0) + 1);
  let fresh = 9e14, mended = 0;
  // (where the map was cut there's no node: give those ends one each, or they'd all be the same place)
  const CELL = 30, grid = new Map<number, [Way, number][]>(), key = (i: number, j: number) => (i + 5000) * 10007 + j;
  const cells = (x0: number, z0: number, x1: number, z1: number, f: (k: number) => void) => { for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) f(key(i, j)); };
  for (const w of ways) for (let i = 0; i + 1 < w.x.length; i++) {
    const seg: [Way, number] = [w, i];
    cells(Math.min(w.x[i], w.x[i + 1]), Math.min(w.z[i], w.z[i + 1]), Math.max(w.x[i], w.x[i + 1]), Math.max(w.z[i], w.z[i + 1]), (k) => { let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(seg); });
  }
  for (const w of ways) for (const e of [0, 1] as const) {
    const i = e ? w.x.length - 1 : 0, x = w.x[i], z = w.z[i], node = w.nodes[i];
    if (!node) w.nodes[i] = fresh++;
    if (onEdge(x, z) || (node && use.get(node)! > 1)) continue;
    let best: Way | null = null, bi = 0, bt = 0, bd = 1e9;
    const seen = new Set<unknown>();
    cells(x - 9, z - 9, x + 9, z + 9, (k) => {
      for (const sg of grid.get(k) ?? []) {
        const [o, j] = sg;
        if (o === w || o.deck !== w.deck || o.road.layer !== w.road.layer) continue;
        if (seen.has(sg)) continue; seen.add(sg);
        const dx = o.x[j + 1] - o.x[j], dz = o.z[j + 1] - o.z[j], t = Math.min(1, Math.max(0, ((x - o.x[j]) * dx + (z - o.z[j]) * dz) / (dx * dx + dz * dz || 1)));
        const d = Math.hypot(o.x[j] + dx * t - x, o.z[j] + dz * t - z);
        if (d < Math.max(2.5, o.road.width / 2 + 2) && d < bd) { bd = d; best = o; bi = j; bt = t; }
      }
    });
    const o = best as Way | null;
    if (!o) continue;
    mended++;
    // (at a node it has already, if that's as good as here)
    const l = Math.hypot(o.x[bi + 1] - o.x[bi], o.z[bi + 1] - o.z[bi]), k = bt * l < 1.5 ? bi : (1 - bt) * l < 1.5 ? bi + 1 : -1;
    let at: number;
    if (k >= 0) { at = o.nodes[k] ||= fresh++; use.set(at, (use.get(at) ?? 1) + 1); bt = k === bi ? 0 : 1; }
    else { at = fresh++; o.add.push({ i: bi, t: bt, node: at }); use.set(at, 2); }
    if (bd < 0.3) w.nodes[i] = at;
    else {
      const px = o.x[bi] + (o.x[bi + 1] - o.x[bi]) * bt, pz = o.z[bi] + (o.z[bi + 1] - o.z[bi]) * bt, py = o.y[bi] + (o.y[bi + 1] - o.y[bi]) * bt;
      if (e) { w.x.push(px); w.z.push(pz); w.y.push(py); w.nodes.push(at); } else { w.x.unshift(px); w.z.unshift(pz); w.y.unshift(py); w.nodes.unshift(at); for (const q of w.add) q.i++; }
    }
  }
  for (const w of ways) for (const q of w.add.sort((a, b) => b.i - a.i || b.t - a.t)) {
    const { i, t } = q;
    w.x.splice(i + 1, 0, w.x[i] + (w.x[i + 1] - w.x[i]) * t); w.z.splice(i + 1, 0, w.z[i] + (w.z[i + 1] - w.z[i]) * t); w.y.splice(i + 1, 0, w.y[i] + (w.y[i + 1] - w.y[i]) * t); w.nodes.splice(i + 1, 0, q.node);
  }

  yield;
  // ---- 2. cut into edges at shared nodes; put back together where nothing really changes
  let edges: Edge[] = [];
  for (const w of ways) {
    const r = w.road, one = r.oneway !== 0;
    if (r.oneway === -1) { w.x.reverse(); w.z.reverse(); w.y.reverse(); w.nodes.reverse(); }
    const total = r.lanes > 0 ? r.lanes : one ? 1 : 2;
    let per = one ? Math.min(3, total) : Math.max(1, Math.min(2, Math.floor(total / 2)));
    // (more lanes than would fit in the width: fewer, then)
    while (per > 1 && r.width / (one ? per : per * 2) < 2.4) per--;
    const rnd = isRound(r);
    let a = 0;
    const N = w.x.length;
    for (let i = 1; i < N; i++) {
      if (i < N - 1 && (use.get(w.nodes[i]) ?? 0) < 2) continue;
      const x = w.x.slice(a, i + 1), z = w.z.slice(a, i + 1), len = lineLen(x, z);
      if (len > 0.05) edges.push({ road: r, x, z, y: w.y.slice(a, i + 1), a: w.nodes[a], b: w.nodes[i], len, one, per, half: r.width / 2, deck: w.deck, round: rnd });
      a = i;
    }
  }
  const at = new Map<number, Edge[]>();
  const link = (n: number, e: Edge) => { let l = at.get(n); if (!l) at.set(n, l = []); l.push(e); };
  for (const e of edges) { link(e.a, e); link(e.b, e); }
  const flip = (e: Edge) => { e.x.reverse(); e.z.reverse(); e.y.reverse(); [e.a, e.b] = [e.b, e.a]; };
  for (const [n, l] of at) {
    if (l.length !== 2 || l[0] === l[1]) continue;
    let [p, q] = l;
    if (p.one !== q.one || p.per !== q.per || p.deck !== q.deck || p.round !== q.round || p.road.cls !== q.road.cls || Math.abs(p.half - q.half) > 0.15 * p.half || p.len + q.len > 400) continue;
    if (p.one) { if (p.b !== n) [p, q] = [q, p]; if (p.b !== n || q.a !== n || p.a === n || q.b === n) continue; }
    else { if (p.b !== n) flip(p); if (q.a !== n) flip(q); if (p.b !== n || q.a !== n) continue; }
    p.x.push(...q.x.slice(1)); p.z.push(...q.z.slice(1)); p.y.push(...q.y.slice(1));
    if (q.len > p.len) p.road = q.road;
    p.len += q.len; p.b = q.b; q.dead = true; l.length = 0;
    const m = at.get(q.b)!; m[m.indexOf(q)] = p;
  }
  edges = edges.filter((e) => !e.dead);

  yield;
  // ---- 3. junctions a few metres apart are one junction
  const deg = (n: number) => at.get(n)?.length ?? 0;
  const parent = new Map<number, number>(), box = new Map<number, [number, number, number, number]>();
  const find = (n: number): number => { let p = n; while (parent.has(p) && parent.get(p) !== p) p = parent.get(p)!; parent.set(n, p); return p; };
  for (const e of edges) { const m = e.x.length - 1; if (!box.has(e.a)) box.set(e.a, [e.x[0], e.z[0], e.x[0], e.z[0]]); if (!box.has(e.b)) box.set(e.b, [e.x[m], e.z[m], e.x[m], e.z[m]]); }
  const inner = new Map<number, [number, boolean][]>();
  const passage = (e: Edge) => { for (const [f, t, ok] of [[e.a, e.b, true], [e.b, e.a, !e.one]] as const) { let l = inner.get(f); if (!l) inner.set(f, l = []); l.push([t, ok]); } };
  for (const e of edges.slice().sort((a, b) => a.len - b.len)) {
    if (e.len > 26) break;
    if (e.a === e.b) { if (e.len < 26) e.dead = true; continue; }
    const da = deg(e.a), db = deg(e.b);
    // a stub to nowhere is somebody's gate, not a street
    if ((da < 2 || db < 2) && !onEdge(e.x[0], e.z[0]) && !onEdge(e.x[e.x.length - 1], e.z[e.z.length - 1])) { if (e.len < 14) e.dead = true; continue; }
    if (da < 2 || db < 2) continue;
    const wide = (n: number) => { let w = 0; for (const o of at.get(n)!) if (o !== e && !o.dead) w = Math.max(w, o.half); return w; };
    if (e.len > (e.round ? 2.5 : Math.min(26, Math.max(8, wide(e.a) + wide(e.b) + 5)))) continue;
    const ra = find(e.a), rb = find(e.b);
    if (ra !== rb) {
      const p = box.get(ra)!, q = box.get(rb)!, u: [number, number, number, number] = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])];
      if (Math.hypot(u[2] - u[0], u[3] - u[1]) > 44) continue;
      parent.set(ra, rb); box.set(rb, u);
    }
    e.dead = true; passage(e);
  }
  edges = edges.filter((e) => !e.dead);

  const clusters = new Map<number, Arm[]>();
  const arm = (e: Edge, end: 0 | 1): Arm => {
    const n = e.x.length, i = end ? n - 1 : 0, x = e.x[i], z = e.z[i], c = cutLine(end ? e.x.slice().reverse() : e.x, end ? e.z.slice().reverse() : e.z, e.y, 0, Math.min(9, e.len * 0.6)), m = c.x.length - 1;
    // (its direction over the first few metres: the last bit into a junction is often drawn crooked)
    let dx = c.x[m] - x, dz = c.z[m] - z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    return { e, end, x, z, dx, dz, node: end ? e.b : e.a, trim: 0 };
  };
  const armOf = new Map<Edge, [Arm, Arm]>();
  for (const e of edges) {
    const A = arm(e, 0), B = arm(e, 1); armOf.set(e, [A, B]);
    for (const q of [A, B]) { if (onEdge(q.x, q.z) && deg(q.node) < 2) continue; const c = find(q.node); let l = clusters.get(c); if (!l) clusters.set(c, l = []); l.push(q); }
  }

  // ---- 4a. how far short of the junction each lane stops: clear of the roads that meet there
  const zebras: [number, number][] = [];
  for (const p of md.pois) if (p.kind === 'crossing') zebras.push([p.x, p.z]);
  zebras.sort((a, b) => a[0] - b[0]);
  const near = (x: number) => { let lo = 0, hi = zebras.length; while (lo < hi) { const m = (lo + hi) >> 1; if (zebras[m][0] < x) lo = m + 1; else hi = m; } return lo; };
  for (const arms of clusters.values()) for (const a of arms) {
    let t = 0, far = 24;
    if (arms.length === 1) t = 3.5;
    else for (const o of arms) {
      if (o === a) continue;
      const c = a.dx * o.dx + a.dz * o.dz, s = Math.abs(a.dx * o.dz - a.dz * o.dx), on = (o.x - a.x) * a.dx + (o.z - a.z) * a.dz, by = Math.abs((o.x - a.x) * a.dz - (o.z - a.z) * a.dx);
      // (where the lanes don't line up from one to the next, room to slide across)
      const slide = a.e.per !== o.e.per || a.e.one !== o.e.one || Math.abs(a.e.half - o.e.half) > 0.4 ? 7 : 0;
      let need: number;
      if (arms.length === 2) need = Math.max(slide, c < 0 ? 7 * Math.tan(Math.min(1.2, Math.acos(Math.min(1, -c)) / 2)) : 7);
      else if (c < -0.92) need = slide;
      else if (c > 0.94) need = by > a.e.half + o.e.half - 1 ? 0 : Math.max(13, (a.e.half + o.e.half) / Math.max(0.1, s));
      else need = Math.max(0, (o.e.half + a.e.half * c) / s) + 1.3;
      // (a slip road gives way a good bit before it's alongside)
      const slip = c > 0.94 && ((RANK[a.e.road.cls] ?? 0) < (RANK[o.e.road.cls] ?? 0) || (a.e.road.cls === o.e.road.cls && (a.e.per < o.e.per || (a.e.per === o.e.per && a.e.len < o.e.len))));
      if (slip) far = 48;
      t = Math.max(t, Math.min(slip ? 48 : c > 0.94 ? 24 : 20, need) + Math.max(-4, on));
    }
    t = Math.max(1, Math.min(t, far));
    // (and behind the zebra crossing, if there's one just there)
    if (arms.length > 2) for (let i = near(a.x - 30); i < zebras.length && zebras[i][0] < a.x + 30; i++) {
      const [x, z] = zebras[i], rx = x - a.x, rz = z - a.z, d = rx * a.dx + rz * a.dz;
      if (d > t - 2.2 && d < Math.min(26, t + 8) && Math.abs(rx * a.dz - rz * a.dx) < 3) t = d + 2.2;
    }
    a.trim = Math.min(t, a.e.len * 0.42);
  }

  // ---- 4b. lanes
  const lanes: Lane<C>[] = [], outOf = new Map<Arm, Lane<C>[]>(), inTo = new Map<Arm, Lane<C>[]>();
  const rows: Lane<C>[][][] = [];
  let id = 0, moved = 0;
  const side = left ? -1 : 1;
  const lim = world.half - 1, holes: [number, number][] = [];
  const solid = (x: number, z: number) => { if (Math.abs(x) > lim || Math.abs(z) > lim) return false; const y = world.terrainAt(x, z); return world.groundAt(x, z, y + 1.5) > y + 0.5; };
  /**
   * A line past whatever stands in it (a pillar, a lamp, the corner of a building): the line itself
   * if there's nothing, one that bends round it if there's room within `lo`..`hi` to its sides, or null.
   */
  const past = (L: { x: number[]; z: number[]; y: number[] }, lo: number, hi: number) => {
    const X: number[] = [], Z: number[] = [], Y: number[] = [], nx: number[] = [], nz: number[] = [];
    let hit = false;
    for (let i = 0; i + 1 < L.x.length; i++) {
      const dx = L.x[i + 1] - L.x[i], dz = L.z[i + 1] - L.z[i], l = Math.hypot(dx, dz) || 1, n = Math.max(1, Math.round(l / 2.5));
      for (let k = i ? 1 : 0; k <= n; k++) {
        const x = L.x[i] + (dx * k) / n, z = L.z[i] + (dz * k) / n;
        X.push(x); Z.push(z); Y.push(L.y[i] + ((L.y[i + 1] - L.y[i]) * k) / n); nx.push(-dz / l); nz.push(dx / l);
        if (!hit) hit = solid(x, z) || solid(x - (dz / l) * 0.8, z + (dx / l) * 0.8) || solid(x + (dz / l) * 0.8, z - (dx / l) * 0.8);
      }
    }
    if (!hit) return L;
    const N = X.length, free = (i: number, o: number, w: number) => { for (const e of [0, -w, w]) if (solid(X[i] + nx[i] * (o + e), Z[i] + nz[i] * (o + e))) return false; return true; };
    // how far over each point has to go, and then the points either side of it, easing back
    const need = new Float32Array(N), ease = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      if (free(i, 0, 0.8)) continue;
      let to = NaN;
      for (const w of [0.9, 0.35]) { if (w < 0.5 && free(i, 0, w)) { to = 0; break; } for (let o = 0.4; o <= 3.2 && to !== to; o += 0.4) for (const q of [-o, o]) if (q >= lo && q <= hi && free(i, q, w)) { to = q; break; } if (to === to) break; }
      if (to !== to) { holes.push([X[i], Z[i]]); return null; }
      need[i] = to;
    }
    for (let i = 0; i < N; i++) if (need[i]) for (let k = -8; k <= 8; k++) { const j = i + k; if (j < 0 || j >= N) continue; const u = Math.max(0, (Math.abs(k) - 1) / 8), v = need[i] * (1 - u * u * (3 - 2 * u)); if (Math.abs(v) > Math.abs(ease[j])) ease[j] = v; }
    // (from one side straight to the other makes a kink: take it off)
    for (let n = 0; n < 2; n++) { let q = ease[0]; for (let i = 1; i < N - 1; i++) { const o = ease[i]; if (!need[i]) ease[i] = (q + 2 * o + ease[i + 1]) / 4; q = o; } }
    for (let i = 0; i < N; i++) { const o = ease[i]; if (o && !free(i, o, 0)) { holes.push([X[i], Z[i]]); return null; } X[i] += nx[i] * o; Z[i] += nz[i] * o; }
    return { x: X, z: Z, y: Y };
  };
  for (const e of edges) {
    yield;
    const [A, B] = armOf.get(e)!, full = lineLen(e.x, e.z), c = cutLine(e.x, e.z, e.y, A.trim, full - B.trim);
    if (c.x.length < 2) continue;
    const lw = (e.half * 2) / (e.one ? e.per : e.per * 2), both: Lane<C>[][] = [];
    for (const d of e.one ? [1] : [1, -1]) {
      const P: number[] = [], Y = d > 0 ? c.y : c.y.slice().reverse();
      for (let i = 0; i < c.x.length; i++) { const k = d > 0 ? i : c.x.length - 1 - i; P.push(c.x[k], c.z[k]); }
      const row: Lane<C>[] = [];
      for (let k = 0; k < e.per; k++) {
        // (narrow two-way streets: keep over enough for two to pass)
        const off0 = e.one ? (k + 0.5 - e.per / 2) * lw : side * Math.max(1.15, (k + 0.5) * lw);
        const lay = (off: number) => {
          const O = offsetLine(P, off), x = [O[0]], z = [O[1]], y = [Y[0]];
          // where the inside of a bend folds back on itself, cut the fold out
          for (let i = 1; i < O.length / 2; i++) {
            const ox = O[i * 2] - x[x.length - 1], oz = O[i * 2 + 1] - z[z.length - 1], ux = P[i * 2] - P[i * 2 - 2], uz = P[i * 2 + 1] - P[i * 2 - 1];
            if (ox * ux + oz * uz <= 0.02 * Math.hypot(ux, uz)) { if (i === O.length / 2 - 1 && x.length > 1) { x.pop(); z.pop(); y.pop(); } else continue; }
            x.push(O[i * 2]); z.push(O[i * 2 + 1]); y.push(Y[i]);
          }
          return round(x, z, y, 1.3);
        };
        const off = off0, line = lay(off);
        // (a car keeps on the road, and on its own side of it)
        const w = e.per > 1 ? Math.min(1.3, Math.max(0.4, lw - 2.4)) : 3.2, L = e.deck ? line : past(line, Math.max(-w, Math.max(-e.half + 0.9, e.one || left ? -99 : 0.95) - off), Math.min(w, Math.min(e.half - 0.9, e.one || !left ? 99 : -0.95) - off));
        if (!L) continue;
        if (L !== line) moved++;
        if (L.x.length < 2) continue;
        const speed = SPEED[e.road.cls]!;
        const lane: Lane<C> = {
          id: id++, isTurn: false, p: null!, cum: null!, lim: null!, len: 0, deck: e.deck, cars: [], stamp: 0,
          road: e.road, speed, rho: RHO[e.road.cls]!, rank: (RANK[e.road.cls] ?? 1) + (e.round ? 20 : 0), off, half: e.half, wid: lw, mx: 0, mz: 0,
          left: null, right: null, against: null, into: null, turns: [], good: false, round: e.round, stop: null,
        };
        measure(lane, L.x, L.z, L.y, speed);
        if (!(lane.len > 0.4)) continue;
        const m = lane.p.length;
        lane.mx = (lane.p[0] + lane.p[m - 3]) / 2; lane.mz = (lane.p[2] + lane.p[m - 1]) / 2;
        lanes.push(lane); row.push(lane);
      }
      row.sort((a, b) => a.off - b.off);
      outOf.set(d > 0 ? A : B, row); inTo.set(d > 0 ? B : A, row); both.push(row);
    }
    rows.push(both);
  }
  // streets drawn closer together than they're wide (two halves of an avenue, a way mapped twice):
  // where a lane lies on top of another street's for much of its length, one of them goes
  const spots = new Map<number, { l: Lane<C>; x: number; y: number; z: number; hx: number; hz: number }[]>(), rowOf = new Map<Lane<C>, Lane<C>[]>(), samples = new Map<Lane<C>, number>(), KEY = (x: number, z: number) => key(Math.floor(x / 8), Math.floor(z / 8));
  for (const both of rows) for (const row of both) for (const l of row) {
    rowOf.set(l, row);
    let n = 0;
    for (let i = 0; i + 1 < l.cum.length; i++) {
      const d = l.cum[i + 1] - l.cum[i], m = Math.max(1, Math.round(d / 5)), j = i * 3;
      for (let k = 0; k < m; k++) { const u = (k + 0.5) / m, x = l.p[j] + (l.p[j + 3] - l.p[j]) * u, z = l.p[j + 2] + (l.p[j + 5] - l.p[j + 2]) * u, q = KEY(x, z); let c = spots.get(q); if (!c) spots.set(q, c = []); c.push({ l, x, z, y: l.p[j + 1], hx: (l.p[j + 3] - l.p[j]) / d, hz: (l.p[j + 5] - l.p[j + 2]) / d }); n++; }
    }
    samples.set(l, n);
  }
  const share = new Map<Lane<C>, Map<Lane<C>, number>>();
  for (const [q, c] of spots) for (const a of c) {
    const seen = new Set<Lane<C>>();
    for (const di of [-10007, 0, 10007]) for (const dj of [-1, 0, 1]) for (const o of spots.get(q + di + dj) ?? []) {
      if (o.l === a.l || o.l.road === a.l.road || seen.has(o.l) || Math.abs(o.y - a.y) > 2 || Math.abs(a.hx * o.hz - a.hz * o.hx) > 0.25) continue;
      const rx = o.x - a.x, rz = o.z - a.z;
      if (Math.abs(rx * a.hz - rz * a.hx) > 1.6 || Math.abs(rx * a.hx + rz * a.hz) > 3) continue;
      seen.add(o.l);
      let m = share.get(a.l); if (!m) share.set(a.l, m = new Map()); m.set(o.l, (m.get(o.l) ?? 0) + 1);
    }
  }
  const gone = new Set<Lane<C>>();
  for (const [a, m] of [...share].sort((p, q) => rowOf.get(q[0])!.length - rowOf.get(p[0])!.length || p[0].len - q[0].len)) {
    let on = 0;
    for (const [o, n] of m) if (!gone.has(o)) on += n;
    // (the last lane of a street only if it's nearly all on top of the other)
    const row = rowOf.get(a)!;
    if (on < 3 || on < samples.get(a)! * (row.length > 1 ? 0.35 : 0.8)) continue;
    gone.add(a); row.splice(row.indexOf(a), 1); lanes.splice(lanes.indexOf(a), 1);
  }
  for (const both of rows) {
    for (const row of both) row.forEach((l, i) => { l.left = row[i - 1] ?? null; l.right = row[i + 1] ?? null; });
    if (both.length === 2) for (const [r, o] of [[both[0], both[1]], [both[1], both[0]]]) { const near = left ? o[o.length - 1] : o[0]; for (const l of r) l.against = near ?? null; }
  }

  // ---- 4c. the ways through each junction
  const junctions: Junction<C>[] = [];
  let turns = 0;
  for (const [c, arms] of clusters) {
    yield;
    const b = box.get(c)!, j: Junction<C> = { id: junctions.length + 1, x: (b[0] + b[2]) / 2, z: (b[1] + b[3]) / 2, nodes: [], into: [], users: [], arms: arms.length };
    junctions.push(j);
    const byNode = new Map<number, Arm[]>();
    for (const a of arms) { let l = byNode.get(a.node); if (!l) byNode.set(a.node, l = []); l.push(a); }
    // (every node that went into it: the lights may hang on any of them)
    const all = new Set<number>(byNode.keys());
    for (const n of all) for (const [m] of inner.get(n) ?? []) all.add(m);
    j.nodes = [...all];
    const reach = (from: number, strict: boolean) => { const s = new Set([from]); for (const n of s) for (const [m, ok] of inner.get(n) ?? []) if (ok || !strict) s.add(m); return s; };
    for (const a of arms) {
      const ins = inTo.get(a);
      if (!ins?.length) continue;
      j.into.push(...ins);
      for (const l of ins) l.into = j;
      type Out = { o: Arm; row: Lane<C>[]; ang: number };
      const outs = (strict: boolean, sharp: number, back: boolean) => {
        const l: Out[] = [];
        for (const n of reach(a.node, strict)) for (const o of byNode.get(n) ?? []) {
          const row = outOf.get(o);
          if (!row?.length || (o.e === a.e && !back)) continue;
          const ang = bend(-a.dx, -a.dz, o.dx, o.dz);
          if (Math.abs(ang) <= sharp || (back && o.e === a.e)) l.push({ o, row, ang });
        }
        return l;
      };
      // round to the other carriageway only if there's no other way out; back the way it came only at a dead end
      let O = outs(true, 2.5, false), u = false;
      if (!O.length) O = outs(true, 4, false);
      if (!O.length) O = outs(false, 2.5, false);
      if (!O.length) { O = outs(false, 4, true); u = true; }
      if (!O.length) continue;
      O.sort((p, q) => p.ang - q.ang);
      const n = ins.length, straight = O.filter((q) => Math.abs(q.ang) < 0.6), st = straight.sort((p, q) => Math.abs(p.ang) - Math.abs(q.ang) - (p.o.e.road.name && p.o.e.road.name === a.e.road.name ? 0.3 : 0) + (q.o.e.road.name && q.o.e.road.name === a.e.road.name ? 0.3 : 0))[0];
      const add = (from: Lane<C>, q: Out, to: Lane<C>) => {
        if (!to || from.turns.some((t) => t.to === to)) return;
        const same = q === st && (O.length === 1 || q.o.e.road === a.e.road || (!!a.e.road.name && q.o.e.road.name === a.e.road.name));
        from.turns.push({ id: id++, isTurn: true, p: null!, cum: null!, lim: null!, len: 0, deck: from.deck || to.deck, cars: [], stamp: 0, from, to, j, angle: q.ang, main: same, uturn: u, blocked: false, conf: null });
        turns++;
      };
      for (const q of O) {
        const m = q.row.length;
        if (O.length === 1 || Math.abs(q.ang) < 0.6) {
          // straight on: lane for lane, the outside ones sharing where the numbers differ
          for (let i = 0; i < n; i++) add(ins[i], q, q.row[Math.min(m - 1, n > m && q.ang > 0.2 ? Math.max(0, i - (n - m)) : i)]);
          for (let i = n; i < m; i++) add(ins[n - 1], q, q.row[i]);
        } else if (q.ang > 0) add(ins[n - 1], q, q.row[m - 1]);
        else add(ins[0], q, q.row[0]);
      }
      // a lane left with nowhere to go takes the nearest thing on its side
      ins.forEach((l, i) => { if (!l.turns.length) { const q = i < n / 2 ? O[0] : O[O.length - 1]; add(l, q, q.row[Math.min(i, q.row.length - 1)]); } });
    }
  }

  // ---- 6. which lanes lead on: to the edge of the map, or into enough street to drive about in
  // (Tarjan's strongly connected parts, which come out with the ones further on first)
  const N = lanes.length, num = new Int32Array(N).fill(-1), low = new Int32Array(N), comp = new Int32Array(N).fill(-1), ix = new Map(lanes.map((l, i) => [l, i]));
  const next = lanes.map((l) => l.turns.filter((t) => !t.uturn).map((t) => ix.get(t.to)!));
  const stack: number[] = [], ok: boolean[] = [];
  let cnt = 0;
  for (let r = 0; r < N; r++) {
    if (num[r] >= 0) continue;
    const call: [number, number][] = [[r, 0]];
    while (call.length) {
      const f = call[call.length - 1], v = f[0];
      if (f[1] === 0) { num[v] = low[v] = cnt++; stack.push(v); }
      if (f[1] < next[v].length) {
        const w = next[v][f[1]++];
        if (num[w] < 0) call.push([w, 0]); else if (comp[w] < 0) low[v] = Math.min(low[v], num[w]);
        continue;
      }
      call.pop();
      if (call.length) { const u = call[call.length - 1][0]; low[u] = Math.min(low[u], low[v]); }
      if (low[v] !== num[v]) continue;
      const c = ok.length, part: number[] = [];
      let w: number, len = 0, good = false;
      do { w = stack.pop()!; comp[w] = c; part.push(w); len += lanes[w].len; } while (w !== v);
      for (const i of part) { if (!lanes[i].into) good = true; for (const k of next[i]) if (comp[k] !== c && ok[comp[k]]) good = true; }
      ok.push(good || (len > 500 && part.length > 5));
      for (const i of part) lanes[i].good = ok[c];
    }
  }
  return { lanes, turns, junctions, mended, moved, doubled: gone.size, holes };
}

// ---- turns, worked out when somebody first comes near them ----------------------------------------

/** the curve from the end of one lane to the start of the next */
export function shapeTurn<C>(t: Turn<C>, world: World) {
  if (t.p) return t;
  const a = t.from.p, b = t.to.p, n = a.length;
  const ax = a[n - 3], az = a[n - 1], bx = b[0], bz = b[2];
  let ux = ax - a[n - 6], uz = az - a[n - 4], vx = b[3] - bx, vz = b[5] - bz;
  const lu = Math.hypot(ux, uz) || 1, lv = Math.hypot(vx, vz) || 1; ux /= lu; uz /= lu; vx /= lv; vz /= lv;
  const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz), cr = ux * vz - uz * vx;
  // handles towards where the two headings meet (that's a circle, near enough), if they do ahead of it
  let p = d * 0.36, q = p;
  if (Math.abs(cr) > 0.15) { const s = (dx * vz - dz * vx) / cr, r = (dx * uz - dz * ux) / cr; if (s > 0.3 && r < -0.3 && s < 60 && r > -60) { p = Math.min(s * 0.6, d); q = Math.min(-r * 0.6, d); } }
  if (t.uturn || Math.abs(bend(ux, uz, vx, vz)) > 2.5) p = q = Math.max(4.5, d * 0.9);
  const m = Math.max(3, Math.min(18, Math.ceil(d / 1.6) + (Math.abs(t.angle) > 0.6 ? 2 : 0) + (t.uturn ? 8 : 0)));
  const ya = t.from.deck ? a[n - 2] : world.terrainAt(ax, az), yb = t.to.deck ? b[1] : world.terrainAt(bx, bz);
  const x: number[] = [], z: number[] = [], y: number[] = [];
  for (let i = 0; i <= m; i++) {
    const s = i / m, r = 1 - s, w0 = r * r * r, w1 = 3 * r * r * s, w2 = 3 * r * s * s, w3 = s * s * s;
    x.push(w0 * ax + w1 * (ax + ux * p) + w2 * (bx - vx * q) + w3 * bx); z.push(w0 * az + w1 * (az + uz * p) + w2 * (bz - vz * q) + w3 * bz); y.push(ya + (yb - ya) * s);
  }
  measure(t, x, z, y, Math.max(t.from.speed, t.to.speed));
  if (!t.deck) {
    // (that stays there: not a passing car)
    const cars = world.dynamic; world.dynamic = [];
    for (let i = 1; i < m && !t.blocked; i++) { const g = world.terrainAt(x[i], z[i]); t.blocked = world.groundAt(x[i], z[i], g + 1.5) > g + 0.5; }
    world.dynamic = cars;
  }
  // (on into the lane it comes to)
  t.lim[t.lim.length - 1] = Math.min(t.lim[t.lim.length - 1], t.to.lim[0]);
  return t;
}

/** how near two paths may come before the cars on them would touch */
const CLEAR = 2.3;

/** where each turn of a junction gets in the way of its others */
/** points along each turn a stride apart (x, z, how far along), and the box they're in: a junction's turns are each held against all the others */
const strides = new WeakMap<object, { at: Float64Array; n: number; x0: number; x1: number; z0: number; z1: number }>();
function strideOf<C>(q: Turn<C>, world: World) {
  let S = strides.get(q); if (S) return S;
  shapeTurn(q, world);
  const l: number[] = [], n = q.cum.length, p = q.p;
  for (let i = 0; i + 1 < n; i++) { const d = q.cum[i + 1] - q.cum[i], k = Math.max(1, Math.round(d / 1.5)); for (let j = 0; j < k; j++) { const u = j / k; l.push(p[i * 3] + (p[i * 3 + 3] - p[i * 3]) * u, p[i * 3 + 2] + (p[i * 3 + 5] - p[i * 3 + 2]) * u, q.cum[i] + d * u); } }
  l.push(p[n * 3 - 3], p[n * 3 - 1], q.len);
  S = { at: Float64Array.from(l), n: l.length / 3, x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (let i = 0; i < l.length; i += 3) { S.x0 = Math.min(S.x0, l[i]); S.x1 = Math.max(S.x1, l[i]); S.z0 = Math.min(S.z0, l[i + 1]); S.z1 = Math.max(S.z1, l[i + 1]); }
  strides.set(q, S); return S;
}
export function crossings<C>(t: Turn<C>, world: World): Map<Turn<C>, [number, number]> {
  if (t.conf) return t.conf;
  const out = new Map<Turn<C>, [number, number]>(), A = strideOf(t, world), a = A.at, C2 = CLEAR * CLEAR;
  for (const L of t.j.into) for (const o of L.turns) {
    if (o === t) continue;
    const B = strideOf(o, world), b = B.at;
    if (B.x0 - A.x1 >= CLEAR || A.x0 - B.x1 >= CLEAR || B.z0 - A.z1 >= CLEAR || A.z0 - B.z1 >= CLEAR) continue;
    let s0 = 1e9, s1 = -1;
    for (let i = 0; i < a.length; i += 3) for (let j = 0; j < b.length; j += 3) { const dx = a[i] - b[j], dz = a[i + 1] - b[j + 1]; if (dx * dx + dz * dz < C2) { if (a[i + 2] < s0) s0 = a[i + 2]; if (a[i + 2] > s1) s1 = a[i + 2]; break; } }
    if (s1 >= 0) out.set(o, [s0, s1]);
  }
  return t.conf = out;
}
