import * as THREE from 'three';
import { WIND, WIND_GLSL, gustAt } from '../render/wind';
import { climateAt } from '../geo/climate';
import type { MapData } from '../geo/mapdata';
import type { World } from './collision';

// What the wind carries: leaves off the trees (gold in autumn, blossom in spring), snow where people
// ski, seeds over the long grass in summer. There's one small boxful, always round you, that wraps
// about as you go, moved entirely by its shader; how much of it shows depends on what it's near.
// And the wind itself, drawn as the odd white line with a curl in it, in the gusts.

export type Carried = 'leaves' | 'autumn' | 'petals' | 'snow' | 'seeds';
const LOOK: Record<Carried, { n: number; col: string[]; size: number; fall: number; sway: number; spin: number; shape: number }> = {
  leaves: { n: 60, col: ['#8ccf5a', '#5fbf5a', '#c8d060', '#c8a04a'], size: 0.12, fall: 0.75, sway: 0.7, spin: 1, shape: 0 },
  autumn: { n: 230, col: ['#f0a63a', '#e8763a', '#d84a3a', '#f2c84a'], size: 0.14, fall: 0.85, sway: 0.8, spin: 1, shape: 0 },
  petals: { n: 250, col: ['#ffc4dc', '#ff9cc4', '#fff0f6', '#ffb0d0'], size: 0.105, fall: 0.6, sway: 0.75, spin: 1.2, shape: 0 },
  snow: { n: 260, col: ['#ffffff', '#ffffff', '#e6eeff', '#ffffff'], size: 0.06, fall: 1.15, sway: 0.35, spin: 0, shape: 1 },
  seeds: { n: 80, col: ['#ffffff', '#fffbe0', '#ffffff', '#fff6d8'], size: 0.065, fall: 0.12, sway: 0.9, spin: 0, shape: 1 },
};
const MOST = 260, BOX = new THREE.Vector3(32, 11, 32);

/** what's in the air here, at this time of year */
export function carriedAt(md: MapData, height: number, month = new Date().getMonth()): Carried {
  const lat = md.proj.lat0, al = Math.abs(lat), m = lat > 0 ? month : (month + 6) % 12, c = climateAt(lat, md.proj.lon0);
  if (md.snow || height > c.snowline) return 'snow';
  // (the trees turn by the same rule: props.ts)
  if (al > 33 && al < 62 && m >= 8 && m <= 10) return 'autumn';
  if (al > 24 && al < 62 && m >= 2 && m <= 4) return 'petals';
  if (al > 33 && al < 64 && c.arid < 0.5 && m >= 5 && m <= 7) return 'seeds';
  return 'leaves';
}

const VERT = /* glsl */ `
#include <common>
attribute vec4 aSeed; attribute vec3 aSeed2;
uniform vec3 uBox, uAt, uGone, uWho; uniform vec4 uHow; uniform float uMuch, uKick, uShape; uniform vec3 uCol[4]; uniform vec3 uTint;
varying vec3 vCol; varying vec2 vQ;
${WIND_GLSL}
void main() {
  float t = uWind.w, ph = aSeed.w * 6.2832;
  // where it has got to, brought back into the box round you
  vec3 p = aSeed.xyz * uBox + uGone * (0.75 + 0.5 * aSeed2.x);
  p += vec3(sin(t * 0.9 + ph * 3.0), sin(t * 1.3 + ph * 5.0) * 0.35, cos(t * 0.8 + ph * 7.0)) * uHow.y;
  vec3 rel = mod(p - uAt + uBox * 0.5, uBox) - uBox * 0.5; p = uAt + rel;
  // (it shrinks away at the sides, so it's never seen to jump)
  float s = uHow.x * (0.7 + 0.6 * aSeed2.y) * step(aSeed2.z, uMuch) * (1.0 - smoothstep(0.4, 0.5, max(abs(rel.x), abs(rel.z)) / uBox.x)) * (1.0 - smoothstep(0.38, 0.5, rel.y / uBox.y));
  // out of the way of whoever comes tearing through
  vec3 d = p - uWho; float near = uKick * (1.0 - smoothstep(0.0, 2.6, length(d)));
  p += vec3(normalize(d.xz + vec2(0.001)) * near * 1.5, near * 1.3).xzy;
  // (nor right up against the lens)
  s *= smoothstep(0.9, 2.6, distance(p, cameraPosition));
  vec3 q; float face = 1.0;
  if (uShape > 0.5) { vec4 mv = viewMatrix * vec4(p, 1.0); mv.xy += position.xy * s; gl_Position = projectionMatrix * mv; }
  else {
    // tumbling over and over, folded a little down the middle
    float a = t * (1.4 + aSeed2.x * 1.8) * uHow.z + ph, b = t * (0.8 + aSeed2.y) * uHow.z + ph * 2.0;
    q = vec3(position.x * 0.62, abs(position.x) * 0.35, position.y) * s;
    float ca = cos(a), sa = sin(a), cb = cos(b), sb = sin(b);
    q = vec3(q.x, q.y * ca - q.z * sa, q.y * sa + q.z * ca); q = vec3(q.x * cb + q.z * sb, q.y, -q.x * sb + q.z * cb);
    face = step(0.0, ca * (position.x + 0.2)) * 0.26 + 0.74;
    gl_Position = projectionMatrix * viewMatrix * vec4(p + q, 1.0);
  }
  vCol = uCol[int(aSeed.w * 3.999)] * face * uTint; vQ = position.xy;
}`;
const FRAG = /* glsl */ `
uniform float uShape; varying vec3 vCol; varying vec2 vQ;
void main() {
  if (uShape > 0.5 && dot(vQ, vQ) > 1.0) discard;
  gl_FragColor = vec4(vCol, 1.0);
  #include <colorspace_fragment>
}`;

