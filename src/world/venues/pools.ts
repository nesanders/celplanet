import * as THREE from 'three';
import type { Venue } from '../../geo/venues';
import { boxy, roomiest } from '../../geo/venues';
import { minRect, pointInRing, ringArea, type Pts } from '../../geo/geom';
import { Pit } from '../pits';
import { PHYS } from '../../config';
import { clamp, mulberry32 } from '../../core/math';
import { CREAM, PAL, STEEL, areaOf, count, dig, lay, stands, Frame, type Ctx } from './kit';
import { bowl, flip } from './skatepark';

// Swimming pools: tiled basins sunk into the ground, with loungers, umbrellas, a board and people
// in. About a third have been drained, and those are bowls.

export function pools(c: Ctx, list: Venue[], seedOf: (v: Venue) => number) {
  const dry = list.filter((v) => { const A = areaOf(v), b = minRect(v.outer); return A > 38 && A < 700 && b.hw > 2.4 && sits(c, v) === 'ground'; });
  // (one at least, if there's any that would do; never two next to each other in a row of three)
  const drained = new Set(dry.filter((v, i) => i === 0 ? dry.length < 3 || seedOf(v) % 2 === 0 : seedOf(v) % 3 === 0));
  if (!drained.size && dry.length) drained.add(dry[dry.length - 1]);
  for (const v of list) {
    const s = sits(c, v); if (!s) continue;
    if (s === 'roof') roofPool(c, v, seedOf(v)); else if (drained.has(v)) drainedPool(c, v, seedOf(v)); else pool(c, v, seedOf(v));
  }
}

/** out on open, fairly level ground, or up on a flat roof */
function sits(c: Ctx, v: Venue): 'ground' | 'roof' | null {
  const o = v.outer, W = c.world, H = c.md.half - 12;
  if (areaOf(v) < 8) return null;
  let lo = Infinity, hi = -Infinity, up = 0, n = 0, tl = Infinity, th = -Infinity;
  const pt = (x: number, z: number) => { if (Math.abs(x) > H || Math.abs(z) > H) { up = NaN; return; } const t = W.terrainAt(x, z), g = W.groundAt(x, z); if (!isNaN(W.waterAt(x, z)) || W.pitAt(x, z, 0.5)) { up = NaN; return; } n++; if (g - t > 0.06) up++; lo = Math.min(lo, g); hi = Math.max(hi, g); tl = Math.min(tl, t); th = Math.max(th, t); };
  for (let i = 0; i < o.length; i += 2) { const j = (i + 2) % o.length; pt(o[i], o[i + 1]); pt((o[i] + o[j]) / 2, (o[i + 1] + o[j + 1]) / 2); }
  const m = roomiest(o); pt(m.x, m.z);
  if (!up && n) return isNaN(up) || th - tl > 1 || v.roof ? null : 'ground';
  return up === n && hi - lo < 0.25 && lo - tl > 2.2 && lo - tl < 120 ? 'roof' : null;
}

const wind = (o: Pts) => (ringArea(o) < 0 ? flip(o) : o);
const TILES = [[0x2fb4ee, 0xfff6e0], [0x24c8bc, 0x2f7ad8], [0x3a6ad8, 0xfff6e0], [0xff7ac0, 0xfff6e0]];

function drainedPool(c: Ctx, v: Venue, seed: number) {
  const b = minRect(v.outer), way = seed & 1 ? 0 : Math.PI, deep = clamp(b.hw * 0.62, 1.3, 2.5), f = new Frame(c, b.cx, b.cz, b.ang + way, c.world.terrainAt(b.cx, b.cz)), t = TILES[seed % 4][0];
  bowl(c, f, wind(v.outer), b.hl, b.hw, deep, clamp(deep * 0.55, 0.9, 1.3), t, { tile: t, name: 'drained pool', floor: 0xc8f0ec });
  deck(c, v, seed, true);
  count(c, 'drained pools');
}

