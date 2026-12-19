import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { addOutline } from '../render/toon';

/**
 * Collects static geometry and merges it per material, so a whole arena renders in a
 * handful of draw calls. Optional ink outline per batch.
 */
export class Batcher {
  private groups = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[]; outline: number }>();
  private bb = new THREE.Box3();
  private c = new THREE.Vector3();
  /**
   * `cell` (metres, 0 = one batch per material for the whole map): merge per material per square
   * of the ground instead, so far squares can be culled. `detail`: the meshes are small things,
   * hidden past the detail distance (userData.detail).
   */
  constructor(private cell = 0, private detail = false) {}
  private ids = new WeakMap<THREE.Material, number>();
  private nextId = 1;

  add(geo: THREE.BufferGeometry, mat: THREE.Material, matrix?: THREE.Matrix4, outline = 0) {
    let id = this.ids.get(mat);
    if (!id) { id = this.nextId++; this.ids.set(mat, id); }
    let key = `${id}|${outline}`;
    if (this.cell > 0) {
      // which square: by where its middle ends up
      geo.computeBoundingBox();
      this.bb.copy(geo.boundingBox!);
      if (matrix) this.bb.applyMatrix4(matrix);
      this.bb.getCenter(this.c);
      key += `|${Math.floor(this.c.x / this.cell)},${Math.floor(this.c.z / this.cell)}`;
    }
    let g = this.groups.get(key);
    if (!g) { g = { mat, geos: [], outline }; this.groups.set(key, g); }
    let gg = geo.index ? geo.toNonIndexed() : geo.clone();
    if (!gg.getAttribute('uv')) {
      const n = gg.getAttribute('position').count;
      gg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    }
    if (!gg.getAttribute('normal')) gg.computeVertexNormals();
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

  build(parent: THREE.Object3D) {
    for (const g of this.groups.values()) {
      const merged = mergeGeometries(g.geos, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, g.mat);
      if (this.detail) mesh.userData.detail = true;
      if (g.outline > 0) addOutline(mesh, g.outline);
      parent.add(mesh);
    }
    this.groups.clear();
  }
}
