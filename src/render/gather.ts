import * as THREE from 'three';
import { keepAlive } from './dispose';
import { pixels, unorder, type NearOrder } from './nearorder';
import { sizes } from './size';
import { freeNow, resize } from '../core/free';
import { addNearFade } from './toon';
import { SKY } from './horizon';

// A phone spends more of a frame telling its graphics chip what to draw than the chip does drawing it,
// and most of the telling is setting up: which shader, which textures, which vertices. The city's in
// pieces (so what's out of the picture isn't drawn), dozens of them in the same paint. Here all that
// wear the same material go into one set of buffers, and the pieces in the picture are drawn with one
// command that lists them, nearest first. Each piece's own mesh stays where it was, on no layer: it
// still says whether it's shown, how far off it's hidden, and which of its triangles there are, and
// the sun draws its shadow from it.

/** one piece: its mesh, and what has to be shown for it to be */
export interface Part { o: THREE.Mesh; up: THREE.Object3D[]; /** past the distance it's drawn to */ out: boolean; /** was it out of sight, and as of when? */ hid?: boolean; turn?: number }
/**
 * A piece's triangles are put in order once, the biggest things' first, and how many there are as big as
 * each of these. So what's under a pixel from where you are is left out by stopping short, and nothing's
 * ever sent again. (Sorted nearest first as you went, they had to be: and some phones copy a whole buffer
 * to change a corner of it, which was the whole city's roofs, every time.)
 */
const STEPS = 40, LEAST = 0.01, RATIO = 1.25;
/** which step a thing this big (metres) is in: 0 the biggest */
const stepOf = (size: number) => Math.max(0, Math.min(STEPS - 1, STEPS - 1 - Math.floor(Math.log(Math.max(size, LEAST) / LEAST) / Math.log(RATIO))));
/** the biggest there is in each */
const BIG = new Float32Array(STEPS).map((_, k) => (k ? LEAST * RATIO ** (STEPS - k) : Infinity));
/** walls further off than this (metres) don't go down first: there's little of the picture behind them, and each is drawn twice for it */
const HIDES = 120;
/** whose pieces are made of things (posts, slides, goals), not ground or water; and how much of a pixel one may shrink to */
const THINGS = /^(small|big|playgrounds|venues)$/, BIT = 0.35;

/** what the next draw's really of: these stretches of the index */
interface List { starts: Int32Array; counts: Int32Array; n: number }
let pending: List | null = null;
const _m = new THREE.Matrix4(), _f = new THREE.Frustum(), _s = new THREE.Sphere(), _e = new THREE.Vector3();
let seenBy: THREE.Camera | null = null, seenAt = -1;
/** counts the pictures: what's worked out as one's put together holds till it's drawn */
let pass = 0;

/**
 * A piece cut into smaller squares of ground, each with its own stretch of the index, so that what's
 * off the picture or too small to see is told street by street rather than by the whole chunk.
 */