function pool(c: Ctx, v: Venue, seed: number) {
  const W = c.world, o = wind(v.outer), b = minRect(o), A = areaOf(v), T = TILES[seed % 4], rnd = mulberry32(seed ^ 0x9e37);
  let lip = Infinity; for (let i = 0; i < o.length; i += 2) lip = Math.min(lip, W.terrain.at(o[i], o[i + 1]));
  const y = lip - 0.24, pit = new Pit((x, z) => W.terrain.at(x, z), o, () => 1.7, 0, 0.16, 'pool', y);
  dig(c, pit, (band, i) => (band ? 0xa8f0f0 : T[i % 2]), 1.6, { hex: CREAM, name: 'pool edge' });
  lay(o, () => y, (p) => c.A.flat(p, 5));
  deck(c, v, seed, false);
  const f = new Frame(c, b.cx, b.cz, b.ang, y), big = A > 240 && boxy(o) > 0.86 && b.hl > 9;
  if (big) {
    // lanes
    const n = Math.max(2, Math.floor((b.hw * 2) / 2.5));
    for (let i = 1; i < n; i++) { const w = -b.hw + (2 * b.hw * i) / n, L = b.hl - 0.3; for (let u = -L, k = 0; u < L - 0.1; u += 2.5, k++) f.bar(c.D, [u, 0.02, w], [Math.min(L, u + 2.5), 0.02, w], 0.06, k % 2 ? CREAM : PAL[i % 2], 4); }
  }
  // a board over the deep end that throws you the length of it
  if (b.hl > 5.5 && b.hw > 2.6) for (const s of seed & 2 ? [1, -1] : [-1, 1]) {
    const q = new Frame(c, b.cx, b.cz, b.ang + (s > 0 ? Math.PI : 0), 0), e = q.p(-b.hl - 1.5, 0, 0), base = stands(c, null, { x: e.x, z: e.z, ang: q.ang, hu: 1.1, hv: 0.5 }, { gap: 0.2, slope: 0.6, road: 0.2 });
    if (base === null || W.pitAt(e.x, e.z, 0.2) || !W.pitAt(q.p(-b.hl + 1.2, 0, 0).x, q.p(-b.hl + 1.2, 0, 0).z)) continue;
    const g = Frame.at(c, { x: e.x, z: e.z, ang: q.ang, hu: 1.1, hv: 0.5, base }), H = 0.62, vy = 10.5, G = PHYS.gravity, fly = (vy + Math.sqrt(vy * vy + 2 * G * H)) / G;
    g.box(c.P, -0.2, H * 0.5 - 0.1, 0, 1.3, H + 0.1, 0.42, STEEL); g.box(c.P, 0.95, H, 0, 3.9, 0.08, 0.5, 0x2fb4ee); g.box(c.D, 2.7, H + 0.045, 0, 0.5, 0.02, 0.5, CREAM);
    g.surf(-1, 2.9, -0.27, 0.27, () => H + 0.04, 'diving board', { deck: true, under: 0.1 }); g.solid(-0.2, 0, 0.62, 0.2, H, 'diving board');
    for (const w of [-0.3, 0.3]) { g.bar(c.P, [-1, -0.2, w], [-0.95, H + 0.8, w], 0.035, STEEL, 5); g.bar(c.P, [-0.95, H + 0.8, w], [0.3, H + 0.8, w], 0.035, STEEL, 5); }
    const p = g.p(1.8, H + 0.05, 0); c.pads.push({ x: p.x, z: p.z, y: p.y, yaw: Math.atan2(g.c, g.s), vy, r: 0.75, base: p.y - 0.05, cd: 0, h: clamp((b.hl * 2 + 2.6) / fly, 3, 22) });
    count(c, 'diving boards'); break;
  }
  const n = clamp(Math.round(A / 55), 1, 6);
  for (let k = 0, i = 0; k < 40 && i < n; k++) { const q = f.p((rnd() * 2 - 1) * (b.hl - 1), 0, (rnd() * 2 - 1) * (b.hw - 1)); if (!pointInRing(q.x, q.z, o) || !pit.aim(q.x, q.z, 0) || pit.edge < 0.75) continue; i++; const late = rnd() * 6; c.crew.still('swim', Math.floor(rnd() * 4), q.setY(y - 0.12), rnd() * 6, (t) => [Math.sin(t * 1.5 + late) * 0.05, Math.sin(t * 0.4 + late) * 0.7]); }
  count(c, 'swimming pools');
}

