import type { Building } from '../geo/mapdata';
import { World, Oriented } from './collision';
import { pointInRing } from '../geo/geom';
import { face, obox, shaft, type Acc } from './civic';

// What stands on a flat roof, and what shape the top of a building takes: setback tiers and a
// spire on a tower, a crown of fins, masts, a Manhattan water tank on its legs, a Paris mansard
// with dormers, a sawtooth factory roof, cornices, stair boxes, air-con units, solar panels and
// water heaters, planters. All of it is merged into the chunk's wall and roof geometry (no new
// materials, so no new draw calls); the big pieces are solid and skateable (a mansard and a
// sawtooth are ramps).

type V = number[];
export interface Box { cx: number; cz: number; ang: number; hl: number; hw: number; area: number }
export interface RoofCtx {
  ra: Acc; wa: Acc | null; world: World; rnd: () => number; b: Building; o: Box | null;
  base: number; top: number; vo: number; wall: V; facade: string; design: string; region: string;
}
export interface RoofResult { kind: string; ridge: number; big: boolean; items: number[] }

const GREY: V = [0.78, 0.79, 0.84], DARK: V = [0.42, 0.43, 0.52], GLASSY: V = [0.36, 0.46, 0.78];
const SLATE: V = [0.46, 0.5, 0.62], WOOD: V = [0.62, 0.42, 0.28], LEAF: V = [0.42, 0.72, 0.4];
const mul = (c: V, k: number): V => [c[0] * k, c[1] * k, c[2] * k];

/** a box whose walls take the facade (windows, in the building's design) and whose cap is roof */
function texBox(d: RoofCtx, cx: number, cz: number, ang: number, hu: number, hv: number, y0: number, y1: number, col: V, cap: V) {
  const wa = d.wa;
  if (!wa) { obox(d.ra, cx, cz, ang, hu, hv, y0, y1, col); return; }
  const co = Math.cos(ang), si = Math.sin(ang);
  const W = (u: number, v: number) => [cx + u * co - v * si, cz + u * si + v * co];
  const sides: [number, number, number, number, V][] = [[hu, -hv, hu, hv, [co, 0, si]], [-hu, hv, -hu, -hv, [-co, 0, -si]], [hu, hv, -hu, hv, [-si, 0, co]], [-hu, -hv, hu, -hv, [si, 0, -co]]];
  for (const [u0, v0, u1, v1, n] of sides) {
    const [ax, az] = W(u0, v0), [bx, bz] = W(u1, v1);
    // u runs left to right seen from outside: along (nz, -nx)
    const ua = (ax * n[2] - az * n[0]) / 12, ub = (bx * n[2] - bz * n[0]) / 12;
    const va = d.vo + (y0 - d.base) / 12.8, vb = d.vo + (y1 - d.base) / 12.8;
    const P = [[ax, y0, az, ua, va], [bx, y0, bz, ub, va], [bx, y1, bz, ub, vb], [ax, y1, az, ua, vb]];
    // wind to face n
    const ex = bx - ax, ez = bz - az, g = -ez * n[0] * (y1 - y0) + ex * n[2] * (y1 - y0);
    const ord = g >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const k of ord) { const q = P[k]; wa.pos.push(q[0], q[1], q[2]); wa.nor.push(n[0], 0, n[2]); wa.uv.push(q[3], q[4]); wa.col.push(col[0], col[1], col[2]); }
  }
  const T = (u: number, v: number) => { const [x, z] = W(u, v); return [x, y1, z]; };
  face(d.ra, [T(-hu, -hv), T(hu, -hv), T(hu, hv), T(-hu, hv)], [0, 1, 0], cap);
}

function solid(d: RoofCtx, cx: number, cz: number, ang: number, hu: number, hv: number, h: number, name: string) {
  d.world.add(new Oriented(cx, cz, ang, d.top, -hu, hu, -hv, hv, () => h, name));
}

