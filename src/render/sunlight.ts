import * as THREE from 'three';
import { keepAlive } from './dispose';
import { nearSets } from './nearinst';
import { CLOUD } from './wind';

// Sunlight with real shadows, cheap enough for a phone. The city hardly moves, so it isn't drawn
// from the sun every frame: one picture of the whole square is made as it loads, one sharp one of
// the streets round the skater each time they've gone a dozen metres, and only the skater's own is
// made afresh each frame. Every cel-shaded thing looks itself up in whichever covers it (one read,
// two beside the skater), and what the sun can't reach drops to its darkest band: hard-edged pools
// of shade across streets, walls, cars and whoever's walking through.
//
// The pictures are taken slantwise: looking straight down, with the world leant over so the sun's
// rays stand upright. North stays north, a metre of ground is the same number of texels everywhere,
// and the depth is just the height.

/** something to look at where there's no picture: a shader that expects one and finds nothing isn't drawn at all */
const BLANK = (() => {
  const d = new THREE.DepthTexture(1, 1, THREE.UnsignedShortType);
  d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.NearestFilter; d.needsUpdate = true;
  return keepAlive(d);
})();
/** what a shader needs to look itself up */
export const SUN = {
  uSunFar: { value: BLANK as THREE.Texture }, uSunNear: { value: BLANK as THREE.Texture }, uSunMe: { value: BLANK as THREE.Texture },
  /** the lean east and south for each metre up, the height of the top, 1 / how far down it goes */
  uSunD: { value: new THREE.Vector4(0.6, -0.8, 100, 0.005) },
  /** each picture's middle (leant), 1 / its width, and whether it's there */
  uSunF: { value: new THREE.Vector4(0, 0, 1, 0) }, uSunN: { value: new THREE.Vector4(0, 0, 1, 0) }, uSunM: { value: new THREE.Vector4(0, 0, 1, 0) },
  /** how much of it there is: 0 is the old flat light */
  uSunOn: { value: 0 },
  /** how far apart the looks at the sharp one are (none: just the one) */
  uSunSoft: { value: 0.0005 },
  /** the clouds between it and the ground (wind.ts) */
  ...CLOUD,
};

export const SUN_GLSL = /* glsl */ `
uniform highp sampler2DShadow uSunFar; uniform highp sampler2DShadow uSunNear; uniform highp sampler2DShadow uSunMe;
uniform highp vec4 uSunD, uSunF, uSunN, uSunM, uCloud; uniform float uSunOn, uSunSoft;
/** 0 under a cloud: big flat shapes with an edge a stride wide, sliding by */
float clearAt(highp vec2 s) {
  highp vec2 p = s - uCloud.xy, q = p + vec2(sin(p.y * 0.0131 + 1.3), sin(p.x * 0.0107)) * 42.0;
  // (long slow shapes, their edges in scallops)
  float v = sin(q.x * 0.0117) + sin(q.y * 0.0143 + 0.7) + 0.34 * sin(q.x * 0.037 + q.y * 0.021) + 0.46 * abs(sin(q.x * 0.034 - q.y * 0.043)) + 0.4 * abs(sin(q.y * 0.031 + q.x * 0.055 + 0.9)) - 0.5;
  return 1.0 - smoothstep(uCloud.z - 0.015, uCloud.z + 0.015, v);
}
/** 1 in the sun, 0 in the shade: v from the point to the eye (view space), n its normal, k how squarely it faces the sun */
float sunAt(vec3 v, vec3 n, float k) {
  if (uSunOn <= 0.0) return 1.0;
  // turned away is in the shade whatever's in the way
  float lit = smoothstep(-0.02, 0.07, k);
  if (lit > 0.0) {
    highp vec3 p = cameraPosition - (vec4(v, 0.0) * viewMatrix).xyz, w = (vec4(n, 0.0) * viewMatrix).xyz;
    highp vec3 q = p + w * 0.09;
    highp vec2 s = q.xz - q.y * uSunD.xy, a = (s - uSunN.xy) * uSunN.z;
    if (uCloud.w > 0.0) lit *= mix(1.0, clearAt(s), uCloud.w);
    if (uSunN.w > 0.0 && max(abs(a.x), abs(a.y)) < 0.49) {
      // (four looks close together: the edge is drawn between them, clean at any slant)
      highp vec3 c = vec3(a + 0.5, (uSunD.z - q.y - 0.05) * uSunD.w); highp vec2 e = vec2(uSunSoft, uSunSoft * 0.42);
      float t = uSunSoft <= 0.0 ? 4.0 * texture(uSunNear, c) : texture(uSunNear, c + vec3(e, 0.0)) + texture(uSunNear, c - vec3(e, 0.0)) + texture(uSunNear, c + vec3(e.y, -e.x, 0.0)) + texture(uSunNear, c + vec3(-e.y, e.x, 0.0));
      lit *= smoothstep(1.35, 2.65, t);
    }
    else if (uSunF.w > 0.0) {
      q = p + w * 0.45; s = q.xz - q.y * uSunD.xy; a = (s - uSunF.xy) * uSunF.z;
      if (max(abs(a.x), abs(a.y)) < 0.5) lit *= smoothstep(0.25, 0.75, texture(uSunFar, vec3(a + 0.5, (uSunD.z - q.y - 0.25) * uSunD.w)));
    }
    if (uSunM.w > 0.0) {
      q = p + w * 0.02; s = q.xz - q.y * uSunD.xy; a = (s - uSunM.xy) * uSunM.z;
      if (max(abs(a.x), abs(a.y)) < 0.49) lit *= smoothstep(0.3, 0.7, texture(uSunMe, vec3(a + 0.5, (uSunD.z - q.y - 0.05) * uSunD.w)));
    }
  }
  return mix(1.0, lit, uSunOn);
}`;

