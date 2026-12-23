import * as THREE from 'three';
import type { MapData } from '../geo/mapdata';
import type { CoasterRun } from '../geo/parks';
import { bounds, pointInRing } from '../geo/geom';
import { World, Rail, Oriented } from './collision';
import { openGround, type RoadIndex } from './props';
import type { SpringPad } from './skatekit';
import type { Paint } from './paint';
import { clamp, mulberry32 } from '../core/math';

// Roller coasters along their real track. The map has every twist of it from above but not its
// height, only which piece passes over which (layer=): the hills are made up to fit that, clear of
// roofs, streets and the track's own crossings, then smoothed as a designer would. Both rails can
// be ground from end to end, and trains run on them.

const DS = 2, G = 9.8, SKATE_G = 18;
/** half the gauge */
const GAUGE = 0.5;

export interface Track {
  n: number; closed: boolean; len: number; wood: boolean; name?: string;
  pos: THREE.Vector3[]; right: THREE.Vector3[]; up: THREE.Vector3[]; tan: THREE.Vector3[];
  /** not drawn: in a tunnel, or through a building */
  hid: Uint8Array;
  station: Uint8Array;
  /** speed the trains take each sample at (m/s) */
  speed: Float32Array;
  rails: number; posts: number; colour: number;
  /** a tunnel out in the open: hoops round the track */
  hoops: Uint8Array;
  /** where the track just stops: a buffer at the start, at the end */
  stop: [boolean, boolean];
}

/** track, supports and trains, for each coaster in turn */
const LIVERY: [track: number, posts: number, train: number][] = [
  [0xff3b4e, 0xf6f0ff, 0xffd23a], [0x22b8f0, 0xf6f0ff, 0xff5a3a], [0xffc21a, 0x5a5ad0, 0x7a3ad0], [0x3ac86a, 0xf8f0d8, 0xff4f9a],
  [0xff7ac0, 0x40c8d8, 0xffffff], [0x8a4ae8, 0xffd84a, 0x35d0c0], [0xff8a2a, 0x3a78d8, 0x2a3a8a], [0x20c8b8, 0xfff4e0, 0xff3b4e],
];

