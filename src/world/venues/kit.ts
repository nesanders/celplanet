import * as THREE from 'three';
import type { MapData } from '../../geo/mapdata';
import type { Venue } from '../../geo/venues';
import { minRect, pointInRing, ringArea, type Pts } from '../../geo/geom';
import { World, Oriented, Rail, type Surface } from '../collision';
import type { RegionId } from '../../geo/region';
import type { RoadIndex } from '../props';
import type { SpringPad } from '../skatekit';
import { Paint } from '../paint';
import { Pit } from '../pits';
import { Crew } from './crew';
import type { Fleet } from './fleet';

// What every kind of place is built with: a frame to work in (u along, v across, h up from the
// ground), painted shapes, solid surfaces and rails, wire mesh, and marks for the ground's painter.

export const TAU = Math.PI * 2, GRAV = 18;
export const PAL = [0xff4f6a, 0x2fb4ee, 0xffc628, 0x8a5ae8, 0x3ac87a, 0xff8a34, 0xff7ac0, 0x24c8bc];
export const CREAM = 0xfff6e0, INKY = 0x4a3a78, WOOD = 0xe0a868, STEEL = 0xe8e4f4, CONC = 0xd8d2e0, CONC2 = 0xc2bace, DIRT = 0xc89868, DARK = 0x3a3058;

/** something to paint on the ground, in order */
export type Ink =
  | { t: 'poly'; outer: Pts; holes?: Pts[]; fill: string; clip?: Pts }
  | { t: 'line'; pts: Pts; w: number; col: string; closed?: boolean; clip?: Pts; dash?: number[]; round?: boolean }
  /** lettering `h` metres tall, the top of it towards `ang` */
  | { t: 'text'; x: number; z: number; ang: number; h: number; str: string; col: string }
  /** stripes along `ang`, `gap` apart, over a turned box */
  | { t: 'rows'; x: number; z: number; ang: number; hu: number; hv: number; gap: number; w: number; col: string; clip: Pts };

/** wire mesh (fences, nets): textured panels, merged per square of ground */
export class Wire {
  private cells = new Map<number, { pos: number[]; nor: number[]; uv: number[] }>();
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, size: number) {
    const k = Math.floor(a.x / 200) * 4096 + Math.floor(a.z / 200);
    let q = this.cells.get(k);
    if (!q) this.cells.set(k, (q = { pos: [], nor: [], uv: [] }));
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a)).normalize(), U = a.distanceTo(b) / size, V = a.distanceTo(d) / size;
    for (const [p, u, v] of [[a, 0, 0], [b, U, 0], [c, U, V], [a, 0, 0], [c, U, V], [d, 0, V]] as const) { q.pos.push(p.x, p.y, p.z); q.nor.push(n.x, n.y, n.z); q.uv.push(u, v); }
  }
  /** triangles lying flat, mapped by where they are on the ground */
  flat(p: THREE.Vector3[], size: number) {
    const k = Math.floor(p[0].x / 200) * 4096 + Math.floor(p[0].z / 200);
    let q = this.cells.get(k);
    if (!q) this.cells.set(k, (q = { pos: [], nor: [], uv: [] }));
    for (const v of p) { q.pos.push(v.x, v.y, v.z); q.nor.push(0, 1, 0); q.uv.push(v.x / size, v.z / size); }
  }
  build(mat: THREE.Material): THREE.Mesh[] {
    return [...this.cells.values()].map((q) => {
      const g = new THREE.BufferGeometry();
      for (const [k, n, v] of [['position', 3, q.pos], ['normal', 3, q.nor], ['uv', 2, q.uv]] as const) g.setAttribute(k, new THREE.Float32BufferAttribute(v, n));
      const m = new THREE.Mesh(g, mat);
      m.userData.detail = true;
      return m;
    });
  }
}

export interface Ctx {
  md: MapData; world: World; roads: RoadIndex;
  /** big shapes seen from afar; small ones worth drawing up close; what lights up at night; mesh and nets */
  P: Paint; D: Paint; G: Paint; /** string and the like: too fine to be inked round */ F?: Paint; W: Wire; /** pool water */ A: Wire;
  region: RegionId;
  ink: Ink[]; pads: SpringPad[]; counts: Record<string, number>; crew: Crew;
  /** what goes round by itself (fleet.ts), and pads up onto things */
  fleet: Fleet; springs: SpringPad[];
  /** footprints already used, so nothing's built on top of anything else */
  used: Spot[];
}
export interface Spot { x: number; z: number; ang: number; hu: number; hv: number }

