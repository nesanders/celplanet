import * as THREE from 'three';
import type { MapData } from '../geo/mapdata';
import type { Ride, SlideLine } from '../geo/parks';
import { World, Rail, Oriented, type Pose, type Surface } from './collision';
import type { RoadIndex } from './props';
import { Paint } from './paint';
import { clamp, mulberry32 } from '../core/math';

// The rides that aren't roller coasters, where the map marks them: big wheels, carousels, drop
// towers, chair swings, swinging ships and pendulums, spinning cups, little planes, dodgems, and
// water slides and flumes along their mapped lines. The parts that stand still are painted into the
// park's shared meshes; what turns is one small mesh per ride, moved only while you're near.

const TAU = Math.PI * 2;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const PAL = [0xff4f6a, 0x2fb4ee, 0xffc628, 0x8a5ae8, 0x3ac87a, 0xff8a34, 0xff7ac0, 0x24c8bc];
const CREAM = 0xfff6e0, INKY = 0x4a3a78, GOLD = 0xffd04a, STEEL = 0xe8e4f4;

export interface Rides {
  group: THREE.Group;
  movers: THREE.Object3D[];
  counts: Record<string, number>;
  /** where each ride stands and how wide it is, for queues, stalls and the map */
  sites: { x: number; z: number; r: number; name?: string; kind: string }[];
  update(dt: number, t: number, who: THREE.Vector3 | null, far: number): void;
}
interface Live { x: number; z: number; r: number; objs: THREE.Object3D[]; tick(t: number): void; /** moving parts to stand on */ tops?: Surface[] }

/** the top of something that goes up and down: round (or square), its height by how far out from the middle */
class Top implements Surface {
  minX = 0; maxX = 0; minZ = 0; maxZ = 0; deck = true;
  readonly pose: Pose = { x: 0, y: 0, z: 0, yaw: 0, spin: true };
  constructor(readonly name: string, private r: number, private prof: (d: number) => number, private square = false) {}
  at(x: number, y: number, z: number) { const p = this.pose, r = this.r; p.x = x; p.y = y; p.z = z; this.minX = x - r; this.maxX = x + r; this.minZ = z - r; this.maxZ = z + r; }
  height(x: number, z: number) {
    const p = this.pose, dx = Math.abs(x - p.x), dz = Math.abs(z - p.z), d = this.square ? Math.max(dx, dz) : Math.hypot(dx, dz);
    return d > this.r ? -Infinity : p.y + this.prof(d);
  }
}

