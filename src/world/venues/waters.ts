import * as THREE from 'three';
import { minRect } from '../../geo/geom';
import type { Feat } from '../../geo/features';
import { metres } from '../../geo/features';
import { Rail } from '../collision';
import { clamp } from '../../core/math';
import { V, at01, clear, feats, inside } from './common';
import { CREAM, DARK, INKY, TAU, count, Frame, type Ctx } from './kit';

// Locks and hot water: the gates across a lock, thick enough to walk over; geysers that go off on
// their own time and throw up whoever's standing on them; hot springs ringed with colour.

export function* waters(c: Ctx): Generator<void> {
  for (const f of feats(c, 'lock').slice(0, 60)) gate(c, f);
  yield;
  let n = 0; for (const f of feats(c, 'spring').filter((f) => f.shape === 'area' || clear(c, f.x, f.z, 0.8)).slice(0, 120)) { spring(c, f); if (++n % 20 === 0) yield; }
  geysers(c);
}

function gate(c: Ctx, f: Feat) {
  // two leaves meeting at a point, or one straight across, a walk along the top
  const p = f.pts, W = c.world; let ax: number, az: number, bx: number, bz: number;
  if (f.shape === 'line') { ax = p[0]; az = p[1]; bx = p[p.length - 2]; bz = p[p.length - 1]; } else if (f.shape === 'area') { const m = minRect(p), co = Math.cos(m.ang) * m.hl, si = Math.sin(m.ang) * m.hl; ax = m.cx - co; az = m.cz - si; bx = m.cx + co; bz = m.cz + si; }
  else { // (a point: straight across the canal it's on)
    let a = 0, w = 7, d = 12; for (const l of c.md.waterlines) for (let i = 0; i + 3 < l.pts.length; i += 2) { const dx = l.pts[i + 2] - l.pts[i], dz = l.pts[i + 3] - l.pts[i + 1], t = clamp(((f.x - l.pts[i]) * dx + (f.z - l.pts[i + 1]) * dz) / (dx * dx + dz * dz || 1), 0, 1), e = Math.hypot(l.pts[i] + dx * t - f.x, l.pts[i + 1] + dz * t - f.z); if (e < d) { d = e; a = Math.atan2(dz, dx); w = clamp(l.width, 5, 30); } }
    if (d > 11) return; ax = f.x + Math.sin(a) * (w / 2 + 1); az = f.z - Math.cos(a) * (w / 2 + 1); bx = f.x - Math.sin(a) * (w / 2 + 1); bz = f.z + Math.cos(a) * (w / 2 + 1);
  }
  const L = Math.hypot(bx - ax, bz - az); if (L < 2.5 || L > 90 || !inside(c, ax, az, 5) || !inside(c, bx, bz, 5)) return;
  const wet = W.waterAt((ax + bx) / 2, (az + bz) / 2), bank = Math.max(W.terrainAt(ax, az), W.terrainAt(bx, bz)), top = Math.max(bank, isNaN(wet) ? -Infinity : wet + 1.2) + 0.5, foot = (isNaN(wet) ? bank : wet) - 4, big = L > 14, th = big ? 2 : 0.7, nx = -(bz - az) / L, nz = (bx - ax) / L, bow = f.shape === 'line' && p.length > 4 ? 0 : L * 0.14, mx = (ax + bx) / 2 + nx * bow, mz = (az + bz) / 2 + nz * bow;
  for (const [x0, z0, x1, z1] of [[ax, az, mx, mz], [mx, mz, bx, bz]]) {
    const l = Math.hypot(x1 - x0, z1 - z0), g = new Frame(c, (x0 + x1) / 2, (z0 + z1) / 2, Math.atan2(z1 - z0, x1 - x0), top); g.box(c.P, 0, (foot - top) / 2, 0, l + 0.1, top - foot, th, big ? 0x3a9a8a : 0x5a4668); g.box(c.P, 0, 0.05, 0, l + 0.2, 0.14, th + 0.5, big ? 0xe8e4f4 : 0xffffff);
    for (let u = -l / 2 + 1; u < l / 2; u += big ? 3 : 1.4) for (const s of [-1, 1]) g.box(c.D, u, -1.4, s * (th / 2 + 0.05), 0.2, 2.6, 0.12, big ? 0x2c7a70 : 0x443456);
    g.surf(-l / 2 - 0.1, l / 2 + 0.1, -th / 2 - 0.25, th / 2 + 0.25, () => 0.13, 'lock gate', { deck: false }); for (const s of [-1, 1]) g.bareRail([-l / 2 + 0.3, 1.05, s * (th / 2 + 0.15)], [l / 2 - 0.3, 1.05, s * (th / 2 + 0.15)], 'lock rail', big ? 0xffc628 : 0xffffff);
  }
  // the beam that shuts a small one, bollards by a big one
  for (const [x, z, s] of [[ax, az, -1], [bx, bz, 1]] as const) { const dx = ((bx - ax) / L) * s, dz = ((bz - az) / L) * s; if (!big) { const e = V(x + dx * 4.4, top + 0.75, z + dz * 4.4); if (inside(c, e.x, e.z)) { c.P.bar(V(x - dx, top + 0.6, z - dz), e, 0.2, 0xffffff, 4); c.P.bar(V(x + dx * 3.6, top + 0.72, z + dz * 3.6), e, 0.24, DARK, 4); W.addRail(new Rail(V(x - dx, top + 0.82, z - dz), e.clone().setY(e.y + 0.2), 'balance beam')); } } else for (const k of [2.5, 6]) { const px = x + dx * k, pz = z + dz * k; if (clear(c, px, pz, 0.3)) { const g = new Frame(c, px, pz, 0, W.terrainAt(px, pz)); g.geo(c.P, new THREE.CylinderGeometry(0.4, 0.3, 0.8, 10), INKY, 0, 0.4, 0); g.solid(0, 0, 0.38, 0.38, 0.8, 'bollard'); } } }
  count(c, 'lock gates');
}

