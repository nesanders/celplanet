import * as THREE from 'three';
import type { Heightfield } from '../geo/elevation';
import type { MapData, Waterline } from '../geo/mapdata';
import type { Pts } from '../geo/geom';
import { clamp, mulberry32 } from '../core/math';
import type { World } from './collision';
import type { RoadIndex } from './props';

// Waterfalls. Nothing here is placed by hand: the elevation has the drops in it, smeared into ramps
// some tens of metres long, and the map has the water. Where the bed of a river, a lake's outflow or
// anything else wide enough to be cut into the ground drops more steeply than running water lies,
// the body is split there: the water above keeps its level, the water below keeps its own, the ramp
// between becomes a cliff (or a flight of them, if it's a long one) and a sheet of water hangs over
// each edge. A stream too narrow to be cut in gets a ribbon of white water down every steep part of
// its course instead. Then foam where it lands, puffs of spray, a rainbow at the big ones, and a roar.

/** a waterfall: its edge (or, for a stream, its course) from x, z, the water's height above and below */
export interface Fall {
  kind: 'sheet' | 'ribbon'; name?: string;
  /** along the edge with the drop on the right; for a ribbon, down its course: x, z, high, low */
  pts: number[];
  len: number; drop: number;
  /** its middle, which way it faces, the water's level at its foot */
  x: number; z: number; nx: number; nz: number; low: number;
}

/** a fall, weir or dam as the map has it: a line across the water, or a point by it */
export interface FallMark { pts: Pts; kind: string; name?: string }

const STEP = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/**
 * The water levels of one body with falls in it (written to `out`), or null if it has none and is
 * better levelled as a whole. `h` heights are the ground's, which over water are the water's own.
 */
