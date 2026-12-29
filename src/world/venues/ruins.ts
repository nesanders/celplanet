import * as THREE from 'three';
import { minRect, pointInRing, ringArea, bounds, type Pts } from '../../geo/geom';
import type { Ruin, Site } from '../../geo/ruins';
import { Oriented, Rail, WallSeg, type Surface } from '../collision';
import { clamp } from '../../core/math';
import { digSite } from './digs';
import { Frame, count, type Ctx } from './kit';

// Old places, as they stand now: broken walls to grind, stumps and rows of columns, temples on their
// steps, theatres and amphitheatres to drop into, arches, tombs, stepped platforms, standing stones
// and burial mounds, each from its own outline on the map (geo/ruins.ts). Tops are level for a
// stretch wherever there's room, so they can be ridden. Nothing here is a wall for painting on.

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** dice that belong to a spot */
const at01 = (x: number, z: number, k = 0) => { const s = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453; return s - Math.floor(s); };

interface Stone { face: number; band: number; top: number; pale: number }
const STONE: Record<Ruin['hand'], Stone[]> = {
  greek: [{ face: 0xf2e6cc, band: 0xe2d2b0, top: 0xfff6e2, pale: 0xfffaec }, { face: 0xe8dabc, band: 0xd6c49e, top: 0xf8ecd2, pale: 0xfff6e2 }],
  roman: [{ face: 0xc8785a, band: 0xe0c08e, top: 0xe8cda0, pale: 0xf4e8d0 }, { face: 0xd8b484, band: 0xc06a4c, top: 0xecd6ac, pale: 0xf6ead2 }, { face: 0xb86a50, band: 0xd8b080, top: 0xe2c496, pale: 0xf0e2c8 }],
  maya: [{ face: 0xdccfb0, band: 0xc4b48e, top: 0xeee4c8, pale: 0xf4ecd6 }], old: [{ face: 0xb8b0a8, band: 0xa49a94, top: 0xccc6bc, pale: 0xd8d2c8 }],
};
/** the plaster that's left on the foot of a Roman house's wall */
const PLASTER = [0xb8402f, 0xc24a34, 0xe0a83e, 0xf0e2c4, 0xe6cfa0, 0xa8543e];
const stone = (r: { x: number; z: number; hand: Ruin['hand'] }) => { const l = STONE[r.hand]; return l[Math.floor(at01(Math.round(r.x / 30), Math.round(r.z / 30)) * l.length)]; };

/** a face with its outside towards `out` */
function face(c: Ctx, a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3, e: THREE.Vector3, ox: number, oy: number, oz: number, hex: number) {
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = e.x - a.x, vy = e.y - a.y, vz = e.z - a.z;
  if ((uy * vz - uz * vy) * ox + (uz * vx - ux * vz) * oy + (ux * vy - uy * vx) * oz >= 0) c.P.quad(a, b, d, e, hex); else c.P.quad(a, e, d, b, hex);
}

/** a face to ride along: from the ground at its foot to the lower end of its top, with (ox, oz) pointing out of it */
function rideable(c: Ctx, ax: number, az: number, bx: number, bz: number, top: number, ox: number, oz: number, name: string) {
  const base = Math.max(c.world.terrainAt(ax, az), c.world.terrainAt(bx, bz));
  if (top - base > 1.8 && Math.hypot(bx - ax, bz - az) > 2.8) c.world.addWall(new WallSeg(ax, az, bx, bz, base, top, -(bz - az) * ox + (bx - ax) * oz > 0 ? 1 : -1, name));
}

/** edges to grind, held back until everything's up: one that runs into something taller stops there */
let edges: Rail[] = [];
const edge = (r: Rail) => { edges.push(r); };
function* settleEdges(c: Ctx) {
  let n = 0;
  for (const r of edges) {
    if (++n % 400 === 0) yield;
    c.world.addClearRail(r);
  }
  edges = [];
}

// ---- walls -------------------------------------------------------------------------------------------

interface WallLook { h: number; th: number; look: Stone; foot?: number; name: string; /** how ragged (0: none) */ worn: number }
/** a wall from a to b: level along the middle, broken down at the ends, and the ground under it followed */
function wall(c: Ctx, ax: number, az: number, bx: number, bz: number, w: WallLook, rails = true) {
  const W = c.world, L = Math.hypot(bx - ax, bz - az);
  if (L < 0.3) return;
  const ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz, nz = ux, t = w.th / 2, r = (k: number) => at01(ax + bx, az + bz, k);
  // where it changes, along it, and how much of it's left there
  const cuts: [u: number, k: number][] = L < 2.6 || !w.worn ? [[0, 1], [L, 1]] : [[0, 1 - w.worn * r(1)], [Math.min(1.2, L * 0.2), 1], [Math.max(L - 1.2, L * 0.8), 1], [L, 1 - w.worn * r(2)]];
  if (L > 10 && w.worn) { const m = L * (0.35 + r(3) * 0.3), k = 1 - w.worn * (0.4 + 0.6 * r(4)); cuts.splice(2, 0, [m - 1, 1], [m - 0.5, k], [m + 1 + r(5) * 1.6, k], [m + 1.8 + r(5) * 1.6, 1]); cuts.sort((p, q) => p[0] - q[0]); }
  // (more places to follow the ground, where it isn't flat)
  for (let u = 3; u < L; u += 3) if (!cuts.some((q) => Math.abs(q[0] - u) < 1.2)) { const i = cuts.findIndex((q) => q[0] > u), p = cuts[i - 1], q = cuts[i], g = (s: number) => W.terrainAt(ax + ux * s, az + uz * s), y = g(p[0]) + ((g(q[0]) - g(p[0])) * (u - p[0])) / (q[0] - p[0]); if (Math.abs(g(u) - y) > 0.15) cuts.splice(i, 0, [u, p[1] + ((q[1] - p[1]) * (u - p[0])) / (q[0] - p[0])]); }
  const pts = cuts.map(([u, k]) => { const x = ax + ux * u, z = az + uz * u, g = W.terrainAt(x, z); return { u, x, z, g, y: g + Math.max(0.25, w.h * k) }; });
  const foot = w.foot !== undefined && w.h > 0.9 ? Math.min(1, w.h * 0.55) : 0, P = (q: (typeof pts)[0], s: number, y: number, over = 0) => V(q.x + nx * s * t + ux * over, y, q.z + nz * s * t + uz * over);
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = pts[i], q = pts[i + 1], o0 = i ? 0 : -t, o1 = i + 2 < pts.length ? 0 : t;
    for (const s of [-1, 1]) {
      const fp = Math.min(p.g + foot, p.y), fq = Math.min(q.g + foot, q.y);
      if (foot) face(c, P(p, s, p.g - 0.4, o0), P(q, s, q.g - 0.4, o1), P(q, s, fq, o1), P(p, s, fp, o0), nx * s, 0, nz * s, w.foot!);
      face(c, P(p, s, foot ? fp : p.g - 0.4, o0), P(q, s, foot ? fq : q.g - 0.4, o1), P(q, s, q.y, o1), P(p, s, p.y, o0), nx * s, 0, nz * s, w.look.face);
      // (a course of the other stone, near the top of the taller ones)
      if (w.h > 1.7 && p.y - p.g > 1.5 && q.y - q.g > 1.5) { const e = 0.02; face(c, P(p, s * (1 + e / t), p.g + 1.25, o0), P(q, s * (1 + e / t), q.g + 1.25, o1), P(q, s * (1 + e / t), q.g + 1.42, o1), P(p, s * (1 + e / t), p.g + 1.42, o0), nx * s, 0, nz * s, w.look.band); }
    }
    face(c, P(p, -1, p.y, o0), P(q, -1, q.y, o1), P(q, 1, q.y, o1), P(p, 1, p.y, o0), 0, 1, 0, w.look.top);
  }
  for (const [q, d, o] of [[pts[0], -1, -t], [pts[pts.length - 1], 1, t]] as const) face(c, P(q, -1, q.g - 0.4, o), P(q, 1, q.g - 0.4, o), P(q, 1, q.y, o), P(q, -1, q.y, o), ux * d, 0, uz * d, w.look.face);
  const y0 = Math.min(...pts.map((q) => q.g));
  W.add(new Oriented(ax, az, Math.atan2(uz, ux), y0, -t, L + t, -Math.max(t, 0.16), Math.max(t, 0.16), (u) => { let i = 0; while (i + 2 < pts.length && pts[i + 1].u < u) i++; const p = pts[i], q = pts[i + 1], k = clamp((u - p.u) / (q.u - p.u || 1), 0, 1); return p.y + (q.y - p.y) * k - y0; }, w.name));
  // the level stretches grind
  if (rails && w.h > 0.35) for (let i = 0; i + 1 < pts.length; i++) {
    let j = i + 1; const s0 = (pts[j].y - pts[i].y) / (pts[j].u - pts[i].u);
    if (Math.abs(s0) > 0.3) continue;
    while (j + 1 < pts.length && Math.abs((pts[j + 1].y - pts[j].y) / (pts[j + 1].u - pts[j].u) - s0) < 0.03) j++;
    if (w.h > 1.8) for (const s of [-1, 1]) rideable(c, pts[i].x + nx * s * t, pts[i].z + nz * s * t, pts[j].x + nx * s * t, pts[j].z + nz * s * t, Math.min(pts[i].y, pts[j].y), nx * s, nz * s, w.name);
    if (pts[j].u - pts[i].u > 2.4) for (const s of w.th > 1.2 ? [-1, 1] : [0]) edge(new Rail(V(pts[i].x + nx * s * t, pts[i].y + 0.04, pts[i].z + nz * s * t), V(pts[j].x + nx * s * t, pts[j].y + 0.04, pts[j].z + nz * s * t), w.name, 'coping'));
    i = j - 1;
  }
}

