import * as THREE from 'three';
import { uploadUsed } from '../render/instdirty';
import { toon } from '../render/toon';
import { View } from '../render/view';
import { clamp, damp, mulberry32, wrapAngle } from '../core/math';
import type { MapData } from '../geo/mapdata';
import type { Pts } from '../geo/geom';
import type { Pose, Surface, World } from '../world/collision';
import type { Field, Slot } from '../world/airport';
import type { Actor, Session } from '../game/session';
import { runs, type Ops } from './taxi';
import { LIVERIES, planeStock, planeTop, type PlaneKind, type PlaneStock } from './planekit';

// Planes on the move. At an airport they come down the slope, touch down, brake, turn off and taxi to
// a stand; others are pushed back, taxi out, wait their turn and take off. Where the runway runs off
// the square they roll out over its edge. In a square that only lies in line with one, they pass over
// on their way down or up, as low as they would really be there. And anywhere at all there's the odd
// small plane, and an airliner drawing its trails high up.

/** a line to follow on the ground: corners rounded, evenly spaced points, how fast each can be taken */
class Track {
  readonly x: number[] = []; readonly z: number[] = []; readonly len: number; readonly v: number[] = [];
  constructor(p: Pts, round = 20) {
    let q = p.slice();
    for (let pass = 0; pass < 4; pass++) {
      const o: Pts = [q[0], q[1]];
      for (let i = 2; i + 3 < q.length; i += 2) {
        const [ax, az, bx, bz, cx, cz] = [q[i - 2], q[i - 1], q[i], q[i + 1], q[i + 2], q[i + 3]], la = Math.hypot(bx - ax, bz - az), lc = Math.hypot(cx - bx, cz - bz);
        if (la < 0.4 || lc < 0.4) continue;
        const ka = Math.min(0.3, (round / (pass + 1)) / la), kc = Math.min(0.3, (round / (pass + 1)) / lc); o.push(bx + (ax - bx) * ka, bz + (az - bz) * ka, bx + (cx - bx) * kc, bz + (cz - bz) * kc);
      }
      o.push(q[q.length - 2], q[q.length - 1]); q = o;
    }
    const S = 2; let left = 0; this.x.push(q[0]); this.z.push(q[1]);
    for (let i = 2; i < q.length; i += 2) { const dx = q[i] - q[i - 2], dz = q[i + 1] - q[i - 1], l = Math.hypot(dx, dz); if (l < 1e-6) continue; let d = S - left; for (; d <= l; d += S) { this.x.push(q[i - 2] + (dx * d) / l); this.z.push(q[i - 1] + (dz * d) / l); } left = l - (d - S); }
    this.len = (this.x.length - 1) * S;
    for (let i = 0; i < this.x.length; i++) { const a = Math.max(0, i - 4), b = Math.min(this.x.length - 1, i + 4), m = i, t = b - a < 4 ? 0 : Math.abs(wrapAngle(Math.atan2(this.x[b] - this.x[m], this.z[b] - this.z[m]) - Math.atan2(this.x[m] - this.x[a], this.z[m] - this.z[a]))); this.v.push(isFinite(t) ? clamp(9 - t * 11, 3.4, 60) : 9); }
  }
  /** (past either end it runs straight on) */
  at(s: number, o: [number, number]) { const n = this.x.length, u = s / 2, i = clamp(Math.floor(u), 0, Math.max(0, n - 2)), t = u - i, j = Math.min(n - 1, i + 1); o[0] = this.x[i] + (this.x[j] - this.x[i]) * t; o[1] = this.z[i] + (this.z[j] - this.z[i]) * t; return o; }
}

type Phase = 'stand' | 'push' | 'taxi' | 'pivot' | 'line' | 'roll' | 'climb' | 'approach' | 'over';
interface Plane {
  st: PlaneStock; colour: THREE.Color; pose: Pose; pitch: number; bank: number; v: number; phase: Phase; thrust: number;
  /** wheels on something solid; nose wheel's place along the track, or its place along the runway */
  down: boolean; s: number; track: Track | null; then: (() => void) | null;
  op: Ops | null; slot: Slot | null; wait: number; aim: number; touch: number; slope: number; lift: number; stuck: number; ghost: number;
  /** its way over the ground from the runway to the stand, or the other way: kept clear of others' */
  plan: Track | null; gates: { s: number; end: number; o: Ops }[]; clear: { o: Ops; end: number } | null;
  /** put on a new line: how far off it still is, eased away */
  off: [number, number, number] | null; join: boolean;
  tops: (Surface & { set(): void })[]; spin: number; blown: number; cruise: number;
}
/** its outline on the ground, all of a piece */
function shade(st: PlaneStock): THREE.BufferGeometry {
  // (the wing in its two stretches, then the tailplane)
  const [w, v, t] = st.wings, h = st.len / 2, half: [number, number][] = [[0, h], [st.r * 0.75, h - st.r * 1.4], [st.r, Math.min(w.f0, h - st.r * 2)], [w.x1, w.f1], [v.x1, v.f1], [v.x1, v.b1], [w.x1, w.b1], [st.r, w.b0], [st.r * 0.6, Math.min(t.f0, w.b0 - 0.5)], [t.x1, t.f1], [t.x1, t.b1], [st.r * 0.2, Math.max(t.b0, -h + 0.3)], [0, -h]];
  const s = new THREE.Shape([...half, ...half.slice(1, -1).reverse().map(([x, z]) => [-x, z] as [number, number])].map(([x, z]) => new THREE.Vector2(x, z))), g = new THREE.ShapeGeometry(s), p = g.getAttribute('position') as THREE.BufferAttribute, ix = g.index!;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i), 0, p.getY(i)); for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i + 1); ix.setX(i + 1, ix.getX(i + 2)); ix.setX(i + 2, a); } g.computeVertexNormals(); g.computeBoundingSphere(); return g;
}
interface Fleet { st: PlaneStock; parts: { m: THREE.InstancedMesh; cut: boolean; what: 'body' | 'glass' | 'gear' | 'prop' }[]; shade: THREE.InstancedMesh; s: number; n: number; k: number }
/** an airliner far overhead, and the trails behind it */
interface High { x: number; z: number; yaw: number; s: number; y: number; group: THREE.Group; on: boolean }

const FAR = 3300, UP = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4(), _w = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _p = new THREE.Vector3(), _d = new THREE.Vector3(), _1 = new THREE.Vector3(1, 1, 1), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _c = new THREE.Color();
const A: [number, number] = [0, 0], B: [number, number] = [0, 0];

export class Flights implements Actor {
  readonly group = new THREE.Group();
  readonly planes: Plane[] = [];
  /** seconds till the next movement at each runway */
  private due = new Map<Ops, number>();
  private fleet = new Map<PlaneKind, Fleet>();
  private glass = toon(0x33406e, { detail: false, rim: 0.5, emissive: 0xffd98a, emissiveIntensity: 0 }).clone();
  private lights!: THREE.InstancedMesh;
  private high: High[] = []; private nextHigh: number; private nextStray: number; private nextGround = 6;
  private view = new View(); private rnd: () => number; private t = 0; private night = 0; private top: number;
  private slots: Slot[]; private kinds = new Map<Ops, PlaneKind[]>(); private level: number;

