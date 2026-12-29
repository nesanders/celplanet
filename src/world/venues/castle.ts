import * as THREE from 'three';
import { minRect, pointInRing, ringArea, type Pts } from '../../geo/geom';
import type { Feat } from '../../geo/features';
import { Oriented, Rail, WallSeg } from '../collision';
import { clamp } from '../../core/math';
import { V, at01, clear, feats, inside } from './common';
import { DARK, INKY, WOOD, count, Frame, type Ctx } from './kit';

// Castles and walled towns: walls you can walk along, with their battlements to hop between and a
// way up at the ends, gates with their portcullis half down, the ramparts of forts, and cannons.

const STONE = [[0xd8c8a8, 0xc4b290, 0xeadcc0], [0xc8c0c8, 0xb0a8b4, 0xdcd6dc], [0xd0a884, 0xbc9270, 0xe6c8a4]], look = (x: number, z: number) => STONE[Math.floor(at01(Math.round(x / 900), Math.round(z / 900)) * 3)];

export function* castles(c: Ctx): Generator<void> {
  let n = 0;
  for (const b of c.md.barriers) if (b.old === 'city' && b.whole) { rampart(c, b.pts, 2.4, 6.2); if (++n % 6 === 0) yield; }
  for (const r of c.md.old.ruins) if (r.kind === 'mass' && r.whole >= 1 && r.area > 12) { crown(c, r.outer, r.h ?? 5); yield; }
  // (a fort's own outline is its rampart, unless its walls are on the map as well)
  for (const f of feats(c, 'fort').slice(0, 4)) if (f.area > 900 && f.area < 260000 && !c.md.barriers.some((b) => b.old === 'city' && pointInRing(b.pts[0], b.pts[1], f.pts)) && !c.md.buildings.some((b) => Math.abs(b.area - f.area) < f.area * 0.3 && pointInRing(b.outer[0], b.outer[1], f.pts))) { rampart(c, [...f.pts, f.pts[0], f.pts[1]], 4.6, clamp(f.h ?? 5, 3.5, 9)); guns(c, f); count(c, 'forts'); yield; }
  for (const f of feats(c, 'gate').slice(0, 16)) gate(c, f);
  for (const f of feats(c, 'cannon').slice(0, 60)) if (clear(c, f.x, f.z, 0.3)) cannon(new Frame(c, f.x, f.z, at01(f.x, f.z) * 6.28, c.world.terrainAt(f.x, f.z)));
}

