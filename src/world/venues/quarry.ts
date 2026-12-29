import * as THREE from 'three';
import { bounds, pointInRing, minRect, type Pts } from '../../geo/geom';
import type { Feat } from '../../geo/features';
import { Rail, type Surface } from '../collision';
import { Pit } from '../pits';
import { clamp, mulberry32 } from '../../core/math';
import { V, along, at01, feats, inside, lengthOf } from './common';
import { CREAM, DARK, INKY, count, dig, find, Frame, type Ctx } from './kit';
import { digger, heap } from './sites';
import { pathOf } from './fleet';

// Quarries and open mines: the hillside cut into square benches, one above another (a flat one gets
// a stepped pit instead), sawn blocks stacked about, spoil to ride, and dump trucks on the haul roads.

/** [bench, its face, its edge, the ground's colour] by what comes out of it */
const ROCK: Record<string, [number, number, number, string]> = { marble: [0xf6f2fb, 0xdcd4ec, 0xffffff, '#ece6f4'], lime: [0xf0e0b8, 0xdcc48c, 0xfff2d0, '#e6d4a4'], sand: [0xf2c878, 0xdca650, 0xffe0a0, '#ecc27c'], red: [0xe08a5c, 0xc46a42, 0xf4a878, '#d48a62'], grey: [0xb8b0c8, 0x9c92b4, 0xd0c8de, '#aaa2ba'] };
/** (the hills over Carrara are marble, whether or not the map says so) */
const marble = (c: Ctx) => { const { lat0, lon0 } = c.md.proj; return lat0 > 43.95 && lat0 < 44.2 && lon0 > 10 && lon0 < 10.4; };
const rockOf = (c: Ctx, f: Feat) => ROCK[/marble|marmo/i.test(`${f.sub} ${f.name ?? ''}`) || marble(c) ? 'marble' : /lime|chalk|dolomit|calc/i.test(f.sub) ? 'lime' : /sand|gravel|clay/i.test(f.sub) ? 'sand' : /iron|copper|bauxit|laterit/i.test(f.sub) ? 'red' : /granit|basalt|coal|slate|aggregate|stone/i.test(f.sub) ? 'grey' : ['lime', 'grey', 'sand', 'red'][Math.floor(at01(Math.round(c.md.proj.lat0 * 9), Math.round(c.md.proj.lon0 * 9)) * 4)]];