/** a random free spot on the roof for something of radius r, or null */
function spot(d: RoofCtx, r: number, taken: number[], tries = 14): [number, number] | null {
  const o = d.o!;
  const co = Math.cos(o.ang), si = Math.sin(o.ang);
  for (let t = 0; t < tries; t++) {
    const u = (d.rnd() * 2 - 1) * Math.max(0, o.hl - r - 1), v = (d.rnd() * 2 - 1) * Math.max(0, o.hw - r - 1);
    const x = o.cx + u * co - v * si, z = o.cz + u * si + v * co;
    let ok = pointInRing(x, z, d.b.outer);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) ok = ok && pointInRing(x + dx * (r + 0.6), z + dz * (r + 0.6), d.b.outer);
    for (let k = 0; ok && k < taken.length; k += 3) if (Math.hypot(taken[k] - x, taken[k + 1] - z) < taken[k + 2] + r + 0.5) ok = false;
    if (ok) { taken.push(x, z, r); return [x, z]; }
  }
  return null;
}

// ---- the pieces ----------------------------------------------------------------------------

function stairBox(d: RoofCtx, taken: number[]) {
  const p = spot(d, 1.8, taken); if (!p) return;
  const ang = d.o!.ang, h = 2.6;
  obox(d.ra, p[0], p[1], ang, 1.3, 1.0, d.top, d.top + h, mul(d.wall, 0.92));
  // the door
  const co = Math.cos(ang), si = Math.sin(ang), fx = p[0] + co * 1.31, fz = p[1] + si * 1.31;
  face(d.ra, [[fx - si * 0.45, d.top, fz + co * 0.45], [fx + si * 0.45, d.top, fz - co * 0.45], [fx + si * 0.45, d.top + 2, fz - co * 0.45], [fx - si * 0.45, d.top + 2, fz + co * 0.45]], [co, 0, si], DARK);
  solid(d, p[0], p[1], ang, 1.3, 1.0, h, 'stair box');
}

function acUnits(d: RoofCtx, taken: number[], n: number) {
  for (let i = 0; i < n; i++) {
    const p = spot(d, 0.8, taken, 6); if (!p) return;
    const ang = d.o!.ang + (d.rnd() < 0.5 ? 0 : Math.PI / 2);
    obox(d.ra, p[0], p[1], ang, 0.55, 0.4, d.top, d.top + 0.9, GREY);
  }
}

function vents(d: RoofCtx, taken: number[], n: number) {
  for (let i = 0; i < n; i++) {
    const p = spot(d, 0.5, taken, 5); if (!p) return;
    const h = 0.8 + d.rnd() * 0.8;
    shaft(d.ra, p[0], p[1], 0.3, 0.3, d.top, d.top + h, 5, GREY, false);
    shaft(d.ra, p[0], p[1], 0.45, 0, d.top + h, d.top + h + 0.35, 5, mul(GREY, 0.9), false);
  }
}

/** rows of tilted panels facing the sun (south in the north, north in the south) */
function solar(d: RoofCtx, taken: number[], rows: number) {
  const p = spot(d, 3.2, taken); if (!p) return;
  const south = d.region === 'oceania' || d.region === 'latam' || d.region === 'africa' ? -1 : 1;
  const ang = d.o!.ang, co = Math.cos(ang), si = Math.sin(ang);
  // tilt toward whichever of the box axes points nearer the sun
  const tz = Math.abs(si) > Math.abs(co) ? [-si, co] : [co, si];
  const facing = Math.sign(tz[1]) === south ? tz : [-tz[0], -tz[1]];
  const ax = [facing[1], -facing[0]];
  for (let r = 0; r < rows; r++) {
    const off = (r - (rows - 1) / 2) * 1.7, cx = p[0] + facing[0] * off, cz = p[1] + facing[1] * off;
    const L = 2.6, D = 0.55;
    const lo = d.top + 0.25, hi = d.top + 0.85;
    const P = (s: number, t: number, y: number) => [cx + ax[0] * s * L + facing[0] * t * D, y, cz + ax[1] * s * L + facing[1] * t * D];
    const n = [facing[0] * 0.5, 1, facing[1] * 0.5];
    face(d.ra, [P(-1, 1, lo), P(1, 1, lo), P(1, -1, hi), P(-1, -1, hi)], n, GLASSY);
    face(d.ra, [P(-1, -1, d.top), P(1, -1, d.top), P(1, -1, hi), P(-1, -1, hi)], [-facing[0], 0, -facing[1]], GREY);
  }
}

