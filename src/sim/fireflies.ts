import * as THREE from 'three';
import type { MapData } from '../geo/mapdata';
import type { Actor, Session } from '../game/session';
import type { World } from '../world/collision';
import type { Props, RoadIndex } from '../world/props';
import { climateAt } from '../geo/climate';
import { pointInRing } from '../geo/geom';
import { WIND, WIND_GLSL } from '../render/wind';

// Fireflies, once it's dark: over long grass, under trees, in parks and by the marsh, never over a
// road or a roof. There are only ever a few dozen, round you; those you leave behind turn up again
// ahead. Each hangs about one spot in slow loops and lights up now and then, and they part as you pass.

const N = 130, REACH = 24;
const VERT = /* glsl */ `
#include <common>
attribute vec4 aAt; attribute float aIn; // its spot, and which it is; how far it has come in (0: nowhere yet)
uniform vec3 uWho; uniform float uDark; varying vec2 vP;
${WIND_GLSL}
void main() {
  float t = uWind.w, a = aAt.w * 6.283, k = fract(t * (0.13 + 0.09 * fract(aAt.w * 7.7)) + aAt.w * 5.0);
  vec3 p = aAt.xyz + vec3(sin(t * 0.7 + a * 3.0) + 0.4 * sin(t * 1.9 + a), 0.55 * sin(t * 0.9 + a * 5.0), cos(t * 0.6 + a * 2.0) + 0.4 * cos(t * 1.7 + a * 4.0)) * vec3(0.9, 0.6, 0.9);
  // on in a wink, off a little slower
  float lit = smoothstep(0.0, 0.05, k) * (1.0 - smoothstep(0.42, 0.55, k));
  vec3 d = p - uWho; float near = 1.0 - smoothstep(0.4, 2.8, length(d)); p += normalize(d + vec3(0.0, 0.3, 0.001)) * near * 1.4;
  vP = position.xy; vec4 mv = viewMatrix * vec4(p, 1.0);
  // (far off, never less than a dot)
  mv.xy += position.xy * max(0.075, -mv.z * 0.0075) * lit * aIn * uDark * smoothstep(0.6, 1.8, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */ `
varying vec2 vP;
void main() {
  // two flat discs: the light, and what it lights
  float r = length(vP); if (r > 1.0) discard;
  gl_FragColor = r < 0.36 ? vec4(0.93, 1.0, 0.36, 1.0) : vec4(0.5, 0.9, 0.16, 0.3);
}`;

export class Fireflies implements Actor {
  readonly group = new THREE.Group();
  /** it's no place for them: too cold, or snow */
  readonly none: boolean;
  private at = new Float32Array(N * 4); private inn = new Float32Array(N); private live = new Uint8Array(N);
  private geo = new THREE.InstancedBufferGeometry(); private mat: THREE.ShaderMaterial; private i = 0; private dark = 0;
  private wet: MapData['areas'];
  constructor(private md: MapData, private world: World, private props: Props, private roads: RoadIndex) {
    const c = climateAt(md.proj.lat0, md.proj.lon0); this.none = !!md.snow || Math.abs(md.proj.lat0) > 58 || c.arid > 0.85;
    this.wet = md.areas.filter((a) => a.kind === 'wetland' || a.kind === 'scrub' || a.kind === 'park');
    this.group.name = 'fireflies'; const g = this.geo; g.instanceCount = N;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aAt', new THREE.InstancedBufferAttribute(this.at, 4).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aIn', new THREE.InstancedBufferAttribute(this.inn, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, uniforms: { ...WIND, uWho: { value: new THREE.Vector3() }, uDark: { value: 0 } } });
    const m = new THREE.Mesh(g, this.mat); m.frustumCulled = false; m.renderOrder = 6; m.name = 'fireflies'; this.group.add(m); this.group.visible = false;
  }
  setNight(k: number) { this.dark = k >= 0.99 ? 1 : k > 0.4 ? 0.7 : 0; this.mat.uniforms.uDark.value = this.dark; }
  /** how many there are about just now (tests) */
  get about() { return this.live.reduce((a, b) => a + b, 0); }
  private likes(x: number, z: number, y: number) {
    const W = this.world; if (Math.abs(x) > this.md.half - 3 || Math.abs(z) > this.md.half - 3 || W.groundAt(x, z) - y > 0.12 || this.roads.clearance(x, z, true) < 1.5) return false;
    return this.props.grassy(x, z) > 1 || this.props.leafy(x, z) > 2 || this.wet.some((a) => pointInRing(x, z, a.outer) && !a.holes.some((h) => pointInRing(x, z, h)));
  }
  update(dt: number, s: Session) {
    this.group.visible = this.dark > 0 && !this.none && WIND.uWind.value.z > 0; if (!this.group.visible) return;
    const p = s.player.pos, v = s.player.vel, u = this.mat.uniforms; (u.uWho.value as THREE.Vector3).set(p.x, p.y + 0.9, p.z);
    let moved = false, came = false;
    for (let k = 0; k < 9; k++) {
      const i = (this.i = (this.i + 1) % N), a = this.at, j = i * 4;
      if (this.live[i] && Math.hypot(a[j] - p.x, a[j + 2] - p.z) < REACH + 3 && Math.abs(a[j + 1] - p.y) < 25) continue;
      // somewhere new, for choice the way you're going
      const an = Math.random() * 6.283, r = Math.sqrt(Math.random()) * REACH, x = p.x + Math.cos(an) * r + v.x * 0.7, z = p.z + Math.sin(an) * r + v.z * 0.7, y = this.world.terrainAt(x, z);
      const ok = this.likes(x, z, y) && Math.abs(y - p.y) < 20; if (!ok && !this.live[i]) continue;
      this.live[i] = ok ? 1 : 0; this.inn[i] = 0; came = true; if (ok) { a[j] = x; a[j + 1] = y + 0.7 + Math.random() * 1.7; a[j + 2] = z; a[j + 3] = Math.random(); moved = true; }
    }
    for (let i = 0; i < N; i++) if (this.live[i] && this.inn[i] < 1) { this.inn[i] = Math.min(1, this.inn[i] + dt * 1.5); came = true; }
    if (moved) this.geo.getAttribute('aAt').needsUpdate = true;
    if (came) this.geo.getAttribute('aIn').needsUpdate = true;
  }
}