export function terraces(
  hf: Heightfield, comp: Int32Array, id: number, cells: number[], wet: Uint8Array, city: boolean,
  marks: FallMark[], lines: Waterline[], out: Float32Array,
): { hard: (a: number, b: number) => boolean; bands: { hi: number; lo: number }[]; bandOf: Int16Array } | null {
  const n = hf.n, h = (c: number) => (wet[c] === 2 ? 0 : hf.data[c]);
  let lo = Infinity, hi = -Infinity, i0 = n, i1 = 0, j0 = n, j1 = 0;
  for (const c of cells) { const v = h(c), i = c % n, j = (c / n) | 0; if (v < lo) lo = v; if (v > hi) hi = v; if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; }
  if (hi - lo < 2.5 || cells.length < 12) return null;

  // ---- the water's surface without what isn't: the lowest within 16 m, then the highest of those
  // (takes off bridges, trees along the bank and the slope across a narrow river)
  const w = i1 - i0 + 1, H = j1 - j0 + 1, R = 4;
  const at = (c: number) => ((c / n | 0) - j0) * w + (c % n) - i0;
  const sweep = (src: Float32Array, f: (a: number, b: number) => number, none: number) => {
    const a = new Float32Array(w * H), b = new Float32Array(w * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < w; i++) { let v = none; for (let q = Math.max(0, i - R); q <= Math.min(w - 1, i + R); q++) v = f(v, src[j * w + q]); a[j * w + i] = v; }
    for (let j = 0; j < H; j++) for (let i = 0; i < w; i++) { let v = none; for (let q = Math.max(0, j - R); q <= Math.min(H - 1, j + R); q++) v = f(v, a[q * w + i]); b[j * w + i] = v; }
    return b;
  };
  let s = new Float32Array(w * H).fill(Infinity);
  // (pits in the survey, tens of metres deep and a few across, with higher ground all the way round: filled)
  const ring: number[] = [];
  for (const c of cells) {
    let v = h(c); const i = c % n, j = (c / n) | 0;
    if (hi - lo > 12 && v < hi - 8 && i > 7 && j > 7 && i < n - 8 && j < n - 8) {
      ring.length = 0;
      for (let q = -7; q <= 7; q += 14) for (let p = -7; p <= 7; p++) ring.push(hf.data[(j + q) * n + i + p], hf.data[(j + p) * n + i + q]);
      const m = Math.min(...ring); if (m > v + 8) v = m;
    }
    s[at(c)] = v;
  }
  s = sweep(s, Math.min, Infinity);
  const t = new Float32Array(w * H).fill(-Infinity);
  for (const c of cells) t[at(c)] = s[at(c)];
  const o = sweep(t, Math.max, -Infinity), O = (c: number) => o[at(c)], inB = (i: number, j: number) => i >= 0 && j >= 0 && i < n && j < n && comp[j * n + i] === id;
  const near = (c: number, f: (m: number) => void) => { const i = c % n, j = (c / n) | 0; for (const [di, dj] of STEP) if (inB(i + di, j + dj)) f((j + dj) * n + i + di); };
  const pct = (a: number[], p: number) => { a.sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(a.length * p))]; };
  const along = (m: FallMark, r: number, f: (c: number, i: number, j: number) => void) => {
    for (let k = 0; k < m.pts.length; k += 2) {
      const ax = m.pts[k], az = m.pts[k + 1], last = k + 3 >= m.pts.length, bx = last ? ax : m.pts[k + 2], bz = last ? az : m.pts[k + 3], q = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 3));
      for (let e = 0; e <= q; e++) {
        const i = Math.round((ax + ((bx - ax) * e) / q - hf.x0) / hf.step), j = Math.round((az + ((bz - az) * e) / q - hf.z0) / hf.step);
        for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) if (inB(i + di, j + dj)) f((j + dj) * n + i + di, di, dj);
      }
    }
  };

  // ---- the brink itself is on the map: whatever the survey has (it reads the Niagara above the
  // Horseshoe at the level of the gorge), no water above it is lower than it, and none below higher
  const lip = new Uint8Array(w * H); let drawn = false;
  for (const m of marks) if (m.pts.length > 2 && m.kind === 'waterfall') along(m, 2, (c) => { lip[at(c)] = 1; drawn = true; });
  if (drawn) {
    const part = new Map<number, number>(), parts: number[][] = [];
    for (const c0 of cells) { if (lip[at(c0)] || part.has(c0)) continue; const q = [c0]; part.set(c0, parts.length); for (let k = 0; k < q.length; k++) near(q[k], (m) => { if (!lip[at(m)] && !part.has(m)) { part.set(m, parts.length); q.push(m); } }); parts.push(q); }
    const seen = new Set<number>();
    for (const c0 of cells) {
      if (!lip[at(c0)] || seen.has(c0)) continue;
      const line = [c0]; seen.add(c0); const by = new Map<number, number[]>();
      for (let k = 0; k < line.length; k++) near(line[k], (m) => { if (lip[at(m)]) { if (!seen.has(m)) { seen.add(m); line.push(m); } } else { const p = part.get(m)!; let l = by.get(p); if (!l) by.set(p, l = []); l.push(m); } });
      // (how high it stands on each side, a hundred metres back from the line: whole reaches of river, not pockets among the rocks)
      const side = [...by].filter(([p]) => parts[p].length > Math.min(2000, Math.max(...[...by.keys()].map((q) => parts[q].length)) / 20)).map(([p, from]) => {
        const got = new Set(from); let ring = from; for (let d = 0; d < 25 && ring.length; d++) { const nx: number[] = []; for (const c of ring) near(c, (m) => { if (!lip[at(m)] && !got.has(m)) { got.add(m); nx.push(m); } }); ring = nx; }
        const a = [...got].map(O); return { p, from, hi: pct(a, 0.85), lo: pct(a, 0.2) };
      }).sort((p, q) => q.hi - p.hi);
      if (side.length < 2) continue;
      const hiL = side[0].hi, loL = Math.min(...side.slice(1).map((q) => q.lo)); if (hiL - loL < 4) continue;
      // (a line with a way round the end of it says nothing: what's below has to be low, nearly all of it)
      if (side.slice(1).some((q) => q.lo <= (hiL + loL) / 2 && pct(parts[q.p].map(O), 0.6) > (hiL + loL) / 2)) continue;
      const up = new Set<number>(), dn = new Set<number>(), done = new Set<number>(); let a: number[] = [], b: number[] = [];
      for (const q of side) { const high = q === side[0] || q.lo > (hiL + loL) / 2; (high ? up : dn).add(q.p); (high ? a : b).push(...q.from); }
      for (const p of up) for (const c of parts[p]) if (O(c) < hiL) o[at(c)] = hiL;
      for (const p of dn) for (const c of parts[p]) if (O(c) > loL) o[at(c)] = loL;
      // (and the line shared out between them, down its middle)
      while (a.length || b.length) for (const high of [true, false]) { const nx: number[] = []; for (const c of high ? a : b) near(c, (m) => { if (lip[at(m)] && !done.has(m)) { done.add(m); o[at(m)] = high ? hiL : loL; nx.push(m); } }); if (high) a = nx; else b = nx; }
    }
  }

  // ---- too steep for water to lie on: over 12 m, or anywhere the map says there's a fall
  const steep = new Uint8Array(w * H);
  const T = city ? 2.6 : 1.9; let some = false;
  for (const c of cells) {
    const i = c % n, j = (c / n) | 0;
    for (const [di, dj, m] of [[1, 0, 3], [0, 1, 3], [1, 1, 2], [1, -1, 2]] as const) {
      if (!inB(i + di * m, j + dj * m) || Math.abs(O(c) - O((j + dj * m) * n + i + di * m)) < T) continue;
      for (let q = 0; q <= m; q++) if (inB(i + di * q, j + dj * q)) steep[at((j + dj * q) * n + i + di * q)] = 1;
      some = true;
    }
  }
  const told = new Map<number, FallMark>();
  for (const m of marks) along(m, 3, (c, di, dj) => {
    told.set(c, m);
    // (a line across the water parts it; a point only names what's there)
    if (m.pts.length > 2 && Math.abs(di) < 2 && Math.abs(dj) < 2 && !steep[at(c)]) { steep[at(c)] = 1; some = true; }
  });
  if (!some) return null;

  // ---- each steep stretch by itself: what's above it, what's below it, and whether it's a fall
  const bandOf = new Int16Array(n * n), bands: { hi: number; lo: number; k: number; top: Set<number>; foot: Set<number>; cells: number[]; ok: boolean }[] = [];
  for (const c0 of cells) {
    if (!steep[at(c0)] || bandOf[c0]) continue;
    const b = bands.length + 1, mine = [c0]; bandOf[c0] = b;
    for (let q = 0; q < mine.length; q++) near(mine[q], (m) => { if (steep[at(m)] && !bandOf[m]) { bandOf[m] = b; mine.push(m); } });
    const edge = new Set<number>(); for (const c of mine) near(c, (m) => { if (!steep[at(m)]) edge.add(m); });
    // (a few cells on from it, where the ramp has flattened out)
    const out4 = new Set(edge); let ring = [...edge]; for (let d = 0; d < 3; d++) { const nx: number[] = []; for (const c of ring) near(c, (m) => { if (!steep[at(m)] && !out4.has(m)) { out4.add(m); nx.push(m); } }); ring = nx; }
    const all = [...out4, ...mine].map(O); if (!edge.size) for (const c of mine) edge.add(c);
    const a = pct(all, 0.96), z = pct(all, 0.04), mid = (a + z) / 2, up = [...out4].filter((c) => O(c) > mid).map(O), dn = [...out4].filter((c) => O(c) <= mid).map(O);
    const top = up.length ? pct(up, 0.5) : a, foot = dn.length ? pct(dn, 0.5) : z, D = top - foot;
    const slopes: number[] = []; for (const c of mine) { let g = 0; near(c, (m) => { g = Math.max(g, Math.abs(O(c) - O(m))); }); slopes.push(g / hf.step); }
    const long = D / Math.max(0.08, pct(slopes, 0.7)), k = long < 110 ? 1 : clamp(Math.min(Math.round(long / 70), Math.floor(D / 3)), 1, 5);
    let mark: FallMark | undefined; for (const c of mine) mark ??= told.get(c);
    bands.push({ hi: top, lo: foot, k, top: new Set([...edge].filter((c) => O(c) > mid)), foot: new Set([...edge].filter((c) => O(c) <= mid)), cells: mine, ok: false });
    const B = bands[b - 1];
    // (nor is a well a few yards across a pool, or a post in the water a fall's edge)
    for (const [set, to] of [[B.foot, B.top], [B.top, B.foot]] as const) {
      const got = new Set(set); let ring = [...set], rim = false;
      while (ring.length && got.size < 80 && !rim) { const nx: number[] = []; for (const c of ring) { const i = c % n, j = (c / n) | 0; if (i < 11 || j < 11 || i > n - 12 || j > n - 12) rim = true; near(c, (m) => { if (!steep[at(m)] && !got.has(m)) { got.add(m); nx.push(m); } }); } ring = nx; }
      if (set.size && to.size && got.size < 80 && !rim && !mark) { const v = pct([...to].map(O), 0.5); for (const c of got) o[at(c)] = v; set.clear(); }
    }
    // (a hole with no bottom to it, or a hump with no top: the survey's, and filled in)
    // (unless it's a chasm, steep from wall to wall)
    if (!B.foot.size && B.top.size && mine.length > 120) { B.hi = pct([...B.top].map(O), 0.5); B.lo = pct(mine.map(O), 0.08); B.k = 1; for (const c of mine) if (O(c) < B.lo + (B.hi - B.lo) * 0.15) B.foot.add(c); }
    if (!B.top.size || !B.foot.size) { const v = pct([...edge].map(O), 0.5); for (const c of mine) o[at(c)] = v; B.hi = B.lo = v; continue; }
    // (a long low step right across a wide river is the survey's, not the river's)
    // (in a city the survey sees towers and terraces in the harbour: there it has to be on the map, and more than a metre or two)
    B.ok = mark ? D >= (city && mark.kind === 'waterfall' ? 4 : 0.9) : !city && D >= (mine.length > 150 ? 5 : 3.5) ? runs(lines, hf, bandOf, b, O, mid, comp, id) : false;
  }
  if (!bands.some((b) => b.ok)) return null;
  // (where there's one the rest are too: a fall comes down on every side of the pool under it)
  for (const b of bands) if (b.hi - b.lo > 3 && b.top.size && b.foot.size) b.ok = true;

  // ---- which step of it each cell is on; between one step and the next there's an edge
  const stepOf = (b: (typeof bands)[number], v: number) => clamp(Math.round(((v - b.lo) / (b.hi - b.lo)) * b.k), 0, b.k);
  const hard = (p: number, q: number) => {
    const a = bandOf[p], b = bandOf[q];
    if (a && b) return a === b && bands[a - 1].ok && stepOf(bands[a - 1], O(p)) !== stepOf(bands[a - 1], O(q));
    const m = a || b; if (!m || !bands[m - 1].ok) return false;
    return stepOf(bands[m - 1], O(p)) !== stepOf(bands[m - 1], O(q));
  };
  const v = out, sink = city ? 1 : 0.3;
  for (const c of cells) v[c] = O(c) - sink;
  for (const b of bands) if (b.ok) {
    const mine = new Set(b.cells);
    for (const c of b.cells) { const q = stepOf(b, O(c)); v[c] = b.lo + ((b.hi - b.lo) * q) / b.k - sink; }
    // (the edge itself at the height of the water that comes to it)
    for (const [from, q] of [[b.top, b.k], [b.foot, 0]] as const) {
      let ring = [...from]; const seen = new Set(ring);
      while (ring.length) { const nx: number[] = []; for (const c of ring) near(c, (m) => { if (mine.has(m) && !seen.has(m) && stepOf(b, O(m)) === q) { seen.add(m); v[m] = q ? Math.min(b.hi - sink, v[c]) : Math.max(b.lo - sink, v[c]); nx.push(m); } }); ring = nx; }
    }
  }
  // ---- only ever lowered: no steeper from one cell to the next than the river really is
  const odd = (c: number) => { const b = bandOf[c] ? bands[bandOf[c] - 1] : null; return !!b && !b.ok && b.hi > b.lo; };
  for (let pass = 0, moved = true; pass < 400 && moved; pass++) {
    moved = false;
    for (let q = 0; q < cells.length; q++) {
      const c = cells[pass % 2 ? q : cells.length - 1 - q]; let u = v[c];
      near(c, (m) => { const cap = city || odd(c) || odd(m) || (bandOf[c] && bands[bandOf[c] - 1].ok) || (bandOf[m] && bands[bandOf[m] - 1].ok) ? 0.12 : clamp(Math.abs(O(c) - O(m)), 0.12, 0.6); if (v[m] + cap < u && !hard(c, m)) u = v[m] + cap; });
      if (u < v[c] - 1e-4) { v[c] = u; moved = true; }
    }
  }
  return { hard, bands, bandOf };
}

