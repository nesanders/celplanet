import * as THREE from 'three';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';

// Lightweight post pipeline tuned for integrated GPUs:
//   scene -> (MSAA) target with depth texture
//   bright pass + blur at 1/4 res -> bloom
//   composite: depth-based ink edges (comic outlines on everything), bloom, colour grade, vignette.
//   FXAA on the composited frame (smooths the ink edges, which MSAA can't reach)

const FS_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/**
 * `lite` (phones): 8-bit targets instead of half float, half the memory traffic per pass; the
 * scene target stores sRGB so the darks don't band. Bloom then only catches what reaches white.
 */
export interface PostSettings { msaa: number; bloom: boolean; edges: boolean; fxaa?: boolean; lite?: boolean }

/**
 * three.js's FXAA looks at all eight neighbours of every pixel and then, from only four of them,
 * finds that most pixels are nowhere near an edge. Decide first, and read the neighbours as the
 * plain texels they are rather than through the filter; the picture comes out the same.
 */
function quickFxaa(src: string) {
  const corners = src.match(/l\.ne = [^;]+;\s*l\.nw = [^;]+;\s*l\.se = [^;]+;\s*l\.sw = [^;]+;/)?.[0];
  const parts: [string | RegExp, string][] = [
    [corners ?? 'missing', ''],
    [/l\.contrast = l\.highest - l\.lowest;/, `l.contrast = l.highest - l.lowest;
      if (l.contrast < max(_ContrastThreshold, _RelativeThreshold * l.highest)) return l;
      ${corners}`],
    [/uv \+= texSize \* vec2\(\s*uOffset, vOffset\s*\);\s*return SampleLuminance\(\s*tex2D, uv\s*\);/,
      'return dot(texelFetch(tex2D, clamp(ivec2(gl_FragCoord.xy) + ivec2(uOffset, vOffset), ivec2(0), textureSize(tex2D, 0) - 1), 0).rgb, vec3(0.3, 0.59, 0.11));'],
    [/l\.m = SampleLuminance\(\s*tex2D, uv\s*\);/, 'l.m = SampleLuminance(tex2D, texSize, uv, 0.0, 0.0);'],
    [/return Sample\(\s*tex2D, uv\s*\);/, 'return texelFetch(tex2D, ivec2(gl_FragCoord.xy), 0);'],
  ];
  // (if a new three.js words it differently, use theirs as it is)
  if (!parts.every(([a]) => (typeof a === 'string' ? src.includes(a) : a.test(src)))) { console.warn('FXAA: shader changed, not sped up'); return src; }
  return parts.reduce((s, [a, b]) => s.replace(a, () => b), src);
}

export class Post {
  private target: THREE.WebGLRenderTarget;
  private bloomA: THREE.WebGLRenderTarget;
  private bloomB: THREE.WebGLRenderTarget;
  private quad: THREE.Mesh;
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private scene = new THREE.Scene();
  private brightMat: THREE.ShaderMaterial;
  private blurMat: THREE.ShaderMaterial;
  private compMat: THREE.ShaderMaterial;
  private fxaaMat: THREE.ShaderMaterial;
  private ldr: THREE.WebGLRenderTarget;
  enabled = true;
  /** the square's half side, to drain the colour out of its last few metres; 0: leave it be */
  paperEdge = 0;
  /** the square has coaster track or the like, marked so the lines fade off it sooner (toon's `thin`) */
  thin = false;
  settings: PostSettings = { msaa: 0, bloom: true, edges: true };
  /** 0..1 extra punch on big moments (dunks, funk) */
  hype = 0;
  /** photo-mode filter: 0 none, 1 manga, 2 film, 3 vivid, 4 neon night */
  filter = 0;

