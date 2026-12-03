import * as THREE from 'three';
import { mulberry32 } from '../core/math';
import type { MapData, Road } from '../geo/mapdata';
import { offsetLine } from '../geo/geom';
import type { Elevation } from '../world/bridges';
import type { World } from '../world/collision';
import type { Actor, Session } from '../game/session';
import type { DensityMap } from './density';
import { personMaterial, personParts } from './meshes';

// Pedestrians walk the real sidewalks, footways, shopping streets and park paths, as thick as the
// neighbourhood suggests. Skate at them and they throw themselves out of the way, land in a heap,
// pick themselves up and carry on. Only people near the player exist; the rest are recycled.

interface Walk {
  p: Float32Array; cum: Float32Array; len: number; rho: number;
  mx: number; mz: number;
  /** walks touching each end */
  ends: [Walk[], Walk[]];
}

type PedState = 'walk' | 'idle' | 'dive' | 'down' | 'getup' | 'return';

class Ped {
  active = false;
  walk!: Walk; s = 0; dir: 1 | -1 = 1; off = 0;
  speed = 1.3;
  state: PedState = 'walk';
  t = 0;
  x = 0; y = 0; z = 0; yaw = 0;
  vx = 0; vy = 0; vz = 0;
  pitch = 0; roll = 0;
  phase = 0;
  scale = 1;
  hair = 0;
  shirt = new THREE.Color(); pants = new THREE.Color(); skin = new THREE.Color(); hairC = new THREE.Color(); shoe = new THREE.Color();
  arms = 0; // 0 walking, 1 flailing overhead
  cd = 0;
}

const SHIRTS = [0xf6f6f2, 0x2a2838, 0x3b4a7a, 0xd8323c, 0xffd24a, 0x7fd8a0, 0xff8ac0, 0x8fb0ff, 0xc9ccd6, 0xff8a3c, 0x6a4a8a, 0x2fb0a0, 0xb8a080];
const SHOES = [0xff3b4e, 0x2f8bff, 0xffd24a, 0xfaf8ff, 0xfaf8ff, 0x1c1828, 0x3cd38a, 0xff8a3c, 0xa75cff];
const PANTS = [0x2a2838, 0x3b4a7a, 0x4a4458, 0xc8b89a, 0x1c1828, 0x6a7a9a, 0xe8e4dc];
const SKINS = [0xf6d6b8, 0xf2c49b, 0xe0a878, 0xc68a5e, 0x9a6440, 0x6e4630];
const HAIRS = [0x1c1420, 0x1c1420, 0x3a2418, 0x5a3a20, 0xb08040, 0xe8d8b0, 0x8a8a96, 0xff5a8a, 0x5ad8ff];

const UP = new THREE.Vector3(0, 1, 0), XA = new THREE.Vector3(1, 0, 0);
const mRoot = new THREE.Matrix4(), mPart = new THREE.Matrix4(), mTmp = new THREE.Matrix4();
const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), e = new THREE.Euler();
const v = new THREE.Vector3(), sc = new THREE.Vector3();

export class Crowd implements Actor {
  /** seeded from the location, so everyone gets the same street life */
  private rnd: () => number;
  readonly group = new THREE.Group();
  walks: Walk[] = [];
  peds: Ped[] = [];
  radius = 150;
  private target = 0;
  private recount = 0;
  private mesh: Record<'head' | 'torso' | 'arm' | 'leg' | 'hand' | 'shoe', THREE.InstancedMesh>;
  private hairMesh: THREE.InstancedMesh[];