/** does a mapped river or stream run down it, top to bottom? */
function runs(lines: Waterline[], hf: Heightfield, bandOf: Int16Array, b: number, O: (c: number) => number, mid: number, comp: Int32Array, id: number): boolean {
  const n = hf.n;
  for (const l of lines) {
    let above = 0, below = 0, since = 99;
    for (let k = 0; k + 3 < l.pts.length; k += 2) {
      const dx = l.pts[k + 2] - l.pts[k], dz = l.pts[k + 3] - l.pts[k + 1], m = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 4));
      for (let e = 0; e < m; e++) {
        const i = Math.round((l.pts[k] + (dx * e) / m - hf.x0) / hf.step), j = Math.round((l.pts[k + 1] + (dz * e) / m - hf.z0) / hf.step), c = j * n + i;
        if (i < 0 || j < 0 || i >= n || j >= n || comp[c] !== id) continue;
        since = bandOf[c] === b ? 0 : since + 1;
        if (since > 4) { if (above && below) return true; above = below = 0; continue; }
        if (O(c) > mid) { if (!below) above++; } else if (above) below++;
      }
    }
    if (above > 1 && below > 1) return true;
  }
  return false;
}

/** the dry ground by the falls: the ramp there sharpened into a cliff, and a rim to hold the water in */
export function carveCliffs(hf: Heightfield, wet: Uint8Array, cells: number[], level: Float32Array, cut: NonNullable<ReturnType<typeof terraces>>, keep: Uint8Array) {
  const n = hf.n, R = 7, from = new Map<number, number>();
  let ring: number[] = [];
  for (const c of cells) { const b = cut.bandOf[c]; if (b) { from.set(c, b); ring.push(c); } }
  for (let d = 1; d <= R; d++) {
    const nx: number[] = [];
    for (const c of ring) {
      const i = c % n, j = (c / n) | 0;
      for (const [di, dj] of STEP) {
        const ii = i + di, jj = j + dj, m = jj * n + ii; if (ii < 0 || jj < 0 || ii >= n || jj >= n || wet[m] || from.has(m)) continue;
        const b = from.get(c)!, { hi, lo } = cut.bands[b - 1], H = hi - lo; from.set(m, b); nx.push(m);
        const t = (hf.data[m] - lo) / H; if (H < 3 || keep[m] || t <= 0 || t >= 1) continue;
        const u = clamp((t - 0.36) / 0.28, 0, 1), k = Math.min(1, (1 - (d - 1) / R) * 1.4);
        hf.data[m] += (lo + H * u * u * (3 - 2 * u) - hf.data[m]) * k;
      }
    }
    ring = nx;
  }
  for (const c of cells) {
    const i = c % n, j = (c / n) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ii = i + di, jj = j + dj, m = jj * n + ii; if (ii < 0 || jj < 0 || ii >= n || jj >= n || wet[m]) continue;
      if (hf.data[m] < level[c] + 0.45) hf.data[m] = level[c] + 0.45;
    }
  }
}

