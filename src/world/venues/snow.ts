import { fly } from '../flags';
import * as THREE from 'three';
import { minRect, offsetLine, pointInRing, type Pts } from '../../geo/geom';
import type { Feat } from '../../geo/features';
import { Rail, type Surface } from '../collision';
import { clamp, mulberry32 } from '../../core/math';
import { V, along, at01, clear, drum, feats, inside, lengthOf } from './common';
import { DARK, INKY, PAL, STEEL, count, Frame, type Ctx } from './kit';
import type { Paint } from '../paint';
import { LOOKS, figure } from './crew';
import { pathOf } from './fleet';

// The snow: runs marked out down the mountain with their poles in the colour of how hard they are,
// jumps and rails and boxes on them, half pipes in the snow parks, slalom gates, and people coming
// down; and the ways back up: chairs, cabins, drag lifts and moving carpets, all of which take you.

const SNOW = 0xf4f8ff, ICE = 0xa8d4ff, GRADE: Record<string, number> = { novice: 0x3ac87a, easy: 0x2f8cf0, intermediate: 0xe83a4a, advanced: DARK, expert: DARK, freeride: 0xff8a34 };

/** something shaped out of snow, lying on the slope whatever its angle: `prof` above the ground at (u, v) */
function shaped(c: Ctx, x: number, z: number, ang: number, L: number, hw: number, prof: (u: number, v: number) => number, name: string, o: { nu?: number; nv?: number; hex?: number; edge?: boolean } = {}) {
  const co = Math.cos(ang), si = Math.sin(ang), nu = o.nu ?? 8, nv = o.nv ?? 1, W = c.world, X = (u: number, v: number) => x + u * co - v * si, Z = (u: number, v: number) => z + u * si + v * co, P = (u: number, v: number, h: number) => V(X(u, v), W.terrain.at(X(u, v), Z(u, v)) + h, Z(u, v));
  const hex = o.hex ?? SNOW;
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const u0 = (L * i) / nu, u1 = (L * (i + 1)) / nu, v0 = -hw + (2 * hw * j) / nv, v1 = -hw + (2 * hw * (j + 1)) / nv, h = (u: number, v: number) => prof(clamp(u, 0.001, L - 0.001), clamp(v, -hw + 0.001, hw - 0.001)); c.P.quad(P(u0, v0, h(u0, v0)), P(u0, v1, h(u0, v1)), P(u1, v1, h(u1, v1)), P(u1, v0, h(u1, v0)), hex); }
  const wall = (a: [number, number], b: [number, number]) => { const ha = prof(clamp(a[0], 0.001, L - 0.001), clamp(a[1], -hw + 0.001, hw - 0.001)), hb = prof(clamp(b[0], 0.001, L - 0.001), clamp(b[1], -hw + 0.001, hw - 0.001)); if (ha < 0.04 && hb < 0.04) return; c.P.quad(P(a[0], a[1], -0.4), P(b[0], b[1], -0.4), P(b[0], b[1], hb), P(a[0], a[1], ha), ICE); };
  for (let i = 0; i < nu; i++) { wall([(L * i) / nu, hw], [(L * (i + 1)) / nu, hw]); wall([(L * (i + 1)) / nu, -hw], [(L * i) / nu, -hw]); }
  for (let j = 0; j < nv; j++) { const a = -hw + (2 * hw * j) / nv, b = -hw + (2 * hw * (j + 1)) / nv; wall([L, b], [L, a]); wall([0, a], [0, b]); }
  const r = Math.hypot(L, hw), s: Surface = { minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r, name, height: (px, pz) => { const dx = px - x, dz = pz - z, u = dx * co + dz * si, v = -dx * si + dz * co; if (u < 0 || u > L || Math.abs(v) > hw) return -Infinity; const h = prof(u, v); return h > 0 ? W.terrain.at(px, pz) + h : -Infinity; } };
  W.add(s);
  if (o.edge !== false) W.addRail(new Rail(P(L, -hw, prof(L - 0.001, 0) + 0.04), P(L, hw, prof(L - 0.001, 0) + 0.04), name, 'coping'));
}
const kicker = (c: Ctx, x: number, z: number, a: number, h: number) => { shaped(c, x, z, a, h * 4.2, 2.2 + h * 0.5, (u) => h * (u / (h * 4.2)) ** 1.8, 'snow jump'); for (const s of [-1, 1]) flag(c, x + Math.cos(a) * h * 4.2 - Math.sin(a) * s * (2.6 + h * 0.5), z + Math.sin(a) * h * 4.2 + Math.cos(a) * s * (2.6 + h * 0.5), 1.5, 0xff8a34); count(c, 'snow jumps'); };
function box(c: Ctx, x: number, z: number, a: number, L: number, k: number) {
  const co = Math.cos(a), si = Math.sin(a), P = (u: number, h: number) => V(x + u * co, c.world.terrain.at(x + u * co, z + u * si) + h, z + u * si), hex = PAL[Math.floor(k * 8)], h = 0.55 + k * 0.4, A = P(0, h), B = P(L, h);
  if (k < 0.5) { c.P.bar(A, B, 0.09, hex, 7); for (const t of [0.06, 0.5, 0.94]) c.P.bar(P(L * t, -0.2), A.clone().lerp(B, t), 0.06, INKY, 5); c.world.addRail(new Rail(A.clone().setY(A.y + 0.1), B.clone().setY(B.y + 0.1), 'park rail')); }
  else shaped(c, x, z, a, L, 0.45, () => h, 'park box', { nu: 3, hex }), c.world.addRail(new Rail(A.clone().setY(A.y + 0.04), B.clone().setY(B.y + 0.04), 'park box', 'coping'));
  shaped(c, x - co * 2.4, z - si * 2.4, a, 2.2, 0.9, (u) => ((h - 0.1) * u) / 2.2, 'snow jump', { nu: 2, edge: false }); count(c, 'park rails and boxes');
}
function flag(c: Ctx, x: number, z: number, h: number, hex: number) { const y = c.world.terrainAt(x, z); c.D.bar(V(x, y - 0.2, z), V(x, y + h, z), 0.035, INKY, 4); fly(x, y + h - 0.03, z, 0.56, 0.36, hex); }