function* walls(c: Ctx) {
  let n = 0;
  for (const b of c.md.barriers) {
    if (!b.old || b.whole) continue;
    const city = b.old === 'city', p = b.pts, k = at01(p[0], p[1]), hand = c.md.old.home, look = stone({ x: p[0], z: p[1], hand });
    // low enough to hop for most, a few to climb
    const h = city ? 4.6 + k * 1.2 : k < 0.42 ? 0.45 + k : k < 0.8 ? 1 + (k - 0.42) * 2 : 2 + (k - 0.8) * 6;
    const w: WallLook = { h, th: city ? 1.9 : 0.46, look, foot: !city && hand === 'roman' && h > 0.9 ? PLASTER[Math.floor(at01(Math.round(p[0] / 14), Math.round(p[1] / 14), 3) * PLASTER.length)] : undefined, name: city ? 'city wall' : 'old wall', worn: city ? 0.35 : 0.6 };
    for (let i = 0; i + 3 < p.length; i += 2) {
      const mx = (p[i] + p[i + 2]) / 2, mz = (p[i + 1] + p[i + 3]) / 2;
      if (c.roads.clearance(mx, mz, true) < (city ? 0.9 : 0) || c.world.insideBuilding(mx, c.world.terrainAt(mx, mz) + 0.5, mz)) continue;
      wall(c, p[i], p[i + 1], p[i + 2], p[i + 3], w);
      count(c, city ? 'city walls' : 'old walls');
    }
    if (++n % 60 === 0) yield;
  }
}

// ---- lumps of masonry, whatever their shape ---------------------------------------------------------

/** the part of a convex piece on the side of a line where n·p >= d */
function cut(p: Pts, nx: number, nz: number, d: number): Pts {
  const o: Pts = [], n = p.length;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n, s = p[i] * nx + p[i + 1] * nz - d, e = p[j] * nx + p[j + 1] * nz - d;
    if (s >= 0) o.push(p[i], p[i + 1]);
    if ((s > 0 && e < 0) || (s < 0 && e > 0)) { const k = s / (s - e); o.push(p[i] + (p[j] - p[i]) * k, p[i + 1] + (p[j + 1] - p[i + 1]) * k); }
  }
  return o;
}
/** a plan stood up, its top broken off in steps: a square of it at a time */
function mass(c: Ctx, r: Ruin, h: number, look: Stone, name = 'ruin', worn = 0.65) {
  const W = c.world, m = minRect(r.outer), co = Math.cos(m.ang), si = Math.sin(m.ang), S = r.area < 14 ? 1e3 : clamp(Math.sqrt(r.area) / 9, 2.6, 6), rings = [r.outer, ...r.holes];
  const cu = (x: number, z: number) => Math.floor((x * co + z * si) / S), cv = (x: number, z: number) => Math.floor((-x * si + z * co) / S);
  const H = new Map<number, number>(), left = (i: number, j: number) => { const k = i * 4096 + j; let v = H.get(k); if (v === undefined) H.set(k, (v = Math.max(0.35, h * (1 - worn * Math.round(at01(i, j, Math.round(r.x)) * 3) / 3)))); return v; };
  const G = (x: number, z: number) => W.terrainAt(x, z), base = Math.max(...Array.from({ length: Math.min(12, r.outer.length / 2) }, (_, i) => G(r.outer[Math.floor((i * r.outer.length) / 2 / Math.min(12, r.outer.length / 2)) * 2], r.outer[Math.floor((i * r.outer.length) / 2 / Math.min(12, r.outer.length / 2)) * 2 + 1]))), level = r.area < 200;
  const top = (x: number, z: number, i: number, j: number) => (level ? base : G(x, z)) + left(i, j);
  // the top, and the steps in it
  const vec = (q: Pts) => { const v: THREE.Vector2[] = []; for (let i = 0; i < q.length; i += 2) v.push(new THREE.Vector2(q[i], q[i + 1])); return v; }, all = rings.flatMap(vec);
  for (const t of THREE.ShapeUtils.triangulateShape(vec(r.outer), r.holes.map(vec))) {
    const tri = t.flatMap((k) => [all[k].x, all[k].y]), us = [0, 2, 4].map((k) => cu(tri[k], tri[k + 1])), vs = [0, 2, 4].map((k) => cv(tri[k], tri[k + 1]));
    for (let i = Math.min(...us); i <= Math.max(...us); i++) for (let j = Math.min(...vs); j <= Math.max(...vs); j++) {
      let p = cut(tri, co, si, i * S); p = p.length > 5 ? cut(p, -co, -si, -(i + 1) * S) : p; p = p.length > 5 ? cut(p, -si, co, j * S) : p; p = p.length > 5 ? cut(p, si, -co, -(j + 1) * S) : p;
      if (p.length < 6 || Math.abs(ringArea(p)) < 0.01) continue;
      const v = Array.from({ length: p.length / 2 }, (_, k) => V(p[k * 2], top(p[k * 2], p[k * 2 + 1], i, j), p[k * 2 + 1]));
      for (let k = 1; k + 1 < v.length; k++) { const up = (v[k].z - v[0].z) * (v[k + 1].x - v[0].x) - (v[k].x - v[0].x) * (v[k + 1].z - v[0].z) > 0; c.P.tri(v[0], v[up ? k : k + 1], v[up ? k + 1 : k], look.top); }
      for (let k = 0; k < v.length; k++) {
        const a = v[k], b = v[(k + 1) % v.length], ua = (a.x * co + a.z * si) / S, ub = (b.x * co + b.z * si) / S, va = (-a.x * si + a.z * co) / S, vb = (-b.x * si + b.z * co) / S, on = (q: number, w: number, l: number) => Math.abs(q - l) < 1e-4 && Math.abs(w - l) < 1e-4;
        const [di, dj] = on(ua, ub, i) ? [-1, 0] : on(ua, ub, i + 1) ? [1, 0] : on(va, vb, j) ? [0, -1] : on(va, vb, j + 1) ? [0, 1] : [0, 0];
        if (!di && !dj) continue;
        const low = left(i + di, j + dj), d = left(i, j) - low;
        if (d > 0.01) face(c, a.clone().setY(a.y - d), b.clone().setY(b.y - d), b, a, di * co - dj * si, 0, di * si + dj * co, look.face);
      }
    }
  }
  // the sides
  let rails = 0;
  rings.forEach((q, ri) => {
    const n = q.length, turn = ringArea(q) > 0 ? 1 : -1;
    for (let i = 0; i < n; i += 2) {
      const ax = q[i], az = q[i + 1], bx = q[(i + 2) % n], bz = q[(i + 3) % n], L = Math.hypot(bx - ax, bz - az);
      if (L < 0.02) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L, stops = new Set([0, L]);
      for (const [x, z, d] of [[co, si, ux * co + uz * si], [-si, co, -ux * si + uz * co]]) if (Math.abs(d) > 1e-6) { const s = (ax * x + az * z) / S, e = (bx * x + bz * z) / S; for (let k = Math.ceil(Math.min(s, e)); k <= Math.max(s, e); k++) { const u = ((k - s) * S) / d; if (u > 0.01 && u < L - 0.01) stops.add(u); } }
      const u = [...stops].sort((p, w) => p - w), ox = uz * turn * (ri ? -1 : 1), oz = -ux * turn * (ri ? -1 : 1);
      // (which side is out: try it)
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, out = pointInRing(mx + ox * 0.05, mz + oz * 0.05, q) !== (ri > 0) ? -1 : 1;
      for (let k = 0; k + 1 < u.length; k++) {
        const x0 = ax + ux * u[k], z0 = az + uz * u[k], x1 = ax + ux * u[k + 1], z1 = az + uz * u[k + 1], x = (x0 + x1) / 2, z = (z0 + z1) / 2, I = cu(x, z), J = cv(x, z), a = V(x0, top(x0, z0, I, J), z0), b = V(x1, top(x1, z1, I, J), z1), ga = G(x0, z0) - 0.5, gb = G(x1, z1) - 0.5;
        face(c, V(x0, ga, z0), V(x1, gb, z1), b, a, ox * out, 0, oz * out, look.face);
        // brick and stone in bands, on the bigger ones
        if (left(I, J) > 1.5 && r.area > 5) for (let y = 1.1; y < left(I, J) - 0.3; y += 1.5) { const e = 0.03, p = V(x0 + ox * out * e, a.y - left(I, J) + y, z0 + oz * out * e), w = V(x1 + ox * out * e, b.y - left(I, J) + y, z1 + oz * out * e); face(c, p, w, w.clone().setY(w.y + 0.26), p.clone().setY(p.y + 0.26), ox * out, 0, oz * out, look.band); }
        if (left(I, J) > 1.8) rideable(c, x0, z0, x1, z1, Math.min(a.y, b.y), ox * out, oz * out, name);
        if (u[k + 1] - u[k] > 2.4 && rails < 14 && left(I, J) < 4.5) { rails++; edge(new Rail(a.setY(a.y + 0.04), b.setY(b.y + 0.04), name, 'coping')); }
      }
    }
  });
  const b = bounds(r.outer);
  W.add({ minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ, name, height: (x, z) => (pointInRing(x, z, r.outer) && !r.holes.some((o) => pointInRing(x, z, o)) ? top(x, z, cu(x, z), cv(x, z)) : -Infinity) } as Surface);
}

// ---- columns -------------------------------------------------------------------------------------------