/** the same with no sun in it, for the little pictures drawn elsewhere (the crew, the globe): textures don't cross over */
const OFF: typeof SUN = Object.fromEntries(Object.entries(SUN).map(([k, v]) => [k, { value: v.value instanceof THREE.Vector4 ? v.value.clone() : v.value }])) as typeof SUN;
let main: THREE.WebGLRenderer | null = null;
/** the renderer the game itself is drawn with */
export const sunFor = (r: THREE.WebGLRenderer) => { main = r; };

/** teach every cel-shaded material about it, whatever else has been patched into it */
{
  const S = THREE.ShaderLib.toon;
  S.fragmentShader = S.fragmentShader
    .replace('#include <gradientmap_pars_fragment>', `#include <gradientmap_pars_fragment>\n${SUN_GLSL}\nfloat gSun = 1.0;`)
    .replace('#include <lights_fragment_begin>', `#if NUM_DIR_LIGHTS > 0
      gSun = sunAt(vViewPosition, normal, dot(normal, directionalLights[0].direction));
    #endif
    #include <lights_fragment_begin>`);
  THREE.ShaderChunk.lights_toon_pars_fragment = THREE.ShaderChunk.lights_toon_pars_fragment.replace(
    'getGradientIrradiance( geometryNormal, directLight.direction ) * directLight.color', 'sunBand( geometryNormal, directLight.direction ) * directLight.color')
    .replace('void RE_Direct_Toon', `vec3 sunBand( vec3 n, vec3 l ) {
      #ifdef USE_GRADIENTMAP
        // (out of the sun is the first band)
        vec3 band = texture2D( gradientMap, vec2( ( dot( n, l ) * 0.5 + 0.5 ) * gSun, 0.0 ) ).rgb;
        // (and there, whatever faces the brighter side of the sky stands out from what faces the other)
        float side = dot( n, normalize( cross( l, viewMatrix[ 1 ].xyz ) ) );
        return band * mix( 1.0, mix( 0.74, 1.14, smoothstep( -0.12, 0.12, side ) ), ( 1.0 - gSun ) * min( abs( side ) * 4.0, 1.0 ) );
      #else
        return getGradientIrradiance( n, l );
      #endif
    }
    void RE_Direct_Toon`);
  type Patch = THREE.Material['onBeforeCompile'];
  const own = new WeakMap<object, Patch>();
  Object.defineProperty(THREE.MeshToonMaterial.prototype, 'onBeforeCompile', {
    configurable: true,
    get(this: THREE.MeshToonMaterial): Patch {
      // (a stand-in made from another material, see settle.ts, has that one's)
      let f: Patch | undefined;
      for (let m: object | null = this; m && !f; m = Object.getPrototypeOf(m)) f = own.get(m);
      const g: Patch = (s, r) => { f?.call(this, s, r); Object.assign(s.uniforms, r === main ? SUN : OFF); };
      // (three.js tells programs apart by this text)
      g.toString = () => (f ? f.toString() : 'sun');
      return g;
    },
    set(this: THREE.MeshToonMaterial, f: Patch) { own.set(this, f); },
  });
}