export function planCoasters(md: MapData, world: World, roads: RoadIndex, seed: number): Track[] {
  const stations = md.buildings.filter((b) => b.solid && b.kind !== 'roof' && b.minHeight > 4.5 || b.kind === 'roof' && b.minHeight > 4.5).map((b) => ({ b, bb: bounds(b.outer) }));
  // what can hide a track: a building with walls. Under an open-sided roof it's in plain sight
  const walled = md.buildings.filter((b) => b.kind !== 'roof' && b.minHeight < 2.5 && b.height > 2.5).map((b) => ({ b, bb: bounds(b.outer) }));
  const canopies = md.buildings.filter((b) => b.kind === 'roof' || b.minHeight >= 2.5).map((b) => ({ b, bb: bounds(b.outer) }));
  type Box = (typeof walled)[number];
  const over = (l: Box[], x: number, z: number) => l.find((s) => x > s.bb.minX && x < s.bb.maxX && z > s.bb.minZ && z < s.bb.maxZ && pointInRing(x, z, s.b.outer) && !s.b.holes?.some((h) => pointInRing(x, z, h)));
  const list = md.coasters.map((r, i) => plan(r, i)).filter((t): t is Plan => !!t);
  const other = new Map<number, [number, number][]>();
  const key = (x: number, z: number) => Math.floor(x / 4) * 100003 + Math.floor(z / 4);
  list.forEach((p, i) => p.x.forEach((x, k) => { const q = key(x, p.z[k]), l = other.get(q); if (l) l.push([i, k]); else other.set(q, [[i, k]]); }));

  // an end that meets other track (a switch, a spike, a siding) meets it at the same height; one that
  // meets nothing comes down to the ground and a buffer, unless it runs off the square
  for (const [i, p] of list.entries()) if (!p.closed) for (const e of [0, 1]) {
    const k = e ? p.n - 1 : 0;
    let best = 3.6;
    for (const [j, q] of list.entries()) for (let m = 0; m < q.n; m++) {
      if (i === j && Math.abs(m - k) < 12) continue;
      const d = Math.hypot(q.x[m] - p.x[k], q.z[m] - p.z[k]);
      // (of two loose ends the longer one leads)
      if (d < best && (q.closed || (m > 0 && m < q.n - 1) || q.n > p.n || (q.n === p.n && j < i)) && !(i === j && m > 0 && m < q.n - 1 && p.n < 30)) { best = d; p.tie[e] = [j, m]; }
    }
    if (p.tie[e] || p.hid[k] || Math.max(Math.abs(p.x[k]), Math.abs(p.z[k])) > md.half - 14) continue;
    p.stop[e] = true;
    for (let d = 0; d < 14 && d < p.n / 2; d++) { const m = e ? p.n - 1 - d : d, f = 0.5 + 0.5 * Math.cos((d / 14) * Math.PI); if (!p.st[m]) p.goal[m] += (p.ground[m] + 1.5 - p.goal[m]) * f; }
  }
  const joined = (p: Plan, k: number, j: number) => (!!p.tie[0] && p.tie[0][0] === j && k < 7) || (!!p.tie[1] && p.tie[1][0] === j && k > p.n - 8);

  for (let round = 0; round < 6; round++) {
    // (the hosts settle first, being longer)
    for (const p of [...list].sort((a, b) => b.n - a.n)) relax(p);
    if (round === 5) break;
    // where two stretches cross, one goes over: the higher layer, else whichever is higher already
    for (const [i, p] of list.entries()) for (let k = 0; k < p.n; k++) {
      if (p.hid[k]) continue;
      for (let dx = -4; dx <= 4; dx += 4) for (let dz = -4; dz <= 4; dz += 4) for (const [j, m] of other.get(key(p.x[k] + dx, p.z[k] + dz)) ?? []) {
        const q = list[j];
        if (joined(p, k, j) || joined(q, m, i)) continue;
        if (q.hid[m] || Math.hypot(q.x[m] - p.x[k], q.z[m] - p.z[k]) > 2.6) continue;
        if (i === j) { const d = Math.abs(m - k); if (Math.min(d, p.closed ? p.n - d : d) < 9) continue; }
        // side by side (a racing coaster's two tracks, a switch): not a crossing
        const ax = p.x[(k + 1) % p.n] - p.x[k], az = p.z[(k + 1) % p.n] - p.z[k], bx = q.x[(m + 1) % q.n] - q.x[m], bz = q.z[(m + 1) % q.n] - q.z[m];
        if (Math.abs(ax * bx + az * bz) > 0.92 * Math.hypot(ax, az) * Math.hypot(bx, bz)) continue;
        if (p.st[k] || q.st[m] && p.layer[k] < q.layer[m]) continue;
        const over = p.layer[k] !== q.layer[m] ? p.layer[k] > q.layer[m] : p.y[k] !== q.y[m] ? p.y[k] > q.y[m] : i > j;
        if (over) for (let e = -2; e <= 2; e++) { const w = p.closed ? (k + e + p.n) % p.n : clamp(k + e, 0, p.n - 1); p.min[w] = Math.max(p.min[w], q.y[m] + 4.6); }
      }
    }
  }
  // one ride, one livery: a siding is painted like what it branches off, and like its namesake
  const like = (i: number, hops = 0): number => {
    const p = list[i], host = p.tie[0] ?? p.tie[1], same = p.run.name ? list.findIndex((q) => q.run.name === p.run.name) : -1;
    if (same >= 0 && same < i) return like(same, hops + 1);
    return host && host[0] !== i && hops < 6 ? like(host[0], hops + 1) : i;
  };
  return list.map((p, i) => finish(p, list[like(i)]));

  interface Plan { n: number; closed: boolean; x: number[]; z: number[]; y: Float64Array; goal: Float64Array; min: Float64Array; layer: number[]; hid: Uint8Array; st: Uint8Array; run: CoasterRun; i: number; peak: number; ground: number[]; cap: Float64Array; hoops: Uint8Array; tie: [[number, number] | null, [number, number] | null]; stop: [boolean, boolean] }

  function plan(run: CoasterRun, i: number): Plan | null {
    // a point every couple of metres
    let x: number[] = [], z: number[] = [];
    const layer: number[] = [], hid: number[] = [], st: number[] = [];
    let left = 0;
    for (let k = 0; k + 3 < run.pts.length; k += 2) {
      const ax = run.pts[k], az = run.pts[k + 1], bx = run.pts[k + 2], bz = run.pts[k + 3], l = Math.hypot(bx - ax, bz - az);
      let s = left;
      for (; s < l; s += DS) {
        x.push(ax + (bx - ax) * s / l); z.push(az + (bz - az) * s / l);
        layer.push(run.layer[k / 2 + 1]); hid.push(run.hidden[k / 2 + 1] ? 1 : 0); st.push(run.station[k / 2 + 1] ? 1 : 0);
      }
      left = s - l;
    }
    const n = x.length;
    if (n * DS < 40) return null;
    const closed = run.closed, at = (k: number) => (closed ? (k + n * 4) % n : clamp(k, 0, n - 1));
    // the mapper's corners rounded off
    for (let pass = 0; pass < 3; pass++) {
      x = x.map((v, k) => (!closed && (k === 0 || k === n - 1) ? v : (x[at(k - 1)] + 2 * v + x[at(k + 1)]) / 4));
      z = z.map((v, k) => (!closed && (k === 0 || k === n - 1) ? v : (z[at(k - 1)] + 2 * v + z[at(k + 1)]) / 4));
    }
    for (let k = 0; k < n; k++) if (!hid[k]) for (const s of stations) if (x[k] > s.bb.minX && x[k] < s.bb.maxX && z[k] > s.bb.minZ && z[k] < s.bb.maxZ && layer[k] * 5 + 5.4 === s.b.height && pointInRing(x[k], z[k], s.b.outer)) st[k] = 1;
    const r = mulberry32(seed + i * 977), len = n * DS;
    const ground = x.map((v, k) => { const w = world.waterAt(v, z[k]), t = world.terrainAt(v, z[k]); return isNaN(w) ? t : Math.max(w, t); });
    const g = ground.map((_, k) => { let s = 0; for (let e = -8; e <= 8; e++) s += ground[at(k + e)]; return s / 17; });
    const top = Math.max(0, ...layer);
    const peak = clamp(5 + len * 0.024 + top * 3, 7, 48);
    // a tunnel with nothing over it but sky, or an open-sided roof, is track you can see
    const hoops = new Uint8Array(n), cap = new Float64Array(n).fill(Infinity);
    if (hid.includes(0)) {
      const tunnel = hid.slice();
      for (let k = 0; k < n; k++) {
        if (!tunnel[k] || over(walled, x[k], z[k])) continue;
        const roof = over(canopies, x[k], z[k]);
        if (roof && roof.b.minHeight < 3.2) continue;
        hid[k] = 0;
        if (roof) cap[k] = world.terrainAt(x[k], z[k]) + roof.b.minHeight - 2.1;
        else hoops[k] = 1;
      }
      // (a metre or two of sky between two buildings isn't worth coming out for)
      for (let k = 0; k < n; k++) if (tunnel[k] && !hid[k]) { let a = k, b = k; while (a > k - 4 && a > 0 && !hid[a - 1]) a--; while (b < k + 4 && b < n - 1 && !hid[b + 1]) b++; if (b - a < 3) for (let q = a; q <= b; q++) if (tunnel[q]) { hid[q] = 1; hoops[q] = 0; cap[q] = Infinity; } }
    }
    // do the layers say where it climbs? If not: a lift hill out of the station, then hills
    const said = layer.filter((l) => l >= 1).length > n * 0.12;
    let s0 = st.lastIndexOf(1); if (s0 < 0) s0 = 0;
    const liftN = Math.round(peak / 0.42 / DS), wave = clamp(64 + peak * 1.9, 60, 150);
    const goal = new Float64Array(n), min = new Float64Array(n);
    let ph = 0;
    for (let e = 0; e < n; e++) {
      const k = at(s0 + e);
      ph += (DS / wave) * (0.8 + r() * 0.4);
      const W = 0.5 - 0.5 * Math.cos(ph * Math.PI * 2);
      let h: number;
      if (hid[k]) h = layer[k] < 0 ? -2.5 : 2.5 + Math.max(0, layer[k]) * 5;
      else if (hoops[k] || cap[k] < Infinity) h = 1.4;
      else if (said) h = layer[k] <= 0 ? 1.9 + W * peak * 0.24 : peak * (0.18 + 0.82 * Math.pow(layer[k] / top, 0.8)) * (0.66 + 0.34 * W);
      else if (e < 6) h = 1.6;
      else if (e < 6 + liftN && liftN < n * 0.4) { h = 1.6 + (peak - 1.6) * ((e - 6) / liftN); ph = 0.5; }
      else h = 2 + W * (peak - 3) * (0.92 - 0.6 * (e / n));
      goal[k] = g[k] + h;
      const roof = world.groundAt(x[k], z[k], Infinity), high = roof - world.terrainAt(x[k], z[k]);
      min[k] = hid[k] ? -Infinity : ground[k] + 1.6;
      if (cap[k] < Infinity) min[k] = Math.min(cap[k], ground[k] + 1);
      else if (!hid[k] && !st[k]) {
        const c = roads.clearance(x[k], z[k]);
        if (c < 0.8) min[k] = ground[k] + (roads.clearance(x[k], z[k], true) < 0.8 ? 5.2 : 3.4);
        // over a roof, or (a hall much taller than the ride) through the building
        if (high > 2.2) { if (roof + 1.8 - g[k] < peak * 1.2 + 5) min[k] = Math.max(min[k], roof + 1.8); else { hid[k] = 1; min[k] = -Infinity; } }
      }
    }
    // the station: level, a step up from the ground
    let sg = -Infinity;
    for (let k = 0; k < n; k++) if (st[k]) sg = Math.max(sg, world.terrainAt(x[k], z[k]));
    for (let k = 0; k < n; k++) {
      if (st[k]) { goal[k] = sg + 1.3 + Math.max(0, layer[k]) * 5; min[k] = goal[k]; }
      else { let near = !closed && (k < 5 || k > n - 6); for (let e = -7; e <= 7 && !near; e++) near = !!st[at(k + e)]; if (near && min[k] < ground[k] + 1.7) min[k] = ground[k] + 1.1; }
    }
    return { n, closed, x, z, y: Float64Array.from(goal), goal, min, layer, hid: Uint8Array.from(hid), st: Uint8Array.from(st), run, i, peak, ground, cap, hoops, tie: [null, null], stop: [false, false] };
  }

  /** the smoothest line near what's wanted that stays above what it must */
  function relax(p: Plan) {
    const { n, y, goal, min, st, cap } = p, wrap = p.closed;
    const pin = () => { for (const e of [0, 1]) { const t = p.tie[e]; if (t) y[e ? n - 1 : 0] = list[t[0]].y[t[1]]; } };
    const tied = (k: number) => (k === 0 && !!p.tie[0]) || (k === n - 1 && !!p.tie[1]);
    pin();
    for (let it = 0; it < 160; it++) {
      for (let q = 0; q < n; q++) {
        const k = it % 2 ? n - 1 - q : q;
        if (tied(k)) continue;
        if (st[k]) { y[k] = goal[k]; continue; }
        const a = y[k > 0 ? k - 1 : wrap ? n - 1 : 0], b = y[k < n - 1 ? k + 1 : wrap ? 0 : n - 1];
        y[k] = Math.min(cap[k], Math.max(min[k], (a + b) * 0.488 + goal[k] * 0.024));
      }
    }
    // a last light pass takes the kinks out where it only just clears something
    for (let it = 0; it < 6; it++) for (let k = 1; k < n - 1; k++) if (!st[k]) y[k] = Math.min(cap[k], Math.max(min[k] - 0.5, (y[k - 1] + 2 * y[k] + y[k + 1]) / 4));
    // and nothing steeper than a train could take
    for (let e = 0; e < n * 4; e++) { const up = e < n * 2, k = up ? e % n : n - 1 - (e % n), m = up ? k - 1 : k + 1; if (m < 0 || m >= n) { if (!wrap) continue; } const q = (m + n) % n; if (!st[k] && !p.hid[k] && !p.hid[q]) y[k] = Math.max(y[k], y[q] - 2.5); }
  }

  function finish(p: Plan, as: Plan): Track {
    const { n, closed } = p, at = (k: number) => (closed ? (k + n) % n : clamp(k, 0, n - 1));
    const pos = p.x.map((x, k) => new THREE.Vector3(x, p.y[k], p.z[k]));
    const tan = pos.map((_, k) => new THREE.Vector3().subVectors(pos[at(k + 1)], pos[at(k - 1)]).normalize());
    // the trains: falling from the highest point, pulled up hills by a chain, eased through the station
    let hi = -Infinity; for (const q of pos) hi = Math.max(hi, q.y);
    const speed = Float32Array.from(pos, (q, k) => (p.st[k] ? 3.5 : clamp(Math.sqrt(2 * G * Math.max(0, hi + 1 - q.y)) * 0.82, 4.5, 24)));
    for (let pass = 0; pass < 2; pass++) for (let e = 0; e < n * 2; e++) { const k = at(closed ? e % n : e), m = at(closed ? (e % n) - 1 : k - 1); speed[k] = Math.min(speed[k], speed[m] + 0.9); }
    for (let e = n * 2; e >= 0; e--) { const k = at(closed ? e % n : Math.min(e, n - 1)), m = at(closed ? (e % n) + 1 : k + 1); speed[k] = Math.min(speed[k], speed[m] + 1.1); }
    // banked into the turns
    let bank = tan.map((t, k) => {
      const a = tan[at(k - 1)], b = tan[at(k + 1)], rx = -t.z, rz = t.x, l = Math.hypot(rx, rz) || 1;
      const curve = ((b.x - a.x) * rx + (b.z - a.z) * rz) / l / (2 * DS);
      return p.st[k] ? 0 : clamp(Math.atan(speed[k] * speed[k] * curve / G) * 0.75, -1.05, 1.05);
    });
    for (let pass = 0; pass < 8; pass++) bank = bank.map((v, k) => (p.st[k] ? 0 : (bank[at(k - 1)] + 2 * v + bank[at(k + 1)]) / 4));
    const right: THREE.Vector3[] = [], up: THREE.Vector3[] = [];
    tan.forEach((t, k) => {
      const r = new THREE.Vector3(-t.z, 0, t.x).normalize(), u = new THREE.Vector3().crossVectors(r, t), c = Math.cos(bank[k]), s = Math.sin(bank[k]);
      right.push(r.clone().multiplyScalar(c).addScaledVector(u, -s)); up.push(u.multiplyScalar(c).addScaledVector(r, s));
    });
    const liv = LIVERY[(as.i * 3 + (seed & 7)) % LIVERY.length], paint = p.run.colour ?? as.run.colour, col = paint && /^#[0-9a-f]{6}$/i.test(paint) ? parseInt(paint.slice(1), 16) : liv[0];
    const wood = p.run.wood ?? as.run.wood ?? (as.closed && as.n * DS > 600 && mulberry32(seed + as.i * 31)() < 0.22);
    return { n, closed, len: n * DS, wood, name: p.run.name, pos, right, up, tan, hid: p.hid, station: p.st, speed, hoops: p.hoops, stop: p.stop, rails: wood ? 0xe8432e : col, posts: wood ? 0xf4ead4 : liv[1], colour: liv[2] };
  }
}