export function* snow(c: Ctx, seed: number): Generator<void> {
  const runs = feats(c, 'piste');
  if (c.md.snow) { yield* pistes(c, runs, seed); yield; }
  let n = 0;
  for (const f of feats(c, 'lift').sort((a, b) => lengthOf(b.pts) - lengthOf(a.pts)).slice(0, 26)) { if (f.sub === 'magic_carpet') carpet(c, f); else lift(c, f, n++); yield; }
  for (const f of feats(c, 'snowgun').slice(0, 60)) gun(c, f);
}

function* pistes(c: Ctx, runs: Feat[], seed: number): Generator<void> {
  const rnd = mulberry32(seed ^ 0x5107), W = c.world;
  for (const f of runs) if (f.shape === 'area') c.ink.push({ t: 'poly', outer: f.pts, holes: f.holes, fill: '#fbfdff' });
  const lines = runs.filter((f) => f.shape === 'line' && lengthOf(f.pts) > 30);
  const down = lines.map((f) => { const p = f.pts, e = p.length; if (W.terrainAt(p[0], p[1]) >= W.terrainAt(p[e - 2], p[e - 1])) return p; const r: Pts = []; for (let i = e - 2; i >= 0; i -= 2) r.push(p[i], p[i + 1]); return r; });
  // groomed, with the marks of the comb in it
  lines.forEach((f, i) => { c.ink.push({ t: 'line', pts: down[i], w: f.sub === 'downhill' ? 19 : 9, col: '#fbfdff', round: true }); });
  lines.forEach((_f, i) => { for (const d of [-6, -3.6, -1.2, 1.2, 3.6, 6]) c.ink.push({ t: 'line', pts: offsetLine(down[i], d), w: 0.35, col: '#dfe9fb' }); });
  yield;
  const people = ['skier0', 'skier1', 'skier2', 'skier3'].map((k, i) => c.fleet.kind(k, { name: 'skier', paint: (q) => figure(q, 'ski', LOOKS[i], i) }));
  let who = 0, gates = 0;
  for (let i = 0; i < lines.length; i++) {
    const f = lines[i], L = lengthOf(down[i]), hex = GRADE[f.t['piste:difficulty']] ?? 0x2f8cf0, q = along(down[i], 6, 2), ok = (x: number, z: number, r = 3) => [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([a, b]) => clear(c, x + a, z + b, 1.5, 8));
    // poles down both sides
    if (f.sub === 'downhill') for (let k = 3; k < q.length - 1; k += 6) { const p = q[k], s = k % 12 < 6 ? 1 : -1, x = p.x - Math.sin(p.a) * 9.6 * s, z = p.z + Math.cos(p.a) * 9.6 * s; if (!clear(c, x, z, 0.4, 5)) continue; const y = W.terrainAt(x, z); c.D.bar(V(x, y - 0.2, z), V(x, y + 1.7, z), 0.05, 0xffffff, 5); c.D.geo(new THREE.CylinderGeometry(0.34, 0.34, 0.06, 12).rotateX(Math.PI / 2), hex, new THREE.Matrix4().makeRotationY(-p.a + Math.PI / 2).setPosition(x, y + 1.75, z)); c.D.bar(V(x, y + 1.2, z), V(x, y + 1.45, z), 0.06, hex, 5); }
    // somewhere to jump, every so often
    const every = f.sub === 'downhill' ? 17 : 9;
    if (L > 90) for (let k = 7 + Math.floor(rnd() * 6), m = 0; k < q.length - 6 && m < 7; k += every, m++) {
      const p = q[k], off = (rnd() - 0.5) * 8, x = p.x - Math.sin(p.a) * off, z = p.z + Math.cos(p.a) * off, t = rnd();
      if (!ok(x, z)) continue;
      if (t < 0.5) kicker(c, x, z, p.a, 0.7 + rnd() * (f.t['piste:difficulty'] === 'novice' ? 0.4 : 1.1)); else if (t < 0.85) box(c, x, z, p.a, 5 + rnd() * 5, rnd());
      else if (gates < 5 && L > 200) { gates++; for (let g = 0; g < 9 && k + g * 2 < q.length - 2; g++) { const e = q[k + g * 2], s = g % 2 ? 1 : -1; for (const d of [2, 4.4]) flag(c, e.x - Math.sin(e.a) * s * d, e.z + Math.cos(e.a) * s * d, 1.7, g % 2 ? 0xe83a4a : 0x2f8cf0); } count(c, 'slalom courses'); }
    }
    // people coming down it, in curves
    if (f.sub === 'downhill' && L > 130) {
      const pts = q.map((p, k) => { const o = Math.sin(k * 0.55 + i) * 4.4 * Math.min(1, k / 4), x = p.x - Math.sin(p.a) * o, z = p.z + Math.cos(p.a) * o; return V(x, W.groundAt(x, z, W.terrainAt(x, z) + 2.4), z); });
      if (pts.every((p) => inside(c, p.x, p.z, 3))) { const path = pathOf(pts, (_i, b) => 11 - Math.min(5, b * 30)); for (let k = 0, m = clamp(Math.round(L / 190), 1, 4); k < m && who < 110; k++) c.fleet.run(people[who++ % 4], path, (k + rnd()) / m, undefined, rnd() * 3 - 1.5); }
    }
    if (i % 6 === 5) yield;
  }
  if (who) count(c, 'skiers', who);
  for (const f of runs) if (f.sub === 'snow_park' && f.shape === 'area' && f.area > 500) { park(c, f, rnd); yield; }
}

