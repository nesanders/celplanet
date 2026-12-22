import * as THREE from 'three';
import type { Building } from '../geo/mapdata';
import { World, Oriented, WallSeg, Rail } from './collision';
import { pointInRing, ringCentroid, bounds } from '../geo/geom';
import { brandColours } from '../geo/brands';
import type { Soup } from '../render/soup';

// What a building is for, built onto it: a church's bell tower and spire, a mosque's dome and
// minaret, a petrol station's branded canopy with its pumps and price sign, a school's flagpole and
// clock, a hospital's red crosses and helipad, a car park's open decks, a fire station's bay doors,
// a supermarket's sign. All plain-coloured geometry in the roof material; the bits you can reach
// are solid and skateable.

export type Acc = Soup;
type V = number[];

/** a flat quad (or triangle), wound to face along n */
export function face(a: Acc, P: V[], n: V, c: V) {
  const ex = P[1][0] - P[0][0], ey = P[1][1] - P[0][1], ez = P[1][2] - P[0][2];
  const fx = P[2][0] - P[0][0], fy = P[2][1] - P[0][1], fz = P[2][2] - P[0][2];
  const g = (ey * fz - ez * fy) * n[0] + (ez * fx - ex * fz) * n[1] + (ex * fy - ey * fx) * n[2];
  const l = Math.hypot(n[0], n[1], n[2]) || 1;
  const ord = P.length === 3 ? (g >= 0 ? [0, 1, 2] : [0, 2, 1]) : g >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
  for (const k of ord) { a.pos.push(P[k][0], P[k][1], P[k][2]); a.nor.push(n[0] / l, n[1] / l, n[2] / l); a.uv.push(0, 0); a.col.push(c[0], c[1], c[2]); }
}

/** a box turned by `ang`, half sizes hu along and hv across, from y0 to y1 */
export function obox(a: Acc, cx: number, cz: number, ang: number, hu: number, hv: number, y0: number, y1: number, c: V, cap = true) {
  const co = Math.cos(ang), si = Math.sin(ang);
  const W = (u: number, v: number, y: number) => [cx + u * co - v * si, y, cz + u * si + v * co];
  face(a, [W(hu, -hv, y0), W(hu, hv, y0), W(hu, hv, y1), W(hu, -hv, y1)], [co, 0, si], c);
  face(a, [W(-hu, -hv, y0), W(-hu, hv, y0), W(-hu, hv, y1), W(-hu, -hv, y1)], [-co, 0, -si], c);
  const s2 = [c[0] * 0.88, c[1] * 0.88, c[2] * 0.9];
  face(a, [W(-hu, hv, y0), W(hu, hv, y0), W(hu, hv, y1), W(-hu, hv, y1)], [-si, 0, co], s2);
  face(a, [W(-hu, -hv, y0), W(hu, -hv, y0), W(hu, -hv, y1), W(-hu, -hv, y1)], [si, 0, -co], s2);
  if (cap) face(a, [W(-hu, -hv, y1), W(hu, -hv, y1), W(hu, hv, y1), W(-hu, hv, y1)], [0, 1, 0], c);
}

/** a round (n-sided) shaft from radius r0 at y0 to r1 at y1; r1 = 0 makes a cone */
export function shaft(a: Acc, cx: number, cz: number, r0: number, r1: number, y0: number, y1: number, n: number, c: V, cap = true) {
  const lean = (r0 - r1) / Math.max(0.01, y1 - y0);
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2, am = (a0 + a1) / 2;
    const nn = [Math.cos(am), lean, Math.sin(am)];
    const sh = 0.86 + 0.14 * Math.cos(am - 0.8);
    const cc = [c[0] * sh, c[1] * sh, c[2] * sh];
    const p = (r: number, an: number, y: number) => [cx + Math.cos(an) * r, y, cz + Math.sin(an) * r];
    if (r1 > 0.001) face(a, [p(r0, a0, y0), p(r0, a1, y0), p(r1, a1, y1), p(r1, a0, y1)], nn, cc);
    else face(a, [p(r0, a0, y0), p(r0, a1, y0), [cx, y1, cz]], nn, cc);
    if (cap && r1 > 0.001) face(a, [[cx, y1, cz], p(r1, a0, y1), p(r1, a1, y1)], [0, 1, 0], c);
  }
}

