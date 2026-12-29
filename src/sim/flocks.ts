import * as THREE from 'three';
import type { MapData } from '../geo/mapdata';
import type { Actor, Session } from '../game/session';
import { builtOn, type World } from '../world/collision';
import type { RoadIndex } from '../world/props';
import type { DensityMap } from './density';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bounds, pointInRing, ringArea } from '../geo/geom';
import { mulberry32 } from '../core/math';
import { toon } from '../render/toon';
import { wingPose } from './fauna';

// Pigeons by the squareful. A flock works over its patch of a square, pecking and shuffling about,
// till somebody comes through too fast: then the lot goes up at once, nearest first, wheels round over
// the roofs, and comes down again, there or at the other end of the square, when it's quiet.

/** a pigeon with no more to it than shows from a few strides off: there may be a hundred and more in sight (fauna.ts has the close-up one) */
function pigeon() {
  const part = (g: THREE.BufferGeometry, hex: number) => { const q = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex), n = q.getAttribute('position').count; q.deleteAttribute('uv'); q.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3)); return q; };
  const ball = (r: number, a: number, b: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) => new THREE.SphereGeometry(r, a, b).scale(sx, sy, sz).translate(x, y, z), by = 0.16;
  const body = mergeGeometries([
    part(ball(0.11, 7, 5, 0, by, 0, 1, 0.95, 1.5), 0x9aa0b8), part(ball(0.066, 6, 4, 0, by + 0.12, 0.12, 1, 1.05, 1.1), 0x5a6a8a), part(new THREE.CylinderGeometry(0.045, 0.075, 0.12, 5, 1, true).rotateX(0.45).translate(0, by + 0.07, 0.085), 0x4f8a86),
    part(new THREE.ConeGeometry(0.02, 0.06, 4, 1, true).rotateX(Math.PI / 2 + 0.1).translate(0, by + 0.11, 0.21), 0x3a3848), part(new THREE.BoxGeometry(0.11, 0.02, 0.17).rotateX(0.2).translate(0, by + 0.01, -0.21), 0x4a4e66),
    ...[-1, 1].flatMap((s) => [part(new THREE.OctahedronGeometry(0.014).translate(s * 0.057, by + 0.135, 0.155), 0x14082b), part(new THREE.CylinderGeometry(0.009, 0.009, 0.09, 3, 1, true).translate(s * 0.035, 0.04, 0), 0xff8a6a)]),
  ])!;
  const wing = part(ball(0.12, 6, 3, 0.12, 0, -0.02, 1, 0.12, 0.55), 0x8a90a8);
  return { body, limb: wing, mounts: [[-0.07, by + 0.04, 0.02, -1], [0.07, by + 0.04, 0.02, 1]] };
}

const SEEN = 125, MOST = 8;
interface Spot { x: number; y: number; z: number; r: number }
const enum At { Ground, Startled, Up, Down }

