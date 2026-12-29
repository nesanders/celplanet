import * as THREE from 'three';
import type { World, Surface, Pose } from '../collision';
import type { Actor, Session } from '../../game/session';
import { uploadUsed } from '../../render/instdirty';
import { Paint } from '../paint';

// Whatever goes round and round a place by itself: chairs on a lift, racing cars, dump trucks, golf
// carts, carriers in a port, the blades of a wind turbine. Each kind is one instanced mesh. What has
// a top can be stood on and takes you along; what's fast knocks you over. Moving belts are here too.

export interface Make {
  /** nose towards +z, on the ground at 0 */
  paint(q: Paint): void;
  /** flat tops to stand on: middle (x across, z along), half sizes, height */
  tops?: { x: number; z: number; hx: number; hz: number; h: number; under?: number }[];
  /** what it hits you with */
  body?: { wid: number; len: number; high: number };
  name: string;
}
export interface Path { pos: THREE.Vector3[]; rot: THREE.Quaternion[]; at: Float32Array; time: number }

/**
 * A run of points timed by a speed at each. Closed runs go round; open ones start again at the
 * beginning (`back`: they come back the way they went, facing about).
 */
export function pathOf(pts: THREE.Vector3[], speed: (i: number, bend: number) => number, o: { closed?: boolean; back?: boolean; level?: boolean } = {}): Path {
  let pos = pts;
  if (o.back) pos = [...pts, ...pts.slice(1, -1).reverse()];
  const n = pos.length, loop = o.closed || o.back, at = new Float32Array(n + 1), rot: THREE.Quaternion[] = [], M = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0);
  const f = new THREE.Vector3(), x = new THREE.Vector3(), y = new THREE.Vector3();
  const v = pos.map((p, i) => {
    const a = pos[loop ? (i + n - 1) % n : Math.max(0, i - 1)], b = pos[loop ? (i + 1) % n : Math.min(n - 1, i + 1)];
    f.subVectors(b, a); if (o.level) f.y = 0; if (f.lengthSq() < 1e-8) f.set(0, 0, 1); f.normalize();
    x.crossVectors(up, f).normalize(); y.crossVectors(f, x); rot.push(new THREE.Quaternion().setFromRotationMatrix(M.makeBasis(x, y, f)));
    const u1 = Math.atan2(p.x - a.x, p.z - a.z), u2 = Math.atan2(b.x - p.x, b.z - p.z), d = Math.hypot(b.x - a.x, b.z - a.z) / 2;
    return speed(i, Math.abs(Math.atan2(Math.sin(u2 - u1), Math.cos(u2 - u1))) / Math.max(1, d));
  });
  // (braking before the bends, and away from them no quicker than it can)
  for (let k = 0; k < 2 * n; k++) { const i = n - 1 - (k % n), j = (i + 1) % n; if (!loop && !j) continue; v[i] = Math.min(v[i], Math.sqrt(v[j] ** 2 + 2 * 14 * pos[i].distanceTo(pos[j]))); }
  for (let k = 0; k < 2 * n; k++) { const i = k % n, j = (i + 1) % n; if (!loop && !j) continue; v[j] = Math.min(v[j], Math.sqrt(v[i] ** 2 + 2 * 8 * pos[i].distanceTo(pos[j]))); }
  for (let i = 0; i < n; i++) at[i + 1] = at[i] + (i < n - 1 || loop ? Math.max(0.004, pos[i].distanceTo(pos[(i + 1) % n]) / Math.max(0.2, (v[i] + v[(i + 1) % n]) / 2)) : 0.001);
  return { pos, rot, at, time: at[n] };
}

