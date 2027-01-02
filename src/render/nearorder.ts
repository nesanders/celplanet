import * as THREE from 'three';
import { sizes } from './size';

/**
 * Keeps a static mesh's triangles in order, nearest the camera first, so the walls in front are
 * drawn before the ones they hide and the hidden ones are never shaded. The order is redone when
 * the camera has moved far enough to matter (further for a mesh further off), a little each frame.
 * With `thin`, whatever has got too small to see goes to the end of the order and isn't drawn.
 */
export class NearOrder {
  /** where each triangle's middle is, in the order the index has them */
  private cx: Float32Array;
  private cz: Float32Array;
  readonly tris: number;
  /** its own stretch of the index, and where that starts (the index may be many meshes': see gather.ts) */
  ix: Uint16Array | Uint32Array;
  from = 0;
  private box: THREE.Box3;
  /** where the camera was when it was last put in order */
  sx = Infinity;
  sz = Infinity;
  dist = 0;
  /** how big the thing each triangle is part of looks, metres (thin) */
  private size: Float32Array | null = null;
  /** the pixels a metre was, a metre away, when it was last put in order */
  scale = 0;

  constructor(readonly mesh: THREE.Mesh, thin: boolean, small?: { from: number; size: number }[]) {
    const g = mesh.geometry, p = g.attributes.position.array, ix = (this.ix = g.index!.array as Uint16Array | Uint32Array), n = (this.tris = ix.length / 3);
    this.cx = new Float32Array(n); this.cz = new Float32Array(n);
    for (let t = 0; t < n; t++) {
      const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3;
      this.cx[t] = (p[a] + p[b] + p[c]) / 3; this.cz[t] = (p[a + 2] + p[b + 2] + p[c + 2]) / 3;
    }
    if (thin) {
      this.size = sizes(p as Float32Array, g.attributes.normal.array as Float32Array, small ? ix.subarray(0, small[0].from * 3) : ix, n);
      for (const s of small ?? []) this.size.fill(s.size, s.from);
    }
    if (!g.boundingBox) g.computeBoundingBox();
    this.box = g.boundingBox!;
    g.index!.setUsage(THREE.DynamicDrawUsage);
    // (re-sorting needs the index: it isn't let go of after upload, see releaseAfterUpload)
    mesh.userData.keepIndex = true;
    mesh.userData.order = this;
  }

  /** how far the camera is from the mesh, on the map; and what that is as a depth, for the draw order */
  look(x: number, z: number, near: number, far: number) {
    const b = this.box;
    const dx = Math.max(b.min.x - x, 0, x - b.max.x), dz = Math.max(b.min.z - z, 0, z - b.max.z);
    this.dist = Math.sqrt(dx * dx + dz * dz);
    this.mesh.userData.nearZ = (far + near) / (far - near) - (2 * far * near) / ((far - near) * Math.max(this.dist, near));
  }

  /** a counting sort into 256 rings round the camera */
  sort(x: number, z: number) {
    this.sx = x; this.sz = z; this.scale = SCALE;
    const { cx, cz, size, tris: n, ix } = this, at = this.mesh.geometry.index!;
    room(n);
    let lo = Infinity, hi = 0, seen = n;
    // (a bit over, for how far the camera can go before the next time)
    const over = slack(this.dist);
    // (the nearest and furthest as D rounds them, or the nearest could come out in ring -1 and be lost)
    for (let t = 0; t < n; t++) {
      // (not Math.hypot: that makes garbage, and this is done a million times a second)
      const dx = cx[t] - x, dz = cz[t] - z, d = Math.fround(Math.sqrt(dx * dx + dz * dz));
      if (size !== null && d - over > size[t] * SCALE) { D[t] = -1; seen--; continue; }
      D[t] = d;
      if (d < lo) lo = d; if (d > hi) hi = d;
    }
    const k = 255.99 / Math.max(hi - lo, 1e-3);
    COUNT.fill(0);
    for (let t = 0; t < n; t++) COUNT[1 + (D[t] = D[t] < 0 ? 256 : Math.floor((D[t] - lo) * k))]++;
    for (let i = 1; i <= 257; i++) COUNT[i] += COUNT[i - 1];
    TX.set(cx); TZ.set(cz); TI.set(ix); if (size) TS.set(size);
    for (let t = 0; t < n; t++) {
      const to = COUNT[D[t]]++;
      cx[to] = TX[t]; cz[to] = TZ[t]; if (size) size[to] = TS[t];
      ix[to * 3] = TI[t * 3]; ix[to * 3 + 1] = TI[t * 3 + 1]; ix[to * 3 + 2] = TI[t * 3 + 2];
    }
    if (ix.length < at.count) at.addUpdateRange(this.from, ix.length);
    at.needsUpdate = true;
    if (size) { this.mesh.geometry.setDrawRange(this.from, seen * 3); this.mesh.visible = seen > 0; }
  }
}

const COUNT = new Uint32Array(258);
let D = new Float32Array(0), TX = D, TZ = D, TS = D, TI = new Uint32Array(0);
function room(n: number) { if (D.length < n) { D = new Float32Array(n); TX = new Float32Array(n); TZ = new Float32Array(n); TS = new Float32Array(n); TI = new Uint32Array(n * 3); } }

const ALL = new Set<NearOrder>();
/** triangles put in order in one frame, at most (about half a millisecond's work) */
const PER_FRAME = 24000;

/** how far the camera may go before a mesh this far off is put in order again */
const slack = (dist: number) => Math.max(8, dist * 0.1);
/** how many pixels a metre is, a metre away */
let SCALE = Infinity;
/** the picture is this many pixels tall (at its sharpest) */
export function picture(tall: number) { SCALE = tall / 2 / Math.tan(((ZOOM / 2) * Math.PI) / 180); }
/** the narrowest the camera's view gets, degrees up and down */
const ZOOM = 54;

/**
 * Keep this static, indexed mesh (its vertices in world places) in order, nearest first. `thin`: and
 * leave out what's under a pixel. `small`: the triangles from each of these on are known to be that size.
 */
export function nearOrder(mesh: THREE.Mesh, thin = false, small?: { from: number; size: number }[]) { ALL.add(new NearOrder(mesh, thin, small)); }

/** leave this mesh's triangles as they are from now on */
export function unorder(mesh: THREE.Mesh) { const o = mesh.userData.order as NearOrder | undefined; if (o) { ALL.delete(o); delete mesh.userData.order; delete mesh.userData.nearZ; } }

/** this mesh's index is now a stretch of a longer one, which starts `from` along it; false if it isn't kept in order */
export function rebase(mesh: THREE.Mesh, ix: Uint32Array, from: number): boolean {
  const o = mesh.userData.order as NearOrder | undefined; if (!o) return false;
  o.ix = ix; o.from = from; return true;
}

/** once a frame, with the camera where it will be drawn from; force: all of them now */
export function sortNear(cam: THREE.PerspectiveCamera, force: boolean) {
  const { x, z } = cam.position;
  let left = PER_FRAME;
  for (const o of ALL) {
    o.look(x, z, cam.near, cam.far);
    const mx = x - o.sx, mz = z - o.sz, moved = Math.sqrt(mx * mx + mz * mz);
    if (!force && (left <= 0 || (moved <= slack(o.dist) && o.scale > SCALE * 0.99))) continue;
    if (force && moved < 1 && o.scale > SCALE * 0.99) continue;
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