/** a dome: a quarter circle swept round, from its rim at y0 */
export function domeMesh(a: Acc, cx: number, cz: number, R: number, y0: number, c: V, n = 16, rings = 6) {
  for (let j = 0; j < rings; j++) {
    const t0 = (j / rings) * Math.PI / 2, t1 = ((j + 1) / rings) * Math.PI / 2;
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2, am = (a0 + a1) / 2, tm = (t0 + t1) / 2;
      const p = (t: number, an: number) => [cx + Math.cos(an) * Math.cos(t) * R, y0 + Math.sin(t) * R, cz + Math.sin(an) * Math.cos(t) * R];
      const nn = [Math.cos(am) * Math.cos(tm), Math.sin(tm), Math.sin(am) * Math.cos(tm)];
      const sh = 0.84 + 0.16 * (nn[1] * 0.6 + 0.4 * Math.cos(am - 0.8));
      const cc = [c[0] * sh, c[1] * sh, c[2] * sh];
      if (j === rings - 1) face(a, [p(t0, a0), p(t0, a1), [cx, y0 + R, cz]], nn, cc);
      else face(a, [p(t0, a0), p(t0, a1), p(t1, a1), p(t1, a0)], nn, cc);
    }
  }
}

/** a disc standing upright, facing (nx, nz) */
function vdisc(a: Acc, x: number, y: number, z: number, nx: number, nz: number, r: number, c: V, n = 14) {
  const tx = -nz, tz = nx;
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
    face(a, [[x, y, z], [x + tx * Math.cos(a0) * r, y + Math.sin(a0) * r, z + tz * Math.cos(a0) * r], [x + tx * Math.cos(a1) * r, y + Math.sin(a1) * r, z + tz * Math.cos(a1) * r]], [nx, 0, nz], c);
  }
}

/** a flat ring (or disc, r0 = 0) lying on the roof */
function hring(a: Acc, x: number, y: number, z: number, r0: number, r1: number, c: V, n = 28) {
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
    const p = (r: number, an: number) => [x + Math.cos(an) * r, y, z + Math.sin(an) * r];
    if (r0 < 0.001) face(a, [[x, y, z], p(r1, a0), p(r1, a1)], [0, 1, 0], c);
    else face(a, [p(r0, a0), p(r0, a1), p(r1, a1), p(r1, a0)], [0, 1, 0], c);
  }
}

/** a flat rectangle on a wall: centred at u along the edge from (ax, az), y0..y1, pushed `off` out */
function onWall(a: Acc, e: Edge, u: number, w: number, y0: number, y1: number, off: number, c: V) {
  const x = e.ax + e.dx * u + e.nx * off, z = e.az + e.dz * u + e.nz * off;
  const h = w / 2;
  face(a, [[x - e.dx * h, y0, z - e.dz * h], [x + e.dx * h, y0, z + e.dz * h], [x + e.dx * h, y1, z + e.dz * h], [x - e.dx * h, y1, z - e.dz * h]], [e.nx, 0, e.nz], c);
}

const hex = (h: string): V => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const WHITE = [0.97, 0.97, 0.96], DARK = [0.2, 0.19, 0.27], GOLD = [1, 0.82, 0.3];

/** an outer wall edge, with the way out of the building */
interface Edge { ax: number; az: number; bx: number; bz: number; len: number; dx: number; dz: number; nx: number; nz: number }
function edges(ring: number[]): Edge[] {
  const n = ring.length / 2, out: Edge[] = [];
  for (let e = 0; e < n; e++) {
    const f = (e + 1) % n, ax = ring[e * 2], az = ring[e * 2 + 1], bx = ring[f * 2], bz = ring[f * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.5) continue;
    const dx = (bx - ax) / len, dz = (bz - az) / len;
    const inside = pointInRing((ax + bx) / 2 - dz * 0.05, (az + bz) / 2 + dx * 0.05, ring);
    const s = inside ? -1 : 1;
    out.push({ ax, az, bx, bz, len, dx, dz, nx: -dz * s, nz: dx * s });
  }
  return out.sort((p, q) => q.len - p.len);
}

