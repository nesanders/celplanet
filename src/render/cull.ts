import { freeNow } from '../core/free';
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
      if (out !== it.out) { it.out = out; const part = it.o.userData.part as { out: boolean } | undefined; if (part) part.out = out; else if (out) it.o.layers.set(CULLED_LAYER); else it.o.layers.set(0); }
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
 * Which way a vertex faces fits in a byte a side, and its colour in two a channel (the walls keep what's
 * behind them in a colour's last bits: see rooms.ts, which two bytes still have room for). A third off
 * the city's vertices, in memory and every time they're read.
 */
const SLIM = new WeakMap<THREE.BufferAttribute, THREE.BufferAttribute>();
function slim(g: THREE.BufferGeometry) {
  // (some share their vertices: those go on sharing them)
  for (const k of ['normal', 'color']) { const had = SLIM.get(g.attributes[k] as THREE.BufferAttribute); if (had) g.setAttribute(k, had); }
  const n = g.getAttribute('normal') as THREE.BufferAttribute | undefined, c = g.getAttribute('color') as THREE.BufferAttribute | undefined;
  const plain = (a?: THREE.BufferAttribute) => a?.isBufferAttribute && a.itemSize === 3 && a.array instanceof Float32Array && a.usage === THREE.StaticDrawUsage;
  if (plain(n)) {
    const a = n!.array, out = new Int8Array(n!.count * 4);
    for (let i = 0, o = 0; i < a.length; i += 3, o += 4) { out[o] = Math.round(a[i] * 127); out[o + 1] = Math.round(a[i + 1] * 127); out[o + 2] = Math.round(a[i + 2] * 127); }
    const o = new THREE.BufferAttribute(out, 4, true); SLIM.set(n!, o); g.setAttribute('normal', o);
  }
  if (plain(c)) {
    const a = c!.array, out = new Uint16Array(c!.count * 4);
    for (let i = 0, o = 0; i < a.length; i += 3, o += 4) {
      // (brighter than paint can be: left as it is)
      if (!(a[i] >= 0 && a[i] <= 1 && a[i + 1] >= 0 && a[i + 1] <= 1 && a[i + 2] >= 0 && a[i + 2] <= 1)) return;
      out[o] = Math.round(a[i] * 65535); out[o + 1] = Math.round(a[i + 1] * 65535); out[o + 2] = Math.round(a[i + 2] * 65535); out[o + 3] = 65535;
    }
    const o = new THREE.BufferAttribute(out, 4, true); SLIM.set(c!, o); g.setAttribute('color', o);
  }
}

/**
 * Let go of a static mesh's vertex arrays once they're on the GPU (three.js keeps a copy in JS
 * otherwise: for a city that's well over 100 MB). Bounds are computed first; a mesh let go can't
 * be raycast or rebuilt, so this is only for geometry that never changes.
 */
export function releaseAfterUpload(root: THREE.Object3D): number {
  let n = 0;
  const seen = new Set<THREE.BufferGeometry>();
  // (three.js is still looking at it when it says it's gone)
  const drop = function (this: THREE.BufferAttribute) { const was = this.array; (this as unknown as { array: ArrayLike<number> | null }).array = null; queueMicrotask(() => freeNow(was)); };
  const plain = new Set<THREE.BufferAttribute>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || !m.geometry || seen.has(m.geometry) || m.userData.keepArrays) return;
    const g = m.geometry;
    seen.add(g);
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (!g.boundingBox) g.computeBoundingBox();
    for (const k of ['normal', 'color']) if (g.attributes[k]) plain.add(g.attributes[k] as THREE.BufferAttribute);
    slim(g);
    // (what it changes into shares its corners: the same ones, slimmed)
    for (const s of (m.userData.spare as THREE.BufferGeometry[] | undefined) ?? []) { slim(s); seen.add(s); if (s.index) s.index.onUpload(drop); }
    for (const a of Object.values(g.attributes)) if ((a as THREE.BufferAttribute).isBufferAttribute) (a as THREE.BufferAttribute).onUpload(drop);
    if (g.index && !m.userData.keepIndex) g.index.onUpload(drop);
    m.userData.released = true;
    // three.js would read the arrays to raycast: these meshes are looked up through the collision world instead
    m.raycast = () => {};
    n++;
  });
  // (the full-size ones, if nobody here's still wearing them)
  root.traverse((o) => { for (const g of [(o as THREE.Mesh).geometry, ...((o.userData.spare as THREE.BufferGeometry[] | undefined) ?? [])]) if (g?.attributes) for (const k of ['normal', 'color']) plain.delete(g.attributes[k] as THREE.BufferAttribute); });
  for (const a of plain) if (!(a as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) freeNow(a.array);
  return n;
}

/** the calls that put triangles on the picture */
const DRAWS = ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements'];
/** a layer of its own for what's being sent to the GPU */
const SENDING = 30;

/**
 * Draw all of `root` once into a 1×1 target: every geometry goes to the GPU now (so meshes set to
 * let go of their arrays do it at once, not when first seen) instead of hitching the first time
 * something comes into view. A few MB at a time, with `rest` between two lots.
 * `shapes`: only the geometry, in a plain paint: no textures go, and no shaders are made.
 */
