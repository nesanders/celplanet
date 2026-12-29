import * as THREE from 'three';
import { Paint } from '../paint';

// The people (and dogs) that belong to a place: local skaters in the bowl, swimmers, somebody at
// the pull-up bar. Each pose is one little figure in a few looks, drawn as instances, and each one
// repeats a loop of its own; only those near the skater are worked out or drawn.

export type Pose = 'ski' | 'sit' | 'ride' | 'hang' | 'lie' | 'swim' | 'stand' | 'kneel' | 'shovel' | 'dog';
interface Actor { pose: Pose; look: number; x: number; z: number; /** night too */ late: boolean; move: (t: number, m: THREE.Matrix4) => boolean }
interface Look { skin: number; hair: number; top: number; legs: number; shoe: number; hat?: number }
export const LOOKS: Look[] = [
  { skin: 0xf0b890, hair: 0x6a3a2a, top: 0xff4f6a, legs: 0x3a4a9a, shoe: 0xfff6e0, hat: 0x2fb4ee }, { skin: 0x8a5a3c, hair: 0x2a1c2c, top: 0xffc628, legs: 0x4a3a78, shoe: 0xff4f6a },
  { skin: 0xd89868, hair: 0x3a2432, top: 0x24c8bc, legs: 0xc8b48a, shoe: 0x3a3058, hat: 0xff8a34 }, { skin: 0x5a3a2c, hair: 0x1c1626, top: 0xfff6e0, legs: 0x2f6a5a, shoe: 0xffc628 },
];
const COATS = [0xc88a4a, 0x3a3040, 0xf4ead8, 0x8a5a3a];
const INKY = 0x3a2e5e, LIVE = 110, TAU = Math.PI * 2;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const at = (x: number, y: number, z: number) => new THREE.Matrix4().setPosition(x, y, z);