export const count = (c: Ctx, k: string, n = 1) => { c.counts[k] = (c.counts[k] ?? 0) + n; };

/** two turned boxes at least `gap` apart? */
export function apart(a: Spot, b: Spot, gap: number) {
  if (Math.hypot(a.x - b.x, a.z - b.z) > Math.hypot(a.hu, a.hv) + Math.hypot(b.hu, b.hv) + gap) return true;
  for (const [p, q] of [[a, b], [b, a]]) {
    const c = Math.cos(p.ang), s = Math.sin(p.ang), rx = q.x - p.x, rz = q.z - p.z, k = Math.abs(Math.cos(q.ang - p.ang)), m = Math.abs(Math.sin(q.ang - p.ang));
    if (Math.abs(rx * c + rz * s) > p.hu + q.hu * k + q.hv * m + gap || Math.abs(-rx * s + rz * c) > p.hv + q.hu * m + q.hv * k + gap) return true;
  }
  return false;
}

/** does a mapped wall, fence or hedge run through this box? */
const fences = new WeakMap<MapData, Map<number, number[]>>();
function walled(md: MapData, s: Spot): boolean {
  let g = fences.get(md);
  if (!g) {
    fences.set(md, (g = new Map()));
    for (const b of md.barriers) for (let i = 0; i + 3 < b.pts.length; i += 2) {
      const [ax, az, bx, bz] = b.pts.slice(i, i + 4), x0 = Math.floor(Math.min(ax, bx) / 24), x1 = Math.floor(Math.max(ax, bx) / 24), z0 = Math.floor(Math.min(az, bz) / 24), z1 = Math.floor(Math.max(az, bz) / 24);
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { const k = x * 4096 + z; let l = g.get(k); if (!l) g.set(k, (l = [])); l.push(ax, az, bx, bz); }
    }
  }
  if (!g.size) return false;
  const r = Math.hypot(s.hu, s.hv), co = Math.cos(s.ang), si = Math.sin(s.ang), H = [s.hu + 0.3, s.hv + 0.3];
  for (let x = Math.floor((s.x - r) / 24); x <= Math.floor((s.x + r) / 24); x++) for (let z = Math.floor((s.z - r) / 24); z <= Math.floor((s.z + r) / 24); z++) {
    const l = g.get(x * 4096 + z); if (!l) continue;
    for (let i = 0; i < l.length; i += 4) {
      const ax = l[i] - s.x, az = l[i + 1] - s.z, bx = l[i + 2] - s.x, bz = l[i + 3] - s.z, a = [ax * co + az * si, -ax * si + az * co], b = [bx * co + bz * si, -bx * si + bz * co];
      let t0 = 0, t1 = 1;
      for (let k = 0; k < 2 && t0 <= t1; k++) { const d = b[k] - a[k]; if (Math.abs(d) < 1e-9) { if (Math.abs(a[k]) > H[k]) t0 = 2; continue; } const p = (-H[k] - a[k]) / d, q = (H[k] - a[k]) / d; t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q)); }
      if (t0 <= t1) return true;
    }
  }
  return false;
}

/** the ground under a box: level enough, open, dry, clear of walks and (unless `out`) inside the outline; its height, or null */
export function stands(c: Ctx, v: Pick<Venue, 'outer' | 'holes'> | null, s: Spot, o: { slope?: number; road?: number; gap?: number; own?: Spot[] } = {}): number | null {
  const co = Math.cos(s.ang), si = Math.sin(s.ang), nu = Math.max(2, Math.ceil((s.hu * 2) / 2.5)), nv = Math.max(2, Math.ceil((s.hv * 2) / 2.5)), H = c.md.half - 7;
  for (const q of o.own ?? c.used) if (!apart(s, q, o.gap ?? 1)) return null;
  if (walled(c.md, s)) return null;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const u = (i / nu - 0.5) * 2 * s.hu, w = (j / nv - 0.5) * 2 * s.hv, x = s.x + u * co - w * si, z = s.z + u * si + w * co;
    if (Math.abs(x) > H || Math.abs(z) > H || (v && (!pointInRing(x, z, v.outer) || v.holes.some((h) => pointInRing(x, z, h))))) return null;
    if (!isNaN(c.world.waterAt(x, z)) || c.roads.clearance(x, z) < (o.road ?? 0.4)) return null;
    const t = c.world.terrainAt(x, z);
    if (c.world.groundAt(x, z) - t > 0.05 || c.world.pitAt(x, z, 0.4)) return null;
    lo = Math.min(lo, t); hi = Math.max(hi, t);
  }
  return hi - lo > (o.slope ?? 0.9) ? null : hi - (hi - lo) * 0.3;
}

