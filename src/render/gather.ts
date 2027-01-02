import * as THREE from 'three';
import { keepAlive } from './dispose';
import { rebase, unorder, type NearOrder } from './nearorder';
import { addNearFade } from './toon';

// A phone spends more of a frame telling its graphics chip what to draw than the chip does drawing it,
// and most of the telling is setting up: which shader, which textures, which vertices. The city's in
// pieces (so what's out of the picture isn't drawn), dozens of them in the same paint. Here all that
// wear the same material go into one set of buffers, and the pieces in the picture are drawn with one
// command that lists them, nearest first. Each piece's own mesh stays where it was, on no layer: it
// still says whether it's shown, how far off it's hidden, and which of its triangles there are, and
// the sun draws its shadow from it.

/** one piece: its mesh, and what has to be shown for it to be */
export interface Part { o: THREE.Mesh; up: THREE.Object3D[]; /** past the distance it's drawn to */ out: boolean }

let pending: Gathered | null = null;
const _m = new THREE.Matrix4(), _f = new THREE.Frustum(), _s = new THREE.Sphere(), _e = new THREE.Vector3();
let seenBy: THREE.Camera | null = null, seenAt = -1;
/** counts the pictures: what's worked out as one's put together holds till it's drawn */
let pass = 0;

class Gathered extends THREE.Mesh {
  readonly starts: Int32Array; readonly counts: Int32Array; n = 0;
  private far: Float32Array;
  private cam: THREE.Camera | null = null; private at = -1;
  /** `like`: one with the same pieces, drawn before this is */
  constructor(g: THREE.BufferGeometry, mat: THREE.Material, readonly parts: Part[], private like: Gathered | null = null) {
    super(g, mat);
    this.starts = new Int32Array(parts.length); this.counts = new Int32Array(parts.length); this.far = new Float32Array(parts.length);
    this.frustumCulled = false; this.matrixAutoUpdate = this.matrixWorldAutoUpdate = false;
    this.userData.noSun = true; this.userData.keepArrays = true;
    this.raycast = () => {};
    this.onBeforeRender = (_r, _scene, cam) => this.look(cam);
    this.onAfterRender = () => { pending = null; };
  }
  /** before a picture's put together: are any of its pieces in this one at all? (Not asked by what sends things to the GPU, which wants them all) */
  ready(cam: THREE.Camera) {
    if (!(cam.layers.mask & 1)) { this.visible = true; return; }
    this.look(cam); pending = null;
    this.visible = (this.like ?? this).n > 0;
  }
  /** which pieces are in this picture, nearest first */
  private look(cam: THREE.Camera) {
    const L = this.like;
    if (!L && this.cam === cam && this.at === pass) { pending = this.n ? this : null; return; }
    if (L) {
      if (L.cam !== cam || L.at !== pass) L.look(cam);
      this.userData.nearZ = L.userData.nearZ; pending = L.n ? L : null; return;
    }
    this.cam = cam; this.at = pass;
    if (seenBy !== cam || seenAt !== pass) {
      seenBy = cam; seenAt = pass;
      _f.setFromProjectionMatrix(_m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); _e.setFromMatrixPosition(cam.matrixWorld);
    }
    const { parts, starts, counts, far } = this;
    let n = 0;
    next: for (let i = 0; i < parts.length; i++) {
      const p = parts[i], o = p.o;
      if (p.out || !o.visible) continue;
      for (let k = 0; k < p.up.length; k++) if (!p.up[k].visible) continue next;
      const g = o.geometry, b = g.boundingSphere!, d = g.drawRange;
      if (d.count <= 0) continue;
      _s.center.copy(b.center); _s.radius = b.radius;
      if (!_f.intersectsSphere(_s)) continue;
      const at = (o.userData.order as NearOrder | undefined)?.dist ?? Math.max(0, b.center.distanceTo(_e) - b.radius);
      // (put in its place as it comes: there are seldom more than a couple of dozen)
      let k = n++;
      for (; k > 0 && far[k - 1] > at; k--) { far[k] = far[k - 1]; starts[k] = starts[k - 1]; counts[k] = counts[k - 1]; }
      far[k] = at; starts[k] = d.start * 4; counts[k] = d.count;
    }
    this.n = n;
    this.geometry.drawRange.count = n ? 3 : 0;
    // (where it comes in the order of drawing, next time: as near as its nearest piece)
    const c = cam as THREE.PerspectiveCamera;
    if (n && c.isPerspectiveCamera) this.userData.nearZ = (c.far + c.near) / (c.far - c.near) - (2 * c.far * c.near) / ((c.far - c.near) * Math.max(far[0], c.near));
    pending = n ? this : null;
  }
}