function head(q: Paint, l: Look, x: number, y: number, z: number, yaw = 0) {
  q.geo(new THREE.IcosahedronGeometry(0.135, 1), l.skin, at(x, y, z));
  q.geo(new THREE.SphereGeometry(0.152, 8, 5, 0, TAU, 0, 1.55).rotateX(-0.35).rotateY(yaw), l.hat ?? l.hair, at(x, y + 0.025, z));
  if (l.hat) q.geo(new THREE.BoxGeometry(0.17, 0.025, 0.15).translate(0, 0.05, 0.17).rotateY(yaw), l.hat, at(x, y, z));
}
export function figure(q: Paint, pose: Pose, l: Look, k: number) {
  const limb = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, r: number, hexA: number, hexB: number) => { q.bar(a, b, r, hexA, 5); q.bar(b, c, r * 0.88, hexB, 5); };
  if (pose === 'ride') {
    // side on, knees bent, front arm out ahead; the board runs along +z, the chest faces +x
    q.box(0.21, 0.025, 0.8, 0, 0.1, 0, INKY); q.box(0.19, 0.02, 0.12, 0, 0.125, 0.42, INKY); q.box(0.19, 0.02, 0.12, 0, 0.125, -0.42, INKY);
    for (const z of [-0.26, 0.26]) for (const x of [-0.09, 0.09]) q.box(0.05, 0.075, 0.075, x, 0.045, z, 0xfff6e0);
    for (const s of [-1, 1]) { limb(V(-0.05, 0.62, s * 0.1), V(0.17, 0.4, s * 0.26), V(-0.02, 0.18, s * 0.24), 0.08, l.legs, l.legs); q.box(0.27, 0.09, 0.12, 0.02, 0.155, s * 0.24, l.shoe); }
    q.bar(V(-0.05, 0.6, 0), V(0.12, 1.02, 0.03), 0.15, l.top, 7);
    limb(V(0.1, 0.99, 0.15), V(0.12, 0.88, 0.42), V(0.2, 0.98, 0.66), 0.055, l.top, l.skin); limb(V(0.08, 0.99, -0.13), V(-0.02, 0.84, -0.36), V(0.06, 0.98, -0.58), 0.055, l.top, l.skin);
    head(q, l, 0.18, 1.24, 0.08, 0.5);
  } else if (pose === 'hang') {
    // (hands on the bar at the origin)
    for (const s of [-1, 1]) { limb(V(s * 0.25, 0, 0), V(s * 0.27, -0.28, 0.03), V(s * 0.17, -0.52, 0), 0.05, l.skin, l.skin); limb(V(s * 0.08, -1.08, 0), V(s * 0.09, -1.45, 0.06), V(s * 0.08, -1.75, -0.12), 0.08, l.legs, l.skin); q.box(0.1, 0.09, 0.22, s * 0.08, -1.79, -0.08, l.shoe); }
    q.bar(V(0, -1.1, 0), V(0, -0.52, 0), 0.15, l.top, 7); head(q, l, 0, -0.32, 0.02);
  } else if (pose === 'lie') {
    // on its back along +z, head at the raised end behind
    q.bar(V(0, 0.16, 0), V(0, 0.36, -0.5), 0.15, l.top, 7);
    for (const s of [-1, 1]) { limb(V(s * 0.08, 0.15, 0.05), V(s * 0.1, 0.32, 0.42), V(s * 0.1, 0.1, 0.8), 0.075, l.legs, l.skin); limb(V(s * 0.17, 0.36, -0.45), V(s * 0.32, 0.45, -0.72), V(s * 0.1, 0.52, -0.82), 0.045, l.skin, l.skin); }
    head(q, l, 0, 0.5, -0.68); q.box(0.27, 0.05, 0.05, 0, 0.54, -0.555, INKY);
  } else if (pose === 'swim') {
    if (k % 2) q.geo(new THREE.TorusGeometry(0.38, 0.13, 6, 14).rotateX(Math.PI / 2), l.top, at(0, 0.05, 0));
    q.bar(V(0, -0.3, 0), V(0, 0.2, 0), 0.15, l.skin, 7); for (const s of [-1, 1]) limb(V(s * 0.16, 0.12, 0), V(s * 0.36, 0.14, 0.16), V(s * 0.4, 0.1, 0.42), 0.05, l.skin, l.skin);
    head(q, l, 0, 0.42, 0);
  } else if (pose === 'ski') {
    // crouched over a pair of skis, poles tucked
    for (const s of [-1, 1]) { limb(V(s * 0.09, 0.66, -0.14), V(s * 0.13, 0.42, 0.2), V(s * 0.13, 0.12, 0), 0.09, l.legs, l.legs); q.box(0.13, 0.12, 0.3, s * 0.13, 0.09, 0.03, l.shoe); q.box(0.11, 0.03, 1.7, s * 0.13, 0.02, 0.1, l.shoe); q.box(0.11, 0.03, 0.18, s * 0.13, 0.06, 1.0, l.shoe);
      limb(V(s * 0.18, 1.06, 0.14), V(s * 0.3, 0.84, 0.2), V(s * 0.26, 0.82, 0.46), 0.055, l.top, l.top); q.bar(V(s * 0.26, 0.88, 0.5), V(s * 0.34, 0.42, -0.6), 0.016, 0x4a3a78, 4); }
    q.bar(V(0, 0.62, -0.14), V(0, 1.12, 0.14), 0.18, l.top, 7); head(q, l, 0, 1.32, 0.22); q.geo(new THREE.SphereGeometry(0.17, 8, 6, 0, TAU, 0, 1.6), l.shoe, at(0, 1.34, 0.21)); q.box(0.26, 0.08, 0.06, 0, 1.32, 0.38, 0xffc628);
  } else if (pose === 'sit') {
    // on a seat at 0, feet dangling
    for (const s of [-1, 1]) { limb(V(s * 0.1, 0.1, 0), V(s * 0.11, 0.1, 0.4), V(s * 0.11, -0.3, 0.44), 0.085, l.legs, l.legs); q.box(0.11, 0.1, 0.25, s * 0.11, -0.36, 0.5, l.shoe); limb(V(s * 0.18, 0.56, 0), V(s * 0.25, 0.34, 0.14), V(s * 0.12, 0.24, 0.36), 0.05, l.top, l.skin); }
    q.bar(V(0, 0.06, 0), V(0, 0.62, -0.02), 0.17, l.top, 7); head(q, l, 0, 0.84, 0);
  } else if (pose === 'kneel') {
    // on both knees, one hand down, the other at work with a trowel at the origin's front
    for (const s of [-1, 1]) { limb(V(s * 0.1, 0.5, -0.12), V(s * 0.13, 0.09, 0.12), V(s * 0.13, 0.08, -0.32), 0.085, l.legs, l.legs); q.box(0.11, 0.1, 0.2, s * 0.13, 0.08, -0.4, l.shoe); }
    q.bar(V(0, 0.46, -0.12), V(0, 0.86, 0.2), 0.16, l.top, 7);
    limb(V(-0.17, 0.84, 0.18), V(-0.22, 0.5, 0.32), V(-0.18, 0.1, 0.42), 0.05, l.top, l.skin); limb(V(0.17, 0.84, 0.18), V(0.27, 0.52, 0.3), V(0.14, 0.2, 0.56), 0.05, l.top, l.skin);
    q.bar(V(0.14, 0.2, 0.56), V(0.11, 0.13, 0.66), 0.02, 0xe0a868, 4); q.box(0.09, 0.015, 0.14, 0.1, 0.1, 0.74, 0xe8e4f4);
    head(q, l, 0, 1.02, 0.34); q.geo(new THREE.CylinderGeometry(0.29, 0.29, 0.02, 10), 0xf4dca0, at(0, 1.1, 0.34)); q.geo(new THREE.CylinderGeometry(0.13, 0.15, 0.12, 10), 0xf4dca0, at(0, 1.16, 0.34));
  } else if (pose === 'shovel') {
    for (const s of [-1, 1]) { limb(V(s * 0.09, 0.82, -0.04), V(s * 0.13, 0.45, 0.08 * s), V(s * 0.15, 0.08, 0.16 * s), 0.085, l.legs, l.legs); q.box(0.11, 0.09, 0.26, s * 0.15, 0.045, 0.16 * s + 0.04, l.shoe); }
    q.bar(V(0, 0.8, -0.04), V(0, 1.3, 0.16), 0.17, l.top, 7);
    limb(V(-0.18, 1.24, 0.14), V(-0.2, 0.95, 0.36), V(0.02, 0.86, 0.52), 0.05, l.top, l.skin); limb(V(0.18, 1.24, 0.14), V(0.3, 1.0, 0.2), V(0.06, 1.08, 0.34), 0.05, l.top, l.skin);
    q.bar(V(0.08, 1.22, 0.24), V(-0.04, 0.3, 0.98), 0.022, 0xe0a868, 5); q.box(0.2, 0.03, 0.28, -0.05, 0.24, 1.08, 0x9aa4c0);
    head(q, l, 0, 1.52, 0.24); q.geo(new THREE.CylinderGeometry(0.29, 0.29, 0.02, 10), 0xf4dca0, at(0, 1.6, 0.24)); q.geo(new THREE.CylinderGeometry(0.13, 0.15, 0.12, 10), 0xf4dca0, at(0, 1.66, 0.24));
  } else if (pose === 'stand') {
    for (const s of [-1, 1]) { limb(V(s * 0.09, 0.82, 0), V(s * 0.1, 0.45, 0.02), V(s * 0.11, 0.08, 0), 0.085, l.legs, l.legs); q.box(0.11, 0.09, 0.26, s * 0.11, 0.045, 0.04, l.shoe); limb(V(s * 0.18, 1.32, 0), V(s * 0.27, 1.08, 0.03), V(s * 0.1, 1.12, 0.22), 0.055, l.top, l.skin); }
    q.bar(V(0, 0.8, 0), V(0, 1.38, 0), 0.17, l.top, 7); head(q, l, 0, 1.6, 0.02);
  } else {
    const c = COATS[k];
    q.geo(new THREE.CapsuleGeometry(0.13, 0.42, 3, 8).rotateX(Math.PI / 2), c, at(0, 0.42, 0)); q.geo(new THREE.IcosahedronGeometry(0.13, 1), c, at(0, 0.62, 0.36)); q.box(0.1, 0.09, 0.16, 0, 0.58, 0.5, c); q.box(0.05, 0.05, 0.04, 0, 0.61, 0.59, 0x2a1c2c);
    for (const s of [-1, 1]) { q.box(0.05, 0.16, 0.08, s * 0.12, 0.64, 0.32, k === 1 ? 0x5a4a5a : 0x6a4a3a); q.bar(V(s * 0.08, 0.38, 0.22), V(s * 0.08, 0.03, 0.34), 0.035, c, 4); q.bar(V(s * 0.08, 0.38, -0.22), V(s * 0.08, 0.03, -0.34), 0.035, c, 4); q.box(0.03, 0.04, 0.03, s * 0.055, 0.68, 0.475, 0x2a1c2c); }
    q.bar(V(0, 0.48, -0.32), V(0, 0.72, -0.5), 0.035, c, 4); q.geo(new THREE.TorusGeometry(0.12, 0.022, 4, 8).rotateX(0.7), 0xff4f6a, at(0, 0.53, 0.27));
  }
}

