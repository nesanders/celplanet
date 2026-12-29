import * as THREE from 'three';
import { minRect, ringCentroid, type Pts } from '../../geo/geom';
import type { Feat } from '../../geo/features';
import { Rail } from '../collision';
import { clamp, mulberry32 } from '../../core/math';
import { V, along, at01, feats, inside, lengthOf } from './common';
import { CREAM, DARK, INKY, PAL, STEEL, count, Frame, type Ctx } from './kit';
import { pathOf } from './fleet';

// Race tracks: the circuit as it's mapped, with kerbs and raised banks on the outside of its bends,
// tyre walls, a gantry of lights over the grid, grandstands to climb, and a field of cars going
// round that won't stop for you.

const RED = 0xe83a4a, TAR = '#514c70';

export function* races(c: Ctx, seed: number): Generator<void> {
  const all = feats(c, 'race').filter((f) => f.shape === 'line'); if (!all.length && !feats(c, 'stand').length) return;
  for (const f of all) c.ink.push({ t: 'line', pts: f.pts, w: wide(f) + 1.6, col: '#fbf6ff', round: true });
  for (const f of all) c.ink.push({ t: 'line', pts: f.pts, w: wide(f), col: TAR, round: true });
  // (nothing grows on it, and nobody stands about)
  for (const f of all) { const q = along(f.pts, 12); for (let i = 0; i + 1 < q.length; i++) { const a = q[i], b = q[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z); new Frame(c, (a.x + b.x) / 2, (a.z + b.z) / 2, Math.atan2(b.z - a.z, b.x - a.x), c.world.terrainAt(a.x, a.z)).keep(L / 2 + 0.5, wide(f) / 2 + 2.5, 'race track'); } }
  for (const f of all) if (wide(f) > 8) c.ink.push({ t: 'line', pts: f.pts, w: 0.22, col: 'rgba(255,255,255,0.35)', dash: [3, 6] });
  yield;
  const used = new Set<Feat>(); let made = 0;
  for (let k = 0; k < 5; k++) { const l = circuit(all.filter((f) => !used.has(f)), used); if (!l) break; yield* course(c, l, seed + k, made++ === 0); }
  // a circuit too big for the square: the longest stretch of it, from edge to edge
  const rest = all.filter((f) => !used.has(f) && !/pit|escape/i.test(`${f.name ?? ''} ${f.t.service ?? ''}`)), go = stretch(rest);
  if (go) { for (const f of go.l) used.add(f); yield* course(c, { pts: go.pts, w: wide(go.l[0]), kart: false, open: true }, seed, true); }
  // (one that doesn't close, or is cut off by the edge, still gets its kerbs)
  for (const f of all) if (!used.has(f) && lengthOf(f.pts) > 60) { edges(c, along(f.pts, 5, 1), wide(f), false); yield; }
  for (const f of feats(c, 'stand').slice(0, 24)) stand(c, f, all);
}
const wide = (f: Feat) => clamp(f.w ?? (/kart|cycl|bmx|horse/.test(f.sub) ? 7 : 11), 4, 22);
interface Lap { pts: Pts; w: number; kart: boolean; name?: string; open?: boolean }
function stretch(all: Feat[]): { l: Feat[]; pts: Pts } | null {
  let best: { l: Feat[]; pts: Pts } | null = null, L = 260;
  for (const s of all.slice().sort((a, b) => Number(b.cut[0]) - Number(a.cut[0]) || lengthOf(b.pts) - lengthOf(a.pts)).slice(0, 8)) {
    const l = [s], seen = new Set([s]); let pts = s.pts.slice();
    for (let k = 0; k < 160; k++) {
      const n = pts.length, x = pts[n - 2], z = pts[n - 1], a = Math.atan2(z - pts[n - 3], x - pts[n - 4]); let next: Feat | null = null, rev = false, turn = 1.9;
      for (const f of all) if (!seen.has(f)) for (const e of [false, true]) { if (e && f.t.oneway === 'yes') continue; const p = f.pts, m = p.length, q = e ? [p[m - 2], p[m - 1], p[m - 4], p[m - 3]] : [p[0], p[1], p[2], p[3]]; if (Math.hypot(q[0] - x, q[1] - z) > 1) continue; const d = Math.abs(Math.atan2(Math.sin(Math.atan2(q[3] - q[1], q[2] - q[0]) - a), Math.cos(Math.atan2(q[3] - q[1], q[2] - q[0]) - a))); if (d < turn) { turn = d; next = f; rev = e; } }
      if (!next) break; seen.add(next); l.push(next); const p = next.pts, m = p.length; if (rev) for (let i = m - 4; i >= 0; i -= 2) pts.push(p[i], p[i + 1]); else pts = [...pts, ...p.slice(2)];
    }
    if (lengthOf(pts) > L) { L = lengthOf(pts); best = { l, pts }; }
  }
  return best;
}
/** the longest way round there is: pieces joined end to end, straight on for choice, never by the pits */
function circuit(all: Feat[], used: Set<Feat>): Lap | null {
  const pit = (f: Feat) => /pit|escape|run.?off|short|chicane alt/i.test(`${f.name ?? ''} ${f.t.service ?? ''} ${f.t.raceway ?? ''}`), list = all.filter((f) => !pit(f) && !f.cut[0] && !f.cut[1]), E = (f: Feat, end: boolean) => (end ? [f.pts[f.pts.length - 2], f.pts[f.pts.length - 1]] : [f.pts[0], f.pts[1]]), dir = (f: Feat, end: boolean) => { const p = f.pts, n = p.length; return end ? Math.atan2(p[n - 1] - p[n - 3], p[n - 2] - p[n - 4]) : Math.atan2(p[1] - p[3], p[0] - p[2]); };
  let best: { l: Feat[]; r: boolean[]; L: number } | null = null;
  for (const s of list.slice().sort((a, b) => lengthOf(b.pts) - lengthOf(a.pts)).slice(0, 6)) {
    const l = [s], r = [false], seen = new Set([s]); let L = lengthOf(s.pts), at = E(s, true), a = dir(s, true), shut = Math.hypot(at[0] - s.pts[0], at[1] - s.pts[1]) < 1;
    for (let k = 0; k < 160 && !shut; k++) {
      let next: Feat | null = null, rev = false, turn = 2.2;
      for (const f of list) if (!seen.has(f)) for (const e of [false, true]) { const p = E(f, e); if (Math.hypot(p[0] - at[0], p[1] - at[1]) > 1) continue; if (e && f.t.oneway === 'yes') continue; const d = Math.abs(Math.atan2(Math.sin(dir(f, e) + Math.PI - a), Math.cos(dir(f, e) + Math.PI - a))); if (d < turn) { turn = d; next = f; rev = e; } }
      if (!next) break; seen.add(next); l.push(next); r.push(rev); L += lengthOf(next.pts); at = E(next, !rev); a = dir(next, !rev); shut = Math.hypot(at[0] - s.pts[0], at[1] - s.pts[1]) < 1;
    }
    if (shut && L > 180 && (!best || L > best.L)) best = { l, r, L };
  }
  if (!best) return null;
  const pts: Pts = []; best.l.forEach((f, i) => { used.add(f); const n = f.pts.length / 2; for (let k = 0; k < n - 1; k++) { const j = best!.r[i] ? n - 1 - k : k; pts.push(f.pts[j * 2], f.pts[j * 2 + 1]); } });
  return { pts, w: wide(best.l[0]), kart: best.l.some((f) => /kart/.test(f.sub)) || best.L < 900, name: best.l[0].name };
}
type Pt = ReturnType<typeof along>[0];
/** kerbs at the bends, a bank round the outside of the tight ones, tyres behind it */
function edges(c: Ctx, q: Pt[], w: number, closed: boolean) {
  const n = q.length, W = c.world, bend = q.map((_p, i) => { const a = q[closed ? (i + n - 2) % n : Math.max(0, i - 2)].a, b = q[closed ? (i + 2) % n : Math.min(n - 1, i + 2)].a; return Math.atan2(Math.sin(b - a), Math.cos(b - a)); });
  const at = (i: number, d: number, h: number) => { const p = q[((i % n) + n) % n], x = p.x - Math.sin(p.a) * d, z = p.z + Math.cos(p.a) * d; return V(x, W.terrainAt(x, z) + h, z); };
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const k = bend[i]; if (Math.abs(k) < 0.16) continue; const s = Math.sign(k), o = -s * (w / 2); // (outside of the bend)
    for (const d of [w / 2, -w / 2]) c.ink.push({ t: 'line', pts: [at(i, d, 0), at(i + 1, d, 0)].flatMap((p) => [p.x, p.z]), w: 1.1, col: i % 2 ? '#e83a4a' : '#ffffff' });
    if (Math.abs(k) < 0.34 || !inside(c, q[i].x, q[i].z, 12)) continue;
    // the bank: two steps of slope, then a lip to grind
    const mid = at(i, o - s * 3, 0); if (W.groundAt(mid.x, mid.z) - W.terrainAt(mid.x, mid.z) > 0.6 || c.roads.clearance(mid.x, mid.z) < 1.5) continue;
    const ring = [[0.4, 0.03], [2.2, 0.7], [3.6, 1.9]], hex = i % 2 ? 0xffffff : RED;
    for (let r = 0; r < 2; r++) { const A = at(i, o - s * ring[r][0], ring[r][1]), B = at(i + 1, o - s * ring[r][0], ring[r][1]), C = at(i + 1, o - s * ring[r + 1][0], ring[r + 1][1]), E = at(i, o - s * ring[r + 1][0], ring[r + 1][1]); if (s > 0) c.P.quad(B, A, E, C, r ? hex : 0x8a84b0); else c.P.quad(A, B, C, E, r ? hex : 0x8a84b0); }
    const A = at(i, o - s * 3.6, 1.9), B = at(i + 1, o - s * 3.6, 1.9), dn = (p: THREE.Vector3) => p.clone().setY(p.y - 2.3); c.P.quad(A, B, dn(B), dn(A), INKY); c.P.quad(dn(A), dn(B), B, A, INKY); W.addRail(new Rail(A.clone().setY(A.y + 0.05), B.clone().setY(B.y + 0.05), 'track bank', 'coping'));
    const p = q[i], e = q[(i + 1) % n], l = Math.hypot(e.x - p.x, e.z - p.z) || 1, ux = (e.x - p.x) / l, uz = (e.z - p.z) / l;
    W.add({ minX: Math.min(p.x, e.x) - w, maxX: Math.max(p.x, e.x) + w, minZ: Math.min(p.z, e.z) - w, maxZ: Math.max(p.z, e.z) + w, name: 'track bank', height: (x, z) => { const u = (x - p.x) * ux + (z - p.z) * uz, v = -(x - p.x) * uz + (z - p.z) * ux, d = v * -s - w / 2; if (u < -0.6 || u > l + 0.6 || d < 0.4 || d > 3.7) return -Infinity; return W.terrain.at(x, z) + (d < 2.2 ? 0.03 + ((d - 0.4) / 1.8) * 0.67 : 0.7 + ((d - 2.2) / 1.4) * 1.2); } });
    if (i % 2 === 0) for (let t = 0; t < 2; t++) { const y = at(i, o - s * 4.5, 0).lerp(at(i + 1, o - s * 4.5, 0), t * 0.5); for (let h = 0; h < 3; h++) c.D.geo(new THREE.TorusGeometry(0.33, 0.15, 5, 9).rotateX(Math.PI / 2), h === 1 ? 0xffffff : DARK, new THREE.Matrix4().setPosition(y.x, y.y + 0.15 + h * 0.28, y.z)); }
  }
}
function* course(c: Ctx, l: Lap, seed: number, main: boolean): Generator<void> {
  const q = along(l.pts, 5, 1, !l.open), n = q.length, W = c.world, rnd = mulberry32(seed ^ 0x2ace); edges(c, q, l.w, !l.open); yield;
  // the grid: on the longest straight
  let run = 0, best = 0, at = 0; for (let i = 0; i < n * 2; i++) { const a = q[i % n].a - q[(i + 1) % n].a; if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.05) { if (++run > best && run <= n) { best = run; at = i - Math.floor(run * 0.45); } if (l.open && i >= n - 2) break; } else run = 0; }
  const s = q[((at % n) + n) % n], g = new Frame(c, s.x, s.z, s.a, W.terrainAt(s.x, s.z)), hw = l.w / 2 + 1.2;
  for (let k = 0; k < 2; k++) for (let v = 0; v < Math.floor(l.w / 0.9); v++) c.ink.push({ t: 'poly', outer: g.rect(k * 0.9, k * 0.9 + 0.9, -l.w / 2 + v * 0.9, -l.w / 2 + v * 0.9 + 0.9), fill: (k + v) % 2 ? '#ffffff' : '#2a2448' });
  if (!l.kart) for (let k = 0; k < 8; k++) { const u = -6 - k * 7, v = (k % 2 ? 1 : -1) * l.w * 0.22; c.ink.push({ t: 'line', pts: g.ring([u, v - 1.1, u + 1.2, v - 1.1, u + 1.2, v + 1.1, u, v + 1.1]), w: 0.18, col: '#ffffff' }); }
  const H = l.kart ? 4 : 6.4; for (const v of [-hw, hw]) { g.post(0, v, H, 0.2, INKY); g.solid(0, v, 0.25, 0.25, H, 'start gantry'); } g.box(c.P, 0, H, 0, 1, 1.4, hw * 2 + 0.6, RED); g.box(c.P, 0, H + 0.72, 0, 1.1, 0.12, hw * 2 + 0.7, CREAM); g.surf(-0.5, 0.5, -hw - 0.3, hw + 0.3, () => H + 0.78, 'start gantry', { deck: true, under: 1.5 }); g.rail([0.5, H + 0.82, -hw], [0.5, H + 0.82, hw], 'start gantry', 'coping');
  for (let k = 0; k < 5; k++) for (const y of [-0.3, 0.3]) g.box(c.G, -0.55, H + y, (k - 2) * 1.1, 0.12, 0.42, 0.42, k < 3 ? 0xff3a3a : 0x5a2a4a); for (let v = 0; v < 12; v++) g.box(c.D, 0.53, H + (v % 2 ? 0.25 : -0.25), -hw + (v + 0.5) * (hw / 6), 0.04, 0.5, hw / 6, 0x2a2448);
  count(c, l.kart ? 'kart tracks' : 'race tracks');
  // the field
  const pos = q.map((p) => V(p.x, W.groundAt(p.x, p.z, W.terrainAt(p.x, p.z) + 1.2) + 0.02, p.z)), m = l.kart ? clamp(Math.round(n / 22), 3, 7) : main ? clamp(Math.round(n / 48), 5, 12) : 4;
  const kind = l.kart ? c.fleet.kind('kart', { name: 'kart', body: { wid: 1.4, len: 2, high: 1 }, tops: [{ x: 0, z: 0, hx: 0.6, hz: 0.9, h: 0.95 }], paint(p) { p.box(1.1, 0.16, 1.9, 0, 0.24, 0, 0xffffff); p.box(1.2, 0.3, 0.35, 0, 0.3, 0.95, 0xffffff); p.box(0.55, 0.4, 0.4, 0, 0.5, -0.45, DARK); for (const x of [-0.62, 0.62]) for (const z of [-0.62, 0.62]) p.geo(new THREE.CylinderGeometry(0.2, 0.2, 0.24, 9).rotateZ(Math.PI / 2), DARK, new THREE.Matrix4().setPosition(x, 0.2, z)); p.bar(V(0, 0.45, -0.25), V(0, 0.95, -0.2), 0.17, 0xffffff, 7); p.geo(new THREE.SphereGeometry(0.17, 9, 7), 0xffffff, new THREE.Matrix4().setPosition(0, 1.12, -0.18)); p.box(0.26, 0.08, 0.06, 0, 1.13, -0.02, DARK); } })
    : c.fleet.kind('racer', { name: 'racing car', body: { wid: 2, len: 5.2, high: 1.05 }, tops: [{ x: 0, z: -0.2, hx: 0.8, hz: 2, h: 0.95 }], paint(p) { p.box(1.9, 0.12, 0.7, 0, 0.18, 2.45, 0xffffff); p.box(0.5, 0.34, 2, 0, 0.4, 1.4, 0xffffff); p.box(1.5, 0.42, 2.2, 0, 0.42, -0.5, 0xffffff); p.box(0.6, 0.5, 1.5, 0, 0.78, -1.1, 0xffffff); p.box(1.6, 0.12, 0.5, 0, 1.1, -2.4, 0xffffff); for (const x of [-0.78, 0.78]) p.box(0.08, 0.7, 0.6, x, 0.8, -2.4, INKY); p.geo(new THREE.SphereGeometry(0.2, 9, 7), 0xffe23a, new THREE.Matrix4().setPosition(0, 0.92, -0.05)); p.box(0.3, 0.09, 0.06, 0, 0.93, 0.13, DARK); for (const x of [-0.9, 0.9]) for (const z of [-1.6, 1.65]) { p.geo(new THREE.CylinderGeometry(0.36, 0.36, 0.42, 12).rotateZ(Math.PI / 2), DARK, new THREE.Matrix4().setPosition(x, 0.36, z)); p.geo(new THREE.CylinderGeometry(0.18, 0.18, 0.44, 8).rotateZ(Math.PI / 2), STEEL, new THREE.Matrix4().setPosition(x, 0.36, z)); } } });
  const path = pathOf(pos, (_i, b) => (l.kart ? clamp(3.4 / Math.sqrt(b + 0.03), 6, 14) : clamp(6 / Math.sqrt(b + 0.012), 11, 42)), { closed: !l.open });
  for (let k = 0; k < m; k++) c.fleet.run(kind, path, (k + rnd() * 0.7) / m, PAL[(k * 3 + seed) % 8], (k % 2 ? 1 : -1) * l.w * 0.17);
  count(c, l.kart ? 'karts' : 'racing cars', m);
}
/** rows of seats under a roof, facing the track */
function stand(c: Ctx, f: Feat, all: Feat[]) {
  const m = minRect(f.pts), W = c.world, y = W.terrainAt(m.cx, m.cz); if (m.hw < 2 || !inside(c, m.cx, m.cz, 8) || W.groundAt(m.cx, m.cz) - y > 1) return;
  let to = [0, 0], d = Infinity; for (const r of all) for (let i = 0; i < r.pts.length; i += 2) { const q = Math.hypot(r.pts[i] - m.cx, r.pts[i + 1] - m.cz); if (q < d) { d = q; to = [r.pts[i], r.pts[i + 1]]; } }
  if (d === Infinity) to = ringCentroid(f.pts); const face = -Math.sin(m.ang) * (to[0] - m.cx) + Math.cos(m.ang) * (to[1] - m.cz) >= 0 ? 0 : Math.PI, g = new Frame(c, m.cx, m.cz, m.ang + face, y), n = clamp(Math.floor((m.hw * 2) / 0.95), 3, 22), D = (m.hw * 2) / n, up = 0.48, hue = PAL[Math.floor(at01(m.cx, m.cz) * 8)];
  for (let i = 0; i < n; i++) { const h = (n - i) * up + 0.5, v = -m.hw + (i + 0.5) * D; g.box(c.P, 0, h / 2 - 0.5, v, m.hl * 2, h + 1, D + 0.01, i % 2 ? 0xd8d0ea : 0xc8bee0); g.box(c.P, 0, h + 0.14, v - D * 0.15, m.hl * 2 - 0.6, 0.28, D * 0.4, i % 4 < 2 ? hue : 0xffffff); if (i % 3 === 0) g.rail([-m.hl, h + 0.05, v + D / 2], [m.hl, h + 0.05, v + D / 2], 'grandstand', 'coping'); for (let k = 0; k < m.hl; k += 2.6) if (at01(k, i + m.cx) < 0.4) { const u = -m.hl + 1.4 + k * 1.9; if (u < m.hl - 1) { g.bar(c.D, [u, h + 0.3, v], [u, h + 0.8, v], 0.18, PAL[Math.floor(at01(u, v) * 8)], 6); g.geo(c.D, new THREE.SphereGeometry(0.14, 7, 5), [0xe8b088, 0x8a5a3a, 0xf4c8a0][Math.floor(at01(v, u) * 3)], u, h + 0.98, v); } } }
  g.surf(-m.hl, m.hl, -m.hw, m.hw, (_u, v) => (n - clamp(Math.floor((v + m.hw) / D), 0, n - 1)) * up + 0.5, 'grandstand');
  const H = n * up + 4.4; g.box(c.P, 0, H, -m.hw * 0.1, m.hl * 2 + 1, 0.3, m.hw * 1.9, 0xffffff); g.box(c.P, 0, H + 0.05, m.hw * 0.85, m.hl * 2 + 1.1, 0.5, 0.3, hue); g.surf(-m.hl - 0.5, m.hl + 0.5, -m.hw * 1.05, m.hw * 0.85, () => H + 0.15, 'grandstand roof', { deck: true, under: 0.35 }); g.rail([-m.hl, H + 0.35, m.hw * 0.85], [m.hl, H + 0.35, m.hw * 0.85], 'grandstand roof', 'coping');
  for (let u = -m.hl + 1; u <= m.hl; u += Math.max(6, m.hl / 3)) g.bar(c.P, [u, 0, -m.hw + 0.2], [u, H, -m.hw + 0.2], 0.2, INKY, 5); count(c, 'grandstands');
}
