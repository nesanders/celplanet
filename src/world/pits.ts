import * as THREE from 'three';
import { bounds, pointInRing, ringArea, type Pts } from '../geo/geom';
import type { Surface } from './collision';

// Holes in the ground: bowls, swimming pools, diggings. The ground is a height field, so a pit is
// an outline and how far down it is at each point inside; its lip is always level with the ground
// round it, whatever the slope. The terrain's mesh is cut away over it (cutPits) and its own floor
// and sides are drawn in the gap (Pit.mesh).

/** an outline the ground isn't drawn in */
export interface Hole { outer: Pts; minX: number; maxX: number; minZ: number; maxZ: number }

export class Pit implements Surface {
  minX: number; maxX: number; minZ: number; maxZ: number;
  /** a round-sided pit launches you off its lip like a quarter pipe */
  vert: boolean;
  climb = new THREE.Vector2();
  /**
   * `deep` is how far down the floor is at a point; `round` the radius of the curve up to the lip as
   * a share of that depth (above 1; 0 for a flat bank `bank` metres wide)
   */
  constructor(private ground: (x: number, z: number) => number, public outer: Pts, public deep: (x: number, z: number) => number, public round = 1.2, public bank = 0, public name = 'bowl', public water = NaN) {
    const b = bounds(outer);
    this.minX = b.minX; this.maxX = b.maxX; this.minZ = b.minZ; this.maxZ = b.maxZ;
    this.vert = round > 0;
  }
  /** the nearest point of the lip: how far, and the way to it */
  private lip = { d: 0, x: 0, z: 0 };
  private near(x: number, z: number) {
    const r = this.outer, n = r.length, o = this.lip;
    let best = Infinity;
    for (let i = 0; i < n; i += 2) {
      const ax = r[i], az = r[i + 1], bx = r[(i + 2) % n] - ax, bz = r[(i + 3) % n] - az, l2 = bx * bx + bz * bz;
      let t = l2 > 0 ? ((x - ax) * bx + (z - az) * bz) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = ax + bx * t - x, dz = az + bz * t - z, d = dx * dx + dz * dz;
      if (d < best) { best = d; o.x = dx; o.z = dz; }
    }
    o.d = Math.sqrt(best);
    return o;
  }
  /** how far down it is, 0 outside */
  depth(x: number, z: number): number {
    if (x < this.minX || x > this.maxX || z < this.minZ || z > this.maxZ || !pointInRing(x, z, this.outer)) return 0;
    const D = this.deep(x, z), d = this.near(x, z).d;
    if (this.round <= 0) return D * Math.min(1, d / Math.max(0.05, this.bank));
    const R = D * this.round, reach = Math.sqrt(R * R - (R - D) * (R - D)), u = reach - d;
    return u <= 0 ? D : D - (R - Math.sqrt(Math.max(0, R * R - u * u)));
  }
  height(x: number, z: number) { return this.ground(x, z) - this.depth(x, z); }
  /** how far from the lip the last point asked about was */
  get edge() { return this.lip.d; }
  /** is (x, z) in it, or within `m` of its lip? points `climb` the way up and out if so */
  aim(x: number, z: number, m = 0.6): boolean {
    if (x < this.minX - m || x > this.maxX + m || z < this.minZ - m || z > this.maxZ + m) return false;
    const inside = pointInRing(x, z, this.outer), o = this.near(x, z);
    if (!inside && o.d > m) return false;
    const s = (inside ? 1 : -1) / Math.max(1e-6, o.d);
    if (o.d > 1e-4) this.climb.set(o.x * s, o.z * s);
    return true;
  }
  /** the outline `k` metres in from the lip, point for point */
  inset(k: number): Pts {
    const r = this.outer, m = r.length, o: Pts = [];
    for (let i = 0; i < m; i += 2) {
      const dx = r[(i + 2) % m] - r[(i + m - 2) % m], dz = r[(i + 3) % m] - r[(i + m - 1) % m], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l, s = pointInRing(r[i] + nx * 0.04, r[i + 1] + nz * 0.04, r) ? k : -k;
      o.push(r[i] + nx * s, r[i + 1] + nz * s);
    }
    return o;
  }
  /**
   * Its floor and sides as triangles, `size` metres across, with smooth normals: f is called for each.
   * Bands follow the lip round first (`band` 0 is the tiles under the coping, and `i` its place along
   * the outline), then the rest is a grid (band -1).
   */
  mesh(size: number, f: (p: THREE.Vector3[], n: THREE.Vector3[], band: number, i: number) => void) {
    const e = 0.03, N = (x: number, z: number, inX: number, inZ: number) => {
      // (sampled a hair inside, so the lip has the slope of the side below it, not of the ground beyond)
      const l = Math.hypot(inX - x, inZ - z) || 1, px = x + ((inX - x) / l) * 0.06, pz = z + ((inZ - z) / l) * 0.06;
      return new THREE.Vector3(this.height(px - e, pz) - this.height(px + e, pz), 2 * e, this.height(px, pz - e) - this.height(px, pz + e)).normalize();
    };
    const H = (x: number, z: number) => new THREE.Vector3(x, this.height(x, z), z), m = this.outer.length, steps = [0, 0.02, 0.15, 0.4], rings = steps.map((k) => this.inset(k));
    for (let b = 0; b < 3; b++) for (let i = 0; i < m; i += 2) {
      const j = (i + 2) % m, a = rings[b], c = rings[b + 1], q = [[a[i], a[i + 1]], [a[j], a[j + 1]], [c[j], c[j + 1]], [c[i], c[i + 1]]], P = q.map(([x, z]) => H(x, z)), mx = (c[i] + c[j]) / 2 + (c[i] + c[j] - a[i] - a[j]), mz = (c[i + 1] + c[j + 1]) / 2 + (c[i + 1] + c[j + 1] - a[i + 1] - a[j + 1]), M = q.map(([x, z]) => N(x, z, mx, mz));
      const up = (P[1].z - P[0].z) * (P[2].x - P[0].x) - (P[1].x - P[0].x) * (P[2].z - P[0].z) > 0;
      for (const t of up ? [[0, 1, 2], [0, 2, 3]] : [[0, 2, 1], [0, 3, 2]]) f(t.map((k) => P[k]), t.map((k) => M[k]), b === 1 ? 0 : 1, i / 2);
    }
    const core = this.inset(0.32);
    const i0 = Math.floor(this.minX / size), i1 = Math.ceil(this.maxX / size), j0 = Math.floor(this.minZ / size), j1 = Math.ceil(this.maxZ / size);
    for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) {
      const q = [i * size, j * size, (i + 1) * size, j * size, (i + 1) * size, (j + 1) * size, i * size, (j + 1) * size];
      const whole = [0, 1, 2, 3].every((k) => pointInRing(q[k * 2], q[k * 2 + 1], core)) && this.near((q[0] + q[2]) / 2, (q[1] + q[5]) / 2).d > size + 0.32;
      // (an outline's piece in a square may be any shape: it's cut into triangles afterwards, with no
      // corners along the square's sides but where the outline crosses them, so neighbours meet exactly)
      for (const piece of whole ? [q] : loose(clipBox(core, q[0], q[1], q[2], q[5]))) {
        if (piece.length < 6 || Math.abs(ringArea(piece)) < 1e-4) continue;
        let mx = 0, mz = 0; const m = piece.length / 2;
        for (let k = 0; k < m; k++) { mx += piece[k * 2] / m; mz += piece[k * 2 + 1] / m; }
        const P: THREE.Vector3[] = [], M: THREE.Vector3[] = [];
        for (let k = 0; k < m; k++) { const x = piece[k * 2], z = piece[k * 2 + 1]; P.push(H(x, z)); M.push(N(x, z, mx, mz)); }
        for (let k = 1; k + 1 < m; k++) {
          // (facing up, whichever way round the piece came out)
          const up = (P[k].z - P[0].z) * (P[k + 1].x - P[0].x) - (P[k].x - P[0].x) * (P[k + 1].z - P[0].z) > 0;
          const a = up ? k : k + 1, b = up ? k + 1 : k;
          f([P[0], P[a], P[b]], [M[0], M[a], M[b]], -1, 0);
        }
      }
    }
  }
}