/** one in a frame, on whatever's at height h0: `keep` 1 is all of it, less is broken off there */
function column(f: Frame, u: number, v: number, h0: number, r: number, H: number, keep: number, look: Stone, solid = true) {
  const c = f.k, h = keep >= 1 ? H : Math.max(0.35, H * keep), n = r < 0.4 ? 8 : 11;
  f.box(c.P, u, h0 + 0.1, v, r * 2.5, 0.2, r * 2.5, look.band);
  const g = new THREE.CylinderGeometry(r * (keep >= 1 ? 0.84 : 1 - 0.16 * keep), r, h - 0.2, n, Math.min(4, Math.max(1, Math.round(h / 2.2))), keep >= 1);
  // (snapped off at a slant)
  if (keep < 1) { const p = g.attributes.position, a = at01(u, v, 5) * 6.28; for (let i = 0; i < p.count; i++) if (p.getY(i) > (h - 0.2) / 2 - 0.01) p.setY(i, p.getY(i) - Math.max(0, (Math.cos(a) * p.getX(i) + Math.sin(a) * p.getZ(i)) * 0.55 + r * 0.3)); g.computeVertexNormals(); }
  f.geo(c.P, g, look.pale, u, h0 + 0.2 + (h - 0.2) / 2, v);
  if (keep >= 1) { f.geo(c.P, new THREE.CylinderGeometry(r * 1.32, r * 0.86, r * 0.5, n, 1, true), look.top, u, h0 + H + r * 0.2, v); f.box(c.P, u, h0 + H + r * 0.6, v, r * 2.7, r * 0.36, r * 2.7, look.pale); }
  if (solid) f.solid(u, v, r * 0.95, r * 0.95, h0 + h + (keep >= 1 ? r * 0.8 : -r * 0.25), 'column');
}
/** a beam over two columns, or a run of them, with its edge to grind */
function beam(f: Frame, u0: number, v0: number, u1: number, v1: number, h: number, t: number, w: number, look: Stone) {
  const L = Math.hypot(u1 - u0, v1 - v0), a = Math.atan2(v1 - v0, u1 - u0), u = (u0 + u1) / 2, v = (v0 + v1) / 2, c = f.k;
  f.box(c.P, u, h + t * 0.3, v, L + w, t * 0.6, w, look.pale, a); f.box(c.P, u, h + t * 0.8, v, L + w * 1.25, t * 0.4, w * 1.25, look.top, a);
  const g = f.sub(u, v, a); g.surf(-(L + w) / 2, (L + w) / 2, -w * 0.62, w * 0.62, () => h + t, 'entablature', { deck: true, under: t });
  for (const s of [-1, 1]) g.rail([-(L + w) / 2, h + t + 0.04, s * w * 0.6], [(L + w) / 2, h + t + 0.04, s * w * 0.6], 'entablature', 'coping');
}
/** drums and blocks lying about */
function rubble(f: Frame, hu: number, hv: number, n: number, r: number, look: Stone, seed: number) {
  for (let i = 0; i < n; i++) {
    const a = at01(seed, i, 1) * 6.283, k = 1.08 + at01(seed, i, 2) * 0.3, u = Math.cos(a) * hu * k, v = Math.sin(a) * hv * k, p = f.p(u, 0, v), W = f.k.world;
    if (Math.abs(p.x) > f.k.md.half - 6 || Math.abs(p.z) > f.k.md.half - 6 || f.k.roads.clearance(p.x, p.z) < 0.7 || W.groundAt(p.x, p.z) - W.terrainAt(p.x, p.z) > 0.05) continue;
    const g = W.terrainAt(p.x, p.z) - f.base, t = at01(seed, i, 3) * 3;
    if (at01(seed, i, 4) < 0.55) { const L = r * (1.2 + at01(seed, i, 6) * 2); f.geo(f.k.D, new THREE.CylinderGeometry(r, r, L, 10).rotateZ(Math.PI / 2), look.pale, u, g + r * 0.86, v, t); const q = f.sub(u, v, t, g); q.solid(0, 0, L / 2, r * 0.8, r * 1.7, 'fallen column'); if (L > 1.6) q.rail([-L / 2, r * 1.9, 0], [L / 2, r * 1.9, 0], 'fallen column'); }
    else { const s = 0.35 + at01(seed, i, 7) * 0.5; f.box(f.k.D, u, g + s * 0.35, v, s * 1.7, s * 0.8, s, look.face, t); f.sub(u, v, t, g).solid(0, 0, s * 0.85, s * 0.5, s * 0.75, 'fallen block'); }
  }
}

// ---- what they were -----------------------------------------------------------------------------------

/** a frame along the long side of its outline, on the highest of the ground under it */
function on(c: Ctx, r: Ruin, sink = 0): { f: Frame; hl: number; hw: number; low: number } {
  const m = minRect(r.outer), co = Math.cos(m.ang), si = Math.sin(m.ang); let hi = -Infinity, lo = Infinity;
  for (const u of [-1, -0.5, 0, 0.5, 1]) for (const v of [-1, 0, 1]) { const y = c.world.terrainAt(m.cx + u * m.hl * co - v * m.hw * si, m.cz + u * m.hl * si + v * m.hw * co); hi = Math.max(hi, y); lo = Math.min(lo, y); }
  const y = Math.max(hi - 0.12 - sink, Math.min(lo + 0.1, hi - 0.12));
  return { f: new Frame(c, m.cx, m.cz, m.ang, y), hl: m.hl, hw: m.hw, low: Math.min(-1, lo - y - 0.8) };
}
/** a base going up in `n` steps, `H` in all; ridden and ground on every edge */
function platform(f: Frame, hl: number, hw: number, n: number, H: number, tread: number, look: Stone, name: string, low = -3.5) {
  const c = f.k;
  for (let i = 0; i < n; i++) {
    const a = hl - i * tread, b = hw - i * tread, h = ((i + 1) * H) / n, lo = i ? (i * H) / n - 0.05 : low;
    f.box(c.P, 0, (h + lo) / 2, 0, a * 2, h - lo, b * 2, i % 2 ? look.band : look.face); f.box(c.P, 0, h - 0.03, 0, a * 2 + 0.06, 0.07, b * 2 + 0.06, look.top);
    if (i === n - 1 || H / n > 0.7) { for (const s of [-1, 1]) { f.rail([-a, h + 0.05, s * b], [a, h + 0.05, s * b], name, 'coping'); f.rail([s * a, h + 0.05, -b], [s * a, h + 0.05, b], name, 'coping'); } }
  }
}
const stepped = (hl: number, hw: number, n: number, H: number, tread: number) => (u: number, v: number) => (Math.min(n, 1 + Math.floor(Math.max(0, Math.min(hl - Math.abs(u), hw - Math.abs(v))) / tread)) * H) / n;

