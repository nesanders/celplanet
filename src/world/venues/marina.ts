import * as THREE from 'three';
import type { Venue } from '../../geo/venues';
import { bounds, pointInRing } from '../../geo/geom';
import { clamp, mulberry32 } from '../../core/math';
import { CREAM, INKY, PAL, STEEL, WOOD, count, Frame, type Ctx } from './kit';

// Marinas: floating docks out from the shore with boats tied up either side, all of it to roll
// along and hop between.

const TEAK = 0xe8b878, HULL = [0xfff6e0, 0xff4f6a, 0x2f6ad8, 0x24c8bc, 0xffc628, 0xfff6e0, 0x4a3a78];

export function marina(c: Ctx, v: Venue, seed: number) {
  const W = c.world, rnd = mulberry32(seed), b = bounds(v.outer), H = c.md.half - 10, S = 4, G = 24;
  /** open water with nothing on or over it */
  const wet = (x: number, z: number) => { if (Math.abs(x) > H || Math.abs(z) > H) return NaN; const w = W.waterAt(x, z); return isNaN(w) || W.groundAt(x, z) - w > 0.15 || c.roads.clearance(x, z) < 1.2 ? NaN : w; };
  const near = (x: number, z: number) => pointInRing(x, z, v.outer) || [[G, 0], [-G, 0], [0, G], [0, -G], [G * 0.7, G * 0.7], [-G * 0.7, G * 0.7], [G * 0.7, -G * 0.7], [-G * 0.7, -G * 0.7]].some(([p, q]) => pointInRing(x + p, z + q, v.outer));
  type Dock = { x: number; z: number; dx: number; dz: number; L: number; land: number; y: number; sc: number };
  const can: Dock[] = [];
  for (let x = b.minX - G; x <= b.maxX + G; x += S) for (let z = b.minZ - G; z <= b.maxZ + G; z += S) {
    if (Math.abs(x) > H || Math.abs(z) > H || !isNaN(W.waterAt(x, z)) || !near(x, z)) continue;
    const t = W.terrainAt(x, z); if (W.groundAt(x, z) - t > 0.06) continue;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a); if (isNaN(wet(x + dx * 7, z + dz * 7))) continue;
      const y = wet(x + dx * 7, z + dz * 7); if (t - y > 3.6 || t - y < -0.2) continue;
      // (how far out, with room for boats either side)
      let L = 6; for (; L < 58; L += 2) { let ok = true; for (const s of L < 10 ? [-1.5, 0, 1.5] : [-9, -4.5, -1.5, 1.5, 4.5, 9]) { const w = wet(x + dx * (L + 2) - dz * s, z + dz * (L + 2) + dx * s); if (isNaN(w) || Math.abs(w - y) > 0.15) { ok = false; break; } } if (!ok) break; }
      if (L < 18) continue;
      let inside = 0; for (let q = 6; q < L; q += 4) if (pointInRing(x + dx * q, z + dz * q, v.outer)) inside++;
      can.push({ x, z, dx, dz, L, land: t, y, sc: Math.min(L, 46) + inside * 3 - (t - y) * 4 + rnd() * 3 });
    }
  }
  can.sort((p, q) => q.sc - p.sc);
  const done: Dock[] = [], most = clamp(Math.round(((b.maxX - b.minX) * (b.maxZ - b.minZ)) / 2600), 1, 5);
  for (const d of can) {
    if (done.length >= most) break;
    const ends = (o: Dock) => [0, 0.5, 1].map((t) => [o.x + o.dx * o.L * t, o.z + o.dz * o.L * t]);
    if (done.some((o) => ends(o).some(([px, pz]) => ends(d).some(([qx, qz]) => Math.hypot(px - qx, pz - qz) < 25)))) continue;
    done.push(d); dock(c, d, rnd, Math.floor(rnd() * 8));
  }
  if (done.length) count(c, 'marinas');
}