/** the part of any outline inside an upright box */
function clipBox(ring: Pts, x0: number, z0: number, x1: number, z1: number): Pts {
  let p = ring;
  for (const [ax, az, bx, bz] of [[x0, z0, x1, z0], [x1, z0, x1, z1], [x1, z1, x0, z1], [x0, z1, x0, z0]]) if (p.length >= 6) p = half(p, ax, az, bx, bz, SIGN as 1 | -1);
  return p.length >= 6 ? p : [];
}
const loose = (p: Pts) => (p.length < 6 ? [] : p.length === 6 ? [p] : triangles(p));

/** an outline as triangles, each with its corners the same way round */
function triangles(ring: Pts): Pts[] {
  const v: THREE.Vector2[] = [];
  for (let i = 0; i < ring.length; i += 2) v.push(new THREE.Vector2(ring[i], ring[i + 1]));
  return THREE.ShapeUtils.triangulateShape(v, []).map((t) => {
    const r = t.flatMap((k) => [v[k].x, v[k].y]);
    return ringArea(r) < 0 ? [r[4], r[5], r[2], r[3], r[0], r[1]] : r;
  });
}
/** the part of convex `poly` on the inner (keep = 1) or outer (-1) side of the line a-b */
function half(poly: Pts, ax: number, az: number, bx: number, bz: number, keep: 1 | -1): Pts {
  const out: Pts = [], n = poly.length;
  const side = (i: number) => ((bx - ax) * (poly[i + 1] - az) - (bz - az) * (poly[i] - ax)) * keep;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n, s = side(i), t = side(j);
    if (s >= 0) out.push(poly[i], poly[i + 1]);
    if ((s > 0 && t < 0) || (s < 0 && t > 0)) { const k = s / (s - t); out.push(poly[i] + (poly[j] - poly[i]) * k, poly[i + 1] + (poly[j + 1] - poly[i + 1]) * k); }
  }
  return out;
}
const SIGN = ringArea([0, 0, 1, 0, 0, 1]) > 0 ? 1 : -1;
function clipConvex(poly: Pts, tri: Pts): Pts {
  let p = poly;
  for (let k = 0; k < 6 && p.length >= 6; k += 2) p = half(p, tri[k], tri[k + 1], tri[(k + 2) % 6], tri[(k + 3) % 6], SIGN as 1 | -1);
  return p.length >= 6 ? p : [];
}

