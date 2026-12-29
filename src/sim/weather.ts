import * as THREE from 'three';
import type { MapData } from '../geo/mapdata';
import type { Actor, Session } from '../game/session';
import type { World } from '../world/collision';
import type { RoadIndex } from '../world/props';
import type { Crowd } from './crowd';
import { climateAt } from '../geo/climate';
import { CLOUD, WIND, WIND_GLSL, gustAt } from '../render/wind';
import { WET, standing } from '../render/wet';
import { toon } from '../render/toon';

// Showers. Every ten minutes or so in the wet tropics, every half hour in a dry place, the clouds close
// over (their shadows, wind.ts, till there's no sun left between them), it pours for a minute, and it's
// gone. Puddles spread while it falls and take two minutes to dry (render/wet.ts); umbrellas go up; by
// day there's a rainbow after. Where it's all snow there's snow instead (world/drift.ts) and none of this.

const GATHER = 9, CLEAR = 12, DRY = 120, SPREAD = 32;
const DROPS = 850, RINGS = 64, BROLLIES = 90;
const BOX = new THREE.Vector3(26, 15, 26);
const RAIN_VERT = /* glsl */ `
#include <common>
attribute vec4 aSeed; uniform vec3 uBox, uAt, uFell; uniform float uMuch; varying float vS;
${WIND_GLSL}
void main() {
  vec3 p = uAt + mod(aSeed.xyz * uBox + uFell * (0.9 + 0.2 * aSeed.w) - uAt + uBox * 0.5, uBox) - uBox * 0.5;
  vec3 way = normalize(vec3(uWind.x * 3.2, -17.0, uWind.y * 3.2)); vec4 a = viewMatrix * vec4(p, 1.0); vec3 l = mat3(viewMatrix) * way;
  float far = -a.z, s = step(fract(aSeed.w * 7.13), uMuch) * smoothstep(1.0, 2.6, far);
  // a thin stroke along the way it falls, never thinner than shows
  vec3 side = normalize(cross(l, a.xyz + vec3(1e-4)));
  a.xyz += l * position.y * 0.62 * s + side * position.x * max(0.007, far * 0.0011) * s;
  vS = aSeed.w; gl_Position = projectionMatrix * a;
}`;
const RAIN_FRAG = 'uniform vec4 uInk; varying float vS; void main() { gl_FragColor = vec4(uInk.rgb, uInk.a * (vS > 0.6 ? 1.0 : 0.6)); }';
const RING_VERT = /* glsl */ `
attribute vec4 aAt; uniform float uT; varying vec2 vP; varying float vK;
void main() { float k = (uT - aAt.w) / 0.42; vK = k; vP = position.xy; float s = k >= 0.0 && k < 1.0 ? 0.05 + 0.2 * k : 0.0; gl_Position = projectionMatrix * viewMatrix * vec4(aAt.xyz + vec3(position.x, 0.0, position.y) * s, 1.0); }`;
const RING_FRAG = 'uniform vec4 uInk; varying vec2 vP; varying float vK; void main() { float r = length(vP); if (r > 1.0 || r < 0.55 + 0.35 * vK) discard; gl_FragColor = vec4(uInk.rgb, uInk.a); }';

/** minutes between showers, on average */
export function dryFor(lat: number, lon: number): number {
  const c = climateAt(lat, lon);
  return Math.max(10, Math.min(30, 16 + 16 * c.arid - 7 * c.tropic + 3 * c.cold));
}