/** paving round the edge, and somewhere to lie in the sun */
function deck(c: Ctx, v: Venue, seed: number, dry: boolean) {
  const o = v.outer, m = o.length, rnd = mulberry32(seed ^ 0x51), shade = Math.floor(rnd() * 8), way = ringArea(o) > 0 ? 1 : -1;
  c.ink.push({ t: 'line', pts: o, w: 7.4, col: dry ? '#e6dccb' : '#f8ecd2', closed: true }, { t: 'line', pts: o, w: 7.4, col: 'rgba(120,90,140,0.10)', closed: true, dash: [0.08, 1.4] }, { t: 'line', pts: o, w: 1.1, col: '#fffdf4', closed: true });
  let run = 1, k = 0; const top = clamp(Math.round(areaOf(v) / 22), 3, 14);
  for (let i = 0; i < m && k < top; i += 2) {
    const ax = o[i], az = o[i + 1], bx = o[(i + 2) % m], bz = o[(i + 3) % m], L = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / L, dz = (bz - az) / L, nx = dz * way, nz = -dx * way;
    for (; run < L && k < top; run += 2.5) {
      const x = ax + dx * run + nx * 2.3, z = az + dz * run + nz * 2.3, s = { x, z, ang: Math.atan2(-nz, -nx), hu: 1, hv: 0.45 }, base = rnd() < 0.2 ? null : stands(c, null, s, { gap: 0.45, slope: 0.5, road: 0.3 });
      if (base === null) continue;
      const f = Frame.at(c, { ...s, base }), hex = PAL[(shade + (k % 2) * 3) % 8];
      f.box(c.P, 0.25, 0.3, 0, 1.35, 0.09, 0.62, hex); f.sheet(c.P, f.p(-0.42, 0.32, -0.31), f.p(-0.42, 0.32, 0.31), f.p(-0.95, 0.72, 0.31), f.p(-0.95, 0.72, -0.31), hex);
      for (const u of [-0.35, 0.8]) for (const w of [-0.26, 0.26]) f.bar(c.D, [u, -0.05, w], [u, 0.28, w], 0.025, STEEL, 4);
      f.solid(0, 0, 0.95, 0.31, 0.35, 'sun lounger'); f.rail([-0.4, 0.36, 0.31], [0.92, 0.36, 0.31], 'sun lounger', 'coping');
      if (!dry && rnd() < 0.45) c.crew.still('lie', Math.floor(rnd() * 4), f.p(0.1, 0.27, 0), Math.atan2(f.c, f.s));
      if (k % 3 === 0) umbrella(f, -0.7, 0.95, PAL[(shade + k) % 8]);
      k++;
    }
    run -= L; if (run < 0) run = 0;
  }
}
export function umbrella(f: Frame, u: number, w: number, hex: number) {
  const { P, D } = f.k; f.bar(D, [u, -0.1, w], [u, 2.35, w], 0.035, CREAM, 5); f.solid(u, w, 0.07, 0.07, 2.3, 'umbrella');
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, b = ((i + 1) / 8) * Math.PI * 2, t = f.p(u, 2.5, w), p = f.p(u + Math.cos(a) * 1.3, 2.05, w + Math.sin(a) * 1.3), q = f.p(u + Math.cos(b) * 1.3, 2.05, w + Math.sin(b) * 1.3); P.tri(t, q, p, i % 2 ? CREAM : hex); P.tri(t, p, q, i % 2 ? CREAM : hex); }
}

/** up on a roof there's no digging: a raised basin you can wade through */
function roofPool(c: Ctx, v: Venue, seed: number) {
  const o = wind(v.outer), m = roomiest(o), y = c.world.groundAt(m.x, m.z), T = TILES[seed % 4], H = 0.42;
  lay(o, () => y + H - 0.08, (p) => c.A.flat(p, 5));
  for (let i = 0; i < o.length; i += 2) {
    const j = (i + 2) % o.length, ax = o[i], az = o[i + 1], bx = o[j], bz = o[j + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue;
    const f = new Frame(c, (ax + bx) / 2, (az + bz) / 2, Math.atan2(bz - az, bx - ax), y); f.box(c.P, 0, H / 2 - 0.04, 0, L + 0.24, H - 0.06, 0.24, T[0]); f.box(c.P, 0, H, 0, L + 0.34, 0.08, 0.36, CREAM);
    if (L > 0.8) { f.solid(0, 0, L / 2, 0.15, H + 0.04, 'pool edge'); f.rail([-L / 2, H + 0.08, 0], [L / 2, H + 0.08, 0], 'pool edge', 'coping'); }
  }
  c.crew.still('swim', seed % 4, new THREE.Vector3(m.x, y + H - 0.2, m.z), seed % 6, (t) => [Math.sin(t * 1.4) * 0.05, Math.sin(t * 0.3)]);
  count(c, 'rooftop pools');
}