const LINES = 4, STEPS = 46;
const LINE_VERT = /* glsl */ `
#include <common>
attribute vec3 aTo; attribute vec3 aK;
uniform vec4 uFrom[${LINES}]; uniform vec4 uRun[${LINES}];
${WIND_GLSL}
void main() {
  int i = int(aK.z + 0.5); vec4 f = uFrom[i], r = uRun[i];
  // (a stretch of it at a time, drawn along the line and off the end)
  float head = r.x * 1.45, k = (aK.x - (head - 0.45)) / 0.45, w = k > 0.0 && k < 1.0 ? sin(3.1416 * k) : 0.0;
  vec3 L = vec3(position.x, position.y * r.y, position.z * r.z), T = vec3(aTo.x, aTo.y * r.y, aTo.z * r.z);
  vec3 p = f.xyz + vec3(uWind.x * L.x - uWind.y * L.z, L.y, uWind.y * L.x + uWind.x * L.z) * f.w, d = vec3(uWind.x * T.x - uWind.y * T.z, T.y, uWind.y * T.x + uWind.x * T.z);
  vec4 mv = viewMatrix * vec4(p, 1.0); vec3 side = cross(normalize(mat3(viewMatrix) * d), normalize(mv.xyz));
  mv.xyz += normalize(side + vec3(1e-5)) * aK.y * w * (0.028 + 0.0024 * -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

export class Drift {
  readonly group = new THREE.Group();
  readonly kind: Carried;
  private mat: THREE.ShaderMaterial; private lineMat: THREE.ShaderMaterial; private lines: THREE.Mesh;
  private much = 0; private due = 1.5; private next = 0;
  private run = Array.from({ length: LINES }, () => ({ t: 9, len: 1 }));
  private was = new THREE.Vector3(NaN, 0, 0);
  /** `leafy(x, z)`: how many trees there are about there; `grassy`, how much long grass */
  constructor(private world: World, kind: Carried, private leafy: (x: number, z: number) => number, private grassy: (x: number, z: number) => number, seed: number) {
    this.group.name = 'drift'; this.kind = kind;
    const L = LOOK[kind]; let s = (seed % 2147483646) + 1; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const g = new THREE.InstancedBufferGeometry(); g.instanceCount = L.n;
    g.setAttribute('position', new THREE.Float32BufferAttribute(L.shape ? [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0] : [0, -1, 0, 1, 0, 0, 0, 1, 0, -1, 0, 0], 3)); g.setIndex(L.shape ? [0, 1, 2, 0, 2, 3] : [0, 1, 2, 0, 2, 3]);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: MOST * 4 }, rnd), 4)); g.setAttribute('aSeed2', new THREE.InstancedBufferAttribute(Float32Array.from({ length: MOST * 3 }, rnd), 3));
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: {
      ...WIND, uBox: { value: BOX }, uAt: { value: new THREE.Vector3() }, uGone: { value: new THREE.Vector3() }, uWho: { value: new THREE.Vector3() }, uHow: { value: new THREE.Vector4(L.size, L.sway, L.spin, 0) },
      uMuch: { value: 0 }, uKick: { value: 0 }, uShape: { value: L.shape }, uCol: { value: L.col.map((c) => new THREE.Color(c)) }, uTint: { value: new THREE.Color(1, 1, 1) } } });
    const m = new THREE.Mesh(g, this.mat); m.frustumCulled = false; m.renderOrder = 4; m.name = 'carried'; this.group.add(m);
    // the lines: along, up and over in a curl, and on
    const pos: number[] = [], to: number[] = [], kk: number[] = [], ix: number[] = [];
    const at = (u: number): [number, number, number] => { const R = 0.85, a = u < 0.5 ? 0 : u > 0.78 ? 1 : (u - 0.5) / 0.28, c = a * 2 * Math.PI; return [u * 11 + (a > 0 && a < 1 ? Math.sin(c) * R : 0) - (a > 0 ? a * 1.6 : 0), Math.sin(u * 7) * 0.35 + (a > 0 && a < 1 ? (1 - Math.cos(c)) * R : 0), Math.sin(u * 4.4 + 1) * 0.6]; };
    for (let l = 0; l < LINES; l++) for (let i = 0; i <= STEPS; i++) { const u = i / STEPS, p = at(u), q = at(Math.min(1, u + 0.01)), o = at(Math.max(0, u - 0.01)), n = pos.length / 3; for (const sd of [-1, 1]) { pos.push(...p); to.push(q[0] - o[0], q[1] - o[1], q[2] - o[2]); kk.push(u, sd, l); } if (i < STEPS) ix.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); lg.setAttribute('aTo', new THREE.Float32BufferAttribute(to, 3)); lg.setAttribute('aK', new THREE.Float32BufferAttribute(kk, 3)); lg.setIndex(ix);
    this.lineMat = new THREE.ShaderMaterial({ vertexShader: LINE_VERT, fragmentShader: 'uniform vec4 uInk; void main() { gl_FragColor = uInk; }', transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...WIND, uFrom: { value: Array.from({ length: LINES }, () => new THREE.Vector4()) }, uRun: { value: Array.from({ length: LINES }, () => new THREE.Vector4(9, 1, 1, 0)) }, uInk: { value: new THREE.Vector4(1, 1, 1, 0.8) } } });
    this.lines = new THREE.Mesh(lg, this.lineMat); this.lines.frustumCulled = false; this.lines.renderOrder = 4; this.lines.visible = false; this.lines.name = 'gusts'; this.group.add(this.lines);
  }
  /** `night`: 0..1 */
  setNight(k: number) { this.mat.uniforms.uTint.value.setRGB(1 - k * 0.52, 1 - k * 0.5, 1 - k * 0.22); this.lineMat.uniforms.uInk.value.w = 0.8 - k * 0.45; }
  /** what there is of it at the moment (tests) */
  get amount() { return this.much; }

  update(dt: number, who: THREE.Vector3, vel: THREE.Vector3) {
    const u = this.mat.uniforms, w = WIND.uWind.value, L = LOOK[this.kind], W = this.world;
    if (w.z <= 0) { this.group.visible = false; return; }
    this.group.visible = true;
    // outdoors, and down among the trees rather than over them
    const over = W.ceilingAt(who.x, who.z, who.y + 0.5) < who.y + 30, up = who.y - W.terrainAt(who.x, who.z), low = Math.min(1, Math.max(0, (18 - up) / 8));
    const here = over ? 0 : this.kind === 'snow' ? 1 : this.kind === 'seeds' ? Math.min(1, this.grassy(who.x, who.z) / 5 + this.leafy(who.x, who.z) / 30) * low : Math.min(1, this.leafy(who.x, who.z) / 7) * low;
    this.much += (here - this.much) * Math.min(1, dt * 0.9);
    u.uMuch.value = this.much; this.group.children[0].visible = this.much > 0.01;
    const g = gustAt(who.x, who.z), v = (this.kind === 'snow' ? 1.6 : 0.8) + 2.4 * g;
    const gone = u.uGone.value as THREE.Vector3; gone.x += w.x * v * dt; gone.z += w.y * v * dt; gone.y -= L.fall * dt * (1 - 0.6 * g * (this.kind === 'snow' ? 0 : 1));
    const at = u.uAt.value as THREE.Vector3; if (isNaN(this.was.x) || at.distanceToSquared(who) > 900) at.set(who.x, who.y + BOX.y * 0.36, who.z); else { at.x = who.x; at.z = who.z; at.y += (who.y + BOX.y * 0.36 - at.y) * Math.min(1, dt * 3); }
    this.was.copy(who); (u.uWho.value as THREE.Vector3).set(who.x, who.y + 0.8, who.z);
    u.uKick.value += (Math.min(1, Math.hypot(vel.x, vel.z) / 11) - u.uKick.value) * Math.min(1, dt * 4);
    // a line or two when it gusts
    let any = false; this.due -= dt;
    if (this.due <= 0 && !over) {
      const a = -9 + Math.random() * 14, b = (Math.random() < 0.5 ? -1 : 1) * (3 + Math.random() * 11), x = who.x + w.x * a - w.y * b, z = who.z + w.y * a + w.x * b;
      if (gustAt(x, z) > 0.45) {
        const i = this.next++ % LINES, y = Math.max(W.groundAt(x, z), who.y) + 1.2 + Math.random() * 3.6; this.run[i] = { t: 0, len: 1.5 + Math.random() * 0.8 };
        (this.lineMat.uniforms.uFrom.value as THREE.Vector4[])[i].set(x - w.x * 5, y, z - w.y * 5, 0.8 + Math.random() * 0.6);
        const curl = Math.random() < 0.6 ? 1 : 0.12; (this.lineMat.uniforms.uRun.value as THREE.Vector4[])[i].set(0, curl, 1, 0); this.due = 1.1 + Math.random() * 2.6;
      } else this.due = 0.4;
    }
    this.run.forEach((r, i) => { if (r.t >= 1) return; r.t = Math.min(1, r.t + dt / r.len); (this.lineMat.uniforms.uRun.value as THREE.Vector4[])[i].x = r.t; any = true; });
    this.lines.visible = any;
  }
}
