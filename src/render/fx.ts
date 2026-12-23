import * as THREE from 'three';
import { keepAlive } from './dispose';

/** Pooled particle system (sparks, confetti, spray) as a single Points draw call. */
export class Particles {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private grav: Float32Array;
  private next = 0;

  constructor(private max = 600) {
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.grav = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const sprite = (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 32;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.moveTo(16, 0); ctx.lineTo(20, 12); ctx.lineTo(32, 16); ctx.lineTo(20, 20); ctx.lineTo(16, 32); ctx.lineTo(12, 20); ctx.lineTo(0, 16); ctx.lineTo(12, 12);
      ctx.closePath(); ctx.fill();
      const t = new THREE.CanvasTexture(c);
      return t;
    })();
    const m = new THREE.PointsMaterial({ size: 0.28, vertexColors: true, map: sprite, transparent: true, alphaTest: 0.3, depthWrite: false, sizeAttenuation: true });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -999;
  }

  emit(p: THREE.Vector3, v: THREE.Vector3, spread: number, color: THREE.Color, life: number, gravity = 9) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
    this.vel[i * 3] = v.x + (Math.random() - 0.5) * spread;
    this.vel[i * 3 + 1] = v.y + (Math.random() - 0.5) * spread;
    this.vel[i * 3 + 2] = v.z + (Math.random() - 0.5) * spread;
    this.col[i * 3] = color.r; this.col[i * 3 + 1] = color.g; this.col[i * 3 + 2] = color.b;
    this.life[i] = life;
    this.grav[i] = gravity;
  }

  burst(p: THREE.Vector3, n: number, colors: THREE.Color[], speed = 7, life = 1.2, gravity = 6) {
    const v = new THREE.Vector3();
    for (let k = 0; k < n; k++) {
      v.set(Math.random() - 0.5, Math.random() * 0.9 + 0.2, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.6));
      this.emit(p, v, 1, colors[k % colors.length], life * (0.6 + Math.random() * 0.6), gravity);
    }
  }

  update(dt: number) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.pos[i * 3 + 1] = -999; continue; }
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    (this.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.points.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** 2D overlay: manga speed lines + flash. Drawn at low resolution, scaled up by CSS. */
export class Overlay {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  speed = 0;
  private flash = 0;
  private flashColor = '#fff';
  private lines: { a: number; r: number; w: number }[] = [];
  private t = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'overlay';
    this.ctx = this.canvas.getContext('2d')!;
    for (let i = 0; i < 46; i++) this.lines.push({ a: Math.random() * Math.PI * 2, r: Math.random(), w: Math.random() });
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const s = 0.5;
    this.canvas.width = Math.ceil(innerWidth * s);
    this.canvas.height = Math.ceil(innerHeight * s);
  }

  doFlash(color = '#ffffff', amount = 0.6) { this.flash = amount; this.flashColor = color; }

  update(dt: number) {
    this.t += dt;
    const { ctx, canvas } = this;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    if (this.speed > 0.02) {
      const cx = w / 2, cy = h * 0.48;
      const R = Math.hypot(w, h) * 0.6;
      ctx.fillStyle = `rgba(255,255,255,${0.55 * this.speed})`;
      for (const l of this.lines) {
        if (Math.random() < 0.3) { l.a = Math.random() * Math.PI * 2; l.w = Math.random(); }
        const inner = R * (0.55 + l.r * 0.25);
        const a = l.a, da = 0.004 + l.w * 0.01;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
        ctx.lineTo(cx + Math.cos(a - da) * inner, cy + Math.sin(a - da) * inner);
        ctx.lineTo(cx + Math.cos(a + da) * R, cy + Math.sin(a + da) * R);
        ctx.fill();
      }
    }
    if (this.flash > 0) {
      ctx.globalAlpha = this.flash;
      ctx.fillStyle = this.flashColor;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
      this.flash = Math.max(0, this.flash - dt * 3);
    }
  }
}

/** Ribbon light-trail that follows a point (skate trails). One draw call. */
export class Trail {
  readonly mesh: THREE.Mesh;
  private pts: THREE.Vector3[] = [];
  private pos: Float32Array;
  private alpha: Float32Array;
  private geo: THREE.BufferGeometry;
  intensity = 0;

  constructor(color: THREE.ColorRepresentation, private n = 24, private width = 0.22) {
    this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 2 * 3);
    this.alpha = new Float32Array(n * 2);
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    this.geo.setIndex(idx);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    const c = new THREE.Color(color).multiplyScalar(1.6);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: c } },
      vertexShader: /* glsl */ `attribute float alpha; varying float vA;
        void main() { vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `uniform vec3 uColor; varying float vA;
        void main() { gl_FragColor = vec4(uColor, vA); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
  }

  tint(c: THREE.Color) { (this.mesh.material as THREE.ShaderMaterial).uniforms.uColor.value.copy(c).multiplyScalar(1.6); }

  update(head: THREE.Vector3, side: THREE.Vector3) {
    this.pts.unshift(head.clone());
    if (this.pts.length > this.n) this.pts.pop();
    const k = this.pts.length;
    for (let i = 0; i < this.n; i++) {
      const p = this.pts[Math.min(i, k - 1)];
      const t = i / (this.n - 1);
      const w = this.width * (1 - t * 0.7);
      this.pos.set([p.x + side.x * w, p.y + side.y * w, p.z + side.z * w], i * 6);
      this.pos.set([p.x - side.x * w, p.y - side.y * w, p.z - side.z * w], i * 6 + 3);
      const a = i < k ? (1 - t) * this.intensity * 0.85 : 0;
      this.alpha[i * 2] = a; this.alpha[i * 2 + 1] = a;
    }
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('alpha') as THREE.BufferAttribute).needsUpdate = true;
  }
}