/** the Mediterranean rooftop: a solar water heater (panel and a white drum) */
function heaters(d: RoofCtx, taken: number[], n: number) {
  for (let i = 0; i < n; i++) {
    const p = spot(d, 1.3, taken, 6); if (!p) return;
    const ang = d.o!.ang, co = Math.cos(ang), si = Math.sin(ang);
    const P = (u: number, v: number, y: number) => [p[0] + u * co - v * si, y, p[1] + u * si + v * co];
    face(d.ra, [P(-1, 0.9, d.top + 0.2), P(1, 0.9, d.top + 0.2), P(1, -0.4, d.top + 1.2), P(-1, -0.4, d.top + 1.2)], [-si * 0.5, 1, co * 0.5], GLASSY);
    obox(d.ra, p[0] - si * -0.8, p[1] + co * -0.8, ang, 1.0, 0.35, d.top + 1.0, d.top + 1.6, [0.96, 0.96, 0.98]);
  }
}

/** black plastic or steel water tanks, the hot-climate rooftop */
function tanks(d: RoofCtx, taken: number[], n: number) {
  const c: V = d.rnd() < 0.6 ? [0.22, 0.22, 0.28] : d.rnd() < 0.5 ? [0.3, 0.55, 0.85] : [0.82, 0.84, 0.88];
  for (let i = 0; i < n; i++) {
    const p = spot(d, 0.9, taken, 6); if (!p) return;
    shaft(d.ra, p[0], p[1], 0.75, 0.75, d.top, d.top + 1.4, 6, c, false);
    shaft(d.ra, p[0], p[1], 0.75, 0.2, d.top + 1.4, d.top + 1.65, 6, mul(c, 1.1));
  }
}

/** the New York water tank: a wooden barrel on a steel frame, a conical hat */
function waterTower(d: RoofCtx, taken: number[]) {
  const r = 1.6 + d.rnd() * 0.6;
  const p = spot(d, r + 0.3, taken); if (!p) return;
  const legs = 2.4, h = 3.2, y0 = d.top + legs;
  // the legs: a flat steel post at each corner, turned to face out
  for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const x = p[0] + a * r * 0.6, z = p[1] + b * r * 0.6, s = Math.SQRT1_2 * 0.12;
    face(d.ra, [[x - b * s, d.top, z + a * s], [x + b * s, d.top, z - a * s], [x + b * s, y0, z - a * s], [x - b * s, y0, z + a * s]], [a, 0, b], DARK);
  }
  shaft(d.ra, p[0], p[1], r, r * 0.94, y0, y0 + h, 8, WOOD, false);
  shaft(d.ra, p[0], p[1], r + 0.03, r + 0.03, y0 + 1.2, y0 + 1.3, 8, DARK, false);
  shaft(d.ra, p[0], p[1], r * 1.04, 0.12, y0 + h, y0 + h + r * 0.7, 8, mul(WOOD, 0.8), false);
  d.world.add(new Oriented(p[0], p[1], 0, d.top, -r * 0.7, r * 0.7, -r * 0.7, r * 0.7, () => legs + h, 'water tank'));
}

/** planters and little trees: a roof garden */
function garden(d: RoofCtx, taken: number[]) {
  const o = d.o!;
  for (let i = 0; i < 3; i++) {
    const p = spot(d, 1.4, taken, 5); if (!p) return;
    obox(d.ra, p[0], p[1], o.ang, 1.4, 0.7, d.top, d.top + 0.6, [0.72, 0.62, 0.52]);
    face(d.ra, [[p[0] - 1.3, d.top + 0.62, p[1] - 0.6], [p[0] + 1.3, d.top + 0.62, p[1] - 0.6], [p[0] + 1.3, d.top + 0.62, p[1] + 0.6], [p[0] - 1.3, d.top + 0.62, p[1] + 0.6]], [0, 1, 0], LEAF);
    if (d.rnd() < 0.6) {
      shaft(d.ra, p[0], p[1], 0.8, 0, d.top + 0.9, d.top + 3.1, 5, mul(LEAF, 0.85), false);
    }
    d.world.add(new Oriented(p[0], p[1], o.ang, d.top, -1.4, 1.4, -0.7, 0.7, () => 0.6, 'planter'));
  }
}