function dock(c: Ctx, d: { x: number; z: number; dx: number; dz: number; L: number; land: number; y: number }, rnd: () => number, tint: number) {
  const D = 0.5, f = new Frame(c, d.x, d.z, Math.atan2(d.dz, d.dx), d.y + D), W = c.world, { P } = c;
  // (from the last of the land: a gangway down to it)
  let u0 = 0; while (u0 < 7) { const p = f.p(u0 + 0.5, 0, 0); if (!isNaN(W.waterAt(p.x, p.z))) break; u0 += 0.5; }
  const e = f.p(u0 - 0.6, 0, 0), top = W.terrainAt(e.x, e.z) - f.base, g = Math.max(3.5, Math.abs(top) * 2.6), a = u0 - 0.8, m = a + g, L = Math.max(m + 8, d.L);
  f.sheet(P, f.p(a, top + 0.03, 0.9), f.p(m, 0.02, 0.9), f.p(m, 0.02, -0.9), f.p(a, top + 0.03, -0.9), STEEL, INKY);
  f.surf(a, m, -0.9, 0.9, (u) => top + 0.03 + ((0 - top) * (u - a)) / g, 'gangway');
  for (const s of [-0.9, 0.9]) f.bareRail([a, top + 1, s], [m, 1, s], 'gangway rail', CREAM, true, 0.04);
  const deck = (u: number, w: number, lu: number, lw: number) => { f.box(P, u, -0.1, w, lu, 0.2, lw, TEAK); f.box(P, u, -0.38, w, lu * 0.96, 0.4, lw * 0.8, 0x8a7ab0); };
  deck((m + L) / 2 - 0.2, 0, L - m + 0.4, 2.4); f.surf(m - 0.4, L, -1.2, 1.2, () => 0, 'dock');
  for (let u = m + 1; u < L; u += 1.6) f.box(c.D, u, 0.004, 0, 0.06, 0.02, 2.4, 0xc08a50);
  for (const s of [-1, 1]) f.rail([m, 0.05, s * 1.2], [L, 0.05, s * 1.2], 'dock edge', 'coping');
  // fingers out to either side with a boat along each
  let k = 0;
  for (let u = m + 3.6; u < L - 1; u += 5.4) for (const s of [-1, 1]) {
    const F = 7.2; deck(u, s * (1.2 + F / 2), 0.9, F); f.surf(u - 0.45, u + 0.45, s > 0 ? 1.2 : -1.2 - F, s > 0 ? 1.2 + F : -1.2, () => 0, 'dock'); f.rail([u, 0.05, s * 1.4], [u, 0.05, s * (1 + F)], 'dock edge', 'coping');
    f.bar(P, [u, -1.4, s * (1.5 + F)], [u, 1.5, s * (1.5 + F)], 0.13, WOOD, 7); f.solid(u, s * (1.5 + F), 0.12, 0.12, 1.5, 'mooring post');
    if (rnd() < 0.8) boat(f.sub(u + 2.5, s * 5.2, (s * Math.PI) / 2, -D), rnd, HULL[(tint + k) % HULL.length], PAL[(tint + k * 3) % 8]);
    k++;
  }
  // bollards, a lamp and a lifebelt
  for (let u = m + 1.5; u < L; u += 5.4) for (const s of [-1, 1]) f.geo(c.D, new THREE.CylinderGeometry(0.1, 0.08, 0.28, 7), INKY, u, 0.14, s * 1.02);
  for (let u = m + 6; u < L; u += 15) { f.bar(P, [u, 0, 0.95], [u, 2.5, 0.95], 0.05, INKY, 5); f.box(c.G, u, 2.6, 0.95, 0.26, 0.24, 0.26, 0xfff2b8); }
  f.geo(P, new THREE.TorusGeometry(0.33, 0.09, 6, 12).rotateY(Math.PI / 2), 0xff4f3a, L - 0.4, 0.75, 0); f.bar(P, [L - 0.4, 0, 0], [L - 0.4, 0.45, 0], 0.05, CREAM, 5);
  count(c, 'floating docks');
}