/** merlons along an edge from a to b, standing on it */
function merlons(c: Ctx, a: THREE.Vector3, b: THREE.Vector3, hex: number, top: number) {
  const L = a.distanceTo(b), n = Math.floor(L / 1.9), ang = Math.atan2(b.z - a.z, b.x - a.x); if (n < 1) return;
  for (let i = 0; i < n; i++) { const p = a.clone().lerp(b, (i + 0.5) / n); c.P.box(1.1, 0.95, 0.5, p.x, p.y + 0.47, p.z, hex, -ang); c.P.box(1.16, 0.12, 0.56, p.x, p.y + 0.98, p.z, top, -ang); c.world.add(new Oriented(p.x, p.z, ang, p.y, -0.55, 0.55, -0.25, 0.25, () => 1.04, 'battlements')); }
}
/** a wall with a walk along the top of it: parapet outside, a low kerb inside, broken where a road goes through */
function rampart(c: Ctx, pts: Pts, th: number, H: number) {
  const W = c.world, k = look(pts[0], pts[1]), t = th / 2, n = pts.length / 2, shut = Math.hypot(pts[0] - pts[n * 2 - 2], pts[1] - pts[n * 2 - 1]) < 1, out = shut && ringArea(pts) < 0 ? -1 : 1;
  for (let i = 0; i + 1 < n; i++) {
    const ax = pts[i * 2], az = pts[i * 2 + 1], bx = pts[i * 2 + 2], bz = pts[i * 2 + 3], L = Math.hypot(bx - ax, bz - az); if (L < 0.4) continue;
    const ux = (bx - ax) / L, uz = (bz - az) / L, nx = uz * out, nz = -ux * out, m = Math.max(1, Math.round(L / 7));
    const at = (u: number) => { const x = ax + ux * u, z = az + uz * u; return { x, z, g: W.terrainAt(x, z) }; };
    let y0 = at(0).g + H;
    for (let j = 0; j < m; j++) {
      const a = at((L * j) / m), b = at((L * (j + 1)) / m), y1 = b.g + H, mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, ya = y0; y0 = y1;
      if (!inside(c, mx, mz, 3) || c.roads.clearance(mx, mz, true) < 1.4 || c.roads.clearance(a.x, a.z, true) < 0.6 || W.insideBuilding(mx, ya - 1, mz)) continue;
      const P = (p: typeof a, s: number, y: number, over = 0) => V(p.x + nx * s * t + ux * over, y, p.z + nz * s * t + uz * over), e0 = j ? 0 : -0.3, e1 = j + 1 < m ? 0 : 0.3, face = (p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3, s: THREE.Vector3, hex: number, flip: boolean) => (flip ? c.P.quad(s, r, q, p, hex) : c.P.quad(p, q, r, s, hex));
      for (const s of [-1, 1]) { const f = s * out > 0; face(P(a, s, a.g - 0.6, e0), P(b, s, b.g - 0.6, e1), P(b, s, y1, e1), P(a, s, ya, e0), k[0], f); face(P(a, s * 1.04, a.g - 0.6, e0), P(b, s * 1.04, b.g - 0.6, e1), P(b, s * 1.02, b.g + 1.1, e1), P(a, s * 1.02, a.g + 1.1, e0), k[1], f); }
      const up = [P(a, -1, ya, e0), P(b, -1, y1, e1), P(b, 1, y1, e1), P(a, 1, ya, e0)], g = new THREE.Vector3().subVectors(up[1], up[0]).cross(new THREE.Vector3().subVectors(up[3], up[0])).y; if (g > 0) c.P.quad(up[0], up[1], up[2], up[3], k[2]); else c.P.quad(up[3], up[2], up[1], up[0], k[2]);
      for (const [q, y, d] of [[a, ya, -1], [b, y1, 1]] as const) { const A = P(q, -1, q.g - 0.6, d < 0 ? e0 : e1), B = P(q, 1, q.g - 0.6, d < 0 ? e0 : e1), C = P(q, 1, y, d < 0 ? e0 : e1), E = P(q, -1, y, d < 0 ? e0 : e1); c.P.quad(A, B, C, E, k[1]); c.P.quad(E, C, B, A, k[1]); }
      const l = Math.hypot(b.x - a.x, b.z - a.z), base = Math.min(ya, y1); W.add(new Oriented(a.x, a.z, Math.atan2(uz, ux), base - H, e0, l + e1, -t, t, (u) => H + (ya - base) + ((y1 - ya) * clamp(u, 0, l)) / l, 'castle wall'));
      for (const s of [-1, 1]) if (l > 2.5) W.addWall(new WallSeg(P(a, s, 0).x, P(a, s, 0).z, P(b, s, 0).x, P(b, s, 0).z, Math.max(a.g, b.g), base, -uz * nx * s + ux * nz * s > 0 ? 1 : -1, 'castle wall'));
      merlons(c, P(a, 0.86, ya), P(b, 0.86, y1), k[0], k[2]); W.addRail(new Rail(P(a, -1, ya + 0.05), P(b, -1, y1 + 0.05), 'castle wall', 'coping'));
      // arrow slits
      c.D.box(0.16, 1.2, 0.06, mx + nx * (t * 1.03), (ya + y1) / 2 - 2, mz + nz * (t * 1.03), INKY, -Math.atan2(uz, ux));
      // now and then a stair up the inside
      if ((i * 7 + j) % 5 === 2 && l > 6 && !stair(c, a.x, a.z, ux, uz, -nx, -nz, t, l, a.g, Math.min(ya, y1), k)) continue;
      count(c, 'castle walls');
    }
  }
}
function stair(c: Ctx, x: number, z: number, ux: number, uz: number, ox: number, oz: number, t: number, L: number, g: number, top: number, k: number[]) {
  const w = 1.7, R = Math.min(L + 5, 12), cx = x + ox * (t + w / 2), cz = z + oz * (t + w / 2);
  for (let i = 0; i <= 4; i++) if (!clear(c, cx + ux * R * (i / 4), cz + uz * R * (i / 4), 0.5)) return false;
  const n = 14, H = top - g, ang = Math.atan2(uz, ux); for (let i = 0; i < n; i++) { const h = (H * (i + 1)) / n; c.P.box(R / n + 0.02, h + 0.8, w, cx + ux * R * ((i + 0.5) / n), g + h / 2 - 0.4, cz + uz * R * ((i + 0.5) / n), i % 2 ? k[0] : k[2], -ang); }
  c.world.add(new Oriented(cx, cz, ang, g, 0, R, -w / 2, w / 2, (u) => (H * u) / R, 'castle stair')); c.world.addRail(new Rail(V(cx + (ox * w) / 2, g + 0.1, cz + (oz * w) / 2), V(cx + ux * R + (ox * w) / 2, top + 0.1, cz + uz * R + (oz * w) / 2), 'castle stair', 'coping')); return true;
}
/** battlements round the top of a wall that's mapped as the ground it stands on */
function crown(c: Ctx, o: Pts, H: number) {
  const k = STONE[1], n = o.length; for (let i = 0; i < n; i += 2) { const a = V(o[i], 0, o[i + 1]), b = V(o[(i + 2) % n], 0, o[(i + 3) % n]); if (a.distanceTo(b) < 2.2 || c.world.groundAt(a.x, a.z) - c.world.terrainAt(a.x, a.z) < H * 0.4) continue; const m = a.clone().lerp(b, 0.5), dx = (b.z - a.z) / a.distanceTo(b), dz = -(b.x - a.x) / a.distanceTo(b), s = pointInRing(m.x + dx * 0.4, m.z + dz * 0.4, o) ? 0.35 : -0.35; for (const p of [a, b]) { p.x += dx * s; p.z += dz * s; p.y = c.world.groundAt(p.x, p.z); } if (Math.abs(a.y - b.y) < 1.5) merlons(c, a, b, k[0], k[2]); }
}

