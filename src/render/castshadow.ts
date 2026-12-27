import * as THREE from 'three';
import { keepAlive } from './dispose';
import { SUN, SUN_GLSL } from './sunlight';

// The shadows of whatever's going about: cars, trains, everyone on foot. Drawing them all again
// from the sun each frame would cost as much as drawing them, so each is a plain solid, a wedge for
// a vehicle and a peg for a person, pressed flat along the sun's rays onto the ground it stands on.
// A solid with no hollows shows each of its sunny faces once when it's pressed flat, so nothing is
// darkened twice; and ground that's in the shade already is left as it is. Two draw calls in all.

const N_CARS = 160, N_BODIES = 400;

const VERT = /* glsl */ `
#include <common>
varying vec3 vViewPosition; varying vec3 vUp; varying float vD;
uniform vec3 uTo;
#ifdef WEDGE
attribute vec3 aSize; attribute vec2 aCab;
#endif
void main() {
  vec3 p = position;
  #ifdef WEDGE
    // (the unit box, its top drawn in to where the cabin is)
    p = vec3(p.x * aSize.x * mix(1.0, 0.86, p.y), p.y * aSize.y, p.y > 0.5 ? (p.z > 0.0 ? aCab.y : aCab.x) : p.z * aSize.z);
    vec3 up = normalize(instanceMatrix[1].xyz);
  #else
    vec3 up = vec3(0.0, 1.0, 0.0);
  #endif
  vec3 at = instanceMatrix[3].xyz + up * 0.03, w = (instanceMatrix * vec4(p, 1.0)).xyz;
  w -= uTo * (max(dot(w - at, up), 0.0) / max(dot(uTo, up), 0.15));
  vec4 mv = viewMatrix * vec4(w, 1.0);
  vViewPosition = -mv.xyz; vUp = (viewMatrix * vec4(up, 0.0)).xyz; vD = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */ `
#include <common>
varying vec3 vViewPosition; varying vec3 vUp; varying float vD;
uniform vec3 uInk; uniform float uDark;
${SUN_GLSL}
void main() {
  float a = uDark * uSunOn * (1.0 - smoothstep(110.0, 190.0, vD));
  if (a > 0.0) a *= sunAt(vViewPosition, normalize(vUp), 1.0);
  if (a < 0.01) discard;
  gl_FragColor = vec4(uInk, a);
}`;

const shared = { uTo: { value: new THREE.Vector3(0.4, 0.6, -0.7) }, uInk: { value: new THREE.Color(0x140a3c) }, uDark: { value: 0.45 } };
function mat(wedge: boolean) {
  return keepAlive(new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...shared, ...SUN }, defines: wedge ? { WEDGE: '' } : {},
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
}
/** a standing figure: feet, hips, shoulders, head */
function peg(): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry([[0, 0], [0.13, 0], [0.23, 0.75], [0.25, 1.3], [0.17, 1.66], [0, 1.78]].map(([x, y]) => new THREE.Vector2(x, y)), 7);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  return keepAlive(g);
}
const BOX = keepAlive(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)), PEG = peg(), WEDGE = mat(true), BODY = mat(false);

interface Lot { cars: number[]; bodies: number[] }
const lots = new Map<string, Lot>();
const lot = (who: string) => { let l = lots.get(who); if (!l) lots.set(who, (l = { cars: [], bodies: [] })); return l; };
const followed = new Set<THREE.Object3D>();
const _m = new THREE.Matrix4(), _p = new THREE.Vector3();

/** what's casting: each kind of street life empties its own lot and fills it as it draws itself */
export const cast = {
  /** start over with this lot */
  begin(who: string) { const l = lot(who); l.cars.length = l.bodies.length = 0; },
  /** a vehicle: where it is, how big, and from where to where along it the roof runs (c0 the back) */
  car(who: string, M: THREE.Matrix4, len: number, wid: number, roof: number, c0: number, c1: number) { const e = M.elements, a = lot(who).cars; for (let i = 0; i < 16; i++) a.push(e[i]); a.push(wid, roof, len, c0, c1); },
  /** somebody: feet on the ground at y, turned (and tipped over) by q */
  body(who: string, x: number, y: number, z: number, q: THREE.Quaternion | null, scale: number) {
    const a = lot(who).bodies; if (!q) { a.push(scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, x, y, z, 1); return; }
    _m.makeRotationFromQuaternion(q); const e = _m.elements;
    for (let i = 0; i < 12; i++) a.push(e[i] * scale);
    a.push(x, y, z, 1);
  },
  /** somebody whose figure (or the disc under it) this is: their shadow goes with it for as long as it's shown */
  follow<T extends THREE.Object3D>(o: T): T { followed.add(o); return o; },
  /** which way the sun is, and how dark its shadows are */
  sun(to: THREE.Vector3, dark: number, ink: number) { shared.uTo.value.copy(to).normalize(); shared.uDark.value = dark; shared.uInk.value.setHex(ink); },
  clear() { lots.clear(); followed.clear(); },
};

export class CastShadows {
  readonly group = new THREE.Group();
  private cars: THREE.InstancedMesh; private bodies: THREE.InstancedMesh;
  private size: THREE.InstancedBufferAttribute; private cab: THREE.InstancedBufferAttribute;
  private geo: THREE.BufferGeometry;

  constructor() {
    this.geo = new THREE.BufferGeometry(); this.geo.setAttribute('position', BOX.getAttribute('position')); this.geo.setIndex(BOX.index);
    this.geo.setAttribute('aSize', (this.size = new THREE.InstancedBufferAttribute(new Float32Array(N_CARS * 3), 3)));
    this.geo.setAttribute('aCab', (this.cab = new THREE.InstancedBufferAttribute(new Float32Array(N_CARS * 2), 2)));
    this.cars = new THREE.InstancedMesh(this.geo, WEDGE, N_CARS); this.bodies = new THREE.InstancedMesh(PEG, BODY, N_BODIES);
    for (const m of [this.cars, this.bodies]) { m.count = 0; m.visible = false; m.frustumCulled = false; m.renderOrder = 1; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(m); }
    this.group.name = 'cast shadows';
  }

  /** once a frame, when everyone's where they'll be drawn */
  update(on: boolean) {
    let nc = 0, nb = 0;
    if (on) {
      const M = this.cars.instanceMatrix.array as Float32Array, S = this.size.array as Float32Array, C = this.cab.array as Float32Array, B = this.bodies.instanceMatrix.array as Float32Array;
      for (const l of lots.values()) {
        const a = l.cars, b = l.bodies;
        for (let i = 0; i < a.length && nc < N_CARS; i += 21, nc++) {
          for (let k = 0; k < 16; k++) M[nc * 16 + k] = a[i + k];
          for (let k = 0; k < 3; k++) S[nc * 3 + k] = a[i + 16 + k];
          C[nc * 2] = a[i + 19]; C[nc * 2 + 1] = a[i + 20];
        }
        for (let i = 0; i < b.length && nb < N_BODIES; i += 16, nb++) for (let k = 0; k < 16; k++) B[nb * 16 + k] = b[i + k];
      }
      for (const o of followed) {
        if (nb >= N_BODIES) break;
        let up: THREE.Object3D | null = o; while (up?.visible && up.parent) up = up.parent;
        // (not one that's out of the scene altogether)
        if (!up?.visible || !(up as THREE.Scene).isScene) continue;
        _p.setFromMatrixPosition(o.matrixWorld);
        B.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, _p.x, _p.y, _p.z, 1], nb++ * 16);
      }
    }
    const put = (at: THREE.InstancedBufferAttribute, n: number) => { at.clearUpdateRanges(); at.addUpdateRange(0, n * at.itemSize); at.needsUpdate = true; };
    this.cars.count = nc; this.cars.visible = nc > 0; this.bodies.count = nb; this.bodies.visible = nb > 0;
    if (nc) { put(this.cars.instanceMatrix, nc); put(this.size, nc); put(this.cab, nc); }
    if (nb) put(this.bodies.instanceMatrix, nb);
  }

  dispose() { this.cars.dispose(); this.bodies.dispose(); this.geo.dispose(); cast.clear(); }
}