function temple(c: Ctx, r: Ruin) {
  const { f, hl, hw, low } = on(c, r), look = stone(r), seed = Math.round(r.x * 3 + r.z);
  if (hw < 2.5) { mass(c, r, 0.8, look); return; }
  const greek = r.hand !== 'roman', k = r.whole, S = greek ? clamp(hw * 0.07, 0.5, 1.5) : clamp(hw * 0.2, 0.9, 2.6), n = greek ? 3 : 1, tread = greek ? S * 0.42 : 0.1;
  platform(f, hl, hw, n, S, tread, look, greek ? 'temple steps' : 'podium', low);
  // which end is the front: the one with more room before it
  const room = (s: number) => { let d = 0; for (; d < 40; d += 2) { const p = f.p(s * (hl + 2 + d), 0, 0); if (c.world.groundAt(p.x, p.z) - c.world.terrainAt(p.x, p.z) > 0.3) break; } return d; }, end = room(1) >= room(-1) ? 1 : -1;
  if (greek) f.surf(-hl, hl, -hw, hw, stepped(hl, hw, n, S, tread), 'temple steps');
  else {
    f.surf(-hl, hl, -hw, hw, () => S, 'podium');
    // a flight of steps up the front
    const L = S * 1.9, g = (() => { const p = f.p(end * (hl + L), 0, 0); return c.world.terrainAt(p.x, p.z) - f.base; })(), m = Math.max(3, Math.round(S / 0.24)), w = hw * 0.78;
    for (let i = 0; i < m; i++) { const h = g + ((S - g) * (i + 1)) / (m + 1); f.box(c.P, end * (hl + L * (1 - (i + 0.5) / m)), (h - 2.5) / 2, 0, L / m + 0.02, h + 2.5, w * 2, i % 2 ? look.band : look.top); }
    f.surf(end > 0 ? hl : -hl - L, end > 0 ? hl + L : -hl, -w, w, (u) => S + (g - S) * clamp((Math.abs(u) - hl) / L, 0, 1), 'temple steps');
    for (const s of [-1, 1]) { f.box(c.P, end * (hl + L / 2), S / 2 - 1, s * (w + 0.35), L, S + 2, 0.7, look.face); f.solid(end * (hl + L / 2), s * (w + 0.35), L / 2, 0.35, S, 'podium'); f.rail([end * hl, S + 0.05, s * (w + 0.35)], [end * (hl + L), S + 0.05, s * (w + 0.35)], 'podium', 'coping'); }
  }
  if (k < 0) return; // (its columns are on the map, each in its place)
  const cr = clamp(hw * 0.056, 0.32, 0.95), H = r.h && r.h > S + 3 ? r.h * 0.74 - S : cr * (greek ? 10.4 : 12.5), a = hl - n * tread - cr * 1.5, b = hw - n * tread - cr * 1.5, nu = Math.max(3, Math.round((a * 2) / (cr * 5))), nv = Math.max(2, Math.round((b * 2) / (cr * 5)));
  // round the edge, one after another
  const ring: [number, number][] = [];
  for (let i = 0; i < nu; i++) ring.push([-a + (2 * a * i) / nu, -b]); for (let i = 0; i < nv; i++) ring.push([a, -b + (2 * b * i) / nv]); for (let i = 0; i < nu; i++) ring.push([a - (2 * a * i) / nu, b]); for (let i = 0; i < nv; i++) ring.push([-a, b - (2 * b * i) / nv]);
  const N = ring.length, from = Math.floor(at01(seed, 1) * N), gap = k >= 1 ? Math.floor(nu * 0.35) : 0;
  const stands = ring.map(([u, v], i) => {
    if (k <= 0) return at01(seed, i, 8) < 0.4 ? 0.06 : 0;
    // (a good one has all but a few in the middle of one side; Rome's have their front row; the rest a run of three or four)
    if (greek ? k >= 1 : end * u > a - 0.1 || (k >= 1 && end * u > a - cr * 11)) return greek && Math.abs(i - nu / 2) < gap / 2 ? 0.1 + at01(seed, i, 2) * 0.4 : 1;
    if ((i - from + N) % N < 4) return 1;
    return at01(seed, i, 3) < 0.4 ? 0.1 + at01(seed, i, 4) * 0.5 : at01(seed, i, 5) < 0.5 ? 0.06 : 0;
  });
  ring.forEach(([u, v], i) => { if (stands[i] > 0) column(f, u, v, S, cr, H, stands[i], look); });
  const T = cr * 2, top = S + H + cr * 0.75;
  // the beams, a straight run at a time
  for (let i = 0; i < N; i++) {
    if (stands[i] < 1) continue;
    let j = i; const [u0, v0] = ring[i], way = (q: number) => { const [x, y] = ring[(q + 1) % N], [w, z] = ring[q % N]; return Math.abs(x - w) > Math.abs(y - z); }, w0 = way(i);
    while (j - i < N && stands[(j + 1) % N] >= 1 && way(j % N) === w0) j++;
    if (j > i) { const [u1, v1] = ring[j % N]; if (i || stands[N - 1] < 1 || way(N - 1) !== w0) beam(f, u0, v0, u1, v1, top, T, cr * 2.1, look); i = j - 1; if (j >= N) break; }
  }
  // a gable at the front, and the far one half down
  if (k >= 1) for (const s of greek ? [1, -1] : [end]) {
    const h = top + T, rise = b * 0.26, half = s === 1 || !greek ? 1 : 0.35, g = new THREE.Shape([new THREE.Vector2(-b - cr, 0), new THREE.Vector2(b + cr, 0), ...(half < 1 ? [new THREE.Vector2(b * half, rise * (1 - half))] : []), new THREE.Vector2(half < 1 ? b * 0.2 : 0, half < 1 ? rise * 0.55 : rise)]);
    f.geo(c.P, new THREE.ExtrudeGeometry(g, { depth: cr * 1.9, bevelEnabled: false }).translate(0, 0, -cr * 0.95).rotateY(Math.PI / 2), look.pale, s * a, h, 0);
    f.surf(s * a - cr, s * a + cr, -b - cr, b + cr, (_u, v) => h + rise * (half < 1 ? 0.35 : 1 - Math.abs(v) / (b + cr)), 'pediment', { deck: true, under: rise + T });
    if (half === 1) for (const q of [-1, 1]) f.rail([s * a, h + 0.05, q * (b + cr)], [s * a, h + rise + 0.05, 0], 'pediment', 'coping');
  }
  // the room inside, down to its lower courses
  const iu = a * 0.66, iv = b * 0.52, lo = k >= 1 ? 3.2 : 1.1;
  if (iv > 1.5) for (const [u0, v0, u1, v1] of [[-iu, -iv, iu, -iv], [-iu, iv, iu, iv], [-iu * (end > 0 ? 1 : -1), -iv, -iu * (end > 0 ? 1 : -1), iv]]) {
    const L = Math.hypot(u1 - u0, v1 - v0), m = Math.max(1, Math.round(L / 3.4));
    for (let i = 0; i < m; i++) { const q = lo * (0.35 + 0.65 * at01(seed, i, u0 + v0)), t = (i + 0.5) / m, u = u0 + (u1 - u0) * t, v = v0 + (v1 - v0) * t, du = Math.abs(u1 - u0) / m / 2, dv = Math.abs(v1 - v0) / m / 2; f.box(c.P, u, S + q / 2, v, Math.max(0.8, du * 2), q, Math.max(0.8, dv * 2), look.face); f.box(c.P, u, S + q, v, Math.max(0.84, du * 2 + 0.04), 0.08, Math.max(0.84, dv * 2 + 0.04), look.top); f.solid(u, v, Math.max(0.4, du), Math.max(0.4, dv), S + q + 0.04, 'temple wall'); }
  }
  rubble(f, hl + 1, hw + 1, Math.min(9, 3 + Math.round(hl / 5)), cr * 0.95, look, seed);
  count(c, 'temples');
}

function stoa(c: Ctx, r: Ruin) {
  const { f, hl, hw, low } = on(c, r), look = stone(r), seed = Math.round(r.x * 5 + r.z);
  if (hw < 1.6 || hl < 5) { mass(c, r, 0.8, look); return; }
  platform(f, hl, hw, 2, 0.5, 0.4, look, 'stoa steps', low); f.surf(-hl, hl, -hw, hw, stepped(hl, hw, 2, 0.5, 0.4), 'stoa steps');
  const cr = 0.36, H = 3.9, n = Math.max(4, Math.round((hl * 2) / 2.9)), s = c.roads.clearance(...xz(f, 0, hw + 3)) < c.roads.clearance(...xz(f, 0, -hw - 3)) ? 1 : -1, v = s * (hw - 1.3);
  // the back wall, and the columns along the open side
  const m = Math.max(3, Math.round((hl * 2) / 4)); for (let i = 0; i < m; i++) { const q = r.whole >= 1 ? 4.2 : 0.6 + at01(seed, i, 1) * 1.7, u = -hl + 0.8 + ((hl * 2 - 1.6) * (i + 0.5)) / m, du = (hl - 0.8) / m; f.box(c.P, u, 0.5 + q / 2, -s * (hw - 1.2), du * 2, q, 0.7, look.face); f.box(c.P, u, 0.5 + q, -s * (hw - 1.2), du * 2, 0.1, 0.8, look.top); f.solid(u, -s * (hw - 1.2), du, 0.35, 0.55 + q, 'stoa wall'); f.rail([u - du, 0.6 + q, -s * (hw - 1.2)], [u + du, 0.6 + q, -s * (hw - 1.2)], 'stoa wall', 'coping'); }
  if (r.whole < 0) return;
  const up = Math.floor(at01(seed, 2) * n * 0.6), run = r.whole >= 1 ? n : 3 + Math.floor(at01(seed, 3) * 3), U = (i: number) => -hl + 1.4 + ((hl * 2 - 2.8) * i) / (n - 1);
  for (let i = 0; i < n; i++) { const full = r.whole >= 1 || (i >= up && i < up + run); if (full || at01(seed, i, 4) < 0.7) column(f, U(i), v, 0.5, cr, H, full ? 1 : 0.08 + at01(seed, i, 5) ** 2 * 0.6, look); }
  beam(f, U(r.whole >= 1 ? 0 : up), v, U(r.whole >= 1 ? n - 1 : Math.min(n - 1, up + run - 1)), v, 0.5 + H + 0.27, 0.7, 0.8, look);
  if (r.whole >= 1) {
    const h = 0.5 + H + 0.97, T = 0xe8703a, w = hw + 0.5, up = hw * 0.36, a = hl + 0.4;
    if (hw > 5) for (let i = 1; i < n - 1; i += 2) column(f, U(i), 0, 0.5, cr, H + 0.7, 1, look);
    for (const q of [-1, 1]) { const p = [f.p(-a, h, q * w), f.p(a, h, q * w), f.p(a, h + up, 0), f.p(-a, h + up, 0)]; face(c, p[0], p[1], p[2], p[3], 0, 1, 0, T); face(c, p[0], p[1], p[2], p[3], 0, -1, 0, 0xc8925a); f.rail([-a, h + 0.05, q * w], [a, h + 0.05, q * w], 'eaves', 'coping'); f.box(c.P, 0, h - 0.06, q * w, a * 2, 0.24, 0.24, look.pale); }
    for (const q of [-1, 1]) { const p = [f.p(q * (hl - 0.2), h, -w), f.p(q * (hl - 0.2), h, w), f.p(q * (hl - 0.2), h + up, 0)], o = f.p(q * hl * 2, 0, 0).sub(f.p(0, 0, 0)); face(c, p[0], p[1], p[2], p[2], o.x, 0, o.z, look.pale); }
    f.surf(-a, a, -w, w, (_u, v) => h + up * (1 - Math.abs(v) / w), 'tiled roof', { deck: true, under: 0.5 }); f.rail([-a, h + up + 0.06, 0], [a, h + up + 0.06, 0], 'roof ridge', 'coping');
  }
  rubble(f, hl, hw + 0.6, 4, 0.34, look, seed); count(c, 'stoas');
}
const xz = (f: Frame, u: number, v: number): [number, number] => { const p = f.p(u, 0, v); return [p.x, p.z]; };