interface Cell { from: number; n: number; x: number; y: number; z: number; r: number; x0: number; x1: number; z0: number; z1: number; /** how high it goes, how far it reaches on the map, and whether it was out of sight, and as of when */ top: number; reach: number; hid: boolean; turn: number; cut: Uint32Array | null }
/** triangles in a cell: no more than this, unless it's small already (metres); and no fewer than a quarter of it or so */
const MANY = 1400, SMALL = 36;
/** put this stretch of the index in order, square by square and in each biggest things first. `S`: how big the thing each triangle's part of is, if that matters */
function cells(index: Uint32Array, from: number, n: number, P: Float32Array, S: Float32Array | null): Cell[] {
  const T = n / 3, was = index.slice(from, from + n), cx = new Float32Array(T), cz = new Float32Array(T), at = new Uint8Array(T), out: Cell[] = [];
  for (let t = 0; t < T; t++) {
    const a = was[t * 3] * 3, b = was[t * 3 + 1] * 3, c = was[t * 3 + 2] * 3;
    cx[t] = (P[a] + P[b] + P[c]) / 3; cz[t] = (P[a + 2] + P[b + 2] + P[c + 2]) / 3;
    if (S) at[t] = stepOf(S[t]);
  }
  const cutUp = (l: Uint32Array) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < l.length; i++) { const x = cx[l[i]], z = cz[l[i]]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    const w = x1 - x0, d = z1 - z0;
    if (l.length > MANY && Math.max(w, d) > SMALL) {
      // (in two, across the longer way)
      const by = w > d ? cx : cz, mid = w > d ? (x0 + x1) / 2 : (z0 + z1) / 2, a: number[] = [], b: number[] = [];
      for (let i = 0; i < l.length; i++) (by[l[i]] < mid ? a : b).push(l[i]);
      if (a.length && b.length) { cutUp(Uint32Array.from(a)); cutUp(Uint32Array.from(b)); return; }
    }
    // its own order, and the box round it
    const start = from + (out.length ? out[out.length - 1].from + out[out.length - 1].n - from : 0), cut = S ? new Uint32Array(STEPS) : null, to = new Uint32Array(STEPS);
    if (cut) { for (let i = 0; i < l.length; i++) cut[at[l[i]]]++; for (let k = 0, c = 0; k < STEPS; k++) { to[k] = c; c += cut[k]; cut[k] = c * 3; } }
    let bx0 = Infinity, by0 = Infinity, bz0 = Infinity, bx1 = -Infinity, by1 = -Infinity, bz1 = -Infinity;
    for (let i = 0; i < l.length; i++) {
      const t = l[i], o = start + (cut ? to[at[t]]++ : i) * 3;
      for (let k = 0; k < 3; k++) {
        const v = was[t * 3 + k], q = v * 3; index[o + k] = v;
        if (P[q] < bx0) bx0 = P[q]; if (P[q] > bx1) bx1 = P[q]; if (P[q + 1] < by0) by0 = P[q + 1]; if (P[q + 1] > by1) by1 = P[q + 1]; if (P[q + 2] < bz0) bz0 = P[q + 2]; if (P[q + 2] > bz1) bz1 = P[q + 2];
      }
    }
    out.push({ from: start, n: l.length * 3, x: (bx0 + bx1) / 2, y: (by0 + by1) / 2, z: (bz0 + bz1) / 2, r: Math.hypot(bx1 - bx0, by1 - by0, bz1 - bz0) / 2, x0: bx0, x1: bx1, z0: bz0, z1: bz1, top: by1, reach: Math.hypot(bx1 - bx0, bz1 - bz0) / 2, hid: false, turn: -1, cut });
  };
  cutUp(new Uint32Array(T).map((_, i) => i));
  freeNow(was, cx, cz, at);
  return out;
}