/** three lines of jumps, boxes and rails down a snow park, and a half pipe beside them if it's big enough */
function park(c: Ctx, f: Feat, rnd: () => number) {
  const m = minRect(f.pts), W = c.world, g = (k: number) => W.terrainAt(m.cx + Math.cos(m.ang) * m.hl * k, m.cz + Math.sin(m.ang) * m.hl * k), a = g(-0.8) > g(0.8) ? m.ang : m.ang + Math.PI, co = Math.cos(a), si = Math.sin(a), at = (u: number, v: number): [number, number] => [m.cx + u * co - v * si, m.cz + u * si + v * co], on = (u: number, v: number) => { const [x, z] = at(u, v); return pointInRing(x, z, f.pts) && clear(c, x, z, 0.5, 8); };
  const pipe = m.hw > 22 && m.hl > 45, lanes = clamp(Math.floor((m.hw * 2) / 9), 1, 4) - (pipe ? 2 : 0);
  if (pipe) { const L = Math.min(m.hl * 1.3, 90), v = m.hw - 11, [x, z] = at(-L / 2, v); if (on(-L / 2, v) && on(0, v) && on(L / 2, v)) { shaped(c, x, z, a, L, 9, (_u, w) => { const d = Math.abs(w) - 3.6; return d <= 0 ? 0.02 : d < 3.4 ? 3.4 - Math.sqrt(Math.max(0, 3.4 * 3.4 - d * d)) : 3.4; }, 'half pipe', { nu: 14, nv: 22, edge: false }); for (const s of [-1, 1]) { const q = (u: number) => { const [px, pz] = at(-L / 2 + u, v + s * 7); return V(px, W.terrain.at(px, pz) + 3.45, pz); }; for (let i = 0; i < 6; i++) W.addRail(new Rail(q((L * i) / 6), q((L * (i + 1)) / 6), 'half pipe', 'coping')); } count(c, 'half pipes'); } }
  for (let l = 0; l < lanes; l++) for (let u = -m.hl + 12, i = l; u < m.hl - 14; u += 17 + rnd() * 5, i++) { const v = -m.hw + 5 + l * 9; if (!on(u, v) || !on(u + 7, v)) continue; const [x, z] = at(u, v); if (i % 3 === 0) kicker(c, x, z, a, 0.9 + l * 0.45); else box(c, x, z, a, 6 + rnd() * 5, rnd()); }
}

