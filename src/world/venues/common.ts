import * as THREE from 'three';
import type { Pts } from '../../geo/geom';
import type { Feat, FeatKind } from '../../geo/features';
import { Rail, WallSeg, type Surface } from '../collision';
import type { Paint } from '../paint';
import { clamp } from '../../core/math';
import { GRAV, TAU, type Ctx } from './kit';

// Bits that several kinds of place are made of: lines walked at a steady step, cables that hang,
// lattice masts, round tanks, pads that throw you up onto things.

export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** dice that belong to a spot */
export const at01 = (x: number, z: number, k = 0) => { const s = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453; return s - Math.floor(s); };
export const feats = (c: Ctx, kind: FeatKind, sub?: RegExp) => c.md.feats.filter((f) => f.kind === kind && (!sub || sub.test(f.sub)));
export const inside = (c: Ctx, x: number, z: number, m = 4) => Math.abs(x) < c.md.half - m && Math.abs(z) < c.md.half - m;
/** nothing on it, dry, off the roads */
export const clear = (c: Ctx, x: number, z: number, road = 0.6, m = 4) => inside(c, x, z, m) && c.world.groundAt(x, z) - c.world.terrainAt(x, z) < 0.05 && isNaN(c.world.waterAt(x, z)) && c.roads.clearance(x, z) > road;

/** a line as points `step` apart, corners cut `ease` times */
export function along(pts: Pts, step: number, ease = 0, closed = false): { x: number; z: number; s: number; a: number }[] {
  let p = pts;
  for (let k = 0; k < ease; k++) {
    const o: Pts = closed ? [] : [p[0], p[1]], n = p.length;
    for (let i = 0; i < n - (closed ? 0 : 2); i += 2) { const j = (i + 2) % n; o.push(p[i] * 0.75 + p[j] * 0.25, p[i + 1] * 0.75 + p[j + 1] * 0.25, p[i] * 0.25 + p[j] * 0.75, p[i + 1] * 0.25 + p[j + 1] * 0.75); }
    if (!closed) o.push(p[n - 2], p[n - 1]);
    p = o;
  }
  const q = closed ? [...p, p[0], p[1]] : p; let L = 0; for (let i = 2; i < q.length; i += 2) L += Math.hypot(q[i] - q[i - 2], q[i + 1] - q[i - 1]);
  const n = Math.max(1, Math.round(L / step)), out: { x: number; z: number; s: number; a: number }[] = []; let i = 0, s0 = 0;
  for (let k = 0; k <= n - (closed ? 1 : 0); k++) {
    const s = (k / n) * L; let l = Math.hypot(q[i + 2] - q[i], q[i + 3] - q[i + 1]);
    while (s > s0 + l + 1e-6 && i + 4 < q.length) { s0 += l; i += 2; l = Math.hypot(q[i + 2] - q[i], q[i + 3] - q[i + 1]); }
    const t = l ? clamp((s - s0) / l, 0, 1) : 0; out.push({ x: q[i] + (q[i + 2] - q[i]) * t, z: q[i + 1] + (q[i + 3] - q[i + 1]) * t, s, a: Math.atan2(q[i + 3] - q[i + 1], q[i + 2] - q[i]) });
  }
  return out;
}
export const lengthOf = (p: Pts) => { let L = 0; for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return L; };