function arch(c: Ctx, r: Ruin) {
  const { f, hl, hw: w } = on(c, r), look = STONE.greek[0], hw = Math.max(0.9, w), H = clamp(r.h ?? hl * 1.75, 4.2, 50), three = hl > 8.5, g = c.P;
  const mid = three ? hl * 0.27 : Math.min(hl * 0.52, 4.5), mh = H * (three ? 0.54 : 0.6), sw = hl * 0.14, su = hl * 0.62, sh = H * 0.34;
  const S = new THREE.Shape([new THREE.Vector2(-hl, -2), new THREE.Vector2(hl, -2), new THREE.Vector2(hl, H * 0.74), new THREE.Vector2(-hl, H * 0.74)]);
  const way = (u: number, a: number, h: number) => { const p = new THREE.Path(); p.moveTo(u - a, -1.99); p.lineTo(u - a, h - a); p.absarc(u, h - a, a, Math.PI, 0, true); p.lineTo(u + a, -1.99); p.closePath(); S.holes.push(p); };
  way(0, mid, mh); if (three) { way(-su, sw, sh); way(su, sw, sh); }
  f.geo(g, new THREE.ExtrudeGeometry(S, { depth: hw * 1.8, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -hw * 0.9), look.face, 0, 0, 0);
  // the cornice, the block above with its panel, and the columns on the fronts
  f.box(g, 0, H * 0.755, 0, hl * 2 + 0.7, H * 0.05, hw * 2 + 0.7, look.top); f.box(g, 0, H * 0.88, 0, hl * 1.94, H * 0.2, hw * 1.7, look.pale); f.box(g, 0, H * 0.985, 0, hl * 2.02, H * 0.035, hw * 1.95, look.top);
  for (const s of [-1, 1]) f.box(g, 0, H * 0.88, s * hw * 0.86, hl * 1.1, H * 0.12, 0.06, look.band);
  const cols = three ? [-hl * 0.93, -hl * 0.38, hl * 0.38, hl * 0.93] : [-hl * 0.88, hl * 0.88], cr = clamp(hl * 0.035, 0.16, 0.4);
  for (const u of cols) for (const s of [-1, 1]) { f.box(g, u, H * 0.05, s * (hw + 0.1), cr * 3, H * 0.1, 0.9, look.band); f.geo(g, new THREE.CylinderGeometry(cr * 0.86, cr, H * 0.6, 9), look.pale, u, H * 0.4, s * (hw + 0.18)); }
  // solid but for the ways through
  const piers: [number, number][] = three ? [[-hl, -su - sw], [-su + sw, -mid], [mid, su - sw], [su + sw, hl]] : [[-hl, -mid], [mid, hl]];
  for (const [a, b] of piers) f.surf(a, b, -hw * 0.9, hw * 0.9, () => H * 0.74, 'arch');
  f.surf(-hl - 0.35, hl + 0.35, -hw - 0.35, hw + 0.35, (u, v) => (Math.abs(u) < hl && Math.abs(v) < hw * 0.95 ? H : H * 0.78), 'arch', { deck: true, under: H - mh });
  for (const s of [-1, 1]) { f.rail([-hl, H + 0.05, s * hw * 0.95], [hl, H + 0.05, s * hw * 0.95], 'arch', 'coping'); f.rail([-hl - 0.3, H * 0.78 + 0.05, s * (hw + 0.33)], [hl + 0.3, H * 0.78 + 0.05, s * (hw + 0.33)], 'cornice', 'coping'); }
  count(c, 'arches');
}

function tomb(c: Ctx, r: Ruin) {
  const { f, hl, hw, low } = on(c, r), look = stone(r), k = at01(r.x, r.z);
  if (r.area < 3 || hw < 0.7) { mass(c, r, r.h ?? 1 + k, look, 'tomb', 0.2); return; }
  if (r.area > 160) { mass(c, r, r.h ?? 3, look, 'tomb', 0.5); return; }
  const H = r.h ?? 1.9 + k * 2.4, b = 0.45, t = Math.min(0.35, hw * 0.2), a = hl - t * 2, d = hw - t * 2;
  platform(f, hl, hw, 2, b, t, look, 'tomb', low); f.box(c.P, 0, b + H / 2, 0, a * 2, H, d * 2, look.face); f.box(c.P, 0, b + H * 0.86, 0, a * 2 + 0.03, 0.2, d * 2 + 0.03, look.band); f.box(c.P, 0, b + H, 0, a * 2 + 0.4, 0.22, d * 2 + 0.4, look.top);
  // a doorway, dark, on the front; then a gable, an altar's scrolls or a broken top
  f.box(c.P, 0, b + Math.min(0.85, H * 0.4), d + 0.02, Math.min(1, a * 0.6), Math.min(1.7, H * 0.7), 0.06, 0x4a3448);
  let top = b + H + 0.11;
  if (k < 0.4) { const g = new THREE.CylinderGeometry(0.01, 1, 1, 4, 1).rotateY(Math.PI / 4).scale((a + 0.2) * 1.414, d * 0.6, (d + 0.2) * 1.414); f.geo(c.P, g, look.top, 0, top + d * 0.3, 0); f.surf(-a - 0.2, a + 0.2, -d - 0.2, d + 0.2, (u, v) => top + d * 0.6 * (1 - Math.max(Math.abs(u) / (a + 0.2), Math.abs(v) / (d + 0.2))), 'tomb'); }
  else { if (k < 0.7) for (const s of [-1, 1]) f.geo(c.P, new THREE.CylinderGeometry(0.2, 0.2, d * 2, 8).rotateX(Math.PI / 2), look.pale, s * a, top + 0.16, 0); else { f.box(c.P, -a * 0.4, top + 0.3, 0, a * 0.9, 0.6, d * 1.5, look.face); } f.surf(-a - 0.2, a + 0.2, -d - 0.2, d + 0.2, () => top, 'tomb'); for (const s of [-1, 1]) f.rail([-a - 0.2, top + 0.05, s * (d + 0.18)], [a + 0.2, top + 0.05, s * (d + 0.18)], 'tomb', 'coping'); }
  f.surf(-hl, hl, -hw, hw, stepped(hl, hw, 2, b, t), 'tomb'); count(c, 'tombs');
}

/** tiers going up to a level top, a stair up the front of the bigger ones */
function steps(c: Ctx, r: Ruin) {
  // (set into sloping ground by as much as its first tier hides)
  const { f, hl, hw, low } = on(c, r, r.h ? 2.4 : 0.7), look = stone(r);
  if (hw < 2.2) { mass(c, r, 1.4, look); return; }
  const H = clamp(r.h ?? Math.min(hw * 0.5, 1.6 + at01(r.x, r.z) * 6), 0.9, 30), n = clamp(Math.round(H / 2), 1, 9), tread = Math.min((hw * 0.62) / n, 2.6), sw = clamp(hw * 0.34, 1.3, 5), out = tread + 0.2, L = n * tread + 0.1 - out;
  platform(f, hl, hw, n, H, tread, look, 'pyramid step', low);
  const base = stepped(hl, hw, n, H, tread), sides = hl / hw < 1.35 && H > 5 ? [0, 1, 2, 3] : [0];
  // (each stair goes on down to the ground at its own foot)
  const k = H / (L + out), more = [0, 1, 2, 3].map((s) => { const e = (s % 2 ? hl : hw) + out + 1, p = s === 0 ? f.p(0, 0, e) : s === 1 ? f.p(e, 0, 0) : s === 2 ? f.p(0, 0, -e) : f.p(-e, 0, 0); return clamp((f.base - c.world.terrainAt(p.x, p.z) + 0.3) / k, 0, 6); }), far = out + Math.max(...more);
  const up = (u: number, v: number) => { let h = Math.abs(u) > hl || Math.abs(v) > hw ? -Infinity : base(u, v); for (const s of sides) { const [p, q, e] = s === 0 ? [v, u, hw] : s === 1 ? [u, v, hl] : s === 2 ? [-v, u, hw] : [-u, v, hl]; if (Math.abs(q) < sw && p > 0 && p < e + out + more[s]) h = Math.max(h, Math.min(H, k * (e + out - p))); } return h; };
  f.surf(-hl - far, hl + far, -hw - far, hw + far, up, 'pyramid');
  for (const s of sides) {
    const g = f.sub(0, 0, -s * Math.PI / 2), e = s % 2 ? hl : hw, all = L + out + more[s], m = Math.max(4, Math.round((k * all) / 0.5));
    for (let i = 0; i < m; i++) { const h = H - k * all * (1 - (i + 1) / m), v = e + out + more[s] - (all * (i + 0.5)) / m; g.box(c.P, 0, (h + low) / 2, v, sw * 2, h - low, all / m + 0.02, i % 2 ? look.top : look.pale); }
    for (const q of [-1, 1]) { const a = g.p(q * (sw + 0.3), 0.3 - k * more[s], e + out + more[s]), b = g.p(q * (sw + 0.3), H + 0.3, e - L); c.P.bar(a, b, 0.42, look.band, 4); const w = new Rail(a.setY(a.y + 0.45), b.setY(b.y + 0.45), 'stair wall'); if (H > 6) w.lift = 9; c.world.addRail(w); }
  }
  // the temple on top of a tall one
  const tu = hl - n * tread, tv = hw - n * tread;
  if (H > 7 && tv > 2.4) { const a = Math.min(tu * 0.62, 6), b = Math.min(tv * 0.62, 5), h = 3.4; for (const s of [-1, 1]) { f.box(c.P, 0, H + h / 2, -b + 0.3 - (s - 1) * 0, a * 2, h, 0.6, look.face); f.box(c.P, s * (a - 0.3), H + h / 2, 0, 0.6, h, b * 2, look.face); f.solid(s * (a - 0.3), 0, 0.3, b, H + h, 'temple'); f.box(c.P, s * a * 0.66, H + h / 2, b - 0.3, a * 0.6, h, 0.6, look.face); f.solid(s * a * 0.66, b - 0.3, a * 0.3, 0.3, H + h, 'temple'); } f.solid(0, -b + 0.3, a, 0.3, H + h, 'temple'); f.box(c.P, 0, H + h + 0.3, 0, a * 2 + 0.6, 0.6, b * 2 + 0.6, look.top); f.surf(-a - 0.3, a + 0.3, -b - 0.3, b + 0.3, () => H + h + 0.6, 'temple roof', { deck: true, under: 0.6 }); }
  count(c, 'stepped platforms');
}

/** rows of seats round a half circle, cut into the hill if there is one */
function theatre(c: Ctx, r: Ruin) {
  const m = minRect(r.outer), look = r.hand === 'roman' ? STONE.roman[1] : STONE.greek[0], W = c.world;
  if (m.hw < 6) { mass(c, r, 1.2, look); return; }
  // the stage is along whichever side of it is straightest
  let best = -1, sx = 0, sz = 0, dx = 0, dz = 0, R = 0;
  for (let s = 0; s < 4; s++) {
    const a = m.ang + (s * Math.PI) / 2, along = s % 2 ? m.hw : m.hl, deep = s % 2 ? m.hl : m.hw, ox = -Math.sin(a), oz = Math.cos(a), ex = m.cx - ox * deep, ez = m.cz - oz * deep; let L = 0;
    for (let i = 0; i < r.outer.length; i += 2) { const j = (i + 2) % r.outer.length, d = (x: number, z: number) => (x - ex) * ox + (z - ez) * oz; if (d(r.outer[i], r.outer[i + 1]) < 1.6 && d(r.outer[j], r.outer[j + 1]) < 1.6) L += Math.hypot(r.outer[j] - r.outer[i], r.outer[j + 1] - r.outer[i + 1]); }
    // (and it lies downhill)
    const slope = W.terrainAt(m.cx + ox * deep, m.cz + oz * deep) - W.terrainAt(ex, ez), q = L / along + slope * 0.12;
    if (q > best) { best = q; sx = ex; sz = ez; dx = ox; dz = oz; R = Math.min(deep * 2, along * 1.25); }
  }
  const r0 = clamp(R * 0.3, 3, 11), n = clamp(Math.floor((R - r0) / 0.95), 3, 24), tr = (R - r0) / n, A0 = Math.atan2(dz, dx), base = W.terrainAt(sx + dx * 2, sz + dz * 2), seg = clamp(Math.round(R * 0.9), 12, 30), rise = 0.44;
  // each row's level all the way round, as high as most of the hill under it: the ends of it are built up
  const lev: number[] = []; for (let i = 0; i < n; i++) { const g: number[] = []; for (let k = 0; k < seg; k++) { const q = r0 + (i + 0.5) * tr, a = A0 + ((k + 0.5) / seg - 0.5) * Math.PI, x = sx + Math.cos(a) * q, z = sz + Math.sin(a) * q; if (pointInRing(x, z, r.outer)) g.push(W.terrainAt(x, z)); } g.sort((p, q) => p - q); lev.push(Math.max((lev[i - 1] ?? base) + rise, g.length ? Math.min(g[Math.floor(g.length * 0.75)], g[0] + 7) : 0)); }
  const H = (i: number, x: number, z: number) => Math.max(lev[i], W.terrainAt(x, z) + 0.16);
  const inn = (x: number, z: number) => pointInRing(x, z, r.outer);
  const cell = (i: number, k: number) => { const q = r0 + (i + 0.5) * tr, a = A0 + ((k + 0.5) / seg - 0.5) * Math.PI, x = sx + Math.cos(a) * q, z = sz + Math.sin(a) * q; return i >= 0 && i < n && k >= 0 && k < seg && inn(x, z) && at01(i, k, seg) > (i > n - 4 ? 0.28 : 0.03) ? H(i, x, z) : NaN; };
  const P = (i: number, k: number, y: number) => { const q = r0 + i * tr, a = A0 + (k / seg - 0.5) * Math.PI; return V(sx + Math.cos(a) * q, y, sz + Math.sin(a) * q); };
  for (let i = 0; i < n; i++) for (let k = 0; k < seg; k++) {
    const y = cell(i, k); if (isNaN(y)) continue;
    const a = A0 + ((k + 0.5) / seg - 0.5) * Math.PI, cx = Math.cos(a), cz = Math.sin(a), stair = k % 6 === 3;
    face(c, P(i, k, y), P(i + 1, k, y), P(i + 1, k + 1, y), P(i, k + 1, y), 0, 1, 0, stair ? look.band : i % 2 ? look.top : look.pale);
    for (const [ni, nk, p, q, ox, oz] of [[i - 1, k, P(i, k, y), P(i, k + 1, y), -cx, -cz], [i + 1, k, P(i + 1, k, y), P(i + 1, k + 1, y), cx, cz], [i, k - 1, P(i, k, y), P(i + 1, k, y), cz, -cx], [i, k + 1, P(i, k + 1, y), P(i + 1, k + 1, y), -cz, cx]] as const) {
      const o = cell(ni, nk), lo = isNaN(o) ? Math.min(W.terrainAt(p.x, p.z), W.terrainAt(q.x, q.z)) - 0.3 : o;
      if (lo < y - 0.01) face(c, V(p.x, lo, p.z), V(q.x, lo, q.z), q, p, ox, 0, oz, look.face);
    }
    if (i % 3 === 1 && !isNaN(cell(i, k + 1)) && k % 2 === 0) { const p = P(i, k, y + 0.04), q = P(i, k + 1, y + 0.04); W.addRail(new Rail(p, q, 'theatre seats', 'coping')); }
  }
  const o = { minX: sx - R, maxX: sx + R, minZ: sz - R, maxZ: sz + R, name: 'theatre seats', height: (x: number, z: number) => { const d = Math.hypot(x - sx, z - sz); if (d < r0 || d >= R) return -Infinity; let a = Math.atan2(z - sz, x - sx) - A0; a = Math.atan2(Math.sin(a), Math.cos(a)); if (Math.abs(a) >= Math.PI / 2) return -Infinity; const y = cell(Math.floor((d - r0) / tr), Math.floor((a / Math.PI + 0.5) * seg)); return isNaN(y) ? -Infinity : y; } } as Surface;
  W.add(o);
  // the orchestra's floor, and what's left of the stage behind it
  const disc: Pts = []; for (let k = 0; k <= 20; k++) { const a = A0 + (k / 20 - 0.5) * Math.PI; disc.push(sx + Math.cos(a) * r0, sz + Math.sin(a) * r0); }
  c.ink.push({ t: 'poly', outer: disc, fill: '#efe2c6' }, { t: 'line', pts: disc, w: 0.5, col: '#cbb188', closed: true });
  const l = Math.min(R * 0.7, m.hl * 0.8), wl: WallLook = { h: 1.5, th: 0.8, look, name: 'stage', worn: 0.5 };
  for (const s of [-1, 1]) wall(c, sx - dz * s * l * 0.25, sz + dx * s * l * 0.25, sx - dz * s * l, sz + dx * s * l, { ...wl, h: s > 0 ? 2.4 : 1.2 });
  count(c, 'theatres');
}

/** seats all the way round, a wall behind them, two ways in along the length of it */
function amphi(c: Ctx, r: Ruin) {
  const m = minRect(r.outer), look = STONE.roman[1], W = c.world, n = 56, hole = r.holes.slice().sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)))[0];
  const cast = (ring: Pts, a: number) => { const dx = Math.cos(a), dz = Math.sin(a); let best = 0; for (let i = 0; i < ring.length; i += 2) { const j = (i + 2) % ring.length, ax = ring[i] - m.cx, az = ring[i + 1] - m.cz, bx = ring[j] - m.cx, bz = ring[j + 1] - m.cz, ex = bx - ax, ez = bz - az, D = dx * ez - dz * ex; if (Math.abs(D) < 1e-9) continue; const t = (ax * ez - az * ex) / D, u = (ax * dz - az * dx) / D; if (t > 0 && u >= 0 && u <= 1) best = Math.max(best, t); } return best; };
  const A = (k: number) => m.ang + (k / n) * Math.PI * 2, out = Array.from({ length: n }, (_, k) => cast(r.outer, A(k)) || m.hw), inn = Array.from({ length: n }, (_, k) => { const q = hole ? cast(hole, A(k)) : 0; return q > 3 && q < out[k] - 3 ? q : out[k] * 0.52; });
  const deep = out.reduce((s, v, i) => s + v - inn[i], 0) / n, rows = clamp(Math.floor(deep / 1.15), 3, 20), rise = clamp(9 / rows, 0.38, 0.62), base = W.terrainAt(m.cx, m.cz), gate = (k: number) => { const q = ((k % (n / 2)) + n / 2) % (n / 2); return q === 0 || q === n / 2 - 1; };
  const H = (i: number, k: number) => (i < 0 || i >= rows || gate(k) ? NaN : base + 1.1 + i * rise - (i === rows - 1 ? rise * 2 * Math.round(at01(k, 3) * 2) / 2 : 0));
  const P = (i: number, k: number, y: number) => { const q = Math.floor(k) % n, w = (q + 1) % n, t = k - Math.floor(k), i0 = inn[q] + (inn[w] - inn[q]) * t, d = i0 + ((out[q] + (out[w] - out[q]) * t - i0) * i) / rows, a = A(k); return V(m.cx + Math.cos(a) * d, y, m.cz + Math.sin(a) * d); };
  for (let k = 0; k < n; k++) for (let i = 0; i < rows; i++) {
    const y = H(i, k); if (isNaN(y)) continue;
    const a = A(k + 0.5), cx = Math.cos(a), cz = Math.sin(a);
    face(c, P(i, k, y), P(i + 1, k, y), P(i + 1, k + 1, y), P(i, k + 1, y), 0, 1, 0, k % 7 === 3 ? look.band : i % 2 ? look.top : 0xb4cf86);
    for (const [ni, nk, p, q, ox, oz] of [[i - 1, k, P(i, k, y), P(i, k + 1, y), -cx, -cz], [i + 1, k, P(i + 1, k, y), P(i + 1, k + 1, y), cx, cz], [i, k - 1, P(i, k, y), P(i + 1, k, y), cz, -cx], [i, k + 1, P(i, k + 1, y), P(i + 1, k + 1, y), -cz, cx]] as const) {
      const o = H(ni, nk), lo = isNaN(o) ? Math.min(W.terrainAt(p.x, p.z), W.terrainAt(q.x, q.z)) - 0.3 : o; if (lo < y - 0.01) face(c, V(p.x, lo, p.z), V(q.x, lo, q.z), q, p, ox, 0, oz, look.face);
    }
    if (i === rows - 1) { const g = W.terrainAt(P(rows, k + 0.5, 0).x, P(rows, k + 0.5, 0).z), p = P(rows, k + 0.24, 0), q = P(rows, k + 0.76, 0), e = 0.05, h = Math.min(3.1, y - g - 0.8); if (h > 1.4) face(c, V(p.x + cx * e, g, p.z + cz * e), V(q.x + cx * e, g, q.z + cz * e), V(q.x + cx * e, g + h, q.z + cz * e), V(p.x + cx * e, g + h, p.z + cz * e), cx, 0, cz, 0x5a3a48); }
    if (i === 0 || i % 4 === 2) W.addRail(new Rail(P(i, k, y + 0.04), P(i, k + 1, y + 0.04), 'arena seats', 'coping'));
  }
  const R = Math.max(...out);
  W.add({ minX: m.cx - R, maxX: m.cx + R, minZ: m.cz - R, maxZ: m.cz + R, name: 'arena seats', height: (x, z) => { let a = (Math.atan2(z - m.cz, x - m.cx) - m.ang) / (Math.PI * 2); a = (a - Math.floor(a)) * n; const k = Math.floor(a) % n, t = a - Math.floor(a), k1 = (k + 1) % n, i0 = inn[k] + (inn[k1] - inn[k]) * t, o0 = out[k] + (out[k1] - out[k]) * t, i = Math.floor(((Math.hypot(x - m.cx, z - m.cz) - i0) / (o0 - i0)) * rows), y = H(i, k); return isNaN(y) ? -Infinity : y; } } as Surface);
  c.ink.push({ t: 'poly', outer: Array.from({ length: n }, (_, k) => { const p = P(0, k, 0); return [p.x, p.z]; }).flat(), fill: '#e8cf9a' }); count(c, 'amphitheatres');
}