class Gathered extends THREE.Mesh {
  readonly starts: Int32Array; readonly counts: Int32Array; n = 0;
  /** the ones near enough for it to matter what's behind them: what goes down before anything else does */
  private front: List | null = null;
  private far: Float32Array; private near: Int32Array;
  private cam: THREE.Camera | null = null; private at = -1;
  /** `like`: one with the same pieces, drawn before this is */
  constructor(g: THREE.BufferGeometry, mat: THREE.Material, readonly parts: Part[], private like: Gathered | null = null) {
    super(g, mat);
    let most = 0; for (const p of parts) most += (p.o.geometry.userData.cells as Cell[] | undefined)?.length ?? 1;
    this.starts = new Int32Array(most); this.counts = new Int32Array(most); this.far = new Float32Array(parts.length); this.near = new Int32Array(parts.length);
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
    this.visible = (this.like ?? this.front ?? this).n > 0;
  }
  /** which pieces are in this picture, nearest first */
  private look(cam: THREE.Camera) {
    const L = this.like;
    if (!L && this.cam === cam && this.at === pass) { pending = this.first(); return; }
    if (L) {
      if (L.cam !== cam || L.at !== pass) L.look(cam);
      this.userData.nearZ = L.userData.nearZ; pending = L.n ? L : null; return;
    }
    this.cam = cam; this.at = pass;
    if (seenBy !== cam || seenAt !== pass) {
      seenBy = cam; seenAt = pass;
      _f.setFromProjectionMatrix(_m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); _e.setFromMatrixPosition(cam.matrixWorld);
    }
    const { parts, starts, counts, far, near } = this, SHARP = pixels(), ex = _e.x, ez = _e.z, sky = SKY.line?.holds(ex, _e.y, ez) ? SKY.line : null, turn = sky?.turn ?? 0;
    let m = 0;
    next: for (let i = 0; i < parts.length; i++) {
      const p = parts[i], o = p.o;
      if (p.out || !o.visible) continue;
      for (let k = 0; k < p.up.length; k++) if (!p.up[k].visible) continue next;
      const b = o.geometry.boundingSphere!;
      if (o.geometry.drawRange.count <= 0) continue;
      _s.center.copy(b.center); _s.radius = b.radius;
      if (!_f.intersectsSphere(_s)) continue;
      // (how far to the nearest of it, on the map)
      const q = o.geometry.boundingBox!, qx = Math.max(q.min.x - ex, 0, ex - q.max.x), qz = Math.max(q.min.z - ez, 0, ez - q.max.z), at = Math.sqrt(qx * qx + qz * qz);
      // (behind the houses, or over the hill)
      if (sky && at > 7) { if (p.turn !== turn) { p.turn = turn; p.hid = sky.hides((q.min.x + q.max.x) / 2, (q.min.z + q.max.z) / 2, Math.hypot(q.max.x - q.min.x, q.max.z - q.min.z) / 2, q.max.y); } if (p.hid) continue; }
      // (put in its place as it comes: there are seldom more than a couple of dozen)
      let k = m++;
      for (; k > 0 && far[k - 1] > at; k--) { far[k] = far[k - 1]; near[k] = near[k - 1]; }
      far[k] = at; near[k] = i;
    }
    let n = 0;
    const F = this.front; if (F) F.n = 0;
    const before = (from: number, count: number) => { const i = F!.n; if (i && F!.starts[i - 1] + F!.counts[i - 1] * 4 === from * 4) F!.counts[i - 1] += count; else { F!.starts[i] = from * 4; F!.counts[F!.n++] = count; } };
    const put = (from: number, count: number) => { if (n && starts[n - 1] + counts[n - 1] * 4 === from * 4) counts[n - 1] += count; else { starts[n] = from * 4; counts[n++] = count; } };
    for (let j = 0; j < m; j++) {
      const g = parts[near[j]].o.geometry, C = g.userData.cells as Cell[] | undefined;
      if (!C) { put(g.drawRange.start, g.drawRange.count); if (F && far[j] < HIDES) before(g.drawRange.start, g.drawRange.count); continue; }
      const bit = g.userData.bit as number;
      for (let i = 0; i < C.length; i++) {
        const c = C[i];
        _s.center.set(c.x, c.y, c.z); _s.radius = c.r;
        if (C.length > 1 && !_f.intersectsSphere(_s)) continue;
        if (sky && C.length > 1) { if (c.turn !== turn) { c.turn = turn; c.hid = sky.hides((c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2, c.reach, c.top); } if (c.hid) continue; }
        if (!c.cut) { put(c.from, c.n); if (F && Math.max(c.x0 - ex, 0, ex - c.x1) ** 2 + Math.max(c.z0 - ez, 0, ez - c.z1) ** 2 < HIDES * HIDES) before(c.from, c.n); continue; }
        const qx = Math.max(c.x0 - ex, 0, ex - c.x1), qz = Math.max(c.z0 - ez, 0, ez - c.z1), least = (Math.sqrt(qx * qx + qz * qz) / SHARP) * bit;
        let k = STEPS - 1; while (k >= 0 && BIG[k] < least) k--;
        if (k >= 0 && c.cut[k]) put(c.from, c.cut[k]);
      }
    }
    this.n = n;
    this.geometry.drawRange.count = n ? 3 : 0;
    // (where it comes in the order of drawing, next time: as near as its nearest piece)
    const c = cam as THREE.PerspectiveCamera;
    if (n && c.isPerspectiveCamera) this.userData.nearZ = (c.far + c.near) / (c.far - c.near) - (2 * c.far * c.near) / ((c.far - c.near) * Math.max(far[0], c.near));
    pending = this.first();
  }
  private first(): List | null { const l = this.front ?? this; return l.n ? l : null; }
  /** this one only goes down first: all it need draw is what's near */
  ahead() { this.front = { starts: new Int32Array(this.starts.length), counts: new Int32Array(this.counts.length), n: 0 }; return this; }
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
/** how much of the gathered city's been drawn, counted while `on` (for the performance log) */
export const DRAWN = { on: false, tris: 0, pieces: 0 };
function teach(gl: WebGL2RenderingContext) {
  if (taught.has(gl)) return; taught.add(gl);
  const ext = gl.getExtension('WEBGL_multi_draw') as { multiDrawElementsWEBGL(mode: number, c: Int32Array, co: number, type: number, s: Int32Array, so: number, n: number): void } | null;
  const one = gl.drawElements.bind(gl);
  gl.drawElements = (mode, count, type, offset) => {
    const p = pending;
    if (!p) { one(mode, count, type, offset); return; }
    pending = null;
    if (DRAWN.on) { DRAWN.pieces += p.n; let n = 0; for (let i = 0; i < p.n; i++) n += p.counts[i]; DRAWN.tris += n / 3; }
    if (ext) ext.multiDrawElementsWEBGL(mode, p.counts, 0, type, p.starts, 0, p.n);
    else for (let i = 0; i < p.n; i++) one(mode, p.counts[i], type, p.starts[i]);
  };
}

/** how big the thing each triangle of it is part of is, metres */
function sizesOf(g: THREE.BufferGeometry, ix: ArrayLike<number> | undefined, n: number): Float32Array {
  const P = g.attributes.position.array as Float32Array, a = g.attributes.normal as THREE.BufferAttribute | undefined, v = P.length / 3;
  let N: Float32Array;
  if (a && a.array instanceof Float32Array && a.itemSize === 3) N = a.array; else { N = new Float32Array(v * 3); if (a) for (let i = 0; i < v; i++) { N[i * 3] = a.getX(i); N[i * 3 + 1] = a.getY(i); N[i * 3 + 2] = a.getZ(i); } }
  if (!ix) { const all = new Uint32Array(n); for (let i = 0; i < n; i++) all[i] = i; ix = all; }
  return sizes(P, N, ix);
}
type Arr = Float32Array | Uint16Array | Int8Array | Uint8Array | Uint32Array;
/** what only some pieces have: noughts for the rest */
const SPARE = new Set(['aCorner', 'aCornerBox']);
const stays = THREE.Object3D.prototype.onBeforeRender;

/**
 * Put together what can be under `root`, whose matrices and layers are final. `release`: the arrays go
 * once they're on the GPU. A material at a time; gives back how many meshes went into how many.
 */
export function* gather(root: THREE.Object3D, renderer: THREE.WebGLRenderer, release: boolean): Generator<THREE.BufferGeometry | void, [number, number]> {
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
        l.parts.push({ o: m, up, out: m.layers.mask !== 1, hid: false, turn: -1 });
      }
    }
    if (o.children.length) { const u = o === root ? up : [...up, o]; for (const c of o.children) walk(c, u, rooms || o.name === 'interiors'); }
  };
  walk(root, [], false);
  const into = new THREE.Group(); into.name = 'gathered'; into.matrixAutoUpdate = into.matrixWorldAutoUpdate = false;
  let from = 0;
  // (vertices that more than one piece has a part of)
  // (and how many wear each array, so it can go as the last of them's been copied. Anything that isn't to be put together counts too, and keeps it)
  const wearers = new Map<unknown, number>(), counted = new Set<THREE.BufferGeometry>(), arrays = (g: THREE.BufferGeometry) => [...Object.values(g.attributes).map((a) => (a as THREE.BufferAttribute).array), g.index?.array];
  root.traverse((o) => { for (const g of [(o as THREE.Mesh).geometry, ...((o.userData.spare as THREE.BufferGeometry[] | undefined) ?? [])]) if (g?.isBufferGeometry && !counted.has(g)) { counted.add(g); for (const a of arrays(g)) if (a) wearers.set(a, (wearers.get(a) ?? 0) + 1); } });
  const users = new Map<unknown, number>();
  for (const l of lots.values()) for (const p of l.parts) for (const g of [p.o.geometry, ...((p.o.userData.spare as THREE.BufferGeometry[] | undefined) ?? [])]) users.set(g.attributes.position, (users.get(g.attributes.position) ?? 0) + 1);
  for (const l of lots.values()) {
    if (l.parts.length < 2) continue;
    yield;
    // (the ground's in squares already, and changes them by how far off it is)
    const spare = new Set(l.parts.flatMap((p) => (p.o.userData.spare ? [p.o.geometry, ...(p.o.userData.spare as THREE.BufferGeometry[])] : [])));
    const geos = l.parts.flatMap((p) => [p.o.geometry, ...((p.o.userData.spare as THREE.BufferGeometry[] | undefined) ?? [])]);
    let most = 0, tris = 0;
    const whole = new Set<unknown>();
    for (const g of geos) { const p = g.attributes.position; tris += g.index?.count ?? p.count; if (!whole.has(p)) { whole.add(p); most += p.count; } }
    const names = [...l.names.entries()].map(([k, a]) => ({ k, size: a.itemSize, norm: a.normalized, to: new (a.array.constructor as new (n: number) => Arr)(most * a.itemSize) }));
    const index = new Uint32Array(tris), moved = new Map<unknown, Int32Array>(), ranges: [number, number][] = [];
    let nv = 0, ni = 0; const last = new Map(geos.map((g, i) => [g, i]));
    // (the walls are as big as houses, and some know already how big their things are)
    const first = !!l.mat.userData.first, things = THINGS.test(l.parts[0].up[0]?.name ?? '') && l.parts[0].o.name !== 'outline', big = new Map(l.parts.map((p) => [p.o.geometry, p.o]));
    for (const [gi, g] of geos.entries()) {
      if (!g.boundingSphere) g.computeBoundingSphere();
      if (!g.boundingBox) g.computeBoundingBox();
      const known = (big.get(g)?.userData.order as NearOrder | undefined)?.size;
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
      // (what's small on a roof goes at a pixel, as it always has; what you skate among not till it's a speck)
      if (!spare.has(g) && n > 300) {
        const S = known ?? (things && !first ? sizesOf(g, ix, n) : null);
        g.userData.cells = cells(index, start, n, names.find((q) => q.k === 'position')!.to as Float32Array, S); g.userData.bit = known ? 1 : BIT; if (known !== S) freeNow(S); yield;
      }
      if (release && last.get(g) === gi) { for (const a of arrays(g)) if (a) { const w = wearers.get(a)! - 1; wearers.set(a, w); if (!w) freeNow(a); } }
    }
    for (const at of moved.values()) freeNow(at);
    const all = new THREE.BufferGeometry(), put = new THREE.BufferAttribute(index, 1), attrs = names.map(({ k, size, norm, to }) => [k, new THREE.BufferAttribute(resize(to as Float32Array, nv * size) as Arr, size, norm)] as const);
    const wear = (g: THREE.BufferGeometry) => { for (const [k, a] of attrs) g.setAttribute(k, a); g.setIndex(put); };
    wear(all); all.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    geos.forEach((g, i) => {
      for (const k of Object.keys(g.attributes)) g.deleteAttribute(k);
      wear(g);
      g.setDrawRange(ranges[i][0], ranges[i][1]);
    });
    for (const p of l.parts) { if (p.o.userData.order) { unorder(p.o); p.o.visible = true; } p.o.userData.part = p; p.o.layers.mask = 0; }
    if (release) { const drop = function (this: THREE.BufferAttribute) { const was = this.array; (this as unknown as { array: null }).array = null; queueMicrotask(() => freeNow(was)); }; for (const [, a] of attrs) a.onUpload(drop); put.onUpload(drop); }
    let deep: Gathered | null = null;
    if (first) { deep = new Gathered(all, DEEP, l.parts).ahead(); deep.renderOrder = -9; deep.name = 'walls first'; into.add(deep); }
    const mesh = new Gathered(all, l.mat, l.parts, deep); mesh.renderOrder = l.parts[0].o.renderOrder; mesh.name = l.parts[0].o.name;
    into.add(mesh); from += l.parts.length;
    yield all;
  }
  root.add(into); into.updateMatrixWorld(true);
  let scene: THREE.Object3D = root; while (scene.parent) scene = scene.parent;
  const all = into.children as Gathered[];
  scene.onBeforeRender = (_r, _s, cam) => { pass++; for (let i = 0; i < all.length; i++) all[i].ready(cam); };
  return [from, into.children.length];
}
