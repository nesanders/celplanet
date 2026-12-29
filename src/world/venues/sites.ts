import * as THREE from 'three';
import type { Venue } from '../../geo/venues';
import { roomiest } from '../../geo/venues';
import { minRect, pointInRing, ringArea } from '../../geo/geom';
import { Pit } from '../pits';
import { clamp, mulberry32 } from '../../core/math';
import { CONC, CONC2, CREAM, DARK, DIRT, INKY, PAL, STEEL, TAU, WOOD, areaOf, count, dig, find, stands, Frame, type Ctx } from './kit';

// Building sites: a concrete frame part way up with ramps between its floors, girders to grind,
// heaps of earth, pipes, a digger, cabins, hoarding with gaps in it and a crane over the big ones.

const ORANGE = 0xff8a34, YELLOW = 0xffc628, RUST = 0xd8603a, EARTH = 0xb8845a;

export function site(c: Ctx, v: Venue, seed: number) {
  const A = areaOf(v), rnd = mulberry32(seed), b = minRect(v.outer), W = c.world;
  if (A < 250 || b.hw < 6) return;
  // (mapped as a site, but what's going up has gone up)
  let open = 0, all = 0;
  for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) { const co = Math.cos(b.ang), si = Math.sin(b.ang), u = (i / 4.5) * b.hl, w = (j / 4.5) * b.hw, x = b.cx + u * co - w * si, z = b.cz + u * si + w * co; if (!pointInRing(x, z, v.outer)) continue; all++; if (W.groundAt(x, z) - W.terrainAt(x, z) < 0.05 && isNaN(W.waterAt(x, z)) && c.roads.clearance(x, z) > 0) open++; }
  if (!all || open / all < 0.45) return;
  const n0 = c.used.length;
  c.ink.push({ t: 'poly', outer: v.outer, holes: v.holes, fill: '#cfa273' });
  for (let i = 0, n = clamp(Math.round(A / 260), 2, 14); i < n; i++) { // tyre tracks and puddles of cement
    const x = b.cx + (rnd() - 0.5) * b.hl * 2, z = b.cz + (rnd() - 0.5) * b.hw * 2, a = b.ang + rnd() * 0.8 - 0.4, r = 5 + rnd() * 12, k = (rnd() - 0.5) * 0.09, pts: number[] = [], two: number[] = [];
    for (let t = 0; t <= 10; t++) { const s = (t / 10 - 0.5) * 2 * r, h = a + s * k, px = x + Math.cos(h) * s, pz = z + Math.sin(h) * s; pts.push(px, pz); two.push(px - Math.sin(h) * 1.7, pz + Math.cos(h) * 1.7); }
    for (const p of [pts, two]) c.ink.push({ t: 'line', pts: p, w: 0.42, col: 'rgba(120,72,50,0.30)', dash: [0.35, 0.2], clip: v.outer });
  }
  const m = roomiest(v.outer, v.holes);

  // the hole for the next one, or the frame going up, or both
  let frame = false;
  for (let k = 0; k < 3 && !frame; k++) {
    const s = [1, 0.75, 0.55][k], hu = clamp(b.hl * 0.55 * s, 7.6, 17), hv = clamp(b.hw * 0.5 * s, 5.4, 11), at = find(c, v, hu + 1, hv + 1, rnd, { tries: 70, angs: [0, Math.PI, ...(b.hw > 14 ? [Math.PI / 2] : [])], score: (x, z) => Math.hypot(x - m.x, z - m.z), slope: 1.6 });
    if (at) { building(Frame.at(c, at), hu, hv, A < 900 ? 2 : 3 + Math.floor(rnd() * 3), rnd); frame = true; }
  }
  if (A > 3200) { const r = clamp(m.r * 0.5, 8, 17), at = find(c, v, r + 2, r * 0.72 + 2, rnd, { tries: 70, slope: 1.6 }); if (at) hole(c, Frame.at(c, at), r, r * 0.72, clamp(r * 0.24, 2.2, 3.6)); }
  if (A > 2300 && !c.md.structures.some((s) => s.kind === 'crane' && pointInRing(s.x, s.z, v.outer))) {
    const at = find(c, v, 2.6, 2.6, rnd, { tries: 50, gap: 2, score: (x, z) => Math.hypot(x - m.x, z - m.z), slope: 1.2 });
    if (at) { c.used.push(at); c.md.structures.push({ x: at.x, z: at.z, kind: 'crane', height: 30 + rnd() * 18, radius: 0, made: true }); }
  }
  type Bit = [hu: number, hv: number, make: (f: Frame) => void, most: number];
  const bits: Bit[] = [
    [4.6, 4.6, (f) => heap(f, 3 + rnd() * 1.5, 1.3 + rnd() * 0.9), 5], [3, 1.6, pipes, 3], [3.6, 2.2, (f) => girders(f, rnd), 3], [4, 1.8, culvert, 2], [4.4, 2, digger, 2], [3.2, 1.6, (f) => cabins(f, rnd), 2], [3, 1.5, ply, 3], [1.6, 1.2, (f) => bags(f, rnd), 3],
  ];
  const want = clamp(Math.round(A / 190), 2, 20), had = bits.map(() => 0);
  for (let k = 0, i = 0; k < want * 2 && i < want; k++) {
    const q = k < bits.length ? (k + (seed & 3)) % bits.length : Math.floor(rnd() * bits.length), [hu, hv, make, most] = bits[q];
    if (had[q] >= most) continue;
    const at = find(c, v, hu, hv, rnd, { tries: 26, gap: 1.6, slope: 1.1, road: 0.8 });
    if (at) { const f = Frame.at(c, at); make(f); f.keep(hu, hv, 'building site'); had[q]++; i++; }
  }
  if (c.used.length > n0) { hoarding(c, v, rnd, Math.floor(rnd() * 8)); count(c, 'building sites'); }
}