export function* quarries(c: Ctx, seed: number): Generator<void> {
  let cells = 15000;
  for (const f of feats(c, 'quarry').sort((a, b) => b.area - a.area).slice(0, 10)) {
    if (f.area < 900) continue; const k = rockOf(c, f), rnd = mulberry32(seed ^ Math.round(f.x * 5 + f.z));
    c.ink.push({ t: 'poly', outer: f.pts, holes: f.holes, fill: k[3] });
    let lo = Infinity, hi = -Infinity; for (let i = 0; i < f.pts.length; i += 2) { const y = c.world.terrainAt(f.pts[i], f.pts[i + 1]); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    if (hi - lo > 12) { const n = yield* benches(c, f, k, Math.max(1500, Math.min(cells, 9000))); cells -= n; } else pit(c, f, k, rnd);
    yield; fittings(c, f, k, rnd); count(c, 'quarries'); yield;
  }
}

/** the slope turned into steps of level bench and sheer face, a square at a time */
function* benches(c: Ctx, f: Feat, k: (typeof ROCK)[string], most: number): Generator<void, number> {
  const b = bounds(f.pts), W = c.world, S = Math.max(5, Math.sqrt(((b.maxX - b.minX) * (b.maxZ - b.minZ)) / most)), nx = Math.ceil((b.maxX - b.minX) / S), nz = Math.ceil((b.maxZ - b.minZ) / S), T = S > 7 ? 6 : 4.6, H = new Float32Array(nx * nz).fill(-Infinity), X = (i: number) => b.minX + i * S, Z = (j: number) => b.minZ + j * S; let made = 0;
  for (let j = 0; j < nz; j++) { if (j % 12 === 0) yield; for (let i = 0; i < nx; i++) {
    const x = X(i + 0.5), z = Z(j + 0.5); if (!inside(c, x, z, S + 2) || !pointInRing(x, z, f.pts) || f.holes.some((h) => pointInRing(x, z, h)) || c.roads.clearance(x, z, true) < S * 0.75 + 1) continue;
    const e = [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]].map(([u, v]) => W.terrainAt(X(i + u), Z(j + v))), hi = Math.max(...e), lo = Math.min(...e); if (hi - lo < 1.5 || W.groundAt(x, z) - e[4] > 0.3 || !isNaN(W.waterAt(x, z))) continue;
    H[j * nx + i] = Math.ceil((hi + 0.1) / T) * T; made++;
  } }
  const get = (i: number, j: number) => (i < 0 || j < 0 || i >= nx || j >= nz ? -Infinity : H[j * nx + i]); let rails = 0;
  // the tops run together along a row; faces drop to the next one down, or into the hill
  for (let j = 0; j < nz; j++) { if (j % 8 === 0) yield; for (let i = 0; i < nx; i++) {
    const h = get(i, j); if (h === -Infinity) continue;
    if (get(i - 1, j) !== h) { let e = i; while (get(e + 1, j) === h) e++; c.P.quad(V(X(i), h, Z(j + 1)), V(X(e + 1), h, Z(j + 1)), V(X(e + 1), h, Z(j)), V(X(i), h, Z(j)), Math.round(h / T) % 2 ? k[0] : k[2]); }
  } }
  const side = (di: number, dj: number) => {
    const along1 = dj ? nx : nz, across = dj ? nz : nx;
    for (let q = 0; q < across; q++) { let s = -1, sh = 0, sl = 0; for (let p = 0; p <= along1; p++) {
      const i = dj ? p : q, j = dj ? q : p, h = p < along1 ? get(i, j) : -Infinity, o = get(i + di, j + dj), x0 = X(i + (di > 0 ? 1 : 0)), z0 = Z(j + (dj > 0 ? 1 : 0)), low = h === -Infinity ? 0 : o !== -Infinity ? o : Math.min(W.terrainAt(x0, z0), W.terrainAt(x0 + (dj ? S : 0), z0 + (dj ? 0 : S))) - 0.5, need = h !== -Infinity && low < h - 0.05;
      if (s >= 0 && (!need || h !== sh || Math.abs(low - sl) > 0.01)) {
        const i0 = dj ? s : q, j0 = dj ? q : s, ax = X(i0 + (di > 0 ? 1 : 0)), az = Z(j0 + (dj > 0 ? 1 : 0)), L = (p - s) * S, bx = ax + (dj ? L : 0), bz = az + (dj ? 0 : L), A = V(ax, sl, az), B = V(bx, sl, bz), C = V(bx, sh, bz), E = V(ax, sh, az);
        if ((dj > 0) || (di < 0)) c.P.quad(A, B, C, E, k[1]); else c.P.quad(B, A, E, C, k[1]);
        // (sawn: a line of drill marks along the bottom, and a lighter lip)
        if (sh - sl > 2) { const n = V(di * 0.03, 0, dj * 0.03); c.D.bar(E.clone().add(n).setY(sh - 0.12), C.clone().add(n).setY(sh - 0.12), 0.1, k[2], 4); }
        if (rails < 900 && L > 4) { rails++; W.addRail(new Rail(V(ax, sh + 0.04, az), V(bx, sh + 0.04, bz), 'quarry bench', 'coping')); } s = -1;
      }
      if (need && s < 0) { s = p; sh = h; sl = low; }
    } }
  };
  side(0, 1); yield; side(0, -1); yield; side(1, 0); yield; side(-1, 0);
  W.add({ minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ, name: 'quarry bench', height: (x: number, z: number) => { const h = get(Math.floor((x - b.minX) / S), Math.floor((z - b.minZ) / S)); return h; } } as Surface);
  count(c, 'quarry benches', made); return made;
}

/** a hole going down in steps, where the ground's flat */
function pit(c: Ctx, f: Feat, k: (typeof ROCK)[string], rnd: () => number) {
  const v = { kind: 'site' as const, outer: f.pts, holes: f.holes } as Parameters<typeof find>[1];
  for (const s of [0.62, 0.45, 0.3]) {
    const m = minRect(f.pts), hu = Math.min(m.hl * s, 52), hv = Math.min(m.hw * s, 40); if (hv < 9) return; const at = find(c, v, hu + 2, hv + 2, rnd, { tries: 30, slope: 4, road: 2 }); if (!at) continue;
    const g = Frame.at(c, at), n = clamp(Math.floor(hv / 7), 1, 4), ring: number[] = []; for (let i = 0; i < 28; i++) { const a = (i / 28) * Math.PI * 2, q = 0.9 + 0.1 * at01(i, f.x); ring.push(Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.7 * hu * q, Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.7 * hv * q); }
    const o = g.ring(ring), step = 2.6, local = (x: number, z: number) => { const dx = x - g.x, dz = z - g.z, u = (dx * g.c + dz * g.s) / hu, w = (-dx * g.s + dz * g.c) / hv; return (1 - Math.max(Math.abs(u), Math.abs(w), Math.hypot(u, w) * 0.86)) * hv; };
    // (each step's edge is a short steep bank, so that it can be ridden)
    const deep = (x: number, z: number) => { const d = clamp(local(x, z), 0, n * 7), q = Math.floor(d / 7), r = d - q * 7; return step * (q + clamp(r / 2.2, 0, 1)) + 0.4; };
    dig(c, new Pit((x, z) => c.world.terrain.at(x, z), o, deep, 0, 0.6, 'quarry pit'), (_b, _i, x, z) => { const d = clamp(local(x, z), 0, n * 7), r = d % 7; return r < 2.2 ? k[1] : Math.floor(d / 7) % 2 ? k[2] : k[0]; }, Math.max(1.1, hv / 26), { hex: k[2], name: 'quarry edge' });
    count(c, 'quarry pits'); return;
  }
}