const v = () => new THREE.Vector3();
/** draw the track and its supports, and lay the rails; returns how much of it can be ground (m) */
export function buildTracks(tracks: Track[], world: World, roads: RoadIndex, P: Paint, D: Paint, L: Paint, pads: SpringPad[]) {
  let rails = 0;
  for (const t of tracks) {
    const at = (k: number) => (t.closed ? (k + t.n) % t.n : clamp(k, 0, t.n - 1)), last = t.closed ? t.n : t.n - 1;
    const pt = (k: number, r: number, u: number) => v().copy(t.pos[at(k)]).addScaledVector(t.right[at(k)], r).addScaledVector(t.up[at(k)], u);
    /** a rail's cross-section at sample k: three or four corners round (r, u) */
    const ring = (k: number, r: number, u: number, size: number, sides: number) => Array.from({ length: sides }, (_, i) => { const a = (i / sides) * Math.PI * 2 + Math.PI / 4; return pt(k, r + Math.cos(a) * size, u + Math.sin(a) * size); });
    // fewer sections where it runs straight
    const cuts: number[] = [0];
    for (let k = 1, from = 0; k <= last; k++) {
      const turn = t.tan[at(k)].dot(t.tan[at(from)]) < 0.997 || t.up[at(k)].dot(t.up[at(from)]) < 0.994;
      if (turn || k - from >= 5 || k === last || t.hid[at(k)] !== t.hid[at(k - 1)]) { cuts.push(k); from = k; }
    }
    const open = (k: number) => !t.hid[at(k)];
    for (let c = 0; c + 1 < cuts.length; c++) {
      const i = cuts[c], j = cuts[c + 1];
      if (!open(i) || !open(Math.min(j, i + 1))) continue;
      const sweep = (r: number, u: number, size: number, sides: number, hex: number, to = P) => {
        const A = ring(i, r, u, size, sides), B = ring(j, r, u, size, sides);
        for (let s = 0; s < sides; s++) { const e = (s + 1) % sides; to.quad(A[s], B[s], B[e], A[e], hex); }
      };
      sweep(-GAUGE, 0, 0.1, 3, t.rails); sweep(GAUGE, 0, 0.1, 3, t.rails);
      if (t.wood) {
        // a plank bed, and handrails along the walkway
        sweep(0, -0.24, 0.16, 4, t.posts);
        const A = [pt(i, -1.2, -0.14), pt(i, 1.2, -0.14)], B = [pt(j, -1.2, -0.14), pt(j, 1.2, -0.14)];
        P.quad(A[0], A[1], B[1], B[0], 0xd8b890); P.quad(A[1], A[0], B[0], B[1], 0xb08a68);
        D.bar(pt(i, 1.25, 0.85), pt(j, 1.25, 0.85), 0.05, t.posts, 3);
      } else sweep(0, -0.62, 0.28, 4, t.rails);
    }
    for (let k = 0; k < last; k++) {
      if (!open(k)) continue;
      if (t.wood) { if (k % 2 === 0) D.bar(pt(k, 1.25, -0.1), pt(k, 1.25, 0.85), 0.05, t.posts, 3); continue; }
      // ties: a gusset from both rails down to the spine
      const a = pt(k, -GAUGE, 0), b = pt(k, GAUGE, 0), s = pt(k, 0, -0.5);
      D.tri(a, s, b, t.rails); D.tri(a, b, s, t.rails);
      if (k % 3 === 0) L.geo(new THREE.OctahedronGeometry(0.24), [0xffe08a, 0xff8ab0, 0x8ae0ff][(k / 3) % 3], new THREE.Matrix4().setPosition(pt(k, 0, -0.95)));
    }

    // ---- a tunnel in the open: a hoop every few metres ----
    for (let k = 0; k < last; k++) {
      if (!t.hoops[k] || !open(k) || (k % 3 && t.hoops[at(k - 1)] && t.hoops[at(k + 1)])) continue;
      const R = 2.3, seg = 9, arc = Array.from({ length: seg + 1 }, (_, i) => { const a = -0.45 + (i / seg) * (Math.PI + 0.9); return pt(k, Math.cos(a) * R, 0.9 + Math.sin(a) * R); });
      for (let i = 0; i < seg; i++) P.bar(arc[i], arc[i + 1], 0.13, k % 2 ? t.posts : t.rails, 4);
    }
    // ---- the end of the line: a buffer ----
    for (const e of [0, 1]) if (t.stop[e]) {
      const k = e ? t.n - 1 : 0;
      if (!open(k)) continue;
      P.bar(pt(k, -0.95, 0.55), pt(k, 0.95, 0.55), 0.24, 0xe8432e, 4);
      for (const s of [-1, 1]) P.bar(pt(k, s * GAUGE, -0.05), pt(k, s * GAUGE, 0.6), 0.12, t.posts, 4);
    }

    // ---- supports ----
    const low = (x: number, z: number, y: number) => tracks.some((o) => o.pos.some((q, k) => !o.hid[k] && Math.abs(q.x - x) < 1.6 && Math.abs(q.z - z) < 1.6 && q.y < y - 2));
    const foot = (x: number, z: number, y: number) => { const w = world.waterAt(x, z); return isNaN(w) ? world.groundAt(x, z, y - 1.5) : world.terrainAt(x, z); };
    const leg = (p: THREE.Vector3, x: number, z: number, r: number) => {
      const fy = foot(x, z, p.y);
      if (p.y - fy < 0.8) return;
      P.bar(v().set(x, fy - 0.4, z), p, r, t.posts, 6, r * 0.85);
      world.add(new Oriented(x, z, 0, fy, -r, r, -r, r, () => Math.min(3.5, p.y - fy - 1), 'coaster support'));
    };
    const step = t.wood ? 3 : 7;
    for (let k = 2; k < last - 1; k += step) {
      let m = -1;
      for (const e of [0, 1, -1, 2, -2]) {
        const i = at(k + e), q = t.pos[i];
        if (t.hid[i] || roads.clearance(q.x, q.z) < 0.9 || low(q.x, q.z, q.y)) continue;
        m = i; break;
      }
      if (m < 0) continue;
      const q = t.pos[m], h = q.y - foot(q.x, q.z, q.y);
      if (h < 1.2 || h > 90) continue;
      const rx = -t.tan[m].z, rz = t.tan[m].x, l = Math.hypot(rx, rz) || 1, ux = rx / l, uz = rz / l;
      if (t.wood) {
        // a timber bent: two raked legs, a bar across every few metres and a brace between
        const spread = 1.1 + h * 0.1, side = (s: number, f: number) => v().set(q.x + ux * s * (1.1 + (spread - 1.1) * f), q.y - 0.3 - (h - 0.3) * f, q.z + uz * s * (1.1 + (spread - 1.1) * f));
        const n = Math.max(1, Math.round(h / 5.5));
        for (const s of [-1, 1]) { P.bar(side(s, 1), side(s, 0), 0.15, t.posts, 4); }
        for (let i = 0; i < n; i++) { P.bar(side(-1, (i + 1) / n - 0.02), side(1, (i + 1) / n - 0.02), 0.09, t.posts, 3); P.bar(side(-1, i / n), side(1, (i + 1) / n), 0.07, t.posts, 3); }
        const F = side(0, 1); world.add(new Oriented(F.x, F.z, Math.atan2(uz, ux), F.y, -spread, spread, -0.2, 0.2, () => Math.min(3, h - 1), 'coaster support'));
        // and a rail down the line from bent to bent
        const nx = at(m + step);
        if (!t.hid[nx]) { const q2 = t.pos[nx], h2 = q2.y - foot(q2.x, q2.z, q2.y); if (h > 5 && h2 > 5) for (const s of [-1, 1]) D.bar(v().set(q.x + ux * s * 1.4, q.y - 3.4, q.z + uz * s * 1.4), v().set(q2.x + ux * s * 1.4, q2.y - 3.4, q2.z + uz * s * 1.4), 0.07, t.posts, 3); }
        continue;
      }
      const head = pt(m, 0, -0.7);
      if (h > 15) { const w = h * 0.16; for (const s of [-1, 1]) { const x = q.x + ux * s * w, z = q.z + uz * s * w; if (roads.clearance(x, z) > 0.5 && !low(x, z, q.y - 4)) leg(head, x, z, 0.24); else if (s === 1) leg(head, q.x, q.z, 0.3); } }
      else leg(head, head.x, head.z, 0.2 + h * 0.006);
    }

    // ---- rails: straight pieces, joined end to end ----
    for (const s of [-1, 1]) {
      let from = 0;
      for (let k = 1; k <= last; k++) {
        const bend = t.tan[at(k)].dot(t.tan[at(from)]) < 0.9975 || t.up[at(k)].dot(t.up[at(from)]) < 0.99;
        if (!open(from)) { from = k; continue; }
        if (!(bend || k - from >= 5 || k === last || !open(k + 1))) continue;
        const a = pt(from, s * GAUGE, 0.1), b = pt(k, s * GAUGE, 0.1);
        if (open(k) && !world.railHitsWall(a, b)) { const r = world.addRail(new Rail(a, b, 'coaster', 'rail')); r.lift = 10; rails += r.len / 2; }
        from = k;
      }
    }

    // ---- a way up: pads beside the low stretches, aimed onto the track ----
    let made = 0, lastAt = -Infinity;
    for (let k = 8; k < last - 8 && made < (t.len > 700 ? 3 : t.len > 200 ? 2 : 1); k++) {
      if (k * DS - lastAt < 140 || t.hid[k] || t.hid[at(k + 6)] || Math.abs(t.up[k].y) < 0.93) continue;
      const q = t.pos[k], rx = -t.tan[k].z, rz = t.tan[k].x, l = Math.hypot(rx, rz) || 1;
      for (const s of [-1, 1]) {
        const x = q.x + (rx / l) * s * 3.4, z = q.z + (rz / l) * s * 3.4, base = world.terrainAt(x, z), h = q.y - base;
        if (h < 1.5 || h > 9 || !openGround(world, x, z, 1.4) || roads.clearance(x, z) < 1.3 || world.groundAt(x, z, base + 40) - base > 0.05) continue;
        const rise = h + 1.5, vy = Math.sqrt(2 * SKATE_G * rise), time = vy / SKATE_G + Math.sqrt(2 * 1.4 / SKATE_G);
        // (aimed a little down the line, so you land already going along it)
        const aim = t.pos[k + 2], ax = aim.x + (rx / l) * s * GAUGE - x, az = aim.z + (rz / l) * s * GAUGE - z, yaw = Math.atan2(ax, az);
        world.add(new Oriented(x, z, 0, base, -1.1, 1.1, -1.1, 1.1, () => 0.22, 'pad'));
        pads.push({ x, z, y: base + 0.22, yaw, vy, r: 1.25, base, cd: 0, h: Math.hypot(ax, az) / time });
        made++; lastAt = k * DS; break;
      }
    }
  }
  return Math.round(rails);
}