export class Weather implements Actor {
  readonly group = new THREE.Group();
  /** it never rains here (snow does the job), or it's been switched off */
  readonly never: boolean; on = true;
  /** 0..1: how far the clouds have closed over; how hard it's coming down; what's left of the wet and of the rainbow */
  gloom = 0; rain = 0; bow = 0;
  private wait: number; private t = -1; private long = 60; private since = 1e9; private every: number;
  private drops: THREE.Mesh; private rings: THREE.Mesh; private rainMat: THREE.ShaderMaterial; private ringMat: THREE.ShaderMaterial; private ringAt: THREE.InstancedBufferAttribute; private ringN = 0; private ringDue = 0; private clock = 0;
  private tops: THREE.InstancedMesh; private sticks: THREE.InstancedMesh; private open = new Map<object, number>(); private out = new Map<object, boolean>(); private look = 0;
  private night = 0; private splash = 0;
  constructor(md: MapData, private world: World, private roads: RoadIndex, private crowd: Crowd, few: boolean) {
    this.group.name = 'weather'; this.never = !!md.snow || climateAt(md.proj.lat0, md.proj.lon0).cold > 0.75;
    this.every = dryFor(md.proj.lat0, md.proj.lon0) * 60;
    // (the first can come a little sooner, or a short visit would never see one)
    this.wait = this.every * (0.35 + Math.random() * 0.5);
    WET.uWet.value.set(0, 0, 0, 0);
    const n = few ? DROPS * 0.55 | 0 : DROPS, g = new THREE.InstancedBufferGeometry(); g.instanceCount = n;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -0.5, 0, 1, -0.5, 0, 1, 0.5, 0, -1, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: n * 4 }, Math.random), 4));
    this.rainMat = new THREE.ShaderMaterial({ vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...WIND, uBox: { value: BOX }, uAt: { value: new THREE.Vector3() }, uFell: { value: new THREE.Vector3() }, uMuch: { value: 0 }, uInk: { value: new THREE.Vector4(0.86, 0.9, 1, 0.62) } } });
    this.drops = new THREE.Mesh(g, this.rainMat); this.drops.renderOrder = 7;
    const rg = new THREE.InstancedBufferGeometry(); rg.instanceCount = RINGS; rg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); rg.setIndex([0, 2, 1, 0, 3, 2]);
    this.ringAt = new THREE.InstancedBufferAttribute(new Float32Array(RINGS * 4).fill(-99), 4).setUsage(THREE.DynamicDrawUsage); rg.setAttribute('aAt', this.ringAt);
    this.ringMat = new THREE.ShaderMaterial({ vertexShader: RING_VERT, fragmentShader: RING_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, uniforms: { uT: { value: 0 }, uInk: { value: new THREE.Vector4(0.92, 0.95, 1, 0.75) } } });
    this.rings = new THREE.Mesh(rg, this.ringMat); this.rings.renderOrder = 3;
    // umbrellas: eight ribs and a stick, in whatever colour
    const top = canopy(), stick = new THREE.CylinderGeometry(0.014, 0.014, 0.95, 4).translate(0, -0.42, 0);
    this.tops = new THREE.InstancedMesh(top, toon(0xffffff, { side: THREE.DoubleSide, detail: false, bands: 3, vertexColors: true }), BROLLIES); this.sticks = new THREE.InstancedMesh(stick, toon(0x302a5c, { detail: false, bands: 3 }), BROLLIES);
    const c = new THREE.Color(); this.tops.setColorAt(0, c);
    for (const m of [this.drops, this.rings, this.tops, this.sticks]) { m.frustumCulled = false; m.visible = false; this.group.add(m); }
    for (const m of [this.tops, this.sticks]) { m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); }
  }
  setNight(k: number) { this.night = k; (this.rainMat.uniforms.uInk.value as THREE.Vector4).set(0.86 - 0.2 * k, 0.9 - 0.2 * k, 1, 0.62 - 0.2 * k); (this.ringMat.uniforms.uInk.value as THREE.Vector4).set(0.92 - 0.35 * k, 0.95 - 0.35 * k, 1, 0.75 - 0.2 * k); }
  /** let it rain, now */
  start() { if (!this.never && this.t < 0) { this.t = 0; this.long = 52 + Math.random() * 18; } }
  /** switched off: dry at once */
  stop() { this.t = -1; this.gloom = this.rain = this.bow = 0; this.since = 1e9; WET.uWet.value.set(0, 0, 0, 0); this.wait = this.every; }
  /** seconds to the next (tests) */
  get next() { return this.wait; }

  update(dt: number, s: Session) {
    const w = WET.uWet.value, p = s.player.pos, W = this.world;
    if (this.never || !this.on) { if (w.x > 0 || this.gloom > 0) this.stop(); this.show(false); CLOUD.uCloud.value.z = SKY; return; }
    this.clock += dt; w.w = this.clock % 3600;
    if (this.t < 0) { this.wait -= dt; if (this.wait <= 0) this.start(); } else {
      this.t += dt;
      if (this.t > GATHER + this.long) { this.t = -1; this.since = 0; this.wait = this.every * (0.8 + Math.random() * 0.4); }
    }
    const wet = this.t >= 0, falling = wet && this.t > GATHER * 0.7;
    this.gloom = go(this.gloom, wet ? 1 : 0, dt / (wet ? GATHER : CLEAR));
    this.rain = go(this.rain, falling && this.t < GATHER + this.long - 3 ? 1 : 0, dt / 5);
    if (!wet) this.since += dt;
    // the ground's wet as soon as it starts; the puddles spread, and then draw in till they're gone
    w.x = this.rain > 0.1 ? go(w.x, 1, dt / 6) : go(w.x, 0, dt / DRY); w.y = this.rain > 0.3 ? go(w.y, 1, dt / SPREAD) : go(w.y, 0, dt / DRY); w.z = this.rain;
    this.bow = wet || this.night > 0.9 ? go(this.bow, 0, dt / 2) : this.since < 75 ? go(this.bow, 1, dt / 9) : go(this.bow, 0, dt / 12);
    CLOUD.uCloud.value.z = SKY - 4.4 * this.gloom * this.gloom;
    // out from under it
    const cam = s.camera.cam.position, under = W.ceilingAt(p.x, p.z, p.y + 0.4) < p.y + 40, u = this.rainMat.uniforms;
    u.uMuch.value = go(u.uMuch.value, under ? 0 : this.rain, dt * 3); this.show(u.uMuch.value > 0.01);
    if (this.drops.visible) {
      const f = u.uFell.value as THREE.Vector3, g = WIND.uWind.value; f.y -= 17 * dt; f.x += g.x * 3.2 * dt; f.z += g.y * 3.2 * dt;
      (u.uAt.value as THREE.Vector3).set(cam.x + (p.x - cam.x) * 0.6, Math.max(cam.y, p.y) + 2.5, cam.z + (p.z - cam.z) * 0.6);
      this.ringMat.uniforms.uT.value = this.clock; this.ringDue += dt * 130 * this.rain;
      while (this.ringDue > 1) { this.ringDue--; const a = Math.random() * 6.283, r = 1 + Math.sqrt(Math.random()) * 11, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r, y = W.groundAt(x, z), i = this.ringN++ % RINGS; if (y < p.y + 3) this.ringAt.setXYZW(i, x, y + 0.03, z, this.clock); }
      this.ringAt.needsUpdate = true;
    }
    this.umbrellas(dt, p);
    s.audio?.loop('rain', this.rain * (under ? 0.05 : 0.16), 1.35, under ? 900 : 5200 + 2500 * gustAt(p.x, p.z));
    // through a puddle
    const v = s.player.vel, fast = Math.hypot(v.x, v.z); this.splash -= dt;
    if (w.y > 0.15 && s.player.grounded && fast > 3 && this.splash <= 0 && standing(p.x, p.z) && this.roads.clearance(p.x, p.z) < 2 && p.y - W.terrainAt(p.x, p.z) < 0.15) {
      this.splash = 0.09; const k = Math.min(1, fast / 12); for (let i = 0; i < 5; i++) { V.set(-v.z * 0.18 * (i % 2 ? 1 : -1) + v.x * 0.35, 1.6 + 2.2 * k * Math.random(), v.x * 0.18 * (i % 2 ? 1 : -1) + v.z * 0.35); s.particles.emit(p, V, 1.3, DROP, 0.42, 9); }
      if (!this.wasIn) s.audio?.fx('sfxHiss', 0.12 + 0.2 * k, 1.5 + Math.random() * 0.4); this.wasIn = true;
    } else if (this.splash <= -0.1) this.wasIn = false;
  }
  private wasIn = false;
  private show(on: boolean) { this.drops.visible = on; this.rings.visible = on; }

  private umbrellas(dt: number, p: THREE.Vector3) {
    if (this.rain < 0.05 && !this.open.size) { this.tops.visible = this.sticks.visible = false; return; }
    let n = 0; const l = this.crowd.peds; this.look = (this.look + 1) % 20;
    for (let i = 0; i < l.length && n < BROLLIES; i++) {
      const q = l[i]; let k = this.open.get(q) ?? 0;
      const near = q.active && (q.x - p.x) ** 2 + (q.z - p.z) ** 2 < 90 * 90;
      if (i % 20 === this.look || !this.out.has(q)) this.out.set(q, near && this.world.ceilingAt(q.x, q.z, q.y + 0.4) > q.y + 40 && this.world.groundAt(q.x, q.z, q.y + 0.5) - q.y < 0.3);
      // (half of them thought to bring one; nobody diving out of your way is holding it)
      const want = near && this.out.get(q) && (i * 7919) % 100 < 52 && (q.state === 'walk' || q.state === 'idle') && this.rain > 0.12 + ((i * 31) % 10) * 0.06;
      k = go(k, want ? 1 : 0, dt * 3.5); if (k <= 0) { this.open.delete(q); continue; } this.open.set(q, k); if (!near) continue;
      const s = q.scale || 1, sn = Math.sin(q.yaw), cs = Math.cos(q.yaw), up = Math.sin(q.phase * 2) * 0.02;
      P.set(q.x + cs * 0.16 + sn * 0.12, q.y + 1.98 * s + up, q.z - sn * 0.16 + cs * 0.12); E.set(0.1, q.yaw + i, 0.05); Q.setFromEuler(E);
      this.tops.setMatrixAt(n, M.compose(P, Q, S.set(0.15 + 0.85 * k, 1.9 - 0.9 * k, 0.15 + 0.85 * k))); this.sticks.setMatrixAt(n, M.compose(P, Q, S.set(1, 1, 1))); this.tops.setColorAt(n, TINTS[(i * 13) % TINTS.length]); n++;
    }
    this.tops.count = this.sticks.count = n; this.tops.visible = this.sticks.visible = n > 0;
    if (n) { this.tops.instanceMatrix.needsUpdate = this.sticks.instanceMatrix.needsUpdate = true; this.tops.instanceColor!.needsUpdate = true; }
  }
}
/** eight panels of cloth, every other one a shade darker, dipping between the ribs */
function canopy() {
  const pos: number[] = [], col: number[] = [], R = [[0, 0.3], [0.34, 0.23], [0.6, 0.04]];
  const at = (a: number, k: number, dip: number) => [Math.cos(a) * R[k][0] * (1 - dip), R[k][1] + dip * 0.25, Math.sin(a) * R[k][0] * (1 - dip)];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, b = ((i + 1) / 8) * Math.PI * 2, m = (a + b) / 2, v = i % 2 ? 0.74 : 1;
    const T = (...p: number[][]) => { for (const q of p) { pos.push(...q); col.push(v, v, v); } };
    T(at(a, 0, 0), at(b, 1, 0), at(a, 1, 0)); T(at(a, 1, 0), at(m, 2, 0.12), at(a, 2, 0)); T(at(a, 1, 0), at(b, 1, 0), at(m, 2, 0.12)); T(at(b, 1, 0), at(b, 2, 0), at(m, 2, 0.12));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  return g;
}
/** how much of the sky the clouds take when it's fine (wind.ts) */
const SKY = CLOUD.uCloud.value.z;
const go = (a: number, b: number, d: number) => (a < b ? Math.min(b, a + d) : Math.max(b, a - d));
const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), V = new THREE.Vector3(), DROP = new THREE.Color(0xcfe2ff);
const TINTS = [0xff2e88, 0xffd400, 0x22b8e8, 0x302a5c, 0xe8473c, 0x3ac87a, 0xfffbe0, 0x8a5ae8, 0x302a5c].map((c) => new THREE.Color(c));

/** the arc, to hang in the sky over against the sun */
export function rainbow(sunDir: THREE.Vector3): THREE.Mesh {
  const g = new THREE.RingGeometry(212, 256, 48, 1, 0, Math.PI), m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uK: { value: 0 } },
    vertexShader: 'varying float vR; void main() { vR = (length(position.xy) - 212.0) / 44.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    // five flat bands
    fragmentShader: `uniform float uK; varying float vR; void main() { int k = int(clamp(vR, 0.0, 0.999) * 5.0); vec3 c = k == 0 ? vec3(0.5, 0.3, 1.0) : k == 1 ? vec3(0.12, 0.62, 1.0) : k == 2 ? vec3(0.25, 0.9, 0.42) : k == 3 ? vec3(1.0, 0.84, 0.12) : vec3(1.0, 0.24, 0.34); gl_FragColor = vec4(c, 0.62 * uK); }` }));
  const l = Math.hypot(sunDir.x, sunDir.z) || 1; m.position.set((-sunDir.x / l) * 480, -70, (-sunDir.z / l) * 480); m.rotation.y = Math.atan2(sunDir.x, sunDir.z); m.renderOrder = -10; m.visible = false; m.name = 'rainbow'; m.frustumCulled = false;
  return m;
}
