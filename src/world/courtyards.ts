import type { MapData, Building } from '../geo/mapdata';
import { World, PolySurface } from './collision';
import { pointInRing, ringArea, ringCentroid, segDist, type Pts } from '../geo/geom';
import { face, obox, shaft, type Acc } from './civic';

// Buildings wrapped round a courtyard or a field get a way in: a gate tunnel cut from the street
// through the block to the open middle (a keyhole in the footprint, roofed over by a lintel slab you
// can skate under and on). Stadiums also get a bowl: stepped tiers of coloured seats climbing from
// the pitch under the roof, floodlight masts at the corners, and the pitch painted in.

type V = number[];
export interface Gate {
  /** the slot's corners: outer end (a, b) and courtyard end (c, d), a-d on one side */
  p: [number, number][];
  /** the way the tunnel runs (from the street into the court) */
  dx: number; dz: number; len: number; cx: number; cz: number; ang: number;
}
export interface Court { gate: Gate; stand?: { ring: Pts; depth: number }; hole: Pts }

/** A ring moved `d` metres toward its own inside (negative: outward), mitred at the corners. */
export function insetRing(r: number[], d: number): number[] {
  const n = r.length / 2;
  let A = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; A += r[i * 2] * r[j * 2 + 1] - r[j * 2] * r[i * 2 + 1]; }
  const s = A > 0 ? 1 : -1;
  const nrm = (i: number) => {
    const j = (i + 1) % n, dx = r[j * 2] - r[i * 2], dz = r[j * 2 + 1] - r[i * 2 + 1], l = Math.hypot(dx, dz) || 1;
    return [(-dz / l) * s, (dx / l) * s];
  };
  const out = new Array<number>(r.length);
  for (let i = 0; i < n; i++) {
    const [ax, az] = nrm((i + n - 1) % n), [bx, bz] = nrm(i);
    let mx = ax + bx, mz = az + bz;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-3) { mx = bx; mz = bz; } else { mx /= ml; mz /= ml; }
    const k = d / Math.max(0.35, mx * bx + mz * bz);
    out[i * 2] = r[i * 2] + mx * k; out[i * 2 + 1] = r[i * 2 + 1] + mz * k;
  }
  return out;
}

const HW = 3.2; // half the width of a gate

function ringDist(x: number, z: number, r: Pts) {
  let d = Infinity;
  for (let i = 0, n = r.length / 2; i < n; i++) { const j = (i + 1) % n; d = Math.min(d, segDist(x, z, r[i * 2], r[i * 2 + 1], r[j * 2], r[j * 2 + 1])[0]); }
  return d;
}

function lineHit(ox: number, oz: number, dx: number, dz: number, ax: number, az: number, bx: number, bz: number): [number, number] | null {
  const ex = bx - ax, ez = bz - az, den = dx * ez - dz * ex;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((ax - ox) * ez - (az - oz) * ex) / den, u = ((ax - ox) * dz - (az - oz) * dx) / den;
  return [t, u];
}