  constructor(private md: MapData, private world: World, el: Elevation, private dens: DensityMap, public max = 220, seed = 1) {
    this.rnd = mulberry32(seed);
    this.group.name = 'crowd';
    this.buildWalks(el);
    const parts = personParts(), mat = personMaterial();
    const im = (g: THREE.BufferGeometry, n: number) => { const m = new THREE.InstancedMesh(g, mat, n); m.count = 0; m.frustumCulled = false; this.group.add(m); return m; };
    this.mesh = { head: im(parts.head, max), torso: im(parts.torso, max), arm: im(parts.arm, max * 2), leg: im(parts.leg, max * 2), hand: im(parts.hand, max * 2), shoe: im(parts.shoe, max * 2) };
    this.hairMesh = parts.hair.map((g) => im(g, max));
    const white = new THREE.Color(1, 1, 1);
    for (const m of [...Object.values(this.mesh), ...this.hairMesh]) m.setColorAt(0, white);
    for (let i = 0; i < max; i++) {
      const p = new Ped();
      const pick = (a: number[]) => a[Math.floor(this.rnd() * a.length)];
      p.shirt.setHex(pick(SHIRTS)); p.pants.setHex(pick(PANTS)); p.skin.setHex(pick(SKINS)); p.hairC.setHex(pick(HAIRS)); p.shoe.setHex(pick(SHOES));
      p.hair = Math.floor(this.rnd() * parts.hair.length);
      p.scale = 0.9 + this.rnd() * 0.18;
      p.phase = this.rnd() * 10;
      this.peds.push(p);
    }
  }