class Flock {
  at: Spot; up = 0; t = 0; dir = 1; R = 12; H = 10; busy = 0;
  readonly n: number;
  st: Uint8Array; p: Float32Array; v: Float32Array; g: Float32Array; yaw: Float32Array; wait: Float32Array; own: Float32Array; fold: Float32Array; ph: Float32Array; bank: Float32Array;
  constructor(readonly spots: Spot[], n: number, private world: World, private rnd: () => number) {
    this.n = n; this.at = spots[0]; const F = (k: number) => new Float32Array(n * k);
    this.st = new Uint8Array(n); this.p = F(3); this.v = F(3); this.g = F(3); this.yaw = F(1); this.wait = F(1); this.own = F(3); this.fold = F(1).fill(1); this.ph = F(1); this.bank = F(1);
    for (let i = 0; i < n; i++) { this.place(i, this.at); this.p.set(this.g.subarray(i * 3, i * 3 + 3), i * 3); this.yaw[i] = rnd() * 6.28; this.wait[i] = rnd() * 4; this.ph[i] = rnd() * 10; this.own.set([rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1], i * 3); }
    this.course();
  }
  /** somewhere of its own to stand */
  private place(i: number, s: Spot) {
    for (let k = 0; k < 6; k++) { const a = this.rnd() * 6.283, r = Math.sqrt(this.rnd()) * s.r, x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r, y = this.world.groundAt(x, z, s.y + 1.2); if (Math.abs(y - s.y) > 1.2 && k < 5) continue; this.g.set([x, y, z], i * 3); return; }
  }
  /** each way out from the middle: how far it's clear at ground level, and how high what's there stands */
  private clear = new Float32Array(24).fill(20); private top = new Float32Array(24);
  /** a ring to fly, over whatever stands round about */
  private course() {
    for (let k = 0; k < 24; k++) {
      let c = 19, h = 0; const co = Math.cos(k * 0.2618), si = Math.sin(k * 0.2618);
      for (let r = 1; r < 19; r += 0.75) { const y = this.world.groundAt(this.at.x + co * r, this.at.z + si * r) - this.at.y; if (y > 2.6) { c = Math.min(c, r); h = Math.max(h, y); } }
      this.clear[k] = c; this.top[k] = h;
    }
    let best = Infinity;
    for (const R of [15, 12, 9.5, 7]) { let h = 0; for (let k = 0; k < 20; k++) for (const r of [R - 2.5, R, R + 3]) h = Math.max(h, this.world.groundAt(this.at.x + Math.cos(k * 0.3142) * r, this.at.z + Math.sin(k * 0.3142) * r) - this.at.y); if (h < best - 4) { best = h; this.R = R; } if (h < 18) break; }
    this.H = Math.max(9, Math.min(34, best + 3.5));
  }
  scare(x: number, z: number) {
    if (this.up) return false;
    this.up = 1; this.t = 0; this.dir = this.rnd() < 0.5 ? 1 : -1; this.busy = 8 + this.rnd() * 5;
    for (let i = 0; i < this.n; i++) { const j = i * 3; this.st[i] = At.Startled; this.wait[i] = Math.min(0.55, Math.hypot(this.p[j] - x, this.p[j + 2] - z) * 0.045) + this.rnd() * 0.12; }
    return true;
  }
  update(dt: number, who: THREE.Vector3) {
    const { p, v, g, at, own, world: W } = this; this.t += dt;
    if (this.up === 1 && this.t > this.busy) {
      // down again: at the other place, if that's further from whoever it was
      const far = (s: Spot) => Math.hypot(s.x - who.x, s.z - who.z), to = this.spots.reduce((a, b) => (far(b) > far(a) ? b : a));
      if (far(to) > 11 || this.t > this.busy + 14) { this.up = 2; this.t = 0; this.at = to; for (let i = 0; i < this.n; i++) { this.place(i, to); this.wait[i] = this.rnd() * 2.6; } }
    }
    let down = 0;
    for (let i = 0; i < this.n; i++) {
      const j = i * 3; this.ph[i] += dt; this.wait[i] -= dt;
      if (this.st[i] === At.Ground) {
        down++; const dx = g[j] - p[j], dz = g[j + 2] - p[j + 2], d = Math.hypot(dx, dz);
        if (d > 0.06) { const s = Math.min(d, dt * 0.55); p[j] += (dx / d) * s; p[j + 2] += (dz / d) * s; p[j + 1] = W.groundAt(p[j], p[j + 2], at.y + 1.2); this.turn(i, Math.atan2(dx, dz), dt * 7); }
        else if (this.wait[i] < 0) { this.wait[i] = 1.5 + this.rnd() * 5; const a = this.rnd() * 6.283, r = 0.3 + this.rnd() * 0.9, x = p[j] + Math.cos(a) * r, z = p[j + 2] + Math.sin(a) * r; if (Math.hypot(x - at.x, z - at.z) < at.r && Math.abs(W.groundAt(x, z, at.y + 1.2) - p[j + 1]) < 0.2) { g[j] = x; g[j + 2] = z; } }
        this.fold[i] = Math.min(1, this.fold[i] + dt * 4); continue;
      }
      if (this.st[i] === At.Startled) { if (this.wait[i] > 0) continue; this.st[i] = At.Up; const a = Math.atan2(p[j + 2] - who.z, p[j] - who.x) + own[j] * 0.7; v[j] = Math.cos(a) * 4; v[j + 1] = 4.6 + own[j + 1]; v[j + 2] = Math.sin(a) * 4; }
      if (this.st[i] === At.Up && this.up === 2 && this.wait[i] < 0) this.st[i] = At.Down;
      this.fold[i] = Math.max(0, this.fold[i] - dt * 7);
      let tx: number, ty: number, tz: number, fast = 10.5;
      if (this.st[i] === At.Up) {
        // round and round, wider the higher it has got, so as to be over the roofs before it's among them
        const k = Math.min(1, Math.max(0, (p[j + 1] - at.y) / this.H)), a = Math.atan2(p[j + 2] - at.z, p[j] - at.x) + this.dir * (0.75 + own[j] * 0.12), s0 = Math.floor((((a % 6.2832) + 6.2832) % 6.2832) / 0.2618) % 24, s1 = (s0 + 1) % 24;
        let r = 2.5 + (this.R - 2.5 + own[j + 1] * 2.2) * k * k;
        // (this side of a wall till it's over the top of it, however high that is)
        for (const q of [s0, s1]) if (p[j + 1] - at.y < this.top[q] + 1) r = Math.min(r, Math.max(0.8, this.clear[q] - 1.4 + own[j + 1] * 0.5));
        tx = at.x + Math.cos(a) * r; tz = at.z + Math.sin(a) * r; ty = at.y + this.H + own[j + 2] * 1.8 + Math.sin(this.t * 0.9 + own[j] * 2) * 0.8;
      } else {
        const d = Math.hypot(g[j] - p[j], g[j + 2] - p[j + 2]); tx = g[j]; tz = g[j + 2]; ty = g[j + 1] + (d > 1 ? Math.max(0.5, Math.min(this.H, (d - 1) * 0.9)) : 0);
        // (over whatever's on the way)
        if (d > 2.5) for (const q of [2.2, 5, 9]) if (q < d - 1.5) ty = Math.max(ty, W.groundAt(p[j] + ((g[j] - p[j]) / d) * q, p[j + 2] + ((g[j + 2] - p[j + 2]) / d) * q) + 1.4); fast = Math.min(9, 1.3 + d * 1.1 + Math.max(0, p[j + 1] - g[j + 1]) * 0.6);
        if (d < 0.3 && p[j + 1] - g[j + 1] < 0.3) { this.st[i] = At.Ground; p[j + 1] = g[j + 1]; v[j] = v[j + 1] = v[j + 2] = 0; this.wait[i] = this.rnd() * 3; this.bank[i] = 0; down++; continue; }
      }
      let ax = tx - p[j], ay = ty - p[j + 1], az = tz - p[j + 2]; const l = Math.hypot(ax, ay, az) || 1, s = this.st[i] === At.Up ? fast : Math.min(fast, l * 3), q = Math.min(1, dt * (this.st[i] === At.Up ? 2.4 : 4));
      ax = (ax / l) * s; ay = Math.min((ay / l) * s, 6.5); az = (az / l) * s; v[j] += (ax - v[j]) * q; v[j + 1] += (ay - v[j + 1]) * q; v[j + 2] += (az - v[j + 2]) * q;
      const nx = p[j] + v[j] * dt, nz = p[j + 2] + v[j + 2] * dt; let ny = p[j + 1] + v[j + 1] * dt;
      // (never into anything: up over it instead)
      if (W.groundAt(nx, nz, ny + 0.2) > ny + 0.05 && (this.st[i] === At.Up || Math.hypot(g[j] - nx, g[j + 2] - nz) > 1.6)) { v[j] *= -0.3; v[j + 2] *= -0.3; v[j + 1] = Math.max(v[j + 1], 5); ny = p[j + 1] + v[j + 1] * dt; }
      else { p[j] = nx; p[j + 2] = nz; }
      p[j + 1] = ny;
      const was = this.yaw[i]; if (Math.hypot(v[j], v[j + 2]) > 0.4) this.turn(i, Math.atan2(v[j], v[j + 2]), dt * 9);
      const w = Math.atan2(Math.sin(this.yaw[i] - was), Math.cos(this.yaw[i] - was)) / Math.max(dt, 1e-3); this.bank[i] += (Math.max(-0.9, Math.min(0.9, -w * 0.45)) - this.bank[i]) * Math.min(1, dt * 5);
    }
    // (anybody who's lost their way by now is put where they were going)
    if (this.up === 2 && this.t > 28) for (let i = 0; i < this.n; i++) if (this.st[i] !== At.Ground) { p.set(g.subarray(i * 3, i * 3 + 3), i * 3); v.fill(0, i * 3, i * 3 + 3); this.st[i] = At.Ground; this.bank[i] = 0; }
    if (this.up === 2 && down === this.n) { this.up = 0; this.course(); }
  }
  private turn(i: number, to: number, most: number) { const d = Math.atan2(Math.sin(to - this.yaw[i]), Math.cos(to - this.yaw[i])); this.yaw[i] += Math.max(-most, Math.min(most, d)); }
}

