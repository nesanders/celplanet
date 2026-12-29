import * as THREE from 'three';
import type { MapData } from '../geo/mapdata';
import { hasField, onField, zone, type Aero, type Runway, type Stand } from '../geo/aero';
import { bounds, clipLine, pointInRing, RingIndex, ringArea, segDist, type Pts } from '../geo/geom';
import { clamp, mulberry32 } from '../core/math';
import { toon } from '../render/toon';
import { type Pose, type Surface, type World } from './collision';
import { Paint } from './paint';
import type { RoadIndex } from './props';
import type { BuildingInfo } from './buildings';
import type { RegionId } from '../geo/region';
import { Crew } from './venues/crew';
import { Frame, Wire, type Ctx, type Ink } from './venues/kit';
import { LIVERIES, planeLen, planeNeed, planeNose, planeSpan, planeStock, planeTop, type PlaneKind } from '../sim/planekit';
import { opsOf, runs, Taxi, type Ops } from '../sim/taxi';

// Airfields: the runways levelled and marked out as real ones are (numbers, threshold bars, aiming
// points, centre lines), taxiways and stands with their yellow lines, planes parked where they fit
// with their steps, belt loaders and carts, jet bridges, the control tower, windsocks and lights.
// What's kept for the planes that come and go (sim/flights.ts) is worked out here too.

export interface Parked { kind: PlaneKind; pose: Pose; colour: number }
/** a stand kept for planes that come and go: where one stops, facing in, and its place in the taxi network */
export interface Slot { kind: PlaneKind; x: number; z: number; yaw: number; node: number; full: boolean }
export interface Field {
  group: THREE.Group; big: THREE.Group; small: THREE.Group; movers: THREE.Object3D[];
  parked: Parked[]; slots: Slot[]; taxi: Taxi | null; ops: Ops[]; counts: Record<string, number>;
  update(dt: number, who: THREE.Vector3 | null): void; setNight(k: number): void;
}
const TAU = Math.PI * 2;
const TARMAC = '#474b66', WORN = '#555a78', TAXI = '#5c6180', CONCRETE = '#c9c5d6', JOINT = 'rgba(90,80,130,0.22)', LINE = '#fffbe8', YELLOW = '#ffcb2e', SHOULDER = '#777b98', GRASS = '#a9d877';
const STEEL = 0xb9b7cc, CREAM = 0xfff6e0, DARK = 0x3a3658, HIVIS = 0xffb01c, GLASSY = 0x33406e;

/** the ground under runways, taxiways and aprons, evened out: long gentle slopes instead of every bump */
export function* gradeField(world: World, md: MapData): Generator<void, void> {
  const a = md.aero; if (!hasField(a)) return;
  const hf = world.terrain, n = hf.n, st = hf.step, dry = (x: number, z: number) => isNaN(world.waterAt(x, z));
  // aprons: each tilted as a whole, the way the ground lies
  for (const p of a.aprons) {
    const b = bounds(p.outer), ring = new RingIndex(p.outer), cells: number[] = [];
    let sx = 0, sz = 0, sh = 0, m = 0;
    for (let j = Math.max(0, Math.ceil((b.minZ - hf.z0) / st)); j <= Math.min(n - 1, Math.floor((b.maxZ - hf.z0) / st)); j++) for (let i = Math.max(0, Math.ceil((b.minX - hf.x0) / st)); i <= Math.min(n - 1, Math.floor((b.maxX - hf.x0) / st)); i++) {
      const x = hf.x0 + i * st, z = hf.z0 + j * st, k = j * n + i; if (!isNaN(world.waterY[k]) || !ring.has(x, z)) continue;
      cells.push(k); sx += x; sz += z; sh += hf.data[k]; m++;
    }
    if (m < 6) continue;
    sx /= m; sz /= m; sh /= m; let xx = 1, zz = 1, xz = 0, xh = 0, zh = 0;
    for (const k of cells) { const x = hf.x0 + (k % n) * st - sx, z = hf.z0 + ((k / n) | 0) * st - sz, h = hf.data[k] - sh; xx += x * x; zz += z * z; xz += x * z; xh += x * h; zh += z * h; }
    const D = xx * zz - xz * xz, gx = Math.abs(D) > 1 ? clamp((xh * zz - zh * xz) / D, -0.03, 0.03) : 0, gz = Math.abs(D) > 1 ? clamp((zh * xx - xh * xz) / D, -0.03, 0.03) : 0;
    for (const k of cells) { const x = hf.x0 + (k % n) * st - sx, z = hf.z0 + ((k / n) | 0) * st - sz; hf.data[k] += clamp(sh + gx * x + gz * z - hf.data[k], -3, 3); }
    yield;
  }
  const level = (pts: Pts, width: number, R: number, apron: number) => {
    const p = clipLine(pts, world.half + 30)[0]?.pts; if (!p || p.length < 4) return;
    const xs: number[] = [], zs: number[] = [];
    for (let i = 2; i < p.length; i += 2) { const L = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]), k = Math.max(1, Math.ceil(L / 4)); for (let j = i === 2 ? 0 : 1; j <= k; j++) { xs.push(p[i - 2] + ((p[i] - p[i - 2]) * j) / k); zs.push(p[i - 1] + ((p[i + 1] - p[i - 1]) * j) / k); } }
    const m = xs.length; let h = Array.from(xs, (x, i) => (dry(x, zs[i]) ? hf.at(x, zs[i]) : NaN)), last = h.find((v) => !isNaN(v)); if (last === undefined) return;
    h = h.map((v) => (isNaN(v) ? last! : (last = v)));
    for (let pass = 0; pass < 3; pass++) { const o = h.slice(); for (let i = 0; i < m; i++) { let s = 0; for (let k = -R; k <= R; k++) s += h[clamp(i + k, 0, m - 1)]; o[i] = s / (R * 2 + 1); } h = o; }
    const core = width / 2 + 2, edge = core + apron, near = new Map<number, [number, number]>();
    for (let i = 0; i < m; i++) for (let j = Math.max(0, Math.floor((zs[i] - edge - hf.z0) / st)); j <= Math.min(n - 1, Math.ceil((zs[i] + edge - hf.z0) / st)); j++) for (let q = Math.max(0, Math.floor((xs[i] - edge - hf.x0) / st)); q <= Math.min(n - 1, Math.ceil((xs[i] + edge - hf.x0) / st)); q++) {
      const d = Math.hypot(hf.x0 + q * st - xs[i], hf.z0 + j * st - zs[i]), k = j * n + q; if (d >= edge) continue;
      const had = near.get(k); if (!had || d < had[0]) near.set(k, [d, h[i]]);
    }
    for (const [k, [d, y]] of near) { if (!isNaN(world.waterY[k])) continue; const t = d <= core ? 1 : 1 - (d - core) / apron; hf.data[k] += (y - hf.data[k]) * t * t * (3 - 2 * t); }
  };
  for (const t of a.taxiways) { if (!t.lane) level(t.pts, t.width, 6, 14); yield; }
  for (const r of a.runways) { if (r.here) level([r.ax, r.az, r.bx, r.bz], r.width, r.soft ? 8 : 14, 34); yield; }
}

/** what the runways and taxiways skate like: better than anything */
export function smoothField(md: MapData, rough: Uint8Array, cell: number) {
  const a = md.aero; if (!hasField(a)) return;
  const half = md.half, n = Math.round(Math.sqrt(rough.length)), set = (b: { minX: number; maxX: number; minZ: number; maxZ: number }, m: number, on: (x: number, z: number) => boolean, v: number) => {
    const c = (q: number) => clamp(Math.floor((q + half) / cell), 0, n - 1);
    for (let j = c(b.minZ - m); j <= c(b.maxZ + m); j++) for (let i = c(b.minX - m); i <= c(b.maxX + m); i++) if (on((i + 0.5) * cell - half, (j + 0.5) * cell - half)) rough[j * n + i] = v;
  };
  for (const p of a.aprons) { const o = new RingIndex(p.outer), holes = p.holes.map((h) => new RingIndex(h)); set(bounds(p.outer), 0, (x, z) => o.has(x, z) && !holes.some((h) => h.has(x, z)), 1); }
  for (const t of a.taxiways) for (let i = 0; i + 3 < t.pts.length; i += 2) { const q = t.pts.slice(i, i + 4); set(bounds(q), t.width / 2, (x, z) => segDist(x, z, q[0], q[1], q[2], q[3])[0] < t.width / 2, 1); }
  for (const r of a.runways) if (r.here) set(bounds([r.ax, r.az, r.bx, r.bz]), r.width / 2, (x, z) => segDist(x, z, r.ax, r.az, r.bx, r.bz)[0] < r.width / 2 + 3, r.soft ? 0 : 1);
}