/** a cable from a to b hanging `sag` in the middle; with a name, it can be ground (`lift`: uphill too) */
export function cable(c: Ctx, a: THREE.Vector3, b: THREE.Vector3, sag: number, r: number, hex: number, name = '', lift = 0, n = Math.max(1, Math.min(7, Math.round(a.distanceTo(b) / 14)))) {
  let was = a;
  for (let i = 1; i <= n; i++) {
    const t = i / n, p = a.clone().lerp(b, t); p.y -= sag * 4 * t * (1 - t);
    c.P.bar(was, p, r, hex, 3);
    if (name && inside(c, was.x, was.z, 8) && inside(c, p.x, p.z, 8)) { const l = new Rail(was.clone(), p.clone(), name, 'wire'); if (lift) l.lift = lift; c.world.addClearRail(l); }
    was = p;
  }
}
/** four legs and the bracing between them, `w0` wide at the foot and `w1` at the top */
export function lattice(q: Paint, x: number, z: number, y0: number, y1: number, w0: number, w1: number, yaw: number, hex: number, r = 0.09, step = 5) {
  const co = Math.cos(yaw), si = Math.sin(yaw), n = Math.max(2, Math.round((y1 - y0) / step)), P = (k: number, i: number) => { const t = i / n, w = (w0 + (w1 - w0) * t) / 2, u = k === 0 || k === 3 ? -w : w, v = k < 2 ? -w : w; return V(x + u * co - v * si, y0 + (y1 - y0) * t, z + u * si + v * co); };
  for (let k = 0; k < 4; k++) q.bar(P(k, 0), P(k, n), r, hex, 4);
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const j = (k + 1) % 4; q.bar(P((i + k) % 2 ? k : j, i), P((i + k) % 2 ? j : k, i + 1), r * 0.55, hex, 3); if (i) q.bar(P(k, i), P(j, i), r * 0.5, hex, 3); }
}
/** somewhere round (x, z) for a pad that throws you up to `top`, over anything on the way */
export function spring(c: Ctx, x: number, z: number, d: number, top: number, into: number, a0 = 0): boolean {
  for (let i = 0; i < 12; i++) {
    const a = a0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (TAU / 12), px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, y = c.world.terrainAt(px, pz);
    if (![[0, 0], [1.1, 0], [-1.1, 0], [0, 1.1], [0, -1.1]].every(([u, v]) => inside(c, px + u, pz + v, 6) && c.world.groundAt(px + u, pz + v, y + 0.5) - c.world.terrainAt(px + u, pz + v) < 0.06 && isNaN(c.world.waterAt(px + u, pz + v))) || c.roads.clearance(px, pz) < 0.5) continue;
    const vy = Math.sqrt(2 * GRAV * (top - y + 2.6));
    c.springs.push({ x: px, z: pz, y: y + 0.22, yaw: Math.atan2(x - px, z - pz), vy, r: 1.25, base: y, cd: 0, h: Math.max(0, d - into) / ((vy / GRAV) * 1.25) });
    return true;
  }
  return false;
}
/** a round thing standing on the ground: solid, its top to skate, its side to wallride */
export function drum(c: Ctx, x: number, z: number, base: number, r: number, h: number, name: string, ride = true) {
  const s: Surface = { minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r, name, height: (px, pz) => ((px - x) ** 2 + (pz - z) ** 2 < r * r ? base + h : -Infinity) };
  c.world.add(s);
  if (!ride || h < 2 || r < 3) return;
  const n = clamp(Math.round(r * 1.6), 10, 28);
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU, b = ((i + 1) / n) * TAU, ax = x + Math.cos(a) * r, az = z + Math.sin(a) * r, bx = x + Math.cos(b) * r, bz = z + Math.sin(b) * r, ox = Math.cos((a + b) / 2), oz = Math.sin((a + b) / 2); c.world.addWall(new WallSeg(ax, az, bx, bz, base, base + h, -(bz - az) * ox + (bx - ax) * oz > 0 ? 1 : -1, name)); }
}
/** rails round a circle, on posts if asked */
export function hoop(c: Ctx, x: number, y: number, z: number, r: number, name: string, hex: number, posts = 0, kind: Rail['kind'] = 'rail', gap?: [number, number]) {
  const n = clamp(Math.round(r * 2.2), 10, 36);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, b = ((i + 1) / n) * TAU; if (gap && a >= gap[0] && a < gap[1]) continue;
    const p = V(x + Math.cos(a) * r, y, z + Math.sin(a) * r), q = V(x + Math.cos(b) * r, y, z + Math.sin(b) * r);
    c.world.addRail(new Rail(p, q, name, kind)); if (posts) { c.P.bar(p, q, 0.045, hex, 4); c.D.bar(p.clone().setY(y - posts), p, 0.03, hex, 3); }
  }
}