/** a picture from the sun: only its depths matter */
function plate(n: number): THREE.WebGLRenderTarget {
  const d = new THREE.DepthTexture(n, n, THREE.UnsignedShortType);
  d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter;
  const t = new THREE.WebGLRenderTarget(n, n, { depthTexture: keepAlive(d), format: THREE.RedFormat, type: THREE.UnsignedByteType, generateMipmaps: false });
  keepAlive(t.texture);
  return t;
}

/** draws nothing but how high things are, both sides of them */
const DEPTH = keepAlive(new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false }));
const NONE = keepAlive(new THREE.MeshBasicMaterial({ visible: false }));

/** a stand-in for a mesh, in the same place with the same triangles */
function standIn(m: THREE.Mesh, mat: THREE.Material | THREE.Material[]): THREE.Mesh {
  const p = new THREE.Mesh(m.geometry, mat);
  p.matrixAutoUpdate = p.matrixWorldAutoUpdate = false;
  p.matrixWorld = m.matrixWorld;
  p.frustumCulled = m.frustumCulled;
  return p;
}
const casts = (m: THREE.Material) => (m as THREE.MeshToonMaterial).isMeshToonMaterial && !m.transparent && m.visible;

const _v = new THREE.Vector3();
interface Crowd { mesh: THREE.InstancedMesh; all: Float32Array; total: number }

export interface SunOptions { far: number; near: number; /** half the width of the sharp one, metres */ reach: number; me: number; /** smooth its edges */ soft: boolean }

export class Sunlight {
  private far: THREE.WebGLRenderTarget; private near: THREE.WebGLRenderTarget; private next: THREE.WebGLRenderTarget; private me: THREE.WebGLRenderTarget | null;
  private scene = new THREE.Scene();
  private cam = new THREE.Camera();
  private still: THREE.Mesh[] = [];
  private many: Crowd[] = [];
  /** what's left to draw of the whole square's picture */
  private todo: THREE.Object3D[] | null = null;
  private half = 800; private top = 100; private low = 0;
  private lx = Infinity; private lz = Infinity; private lt = 0;
  private lean = new THREE.Vector2(0.6, -0.8);
  private dir = new THREE.Vector3();

  constructor(private renderer: THREE.WebGLRenderer, private o: SunOptions) {
    this.far = plate(o.far); this.near = plate(o.near); this.next = plate(o.near); this.me = o.me ? plate(o.me) : null;
    SUN.uSunSoft.value = o.soft ? 0.95 / o.near : 0;
    this.scene.matrixWorldAutoUpdate = false;
    this.cam.matrixAutoUpdate = this.cam.matrixWorldAutoUpdate = false;
    this.cam.layers.enableAll();
    // (made now: a shader may look before there's anything in them)
    for (const t of [this.far, this.near, this.next, this.me]) if (t) this.draw([], t, true);
    SUN.uSunFar.value = this.far.depthTexture!; SUN.uSunNear.value = this.near.depthTexture!; SUN.uSunMe.value = this.me?.depthTexture ?? BLANK;
  }