/**
 * How near the walls are, and nothing else, drawn before anything: then what's behind one is never
 * painted, and a window's worth of room is a lot of painting. (A hair further off than they are, so the
 * walls themselves always get past it, whatever rounding the chip does.)
 */
const DEEP = keepAlive(new THREE.MeshBasicMaterial({ colorWrite: false, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 }));
addNearFade(DEEP);

/**
 * Everything that wanted to go through the city's tree has been: the pieces' own meshes, which are only
 * records by now, come out of it. (three.js goes through all there is, every frame.)
 */
export function untree(root: THREE.Object3D) {
  const into = root.children.find((c) => c.name === 'gathered'); if (!into) return;
  const gone: THREE.BufferGeometry[] = [];
  for (const g of new Set((into.children as Gathered[]).flatMap((m) => m.parts))) {
    const o = g.o; if (o.children.length || !o.parent) continue;
    o.parent.remove(o);
    // (still to be let go of with the rest)
    gone.push(o.geometry, ...((o.userData.spare as THREE.BufferGeometry[] | undefined) ?? []));
  }
  into.userData.disposables = gone;
}

/** teach this context to draw a list of pieces when one's pending (once) */
const taught = new WeakSet<object>();
function teach(gl: WebGL2RenderingContext) {
  if (taught.has(gl)) return; taught.add(gl);
  const ext = gl.getExtension('WEBGL_multi_draw') as { multiDrawElementsWEBGL(mode: number, c: Int32Array, co: number, type: number, s: Int32Array, so: number, n: number): void } | null;
  const one = gl.drawElements.bind(gl);
  gl.drawElements = (mode, count, type, offset) => {
    const p = pending;
    if (!p) { one(mode, count, type, offset); return; }
    pending = null;
    if (ext) ext.multiDrawElementsWEBGL(mode, p.counts, 0, type, p.starts, 0, p.n);
    else for (let i = 0; i < p.n; i++) one(mode, p.counts[i], type, p.starts[i]);
  };
}

type Arr = Float32Array | Uint16Array | Int8Array | Uint8Array | Uint32Array;
/** what only some pieces have: noughts for the rest */
const SPARE = new Set(['aCorner', 'aCornerBox']);
const stays = THREE.Object3D.prototype.onBeforeRender;

/**
 * Put together what can be under `root`, whose matrices and layers are final. `release`: the arrays go
 * once they're on the GPU. A material at a time; gives back how many meshes went into how many.
 */
