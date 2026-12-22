import * as THREE from 'three';
import type { MapData } from '../geo/mapdata';
import { pointInRing } from '../geo/geom';
import { World, Rail, Oriented } from './collision';
import type { BuildingInfo } from './buildings';
import type { Paint } from './paint';
import { mulberry32 } from '../core/math';

// The high route: chains of tall flat roofs (28 m and up) joined by long wires and skybridges, a
// second city over the street one. The lifts (hoists.ts) and the updrafts (updrafts.ts) are the ways
// up to it. A square without a few tall roofs close together has none.

const MIN = 28, MAX = 170, REACH = 92, GOLD = 0xffc21a, DARK = 0x3a2a6a, DECK = 0xd8cce8;

export interface HighLink { a: THREE.Vector3; b: THREE.Vector3; kind: 'wire' | 'bridge' }
export interface HighRoute {
  /** the joined roofs, a list for each separate chain */
  groups: BuildingInfo[][];
  links: HighLink[];
}

/** the roof's own height is what you'd stand on here (no higher part, tank or tower over it) */
export const roofOpen = (world: World, i: BuildingInfo, x: number, z: number) => pointInRing(x, z, i.b.outer) && Math.abs(world.groundAt(x, z) - i.top) < 0.3;
/** clear of the stair boxes, tanks and planters on it */
export function roofClear(i: BuildingInfo, x: number, z: number, r: number) {
  const it = i.roofItems ?? [];
  for (let k = 0; k < it.length; k += 3) if (Math.hypot(it[k] - x, it[k + 1] - z) < it[k + 2] + r) return false;
  return true;
}

interface Edge { a: number; b: number; pa: THREE.Vector3; pb: THREE.Vector3; gap: number; score: number }

