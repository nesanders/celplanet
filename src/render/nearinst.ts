import * as THREE from 'three';
import { clearOrder, sortNear } from './nearorder';
import { uploadUsed } from './instdirty';

// Instanced meshes spread over the whole square (trees, grass, bins, bikes, lamps) are one draw
// call each, so they're never frustum culled: every instance in the square costs vertex work every
// frame, mostly for things too far off to make out. This keeps the full set aside and, as the
// player moves or the camera turns, packs only the instances within a radius and roughly in the
// picture into the buffer that's drawn.

const ALL = new Set<NearInstances>();
/** how many there are at each distance (rings of the same area) */
const RINGS = new Int32Array(48);

/** the wedge of ground the camera looks over, with room to spare (so turning a little needs no repacking) */
interface Wedge { x: number; z: number; fx: number; fz: number; cos: number }
const SPARE = 0.3, TURN = 0.2, BACK = 14;
const corner = new THREE.Vector3(), dir = new THREE.Vector3();
/** which way the camera faces over the ground and half how wide it sees; null when it looks up or down so steeply that it's all round */
function facing(cam: THREE.PerspectiveCamera): { yaw: number; half: number } | null {
  cam.updateMatrixWorld();
  cam.getWorldDirection(dir);
  if (Math.hypot(dir.x, dir.z) < 0.2) return null;
  const yaw = Math.atan2(dir.x, dir.z);
  let half = 0;
  for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    corner.set(u, v, 0.5).unproject(cam).sub(cam.position);
    const d = Math.atan2(corner.x, corner.z) - yaw;
    half = Math.max(half, Math.abs(Math.atan2(Math.sin(d), Math.cos(d))));
  }
  return half + SPARE < 1.45 ? { yaw, half } : null;
}

export class NearInstances {
  /** every instance's matrix (and colour), by its own index */
  readonly m: Float32Array;
  readonly c: Float32Array | null;
  /** where each instance sits in the drawn buffer, or -1 when it isn't drawn */
  readonly slot: Int32Array;
  readonly total: number;

  /** no more than about this many, all round: where they're thick, it's drawn less far, and `next` (the plainer one of the same things) from nearer */
  most = Infinity;
  next: NearInstances | null = null;

  /** `like`: one of the same things in the same places */
  constructor(readonly mesh: THREE.InstancedMesh, public radius: number, public from = 0, like?: NearInstances) {
    this.total = mesh.count; this.full = radius;
    this.m = like?.m ?? (mesh.instanceMatrix.array as Float32Array).slice(0, this.total * 16);
    this.c = like?.c ?? (mesh.instanceColor ? (mesh.instanceColor.array as Float32Array).slice(0, this.total * 3) : null);
    this.slot = new Int32Array(this.total).fill(-1);
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    ALL.add(this);
  }

  /** move one instance (its own index): kept in the full set and, if drawn, in the buffer (`flag` false: whoever's moving a lot of them sends them all at the end) */
  setMatrix(idx: number, mtx: THREE.Matrix4, flag = true) {
    mtx.toArray(this.m, idx * 16);
    let s = this.slot[idx];
    // something that moved into range since the last packing (a can just dropped) joins at the end
    if (s < 0 && (mtx.elements[12] - this.cx) ** 2 + (mtx.elements[14] - this.cz) ** 2 < this.radius * this.radius && this.mesh.count < this.total) {
      s = this.slot[idx] = this.mesh.count++;
      const dc = this.mesh.instanceColor?.array as Float32Array | undefined;
      if (this.c && dc) { dc.set(this.c.subarray(idx * 3, idx * 3 + 3), s * 3); this.mesh.instanceColor!.needsUpdate = true; }
    }
    if (s >= 0) { mtx.toArray(this.mesh.instanceMatrix.array, s * 16); if (flag) this.mesh.instanceMatrix.needsUpdate = true; }
  }
  private cx = Infinity;
  private cz = Infinity;
  /** as far as it's drawn where there aren't too many */
  private full: number;
  /** how far to go for `most` of them */
  private fit(x: number, z: number) {
    const { m } = this, r2 = this.full * this.full, k = RINGS.length / r2;
    RINGS.fill(0); let n = 0;
    for (let i = 0, o = 12; i < this.total; i++, o += 16) { const dx = m[o] - x, dz = m[o + 2] - z, d = dx * dx + dz * dz; if (d < r2) { RINGS[Math.floor(d * k)]++; n++; } }
    let r = this.full;
    if (n > this.most) { let i = 0; for (let s = 0; i < RINGS.length && s + RINGS[i] <= this.most; i++) s += RINGS[i]; r = Math.sqrt(Math.max(1, i) / k); }
    this.radius = r;
    if (this.next) this.next.from = r;
  }