  private buildWalks(el: Elevation) {
    const urban = this.dens.urban;
    const add = (r: Road, line: number[], deck: boolean, ys: Float32Array | undefined, kind: number) => {
      // resample every ~2.5 m and split wherever the line runs into something solid
      const out: number[][] = [];
      let cur: number[] = [];
      const n = line.length / 2;
      for (let i = 0; i < n - 1; i++) {
        const ax = line[i * 2], az = line[i * 2 + 1], bx = line[i * 2 + 2], bz = line[i * 2 + 3];
        const L = Math.hypot(bx - ax, bz - az);
        const k = Math.max(1, Math.ceil(L / 2.5));
        for (let j = (i === 0 ? 0 : 1); j <= k; j++) {
          const t = j / k, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
          let y: number;
          let ok = Math.abs(x) < this.md.half - 1 && Math.abs(z) < this.md.half - 1;
          if (deck && ys) y = ys[i] + (ys[i + 1] - ys[i]) * t;
          else {
            const g = this.world.terrainAt(x, z);
            const top = this.world.groundAt(x, z, g + 0.6);
            if (top - g > 0.45) ok = false;
            if (!isNaN(this.world.waterAt(x, z))) ok = false;
            y = g;
          }
          if (ok) cur.push(x, y, z);
          else { if (cur.length >= 9) out.push(cur); cur = []; }
        }
      }
      if (cur.length >= 9) out.push(cur);
      for (const pts of out) {
        const p = new Float32Array(pts), m = p.length / 3, cum = new Float32Array(m);
        for (let i = 1; i < m; i++) cum[i] = cum[i - 1] + Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 2] - p[i * 3 - 1]);
        if (cum[m - 1] < 4) continue;
        const mx = p[Math.floor(m / 2) * 3], mz = p[Math.floor(m / 2) * 3 + 2];
        this.walks.push({ p, cum, len: cum[m - 1], rho: 0.035 * kind * this.dens.foot(mx, mz), mx, mz, ends: [[], []] });
      }
    };
    for (const r of this.md.roads) {
      const deck = el.decks.has(r);
      const ys = el.roadY.get(r);
      if (r.car) {
        if (r.cls === 'motorway' || r.cls === 'service') continue;
        if (!r.sidewalk && urban < 0.6 && !/^(primary|secondary|tertiary)$/.test(r.cls)) continue;
        const k = /^(primary|secondary)$/.test(r.cls) ? 1 : r.cls === 'tertiary' ? 0.8 : 0.5;
        for (const sgn of [-1, 1]) add(r, offsetLine(r.pts, sgn * (r.width / 2 + 1.1)), deck, ys, k);
      } else if (r.foot) {
        const k = r.cls === 'pedestrian' ? 2 : r.cls === 'footway' ? 0.9 : r.cls === 'steps' ? 0.6 : r.cls === 'cycleway' ? 0.15 : 0.4;
        if (r.cls === 'pedestrian') { for (const o of [-1.6, 1.6]) add(r, offsetLine(r.pts, o), deck, ys, k); }
        else add(r, r.pts, deck, ys, k);
      }
    }
    // join walks whose ends meet
    const grid = new Map<number, [Walk, 0 | 1][]>();
    const key = (x: number, z: number) => Math.floor(x / 4) * 7919 + Math.floor(z / 4);
    for (const w of this.walks) {
      const m = w.p.length / 3;
      for (const end of [0, 1] as const) {
        const i = end ? m - 1 : 0;
        const k = key(w.p[i * 3], w.p[i * 3 + 2]);
        let l = grid.get(k); if (!l) grid.set(k, l = []); l.push([w, end]);
      }
    }
    for (const w of this.walks) {
      const m = w.p.length / 3;
      for (const end of [0, 1] as const) {
        const i = end ? m - 1 : 0, x = w.p[i * 3], z = w.p[i * 3 + 2];
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
          for (const [o, oe] of grid.get(key(x + dx * 4, z + dz * 4)) ?? []) {
            if (o === w) continue;
            const j = oe ? o.p.length / 3 - 1 : 0;
            if (Math.hypot(o.p[j * 3] - x, o.p[j * 3 + 2] - z) < 3.5 && !w.ends[end].includes(o)) w.ends[end].push(o);
          }
        }
      }
    }
  }

  private at(w: Walk, s: number, out: { x: number; y: number; z: number; dx: number; dz: number }) {
    const cum = w.cum, p = w.p;
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
    const sl = cum[hi] - cum[lo];
    const t = sl > 1e-4 ? Math.min(1, Math.max(0, (s - cum[lo]) / sl)) : 0;
    out.x = p[lo * 3] + (p[hi * 3] - p[lo * 3]) * t;
    out.y = p[lo * 3 + 1] + (p[hi * 3 + 1] - p[lo * 3 + 1]) * t;
    out.z = p[lo * 3 + 2] + (p[hi * 3 + 2] - p[lo * 3 + 2]) * t;
    const l = Math.max(sl, 1e-4);
    out.dx = (p[hi * 3] - p[lo * 3]) / l; out.dz = (p[hi * 3 + 2] - p[lo * 3 + 2]) / l;
  }
  private pt = { x: 0, y: 0, z: 0, dx: 0, dz: 1 };

  private expected(px: number, pz: number) {
    let n = 0;
    for (const w of this.walks) if (Math.hypot(w.mx - px, w.mz - pz) < this.radius) n += w.len * w.rho;
    return Math.min(this.max, Math.round(n));
  }

  private spawn(p: Ped, px: number, pz: number, minD: number, fx: number, fz: number) {
    const cand: Walk[] = [], wt: number[] = [];
    let tot = 0;
    for (const w of this.walks) {
      const d = Math.hypot(w.mx - px, w.mz - pz);
      if (d > this.radius + w.len / 2 || d < minD - w.len / 2) continue;
      const k = w.len * w.rho; cand.push(w); wt.push(k); tot += k;
    }
    for (let tries = 0; tries < 10 && tot > 0; tries++) {
      let r = this.rnd() * tot, w = cand[0];
      for (let i = 0; i < cand.length; i++) { r -= wt[i]; if (r <= 0) { w = cand[i]; break; } }
      const s = this.rnd() * w.len;
      this.at(w, s, this.pt);
      const d = Math.hypot(this.pt.x - px, this.pt.z - pz);
      if (d > this.radius || d < minD) continue;
      if (minD > 0 && tries < 7 && (this.pt.x - px) * fx + (this.pt.z - pz) * fz > 0 && d < 70) continue;
      p.active = true; p.walk = w; p.s = s; p.dir = this.rnd() < 0.5 ? 1 : -1;
      p.off = (this.rnd() - 0.5) * 1.4;
      p.speed = 1.05 + this.rnd() * 0.6;
      p.state = this.rnd() < 0.12 ? 'idle' : 'walk'; p.t = 2 + this.rnd() * 6;
      p.pitch = 0; p.roll = 0; p.arms = 0;
      this.place(p);
      return true;
    }
    p.active = false;
    return false;
  }

  private place(p: Ped) {
    this.at(p.walk, p.s, this.pt);
    const nx = -this.pt.dz * p.dir, nz = this.pt.dx * p.dir;
    p.x = this.pt.x + nx * p.off; p.y = this.pt.y; p.z = this.pt.z + nz * p.off;
    p.yaw = Math.atan2(this.pt.dx * p.dir, this.pt.dz * p.dir);
  }

  update(dt: number, ses: Session) {
    const P = ses.player, px = P.pos.x, pz = P.pos.z;
    const cam = ses.camera.basis();
    this.recount -= dt;
    if (this.recount <= 0) { this.recount = 2; this.target = this.expected(px, pz); }
    let active = 0;
    for (const p of this.peds) if (p.active) active++;
    const first = active === 0;
    for (const p of this.peds) {
      if (active >= this.target) break;
      if (p.active) continue;
      if (!this.spawn(p, px, pz, first ? 6 : 70, cam.fx, cam.fz)) break;
      active++;
    }
    const pvx = P.vel.x, pvz = P.vel.z, ps2 = pvx * pvx + pvz * pvz;
    let dives = 0;
    for (const p of this.peds) {
      if (!p.active) continue;
      const rx = p.x - px, rz = p.z - pz, d = Math.hypot(rx, rz);
      if (d > this.radius + 20 && p.state === 'walk') {
        if (active > this.target) { p.active = false; active--; } else this.spawn(p, px, pz, 90, cam.fx, cam.fz);
        continue;
      }
      p.cd -= dt;
      // see the skater coming?
      if ((p.state === 'walk' || p.state === 'idle' || p.state === 'return') && p.cd <= 0 && d < 9 && Math.abs(P.pos.y - p.y) < 2.2) {
        let threat = false;
        if (ps2 > 25) {
          const tc = -(rx * pvx + rz * pvz) / ps2; // time of closest approach
          if (tc > -0.05 && tc < 0.9) {
            const mx = rx + pvx * tc, mz = rz + pvz * tc;
            if (Math.hypot(mx, mz) < 1.7) threat = true;
          }
        }
        if (d < 1.0 && ps2 > 4) threat = true;
        if (threat) {
          const sp = Math.sqrt(ps2) || 1;
          // dive sideways off the skater's line
          let side = Math.sign(pvx * rz - pvz * rx) || (this.rnd() < 0.5 ? 1 : -1);
          let dx = (-pvz / sp) * side, dz = (pvx / sp) * side;
          if (ps2 <= 25) { dx = rx / (d || 1); dz = rz / (d || 1); side = 1; }
          const k = 4.2 + this.rnd() * 1.8;
          p.vx = dx * k + (pvx / sp) * 1.2; p.vz = dz * k + (pvz / sp) * 1.2; p.vy = 3.6 + this.rnd() * 1.2;
          p.yaw = Math.atan2(p.vx, p.vz);
          p.state = 'dive'; p.t = 0;
          if (dives++ < 2 && this.rnd() < 0.6) ses.sfx('yelp', v.set(p.x, p.y + 1.5, p.z), 0.8);
          continue;
        }
      }
      switch (p.state) {
        case 'walk': case 'idle': {
          if (p.state === 'idle') { p.t -= dt; if (p.t <= 0) { p.state = 'walk'; p.t = 8 + this.rnd() * 20; } }
          else {
            p.t -= dt;
            if (p.t <= 0) { if (this.rnd() < 0.25) { p.state = 'idle'; p.t = 1.5 + this.rnd() * 5; } else p.t = 8 + this.rnd() * 20; }
            p.s += p.dir * p.speed * dt;
            p.phase += p.speed * dt * 4.2;
            if (p.s < 0 || p.s > p.walk.len) this.turnAtEnd(p);
          }
          this.place(p);
          p.pitch *= 0.9; p.arms *= 0.9;
          break;
        }
        case 'dive': {
          p.t += dt;
          p.vy -= 16 * dt;
          const nx = p.x + p.vx * dt, nz = p.z + p.vz * dt;
          const g = this.world.groundAt(nx, nz, p.y + 0.6);
          if (g - p.y > 0.6) { p.vx *= -0.2; p.vz *= -0.2; } else { p.x = nx; p.z = nz; }
          p.y += p.vy * dt;
          p.pitch = Math.min(1.45, p.pitch + dt * 5.5);
          p.arms = Math.min(1, p.arms + dt * 6);
          p.phase += dt * 14;
          const gy = this.world.groundAt(p.x, p.z, p.y + 0.5);
          if (p.y <= gy && p.vy < 0) {
            p.y = gy; p.state = 'down'; p.t = 0.7 + this.rnd() * 0.9;
            ses.puffs.ring(v.set(p.x, p.y, p.z), 4, 1.2, 0.5, 0.5);
          }
          break;
        }
        case 'down': {
          p.t -= dt;
          p.vx *= Math.exp(-dt * 6); p.vz *= Math.exp(-dt * 6);
          const nx = p.x + p.vx * dt, nz = p.z + p.vz * dt;
          if (this.world.groundAt(nx, nz, p.y + 0.6) - p.y < 0.4) { p.x = nx; p.z = nz; p.y = this.world.groundAt(p.x, p.z, p.y + 0.5); }
          p.pitch = Math.min(1.5, p.pitch + dt * 4);
          p.arms *= 0.95;
          if (p.t <= 0) { p.state = 'getup'; p.t = 0.7; }
          break;
        }
        case 'getup': {
          p.t -= dt;
          p.pitch = Math.max(0, p.pitch - dt * 2.4);
          p.arms *= 0.9;
          if (p.t <= 0) { p.state = 'return'; p.cd = 1.5; }
          break;
        }
        case 'return': {
          this.at(p.walk, p.s, this.pt);
          const tx = this.pt.x + -this.pt.dz * p.dir * p.off, tz = this.pt.z + this.pt.dx * p.dir * p.off;
          const dx = tx - p.x, dz = tz - p.z, l = Math.hypot(dx, dz);
          if (l < 0.25) { p.state = 'walk'; p.t = 6 + this.rnd() * 10; break; }
          const step = Math.min(l, p.speed * 1.2 * dt);
          const nx = p.x + (dx / l) * step, nz = p.z + (dz / l) * step;
          // stuck (dived into a corner)? just pop back
          if (this.world.groundAt(nx, nz, p.y + 0.6) - p.y > 0.45 || p.t < -6) { this.place(p); p.state = 'walk'; break; }
          p.x = nx; p.z = nz; p.y = this.world.groundAt(p.x, p.z, p.y + 0.5);
          p.yaw = Math.atan2(dx, dz);
          p.phase += p.speed * dt * 5;
          p.t -= dt;
          break;
        }
      }
    }
    this.draw();
  }

  private turnAtEnd(p: Ped) {
    const atEnd = p.s > p.walk.len ? 1 : 0;
    const opts = p.walk.ends[atEnd];
    if (opts.length && this.rnd() < 0.85) {
      const o = opts[Math.floor(this.rnd() * opts.length)];
      // enter from whichever of its ends is here
      const ex = p.walk.p[(atEnd ? p.walk.p.length / 3 - 1 : 0) * 3], ez = p.walk.p[(atEnd ? p.walk.p.length / 3 - 1 : 0) * 3 + 2];
      const d0 = Math.hypot(o.p[0] - ex, o.p[2] - ez), m = o.p.length / 3;
      const d1 = Math.hypot(o.p[(m - 1) * 3] - ex, o.p[(m - 1) * 3 + 2] - ez);
      p.walk = o;
      if (d0 <= d1) { p.s = 0.01; p.dir = 1; } else { p.s = o.len - 0.01; p.dir = -1; }
    } else {
      p.dir = p.dir === 1 ? -1 : 1;
      p.s = Math.max(0, Math.min(p.walk.len, p.s));
    }
  }

  private draw() {
    let n = 0;
    const hairUsed = this.hairMesh.map(() => 0);
    const M = this.mesh;
    for (const p of this.peds) {
      if (!p.active) continue;
      // root: feet on the ground, then lean/fall forward about the hips
      q.setFromAxisAngle(UP, p.yaw);
      q2.setFromAxisAngle(XA, p.pitch);
      q.multiply(q2);
      const lift = Math.sin(Math.min(1, p.pitch / 1.5) * Math.PI / 2) * 0.16;
      mRoot.compose(v.set(p.x, p.y + lift, p.z), q, sc.setScalar(p.scale));
      const set = (m: THREE.InstancedMesh, i: number, x: number, y: number, z: number, rx: number, rz: number, col: THREE.Color) => {
        e.set(rx, 0, rz);
        mPart.makeRotationFromEuler(e).setPosition(x, y, z);
        mTmp.multiplyMatrices(mRoot, mPart);
        m.setMatrixAt(i, mTmp);
        m.setColorAt(i, col);
      };
      const walking = p.state === 'walk' || p.state === 'return';
      const swing = walking ? Math.sin(p.phase) * 0.55 : p.state === 'dive' ? Math.sin(p.phase) * 0.3 : 0;
      const armUp = p.arms * -2.8;
      set(M.torso, n, 0, 0.86, 0, 0, 0, p.shirt);
      set(M.head, n, 0, 1.45, 0, p.state === 'idle' ? 0.35 : 0, 0, p.skin);
      const hm = this.hairMesh[p.hair];
      set(hm, hairUsed[p.hair]++, 0, 1.45, 0, p.state === 'idle' ? 0.35 : 0, 0, p.hairC);
      set(M.arm, n * 2, 0.27, 1.38, 0, -swing * 0.8 + armUp, p.arms * 0.3 + 0.05, p.shirt);
      set(M.arm, n * 2 + 1, -0.27, 1.38, 0, swing * 0.8 + armUp + (p.state === 'idle' ? -1.1 : 0), -p.arms * 0.3 - 0.05, p.shirt);
      const a0 = -swing * 0.8 + armUp, a1 = swing * 0.8 + armUp + (p.state === 'idle' ? -1.1 : 0);
      set(M.hand, n * 2, 0.27, 1.38, 0, a0, p.arms * 0.3 + 0.05, p.skin);
      set(M.hand, n * 2 + 1, -0.27, 1.38, 0, a1, -p.arms * 0.3 - 0.05, p.skin);
      set(M.leg, n * 2, 0.1, 0.88, 0, swing - p.arms * 0.3, 0, p.pants);
      set(M.leg, n * 2 + 1, -0.1, 0.88, 0, -swing + p.arms * 0.5, 0, p.pants);
      set(M.shoe, n * 2, 0.1, 0.88, 0, swing - p.arms * 0.3, 0, p.shoe);
      set(M.shoe, n * 2 + 1, -0.1, 0.88, 0, -swing + p.arms * 0.5, 0, p.shoe);
      n++;
    }
    M.torso.count = M.head.count = n;
    M.arm.count = M.leg.count = M.hand.count = M.shoe.count = n * 2;
    this.hairMesh.forEach((m, i) => { m.count = hairUsed[i]; });
    for (const m of [...Object.values(M), ...this.hairMesh]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  get activeCount() { return this.peds.filter((p) => p.active).length; }
}