/** no trees where planes come down, or so near they'd catch a wing */
export function clearOfField(md: MapData, ok: (x: number, z: number) => boolean): (x: number, z: number) => boolean {
  if (!hasField(md.aero)) return ok;
  const on = zone(md.aero, md.half, 8, 95, 32); return (x, z) => !on(x, z) && ok(x, z);
}

/** paint one runway: u along it from its a end, v across */
function markRunway(r: Runway, ink: Ink[]) {
  const L = Math.hypot(r.bx - r.ax, r.bz - r.az), ux = (r.bx - r.ax) / L, uz = (r.bz - r.az) / L, W = r.width, hw = W / 2;
  const rect = (u0: number, u1: number, v0: number, v1: number, fill: string) => { const p = (u: number, v: number) => [r.ax + ux * u - uz * v, r.az + uz * u + ux * v]; ink.push({ t: 'poly', outer: [...p(u0, v0), ...p(u1, v0), ...p(u1, v1), ...p(u0, v1)], fill }); };
  const line = (u0: number, u1: number, v: number, w: number, col: string, dash?: number[]) => ink.push({ t: 'line', pts: [r.ax + ux * u0 - uz * v, r.az + uz * u0 + ux * v, r.ax + ux * u1 - uz * v, r.az + uz * u1 + ux * v], w, col, dash });
  if (r.soft) {
    // a mown strip, with white boards at its corners and along it
    rect(0, L, -hw, hw, GRASS);
    for (let v = -hw + 1.5; v < hw; v += 6) line(0, L, v + 1.5, 3, 'rgba(255,255,255,0.12)');
    for (const v of [-hw, hw]) line(0, L, v, 0.8, LINE, [6, 34]);
    for (const [e, s] of [[0, 1], [L, -1]]) { rect(e, e + s * 1.2, -hw, hw, LINE); }
  } else {
    if (W > 26) rect(-8, L + 8, -hw - 5, hw + 5, SHOULDER);
    rect(0, L, -hw, hw, TARMAC); line(0, L, 0, W * 0.42, WORN);
    for (const v of [-hw + 1, hw - 1]) line(0, L, v, 0.9, LINE);
  }
  for (const [set, name, s] of [[r.da, r.na, 1], [r.db, r.nb, -1]] as const) {
    const at = (d: number) => (s > 0 ? set + d : L - set - d), box = (d0: number, d1: number, v0: number, v1: number, c = LINE) => rect(Math.min(at(d0), at(d1)), Math.max(at(d0), at(d1)), v0, v1, c);
    const num = parseInt(name), size = clamp(W * 0.3, 5, 15), side = name.replace(/\d+/, ''), a = Math.atan2(uz * s, ux * s), text = (str: string, d: number, h: number) => { const u = at(d); ink.push({ t: 'text', x: r.ax + ux * u, z: r.az + uz * u, ang: a, h, str, col: LINE }); };
    if (r.soft) { if (L > 500) text(String(num).padStart(2, '0'), 14, size * 0.8); continue; }
    const strict = L > 1100 && W > 26, bars = W >= 58 ? 8 : W >= 44 ? 6 : W >= 29 ? 4 : 3;
    if (set > 30) {
      // the stretch before the threshold isn't for landing on: arrows up to it, and a bar across
      box(-1.6, 1.6, -hw, hw); const e = (d: number, v: number): [number, number] => { const u = at(d); return [r.ax + ux * u - uz * v, r.az + uz * u + ux * v]; };
      for (let d = -14; d > -set + 24; d -= 60) { ink.push({ t: 'line', pts: [...e(d - 34, 0), ...e(d, 0)], w: 0.9, col: LINE }); ink.push({ t: 'poly', outer: [...e(d, 0), ...e(d - 11, 3.2), ...e(d - 8, 0), ...e(d - 11, -3.2)], fill: LINE }); }
    }
    const b0 = set > 30 ? 8 : 5, bl = strict ? 30 : 16, w = (hw - 3) / bars;
    for (let i = 0; i < bars; i++) for (const q of [1, -1]) { const v = q * (1.6 + w * (i + 0.18)), v1 = q * (1.6 + w * (i + 0.82)); box(b0, b0 + bl, Math.min(v, v1), Math.max(v, v1)); }
    const n0 = b0 + bl + 12; if (side) text(side, n0 + size * 0.6, size * 0.9);
    text(String(num).padStart(2, '0'), n0 + (side ? size * 1.9 : size * 0.6), size);
    if (strict) {
      const aim = L > 2300 ? 400 : L > 1500 ? 300 : 230;
      for (const q of [1, -1]) {
        const v = q * hw * 0.32; box(aim, aim + 45, Math.min(v, v + q * W * 0.14), Math.max(v, v + q * W * 0.14));
        for (const [d, k] of [[150, 3], [300, 2], [450, 2], [600, 1], [750, 1]]) { if (Math.abs(d - aim) < 60 || d > L * 0.42) continue; for (let i = 0; i < k; i++) box(d, d + 22, q * (hw * 0.32 + i * 3.2) - 0.9, q * (hw * 0.32 + i * 3.2) + 0.9); }
      }
      // rubber, where they all come down
      for (let i = 0; i < 26; i++) { const k = ((i * 7919) % 97) / 97, q = ((i * 104729) % 89) / 89, d = aim - 60 + k * 340; box(d, d + 50 + q * 90, (q - 0.5) * W * 0.44 - 0.35, (q - 0.5) * W * 0.44 + 0.35, 'rgba(24,18,52,0.32)'); }
    }
    const c0 = n0 + size * 2.6; if (s > 0) line(at(c0), L - r.db - c0, 0, 0.9, LINE, strict ? [30, 20] : [12, 12]);
  }
}

/** the way each stand faces: in from the taxiway, towards the terminal */
function faceStands(a: Aero, md: MapData) {
  const near = (x: number, z: number) => { let d = 1e9, px = 0, pz = 0; for (const b of md.buildings) { const o = b.outer; if (b.area < 60 || Math.abs(o[0] - x) > 320 || Math.abs(o[1] - z) > 320) continue; for (let i = 0; i < o.length; i += 2) { const j = (i + 2) % o.length, [q, t] = segDist(x, z, o[i], o[i + 1], o[j], o[j + 1]); if (q < d) { d = q; px = o[i] + (o[j] - o[i]) * t; pz = o[i + 1] + (o[j + 1] - o[i + 1]) * t; } } } return [d, px, pz]; };
  const taxi = (x: number, z: number) => a.taxiways.some((t) => { for (let i = 0; i + 3 < t.pts.length; i += 2) if (segDist(x, z, t.pts[i], t.pts[i + 1], t.pts[i + 2], t.pts[i + 3])[0] < 2.5) return true; return false; });
  for (const s of a.stands) {
    const n = s.pts.length;
    if (s.point) { const [d, x, z] = near(s.pts[0], s.pts[1]); s.ang = d < 200 ? Math.atan2(x - s.pts[0], z - s.pts[1]) : NaN; continue; }
    const t0 = taxi(s.pts[0], s.pts[1]), t1 = taxi(s.pts[n - 2], s.pts[n - 1]);
    if (t1 && !t0 || t0 === t1 && near(s.pts[0], s.pts[1])[0] < near(s.pts[n - 2], s.pts[n - 1])[0] - 4) { const p: Pts = []; for (let i = n - 2; i >= 0; i -= 2) p.push(s.pts[i], s.pts[i + 1]); s.pts = p; }
    let i = n - 4; while (i > 0 && Math.hypot(s.pts[n - 2] - s.pts[i], s.pts[n - 1] - s.pts[i + 1]) < 8) i -= 2;
    s.ang = Math.atan2(s.pts[n - 2] - s.pts[i], s.pts[n - 1] - s.pts[i + 1]);
  }
  // (points with nothing to face go the way their neighbours do)
  const known = a.stands.filter((s) => isFinite(s.ang)); a.stands = a.stands.filter((s) => { if (isFinite(s.ang)) return true; const o = known.slice().sort((p, q) => Math.hypot(p.pts[0] - s.pts[0], p.pts[1] - s.pts[1]) - Math.hypot(q.pts[0] - s.pts[0], q.pts[1] - s.pts[1]))[0]; s.ang = o?.ang ?? 0; return !!o || known.length === 0; });
}