/** a path walked once round: where, which way, and when */
export interface Loop { pos: THREE.Vector3[]; rot: THREE.Quaternion[]; at: Float32Array; time: number }
/** time a closed run of points by how fast something rolling freely would go, losing height for speed (v0 at the first point) */
export function loopOf(pos: THREE.Vector3[], normal: (p: THREE.Vector3) => THREE.Vector3, v0: number, back = false): Loop {
  const n = pos.length, at = new Float32Array(n + 1), rot: THREE.Quaternion[] = [], M = new THREE.Matrix4(), top = pos.reduce((m, p) => Math.max(m, p.y), -Infinity);
  let was: THREE.Vector3 | null = null;
  for (let i = 0; i < n; i++) {
    const a = pos[(i + n - 1) % n], b = pos[(i + 1) % n], p = pos[i], up = normal(p), f = new THREE.Vector3().subVectors(b, a);
    // (there and back again: rolled backwards, not turned round)
    if (back && was && f.dot(was) < 0) f.negate();
    f.addScaledVector(up, -f.dot(up));
    if (f.lengthSq() < 1e-8) f.copy(was ?? new THREE.Vector3(1, 0, 0));
    f.normalize(); was = f.clone();
    const x = new THREE.Vector3().crossVectors(up, f).normalize();
    rot.push(new THREE.Quaternion().setFromRotationMatrix(M.makeBasis(x, up, f)));
    const v = Math.sqrt(v0 * v0 + 2 * 11 * Math.max(0, top - (p.y + pos[(i + 1) % n].y) / 2));
    at[i + 1] = at[i] + Math.max(0.004, p.distanceTo(pos[(i + 1) % n])) / v;
  }
  return { pos, rot, at, time: at[n] };
}