/** a cornice: a projecting band round the top of the wall */
function cornice(d: RoofCtx, depth: number, h: number) {
  const ring = d.b.outer, n = ring.length / 2;
  if (n > 28) return;
  const c = mul(d.wall, 1.02).map((x) => Math.min(1, x)) as V;
  for (let e = 0; e < n; e++) {
    const f = (e + 1) % n, ax = ring[e * 2], az = ring[e * 2 + 1], bx = ring[f * 2], bz = ring[f * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 2) continue;
    const dx = (bx - ax) / len, dz = (bz - az) / len;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    const out = pointInRing(mx - dz * 0.05, mz + dx * 0.05, ring) ? -1 : 1;
    const nx = -dz * out, nz = dx * out;
    // a cove: a slope out from the wall to the lip (seen from the street, shadowed), and its top
    const ex = dx * depth * 0.5, ez = dz * depth * 0.5;
    const A = [ax - ex + nx * depth, az - ez + nz * depth], Bp = [bx + ex + nx * depth, bz + ez + nz * depth];
    const y0 = d.top - h, y1 = d.top + 0.24;
    face(d.ra, [[ax, y0, az], [bx, y0, bz], [Bp[0], y1 - 0.12, Bp[1]], [A[0], y1 - 0.12, A[1]]], [nx * h, -depth, nz * h], mul(c, 0.82));
    face(d.ra, [[ax, y1, az], [bx, y1, bz], [Bp[0], y1, Bp[1]], [A[0], y1, A[1]]], [0, 1, 0], c);
    face(d.ra, [[A[0], y1 - 0.12, A[1]], [Bp[0], y1 - 0.12, Bp[1]], [Bp[0], y1, Bp[1]], [A[0], y1, A[1]]], [nx, 0, nz], c);
  }
}

/** setback tiers, each narrower, in the building's own facade */
function tiers(d: RoofCtx, n: number): number {
  const o = d.o!;
  let y = d.top, hl = o.hl, hw = o.hw;
  for (let i = 0; i < n; i++) {
    hl *= 0.72; hw *= 0.72;
    if (hw < 2.5) break;
    const h = Math.max(3.2, Math.round((d.top - d.base) * (0.12 - i * 0.03) / 3.2) * 3.2);
    texBox(d, o.cx, o.cz, o.ang, hl, hw, y, y + h, d.wall, mul(d.wall, 0.9));
    d.world.add(new Oriented(o.cx, o.cz, o.ang, d.top, -hl, hl, -hw, hw, () => y + h - d.top, 'setback'));
    y += h;
  }
  return y;
}

function spire(d: RoofCtx, x: number, z: number, y: number, r: number) {
  const h = clampN((d.top - d.base) * 0.22, 6, 60);
  shaft(d.ra, x, z, r, r * 0.8, y, y + 1.2, 8, GREY);
  shaft(d.ra, x, z, r * 0.8, 0.05, y + 1.2, y + h, 8, [0.9, 0.9, 0.95]);
  return y + h;
}
const clampN = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

function masts(d: RoofCtx, taken: number[], y: number) {
  const k = 1 + Math.floor(d.rnd() * 3);
  let ridge = y;
  for (let i = 0; i < k; i++) {
    const p = spot(d, 0.6, taken, 6); if (!p) break;
    const h = 5 + d.rnd() * 12;
    shaft(d.ra, p[0], p[1], 0.14, 0.08, y, y + h, 4, [0.85, 0.85, 0.9], false);
    for (let j = 1; j < 3; j++) obox(d.ra, p[0], p[1], d.rnd() * 3, 0.6, 0.05, y + (h * j) / 3, y + (h * j) / 3 + 0.08, DARK, false);
    shaft(d.ra, p[0], p[1], 0.16, 0.16, y + h, y + h + 0.3, 4, [1, 0.25, 0.25]);
    ridge = Math.max(ridge, y + h);
  }
  return ridge;
}

