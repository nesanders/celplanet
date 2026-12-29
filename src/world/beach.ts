import type { MapData } from '../geo/mapdata';
import { bounds, pointInRing } from '../geo/geom';
import type { World } from './collision';
import { clamp } from '../core/math';

// Beaches. The water is kept on the terrain's grid, so where sand met sea there was a little cliff in
// steps a grid square across. Here the ground about a beach is laid again as a gentle slope going
// down into shallows, and what's wet and what's dry with it, so that the water's edge is a smooth
// line. (venues/surf.ts runs the waves along it.)

export interface Beach { /** how wet it is round about each grid sample: a half is the water's edge */ f: Float32Array; /** samples near a beach */ near: Uint8Array }

/** how much the shore rises (and the bed falls) from the water's edge to where it's all one or the other */
const RISE = 2.9, FALL = 4.4;

export function gradeBeaches(md: MapData, world: World, urban: Uint8Array) {
  const sands = md.areas.filter((a) => a.beach); if (!sands.length || world.waterY.every((y) => isNaN(y))) return;
  const t = world.terrain, n = t.n, d = t.data, Y = world.waterY, sand = new Uint8Array(n * n), near = new Uint8Array(n * n), held = new Uint8Array(n * n), M = Math.max(2, Math.ceil(20 / t.step)), X = (i: number) => t.x0 + i * t.step, Z = (j: number) => t.z0 + j * t.step, I = (x: number) => clamp(Math.round((x - t.x0) / t.step), 0, n - 1), J = (z: number) => clamp(Math.round((z - t.z0) / t.step), 0, n - 1);
  for (const a of sands) { const b = bounds(a.outer); for (let j = J(b.minZ); j <= J(b.maxZ); j++) for (let i = I(b.minX); i <= I(b.maxX); i++) if (pointInRing(X(i), Z(j), a.outer) && !a.holes.some((h) => pointInRing(X(i), Z(j), h))) { sand[j * n + i] = 1; for (let q = Math.max(0, j - M); q <= Math.min(n - 1, j + M); q++) near.fill(1, q * n + Math.max(0, i - M), q * n + Math.min(n - 1, i + M) + 1); } }
  // (what's built stays as it was, and the ground right by it)
  const hold = (x: number, z: number) => { const i = I(x), j = J(z); for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) if (i + p >= 0 && i + p < n && j + q >= 0 && j + q < n) held[(j + q) * n + i + p] = 1; };
  const run = (p: number[], shut: boolean) => { for (let k = 0; k + (shut ? 0 : 2) < p.length; k += 2) { const e = (k + 2) % p.length, l = Math.hypot(p[e] - p[k], p[e + 1] - p[k + 1]), m = Math.max(1, Math.ceil(l / t.step)); for (let q = 0; q <= m; q++) hold(p[k] + ((p[e] - p[k]) * q) / m, p[k + 1] + ((p[e + 1] - p[k + 1]) * q) / m); } };
  for (const b of md.buildings) if (near[J(b.outer[1]) * n + I(b.outer[0])]) run(b.outer, true);
  for (const r of md.roads) if (!r.bridge && !/path|footway|track|steps/.test(r.cls)) run(r.pts, false);
  let f = new Float32Array(n * n); for (let k = 0; k < n * n; k++) f[k] = isNaN(Y[k]) ? 0 : 1;
  const G = [0.09, 0.24, 0.34, 0.24, 0.09];
  for (const s of [1, n, 1, n, 1, n]) { const o = new Float32Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let v = 0; for (let q = -2; q <= 2; q++) v += f[s === 1 ? j * n + clamp(i + q, 0, n - 1) : clamp(j + q, 0, n - 1) * n + i] * G[q + 2]; o[j * n + i] = v; } f = o; }
  const was = Y.slice(), level = (k: number) => { if (!isNaN(was[k])) return was[k]; const i = k % n, j = (k / n) | 0; for (let r = 1; r <= M + 1; r++) for (let q = -r; q <= r; q++) for (let p = -r; p <= r; p++) { if (Math.max(Math.abs(p), Math.abs(q)) !== r || i + p < 0 || i + p >= n || j + q < 0 || j + q >= n) continue; const y = was[(j + q) * n + i + p]; if (!isNaN(y)) return y; } return NaN; };
  for (let k = 0; k < n * n; k++) {
    if (!near[k] || urban[k] || world.brink?.[k] || f[k] < 0.015) continue; const wet = !isNaN(was[k]), out = 0.5 - f[k];
    if (held[k] || !wet && !sand[k] && f[k] < 0.3) { f[k] = wet ? Math.max(f[k], 0.56) : Math.min(f[k], 0.44); if (held[k] || !wet) continue; }
    const y = level(k); if (isNaN(y)) continue;
    if (out > 0) { const h = y + out * RISE + 0.03; d[k] = wet ? h : d[k] + (h - d[k]) * Math.min(1, f[k] / 0.12); if (!wet) d[k] = Math.max(d[k], y + 0.03); Y[k] = NaN; if (world.sea) world.sea[k] = 0; }
    else { d[k] = y + out * FALL - 0.03; if (!wet) { Y[k] = y; if (world.sea) world.sea[k] = 1; } }
  }
  world.beach = { f, near };
}
