// Fitting buildings traced from aerial photos in among what's mapped by hand. The two never quite
// agree: a tracing sits a metre or two off, streets are drawn at a standard width, a row of houses is
// one blob with an alley through it. So a traced building is cut back along a line where it's in the
// way (or in two, where a street runs through it), as real frontages are, rather than left out.

import { pointInRing, ringArea, segDist, type Pts } from './geom';

/** the parts of a ring on the side of a line through (px, pz) that its normal (nx, nz) points to */
export function cutRing(r: Pts, px: number, pz: number, nx: number, nz: number): Pts[] {
  const n = r.length / 2, d: number[] = [];
  let ins = 0;
  for (let i = 0; i < n; i++) { let v = (r[i * 2] - px) * nx + (r[i * 2 + 1] - pz) * nz; if (Math.abs(v) < 1e-6) v = 1e-6; d.push(v); if (v > 0) ins++; }
  if (ins === n) return [r];
  if (!ins) return [];
  // the runs of corners that stay, each with where it leaves and comes back over the line
  const chains: { pts: Pts; from: number; to: number }[] = [], tx = -nz, tz = nx;
  const at = (i: number, j: number): [number, number, number] => {
    const t = d[i] / (d[i] - d[j]), x = r[i * 2] + (r[j * 2] - r[i * 2]) * t, z = r[i * 2 + 1] + (r[j * 2 + 1] - r[i * 2 + 1]) * t;
    return [x, z, (x - px) * tx + (z - pz) * tz];
  };
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n;
    if (!(d[i] > 0 && d[p] < 0)) continue;
    const a = at(p, i), pts: Pts = [a[0], a[1]];
    let k = i;
    while (d[k] > 0) { pts.push(r[k * 2], r[k * 2 + 1]); k = (k + 1) % n; }
    const b = at((k + n - 1) % n, k);
    pts.push(b[0], b[1]);
    chains.push({ pts, from: a[2], to: b[2] });
  }
  if (chains.length === 1) return [chains[0].pts];
  // along the line the ring goes in, out, in, out…: neighbours by twos are joined by a new wall
  const ends = chains.flatMap((c, i) => [{ i, s: c.from, start: true }, { i, s: c.to, start: false }]).sort((p, q) => p.s - q.s);
  const next = new Map<number, number>();
  for (let k = 0; k + 1 < ends.length; k += 2) {
    const [p, q] = [ends[k], ends[k + 1]];
    if (p.start === q.start) return []; // (a ring that crosses itself)
    if (p.start) next.set(q.i, p.i); else next.set(p.i, q.i);
  }
  const out: Pts[] = [], used = new Set<number>();
  for (let i = 0; i < chains.length; i++) {
    if (used.has(i)) continue;
    const pts: Pts = [];
    let k = i;
    while (!used.has(k)) { used.add(k); pts.push(...chains[k].pts); k = next.get(k) ?? i; }
    out.push(pts);
  }
  return out;
}

const size = (l: Pts[]) => l.reduce((s, r) => s + Math.abs(ringArea(r)), 0);

/** does a ring come within h of a segment? */
export function nearSeg(r: Pts, ax: number, az: number, bx: number, bz: number, h: number): boolean {
  if (pointInRing(ax, az, r) || pointInRing(bx, bz, r)) return true;
  const n = r.length, side = (px: number, pz: number, qx: number, qz: number, x: number, z: number) => (qx - px) * (z - pz) - (qz - pz) * (x - px);
  for (let i = 0; i < n; i += 2) {
    const x = r[i], z = r[i + 1], x2 = r[(i + 2) % n], z2 = r[(i + 3) % n];
    if (segDist(x, z, ax, az, bx, bz)[0] < h || segDist(ax, az, x, z, x2, z2)[0] < h || segDist(bx, bz, x, z, x2, z2)[0] < h) return true;
    if (side(ax, az, bx, bz, x, z) > 0 !== side(ax, az, bx, bz, x2, z2) > 0 && side(x, z, x2, z2, ax, az) > 0 !== side(x, z, x2, z2, bx, bz) > 0) return true;
  }
  return false;
}

/**
 * What's left of a ring once a street (a segment, h to either side) has gone past it, up to it or
 * through it: whichever cut leaves the most standing.
 */
export function clearOf(r: Pts, ax: number, az: number, bx: number, bz: number, h: number): Pts[] {
  const l = Math.hypot(bx - ax, bz - az);
  if (l < 0.01) return [r];
  const ux = (bx - ax) / l, uz = (bz - az) / l;
  const left = cutRing(r, ax - uz * h, az + ux * h, -uz, ux), right = cutRing(r, ax + uz * h, az - ux * h, uz, -ux);
  let best = [...left, ...right], most = size(best);
  for (const c of [cutRing(r, ax - ux * h, az - uz * h, -ux, -uz), cutRing(r, bx + ux * h, bz + uz * h, ux, uz)]) { const s = size(c); if (s > most * 1.02) { best = c; most = s; } }
  return best;
}