  cull(x: number, z: number, w: Wedge | null) {
    this.cx = x; this.cz = z;
    if (this.most < this.total) this.fit(x, z);
    const { m, c, slot, mesh } = this, r2 = this.radius * this.radius, r0 = this.from * this.from;
    const dm = mesh.instanceMatrix.array as Float32Array, dc = mesh.instanceColor?.array as Float32Array | undefined;
    let n = 0;
    for (let i = 0; i < this.total; i++) {
      const dx = m[i * 16 + 12] - x, dz = m[i * 16 + 14] - z;
      if (dx * dx + dz * dz > r2 || dx * dx + dz * dz < r0) { slot[i] = -1; continue; }
      if (w) {
        const ex = m[i * 16 + 12] - w.x, ez = m[i * 16 + 14] - w.z, along = ex * w.fx + ez * w.fz;
        if (along < 0 || along * along < w.cos * w.cos * (ex * ex + ez * ez)) { slot[i] = -1; continue; }
      }
      slot[i] = n;
      dm.set(m.subarray(i * 16, i * 16 + 16), n * 16);
      if (c && dc) dc.set(c.subarray(i * 3, i * 3 + 3), n * 3);
      n++;
    }
    mesh.count = n;
    uploadUsed(mesh);
  }
}

/** every mesh that's drawn that way, with its full set */
export const nearSets = () => [...ALL];

/** draw only the instances within `radius` of the player (call once the mesh is filled in), and not those nearer than `from` */
export function nearOnly(mesh: THREE.InstancedMesh, radius: number, from = 0, like?: NearInstances) {
  return new NearInstances(mesh, radius, from, like);
}

let lx = Infinity, lz = Infinity, lt = -Infinity, ex = 0, ez = 0, lf: { yaw: number; half: number } | null = null;
/** repack every near-only mesh around (x, z): after the player has moved a few metres or the camera has turned, or now and then */
export function cullNear(x: number, z: number, now: number, force: boolean, cam: THREE.PerspectiveCamera) {
  sortNear(cam, force);
  const f = facing(cam), e = cam.position;
  const turned = !f || !lf ? f !== lf : Math.abs(Math.atan2(Math.sin(f.yaw - lf.yaw), Math.cos(f.yaw - lf.yaw))) + Math.max(0, f.half - lf.half) > TURN;
  if (!force && !turned && Math.hypot(x - lx, z - lz) < 5 && Math.hypot(e.x - ex, e.z - ez) < 5 && now >= lt && now - lt < 0.6) return;
  lx = x; lz = z; lt = now; ex = e.x; ez = e.z; lf = f;
  // (from a little behind the camera, so a tree beside it or a crown leaning into the picture stays)
  const w = f && { fx: Math.sin(f.yaw), fz: Math.cos(f.yaw), x: e.x - Math.sin(f.yaw) * BACK, z: e.z - Math.cos(f.yaw) * BACK, cos: Math.cos(f.half + SPARE) };
  for (const n of ALL) n.cull(x, z, w);
}

/** forget them all (the city is being torn down) */
export function clearNear() { clearOrder(); ALL.clear(); lx = lz = Infinity; lt = -Infinity; lf = null; }