  constructor(private renderer: THREE.WebGLRenderer) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.target = this.makeTarget(size.x, size.y, 0, false);
    this.bloomA = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.bloomB = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.ldr = this.makeLdr();
    this.fxaaMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(FXAAShader.uniforms),
      vertexShader: FXAAShader.vertexShader,
      // the composite writes linear values into the LDR target; encode to the screen's colour space here
      fragmentShader: quickFxaa(FXAAShader.fragmentShader).replace(/gl_FragColor = ApplyFXAA\( tDiffuse, resolution.xy, vUv \);/, 'gl_FragColor = ApplyFXAA( tDiffuse, resolution.xy, vUv );\n#include <colorspace_fragment>'),
      depthTest: false, depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);

    this.brightMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uThreshold: { value: 0.92 }, uTexel: { value: new THREE.Vector2() } },
      vertexShader: FS_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; uniform float uThreshold; uniform vec2 uTexel;
        varying vec2 vUv;
        void main() {
          // 4-tap box downsample + soft threshold
          vec3 c = texture2D(tDiffuse, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tDiffuse, vUv + uTexel * vec2(1.0, -1.0)).rgb
                 + texture2D(tDiffuse, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tDiffuse, vUv + uTexel * vec2(1.0, 1.0)).rgb;
          c *= 0.25;
          // one bad pixel would be blurred into a black square
          if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0);
          float l = max(c.r, max(c.g, c.b));
          float k = smoothstep(uThreshold, uThreshold + 0.3, l);
          gl_FragColor = vec4(c * k, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.blurMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2() } },
      vertexShader: FS_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; uniform vec2 uDir;
        varying vec2 vUv;
        void main() {
          vec3 c = texture2D(tDiffuse, vUv).rgb * 0.227;
          c += (texture2D(tDiffuse, vUv + uDir * 1.385).rgb + texture2D(tDiffuse, vUv - uDir * 1.385).rgb) * 0.316;
          c += (texture2D(tDiffuse, vUv + uDir * 3.231).rgb + texture2D(tDiffuse, vUv - uDir * 3.231).rgb) * 0.070;
          gl_FragColor = vec4(c, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.compMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null }, tDepth: { value: null }, tBloom: { value: null },
        uTexel: { value: new THREE.Vector2() }, uInk: { value: 1 }, uNear: { value: 0.1 }, uFar: { value: 1500 },
        uBloom: { value: 0.6 }, uEdges: { value: 1 }, uFilter: { value: 0 }, uUseBloom: { value: 1 }, uHype: { value: 0 }, uTime: { value: 0 }, uDebug: { value: 0 },
        uPaper: { value: 0 }, uPaperNight: { value: 0 }, uKeep: { value: new THREE.Vector3() }, uUnproject: { value: new THREE.Matrix4() }, uSunV: { value: new THREE.Vector3(0, 0, 1) }, uLens: { value: new THREE.Vector2(1, 1) }, uHaze: { value: new THREE.Vector4(1, 1, 1, 0) }, uThin: { value: 0 },
      },
      vertexShader: FS_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse, tDepth, tBloom;
        uniform vec2 uTexel; uniform float uInk; uniform float uNear, uFar, uBloom, uEdges, uUseBloom, uHype, uTime, uDebug, uFilter;
        uniform float uPaper, uPaperNight, uThin; uniform vec3 uSunV; uniform vec2 uLens; uniform vec4 uHaze; uniform vec3 uKeep; uniform mat4 uUnproject;
        varying vec2 vUv;
        float lin(float d) { float z = d * 2.0 - 1.0; return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear)); }
        float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
        vec3 sat(vec3 c, float s) { float l = dot(c, vec3(0.299, 0.587, 0.114)); return mix(vec3(l), c, s); }
        void main() {
          vec3 col = texture2D(tDiffuse, vUv).rgb;
          if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
          // --- the last metres of the square turn to paper, meeting the sketch past the edge
          if (uPaper > 0.5) {
            float dz = texture2D(tDepth, vUv).r;
            if (dz < 1.0) {
              vec4 w = uUnproject * vec4(vec3(vUv, dz) * 2.0 - 1.0, 1.0);
              vec2 p = abs(w.xz / w.w);
              float d = max(p.x, p.y) - uPaper;
              float k = d > 0.02 ? 0.0 : smoothstep(-7.5, -0.4, d);
              // the paper comes through in slanted dabs of the brush that grow until they meet
              vec3 q = w.xyz / w.w;
              vec2 g = vec2((q.x + q.z + q.y) * 2.6, (q.x - q.z + q.y) * 0.45);
              float s = clamp(n2(g) * 0.7 + n2(g * 2.3 + 7.0) * 0.3, 0.0, 1.0);
              k = smoothstep(s * 0.9, s * 0.9 + 0.1, k);
              // whoever is skating keeps their colour, and a little pool of it round their feet
              k *= smoothstep(1.3, 3.0, distance(w.xyz / w.w, uKeep));
              float lm = dot(col, vec3(0.299, 0.587, 0.114));
              vec3 paper = mix(vec3(0.86, 0.80, 0.67), vec3(0.10, 0.11, 0.25), uPaperNight);
              // (water meets the pale wash it has past the edge)
              paper = mix(paper, mix(vec3(0.62, 0.74, 0.74), vec3(0.08, 0.115, 0.29), uPaperNight), smoothstep(0.25, 0.5, (col.b - col.r) / max(col.b, 0.02) - 0.35) * smoothstep(0.1, 0.25, (col.g - col.r) / max(col.b, 0.02)));
              col = mix(col, paper * mix(0.45 + 0.55 * smoothstep(0.0, 0.3, lm), 1.0, k * k * 0.9), k);
            }
          }
          // --- ink edges from depth discontinuities (relative, so far objects still get lines)
          if (uEdges > 0.5) {
            // the ink is sampled a little wider on big screens, so lines keep a brush weight
            vec2 tx = uTexel * uInk;
            float d0 = lin(texture2D(tDepth, vUv).r);
            float dl = lin(texture2D(tDepth, vUv - vec2(tx.x, 0.0)).r);
            float dr = lin(texture2D(tDepth, vUv + vec2(tx.x, 0.0)).r);
            float du = lin(texture2D(tDepth, vUv + vec2(0.0, tx.y)).r);
            float dd = lin(texture2D(tDepth, vUv - vec2(0.0, tx.y)).r);
            // second derivative catches creases as well as silhouettes
            float lap = abs(dl + dr + du + dd - 4.0 * d0) / max(d0, 0.5) / uInk;
            float sil = max(max(d0 - dl, d0 - dr), max(d0 - du, d0 - dd)) / max(d0, 0.5);
            float e = smoothstep(0.035, 0.07, lap) * 0.85 + smoothstep(0.05, 0.12, sil);
            e *= 1.0 - smoothstep(260.0, 620.0, d0); // fade lines into the haze
            // thin track and trusses would be all line from afar: theirs fade much sooner
            if (uThin > 0.5 && e > 0.0) {
              float a = min(texture2D(tDiffuse, vUv).a, min(min(texture2D(tDiffuse, vUv - vec2(tx.x, 0.0)).a, texture2D(tDiffuse, vUv + vec2(tx.x, 0.0)).a), min(texture2D(tDiffuse, vUv + vec2(0.0, tx.y)).a, texture2D(tDiffuse, vUv - vec2(0.0, tx.y)).a)));
              // (standing crops, marked lower still, sooner again: a field is nothing but edges)
              float crop = step(a, 0.35);
              e *= mix(1.0, 1.0 - mix(0.85, 0.94, crop) * smoothstep(mix(22.0, 6.0, crop), mix(110.0, 24.0, crop), min(d0, min(min(dl, dr), min(du, dd)))), 1.0 - smoothstep(0.75, 0.95, a));
            }
            e *= smoothstep(1.9, 3.0, d0); // no lines on geometry dissolving right in front of the lens
            col = mix(col, vec3(0.078, 0.031, 0.169), clamp(e, 0.0, 0.92));
            // the air between here and there glows where you look toward the sun
            float toSun = max(dot(normalize(vec3((vUv * 2.0 - 1.0) * uLens, -1.0)), uSunV), 0.0);
            toSun *= toSun;
            col += uHaze.rgb * (uHaze.a * toSun * toSun * (1.0 - exp(-max(d0 - 12.0, 0.0) / 420.0))) * (1.0 - 0.6 * min(col, 1.0));
            if (uDebug > 0.5) { gl_FragColor = vec4(vec3(e, fract(d0 * 0.05), lap * 10.0), 1.0); return; }
          }
          // --- bloom
          if (uUseBloom > 0.5) {
            vec3 b = texture2D(tBloom, vUv).rgb;
            col += b * (uBloom + uHype * 0.8);
          }
          // --- grade: punchy saturation, gentle S-curve, magenta-tinted shadows, warm highlights
          col = sat(col, 1.12 + uHype * 0.25);
          vec3 cu = min(col, 1.0);
          col = mix(col, cu * cu * (3.0 - 2.0 * cu), 0.35); // gentle S-curve contrast (which turns over past 1)
          float l = dot(col, vec3(0.299, 0.587, 0.114));
          col += vec3(0.025, -0.01, 0.045) * (1.0 - smoothstep(0.0, 0.3, l));
          col += vec3(0.02, 0.01, -0.015) * smoothstep(0.6, 1.0, l);
          // --- photo-mode filters
          if (uFilter > 0.5) {
            float lf = dot(col, vec3(0.299, 0.587, 0.114));
            vec2 fc = gl_FragCoord.xy;
            if (uFilter < 1.5) {          // MANGA: posterised ink on paper with screen-tone dots
              float dots = 0.5 + 0.5 * sin(fc.x * 0.9) * sin(fc.y * 0.9);
              float tone = lf < 0.1 ? 0.0 : lf < 0.26 ? step(0.72, dots) : lf < 0.45 ? step(0.3, dots) : 1.0;
              col = mix(vec3(0.08, 0.05, 0.12), vec3(0.97, 0.95, 0.9), tone);
            } else if (uFilter < 2.5) {   // FILM: warm sepia, lifted blacks, grain
              vec3 sep = vec3(lf * 1.07 + 0.04, lf * 0.92 + 0.03, lf * 0.72 + 0.02);
              col = mix(col, sep, 0.75);
              col = col * 0.88 + 0.06;
              col += (fract(sin(dot(fc + uTime * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.07;
            } else if (uFilter < 3.5) {   // VIVID: big saturation and contrast
              col = sat(col, 1.55);
              col = mix(col, col * col * (3.0 - 2.0 * col), 0.6);
            } else {                      // NEON NIGHT: split-tone indigo shadows, magenta highlights
              col = mix(vec3(0.05, 0.04, 0.22), vec3(1.0, 0.35, 0.85), smoothstep(0.0, 0.9, lf)) * 0.55 + col * 0.65;
              col += vec3(0.1, 0.9, 1.0) * smoothstep(0.75, 1.0, lf) * 0.25;
            }
          }
          // --- vignette
          vec2 q = vUv - 0.5;
          float v = smoothstep(0.85, 0.25, length(q * vec2(1.0, 0.8)));
          col *= mix(0.72, 1.0, v);
          gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
          #include <colorspace_fragment>
        }`,
      depthTest: false, depthWrite: false,
    });
  }

  /** the finished picture before FXAA: sRGB bytes, exactly what the screen will hold, at half the memory traffic of half floats */
  private makeLdr() {
    const t = new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType, depthBuffer: false });
    t.texture.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private makeTarget(w: number, h: number, samples: number, lite: boolean) {
    const depth = new THREE.DepthTexture(w, h);
    depth.type = THREE.UnsignedIntType;
    const t = new THREE.WebGLRenderTarget(w, h, { samples, depthTexture: depth, type: lite ? THREE.UnsignedByteType : THREE.HalfFloatType });
    t.texture.colorSpace = lite ? THREE.SRGBColorSpace : THREE.LinearSRGBColorSpace;
    return t;
  }

  configure(s: PostSettings) {
    const was = this.settings;
    this.settings = { ...s };
    if (s.msaa !== was.msaa || !!s.lite !== !!was.lite) {
      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      this.target.dispose();
      this.target = this.makeTarget(size.x, size.y, s.msaa, !!s.lite);
      for (const k of ['bloomA', 'bloomB'] as const) {
        this[k].dispose();
        this[k] = new THREE.WebGLRenderTarget(1, 1, { type: s.lite ? THREE.UnsignedByteType : THREE.HalfFloatType, depthBuffer: false });
      }
      this.setSize();
    }
  }

  /** where the skater is, who keeps their colours */
  keepColour(p: THREE.Vector3) { (this.compMat.uniforms.uKeep.value as THREE.Vector3).copy(p).y += 0.9; }
  private sunDir = new THREE.Vector3(0, 0, 1);
  /** where the sun is, and how much the air glows that way */
  sun(dir: THREE.Vector3, colour: number, k: number) { this.sunDir.copy(dir).normalize(); const c = new THREE.Color(colour); this.compMat.uniforms.uHaze.value.set(c.r, c.g, c.b, k); }
  set paperNight(n: number) { this.compMat.uniforms.uPaperNight.value = n; }

  setSize() {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.target.setSize(size.x, size.y);
    this.ldr.setSize(size.x, size.y);
    const bw = Math.max(1, Math.floor(size.x / 4)), bh = Math.max(1, Math.floor(size.y / 4));
    this.bloomA.setSize(bw, bh);
    this.bloomB.setSize(bw, bh);
  }

  /** compile the scene's shaders for the target it is drawn into (linear colour, no tone mapping:
   * programs made for the screen are other programs, and would all compile again in the first frame) */
  async compileAsync(scene: THREE.Scene, camera: THREE.PerspectiveCamera, breathe?: () => Promise<unknown>): Promise<void> {
    const r = this.renderer;
    const into = <T>(f: () => T): T => {
      const prev = r.getRenderTarget();
      if (this.enabled) {
        const size = r.getDrawingBufferSize(new THREE.Vector2());
        if (this.target.width !== size.x || this.target.height !== size.y) this.setSize();
        r.setRenderTarget(this.target);
      }
      try { return f(); } finally { r.setRenderTarget(prev); }
    };
    // a branch of the scene at a time (lit by the whole scene), so the loading screen keeps drawing
    if (breathe) {
      const parts: THREE.Object3D[] = [];
      for (const c of scene.children) if (c.children.length > 1 && !(c as THREE.Mesh).isMesh) parts.push(...c.children); else parts.push(c);
      let t0 = performance.now();
      for (const p of parts) {
        into(() => r.compile(p, camera, scene));
        if (performance.now() - t0 > 25) { await breathe(); t0 = performance.now(); }
      }
    }
    // the picture effects' own shaders, each for the target it draws into
    if (this.enabled) {
      const prev = r.getRenderTarget(), was = this.quad.material, fxaa = this.settings.fxaa ?? true;
      const own: [THREE.Material, THREE.WebGLRenderTarget | null][] = [[this.compMat, fxaa ? this.ldr : null]];
      if (this.settings.bloom) own.push([this.brightMat, this.bloomA], [this.blurMat, this.bloomB]);
      if (fxaa) own.push([this.fxaaMat, null]);
      for (const [m, to] of own) { this.quad.material = m; r.setRenderTarget(to); r.compile(this.scene, this.camera); }
      this.quad.material = was; r.setRenderTarget(prev);
    }
    // (the programs are made at once; the promise only waits for the GPU to finish them)
    await into(() => r.compileAsync(scene, camera));
  }

  /** draw the scene once out of sight, for whatever the graphics driver leaves until the first draw */
  warm(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    if (!this.enabled) return;
    const r = this.renderer, prev = r.getRenderTarget();
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    r.setRenderTarget(prev);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, t: number) {
    const r = this.renderer;
    if (!this.enabled) { r.setRenderTarget(null); r.render(scene, camera); return; }
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    if (this.target.width !== size.x || this.target.height !== size.y) this.setSize();
    r.setRenderTarget(this.target);
    r.render(scene, camera);

    if (this.settings.bloom) {
      this.quad.material = this.brightMat;
      this.brightMat.uniforms.tDiffuse.value = this.target.texture;
      this.brightMat.uniforms.uTexel.value.set(1 / this.target.width, 1 / this.target.height);
      r.setRenderTarget(this.bloomA); r.render(this.scene, this.camera);
      this.quad.material = this.blurMat;
      for (let i = 0; i < 2; i++) {
        this.blurMat.uniforms.tDiffuse.value = this.bloomA.texture;
        this.blurMat.uniforms.uDir.value.set((1 + i) / this.bloomA.width, 0);
        r.setRenderTarget(this.bloomB); r.render(this.scene, this.camera);
        this.blurMat.uniforms.tDiffuse.value = this.bloomB.texture;
        this.blurMat.uniforms.uDir.value.set(0, (1 + i) / this.bloomA.height);
        r.setRenderTarget(this.bloomA); r.render(this.scene, this.camera);
      }
    }
    const u = this.compMat.uniforms;
    u.tDiffuse.value = this.target.texture;
    u.tDepth.value = this.target.depthTexture;
    u.tBloom.value = this.bloomA.texture;
    u.uTexel.value.set(1 / this.target.width, 1 / this.target.height);
    u.uInk.value = Math.max(1, Math.min(2.5, this.target.height / 620));
    u.uNear.value = camera.near; u.uFar.value = camera.far;
    u.uEdges.value = this.settings.edges ? 1 : 0;
    u.uUseBloom.value = this.settings.bloom ? 1 : 0;
    u.uHype.value = this.hype;
    u.uFilter.value = this.filter;
    u.uTime.value = t;
    (u.uSunV.value as THREE.Vector3).copy(this.sunDir).transformDirection(camera.matrixWorldInverse);
    { const f = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom; u.uLens.value.set(f * camera.aspect, f); }
    u.uPaper.value = this.paperEdge; u.uThin.value = this.thin ? 1 : 0;
    if (this.paperEdge) (u.uUnproject.value as THREE.Matrix4).copy(camera.matrixWorld).multiply(camera.projectionMatrixInverse);
    this.quad.material = this.compMat;
    const fxaa = this.settings.fxaa ?? true;
    r.setRenderTarget(fxaa ? this.ldr : null);
    r.render(this.scene, this.camera);
    if (fxaa) {
      this.fxaaMat.uniforms.tDiffuse.value = this.ldr.texture;
      this.fxaaMat.uniforms.resolution.value.set(1 / this.ldr.width, 1 / this.ldr.height);
      this.quad.material = this.fxaaMat;
      r.setRenderTarget(null);
      r.render(this.scene, this.camera);
    }
  }
}
