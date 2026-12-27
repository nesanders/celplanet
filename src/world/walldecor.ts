import { wallPanel, type CornerRoom, type Glazing } from './cornerrooms';
import type { Building } from '../geo/mapdata';
import { World, Oriented } from './collision';
import { pointInRing } from '../geo/geom';
import { face, shaft, type Acc } from './civic';

// What stands out from a building's walls: balconies (stacked slabs with parapets, solid or glass),
// bay windows and oriels in the building's own facade, a round corner turret with a slate cone or
// a copper dome, a granite plinth, vertical fins on towers, an entrance canopy, a shed's loading
// canopy. Like the rooftops, all merged into the chunk's wall and roof meshes (no new draw calls).
// Run after every building is placed, so a piece can check there's open air in front of the wall
// (not the building next door); balconies and canopies are decks you can land on and pass under.

type V = number[];
export interface DecorCtx {
  ra: Acc; wa: Acc; world: World; rnd: () => number; b: Building;
  base: number; top: number; bottom: number; firstFloor: number; vo: number; wall: V;
  facade: string; design: string; region: string; pitched: boolean;
  /** the ways into a room inside it: kept clear, and the sign over each */
  doors: { x: number; z: number; w: number; top: number }[];
}
interface Edge { ax: number; az: number; bx: number; bz: number; len: number; dx: number; dz: number; nx: number; nz: number; i: number }

const DARK: V = [0.42, 0.43, 0.52], GLASSY: V = [0.6, 0.74, 0.92], SLATE: V = [0.46, 0.5, 0.62], COPPER: V = [0.5, 0.78, 0.66];
const mul = (c: V, k: number): V => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];
const FLOOR = 3.2;

function edges(ring: number[]): Edge[] {
  const n = ring.length / 2, out: Edge[] = [];
  for (let e = 0; e < n; e++) {
    const f = (e + 1) % n, ax = ring[e * 2], az = ring[e * 2 + 1], bx = ring[f * 2], bz = ring[f * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.5) continue;
    const dx = (bx - ax) / len, dz = (bz - az) / len;
    const s = pointInRing((ax + bx) / 2 - dz * 0.05, (az + bz) / 2 + dx * 0.05, ring) ? -1 : 1;
    out.push({ ax, az, bx, bz, len, dx, dz, nx: -dz * s, nz: dx * s, i: e });
  }
  return out;
}