class Top implements Surface {
  minX = 0; maxX = 0; minZ = 0; maxZ = 0; deck = true; under: number; name: string;
  pose: Pose; private c = 1; private s = 0; private rise = 0;
  constructor(private u: Unit, private q: NonNullable<Make['tops']>[0], name: string) { this.pose = u.pose; this.under = q.under ?? 0.3; this.name = name; }
  set() {
    const p = this.pose, r = Math.hypot(Math.abs(this.q.x) + this.q.hx, Math.abs(this.q.z) + this.q.hz);
    this.c = Math.cos(p.yaw); this.s = Math.sin(p.yaw); this.rise = this.u.rise;
    this.minX = p.x - r; this.maxX = p.x + r; this.minZ = p.z - r; this.maxZ = p.z + r;
  }
  height(x: number, z: number) {
    const dx = x - this.pose.x, dz = z - this.pose.z, a = dx * this.c - dz * this.s, b = dx * this.s + dz * this.c;
    return Math.abs(a - this.q.x) > this.q.hx || Math.abs(b - this.q.z) > this.q.hz ? -Infinity : this.pose.y + this.q.h + b * this.rise;
  }
}
interface Unit { kind: string; /** where it goes, and how far from there */ x: number; z: number; r: number; move(t: number, m: THREE.Matrix4): void; pose: Pose; rise: number; v: number; fresh: number; tops: Top[]; tint?: THREE.Color }

const M4 = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1), F = new THREE.Vector3(), D = new THREE.Vector3();

/** a moving belt outdoors: it only takes you if you're about this high there */
export interface Belt { ax: number; az: number; bx: number; bz: number; w: number; v: number; y(k: number): number }

