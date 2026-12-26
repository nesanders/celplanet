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
  const n = r.length;
  // (asked a million times while a square is built: each corner is read once)
  let xj = r[n - 2], zj = r[n - 1], above = zj > z;
  for (let i = 0; i + 1 < n; i += 2) {
    const xi = r[i], zi = r[i + 1], up = zi > z;
    if (up !== above && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    xj = xi; zj = zi; above = up;
  }
  return inside;
}

/** pointInRing for a ring that's asked about over and over: only the edges at that height are looked at */
export class RingIndex {
  private bands: number[][] | null = null;
  private z0 = 0; private k = 1;
  constructor(private r: Pts) {
    const n = r.length;
    if (n < 80) return;
    const b = bounds(r), N = Math.min(512, n >> 3);
    this.z0 = b.minZ; this.k = N / Math.max(1e-6, b.maxZ - b.minZ);
    this.bands = Array.from({ length: N + 1 }, () => []);
    for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
      const a = this.band(Math.min(r[i + 1], r[j + 1])), c = this.band(Math.max(r[i + 1], r[j + 1]));
      for (let q = a; q <= c; q++) this.bands[q].push(i, j);
    }
  }
  private band(z: number) { return Math.floor((z - this.z0) * this.k); }
  has(x: number, z: number) {
    const { r, bands } = this;
    if (!bands) return pointInRing(x, z, r);
    const e = bands[this.band(z)];
    if (!e) return false;
    let inside = false;
    for (let q = 0; q < e.length; q += 2) {
      const i = e[q], j = e[q + 1], zi = r[i + 1], zj = r[j + 1];
      if (zi > z !== zj > z && x < ((r[j] - r[i]) * (z - zi)) / (zj - zi) + r[i]) inside = !inside;
    }
    return inside;
  }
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
export function assembleRings(ways: Pts[], half = Infinity): Pts[] {
  const rings: Pts[] = [], loose: Pts[] = [];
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
    const shut = same(cur[0], cur[1], cur[cur.length - 2], cur[cur.length - 1]);
    if (shut) cur.length -= 2;
    if (cur.length < 6) continue;
    if (shut || !isFinite(half)) rings.push(cur);
    else loose.push(cur);
  }
  if (loose.length) rings.push(...closeAtEdge(loose, half));
  return rings;
}

/**
 * The pieces of a polygon whose rest lies outside the downloaded box (a river's two banks running
 * off the map) can't be closed by a straight line between their ends: that line can cut right across
 * the square (Michigan State's Red Cedar River became a 25-hectare wedge of water over the campus).
 * Each loose end is pushed out past the square's nearest edge, and the ends are joined to each other
 * by ways that stay outside the square (around its corners where needed), so clipping to the square
 * leaves just the real shoreline. A piece that can't be closed that way is dropped.
 */
function closeAtEdge(chains: Pts[], half: number): Pts[] {
  const B = half + 60;
  const out = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z)) >= half - 0.5;
  const push = (x: number, z: number): [number, number] => half - Math.abs(x) < half - Math.abs(z) ? [Math.sign(x || 1) * B, z] : [x, Math.sign(z || 1) * B];
  const ext = chains.map((c) => {
    const n = c.length;
    // (an end well inside the square is a gap in the middle of a shore: left where it is)
    const near = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z)) > half - 120;
    const a = near(c[0], c[1]) ? push(c[0], c[1]) : [], b = near(c[n - 2], c[n - 1]) ? push(c[n - 2], c[n - 1]) : [];
    return [...a, ...c, ...b];
  });
  const segOut = (ax: number, az: number, bx: number, bz: number) => { for (let k = 0; k <= 12; k++) { const t = k / 12; if (!out(ax + (bx - ax) * t, az + (bz - az) * t)) return false; } return true; };
  const corners: [number, number][] = [[-B, -B], [B, -B], [B, B], [-B, B]];
  /** the shortest way from a to b that keeps out of the square: straight, or round one or two corners */
  const link = (ax: number, az: number, bx: number, bz: number): { via: number[]; len: number } | null => {
    const tries: number[][] = [[]];
    for (let c = 0; c < 4; c++) { tries.push(corners[c]); tries.push([...corners[c], ...corners[(c + 1) % 4]], [...corners[(c + 1) % 4], ...corners[c]]); }
    let best: { via: number[]; len: number } | null = null;
    for (const via of tries) {
      const p = [ax, az, ...via, bx, bz];
      let ok = true, len = 0;
      for (let i = 0; i + 3 < p.length && ok; i += 2) {
        const l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
        // (a short gap, a few nodes missing from a shore, is bridged straight wherever it is)
        ok = segOut(p[i], p[i + 1], p[i + 2], p[i + 3]) || (!via.length && l < 150);
        len += l;
      }
      if (ok && (!best || len < best.len)) best = { via, len };
    }
    return best;
  };
  const rings: Pts[] = [];
  while (ext.length) {
    let cur = ext.shift()!;
    for (let guard = 0; guard < 64; guard++) {
      const n = cur.length, ex = cur[n - 2], ez = cur[n - 1];
      const close = link(ex, ez, cur[0], cur[1]);
      let bi = -1, rev = false, bl: { via: number[]; len: number } | null = null;
      for (let i = 0; i < ext.length; i++) {
        const w = ext[i];
        for (const r of [false, true]) {
          const l = r ? link(ex, ez, w[w.length - 2], w[w.length - 1]) : link(ex, ez, w[0], w[1]);
          if (l && (!bl || l.len < bl.len)) { bl = l; bi = i; rev = r; }
        }
      }
      if (bl && (!close || bl.len < close.len)) {
        let w = ext.splice(bi, 1)[0];
        if (rev) { const r: Pts = []; for (let i = w.length / 2 - 1; i >= 0; i--) r.push(w[i * 2], w[i * 2 + 1]); w = r; }
        cur = cur.concat(bl.via, w);
        continue;
      }
      if (close) rings.push(cur.concat(close.via));
      break;
    }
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

/** The minimum-area rectangle around a ring, with u along its longer side. */
export function minRect(ring: Pts) {
  const n = ring.length / 2;
  let best = { cx: 0, cz: 0, ang: 0, hl: 0, hw: 0, area: Infinity };
  for (let e = 0; e < n; e++) {
    const f = (e + 1) % n;
    const dx = ring[f * 2] - ring[e * 2], dz = ring[f * 2 + 1] - ring[e * 2 + 1], l = Math.hypot(dx, dz);
    if (l < 0.5) continue;
    const c = dx / l, s = dz / l;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let k = 0; k < n; k++) {
      const x = ring[k * 2], z = ring[k * 2 + 1];
      const u = x * c + z * s, v = -x * s + z * c;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (area >= best.area) continue;
    const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
    let ang = Math.atan2(s, c), hl = (u1 - u0) / 2, hw = (v1 - v0) / 2;
    if (hw > hl) { ang += Math.PI / 2; [hl, hw] = [hw, hl]; }
    best = { cx: um * c - vm * s, cz: um * s + vm * c, ang, hl, hw, area };
  }
  return best;
}
