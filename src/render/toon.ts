import * as THREE from 'three';
import { COLORS } from '../config';
import { keepAlive } from './dispose';

// ---------------------------------------------------------------------------
// Cel shading kit: hard-banded toon materials, rim light, inverted-hull ink.
// Everything here is cheap enough for integrated GPUs: no shadow maps, no
// post passes, just two draw calls per outlined mesh.
// ---------------------------------------------------------------------------

// Toon bands carry colour: the shade band leans cool violet, the lit band a touch warm, the way
// hand-painted cels shade (and the gradient map's red channel alone would only give grey).
THREE.ShaderChunk.gradientmap_pars_fragment = THREE.ShaderChunk.gradientmap_pars_fragment.replace(
  'return vec3( texture2D( gradientMap, coord ).r );', 'return texture2D( gradientMap, coord ).rgb;');
const SHADE_TINT = [0.86, 0.8, 1.22], LIT_TINT = [1.02, 1.0, 0.97];

function makeGradient(steps: number[]): THREE.DataTexture {
  const data = new Uint8Array(steps.length * 4);
  steps.forEach((s, i) => {
    const k = i / (steps.length - 1);
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.min(255, Math.round(s * (SHADE_TINT[c] + (LIT_TINT[c] - SHADE_TINT[c]) * k) * 255));
    data[i * 4 + 3] = 255;
  });
  const tex = new THREE.DataTexture(data, steps.length, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** Two hard bands: classic early-2000s cel look. */
export const GRADIENT_2 = keepAlive(makeGradient([0.42, 1.0]));
/** Three bands for large environment surfaces so curvature still reads. */
export const GRADIENT_3 = keepAlive(makeGradient([0.38, 0.72, 1.0]));

/**
 * Tiling value-noise texture used to break up large flat surfaces (concrete speckle, grime).
 * Sampled in world space, so it needs no UVs and stays the same scale on every surface.
 */
export const NOISE_TEX = (() => {
  const N = 128;
  const data = new Uint8Array(N * N * 4);
  // sum of a few octaves of smoothed lattice noise, wrapped so it tiles
  const lattice = (g: number, seed: number) => {
    const v = new Float32Array(g * g);
    let s = seed;
    for (let i = 0; i < v.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; v[i] = s / 4294967296; }
    return (x: number, y: number) => {
      const fx = (x / N) * g, fy = (y / N) * g;
      const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const at = (i: number, j: number) => v[((j % g + g) % g) * g + ((i % g + g) % g)];
      const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
      const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
      return a + (b - a) * sy;
    };
  };
  const oct = [[4, 0.45, 11], [8, 0.27, 23], [16, 0.17, 37], [64, 0.11, 51]].map(([g, w, seed]) => [lattice(g, seed), w] as const);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0;
    for (const [f, w] of oct) v += f(x, y) * w;
    const b = Math.max(0, Math.min(255, Math.round(v * 255)));
    const i = (y * N + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = b; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return keepAlive(t);
})();

export interface ToonOpts {
  map?: THREE.Texture | null;
  rim?: number; // rim light strength 0..1
  rimColor?: THREE.ColorRepresentation;
  bands?: 2 | 3;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  side?: THREE.Side;
  transparent?: boolean;
  vertexColors?: boolean;
  /** world-space grime/speckle + contact shading; defaults on for environment materials */
  detail?: boolean;
  /** characters: surfaces facing down take a cool shade, for a sense of form under flat cel light */
  volume?: boolean;
  /** instanced meshes: a per-vertex `paint` attribute (0..1) says how much the instance colour applies */
  paintMask?: boolean;
  /** spindly things (coaster track): the ink lines let go of them early, so they keep their colour from afar */
  thin?: boolean;
}

/** how brightly `thin` things are floodlit in their own colours (rides at night) */
export const FLOOD = { value: 0 };

const matCache = new Map<string, THREE.MeshToonMaterial>();
/** Surface detail strength and the contact-shade floor (shared by every environment material). */
export const SURFACE = { detail: 0.16, ao: 0.62 };

export function toon(color: THREE.ColorRepresentation, opts: ToonOpts = {}): THREE.MeshToonMaterial {
  // characters (vertex-coloured) and transparent decals skip the surface detail
  const detail = opts.detail ?? (!opts.vertexColors && !opts.transparent);
  const volume = opts.volume ?? false;
  const mask = opts.paintMask ?? false;
  const key = !opts.map && !opts.transparent
    ? `${new THREE.Color(color).getHex()}|${opts.rim ?? 0}|${opts.bands ?? 2}|${opts.emissive ?? ''}|${opts.emissiveIntensity ?? ''}|${opts.side ?? 0}|${opts.vertexColors ? 1 : 0}|${detail ? 1 : 0}|${volume ? 1 : 0}|${mask ? 1 : 0}|${opts.thin ? 1 : 0}`
    : '';
  if (key && matCache.has(key)) return matCache.get(key)!;
  const m = new THREE.MeshToonMaterial({
    color,
    gradientMap: opts.bands === 3 ? GRADIENT_3 : GRADIENT_2,
    map: opts.map ?? null,
    side: opts.side ?? THREE.FrontSide,
    transparent: opts.transparent ?? false,
    vertexColors: opts.vertexColors ?? false,
  });
  if (opts.emissive !== undefined) {
    m.emissive = new THREE.Color(opts.emissive);
    m.emissiveIntensity = opts.emissiveIntensity ?? 1;
  }
  const rim = opts.rim ?? 0;
  if (opts.thin) {
    // (the picture's alpha is spare: half there marks them for the line pass, post.ts)
    m.onBeforeCompile = (s) => {
      s.uniforms.uFlood = FLOOD;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFlood;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * uFlood;')
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.a = 0.5;');
    };
    m.customProgramCacheKey = () => 'toon|thin';
  } else if (rim > 0 || detail || volume || mask) {
    const rimColor = new THREE.Color(opts.rimColor ?? 0xffffff);
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uRim = { value: rim };
      shader.uniforms.uRimColor = { value: rimColor };
      shader.uniforms.uNoise = { value: NOISE_TEX };
      shader.uniforms.uDetail = { value: SURFACE.detail };
      shader.uniforms.uAO = { value: SURFACE.ao };
      if (mask) {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float paint;')
          .replace('#include <color_vertex>', `#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
            vColor = vec3( 1.0 );
          #endif
          #ifdef USE_COLOR
            vColor *= color;
          #endif
          #ifdef USE_INSTANCING_COLOR
            vColor.xyz *= mix(vec3(1.0), instanceColor.xyz, paint);
          #endif`);
      }
      if (detail || volume) {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
          .replace('#include <project_vertex>', `#include <project_vertex>
            vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
            vWNrm = normalize(mat3(modelMatrix) * objectNormal);`);
      }
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uRim; uniform vec3 uRimColor;
          ${detail || volume ? 'varying vec3 vWPos; varying vec3 vWNrm;' : ''}
          ${detail ? 'uniform sampler2D uNoise; uniform float uDetail; uniform float uAO;' : ''}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          ${detail ? `{
            // world-space speckle at two scales, projected along the surface's dominant axis
            vec3 an = abs(vWNrm);
            vec2 duv = an.y > 0.6 ? vWPos.xz : (an.x > an.z ? vWPos.zy : vWPos.xy);
            float n1 = texture2D(uNoise, duv * 0.34).r;
            float n2 = texture2D(uNoise, duv * 0.028 + 0.37).r;
            float det = mix(1.0 - uDetail, 1.0 + uDetail * 0.4, smoothstep(0.2, 0.8, n1))
                      * mix(1.0 - uDetail * 0.9, 1.0 + uDetail * 0.3, smoothstep(0.25, 0.75, n2));
            // contact shading: walls and ramps darken toward their foot near court level
            float vert = 1.0 - smoothstep(0.45, 0.8, an.y);
            float ao = vWPos.y > -0.4 ? mix(uAO, 1.0, smoothstep(0.0, 1.5, vWPos.y)) : 1.0;
            diffuseColor.rgb *= det * mix(1.0, ao, vert);
          }` : ''}
          ${volume ? `{
            float down = 1.0 - smoothstep(-0.75, 0.15, normalize(vWNrm).y);
            diffuseColor.rgb *= mix(vec3(1.0), vec3(0.72, 0.7, 0.86), down);
          }` : ''}`)
        .replace(
          '#include <opaque_fragment>',
          `{
            float rimF = 1.0 - max(dot(normalize(vViewPosition), normal), 0.0);
            outgoingLight += uRimColor * smoothstep(0.62, 0.68, rimF) * uRim;
          }
          #include <opaque_fragment>`,
        );
    };
    // (the rim's strength is a uniform: the same program does them all)
    m.customProgramCacheKey = () => `toon|d${detail ? 1 : 0}|v${volume ? 1 : 0}|m${mask ? 1 : 0}`;
  }
  // nothing but its colour sets it apart: whatever wears it can be merged with others, coloured by vertex
  if (key && !mask && !opts.thin && !opts.vertexColors && opts.emissive === undefined) {
    m.userData.painted = () => toon(0xffffff, { ...opts, bands: opts.bands ?? 2, detail, volume, vertexColors: true });
  }
  if (key) matCache.set(key, keepAlive(m));
  return m;
}

// ---------------------------------------------------------------------------
// Near-camera fade: environment geometry within ~2 m of the lens dissolves (ordered dither, no
// transparency sorting) so fences, truss, neon tubes and props never fill the screen when the
// chase camera rides close to them. Floors (up-facing) are left alone.
// ---------------------------------------------------------------------------

export const NEAR_FADE = { from: 0.8, to: 2.4 };
/**
 * Shared see-through uniforms: the player's chest in view space and the radius of the clear
 * cylinder between camera and player (0 turns it off). Updated once per frame by the game.
 */
export const SEE_THROUGH = { uSeeP: { value: new THREE.Vector3() }, uSeeR: { value: 0 } };
const NF_DECL = 'varying vec3 vNearPos; varying float vNearUp;';
const NF_VERT = `vNearPos = mvPosition.xyz; vNearUp = normalize(mat3(modelMatrix) * normal).y;`;
const NF_FRAG = /* glsl */ `
  uniform vec3 uSeeP; uniform float uSeeR;
  float nfBayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
  float nfBayer4(vec2 a) { return nfBayer2(0.5 * a) * 0.25 + nfBayer2(a); }
  // 1 = solid, 0 = gone: close to the lens, or inside the cylinder between camera and player
  float nfVisible(vec3 q) {
    float v = smoothstep(${NEAR_FADE.from.toFixed(2)}, ${NEAR_FADE.to.toFixed(2)}, -q.z);
    if (uSeeR > 0.0 && -q.z < -uSeeP.z - 0.7) {
      float t = clamp(dot(q, uSeeP) / dot(uSeeP, uSeeP), 0.0, 1.0);
      float d = length(q - uSeeP * t);
      v = min(v, smoothstep(uSeeR * 0.55, uSeeR, d));
    }
    return v;
  }`;
const NF_TEST = `{
  float nf = nfVisible(vNearPos);
  if (vNearUp < 0.7 && nf < 0.999 && nf <= nfBayer4(gl_FragCoord.xy)) discard;
}`;

/** Patch a built-in material (basic/toon/lambert/standard) with the near-camera fade. Idempotent. */
export function addNearFade(m: THREE.Material) {
  if (m.userData.nearFade) return;
  if (!(m instanceof THREE.MeshBasicMaterial || m instanceof THREE.MeshToonMaterial || m instanceof THREE.MeshLambertMaterial || m instanceof THREE.MeshStandardMaterial)) return;
  m.userData.nearFade = true;
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (shader, renderer) => {
    prev.call(m, shader, renderer);
    Object.assign(shader.uniforms, SEE_THROUGH);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${NF_DECL}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${NF_VERT}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${NF_DECL}\n${NF_FRAG}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${NF_TEST}`);
  };
  m.customProgramCacheKey = () => `${prevKey()}|nf`;
  m.needsUpdate = true;
}

/** Apply the near-camera fade to every mesh material under `root` (an arena). */
export function nearFadeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const mm = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!mm || !(o as THREE.Mesh).isMesh) return;
    for (const m of Array.isArray(mm) ? mm : [mm]) addNearFade(m);
  });
}

// ---------------------------------------------------------------------------
// Inverted hull outlines
// ---------------------------------------------------------------------------

const outlineMats = new Map<string, THREE.ShaderMaterial>();

/** `thickness` 0: each vertex says how thick (`thick`) */
export function outlineMaterial(thickness = 0.022, color: THREE.ColorRepresentation = COLORS.ink, fade = true): THREE.ShaderMaterial {
  const key = `${thickness}|${color}|${fade ? 1 : 0}`, own = thickness === 0;
  let m = outlineMats.get(key);
  if (m) return m;
  m = new THREE.ShaderMaterial({
    uniforms: { uThick: { value: thickness }, uColor: { value: new THREE.Color(color) }, ...SEE_THROUGH },
    vertexShader: /* glsl */ `
      ${own ? 'attribute float thick;' : 'uniform float uThick;'}
      varying vec3 vNearPos;
      #include <common>
      #include <skinning_pars_vertex>
      void main() {
        vec3 transformed = position, objectNormal = normal;
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <skinning_vertex>
        vec4 mv = modelViewMatrix * vec4(transformed, 1.0);
        vNearPos = mv.xyz;
        vec3 n = normalize(normalMatrix * objectNormal);
        // grow slightly with distance so far characters still read as inked
        float k = ${own ? 'thick' : 'uThick'} * (1.0 + clamp(-mv.z * 0.035, 0.0, 2.5));
        mv.xyz += n * k;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying vec3 vNearPos;
      ${NF_FRAG}
      void main() {
        ${fade ? 'float nf = nfVisible(vNearPos); if (nf < 0.999 && nf <= nfBayer4(gl_FragCoord.xy)) discard;' : ''}
        gl_FragColor = vec4(uColor, 1.0);
      }`,
    side: THREE.BackSide,
  });
  outlineMats.set(key, keepAlive(m));
  return m;
}

const hullCache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** the same triangles with every corner within a tenth of a millimetre of another made one with it */
function weldPoints(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const P = src.getAttribute('position'), ix = src.index, n = P.count, m = ix ? ix.count : n;
  let size = 16; while (size < n * 2) size *= 2;
  const slot = new Int32Array(size).fill(-1), at = new Int32Array(n), k = new Int32Array(n * 3), out = new Float32Array(n * 3);
  let c = 0;
  for (let i = 0; i < n; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), a = Math.round(x * 1e4), b = Math.round(y * 1e4), d = Math.round(z * 1e4);
    let h = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(d, 83492791)) >>> 0;
    h = (h ^ (h >>> 15)) & (size - 1);
    let q = slot[h];
    while (q >= 0 && (k[q * 3] !== a || k[q * 3 + 1] !== b || k[q * 3 + 2] !== d)) { h = (h + 1) & (size - 1); q = slot[h]; }
    if (q < 0) { q = slot[h] = c++; k[q * 3] = a; k[q * 3 + 1] = b; k[q * 3 + 2] = d; out[q * 3] = x; out[q * 3 + 1] = y; out[q * 3 + 2] = z; }
    at[i] = q;
  }
  const idx = c < 65536 ? new Uint16Array(m) : new Uint32Array(m);
  for (let i = 0; i < m; i++) idx[i] = at[ix ? ix.getX(i) : i];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(out.slice(0, c * 3), 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** Geometry with welded vertices + smooth normals so the hull has no cracks at hard edges. */
export function hullGeometry(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const cached = hullCache.get(src);
  if (cached) return cached;
  const merged = weldPoints(src);
  merged.computeVertexNormals();
  hullCache.set(src, merged);
  return merged;
}

/** Adds an ink outline child to the mesh. */
export function addOutline(mesh: THREE.Mesh, thickness = 0.022, color: THREE.ColorRepresentation = COLORS.ink, fade = true): THREE.Mesh {
  const hull = new THREE.Mesh(hullGeometry(mesh.geometry), outlineMaterial(thickness, color, fade));
  hull.name = 'outline';
  hull.renderOrder = -1;
  hull.frustumCulled = mesh.frustumCulled;
  mesh.add(hull);
  return hull;
}

/** Convenience: create a toon mesh with outline. */
export function inked(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  thickness = 0.022,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  if (thickness > 0) addOutline(m, thickness);
  return m;
}