/** two towers and an arch between them over the road, the portcullis half up */
function gate(c: Ctx, f: Feat) {
  let r: { x: number; z: number; a: number; w: number } | null = null, best = 9;
  for (const q of c.md.roads) for (let i = 0; i + 3 < q.pts.length; i += 2) { const ax = q.pts[i], az = q.pts[i + 1], dx = q.pts[i + 2] - ax, dz = q.pts[i + 3] - az, l = dx * dx + dz * dz || 1, t = clamp(((f.x - ax) * dx + (f.z - az) * dz) / l, 0, 1), d = Math.hypot(ax + dx * t - f.x, az + dz * t - f.z); if (d < best) { best = d; r = { x: ax + dx * t, z: az + dz * t, a: Math.atan2(dz, dx), w: q.width }; } }
  if (!r) return; const y = c.world.terrainAt(r.x, r.z), hw = Math.max(2.2, r.w / 2 + 0.6), H = 7.5, k = look(r.x, r.z), T = 1.7; if (!inside(c, r.x, r.z, 9)) return;
  const g = new Frame(c, r.x, r.z, r.a, y); for (const s of [-1, 1]) { const p = g.p(0, 0, s * (hw + T)); if (c.world.groundAt(p.x, p.z) - c.world.terrainAt(p.x, p.z) > 0.5) return; }
  for (const s of [-1, 1]) { g.geo(c.P, new THREE.CylinderGeometry(T, T * 1.1, H + 2.6, 12), k[0], 0, H / 2 + 0.4, s * (hw + T)); g.geo(c.P, new THREE.CylinderGeometry(T * 1.22, T * 1.05, 0.9, 12), k[1], 0, H + 1.7, s * (hw + T)); g.geo(c.P, new THREE.ConeGeometry(T * 1.35, 3, 12), 0xe83a4a, 0, H + 3.6, s * (hw + T)); g.solid(0, s * (hw + T), T * 0.9, T * 0.9, H + 2.1, 'gate tower'); g.box(c.D, T * 1.02, H * 0.6, s * (hw + T), 0.1, 1.2, 0.2, INKY); }
  g.box(c.P, 0, H - 0.9, 0, T * 1.7, 2.4, hw * 2, k[0]); g.box(c.P, 0, H + 0.34, 0, T * 1.8, 0.1, hw * 2, k[2]); g.surf(-T * 0.9, T * 0.9, -hw, hw, () => H + 0.4, 'gatehouse', { deck: true, under: 2.5 }); for (const s of [-1, 1]) { const a = g.p(s * T * 0.7, H + 0.4, -hw), b = g.p(s * T * 0.7, H + 0.4, hw); merlons(c, a, b, k[0], k[2]); }
  for (let v = -hw + 0.4; v < hw; v += 0.7) g.bar(c.P, [0, H - 2, v], [0, H - 3.1, v], 0.07, DARK, 4); for (const h of [H - 2.3, H - 2.8]) g.bar(c.P, [0, h, -hw], [0, h, hw], 0.06, DARK, 4);
  count(c, 'castle gates');
}
function guns(c: Ctx, f: Feat) { const m = minRect(f.pts); for (let i = 0; i < f.pts.length; i += 2) { if (i % 4) continue; const x = f.pts[i] + (m.cx - f.pts[i]) * 0.12, z = f.pts[i + 1] + (m.cz - f.pts[i + 1]) * 0.12; if (clear(c, x, z, 1)) cannon(new Frame(c, x, z, Math.atan2(z - m.cz, x - m.cx), c.world.terrainAt(x, z))); } }
function cannon(g: Frame) {
  const P = g.k.P; g.geo(P, new THREE.CylinderGeometry(0.2, 0.3, 2.3, 10).rotateZ(-Math.PI / 2 + 0.12), DARK, 0.3, 0.95, 0); g.geo(P, new THREE.SphereGeometry(0.3, 8, 6), DARK, -0.85, 0.82, 0); g.geo(P, new THREE.TorusGeometry(0.22, 0.05, 5, 10).rotateY(Math.PI / 2), 0xffc628, 1.4, 1.08, 0);
  for (const s of [-1, 1]) { g.box(P, -0.3, 0.6, s * 0.36, 1.7, 0.4, 0.14, WOOD); for (const u of [-0.8, 0.35]) g.geo(P, new THREE.CylinderGeometry(0.32, 0.32, 0.12, 10).rotateX(Math.PI / 2), 0xa8704a, u, 0.32, s * 0.5); }
  g.solid(0, 0, 1.2, 0.5, 1.1, 'cannon'); g.rail([-0.9, 1.2, 0], [1.4, 1.35, 0], 'cannon'); for (let k = 0; k < 6; k++) g.geo(g.k.D, new THREE.SphereGeometry(0.15, 7, 5), DARK, -1.7 + (k % 3) * 0.3 + (k > 2 ? 0.15 : 0), k > 2 ? 0.38 : 0.14, 0.9); count(g.k, 'cannons');
}