/** the edges the water goes over in a body that's been split, each a smooth line with the drop on its right */
export function edges(hf: Heightfield, cells: number[], level: Float32Array, cut: NonNullable<ReturnType<typeof terraces>>, brink: Uint8Array, marks: FallMark[]): Fall[] {
  const n = hf.n, s = hf.step, segs = new Map<number, { to: number; x: number; z: number; up: number; low: number; b: number }[]>(), mine = new Set(cells), res: Fall[] = [];
  // (corners of the grid's cells, numbered; a cell above and one below have a side between them)
  const corner = (i: number, j: number) => j * (n + 1) + i;
  for (const c of cells) {
    const i = c % n, j = (c / n) | 0;
    for (const [di, dj] of STEP) {
      const m = (j + dj) * n + i + di; if (!mine.has(m) || level[c] - level[m] < 0.8 || !cut.hard(c, m)) continue;
      // the side's two ends, going along it with the lower cell on the right
      const [a, b] = di === 1 ? [corner(i + 1, j + 1), corner(i + 1, j)] : di === -1 ? [corner(i, j), corner(i, j + 1)] : dj === 1 ? [corner(i, j + 1), corner(i + 1, j + 1)] : [corner(i + 1, j), corner(i, j)];
      let l = segs.get(a); if (!l) segs.set(a, l = []);
      l.push({ to: b, x: hf.x0 + (i + di / 2) * s, z: hf.z0 + (j + dj / 2) * s, up: level[c], low: level[m], b: cut.bandOf[c] || cut.bandOf[m] });
      for (let q = -2; q <= 2; q++) for (let p = -2; p <= 2; p++) if (i + p >= 0 && j + q >= 0 && i + p < n && j + q < n) brink[(j + q) * n + i + p] = 1;
    }
  }
  const into = new Set<number>(); for (const l of segs.values()) for (const e of l) into.add(e.to);
  const walk = (a0: number) => {
    const run: { x: number; z: number; up: number; low: number }[] = []; let a = a0, b = 0;
    for (;;) {
      const l = segs.get(a); if (!l?.length) break;
      const k = Math.max(0, l.findIndex((e) => e.b === b)), e = l.splice(k, 1)[0]; b = e.b; run.push(e); a = e.to;
    }
    if (run.length < 2) return;
    // corners off: the middles of the sides, then a little smoothing; the ends run on into the banks
    let P = run.map((e) => [e.x, e.z, e.up, e.low]);
    for (let q = 0; q < 3; q++) P = P.map((p, k) => (k === 0 || k === P.length - 1 ? p : p.map((v, d) => v * 0.5 + (P[k - 1][d] + P[k + 1][d]) * 0.25)));
    const end = (p: number[], q: number[]) => { const l = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1; return [p[0] + ((p[0] - q[0]) / l) * 3, p[1] + ((p[1] - q[1]) / l) * 3, p[2], p[3]]; };
    P = [end(P[0], P[1]), ...P, end(P[P.length - 1], P[P.length - 2])];
    const f = sum('sheet', P, nameOf(P, marks)); if (f && f.len > 6) res.push(f);
  };
  for (const a of [...segs.keys()]) if (!into.has(a)) walk(a);
  for (const a of [...segs.keys()]) while (segs.get(a)!.length) walk(a);
  return res;
}