/** a crown: open fins standing above the roof edge, both faces drawn */
function crownFins(d: RoofCtx) {
  const o = d.o!;
  const h = clampN((d.top - d.base) * 0.08, 3, 12), co = Math.cos(o.ang), si = Math.sin(o.ang);
  const c: V = mul(d.wall, 0.95);
  for (const [len, half, axisU] of [[o.hl, o.hw, false], [o.hw, o.hl, true]] as [number, number, boolean][]) {
    const k = Math.max(2, Math.round(len / 3.2));
    for (const s of [-1, 1]) for (let i = 0; i <= k; i++) {
      const t = -len + (2 * len * i) / k;
      const [u, v] = axisU ? [s * (half - 0.2), t] : [t, s * (half - 0.2)];
      const x = o.cx + u * co - v * si, z = o.cz + u * si + v * co;
      obox(d.ra, x, z, o.ang + (axisU ? 0 : Math.PI / 2), 0.4, 0.07, d.top, d.top + h * (0.6 + 0.4 * Math.abs(Math.cos((t / len) * 1.57))), c, true);
    }
  }
  return d.top + h;
}

/** a Paris mansard: steep slate slopes with dormers, a flat top; skate it like a pyramid ramp */
function mansard(d: RoofCtx) {
  const o = d.o!;
  const m = Math.min(2.6, o.hw * 0.35, o.hl * 0.35), h = 3.4;
  const co = Math.cos(o.ang), si = Math.sin(o.ang);
  const P = (u: number, v: number, y: number) => [o.cx + u * co - v * si, y, o.cz + u * si + v * co];
  const y0 = d.top + 0.05, y1 = d.top + h;
  const ihl = o.hl - m, ihw = o.hw - m, k = m / h;
  face(d.ra, [P(o.hl, -o.hw, y0), P(o.hl, o.hw, y0), P(ihl, ihw, y1), P(ihl, -ihw, y1)], [co, k, si], SLATE);
  face(d.ra, [P(-o.hl, -o.hw, y0), P(-o.hl, o.hw, y0), P(-ihl, ihw, y1), P(-ihl, -ihw, y1)], [-co, k, -si], SLATE);
  face(d.ra, [P(-o.hl, o.hw, y0), P(o.hl, o.hw, y0), P(ihl, ihw, y1), P(-ihl, ihw, y1)], [-si, k, co], mul(SLATE, 0.9));
  face(d.ra, [P(-o.hl, -o.hw, y0), P(o.hl, -o.hw, y0), P(ihl, -ihw, y1), P(-ihl, -ihw, y1)], [si, k, -co], mul(SLATE, 0.9));
  face(d.ra, [P(-ihl, -ihw, y1), P(ihl, -ihw, y1), P(ihl, ihw, y1), P(-ihl, ihw, y1)], [0, 1, 0], mul(SLATE, 1.1));
  // dormers along the long sides: a little white box with a window and a hood
  const nd = Math.min(5, Math.max(1, Math.floor((o.hl * 2) / 4.2)));
  for (const s of [-1, 1]) for (let i = 0; i < nd; i++) {
    const u = -o.hl + 2.1 + i * ((o.hl * 2 - 4.2) / Math.max(1, nd - 1));
    if (nd === 1 && i === 0 && Math.abs(u) > o.hl) continue;
    const v = s * (o.hw - m * 0.45);
    const [x, , z] = P(u, v, 0);
    obox(d.ra, x, z, o.ang, 0.65, m * 0.4, y0 + 0.3, y0 + 2.1, [0.98, 0.96, 0.92], false);
    const [fx, , fz] = P(u, v + s * (m * 0.4 + 0.01), 0), nn = [-si * s, 0, co * s];
    face(d.ra, [[fx - co * 0.42, y0 + 0.55, fz - si * 0.42], [fx + co * 0.42, y0 + 0.55, fz + si * 0.42], [fx + co * 0.42, y0 + 1.8, fz + si * 0.42], [fx - co * 0.42, y0 + 1.8, fz - si * 0.42]], nn, GLASSY);
    // its hood
    const [hx, , hz] = P(u, v - s * m * 0.4, 0), [fx2, , fz2] = P(u, v + s * (m * 0.4 + 0.15), 0);
    face(d.ra, [[hx - co * 0.75, y0 + 2.1, hz - si * 0.75], [hx + co * 0.75, y0 + 2.1, hz + si * 0.75], [fx2 + co * 0.75, y0 + 2.1, fz2 + si * 0.75], [fx2 - co * 0.75, y0 + 2.1, fz2 - si * 0.75]], [0, 1, 0], mul(SLATE, 0.8));
  }
  // chimney stacks on the break
  for (const s of [-1, 1]) if (d.rnd() < 0.7) { const [x, , z] = P(s * (o.hl - m * 0.5), 0, 0); obox(d.ra, x, z, o.ang, 0.5, 1.4, y0, y1 + 1.2, [0.9, 0.72, 0.6]); }
  d.world.add(new Oriented(o.cx, o.cz, o.ang, d.top, -o.hl, o.hl, -o.hw, o.hw, (u, v) => h * Math.min(1, (o.hl - Math.abs(u)) / m, (o.hw - Math.abs(v)) / m), 'mansard'));
  return y1;
}