/** two long banks, a sloping bench along the foot of each and a stone ring high on its wall */
function ballcourt(c: Ctx, r: Ruin) {
  const { f, hl, hw, low } = on(c, r), look = stone(r), H = clamp(r.h ?? hw * 0.24, 2.6, 8), w = Math.min(hw * 0.3, 9), b = Math.min(hw * 0.14, 3.2), L = hl * 0.84, bh = Math.min(1.5, H * 0.34);
  if (hw < 6) { steps(c, r); return; }
  f.fill(f.rect(-hl, hl, -hw + w, hw - w), '#e6d6ae');
  for (const s of [-1, 1]) {
    const v0 = s * (hw - w), v1 = v0 - s * b, mid = s * (hw - w / 2);
    f.box(c.P, 0, (H + low) / 2, mid, L * 2, H - low, w, look.face); f.box(c.P, 0, H, mid, L * 2 + 0.3, 0.2, w + 0.3, look.top); f.box(c.P, 0, H * 0.72, v0, L * 2 + 0.06, 0.34, 0.12, look.band);
    f.solid(0, mid, L, w / 2, H + 0.1, 'ball court');
    for (const q of [v0, s * hw]) f.rail([-L, H + 0.15, q], [L, H + 0.15, q], 'ball court', 'coping');
    // the bench: a bank to ride up
    const p = [f.p(-L, 0.02, v1), f.p(L, 0.02, v1), f.p(L, bh, v0), f.p(-L, bh, v0)]; face(c, p[0], p[1], p[2], p[3], 0, 1, 0, look.pale);
    for (const q of [-1, 1]) { const o = f.p(q, 0, 0).sub(f.p(0, 0, 0)); face(c, f.p(q * L, 0, v1), f.p(q * L, 0, v0), f.p(q * L, bh, v0), f.p(q * L, bh, v0), o.x, 0, o.z, look.band); }
    f.surf(-L, L, Math.min(v0, v1), Math.max(v0, v1), (_u, v) => bh * clamp(1 - Math.abs(v - v0) / b, 0, 1), 'ball court');
    const a = f.p(-L, 0, v0), e = f.p(L, 0, v0), o = f.p(0, 0, -s).sub(f.p(0, 0, 0)); c.world.addWall(new WallSeg(a.x, a.z, e.x, e.z, f.base + bh, f.base + H, -(e.z - a.z) * o.x + (e.x - a.x) * o.z > 0 ? 1 : -1, 'ball court'));
    f.geo(c.P, new THREE.TorusGeometry(0.62, 0.2, 7, 14).rotateY(Math.PI / 2), look.band, 0, H * 0.8, v0 - s * 0.85);
    // a low step across each end
    f.box(c.P, s * (hl - 0.8), 0.3, 0, 1.6, 1.4, (hw - w) * 1.5, look.face); f.box(c.P, s * (hl - 0.8), 1, 0, 1.7, 0.1, (hw - w) * 1.5 + 0.1, look.top); f.solid(s * (hl - 0.8), 0, 0.8, (hw - w) * 0.75, 1.05, 'ball court'); f.rail([s * (hl - 1.6), 1.1, -(hw - w) * 0.75], [s * (hl - 1.6), 1.1, (hw - w) * 0.75], 'ball court', 'coping');
  }
  count(c, 'ball courts');
}
/** rows of columns, most of them short, on their floor */
function hall(c: Ctx, r: Ruin) {
  floorInk(c, r, 0.9); if (r.whole < 0) return;
  const m = minRect(r.outer), look = stone(r), co = Math.cos(m.ang), si = Math.sin(m.ang), G = clamp(Math.sqrt(r.area / 160), 3.6, 9);
  for (let u = -m.hl + G / 2; u < m.hl; u += G) for (let v = -m.hw + G / 2; v < m.hw; v += G) {
    const x = m.cx + co * u - si * v, z = m.cz + si * u + co * v, k = at01(x, z);
    if (k > 0.86 || !pointInRing(x, z, r.outer) || c.roads.clearance(x, z) < 0.8 || c.world.groundAt(x, z) - c.world.terrainAt(x, z) > 0.1) continue;
    column(new Frame(c, x, z, m.ang, c.world.terrainAt(x, z)), 0, 0, 0, 0.42, 3.4, k < 0.3 ? 1 : 0.15 + k * 0.7, look);
  }
  count(c, 'halls of columns');
}

