// 2D geometry helpers on flat [x0, z0, x1, z1, ...] arrays (rings are open: no repeated end point).

export type Pts = number[];

export function ringArea(r: Pts) {
  let a = 0;
  for (let i = 0, n = r.length / 2; i < n; i++) {
    const j = (i + 1) % n;
    a += r[i * 2] * r[j * 2 + 1] - r[j * 2] * r[i * 2 + 1];
  }
  return a / 2;
}

export function ringCentroid(r: Pts): [number, number] {
  let cx = 0, cz = 0, a = 0;
  const n = r.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const f = r[i * 2] * r[j * 2 + 1] - r[j * 2] * r[i * 2 + 1];
    cx += (r[i * 2] + r[j * 2]) * f; cz += (r[i * 2 + 1] + r[j * 2 + 1]) * f; a += f;
  }
  if (Math.abs(a) < 1e-9) {
    let sx = 0, sz = 0;
    for (let i = 0; i < n; i++) { sx += r[i * 2]; sz += r[i * 2 + 1]; }
    return [sx / n, sz / n];
  }
  return [cx / (3 * a), cz / (3 * a)];
}

export function pointInRing(x: number, z: number, r: Pts) {
  let inside = false;
  for (let i = 0, n = r.length / 2, j = n - 1; i < n; j = i++) {
    const xi = r[i * 2], zi = r[i * 2 + 1], xj = r[j * 2], zj = r[j * 2 + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function bounds(r: Pts) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < r.length; i += 2) {
    if (r[i] < minX) minX = r[i]; if (r[i] > maxX) maxX = r[i];
    if (r[i + 1] < minZ) minZ = r[i + 1]; if (r[i + 1] > maxZ) maxZ = r[i + 1];
  }
  return { minX, minZ, maxX, maxZ };
}

/** Make a ring counter-clockwise when viewed from above (+y), i.e. positive area in (x, z). */
export function orient(r: Pts, ccw: boolean): Pts {
  const a = ringArea(r);
  if ((a > 0) === ccw) return r;
  const out: Pts = [];
  for (let i = r.length / 2 - 1; i >= 0; i--) out.push(r[i * 2], r[i * 2 + 1]);
  return out;
}

/** Drop repeated / collinear-ish points. */
export function simplifyRing(r: Pts, eps = 0.05): Pts {
  const out: Pts = [];
  const n = r.length / 2;
  for (let i = 0; i < n; i++) {
    const x = r[i * 2], z = r[i * 2 + 1];
    const k = out.length;
    if (k >= 2 && Math.hypot(x - out[k - 2], z - out[k - 1]) < eps) continue;
    out.push(x, z);
  }
  if (out.length >= 4 && Math.hypot(out[0] - out[out.length - 2], out[1] - out[out.length - 1]) < eps) out.length -= 2;
  return out;
}

/** Sutherland–Hodgman clip of a ring against the square [-h, h]². */
export function clipRing(r: Pts, h: number): Pts {
  let poly = r;
  const edges: [number, number, number][] = [[0, 1, -h], [0, -1, -h], [1, 1, -h], [1, -1, -h]];
  // edge: [axis, sign, limit]  keep sign*coord >= limit  (i.e. coord >= -h or -coord >= -h)
  for (const [ax, sg, lim] of edges) {
    if (poly.length < 6) return [];
    const out: Pts = [];
    const n = poly.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax0 = poly[i * 2 + ax] * sg, ax1 = poly[j * 2 + ax] * sg;
      const in0 = ax0 >= lim, in1 = ax1 >= lim;
      if (in0) out.push(poly[i * 2], poly[i * 2 + 1]);
      if (in0 !== in1) {
        const t = (lim - ax0) / (ax1 - ax0);
        out.push(poly[i * 2] + (poly[j * 2] - poly[i * 2]) * t, poly[i * 2 + 1] + (poly[j * 2 + 1] - poly[i * 2 + 1]) * t);
      }
    }
    poly = out;
  }
  return poly.length >= 6 ? poly : [];
}