export function* buildField(md: MapData, world: World, infos: BuildingInfo[], roads: RoadIndex, region: RegionId, seed: number): Generator<void, Field> {
  const a = md.aero, group = new THREE.Group(), big = new THREE.Group(), small = new THREE.Group(), half = md.half, rnd = mulberry32(seed ^ 0x51ab), ops = opsOf(a, half, seed);
  group.name = 'airport'; big.name = 'airport far'; small.name = 'airport near'; group.add(big, small);
  const none: Field = { group, big, small, movers: [], parked: [], slots: [], taxi: null, ops, counts: {}, update: () => {}, setNight: () => {} };
  if (!hasField(a) && !a.pads.length && !a.towers.length) return none;
  const c: Ctx = { md, world, roads, P: new Paint(300), D: new Paint(170), G: new Paint(300), W: new Wire(), A: new Wire(), region, ink: (md.venueInk ??= []), pads: [], counts: {}, crew: new Crew(), fleet: null!, springs: [], used: [] }, ink = c.ink;
  const count = (k: string, n = 1) => { c.counts[k] = (c.counts[k] ?? 0) + n; }, ground = (x: number, z: number) => world.terrainAt(x, z), inside = (x: number, z: number, m = 4) => Math.abs(x) < half - m && Math.abs(z) < half - m;
  const here = a.runways.filter((r) => r.here), longest = Math.max(0, ...here.map((r) => Math.hypot(r.bx - r.ax, r.bz - r.az))), paved = here.some((r) => !r.soft), large = here.some((r) => r.large);
  const slabs = a.aprons.map((p) => ({ b: bounds(p.outer), o: new RingIndex(p.outer), holes: p.holes.map((h) => new RingIndex(h)) }));
  const onApron = (x: number, z: number) => slabs.some((p) => x >= p.b.minX && x <= p.b.maxX && z >= p.b.minZ && z <= p.b.maxZ && p.o.has(x, z) && !p.holes.some((h) => h.has(x, z)));

  // ---- the ground's paint: aprons in slabs, taxiways with their yellow lines, runways on top
  for (const p of a.aprons) {
    ink.push({ t: 'poly', outer: p.outer, holes: p.holes, fill: CONCRETE });
    let e = 0, ang = 0; for (let i = 0; i < p.outer.length; i += 2) { const j = (i + 2) % p.outer.length, dx = p.outer[j] - p.outer[i], dz = p.outer[j + 1] - p.outer[i + 1], l = Math.hypot(dx, dz); if (l > e) { e = l; ang = Math.atan2(dz, dx); } }
    const b = bounds(p.outer), R = Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2, x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2;
    for (const q of [0, Math.PI / 2]) ink.push({ t: 'rows', x, z, ang: ang + q, hu: R, hv: R, gap: 7.5, w: 0.14, col: JOINT, clip: p.outer });
  }
  yield;
  // (a taxiway over an apron is only a line on it)
  const legs: { pts: Pts; w: number; bare: boolean }[] = [];
  for (const t of a.taxiways) {
    let run: Pts = [], bare = false; const close = () => { if (run.length >= 4) legs.push({ pts: run, w: t.width, bare }); run = []; };
    for (let i = 0; i + 3 < t.pts.length; i += 2) { const on = t.lane || onApron((t.pts[i] + t.pts[i + 2]) / 2, (t.pts[i + 1] + t.pts[i + 3]) / 2); if (run.length && on !== bare) close(); bare = on; if (!run.length) run.push(t.pts[i], t.pts[i + 1]); run.push(t.pts[i + 2], t.pts[i + 3]); }
    close();
  }
  if (paved) for (const l of legs) if (!l.bare && l.w > 12) ink.push({ t: 'line', pts: l.pts, w: l.w + 6, col: SHOULDER, round: true });
  for (const l of legs) if (!l.bare && l.w > 10) ink.push({ t: 'line', pts: l.pts, w: l.w, col: YELLOW, round: true });
  for (const l of legs) if (!l.bare) ink.push({ t: 'line', pts: l.pts, w: l.w > 10 ? l.w - 0.8 : l.w, col: paved ? TAXI : GRASS, round: true });
  // (lanes for the trucks: broken white edges)
  for (const r of md.roads) if (r.airside) { const mid = r.pts.length >> 2 << 1, on = onApron(r.pts[mid], r.pts[mid + 1]); ink.push({ t: 'line', pts: r.pts, w: r.width + 0.5, col: on ? '#b7b3c8' : TAXI, round: true }, { t: 'line', pts: r.pts, w: r.width, col: LINE, dash: [1.6, 1.6] }, { t: 'line', pts: r.pts, w: r.width - 0.5, col: on ? '#b7b3c8' : TAXI, round: true }); }
  for (const l of legs) if (paved) ink.push({ t: 'line', pts: l.pts, w: 0.34, col: YELLOW });
  for (const r of here.slice().sort((p, q) => p.width - q.width)) markRunway(r, ink);
  // where they wait: two lines and two broken ones across the way on
  const across = (x: number, z: number) => { let best = 9, dx = 1, dz = 0, w = 15; for (const t of a.taxiways) for (let i = 0; i + 3 < t.pts.length; i += 2) { const [d] = segDist(x, z, t.pts[i], t.pts[i + 1], t.pts[i + 2], t.pts[i + 3]); if (d < best) { best = d; const l = Math.hypot(t.pts[i + 2] - t.pts[i], t.pts[i + 3] - t.pts[i + 1]) || 1; dx = (t.pts[i + 2] - t.pts[i]) / l; dz = (t.pts[i + 3] - t.pts[i + 1]) / l; w = t.width; } } return best < 9 ? { dx, dz, w } : null; };
  const holds: { x: number; z: number; dx: number; dz: number; w: number; r: Runway }[] = [];
  if (paved) for (const [x, z] of a.holds.slice(0, 40)) {
    const q = across(x, z), r = here.slice().sort((p, o) => segDist(x, z, p.ax, p.az, p.bx, p.bz)[0] - segDist(x, z, o.ax, o.az, o.bx, o.bz)[0])[0]; if (!q || !r || segDist(x, z, r.ax, r.az, r.bx, r.bz)[0] > 140) continue;
    const [, t] = segDist(x, z, r.ax, r.az, r.bx, r.bz), px = r.ax + (r.bx - r.ax) * t - x, pz = r.az + (r.bz - r.az) * t - z, s = px * q.dx + pz * q.dz < 0 ? -1 : 1, dx = q.dx * s, dz = q.dz * s, h = q.w / 2 - 0.5;
    if (holds.some((o) => Math.hypot(o.x - x, o.z - z) < 14)) continue;
    [0, 0.9, 1.8, 2.7].forEach((d, i) => ink.push({ t: 'line', pts: [x + dx * d - dz * h, z + dz * d + dx * h, x + dx * d + dz * h, z + dz * d - dx * h], w: 0.32, col: YELLOW, dash: i > 1 ? [0.9, 0.9] : undefined }));
    holds.push({ x, z, dx, dz, w: q.w, r });
  }
  for (const p of a.pads) {
    if (!inside(p.x, p.z, p.r)) continue;
    if (!onApron(p.x, p.z)) ink.push({ t: 'poly', outer: ringOf(p.x, p.z, p.r * 1.25), fill: TAXI });
    ink.push({ t: 'line', pts: ringOf(p.x, p.z, p.r), w: 0.5, col: LINE, closed: true }, { t: 'text', x: p.x, z: p.z, ang: -Math.PI / 2, h: p.r * 0.9, str: 'H', col: LINE }); count('helipads');
  }
  yield;

  // ---- planes on their stands
  faceStands(a, md);
  const parked: Parked[] = [], slots: Slot[] = [], frames: { f: Frame; kind: PlaneKind; bridge: boolean }[] = [], taken: { x: number; z: number; yaw: number; kind: PlaneKind }[] = [];
  const clear = (x: number, z: number, yaw: number, kind: PlaneKind) => {
    const L = planeLen(kind) / 2 + 1, S = planeSpan(kind) / 2 + 1, n = Math.sin(yaw), q = Math.cos(yaw), y = ground(x, z);
    const free = (u: number, w: number) => { const px = x + q * u + n * w, pz = z - n * u + q * w; return inside(px, pz, 3) && isNaN(world.waterAt(px, pz)) && world.groundAt(px, pz) - ground(px, pz) < 0.4 && Math.abs(ground(px, pz) - y) < 1.3; };
    for (let w = -L; w <= L; w += 3) if (!free(0, w)) return false;
    for (let u = -S; u <= S; u += 3) if (!free(u, 0) || !free(u, -L * 0.14)) return false;
    // (the two crosses mustn't touch)
    for (const o of taken) {
      const d = Math.hypot(o.x - x, o.z - z), oL = planeLen(o.kind) / 2, oS = planeSpan(o.kind) / 2; if (d > Math.hypot(L, S) + Math.hypot(oL, oS)) continue;
      const lines = (cx: number, cz: number, yw: number, l: number, s: number) => { const sn = Math.sin(yw), cs = Math.cos(yw); return [[cx - sn * l, cz - cs * l, cx + sn * l, cz + cs * l], [cx - cs * s, cz + sn * s, cx + cs * s, cz - sn * s]]; };
      for (const A of lines(x, z, yaw, L, S)) for (const B of lines(o.x, o.z, o.yaw, oL, oS)) for (const [p, r] of [[A, B], [B, A]]) for (const t of [0, 0.25, 0.5, 0.75, 1]) if (segDist(p[0] + (p[2] - p[0]) * t, p[1] + (p[3] - p[1]) * t, r[0], r[1], r[2], r[3])[0] < 3 + Math.min(4, S * 0.1)) return false;
    }
    return !here.some((r) => segDist(x, z, r.ax, r.az, r.bx, r.bz)[0] < r.width / 2 + Math.min(L, S) + 6);
  };
  const usable = (Object.keys(FITS) as PlaneKind[]).filter((k) => (longest ? planeNeed(k) <= longest * 1.12 : true) && (paved || !here.length || k === 'light') && (large || (k !== 'wide' && k !== 'jumbo')));
  const gap = a.stands.map((s) => {
    const n = s.pts.length, x = s.pts[n - 2], z = s.pts[n - 1], cx = Math.cos(s.ang), cz = -Math.sin(s.ang); let g = 90;
    for (const o of a.stands) { if (o === s) continue; const dx = o.pts[o.pts.length - 2] - x, dz = o.pts[o.pts.length - 1] - z, d = Math.hypot(dx, dz); if (d < 2 || d > 95) continue; const side = Math.abs(dx * cx + dz * cz), on = Math.abs(dx * Math.sin(s.ang) + dz * Math.cos(s.ang)); if (on < 45 && side > 4) g = Math.min(g, Math.hypot(side, on * 0.3)); }
    return g;
  });
  const taxi = a.taxiways.length || here.length ? new Taxi(a, half) : null;
  const order = a.stands.map((s, i) => ({ s, i, k: rnd() })).sort((p, q) => p.k - q.k), bridgeAt = (x: number, z: number, d: number) => a.bridges.some((b) => { const n = b.length; return Math.min(Math.hypot(b[0] - x, b[1] - z), Math.hypot(b[n - 2] - x, b[n - 1] - z)) < d; });
  const lanes: { p: Pts; w: number }[] = [], byLane = (x: number, z: number, yaw: number, kind: PlaneKind) => {
    const n = Math.sin(yaw), q = Math.cos(yaw), L = planeLen(kind) / 2, W = planeSpan(kind) / 2, pts = [[0, 0], [L, 0], [L / 2, 0], [-L / 2, 0], [-L, 0], [0, W], [0, W / 2], [0, -W / 2], [0, -W]].map(([w, u]) => [x + n * w + q * u, z + q * w - n * u]);
    return lanes.some((l) => { for (let i = 0; i + 3 < l.p.length; i += 2) for (const [a, b] of pts) if (segDist(a, b, l.p[i], l.p[i + 1], l.p[i + 2], l.p[i + 3])[0] < l.w) return true; return false; });
  };
  const place = (stand: Stand | null, x: number, z: number, yaw: number, room: number, chance: number, slot = false): boolean => {
    const fits = usable.filter((k) => planeSpan(k) <= room - 2 && (!stand || !bridgeAt(x, z, 42) || (planeLen(k) > 24 && k !== 'prop'))).sort((p, q) => planeSpan(q) - planeSpan(p));
    if (!fits.length) return false;
    let k0 = rnd() < 0.7 ? 0 : Math.min(fits.length - 1, 1 + Math.floor(rnd() * 2)); if (room > 88 && fits.length > 2) k0 = Math.floor(rnd() * Math.min(4, fits.length));
    for (const kind of [...fits.slice(k0), ...fits.slice(0, k0).reverse()]) {
      // (stopped with the nose wheel on the mark)
      const back = planeNose(kind); let px = x - Math.sin(yaw) * back, pz = z - Math.cos(yaw) * back;
      if (!clear(px, pz, yaw, kind)) continue;
      if (slot) {
        // kept for whoever's coming and going: one it can get out of and into
        const node = taxi!.nearest(x, z, 3), ways = node < 0 || planeNeed(kind) > Math.max(longest, 1000) ? null : reach(node, yaw); if (!ways) continue;
        const add = ways.map((p) => ({ p, w: planeSpan(kind) / 2 + 2 })), had = lanes.splice(0); lanes.push(...add); const hit = taken.some((o) => byLane(o.x, o.z, o.yaw, o.kind)); lanes.splice(0); lanes.push(...had);
        if (hit || byLane(px, pz, yaw, kind)) continue;
        lanes.push(...add); slots.push({ kind, x: px, z: pz, yaw, node, full: slots.length % 2 === 0 }); lead(stand!, kind); taken.push({ x: px, z: pz, yaw, kind }); return true;
      }
      if (byLane(px, pz, yaw, kind)) continue;
      // (if there's a jet bridge, the door goes where that ends)
      if (stand) { const n = Math.sin(yaw), q = Math.cos(yaw), st = planeStock(kind); for (const b of a.bridges) for (const i of [0, b.length - 2]) { const dx = b[i] - px, dz = b[i + 1] - pz, w = dx * n + dz * q - st.door.z, u = Math.abs(dx * q - dz * n); if (u < st.r + 9 && Math.abs(w) < 20 && Math.abs(w) > 0.3 && clear(px + n * w, pz + q * w, yaw, kind) && !byLane(px + n * w, pz + q * w, yaw, kind)) { px += n * w; pz += q * w; break; } } }
      taken.push({ x: px, z: pz, yaw, kind });
      if (stand) lead(stand, kind);
      if (rnd() > chance) return true;
      const y = ground(px, pz), pose: Pose = { x: px, y, z: pz, yaw }, colour = LIVERIES[Math.floor(rnd() * LIVERIES.length)];
      parked.push({ kind, pose, colour });
      frames.push({ f: new Frame(c, px, pz, Math.PI / 2 - yaw, y), kind, bridge: false });
      return true;
    }
    return false;
  };
  /** the ways out of a stand and into it: to a runway and back, or off the edge of the square */
  const reach = (node: number, yaw: number): Pts[] | null => {
    const T = taxi!, f: [number, number] = [Math.sin(yaw), Math.cos(yaw)], k: [number, number] = [-f[0], -f[1]], leave = (to: number) => T.route(node, to, k, true, null, true) ?? T.route(node, to, f, true, null, true);
    for (const o of ops) {
      const on = T.along.get(o.i); if (!on || !runs(o)) continue;
      const s = on.map((q) => ({ k: q, s: (T.x[q] - o.x) * o.ux + (T.z[q] - o.z) * o.uz })).sort((p, q) => p.s - q.s); let out: number[] | null = null, back: number[] | null = null;
      for (const q of s) if (q.s > -5 && q.s < o.len * 0.45 && (out = leave(q.k))) break; for (const q of s) if (q.s > o.set + 600 && (back = T.route(q.k, node, [o.ux, o.uz], true, f))) break;
      if (out && back) return [T.pts(out), T.pts(back)];
    }
    let out: number[] | null = null, back: number[] | null = null; for (const e of T.exits) { out ??= leave(e.k); back ??= T.route(e.k, node, [-e.ux, -e.uz], true, f); }
    return out && back ? [T.pts(out), T.pts(back)] : null;
  };
  /** the yellow line in, and the bar to stop at */
  const lead = (s: Stand, kind: PlaneKind) => {
    const n = s.pts.length, x = s.pts[n - 2], z = s.pts[n - 1], dx = Math.sin(s.ang), dz = Math.cos(s.ang), back = planeLen(kind);
    if (!s.point) ink.push({ t: 'line', pts: s.pts, w: 0.32, col: YELLOW }); else ink.push({ t: 'line', pts: [x - dx * back, z - dz * back, x, z], w: 0.32, col: YELLOW });
    ink.push({ t: 'line', pts: [x - dz * 2.2, z + dx * 2.2, x + dz * 2.2, z - dx * 2.2], w: 0.4, col: YELLOW });
    const nose = back * 0.12, w = planeSpan(kind) * 0.36, P = (u: number, v: number) => [x + dx * u - dz * v, z + dz * u + dx * v];
    const hard = (u: number, v: number) => onApron(...(P(u, v) as [number, number]));
    if (hard(nose + 2.5, w) && hard(nose + 2.5, -w)) ink.push({ t: 'line', pts: [...P(nose + 2.5, w), ...P(nose + 2.5, -w)], w: 0.3, col: '#ff4f5a' });
    if (hard(nose + 5, 0) && s.ref && s.ref.length < 5) { const q = P(nose + 4.6, 0); ink.push({ t: 'text', x: q[0], z: q[1], ang: Math.atan2(dz, dx), h: 2.6, str: s.ref, col: YELLOW }); }
  };
  if (taxi) { let tries = 0; for (const { s, i } of order) { if (slots.length >= 5 || tries > 24) break; if (s.point) continue; tries++; const n = s.pts.length; place(s, s.pts[n - 2], s.pts[n - 1], s.ang, gap[i], 1, true); } }
  for (const { s, i } of order) { if (parked.length >= 46) break; const n = s.pts.length; place(s, s.pts[n - 2], s.pts[n - 1], s.ang, gap[i], 0.8); }
  yield;
  // aprons with no stands on the map: small planes in rows, facing out
  for (const p of a.aprons.slice().sort((q, o) => Math.abs(ringArea(o.outer)) - Math.abs(ringArea(q.outer))).slice(0, 8)) {
    if (Math.abs(ringArea(p.outer)) < 700 || a.stands.some((s) => pointInRing(s.pts[s.pts.length - 2], s.pts[s.pts.length - 1], p.outer))) continue;
    const e: [number, number, number, number, number][] = []; for (let i = 0; i < p.outer.length; i += 2) { const j = (i + 2) % p.outer.length, l = Math.hypot(p.outer[j] - p.outer[i], p.outer[j + 1] - p.outer[i + 1]); e.push([l, p.outer[i], p.outer[i + 1], (p.outer[j] - p.outer[i]) / l, (p.outer[j + 1] - p.outer[i + 1]) / l]); }
    e.sort((q, o) => o[0] - q[0]); let left = Math.min(9, Math.round(Math.abs(ringArea(p.outer)) / 900));
    for (const [l, x0, z0, dx, dz] of e.slice(0, 2)) {
      if (l < 24) break; const m = pointInRing(x0 + dx * l / 2 - dz * 6, z0 + dz * l / 2 + dx * 6, p.outer) ? 1 : -1, nx = -dz * m, nz = dx * m;
      for (let u = 10; u < l - 8 && left > 0; u += 16) { const jet = usable.includes('biz') && rnd() < 0.3, d = jet ? 20 : 9; if (place(null, x0 + dx * u + nx * d, z0 + dz * u + nz * d, Math.atan2(nx, nz), jet ? 20 : 14, 0.7)) left--; if (jet) u += 6; }
    }
  }
  yield;
  for (const p of parked) { const st = planeStock(p.kind); for (const part of ['fuselage', 'wing', 'under'] as const) world.add(planeTop(st, p.pose, part, true)); count('parked planes'); }
  // where you can grind on them: the wings' back edges, and along the top
  for (const { f, kind } of frames) {
    const st = planeStock(kind);
    for (const g of st.wings) { if (g.x1 - g.x0 < 2 || g.th > 0.9 && g.x1 < st.r * 3 && kind === 'biz') continue; for (const s of [1, -1]) f.rail([g.b0 + 0.05, g.y0 + 0.03, s * g.x0], [g.b1 + 0.05, g.y1 + 0.03, s * g.x1], 'wing'); }
    if (kind !== 'light') f.rail([st.fin.z1 + 0.6, st.mid + st.r + 0.02, 0], [st.len * (kind === 'jumbo' ? 0.1 : 0.28), st.mid + st.r + 0.02, 0], 'plane roof');
  }

  // ---- jet bridges: as mapped, up on their legs
  const docked: [number, number][] = [];
  for (const b of a.bridges.slice(0, 160)) {
    let n = b.length, pts = b;
    // (the end by the plane is the one further from the terminal)
    const wall = (x: number, z: number) => { let d = 1e9; for (const q of md.buildings) { const o = q.outer; if (Math.abs(o[0] - x) > 400 || Math.abs(o[1] - z) > 400 || q.area < 150) continue; for (let i = 0; i < o.length; i += 2) d = Math.min(d, segDist(x, z, o[i], o[i + 1], o[(i + 2) % o.length], o[(i + 3) % o.length])[0]); } return d; };
    if (wall(b[0], b[1]) > wall(b[n - 2], b[n - 1]) + 1) { pts = []; for (let i = n - 2; i >= 0; i -= 2) pts.push(b[i], b[i + 1]); }
    // it stops at the plane's side, and reaches for it if it's nearly there
    { const at = (x: number, z: number) => { let best = 1e9, who = taken[0], u = 0, w = 0; for (const p of taken) { const dx = x - p.x, dz = z - p.z, sn = Math.sin(p.yaw), cs = Math.cos(p.yaw), W = dx * sn + dz * cs, U = dx * cs - dz * sn, d = Math.abs(W) < planeLen(p.kind) / 2 ? Math.abs(U) - planeStock(p.kind).r : 1e9; if (d < best) { best = d; who = p; u = U; w = W; } } return { d: best, p: who, u, w }; };
      const o: Pts = [pts[0], pts[1]]; let done = false;
      for (let i = 0; i + 3 < n && !done; i += 2) { const l = Math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]), m = Math.max(1, Math.ceil(l)); for (let k = 1; k <= m; k++) { const x = pts[i] + ((pts[i + 2] - pts[i]) * k) / m, z = pts[i + 1] + ((pts[i + 3] - pts[i + 1]) * k) / m; if (at(x, z).d < 2.1) { o.push(x, z); done = true; break; } } if (!done) o.push(pts[i + 2], pts[i + 3]); }
      const e = at(o[o.length - 2], o[o.length - 1]);
      if (e.d < 9 && e.w > 0) { const st = planeStock(e.p.kind); if (e.d > 3) { const g = (Math.sign(e.u) * (st.r + 2.1)) - e.u; o.push(o[o.length - 2] + Math.cos(e.p.yaw) * g, o[o.length - 1] - Math.sin(e.p.yaw) * g); } docked.push([e.p.x, e.p.z]); }
      pts = o; n = o.length; }
    const L: number[] = [0]; for (let i = 2; i < n; i += 2) L.push(L[L.length - 1] + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1])); const len = L[L.length - 1];
    if (len < 5 || len > 130) continue;
    const ex = pts[n - 2], ez = pts[n - 1], near = taken.slice().sort((p, q) => Math.hypot(p.x - ex, p.z - ez) - Math.hypot(q.x - ex, q.z - ez))[0], sill = near && Math.hypot(near.x - ex, near.z - ez) < 40 ? planeStock(near.kind).door.h : 3.4, y0 = ground(pts[0], pts[1]), y1 = ground(ex, ez) + sill, start = y0 + 4.2;
    const at = (d: number) => start + (y1 - start) * (d / len), w = 1.65, tall = 2.7;
    let bad = false;
    for (let i = 0; i + 3 < n; i += 2) {
      const l = L[i / 2 + 1] - L[i / 2]; if (l < 0.4) continue;
      const ang = Math.atan2(pts[i + 3] - pts[i + 1], pts[i + 2] - pts[i]), ya = at(L[i / 2]), yb = at(L[i / 2 + 1]), f = new Frame(c, pts[i], pts[i + 1], ang, ya), e = l + (i + 4 < n ? 0.8 : 0);
      if (!inside(pts[i], pts[i + 1], 3) || !inside(pts[i + 2], pts[i + 3], 3)) { bad = true; break; }
      const up = (u: number) => ((yb - ya) * u) / l, q = (u: number, h: number, v: number) => f.p(u, up(u) + h, v);
      for (const s of [1, -1]) {
        const side = (h0: number, h1: number, hex: number, o: number) => { const A = q(0, h0, s * (w + o)), B = q(e, h0, s * (w + o)), C = q(e, h1, s * (w + o)), D = q(0, h1, s * (w + o)); if (s > 0) c.P.quad(A, B, C, D, hex); else c.P.quad(D, C, B, A, hex); };
        side(-0.35, tall, 0xeef0fa, 0); side(1.0, 1.95, GLASSY, 0.03); side(-0.35, 0.1, HIVIS, 0.04);
        f.rail([0, tall + 0.05, s * w], [l, up(l) + tall + 0.05, s * w], 'jet bridge');
      }
      c.P.quad(q(0, tall, w), q(e, tall, w), q(e, tall, -w), q(0, tall, -w), 0xc4c2da); c.P.quad(q(0, -0.35, -w), q(e, -0.35, -w), q(e, -0.35, w), q(0, -0.35, w), 0x8a88a8);
      for (const [u, s] of [[0, -1], [e, 1]]) { const A = q(u, -0.35, -w), B = q(u, -0.35, w), C = q(u, tall, w), D = q(u, tall, -w); if (s > 0) c.P.quad(A, B, C, D, 0xb6b4d0); else c.P.quad(D, C, B, A, 0xb6b4d0); }
      f.surf(0, e, -w, w, (u) => up(u) + tall, 'jet bridge', { deck: true, under: tall + 0.4 });
    }
    if (bad) continue;
    // the cab at the end, on its wheels, and the round post it swings about
    const k = n - 4, ang = Math.atan2(ez - pts[k + 1], ex - pts[k]), f = new Frame(c, ex, ez, ang, ground(ex, ez));
    f.box(c.P, -0.4, sill + 1.25, 0, 3.4, 3.5, 3.9, 0xd8daee); f.box(c.P, 1.36, sill + 1.1, 0, 0.12, 2.4, 2.4, DARK); f.surf(-2.1, 1.3, -1.95, 1.95, () => sill + 3, 'jet bridge', { deck: true, under: 3.5 });
    for (const s of [1, -1]) { f.bar(c.P, [-4.2, 0.5, s * 1.3], [-4.2, sill, s * 1.3], 0.16, STEEL); f.geo(c.P, new THREE.CylinderGeometry(0.55, 0.55, 0.4, 12).rotateX(Math.PI / 2), 0x2c2840, -4.2, 0.55, s * 1.3); f.solid(-4.2, s * 1.3, 0.4, 0.3, 1.1, 'jet bridge leg'); }
    f.box(c.P, -4.2, 0.62, 0, 0.5, 0.3, 2.4, HIVIS);
    const o = new Frame(c, pts[0], pts[1], ang, y0); if (world.groundAt(pts[0], pts[1], y0 + 0.4) < y0 + 1) { o.geo(c.P, new THREE.CylinderGeometry(0.55, 0.65, 4.2, 10), 0xb6b4d0, 0, 2, 0); o.solid(0, 0, 0.55, 0.55, 4, 'jet bridge leg'); }
    count('jet bridges');
  }
  yield;

  // ---- what stands about a plane being got ready: steps, a belt up to the hold, carts, fuel, cones
  const bare = (f: Frame, u: number, v: number, hu: number, hv: number) => { for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) { const p = f.p(u + x * hu, 0, v + y * hv); if (!inside(p.x, p.z, 4) || world.groundAt(p.x, p.z) - ground(p.x, p.z) > 0.2 || !isNaN(world.waterAt(p.x, p.z))) return false; } return true; };
  const wheels = (f: Frame, us: number[], v: number, r: number) => { for (const u of us) for (const s of [1, -1]) f.geo(c.D, new THREE.CylinderGeometry(r, r, 0.24, 9).rotateX(Math.PI / 2), 0x2c2840, u, r, s * v); };
  const tug = (f: Frame, hex: number) => { f.box(c.D, 0, 0.62, 0, 2.6, 0.62, 1.5, hex); f.box(c.D, -0.55, 1.25, 0, 0.9, 0.7, 1.3, 0xeef0fa); f.box(c.D, -0.55, 1.68, 0, 1.1, 0.14, 1.44, hex); wheels(f, [-0.8, 0.8], 0.7, 0.34); f.solid(0, 0, 1.3, 0.75, 1, 'airport tug'); };
  const cart = (f: Frame, k: number) => { f.box(c.D, 0, 0.5, 0, 2.5, 0.16, 1.4, 0x6a6888); f.box(c.D, 0, 1.75, 0, 2.5, 0.1, 1.5, HIVIS); for (const u of [-1.2, 1.2]) for (const v of [-0.65, 0.65]) f.bar(c.D, [u, 0.5, v], [u, 1.72, v], 0.04, STEEL, 4); for (let i = 0; i < 5; i++) f.box(c.D, -0.9 + i * 0.45, 0.78 + (i % 2) * 0.16, (i % 3 - 1) * 0.3, 0.42, 0.42 + (i % 2) * 0.24, 0.62, LIVERIES[(k * 3 + i) % LIVERIES.length]); wheels(f, [-0.8, 0.8], 0.6, 0.24); f.solid(0, 0, 1.25, 0.72, 1.8, 'baggage cart'); };
  let n = 0;
  for (const { f, kind } of frames) {
    const st = planeStock(kind), S = st.span / 2; n++;
    if (kind === 'light') { for (const s of [1, -1]) if (n % 2) f.geo(c.D, new THREE.BoxGeometry(0.5, 0.2, 0.25), HIVIS, 0.1, 0.1, s * 1.2); continue; }
    for (const [u, v] of [[st.tip[2] - 1.5, S], [st.tip[2] - 1.5, -S], [st.len / 2 + 1.5, 0], [-st.len / 2 - 1.5, 0]] as const) { f.geo(c.D, new THREE.ConeGeometry(0.2, 0.62, 8), 0xff7a2e, u, 0.31, v); f.box(c.D, u, 0.03, v, 0.46, 0.06, 0.46, 0xff7a2e); }
    // the belt loader: straight up on to the wing, from behind (the way up for a skater, and why it's there)
    const w = st.wings[kind === 'prop' ? 0 : 0], side = n % 2 ? 1 : -1, x = Math.max(st.r + 1.7, w.x0 + 1.2), k = (x - w.x0) / (w.x1 - w.x0), top = w.y0 + (w.y1 - w.y0) * k, bu = w.b0 + (w.b1 - w.b0) * k + 0.3, len = Math.max(6.5, top * 2.7);
    if (kind !== 'prop' && bare(f, bu - len / 2 - 0.4, side * x, len / 2, 1)) {
      const g = f.sub(bu - len, side * x), h = (u: number) => (top * clamp(u, 0, len)) / len;
      g.sheet(c.P, g.p(0, 0.05, -0.8), g.p(0, 0.05, 0.8), g.p(len, top, 0.8), g.p(len, top, -0.8), 0x4a4668, 0x8a88a8);
      for (const s of [1, -1]) { g.bar(c.P, [0, 0.12, s * 0.85], [len, top + 0.08, s * 0.85], 0.09, HIVIS); g.rail([0.2, 0.24, s * 0.85], [len, top + 0.2, s * 0.85], 'belt loader'); }
      g.box(c.D, len * 0.52, 0.55, 0, len * 0.5, 0.5, 1.5, 0xeef0fa); wheels(g, [len * 0.36, len * 0.68], 0.72, 0.36);
      g.surf(0, len + 0.5, -0.95, 0.95, (u) => h(u), 'belt loader', { deck: true, under: 0.4 });
      if (bare(g, -3, 0, 2, 1)) { for (let i = 0; i < 2 + (n % 2); i++) if (bare(g, -4 - i * 2.9, 1.9, 1.3, 0.8)) cart(g.sub(-4 - i * 2.9, 1.9), n + i); }
      count('belt loaders');
    }
    // steps to the front door, if there's no bridge at it
    const dv = -(st.r + 0.1);
    if (!docked.some((q) => Math.hypot(q[0] - f.x, q[1] - f.z) < 1)) {
      const h = Math.max(0.9, st.door.h - 0.1), run = h * 1.7;
      if (kind !== 'biz' && bare(f, st.door.z, dv - run / 2 - 1.7, 0.8, run / 2 + 1.2)) {
        const g = f.sub(st.door.z, dv - 0.05, -Math.PI / 2); // (u: out from the door)
        g.box(c.P, 0.7, h - 0.06, 0, 1.6, 0.12, 1.7, 0xeef0fa); const m = Math.round(h / 0.24); for (let i = 0; i < m; i++) { const t = (i + 0.5) / m; g.box(c.D, 1.5 + run * t, h * (1 - t) - 0.05, 0, run / m + 0.05, 0.1, 1.5, i % 2 ? 0xc4c2da : 0xeef0fa); }
        for (const s of [1, -1]) { g.bar(c.P, [1.5, h - 0.2, s * 0.8], [1.5 + run, -0.05, s * 0.8], 0.1, LIVERIES[n % LIVERIES.length], 4); g.bareRail([1.5, h + 0.9, s * 0.8], [1.5 + run, 0.9, s * 0.8], 'air stairs', STEEL, false); for (const t of [0, 0.5, 1]) g.bar(c.D, [1.5 + run * t, h * (1 - t), s * 0.8], [1.5 + run * t, h * (1 - t) + 0.9, s * 0.8], 0.035, STEEL, 4); }
        g.box(c.D, 1.3 + run * 0.3, h * 0.3, 0, 1.6, h * 0.5, 1.2, STEEL); wheels(g, [1.2, 1 + run * 0.7], 0.66, 0.3);
        g.surf(-0.1, 1.5 + run, -0.85, 0.85, (u) => (u < 1.5 ? h : h * (1 - (u - 1.5) / run)), 'air stairs', { deck: true, under: 0.5 });
        if (n % 3) for (let i = 0; i < 3; i++) { const t = 0.18 + i * 0.3, p = g.p(1.5 + run * t, h * (1 - t), 0.2); c.crew.still('stand', n + i, p, Math.atan2(-g.c, -g.s) , (q) => [0, Math.sin(q * 0.8 + i) * 0.2], true); }
      }
    }
    // a tug at the nose; a fuel truck under a wing; a few people seeing to it all
    if (n % 3 !== 1 && bare(f, st.len / 2 + 3, 0.4, 1.5, 0.9)) { tug(f.sub(st.len / 2 + 3, 0.4, Math.PI), LIVERIES[(n * 7) % LIVERIES.length]); f.bar(c.D, [st.nose + 0.3, 0.45, 0], [st.len / 2 + 1.7, 0.6, 0.4], 0.06, HIVIS, 5); }
    if (n % 2 && kind !== 'biz' && bare(f, st.wings[0].f0 + 4, -side * (S * 0.62), 4.2, 1.5)) {
      const g = f.sub(st.wings[0].f0 + 4, -side * S * 0.62); g.geo(c.P, new THREE.CapsuleGeometry(1.05, 4.2, 4, 12).rotateZ(Math.PI / 2), 0xeef0fa, -0.7, 1.95, 0); g.box(c.P, -0.6, 0.78, 0, 7.4, 0.3, 1.9, DARK); g.box(c.P, 3, 1.6, 0, 1.5, 1.6, 2, LIVERIES[(n * 3) % LIVERIES.length]); g.box(c.P, 3.35, 1.95, 0, 0.9, 0.7, 2.04, GLASSY); g.box(c.D, -0.7, 1.95, 0, 4.4, 0.34, 2.14, HIVIS); wheels(g, [-3, -1.9, 2.9], 0.9, 0.48);
      g.surf(-3.9, 3.8, -1.05, 1.05, (u) => (u > 2.2 ? 2.4 : 3), 'fuel truck'); count('fuel trucks');
    }
    for (let i = 0; i < 1 + (n % 3); i++) { const p = f.p(st.len * (0.5 - 0.3 * i) + 2, 0, (i % 2 ? 1 : -1) * (st.r + 3 + i)); if (world.groundAt(p.x, p.z) - ground(p.x, p.z) < 0.1 && inside(p.x, p.z)) { p.y = ground(p.x, p.z); c.crew.still('stand', n + i * 2 + 1, p, rnd() * TAU, (q) => [0, Math.sin(q * 0.5 + i * 2) * 0.5], true); } }
  }
  yield;

  // ---- the tower
  for (const t of a.towers.slice(0, 3)) {
    if (!inside(t.x, t.z, 8)) continue;
    const y = ground(t.x, t.z), on = world.groundAt(t.x, t.z) - y, H = Math.max(t.h || (large ? 48 : longest > 1500 ? 30 : 16), on + 9), r = clamp(t.r, 2.2, 5.5), f = new Frame(c, t.x, t.z, seed % 6, y), cyl = (r0: number, r1: number, h: number, u: number, hex: number, seg = 10) => f.geo(c.P, new THREE.CylinderGeometry(r1, r0, h, seg), hex, 0, u, 0);
    const cab = clamp(r * 1.25, 3.4, 6), h0 = H - 6.4;
    cyl(r, r * 0.72, h0 + 1, h0 / 2 - 0.5, 0xeeeaf6); for (let k = 0; k < 4; k++) { const q = (k / 4) * TAU + 0.4; c.P.bar(f.p(Math.cos(q) * r * 1.02, 2, Math.sin(q) * r * 1.02), f.p(Math.cos(q) * r * 0.76, h0, Math.sin(q) * r * 0.76), 0.16, 0xb6b4d0, 4); }
    for (let h = 8; h < h0 - 5; h += 7) cyl(r * (1 - 0.28 * h / h0) + 0.03, r * (1 - 0.28 * h / h0) + 0.03, 0.9, h, GLASSY);
    cyl(r * 0.74, cab * 0.96, 1.6, h0 + 0.8, 0xc4c2da); cyl(cab + 1, cab + 1, 0.3, h0 + 1.75, 0xeef0fa, 12); cyl(cab * 0.86, cab * 1.08, 2.5, h0 + 3.1, GLASSY, 8); cyl(cab * 1.2, cab * 1.2, 0.35, h0 + 4.5, 0xeef0fa, 8); cyl(cab * 0.5, cab * 0.4, 0.9, h0 + 5.1, 0xb6b4d0, 8);
    for (let k = 0; k < 8; k++) { const q = (k / 8) * TAU + TAU / 16 * 0; c.P.bar(f.p(Math.sin(q) * cab * 0.87, h0 + 1.9, Math.cos(q) * cab * 0.87), f.p(Math.sin(q) * cab * 1.09, h0 + 4.35, Math.cos(q) * cab * 1.09), 0.09, 0xeef0fa, 4); }
    c.P.bar(f.p(0, h0 + 5.4, 0), f.p(0, h0 + 9, 0), 0.08, STEEL); c.G.geo(new THREE.IcosahedronGeometry(0.3, 1), 0xff4f5a, new THREE.Matrix4().setPosition(f.p(0, h0 + 9.1, 0)));
    f.surf(-r, r, -r, r, (u, v) => (u * u + v * v < r * r ? h0 : -Infinity), 'control tower'); f.surf(-cab - 1, cab + 1, -cab - 1, cab + 1, (u, v) => { const d = Math.hypot(u, v); return d < cab ? h0 + 4.7 : d < cab + 1 ? h0 + 1.9 : -Infinity; }, 'control tower', { deck: true, under: 3 });
    count('control towers');
  }
  // hangars get their great doors, on the side the planes come from
  md.buildings.forEach((b, i) => {
    if (b.kind !== 'hangar' || b.part || b.area < 150 || !(infos[i]?.height > 3)) return;
    const o = b.outer; let best = -1, at = 0;
    for (let e = 0; e < o.length; e += 2) { const j = (e + 2) % o.length, l = Math.hypot(o[j] - o[e], o[j + 1] - o[e + 1]); if (l < 10) continue; const nx = (o[j + 1] - o[e + 1]) / l, nz = -(o[j] - o[e]) / l, s = pointInRing((o[e] + o[j]) / 2 + nx, (o[e + 1] + o[j + 1]) / 2 + nz, o) ? -1 : 1, mx = (o[e] + o[j]) / 2, mz = (o[e + 1] + o[j + 1]) / 2, near = [12, 30, 55].reduce((q, d) => q + (onField(a, mx + nx * s * d, mz + nz * s * d) ? 1 : 0), 0), k = near * 40 + l; if (near && k > best) { best = k; at = e; } }
    if (best < 0) return;
    const j = (at + 2) % o.length, l = Math.hypot(o[j] - o[at], o[j + 1] - o[at + 1]), nx = (o[j + 1] - o[at + 1]) / l, nz = -(o[j] - o[at]) / l, s = pointInRing((o[at] + o[j]) / 2 + nx, (o[at + 1] + o[j + 1]) / 2 + nz, o) ? -1 : 1, y = Math.min(ground(o[at], o[at + 1]), ground(o[j], o[j + 1])), H = Math.min(infos[i].height * 0.74, l * 0.42, 17), m = Math.max(3, Math.round(l / 6)), w = (l * 0.86) / m;
    const p = (u: number, h: number, d: number) => new THREE.Vector3(o[at] + ((o[j] - o[at]) * u) / l + nx * s * d, y + h, o[at + 1] + ((o[j + 1] - o[at + 1]) * u) / l + nz * s * d), q = (u0: number, u1: number, h0: number, h1: number, d: number, hex: number) => { const A = p(u0, h0, d), B = p(u1, h0, d), C = p(u1, h1, d), D = p(u0, h1, d); c.P.quad(A, B, C, D, hex); c.P.quad(D, C, B, A, hex); };
    q(l * 0.05, l * 0.95, -0.4, H + 0.5, 0.05, 0x6a6888); for (let k = 0; k < m; k++) { const u = l * 0.07 + k * w; q(u + 0.08, u + w - 0.08, 0, H, k % 2 ? 0.2 : 0.12, k % 2 ? 0xdfe0f0 : 0xc9cbe2); q(u + w * 0.2, u + w * 0.8, H * 0.68, H * 0.82, k % 2 ? 0.23 : 0.15, GLASSY); }
    count('hangars');
  });
  yield;

  // ---- windsocks, blown the way that says which runway end is in use
  const blow = ops[0] ? [-ops[0].ux, -ops[0].uz] : [1, 0];
  const socks = a.socks.slice(0, 6); if (!socks.length) for (const o of ops.filter((q) => q.r.here).slice(0, 2)) { const d = clamp(o.set + 260, o.s0 + 40, o.s1 - 40), v = o.r.width / 2 + 28; for (const s of [1, -1]) { const x = o.x + o.ux * d - o.uz * v * s, z = o.z + o.uz * d + o.ux * v * s; if (inside(x, z) && !onField(a, x, z, 3) && world.groundAt(x, z) - ground(x, z) < 0.1 && isNaN(world.waterAt(x, z))) { socks.push([x, z]); break; } } }
  for (const [x, z] of socks) {
    const y = ground(x, z), at = new THREE.Vector3(x, y + 6, z), d = new THREE.Vector3(-blow[0] * 0 + blow[0], -0.12, blow[1]).normalize(); if (world.groundAt(x, z) - y > 0.3) continue;
    c.P.bar(new THREE.Vector3(x, y - 0.4, z), new THREE.Vector3(x, y + 6.2, z), 0.09, 0xeef0fa, 6); for (let i = 0; i < 5; i++) c.P.bar(at.clone().addScaledVector(d, 0.2 + i * 0.75), at.clone().addScaledVector(d, 0.2 + (i + 1) * 0.75), 0.52 - i * 0.065, i % 2 ? 0xfff6e0 : 0xff6a2e, 9, 0.52 - (i + 1) * 0.065);
    world.add(new Frame(c, x, z, 0, y).solid(0, 0, 0.14, 0.14, 6, 'windsock')); count('windsocks');
  }
  // ---- lights: edges white, ends green and red, taxiways blue; the approach's; the four that say you're on the slope
  const far: number[] = [], tint: number[] = [], _c = new THREE.Color(), glow = (x: number, z: number, hex: number, h = 0.32, r = 0.17) => { if (!inside(x, z, 2) || !isNaN(world.waterAt(x, z)) || world.groundAt(x, z) - ground(x, z) > 0.3) return; const y = ground(x, z); c.D.bar(new THREE.Vector3(x, y - 0.05, z), new THREE.Vector3(x, y + h - 0.08, z), 0.05, HIVIS, 4); c.G.geo(new THREE.IcosahedronGeometry(r, 0), hex, new THREE.Matrix4().setPosition(x, y + h, z)); far.push(x, y + h, z); _c.set(hex); tint.push(_c.r, _c.g, _c.b); };
  for (const o of ops) {
    const r = o.r; if (!r.here || r.soft) continue; const P = (s: number, v: number): [number, number] => [o.x + o.ux * s - o.uz * v, o.z + o.uz * s + o.ux * v], hw = r.width / 2 + 1.6;
    for (let s = 60 * Math.ceil(Math.max(30, o.s0) / 60); s < Math.min(o.len - 30, o.s1); s += 60) for (const v of [hw, -hw]) { const [x, z] = P(s, v); if (!a.taxiways.some((t) => { for (let i = 0; i + 3 < t.pts.length; i += 2) if (segDist(x, z, t.pts[i], t.pts[i + 1], t.pts[i + 2], t.pts[i + 3])[0] < t.width / 2 + 1) return true; return false; })) glow(x, z, 0xfff4c8); }
    for (let v = -hw; v <= hw; v += 3.2) { glow(...P(o.set > 30 ? o.set - 2 : -2, v), 0x4dff9a, 0.2, 0.14); glow(...P(o.len + 2, v), 0xff4f5a, 0.2, 0.14); }
    if (o.len > 1100) {
      for (let d = 60; d <= 420; d += 60) { const w = d === 300 ? 11 : 3; for (let v = -w; v <= w; v += w / 3) { const [x, z] = P(o.set > 30 && d < o.set ? -1e4 : -d, v); if (!onField(a, x, z, 1) && roads.clearance(x, z) > 1) glow(x, z, 0xfff4c8, 0.6); } }
      for (let i = 0; i < 4; i++) { const [x, z] = P(o.set + (o.len > 2300 ? 400 : 300), hw + 13 + i * 5); if (!inside(x, z) || onField(a, x, z, 1) || world.groundAt(x, z) - ground(x, z) > 0.2) continue; const f = new Frame(c, x, z, Math.atan2(o.uz, o.ux), ground(x, z)); f.box(c.P, 0, 0.55, 0, 1.1, 0.5, 1.3, HIVIS); f.box(c.G, -0.57, 0.55, 0, 0.06, 0.3, 1.05, i > 1 ? 0xff3a4a : 0xffffff); f.solid(0, 0, 0.6, 0.7, 0.8, 'approach light'); }
    }
  }
  if (paved) { let k = 0; for (const l of legs) { if (l.bare || l.w < 12) continue; let d = 20; for (let i = 0; i + 3 < l.pts.length && k < 420; i += 2) { const dx = l.pts[i + 2] - l.pts[i], dz = l.pts[i + 3] - l.pts[i + 1], L = Math.hypot(dx, dz) || 1; for (; d < L; d += 40) for (const v of [l.w / 2 + 1.4, -l.w / 2 - 1.4]) { const x = l.pts[i] + (dx * d - dz * v) / L, z = l.pts[i + 1] + (dz * d + dx * v) / L; if (!onField(a, x, z, 0.6)) { glow(x, z, 0x5a9cff, 0.3, 0.15); k++; } } d -= L; } } }
  yield;
  const boards = signBoards(c, holds.map((h) => ({ ...h, text: `${h.r.na}-${h.r.nb}` })), (x, z) => inside(x, z) && world.groundAt(x, z) - ground(x, z) < 0.2 && !onField(a, x, z, 0.5)); if (boards) small.add(boards);

  // nothing else is put down where the planes go
  if (hasField(a)) { const on = zone(a, half, 4, 6, 6); world.add({ minX: -half, maxX: half, minZ: -half, maxZ: half, name: 'airfield', soft: true, height: (x, z) => (on(x, z) ? world.terrainAt(x, z) + 1 : -Infinity) } as Surface); }
  // (after dark they're to be seen from the far end, so never smaller than a few dots)
  const shine = new THREE.PointsMaterial({ size: 3.2, vertexColors: true, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }); let stars: THREE.Points | null = null;
  shine.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <logdepthbuf_vertex>', 'gl_PointSize = clamp( gl_PointSize, 7.0, 70.0 );\n#include <logdepthbuf_vertex>'); s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n float gd = length( gl_PointCoord - 0.5 ) * 2.0; diffuseColor.a *= gd < 0.4 ? 1.0 : 0.55 * max( 0.0, 1.0 - gd );'); };
  if (far.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(far, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3)); stars = new THREE.Points(g, shine); stars.name = 'runway lights'; stars.visible = false; stars.frustumCulled = false; group.add(stars); }
  const mat = toon(0xffffff, { vertexColors: true }), lamp = new THREE.MeshBasicMaterial({ vertexColors: true });
  for (const m of c.P.build(mat)) big.add(m); for (const m of c.D.build(mat, true)) small.add(m); for (const m of c.G.build(lamp)) { m.userData.detail = false; big.add(m); }
  c.crew.build(mat); group.add(c.crew.group); lamp.color.setScalar(0.85);
  if (here.length) c.counts.runways = here.length;
  return { group, big, small, movers: c.crew.movers, parked, slots, taxi, ops, counts: c.counts, update(dt, who) { c.crew.update(dt, who); }, setNight(k) { c.crew.setNight(k); lamp.color.setScalar(0.85 + 0.9 * k); shine.opacity = k; if (stars) stars.visible = k > 0.05; } };
}
const FITS: Record<PlaneKind, 1> = { light: 1, biz: 1, prop: 1, regional: 1, jet: 1, wide: 1, jumbo: 1 };
const ringOf = (x: number, z: number, r: number, n = 28): Pts => { const o: Pts = []; for (let i = 0; i < n; i++) o.push(x + Math.cos((i / n) * TAU) * r, z + Math.sin((i / n) * TAU) * r); return o; };