export function* gather(root: THREE.Object3D, renderer: THREE.WebGLRenderer, release: boolean): Generator<void, [number, number]> {
  teach(renderer.getContext() as WebGL2RenderingContext);
  const lots = new Map<string, { mat: THREE.Material; parts: Part[]; names: Map<string, THREE.BufferAttribute> }>(), ids = new Map<THREE.Material, number>(), one = new THREE.Matrix4();
  const walk = (o: THREE.Object3D, up: THREE.Object3D[], rooms: boolean) => {
    // (what moves takes what hangs from it along. And a room nobody's near is a lot of memory that
    // isn't spent till somebody is: only what shows from the street)
    if ((o !== root && o.matrixAutoUpdate) || (rooms && !o.visible)) return;
    const m = o as THREE.Mesh, g = m.geometry, mat = m.material as THREE.Material;
    if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh && g && !Array.isArray(mat) && !mat.transparent && m.onBeforeRender === stays
      && m.matrixWorld.equals(one) && !m.userData.keepArrays && !Object.keys(g.morphAttributes).length && g.getAttribute('position')?.count) {
      const skip = mat.userData.without as string[] | undefined, names = Object.keys(g.attributes).filter((k) => !skip?.includes(k)).sort();
      if (names.every((k) => (g.attributes[k] as THREE.BufferAttribute).isBufferAttribute)) {
        let id = ids.get(mat); if (id === undefined) ids.set(mat, (id = ids.size));
        const key = `${id}|${m.renderOrder}|` + names.filter((k) => !SPARE.has(k)).map((k) => { const a = g.attributes[k] as THREE.BufferAttribute; return `${k}${a.itemSize}${a.array.constructor.name}${a.normalized}`; }).join();
        let l = lots.get(key); if (!l) lots.set(key, (l = { mat, parts: [], names: new Map() }));
        for (const k of names) if (!l.names.has(k)) l.names.set(k, g.attributes[k] as THREE.BufferAttribute);
        l.parts.push({ o: m, up, out: m.layers.mask !== 1 });
      }
    }
    if (o.children.length) { const u = o === root ? up : [...up, o]; for (const c of o.children) walk(c, u, rooms || o.name === 'interiors'); }
  };
  walk(root, [], false);
  const into = new THREE.Group(); into.name = 'gathered'; into.matrixAutoUpdate = into.matrixWorldAutoUpdate = false;
  let from = 0;
  // (vertices that more than one piece has a part of)
  const users = new Map<unknown, number>();
  for (const l of lots.values()) for (const p of l.parts) for (const g of [p.o.geometry, ...((p.o.userData.spare as THREE.BufferGeometry[] | undefined) ?? [])]) users.set(g.attributes.position, (users.get(g.attributes.position) ?? 0) + 1);
  for (const l of lots.values()) {
    if (l.parts.length < 2) continue;
    yield;
    const geos = l.parts.flatMap((p) => [p.o.geometry, ...((p.o.userData.spare as THREE.BufferGeometry[] | undefined) ?? [])]);
    let most = 0, tris = 0;
    const whole = new Set<unknown>();
    for (const g of geos) { const p = g.attributes.position; tris += g.index?.count ?? p.count; if (!whole.has(p)) { whole.add(p); most += p.count; } }
    const names = [...l.names.entries()].map(([k, a]) => ({ k, size: a.itemSize, norm: a.normalized, to: new (a.array.constructor as new (n: number) => Arr)(most * a.itemSize) }));
    const index = new Uint32Array(tris), moved = new Map<unknown, Int32Array>(), ranges: [number, number][] = [];
    let nv = 0, ni = 0;
    for (const g of geos) {
      const src = names.map(({ k }) => (g.attributes[k] as THREE.BufferAttribute | undefined)?.array as Arr | undefined), ix = g.index?.array, n = g.index?.count ?? g.attributes.position.count, start = ni;
      if (ix && users.get(g.attributes.position)! > 1) {
        // (only the vertices it uses, and once each)
        let at = moved.get(g.attributes.position); if (!at) moved.set(g.attributes.position, (at = new Int32Array(g.attributes.position.count).fill(-1)));
        const first = nv, old: number[] = [];
        for (let i = 0; i < n; i++) { const v = ix[i]; let q = at[v]; if (q < 0) { q = at[v] = nv++; old.push(v); } index[ni++] = q; }
        names.forEach(({ size, to }, a) => { const s = src[a]; if (!s) return; for (let v = 0, o = first * size; v < old.length; v++) for (let c = 0, w = old[v] * size; c < size; c++) to[o++] = s[w + c]; });
      } else {
        names.forEach(({ size, to }, a) => { const s = src[a]; if (s) to.set(s, nv * size); });
        if (ix) for (let i = 0; i < n; i++) index[ni++] = ix[i] + nv; else for (let i = 0; i < n; i++) index[ni++] = nv + i;
        nv += g.attributes.position.count;
      }
      ranges.push([start, n]);
    }
    const all = new THREE.BufferGeometry(), put = new THREE.BufferAttribute(index, 1), attrs = names.map(({ k, size, norm, to }) => [k, new THREE.BufferAttribute(to.slice(0, nv * size), size, norm)] as const);
    const wear = (g: THREE.BufferGeometry) => { for (const [k, a] of attrs) g.setAttribute(k, a); g.setIndex(put); };
    wear(all); all.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    geos.forEach((g, i) => {
      if (!g.boundingSphere) g.computeBoundingSphere();
      for (const k of Object.keys(g.attributes)) g.deleteAttribute(k);
      wear(g);
      g.setDrawRange(ranges[i][0], Math.min(ranges[i][1], g.drawRange.count));
    });
    let sorted = false;
    // (walls: what hides what is settled before they're painted, so they needn't be kept in order)
    const first = !!l.mat.userData.first;
    l.parts.forEach((p) => { const g = p.o.geometry, i = geos.indexOf(g), [s, n] = ranges[i]; if (first) unorder(p.o); else if (rebase(p.o, index.subarray(s, s + n), s)) sorted = true; p.o.userData.part = p; p.o.layers.mask = 0; });
    if (sorted) put.setUsage(THREE.DynamicDrawUsage);
    if (release) { const drop = function (this: THREE.BufferAttribute) { (this as unknown as { array: null }).array = null; }; for (const [, a] of attrs) a.onUpload(drop); if (!sorted) put.onUpload(drop); }
    let deep: Gathered | null = null;
    if (first) { deep = new Gathered(all, DEEP, l.parts); deep.renderOrder = -9; deep.name = 'walls first'; into.add(deep); }
    const mesh = new Gathered(all, l.mat, l.parts, deep); mesh.renderOrder = l.parts[0].o.renderOrder; mesh.name = l.parts[0].o.name;
    into.add(mesh); from += l.parts.length;
  }
  root.add(into); into.updateMatrixWorld(true);
  let scene: THREE.Object3D = root; while (scene.parent) scene = scene.parent;
  const all = into.children as Gathered[];
  scene.onBeforeRender = (_r, _s, cam) => { pass++; for (let i = 0; i < all.length; i++) all[i].ready(cam); };
  return [from, into.children.length];
}