function fittings(c: Ctx, f: Feat, k: (typeof ROCK)[string], rnd: () => number) {
  const v = { kind: 'site' as const, outer: f.pts, holes: f.holes } as Parameters<typeof find>[1], n = clamp(Math.round(f.area / 5000), 2, 12);
  for (let i = 0; i < n; i++) {
    const t = i % 4, at = find(c, v, t === 1 ? 5.5 : 4.4, t === 1 ? 5.5 : 3, rnd, { tries: 30, gap: 2, slope: 2.2, road: 0.8 }); if (!at) continue; const g = Frame.at(c, at);
    if (t === 1) heap(g, 5, 2.6 + rnd()); else if (t === 3) digger(g); else for (let u = 0; u < 3; u++) for (let w = 0; w < 2; w++) { const h = u === 1 ? 2 : 1; for (let y = 0; y < h; y++) g.box(c.P, -2.8 + u * 2.8, 0.75 + y * 1.5, -1.3 + w * 2.6, 2.5, 1.46, 2.3, (u + w + y) % 2 ? k[0] : k[2]); g.solid(-2.8 + u * 2.8, -1.3 + w * 2.6, 1.25, 1.15, h * 1.5, 'cut block'); for (const s of [-1, 1]) g.rail([-4.05 + u * 2.8, h * 1.5 + 0.04, -1.3 + w * 2.6 + s * 1.15], [-1.55 + u * 2.8, h * 1.5 + 0.04, -1.3 + w * 2.6 + s * 1.15], 'cut block', 'coping'); }
    g.keep(at.hu, at.hv, 'quarry');
  }
  // trucks, up and down whatever roads there are in it
  c.fleet.kind('dump truck', { name: 'dump truck', body: { wid: 3.6, len: 7.6, high: 3.3 }, tops: [{ x: 0, z: -0.9, hx: 1.6, hz: 2.4, h: 3, under: 2 }], paint(q) { q.box(3, 0.7, 7, 0, 1.4, 0, INKY); q.box(3.4, 1.7, 5, 0, 2.5, -0.9, 0xffc628); q.box(2.9, 0.4, 4.4, 0, 3.2, -0.9, k[1]); q.box(3.5, 0.3, 1.6, 0, 3.5, 2.2, 0xffc628); q.box(1.5, 1.4, 1.5, -0.7, 2.5, 2.8, CREAM); q.box(1.3, 0.6, 0.08, -0.7, 2.8, 3.58, 0x2f8cf0); for (const x of [-1.45, 1.45]) for (const z of [-2.1, 2.2]) { q.geo(new THREE.CylinderGeometry(1.05, 1.05, 0.9, 14).rotateZ(Math.PI / 2), DARK, new THREE.Matrix4().setPosition(x, 1.05, z)); q.geo(new THREE.CylinderGeometry(0.5, 0.5, 0.94, 10).rotateZ(Math.PI / 2), 0xffc628, new THREE.Matrix4().setPosition(x, 1.05, z)); } } });
  let trucks = 0;
  for (const r of c.md.roads) { if (trucks > 4) break; if (r.bridge || !/track|service|unclassified|path/.test(r.cls)) continue; const run: Pts = []; for (let i = 0; i < r.pts.length; i += 2) if (pointInRing(r.pts[i], r.pts[i + 1], f.pts) && inside(c, r.pts[i], r.pts[i + 1], 8)) run.push(r.pts[i], r.pts[i + 1]); else if (run.length) break; if (run.length < 6 || lengthOf(run) < 70) continue; const q = along(run, 6, 1).map((p) => V(p.x, c.world.terrainAt(p.x, p.z) + 0.02, p.z)); c.fleet.run('dump truck', pathOf(q, (_i, bend) => (bend > 0.05 ? 3 : 6.5), { back: true }), rnd()); trucks++; }
  if (trucks) count(c, 'dump trucks', trucks);
}