/** red boards beside the holding lines, with the runway's numbers on */
function signBoards(c: Ctx, at: { x: number; z: number; dx: number; dz: number; w: number; text: string }[], ok: (x: number, z: number) => boolean): THREE.Mesh | null {
  const texts = [...new Set(at.map((q) => q.text))].slice(0, 16); if (!texts.length) return null;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64 * texts.length; const g = cv.getContext('2d')!;
  texts.forEach((t, i) => { g.fillStyle = '#e8303e'; g.fillRect(0, i * 64, 256, 64); g.strokeStyle = '#fffbe8'; g.lineWidth = 4; g.strokeRect(5, i * 64 + 5, 246, 54); g.fillStyle = '#fffbe8'; g.font = '38px "Rubik Mono One", "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, 128, i * 64 + 34, 226); });
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; const pos: number[] = [], uv: number[] = [], ix: number[] = [];
  for (const q of at) {
    const i = texts.indexOf(q.text); if (i < 0) continue; const v = q.w / 2 + 5, x = q.x - q.dz * -v, z = q.z + q.dx * -v; if (!ok(x, z)) continue;
    const y = c.world.terrainAt(x, z), f = new Frame(c, x, z, Math.atan2(q.dz, q.dx), y); f.box(c.D, 0, 0.8, 0, 0.3, 1, 3.7, DARK); for (const s of [1, -1]) f.bar(c.D, [0, -0.1, s * 1.3], [0, 0.4, s * 1.3], 0.07, STEEL, 4); f.solid(0, 0, 0.2, 1.85, 1.3, 'runway sign');
    // (read by whoever is about to go on)
    for (const s of [-1, 1]) { const b = pos.length / 3, u = s * 0.17; for (const [vv, h] of [[-1.75 * s, 0.35], [1.75 * s, 0.35], [1.75 * s, 1.25], [-1.75 * s, 1.25]]) { const p = f.p(u, h, vv); pos.push(p.x, p.y, p.z); } const v0 = 1 - (i + 1) / texts.length, v1 = 1 - i / texts.length; uv.push(1, v0, 0, v0, 0, v1, 1, v1); ix.push(b, b + 2, b + 1, b, b + 3, b + 2); }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(ix); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex })); m.name = 'runway signs'; return m;
}