/** afloat at the frame's own ground, bow towards +u */
function boat(f: Frame, rnd: () => number, hull: number, trim: number) {
  const { P, D } = f.k, sail = rnd() < 0.5, L = 6 + rnd() * 1.6, w = sail ? 1.05 : 1.25, h = sail ? 0.75 : 0.85, n = 9;
  // the hull: cross-sections from a square stern to a pointed bow
  const wide = (t: number) => w * (t < 0.55 ? 0.86 + 0.14 * Math.sin((t / 0.55) * 1.57) : Math.max(0.02, Math.cos(((t - 0.55) / 0.45) * 1.57) ** 0.8)), up = (t: number) => h + 0.28 * t * t;
  const at = (t: number, s: number, y: number, k = 1) => f.p(-L / 2 + L * t * (y < 0.1 ? 0.95 : 1), y, s * wide(t) * k);
  for (let i = 0; i < n; i++) { const a = i / n, b = (i + 1) / n; for (const s of [-1, 1]) { const q = [at(a, s, -0.35, 0.6), at(b, s, -0.35, 0.6), at(b, s, up(b) - 0.16), at(a, s, up(a) - 0.16), at(b, s, up(b)), at(a, s, up(a))]; if (s > 0) { P.quad(q[0], q[1], q[2], q[3], hull); P.quad(q[3], q[2], q[4], q[5], trim); } else { P.quad(q[3], q[2], q[1], q[0], hull); P.quad(q[5], q[4], q[2], q[3], trim); } } P.quad(at(a, 1, up(a) - 0.04), at(b, 1, up(b) - 0.04), at(b, -1, up(b) - 0.04), at(a, -1, up(a) - 0.04), TEAK); }
  P.quad(at(0, 1, up(0)), at(0, 1, -0.35, 0.6), at(0, -1, -0.35, 0.6), at(0, -1, up(0)), hull); P.quad(at(0, -1, up(0)), at(0, -1, -0.35, 0.6), at(0, 1, -0.35, 0.6), at(0, 1, up(0)), hull);
  f.surf(-L / 2, L / 2, -w, w, (u, v) => { const t = u / L + 0.5; return Math.abs(v) <= wide(t) + 0.03 ? up(t) - 0.02 : -Infinity; }, sail ? 'sailing boat' : 'motor boat');
  for (const s of [-1, 1]) for (const [a, b] of [[0, 0.55], [0.55, 0.85]]) f.rail([-L / 2 + L * a, up(a) + 0.03, s * wide(a)], [-L / 2 + L * b, up(b) + 0.03, s * wide(b)], 'gunwale', 'coping');
  if (sail) {
    const M = L * 1.25, u = 0.5; f.bar(P, [u, h, 0], [u, h + M, 0], 0.055, STEEL, 6); f.solid(u, 0, 0.07, 0.07, h + M, 'mast');
    f.box(P, u - 0.7, h + 0.2, 0, 2.2, 0.42, w * 1.1, CREAM); f.surf(u - 1.8, u + 0.4, -w * 0.55, w * 0.55, () => h + 0.41, 'cabin roof');
    f.bareRail([u - 0.1, h + 1.25, 0], [-L / 2 + 0.2, h + 1.25, 0], 'boom', trim, false, 0.07); f.bar(D, [u, h + M - 0.1, 0], [L / 2 - 0.1, h + 0.3, 0], 0.012, STEEL, 3); f.bar(D, [u, h + M - 0.1, 0], [-L / 2, h, 0], 0.012, STEEL, 3); for (const s of [-1, 1]) f.bar(D, [u, h + M * 0.7, 0], [u, h, s * w * 0.95], 0.012, STEEL, 3);
    const p = f.p(u, h + M, 0), q = f.p(u - 0.6, h + M - 0.14, 0), r = f.p(u, h + M - 0.3, 0); D.tri(p, q, r, trim); D.tri(r, q, p, trim);
  } else {
    f.box(P, -0.1, h + 0.32, 0, 1.7, 0.7, w * 1.25, CREAM); const a = f.p(0.75, h + 0.66, -w * 0.6), b = f.p(0.75, h + 0.66, w * 0.6), c = f.p(0.3, h + 1.2, w * 0.56), d = f.p(0.3, h + 1.2, -w * 0.56); f.sheet(P, a, b, c, d, 0x8ad4f0); f.box(P, -0.4, h + 1.24, 0, 1.5, 0.07, w * 1.2, trim); for (const s of [-1, 1]) f.bar(D, [-1.05, h + 0.6, s * w * 0.55], [-1.05, h + 1.22, s * w * 0.55], 0.03, STEEL, 4);
    f.surf(-1.15, 0.35, -w * 0.6, w * 0.6, () => h + 1.28, 'cabin roof'); f.box(P, -L / 2 - 0.18, h - 0.05, 0, 0.36, 0.7, 0.4, INKY);
  }
  count(f.k, 'moored boats');
}