export function buildHighRoute(md: MapData, world: World, infos: BuildingInfo[], P: Paint, lit: Paint, detail: number, seed: number): HighRoute {
  const out: HighRoute = { groups: [], links: [] };
  const rnd = mulberry32(seed ^ 0x4167);
  const ground = (i: BuildingInfo) => world.terrainAt(i.cx, i.cz);
  const roofs = infos.filter((i) => {
    if (i.pitched || i.crowned || i.b.area < 170 || Math.abs(i.cx) > md.half - 25 || Math.abs(i.cz) > md.half - 25) return false;
    const h = i.top - ground(i);
    return h >= MIN && h <= MAX && roofOpen(world, i, i.cx, i.cz);
  });
  if (roofs.length < 3) return out;

  // ---- who could be joined to whom
  const C = 70, grid = new Map<number, number[]>(), key = (x: number, z: number) => Math.floor(x / C) * 100003 + Math.floor(z / C);
  roofs.forEach((i, k) => { const g = key(i.cx, i.cz); let l = grid.get(g); if (!l) grid.set(g, (l = [])); l.push(k); });
  /** the wire or bridge from roof a to roof b: from open roof to open roof, nothing in between */
  const join = (ia: number, ib: number): Edge | null => {
    const a = roofs[ia], b = roofs[ib];
    const dx0 = b.cx - a.cx, dz0 = b.cz - a.cz, L = Math.hypot(dx0, dz0), dx = dx0 / L, dz = dz0 / L;
    let s0 = 0, s1 = L;
    while (s0 < L && roofOpen(world, a, a.cx + dx * (s0 + 1), a.cz + dz * (s0 + 1))) s0 += 1;
    while (s1 > s0 && roofOpen(world, b, a.cx + dx * (s1 - 1), a.cz + dz * (s1 - 1))) s1 -= 1;
    const gap = s1 - s0;
    if (gap < 9 || gap > REACH || Math.abs(a.top - b.top) > gap * 0.28 || s0 < 4 || L - s1 < 4) return null;
    const at = (s: number, y: number) => new THREE.Vector3(a.cx + dx * s, y, a.cz + dz * s), pa = at(s0 - 1.2, a.top), pb = at(s1 + 1.2, b.top);
    for (const s of [1.2, 4]) if (!roofClear(a, a.cx + dx * (s0 - s), a.cz + dz * (s0 - s), 1.6) || !roofClear(b, a.cx + dx * (s1 + s), a.cz + dz * (s1 + s), 1.6)) return null;
    // (room for a skybridge's width and for the sag of a wire)
    for (let s = 1; s < gap; s += 2) for (const v of [-1.8, 1.8]) {
      const y = a.top + ((b.top - a.top) * s) / gap;
      if (world.groundAt(a.cx + dx * (s0 + s) - dz * v, a.cz + dz * (s0 + s) + dx * v) > y - 3.6) return null;
    }
    const h = Math.min(a.top - ground(a), b.top - ground(b));
    return { a: ia, b: ib, pa, pb, gap, score: gap / 45 + Math.abs(a.top - b.top) / 14 - h / 70 + rnd() * 0.5 };
  };
  const tried = new Map<number, Edge[]>();
  const edgesOf = (k: number) => {
    let l = tried.get(k);
    if (l) return l;
    l = [];
    const i = roofs[k], near: [number, number][] = [];
    for (let gx = Math.floor((i.cx - 130) / C); gx <= Math.floor((i.cx + 130) / C); gx++) for (let gz = Math.floor((i.cz - 130) / C); gz <= Math.floor((i.cz + 130) / C); gz++) for (const o of grid.get(gx * 100003 + gz) ?? []) {
      const d = Math.hypot(roofs[o].cx - i.cx, roofs[o].cz - i.cz);
      if (o !== k && d < 130 && Math.abs(roofs[o].top - i.top) < 22) near.push([d, o]);
    }
    near.sort((p, q) => p[0] - q[0]);
    for (const [, o] of near.slice(0, 20)) { const e = join(k, o); if (e) l.push(e); }
    tried.set(k, l);
    return l;
  };

  // ---- grow chains, each from a roof nothing has reached yet
  const order = roofs.map((_, k) => k).sort((p, q) => (roofs[q].top - ground(roofs[q])) - (roofs[p].top - ground(roofs[p])) + (rnd() - 0.5) * 60);
  const used = new Set<number>(), starts: THREE.Vector2[] = [];
  let budget = Math.round(34 * detail), tries = 0;
  for (const s of order) {
    if (budget < 2 || tries > 450) break;
    if (used.has(s) || starts.some((p) => Math.hypot(p.x - roofs[s].cx, p.y - roofs[s].cz) < 170)) continue;
    tries++;
    const group = [s], links: Edge[] = [], ends = new Map<number, THREE.Vector2[]>([[s, []]]);
    while (group.length < 9 && links.length < budget) {
      let best: Edge | null = null, bs = Infinity;
      for (const k of group) {
        const have = ends.get(k)!;
        if (have.length >= 3) continue;
        for (const e of edgesOf(k)) {
          if (group.includes(e.b) || used.has(e.b)) continue;
          const d = new THREE.Vector2(e.pb.x - e.pa.x, e.pb.z - e.pa.z).normalize();
          if (have.some((q) => q.dot(d) > 0.7)) continue;
          // a chain that goes somewhere, rather than a star
          const sc = e.score + have.length * 0.5;
          if (sc < bs) { bs = sc; best = e; }
        }
      }
      if (!best) break;
      const d = new THREE.Vector2(best.pb.x - best.pa.x, best.pb.z - best.pa.z).normalize();
      ends.get(best.a)!.push(d); ends.set(best.b, [d.clone().negate()]);
      group.push(best.b); links.push(best);
    }
    if (group.length < 3) continue;
    for (const k of group) used.add(k);
    starts.push(new THREE.Vector2(roofs[s].cx, roofs[s].cz));
    budget -= links.length;
    out.groups.push(group.map((k) => roofs[k]));
    let bridges = 0;
    for (const e of links) {
      // short level hops get a bridge, about one link in three at most
      if (e.gap <= 34 && Math.abs(e.pa.y - e.pb.y) < 4 && bridges * 2.5 <= links.length) { bridge(e); bridges++; } else wire(e);
    }
  }
  return out;

  function wire(e: Edge) {
    for (const p of [e.pa, e.pb]) world.openEdge(p.x, p.y, p.z, 1.9);
    const a = e.pa.clone(), b = e.pb.clone(); a.y += 0.95; b.y += 0.95;
    const n = Math.max(3, Math.round(e.gap / 14)), sag = Math.min(2.2, e.gap * 0.03);
    let prev = a;
    for (let k = 1; k <= n; k++) {
      const f = k / n, q = new THREE.Vector3().lerpVectors(a, b, f); q.y -= sag * 4 * f * (1 - f);
      // (it keeps you moving uphill too, so a chain can be ridden either way)
      const r = new Rail(prev, q, 'high wire', 'wire'); r.lift = 9;
      world.addRail(r); lit.bar(prev, q, 0.1, GOLD, 4); prev = q;
      // gold lanterns along it, to find it by from the street
      if (k < n) { lit.geo(new THREE.OctahedronGeometry(0.42).scale(1, 1.35, 1), GOLD, new THREE.Matrix4().setPosition(q.x, q.y - 0.75, q.z)); }
    }
    for (const p of [a, b]) {
      P.bar(new THREE.Vector3(p.x, p.y - 0.97, p.z), new THREE.Vector3(p.x, p.y + 0.45, p.z), 0.11, DARK, 5);
      lit.geo(new THREE.OctahedronGeometry(0.42), GOLD, new THREE.Matrix4().setPosition(p.x, p.y + 0.7, p.z));
      world.add(new Oriented(p.x, p.z, 0, p.y - 0.97, -0.13, 0.13, -0.13, 0.13, () => 1.4, 'pole'));
    }
    out.links.push({ a, b, kind: 'wire' });
  }

  function bridge(e: Edge) {
    for (const p of [e.pa, e.pb]) world.openEdge(p.x, p.y, p.z, 2.6);
    const a = e.pa, b = e.pb, L = Math.hypot(b.x - a.x, b.z - a.z), ang = Math.atan2(b.z - a.z, b.x - a.x), dy = b.y - a.y, W = 1.6;
    const c = Math.cos(ang), s = Math.sin(ang), V = (u: number, v: number, y: number) => new THREE.Vector3(a.x + c * u - s * v, a.y + (dy * u) / L + y, a.z + s * u + c * v);
    const d = new Oriented(a.x, a.z, ang, a.y, 0, L, -W, W, (u) => (dy * u) / L + 0.12, 'skybridge', false, true);
    d.under = 0.5; world.add(d);
    const box = (y0: number, y1: number, w: number, hex: number) => {
      const q = (u: number, v: number, y: number) => V(u, v, y);
      const A = q(0, -w, y1), B = q(L, -w, y1), D = q(0, w, y1), E = q(L, w, y1), A0 = q(0, -w, y0), B0 = q(L, -w, y0), D0 = q(0, w, y0), E0 = q(L, w, y0);
      P.quad(A, D, E, B, hex); P.quad(A0, B0, E0, D0, hex); P.quad(A0, A, B, B0, hex); P.quad(D0, E0, E, D, hex); P.quad(A0, D0, D, A, hex); P.quad(B0, B, E, E0, hex);
    };
    box(-0.12, 0.12, W, DECK); box(-0.42, -0.12, W * 0.55, DARK);
    // gold stripes across the ends, so it reads from the roof
    for (const u of [0.35, L - 0.95]) P.quad(V(u, -W, 0.135), V(u, W, 0.135), V(u + 0.6, W, 0.135), V(u + 0.6, -W, 0.135), GOLD);
    for (const v of [-W, W]) {
      const p = V(0.6, v, 1.1), q = V(L - 0.6, v, 1.1);
      const r = new Rail(p, q, 'skybridge rail', 'rail'); r.lift = 9;
      world.addRail(r); lit.bar(p, q, 0.08, GOLD, 5);
      const n = Math.max(2, Math.round(L / 3));
      for (let k = 0; k <= n; k++) { const u = 0.6 + ((L - 1.2) * k) / n; P.bar(V(u, v, 0.1), V(u, v, 1.1), 0.045, DARK, 4); if (k < n) P.bar(V(u, v, 0.15), V(0.6 + ((L - 1.2) * (k + 1)) / n, v, 1.05), 0.03, DARK, 3); }
    }
    out.links.push({ a: a.clone(), b: b.clone(), kind: 'bridge' });
  }
}