export class Fleet implements Actor {
  readonly group = new THREE.Group();
  readonly belts: Belt[] = [];
  /** what goes off now and then, and takes you with it: how high it is at a moment */
  readonly blows: { x: number; z: number; r: number; y: number; h(t: number): number }[] = [];
  private makes = new Map<string, Make>();
  private units: Unit[] = [];
  private mesh = new Map<string, THREE.InstancedMesh>();
  private t = 0; private frame = 0; private hurt = 0;
  constructor(private world: World) { this.group.name = 'fleet'; }
  get size() { return this.units.length; }
  get movers(): THREE.Object3D[] { return [...this.mesh.values()]; }
  has(kind: string) { return this.makes.has(kind); }
  kind(id: string, m: Make) { if (!this.makes.has(id)) this.makes.set(id, m); return id; }
  add(kind: string, x: number, z: number, r: number, move: Unit['move'], tint?: number) {
    const u: Unit = { kind, x, z, r, move, pose: { x, y: 0, z, yaw: 0 }, rise: 0, v: 0, fresh: -9, tops: [], tint: tint === undefined ? undefined : new THREE.Color(tint) };
    u.tops = (this.makes.get(kind)!.tops ?? []).map((q) => new Top(u, q, this.makes.get(kind)!.name));
    this.units.push(u);
  }
  /** along a path, `k` of the way round it to begin with; `off` to its left */
  run(kind: string, l: Path, k: number, tint?: number, off = 0, lift = 0) {
    const c = l.pos.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / l.pos.length), r = l.pos.reduce((m, p) => Math.max(m, Math.hypot(p.x - c.x, p.z - c.z)), 0);
    let i = 0;
    this.add(kind, c.x, c.z, r, (t, m) => {
      const s = (t + k * l.time) % l.time;
      if (s < l.at[i]) i = 0;
      while (i < l.pos.length - 1 && l.at[i + 1] < s) i++;
      const f = (s - l.at[i]) / (l.at[i + 1] - l.at[i] || 1), j = (i + 1) % l.pos.length;
      P.lerpVectors(l.pos[i], l.pos[j], f); Q.slerpQuaternions(l.rot[i], l.rot[j], f);
      if (off) { F.set(1, 0, 0).applyQuaternion(Q); P.addScaledVector(F, off); }
      P.y += lift; m.compose(P, Q, ONE);
    }, tint);
  }
  build(mat: THREE.Material) {
    const n = new Map<string, number>();
    for (const u of this.units) n.set(u.kind, (n.get(u.kind) ?? 0) + 1);
    for (const [k, c] of n) {
      const q = new Paint(); this.makes.get(k)!.paint(q);
      const m = new THREE.InstancedMesh(q.build(mat)[0].geometry, mat, c);
      m.frustumCulled = false; m.count = 0; m.visible = false; m.name = `fleet ${k}`;
      if (this.units.some((u) => u.kind === k && u.tint)) m.setColorAt(0, new THREE.Color(0xffffff));
      this.mesh.set(k, m); this.group.add(m);
    }
  }
  /** runs after the traffic, which starts the list of moving surfaces afresh each frame */
  update(dt: number, s: Session) {
    if (!this.units.length && !this.belts.length && !this.blows.length) return;
    this.t += dt; this.frame++; this.hurt -= dt;
    const p = s.player, dyn = this.world.dynamic;
    for (const m of this.mesh.values()) m.count = 0;
    for (const u of this.units) {
      const far = Math.hypot(u.x - p.pos.x, u.z - p.pos.z) - u.r;
      if (far > 620) continue;
      u.move(this.t, M4);
      const e = M4.elements, m = this.mesh.get(u.kind)!, x = e[12], y = e[13], z = e[14], q = u.pose;
      if (u.tint) m.setColorAt(m.count, u.tint);
      m.setMatrixAt(m.count++, M4);
      const make = this.makes.get(u.kind)!, d = Math.hypot(x - p.pos.x, z - p.pos.z);
      if (!make.tops && !make.body || d > 40) { u.fresh = -9; continue; }
      const len = Math.hypot(e[8], e[10]) || 1, moved = Math.hypot(x - q.x, z - q.z);
      u.v = this.frame - u.fresh === 1 && dt > 0 ? moved / dt : 0; u.fresh = this.frame;
      if (u.v > 60) u.v = 0;
      q.x = x; q.y = y; q.z = z; q.yaw = Math.atan2(e[8], e[10]); u.rise = e[9] / len;
      for (const t of u.tops) { t.set(); dyn.push(t); }
      if (make.body) this.touch(u, make.body, s);
    }
    for (const m of this.mesh.values()) { m.visible = m.count > 0; if (m.count) uploadUsed(m); }
    if (p.grounded || p.vel.y < 4) for (const b of this.blows) {
      if ((p.pos.x - b.x) ** 2 + (p.pos.z - b.z) ** 2 > b.r * b.r || p.pos.y < b.y - 1.5) continue;
      const h = b.h(this.t); if (h < 1.2 || p.pos.y > b.y + h) continue;
      if (p.launch(s, Math.sqrt(36 * (h + 2)), 1)) { s.sfx('pad', p.pos); break; }
    }
    if (p.grounded) for (const b of this.belts) {
      const dx = b.bx - b.ax, dz = b.bz - b.az, l = Math.hypot(dx, dz), k = ((p.pos.x - b.ax) * dx + (p.pos.z - b.az) * dz) / (l * l), v = ((p.pos.x - b.ax) * -dz + (p.pos.z - b.az) * dx) / l;
      if (k < 0 || k > 1 || Math.abs(v) > b.w || Math.abs(p.pos.y - b.y(k)) > 0.7) continue;
      p.pos.x += (dx / l) * b.v * dt; p.pos.z += (dz / l) * b.v * dt;
    }
  }
  /** thrown clear of what's moving, stopped by what isn't */
  private touch(u: Unit, b: NonNullable<Make['body']>, s: Session) {
    const p = s.player, q = u.pose, dx = p.pos.x - q.x, dz = p.pos.z - q.z, sn = Math.sin(q.yaw), cs = Math.cos(q.yaw), a = dx * cs - dz * sn, l = dx * sn + dz * cs, W = b.wid / 2 + 0.35, L = b.len / 2 + 0.35, dy = p.pos.y - q.y;
    if (Math.abs(a) > W || Math.abs(l) > L || dy < -1.2 || dy > b.high - 0.35 || p.state === 'wall') return;
    const side = Math.sign(a) || 1, nx = cs * side, nz = -sn * side;
    if (p.state === 'grind') { p.rail = null; p.state = 'skate'; }
    if (u.v > 4 && l > 0 && this.hurt <= 0 && p.stun <= 0) {
      this.hurt = 1; D.set(sn * 0.6 + nx * 0.8, 0, cs * 0.6 + nz * 0.8).normalize();
      p.knock(s, D, Math.min(18, u.v * 0.6 + 5)); p.pos.x += nx * 0.5; p.pos.z += nz * 0.5; s.sfx('hit', p.pos); s.camera.shake(0.35, 0.3);
      return;
    }
    const out = W - Math.abs(a), end = L - Math.abs(l), ex = end < out ? sn * (Math.sign(l) || 1) : nx, ez = end < out ? cs * (Math.sign(l) || 1) : nz, pen = Math.min(out, end), vn = p.vel.x * ex + p.vel.z * ez;
    p.pos.x += ex * pen; p.pos.z += ez * pen;
    if (vn < 0) { p.vel.x -= ex * vn; p.vel.z -= ez * vn; }
  }
}