/** plan a gate from the street into hole `H` of the building, or null when nothing fits */
function planGate(b: Building, H: Pts, free: (x: number, z: number) => boolean): { ring: Pts; gate: Gate } | null {
  const O = b.outer, n = O.length / 2, m = H.length / 2;
  let best: { score: number; i: number; j: number; M: number[]; dir: number[]; dist: number } | null = null;
  const all = [H, ...b.holes.filter((h) => h !== H)];
  for (let i = 0; i < n; i++) {
    const k = (i + 1) % n, ax = O[i * 2], az = O[i * 2 + 1], bx = O[k * 2], bz = O[k * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 2 * HW + 6) continue;
    const ex = (bx - ax) / len, ez = (bz - az) / len, mx = (ax + bx) / 2, mz = (az + bz) / 2;
    for (const sg of [1, -1]) {
      const nx = -ez * sg, nz = ex * sg;
      if (!pointInRing(mx + nx * 0.6, mz + nz * 0.6, O) || all.some((h) => pointInRing(mx + nx * 0.6, mz + nz * 0.6, h))) continue;
      // the first edge of the hole the ray meets
      let hit = -1, hd = Infinity;
      for (let j = 0; j < m; j++) {
        const q = (j + 1) % m, r = lineHit(mx, mz, nx, nz, H[j * 2], H[j * 2 + 1], H[q * 2], H[q * 2 + 1]);
        if (r && r[0] > 3 && r[1] >= 0 && r[1] <= 1 && r[0] < hd) { hd = r[0]; hit = j; }
      }
      if (hit < 0 || hd > 60) continue;
      const q = (hit + 1) % m, hx = H[q * 2] - H[hit * 2], hz = H[q * 2 + 1] - H[hit * 2 + 1], hl = Math.hypot(hx, hz);
      if (hl < 2 * HW + 4 || Math.abs(nx * hz - nz * hx) / hl < 0.8) continue;
      // the slot must stay inside the building the whole way (walls on both sides, and the middle)
      let ok = true;
      for (let s = 0.8; s < hd - 0.8 && ok; s += 1.6) for (const l of [-HW, 0, HW]) {
        const px = mx + nx * s + ex * l, pz = mz + nz * s + ez * l;
        if (!pointInRing(px, pz, O) || all.some((h) => pointInRing(px, pz, h))) { ok = false; break; }
      }
      if (!ok) continue;
      // and open ground outside (not another building's wall)
      if (!free(mx - nx * 2.5, mz - nz * 2.5) || !free(mx - nx * 2.5 + ex * HW, mz - nz * 2.5 + ez * HW) || !free(mx - nx * 2.5 - ex * HW, mz - nz * 2.5 - ez * HW)) continue;
      const score = (hd < 14 ? 40 : 0) + hd - Math.min(len, 60) * 0.3;
      if (!best || score < best.score) best = { score, i, j: hit, M: [mx, mz, ex, ez], dir: [nx, nz], dist: hd };
    }
  }
  if (!best) return null;
  const { i, j, M, dir } = best, [mx, mz, ex, ez] = M, [nx, nz] = dir;
  const Pa = [mx - ex * HW, mz - ez * HW], Pb = [mx + ex * HW, mz + ez * HW];
  const q = (j + 1) % m, hax = H[j * 2], haz = H[j * 2 + 1], hbx = H[q * 2], hbz = H[q * 2 + 1];
  const ra = lineHit(Pa[0], Pa[1], nx, nz, hax, haz, hbx, hbz), rb = lineHit(Pb[0], Pb[1], nx, nz, hax, haz, hbx, hbz);
  if (!ra || !rb || ra[1] < 0.02 || ra[1] > 0.98 || rb[1] < 0.02 || rb[1] > 0.98) return null;
  const Qa = [Pa[0] + nx * ra[0], Pa[1] + nz * ra[0]], Qb = [Pb[0] + nx * rb[0], Pb[1] + nz * rb[0]];
  // round the hole from Qa to Qb, the long way (never back through the slot)
  const ring: number[] = [];
  for (let v = 0; v <= i; v++) ring.push(O[v * 2], O[v * 2 + 1]);
  ring.push(Pa[0], Pa[1], Qa[0], Qa[1]);
  if (ra[1] > rb[1]) { for (let s = 0; s < m; s++) { const v = (q + s) % m; ring.push(H[v * 2], H[v * 2 + 1]); } }
  else { for (let s = 0; s < m; s++) { const v = (((j - s) % m) + m) % m; ring.push(H[v * 2], H[v * 2 + 1]); } }
  ring.push(Qb[0], Qb[1], Pb[0], Pb[1]);
  for (let v = i + 1; v < n; v++) ring.push(O[v * 2], O[v * 2 + 1]);
  // a sound keyhole keeps the area of the block less the hole and the slot
  const want = Math.abs(ringArea(O)) - Math.abs(ringArea(H)) - 2 * HW * best.dist, got = Math.abs(ringArea(ring));
  if (Math.abs(got - want) > Math.max(30, want * 0.03)) return null;
  const ang = Math.atan2(nz, nx);
  return { ring, gate: { p: [Pa as [number, number], Pb as [number, number], Qb as [number, number], Qa as [number, number]], dx: nx, dz: nz, len: best.dist, cx: mx + nx * best.dist / 2, cz: mz + nz * best.dist / 2, ang } };
}