/** a brand's two colours, from its name (no logos, just a livery) */
const LIVERIES = [['#e8473c', '#ffd23f'], ['#1f9e5a', '#ffd84a'], ['#2d6fd6', '#ffffff'], ['#f08a24', '#2b3a8c'], ['#d82a3a', '#ffffff'], ['#11a0a8', '#fff2c8'], ['#7a3fc0', '#ffd23f'], ['#1d3f8f', '#e8473c']];
function livery(brand: string | undefined, rnd: () => number): [V, V] {
  const known = brandColours(brand);
  if (known) return [hex(known[0]), hex(known[1])];
  let h = 0;
  if (brand) for (let i = 0; i < brand.length; i++) h = (h * 31 + brand.charCodeAt(i)) >>> 0;
  else h = Math.floor(rnd() * 1e6);
  const l = LIVERIES[h % LIVERIES.length];
  return [hex(l[0]), hex(l[1])];
}

export const USE_TINTS: Partial<Record<string, string[]>> = {
  school: ['#f2c48a', '#e8a878', '#f4d8a0', '#e3967a', '#f6e2b0', '#d8b48a'],
  hospital: ['#f6f8fa', '#eef3f6', '#f4f1ec', '#e6eef2', '#eaf4f0'],
  fire: ['#f0e6d8', '#e8d8c8', '#f2e2cc'],
  mosque: ['#fff8ec', '#f6ead2', '#fbf3e4', '#ffffff'],
  church: ['#efe6d2', '#e8dcc4', '#f4eee0', '#e4e0e8'],
  park: ['#ffffff', '#ffe8c0', '#ffd4e0', '#c8f0f8', '#d8f4d0', '#e8dcff', '#fff0a8'],
};

export interface Dressing {
  a: Acc; world: World; rnd: () => number; b: Building;
  base: number; top: number; wall: V;
  /** the house-like box the roof was pitched over, and its ridge height */
  box?: { cx: number; cz: number; ang: number; hl: number; hw: number } | null; ridge: number;
  /** whether the roof is flat (somewhere to put a helipad) */
  flat: boolean;
}

/** a church: a bell tower at the west end, its spire, a cross; clock faces and belfry louvres */
function church(d: Dressing) {
  const { a, world, b, base, box: o } = d;
  if (!o || b.part || b.area < 80 || o.hl < 6) return;
  const c = Math.cos(o.ang), s = Math.sin(o.ang);
  // the altar faces east, the tower stands at the door
  const su = Math.abs(c) > 0.3 ? (c > 0 ? -1 : 1) : d.rnd() < 0.5 ? -1 : 1;
  const T = Math.min(7, Math.max(2.8, o.hw * 0.95)), h = T / 2;
  const u = su * (o.hl - h);
  const x = o.cx + u * c, z = o.cz + u * s;
  const y1 = Math.max(d.ridge + T * 1.3, base + 12), sp = T * 2.6;
  const w = [d.wall[0] * 0.96, d.wall[1] * 0.96, d.wall[2] * 0.96];
  obox(a, x, z, o.ang, h, h, base - 1, y1, w);
  // a cornice, then the spire (slate or green copper)
  obox(a, x, z, o.ang, h + 0.18, h + 0.18, y1 - 0.35, y1, [w[0] * 0.85, w[1] * 0.85, w[2] * 0.88]);
  const spire = d.rnd() < 0.4 ? hex('#6fbf9f') : hex('#5a5c78');
  const W = (du: number, dv: number, y: number) => [x + du * c - dv * s, y, z + du * s + dv * c];
  for (const [p, q, n] of [[[1, -1], [1, 1], [c, 0.4, s]], [[-1, 1], [-1, -1], [-c, 0.4, -s]], [[1, 1], [-1, 1], [-s, 0.4, c]], [[-1, -1], [1, -1], [s, 0.4, -c]]] as V[][]) {
    face(a, [W(p[0] * (h + 0.1), p[1] * (h + 0.1), y1), W(q[0] * (h + 0.1), q[1] * (h + 0.1), y1), W(0, 0, y1 + sp)], n, spire);
  }
  // the cross
  const ct = y1 + sp;
  obox(a, x, z, o.ang, 0.07, 0.07, ct, ct + 1.6, GOLD);
  obox(a, x, z, o.ang, 0.07, 0.5, ct + 0.95, ct + 1.1, GOLD);
  // louvres and clock faces on all four sides
  for (const [nx, nz] of [[c, s], [-c, -s], [-s, c], [s, -c]]) {
    const fx = x + nx * (h + 0.03), fz = z + nz * (h + 0.03), tx = -nz, tz = nx;
    const lw = T * 0.22;
    face(a, [[fx - tx * lw, y1 - 2.6, fz - tz * lw], [fx + tx * lw, y1 - 2.6, fz + tz * lw], [fx + tx * lw, y1 - 0.8, fz + tz * lw], [fx - tx * lw, y1 - 0.8, fz - tz * lw]], [nx, 0, nz], DARK);
    const cy = y1 - 3.2 - T * 0.28;
    if (cy > d.ridge - 1) {
      vdisc(a, fx, cy, fz, nx, nz, T * 0.3, [0.35, 0.3, 0.4]);
      vdisc(a, fx + nx * 0.02, cy, fz + nz * 0.02, nx, nz, T * 0.25, WHITE);
      const hx = fx + nx * 0.04, hz = fz + nz * 0.04;
      face(a, [[hx - tx * 0.05, cy, hz - tz * 0.05], [hx + tx * 0.05, cy, hz + tz * 0.05], [hx + tx * 0.05, cy + T * 0.2, hz + tz * 0.05], [hx - tx * 0.05, cy + T * 0.2, hz - tz * 0.05]], [nx, 0, nz], DARK);
      face(a, [[hx, cy - 0.05, hz], [hx + tx * T * 0.14, cy - 0.05, hz + tz * T * 0.14], [hx + tx * T * 0.14, cy + 0.05, hz + tz * T * 0.14], [hx, cy + 0.05, hz]], [nx, 0, nz], DARK);
    }
  }
  world.add(new Oriented(x, z, o.ang, base, -h, h, -h, h, (pu, pv) => y1 - base + sp * Math.max(0, 1 - Math.max(Math.abs(pu), Math.abs(pv)) / h), 'bell tower'));
  boxWalls(world, x, z, o.ang, h, h, base, y1, 'bell tower');
}