/**
 * Cut the pits out of an indexed grid of ground: triangles that touch one are taken from its index
 * and what's left of each is returned as loose triangles (position, normal, uv).
 */
export function cutPits(geo: THREE.BufferGeometry, pits: Hole[], out: { pos: number[]; nor: number[]; uv: number[] }) {
  geo.computeBoundingBox();
  const B = geo.boundingBox!, near = pits.filter((p) => p.maxX > B.min.x && p.minX < B.max.x && p.maxZ > B.min.z && p.minZ < B.max.z);
  if (!near.length) return;
  const tris = near.map((p) => triangles(p.outer)), ix = geo.index!, P = geo.getAttribute('position'), N = geo.getAttribute('normal'), U = geo.getAttribute('uv'), keep: number[] = [];
  for (let i = 0; i < ix.count; i += 3) {
    const v = [ix.getX(i), ix.getX(i + 1), ix.getX(i + 2)], t: Pts = v.flatMap((k) => [P.getX(k), P.getZ(k)]), b = bounds(t);
    let pieces: Pts[] = [t], cut = false;
    near.forEach((p, k) => {
      if (p.maxX < b.minX || p.minX > b.maxX || p.maxZ < b.minZ || p.minZ > b.maxZ) return;
      for (const q of tris[k]) {
        const next: Pts[] = [];
        for (const piece of pieces) {
          const mid = clipConvex(piece, q);
          if (mid.length < 6 || Math.abs(ringArea(mid)) < 1e-6) { next.push(piece); continue; }
          cut = true;
          let rest = piece;
          for (let e = 0; e < 6 && rest.length >= 6; e += 2) {
            const a = [q[e], q[e + 1], q[(e + 2) % 6], q[(e + 3) % 6]] as const, off = half(rest, ...a, -SIGN as 1 | -1);
            if (off.length >= 6 && Math.abs(ringArea(off)) > 1e-6) next.push(off);
            rest = half(rest, ...a, SIGN as 1 | -1);
          }
        }
        pieces = next;
      }
    });
    if (!cut) { keep.push(...v); continue; }
    const den = (t[3] - t[5]) * (t[0] - t[4]) + (t[4] - t[2]) * (t[1] - t[5]);
    const at = (x: number, z: number) => {
      const a = ((t[3] - t[5]) * (x - t[4]) + (t[4] - t[2]) * (z - t[5])) / den, c = ((t[5] - t[1]) * (x - t[4]) + (t[0] - t[4]) * (z - t[5])) / den, w = [a, c, 1 - a - c];
      const mix = (f: (k: number) => number) => w[0] * f(v[0]) + w[1] * f(v[1]) + w[2] * f(v[2]);
      out.pos.push(x, mix((k) => P.getY(k)), z); out.nor.push(mix((k) => N.getX(k)), mix((k) => N.getY(k)), mix((k) => N.getZ(k))); out.uv.push(mix((k) => U.getX(k)), mix((k) => U.getY(k)));
    };
    const way = ringArea(t) > 0;
    for (const p of pieces) for (let k = 2; k + 3 < p.length; k += 2) {
      const same = ringArea([p[0], p[1], p[k], p[k + 1], p[k + 2], p[k + 3]]) > 0 === way;
      at(p[0], p[1]);
      if (same) { at(p[k], p[k + 1]); at(p[k + 2], p[k + 3]); } else { at(p[k + 2], p[k + 3]); at(p[k], p[k + 1]); }
      // (and again a hair lower and larger, so no pinhole shows between the pieces)
      const n = out.pos.length, cx = (out.pos[n - 9] + out.pos[n - 6] + out.pos[n - 3]) / 3, cz = (out.pos[n - 7] + out.pos[n - 4] + out.pos[n - 1]) / 3;
      for (let e = 9; e > 0; e -= 3) {
        const x = out.pos[n - e], y = out.pos[n - e + 1], z = out.pos[n - e + 2], l = Math.hypot(x - cx, z - cz) || 1, g = 0.03 / l;
        out.pos.push(x + (x - cx) * g, y - 0.02, z + (z - cz) * g);
      }
      out.nor.push(...out.nor.slice(-9)); out.uv.push(...out.uv.slice(-6));
    }
  }
  geo.setIndex(keep);
}