const RINGS = ['#fff4dc', '#e8743a', '#f6b03a', '#f2e05a', '#5ecf8a', '#2fb0d8', '#1f7fd0'];
/** a pool of colours, hottest in the middle; it steams */
function spring(c: Ctx, f: Feat) {
  const area = f.shape === 'area' && f.area > 6, r = area ? Math.sqrt(f.area / Math.PI) : 1.6 + at01(f.x, f.z) * 2.4, ring = (k: number) => { const o: number[] = []; if (area) for (let i = 0; i < f.pts.length; i += 2) o.push(f.x + (f.pts[i] - f.x) * k, f.z + (f.pts[i + 1] - f.z) * k); else for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU, q = r * k * (0.88 + 0.2 * at01(i, f.x)); o.push(f.x + Math.cos(a) * q, f.z + Math.sin(a) * q); } return o; };
  if (!inside(c, f.x, f.z, 6)) return; [1.55, 1.3, 1.14, 1, 0.86, 0.72, 0.45].forEach((k, i) => c.ink.push({ t: 'poly', outer: ring(k), fill: RINGS[i] })); puff(c, f.x, f.z, c.world.terrainAt(f.x, f.z) + 0.2, clamp(r * 0.35, 0.5, 3)); count(c, 'hot springs');
}
function puff(c: Ctx, x: number, z: number, y: number, s: number) {
  c.fleet.kind('steam', { name: 'steam', paint(q) { for (let i = 0; i < 9; i++) { const a = i * 2.4, d = i ? 0.42 + (i % 3) * 0.16 : 0; q.geo(new THREE.IcosahedronGeometry(i ? 0.26 - (i % 3) * 0.05 : 0.36, 1).scale(1, 0.8, 1), 0xffffff, new THREE.Matrix4().setPosition(Math.cos(a) * d, 0.12 + (i % 4) * 0.09, Math.sin(a) * d)); } } });
  for (let i = 0; i < 2; i++) { const o = at01(x, z, i) + i * 0.5; c.fleet.add('steam', x, z, 4, (t, m) => { const k = (t * 0.16 + o) % 1, e = s * Math.sin(Math.PI * k) * 1.3 + 0.001; m.makeScale(e, e, e).setPosition(x + Math.sin(k * 5 + o * 9) * s * 0.5, y + k * s * 4, z + Math.cos(k * 4) * s * 0.4); }); }
}
function geysers(c: Ctx) {
  const l = feats(c, 'geyser').filter((f) => clear(c, f.x, f.z, 0.8, 8)).map((f) => ({ f, H: clamp(metres(f.t['geyser:height']) ?? 3 + at01(f.x, f.z) * 9, 0.6, 55) })).sort((a, b) => b.H - a.H).slice(0, 110);
  if (!l.length) return;
  c.fleet.kind('jet', { name: 'geyser', paint(q) { // a metre high, a metre across, to be stretched
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU, d = i ? 0.16 : 0; q.geo(new THREE.CylinderGeometry(0.12, 0.2, 0.86 - i * 0.05, 7, 1, true), i % 2 ? 0x9adcff : 0xffffff, new THREE.Matrix4().makeRotationZ(i ? 0.09 * Math.cos(a) : 0).setPosition(Math.cos(a) * d, 0.42, Math.sin(a) * d)); }
    for (let i = 0; i < 9; i++) { const a = i * 2.4, h = 0.72 + (i % 4) * 0.08, d = 0.16 + (i % 3) * 0.12; q.geo(new THREE.IcosahedronGeometry(0.2 - (i % 3) * 0.03, 1).scale(1, 0.34, 1), i % 3 ? 0xffffff : 0xcdeeff, new THREE.Matrix4().setPosition(Math.cos(a) * d, h, Math.sin(a) * d)); } } });
  l.forEach(({ f, H }, i) => {
    const y = c.world.terrainAt(f.x, f.z), r = clamp(H * 0.1, 0.5, 2.6), R = r * 1.9 + 0.8, wait = 9 + at01(f.x, f.z, 2) * 16 + H * 0.4, last = 4 + H * 0.12, o = at01(f.z, f.x) * wait;
    for (const [k, col] of [[2.2, '#f4ecdc'], [1.5, '#e6d6bc'], [0.8, '#8fd0e8']] as const) c.ink.push({ t: 'poly', outer: Array.from({ length: 14 }, (_, j) => [f.x + Math.cos((j / 14) * TAU) * R * k * (0.85 + 0.25 * at01(j, i)), f.z + Math.sin((j / 14) * TAU) * R * k * (0.85 + 0.25 * at01(i, j))]).flat(), fill: col });
    // its cone, a ramp all round
    const g = new Frame(c, f.x, f.z, 0, y), h = clamp(H * 0.035, 0.18, 1.1); g.geo(c.P, new THREE.CylinderGeometry(r * 0.95, R, h, 14, 1, true), CREAM, 0, h / 2, 0); g.geo(c.P, new THREE.CylinderGeometry(r * 0.9, r * 0.9, 0.02, 12), 0x4ab8e8, 0, h - 0.05, 0); c.world.add({ minX: f.x - R, maxX: f.x + R, minZ: f.z - R, maxZ: f.z + R, name: 'geyser', height: (px: number, pz: number) => { const d = Math.hypot(px - f.x, pz - f.z); return d > R ? -Infinity : y + h * clamp((R - d) / (R - r * 0.95), 0, 1); } });
    const at = (t: number) => { const k = (t + o) % (wait + last); if (k > last) return k > wait + last - 1.6 ? 0.5 * Math.abs(Math.sin(k * 9)) : 0; return H * Math.min(1, k * 1.6, (last - k) * 0.9) * (0.92 + 0.08 * Math.sin(k * 13)); };
    c.fleet.add('jet', f.x, f.z, 3, (t, m) => { const e = at(t), w = e > 0.05 ? r * 2.1 : 0.001; m.makeScale(w, Math.max(0.001, e), w).setPosition(f.x, y + h * 0.7, f.z); }); if (H > 2.4) c.fleet.blows.push({ x: f.x, z: f.z, r: R * 0.95, y, h: (t) => Math.min(24, at(t)) }); if (i % 3 === 0) puff(c, f.x, f.z, y + h, r); count(c, 'geysers');
  });
}