/** a mosque: a dome on a drum over the middle, a minaret at a corner */
function mosque(d: Dressing) {
  const { a, world, b, base, top } = d;
  if (b.part || b.area < 60) return;
  const [cx, cz] = ringCentroid(b.outer);
  const bb = bounds(b.outer);
  const o = d.box ?? { cx, cz, ang: 0, hl: (bb.maxX - bb.minX) / 2, hw: (bb.maxZ - bb.minZ) / 2 };
  const domeC = [hex('#4fb3a0'), hex('#e8b84a'), hex('#eef2f0'), hex('#5a8fd0')][Math.floor(d.rnd() * 4)];
  let crown = top;
  // (unless the map already gave it a dome or another roof shape)
  if (d.flat && pointInRing(cx, cz, b.outer)) {
    const R = Math.min(14, Math.max(2.5, Math.min(o.hl, o.hw) * 0.72));
    const fits = [0, 1, 2, 3, 4, 5, 6, 7].every((k) => pointInRing(cx + Math.cos(k * 0.785) * R, cz + Math.sin(k * 0.785) * R, b.outer));
    if (fits) {
      const dy = top + R * 0.35;
      shaft(a, cx, cz, R, R, top, dy, 16, d.wall, false);
      domeMesh(a, cx, cz, R, dy, domeC);
      shaft(a, cx, cz, 0.14, 0, dy + R, dy + R + Math.max(1, R * 0.3), 6, GOLD);
      crown = dy + R;
      world.add({
        minX: cx - R, maxX: cx + R, minZ: cz - R, maxZ: cz + R, name: 'dome',
        height(x: number, z: number) { const q = Math.hypot(x - cx, z - cz); return q > R ? -Infinity : dy + Math.sqrt(R * R - q * q); },
      });
    }
  }
  // the minaret, at the corner nearest... whichever (they come in all positions)
  const co = Math.cos(o.ang), si = Math.sin(o.ang);
  const r = Math.min(2.2, Math.max(0.9, Math.sqrt(b.area) * 0.045));
  const su = d.rnd() < 0.5 ? -1 : 1, sv = d.rnd() < 0.5 ? -1 : 1;
  const mu = su * Math.max(0, o.hl - r - 0.3), mv = sv * Math.max(0, o.hw - r - 0.3);
  const mx = o.cx + mu * co - mv * si, mz = o.cz + mu * si + mv * co;
  const H = Math.max(crown - base, top - base + 6) + Math.max(8, r * 7);
  const y0 = base - 1, yb = base + H * 0.78;
  shaft(a, mx, mz, r, r * 0.92, y0, yb, 8, d.wall, false);
  shaft(a, mx, mz, r * 1.55, r * 1.55, yb, yb + 0.45, 8, [d.wall[0] * 0.9, d.wall[1] * 0.9, d.wall[2] * 0.9]);
  shaft(a, mx, mz, r * 0.75, r * 0.7, yb + 0.45, base + H, 8, d.wall);
  shaft(a, mx, mz, r * 0.85, 0, base + H, base + H + r * 3, 8, domeC, false);
  shaft(a, mx, mz, 0.08, 0, base + H + r * 3, base + H + r * 3 + 0.9, 4, GOLD, false);
  world.add(new Oriented(mx, mz, 0, base, -r, r, -r, r, () => yb + 0.45 - base, 'minaret'));
}