export async function uploadAll(renderer: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera, root: THREE.Object3D, rest: () => Promise<unknown>, stop: AbortSignal, shapes = false) {
  const rt = new THREE.WebGLRenderTarget(1, 1), eye = cam.clone(), plain = shapes ? new THREE.MeshBasicMaterial({ colorWrite: false }) : null;
  eye.layers.set(SENDING);
  const lights: THREE.Object3D[] = [], lots: THREE.Mesh[][] = [];
  scene.traverseVisible((o) => { if ((o as THREE.Light).isLight) lights.push(o); });
  let size = Infinity;
  root.traverseVisible((o) => {
    const g = (o as THREE.Mesh).geometry;
    // (a piece of something bigger goes with that)
    if (!g?.isBufferGeometry || o.userData.part) return;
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
    scene.overrideMaterial = plain;
    try { renderer.render(scene, eye); } finally { scene.overrideMaterial = null; }
    renderer.setRenderTarget(was);
    for (const o of culled) o.frustumCulled = true;
    for (const o of lot) o.layers.disable(SENDING);
    await rest();
    if (stop.aborted) break;
  }
  for (const l of lights) l.layers.disable(SENDING);
  rt.dispose(); plain?.dispose();
}

/** just these numbers, now (a mesh put together from others is the same again in memory till it's gone) */
export function sendShape(renderer: THREE.WebGLRenderer, cam: THREE.Camera, g: THREE.BufferGeometry) {
  const rt = new THREE.WebGLRenderTarget(1, 1), scene = new THREE.Scene(), m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false })), was = renderer.getRenderTarget(), { start, count } = g.drawRange;
  m.frustumCulled = false; scene.add(m); g.setDrawRange(0, 3);
  renderer.setRenderTarget(rt);
  try { renderer.render(scene, cam); } finally { renderer.setRenderTarget(was); g.setDrawRange(start, count); (m.material as THREE.Material).dispose(); rt.dispose(); }
}

/**
 * Whatever hasn't been to the GPU yet (street life nobody's seen, the other detail of the ground)
 * goes now, shown or not, without drawing any of it: a street that came into view with its first few
 * people was a megabyte and a half to send in that frame. `root`: the city, where what's hidden waits.
 */
export async function sendRest(renderer: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera, root: THREE.Object3D, rest: () => Promise<unknown>, stop: AbortSignal) {
  const rt = new THREE.WebGLRenderTarget(1, 1), eye = cam.clone();
  eye.layers.set(SENDING);
  const lights: THREE.Object3D[] = [], all: THREE.Mesh[] = [], gl = renderer.getContext() as unknown as Record<string, unknown>;
  const find = (o: THREE.Object3D, city: boolean) => {
    // (rooms and the like, hidden till you're near: those would be a lot of memory, and come a few at a time)
    if (city && !o.visible) return;
    if ((o as THREE.Light).isLight) lights.push(o);
    // (on no layer at all: a part that's drawn as some bigger mesh's)
    else if ((o as THREE.Mesh).geometry?.isBufferGeometry && (o as THREE.Mesh).material && o.layers.mask) all.push(o as THREE.Mesh);
    for (const c of o.children) find(c, city || o === root);
  };
  find(scene, false);
  const send = (lot: [THREE.Mesh, THREE.BufferGeometry][]) => {
    const hidden = new Set<THREE.Object3D>(), was = renderer.getRenderTarget();
    const back = lot.map(([o, g]) => {
      for (let q: THREE.Object3D | null = o; q; q = q.parent) if (!q.visible) { hidden.add(q); q.visible = true; }
      const b = { o, g, geo: o.geometry, culled: o.frustumCulled, mask: o.layers.mask, before: o.onBeforeRender, after: o.onAfterRender };
      o.geometry = g; o.frustumCulled = false; o.layers.set(SENDING);
      o.onBeforeRender = o.onAfterRender = () => {};
      return b;
    });
    for (const l of lights) l.layers.enable(SENDING);
    renderer.setRenderTarget(rt);
    // (everything but the drawing: even of no triangles, that has the driver get ready for a target like this one)
    const own = DRAWS.map((k) => (Object.hasOwn(gl, k) ? gl[k] : null));
    for (const k of DRAWS) gl[k] = () => {};
    try { renderer.render(scene, eye); } finally { DRAWS.forEach((k, i) => { if (own[i]) gl[k] = own[i]; else delete gl[k]; }); }
    renderer.setRenderTarget(was);
    for (const l of lights) l.layers.disable(SENDING);
    for (const b of back) { b.o.geometry = b.geo; b.o.frustumCulled = b.culled; b.o.layers.mask = b.mask; b.o.onBeforeRender = b.before; b.o.onAfterRender = b.after; }
    for (const q of hidden) q.visible = false;
  };
  // what they have on, and then what they change into (a mesh is in a lot once)
  const spare: [THREE.Mesh, THREE.BufferGeometry][][] = [];
  for (const o of all) (o.userData.spare as THREE.BufferGeometry[] | undefined)?.forEach((g, i) => (spare[i] ??= []).push([o, g]));
  let t0 = performance.now();
  for (const list of [all.map((o) => [o, o.geometry] as [THREE.Mesh, THREE.BufferGeometry]), ...spare]) {
    for (let i = 0; i < list.length; ) {
      const lot: typeof list = [];
      for (let size = 0; i < list.length && size < 4e6 && lot.length < 200; i++) {
        const [o, g] = list[i]; lot.push(list[i]);
        for (const a of [...Object.values(g.attributes), g.index, (o as THREE.InstancedMesh).instanceMatrix]) size += (a as THREE.BufferAttribute | null | undefined)?.array?.byteLength ?? 0;
      }
      send(lot);
      if (performance.now() - t0 > 25) { await rest(); t0 = performance.now(); if (stop.aborted) { rt.dispose(); return; } }
    }
  }
  rt.dispose();
}