/**
 * Soft fake-volumetric light cone. Brightest at the lamp, fading toward the far end and toward
 * the cone's silhouette, so beams read as light rather than flat translucent wedges.
 * Use on an open ConeGeometry whose apex (+Y) sits at the lamp.
 */
export function beamMaterial(color: THREE.ColorRepresentation, strength = 0.12): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength } },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uStrength;
      varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main() {
        float along = pow(clamp(vUv.y, 0.0, 1.0), 1.6);          // 1 at the lamp, 0 at the far end
        float core = pow(abs(dot(normalize(vN), normalize(vV))), 1.8); // soft at the silhouette
        gl_FragColor = vec4(uColor * uStrength * along * core, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

/** Soft dust puffs (landings, bails, dunks): grow and fade, one Points draw call. */
export class Puffs {
  readonly points: THREE.Points;
  private pos: Float32Array; private vel: Float32Array; private age: Float32Array; private span: Float32Array; private size: Float32Array;
  private lifeAttr: Float32Array;
  private next = 0;
  constructor(private max = 160, color: THREE.ColorRepresentation = 0xe8e0f0) {
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3);
    this.age = new Float32Array(max).fill(1); this.span = new Float32Array(max).fill(1); this.size = new Float32Array(max);
    this.lifeAttr = new Float32Array(max);
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -999;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aLife', new THREE.BufferAttribute(this.lifeAttr, 1));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uScale: { value: 420 } },
      vertexShader: /* glsl */ `
        attribute float aLife; attribute float aSize; varying float vLife;
        uniform float uScale;
        void main() {
          vLife = aLife;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (0.6 + (1.0 - aLife) * 1.4) * uScale / max(-mv.z, 0.5);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; varying float vLife;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.45, d) * vLife * 0.5;
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor, a);
        }`,
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
  }
  /** a ring of puffs on the ground around p */
  ring(p: THREE.Vector3, n: number, speed = 2.2, size = 0.7, life = 0.55) {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + Math.random() * 0.5;
      const i = this.next; this.next = (this.next + 1) % this.max;
      this.pos[i * 3] = p.x + Math.cos(a) * 0.25; this.pos[i * 3 + 1] = p.y + 0.12; this.pos[i * 3 + 2] = p.z + Math.sin(a) * 0.25;
      const sp = speed * (0.6 + Math.random() * 0.6);
      this.vel[i * 3] = Math.cos(a) * sp; this.vel[i * 3 + 1] = 0.4 + Math.random() * 0.6; this.vel[i * 3 + 2] = Math.sin(a) * sp;
      this.age[i] = 0; this.span[i] = life * (0.7 + Math.random() * 0.5); this.size[i] = size * (0.7 + Math.random() * 0.6);
    }
  }
  update(dt: number) {
    for (let i = 0; i < this.max; i++) {
      if (this.age[i] >= this.span[i]) { this.lifeAttr[i] = 0; continue; }
      this.age[i] += dt;
      const drag = Math.exp(-4 * dt);
      this.vel[i * 3] *= drag; this.vel[i * 3 + 2] *= drag; this.vel[i * 3 + 1] *= drag;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.lifeAttr[i] = Math.max(0, 1 - this.age[i] / this.span[i]);
    }
    const g = this.points.geometry;
    (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aLife') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** Expanding ground rings (dunk slams, quakes). */
export class Shockwaves {
  readonly group = new THREE.Group();
  private rings: { m: THREE.Mesh; t: number; dur: number; r: number }[] = [];
  constructor(n = 6) {
    const geo = new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      m.visible = false;
      this.group.add(m);
      this.rings.push({ m, t: 1, dur: 1, r: 1 });
    }
  }
  fire(p: THREE.Vector3, color: THREE.ColorRepresentation, radius = 6, dur = 0.5) {
    const r = this.rings.find((x) => x.t >= x.dur) ?? this.rings[0];
    r.t = 0; r.dur = dur; r.r = radius;
    r.m.position.set(p.x, p.y + 0.06, p.z);
    (r.m.material as THREE.MeshBasicMaterial).color.set(color);
    r.m.visible = true;
  }
  update(dt: number) {
    for (const r of this.rings) {
      if (r.t >= r.dur) { r.m.visible = false; continue; }
      r.t += dt;
      const u = Math.min(1, r.t / r.dur);
      const e = 1 - (1 - u) * (1 - u) * (1 - u);
      r.m.scale.setScalar(0.4 + e * r.r);
      (r.m.material as THREE.MeshBasicMaterial).opacity = (1 - u) * 0.85;
    }
  }
}

let blobTex: THREE.CanvasTexture | null = null;
/** Shared soft blob-shadow material: a dark core that feathers out, instead of a hard disc. */
export function blobShadowMaterial(opacity = 0.5): THREE.MeshBasicMaterial {
  if (!blobTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d')!;
    const g = x.createRadialGradient(32, 32, 2, 32, 32, 32);
    // a crisp cel disc with only a sliver of soft edge, like a painted shadow
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.78, 'rgba(255,255,255,1)');
    g.addColorStop(0.86, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    blobTex = keepAlive(new THREE.CanvasTexture(c));
  }
  return new THREE.MeshBasicMaterial({ color: 0x1a0b40, alphaMap: blobTex, transparent: true, opacity, depthWrite: false });
}