/** walls round a box, so you ride along (or bounce off) it */
function boxWalls(world: World, x: number, z: number, ang: number, hu: number, hv: number, y0: number, y1: number, name: string) {
  const co = Math.cos(ang), si = Math.sin(ang);
  const W = (u: number, v: number) => [x + u * co - v * si, z + u * si + v * co];
  const P = [W(-hu, -hv), W(hu, -hv), W(hu, hv), W(-hu, hv)];
  for (let k = 0; k < 4; k++) {
    const [ax, az] = P[k], [bx, bz] = P[(k + 1) % 4];
    const mx = (ax + bx) / 2 - x, mz = (az + bz) / 2 - z, dx = bx - ax, dz = bz - az;
    world.addWall(new WallSeg(ax, az, bx, bz, y0, y1, -dz * mx + dx * mz > 0 ? 1 : -1, name));
  }
}

/** a petrol station: a canopy in the brand's colours over pump islands, a price sign by the road */
function fuelCanopy(d: Dressing) {
  const { a, world, b, top } = d;
  const [main, accent] = livery(b.brand, d.rnd);
  const fasciaH = 0.95, y0 = top - fasciaH;
  // fascia all round: a band of the brand colour and a stripe of the other
  for (const e of edges(b.outer)) {
    const P = (y: number, off: number) => [[e.ax + e.nx * off, y, e.az + e.nz * off], [e.bx + e.nx * off, y, e.bz + e.nz * off]];
    const [p0, p1] = P(y0, 0.02), [q0, q1] = P(y0 + fasciaH * 0.68, 0.02), [r0, r1] = P(top + 0.1, 0.02);
    face(a, [p0, p1, q1, q0], [e.nx, 0, e.nz], main);
    face(a, [q0, q1, r1, r0], [e.nx, 0, e.nz], accent);
    // its top edge grinds
    if (e.len > 1.5) world.addRail(new Rail(new THREE.Vector3(e.ax - e.nx * 0.25, top + 0.12, e.az - e.nz * 0.25), new THREE.Vector3(e.bx - e.nx * 0.25, top + 0.12, e.bz - e.nz * 0.25), 'canopy edge', 'coping'));
  }
  // the deck on top, and the bright underside the lights hang from
  let tris: number[][] = [];
  const contour = [] as THREE.Vector2[];
  for (let k = 0; k < b.outer.length; k += 2) contour.push(new THREE.Vector2(b.outer[k], b.outer[k + 1]));
  try { tris = THREE.ShapeUtils.triangulateShape(contour, []); } catch { tris = []; }
  for (const t of tris) {
    const P = t.map((k) => [contour[k].x, top + 0.1, contour[k].y]);
    face(a, P, [0, 1, 0], [0.86, 0.86, 0.88]);
    face(a, P.map((p) => [p[0], y0, p[2]]), [0, -1, 0], [1, 1, 0.98]);
  }
  // under it: pump islands along the long side, and the columns holding it up between them
  const bb = bounds(b.outer);
  const o = d.box ?? { cx: (bb.minX + bb.maxX) / 2, cz: (bb.minZ + bb.maxZ) / 2, ang: 0, hl: (bb.maxX - bb.minX) / 2, hw: (bb.maxZ - bb.minZ) / 2 };
  const co = Math.cos(o.ang), si = Math.sin(o.ang);
  const rows = o.hw > 5 ? [-o.hw / 2, o.hw / 2] : [0];
  const n = Math.max(1, Math.round((o.hl * 2) / 8));
  for (const v of rows) for (let k = 0; k < n; k++) {
    const u = -o.hl + ((k + 0.5) / n) * o.hl * 2;
    const x = o.cx + u * co - v * si, z = o.cz + u * si + v * co;
    if (!pointInRing(x, z, b.outer)) continue;
    const g = world.terrainAt(x, z);
    // the island kerb, two pumps on it, a column in the middle up to the canopy
    obox(a, x, z, o.ang + Math.PI / 2, 2.4, 0.65, g - 0.2, g + 0.16, [0.82, 0.82, 0.84]);
    for (const sv of [-1, 1]) {
      const px = x + Math.cos(o.ang + Math.PI / 2) * sv * 1.4, pz = z + Math.sin(o.ang + Math.PI / 2) * sv * 1.4;
      obox(a, px, pz, o.ang, 0.32, 0.55, g + 0.16, g + 1.75, main);
      obox(a, px, pz, o.ang, 0.34, 0.57, g + 1.55, g + 1.85, accent);
      face(a, [[px + co * 0.33 - si * 0.25, g + 1.1, pz + si * 0.33 + co * 0.25], [px + co * 0.33 + si * 0.25, g + 1.1, pz + si * 0.33 - co * 0.25], [px + co * 0.33 + si * 0.25, g + 1.4, pz + si * 0.33 - co * 0.25], [px + co * 0.33 - si * 0.25, g + 1.4, pz + si * 0.33 + co * 0.25]], [co, 0, si], DARK);
      face(a, [[px - co * 0.33 - si * 0.25, g + 1.1, pz - si * 0.33 + co * 0.25], [px - co * 0.33 + si * 0.25, g + 1.1, pz - si * 0.33 - co * 0.25], [px - co * 0.33 + si * 0.25, g + 1.4, pz - si * 0.33 - co * 0.25], [px - co * 0.33 - si * 0.25, g + 1.4, pz - si * 0.33 + co * 0.25]], [-co, 0, -si], DARK);
      world.add(new Oriented(px, pz, o.ang, g, -0.32, 0.32, -0.55, 0.55, () => 1.85, 'pump'));
    }
    obox(a, x, z, o.ang, 0.2, 0.2, g + 0.16, y0, [0.9, 0.9, 0.92], false);
    world.add(new Oriented(x, z, o.ang + Math.PI / 2, g, -2.4, 2.4, -0.65, 0.65, () => 0.16, 'island'));
  }
  // the price sign, out at a corner
  const corner = [o.cx + (o.hl + 3) * co - (o.hw + 1) * si, o.cz + (o.hl + 3) * si + (o.hw + 1) * co];
  const g = world.terrainAt(corner[0], corner[1]);
  if (world.groundAt(corner[0], corner[1]) < g + 0.5) {
    const [x, z] = corner, ps = 6.5;
    obox(a, x, z, o.ang, 0.15, 0.15, g - 0.2, g + ps - 2.6, [0.6, 0.62, 0.7]);
    obox(a, x, z, o.ang, 0.18, 0.95, g + ps - 2.6, g + ps, main);
    for (const sn of [1, -1]) {
      for (let k = 0; k < 3; k++) {
        const y = g + ps - 2.4 + k * 0.55;
        const fx = x + co * sn * 0.19, fz = z + si * sn * 0.19;
        face(a, [[fx - si * 0.75, y, fz + co * 0.75], [fx + si * 0.75, y, fz - co * 0.75], [fx + si * 0.75, y + 0.42, fz - co * 0.75], [fx - si * 0.75, y + 0.42, fz + co * 0.75]], [co * sn, 0, si * sn], k === 2 ? accent : DARK);
      }
    }
    world.add(new Oriented(x, z, o.ang, g, -0.18, 0.18, -0.95, 0.95, () => ps, 'price sign'));
  }
}