/** where to put something: the best of `tries` places by `score` (lowest wins), on ground that takes it */
export function find(c: Ctx, v: Venue, hu: number, hv: number, rnd: () => number, o: { tries?: number; score?: (x: number, z: number) => number; angs?: number[]; gap?: number; slope?: number; road?: number; own?: Spot[] } = {}): (Spot & { base: number }) | null {
  const r = minRect(v.outer), co = Math.cos(r.ang), si = Math.sin(r.ang);
  let best = Infinity, at: (Spot & { base: number }) | null = null;
  for (let k = 0; k < (o.tries ?? 60); k++) {
    const a = (rnd() * 2 - 1) * r.hl, b = (rnd() * 2 - 1) * r.hw, x = r.cx + a * co - b * si, z = r.cz + a * si + b * co;
    const ang = r.ang + (o.angs ? o.angs[Math.floor(rnd() * o.angs.length)] : Math.floor(rnd() * 4) * (Math.PI / 2)), sc = o.score ? o.score(x, z) : k;
    if (sc >= best) continue;
    const base = stands(c, v, { x, z, ang, hu, hv }, o);
    if (base === null) continue;
    best = sc; at = { x, z, ang, hu, hv, base };
    if (!o.score) break;
  }
  return at;
}

/** a place to build in: u along `ang`, v across, h up from `base` */
export class Frame {
  readonly c: number; readonly s: number;
  constructor(readonly k: Ctx, readonly x: number, readonly z: number, readonly ang: number, readonly base: number) { this.c = Math.cos(ang); this.s = Math.sin(ang); }
  static at(k: Ctx, q: Spot & { base: number }) { k.used.push({ x: q.x, z: q.z, ang: q.ang, hu: q.hu, hv: q.hv }); return new Frame(k, q.x, q.z, q.ang, q.base); }
  /** the same place turned and moved */
  sub(u: number, v: number, turn = 0, h = 0) { const p = this.p(u, h, v); return new Frame(this.k, p.x, p.z, this.ang + turn, p.y); }
  p(u: number, h: number, v: number) { return new THREE.Vector3(this.x + u * this.c - v * this.s, this.base + h, this.z + u * this.s + v * this.c); }
  box(q: Paint, u: number, h: number, v: number, w: number, t: number, d: number, hex: number, turn = 0) { const o = this.p(u, h, v); q.box(w, t, d, o.x, o.y, o.z, hex, -this.ang - turn); }
  geo(q: Paint, f: THREE.BufferGeometry, hex: number, u: number, h: number, v: number, turn = 0) { q.geo(f, hex, new THREE.Matrix4().makeRotationY(-this.ang - turn).setPosition(this.p(u, h, v))); }
  bar(q: Paint, a: [number, number, number], b: [number, number, number], r: number, hex: number, sides = 5) { q.bar(this.p(...a), this.p(...b), r, hex, sides); }
  post(u: number, v: number, h: number, r: number, hex: number, q = this.k.P) { q.bar(this.p(u, -0.6, v), this.p(u, h, v), r, hex, 6); }
  /** both faces of a panel */
  sheet(q: Paint, A: THREE.Vector3, B: THREE.Vector3, C: THREE.Vector3, E: THREE.Vector3, hex: number, back = hex) { q.quad(A, B, C, E, hex); q.quad(E, C, B, A, back); }
  surf(u0: number, u1: number, v0: number, v1: number, prof: (u: number, v: number) => number, name: string, o: { deck?: boolean; under?: number; vert?: boolean; turn?: number; soft?: boolean; open?: Surface['open'] } = {}) {
    const q = new Oriented(this.x, this.z, this.ang + (o.turn ?? 0), this.base, u0, u1, v0, v1, prof, name, !!o.vert, !!o.deck);
    if (o.under) q.under = o.under;
    if (o.soft) (q as Surface).soft = true;
    if (o.open) (q as Surface).open = o.open;
    return this.k.world.add(q);
  }
  /** a solid box standing on the ground at (u, v) */
  solid(u: number, v: number, hu: number, hv: number, h: number, name: string) { return this.surf(u - hu, u + hu, v - hv, v + hv, () => h, name); }
  rail(a: [number, number, number], b: [number, number, number], name: string, kind: Rail['kind'] = 'rail') {
    const A = this.p(...a), B = this.p(...b);
    if (!this.k.world.railHitsWall(A, B)) return this.k.world.addRail(new Rail(A, B, name, kind));
    return null;
  }
  /** a painted rail you can grind, on posts */
  bareRail(a: [number, number, number], b: [number, number, number], name: string, hex: number, posts = true, r = 0.05) {
    this.rail([a[0], a[1] + r, a[2]], [b[0], b[1] + r, b[2]], name);
    this.k.P.bar(this.p(...a), this.p(...b), r, hex, 6);
    if (!posts) return;
    const L = Math.hypot(a[0] - b[0], a[2] - b[2]), n = Math.max(1, Math.round(L / 2.6));
    for (let i = 0; i <= n; i++) { const t = 0.04 + (i / n) * 0.92, u = a[0] + (b[0] - a[0]) * t, v = a[2] + (b[2] - a[2]) * t, h = a[1] + (b[1] - a[1]) * t; this.k.P.bar(this.p(u, -0.3, v), this.p(u, h, v), r * 0.8, INKY, 5); }
  }
  /** a fence of wire mesh from a to b, with posts and a rail along the top */
  fence(ua: number, va: number, ub: number, vb: number, H: number, hex: number, solid = true) {
    const { D, P, W } = this.k, L = Math.hypot(ub - ua, vb - va), n = Math.max(1, Math.round(L / 3)), at = (t: number, h: number): [number, number, number] => [ua + (ub - ua) * t, h, va + (vb - va) * t];
    // (each panel starts from the ground under it)
    const g = (t: number) => { const q = this.p(...at(t, 0)); return this.k.world.terrainAt(q.x, q.z) - this.base; };
    for (let i = 0; i <= n; i++) { const t = i / n, h = g(t); (i % n ? D : P).bar(this.p(...at(t, h - 0.3)), this.p(...at(t, h + H)), 0.05, hex, 5); }
    for (let i = 0; i < n; i++) {
      const t = i / n, q = (i + 1) / n, h = g(t), j = g(q);
      W.quad(this.p(...at(t, h)), this.p(...at(q, j)), this.p(...at(q, j + H)), this.p(...at(t, h + H)), 1);
      P.bar(this.p(...at(t, h + H)), this.p(...at(q, j + H)), 0.045, hex, 4);
      this.rail(at(t, h + H + 0.06), at(q, j + H + 0.06), 'fence top');
    }
    if (solid) { const a = this.p(ua, 0, va), b = this.p(ub, 0, vb), m = this.p((ua + ub) / 2, 0, (va + vb) / 2); const o = new Oriented(m.x, m.z, Math.atan2(b.z - a.z, b.x - a.x), Math.max(this.k.world.terrainAt(a.x, a.z), this.k.world.terrainAt(b.x, b.z)), -L / 2, L / 2, -0.07, 0.07, () => H, 'mesh fence'); this.k.world.add(o); }
  }
  /** points in this frame as ground coordinates, for ink */
  ring(pts: number[]): Pts { const o: Pts = []; for (let i = 0; i < pts.length; i += 2) { const q = this.p(pts[i], 0, pts[i + 1]); o.push(q.x, q.z); } return o; }
  rect(u0: number, u1: number, v0: number, v1: number): Pts { return this.ring([u0, v0, u1, v0, u1, v1, u0, v1]); }
  disc(u: number, v: number, r: number, n = 24, a0 = 0, a1 = TAU): Pts { const o: number[] = []; const m = a1 - a0 >= TAU - 1e-6 ? n : n + 1; for (let i = 0; i < m; i++) { const a = a0 + ((a1 - a0) * i) / n; o.push(u + Math.cos(a) * r, v + Math.sin(a) * r); } return this.ring(o); }
  fill(outer: Pts, fill: string, clip?: Pts) { this.k.ink.push({ t: 'poly', outer, fill, clip }); }
  line(pts: Pts, w: number, col: string, closed = false, clip?: Pts) { this.k.ink.push({ t: 'line', pts, w, col, closed, clip }); }
  /** keep lamps, benches, cans and people off (whatever moves passes through) */
  keep(hu: number, hv: number, name: string, open?: Surface['open']) { this.surf(-hu, hu, -hv, hv, () => 1, name, { soft: true, open }); }
}