export function buildRides(md: MapData, world: World, roads: RoadIndex, P: Paint, D: Paint, L: Paint, mat: THREE.Material, seed: number): Rides {
  const group = new THREE.Group(), live: Live[] = [], counts: Record<string, number> = {}, sites: Rides['sites'] = [];
  group.name = 'rides';
  const count = (k: string) => { counts[k] = (counts[k] ?? 0) + 1; };
  const rnd = mulberry32(seed ^ 0x71de5);

  /** what a ride moves: painted once, then only its transform changes */
  const part = (paint: (p: Paint) => void): THREE.Mesh => {
    const p = new Paint(); paint(p);
    const m = p.build(mat)[0];
    group.add(m);
    return m;
  };
  const inst = (paint: (p: Paint) => void, n: number): THREE.InstancedMesh => {
    const p = new Paint(); paint(p);
    const one = p.build(mat)[0], m = new THREE.InstancedMesh(one.geometry, mat, n);
    m.frustumCulled = false;
    group.add(m);
    return m;
  };
  const bulb = (x: number, y: number, z: number, k: number, r = 0.24) => L.geo(new THREE.OctahedronGeometry(r), [0xffe08a, 0xff8ab8, 0x8ae4ff, 0xb8ff9a][k & 3], new THREE.Matrix4().setPosition(x, y, z));
  /** a round deck to step (or ollie) up on, with an edge to grind */
  const deck = (x: number, z: number, base: number, r: number, h: number, hex: number) => {
    P.geo(new THREE.CylinderGeometry(r, r + 0.15, h + 0.6, 20), hex, new THREE.Matrix4().setPosition(x, base + h / 2 - 0.3, z));
    world.add(new Oriented(x, z, 0, base, -r, r, -r, r, (u, v) => (u * u + v * v <= r * r ? h : -Infinity), 'ride deck'));
    if (h > 0.3) ring(x, z, base + h + 0.03, r, 'ride deck');
  };
  const ring = (x: number, z: number, y: number, r: number, name: string, n = 16) => {
    for (let k = 0; k < n; k++) { const a = (k / n) * TAU, b = ((k + 1) / n) * TAU; world.addRail(new Rail(V(x + Math.cos(a) * r, y, z + Math.sin(a) * r), V(x + Math.cos(b) * r, y, z + Math.sin(b) * r), name, 'coping')); }
  };
  const solid = (x: number, z: number, base: number, r: number, h: number) => world.add(new Oriented(x, z, 0, base, -r, r, -r, r, (u, v) => (u * u + v * v <= r * r ? h : -Infinity), 'ride'));
  /** a striped cone of canvas */
  const tent = (p: Paint, x: number, y: number, z: number, r: number, h: number, a: number, b: number, sides = 16) => {
    const top = V(x, y + h, z);
    for (let k = 0; k < sides; k++) {
      const q = (k / sides) * TAU, w = ((k + 1) / sides) * TAU, e = V(x + Math.cos(q) * r, y, z + Math.sin(q) * r), f = V(x + Math.cos(w) * r, y, z + Math.sin(w) * r), hex = k % 2 ? a : b;
      p.tri(f, e, top, hex);
      // the scalloped edge hanging down, seen from both sides
      const m = V((e.x + f.x) / 2, y - Math.max(0.45, r * 0.09), (e.z + f.z) / 2);
      p.tri(e, f, m, hex); p.tri(f, e, m, hex);
      p.tri(e, f, V(x, y + 0.05, z), CREAM);
    }
  };

  const site = (r: Ride, want: number): { base: number; r: number } | null => {
    const R = r.hl > 0 ? clamp(Math.min(r.hl, Math.max(r.hw, r.hl * 0.55)), 3, 40) : want;
    // indoors (a carousel in a mall), in the water or on the road: not ours to build
    let hi = -Infinity;
    for (let k = 0; k < 9; k++) {
      const a = (k / 8) * TAU, d = k === 8 ? 0 : Math.min(R, want) * 0.8, x = r.x + Math.cos(a) * d, z = r.z + Math.sin(a) * d;
      const t = world.terrainAt(x, z);
      if (world.groundAt(x, z, t + 60) - t > 2) return null;
      hi = Math.max(hi, t);
    }
    if (!isNaN(world.waterAt(r.x, r.z)) || roads.clearance(r.x, r.z, true) < 2) return null;
    return { base: hi, r: R };
  };

  md.rides.forEach((r, i) => {
    const c0 = PAL[(i * 3 + (seed & 7)) % 8], c1 = PAL[(i * 3 + 3 + (seed & 7)) % 8], { x, z } = r;
    const go = (want: number, f: (base: number, R: number) => void, name: string) => {
      const s = site(r, want);
      if (!s) return;
      f(s.base, s.r);
      count(name);
      sites.push({ x, z, r: Math.max(s.r, 3), name: r.name, kind: r.kind });
    };
    const keep = (objs: THREE.Object3D[], R: number, tick: (t: number) => void, tops?: Surface[]) => { live.push({ x, z, r: R, objs, tick, tops }); tick(0); };
    /** a turning floor of radius R, h above the base, to stand on and be carried round by */
    const turntable = (base: number, R: number, h: number, name: string): Pose => {
      const o = world.add(new Oriented(x, z, 0, base, -R, R, -R, R, (u, v) => (u * u + v * v <= R * R ? h : -Infinity), name));
      return o.pose = { x, y: base, z, yaw: 0, spin: true };
    };
    const ux = Math.cos(r.ang), uz = Math.sin(r.ang), yaw = -r.ang, ph = rnd() * 10;
    switch (r.kind) {
      case 'wheel': go(10, (base) => {
        const R = clamp(r.h ? (r.h - 3) / 2 : r.hl || 11, 6, 66), hub = V(x, base + R + 3, z), wid = clamp(R * 0.07, 0.8, 2.4), nx = -uz, nz = ux;
        // legs either side, and the axle
        for (const s of [-1, 1]) for (const e of [-1, 1]) {
          const f = V(x + ux * e * R * 0.42 + nx * s * (wid + R * 0.1), base - 0.4, z + uz * e * R * 0.42 + nz * s * (wid + R * 0.1));
          P.bar(f, V(hub.x + nx * s * wid * 1.3, hub.y, hub.z + nz * s * wid * 1.3), 0.16 + R * 0.013, CREAM, 6);
          solid(f.x, f.z, base, 0.2 + R * 0.013, 3);
        }
        P.bar(V(hub.x + nx * wid * 1.5, hub.y, hub.z + nz * wid * 1.5), V(hub.x - nx * wid * 1.5, hub.y, hub.z - nz * wid * 1.5), 0.3 + R * 0.02, c1, 8);
        P.box(R * 0.9, 0.5, wid * 2 + 3, x, base + 0.1, z, 0xe0d8f0, yaw);
        world.add(new Oriented(x, z, r.ang, base, -R * 0.45, R * 0.45, -wid - 1.5, wid + 1.5, () => 0.35, 'ride deck'));
        const n = Math.round(clamp(R * 1.1, 10, 32)), q = R * 0.012 + 0.09;
        const wheel = part((p) => {
          for (const s of [-1, 1]) for (let k = 0; k < n; k++) {
            const a = (k / n) * TAU, b = ((k + 1) / n) * TAU, A = V(Math.cos(a) * R, Math.sin(a) * R, s * wid), B = V(Math.cos(b) * R, Math.sin(b) * R, s * wid);
            p.bar(A, B, q * 1.3, c0, 4);
            p.bar(A.clone().setZ(s * wid).multiplyScalar(0.72).setZ(s * wid), B.clone().multiplyScalar(0.72).setZ(s * wid), q, c1, 3);
            p.bar(V(0, 0, s * wid * 1.1), A, q * 0.7, CREAM, 3);
            if (s > 0) p.bar(A, V(A.x, A.y, -wid), q, c1, 3);
          }
        });
        wheel.position.copy(hub); wheel.rotation.order = 'YXZ'; wheel.rotation.y = yaw;
        const g = clamp(R * 0.055, 0.85, 2.2);
        const cars = inst((p) => { p.geo(new THREE.CylinderGeometry(g, g * 0.75, g * 0.9, 8), 0xffffff, new THREE.Matrix4().setPosition(0, -g * 1.5, 0)); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) p.bar(V(a * g * 0.8, -g * 1.1, b * g * 0.8), V(a * g * 0.8, -g * 0.3, b * g * 0.8), 0.05, CREAM, 3); p.geo(new THREE.ConeGeometry(g * 1.15, g * 0.7, 8), GOLD, new THREE.Matrix4().setPosition(0, 0, 0)); }, n);
        const col = new THREE.Color(), M = new THREE.Matrix4(), rot = new THREE.Matrix4().makeRotationY(yaw);
        const tops = Array.from({ length: n }, () => new Top('big wheel', g * 1.12, (d) => g * 0.35 - d * 0.6));
        for (let k = 0; k < n; k++) cars.setColorAt(k, col.set(PAL[k % 8]));
        for (let k = 0; k < n * 2; k++) { const a = (k / n) * Math.PI; bulb(hub.x + ux * Math.cos(a) * (R + 0.4), hub.y + Math.sin(a) * (R + 0.4), hub.z + uz * Math.cos(a) * (R + 0.4), k, 0.2 + R * 0.006); }
        keep([wheel, cars], R, (t) => {
          const a = ph + t * 0.9 / Math.sqrt(R);
          wheel.rotation.z = a;
          for (let k = 0; k < n; k++) { const b = a + (k / n) * TAU; M.copy(rot).setPosition(hub.x + ux * Math.cos(b) * R, hub.y + Math.sin(b) * R, hub.z + uz * Math.cos(b) * R); cars.setMatrixAt(k, M); tops[k].at(hub.x + ux * Math.cos(b) * R, hub.y + Math.sin(b) * R, hub.z + uz * Math.cos(b) * R); }
          cars.instanceMatrix.needsUpdate = true;
        }, tops);
      }, 'big wheels'); break;

      case 'carousel': go(6, (base, R0) => {
        const R = clamp(R0, 4, 12), y = base + 0.45, top = 4.2 + R * 0.12;
        deck(x, z, base, R, 0.45, c1);
        P.geo(new THREE.CylinderGeometry(R * 0.16, R * 0.2, top, 10), GOLD, new THREE.Matrix4().setPosition(x, y + top / 2, z)); solid(x, z, base, R * 0.2, 3);
        const nH = Math.round(R * 2), floor = turntable(base, R * 0.96, 0.59, 'carousel');
        const turn = part((p) => {
          tent(p, 0, top, 0, R * 1.06, R * 0.42, c0, CREAM, 18);
          p.geo(new THREE.SphereGeometry(0.35, 8, 6), GOLD, new THREE.Matrix4().setPosition(0, top + R * 0.44, 0));
          p.geo(new THREE.CylinderGeometry(R * 0.96, R * 0.96, 0.12, 24), 0xffe8c0, new THREE.Matrix4().setPosition(0, 0.08, 0));
          for (let k = 0; k < nH; k++) {
            const a = (k / nH) * TAU, d = R * (k % 2 ? 0.82 : 0.58), m = new THREE.Matrix4().makeRotationY(-a).setPosition(Math.cos(a) * d, 0, Math.sin(a) * d), hex = [0xffffff, 0xf0b070, 0xffd8e8, 0xb8a0ff][k % 4];
            const up = 1.15 + (k % 3) * 0.2, b = (w: number, h: number, l: number, bx: number, by: number, bz: number, c: number, rx = 0) => p.geo(new THREE.BoxGeometry(w, h, l).rotateX(rx).translate(bx, by, bz), c, m);
            p.bar(V(Math.cos(a) * d, 0.1, Math.sin(a) * d), V(Math.cos(a) * d, top, Math.sin(a) * d), 0.045, GOLD, 4);
            // a horse: barrel, neck, head, legs galloping, saddle and tail
            b(0.34, 0.42, 1.05, 0, up, 0, hex); b(0.22, 0.62, 0.3, 0, up + 0.42, 0.52, hex, 0.5); b(0.2, 0.24, 0.5, 0, up + 0.7, 0.78, hex, 0.35);
            b(0.38, 0.16, 0.42, 0, up + 0.26, -0.05, PAL[k % 8]); b(0.1, 0.5, 0.1, 0, up + 0.02, -0.62, 0x7a4a3a, -0.4); b(0.06, 0.55, 0.22, 0, up + 0.52, 0.36, 0x7a4a3a, 0.5);
            for (const [lx, lz, q] of [[-0.12, 0.42, -0.7], [0.12, 0.42, -0.2], [-0.12, -0.42, 0.7], [0.12, -0.42, 0.3]]) b(0.1, 0.6, 0.1, lx, up - 0.42, lz + q * -0.25, hex, q);
          }
        });
        turn.position.set(x, y, z);
        for (let k = 0; k < 20; k++) { const a = (k / 20) * TAU; bulb(x + Math.cos(a) * R * 1.07, y + top + 0.05, z + Math.sin(a) * R * 1.07, k); }
        keep([turn], R, (t) => { floor.yaw = turn.rotation.y = -(ph + t * 0.55); });
      }, 'carousels'); break;

      case 'drop': go(5, (base) => {
        const H = clamp(r.h ?? 34 + rnd() * 16, 16, 125), w = 1 + H * 0.008;
        deck(x, z, base, 5, 0.4, 0xd8d0ec);
        for (const [a, b] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) P.bar(V(x + a * w, base, z + b * w), V(x + a * w, base + H, z + b * w), 0.17, c0, 4);
        const n = Math.round(H / 3.4), S: [number, number][] = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
        for (let k = 0; k < n; k++) for (let e = 0; e < 4; e++) { const p = S[e], q = S[(e + 1) % 4], y0 = base + (k / n) * H, y1 = base + ((k + 1) / n) * H; P.bar(V(x + p[0] * w, y0, z + p[1] * w), V(x + q[0] * w, y1, z + q[1] * w), 0.08, CREAM, 3); if (k % 2) P.bar(V(x + p[0] * w, y1, z + p[1] * w), V(x + q[0] * w, y1, z + q[1] * w), 0.08, c0, 3); }
        solid(x, z, base, w + 0.3, H);
        P.geo(new THREE.CylinderGeometry(w * 2.1, w * 1.5, 1.6, 8), c1, new THREE.Matrix4().setPosition(x, base + H + 0.8, z)); P.geo(new THREE.ConeGeometry(w * 2.1, 3, 8), c0, new THREE.Matrix4().setPosition(x, base + H + 3.1, z));
        for (let k = 0; k < H; k += 3) for (const s of [1, -1]) bulb(x + s * (w + 0.25), base + k + 1, z + s * (w + 0.25), k / 3);
        const car = part((p) => {
          for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU, c = Math.cos(a), s = Math.sin(a), d = w + 0.75; p.box(k % 2 ? 0.7 : w * 2 + 2.2, 0.6, k % 2 ? w * 2 + 2.2 : 0.7, s * d, 0.3, c * d, c1); }
          for (let k = 0; k < 12; k++) { const q = Math.floor(k / 3), o = (k % 3 - 1) * w * 0.8, d = w + 1.35, a = (q / 4) * TAU, X = Math.sin(a) * d + Math.cos(a) * o, Z = Math.cos(a) * d - Math.sin(a) * o; p.box(0.5, 1.0, 0.5, X, 0.9, Z, PAL[k % 8]); p.box(0.28, 0.3, 0.28, X, 1.6, Z, [0xf0b890, 0x8a5a3c, 0xd89868][k % 3]); }
        });
        car.position.set(x, base, z);
        const seats = new Top('drop tower', w + 1.65, (d) => (d > w + 0.3 ? 0.6 : -Infinity), true);
        // up slowly, a long pause at the top, then down
        const T = 9 + H * 0.12 + 4 + 5, upT = H * 0.12 + 4, fall = Math.sqrt((2 * (H - 5)) / 16);
        keep([car], 8, (t) => {
          const q = (ph * 3 + t) % T, e = q - upT - 3;
          car.position.y = base + 1 + (q < upT ? (q / upT) * (H - 4) : e < 0 ? H - 4 : Math.max(e < fall ? 0 : Math.max(0, Math.sin((e - fall) * 4) * 3 * Math.exp((fall - e) * 2)), H - 4 - 8 * e * e));
          seats.at(x, car.position.y, z);
        }, [seats]);
      }, 'drop towers'); break;

      case 'swings': go(8, (base, R0) => {
        const R = clamp(R0 * 0.62, 3.6, 9), H = clamp(r.h ?? R * 1.7, 8, 40);
        deck(x, z, base, R * 0.9, 0.4, 0xffe0b8);
        P.geo(new THREE.CylinderGeometry(R * 0.12, R * 0.17, H, 8), c1, new THREE.Matrix4().setPosition(x, base + H / 2, z)); solid(x, z, base, R * 0.17, H);
        const top = part((p) => {
          tent(p, 0, 0, 0, R, R * 0.36, c0, CREAM, 16);
          p.geo(new THREE.SphereGeometry(0.4, 8, 6), GOLD, new THREE.Matrix4().setPosition(0, R * 0.38, 0));
          for (let k = 0; k < 20; k++) { const a = (k / 20) * TAU, d = R * (k % 2 ? 0.95 : 0.7), l = H * 0.5, o = l * 0.62, A = V(Math.cos(a) * d, 0, Math.sin(a) * d), B = V(Math.cos(a) * (d + o), -l * 0.78, Math.sin(a) * (d + o)); p.bar(A, B, 0.035, STEEL, 3); p.box(0.5, 0.12, 0.45, B.x, B.y, B.z, PAL[k % 8], -a); p.box(0.36, 0.7, 0.36, B.x, B.y + 0.4, B.z, PAL[(k * 3) % 8], -a); p.box(0.26, 0.28, 0.26, B.x, B.y + 0.9, B.z, 0xe8b088, -a); }
        });
        top.position.set(x, base + H, z); top.rotation.order = 'YXZ';
        for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU; bulb(x + Math.cos(a) * R * 1.02, base + H + 0.1, z + Math.sin(a) * R * 1.02, k); }
        keep([top], R * 2, (t) => { top.rotation.y = -(ph + t * 0.9); top.rotation.x = 0.06 * Math.sin(t * 0.4); });
      }, 'chair swings'); break;

      case 'ship': case 'pendulum': go(8, (base) => {
        const ship = r.kind === 'ship', H = clamp(r.h ? r.h * 0.62 : ship ? 10 : 15, 8, 30), hw = ship ? 2.6 : 3.4, nx = -uz, nz = ux;
        for (const s of [-1, 1]) for (const e of [-1, 1]) { const f = V(x + ux * e * H * 0.42 + nx * s * hw, base - 0.3, z + uz * e * H * 0.42 + nz * s * hw); P.bar(f, V(x + nx * s * hw * 0.8, base + H, z + nz * s * hw * 0.8), 0.3, c1, 6); solid(f.x, f.z, base, 0.4, 3); }
        P.bar(V(x + nx * hw, base + H, z + nz * hw), V(x - nx * hw, base + H, z - nz * hw), 0.36, GOLD, 8);
        P.box(H * 0.9, 0.5, hw * 1.7, x, base, z, 0xe0d8f0, yaw); world.add(new Oriented(x, z, r.ang, base, -H * 0.45, H * 0.45, -hw * 0.85, hw * 0.85, () => 0.25, 'ride deck'));
        const l = H * 0.76;
        const swing = part((p) => {
          if (ship) {
            // a hull of ribs, curling up fore and aft
            const n = 8, S = (k: number) => { const u = (k / n) * 2 - 1; return { x: u * H * 0.52, y: -l + u * u * u * u * H * 0.26, w: 1.35 * (1 - 0.55 * u * u) }; };
            for (let k = 0; k < n; k++) {
              const a = S(k), b = S(k + 1);
              for (const s of [-1, 1]) { const q = [V(a.x, a.y, s * a.w), V(b.x, b.y, s * b.w), V(b.x, b.y - 1.3, 0), V(a.x, a.y - 1.3, 0)]; if (s > 0) p.quad(q[3], q[2], q[1], q[0], k % 2 ? 0xb86a3a : 0xa85a30); else p.quad(q[0], q[1], q[2], q[3], k % 2 ? 0xb86a3a : 0xa85a30); p.bar(V(a.x, a.y, s * a.w), V(b.x, b.y, s * b.w), 0.12, GOLD, 4); }
              p.quad(V(a.x, a.y - 0.25, -a.w), V(a.x, a.y - 0.25, a.w), V(b.x, b.y - 0.25, b.w), V(b.x, b.y - 0.25, -b.w), 0xe0a868);
              if (k > 0 && k < n) for (const s of [-0.5, 0.5]) { p.box(0.4, 0.7, 0.4, a.x, a.y + 0.2, s, PAL[(k * 2 + (s > 0 ? 1 : 0)) % 8]); p.box(0.28, 0.28, 0.28, a.x, a.y + 0.7, s, 0xe8b088); }
            }
            for (const e of [-1, 1]) for (const s of [-1, 1]) p.bar(V(0, 0, s * 0.9), V(e * H * 0.3, -l + 0.1, s * 1.1), 0.12, c0, 4);
            for (const e of [-1, 1]) p.geo(new THREE.ConeGeometry(0.35, 1.6, 6), GOLD, new THREE.Matrix4().setPosition(e * H * 0.52, -l + H * 0.26 + 0.8, 0));
          } else {
            p.bar(V(0, 0, 0), V(0, -l, 0), 0.32, c0, 6);
            p.geo(new THREE.CylinderGeometry(2.6, 2.2, 0.8, 14), c0, new THREE.Matrix4().setPosition(0, -l, 0)); p.geo(new THREE.CylinderGeometry(0.9, 1.4, 0.9, 10), GOLD, new THREE.Matrix4().setPosition(0, -l + 0.8, 0));
            for (let k = 0; k < 14; k++) { const a = (k / 14) * TAU; p.box(0.5, 0.95, 0.5, Math.cos(a) * 2.8, -l + 0.3, Math.sin(a) * 2.8, PAL[k % 8], -a); p.box(0.28, 0.28, 0.28, Math.cos(a) * 2.8, -l + 0.95, Math.sin(a) * 2.8, 0xe8b088, -a); }
          }
        });
        swing.position.set(x, base + H, z); swing.rotation.order = 'YXZ'; swing.rotation.y = yaw;
        for (let k = 0; k < 8; k++) for (const e of [-1, 1]) { const f = (k + 0.5) / 8; bulb(x + ux * e * H * 0.42 * (1 - f) + nx * hw * (1 - 0.2 * f) * 1.12, base + H * f, z + uz * e * H * 0.42 * (1 - f) + nz * hw * (1 - 0.2 * f) * 1.12, k); }
        const w = Math.sqrt(9.8 / l) * 0.9;
        keep([swing], H, (t) => { swing.rotation.z = Math.sin(ph + t * w) * (ship ? 0.95 : 1.35) * (0.62 + 0.38 * Math.sin(t * 0.09 + ph)); });
      }, r.kind === 'ship' ? 'pirate ships' : 'pendulums'); break;

      case 'cups': go(6, (base, R0) => {
        const R = clamp(R0, 4, 9);
        deck(x, z, base, R, 0.4, c0);
        const n = R > 6 ? 7 : 5, floor = turntable(base, R * 0.92, 0.48, 'teacups');
        const plate = part((p) => {
          p.geo(new THREE.CylinderGeometry(R * 0.92, R * 0.92, 0.12, 24), CREAM, new THREE.Matrix4());
          for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU; if (k % 2) p.tri(V(0, 0.08, 0), V(Math.cos(a + TAU / 12) * R * 0.9, 0.08, Math.sin(a + TAU / 12) * R * 0.9), V(Math.cos(a) * R * 0.9, 0.08, Math.sin(a) * R * 0.9), c1); }
          p.geo(new THREE.CylinderGeometry(0.35, 0.7, 2.2, 8), GOLD, new THREE.Matrix4().setPosition(0, 1.1, 0)); p.geo(new THREE.SphereGeometry(0.75, 8, 6), c0, new THREE.Matrix4().setPosition(0, 2.6, 0));
        });
        plate.position.set(x, base + 0.42, z);
        const cups = inst((p) => {
          p.geo(new THREE.CylinderGeometry(1.15, 0.7, 1.0, 10, 1, true), 0xffffff, new THREE.Matrix4().setPosition(0, 0.55, 0)); p.geo(new THREE.CylinderGeometry(1.05, 1.05, 0.05, 10), 0x6a4a5a, new THREE.Matrix4().setPosition(0, 0.62, 0)); p.geo(new THREE.CylinderGeometry(1.3, 1.1, 0.12, 10), 0xffffff, new THREE.Matrix4().setPosition(0, 0.06, 0));
          p.geo(new THREE.TorusGeometry(0.32, 0.08, 4, 8), 0xffffff, new THREE.Matrix4().setPosition(1.3, 0.6, 0));
          for (const [a, h] of [[0.4, 0], [2.6, 1], [4.5, 2]]) { p.box(0.4, 0.6, 0.4, Math.cos(a) * 0.6, 1.0, Math.sin(a) * 0.6, PAL[(h * 3 + 1) % 8]); p.box(0.27, 0.27, 0.27, Math.cos(a) * 0.6, 1.45, Math.sin(a) * 0.6, [0xf0b890, 0x8a5a3c, 0xd89868][h]); }
        }, n);
        const col = new THREE.Color(), M = new THREE.Matrix4();
        for (let k = 0; k < n; k++) cups.setColorAt(k, col.set(PAL[(k * 3 + 1) % 8]).lerp(new THREE.Color(0xffffff), 0.35));
        keep([plate, cups], R, (t) => {
          const a = ph + t * 0.6;
          floor.yaw = plate.rotation.y = -a;
          for (let k = 0; k < n; k++) { const b = a + (k / n) * TAU; M.makeRotationY(t * (k % 2 ? 1.6 : -1.3) + k).setPosition(x + Math.cos(b) * R * 0.66, base + 0.5, z + Math.sin(b) * R * 0.66); cups.setMatrixAt(k, M); }
          cups.instanceMatrix.needsUpdate = true;
        });
      }, 'spinning cups'); break;

      case 'planes': go(6, (base, R0) => {
        const R = clamp(R0 * 0.85, 3.6, 8), n = R > 5 ? 10 : 8;
        deck(x, z, base, R * 0.8, 0.35, c1);
        P.geo(new THREE.CylinderGeometry(0.6, 1.1, 2.6, 8), c0, new THREE.Matrix4().setPosition(x, base + 1.5, z)); P.geo(new THREE.SphereGeometry(0.8, 8, 6), GOLD, new THREE.Matrix4().setPosition(x, base + 3.4, z)); solid(x, z, base, 1.1, 4);
        const arms = inst((p) => {
          p.bar(V(0.8, 0, 0), V(R, 0, 0), 0.12, STEEL, 4);
          p.geo(new THREE.ConeGeometry(0.42, 2.2, 7).rotateX(Math.PI / 2), 0xffffff, new THREE.Matrix4().setPosition(R + 0.4, 0.1, 0.3)); p.box(2.1, 0.09, 0.55, R + 0.4, 0.1, 0.1, 0xffffff); p.box(0.8, 0.08, 0.3, R + 0.4, 0.1, -0.75, 0xffffff); p.box(0.08, 0.55, 0.35, R + 0.4, 0.38, -0.75, GOLD);
          p.box(0.3, 0.4, 0.3, R + 0.4, 0.55, -0.1, 0xffd23a); p.box(0.24, 0.25, 0.24, R + 0.4, 0.86, -0.1, 0xe8b088);
        }, n);
        const col = new THREE.Color(), M = new THREE.Matrix4(), E = new THREE.Euler(0, 0, 0, 'YXZ');
        for (let k = 0; k < n; k++) arms.setColorAt(k, col.set(PAL[k % 8]));
        for (let k = 0; k < 10; k++) { const a = (k / 10) * TAU; bulb(x + Math.cos(a) * 1.0, base + 2.9, z + Math.sin(a) * 1.0, k, 0.13); }
        keep([arms], R, (t) => {
          for (let k = 0; k < n; k++) { M.makeRotationFromEuler(E.set(0, ph - t * 0.75 + (k / n) * TAU, 0.24 + 0.2 * Math.sin(t * 0.8 + k * 1.7))).setPosition(x, base + 2.2, z); arms.setMatrixAt(k, M); }
          arms.instanceMatrix.needsUpdate = true;
        });
      }, 'plane rides'); break;

      case 'bumper': go(8, (base) => {
        const hl = clamp(r.hl || 9, 6, 18), hw = clamp(r.hw || 6, 4, 12), top = 4.6;
        const W = (u: number, v: number): [number, number] => [x + ux * u - uz * v, z + uz * u + ux * v];
        P.box(hl * 2, 0.9, hw * 2, x, base - 0.25, z, 0x5a5488, yaw);
        world.add(new Oriented(x, z, r.ang, base, -hl, hl, -hw, hw, () => 0.2, 'ride deck'));
        const edge = [W(-hl, -hw), W(hl, -hw), W(hl, hw), W(-hl, hw)];
        edge.forEach((a, k) => { const b = edge[(k + 1) % 4]; P.bar(V(a[0], base + 0.45, a[1]), V(b[0], base + 0.45, b[1]), 0.16, k % 2 ? c0 : c1, 4); });
        for (const u of [-1, 0, 1]) for (const v of [-1, 1]) { const [px, pz] = W(u * (hl - 0.3), v * (hw - 0.3)); P.bar(V(px, base, pz), V(px, base + top, pz), 0.16, CREAM, 6); solid(px, pz, base, 0.2, top); }
        P.box(hl * 2 + 1, 0.5, hw * 2 + 1, x, base + top + 0.2, z, c0, yaw); P.box(hl * 2 + 1.2, 0.2, hw * 2 + 1.2, x, base + top + 0.5, z, GOLD, yaw);
        world.add(new Oriented(x, z, r.ang, base + top + 0.6, -hl - 0.6, hl + 0.6, -hw - 0.6, hw + 0.6, () => 0, 'ride roof', false, true));
        const eave = [W(-hl - 0.6, -hw - 0.6), W(hl + 0.6, -hw - 0.6), W(hl + 0.6, hw + 0.6), W(-hl - 0.6, hw + 0.6)];
        eave.forEach((a, k) => { const b = eave[(k + 1) % 4], q = Math.round(Math.hypot(a[0] - b[0], a[1] - b[1]) / 1.6); world.addRail(new Rail(V(a[0], base + top + 0.62, a[1]), V(b[0], base + top + 0.62, b[1]), 'ride roof', 'coping')); for (let e = 0; e < q; e++) bulb(a[0] + (b[0] - a[0]) * e / q, base + top + 0.2, a[1] + (b[1] - a[1]) * e / q, e); });
        const n = Math.round(clamp(hl * hw / 9, 5, 14));
        const cars = inst((p) => { p.box(1.15, 0.35, 1.7, 0, 0.3, 0, INKY); p.box(1.0, 0.45, 1.5, 0, 0.55, 0, 0xffffff); p.box(0.45, 0.6, 0.4, 0, 0.95, -0.2, GOLD); p.box(0.28, 0.28, 0.28, 0, 1.4, -0.2, 0xe8b088); p.bar(V(0, 0.7, -0.7), V(0, top - 0.3, -0.7), 0.03, STEEL, 3); }, n);
        const col = new THREE.Color(), M = new THREE.Matrix4();
        for (let k = 0; k < n; k++) cars.setColorAt(k, col.set(PAL[k % 8]));
        const spot = (k: number, t: number) => W(Math.sin(t * (0.31 + (k % 5) * 0.07) + k * 2.1) * (hl - 1.5), Math.sin(t * (0.43 + (k % 4) * 0.06) + k * 1.3) * (hw - 1.5));
        keep([cars], hl, (t) => {
          for (let k = 0; k < n; k++) { const a = spot(k, t + ph), b = spot(k, t + ph + 0.1); M.makeRotationY(Math.atan2(b[0] - a[0], b[1] - a[1])).setPosition(a[0], base + 0.2, a[1]); cars.setMatrixAt(k, M); }
          cars.instanceMatrix.needsUpdate = true;
        });
      }, 'dodgems'); break;
    }
  });

  slides(md.slides, world, roads, P, D, count);

  return {
    group, counts, sites, movers: live.flatMap((l) => l.objs),
    update(_dt, t, who, far) {
      const lim = Math.min(far, 420);
      for (const l of live) {
        const d = who ? Math.hypot(who.x - l.x, who.z - l.z) - l.r : 0, on = d < (l.r > 18 ? far : lim);
        for (const o of l.objs) o.visible = on;
        // still (but there) from across the park
        if (on && d < 260) l.tick(t);
        if (l.tops && who && d < 12) for (const s of l.tops) if (Math.abs(s.minX + s.maxX - who.x * 2) < 24) world.dynamic.push(s);
      }
    },
  };
}