/** a concrete frame: floors on columns, a ramp up one side from each to the next, the top storey only bones */
function building(f: Frame, hu: number, hv: number, floors: number, rnd: () => number) {
  const { P, D } = f.k, H = 3.4, ramp = 2.9, L = hu - 2.4, vr = hv - ramp, T = 0.26, k = f.k;
  const slab = (u0: number, u1: number, v0: number, v1: number, h: number) => { f.box(P, (u0 + u1) / 2, h - T / 2, (v0 + v1) / 2, u1 - u0, T, v1 - v0, CONC); f.surf(u0, u1, v0, v1, () => h, 'unfinished floor', { deck: true, under: T }); };
  const nu = Math.max(2, Math.round((hu * 2) / 5.4)), nv = Math.max(1, Math.round((vr + hv) / 5));
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const u = -hu + 0.35 + ((2 * hu - 0.7) * i) / nu, w = -hv + 0.35 + ((vr + hv - 0.7) * j) / nv, bare = (i + j) % 3 === 0 ? 0 : 2.4, h = (floors - 1) * H + bare;
    f.box(P, u, h / 2 - 0.4, w, 0.42, h + 0.8, 0.42, CONC2); f.solid(u, w, 0.22, 0.22, h, 'column');
    for (const [a, b] of [[-0.12, -0.12], [0.12, -0.12], [0.12, 0.12], [-0.12, 0.12]]) f.bar(D, [u + a, h, w + b], [u + a * 1.2, h + 0.8 + (a > 0 ? 0.2 : 0), w + b * 1.2], 0.018, RUST, 3);
  }
  for (let q = 1; q < floors; q++) {
    const h = q * H, last = q === floors - 1, cut = last ? hu * (0.1 + rnd() * 0.5) : hu;
    slab(-hu, cut, -hv, vr, h); slab(L, hu, vr, hv, h); if (cut < L) slab(cut, hu, vr - 2.2, vr, h);
    if (!last) slab(-hu, -L, vr, hv, h);
    f.surf(-L, L, vr + 0.12, hv - 0.12, (u) => h - H + (H * (u + L)) / (2 * L), 'site ramp', { deck: q > 1, under: 0.2 });
    // the ramp: planks on a slope
    const a = f.p(-L, h - H, vr + 0.12), b = f.p(L, h, vr + 0.12), cc = f.p(L, h, hv - 0.12), d = f.p(-L, h - H, hv - 0.12), dn = (p: THREE.Vector3) => p.clone().setY(p.y - 0.16);
    P.quad(d, cc, b, a, WOOD); P.quad(dn(a), dn(b), dn(cc), dn(d), 0xb8845a); P.quad(a, b, dn(b), dn(a), 0xc89058); P.quad(dn(d), dn(cc), cc, d, 0xc89058);
    for (let t = 1; t < 12; t++) { const u = -L + (2 * L * t) / 12, y = h - H + (H * t) / 12; f.box(D, u, y + 0.012, (vr + hv) / 2, 0.07, 0.03, ramp - 0.3, 0xb8845a); }
    f.rail([-L, h - H + 0.05, hv - 0.12], [L, h + 0.05, hv - 0.12], 'site ramp', 'coping');
    // edges to grind, and a run of orange barrier along part of them
    f.rail([-hu, h + 0.04, -hv], [cut, h + 0.04, -hv], 'floor edge', 'coping'); f.rail([-hu, h + 0.04, -hv], [-hu, h + 0.04, vr], 'floor edge', 'coping');
    if (last) { f.rail([cut, h + 0.04, -hv], [cut, h + 0.04, Math.min(vr, cut < L ? vr - 2.2 : vr)], 'floor edge', 'coping'); } else f.rail([hu, h + 0.04, -hv], [hu, h + 0.04, hv], 'floor edge', 'coping');
    f.bareRail([-hu + 0.4, h + 1, -hv + 0.1], [-hu * 0.2, h + 1, -hv + 0.1], 'site barrier', ORANGE);
  }
  // the next floor's girders, bolted up already
  const top = (floors - 1) * H + 2.5, n = 3;
  for (let i = 0; i < n; i++) { const w = -hv + 0.35 + ((vr + hv - 0.7) * i) / (n - 1), a: [number, number, number] = [-hu + 0.35, top, w], b: [number, number, number] = [hu * (i === 1 ? 1.25 : 0.95), top, w]; ibeam(f, a, b, i === 1 ? YELLOW : RUST); f.rail([a[0], a[1] + 0.2, a[2]], [b[0], b[1] + 0.2, b[2]], 'girder'); }
  ibeam(f, [-hu * 0.45, top + 0.36, -hv - 1.2], [-hu * 0.45, top + 0.36, vr + 0.4], RUST); f.rail([-hu * 0.45, top + 0.56, -hv - 1.2], [-hu * 0.45, top + 0.56, vr + 0.4], 'girder');
  k.crew.still('stand', Math.floor(rnd() * 4), f.p(-hu * 0.5, H, 0), rnd() * 6, (t) => [0, Math.sin(t * 0.5) * 0.5]);
  f.keep(hu + 0.6, hv + 0.6, 'building site');
  count(k, 'unfinished buildings');
}
/** an I beam from a to b, laid level */
function ibeam(f: Frame, a: [number, number, number], b: [number, number, number], hex: number) {
  const du = b[0] - a[0], dv = b[2] - a[2], L = Math.hypot(du, dv), t = Math.atan2(dv, du), u = (a[0] + b[0]) / 2, w = (a[2] + b[2]) / 2, P = f.k.P;
  f.box(P, u, a[1] + 0.16, w, L, 0.05, 0.28, hex, t); f.box(P, u, a[1] - 0.16, w, L, 0.05, 0.28, hex, t); f.box(P, u, a[1], w, L, 0.3, 0.05, hex, t);
}