/** cut the gates and arena pitches into the map's buildings (before anything is built on them) */
export function carveCourts(md: MapData): Map<Building, Court> {
  const out = new Map<Building, Court>();
  const pitches = md.areas.filter((a) => a.kind === 'pitch');
  const boxes = md.buildings.map((q) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let k = 0; k < q.outer.length; k += 2) { x0 = Math.min(x0, q.outer[k]); x1 = Math.max(x1, q.outer[k]); z0 = Math.min(z0, q.outer[k + 1]); z1 = Math.max(z1, q.outer[k + 1]); } return [x0, x1, z0, z1]; });
  for (const b of md.buildings) {
    if (b.part || b.solid || b.minHeight > 1 || b.kind === 'roof' || b.roofShape || /^(church|parking|fuel|greenhouse)$/.test(b.use ?? '')) continue;
    if (isFinite(b.height) && b.height < 5) continue;
    let H: Pts | null = null;
    let stand: Court['stand'];
    if (b.arena && b.area >= 2500) {
      const O = b.outer;
      // the mapped pitch, where one sits well inside the stands…
      let best: Pts | null = null, bd = 0;
      for (const a of pitches) {
        const c = ringCentroid(a.outer);
        if (!pointInRing(c[0], c[1], O) || a.outer.length < 6) continue;
        const ar = Math.abs(ringArea(a.outer));
        if (ar < 800) continue;
        let d = Infinity;
        for (let k = 0; k < a.outer.length; k += 2) d = pointInRing(a.outer[k], a.outer[k + 1], O) ? Math.min(d, ringDist(a.outer[k], a.outer[k + 1], O)) : -1;
        // (the stadium's own pitch wins; any other must sit well inside)
        const sc = ar * (a.stadium ? 100 : 1);
        if (d > (a.stadium ? 7 : 12) && sc > bd) { bd = sc; best = a.outer; }
      }
      let depth = 0;
      if (best) {
        const F = insetRing(best, -2);
        let d = Infinity;
        for (let k = 0; k < F.length; k += 2) d = Math.min(d, ringDist(F[k], F[k + 1], O));
        if (d > 8) { H = F; depth = Math.min(26, d * 0.75); }
      }
      // …else the middle of the footprint, with a rim of stands round it
      if (!H) {
        const T = Math.min(34, Math.max(12, 0.2 * Math.sqrt(b.area)));
        const F = insetRing(O, T);
        let ok = Math.abs(ringArea(F)) > Math.abs(ringArea(O)) * 0.22 && Math.abs(ringArea(F)) > 1500 && F.every((v) => isFinite(v));
        for (let k = 0; ok && k < F.length; k += 2) if (!pointInRing(F[k], F[k + 1], O) || ringDist(F[k], F[k + 1], O) < T * 0.6) ok = false;
        if (ok) {
          H = F; depth = T * 0.7;
          md.areas.push({ kind: 'pitch', outer: insetRing(F, 1), holes: [], stadium: true, sport: b.sport });
        }
      }
      if (H) { b.holes = [H, ...b.holes.filter((h) => !pointInRing(h[0], h[1], H!) && !pointInRing(H![0], H![1], h))]; stand = { ring: H, depth }; }
    } else if (b.area >= 600) {
      let ba = 0;
      for (const h of b.holes) { const a = Math.abs(ringArea(h)); if (a > ba && a >= 150) { ba = a; H = h; } }
    }
    if (!H) continue;
    const free = (x: number, z: number) => { for (let q = 0; q < boxes.length; q++) { const bx = boxes[q], o = md.buildings[q]; if (o === b || x < bx[0] || x > bx[1] || z < bx[2] || z > bx[3] || o.part || o.minHeight > 1 || o.kind === 'roof') continue; if (pointInRing(x, z, o.outer)) return false; } return true; };
    const plan = planGate(b, H, free);
    if (!plan) { if (stand) out.set(b, { gate: null as unknown as Gate, stand, hole: H }); continue; }
    b.outer = plan.ring;
    b.holes = b.holes.filter((h) => h !== H);
    out.set(b, { gate: plan.gate, stand, hole: H });
  }
  return out;
}