/** open troughs down from a tower, their lips there to grind */
function slides(list: SlideLine[], world: World, roads: RoadIndex, P: Paint, D: Paint, count: (k: string) => void) {
  const towers: { x: number; z: number; top: number }[] = [];
  list.forEach((s, i) => {
    let { pts } = s;
    const len0 = lineLen(pts);
    if (len0 < 8) return;
    // drawn from the top, unless the ground (or a pool at the end) says otherwise
    const E = pts.length, ga = world.terrainAt(pts[0], pts[1]), gb = world.terrainAt(pts[E - 2], pts[E - 1]);
    const wetA = !isNaN(world.waterAt(pts[0], pts[1])), wetB = !isNaN(world.waterAt(pts[E - 2], pts[E - 1]));
    if (gb - ga > 2.5 || (wetA && !wetB)) { const r: number[] = []; for (let k = E - 2; k >= 0; k -= 2) r.push(pts[k], pts[k + 1]); pts = r; }
    // evenly spaced, corners eased
    const X: number[] = [], Z: number[] = [], step = 1.5;
    let left = 0;
    for (let k = 0; k + 3 < pts.length; k += 2) { const dx = pts[k + 2] - pts[k], dz = pts[k + 3] - pts[k + 1], l = Math.hypot(dx, dz); let q = left; for (; q < l; q += step) { X.push(pts[k] + dx * q / l); Z.push(pts[k + 1] + dz * q / l); } left = q - l; }
    for (let e = 0; e < 3; e++) for (const A of [X, Z]) for (let k = 1; k < A.length - 1; k++) A[k] = (A[k - 1] + 2 * A[k] + A[k + 1]) / 4;
    const n = X.length;
    if (n < 5) return;
    const flat = s.kind !== 'slide', hi = s.kind === 'slide' ? clamp(3 + len0 * 0.085, 4, 15) : s.kind === 'flume' ? 5 : 0.7, hex = flat ? (s.kind === 'flume' ? 0x9a6a4a : STEEL) : PAL[i % 8], W = flat ? 0.8 : 0.75;
    const g = X.map((x, k) => { const w = world.waterAt(x, Z[k]); return isNaN(w) ? world.terrainAt(x, Z[k]) : w; });
    // a slide falls all the way; a flume climbs once and drops; a toboggan follows the hill
    const h = X.map((_, k) => { const f = k / (n - 1); return s.kind === 'slide' ? 0.35 + (hi - 0.35) * Math.pow(1 - f, 0.85) : s.kind === 'toboggan' ? 0.7 : 1.1 + (f > 0.45 && f < 0.75 ? Math.sin(((f - 0.45) / 0.3) * Math.PI) ** 2 * Math.min(12, len0 * 0.05) : 0); });
    const Y = g.map((v, k) => v + h[k]);
    if (s.kind === 'slide') for (let k = n - 2; k >= 0; k--) Y[k] = Math.max(Y[k], Y[k + 1] + 0.02);
    for (let e = 0; e < 5; e++) for (let k = 1; k < n - 1; k++) Y[k] = Math.max(g[k] + 0.3, (Y[k - 1] + 2 * Y[k] + Y[k + 1]) / 4);
    // (not through a building, nor across the traffic)
    const ok = X.map((x, k) => world.groundAt(x, Z[k], g[k] + 60) < Y[k] + 0.2 && !(Y[k] - g[k] < 4.6 && roads.clearance(x, Z[k], true) < 0.5));
    const at = (k: number) => { const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1), dx = X[b] - X[a], dz = Z[b] - Z[a], l = Math.hypot(dx, dz) || 1; return { x: X[k], y: Y[k], z: Z[k], rx: -dz / l, rz: dx / l }; };
    // the trough: floor, two sloping sides, and the lip, inside and out
    const cut: [number, number][] = [[-W, 0.55], [-W * 0.62, 0.1], [0, 0], [W * 0.62, 0.1], [W, 0.55]];
    const sec = (k: number) => { const p = at(k); return cut.map(([r, u]) => V(p.x + p.rx * r, p.y + u, p.z + p.rz * r)); };
    let A = sec(0), from = 0;
    const lipAt = (k: number, e: number) => { const p = at(k); return V(p.x + p.rx * e * W, p.y + 0.6, p.z + p.rz * e * W); };
    const inside = s.kind === 'flume' ? 0x7ad4f4 : s.kind === 'slide' ? 0xd8f6ff : 0xf6f4ff;
    for (let k = 2; k < n; k += 2) {
      const B = sec(k), good = ok[k] && ok[k - 1] && ok[k - 2];
      if (good) for (let e = 0; e < 4; e++) { P.quad(A[e], B[e], B[e + 1], A[e + 1], e === 1 || e === 2 ? inside : hex); P.quad(A[e + 1], B[e + 1], B[e], A[e], hex); }
      A = B;
      const p = at(k), foot = isNaN(world.waterAt(p.x, p.z)) ? world.groundAt(p.x, p.z, p.y) : world.terrainAt(p.x, p.z);
      if (good && k % 6 === 0 && p.y - foot > 0.9 && roads.clearance(p.x, p.z) > 0.6) { P.bar(V(p.x, foot - 0.3, p.z), V(p.x, p.y, p.z), 0.13, CREAM, 5); if (p.y - foot > 2) world.add(new Oriented(p.x, p.z, 0, foot, -0.15, 0.15, -0.15, 0.15, () => Math.min(2.4, p.y - foot - 1), 'ride')); }
      if (!good) { from = k; continue; }
      const bend = Math.abs(at(k).rx * at(from).rz - at(k).rz * at(from).rx) > 0.1;
      if (bend || k - from >= 8 || k + 2 >= n || !ok[k + 1] || !ok[Math.min(n - 1, k + 2)]) {
        for (const e of [-1, 1]) { const a = lipAt(from, e), b = lipAt(k, e); if (!world.railHitsWall(a, b)) world.addRail(new Rail(a, b, s.kind === 'slide' ? 'water slide' : s.kind === 'flume' ? 'log flume' : 'toboggan run', 'rail')); }
        from = k;
      }
    }
    count(s.kind === 'slide' ? 'water slides' : s.kind === 'flume' ? 'flumes' : 'toboggan runs');
    if (s.kind !== 'slide' || !ok[0]) return;
    // the tower at the top, shared by slides that start together
    const T = at(0);
    if (towers.some((q) => Math.hypot(q.x - T.x, q.z - T.z) < 7 && Math.abs(q.top - T.y) < 2.5)) return;
    towers.push({ x: T.x, z: T.z, top: T.y });
    const r = 1.9, base = world.terrainAt(T.x, T.z), cx = T.x + (X[0] - X[2]) / 3 * 1.2, cz = T.z + (Z[0] - Z[2]) / 3 * 1.2;
    if (roads.clearance(cx, cz) < 1.5) return;
    for (const [a, b] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) { P.bar(V(cx + a * r, base - 0.3, cz + b * r), V(cx + a * r, T.y + 2.8, cz + b * r), 0.13, CREAM, 5); world.add(new Oriented(cx + a * r, cz + b * r, 0, base, -0.15, 0.15, -0.15, 0.15, () => Math.max(0.5, T.y - base - 0.2), 'ride')); }
    P.box(r * 2 + 0.4, 0.25, r * 2 + 0.4, cx, T.y - 0.12, cz, 0xe8c890);
    world.add(new Oriented(cx, cz, 0, T.y, -r - 0.2, r + 0.2, -r - 0.2, r + 0.2, () => 0, 'slide tower', false, true));
    P.geo(new THREE.ConeGeometry(r * 1.75, 1.8, 4).rotateY(Math.PI / 4), PAL[(i + 3) % 8], new THREE.Matrix4().setPosition(cx, T.y + 3.6, cz));
    for (let y = base + 2.4; y < T.y - 1; y += 2.4) for (const e of [-1, 1]) { D.bar(V(cx - r, y, cz + e * r), V(cx + r, y, cz + e * r), 0.07, CREAM, 3); D.bar(V(cx + e * r, y, cz - r), V(cx + e * r, y, cz + r), 0.07, CREAM, 3); }
  });
}
const lineLen = (p: number[]) => { let l = 0; for (let k = 2; k < p.length; k += 2) l += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]); return l; };