/**
 * What's left of a ring beside another building: cut along whichever of its walls costs least, or along
 * two of them (a neighbour with a corner to it: an L, a courtyard).
 */
export function besideOf(r: Pts, o: Pts, gap: number): Pts[] {
  const s = ringArea(o) > 0 ? 1 : -1, n = o.length;
  const walls: { x: number; z: number; nx: number; nz: number }[] = [], tries: { left: Pts[]; a: number }[] = [];
  const attempt = (left: Pts[]) => { const a = size(left); if (a > 1) tries.push({ left, a }); };
  const first = () => { tries.sort((p, q) => q.a - p.a); return tries.find((t) => !t.left.some((p) => overlap(p, o)))?.left; };
  for (let i = 0; i < n; i += 2) {
    const ax = o[i], az = o[i + 1], bx = o[(i + 2) % n], bz = o[(i + 3) % n], l = Math.hypot(bx - ax, bz - az);
    if (l < 0.3) continue;
    // (outwards from the other one)
    const nx = (s * (bz - az)) / l, nz = (-s * (bx - ax)) / l, w = { x: ax + nx * gap, z: az + nz * gap, nx, nz };
    attempt(cutRing(r, w.x, w.z, nx, nz));
    if (nearSeg(r, ax, az, bx, bz, 0.3)) walls.push(w);
  }
  const one = first();
  if (one || walls.length > 12) return one ?? [];
  tries.length = 0;
  for (const p of walls) for (const q of walls) {
    if (p === q) continue;
    // (past the one wall, and what's before it but past the other)
    const far = cutRing(r, p.x, p.z, p.nx, p.nz), near = cutRing(r, p.x, p.z, -p.nx, -p.nz).flatMap((c) => cutRing(c, q.x, q.z, q.nx, q.nz));
    const a = size(far), b = size(near), both = cutRing(r, p.x, p.z, p.nx, p.nz).flatMap((c) => cutRing(c, q.x, q.z, q.nx, q.nz));
    attempt(a > b ? far : near); attempt(both);
  }
  return first() ?? [];
}

/** do two outlines overlap? (a corner of one in the other, or walls that cross) */
export function overlap(a: Pts, b: Pts): boolean {
  for (let k = 0; k < a.length; k += 2) if (pointInRing(a[k], a[k + 1], b)) return true;
  for (let k = 0; k < b.length; k += 2) if (pointInRing(b[k], b[k + 1], a)) return true;
  const cross = (px: number, pz: number, qx: number, qz: number, x: number, z: number) => (qx - px) * (z - pz) - (qz - pz) * (x - px);
  for (let i = 0; i < a.length; i += 2) {
    const ax = a[i], az = a[i + 1], bx = a[(i + 2) % a.length], bz = a[(i + 3) % a.length];
    for (let k = 0; k < b.length; k += 2) {
      const x = b[k], z = b[k + 1], x2 = b[(k + 2) % b.length], z2 = b[(k + 3) % b.length];
      if (Math.max(x, x2) < Math.min(ax, bx) || Math.min(x, x2) > Math.max(ax, bx) || Math.max(z, z2) < Math.min(az, bz) || Math.min(z, z2) > Math.max(az, bz)) continue;
      if (cross(ax, az, bx, bz, x, z) * cross(ax, az, bx, bz, x2, z2) < 0 && cross(x, z, x2, z2, ax, az) * cross(x, z, x2, z2, bx, bz) < 0) return true;
    }
  }
  return false;
}

/** a ring without the corners that lie within eps of the line past them (Douglas-Peucker, from its two farthest corners) */
export function smoothRing(r: Pts, eps: number): Pts {
  const n = r.length / 2;
  if (n <= 4) return r;
  let a = 0, b = 0, most = -1;
  for (let i = 1; i < n; i++) { const d = Math.hypot(r[i * 2] - r[0], r[i * 2 + 1] - r[1]); if (d > most) { most = d; a = i; } }
  most = -1;
  for (let i = 0; i < n; i++) { const d = Math.hypot(r[i * 2] - r[a * 2], r[i * 2 + 1] - r[a * 2 + 1]); if (d > most) { most = d; b = i; } }
  const keep = new Set([a, b]);
  const run = (i: number, j: number) => {
    let far = eps, at = -1;
    for (let k = (i + 1) % n; k !== j; k = (k + 1) % n) { const d = segDist(r[k * 2], r[k * 2 + 1], r[i * 2], r[i * 2 + 1], r[j * 2], r[j * 2 + 1])[0]; if (d > far) { far = d; at = k; } }
    if (at >= 0) { keep.add(at); run(i, at); run(at, j); }
  };
  run(a, b); run(b, a);
  if (keep.size < 3) return r;
  const out: Pts = [];
  for (let i = 0; i < n; i++) if (keep.has(i)) out.push(r[i * 2], r[i * 2 + 1]);
  return out;
}