/** the doorways in this wall between s0 and s1 along it: where each starts and ends, and the top of its sign */
function doorsIn(d: DecorCtx, e: Edge, s0: number, s1: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (const q of d.doors) {
    const x = q.x - e.ax, z = q.z - e.az, s = x * e.dx + z * e.dz;
    if (Math.abs(x * e.nx + z * e.nz) < 1 && s + q.w / 2 > s0 && s - q.w / 2 < s1) out.push([s - q.w / 2 - 0.2, s + q.w / 2 + 0.2, q.top + 1.6]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** open air in front of the wall from t0 to t1 of its length, out to `depth` (no neighbour there) */
function clear(d: DecorCtx, e: Edge, t0: number, t1: number, depth: number, y: number) {
  if (d.doors.length && doorsIn(d, e, e.len * t0 - 0.3, e.len * t1 + 0.3).some((q) => y < q[2])) return false;
  for (const t of [t0, (t0 + t1) / 2, t1]) {
    const x = e.ax + e.dx * e.len * t + e.nx * (depth + 0.4), z = e.az + e.dz * e.len * t + e.nz * (depth + 0.4);
    if (d.world.groundAt(x, z) > d.world.terrainAt(x, z) + 0.8) return false;
    // (and the ground out there doesn't rise into the piece, whose underside is at y)
    if (d.world.terrainAt(x, z) > y + 0.3) return false;
    if (pointInRing(x, z, d.b.outer)) return false;
  }
  return true;
}

/** a wall quad carrying the facade texture: P0 -> P1 along the ground, facing n, u from ua to ub */
function texQuad(d: DecorCtx, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, n: V, ua: number, ub: number, col: V, look?: Glazing) {
  const va = d.vo + (y0 - d.base) / 12.8, vb = d.vo + (y1 - d.base) / 12.8;
  const P = [[x0, y0, z0, ua, va], [x1, y0, z1, ub, va], [x1, y1, z1, ub, vb], [x0, y1, z0, ua, vb]];
  const g = -(z1 - z0) * n[0] + (x1 - x0) * n[2];
  const ord = g >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
  const len = Math.hypot(x1 - x0, z1 - z0);
  // (its numbers go all the way up: `room` below)
  wallPanel(d.wa, P, ord, n[0], n[2], col, len, null, look && [{ ...look, u0: 0, u1: len }], 0, 1, 655.35, 12);
}

// ---- the pieces ----------------------------------------------------------------------------

/** balconies stacked up the wall: a slab, a parapet (solid or glass) and its ends; landable */
function balconies(d: DecorCtx, e: Edge, t: number, w: number, deep: number, glass: boolean): number {
  const mx = e.ax + e.dx * e.len * t, mz = e.az + e.dz * e.len * t;
  const hx = e.dx * w / 2, hz = e.dz * w / 2, ox = e.nx * deep, oz = e.nz * deep;
  const front = -e.dz * e.nx + e.dx * e.nz > 0 ? 1 : -1;
  const slab = mul(d.wall, 1.06), par = glass ? GLASSY : mul(d.wall, 0.96);
  let k = 0;
  for (let y = d.firstFloor; y + 1.2 < d.top - 0.6; y += FLOOR) {
    const A = [mx - hx, mz - hz], B = [mx + hx, mz + hz], C = [mx + hx + ox, mz + hz + oz], D = [mx - hx + ox, mz - hz + oz];
    face(d.ra, [[A[0], y, A[1]], [B[0], y, B[1]], [C[0], y, C[1]], [D[0], y, D[1]]], [0, 1, 0], slab);
    face(d.ra, [[A[0], y - 0.2, A[1]], [B[0], y - 0.2, B[1]], [C[0], y - 0.2, C[1]], [D[0], y - 0.2, D[1]]], [0, -1, 0], mul(slab, 0.7));
    face(d.ra, [[D[0], y - 0.2, D[1]], [C[0], y - 0.2, C[1]], [C[0], y + 1.0, C[1]], [D[0], y + 1.0, D[1]]], [e.nx, 0, e.nz], par);
    face(d.ra, [[A[0], y - 0.2, A[1]], [D[0], y - 0.2, D[1]], [D[0], y + 1.0, D[1]], [A[0], y + 1.0, A[1]]], [-e.dx, 0, -e.dz], mul(par, 0.88));
    face(d.ra, [[B[0], y - 0.2, B[1]], [C[0], y - 0.2, C[1]], [C[0], y + 1.0, C[1]], [B[0], y + 1.0, B[1]]], [e.dx, 0, e.dz], mul(par, 0.88));
    // (its parapet holds you in, and keeps you out; you stand on the floor behind it)
    const b = new Oriented(mx + ox / 2, mz + oz / 2, Math.atan2(e.dz, e.dx), y, -w / 2, w / 2, -deep / 2, deep / 2, (u, v) => (Math.abs(u) > w / 2 - 0.12 || v * front > deep / 2 - 0.12 ? 1 : 0), 'balcony', false, true);
    b.from = y - 0.6; d.world.add(b);
    k++;
  }
  if (k) d.world.addFacade(mx, mz, e.dx, e.dz, e.nx, e.nz, w, deep, d.firstFloor - 0.2, d.firstFloor + (k - 1) * FLOOR + 1.0, 'balcony');
  return k;
}

/** a bay window (or an oriel, from the first floor) in the facade, with a cap */
function bay(d: DecorCtx, e: Edge, t: number, w: number, deep: number, y0: number, y1: number) {
  const mx = e.ax + e.dx * e.len * t, mz = e.az + e.dz * e.len * t;
  const hx = e.dx * w / 2, hz = e.dz * w / 2, ox = e.nx * deep, oz = e.nz * deep;
  // the front shows one bay of the texture, centred; the cheeks a slice of the next
  const k = Math.floor(d.rnd() * 4), ua = k * 0.25 + 0.125 - w / 24, ub = ua + w / 12;
  // (u runs left to right seen from outside: along -edge for outward = right of the edge)
  const right = (e.nz * e.dx - e.nx * e.dz) > 0 ? 1 : -1;
  const L = right > 0 ? [mx - hx, mz - hz] : [mx + hx, mz + hz], R = right > 0 ? [mx + hx, mz + hz] : [mx - hx, mz - hz];
  const cw = deep / 12;
  // (one room behind all three sides, as wide as the window)
  const w2 = Math.hypot(R[0] - L[0], R[1] - L[1]), room: CornerRoom = { h1: Math.atan2(-e.nz, -e.nx), h2: Math.atan2(R[1] - L[1], R[0] - L[0]), w: deep + 3.4, d: w2, ua: NaN, ub: ua * 12 + 12 * (Math.floor(Math.abs(mx * 1.7 + mz * 3.1)) % 48), uc: NaN };
  const look = (a0: number, b0: number, a1: number, b1: number): Glazing => ({ u0: 0, u1: 0, shift: 0, a0, b0, a1, b1, room });
  texQuad(d, L[0], L[1], L[0] + ox, L[1] + oz, y0, y1, [-e.dx * right, 0, -e.dz * right], ua - cw, ua, d.wall, look(deep, 0, 0, 0));
  texQuad(d, R[0] + ox, R[1] + oz, R[0], R[1], y0, y1, [e.dx * right, 0, e.dz * right], ub, ub + cw, d.wall, look(0, w2, deep, w2));
  texQuad(d, L[0] + ox, L[1] + oz, R[0] + ox, R[1] + oz, y0, y1, [e.nx, 0, e.nz], ua, ub, d.wall, look(0, 0, 0, w2));
  const cap = d.pitched ? SLATE : mul(d.wall, 0.9);
  const P = [L, R, [R[0] + ox, R[1] + oz], [L[0] + ox, L[1] + oz]];
  face(d.ra, P.map((p) => [p[0], y1, p[1]]), [0, 1, 0], cap);
  if (y0 > d.base + 0.6) face(d.ra, P.map((p) => [p[0], y0, p[1]]), [0, -1, 0], mul(d.wall, 0.7));
  d.world.addFacade(mx, mz, e.dx, e.dz, e.nx, e.nz, w, deep, y0, y1, 'bay');
}

/** a round turret on a corner, rising past the roof to a slate cone or a copper dome */
function turret(d: DecorCtx, x: number, z: number, r: number, y0: number, y1: number) {
  d.world.addFacade(x, z - r, 1, 0, 0, 1, r * 2, r * 2, y0 - 0.8, y1 + r * 1.8, 'turret');
  const n = 10;
  // (one room, whichever side it's looked into from)
  const side = r * 2 + 1, room: CornerRoom = { h1: 0, h2: Math.PI / 2, w: side, d: side, ua: NaN, ub: 600 + Math.abs(x * 1.7 + z * 3.1) % 50, uc: NaN };
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2, am = (a0 + a1) / 2;
    const P0 = [x + Math.cos(a0) * r, z + Math.sin(a0) * r], P1 = [x + Math.cos(a1) * r, z + Math.sin(a1) * r];
    // u runs with the arc; each facet a slice of the facade
    const ua = (-a0 * r) / 12, ub = (-a1 * r) / 12;
    texQuad(d, P0[0], P0[1], P1[0], P1[1], y0, y1, [Math.cos(am), 0, Math.sin(am)], ua, ub, d.wall, { u0: 0, u1: 0, shift: 0, a0: P0[0] - x + side / 2, b0: P0[1] - z + side / 2, a1: P1[0] - x + side / 2, b1: P1[1] - z + side / 2, room });
  }
  if (y0 > d.base + 0.6) shaft(d.ra, x, z, r * 0.6, r, y0 - 0.8, y0, n, mul(d.wall, 0.85), false);
  if (d.rnd() < 0.6) shaft(d.ra, x, z, r * 1.08, 0, y1, y1 + r * 1.8, n, SLATE);
  else { for (let j = 0; j < 3; j++) { const a = (j / 3) * Math.PI / 2, b2 = ((j + 1) / 3) * Math.PI / 2; shaft(d.ra, x, z, r * 1.02 * Math.cos(a), r * 1.02 * Math.cos(b2), y1 + r * Math.sin(a), y1 + r * Math.sin(b2), n, COPPER, false); } shaft(d.ra, x, z, 0.08, 0, y1 + r, y1 + r + 1.2, 4, [1, 0.82, 0.3]); }
  return y1 + r * 1.8;
}

/** a darker base course round the foot of the walls */
function plinth(d: DecorCtx, es: Edge[], h: number, c: V) {
  const out = 0.14;
  for (const e of es) {
    if (e.len < 1.2) continue;
    const y0 = d.bottom, y1 = d.base + h;
    let from = -out;
    for (const [s0, s1] of [...doorsIn(d, e, 0, e.len), [e.len + out, 0]]) {
      if (s0 - from > 0.05) {
        const at = (s: number, o: number) => [e.ax + e.dx * s + e.nx * o, e.az + e.dz * s + e.nz * o], A = at(from, out), B = at(s0, out), P = at(Math.max(0, from), 0), Q = at(Math.min(e.len, s0), 0);
        face(d.ra, [[A[0], y0, A[1]], [B[0], y0, B[1]], [B[0], y1, B[1]], [A[0], y1, A[1]]], [e.nx, 0, e.nz], c);
        face(d.ra, [[P[0], y1, P[1]], [Q[0], y1, Q[1]], [B[0], y1, B[1]], [A[0], y1, A[1]]], [e.nx * 0.3, 1, e.nz * 0.3], mul(c, 1.12));
      }
      from = Math.max(from, s1);
    }
  }
}

/** vertical fins standing off a tower's walls, every bay */
function fins(d: DecorCtx, es: Edge[], deep: number, c: V) {
  let count = 0;
  for (const e of es) {
    if (e.len < 6) continue;
    d.world.addFacade((e.ax + e.bx) / 2, (e.az + e.bz) / 2, e.dx, e.dz, e.nx, e.nz, e.len, deep, d.firstFloor, d.top, 'fins');
    const ways = doorsIn(d, e, 0, e.len);
    for (let s = 3; s < e.len - 1 && count < 70; s += 3, count++) {
      const y0 = ways.reduce((y, q) => (s > q[0] && s < q[1] ? Math.max(y, q[2]) : y), d.firstFloor); // (from over the sign, where there's a way in)
      const x = e.ax + e.dx * s, z = e.az + e.dz * s, X = x + e.nx * deep, Z = z + e.nz * deep;
      face(d.ra, [[x, y0, z], [X, y0, Z], [X, d.top, Z], [x, d.top, z]], [e.dx, 0, e.dz], c);
      face(d.ra, [[x, y0, z], [X, y0, Z], [X, d.top, Z], [x, d.top, z]], [-e.dx, 0, -e.dz], mul(c, 0.82));
    }
  }
}

/** a flat canopy cantilevered off the wall (an entrance, a loading dock), with a fascia; landable */
function canopy(d: DecorCtx, e: Edge, t: number, w: number, deep: number, y: number, c: V) {
  const mx = e.ax + e.dx * e.len * t, mz = e.az + e.dz * e.len * t;
  const hx = e.dx * w / 2, hz = e.dz * w / 2, ox = e.nx * deep, oz = e.nz * deep;
  const A = [mx - hx, mz - hz], B = [mx + hx, mz + hz], C = [mx + hx + ox, mz + hz + oz], D = [mx - hx + ox, mz - hz + oz];
  face(d.ra, [[A[0], y, A[1]], [B[0], y, B[1]], [C[0], y - 0.15, C[1]], [D[0], y - 0.15, D[1]]], [0, 1, 0], c);
  face(d.ra, [[A[0], y - 0.3, A[1]], [B[0], y - 0.3, B[1]], [C[0], y - 0.45, C[1]], [D[0], y - 0.45, D[1]]], [0, -1, 0], mul(c, 0.6));
  face(d.ra, [[D[0], y - 0.45, D[1]], [C[0], y - 0.45, C[1]], [C[0], y - 0.15, C[1]], [D[0], y - 0.15, D[1]]], [e.nx, 0, e.nz], DARK);
  d.world.add(new Oriented(mx + ox / 2, mz + oz / 2, Math.atan2(e.dz, e.dx), y - 0.08, -w / 2, w / 2, -deep / 2, deep / 2, () => 0, 'canopy', false, true));
  d.world.addFacade(mx, mz, e.dx, e.dz, e.nx, e.nz, w, deep, y - 0.45, y, 'canopy');
}

// ---- choosing ------------------------------------------------------------------------------

export function wallDecor(d: DecorCtx): string {
  const b = d.b, r = d.rnd;
  const es = edges(b.outer);
  if (!es.length) return '';
  const longest = es.reduce((a, e) => (e.len > a.len ? e : a));
  const fronts = es.filter((e) => e.len >= Math.max(4, longest.len * 0.55)).sort((a, b2) => b2.len - a.len).slice(0, 3);
  const height = d.top - d.base, x = r();
  const parts: string[] = [];
  const uk = /^(uk|na|oceania|nordic)$/.test(d.region);

  if (d.facade === 'house') {
    if (uk && x < 0.4 && height > 4) {
      for (const e of fronts.slice(0, 1)) {
        const t = 0.25 + r() * 0.5, w = 2.6;
        if (e.len < 5 || !clear(d, e, t - 1.3 / e.len, t + 1.3 / e.len, 0.8, d.base + 0.4)) continue;
        bay(d, e, t, w, 0.75, d.base + 0.4, Math.min(d.top - 0.2, d.base + (height > 6 ? 5.8 : 2.9)));
        parts.push('bay');
      }
    }
    return parts.join('+');
  }
  if (d.facade === 'shed') {
    if (x < 0.4 && height > 6 && longest.len > 10 && clear(d, longest, 0.3, 0.7, 3.2, d.base + 4.1)) { canopy(d, longest, 0.5, Math.min(longest.len * 0.6, 14), 3, d.base + 4.6, [0.82, 0.84, 0.9]); parts.push('dock'); }
    return parts.join('+');
  }
  if (d.facade === 'glass') {
    if (x < 0.3) { fins(d, es, 0.55, r() < 0.5 ? [0.85, 0.86, 0.92] : [0.62, 0.5, 0.42]); parts.push('fins'); }
    if (r() < 0.45 && longest.len > 10 && clear(d, longest, 0.35, 0.65, 3, Math.max(d.base + 4, d.firstFloor - 0.2) - 0.5)) { canopy(d, longest, 0.5, Math.min(longest.len * 0.4, 12), 3, Math.max(d.base + 4, d.firstFloor - 0.2), [0.9, 0.92, 0.96]); parts.push('entrance'); }
    if (d.firstFloor <= d.base + 3.3 && r() < 0.4) { plinth(d, es, 1.1, [0.42, 0.42, 0.5]); parts.push('plinth'); }
    return parts.join('+');
  }
  if (d.facade !== 'flats') return '';
  const ds = d.design;
  // a round turret on a street corner: Haussmann, walk-ups and deco
  if ((ds === 'haussmann' || ds === 'walkup' || ds === 'deco') && height > 12 && r() < 0.3) {
    for (let k = 0; k < es.length; k++) {
      const e0 = es[k], e1 = es[(k + 1) % es.length];
      if (e0.len < 6 || e1.len < 6 || Math.abs(e0.bx - e1.ax) > 0.01 || Math.abs(e0.bz - e1.az) > 0.01) continue;
      const turn = e0.dx * e1.dz - e0.dz * e1.dx, dot = e0.dx * e1.dx + e0.dz * e1.dz;
      // a convex corner (turning the way the outward normal says), near square
      if (Math.abs(dot) > 0.5 || Math.sign(turn) !== Math.sign(e0.dx * e0.nz - e0.dz * e0.nx) * -1) continue;
      const rad = Math.min(2.6, Math.max(1.6, height * 0.08));
      const bx = (e0.nx + e1.nx) * 0.5, bz = (e0.nz + e1.nz) * 0.5, l = Math.hypot(bx, bz) || 1;
      const cx = e0.bx + (bx / l) * rad * 0.35, cz = e0.bz + (bz / l) * rad * 0.35;
      const px = cx + (bx / l) * (rad + 0.5), pz = cz + (bz / l) * (rad + 0.5);
      if (d.world.groundAt(px, pz) > d.world.terrainAt(px, pz) + 0.8) continue;
      turret(d, cx, cz, rad, d.firstFloor, d.top + 1.5);
      parts.push('turret');
      break;
    }
  }
  if ((ds === 'walkup' || ds === 'haussmann') && uk && r() < 0.45) {
    // oriels up the front, from the first floor to under the cornice
    let n = 0;
    for (const e of fronts) {
      for (const t of e.len > 16 ? [0.25, 0.75] : [0.5]) {
        if (n >= 3 || !clear(d, e, t - 1.5 / e.len, t + 1.5 / e.len, 0.9, d.firstFloor)) continue;
        bay(d, e, t, 2.8, 0.85, d.firstFloor + 0.3, d.top - 0.9); n++;
      }
    }
    if (n) parts.push('oriels');
  }
  if ((ds === '' || ds === 'block' || ds === 'stucco' || ds === 'deco') && height > 8 && r() < (ds === 'block' ? 0.35 : 0.55)) {
    // balconies: a full-width run on modern flats, a stack per bay on stucco and blocks
    const glass = ds === '' && r() < 0.5;
    let n = 0;
    for (const e of fronts.slice(0, 2)) {
      if (ds === '' ) {
        const w = Math.min(e.len * 0.7, 10);
        if (clear(d, e, 0.5 - w / 2 / e.len, 0.5 + w / 2 / e.len, 1.4, d.firstFloor)) n += balconies(d, e, 0.5, w, 1.4, glass);
      } else {
        const k = Math.min(3, Math.floor(e.len / 6));
        for (let i = 0; i < k; i++) { const t = (i + 0.5) / k; if (clear(d, e, t - 1.3 / e.len, t + 1.3 / e.len, 1.1, d.firstFloor)) n += balconies(d, e, t, 2.4, 1.0, false); }
      }
      if (n > 24) break;
    }
    if (n) parts.push(glass ? 'glass balconies' : 'balconies');
  }
  if ((ds === 'haussmann' || ds === 'deco' || ds === 'walkup') && d.firstFloor <= d.base + 3.3 && r() < 0.5) {
    plinth(d, es, ds === 'deco' ? 1.4 : 0.9, ds === 'deco' ? [0.36, 0.34, 0.4] : mul(d.wall, 0.8)); parts.push('plinth');
  }
  return parts.join('+');
}