// ---- trains ----------------------------------------------------------------------------------

const CAR = 2.7;
interface Train { t: Track; s: number; cars: number; wait: number; first: number; loud: number }

/** one car: a painted tub, dark seats, two rows of riders with their arms up */
function carGeometry() {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], paint: number[] = [];
  const add = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number, k = 0) => {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed().translate(x, y, z), c = new THREE.Color(hex);
    pos.push(...(g.getAttribute('position').array as Float32Array)); nor.push(...(g.getAttribute('normal').array as Float32Array));
    for (let i = 0; i < 36; i++) { col.push(c.r, c.g, c.b); paint.push(k); }
    g.dispose();
  };
  add(1.35, 0.5, 2.3, 0, 0.38, 0, 0xffffff, 1);
  add(1.0, 0.2, 2.4, 0, 0.1, 0, 0x3a3450);
  const skin = [0xf0b890, 0x8a5a3c, 0xd89868, 0x5a3a2c], top = [0xff4f6a, 0x35b8e8, 0xffd23a, 0x8a5ae0];
  [[-0.33, 0.6], [0.33, 0.6], [-0.33, -0.5], [0.33, -0.5]].forEach(([x, z], i) => {
    add(0.38, 0.5, 0.3, x, 0.84, z, top[i]); add(0.26, 0.28, 0.26, x, 1.24, z, skin[i]);
    if (i % 3 === 0) add(0.5, 0.5, 0.1, x, 1.42, z + 0.12, skin[i]);
  });
  add(1.2, 0.75, 0.12, 0, 0.9, 0.36, 0x3a3450); add(1.2, 0.75, 0.12, 0, 0.9, -0.76, 0x3a3450);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('paint', new THREE.Float32BufferAttribute(paint, 1));
  return g;
}