/** a fascia round the top of a building (a petrol station's shop, a supermarket's front) */
function fascia(d: Dressing, main: V, accent: V, onlyFront: boolean) {
  const es = edges(d.b.outer);
  for (const e of onlyFront ? es.slice(0, 1) : es) {
    if (e.len < 3) continue;
    const w = onlyFront ? Math.min(e.len * 0.7, 30) : e.len, u = e.len / 2;
    const h = onlyFront ? Math.min(2.2, (d.top - d.base) * 0.22) : 0.8;
    onWall(d.a, e, u, w, d.top - h - 0.25, d.top - 0.15, 0.08, main);
    onWall(d.a, e, u, w, d.top - h - 0.25, d.top - h + 0.05, 0.1, accent);
  }
}

function school(d: Dressing) {
  const [e] = edges(d.b.outer);
  if (!e || d.b.part) return;
  // a clock over the door, if there's wall enough
  if (d.top - d.base > 6 && e.len > 8) {
    const x = (e.ax + e.bx) / 2 + e.nx * 0.06, z = (e.az + e.bz) / 2 + e.nz * 0.06, y = d.top - 1.4;
    vdisc(d.a, x, y, z, e.nx, e.nz, 0.95, [0.3, 0.27, 0.38]);
    vdisc(d.a, x + e.nx * 0.02, y, z + e.nz * 0.02, e.nx, e.nz, 0.8, WHITE);
    const hx = x + e.nx * 0.04, hz = z + e.nz * 0.04;
    face(d.a, [[hx - e.dx * 0.04, y, hz - e.dz * 0.04], [hx + e.dx * 0.04, y, hz + e.dz * 0.04], [hx + e.dx * 0.04, y + 0.6, hz + e.dz * 0.04], [hx - e.dx * 0.04, y + 0.6, hz - e.dz * 0.04]], [e.nx, 0, e.nz], DARK);
    face(d.a, [[hx, y - 0.04, hz], [hx + e.dx * 0.45, y - 0.04, hz + e.dz * 0.45], [hx + e.dx * 0.45, y + 0.04, hz + e.dz * 0.45], [hx, y + 0.04, hz]], [e.nx, 0, e.nz], DARK);
  }
  // a flagpole out front, where there's room
  const fx = e.ax + e.dx * e.len * 0.25 + e.nx * 3, fz = e.az + e.dz * e.len * 0.25 + e.nz * 3;
  const g = d.world.terrainAt(fx, fz);
  if (d.world.groundAt(fx, fz) > g + 0.4) return;
  const H = 9;
  shaft(d.a, fx, fz, 0.08, 0.05, g - 0.2, g + H, 6, [0.86, 0.87, 0.92]);
  shaft(d.a, fx, fz, 0.14, 0.14, g + H, g + H + 0.18, 6, GOLD);
  const fc = [hex('#e8473c'), hex('#2d6fd6'), hex('#1f9e5a'), hex('#f2c84a'), hex('#7a3fc0')][Math.floor(d.rnd() * 5)];
  // the flag, out along the wall, with a white band
  const t = [e.dx, e.dz];
  const F = (s: number, y: number) => [fx + t[0] * (0.08 + s * 1.7), y, fz + t[1] * (0.08 + s * 1.7)];
  face(d.a, [F(0, g + H - 1.1), F(1, g + H - 1.1), F(1, g + H - 0.1), F(0, g + H - 0.1)], [e.nx, 0, e.nz], fc);
  face(d.a, [F(0, g + H - 1.1), F(1, g + H - 1.1), F(1, g + H - 0.1), F(0, g + H - 0.1)], [-e.nx, 0, -e.nz], fc);
  for (const sn of [1, -1]) {
    const o = (p: V) => [p[0] + e.nx * 0.01 * sn, p[1], p[2] + e.nz * 0.01 * sn];
    face(d.a, [o(F(0, g + H - 0.72)), o(F(1, g + H - 0.72)), o(F(1, g + H - 0.48)), o(F(0, g + H - 0.48))], [e.nx * sn, 0, e.nz * sn], WHITE);
  }
  d.world.add(new Oriented(fx, fz, 0, g, -0.1, 0.1, -0.1, 0.1, () => H, 'flagpole'));
}