/** ground as triangles: an outline's surface at height h, facing up */
export function lay(outer: Pts, h: (x: number, z: number) => number, f: (p: THREE.Vector3[]) => void) {
  const v: THREE.Vector2[] = []; for (let i = 0; i < outer.length; i += 2) v.push(new THREE.Vector2(outer[i], outer[i + 1]));
  for (const t of THREE.ShapeUtils.triangulateShape(v, [])) {
    const p = t.map((k) => new THREE.Vector3(v[k].x, h(v[k].x, v[k].y), v[k].y));
    if ((p[1].z - p[0].z) * (p[2].x - p[0].x) - (p[1].x - p[0].x) * (p[2].z - p[0].z) < 0) p.reverse();
    f(p);
  }
}

/** a dug-out: its hole, what's drawn in it, and (for one you ride) the coping round the lip */
export function dig(c: Ctx, pit: Pit, paint: (band: number, i: number, x: number, z: number) => number, size = 0.5, coping: { hex: number; name: string } | null = null) {
  c.world.addPit(pit);
  pit.mesh(size, (p, n, band, i) => {
    const x = (p[0].x + p[1].x + p[2].x) / 3, z = (p[0].z + p[1].z + p[2].z) / 3;
    c.P.smooth(p[0], p[1], p[2], n[0], n[1], n[2], paint(band, i, x, z));
  });
  // (nothing gets put in it)
  const o: Surface = { minX: pit.minX - 1, maxX: pit.maxX + 1, minZ: pit.minZ - 1, maxZ: pit.maxZ + 1, soft: true, name: pit.name, height: (x, z) => (pit.aim(x, z, 0.9) ? c.world.terrainAt(x, z) + 1 : -Infinity) };
  c.world.add(o);
  if (!coping) return;
  const r = pit.outer, m = r.length;
  for (let i = 0; i < m; i += 2) {
    const j = (i + 2) % m, a = new THREE.Vector3(r[i], c.world.terrain.at(r[i], r[i + 1]) + 0.03, r[i + 1]), b = new THREE.Vector3(r[j], c.world.terrain.at(r[j], r[j + 1]) + 0.03, r[j + 1]);
    c.P.bar(a, b, 0.075, coping.hex, 5);
    c.world.addRail(new Rail(a.clone().setY(a.y + 0.05), b.clone().setY(b.y + 0.05), coping.name, 'coping'));
  }
}

