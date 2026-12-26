import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { addOutline, hullGeometry, outlineMaterial } from '../render/toon';

/** past this the ink outlines round merged props are thinner than the lines the picture gets anyway (post.ts) */
const INK_REACH = 140;

interface Group { mat: THREE.Material; geos: THREE.BufferGeometry[]; outline: number }
/** a patch of ground's plain-coloured things, all in one mesh, and the ink round those that have it */
interface Patch { mat: THREE.Material; geos: { g: THREE.BufferGeometry; color: THREE.Color; outline: number }[] }

/**
 * Collects static geometry and merges it: anything that only differs in colour goes into one mesh
 * per patch of ground, with the colour on its vertices, and one more for its ink outlines; the rest
 * (textured, glowing, see-through) into one mesh per material. A whole city of props costs a handful
 * of draw calls, and those out of the picture none.
 */
export class Batcher {
  private groups = new Map<string, Group>();
  private patches = new Map<string, Patch>();
  private bb = new THREE.Box3();
  private c = new THREE.Vector3();
  /**
   * `patch`: how big a patch of ground is (metres). `cell`: the same for what's merged by material
   * (0 = the whole map; they're few and small, so it's worth it only where far things are hidden).
   * `detail`: the meshes are small things, hidden past the detail distance (userData.detail).
   */
  constructor(private patch: number, private cell = 0, private detail = false) {}
  private ids = new WeakMap<THREE.Material, number>();
  private nextId = 1;

  add(geo: THREE.BufferGeometry, mat: THREE.Material, matrix?: THREE.Matrix4, outline = 0) {
    const painted = (mat.userData.painted as (() => THREE.Material) | undefined)?.();
    const own = painted ?? mat;
    let id = this.ids.get(own);
    if (!id) { id = this.nextId++; this.ids.set(own, id); }
    const size = painted ? this.patch : this.cell;
    let key = `${id}`;
    if (size > 0) {
      // which square: by where its middle ends up
      geo.computeBoundingBox();
      this.bb.copy(geo.boundingBox!);
      if (matrix) this.bb.applyMatrix4(matrix);
      this.bb.getCenter(this.c);
      key += `|${Math.floor(this.c.x / size)},${Math.floor(this.c.z / size)}`;
    }
    const gg = geo.index ? geo.toNonIndexed() : geo.userData.once ? geo : geo.clone();
    if (!gg.getAttribute('normal')) gg.computeVertexNormals();
    if (painted) {
      for (const name of Object.keys(gg.attributes)) if (name !== 'position' && name !== 'normal') gg.deleteAttribute(name);
      if (matrix) gg.applyMatrix4(matrix);
      let p = this.patches.get(key);
      if (!p) { p = { mat: painted, geos: [] }; this.patches.set(key, p); }
      p.geos.push({ g: gg, color: (mat as THREE.MeshToonMaterial).color, outline });
      return;
    }
    key += `|${outline}`;
    let g = this.groups.get(key);
    if (!g) { g = { mat, geos: [], outline }; this.groups.set(key, g); }
    if (!gg.getAttribute('uv')) {
      const n = gg.getAttribute('position').count;
      gg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    }
    for (const name of Object.keys(gg.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') gg.deleteAttribute(name);
    }
    if (matrix) gg.applyMatrix4(matrix);
    g.geos.push(gg);
  }

  /** helper for positioned boxes */
  box(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, outline = 0, rotY = 0) {
    const geo = new THREE.BoxGeometry(w, h, d);
    const m = new THREE.Matrix4().makeRotationY(rotY).setPosition(x, y, z);
    this.add(geo, mat, m, outline);
  }

  *build(parent: THREE.Object3D): Generator<void, void> {
    for (const p of this.patches.values()) {
      yield;
      const all = join(p.geos.map((q) => q.g)), n = all.getAttribute('position').count, col = new Uint8Array(n * 4).fill(255);
      let v = 0;
      for (const q of p.geos) {
        const r = Math.round(q.color.r * 255), g = Math.round(q.color.g * 255), b = Math.round(q.color.b * 255), end = v + q.g.getAttribute('position').count;
        for (; v < end; v++) { col[v * 4] = r; col[v * 4 + 1] = g; col[v * 4 + 2] = b; }
      }
      all.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
      const mesh = new THREE.Mesh(all, p.mat);
      if (this.detail) mesh.userData.detail = true;
      const inked = p.geos.filter((q) => q.outline > 0);
      if (inked.length) {
        const hulls = inked.map((q) => hullGeometry(q.g)), hull = join(hulls), thick = new Float32Array(hull.getAttribute('position').count);
        let at = 0;
        inked.forEach((q, i) => { const c = hulls[i].getAttribute('position').count; thick.fill(q.outline, at, at + c); at += c; });
        hull.setAttribute('thick', new THREE.BufferAttribute(thick, 1));
        const ink = new THREE.Mesh(hull, outlineMaterial(0));
        ink.name = 'outline'; ink.renderOrder = -1; ink.userData.reach = INK_REACH;
        mesh.add(ink);
      }
      parent.add(mesh);
    }
    this.patches.clear();
    for (const g of this.groups.values()) {
      yield;
      const merged = mergeGeometries(g.geos, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, g.mat);
      if (this.detail) mesh.userData.detail = true;
      if (g.outline > 0) addOutline(mesh, g.outline).userData.reach = INK_REACH;
      parent.add(mesh);
    }
    this.groups.clear();
  }
}

/** places and normals (packed small) end to end, corners shared where the pieces share them */
function join(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let nv = 0, ni = 0;
  for (const g of geos) { nv += g.getAttribute('position').count; ni += g.index?.count ?? 0; }
  const pos = new Float32Array(nv * 3), nor = new Int8Array(nv * 4), index = ni ? (nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni)) : null;
  let v = 0, w = 0;
  for (const g of geos) {
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), a = n.array;
    pos.set(p.array as Float32Array, v * 3);
    for (let i = 0; i < p.count; i++) for (let k = 0; k < 3; k++) nor[(v + i) * 4 + k] = Math.max(-127, Math.min(127, Math.round(a[i * 3 + k] * 127)));
    if (index && g.index) for (let i = 0; i < g.index.count; i++) index[w++] = g.index.getX(i) + v;
    v += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
  if (index) out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere();
  return out;
}
