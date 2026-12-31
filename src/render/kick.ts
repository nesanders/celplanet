import * as THREE from 'three';
import { INK_GLSL } from './style';

// What gets kicked up, drawn as the rest of it is: flat paint in two tones with an ink line round it.
//
//  - Puffs: clouds of dust. They're drawn twice, all of them a line's width too big in ink and then all
//    of them in paint, so a heap of puffs is one cloud with one outline. They swell, hang, and break up
//    from one side with a hole eaten out of them: they never go see-through.
//  - Chips: blades of grass, pebbles, clods and drops, that fly, bounce once and lie there a moment.
//  - Tracks: the marks wheels leave: a groove in what's soft, rubber on what's hard, wet out of a puddle.

/** what light there is, by the hour: x to z the tint. Set once a frame by the session */
export const KICK = { uDay: { value: new THREE.Color(1, 1, 1) }, uScale: { value: 500 } };
const NIGHT = new THREE.Color(0.36, 0.34, 0.66);
export const kickNight = (k: number) => { KICK.uDay.value.setRGB(1, 1, 1).lerp(NIGHT, k); };

/** point sizes are in pixels: how many a metre is at a metre's distance, from the picture being drawn */
const _size = new THREE.Vector2();
const sized = (p: THREE.Points) => {
  p.frustumCulled = false;
  p.onBeforeRender = (r, _s, cam) => { r.getDrawingBufferSize(_size); KICK.uScale.value = (_size.y / 2) * (cam as THREE.PerspectiveCamera).projectionMatrix.elements[5]; };
};
const DUST = new THREE.Color(0xe8e0f0);