const SEATS: V[][] = [
  [[0.84, 0.2, 0.2], [0.95, 0.85, 0.3]], [[0.2, 0.36, 0.82], [0.92, 0.92, 0.95]], [[0.55, 0.3, 0.75], [0.96, 0.9, 0.5]], [[0.9, 0.45, 0.14], [0.2, 0.2, 0.3]],
];
const sh = (c: V, k: number): V => [c[0] * k, c[1] * k, c[2] * k];

export interface CourtCtx { ra: Acc; wa: Acc; world: World; base: number; top: number; vo: number; wall: V; rnd: () => number; b: Building }

/** the tunnel's roof slab and mouths; the stands and masts of an arena */
export function buildCourt(c: Court, d: CourtCtx) {
  const { ra, wa, world, base, top, b } = d;
  const g = c.gate;
  if (g) {
    const [a, bb, cc, dd] = g.p;
    const lo = Math.max(world.terrainAt(a[0], a[1]), world.terrainAt(bb[0], bb[1]), world.terrainAt(cc[0], cc[1]), world.terrainAt(dd[0], dd[1]), world.terrainAt(g.cx, g.cz)) + 4.6;
    const hc = Math.min(lo, top - 1);
    const dark: V = [0.2, 0.2, 0.26];
    // the slab's underside (the tunnel's ceiling) and its two faces over the mouths
    face(ra, [[a[0], hc, a[1]], [bb[0], hc, bb[1]], [cc[0], hc, cc[1]], [dd[0], hc, dd[1]]], [0, -1, 0], dark);
    face(ra, [[a[0], top, a[1]], [bb[0], top, bb[1]], [cc[0], top, cc[1]], [dd[0], top, dd[1]]], [0, 1, 0], sh(d.wall, 0.9));
    const mouth = (p: number[], q: number[], nx: number, nz: number) => {
      const u0 = (p[0] * nz - p[1] * nx) / 12, u1 = (q[0] * nz - q[1] * nx) / 12;
      const v0 = d.vo + (hc - base) / 12.8, v1 = d.vo + (top - base) / 12.8;
      const P = [[p[0], hc, p[1], u0, v0], [q[0], hc, q[1], u1, v0], [q[0], top, q[1], u1, v1], [p[0], top, p[1], u0, v1]];
      const ex = q[0] - p[0], ez = q[1] - p[1], w = ex * nz - ez * nx; // which way round faces the facing
      const ord = w >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      for (const k of ord) { const t = P[k]; wa.pos.push(t[0], t[1], t[2]); wa.nor.push(nx, 0, nz); wa.uv.push(t[3], t[4]); wa.col.push(d.wall[0], d.wall[1], d.wall[2]); }
    };
    mouth(a, bb, -g.dx, -g.dz); mouth(dd, cc, g.dx, g.dz);
    // the slab is a roof like any other: skate over it, under it
    world.add(new PolySurface([a[0], a[1], bb[0], bb[1], cc[0], cc[1], dd[0], dd[1]], [], top, 'roof', true));
    // a lamp-lit stripe along the tunnel ceiling
    const mx = (a[0] + bb[0]) / 2, mz = (a[1] + bb[1]) / 2, ex = (cc[0] + dd[0]) / 2, ez = (cc[1] + dd[1]) / 2;
    obox(ra, (mx + ex) / 2, (mz + ez) / 2, g.ang, g.len / 2 - 0.5, 0.18, hc - 0.12, hc, [1, 0.95, 0.7], false);
  }
  const st = c.stand;
  if (!st) return;
  const F = st.ring, depth = st.depth, rnd = d.rnd;
  const pal = SEATS[Math.floor(rnd() * SEATS.length)];
  const N = Math.max(6, Math.min(24, Math.round(depth / 1.1)));
  const yTop = top - 1.2, rise = (yTop - base) / N;
  const R: Pts[] = [];
  for (let k = 0; k <= N; k++) R.push(insetRing(F, -(k * depth) / N));
  const fn = F.length / 2;
  const gx = g ? g.cx : 0, gz = g ? g.cz : 0;
  const slot = (x: number, z: number) => {
    if (!g) return false;
    const rx = x - (g.p[0][0] + g.p[1][0]) / 2, rz = z - (g.p[0][1] + g.p[1][1]) / 2;
    const s = rx * g.dx + rz * g.dz, l = Math.abs(-rx * g.dz + rz * g.dx);
    return l < HW + 0.45 && s > -1 && s < g.len + depth + 2;
  };
  // pieces of the ring between ring a and ring b: whole edges, cut up where the gate passes
  const strip = (A: Pts, B: Pts, ya: number, yb: number, riser: boolean, col: V, down = false) => {
    for (let i = 0; i < fn; i++) {
      const j = (i + 1) % fn;
      const ax = A[i * 2], az = A[i * 2 + 1], bx = A[j * 2], bz = A[j * 2 + 1];
      const cx = B[j * 2], cz = B[j * 2 + 1], dx = B[i * 2], dz = B[i * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const near = g && Math.hypot((ax + bx) / 2 - gx, (az + bz) / 2 - gz) < len / 2 + depth + g.len + 8;
      const pcs = near ? Math.max(1, Math.ceil(len / 0.8)) : 1;
      // which way is the pitch: read off the pitch's own edge (every ring's edge i runs parallel to
      // it, but a point beside an outer ring's edge is outside the pitch whichever side it's on)
      const fax = F[i * 2], faz = F[i * 2 + 1], fbx = F[j * 2], fbz = F[j * 2 + 1];
      const fl = Math.hypot(fbx - fax, fbz - faz) || 1;
      let nx = -(fbz - faz) / fl, nz = (fbx - fax) / fl;
      if (!pointInRing((fax + fbx) / 2 + nx * 0.4, (faz + fbz) / 2 + nz * 0.4, F)) { nx = -nx; nz = -nz; }
      for (let p = 0; p < pcs; p++) {
        const t0 = p / pcs, t1 = (p + 1) / pcs;
        const L = (x0: number, z0: number, x1: number, z1: number, t: number) => [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t];
        const a0 = L(ax, az, bx, bz, t0), a1 = L(ax, az, bx, bz, t1), b0 = L(dx, dz, cx, cz, t0), b1 = L(dx, dz, cx, cz, t1);
        if (near && slot((a0[0] + a1[0] + b0[0] + b1[0]) / 4, (a0[1] + a1[1] + b0[1] + b1[1]) / 4)) continue;
        face(ra, [[a0[0], ya, a0[1]], [a1[0], ya, a1[1]], [b1[0], yb, b1[1]], [b0[0], yb, b0[1]]], riser ? [nx, 0, nz] : [0, down ? -1 : 1, 0], col);
      }
    }
  };
  for (let k = 0; k < N; k++) {
    const y0 = base + k * rise, y1 = y0 + rise, c1 = pal[(k >> 1) & 1];
    strip(R[k], R[k], y0, y1, true, sh(c1, 0.72));
    strip(R[k], R[k + 1], y1, y1, false, c1);
  }
  strip(R[N], R[N], base + N * rise, top, true, sh(d.wall, 0.7));
  // a dark canopy over the stands, seen from below (from the pitch), and its front edge
  strip(R[0], R[N], top - 0.02, top - 0.02, false, [0.3, 0.3, 0.36], true);
  strip(R[0], R[0], top - 1.4, top - 0.02, true, sh(d.wall, 0.8));
  // floodlight masts at the four far corners of the rim
  const O = b.outer, no = O.length / 2;
  const [cx0, cz0] = ringCentroid(O);
  const pick = (f: (x: number, z: number) => number) => { let bi = 0, bv = -Infinity; for (let i = 0; i < no; i++) { const v = f(O[i * 2], O[i * 2 + 1]); if (v > bv) { bv = v; bi = i; } } return bi; };
  for (const i of [pick((x, z) => x + z), pick((x, z) => -x - z), pick((x, z) => x - z), pick((x, z) => z - x)]) {
    const x = O[i * 2], z = O[i * 2 + 1], l = Math.hypot(cx0 - x, cz0 - z) || 1;
    const mx = x + ((cx0 - x) / l) * 2.2, mz = z + ((cz0 - z) / l) * 2.2;
    if (!pointInRing(mx, mz, O) || F && pointInRing(mx, mz, F)) continue;
    shaft(ra, mx, mz, 0.42, 0.26, top, top + 17, 6, [0.62, 0.64, 0.72]);
    obox(ra, mx, mz, Math.atan2(cz0 - z, cx0 - x), 0.5, 2.6, top + 16.5, top + 19, [0.96, 0.94, 0.78]);
  }
}