function standing(c: Ctx, r: Ruin, lintels: Ruin[]) {
  const k = at01(r.x, r.z), look = STONE.old[0], W = c.world, big = r.area > 1.1, H = r.h ?? (lintels.length ? 4.1 : big ? 2.6 + k * 2 : r.area > 0.45 ? 1.4 + k : 0.5 + k * 0.7), n = r.outer.length / 2, g = W.terrainAt(r.x, r.z), lean = lintels.length ? 0 : (at01(r.x, r.z, 2) - 0.5) * 0.24;
  // (some still carry the stone laid across to the next)
  for (const o of lintels) if (o.x > r.x && at01(r.x, o.x) < 0.6) beam(new Frame(c, r.x, r.z, Math.atan2(o.z - r.z, o.x - r.x), g), 0, 0, Math.hypot(o.x - r.x, o.z - r.z), 0, H * 0.98, 0.8, 1.05, STONE.old[0]);
  const top = Array.from({ length: n }, (_, i) => V(r.x + (r.outer[i * 2] - r.x) * 0.8 + lean * H * 0.4, g + H * (0.86 + 0.14 * at01(i, r.x)), r.z + (r.outer[i * 2 + 1] - r.z) * 0.8)), mid = V(r.x + lean * H * 0.4, g + H, r.z);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = V(r.outer[i * 2], g - 0.4, r.outer[i * 2 + 1]), b = V(r.outer[j * 2], g - 0.4, r.outer[j * 2 + 1]), ox = (a.x + b.x) / 2 - r.x, oz = (a.z + b.z) / 2 - r.z; face(c, a, b, top[j], top[i], ox, 0, oz, i % 3 ? look.face : look.band); face(c, top[i], top[j], mid, mid, 0, 1, 0, look.top); }
  const b = bounds(r.outer); W.add({ minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ, name: 'standing stone', height: (x, z) => (pointInRing(x, z, r.outer) ? g + H * 0.94 : -Infinity) } as Surface);
  const m = minRect(r.outer); if (m.hl > 0.9 && H < 5) { const co = Math.cos(m.ang) * m.hl * 0.8, si = Math.sin(m.ang) * m.hl * 0.8; W.addRail(new Rail(V(m.cx - co, g + H, m.cz - si), V(m.cx + co, g + H, m.cz + si), 'standing stone', 'coping')); }
  count(c, 'standing stones');
}