/** Clip a polyline to the square [-h, h]²: returns the pieces inside. Each piece keeps the index map to the source. */
export function clipLine(p: Pts, h: number): { pts: Pts; src: number[] }[] {
  const pieces: { pts: Pts; src: number[] }[] = [];
  let cur: Pts = [], src: number[] = [];
  const inside = (x: number, z: number) => x >= -h && x <= h && z >= -h && z <= h;
  const n = p.length / 2;
  for (let i = 0; i < n - 1; i++) {
    let x0 = p[i * 2], z0 = p[i * 2 + 1], x1 = p[i * 2 + 2], z1 = p[i * 2 + 3];
    // Liang–Barsky
    let t0 = 0, t1 = 1;
    const dx = x1 - x0, dz = z1 - z0;
    const tests: [number, number][] = [[-dx, x0 + h], [dx, h - x0], [-dz, z0 + h], [dz, h - z0]];
    let ok = true;
    for (const [pp, q] of tests) {
      if (Math.abs(pp) < 1e-12) { if (q < 0) { ok = false; break; } continue; }
      const t = q / pp;
      if (pp < 0) { if (t > t1) { ok = false; break; } if (t > t0) t0 = t; }
      else { if (t < t0) { ok = false; break; } if (t < t1) t1 = t; }
    }
    if (!ok) { if (cur.length >= 4) pieces.push({ pts: cur, src }); cur = []; src = []; continue; }
    const ax = x0 + dx * t0, az = z0 + dz * t0, bx = x0 + dx * t1, bz = z0 + dz * t1;
    if (cur.length === 0 || t0 > 1e-9) {
      if (cur.length >= 4) pieces.push({ pts: cur, src });
      cur = [ax, az]; src = [t0 < 1e-9 ? i : -1];
    }
    cur.push(bx, bz); src.push(t1 > 1 - 1e-9 ? i + 1 : -1);
    if (t1 < 1 - 1e-9) { pieces.push({ pts: cur, src }); cur = []; src = []; }
    x0 = x1; z0 = z1;
    void inside;
  }
  if (cur.length >= 4) pieces.push({ pts: cur, src });
  return pieces;
}

export function lineLength(p: Pts) {
  let l = 0;
  for (let i = 2; i < p.length; i += 2) l += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  return l;
}

/** Distance from (x, z) to segment a-b, and the parameter t of the closest point. */
export function segDist(x: number, z: number, ax: number, az: number, bx: number, bz: number): [number, number] {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 1e-12 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return [Math.hypot(x - ax - dx * t, z - az - dz * t), t];
}

/** Join open member ways into closed rings (multipolygon assembly). */
export function assembleRings(ways: Pts[]): Pts[] {
  const rings: Pts[] = [];
  const open = ways.filter((w) => w.length >= 4).map((w) => w.slice());
  const same = (ax: number, az: number, bx: number, bz: number) => Math.abs(ax - bx) < 0.01 && Math.abs(az - bz) < 0.01;
  while (open.length) {
    let cur = open.shift()!;
    let guard = 0;
    while (!same(cur[0], cur[1], cur[cur.length - 2], cur[cur.length - 1]) && guard++ < 1000) {
      const ex = cur[cur.length - 2], ez = cur[cur.length - 1];
      let found = -1, rev = false;
      for (let i = 0; i < open.length; i++) {
        const w = open[i];
        if (same(w[0], w[1], ex, ez)) { found = i; break; }
        if (same(w[w.length - 2], w[w.length - 1], ex, ez)) { found = i; rev = true; break; }
      }
      if (found < 0) break;
      let w = open.splice(found, 1)[0];
      if (rev) { const r: Pts = []; for (let i = w.length / 2 - 1; i >= 0; i--) r.push(w[i * 2], w[i * 2 + 1]); w = r; }
      cur = cur.concat(w.slice(2));
    }
    if (same(cur[0], cur[1], cur[cur.length - 2], cur[cur.length - 1])) cur.length -= 2;
    if (cur.length >= 6) rings.push(cur);
  }
  return rings;
}

/** Offset a polyline sideways by d (positive = to the right when walking along it in x/z with z south). */
export function offsetLine(p: Pts, d: number): Pts {
  const n = p.length / 2;
  const out: Pts = [];
  for (let i = 0; i < n; i++) {
    let nx = 0, nz = 0;
    for (const [a, b] of [[i - 1, i], [i, i + 1]]) {
      if (a < 0 || b >= n) continue;
      const dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1];
      const l = Math.hypot(dx, dz) || 1;
      // right-hand normal in a y-up, x-east, z-south frame: (-dz, dx)
      nx += -dz / l; nz += dx / l;
    }
    const l = Math.hypot(nx, nz) || 1;
    nx /= l; nz /= l;
    // miter length correction, capped
    let k = 1;
    if (i > 0 && i < n - 1) {
      const dx = p[i * 2 + 2] - p[i * 2], dz = p[i * 2 + 3] - p[i * 2 + 1];
      const ll = Math.hypot(dx, dz) || 1;
      const c = nx * (-dz / ll) + nz * (dx / ll);
      k = Math.min(2.5, 1 / Math.max(0.4, c));
    }
    out.push(p[i * 2] + nx * d * k, p[i * 2 + 1] + nz * d * k);
  }
  return out;
}
