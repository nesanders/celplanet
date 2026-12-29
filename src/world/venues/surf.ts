import * as THREE from 'three';
import type { MapData } from '../../geo/mapdata';
import type { World } from '../collision';
import { clamp } from '../../core/math';

// Waves lapping on the beaches. The water's edge is traced off the grid it's kept on (beach.ts), and
// a strip laid along it, from a little way out to as far up the sand as a wave would run. What's
// drawn on the strip moves: a crest comes in, breaks, runs up as a sheet with foam at its lip, and
// slides back, leaving scraps of foam and wet sand. Flat colours with hard edges, like the rest.

export interface Surf {
  mesh: THREE.Mesh | null;
  update(dt: number): void;
  setNight(k: number): void;
  /** how loud it is from here (0..1), and how far up the sand the nearest wave is (0 out, 1 all the way up) */
  hear(p: THREE.Vector3): [loud: number, up: number];
  /** how far up the sand the wave nearest (x, z) is */
  up(x: number, z: number): number;
}

/** across the strip: metres from the water's edge, inland positive (as shares of a wave's run once on the sand) */
const OUT = [-15, -11, -7.5, -4.5, -2.4, -1, 0], UP = [0.2, 0.42, 0.66, 0.92, 1.25];
/** seconds from one wave to the next */
const EVERY = 6.4;