function gun(c: Ctx, f: Feat) {
  const { x, z } = f; if (!clear(c, x, z, 0.4)) return;
  const g = new Frame(c, x, z, at01(x, z) * 6.28, c.world.terrainAt(x, z)); g.post(0, 0, 1.7, 0.09, STEEL, c.D); g.geo(c.D, new THREE.CylinderGeometry(0.5, 0.42, 0.95, 12, 1, true).rotateZ(-1.25), 0xffc628, 0, 2.1, 0); g.geo(c.D, new THREE.CylinderGeometry(0.4, 0.4, 0.9, 12).rotateZ(-1.25), DARK, 0, 2.1, 0); g.geo(c.D, new THREE.TorusGeometry(0.5, 0.05, 5, 14).rotateY(Math.PI / 2).rotateZ(0.32), 0x2f8cf0, 0.45, 2.25, 0); g.solid(0, 0, 0.45, 0.45, 2.5, 'snow cannon'); count(c, 'snow cannons');
}

/** a belt up the nursery slope, under a rail either side */
function carpet(c: Ctx, f: Feat) {
  const q = along(f.pts, 5, 1), y = (p: { x: number; z: number }) => c.world.terrainAt(p.x, p.z) + 0.12, up = c.world.terrainAt(q[0].x, q[0].z) < c.world.terrainAt(q[q.length - 1].x, q[q.length - 1].z) ? q : q.slice().reverse();
  for (let i = 0; i + 1 < up.length; i++) {
    const a = up[i], b = up[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l, P = (p: { x: number; z: number }, s: number, h: number) => V(p.x + nx * s, y(p) + h, p.z + nz * s);
    c.P.quad(P(a, -0.8, 0), P(a, 0.8, 0), P(b, 0.8, 0), P(b, -0.8, 0), i % 2 ? 0x4a4a8a : DARK); for (const s of [-1, 1]) { c.P.bar(P(a, s, 0.1), P(b, s, 0.1), 0.12, 0x2f8cf0, 5); if (inside(c, a.x, a.z, 8) && inside(c, b.x, b.z, 8)) c.world.addClearRail(new Rail(P(a, s, 0.24), P(b, s, 0.24), 'moving carpet')); }
    c.fleet.belts.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, w: 0.95, v: 3.2, y: (k) => y(a) + (y(b) - y(a)) * k });
  }
  count(c, 'moving carpets');
}

