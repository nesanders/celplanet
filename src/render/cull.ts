import * as THREE from 'three';

/**
 * Hides static city meshes past a distance from the camera: everything past the view distance
 * (the fog ends there, so nothing pops), and small things (balconies, rooftop clutter, the skate
 * kit, street works) past the shorter detail distance. Each mesh's world bounding sphere is worked
 * out once, so a check is a subtraction per mesh, and it only runs when the camera has moved a few
 * metres.
 *
 * Hiding is done with layers, not `visible`, so it never fights code that shows and hides its own
 * things (night-only light pools, billboards, beacons).
 */
export const CULLED_LAYER = 7;

interface Item { o: THREE.Object3D; x: number; y: number; z: number; r: number; detail: boolean; reach: number; out: boolean }

export class DistanceCull {
  private items: Item[] = [];
  private last = new THREE.Vector3(Infinity, 0, 0);
  private dirty = true;
  /** metres; Infinity shows everything */
  view = Infinity;
  detail = Infinity;
  hidden = 0;
  /** told where the eye is each time this looks again */
  moved: ((eye: THREE.Vector3) => void) | null = null;

  /** register every mesh under `root` (its matrices must be final) */
  add(root: THREE.Object3D, detail: boolean) {
    root.updateMatrixWorld(true);
    const c = new THREE.Vector3();
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || !m.geometry) return;
      const g = m.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      const s = g.boundingSphere!;
      if (!isFinite(s.radius)) return;
      c.copy(s.center).applyMatrix4(m.matrixWorld);
      this.items.push({ o: m, x: c.x, y: c.y, z: c.z, r: s.radius * m.matrixWorld.getMaxScaleOnAxis(), detail: detail || !!m.userData.detail || !!m.parent?.userData.detail, reach: m.userData.reach ?? Infinity, out: false });
    });
    this.dirty = true;
  }

  set(view: number, detail: number) {
    if (view === this.view && detail === this.detail) return;
    this.view = view; this.detail = detail; this.dirty = true;
  }

  update(eye: THREE.Vector3) {
    if (!this.dirty && this.last.distanceToSquared(eye) < 16) return;
    this.last.copy(eye); this.dirty = false;
    this.moved?.(eye);
    const V = this.view, D = Math.min(this.detail, V);
    let n = 0;
    for (const it of this.items) {
      const lim = Math.min(it.detail ? D : V, it.reach);
      const out = lim !== Infinity && Math.hypot(it.x - eye.x, it.y - eye.y, it.z - eye.z) - it.r > lim;
      if (out !== it.out) { it.out = out; if (out) it.o.layers.set(CULLED_LAYER); else it.o.layers.set(0); }
      if (out) n++;
    }
    this.hidden = n;
  }

  get count() { return this.items.length; }
}

/**
 * LOW quality: at most 2x anisotropic filtering, which reads every texel several times over.
 * Before the textures first go to the GPU (many let go of their canvas then, so can't go twice).
 */
export function lightFiltering(renderer: THREE.WebGLRenderer, root: THREE.Object3D) {
  root.traverse((o) => {
    const mm = (o as THREE.Mesh).material;
    if (!mm) return;
    for (const m of Array.isArray(mm) ? mm : [mm]) {
      const t = m as THREE.MeshToonMaterial;
      for (const x of [t.map, t.emissiveMap, ...((m.userData.textures ?? []) as THREE.Texture[])]) {
        if (x && x.anisotropy > 2 && !(renderer.properties.get(x) as { __webglTexture?: unknown }).__webglTexture) x.anisotropy = 2;
      }
    }
  });
}

/**
 * Let go of a static mesh's vertex arrays once they're on the GPU (three.js keeps a copy in JS
 * otherwise: for a city that's well over 100 MB). Bounds are computed first; a mesh let go can't
 * be raycast or rebuilt, so this is only for geometry that never changes.
 */
export function releaseAfterUpload(root: THREE.Object3D): number {
  let n = 0;
  const seen = new Set<THREE.BufferGeometry>();
  const drop = function (this: THREE.BufferAttribute) { (this as unknown as { array: ArrayLike<number> | null }).array = null; };
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || !m.geometry || seen.has(m.geometry) || m.userData.keepArrays) return;
    const g = m.geometry;
    seen.add(g);
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (!g.boundingBox) g.computeBoundingBox();
    for (const a of Object.values(g.attributes)) if ((a as THREE.BufferAttribute).isBufferAttribute) (a as THREE.BufferAttribute).onUpload(drop);
    if (g.index && !m.userData.keepIndex) g.index.onUpload(drop);
    m.userData.released = true;
    // three.js would read the arrays to raycast: these meshes are looked up through the collision world instead
    m.raycast = () => {};
    n++;
  });
  return n;
}

/** a layer of its own for what's being sent to the GPU */
const SENDING = 30;

/**
 * Draw all of `root` once into a 1×1 target: every geometry goes to the GPU now (so meshes set to
 * let go of their arrays do it at once, not when first seen) instead of hitching the first time
 * something comes into view. A few MB at a time, with `rest` between two lots.
 */
export async function uploadAll(renderer: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera, root: THREE.Object3D, rest: () => Promise<unknown>, stop: AbortSignal) {
  const rt = new THREE.WebGLRenderTarget(1, 1), eye = cam.clone();
  eye.layers.set(SENDING);
  const lights: THREE.Object3D[] = [], lots: THREE.Mesh[][] = [];
  scene.traverseVisible((o) => { if ((o as THREE.Light).isLight) lights.push(o); });
  let size = Infinity;
  root.traverseVisible((o) => {
    const g = (o as THREE.Mesh).geometry;
    if (!g?.isBufferGeometry) return;
    if (size > 6e6) { lots.push([]); size = 0; }
    lots[lots.length - 1].push(o as THREE.Mesh);
    for (const a of [...Object.values(g.attributes), g.index]) size += (a as THREE.BufferAttribute | null)?.array?.byteLength ?? 0;
  });
  for (const l of lights) l.layers.enable(SENDING);
  for (const lot of lots) {
    const culled = lot.filter((o) => o.frustumCulled);
    for (const o of lot) o.layers.enable(SENDING);
    for (const o of culled) o.frustumCulled = false;
    const was = renderer.getRenderTarget();
    renderer.setRenderTarget(rt);
    renderer.render(scene, eye);
    renderer.setRenderTarget(was);
    for (const o of culled) o.frustumCulled = true;
    for (const o of lot) o.layers.disable(SENDING);
    await rest();
    if (stop.aborted) break;
  }
  for (const l of lights) l.layers.disable(SENDING);
  rt.dispose();
}