export class Puffs {
  readonly points = new THREE.Group();
  private pos: Float32Array; private vel: Float32Array; private age: Float32Array; private span: Float32Array;
  /** how old (0..1, over 1 for gone), how big, and its own dice */
  private look: Float32Array; private col: Float32Array;
  private next = 0; private live = 0;
  private geo = new THREE.BufferGeometry();
  constructor(private max = 220) {
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3); this.look = new Float32Array(max * 3).fill(2); this.col = new Float32Array(max * 3);
    this.age = new Float32Array(max).fill(1); this.span = new Float32Array(max).fill(1);
    for (const [k, a] of [['position', this.pos], ['aLook', this.look], ['aCol', this.col]] as const) this.geo.setAttribute(k, new THREE.BufferAttribute(a, 3).setUsage(THREE.DynamicDrawUsage));
    for (const ink of [1, 0]) {
      const m = new THREE.ShaderMaterial({
        uniforms: { ...KICK, uInk: { value: ink } }, transparent: true, depthWrite: false,
        vertexShader: /* glsl */ `
          attribute vec3 aLook, aCol; uniform float uScale; varying vec3 vCol; varying vec2 vTurn; varying float vAge, vRim, vDice;
          void main() {
            vCol = aCol; vAge = aLook.x; vDice = aLook.z; vTurn = vec2(cos(aLook.z * 6.283), sin(aLook.z * 6.283));
            if (aLook.x >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            // (it comes up fast and then hardly grows)
            float px = aLook.y * (0.35 + 0.65 * (1.0 - pow(1.0 - aLook.x, 4.0))) * uScale / max(-mv.z, 0.4);
            // (what's drifting back at the lens gets out of its way)
            px *= smoothstep(0.9, 3.4, -mv.z);
            // the line: about two pixels, thinner on a small one
            vRim = clamp(1.9 / max(px, 1.0), 0.012, 0.1);
            gl_PointSize = px; gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uDay; uniform float uInk; varying vec3 vCol; varying vec2 vTurn; varying float vAge, vRim, vDice;
          float blob(vec2 q) { // a few round dabs run together
            float d = length(q * vec2(0.94, 1.06)) - 0.56;
            for (int i = 0; i < 4; i++) { float k = fract(vDice * 7.0 + float(i) * 0.37), a = float(i) * 1.571 + vDice * 9.0 + (k - 0.5) * 1.1; d = min(d, length(q - vec2(cos(a), sin(a)) * (0.36 + 0.1 * k)) - (0.3 + 0.13 * k)); }
            return d;
          }
          void main() {
            vec2 s = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y) * 2.0, q = vec2(s.x * vTurn.x - s.y * vTurn.y, s.x * vTurn.y + s.y * vTurn.x);
            // eaten away from below as it goes
            float gone = smoothstep(0.42, 1.0, vAge), d = blob(q), hole = length(s - vec2(vTurn.x * 0.35, -0.75 + 0.5 * gone)) - gone * 1.35;
            float rim = uInk > 0.5 ? 0.0 : vRim * 2.0;
            if (d > -rim || hole < rim) discard;
            // the shade, a flat shape on the side away from the light
            float lit = step(length(s - vec2(-0.2, 0.26)) - 0.74, 0.0);
            gl_FragColor = vec4(uInk > 0.5 ? ${INK_GLSL} : vCol * mix(vec3(0.66, 0.6, 0.8), vec3(1.0), lit) * uDay, 1.0);
            #include <colorspace_fragment>
          }`,
      });
      const p = new THREE.Points(this.geo, m); p.renderOrder = ink ? 3 : 4; sized(p); this.points.add(p);
    }
    this.points.visible = false;
  }
  /** one puff: how big it gets (m across), how long it lasts, what colour */
  puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, c: THREE.Color = DUST) {
    const i = this.next; this.next = (i + 1) % this.max; const k = i * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z; this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.age[i] = 0; this.span[i] = life; this.look[k] = 0; this.look[k + 1] = size; this.look[k + 2] = Math.random();
    // (no two quite alike)
    const v = 0.93 + Math.random() * 0.12; this.col[k] = c.r * v; this.col[k + 1] = c.g * v; this.col[k + 2] = c.b * v; this.live = 1;
  }
  /** a ring of them on the ground around p */
  ring(p: THREE.Vector3, n: number, speed = 2.2, size = 0.7, life = 0.55, c: THREE.Color = DUST) {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + Math.random() * 0.5, sp = speed * (0.6 + Math.random() * 0.6);
      this.puff(p.x + Math.cos(a) * 0.25, p.y + 0.12, p.z + Math.sin(a) * 0.25, Math.cos(a) * sp, 0.4 + Math.random() * 0.6, Math.sin(a) * sp, size * (0.55 + Math.random() * 0.5), life * (0.8 + Math.random() * 0.5), c);
    }
  }
  update(dt: number) {
    if (!this.live) return;
    let n = 0; const drag = Math.exp(-4 * dt);
    for (let i = 0; i < this.max; i++) {
      const k = i * 3; if (this.look[k] >= 1) continue;
      this.age[i] += dt; this.look[k] = this.age[i] / this.span[i]; if (this.look[k] >= 1) continue;
      n++; this.vel[k] *= drag; this.vel[k + 2] *= drag; this.vel[k + 1] = this.vel[k + 1] * drag + 0.25 * dt;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
    }
    this.live = n; this.points.visible = n > 0;
    for (const a of ['position', 'aLook', 'aCol']) (this.geo.getAttribute(a) as THREE.BufferAttribute).needsUpdate = true;
  }
}