/** what the map calls it, if there's a name by it */
function nameOf(P: number[][], marks: FallMark[]): string | undefined {
  let best = 70, name: string | undefined;
  for (const m of marks) if (m.name) for (let k = 0; k < m.pts.length; k += 2) for (const p of P) { const d = Math.hypot(p[0] - m.pts[k], p[1] - m.pts[k + 1]); if (d < best) { best = d; name = m.name; } }
  return name;
}

function sum(kind: Fall['kind'], P: number[][], name?: string): Fall | null {
  let len = 0, drop = 0, x = 0, z = 0, low = 0; const nrm = [0, 0];
  for (let k = 0; k < P.length; k++) {
    if (k) { const dx = P[k][0] - P[k - 1][0], dz = P[k][1] - P[k - 1][1]; len += Math.hypot(dx, dz); nrm[0] -= dz; nrm[1] += dx; }
    drop += (P[k][2] - P[k][3]) / P.length; x += P[k][0] / P.length; z += P[k][1] / P.length; low += P[k][3] / P.length;
  }
  if (len < 1) return null;
  const m = Math.hypot(nrm[0], nrm[1]) || 1;
  return { kind, name, pts: P.flat(), len, drop, x, z, nx: nrm[0] / m, nz: nrm[1] / m, low };
}

// ---- what's drawn -----------------------------------------------------------------------------