type Hung = 'chair' | 'cabin' | 'bar' | 'car' | 'zip';
function lift(c: Ctx, f: Feat, seed: number) {
  const L = lengthOf(f.pts); if (L < 40) return;
  const W = c.world, kind: Hung = /cable_car/.test(f.sub) ? 'car' : /gondola|mixed/.test(f.sub) ? 'cabin' : f.sub === 'chair_lift' ? 'chair' : f.sub === 'zip_line' ? 'zip' : 'bar';
  const drop = kind === 'chair' ? 2.75 : kind === 'cabin' ? 3.3 : kind === 'car' ? 5 : 1.5, hi = kind === 'bar' ? 5.5 : kind === 'car' ? 17 : 9.5, low = drop + 0.3, half = kind === 'bar' ? 1.4 : kind === 'car' ? 3.6 : 2.6;
  // where it's held up: at the masts on the map, else at the bends, else every so often
  const S = [0]; for (let i = 2; i < f.pts.length; i += 2) S.push(S[S.length - 1] + Math.hypot(f.pts[i] - f.pts[i - 2], f.pts[i + 1] - f.pts[i - 1]));
  const spot = (s: number) => { let i = 0; while (i + 2 < S.length && S[i + 1] < s) i++; const t = clamp((s - S[i]) / (S[i + 1] - S[i] || 1), 0, 1), p = f.pts; return { x: p[i * 2] + (p[i * 2 + 2] - p[i * 2]) * t, z: p[i * 2 + 1] + (p[i * 2 + 3] - p[i * 2 + 1]) * t, a: Math.atan2(p[i * 2 + 3] - p[i * 2 + 1], p[i * 2 + 2] - p[i * 2]) }; };
  const from = (x: number, z: number) => { let best = 9, at = -1; for (let i = 0; i + 1 < S.length; i++) { const ax = f.pts[i * 2], az = f.pts[i * 2 + 1], dx = f.pts[i * 2 + 2] - ax, dz = f.pts[i * 2 + 3] - az, l = dx * dx + dz * dz || 1, t = clamp(((x - ax) * dx + (z - az) * dz) / l, 0, 1), d = Math.hypot(ax + dx * t - x, az + dz * t - z); if (d < best) { best = d; at = S[i] + t * (S[i + 1] - S[i]); } } return best < 4 ? at : -1; };
  let mast = kind === 'zip' ? [] : feats(c, 'pylon').map((p) => from(p.x, p.z)).filter((s) => s > 8 && s < L - 8);
  if (!mast.length && kind !== 'zip') mast = S.slice(1, -1).filter((s) => s > 12 && s < L - 12);
  if (!mast.length && kind !== 'zip') for (let k = 1, n = Math.floor(L / (kind === 'car' ? 260 : 70)); k <= n; k++) mast.push((k / (n + 1)) * L);
  mast = [...new Set(mast.map((s) => Math.round(s)))].sort((a, b) => a - b).filter((s, i, l) => !i || s - l[i - 1] > 7);
  const hold = [...(f.cut[0] ? [{ s: 0, h: hi }] : [{ s: 0, h: low }, { s: 7, h: low + 0.1 }]), ...mast.filter((s) => s > 9 && s < L - 9).map((s) => ({ s, h: hi })), ...(f.cut[1] ? [{ s: L, h: hi }] : [{ s: L - 7, h: low + 0.1 }, { s: L, h: low }])].map((q) => { const p = spot(q.s); return { ...q, ...p, y: W.terrainAt(p.x, p.z) + q.h }; });
  // (never lower than the snow between two of them)
  const height = (s: number) => { let i = 0; while (i + 2 < hold.length && hold[i + 1].s < s) i++; const a = hold[i], b = hold[i + 1], t = (s - a.s) / (b.s - a.s || 1), p = spot(s), D = b.s - a.s; return Math.max(a.y + (b.y - a.y) * t - Math.min(D * 0.02, 3) * 4 * t * (1 - t), W.terrainAt(p.x, p.z) + low - 0.1); };
  const n = Math.max(6, Math.round(L / 7)), line = Array.from({ length: n + 1 }, (_, i) => { const s = (i / n) * L, p = spot(s); return { ...p, y: height(s), s }; }), side = (p: (typeof line)[0], o: number) => V(p.x - Math.sin(p.a) * o, p.y, p.z + Math.cos(p.a) * o);
  for (const o of kind === 'zip' ? [0] : [-half, half]) for (let i = 0; i < n; i++) { const a = side(line[i], o), b = side(line[i + 1], o); c.P.bar(a, b, 0.045, INKY, 3); const r = new Rail(a, b, 'lift cable', 'wire'); if (kind !== 'zip') r.lift = 7; if (inside(c, a.x, a.z, 8) && inside(c, b.x, b.z, 8)) W.addClearRail(r); }
  for (const q of hold) if (mast.includes(q.s)) support(c, q, half, kind, seed);
  for (const e of [0, 1]) if (!f.cut[e] && kind !== 'zip') station(c, line[e ? n : 0], half, low, e ? 1 : -1, seed, kind === 'bar');
  count(c, kind === 'chair' ? 'chair lifts' : kind === 'cabin' ? 'gondolas' : kind === 'car' ? 'cable cars' : kind === 'zip' ? 'zip lines' : 'drag lifts');
  if (kind === 'zip') return;
  // round it goes: up one side, about, and down the other
  const ring: THREE.Vector3[] = [], turn = (p: (typeof line)[0], a0: number) => { for (let k = 1; k < 6; k++) { const a = a0 + (k / 6) * Math.PI; ring.push(V(p.x + Math.cos(a) * half, p.y, p.z + Math.sin(a) * half)); } };
  for (const p of line) ring.push(side(p, -half)); turn(line[n], line[n].a - Math.PI / 2); for (const p of line.slice().reverse()) ring.push(side(p, half)); turn(line[0], line[0].a + Math.PI / 2);
  const col = seed % 3, own = kind === 'cabin' || kind === 'car' ? `${kind === 'car' ? 'cable car' : kind}${col}` : kind; hang(c, [0xe83a4a, 0x2f8cf0, 0xffc628][col], col);
  const near = (i: number) => { const p = ring[i]; return Math.min(Math.hypot(p.x - line[0].x, p.z - line[0].z), Math.hypot(p.x - line[n].x, p.z - line[n].z)); };
  const path = pathOf(ring, (i) => (kind === 'bar' ? 3.4 : near(i) < 13 ? 2.6 : kind === 'car' ? 8 : 6), { closed: true, level: true }), m = kind === 'car' ? 2 : clamp(Math.round((2 * L) / (kind === 'chair' ? 19 : kind === 'cabin' ? 42 : 13)), 3, 90);
  for (let k = 0; k < m; k++) c.fleet.run(kind === 'chair' ? (at01(k, seed) < 0.4 ? 'chair with riders' : 'chair') : own, path, k / m);
}
function support(c: Ctx, q: { x: number; z: number; a: number; y: number; h: number }, half: number, kind: Hung, seed: number) {
  const g = new Frame(c, q.x, q.z, q.a, q.y - q.h), hex = seed % 2 ? 0x4a7ad8 : 0x3aa87a, r = kind === 'car' ? 0.7 : kind === 'bar' ? 0.2 : 0.34; if (c.world.groundAt(q.x, q.z) - g.base > 1) return;
  g.bar(c.P, [0, -1, 0], [0, q.h + 0.9, 0], r, hex, 9); g.bar(c.P, [0, q.h + 0.6, -half - 0.3], [0, q.h + 0.6, half + 0.3], r * 0.6, hex, 6);
  for (const s of [-half, half]) { g.box(c.P, 0, q.h + 0.22, s, 2.2, 0.2, 0.28, STEEL); for (let k = 0; k < 4; k++) g.geo(c.D, new THREE.CylinderGeometry(0.17, 0.17, 0.1, 9).rotateX(Math.PI / 2), DARK, -0.8 + k * 0.53, q.h + 0.12, s); }
  for (let k = 0; k < Math.floor(q.h / 0.6); k++) g.box(c.D, r + 0.12, 0.8 + k * 0.6, 0, 0.24, 0.04, 0.4, STEEL);
  g.box(c.D, 0, 2.4, r + 0.03, 0.6, 0.7, 0.05, 0xffc628); drum(c, q.x, q.z, g.base, r + 0.05, q.h, 'lift mast', false); count(c, 'lift masts');
}
/** the wheel it goes round, under a roof you can ride */
function station(c: Ctx, p: { x: number; z: number; a: number; y: number }, half: number, low: number, end: number, seed: number, small: boolean) {
  const g = new Frame(c, p.x, p.z, p.a, p.y - low), H = low + 1.5, u = end * 1.4, hex = [0xff8a34, 0x2f8cf0, 0xe83a4a][seed % 3];
  g.geo(c.P, new THREE.CylinderGeometry(half, half, 0.18, 20), STEEL, 0, low + 0.16, 0); g.geo(c.P, new THREE.TorusGeometry(half, 0.12, 5, 22).rotateX(Math.PI / 2), hex, 0, low + 0.16, 0); g.bar(c.P, [end * 0.9, -0.4, 0], [end * 0.9, H, 0], small ? 0.25 : 0.42, INKY, 8);
  drum(c, g.p(end * 0.9, 0, 0).x, g.p(end * 0.9, 0, 0).z, g.base, small ? 0.3 : 0.5, H, 'lift station', false);
  if (small || c.world.groundAt(p.x, p.z) - g.base > 1.5) return;
  const hu = 4.2, hv = half + 1.4; g.box(c.P, u, H + 0.35, 0, hu * 2, 0.9, hv * 2, hex); g.box(c.P, u, H + 0.84, 0, hu * 2 - 0.3, 0.12, hv * 2 - 0.3, SNOW); g.box(c.P, u, H + 0.1, 0, hu * 2 + 0.06, 0.16, hv * 2 + 0.06, 0xffffff);
  g.surf(u - hu, u + hu, -hv, hv, () => H + 0.9, 'lift station', { deck: true, under: 1 }); for (const s of [-1, 1]) g.rail([u - hu, H + 0.95, s * hv], [u + hu, H + 0.95, s * hv], 'lift station', 'coping');
  for (const s of [-1, 1]) { const w = u + end * (hu - 0.4); g.bar(c.P, [w, -0.4, s * (hv - 0.3)], [w, H, s * (hv - 0.3)], 0.2, STEEL, 6); }
}
/** what hangs from the cable: chairs, cabins, and bars to be towed by */
function hang(c: Ctx, hue: number, col: number) {
  const chair = (riders: boolean) => (q: Paint) => {
    q.bar(V(0, 0.05, 0), V(0, -0.7, -0.25), 0.06, INKY, 5); q.bar(V(0, -0.7, -0.25), V(0, -1.6, -0.3), 0.06, INKY, 5); q.bar(V(-1.35, -1.6, -0.3), V(1.35, -1.6, -0.3), 0.05, INKY, 5);
    for (const s of [-1.35, 1.35]) { q.bar(V(s, -1.6, -0.3), V(s, -2.55, -0.25), 0.05, INKY, 5); q.bar(V(s, -2.55, -0.25), V(s, -2.55, 0.3), 0.05, INKY, 5); }
    q.box(2.7, 0.14, 0.62, 0, -2.52, 0.02, 0x2f8cf0); q.box(2.7, 0.62, 0.1, 0, -2.1, -0.3, 0x2f8cf0); q.bar(V(-1.35, -2.05, 0.4), V(1.35, -2.05, 0.4), 0.035, 0xffc628, 5);
    if (riders) for (const [i, x] of [-0.85, 0.1, 0.9].entries()) { q.shift = V(x, -2.45, 0); figure(q, 'sit', LOOKS[(i + 1) % 4], i); q.shift = undefined; }
  };
  c.fleet.kind('chair', { name: 'chair lift', paint: chair(false), tops: [{ x: 0, z: 0.05, hx: 1.4, hz: 0.55, h: -2.45 }] });
  c.fleet.kind('chair with riders', { name: 'chair lift', paint: chair(true) });
  c.fleet.kind(`cabin${col}`, { name: 'gondola', paint(q) {
    q.bar(V(0, 0.05, 0), V(0, -0.9, 0), 0.08, INKY, 5); q.box(1.9, 0.24, 2.1, 0, -0.95, 0, hue); q.box(1.96, 0.14, 2.16, 0, -3.18, 0, INKY); q.box(1.9, 0.75, 0.08, 0, -2.8, 1.02, hue); q.box(1.9, 0.75, 0.08, 0, -2.8, -1.02, hue);
    for (const s of [-0.92, 0.92]) for (const w of [-1, 1]) q.bar(V(s, -3.1, w), V(s, -1, w), 0.06, 0xffffff, 4); for (const w of [-1.02, 1.02]) q.box(1.8, 0.08, 0.05, 0, -1.75, w, STEEL);
  }, tops: [{ x: 0, z: 0, hx: 0.98, hz: 1.08, h: -3.11 }, { x: 0, z: 0, hx: 0.98, hz: 1.08, h: -0.83, under: 0.25 }] });
  c.fleet.kind(`cable car${col}`, { name: 'cable car', paint(q) {
    q.box(0.5, 0.3, 2.6, 0, 0, 0, INKY); q.bar(V(0, 0, 0), V(0, -1.7, 0), 0.14, INKY, 6); q.box(3, 0.3, 6, 0, -1.8, 0, hue); q.box(3.06, 0.2, 6.06, 0, -4.86, 0, INKY); q.box(3, 1.1, 0.1, 0, -4.25, 2.95, hue); q.box(3, 1.1, 0.1, 0, -4.25, -2.95, hue); q.box(0.1, 1.1, 2, -1.45, -4.25, -1.9, 0xffffff); q.box(0.1, 1.1, 2, 1.45, -4.25, -1.9, 0xffffff);
    for (const s of [-1.45, 1.45]) for (const w of [-2.9, -0.9, 0.9, 2.9]) q.bar(V(s, -4.8, w), V(s, -1.9, w), 0.08, 0xffffff, 4);
  }, tops: [{ x: 0, z: 0, hx: 1.5, hz: 3, h: -4.76 }, { x: 0, z: 0, hx: 1.5, hz: 3, h: -1.65, under: 0.3 }] });
  c.fleet.kind('bar', { name: 'drag lift', paint(q) { q.bar(V(0, 0.05, 0), V(0, -1.4, 0), 0.03, INKY, 4); q.box(0.9, 0.09, 0.09, 0, -1.4, 0, 0xffffff); q.box(0.2, 0.26, 0.2, 0, -0.1, 0, 0xffc628); } });
}