const P = new THREE.Vector3(), Q = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1);
export class Crew {
  readonly group = new THREE.Group();
  readonly list: Actor[] = [];
  private meshes = new Map<string, THREE.InstancedMesh>();
  private t = 0; private night = false;
  add(pose: Pose, look: number, x: number, z: number, move: Actor['move'], late = false) { this.list.push({ pose, look: look % 4, x, z, move, late }); }
  /** round and round a loop, `k` of the way along it to start */
  loop(pose: Pose, look: number, l: Loop, k: number, late = false, bob = 0) {
    const c = l.pos.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / l.pos.length);
    let i = 0;
    this.add(pose, look, c.x, c.z, (t, m) => {
      const s = (t + k * l.time) % l.time;
      if (s < l.at[i]) i = 0;
      while (l.at[i + 1] < s) i++;
      const f = (s - l.at[i]) / (l.at[i + 1] - l.at[i]), j = (i + 1) % l.pos.length;
      P.lerpVectors(l.pos[i], l.pos[j], f); Q.slerpQuaternions(l.rot[i], l.rot[j], f);
      if (bob) P.y += Math.abs(Math.sin(s * bob)) * 0.13;
      m.compose(P, Q, ONE);
      return true;
    }, late);
  }
  /** standing (or lying, or hanging) somewhere, with a small movement */
  still(pose: Pose, look: number, p: THREE.Vector3, yaw: number, wag: (t: number) => [dy: number, turn: number] = () => [0, 0], late = false) {
    this.add(pose, look, p.x, p.z, (t, m) => { const [dy, turn] = wag(t); m.makeRotationY(yaw + turn).setPosition(p.x, p.y + dy, p.z); return true; }, late);
  }
  build(mat: THREE.Material) {
    this.group.name = 'venue people';
    const n = new Map<string, number>();
    for (const a of this.list) { const k = a.pose + a.look; n.set(k, (n.get(k) ?? 0) + 1); }
    for (const [k, c] of n) {
      const q = new Paint(), look = +k.slice(-1); figure(q, k.slice(0, -1) as Pose, LOOKS[look], look);
      const m = new THREE.InstancedMesh(q.build(mat)[0].geometry, mat, c);
      m.frustumCulled = false; m.visible = false; m.count = 0; m.name = k;
      this.meshes.set(k, m); this.group.add(m);
    }
  }
  get movers(): THREE.Object3D[] { return [...this.meshes.values()]; }
  setNight(k: number) { this.night = k >= 0.5; }
  update(dt: number, who: THREE.Vector3 | null) {
    if (!this.list.length) return;
    this.t += dt;
    for (const m of this.meshes.values()) m.count = 0;
    if (who) for (const a of this.list) {
      if ((this.night && !a.late) || (a.x - who.x) ** 2 + (a.z - who.z) ** 2 > LIVE * LIVE) continue;
      const m = this.meshes.get(a.pose + a.look)!;
      if (!a.move(this.t, M4)) continue;
      m.setMatrixAt(m.count++, M4);
      // (nobody's skated through: you slide round them)
      const e = M4.elements, dx = who.x - e[12], dz = who.z - e[14], d = Math.hypot(dx, dz);
      if (d < BODY && who.y > e[13] - 1.5 && who.y < e[13] + 1.4) { const k = d > 0.02 ? BODY / d : 0; who.x = e[12] + (k ? dx * k : BODY); who.z = e[14] + dz * k; }
    }
    for (const m of this.meshes.values()) { m.visible = m.count > 0; if (m.visible) m.instanceMatrix.needsUpdate = true; }
  }
}
const M4 = new THREE.Matrix4();
/** how near somebody's middle yours can come */
const BODY = 0.55;