/** a hospital: red crosses up on the walls, and a helipad on a big flat roof */
function hospital(d: Dressing) {
  const RED = hex('#e23b3b');
  if (d.top - d.base > 7 && !d.b.part) for (const e of edges(d.b.outer).slice(0, 2)) {
    if (e.len < 6) continue;
    const u = e.len / 2, y = d.top - 2;
    onWall(d.a, e, u, 2.4, y - 1.2, y + 1.2, 0.06, WHITE);
    onWall(d.a, e, u, 0.6, y - 0.9, y + 0.9, 0.09, RED);
    onWall(d.a, e, u, 1.8, y - 0.3, y + 0.3, 0.09, RED);
  }
  if (!d.flat || d.b.area < 900 || d.top - d.base < 16) return;
  const [cx, cz] = ringCentroid(d.b.outer), R = 6.5;
  if (![0, 1, 2, 3, 4, 5, 6, 7].every((k) => pointInRing(cx + Math.cos(k * 0.785) * (R + 1), cz + Math.sin(k * 0.785) * (R + 1), d.b.outer))) return;
  const y = d.top + 0.08;
  hring(d.a, cx, y, cz, 0, R, [0.32, 0.33, 0.4]);
  hring(d.a, cx, y + 0.01, cz, R - 0.9, R - 0.5, [1, 0.84, 0.25]);
  const ang = d.box?.ang ?? 0, co = Math.cos(ang), si = Math.sin(ang);
  const H = (u0: number, u1: number, v0: number, v1: number) => {
    const W = (u: number, v: number) => [cx + u * co - v * si, y + 0.02, cz + u * si + v * co];
    face(d.a, [W(u0, v0), W(u1, v0), W(u1, v1), W(u0, v1)], [0, 1, 0], WHITE);
  };
  H(-1.6, -1, -2.2, 2.2); H(1, 1.6, -2.2, 2.2); H(-1, 1, -0.3, 0.3);
}