/** a lamp on a tall pole, two heads, lit at night */
export function floodlight(f: Frame, u: number, v: number, H: number, toU: number, toV: number) {
  const { P, G } = f.k, l = Math.hypot(toU - u, toV - v) || 1, du = (toU - u) / l, dv = (toV - v) / l, yaw = Math.atan2(dv, du);
  f.post(u, v, H, 0.11, INKY); f.solid(u, v, 0.14, 0.14, H, 'floodlight');
  f.bar(P, [u + dv * 0.9, H, v - du * 0.9], [u - dv * 0.9, H, v + du * 0.9], 0.07, INKY, 5);
  for (const q of [-0.62, 0.62]) {
    const a = u + dv * q, b = v - du * q;
    f.box(P, a, H + 0.22, b, 0.34, 0.5, 0.95, STEEL, yaw);
    f.box(G, a + du * 0.2, H + 0.2, b + dv * 0.2, 0.06, 0.4, 0.82, 0xfff2b8, yaw);
  }
}

/** stepped seats facing +v, `rows` deep, `L` long; every row's edge grinds */
export function bleachers(f: Frame, L: number, rows: number, hex: number) {
  const { P, D } = f.k, D0 = 0.75, H0 = 0.42;
  for (let r = 0; r < rows; r++) {
    const h = (r + 1) * H0, v = -r * D0;
    f.box(P, 0, h - 0.06, v, L, 0.12, 0.5, hex); f.box(P, 0, h - H0 * 0.5 - 0.1, v - 0.3, L, 0.06, 0.4, STEEL);
    f.rail([-L / 2, h + 0.03, v + 0.24], [L / 2, h + 0.03, v + 0.24], 'bleacher', 'coping');
  }
  for (const u of [-L / 2 + 0.2, 0, L / 2 - 0.2]) { f.bar(D, [u, -0.2, 0.2], [u, rows * H0 - 0.1, -(rows - 1) * D0 - 0.2], 0.05, INKY, 4); f.bar(D, [u, -0.2, -(rows - 1) * D0 - 0.2], [u, rows * H0, -(rows - 1) * D0 - 0.2], 0.05, INKY, 4); }
  f.surf(-L / 2, L / 2, -(rows - 1) * D0 - 0.3, 0.26, (_u, v) => Math.min(rows, Math.floor((0.26 - v) / D0) + 1) * H0, 'bleachers');
  f.keep(L / 2 + 0.5, rows * D0 + 0.5, 'bleachers');
}

export const areaOf = (v: Pick<Venue, 'outer'>) => Math.abs(ringArea(v.outer));