/** a sawtooth factory roof: north-light glazing in each vertical face, every tooth a ramp */
function sawtooth(d: RoofCtx) {
  const o = d.o!;
  const w = clampN(o.hl / Math.max(1, Math.round(o.hl / 3.5)), 3, 6), h = clampN(w * 0.45, 1.4, 2.6);
  const co = Math.cos(o.ang), si = Math.sin(o.ang);
  const P = (u: number, v: number, y: number) => [o.cx + u * co - v * si, y, o.cz + u * si + v * co];
  const n = Math.round((o.hl * 2) / w), y0 = d.top + 0.05;
  const roofC: V = [0.82, 0.82, 0.86];
  for (let i = 0; i < n; i++) {
    const u0 = -o.hl + i * w, u1 = u0 + w;
    face(d.ra, [P(u0, -o.hw, y0), P(u0, o.hw, y0), P(u1, o.hw, y0 + h), P(u1, -o.hw, y0 + h)], [-co * h, w, -si * h], mul(roofC, i % 2 ? 0.96 : 1));
    face(d.ra, [P(u1, -o.hw, y0), P(u1, o.hw, y0), P(u1, o.hw, y0 + h), P(u1, -o.hw, y0 + h)], [co, 0, si], GLASSY);
    for (const s of [-1, 1]) face(d.ra, [P(u0, s * o.hw, y0), P(u1, s * o.hw, y0), P(u1, s * o.hw, y0 + h)], [-si * s, 0, co * s], mul(d.wall, 0.9));
  }
  d.world.add(new Oriented(o.cx, o.cz, o.ang, d.top, -o.hl, -o.hl + n * w, -o.hw, o.hw, (u) => { const t = (u + o.hl) / w; return h * (t - Math.floor(t)) + 0.05; }, 'sawtooth'));
  return y0 + h;
}

// ---- choosing ------------------------------------------------------------------------------