  /** the city's in place: note what throws a shadow. `half`: half the square's side */
  city(roots: THREE.Object3D[], half: number, skip: Set<THREE.Object3D>) {
    this.half = half; this.still = []; this.many = [];
    const sets = new Map(nearSets().map((n) => [n.mesh, n]));
    const box = new THREE.Box3(), b = new THREE.Box3();
    const walk = (o: THREE.Object3D) => {
      if (skip.has(o) || o.userData.noSun) return;
      const m = o as THREE.Mesh, im = o as THREE.InstancedMesh;
      if (m.isMesh && m.geometry && !(m as THREE.SkinnedMesh).isSkinnedMesh && m.name !== 'outline') {
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        if (mats.some(casts)) {
          if (im.isInstancedMesh) {
            const g = m.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
            const n = sets.get(im), total = n ? n.total : im.count;
            // (not the grass, nor what's no bigger than a bottle)
            if (total && g.boundingSphere!.radius > 0.3) {
              const p = new THREE.InstancedMesh(g, DEPTH, total);
              p.matrixAutoUpdate = p.matrixWorldAutoUpdate = false; p.matrixWorld = m.matrixWorld; p.frustumCulled = false;
              this.many.push({ mesh: p, all: n ? n.m : (im.instanceMatrix.array as Float32Array).slice(0, total * 16), total });
            }
          } else {
            const p = standIn(m, Array.isArray(m.material) ? mats.map((q) => (casts(q) ? DEPTH : NONE)) : DEPTH);
            this.still.push(p);
            if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
            if (m.geometry.boundingBox) box.union(b.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld));
          }
        }
      }
      for (const c of o.children) walk(c);
    };
    for (const r of roots) { r.updateMatrixWorld(true); walk(r); }
    if (box.isEmpty()) box.set(new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 30, 1));
    this.top = Math.min(box.max.y, box.min.y + 1200) + 12; this.low = box.min.y - 60;
  }

  /** where the sun is (towards it), and how strong its shadows are */
  sun(dir: THREE.Vector3) {
    // (nothing to redo when only the view distance changed)
    if (SUN.uSunF.value.w && this.dir.distanceTo(_v.copy(dir).normalize()) < 1e-4) return;
    this.dir.copy(dir).normalize();
    this.lean.set(this.dir.x / this.dir.y, this.dir.z / this.dir.y);
    SUN.uSunD.value.set(this.lean.x, this.lean.y, this.top, 1 / (this.top - this.low));
    // the whole square again, a bit at a time
    this.todo = null; this.coming = null; SUN.uSunF.value.w = 0; SUN.uSunN.value.w = 0; this.lx = Infinity;
    if (this.still.length) { for (const c of this.many) this.fill(c, 0, 0, Infinity); this.todo = [...this.still, ...this.many.map((c) => c.mesh)]; this.fresh = true; }
  }
  private fresh = false;

  /** look down on `r` metres each way of (leant) x, z */
  private aim(x: number, z: number, r: number) {
    const D = this.top - this.low, L = this.lean, P = this.cam.projectionMatrix;
    P.set(1 / r, -L.x / r, 0, -x / r, 0, -L.y / r, 1 / r, -z / r, 0, -2 / D, 0, (2 * this.top) / D - 1, 0, 0, 0, 1);
    this.cam.projectionMatrixInverse.copy(P).invert();
  }
  private draw(what: THREE.Object3D[], to: THREE.WebGLRenderTarget, clear: boolean) {
    const r = this.renderer, was = r.getRenderTarget(), auto = r.autoClear;
    r.setRenderTarget(to); r.autoClear = false;
    if (clear) r.clear(true, true, false);
    this.scene.children = what;
    r.render(this.scene, this.cam);
    this.scene.children = [];
    r.setRenderTarget(was); r.autoClear = auto;
  }
  /** the ones within `r` of here */
  private fill(c: Crowd, x: number, z: number, r: number) {
    const to = c.mesh.instanceMatrix.array as Float32Array, a = c.all;
    let n = 0;
    if (r === Infinity) { to.set(a.subarray(0, c.total * 16)); n = c.total; } else for (let i = 0; i < c.total; i++) {
      const o = i * 16, dx = a[o + 12] - x, dz = a[o + 14] - z;
      if (dx * dx + dz * dz > r * r) continue;
      for (let k = 0; k < 16; k++) to[n * 16 + k] = a[o + k];
      n++;
    }
    c.mesh.count = n;
    c.mesh.instanceMatrix.clearUpdateRanges(); if (n) c.mesh.instanceMatrix.addUpdateRange(0, n * 16);
    c.mesh.instanceMatrix.needsUpdate = true;
  }

  /** draw some more of the whole square's picture; true when there's no more to do */
  step(ms = 2): boolean {
    if (!this.todo) return true;
    const k = 1 / (2 * this.half * 1.02);
    // the square's own middle, leant by how high its ground is
    const y = this.low + 60, cx = -y * this.lean.x, cz = -y * this.lean.y, t0 = performance.now();
    this.aim(cx, cz, this.half * 1.02);
    do {
      this.draw(this.todo.splice(0, 12), this.far, this.fresh);
      this.fresh = false;
    } while (this.todo.length && performance.now() - t0 < ms);
    if (this.todo.length) return false;
    this.todo = null;
    SUN.uSunF.value.set(cx, cz, k, 1);
    return true;
  }

  /**
   * Each frame. `at`: the skater; `k`: how much sun there is to be had (none, deep in a room);
   * `me`: their figure, for its own shadow.
   */
  update(at: THREE.Vector3, k: number, me: THREE.Object3D | null) {
    SUN.uSunOn.value = k;
    if (k <= 0 || !this.step()) return;
    const R = this.o.reach, t = performance.now(), first = SUN.uSunN.value.w <= 0;
    if (!this.coming && (Math.hypot(at.x - this.lx, at.z - this.lz) > R * 0.12 || t - this.lt > 20000)) {
      this.lx = at.x; this.lz = at.z; this.lt = t;
      // (whole texels, or the edges crawl)
      const tx = (2 * R) / this.o.near, x = Math.round((at.x - at.y * this.lean.x) / tx) * tx, z = Math.round((at.z - at.y * this.lean.y) / tx) * tx;
      const what: THREE.Object3D[] = this.still.filter((m) => this.within(m, x, z, R));
      for (const c of this.many) { this.fill(c, at.x, at.z, R * 1.5); if (c.mesh.count) what.push(c.mesh); }
      this.coming = { x, z, what, n: first ? Infinity : Math.ceil(what.length / 8), fresh: true };
    }
    // the next one is drawn a bit at a time, out of sight, and swapped in when it's done
    const c = this.coming;
    if (c) {
      this.aim(c.x, c.z, R);
      this.draw(c.what.splice(0, c.n), this.next, c.fresh); c.fresh = false;
      if (!c.what.length) {
        [this.near, this.next] = [this.next, this.near];
        SUN.uSunNear.value = this.near.depthTexture!; SUN.uSunN.value.set(c.x, c.z, 1 / (2 * R), 1);
        this.coming = null;
      }
    }
    this.mine(at, me);
  }

  private coming: { x: number; z: number; what: THREE.Object3D[]; n: number; fresh: boolean } | null = null;
  /** does its shadow come within R of (leant) x, z? */
  private within(m: THREE.Mesh, x: number, z: number, R: number) {
    const g = m.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
    const s = this.ball.copy(g.boundingSphere!).applyMatrix4(m.matrixWorld), r = R + s.radius * (1 + Math.max(Math.abs(this.lean.x), Math.abs(this.lean.y)));
    return Math.abs(s.center.x - s.center.y * this.lean.x - x) < r && Math.abs(s.center.z - s.center.y * this.lean.y - z) < r;
  }
  private ball = new THREE.Sphere();
  private parts = new WeakMap<THREE.Object3D, THREE.Mesh>();
  private list: THREE.Object3D[] = [];
  private mine(at: THREE.Vector3, me: THREE.Object3D | null) {
    const L = this.list; L.length = 0;
    if (this.me && me?.visible) {
      me.updateMatrixWorld();
      const walk = (o: THREE.Object3D) => {
        if (!o.visible) return;
        const m = o as THREE.Mesh;
        if (m.isMesh && m.name !== 'outline' && casts(Array.isArray(m.material) ? m.material[0] : m.material)) {
          let p = this.parts.get(m);
          if (!p || p.geometry !== m.geometry) {
            const s = m as THREE.SkinnedMesh;
            if (s.isSkinnedMesh) { const q = new THREE.SkinnedMesh(s.geometry, DEPTH); q.bindMode = s.bindMode; q.bind(s.skeleton, s.bindMatrix); q.matrixAutoUpdate = q.matrixWorldAutoUpdate = false; q.matrixWorld = s.matrixWorld; p = q; } else p = standIn(m, DEPTH);
            p.frustumCulled = false; this.parts.set(m, p);
          }
          L.push(p);
        }
        for (const c of o.children) walk(c);
      };
      walk(me);
    }
    const M = SUN.uSunM.value;
    if (!L.length) { M.w = 0; return; }
    const r = 2.1, x = at.x - (at.y + 0.9) * this.lean.x, z = at.z - (at.y + 0.9) * this.lean.y;
    this.aim(x, z, r);
    this.draw(L, this.me!, true);
    M.set(x, z, 1 / (2 * r), 1);
  }
  /** the skater's own shadow, there or not (they step out of photos) */
  own(on: boolean) { SUN.uSunM.value.w = on && this.list.length ? 1 : 0; }

  /** leaving the square (its geometry is its own to throw away) */
  clear() {
    for (const c of this.many) c.mesh.dispose();
    this.still = []; this.many = []; this.todo = null; this.coming = null; this.list.length = 0; this.scene.children = [];
    SUN.uSunOn.value = 0; SUN.uSunF.value.w = SUN.uSunN.value.w = SUN.uSunM.value.w = 0; this.lx = Infinity;
  }
  dispose() {
    this.clear();
    for (const t of [this.far, this.near, this.next, this.me]) { t?.depthTexture?.dispose(); t?.dispose(); }
    SUN.uSunFar.value = SUN.uSunNear.value = SUN.uSunMe.value = BLANK;
  }
  get stats() { return { still: this.still.length, many: this.many.map((c) => c.total), top: this.top, low: this.low, todo: this.todo?.length ?? 0 }; }
}