export class Trains {
  mesh: THREE.InstancedMesh | null = null;
  readonly list: Train[] = [];
  /** a train going by: where, and how fast */
  onPass: ((p: THREE.Vector3, speed: number) => void) | null = null;
  private m = new THREE.Matrix4();
  private p = new THREE.Vector3();
  constructor(tracks: Track[], mat: THREE.Material) {
    let total = 0;
    for (const t of tracks) {
      // only a circuit has trains (a siding, or a ride cut off by the square's edge, stands empty)
      if (!t.closed || t.len < 90) continue;
      const cars = clamp(Math.round(t.len / 170) + 1, 2, 6), n = t.len > 900 ? 2 : 1;
      let st = t.station.indexOf(1); if (st < 0) st = 0;
      for (let k = 0; k < n; k++) { this.list.push({ t, s: (st * DS + (t.len * k) / n) % t.len, cars, wait: k ? 0 : 3, first: total, loud: 0 }); total += cars; }
    }
    if (!total) return;
    this.mesh = new THREE.InstancedMesh(carGeometry(), mat, total);
    this.mesh.name = 'coaster trains';
    this.mesh.frustumCulled = false;
    const c = new THREE.Color();
    for (const tr of this.list) for (let k = 0; k < tr.cars; k++) this.mesh.setColorAt(tr.first + k, c.set(tr.t.colour));
    this.update(0, null, Infinity);
  }
  /** `who`: the skater (a train holds back rather than run into them on the track); cars past `far` aren't drawn */
  update(dt: number, who: THREE.Vector3 | null, far: number) {
    const M = this.mesh;
    if (!M) return;
    let shown = false;
    for (const tr of this.list) {
      const t = tr.t, S = (s: number) => ((s % t.len) + t.len) % t.len, i = Math.floor(S(tr.s) / DS) % t.n;
      if (tr.wait > 0) tr.wait -= dt;
      else {
        let hold = false;
        if (who && who.distanceToSquared(t.pos[i]) < 1600) for (let a = 0; a < 26 && !hold; a += 2) hold = t.pos[(i + a / DS) % t.n].distanceToSquared(who) < 6;
        // and keeps clear of the train in front
        for (const o of this.list) if (o !== tr && o.t === t && S(o.s - tr.s) < o.cars * CAR + 14) hold = true;
        if (!hold) {
          const was = t.station[i];
          tr.s = S(tr.s + t.speed[i] * dt);
          const j = Math.floor(tr.s / DS) % t.n;
          // stops with its whole length in the station
          if (was && !t.station[j]) tr.wait = 6;
        }
      }
      tr.loud -= dt;
      if (who && tr.loud <= 0 && !t.hid[i] && t.speed[i] > 9 && tr.wait <= 0 && who.distanceToSquared(t.pos[i]) < 1100) { tr.loud = 7; this.onPass?.(t.pos[i], t.speed[i]); }
      const near = !who || who.distanceToSquared(t.pos[i]) < (far + 40) * (far + 40);
      for (let k = 0; k < tr.cars; k++) {
        const s = S(tr.s - k * CAR) / DS, a = Math.floor(s) % t.n, b = (a + 1) % t.n, f = s - Math.floor(s);
        if (!near || t.hid[a]) this.m.makeScale(0, 0, 0);
        else {
          shown = true;
          this.p.lerpVectors(t.pos[a], t.pos[b], f).addScaledVector(t.up[a], 0.12);
          this.m.makeBasis(t.right[a], t.up[a], neg.copy(t.tan[a]).negate()).setPosition(this.p);
        }
        M.setMatrixAt(tr.first + k, this.m);
      }
    }
    M.visible = shown;
    M.instanceMatrix.needsUpdate = true;
  }
}
const neg = new THREE.Vector3();