/** a car park: open decks, a concrete band at each floor and the dark inside between */
export function parkingDecks(a: Acc, ax: number, az: number, bx: number, bz: number, nx: number, nz: number, base: number, top: number) {
  const CON = [0.84, 0.83, 0.8], IN = [0.22, 0.21, 0.28];
  const lx = bx - ax, lz = bz - az, len = Math.hypot(lx, lz);
  const n = [nx, 0, nz];
  const q = (y0: number, y1: number, off: number, c: V) => face(a, [[ax - nx * off, y0, az - nz * off], [bx - nx * off, y0, bz - nz * off], [bx - nx * off, y1, bz - nz * off], [ax - nx * off, y1, az - nz * off]], n, c);
  // the dark inside, set back
  q(base - 1.5, top, 1.4, IN);
  for (let y = base + 2.9; y < top - 0.5; y += 2.9) q(y, y + 1.05, 0, CON);
  q(top - 1.05, top, 0, CON);
  // columns every few metres, and the end ones
  const k = Math.max(1, Math.round(len / 7.5));
  for (let i = 0; i <= k; i++) {
    const t = i / k, x = ax + lx * t, z = az + lz * t, w = 0.25;
    const dx = lx / len, dz = lz / len;
    face(a, [[x - dx * w, base - 1.5, z - dz * w], [x + dx * w, base - 1.5, z + dz * w], [x + dx * w, top, z + dz * w], [x - dx * w, top, z - dz * w]], n, [CON[0] * 0.92, CON[1] * 0.92, CON[2] * 0.92]);
  }
}

/** a fire station: tall red doors for the engines along the front */
function fire(d: Dressing) {
  const [e] = edges(d.b.outer);
  if (!e || e.len < 6 || d.b.part) return;
  const RED = hex('#d83a3a'), n = Math.min(4, Math.max(1, Math.floor(e.len / 5.2)));
  const dh = Math.min(4.3, d.top - d.base - 0.8);
  if (dh < 2.8) return;
  for (let k = 0; k < n; k++) {
    const u = e.len / 2 + (k - (n - 1) / 2) * 5;
    const g = d.world.terrainAt(e.ax + e.dx * u, e.az + e.dz * u);
    onWall(d.a, e, u, 4.1, g - 0.2, g + dh + 0.25, 0.05, WHITE);
    onWall(d.a, e, u, 3.6, g - 0.2, g + dh, 0.08, RED);
    // a row of windows across each door, and the panel lines
    onWall(d.a, e, u, 3.2, g + dh * 0.62, g + dh * 0.75, 0.1, [0.55, 0.75, 0.9]);
    for (const f of [0.25, 0.45, 0.88]) onWall(d.a, e, u, 3.6, g + dh * f, g + dh * f + 0.05, 0.1, [0.6, 0.15, 0.18]);
  }
}

/** dress a building for what it's for */
export function dress(d: Dressing) {
  switch (d.b.use) {
    case 'church': church(d); break;
    case 'mosque': mosque(d); break;
    case 'fuel': if (d.b.kind === 'roof') fuelCanopy(d); else { const [m, ac] = livery(d.b.brand, d.rnd); fascia(d, m, ac, false); } break;
    case 'market': if (!d.b.part && d.b.area > 600) { const [m, ac] = livery(d.b.brand ?? d.b.name, d.rnd); fascia(d, m, ac, true); } break;
    case 'school': school(d); break;
    case 'hospital': hospital(d); break;
    case 'fire': fire(d); break;
  }
}