  constructor(md: MapData, private world: World, private field: Field, seed: number) {
    this.group.name = 'planes'; this.rnd = mulberry32(seed);
    this.slots = field.slots.map((s) => ({ ...s }));
    // how high the square stands, and what's tallest in it
    { const h: number[] = []; for (let i = 0; i < 81; i++) h.push(world.terrainAt(((i % 9) / 8 - 0.5) * md.half * 1.8, (((i / 9) | 0) / 8 - 0.5) * md.half * 1.8)); h.sort((a, b) => a - b); this.level = h[40]; this.top = h[80]; }
    for (const b of md.buildings) if (b.height > 40) this.top = Math.max(this.top, world.terrainAt(b.outer[0], b.outer[1]) + b.height); for (const s of md.structures) this.top = Math.max(this.top, world.terrainAt(s.x, s.z) + s.height);
    // who uses each runway
    const want = new Set<PlaneKind>(['light', 'prop', 'jet']);
    for (const o of field.ops) {
      if (!o.r.here && !this.inLine(o)) continue;
      const r = o.r, len = o.len, big: PlaneKind[] = r.large ? ['jet', 'jet', 'jet', 'regional', 'wide', 'wide', 'jumbo'] : r.busy ? ['regional', 'jet', 'prop', 'prop', 'biz'] : ['light', 'light', 'biz', 'prop'];
      const k = (r.soft ? ['light'] as PlaneKind[] : big).filter((p) => planeStock(p).need <= len * 1.05); this.kinds.set(o, k.length ? k : ['light']); for (const p of this.kinds.get(o)!) want.add(p);
      this.due.set(o, 0);
    }
    for (const p of field.parked) want.add(p.kind); for (const s of this.slots) want.add(s.kind);
    const mat = toon(0xffffff, { vertexColors: true, detail: false, paintMask: true, rim: 0.25, bands: 3 }), h = md.half - 0.15;
    const walls = [new THREE.Plane(new THREE.Vector3(1, 0, 0), h), new THREE.Plane(new THREE.Vector3(-1, 0, 0), h), new THREE.Plane(new THREE.Vector3(0, 0, 1), h), new THREE.Plane(new THREE.Vector3(0, 0, -1), h)], cut = (m: THREE.Material) => { const c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; c.clippingPlanes = walls; c.side = THREE.DoubleSide; return c; };
    const dusk = new THREE.MeshBasicMaterial({ color: 0x1a0b40, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const matC = cut(mat), glassC = this.glassC = cut(this.glass) as THREE.MeshToonMaterial;
    for (const kind of want) {
      const st = planeStock(kind), n = field.parked.filter((p) => p.kind === kind).length + 10, sh = new THREE.InstancedMesh(shade(st), dusk, n), f: Fleet = { st, parts: [], shade: sh, s: 0, n: 0, k: 0 }; sh.name = `plane ${kind} shadow`; sh.frustumCulled = false; sh.count = 0; sh.visible = false; sh.renderOrder = 1; this.group.add(sh);
      const add = (g: THREE.BufferGeometry, m: THREE.Material, what: Fleet['parts'][0]['what'], c: boolean, num: number) => { const i = new THREE.InstancedMesh(g, m, num); i.name = `plane ${kind} ${what}`; i.frustumCulled = false; i.count = 0; i.visible = false; if (what !== 'glass') for (let k = 0; k < num; k++) i.setColorAt(k, _c.set(0xffffff)); this.group.add(i); f.parts.push({ m: i, cut: c, what }); };
      for (const c of [false, true]) { const num = c ? 8 : n; add(st.body, c ? matC : mat, 'body', c, num); add(st.glass, c ? glassC : this.glass, 'glass', c, num); add(st.gear, c ? matC : mat, 'gear', c, num); if (st.prop) add(st.prop.geo, c ? matC : mat, 'prop', c, num * st.prop.at.length); }
      this.fleet.set(kind, f);
    }
    this.lights = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ fog: false }), 16 * 6); this.lights.name = 'plane lights'; this.lights.frustumCulled = false; this.lights.count = 0; this.lights.visible = false; this.lights.setColorAt(0, _c.set(0xffffff)); this.group.add(this.lights);
    for (let i = 0; i < 2; i++) this.high.push(this.trail());
    this.nextHigh = 12 + this.rnd() * 30; this.nextStray = 40 + this.rnd() * 60;
    // those between flights
    for (const s of this.slots) if (s.full) { const p = this.make(s.kind, null); p.slot = s; p.phase = 'stand'; p.wait = 14 + this.rnd() * 60; this.park(p, s); }
    // (somebody is already on the way in when you arrive)
    let k = 0; for (const o of this.due.keys()) this.due.set(o, 1 + k++ * 14 + this.rnd() * 6);
  }
  private glassC: THREE.MeshToonMaterial;

  setNight(k: number) { this.night = k; (this.glass as THREE.MeshToonMaterial).emissiveIntensity = this.glassC.emissiveIntensity = k * 0.95; }

  /** does this runway's traffic pass over the square, low enough to be worth seeing? */
  private inLine(o: Ops) {
    const s = -(o.x * o.ux + o.z * o.uz), off = Math.abs(o.x * o.uz - o.z * o.ux);
    if (off > 1500) return false;
    return s < o.set ? o.set - s < 13000 : s > o.len * 0.5 && s - o.len < 5500;
  }

  private make(kind: PlaneKind, op: Ops | null): Plane {
    const st = planeStock(kind), pose: Pose = { x: 0, y: 0, z: 0, yaw: 0 };
    const p: Plane = { st, colour: new THREE.Color(LIVERIES[Math.floor(this.rnd() * LIVERIES.length)]), pose, pitch: 0, bank: 0, v: 0, phase: 'over', thrust: 0, down: false, s: 0, track: null, then: null, op, slot: null, wait: 0, aim: 0, touch: 0, slope: 0.056, lift: 0, stuck: 0, ghost: 0, plan: null, gates: [], clear: null, off: null, join: false, tops: [], spin: this.rnd() * 6, blown: 0, cruise: 0 };
    p.tops = [planeTop(st, pose, 'fuselage'), planeTop(st, pose, 'wing'), planeTop(st, pose, 'under')];
    this.planes.push(p); return p;
  }
  private park(p: Plane, s: Slot) { Object.assign(p.pose, { x: s.x, z: s.z, yaw: s.yaw, y: this.ground(s.x, s.z) }); p.v = 0; p.pitch = 0; p.down = true; p.thrust = 0; }
  private ground(x: number, z: number) { const h = this.world.half - 2; return this.world.terrainAt(clamp(x, -h, h), clamp(z, -h, h)); }
  private strip(o: Ops, s: number) { const q = o.r.here ? clamp(s, o.s0 + 3, o.s1 - 3) : s; return o.r.here ? this.ground(o.x + o.ux * q, o.z + o.uz * q) : this.level; }

  // ---- the runways' day
  /** is anybody on it, crossing it or about to land on it? */
  private free(o: Ops, but: Plane | null = null) {
    return !this.planes.some((p) => {
      if (p === but) return false;
      if (p.clear?.o === o && p.s < p.clear.end + p.st.len) return true;
      const on = p.op && (p.op === o || this.cross(p.op, o));
      if (on && (p.phase === 'approach' || p.phase === 'line' || p.phase === 'roll')) return true;
      if (on && p.phase === 'climb' && p.pose.y - this.level < 40) return true;
      if (!p.down || p.phase === 'stand') return false;
      const dx = p.pose.x - o.x, dz = p.pose.z - o.z, s = dx * o.ux + dz * o.uz; return s > -30 && s < o.len + 30 && Math.abs(-dx * o.uz + dz * o.ux) < o.r.width / 2 + p.st.len * 0.45;
    });
  }
  private cross(a: Ops, b: Ops) { const d = a.ux * b.uz - a.uz * b.ux; if (Math.abs(d) < 0.05) return false; const dx = b.x - a.x, dz = b.z - a.z, t = (dx * b.uz - dz * b.ux) / d, u = (dx * a.uz - dz * a.ux) / d; return t > -100 && t < a.len + 100 && u > -100 && u < b.len + 100; }

  private next(o: Ops): number {
    const every = o.r.large ? 34 : o.r.busy ? 48 : 70, kinds = this.kinds.get(o)!, pick = () => kinds[Math.floor(this.rnd() * kinds.length)];
    if (this.planes.filter((p) => p.phase !== 'stand').length >= 7) return 10;
    if (!o.r.here) { this.pass(o, pick()); return every * (0.9 + this.rnd() * 0.8); }
    if (this.queue(o)) return 9;
    if (!runs(o)) return this.free(o) && this.through(o, pick()) ? every * (1.3 + this.rnd() * 1.1) : 9;
    if (!this.free(o)) return 4;
    // out: one that's ready to go; in: to an empty stand, or down the runway and away
    const ready = this.planes.filter((p) => p.phase === 'stand' && p.wait <= 0).sort((a, b) => a.wait - b.wait)[0];
    if (ready && this.leave(ready, o)) return 22;
    const kind = pick();
    if (this.arrive(o, kind)) return every * (0.8 + this.rnd() * 0.7);
    if (this.depart(o, kind)) return every * (0.8 + this.rnd() * 0.7);
    return 12;
  }

  /** down to land */
  private arrive(o: Ops, kind0: PlaneKind): boolean {
    // where to, first: a stand it can taxi to, and where to turn off for it
    const T = this.field.taxi, nodes = T?.along.get(o.i) ?? [], at = (k: number) => (T!.x[k] - o.x) * o.ux + (T!.z[k] - o.z) * o.uz;
    let touch = Math.max(o.set + (o.len > 2300 ? 360 : o.len > 1500 ? 260 : o.len * 0.1), o.s0 > 5 ? o.s0 + 190 : 0);
    const empty = this.slots.filter((s) => !s.full && !this.planes.some((p) => p.slot === s)).sort(() => this.rnd() - 0.5);
    let slot: Slot | null = null, track: Pts | null = null, kind = kind0;
    for (const s of empty) {
      const st = planeStock(s.kind), stop = (st.v * st.v - 100) / (2 * 3), out = nodes.map((k) => ({ k, s: at(k) })).filter((q) => q.s > touch + stop && q.s < Math.min(o.len, o.s1)).sort((a, b) => a.s - b.s);
      for (const q of out) { const way = T!.route(q.k, s.node, [o.ux, o.uz], true, [Math.sin(s.yaw), Math.cos(s.yaw)]); if (!way) continue; track = [o.x + o.ux * touch, o.z + o.uz * touch, ...T!.pts(way)]; if (this.clash(track)) { track = null; continue; } slot = s; kind = s.kind; break; }
      if (slot) break;
    }
    const st = planeStock(kind), end = Math.min(o.len, o.s1);
    // (nowhere to go to: only if it can roll on out of the square, or go round again)
    const off = o.s1 < o.len - 60, again = !off && end - touch > st.need * 0.75;
    if (!slot && !off && !again) return false;
    if (!slot && off && end - touch < 260) return false;
    const p = this.make(kind, o); p.slot = slot; if (slot) slot.full = true;
    // over whatever's in the way: steeper, or else further along
    let slope = kind === 'light' ? 0.075 : 0.056; for (; slope < 0.13; slope += 0.012) if (this.clearDown(o, touch, slope, st)) break;
    if (track) p.plan = new Track(track);
    p.touch = touch; p.slope = slope; p.phase = 'approach'; p.v = st.v; p.s = touch - Math.min(FAR, 26 / slope + 1300 + this.rnd() * 500); p.thrust = 0.4;
    p.then = () => {
      p.phase = 'taxi'; p.join = true; p.down = true; p.thrust = 0.75;
      if (track) { p.track = p.plan!; p.s = 0; p.gates = this.gatesOf(p.track, o); p.then = () => this.dock(p); return; }
      // on along the runway: out over the edge, or round again
      p.track = new Track([o.x + o.ux * touch, o.z + o.uz * touch, o.x + o.ux * (end + (off ? 200 : 0)), o.z + o.uz * (end + (off ? 200 : 0))]); p.s = 0; p.cruise = off ? 34 : 0;
      if (off) p.then = () => this.gone(p); else { p.cruise = st.v * 0.72; p.then = null; p.wait = -1; }
    };
    return true;
  }
  private clearDown(o: Ops, touch: number, slope: number, st: PlaneStock) {
    const h = this.world.half - 1, y0 = this.strip(o, touch), w = st.span / 2;
    for (let s = o.s0 - 1700; s < touch - 40; s += 9) for (const v of [-w, 0, w]) { const x = o.x + o.ux * s - o.uz * v, z = o.z + o.uz * s + o.ux * v; if (Math.abs(x) > h || Math.abs(z) > h) continue; if (this.world.groundAt(x, z, 1e4) > y0 + (touch - s) * slope - 2.5 && this.world.groundAt(x, z, 1e4) - this.world.terrainAt(x, z) > 0.5) return false; }
    return true;
  }
  /** at the stand */
  private dock(p: Plane) { p.phase = 'stand'; p.thrust = 0; p.op = null; p.track = p.plan = null; p.clear = null; p.gates = []; p.v = 0; p.wait = 50 + this.rnd() * 70; }
  private gone(p: Plane) { const i = this.planes.indexOf(p); if (i >= 0) this.planes.splice(i, 1); if (p.slot) p.slot.full = false; }

  /** would it meet somebody else's way head on? */
  private clash(pts: Pts): boolean {
    const t = new Track(pts); for (const p of this.planes) { const q = p.plan; if (!q) continue; for (let i = 0; i < t.x.length; i += 8) for (let k = Math.max(0, p.track === q ? Math.floor(p.s / 2) - 20 : 0); k < q.x.length; k += 8) { if (Math.abs(t.x[i] - q.x[k]) + Math.abs(t.z[i] - q.z[k]) > 34) continue; const a = Math.min(t.x.length - 1, i + 4), b = Math.min(q.x.length - 1, k + 4), A = Math.max(0, a - 4), B = Math.max(0, b - 4); if ((t.x[a] - t.x[A]) * (q.x[b] - q.x[B]) + (t.z[a] - t.z[A]) * (q.z[b] - q.z[B]) < -20) return true; } }
    return false;
  }
  /** the runways in use that a way goes on to: it waits short of each till that's free */
  private gatesOf(t: Track, on: Ops | null = null): Plane['gates'] {
    const out: Plane['gates'] = [];
    for (const o of this.due.keys()) { if (!o.r.here) continue; let g: Plane['gates'][0] | null = null, first = o === on; for (let s = 0; s <= t.len; s += 4) { t.at(s, A); const dx = A[0] - o.x, dz = A[1] - o.z, u = dx * o.ux + dz * o.uz, near = Math.abs(-dx * o.uz + dz * o.ux) < o.r.width / 2 + 24 && u > -30 && u < o.len + 30; if (near && first) continue; if (!near) first = false; if (near && !g) out.push(g = { s, end: s, o }); if (near) g!.end = s; else g = null; } }
    return out.sort((a, b) => a.s - b.s);
  }
  /** off its stand: pushed back round the corner, or straight on out if it can; then to the runway, or off the edge of the square */
  private leave(p: Plane, o: Ops | null): boolean {
    const T = this.field.taxi, s = p.slot; if (!T || !s) return false;
    // (not while somebody's going by behind it)
    if (this.planes.some((q) => q !== p && q.down && (q.phase === 'taxi' || q.phase === 'push') && Math.hypot(q.pose.x - s.x, q.pose.z - s.z) < 150)) return false;
    const X = T.x, Z = T.z, L = 19 + p.st.len * 1.1, f: [number, number] = [Math.sin(s.yaw), Math.cos(s.yaw)], b: [number, number] = [-f[0], -f[1]];
    let way: number[] | null = null, back = true, turn = false; const tail: Pts = [];
    const go = (k: number) => { back = true; way = T.route(s.node, k, b, true, null, true); if (!way) { back = false; way = T.route(s.node, k, f, true, null, true); } if (way && way.length < 2) way = null; return !!way; };
    if (o) {
      if (p.st.need > o.len * 1.05) return false;
      const at = (k: number) => (X[k] - o.x) * o.ux + (Z[k] - o.z) * o.uz, end = Math.min(o.len, o.s1);
      for (const q of (T.along.get(o.i) ?? []).map((k) => ({ k, s: at(k) })).sort((c, d) => c.s - d.s)) {
        if (end - q.s < p.st.v ** 2 / (2 * 5.6) + 60) break;
        if (!go(q.k)) continue;
        const w = way! as number[], a = w[w.length - 2], dx = X[q.k] - X[a], dz = Z[q.k] - Z[a], l = Math.hypot(dx, dz) || 1; turn = (dx * o.ux + dz * o.uz) / l < -0.45; if (!turn) tail.push(o.x + o.ux * (q.s + 90), o.z + o.uz * (q.s + 90)); break;
      }
    } else for (const e of T.exits.slice().sort(() => this.rnd() - 0.5)) if (go(e.k)) { tail.push(X[e.k] + e.ux * (p.st.len + 30), Z[e.k] + e.uz * (p.st.len + 30)); break; }
    if (!way) return false;
    const w: number[] = way, dir = (a: number, c: number): [number, number] => { const l = Math.hypot(X[c] - X[a], Z[c] - Z[a]) || 1; return [(X[c] - X[a]) / l, (Z[c] - Z[a]) / l]; };
    const out = () => {
      p.phase = 'taxi'; p.join = true; p.track = p.plan; p.cruise = 0; p.slot!.full = false; p.slot = null; p.gates = this.gatesOf(p.track!); if (o && p.gates.length) p.gates[p.gates.length - 1].end = 1e9;
      p.then = !o ? () => this.gone(p) : () => { p.gates = []; if (turn) { p.phase = 'pivot'; p.aim = Math.atan2(o.ux, o.uz); p.then = () => this.lineUp(p, o); } else this.lineUp(p, o); };
    };
    if (!back) {
      const t: Pts = [s.x - f[0] * L, s.z - f[1] * L, ...T.pts(w), ...tail]; if (this.clash(t)) return false;
      p.plan = new Track(t); p.op = o; out(); const n = p.st.nose; p.s = Math.hypot(s.x + f[0] * n - t[0], s.z + f[1] * n - t[1]); return true;
    }
    // back as far as the first corner it can swing its tail round
    let j = -1; for (let i = 1; i + 1 < w.length; i++) { const u = dir(w[i - 1], w[i]), q = dir(w[i], w[i + 1]); if (u[0] * q[0] + u[1] * q[1] < 0.72) { if (j < 0) j = i; if (this.roomy(p.st, X[w[i]], Z[w[i]], q, L)) { j = i; break; } } if (Math.hypot(X[w[i]] - X[w[0]], Z[w[i]] - Z[w[0]]) > 190) break; }
    if (j < 0) j = Math.min(1, w.length - 2); if (j < 0) return false;
    const q = dir(w[j], w[j + 1]), ex = X[w[j]] - q[0] * L, ez = Z[w[j]] - q[1] * L, t: Pts = [ex, ez, ...T.pts(w.slice(j)), ...tail]; if (this.clash(t)) return false;
    // (from where its nose is, not where the mark is)
    const n = p.st.nose, rev = new Track([s.x + f[0] * n, s.z + f[1] * n, ...T.pts(w.slice(1, j + 1)), ex, ez], 9);
    p.op = o; p.phase = 'push'; p.join = true; p.track = rev; p.plan = new Track(t); p.s = 0; p.thrust = 0.12; p.aim = rev.len - L + 19; p.then = () => { out(); p.s = L - 19; };
    return true;
  }
  /** is there room to swing its tail out there? */
  private roomy(st: PlaneStock, x: number, z: number, d: [number, number], L: number) {
    for (let s = 0; s <= L + 6; s += 5) for (const v of [-0.46, -0.2, 0, 0.2, 0.46]) { const X = x - d[0] * s - d[1] * v * st.span, Z = z - d[1] * s + d[0] * v * st.span, h = this.world.half - 2; if (Math.abs(X) > h || Math.abs(Z) > h) continue; if (this.world.groundAt(X, Z, 1e4) - this.world.terrainAt(X, Z) > (v ? 1.6 : 0.5)) return false; }
    return true;
  }
  /** in over the edge of the square on a taxiway, from a runway that's outside it */
  private enter(): boolean {
    const T = this.field.taxi; if (!T || !T.exits.length) return false;
    for (const s of this.slots.filter((q) => !q.full && !this.planes.some((p) => p.slot === q)).sort(() => this.rnd() - 0.5)) for (const e of T.exits.slice().sort(() => this.rnd() - 0.5)) {
      const way = T.route(e.k, s.node, [-e.ux, -e.uz], true, [Math.sin(s.yaw), Math.cos(s.yaw)]); if (!way) continue;
      const st = planeStock(s.kind), t: Pts = [T.x[e.k] + e.ux * (st.len + 40), T.z[e.k] + e.uz * (st.len + 40), ...T.pts(way)]; if (this.clash(t)) continue;
      const p = this.make(s.kind, null); p.slot = s; s.full = true; p.track = p.plan = new Track(t); p.gates = this.gatesOf(p.track); p.phase = 'taxi'; p.down = true; p.v = 8; p.thrust = 0.2; p.s = st.len * 0.7; p.then = () => this.dock(p); return true;
    }
    return false;
  }
  /** the square only has a corner of the runway: they go by on it, or just over it */
  private through(o: Ops, kind: PlaneKind): boolean {
    const st = planeStock(kind), touch = o.set + Math.min(380, o.len * 0.15), off = Math.min(o.len * 0.72, Math.max(st.need * 0.8, o.len * 0.45)), landing = this.rnd() < 0.5;
    if (landing ? o.s1 < touch + 40 : o.s0 > off - 40) {
      const p = this.make(kind, o); p.phase = 'over'; p.v = landing ? st.v : st.v * 1.2; p.thrust = landing ? 0.4 : 1; p.slope = landing ? -0.055 : 0.13; p.touch = (o.s0 + o.s1) / 2; p.s = p.touch - FAR; p.aim = landing ? touch : off; this.over(p, o.x, o.z, o.ux, o.uz, 3); return true;
    }
    if (landing ? o.s0 < touch : o.s1 > off) return false;
    const p = this.make(kind, o), v = landing ? Math.sqrt(Math.max(200, st.v ** 2 - 2 * 2.6 * (o.s0 - touch))) : Math.min(st.v, Math.sqrt(Math.max(160, 2 * st.acc * o.s0))); p.phase = 'taxi'; p.down = true; p.v = p.cruise = v; p.thrust = landing ? 0.55 : 1; const a = o.s0 - st.len - 20, b2 = o.s1 + st.len + 20;
    p.track = new Track([o.x + o.ux * a, o.z + o.uz * a, o.x + o.ux * b2, o.z + o.uz * b2]); p.s = 6; p.then = () => this.gone(p); return true;
  }
  private lineUp(p: Plane, o: Ops) { p.phase = 'line'; p.wait = 2.5; p.s = (p.pose.x - o.x) * o.ux + (p.pose.z - o.z) * o.uz + p.st.nose; p.op = o; p.plan = null; p.track = null; p.clear = null; p.join = true; }

  /** one that comes in over the edge already rolling, and lifts off inside */
  private depart(o: Ops, kind: PlaneKind): boolean {
    if (o.s0 < 60) return false;
    const st = planeStock(kind), end = Math.min(o.len, o.s1); if (end - o.s0 < 520) return false;
    const p = this.make(kind, o); p.phase = 'roll'; p.down = true; p.s = o.s0 - st.len * 0.7; p.v = Math.sqrt(Math.max(400, st.v ** 2 - 2 * st.acc * Math.min(380, end - o.s0 - 260))); p.thrust = 1; p.touch = 0; return true;
  }
  /** straight over, on the way down to a runway elsewhere or up from one */
  private pass(o: Ops, kind: PlaneKind) {
    const st = planeStock(kind), s0 = -(o.x * o.ux + o.z * o.uz), p = this.make(kind, o), down = s0 < o.set;
    p.phase = 'over'; p.v = down ? st.v * 1.12 : st.v * 1.3; p.thrust = down ? 0.45 : 1; p.slope = down ? -0.055 : 0.13; p.s = s0 - FAR; p.touch = s0; p.aim = down ? o.set + 300 : o.len * 0.72;
    this.over(p, o.x, o.z, o.ux, o.uz);
  }
  /** a small one out for the ride, or something bigger going by on its own business */
  private stray(P: THREE.Vector3) {
    const kind: PlaneKind = this.rnd() < 0.6 ? 'light' : 'prop', a = this.rnd() * 6.283, off = (this.rnd() - 0.5) * 500, ux = Math.sin(a), uz = Math.cos(a), p = this.make(kind, null), x = P.x + uz * off, z = P.z - ux * off;
    p.phase = 'over'; p.v = kind === 'light' ? 40 : 62; p.thrust = 0.6; p.slope = 0; p.s = -FAR * 0.8; p.touch = 0; p.lift = Math.max(150, this.top - this.level + 55) + this.rnd() * 60;
    p.op = { r: { here: false } as Ops['r'], i: -1, way: 1, x, z, ux, uz, len: 0, set: 0, s0: 0, s1: 0 };
  }
  /** how much higher than the slope it has to be to miss everything under it */
  private over(p: Plane, x: number, z: number, ux: number, uz: number, room = 22) {
    const h = this.world.half - 1, w = p.st.span / 2; let up = 0;
    for (let s = p.touch - 1300; s < p.touch + 1300; s += 12) for (const v of [-w, 0, w]) { const X = x + ux * s - uz * v, Z = z + uz * s + ux * v; if (Math.abs(X) > h || Math.abs(Z) > h) continue; up = Math.max(up, this.world.groundAt(X, Z, 1e4) + room - (this.level + (s - p.aim) * p.slope)); }
    p.lift = up;
  }

  // ---- every frame
  update(dt: number, ses: Session) {
    this.t += dt;
    for (const [o, t] of this.due) this.due.set(o, t - dt > 0 ? t - dt : this.next(o));
    if (this.field.taxi?.exits.length && (this.nextGround -= dt) <= 0) {
      const none = ![...this.due.keys()].some(runs), ready = this.planes.filter((p) => p.phase === 'stand' && p.wait <= 0)[0];
      // (where the runways are outside, everybody comes and goes over the edge)
      this.nextGround = (none ? 26 : 80) + this.rnd() * 25; if (this.planes.filter((p) => p.phase !== 'stand').length < 6 && !(ready && none && this.leave(ready, null))) { if (!this.enter() && !none && ready) this.leave(ready, null); }
    }
    if ((this.nextStray -= dt) <= 0) { this.nextStray = (this.due.size ? 120 : 70) + this.rnd() * 90; if (this.planes.length < 12) this.stray(ses.player.pos); }
    if ((this.nextHigh -= dt) <= 0) { this.nextHigh = 45 + this.rnd() * 70; this.send(ses.player.pos); }
    for (let i = this.planes.length - 1; i >= 0; i--) { const p = this.planes[i]; if (p) this.fly(p, dt, ses); }
    for (const p of this.planes) this.meet(p, dt, ses);
    this.draw(ses, dt);
  }

  private fly(p: Plane, dt: number, ses: Session) {
    const st = p.st, q = p.pose, o = p.op, wb = st.nose + st.len * 0.06; p.ghost -= dt;
    switch (p.phase) {
      case 'stand': p.wait -= dt; p.thrust = damp(p.thrust, p.wait < 6 ? 0.12 : 0, 0.6, dt); return;
      case 'push': {
        p.v = Math.min(2.2, p.v + dt * 0.5) * (this.blocked(p, -1, ses) ? 0 : 1); p.s = Math.min(p.aim, p.s + p.v * dt);
        const t = p.track!; t.at(p.s, A); t.at(p.s + wb, B); this.sit(p, A, B, dt);
        if (p.s >= p.aim) { p.v = 0; p.wait = 4; p.phase = 'line'; const go = p.then!; p.then = null; p.touch = -1; p.track = t; (p as { go?: () => void }).go = go; }
        return;
      }
      case 'pivot': { const e = wrapAngle(p.aim - q.yaw), r = clamp(e, -0.22 * dt, 0.22 * dt); q.yaw = wrapAngle(q.yaw + r); p.thrust = damp(p.thrust, 0.3, 1, dt); if (Math.abs(e) < 0.01) { const f = p.then!; p.then = null; f(); } return; }
      case 'taxi': {
        const t = p.track!; let want = p.cruise || (p.v > 12 ? 60 : 9.5);
        // corners ahead, the end, the holding line, others in the way
        const see = Math.max(12, (p.v * p.v) / 4.4 + 8); for (let d = 0; d < see; d += 4) { const i = Math.min(t.v.length - 1, Math.round((p.s + d) / 2)), c = t.v[i]; if (c < 60 && !p.cruise) want = Math.min(want, Math.sqrt(c * c + 2 * 2.2 * d)); }
        let stop = p.then ? t.len : Infinity; const g = p.gates[0]; if (g) { if (p.s > g.s - see - 4 && this.free(g.o, p) && !this.soon(g.o)) { p.clear = { o: g.o, end: g.end }; p.gates.shift(); } else stop = Math.min(stop, g.s); } if (p.clear && p.s > p.clear.end + st.len) p.clear = null;
        if (!p.cruise) want = Math.min(want, Math.sqrt(Math.max(0, 2 * 1.5 * (stop - p.s - 0.2))) + (stop - p.s < 0.25 ? 0 : 0.25));
        if (p.v < 13 && this.blocked(p, 1, ses)) want = 0;
        p.v = want < p.v ? Math.max(want, p.v - (p.v > 14 ? 3 : 2.6) * dt) : Math.min(want, p.v + 1.1 * dt); p.s += p.v * dt;
        p.thrust = damp(p.thrust, p.v > 24 && !p.cruise ? 0.7 : want > p.v + 0.4 ? 0.34 : 0.16, 1.2, dt);
        t.at(p.s, A); t.at(p.s - wb, B); this.sit(p, A, B, dt);
        // (round again: power back on once it has slowed)
        if (p.wait === -1 && o && p.v <= p.cruise + 0.3) { p.wait = 0; p.phase = 'roll'; p.join = true; p.touch = 0; p.s = (q.x - o.x) * o.ux + (q.z - o.z) * o.uz + st.nose; p.track = null; p.cruise = 0; return; }
        if (p.then && p.s >= (p.cruise ? t.len : t.len - 0.3)) { const f = p.then; p.then = null; f(); }
        return;
      }
      case 'line': {
        const after = (p as { go?: () => void }).go; p.wait -= dt; p.v = damp(p.v, 0, 2, dt);
        if (after) { if (p.wait <= 0) { (p as { go?: () => void }).go = undefined; after(); } return; }
        p.thrust = damp(p.thrust, 0.6, 1, dt); if (p.wait <= 0) { p.phase = 'roll'; p.touch = 0; } return;
      }
      case 'roll': {
        const u = o!, end = Math.min(u.len, u.s1) - 50, rise = st.v * 1.06, acc = clamp((rise * rise - p.v * p.v) / (2 * Math.max(40, end - p.s)), st.acc, 8);
        p.thrust = damp(p.thrust, 1, 1.5, dt); p.v += acc * Math.min(1, p.thrust * 1.15) * dt; p.s += p.v * dt; this.along(p, u, dt); q.y = this.strip(u, p.s); p.pitch = damp(p.pitch, p.v > rise * 0.93 ? 0.13 : 0, 2.2, dt);
        if (p.v >= rise) { p.phase = 'climb'; p.down = false; p.slope = 0; p.aim = q.y; } return;
      }
      case 'climb': {
        p.v = Math.min(st.v * 1.5, p.v + 1.1 * dt); p.slope = damp(p.slope, st.kind === 'light' ? 0.12 : 0.17, 0.55, dt); p.s += p.v * dt; q.y += p.v * p.slope * dt; this.along(p, o!, dt); p.pitch = damp(p.pitch, Math.atan(p.slope) + 0.06, 1.2, dt); p.thrust = damp(p.thrust, 0.92, 0.4, dt);
        // (up and over anything high at the end of the runway)
        { const x = q.x + o!.ux * 160, z = q.z + o!.uz * 160, h = this.world.half - 1; if (Math.abs(x) < h && Math.abs(z) < h) { const need = this.world.groundAt(x, z, 1e4) + 16 - q.y; if (need > 0) p.slope = Math.max(p.slope, Math.min(0.5, need / 140)); } }
        if (Math.hypot(q.x, q.z) > FAR) this.gone(p); return;
      }
      case 'approach': {
        const u = o!, left = p.touch - p.s, y0 = this.strip(u, p.touch); p.s += p.v * dt; p.v = damp(p.v, left < 260 ? st.v * 0.9 : st.v * 1.02, 0.8, dt);
        // the last of it eased off: it sinks on to the runway
        const f = 90 * p.slope * 0.5, h = left > 180 ? (left - 90) * p.slope : f * (clamp(left, 0, 180) / 90) ** 2 * 0.5; q.y = y0 + Math.max(0, h); this.along(p, u, dt); p.bank = Math.sin(this.t * 0.7 + p.spin) * 0.018 * clamp(left / 400, 0, 1); p.pitch = damp(p.pitch, left < 200 ? 0.075 : 0.02, 1.4, dt); p.thrust = damp(p.thrust, left < 120 ? 0.12 : 0.42, 1, dt);
        if (left <= 0) { _p.set(q.x, q.y + 0.3, q.z); if (ses.camera.cam.position.distanceTo(_p) < 260) ses.sfx('screech', _p, 0.9); const go = p.then!; p.then = null; p.pitch *= 0.8; go(); }
        return;
      }
      default: {
        const u = o!; p.s += p.v * dt; q.y = Math.max(this.level - 400, this.level + p.lift + (p.s - p.aim) * p.slope); this.along(p, u, dt); p.pitch = p.slope > 0 ? 0.16 : p.slope < 0 ? 0.03 : 0.015; p.bank = Math.sin(this.t * 0.5 + p.spin) * 0.03;
        if (p.s > p.touch + FAR) this.gone(p);
      }
    }
  }
  /** on to the new line gently, instead of all at once */
  private ease(p: Plane, x: number, z: number, yaw: number, dt: number) {
    const q = p.pose; if (p.join) { p.join = false; const d = [q.x - x, q.z - z, wrapAngle(q.yaw - yaw)] as [number, number, number]; p.off = Math.hypot(d[0], d[1]) < 30 ? d : null; }
    const o = p.off; if (!o) { q.x = x; q.z = z; q.yaw = yaw; return; }
    const k = Math.exp(-dt * (0.35 + p.v * 0.03)); o[0] *= k; o[1] *= k; o[2] *= k; q.x = x + o[0]; q.z = z + o[1]; q.yaw = wrapAngle(yaw + o[2]); if (Math.abs(o[0]) + Math.abs(o[1]) < 0.02 && Math.abs(o[2]) < 0.002) p.off = null;
  }
  private along(p: Plane, o: Ops, dt: number) { const c = p.s - p.st.nose, q = p.pose; if (p.off || p.join) { this.ease(p, o.x + o.ux * c, o.z + o.uz * c, Math.atan2(o.ux, o.uz), dt); return; } q.x = o.x + o.ux * c; q.z = o.z + o.uz * c; q.yaw = wrapAngle(q.yaw + wrapAngle(Math.atan2(o.ux, o.uz) - q.yaw) * (p.down ? Math.min(1, dt * 2.5) : 1)); }
  /** nose wheel here, main wheels there */
  private sit(p: Plane, nose: [number, number], main: [number, number], dt: number) {
    const q = p.pose, dx = nose[0] - main[0], dz = nose[1] - main[1], l = Math.hypot(dx, dz) || 1, k = p.st.len * 0.06; this.ease(p, main[0] + (dx / l) * k, main[1] + (dz / l) * k, Math.atan2(dx, dz), dt);
    const y = this.ground(q.x, q.z), n = this.ground(nose[0], nose[1]), m = this.ground(main[0], main[1]); q.y = Math.abs(q.y - y) > 2 ? y : damp(q.y, y, 6, dt); p.pitch = damp(p.pitch, clamp(Math.atan2(n - m, l), -0.05, 0.05), 3, dt); p.bank = damp(p.bank, 0, 3, dt);
  }
  /** is one about to land there? */
  private soon(o: Ops) { return (this.due.get(o) ?? 99) < 3 && !this.queue(o); }
  /** is somebody waiting to go on to it? They're let on before the next one lands. */
  private queue(o: Ops) { return this.planes.some((p) => p.phase === 'taxi' && p.gates[0]?.o === o && p.v < 0.6 && p.gates[0].s - p.s < 6); }
  /** something in the way: another plane, or somebody on skates */
  private blocked(p: Plane, way: 1 | -1, ses: Session) {
    const q = p.pose, n = Math.sin(q.yaw) * way, c = Math.cos(q.yaw) * way, L = p.st.len / 2;
    const P = ses.player.pos, dx = P.x - q.x, dz = P.z - q.z, w = dx * n + dz * c, u = Math.abs(dx * c - dz * n); if (w > L - 2 && w < L + 9 + p.v * 1.5 && u < p.st.r + 1.6 && P.y < q.y + 3) return true;
    if (p.ghost > 0) return false;
    for (const o of this.planes) {
      if (o === p || !o.down) continue; const ex = o.pose.x - q.x, ez = o.pose.z - q.z; if (Math.abs(ex) + Math.abs(ez) > 190) continue;
      // (its middle, nose, tail and wing tips)
      const sn = Math.sin(o.pose.yaw), cs = Math.cos(o.pose.yaw), l = o.st.len / 2, s = o.st.span / 2;
      for (const [a, b] of [[0, 0], [l, 0], [-l, 0], [0, s], [0, -s]]) { const x = ex + sn * a + cs * b, z = ez + cs * a - sn * b, f = x * n + z * c, r = Math.abs(x * c - z * n); if (f > 2 && f < L + 14 + p.v * 1.6 && r < (f > L ? p.st.span * 0.5 : 0) + 3) { p.stuck += 1 / 60; if (p.stuck > 25) { p.stuck = 0; p.ghost = 20; } return true; } }
    }
    p.stuck = 0; return false;
  }

  /** the plane and the skater: what there is to stand on, being run into, and the wind from the engines */
  private meet(p: Plane, dt: number, ses: Session) {
    const P = ses.player, q = p.pose, st = p.st, dx = P.pos.x - q.x, dz = P.pos.z - q.z, d = Math.hypot(dx, dz); p.blown -= dt;
    if (d > 130 + st.len) return;
    if (Math.abs(P.pos.y - q.y) < 40 && d < Math.hypot(st.len, st.span) / 2 + 14) for (const t of p.tops) { t.set(); this.world.dynamic.push(t); }
    const n = Math.sin(q.yaw), c = Math.cos(q.yaw), w = dx * n + dz * c, u = dx * c - dz * n, dy = P.pos.y - q.y, a = Math.abs(u), t = w / st.len + 0.5;
    // the fuselage, and whatever hangs under the wings
    if (P.state !== 'wall' && t > 0 && t < 1) {
      const R = st.r * st.full(t) + 0.45, low = st.mid - st.r, body = a < R && dy > (low < 1.5 ? -1 : low - 1.1) && dy < st.cy(t) + st.r * 0.55, leg = dy > -1 && st.blocks.some((b) => u > b.x0 - 0.35 && u < b.x1 + 0.35 && w > b.z0 - 0.35 && w < b.z1 + 0.35 && dy < b.h - 0.6);
      if ((body || leg) && p.v > 3 && P.stun <= 0) {
        const s = Math.sign(u) || 1; _d.set(n * 0.6 + c * s * 0.8, 0, c * 0.6 - n * s * 0.8).normalize(); P.knock(ses, _d, Math.min(20, p.v * 0.6 + 6)); P.pos.x += c * s * 0.7; P.pos.z -= n * s * 0.7; ses.sfx('hit', P.pos); ses.camera.shake(0.45, 0.35);
      } else if (body && a < R) { const s = Math.sign(u) || 1, e = R - a; P.pos.x += c * s * e; P.pos.z -= n * s * e; }
    }
    // behind it with the power on
    if (p.thrust > 0.28 && p.down && st.kind !== 'light' && w < -st.len * 0.1 && dy < 9 && !P.carried) {
      const far = -w - st.len * 0.1, reach = 26 + 62 * p.thrust, k = (1 - far / reach) * clamp((st.span * 0.36 + far * 0.2 - a) / 5, 0, 1); if (far > reach || k <= 0) return;
      const blow = k * p.thrust * 30, along = -(P.vel.x * n + P.vel.z * c), add = Math.max(0, blow - along) * Math.min(1, dt * 5); P.vel.x -= n * add; P.vel.z -= c * add;
      if (k * p.thrust > 0.3 && p.blown <= 0 && P.state !== 'stun') { p.blown = 25; P.addTrick(ses, 'JET BLAST', 200); ses.camera.shake(0.3, 0.6); }
    }
  }

  // ---- high up
  private trail(): High {
    const g = new THREE.Group(), st = planeStock('jet'), sky = new THREE.Mesh(st.body, new THREE.MeshBasicMaterial({ color: 0xeef0ff, fog: false })); sky.scale.setScalar(1.25); g.add(sky);
    const pos: number[] = [], col: number[] = [], ix: number[] = [], N = 26;
    for (const s of [-1, 1]) { const b0 = pos.length / 3; for (let i = 0; i <= N; i++) { const t = i / N, w = 1.6 + t * 9; for (const e of [-1, 1]) { pos.push(s * (7 + t * 5) + e * w, -1, -24 - t * 1250); col.push(1, 1, 1, (t < 0.03 ? t / 0.03 : (1 - t) ** 1.3) * 0.85); } if (i < N) { const k = b0 + i * 2; ix.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } } }
    const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); q.setIndex(ix);
    const m = new THREE.Mesh(q, this.vapour ??= new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide })); m.renderOrder = -8; g.add(m);
    g.visible = false; g.name = 'high plane'; for (const o of [sky, m]) o.frustumCulled = false; this.group.add(g); return { x: 0, z: 0, yaw: 0, s: 0, y: 0, group: g, on: false };
  }
  private vapour: THREE.MeshBasicMaterial | undefined;
  private send(P: THREE.Vector3) { const h = this.high.find((q) => !q.on); if (!h) return; const a = this.rnd() * 6.283, off = (this.rnd() - 0.5) * 1500; h.on = true; h.yaw = a; h.x = P.x + Math.cos(a) * off; h.z = P.z - Math.sin(a) * off; h.y = Math.max(980, this.top - this.level + 250) + this.rnd() * 160; h.s = -2050; }

  /** what's to be heard of them: [loop, gain, rate, cutoff] for jets and for propellers */
  hear(cam: THREE.PerspectiveCamera): [string, number, number, number][] {
    const out: [string, number, number, number][] = [];
    for (const k of ['jet', 'prop']) {
      let g = 0, rate = 1, cut = 900;
      for (const p of this.planes) {
        if ((p.st.prop ? 'prop' : 'jet') !== k || p.thrust < 0.03) continue;
        const q = p.pose, dx = q.x - cam.position.x, dy = q.y + 3 - cam.position.y, dz = q.z - cam.position.z, d = Math.hypot(dx, dy, dz), n = p.st.loud * (0.12 + 0.88 * p.thrust) * clamp(1.15 - d / 2300, 0, 1) / (1 + (d / 170) ** 1.5); if (n < g) continue;
        // (higher as it comes, lower as it goes)
        const away = d > 1 ? (dx * Math.sin(q.yaw) + dz * Math.cos(q.yaw)) / d * p.v : 0; g = n; rate = (0.78 + p.thrust * 0.3) * (k === 'prop' ? 1.05 : 1) / (1 + clamp(away / 340, -0.24, 0.24)); cut = 500 + 9000 / (1 + (d / 190) ** 1.4);
      }
      out.push([k, g < 0.004 ? 0 : Math.min(0.62, g * 0.62), rate, cut]);
    }
    return out;
  }
  /** those to put on the street map: on the ground, or low over the square */
  shown() { const h = this.world.half, o: { x: number; z: number; yaw: number }[] = []; for (const p of this.planes) if (Math.abs(p.pose.x) < h && Math.abs(p.pose.z) < h) o.push(p.pose); for (const p of this.field.parked) o.push(p.pose); return o; }

  private draw(ses: Session, dt: number) {
    const cam = ses.camera.cam, view = this.view.look(cam), eye = cam.position, h = this.world.half; let lights = 0;
    for (const f of this.fleet.values()) f.n = f.k = f.s = 0;
    /** the shadow beneath, lying the way the ground does */
    const under = (st: PlaneStock, q: Pose) => { const f = this.fleet.get(st.kind)!; if (f.s >= f.shade.instanceMatrix.count) return; const n = Math.sin(q.yaw), c = Math.cos(q.yaw), L = st.len * 0.4, S = st.span * 0.4, G = (w: number, u: number) => this.ground(q.x + n * w + c * u, q.z + c * w - n * u), a = G(L, 0), b = G(-L, 0), l = G(0, S), r = G(0, -S); _x.set(c * 2 * S, l - r, -n * 2 * S).normalize(); _z.set(n * 2 * L, a - b, c * 2 * L).normalize(); _y.crossVectors(_z, _x).normalize(); _x.crossVectors(_y, _z); _w.makeBasis(_x, _y, _z).setPosition(q.x, Math.max(this.ground(q.x, q.z), (a + b) / 2, (l + r) / 2) + 0.09, q.z); f.shade.setMatrixAt(f.s++, _w); };
    const put = (st: PlaneStock, q: Pose, pitch: number, bank: number, colour: THREE.Color, wheels: boolean, cut: boolean, spin: number) => {
      const f = this.fleet.get(st.kind)!, i = cut ? f.k++ : f.n++; _q.setFromEuler(_e.set(-pitch, q.yaw, bank)); _m.compose(_p.set(q.x, q.y, q.z), _q, _1);
      for (const e of f.parts) {
        if (e.cut !== cut || i * (e.what === 'prop' ? st.prop!.at.length : 1) >= e.m.instanceMatrix.count) continue;
        if (e.what === 'prop') { st.prop!.at.forEach((a, k) => e.m.setMatrixAt(i * st.prop!.at.length + k, _w.makeRotationZ(spin + k).setPosition(a[0], a[1], a[2]).premultiply(_m))); continue; }
        e.m.setMatrixAt(i, e.what === 'gear' && !wheels ? _w.makeScale(0, 0, 0) : _m); if (e.what === 'body') e.m.setColorAt(i, colour);
      }
    };
    for (const p of this.field.parked) { const st = planeStock(p.kind); if (Math.hypot(p.pose.x - eye.x, p.pose.z - eye.z) < 1100 && view.sees(p.pose.x, p.pose.y + 3, p.pose.z, Math.max(st.len, st.span) * 0.55)) { put(st, p.pose, 0, 0, _c.setHex(p.colour), true, false, p.pose.x); under(st, p.pose); } }
    const dot = (p: Plane, x: number, y: number, z: number, r: number, hex: number) => { if (lights >= this.lights.instanceMatrix.count) return; _d.set(x, y, z).applyMatrix4(_m); const d = _d.distanceTo(eye); _w.makeScale(1, 1, 1).setPosition(_d); const s = Math.max(r, d * r * 0.011); _w.elements[0] = _w.elements[5] = _w.elements[10] = s; this.lights.setMatrixAt(lights, _w); this.lights.setColorAt(lights++, _c.setHex(hex)); };
    for (const p of this.planes) {
      // (rolling along beyond the edge, or under the horizon there)
      if (p.phase === 'over' && p.pose.y < this.level + 1.5) continue;
      const q = p.pose, st = p.st; p.spin += dt * (p.thrust > 0.03 ? 8 + 34 * Math.min(1, p.thrust * 2) : 0);
      if (!view.sees(q.x, q.y + 3, q.z, Math.max(st.len, st.span) * 0.6 + 4)) continue;
      const R = Math.max(st.len, st.span) / 2, cut = p.down && (Math.abs(q.x) + R > h || Math.abs(q.z) + R > h), high = q.y - this.level; if (cut && (Math.abs(q.x) - R > h || Math.abs(q.z) - R > h)) continue;
      put(st, q, p.pitch, p.bank, p.colour, p.down || st.kind === 'light' || (p.phase === 'climb' ? high < 60 : p.phase === 'approach' || (p.phase === 'over' && p.slope < 0 && high < 330)), cut, p.spin);
      if (!cut && Math.abs(q.x) + R < h && Math.abs(q.z) + R < h && (p.down || (high < 90 && (p.phase === 'approach' || p.phase === 'climb') && this.world.groundAt(q.x, q.z, 1e4) - this.world.terrainAt(q.x, q.z) < 0.6))) under(st, q);
      if (cut || (p.phase === 'stand' && p.thrust < 0.05)) continue;
      // red to its left, green to its right, a flash at the tail, and the big ones in front, coming in
      dot(p, st.tip[0], st.tip[1], st.tip[2], 0.16, 0xff3a4a); dot(p, -st.tip[0], st.tip[1], st.tip[2], 0.16, 0x3aff8a); const beat = (this.t + p.spin * 0) % 1.2;
      if (beat < 0.09 || (beat > 0.18 && beat < 0.27)) { dot(p, 0, st.tail[1], st.tail[2], 0.3, 0xffffff); dot(p, st.tip[0], st.tip[1], st.tip[2] - 0.3, 0.24, 0xffffff); dot(p, -st.tip[0], st.tip[1], st.tip[2] - 0.3, 0.24, 0xffffff); }
      if (!p.down || p.phase === 'roll' || p.v > 4) { const face = ((eye.x - q.x) * Math.sin(q.yaw) + (eye.z - q.z) * Math.cos(q.yaw)) / Math.max(1, Math.hypot(eye.x - q.x, eye.z - q.z)); if (face > 0.2 && high < 420) dot(p, st.lamp[0], st.lamp[1], st.lamp[2] + 0.3, 0.3 + 0.45 * face * (0.45 + this.night * 0.55), 0xfff8dc); }
    }
    for (const f of this.fleet.values()) for (const e of f.parts) { const n = Math.min((e.cut ? f.k : f.n) * (e.what === 'prop' ? f.st.prop!.at.length : 1), e.m.instanceMatrix.count); e.m.count = n; e.m.visible = n > 0; uploadUsed(e.m); }
    for (const f of this.fleet.values()) { f.shade.count = f.s; f.shade.visible = f.s > 0; uploadUsed(f.shade); }
    this.lights.count = lights; this.lights.visible = lights > 0; uploadUsed(this.lights);
    for (const q of this.high) { if (!q.on) continue; q.s += 78 * dt; if (q.s > 3300) { q.on = false; q.group.visible = false; continue; } q.group.visible = true; q.group.position.set(q.x + Math.sin(q.yaw) * q.s, this.level + q.y, q.z + Math.cos(q.yaw) * q.s); q.group.quaternion.setFromAxisAngle(UP, q.yaw); }
    if (this.vapour) this.vapour.color.setScalar(1 - 0.55 * this.night);
  }
}