export function rooftop(d: RoofCtx): RoofResult {
  const res: RoofResult = { kind: 'plain', ridge: d.top, big: false, items: [] };
  const o = d.o, b = d.b, r = d.rnd;
  if (!o || b.area < 60) return res;
  const fill = b.area / (o.hl * o.hw * 4), rect = fill > 0.82 && b.outer.length / 2 <= 8;
  const height = d.top - d.base, taken = res.items;
  const hot = /^(med|mena|south_asia|africa|latam|se_asia)$/.test(d.region);
  const x = r();
  const pick = (k: string, big = false) => { res.kind = k; res.big = big; };
  if (d.facade === 'shed') {
    if (rect && o.hl > 6 && o.hw > 4 && height < 20 && x < 0.4) { pick('sawtooth', true); res.ridge = sawtooth(d); }
    else if (x < 0.7) { pick('vents'); vents(d, taken, 2 + Math.floor(r() * 4)); acUnits(d, taken, 1 + Math.floor(r() * 3)); }
    else if (x < 0.88) { pick('solar'); solar(d, taken, 2 + Math.floor(r() * 3)); vents(d, taken, 2); }
    return res;
  }
  if (d.facade === 'glass') {
    if (rect && o.hw > 7 && x < 0.32) { pick('tiers', true); const y = tiers(d, 1 + Math.floor(r() * 2)); res.ridge = r() < 0.5 ? spire(d, o.cx, o.cz, y, Math.min(2, o.hw * 0.15)) : y; }
    else if (rect && x < 0.52) { pick('crown', true); res.ridge = crownFins(d); }
    else if (x < 0.78) { pick('masts'); stairBox(d, taken); acUnits(d, taken, 3); res.ridge = masts(d, taken, d.top); }
    else { pick('plant'); stairBox(d, taken); acUnits(d, taken, 2 + Math.floor(r() * 3)); vents(d, taken, 1); }
    return res;
  }
  if (d.facade === 'flats') {
    const ds = d.design;
    if (ds === 'haussmann' || (ds === '' && d.region === 'eu' && x < 0.2)) {
      cornice(d, 0.45, 0.5);
      if (rect && o.hw > 4 && o.hl > 5) { pick('mansard', true); res.ridge = mansard(d); }
      else { pick('cornice'); stairBox(d, taken); }
      return res;
    }
    if (ds === 'walkup') {
      cornice(d, 0.55, 0.7);
      pick('walkup'); if (r() < (d.region === 'na' ? 0.6 : 0.25)) waterTower(d, taken); stairBox(d, taken); vents(d, taken, 1);
      return res;
    }
    if (ds === 'deco') {
      if (rect && o.hw > 6 && height > 24 && x < 0.6) { pick('deco-tiers', true); const y = tiers(d, 2); res.ridge = x < 0.3 ? spire(d, o.cx, o.cz, y, Math.min(1.6, o.hw * 0.12)) : y; }
      else { pick('deco-cornice'); cornice(d, 0.35, 0.9); stairBox(d, taken); }
      return res;
    }
    if (ds === 'stucco') {
      pick(hot ? 'heaters' : 'stucco'); if (r() < 0.5) cornice(d, 0.25, 0.3);
      stairBox(d, taken); if (hot) heaters(d, taken, 1 + Math.floor(r() * 4)); else garden(d, taken);
      return res;
    }
    if (ds === 'block') {
      pick('tanks'); stairBox(d, taken); tanks(d, taken, 2 + Math.floor(r() * 3)); acUnits(d, taken, 1 + Math.floor(r() * 3));
      if (r() < 0.3) res.ridge = masts(d, taken, d.top);
      return res;
    }
    // modern
    if (x < 0.25) { pick('garden'); garden(d, taken); stairBox(d, taken); }
    else if (x < 0.5) { pick('solar'); solar(d, taken, 3); stairBox(d, taken); }
    else if (x < 0.75 && rect && o.hw > 5 && height > 15) { pick('penthouse', true); res.ridge = tiers(d, 1); }
    else if (x < 0.9) { pick('ac'); stairBox(d, taken); acUnits(d, taken, 2 + Math.floor(r() * 3)); }
    return res;
  }
  if (d.facade === 'house') {
    if (hot && x < 0.6) { pick('tanks'); tanks(d, taken, 1 + Math.floor(r() * 2)); if (r() < 0.5) stairBox(d, taken); }
    else if (x < 0.3) { pick('solar'); solar(d, taken, 2); }
  }
  return res;
}

/** a shikhara standing on a temple's roof (when its outline is too big or odd to become one):
 * a curved tower of carved courses over the sanctum, ribbed, with the amalaka and a golden pot */
export function shikhara(d: RoofCtx): number {
  const o = d.o;
  if (!o) return d.top;
  const R = clampN(Math.min(o.hw, o.hl) * 0.45, 2, 9), H = R * 3.2;
  const x = o.cx, z = o.cz, c = d.wall;
  const prof: [number, number][] = [[1, 0], [0.97, 0.2], [0.9, 0.4], [0.78, 0.6], [0.6, 0.78], [0.4, 0.9], [0.22, 0.97]];
  for (let j = 0; j < prof.length - 1; j++) {
    const [r0, h0] = prof[j], [r1, h1] = prof[j + 1];
    shaft(d.ra, x, z, R * r0, R * r1, d.top + H * h0, d.top + H * h1, 8, j % 2 ? mul(c, 0.84) : c, false);
  }
  const yt = d.top + H * 0.97;
  shaft(d.ra, x, z, R * 0.34, R * 0.34, yt, yt + R * 0.18, 10, mul(c, 0.9));
  shaft(d.ra, x, z, R * 0.12, 0, yt + R * 0.18, yt + R * 0.6, 6, [1, 0.82, 0.3]);
  d.world.add(new Oriented(x, z, o.ang, d.top, -R * 0.7, R * 0.7, -R * 0.7, R * 0.7, (u, v) => H * Math.max(0, 1 - Math.hypot(u, v) / (R * 0.7)) * 0.9, 'shikhara'));
  return yt + R * 0.6;
}