const VERT = /* glsl */ `
  attribute vec4 fall; // across (m), how long it has been falling, how far down it is (0..1), what: 0 a sheet, 1 foam
  attribute float edge;
  varying vec4 vF; varying float vE; varying vec3 vN;
  void main() { vF = fall; vE = edge; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const NOISE = /* glsl */ `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }`;
const FRAG = /* glsl */ `
  uniform float uTime, uNight; uniform vec3 uSun;
  varying vec4 vF; varying float vE; varying vec3 vN;
  ${NOISE}
  void main() {
    vec3 deep = vec3(0.045, 0.27, 0.74), mid = vec3(0.24, 0.62, 0.95), pale = vec3(0.62, 0.88, 1.0), white = vec3(1.0);
    float u = vF.x, t = vF.y, d = vF.z; vec3 c;
    if (vF.w < 0.5) {
      // streaks that lengthen as they fall; whiter all the way down
      float a = noise(vec2(u * 0.85, t * 1.15 - uTime * 1.5)), b = noise(vec2(u * 2.6 + 7.0, t * 1.9 - uTime * 2.1)), r = noise(vec2(u * 0.16, t * 0.2 - uTime * 0.25));
      float f = a * 0.5 + b * 0.3 + r * 0.3 + smoothstep(0.62, 1.0, d) * 0.34 + (1.0 - smoothstep(0.0, 0.07, d)) * 0.1;
      if (vE < 0.16 + 0.3 * b * step(0.05, d)) { if (vE < 0.1 + 0.2 * b) discard; f = 1.0; }
      c = f > 0.7 ? white : f > 0.53 ? pale : f > 0.36 ? mid : deep;
      c *= 0.86 + 0.14 * step(0.1, dot(normalize(vN), uSun));
    } else {
      // foam spreading out from the foot of it, in rags
      float a = noise(vec2(u * 0.55, d * 5.0 - uTime * 0.9)), b = noise(vec2(u * 1.7 + 3.0, d * 9.0 - uTime * 1.4)), f = a * 0.65 + b * 0.35;
      if (f < d * 0.95 + 0.06) discard;
      c = f - d > 0.24 ? white : pale;
    }
    c *= mix(vec3(1.0), vec3(0.32, 0.37, 0.66), uNight);
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }`;

const SPRAY_VERT = /* glsl */ `
  attribute vec4 puff; attribute vec4 way; // where it starts and its place in the round; which way it drifts, how high it goes, how big it gets
  uniform float uTime; varying vec2 vP; varying float vK; varying float vS;
  void main() {
    float k = fract(uTime * (0.16 + 0.07 * fract(puff.w * 7.3)) + puff.w), s = way.w * sin(3.14159 * pow(k, 0.7));
    vec3 p = puff.xyz + vec3(way.x * k * 5.0, way.z * (1.0 - (1.0 - k) * (1.0 - k)), way.y * k * 5.0);
    vP = position.xy; vK = k; vS = fract(puff.w * 17.31);
    vec4 mv = modelViewMatrix * vec4(p, 1.0); mv.xy += position.xy * s;
    gl_Position = projectionMatrix * mv;
  }`;
const SPRAY_FRAG = /* glsl */ `
  uniform float uNight; varying vec2 vP; varying float vK; varying float vS;
  ${NOISE}
  void main() {
    // a lumpy little cloud that thins out into rags as it goes
    float a = atan(vP.y, vP.x) + vS * 6.283, r = length(vP), lump = 0.72 + 0.2 * abs(sin(a * 1.5 + vS * 9.0)) + 0.08 * sin(a * 4.0 + vS * 20.0);
    if (r > lump || noise(vP * 3.2 + vS * 40.0) < (vK - 0.35) * 1.15) discard;
    vec3 c = r > lump - 0.2 && vP.y < 0.2 ? vec3(0.72, 0.9, 1.0) : vec3(1.0);
    gl_FragColor = vec4(c * mix(vec3(1.0), vec3(0.34, 0.39, 0.68), uNight), 1.0);
    #include <colorspace_fragment>
  }`;
const BOW_FRAG = /* glsl */ `
  varying vec2 vUv; uniform float uNight;
  void main() {
    int k = int(vUv.x * 5.0); float a = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.78, vUv.y) * 0.55 * (1.0 - uNight);
    vec3 c = k == 0 ? vec3(0.55, 0.3, 1.0) : k == 1 ? vec3(0.15, 0.6, 1.0) : k == 2 ? vec3(0.2, 0.9, 0.45) : k == 3 ? vec3(1.0, 0.86, 0.15) : vec3(1.0, 0.25, 0.3);
    gl_FragColor = vec4(c, a);
    #include <colorspace_fragment>
  }`;

export interface Falls {
  group: THREE.Group; list: Fall[];
  update(dt: number): void; setNight(k: number): void;
  /** how loud they are from here (0..1), and how deep a roar: 1 for a great one */
  roar(p: THREE.Vector3): [loud: number, deep: number];
}

/** the streams' own falls, and everything there is to see of all of them */
export function buildFalls(md: MapData, world: World, roads: RoadIndex, sunDir: THREE.Vector3, seed: number, detail: number): Falls {
  const group = new THREE.Group(); group.name = 'waterfalls';
  world.falls.push(...ribbons(md, world, roads));
  const list = world.falls, night = { value: 0 }, time = { value: 0 };
  if (!list.length) return { group, list, update: () => {}, setNight: () => {}, roar: () => [0, 0] };
  const rnd = mulberry32(seed), pos: number[] = [], fall: number[] = [], edge: number[] = [], idx: number[] = [], puff: number[] = [], way: number[] = [];
  const strip = (rows: { p: [number, number, number]; f: [number, number, number, number]; e: number }[][]) => {
    const b = pos.length / 3, m = rows[0].length;
    for (const r of rows) for (const v of r) { pos.push(...v.p); fall.push(...v.f); edge.push(v.e); }
    for (let k = 0; k + 1 < rows.length; k++) for (let i = 0; i + 1 < m; i++) { const a = b + k * m + i; idx.push(a, a + 1, a + m, a + 1, a + m + 1, a + m); }
  };
  let bow: Fall | null = null;
  for (const f of list) {
    const n = f.pts.length / 4, at = (k: number) => f.pts.slice(k * 4, k * 4 + 4);
    let budget = clamp(f.len / 3, 4, 46) * (f.drop > 2.5 ? 1 : 0.4) * detail;
    if (f.kind === 'sheet') {
      const rows: Parameters<typeof strip>[0] = [], foam: Parameters<typeof strip>[0] = []; let s = 0;
      for (let k = 0; k < n; k++) {
        const [x, z, up, low] = at(k), a = at(Math.max(0, k - 1)), b = at(Math.min(n - 1, k + 1)), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l;
        if (k) s += Math.hypot(x - f.pts[k * 4 - 4], z - f.pts[k * 4 - 3]);
        const D = up - low, far = clamp(1.4 + 0.5 * Math.sqrt(Math.max(0, D)), 3.1, 5.4) + (D > 3 ? (rnd() - 0.5) * 0.7 : 0), e = Math.min(k, n - 1 - k) === 0 ? 0 : 1;
        const p = (o: number, y: number): [number, number, number] => [x + nx * o, y, z + nz * o];
        const row = [{ p: p(-2.6, up + 0.05), f: [s, -1.2, 0, 0] as [number, number, number, number], e }, { p: p(0.4, up + 0.07), f: [s, -0.2, 0, 0] as [number, number, number, number], e }];
        for (let q = 0; q <= 8; q++) { const d = (q / 8) ** 1.6; row.push({ p: p(1.4 + (far - 1.4) * Math.sqrt(d), up - 0.02 - (D - 0.02 + 0.3) * d), f: [s, Math.sqrt(D * d) * 1.25, d, 0], e }); }
        rows.push(row);
        const w = clamp(2.5 + D * 0.12, 2.5, 9);
        foam.push([0, 0.5, 1].map((q) => ({ p: p(far - 0.6 + w * q, low + 0.07), f: [s, 0, q, 1] as [number, number, number, number], e: 1 })));
        if (k && D > 1.5) {
          const want = (budget * Math.hypot(x - f.pts[k * 4 - 4], z - f.pts[k * 4 - 3])) / f.len;
          for (let q = rnd() < want % 1 ? Math.ceil(want) : Math.floor(want); q > 0; q--) { const j = rnd() * 2 - 1; puff.push(x + nx * (far + rnd()) - nz * j, low + 0.2, z + nz * (far + rnd()) + nx * j, rnd()); way.push(nx * (0.4 + rnd() * 0.8), nz * (0.4 + rnd() * 0.8), 1 + D * (0.12 + rnd() * 0.22), clamp(0.7 + Math.sqrt(D) * 0.28, 0.8, 4.2) * (0.7 + rnd() * 0.6)); }
        }
      }
      strip(rows); strip(foam);
    } else {
      // over the ground as it lies, a little proud of it
      const rows: Parameters<typeof strip>[0] = []; let s = 0; const across = [-1, -0.45, 0.45, 1];
      for (let k = 0; k < n; k++) {
        const [x, z] = at(k), a = at(Math.max(0, k - 1)), b = at(Math.min(n - 1, k + 1)), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l;
        const g = world.terrainAt(x, z), h2 = world.terrainAt(x + tx * 2, z + tz * 2), sl = Math.max(0, (g - h2) / 2), w = clamp(1.2 + f.drop * 0.035, 1.3, 5) * (0.8 + 0.35 * Math.min(1, sl)) * (0.85 + 0.3 * rnd());
        if (k) s += Math.hypot(x - f.pts[k * 4 - 4], z - f.pts[k * 4 - 3], at(k)[2] - f.pts[k * 4 - 2]);
        const off = (0.25 + 0.3 * Math.min(1.5, sl)) * Math.hypot(1, Math.min(4, sl)), d = k / (n - 1);
        rows.push(across.map((q) => { const px = x - tz * w * q, pz = z + tx * w * q; return { p: [px, Math.max(world.terrainAt(px, pz), Math.abs(q) < 1 ? g - 0.3 : -1e9) + off * (Math.abs(q) < 1 ? 1 : 0.35), pz], f: [w * q, s ** 0.62 * 1.3, Math.max(0.1, d * 0.8), 0], e: Math.abs(q) < 1 ? 1 : 0 }; }));
      }
      strip(rows);
      const [x, z] = at(n - 1), g = world.terrainAt(x, z), w = clamp(1.6 + f.drop * 0.05, 2, 7), disc: Parameters<typeof strip>[0] = [];
      for (let k = 0; k <= 14; k++) { const a = (k / 14) * Math.PI * 2; disc.push([0, 0.5, 1].map((q) => { const px = x + Math.cos(a) * w * q, pz = z + Math.sin(a) * w * q; return { p: [px, world.terrainAt(px, pz) + 0.09, pz], f: [k * w * 0.45, 0, q, 1], e: 1 }; })); }
      strip(disc);
      budget = clamp(f.drop / 3, 3, 14) * detail;
      for (let q = 0; q < budget; q++) { const a = rnd() * 6.283, r = rnd() * w * 0.5; puff.push(x + Math.cos(a) * r, g + 0.2, z + Math.sin(a) * r, rnd()); way.push(Math.cos(a) * 0.5, Math.sin(a) * 0.5, 1 + Math.min(12, f.drop * 0.16), clamp(0.6 + Math.sqrt(f.drop) * 0.16, 0.7, 2.6) * (0.7 + rnd() * 0.6)); }
    }
    if (f.drop > 11 && f.drop * Math.min(f.len, 60) > (bow ? bow.drop * Math.min(bow.len, 60) : 0)) bow = f;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('fall', new THREE.Float32BufferAttribute(fall, 4)); geo.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1));
  geo.setIndex(idx); geo.computeVertexNormals(); geo.computeBoundingSphere();
  const sheet = new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, uniforms: { uTime: time, uNight: night, uSun: { value: sunDir.clone().normalize() } } }));
  sheet.name = 'falling water'; sheet.renderOrder = 2; group.add(sheet);
  if (puff.length) {
    const q = new THREE.InstancedBufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); q.setIndex([0, 1, 2, 0, 2, 3]);
    q.setAttribute('puff', new THREE.InstancedBufferAttribute(new Float32Array(puff), 4)); q.setAttribute('way', new THREE.InstancedBufferAttribute(new Float32Array(way), 4)); q.instanceCount = puff.length / 4;
    const m = new THREE.Mesh(q, new THREE.ShaderMaterial({ vertexShader: SPRAY_VERT, fragmentShader: SPRAY_FRAG, depthWrite: false, uniforms: { uTime: time, uNight: night } }));
    m.name = 'spray'; m.frustumCulled = false; m.renderOrder = 3; group.add(m);
  }
  let arc: THREE.Mesh | null = null;
  if (bow) {
    const R = clamp(bow.drop * 0.62, 8, 34), g = new THREE.BufferGeometry(), v: number[] = [], uv: number[] = [], ix: number[] = [], ribbon = bow.kind === 'ribbon', at = (k: number) => bow!.pts.slice(k * 4, k * 4 + 4), end = at(bow.pts.length / 4 - 1);
    const [cx, cz] = ribbon ? [end[0], end[1]] : [bow.x, bow.z], [nx, nz] = ribbon ? (() => { const a = at(0), l = Math.hypot(end[0] - a[0], end[1] - a[1]) || 1; return [(end[0] - a[0]) / l, (end[1] - a[1]) / l]; })() : [bow.nx, bow.nz], ox = cx + nx * 8, oz = cz + nz * 8;
    for (let k = 0; k <= 28; k++) { const a = (k / 28) * Math.PI; for (const q of [0, 1]) { const r = R * (0.88 + 0.12 * q); v.push(ox - nz * Math.cos(a) * r, bow.low + Math.sin(a) * r, oz + nx * Math.cos(a) * r); uv.push(q, k / 28); } if (k) { const b = k * 2; ix.push(b - 2, b - 1, b, b - 1, b + 1, b); } }
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeBoundingSphere();
    arc = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uNight: night }, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: BOW_FRAG }));
    arc.name = 'rainbow'; arc.renderOrder = 4; group.add(arc);
  }
  return {
    group, list,
    update(dt) { time.value = (time.value + dt) % 3600; },
    setNight(k) { night.value = k; if (arc) arc.visible = k < 0.6; },
    roar(p) {
      let loud = 0, deep = 0;
      for (const f of list) {
        const size = Math.sqrt(f.drop * Math.min(80, f.kind === 'ribbon' ? 4 : f.len)); let d = Infinity;
        for (let k = 0; k < f.pts.length; k += 8) d = Math.min(d, Math.hypot(p.x - f.pts[k], (p.y - (f.pts[k + 2] + f.pts[k + 3]) / 2) * 0.6, p.z - f.pts[k + 1]));
        const near = 6 + size * 0.7, v = Math.min(1, 0.25 + size / 40) / (1 + (d / near) ** 2); if (v > loud) { loud = v; deep = Math.min(1, size / 45); }
      }
      return [loud < 0.012 ? 0 : loud, deep];
    },
  };
}

/** where a stream too narrow to be cut into the ground comes down a steep face */
function ribbons(md: MapData, world: World, roads: RoadIndex): Fall[] {
  const res: Fall[] = []; let total = 0;
  for (const l of md.waterlines) {
    if (l.width >= 5 || l.kind === 'canal') continue;
    const P: [number, number, number, boolean][] = [];
    for (let k = 0; k + 3 < l.pts.length; k += 2) {
      const dx = l.pts[k + 2] - l.pts[k], dz = l.pts[k + 3] - l.pts[k + 1], m = Math.max(1, Math.round(Math.hypot(dx, dz) / 2.5));
      for (let e = 0; e < m; e++) {
        const x = l.pts[k] + (dx * e) / m, z = l.pts[k + 1] + (dz * e) / m; if (Math.abs(x) > md.half - 4 || Math.abs(z) > md.half - 4) { P.push([x, z, 0, false]); continue; }
        const y = world.terrainAt(x, z); P.push([x, z, y, isNaN(world.waterAt(x, z)) && world.groundAt(x, z, y + 3) - y < 0.3 && roads.clearance(x, z, true) > 0.5]);
      }
    }
    if (P.length < 6) continue;
    const ok = P.filter((p) => p[3]); if (ok.length < 6) continue;
    if (ok[0][2] < ok[ok.length - 1][2]) P.reverse(); // (drawn uphill: a slip of whoever mapped it)
    // steep: down more than half as much as along, over 10 m
    const steep = P.map((p, k) => { const a = P[Math.max(0, k - 2)], b = P[Math.min(P.length - 1, k + 2)]; return p[3] && a[3] && b[3] && a[2] - b[2] > Math.hypot(a[0] - b[0], a[1] - b[1]) * 0.62; });
    for (let k = 0; k < P.length; k++) {
      if (!steep[k]) continue;
      let e = k; for (let q = k; q < P.length && q - e <= 4 && P[q][3]; q++) if (steep[q]) e = q;
      const run = P.slice(Math.max(0, k - 1), Math.min(P.length, e + 2)).filter((p) => p[3]); k = e;
      const drop = run[0][2] - run[run.length - 1][2]; if (run.length < 3 || drop < 4.5 || total > 2500) continue;
      const pts = run.map((p, q) => [p[0], p[1], p[2], run[Math.min(run.length - 1, q + 1)][2]]), f = sum('ribbon', pts, nameOf(pts, md.fallMarks ?? [])); if (!f) continue;
      f.drop = drop; f.low = run[run.length - 1][2]; total += f.len; res.push(f);
    }
  }
  return res;
}
