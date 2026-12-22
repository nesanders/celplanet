import * as THREE from 'three';

/**
 * Keeps a static mesh's triangles in order, nearest the camera first, so the walls in front are
 * drawn before the ones they hide and the hidden ones are never shaded. The order is redone when
 * the camera has moved far enough to matter (further for a mesh further off), a little each frame.
 */
class NearOrder {
  /** where each triangle's middle is, in the order the index has them */
  private cx: Float32Array;
  private cz: Float32Array;
  readonly tris: number;
  private box: THREE.Box3;
  /** where the camera was when it was last put in order */
  sx = Infinity;
  sz = Infinity;
  dist = 0;

  constructor(readonly mesh: THREE.Mesh) {
    const g = mesh.geometry, p = g.attributes.position.array, ix = g.index!.array, n = (this.tris = ix.length / 3);
    this.cx = new Float32Array(n); this.cz = new Float32Array(n);
    for (let t = 0; t < n; t++) {
      const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3;
      this.cx[t] = (p[a] + p[b] + p[c]) / 3; this.cz[t] = (p[a + 2] + p[b + 2] + p[c + 2]) / 3;
    }
    if (!g.boundingBox) g.computeBoundingBox();
    this.box = g.boundingBox!;
    g.index!.setUsage(THREE.DynamicDrawUsage);
    // (re-sorting needs the index: it isn't let go of after upload, see releaseAfterUpload)
    mesh.userData.keepIndex = true;
  }

  /** how far the camera is from the mesh, on the map; and what that is as a depth, for the draw order */
  look(x: number, z: number, near: number, far: number) {
    const b = this.box;
    this.dist = Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z));
    this.mesh.userData.nearZ = (far + near) / (far - near) - (2 * far * near) / ((far - near) * Math.max(this.dist, near));
  }

  /** a counting sort into 256 rings round the camera */
  sort(x: number, z: number) {
    this.sx = x; this.sz = z;
    const { cx, cz, tris: n } = this, at = this.mesh.geometry.index!, ix = at.array as Uint16Array | Uint32Array;
    room(n);
    let lo = Infinity, hi = 0;
    // (the nearest and furthest as D rounds them, or the nearest could come out in ring -1 and be lost)
    for (let t = 0; t < n; t++) { D[t] = Math.hypot(cx[t] - x, cz[t] - z); if (D[t] < lo) lo = D[t]; if (D[t] > hi) hi = D[t]; }
    const k = 255.99 / Math.max(hi - lo, 1e-3);
    COUNT.fill(0);
    for (let t = 0; t < n; t++) COUNT[1 + (D[t] = Math.floor((D[t] - lo) * k))]++;
    for (let i = 1; i <= 256; i++) COUNT[i] += COUNT[i - 1];
    TX.set(cx); TZ.set(cz); TI.set(ix);
    for (let t = 0; t < n; t++) {
      const to = COUNT[D[t]]++;
      cx[to] = TX[t]; cz[to] = TZ[t];
      ix[to * 3] = TI[t * 3]; ix[to * 3 + 1] = TI[t * 3 + 1]; ix[to * 3 + 2] = TI[t * 3 + 2];
    }
    at.needsUpdate = true;
  }
}

const COUNT = new Uint32Array(258);
let D = new Float32Array(0), TX = D, TZ = D, TI = new Uint32Array(0);
function room(n: number) { if (D.length < n) { D = new Float32Array(n); TX = new Float32Array(n); TZ = new Float32Array(n); TI = new Uint32Array(n * 3); } }

const ALL = new Set<NearOrder>();
/** triangles put in order in one frame, at most (about half a millisecond's work) */
const PER_FRAME = 24000;

/** keep this static, indexed mesh (its vertices in world places) in order, nearest first */
export function nearOrder(mesh: THREE.Mesh) { ALL.add(new NearOrder(mesh)); }

/** once a frame, with the camera where it will be drawn from; force: all of them now */
export function sortNear(cam: THREE.PerspectiveCamera, force: boolean) {
  const { x, z } = cam.position;
  let left = PER_FRAME;
  for (const o of ALL) {
    o.look(x, z, cam.near, cam.far);
    const moved = Math.hypot(x - o.sx, z - o.sz);
    if (!force && (left <= 0 || moved <= Math.max(8, o.dist * 0.1))) continue;
    if (force && moved < 1) continue;
    o.sort(x, z);
    left -= o.tris;
    // (to the back of the queue, so the rest get their turn)
    ALL.delete(o); LATER.push(o);
  }
  for (const o of LATER) ALL.add(o);
  LATER.length = 0;
}
const LATER: NearOrder[] = [];

/** forget them all (the city is being torn down) */
export function clearOrder() { ALL.clear(); }