const VERT = /* glsl */ `
  attribute vec4 surf; // along the shore (m), across it (m, inland +), how far up a wave runs here (m), how high the ground is above the water (m)
  varying vec4 vS;
  void main() { vS = surf; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = /* glsl */ `
  uniform float uTime, uNight; varying vec4 vS;
  float hash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  // where the lip of a wave is, k of the way through its turn: up quickly, slower and slower, then back
  float lip(float k, float run) { return k < 0.36 ? mix(-4.5, run, 1.0 - pow(1.0 - k / 0.36, 2.2)) : mix(run, -4.5, pow((k - 0.36) / 0.64, 1.7)); }
  void main() {
    float u = vS.x, o = vS.y, R = vS.z, turn = uTime / ${EVERY.toFixed(1)} + noise(vec2(u * 0.011, 3.0)) * 1.1, n = floor(turn), k = fract(turn);
    // (no two run up the same, and none of them evenly)
    float run = R * (0.62 + 0.38 * noise(vec2(u * 0.045, n * 7.3))), was = R * (0.62 + 0.38 * noise(vec2(u * 0.045, (n - 1.0) * 7.3)));
    float rag = ((noise(vec2(u * 0.55, n * 3.1)) - 0.5) * 1.1 + (noise(vec2(u * 1.7, n * 5.7)) - 0.5) * 0.45) * smoothstep(0.0, 0.14, min(k, 1.0 - k)), e = lip(k, run) + rag, lace = noise(vec2(u * 1.3, o * 1.5 + n * 4.0)) * 0.6 + noise(vec2(u * 3.1, o * 3.3 - n * 2.0)) * 0.4;
    vec3 white = vec3(1.0), pale = vec3(0.56, 0.84, 1.0), mid = vec3(0.17, 0.52, 0.93); vec4 c = vec4(0.0);
    // the sand it has been over stays dark for a while
    float damp = max(mix(was + 0.3, -1.0, smoothstep(0.25, 1.0, k)), k > 0.36 ? run + 0.3 : e);
    if (vS.w > 0.03 && o < damp + rag) c = vec4(0.42, 0.24, 0.16, 0.34);
    if (o < e) {
      float back = e - o, thick = k < 0.36 ? 1.15 : 0.5; // (a fat lip going up, a thin one coming down)
      if (back < thick * (0.55 + lace * 0.8)) c = vec4(white, 1.0);
      else if (lace > 0.47 + back * 0.045 + (k > 0.36 ? (k - 0.36) * 0.2 : 0.0)) c = vec4(white, 1.0);
      else if (o > -3.2 + rag) c = vec4(back < 2.6 ? pale : mid, 0.92);
    } else if (k > 0.36 && o < run + rag && lace > 0.62 + (k - 0.36) * 0.4) c = vec4(white, 1.0); // scraps left behind
    // the next one, coming in
    float s = mix(-14.5, -4.5, clamp((k - 0.25) / 0.75, 0.0, 1.0)) + rag * 0.8, g = o - s, there = noise(vec2(u * 0.09, n * 2.0 + 9.0)), w = (0.1 + 1.0 * smoothstep(0.25, 1.0, k)) * smoothstep(0.24, 0.46, there);
    if (k > 0.25 && there > 0.25) { if (g < 0.0 && g > -w) c = vec4(white, 1.0); else if (g >= 0.0 && g < w * 0.9) c = vec4(0.1, 0.4, 0.85, 1.0); else if (g < 0.0 && g > -w * 3.0 && lace > 0.6) c = vec4(pale, 1.0); }
    if (c.a < 0.01) discard;
    c.rgb *= mix(vec3(1.0), vec3(0.32, 0.37, 0.66), uNight);
    gl_FragColor = c;
    #include <colorspace_fragment>
  }`;

export function* buildSurf(md: MapData, world: World): Generator<void, Surf> {
  const still: Surf = { mesh: null, update() {}, setNight() {}, hear: () => [0, 0], up: () => 0 };
  if (!world.beach) return still;
  const t = world.terrain, n = t.n, half = md.half, { f, near } = world.beach, lines = trace(f, near, n, 0.5).map((l) => l.map(([i, j]) => [t.x0 + i * t.step, t.z0 + j * t.step] as [number, number]));
  yield;
  // (sand right down to the water, wherever the map's outline of the beach stops)
  for (const l of lines) (md.venueInk ??= []).push({ t: 'line', pts: even(l, 5).flat(), w: 17, col: '#f2dc9a', round: true });

  const pos: number[] = [], surf: number[] = [], idx: number[] = [], ears: { x: number; y: number; z: number; u: number }[] = [], W = OUT.length + UP.length;
  let along = 0;
  for (const l of lines) {
    const p = even(l, 2.6); if (p.length < 8) { continue; }
    const m = p.length; let last = -1; along += 40;
    for (let k = 0; k < m; k++) {
      const a = p[Math.max(0, k - 2)], b = p[Math.min(m - 1, k + 2)], [x, z] = p[k], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; let nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len; if (k) along += Math.hypot(x - p[k - 1][0], z - p[k - 1][1]);
      // (inland is the way it gets drier)
      const at = (px: number, pz: number) => f[clamp(Math.round((pz - t.z0) / t.step), 0, n - 1) * n + clamp(Math.round((px - t.x0) / t.step), 0, n - 1)]; if (at(x + nx * 8, z + nz * 8) > at(x - nx * 8, z - nz * 8)) { nx = -nx; nz = -nz; }
      let level = NaN; for (const d of [2, 5, 8, 12]) { level = world.waterAt(x - nx * d, z - nz * d); if (!isNaN(level)) break; }
      if (isNaN(level) || Math.abs(x) > half - 2 || Math.abs(z) > half - 2) { last = -1; continue; }
      // as far up as a wave would run: not up a bank, nor into a road or a wall
      let run = 0; for (; run < 7; run += 0.5) { const g = t.at(x + nx * (run + 0.5), z + nz * (run + 0.5)); if (g > level + 0.35 + run * 0.13) break; } if (run < 1) { last = -1; continue; } run = Math.max(1.8, run);
      const row = pos.length / 3; [...OUT, ...UP.map((q) => q * run)].forEach((o) => { const px = clamp(x + nx * o, -half, half), pz = clamp(z + nz * o, -half, half); pos.push(px, Math.max(t.at(px, pz), level) + (o > 0 ? 0.09 : 0.05), pz); surf.push(along, o, run, t.at(px, pz) - level); });
      if (last >= 0) { const s = nx * (b[1] - a[1]) - nz * (b[0] - a[0]) > 0; for (let q = 0; q + 1 < W; q++) { const A = last + q, B = last + q + 1, C = row + q, D = row + q + 1; if (s) idx.push(A, C, B, B, C, D); else idx.push(A, B, C, B, D, C); } }
      last = row; if (k % 8 === 0) ears.push({ x, y: level, z, u: along });
    }
    yield;
  }
  if (!idx.length) return still;
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('surf', new THREE.Float32BufferAttribute(surf, 4)); geo.setIndex(idx); geo.computeBoundingSphere();
  const time = { value: 0 }, night = { value: 0 }, mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, uniforms: { uTime: time, uNight: night } }));
  mesh.name = 'surf'; mesh.renderOrder = 2;
  return {
    mesh, update(dt) { time.value = (time.value + dt) % 3600; }, setNight(k) { night.value = k; },
    up(x, z) { let d = Infinity, u = 0; for (const e of ears) { const q = (e.x - x) ** 2 + (e.z - z) ** 2; if (q < d) { d = q; u = e.u; } } const k = (time.value / EVERY + noise(u * 0.011, 3) * 1.1) % 1; return k < 0.36 ? k / 0.36 : 1 - (k - 0.36) / 0.64; },
    hear(p) {
      let d = Infinity, u = 0; for (const e of ears) { const q = Math.hypot(e.x - p.x, (e.y - p.y) * 0.7, e.z - p.z); if (q < d) { d = q; u = e.u; } }
      if (d > 90) return [0, 0]; const k = (time.value / EVERY + noise(u * 0.011, 3) * 1.1) % 1; return [1 / (1 + (d / 20) ** 2), k < 0.36 ? k / 0.36 : 1 - (k - 0.36) / 0.64];
    },
  };
}

/** the shader's own noise, so that what's heard is what's seen */
function noise(x: number, y: number) {
  const fr = (v: number) => v - Math.floor(v), hash = (a: number, b: number) => { let p = fr(a * 123.34), q = fr(b * 345.45); const d = p * (p + 34.345) + q * (q + 34.345); p += d; q += d; return fr(p * q); }, i = Math.floor(x), j = Math.floor(y), s = (v: number) => v * v * (3 - 2 * v), u = s(x - i), v = s(y - j), m = (a: number, b: number, k: number) => a + (b - a) * k;
  return m(m(hash(i, j), hash(i + 1, j), u), m(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}

/** the line where a grid of heights passes `level`, as runs of points in grid steps */
function trace(f: Float32Array, on: Uint8Array, n: number, level: number): [number, number][][] {
  const next = new Map<number, number[]>(), P = new Map<number, [number, number]>(), put = (a: number, b: number) => { (next.get(a) ?? next.set(a, []).get(a)!).push(b); (next.get(b) ?? next.set(b, []).get(b)!).push(a); };
  // (a crossing is known by the grid edge it's on: 2k along a row, 2k + 1 down a column)
  const cross = (i: number, j: number, down: boolean) => { const a = j * n + i, b = down ? a + n : a + 1, id = a * 2 + (down ? 1 : 0); if (!P.has(id)) { const k = clamp((level - f[a]) / (f[b] - f[a] || 1e-6), 0, 1); P.set(id, [i + (down ? 0 : k), j + (down ? k : 0)]); } return id; };
  for (let j = 0; j + 1 < n; j++) for (let i = 0; i + 1 < n; i++) {
    const a = j * n + i; if (!on[a]) continue; const s = [f[a] > level, f[a + 1] > level, f[a + n + 1] > level, f[a + n] > level], e: number[] = [];
    if (s[0] !== s[1]) e.push(cross(i, j, false)); if (s[1] !== s[2]) e.push(cross(i + 1, j, true)); if (s[2] !== s[3]) e.push(cross(i, j + 1, false)); if (s[3] !== s[0]) e.push(cross(i, j, true));
    if (e.length >= 2) put(e[0], e[1]); if (e.length === 4) put(e[2], e[3]);
  }
  const out: [number, number][][] = [], seen = new Set<number>(), walk = (s: number) => { const l = [P.get(s)!]; seen.add(s); let at = s; for (;;) { const go = next.get(at)!.find((q) => !seen.has(q)); if (go === undefined) break; seen.add(go); l.push(P.get(go)!); at = go; } return l; };
  for (const [k, v] of next) if (v.length === 1 && !seen.has(k)) out.push(walk(k));
  // (what's left goes round and round: an island)
  for (const k of next.keys()) if (!seen.has(k)) { const l = walk(k); l.push(l[0]); out.push(l); }
  return out;
}
/** eased, and a point every `step` metres */
function even(l: [number, number][], step: number): [number, number][] {
  let p = l; const shut = Math.hypot(l[0][0] - l[l.length - 1][0], l[0][1] - l[l.length - 1][1]) < 0.01;
  for (let k = 0; k < 4; k++) p = p.map((q, i) => { const a = p[i - 1] ?? (shut ? p[p.length - 2] : null), b = p[i + 1] ?? (shut ? p[1] : null); return a && b ? [(a[0] + 2 * q[0] + b[0]) / 4, (a[1] + 2 * q[1] + b[1]) / 4] : q; });
  const out: [number, number][] = [p[0]]; let want = step;
  for (let i = 1, s = 0; i < p.length; i++) { const d = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); while (s + d >= want) { const k = (want - s) / d; out.push([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * k, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k]); want += step; } s += d; }
  return out;
}