function hole(c: Ctx, f: Frame, hu: number, hv: number, D: number) {
  const o = f.rect(-hu, hu, -hv, hv), ring = ringArea(o) < 0 ? f.ring([-hu, hv, hu, hv, hu, -hv, -hu, -hv]) : o, bank = D * 1.7;
  const pit = new Pit((x, z) => c.world.terrain.at(x, z), ring, () => D, 0, bank, 'dug-out');
  dig(c, pit, () => DIRT, 1.1);
  c.ink.push({ t: 'line', pts: ring, w: 1.6, col: '#b98a5c', closed: true });
  // footings, and a plank across the corner
  const g = c.world.terrainAt(f.x, f.z) - f.base;
  for (const s of [-0.4, 0, 0.4]) { f.box(c.P, s * hu, g + 0.18, 0, 0.7, 0.5, hv * 0.8, CONC2); f.solid(s * hu, 0, 0.35, hv * 0.4, g + 0.43, 'footing'); f.rail([s * hu, g + 0.48, -hv * 0.4], [s * hu, g + 0.48, hv * 0.4], 'footing', 'coping'); }
  count(c, 'diggings');
}

export function heap(f: Frame, r: number, H: number) {
  const y = (u: number, w: number) => { const d = Math.min(1, Math.hypot(u, w) / r), k = 1 - d * d; return H * k * k * (3 - 2 * k) * 0.6 + H * 0.4 * k * k; }, n = 14, rings = [0, 0.25, 0.5, 0.75, 1];
  const at = (q: number, i: number) => { const a = (i / n) * TAU, u = Math.cos(a) * r * q, w = Math.sin(a) * r * q, p = f.p(u, 0, w); p.y = (q === 1 ? f.k.world.terrainAt(p.x, p.z) - 0.03 : f.base + y(u, w)); return p; };
  const nor = (p: THREE.Vector3) => { const dx = p.x - f.x, dz = p.z - f.z, u = dx * f.c + dz * f.s, w = -dx * f.s + dz * f.c, e = 0.1, a = (y(u - e, w) - y(u + e, w)) / 0.2, b = (y(u, w - e) - y(u, w + e)) / 0.2; return new THREE.Vector3(a * f.c - b * f.s, 1, a * f.s + b * f.c).normalize(); };
  for (let k = 0; k < 4; k++) for (let i = 0; i < n; i++) { const a = at(rings[k], i), b = at(rings[k + 1], i), c = at(rings[k + 1], i + 1), d = at(rings[k], i + 1), hex = EARTH; f.k.P.smooth(a, c, b, nor(a), nor(c), nor(b), hex); if (k) f.k.P.smooth(a, d, c, nor(a), nor(d), nor(c), hex); }
  f.surf(-r, r, -r, r, (u, w) => (u * u + w * w < r * r ? y(u, w) : -Infinity), 'heap of earth');
  count(f.k, 'heaps of earth');
}
function pipes(f: Frame) {
  const r = 0.5, L = 5; for (const [row, w] of [[0, -1], [0, 0], [0, 1], [1, -0.5], [1, 0.5], [2, 0]]) { const h = r + row * r * 1.74; f.geo(f.k.P, new THREE.CylinderGeometry(r, r, L, 10, 1, true).rotateZ(Math.PI / 2), CONC, 0, h, w); for (const s of [-1, 1]) { f.geo(f.k.D, new THREE.RingGeometry(r * 0.78, r, 10).rotateY((s * Math.PI) / 2), CREAM, (s * L) / 2, h, w); f.geo(f.k.D, new THREE.CircleGeometry(r * 0.78, 10).rotateY((s * Math.PI) / 2), DARK, s * (L / 2 - 0.02), h, w); } }
  f.surf(-L / 2, L / 2, -1.5, 1.5, (_u, w) => clamp(2.75 - Math.abs(w) * 1.5, 0.55, 2.72), 'stack of pipes'); f.rail([-L / 2, 2.8, 0], [L / 2, 2.8, 0], 'pipe'); for (const s of [-1, 1]) f.rail([-L / 2, 1.05, s * 1.35], [L / 2, 1.05, s * 1.35], 'pipe', 'coping');
}
function girders(f: Frame, rnd: () => number) {
  for (let i = 0; i < 4; i++) ibeam(f, [-3.2 + rnd() * 0.5, 0.22 + (i > 2 ? 0.42 : 0), i > 2 ? -0.5 : -1.3 + i * 0.62], [3 - rnd() * 0.5, 0.22 + (i > 2 ? 0.42 : 0), i > 2 ? -0.5 : -1.3 + i * 0.62], RUST);
  f.solid(0, -0.7, 3, 0.8, 0.42, 'girders'); f.rail([-3, 0.85, -0.5], [2.8, 0.85, -0.5], 'girder');
  // one up on trestles
  for (const u of [-2.2, 2.2]) { for (const s of [-1, 1]) f.bar(f.k.P, [u, 0.55, 1.3], [u, -0.1, 1.3 + s * 0.45], 0.05, WOOD, 4); } ibeam(f, [-3.2, 0.72, 1.3], [3.2, 0.72, 1.3], YELLOW); f.rail([-3.2, 0.92, 1.3], [3.2, 0.92, 1.3], 'girder');
}
/** one big enough to skate through, and over */
function culvert(f: Frame) {
  const R = 1.55, L = 7, n = 12, a0 = -0.42, at = (r: number, i: number, u: number) => { const a = a0 + ((Math.PI - 2 * a0) * i) / n; return f.p(u, 0.68 + Math.sin(a) * r, Math.cos(a) * r); }, P = f.k.P;
  for (let i = 0; i < n; i++) { P.quad(at(R, i, -L / 2), at(R, i + 1, -L / 2), at(R, i + 1, L / 2), at(R, i, L / 2), CONC); P.quad(at(R - 0.16, i, L / 2), at(R - 0.16, i + 1, L / 2), at(R - 0.16, i + 1, -L / 2), at(R - 0.16, i, -L / 2), CONC2); for (const s of [-1, 1]) { const q = [at(R, i, (s * L) / 2), at(R, i + 1, (s * L) / 2), at(R - 0.16, i + 1, (s * L) / 2), at(R - 0.16, i, (s * L) / 2)]; if (s < 0) q.reverse(); P.quad(q[0], q[1], q[2], q[3], CREAM); } }
  for (const s of [-1, 1]) f.surf(-L / 2, L / 2, s > 0 ? R - 0.22 : -R, s > 0 ? R : -R + 0.22, () => 1.2, 'big pipe');
  f.surf(-L / 2, L / 2, -R, R, (_u, w) => 0.68 + Math.sqrt(Math.max(0.05, R * R - w * w)), 'big pipe', { deck: true, under: 0.2 });
  f.rail([-L / 2, 0.68 + R + 0.05, 0], [L / 2, 0.68 + R + 0.05, 0], 'big pipe');
  count(f.k, 'pipes to skate through');
}
export function digger(f: Frame) {
  const P = f.k.P; for (const s of [-1, 1]) { f.box(P, -1.6, 0.42, s * 1.05, 3.4, 0.8, 0.55, INKY); f.solid(-1.6, s * 1.05, 1.7, 0.28, 0.82, 'digger'); }
  f.box(P, -1.7, 1.45, 0, 2.9, 1.1, 2, YELLOW); f.box(P, -0.9, 2.45, -0.4, 1.3, 1.2, 1.1, YELLOW); f.box(P, -0.86, 2.5, -0.4, 1.34, 0.75, 1.14, 0x5a7ab8); f.box(P, -2.9, 1.4, 0, 0.5, 0.9, 2.05, 0xe0a020);
  f.solid(-1.7, 0, 1.45, 1, 2, 'digger'); f.solid(-0.9, -0.4, 0.65, 0.55, 3.05, 'digger');
  const arm: [number, number, number][] = [[-0.2, 1.7, 0.45], [2, 3.5, 0.45], [3.6, 2.1, 0.45], [3.3, 0.75, 0.45]]; for (let i = 0; i < 3; i++) f.bar(P, arm[i], arm[i + 1], 0.17 - i * 0.02, YELLOW, 4);
  f.bar(P, [0.6, 1.6, 0.45], [1.7, 3, 0.45], 0.06, STEEL, 4); f.box(P, 3.1, 0.4, 0.45, 0.75, 0.7, 0.95, INKY); f.solid(3.1, 0.45, 0.4, 0.5, 0.75, 'digger'); for (const q of [-0.3, 0, 0.3]) f.box(f.k.D, 2.7, 0.1, 0.45 + q, 0.22, 0.12, 0.1, STEEL);
  f.rail([-0.2, 1.92, 0.45], [2, 3.72, 0.45], 'digger arm', 'coping'); f.rail([-3.1, 2.05, 1], [-0.3, 2.05, 1], 'digger', 'coping');
  count(f.k, 'diggers');
}
function cabins(f: Frame, rnd: () => number) {
  const n = rnd() < 0.5 ? 1 : 2, hex = PAL[Math.floor(rnd() * 8)];
  for (let i = 0; i < n; i++) { const u = i ? 0.35 : 0, y = i * 2.65; f.box(f.k.P, u, y + 1.32, 0, 5.8, 2.6, 2.45, i ? CREAM : hex); f.box(f.k.P, u, y + 2.62, 0, 5.95, 0.12, 2.6, i ? hex : CREAM); for (const s of [-1, 1]) { f.box(f.k.D, u + 1.6, y + 1.6, s * 1.235, 1.3, 0.8, 0.03, 0x5a7ab8); f.box(f.k.D, u - 0.4, y + 1.6, s * 1.235, 1.3, 0.8, 0.03, 0x5a7ab8); f.box(f.k.D, u - 2.1, y + 1.1, s * 1.235, 0.85, 1.95, 0.03, INKY); } }
  f.solid(0.1, 0, 2.95, 1.24, n * 2.65 + 0.03, 'site cabin'); for (const s of [-1, 1]) f.rail([-2.7, n * 2.65 + 0.07, s * 1.28], [3, n * 2.65 + 0.07, s * 1.28], 'site cabin', 'coping');
}
/** a sheet of ply propped on a pallet: somebody's kicker */
function ply(f: Frame) {
  const H = 0.75, L = 2.5, P = f.k.P; for (let i = 0; i < 4; i++) f.box(P, 1.7, 0.09 + i * 0.18, 0, 1.2, 0.13, 1.9, i % 2 ? WOOD : 0xc89058);
  const a = f.p(-L + 1.1, 0.01, -1), b = f.p(1.1, H, -1), c = f.p(1.1, H, 1), d = f.p(-L + 1.1, 0.01, 1); f.sheet(P, d, c, b, a, 0xf0c890, 0xc89058);
  f.surf(-L + 1.1, 1.1, -1, 1, (u) => (H * (u + L - 1.1)) / L, 'ply kicker'); f.solid(1.7, 0, 0.6, 0.95, 0.73, 'pallets');
}
function bags(f: Frame, rnd: () => number) {
  for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - r; i++) for (const w of [-0.4, 0.4]) f.box(f.k.P, (i - (3 - r) / 2) * 0.72, 0.13 + r * 0.25, w, 0.68, 0.24, 0.72, r % 2 ? CREAM : 0xe8d8c0, (rnd() - 0.5) * 0.12);
  f.solid(0, 0, 1.4, 0.76, 0.75, 'cement bags'); f.rail([-0.9, 0.79, 0.76], [0.9, 0.79, 0.76], 'cement bags', 'coping');
}
/** panels round the edge, a gap every so often */
function hoarding(c: Ctx, v: Venue, rnd: () => number, tint: number) {
  const o = v.outer, m = o.length, H = 2.1, w = 2.6, way = ringArea(o) > 0 ? 1 : -1; let k = Math.floor(rnd() * 8);
  for (let i = 0; i < m; i += 2) {
    const ax = o[i], az = o[i + 1], bx = o[(i + 2) % m], bz = o[(i + 3) % m], L = Math.hypot(bx - ax, bz - az), n = Math.floor((L - 0.4) / w), dx = (bx - ax) / L, dz = (bz - az) / L, off = (L - n * w) / 2;
    for (let q = 0; q < n; q++, k++) {
      if (k % 9 > 5 || (n < 3 && k % 2)) continue;
      const t = off + (q + 0.5) * w, x = ax + dx * t - dz * way * 0.4, z = az + dz * t + dx * way * 0.4, s = { x, z, ang: Math.atan2(dz, dx), hu: w / 2, hv: 0.16 }, base = stands(c, null, s, { road: 0.9, gap: 0, slope: 0.7, own: [] });
      if (base === null) continue;
      const f = new Frame(c, x, z, s.ang, base), hex = PAL[(tint + (Math.floor(k / 9) % 2) * 2) % 8];
      f.box(c.P, 0, H / 2 - 0.2, 0, w - 0.05, H + 0.4, 0.07, hex); f.box(c.D, 0, H * 0.62, 0, w - 0.05, 0.34, 0.085, CREAM); f.solid(0, 0, w / 2, 0.06, H, 'hoarding'); f.rail([-w / 2, H + 0.04, 0], [w / 2, H + 0.04, 0], 'hoarding', 'coping');
    }
  }
}