export const CHIP = { blade: 0, pebble: 1, clod: 2, drop: 3 } as const;
export class Chips {
  readonly points: THREE.Points;
  private pos: Float32Array; private vel: Float32Array; private look: Float32Array; private col: Float32Array;
  /** seconds left, the ground it comes down on, how fast it tumbles */
  private left: Float32Array; private floor: Float32Array; private spin: Float32Array;
  private next = 0; private live = 0;
  constructor(private max = 260) {
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3); this.col = new Float32Array(max * 3); this.look = new Float32Array(max * 3);
    this.left = new Float32Array(max); this.floor = new Float32Array(max); this.spin = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    for (const [k, a] of [['position', this.pos], ['aLook', this.look], ['aCol', this.col]] as const) g.setAttribute(k, new THREE.BufferAttribute(a, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { ...KICK }, transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec3 aLook, aCol; uniform float uScale; varying vec3 vCol; varying float vKind, vRim; varying vec2 vTurn;
        void main() {
          vCol = aCol; vKind = floor(aLook.z); vTurn = vec2(cos(aLook.x), sin(aLook.x));
          if (aLook.y <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
          vec4 mv = modelViewMatrix * vec4(position, 1.0); float px = aLook.y * uScale / max(-mv.z, 0.4) * smoothstep(0.5, 2.0, -mv.z);
          // (a blade of grass is a flick of the brush: no line round it)
          vRim = aLook.z < 1.0 ? 0.0 : clamp(1.4 / max(px, 1.0), 0.0, 0.16) * step(8.0, px);
          gl_PointSize = px; gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uDay; varying vec3 vCol; varying float vKind, vRim; varying vec2 vTurn;
        void main() {
          vec2 s = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y) * 2.0, q = vec2(s.x * vTurn.x - s.y * vTurn.y, s.x * vTurn.y + s.y * vTurn.x); float d;
          if (vKind < 0.5) { q.x += q.y * q.y * 0.35 - 0.12; d = max(abs(q.x) - 0.3 * (1.0 - q.y * q.y) - 0.03, abs(q.y) - 0.96); }
          else if (vKind < 1.5) { vec2 a = abs(q); d = max(max(a.x - 0.66, a.y - 0.5), (a.x + a.y) * 0.72 - 0.6); }
          else if (vKind < 2.5) d = min(length(q) - 0.5, length(q - vec2(0.36, 0.2)) - 0.34);
          else d = min(length(s) - 0.44, max(abs(s.x) - (0.8 - s.y) * 0.5, abs(s.y - 0.32) - 0.42));
          if (d > 0.0) discard;
          vec3 c = vKind > 2.5 ? (length(s - vec2(-0.12, 0.05)) < 0.16 ? vec3(1.0) : vCol) : vCol * (q.x + q.y * 0.6 > 0.16 ? 1.0 : 0.7);
          gl_FragColor = vec4(d > -vRim * 2.0 ? ${INK_GLSL} : c * uDay, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    this.points.renderOrder = 5; sized(this.points); this.points.visible = false;
  }
  add(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, floor: number, c: THREE.Color) {
    const i = this.next; this.next = (i + 1) % this.max; const k = i * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z; this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.look[k] = Math.random() * 6.28; this.look[k + 1] = size; this.look[k + 2] = kind + 0.5; this.left[i] = life; this.floor[i] = floor + size * 0.2; this.spin[i] = kind === CHIP.drop ? 0 : (Math.random() - 0.5) * 26;
    const v = 0.85 + Math.random() * 0.3; this.col[k] = c.r * v; this.col[k + 1] = c.g * v; this.col[k + 2] = c.b * v; this.live = 1;
  }
  update(dt: number) {
    if (!this.live) return;
    let n = 0;
    for (let i = 0; i < this.max; i++) {
      if (this.left[i] <= 0) continue;
      const k = i * 3, kind = Math.floor(this.look[k + 2]); this.left[i] -= dt; if (this.left[i] <= 0) { this.look[k + 1] = 0; continue; }
      n++;
      // (a blade of grass comes down like one)
      this.vel[k + 1] -= (kind === CHIP.blade ? 7 : 13) * dt; if (kind === CHIP.blade) { const f = Math.exp(-2.2 * dt); this.vel[k] *= f; this.vel[k + 2] *= f; this.vel[k + 1] = Math.max(-1.6, this.vel[k + 1]); }
      this.look[k] += this.spin[i] * dt; this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      if (this.pos[k + 1] < this.floor[i]) {
        this.pos[k + 1] = this.floor[i];
        if (kind === CHIP.drop) { this.left[i] = 0; this.look[k + 1] = 0; continue; }
        if (this.vel[k + 1] < -2 && kind === CHIP.pebble) { this.vel[k + 1] *= -0.4; this.vel[k] *= 0.6; this.vel[k + 2] *= 0.6; } else { this.vel[k] = this.vel[k + 1] = this.vel[k + 2] = 0; this.spin[i] = 0; this.left[i] = Math.min(this.left[i], 0.7); }
      }
    }
    this.live = n; this.points.visible = n > 0;
    for (const a of ['position', 'aLook', 'aCol']) (this.points.geometry.getAttribute(a) as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** the marks of two skates: a strip each, the oldest of it written over by the newest */
export class Tracks {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array; private info: Float32Array; private col: Float32Array;
  private at = [0, 0]; private last: ({ x: number; z: number } | null)[] = [null, null];
  private uNow = { value: 0 }; private until = 0;
  /** `n` points to a skate */
  constructor(private n = 110) {
    const N = n * 2 * 2; this.pos = new Float32Array(N * 3); this.info = new Float32Array(N * 3).fill(-99); this.col = new Float32Array(N * 3);
    const g = new THREE.BufferGeometry(), idx: number[] = [];
    for (let f = 0; f < 2; f++) for (let i = 0; i < n; i++) { const a = (f * n + i) * 2, b = (f * n + ((i + 1) % n)) * 2; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    g.setIndex(idx);
    // info: when it was made, which side of the strip, and whether it joins on to the one before (the strip's run)
    for (const [k, a] of [['position', this.pos], ['aInfo', this.info], ['aCol', this.col]] as const) g.setAttribute(k, new THREE.BufferAttribute(a, 3).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...KICK, uNow: this.uNow }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `attribute vec3 aInfo, aCol; uniform float uNow; varying vec3 vCol; varying float vAge, vSide; varying vec2 vRun;
        void main() { vCol = aCol; vAge = uNow - aInfo.x; vSide = aInfo.y; vRun = vec2(aInfo.z, aInfo.z * aInfo.z); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `uniform vec3 uDay; varying vec3 vCol; varying float vAge, vSide; varying vec2 vRun;
        void main() {
          // (between two runs the strip jumps: a run's number is the same all along it, so its square is too)
          if (vRun.x < 0.5 || abs(vRun.y - vRun.x * vRun.x) > 0.02 || vAge > 9.0) discard;
          // it closes up from the sides, and goes in steps
          float w = 1.0 - smoothstep(4.0, 9.0, vAge) * 0.9; if (abs(vSide) > w) discard;
          gl_FragColor = vec4(vCol * uDay, vAge < 3.0 ? 0.62 : vAge < 6.0 ? 0.42 : 0.24);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; this.mesh.visible = false;
  }
  private run = [1, 2];
  /** skate `f` is at x, y, z, going along (dx, dz): `w` wide, in this colour; null when it isn't marking the ground */
  mark(f: number, x: number, y: number, z: number, dx: number, dz: number, w: number, c: THREE.Color | null, now: number) {
    const l = this.last[f];
    if (!c) { this.last[f] = null; return; }
    if (l && (x - l.x) ** 2 + (z - l.z) ** 2 < 0.04) return;
    if (!l || (x - l.x) ** 2 + (z - l.z) ** 2 > 2.2) this.run[f] = (this.run[f] % 60) + 2;
    const i = this.at[f]; this.at[f] = (i + 1) % this.n; this.last[f] = { x, z };
    const h = Math.hypot(dx, dz) || 1, sx = (-dz / h) * w * 0.5, sz = (dx / h) * w * 0.5;
    for (const e of [0, 1]) {
      const v = ((f * this.n + i) * 2 + e) * 3, s = e ? 1 : -1;
      this.pos[v] = x + sx * s; this.pos[v + 1] = y + 0.012; this.pos[v + 2] = z + sz * s; this.info[v] = now; this.info[v + 1] = s; this.info[v + 2] = this.run[f]; this.col[v] = c.r; this.col[v + 1] = c.g; this.col[v + 2] = c.b;
    }
    // (the oldest point is next: it mustn't be joined to this one)
    const o = (f * this.n + ((i + 1) % this.n)) * 6; this.info[o + 2] = this.info[o + 5] = 0;
    this.until = now + 9; for (const a of ['position', 'aInfo', 'aCol']) (this.mesh.geometry.getAttribute(a) as THREE.BufferAttribute).needsUpdate = true;
  }
  update(now: number) { this.uNow.value = now; this.mesh.visible = now < this.until; }
}
