import * as THREE from 'three';
import type { MapData } from '../geo/mapdata';
import type { DensityMap } from '../sim/density';
import type { Actor, Session } from '../game/session';
import { climateAt } from '../geo/climate';
import { WIND, WIND_GLSL } from '../render/wind';
import { toon } from '../render/toon';
import { mulberry32 } from '../core/math';
import { builtOn, type World } from './collision';

// Steam from under the street: iron covers down the middle of a built-up town's roads, breathing out
// fat little clouds that lean with the wind (render/wind.ts) and go to rags as they rise. Each comes
// and goes in its own time, and parts round whoever skates through. One draw call for all of it.

const MOST = 44, PUFFS = 10;
const VERT = /* glsl */ `
#include <common>
attribute vec4 aAt; attribute vec2 aOwn; // where its cover is, and its place in the round; the cover's own time, how big
uniform vec3 uWho; uniform float uKick;
varying vec2 vP; varying float vK; varying float vS;
${WIND_GLSL}
void main() {
  float t = uWind.w, k = fract(t * 0.21 + aAt.w), g = gustAt(aAt.xz) * uWind.z;
  // (most of the time it's coming up; now and then it dies away)
  float on = smoothstep(-0.55, -0.1, sin(t * 0.17 + aOwn.x * 6.283));
  vec3 p = aAt.xyz + vec3(0.0, 0.12 + 4.4 * k * (1.2 - 0.2 * k), 0.0);
  p.xz += uWind.xy * k * k * (1.5 + 3.6 * g) + vec2(sin(t * 1.1 + aAt.w * 40.0), cos(t * 0.9 + aAt.w * 31.0)) * (0.1 + 0.55 * k);
  float s = (0.26 + 0.62 * k) * (0.7 + 0.5 * fract(aAt.w * 9.7)) * aOwn.y * on * min(1.0, 0.35 + k * 9.0) * (1.0 - smoothstep(0.8, 1.0, k));
  vec3 d = p - uWho; d.y *= 0.5; float near = 1.0 - smoothstep(0.3, 2.2, length(d));
  p.xz += normalize(d.xz + vec2(0.001)) * near * (0.4 + 1.3 * uKick);
  float far = distance(p, cameraPosition); s *= (1.0 - smoothstep(110.0, 140.0, far)) * smoothstep(1.2, 3.4, far);
  vP = position.xy; vK = k; vS = fract(aAt.w * 17.31);
  vec4 mv = viewMatrix * vec4(p, 1.0); mv.xy += position.xy * s;
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */ `
uniform float uNight; varying vec2 vP; varying float vK; varying float vS;
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  // a lumpy little cloud, its underside in a second flat tone, eaten into rags on the way up
  float a = atan(vP.y, vP.x) + vS * 6.283, r = length(vP), lump = 0.76 + 0.17 * abs(sin(a * 1.5 + vS * 9.0)) + 0.07 * sin(a * 4.0 + vS * 20.0);
  if (r > lump || noise(vP * 2.9 + vS * 40.0) < (vK - 0.22) * 1.12) discard;
  vec3 c = vP.y + vP.x * 0.35 < 0.02 - 0.12 * sin(vP.x * 5.0 + vS * 9.0) ? vec3(0.58, 0.55, 0.84) : vec3(0.96, 0.95, 1.0);
  gl_FragColor = vec4(c * mix(vec3(1.0), vec3(0.4, 0.37, 0.72), uNight), 1.0);
  #include <colorspace_fragment>
}`;

/** where there's steam under the street: [x, y, z] */
export function steamVents(md: MapData, world: World, dens: DensityMap, seed: number): [number, number, number][] {
  const c = climateAt(md.proj.lat0, md.proj.lon0);
  // (nobody heats a town where it's always hot)
  if (md.snow || c.tropic > 0.55 || c.arid > 0.75) return [];
  const rnd = mulberry32(seed), out: [number, number, number][] = [];
  for (const r of md.roads) {
    if (!r.car || r.bridge || r.layer || r.width < 6 || r.airside || /motorway|trunk/.test(r.cls)) continue;
    for (let k = 0, d = 12 + rnd() * 60; k + 3 < r.pts.length; k += 2) {
      const ax = r.pts[k], az = r.pts[k + 1], dx = r.pts[k + 2] - ax, dz = r.pts[k + 3] - az, l = Math.hypot(dx, dz) || 1;
      for (; d < l; d += 45 + rnd() * 90) {
        const s = (rnd() - 0.5) * r.width * 0.45, x = ax + (dx * d - dz * s) / l, z = az + (dz * d + dx * s) / l;
        if (Math.abs(x) > md.half - 8 || Math.abs(z) > md.half - 8 || dens.far[dens.idx(x, z)] < 1.1) continue;
        const y = world.terrainAt(x, z); if (builtOn(world, x, z) || world.inWater(x, z, y) || out.some((o) => (o[0] - x) ** 2 + (o[2] - z) ** 2 < 50 * 50)) continue;
        out.push([x, y, z]);
      }
      d -= l;
    }
  }
  // the ones nearest the middle, where you start
  return out.sort((a, b) => a[0] ** 2 + a[2] ** 2 - b[0] ** 2 - b[2] ** 2).slice(0, MOST);
}

export class Steam implements Actor {
  readonly group = new THREE.Group();
  private mat: THREE.ShaderMaterial;
  constructor(readonly vents: [number, number, number][], world: World, seed: number) {
    this.group.name = 'steam';
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...WIND, uWho: { value: new THREE.Vector3() }, uKick: { value: 0 }, uNight: { value: 0 } } });
    if (!vents.length) return;
    const rnd = mulberry32(seed ^ 0x57ea), at = new Float32Array(vents.length * PUFFS * 4), own = new Float32Array(vents.length * PUFFS * 2);
    vents.forEach(([x, y, z], v) => { const o = rnd(), b = 0.75 + rnd() * 0.5; for (let i = 0; i < PUFFS; i++) { const k = v * PUFFS + i; at.set([x + (rnd() - 0.5) * 0.35, y, z + (rnd() - 0.5) * 0.35, (i + rnd() * 0.6) / PUFFS + o], k * 4); own.set([o, b], k * 2); } });
    const g = new THREE.InstancedBufferGeometry(); g.instanceCount = vents.length * PUFFS;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 4)); g.setAttribute('aOwn', new THREE.InstancedBufferAttribute(own, 2));
    const m = new THREE.Mesh(g, this.mat); m.frustumCulled = false; m.renderOrder = 5; m.name = 'puffs';
    // the covers: a dark iron disc in a paler ring
    const ring = new THREE.CylinderGeometry(0.5, 0.52, 0.03, 16).translate(0, 0.015, 0), lid = new THREE.CylinderGeometry(0.4, 0.4, 0.045, 16).translate(0, 0.02, 0), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), N = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1);
    for (const [q, hex] of [[ring, 0x8a84a8], [lid, 0x302a5c]] as [THREE.BufferGeometry, number][]) {
      const c = new THREE.InstancedMesh(q, toon(hex, { detail: false, bands: 3 }), vents.length); c.name = 'covers';
      vents.forEach(([x, y, z], i) => c.setMatrixAt(i, M.compose(P.set(x, y, z), Q.setFromUnitVectors(UP, world.normalAt(x, z, N, y + 0.3)), S))); c.computeBoundingSphere(); this.group.add(c);
    }
    this.group.add(m);
  }
  setNight(k: number) { this.mat.uniforms.uNight.value = k; }
  update(dt: number, s: Session) {
    const p = s.player, u = this.mat.uniforms; (u.uWho.value as THREE.Vector3).set(p.pos.x, p.pos.y + 0.9, p.pos.z);
    u.uKick.value += (Math.min(1, Math.hypot(p.vel.x, p.vel.z) / 10) - u.uKick.value) * Math.min(1, dt * 3);
  }
}