function mound(c: Ctx, r: Ruin) {
  const R = clamp(Math.sqrt(r.area / Math.PI), 3, 34), H = r.h ?? clamp(R * 0.3, 1.1, 6.5), W = c.world, y = (d: number) => H * (0.5 + 0.5 * Math.cos(Math.min(1, d / R) * Math.PI)), n = 22, m = 6;
  if (c.roads.clearance(r.x, r.z) < R * 0.6) return;
  const p = (i: number, k: number) => { const a = (k / n) * Math.PI * 2, d = (R * i) / m, x = r.x + Math.cos(a) * d, z = r.z + Math.sin(a) * d; return V(x, W.terrainAt(x, z) + y(d) - (i === m ? 0.04 : 0), z); }, N = (q: THREE.Vector3) => { const h = (x: number, z: number) => W.terrain.at(x, z) + y(Math.hypot(x - r.x, z - r.z)); return V(h(q.x - 0.3, q.z) - h(q.x + 0.3, q.z), 0.6, h(q.x, q.z - 0.3) - h(q.x, q.z + 0.3)).normalize(); };
  for (let i = 0; i < m; i++) for (let k = 0; k < n; k++) { const a = p(i, k), b = p(i + 1, k), d = p(i + 1, k + 1), e = p(i, k + 1), col = i < 2 ? 0x9bd873 : 0x8fd16a; c.P.smooth(a, d, b, N(a), N(d), N(b), col); if (i) c.P.smooth(a, e, d, N(a), N(e), N(d), col); }
  W.add({ minX: r.x - R, maxX: r.x + R, minZ: r.z - R, maxZ: r.z + R, name: 'burial mound', height: (x, z) => { const d = Math.hypot(x - r.x, z - r.z); return d < R ? W.terrain.at(x, z) + y(d) : -Infinity; } } as Surface);
  count(c, 'burial mounds');
}

const FLOORS = ['#d9b085', '#e4cb9c', '#cf9c78', '#dcc6a4', '#c98d70', '#e8d8b4'];
function floorInk(c: Ctx, o: { outer: Pts; holes: Pts[] }, k: number) { c.ink.push({ t: 'poly', outer: o.outer, holes: o.holes, fill: FLOORS[Math.floor(k * FLOORS.length)] }, { t: 'line', pts: o.outer, w: 0.3, col: 'rgba(120,80,52,0.55)', closed: true }); }
/** walls round a room, a doorway in the longest; or just their footings */
function room(c: Ctx, r: Ruin, low: boolean) {
  floorInk(c, r, at01(r.x, r.z, 9)); if (r.whole < 0) return;
  const look = stone(r), q = r.outer, n = q.length, h = low ? 0.35 + at01(r.x, r.z) * 0.35 : r.h ?? 1 + at01(r.x, r.z) * 1.7, foot = !low && r.hand === 'roman' ? PLASTER[Math.floor(at01(r.x, r.z, 3) * PLASTER.length)] : undefined;
  let big = 0, L0 = 0; for (let i = 0; i < n; i += 2) { const L = Math.hypot(q[(i + 2) % n] - q[i], q[(i + 3) % n] - q[i + 1]); if (L > L0) { L0 = L; big = i; } }
  for (let i = 0; i < n; i += 2) {
    const ax = q[i], az = q[i + 1], bx = q[(i + 2) % n], bz = q[(i + 3) % n], L = Math.hypot(bx - ax, bz - az), w: WallLook = { h: h * (0.7 + 0.5 * at01(i, r.x)), th: low ? 0.6 : 0.5, look, foot, name: low ? 'footings' : 'old wall', worn: 0.6 };
    if (c.roads.clearance((ax + bx) / 2, (az + bz) / 2, true) < 0) continue;
    if (i === big && L > 4) { const g = Math.min(2.6, L * 0.35) / L / 2; wall(c, ax, az, ax + (bx - ax) * (0.5 - g), az + (bz - az) * (0.5 - g), w); wall(c, ax + (bx - ax) * (0.5 + g), az + (bz - az) * (0.5 + g), bx, bz, w); } else wall(c, ax, az, bx, bz, w);
  }
  // and what divided it up
  const m = minRect(q); if (m.hl > 6 && !r.holes.length) for (const s of m.hl > 14 ? [-0.4, 0.1, 0.5] : [0.15]) { const co = Math.cos(m.ang), si = Math.sin(m.ang), x = m.cx + co * m.hl * s, z = m.cz + si * m.hl * s, a = [x - si * m.hw * 0.85, z + co * m.hw * 0.85], b = [x + si * m.hw * 0.2, z - co * m.hw * 0.2]; if (pointInRing(a[0], a[1], q) && pointInRing(b[0], b[1], q)) wall(c, a[0], a[1], b[0], b[1], { h: h * 0.6, th: 0.45, look, foot, name: low ? 'footings' : 'old wall', worn: 0.6 }); }
  count(c, low ? 'footings' : 'old houses');
}

export function* buildRuins(c: Ctx, seed: number): Generator<void> {
  const { old, half } = c.md;
  edges = [];
  if (!old.ruins.length && !old.sites.length && !c.md.barriers.some((b) => b.old)) return;
  // the grounds: bare earth where there's enough left to have been dug, and each house's floor
  const digs: Site[] = [], n = (s: Site) => { const b = bounds(s.outer), has = (x: number, z: number) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ && pointInRing(x, z, s.outer); return old.ruins.reduce((t, r) => t + (has(r.x, r.z) ? 1 : 0), 0) + c.md.barriers.reduce((t, w) => t + (w.old && has(w.pts[0], w.pts[1]) ? 1 : 0), 0); };
  for (const s of old.sites.slice().sort((a, b) => b.area - a.area)) {
    const k = n(s);
    if (s.room) { floorInk(c, s, at01(s.outer[0], s.outer[1], 9)); continue; }
    if (!s.green && old.home !== 'old' && (s.area < 1200 || k > s.area / 3000)) c.ink.push({ t: 'poly', outer: s.outer, holes: s.holes, fill: '#dcc08c' });
    if (s.area > 400) digs.push(s);
    yield;
  }
  yield* walls(c);
  let i = 0;
  // (the big things first: the small are kept off them)
  for (const r of old.ruins.slice().sort((a, b) => b.area - a.area)) {
    if (++i % 12 === 0) yield;
    if (Math.abs(r.x) > half - 3 || Math.abs(r.z) > half - 3) continue;
    const look = stone(r), k = at01(r.x, r.z);
    if (r.kind === 'temple') temple(c, r); else if (r.kind === 'stoa') stoa(c, r); else if (r.kind === 'arch') arch(c, r); else if (r.kind === 'tomb') tomb(c, r); else if (r.kind === 'steps') steps(c, r);
    else if (r.kind === 'theatre') theatre(c, r); else if (r.kind === 'amphi') amphi(c, r); else if (r.kind === 'stone') standing(c, r, r.area > 1 && r.area < 5 ? old.ruins.filter((o) => o !== r && o.kind === 'stone' && o.area > 1 && o.area < 5 && Math.hypot(o.x - r.x, o.z - r.z) < 4.8) : []);
    else if (r.kind === 'ballcourt') ballcourt(c, r); else if (r.kind === 'hall') hall(c, r); else if (r.kind === 'mound') mound(c, r);
    else if (r.kind === 'floor') room(c, r, true); else if (r.kind === 'shell') room(c, r, false);
    else if (r.kind === 'mass') { mass(c, r, r.h ?? clamp((0.55 + k * 1.1) * (1 + Math.sqrt(r.area) * 0.24), 0.45, 8), look, 'ruin', r.whole >= 1 ? 0.2 : 0.65); count(c, 'masonry'); }
    if (r.name && !c.md.pois.some((p) => p.name === r.name)) c.md.pois.push({ x: r.x, z: r.z, kind: 'tourism', name: r.name, sub: 'ruins', made: true });
  }
  yield;
  columns(c);
  yield;
  yield* settleEdges(c);
  yield;
  const want = clamp(Math.round(digs.reduce((t, s) => t + (s.green ? s.area * 0.3 : s.area), 0) / 22000), digs.length ? 1 : 0, 6);
  for (let j = 0, m = 0; j < digs.length * 3 && m < want; j++) if (digSite(c, digs[j % digs.length], seed + j * 77)) m++;
}

/** the single columns, with a beam over some neighbours that both still stand */
function columns(c: Ctx) {
  const l = c.md.old.ruins.filter((r) => r.kind === 'column').map((r) => {
    const R = clamp(Math.sqrt(r.area / Math.PI), 0.2, 1.1), H = r.h && r.h > 1 ? r.h : clamp(R * 11, 2.8, 17), k = at01(r.x, r.z), y = c.world.groundAt(r.x, r.z, c.world.terrainAt(r.x, r.z) + 3), keep = r.whole >= 1 ? 1 : r.whole <= 0 ? 0.1 : k < 0.4 ? 1 : 0.08 + (k - 0.4) * 1.1;
    return { r, R, H, keep, y, look: r.hand === 'roman' ? STONE.roman[1] : stone(r), used: 0 };
  });
  for (const q of l) { column(new Frame(c, q.r.x, q.r.z, 0, q.y), 0, 0, 0, q.R, q.H, q.keep, q.look); count(c, 'columns'); }
  for (const a of l) for (const b of l) {
    if (a === b || a.keep < 1 || b.keep < 1 || a.used > 1 || b.used > 1 || a.r.x > b.r.x || Math.abs(a.H - b.H) > 0.4 || Math.abs(a.y - b.y) > 0.4) continue;
    const d = Math.hypot(a.r.x - b.r.x, a.r.z - b.r.z); if (d > a.R * 7 + 1.4 || d < a.R * 2 || at01(a.r.x, b.r.z, 4) > 0.75) continue;
    a.used++; b.used++;
    beam(new Frame(c, a.r.x, a.r.z, Math.atan2(b.r.z - a.r.z, b.r.x - a.r.x), a.y), 0, 0, d, 0, a.H + a.R * 0.75, a.R * 1.8, a.R * 2.1, a.look);
  }
}