const M = new THREE.Matrix4(), L = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
export class Flocks implements Actor {
  readonly group = new THREE.Group();
  readonly flocks: Flock[] = [];
  private body: THREE.InstancedMesh; private wing: THREE.InstancedMesh; private mounts: number[][];
  private clatter = 0; private next = 0;
  constructor(md: MapData, world: World, roads: RoadIndex, dens: DensityMap, seed: number) {
    this.group.name = 'flocks'; const rnd = mulberry32(seed);
    if (!md.snow) this.find(md, world, roads, dens, seed);
    const { body, limb, mounts } = pigeon(), n = Math.max(1, this.flocks.reduce((a, f) => a + f.n, 0)), mat = toon(0xffffff, { vertexColors: true, detail: false, volume: true, bands: 3 }); this.mounts = mounts;
    this.body = new THREE.InstancedMesh(body, mat, n); this.wing = new THREE.InstancedMesh(limb, mat, n * 2);
    // (most of them grey, some nearly white, some dark)
    const c = new THREE.Color(); for (let i = 0; i < n; i++) { const k = rnd(), v = k < 0.12 ? 1.5 : k < 0.35 ? 0.62 : 0.9 + rnd() * 0.2; c.setRGB(v, v, v * 1.02); this.body.setColorAt(i, c); this.wing.setColorAt(i * 2, c); this.wing.setColorAt(i * 2 + 1, c); }
    for (const m of [this.body, this.wing]) { m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(m); }
    this.group.visible = false;
  }
  private find(md: MapData, world: World, roads: RoadIndex, dens: DensityMap, seed: number) {
    const from: { a: MapData['areas'][number]; area: number }[] = [];
    for (const a of md.areas) if (a.kind === 'plaza' || (a.kind === 'park' && dens.urban > 0.35)) { const area = Math.abs(ringArea(a.outer)); if (area > 260) from.push({ a, area }); }
    // squares before parks, and big ones first
    from.sort((p, q) => (p.a.kind === 'plaza' ? 0 : 1) - (q.a.kind === 'plaza' ? 0 : 1) || q.area - p.area);
    const free = (x: number, z: number, r: number, y: number) => { for (let k = 0; k < 10; k++) { const px = x + Math.cos(k * 0.628) * r, pz = z + Math.sin(k * 0.628) * r; if (Math.abs(world.terrainAt(px, pz) - y) > 0.5 || builtOn(world, px, pz)) return false; } return true; };
    for (const [i, { a, area }] of from.entries()) {
      if (this.flocks.length >= MOST) break;
      const b = bounds(a.outer), spots: Spot[] = [], rnd = mulberry32(seed + i * 7919);
      for (let k = 0; k < 70 && spots.length < 3; k++) {
        const x = b.minX + rnd() * (b.maxX - b.minX), z = b.minZ + rnd() * (b.maxZ - b.minZ); if (Math.abs(x) > md.half - 20 || Math.abs(z) > md.half - 20 || !pointInRing(x, z, a.outer) || a.holes.some((h) => pointInRing(x, z, h)) || roads.clearance(x, z, true) < 4) continue;
        const y = world.terrainAt(x, z); if (builtOn(world, x, z) || world.inWater(x, z, y) || !free(x, z, 1.5, y) || !free(x, z, 3.2, y) || spots.some((s) => Math.hypot(s.x - x, s.z - z) < 16)) continue;
        // (and no tower in between, that they'd never get over)
        const s0 = spots[0]; if (s0) { const l = Math.hypot(x - s0.x, z - s0.z); let over = 0; for (let q = 3; q < l; q += 3) over = Math.max(over, world.groundAt(x + ((s0.x - x) * q) / l, z + ((s0.z - z) * q) / l) - y); if (over > 24 || l > 160) continue; }
        spots.push({ x, y, z, r: free(x, z, 4.4, y) ? 4 : 2.9 });
      }
      if (!spots.length || this.flocks.some((f) => Math.hypot(f.at.x - spots[0].x, f.at.z - spots[0].z) < 45)) continue;
      this.flocks.push(new Flock(spots, Math.round(Math.min(34, 15 + area / 160)), world, rnd));
    }
  }
  update(dt: number, s: Session) {
    const who = s.player, fast = Math.hypot(who.vel.x, who.vel.z); let n = 0;
    for (const f of this.flocks) {
      const d = Math.hypot(f.at.x - who.pos.x, f.at.z - who.pos.z); if (d > SEEN) continue;
      if (!f.up && d < f.at.r + 1.2 + fast * 0.42 && Math.abs(who.pos.y - f.at.y) < 4 && fast > 1.2 && f.scare(who.pos.x, who.pos.z)) this.clatter = 0.8;
      f.update(dt, who.pos);
      for (let i = 0; i < f.n; i++, n++) {
        const j = i * 3, fold = f.fold[i], air = f.st[i] >= At.Up, vy = f.v[j + 1];
        // heads down for a peck now and then; nose up as it climbs
        const nose = air ? Math.max(-0.6, Math.min(0.6, -vy * 0.09)) : Math.sin(f.ph[i] * 2.1 + i) > 0.55 ? 0.55 : 0;
        M.compose(P.set(f.p[j], f.p[j + 1], f.p[j + 2]), Q.setFromEuler(E.set(nose, f.yaw[i], f.bank[i], 'YXZ')), S.setScalar(1.18)); this.body.setMatrixAt(n, M);
        // beating hard going up, then a glide between beats
        const beat = air ? (vy > 0.8 || Math.sin(f.ph[i] * 1.7 + i) > -0.2 ? Math.sin(f.ph[i] * 27 + i) * 0.95 : 0.22) : 0;
        for (let k = 0; k < 2; k++) this.wing.setMatrixAt(n * 2 + k, wingPose(L, this.mounts[k], fold, beat).premultiply(M));
      }
    }
    this.group.visible = n > 0; this.body.count = n; this.wing.count = n * 2;
    if (n) for (const m of [this.body, this.wing]) { m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, m.count * 16); m.instanceMatrix.needsUpdate = true; }
    // the clatter of them all going up
    if (this.clatter > 0) { this.clatter -= dt; this.next -= dt; if (this.next <= 0) { this.next = 0.045; s.audio?.fx('sfxFlick', 0.1 + 0.16 * this.clatter, 0.55 + Math.random() * 0.5, Math.random() * 0.8 - 0.4); } }
  }
}
