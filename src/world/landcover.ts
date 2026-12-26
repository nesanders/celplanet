import type { Terrain } from '../geo/elevation';
import type { Proj } from '../geo/project';
import { climateAt, type Climate } from '../geo/climate';

// What the bare ground is, where the map has nothing to say: snow above the snowline, rock on cliffs
// and high scree, alpine meadow above the trees, then sand, dry grass or green by climate. Painted
// under everything OSM draws, in a few hard-edged cel tones with blobby noise at the borders.

export const Cover = { Snow: 0, Rock: 1, Scree: 2, Tundra: 3, Desert: 4, Dry: 5, Green: 6, Lush: 7, Boreal: 8 } as const;
export type Cover = (typeof Cover)[keyof typeof Cover];

/** [base, shade, light]; snow and rock are cool (blue over red) so the ground shader can tell them from paving */
export const COVER_COLS: [string, string, string][] = [
  ['#eef4ff', '#d6e0f6', '#ffffff'], // snow
  ['#8d8799', '#766f86', '#a39daf'], // rock
  ['#a8a2ae', '#928b9c', '#bbb5c0'], // scree
  ['#a6b46a', '#8f9f5c', '#b9c47c'], // tundra
  ['#ecd29a', '#dcbb7e', '#f6e2b4'], // desert sand
  ['#b0c468', '#9cb05a', '#c4d47c'], // dry grass
  ['#8fd16a', '#6dbb55', '#a5dc7c'], // temperate grass
  ['#62c95a', '#4cb14c', '#7cd86a'], // tropical
  ['#86bb6a', '#6ea65a', '#9bca7c'], // boreal
];

// cheap smooth value noise
function hash(i: number, j: number) {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, z: number) {
  const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}
const fbm = (x: number, z: number) => vnoise(x, z) * 0.65 + vnoise(x * 2.7 + 17, z * 2.7 - 9) * 0.35;

export interface LandCover {
  clim: Climate;
  /** height above sea level of a point (m) */
  alt(x: number, z: number): number;
  at(x: number, z: number): Cover;
  /** may a tree grow here? */
  treeOk(x: number, z: number): boolean;
  /** true when the whole square is plain lowland green, so painting can stay simple */
  plain: boolean;
}

export function landCover(terrain: Terrain, proj: Proj): LandCover {
  const clim = climateAt(proj.lat0, proj.lon0);
  const hf = terrain.hf, n = hf.n, base = terrain.ok ? terrain.base : 0;
  // slope per grid cell (rise over run)
  const slope = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const dx = (hf.get(i + 1, j) - hf.get(i - 1, j)) / (2 * hf.step), dz = (hf.get(i, j + 1) - hf.get(i, j - 1)) / (2 * hf.step);
    slope[j * n + i] = terrain.ok ? Math.hypot(dx, dz) : 0;
  }
  const slopeAt = (x: number, z: number) => {
    const fx = (x - hf.x0) / hf.step, fz = (z - hf.z0) / hf.step;
    const i = Math.max(0, Math.min(n - 2, Math.floor(fx))), j = Math.max(0, Math.min(n - 2, Math.floor(fz)));
    const tx = Math.min(1, Math.max(0, fx - i)), tz = Math.min(1, Math.max(0, fz - j));
    const a = slope[j * n + i], b = slope[j * n + i + 1], c = slope[(j + 1) * n + i], d = slope[(j + 1) * n + i + 1];
    return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
  };
  const alt = (x: number, z: number) => base + hf.at(x, z);
  const lowland = (x: number, z: number, nb: number): Cover => {
    const a = clim.arid + (nb - 0.5) * 0.35;
    if (a > 0.72) return Cover.Desert;
    if (a > 0.42) return Cover.Dry;
    if (clim.cold > 0.35 + (nb - 0.5) * 0.3) return Cover.Boreal;
    if (clim.tropic > 0.45 + (nb - 0.5) * 0.3) return Cover.Lush;
    return Cover.Green;
  };
  const at = (x: number, z: number): Cover => {
    const nb = fbm(x / 70, z / 70), nf = vnoise(x / 13 + 31, z / 13 - 7);
    const h = alt(x, z), s = slopeAt(x, z);
    const snowT = clim.snowline + (nb - 0.5) * 360 + (nf - 0.5) * 80;
    // cliffs shed their snow and their soil
    const cliff = s > 0.95 + (nf - 0.5) * 0.3;
    if (h > snowT) return s > 1.25 + (nf - 0.5) * 0.4 ? Cover.Rock : Cover.Snow;
    if (cliff) return Cover.Rock;
    const tl = clim.treeline + (nb - 0.5) * 200;
    if (h > tl && clim.snowline > tl) {
      const band = (h - tl) / (clim.snowline - tl) + (nf - 0.5) * 0.25;
      if (band > 0.62 || s > 0.7) return Cover.Scree;
      if (band > 0.1 || clim.arid > 0.6) return clim.arid > 0.6 ? Cover.Scree : Cover.Tundra;
    }
    // bare dirt-rock on steep hillsides
    if (s > 0.72 + (nf - 0.5) * 0.25) return clim.arid > 0.5 ? Cover.Scree : Cover.Rock;
    return lowland(x, z, nb);
  };
  // is the whole square plain green? (sample a coarse grid)
  let plain = true;
  const half = -hf.x0;
  for (let z = -half; z <= half && plain; z += half / 8) for (let x = -half; x <= half; x += half / 8) {
    if (at(x, z) !== Cover.Green) { plain = false; break; }
  }
  const treeOk = (x: number, z: number) => {
    const h = alt(x, z);
    return h < clim.treeline + (fbm(x / 70, z / 70) - 0.5) * 200 && slopeAt(x, z) < 0.9;
  };
  return { clim, alt, at, treeOk, plain };
}

/** Paint the land cover into a canvas (size × size covering ±half), hard-edged, with a little speckle (a band at a time). */
export function* paintCover(g: CanvasRenderingContext2D, size: number, half: number, cover: LandCover): Generator<void, HTMLCanvasElement> {
  // classify at half resolution, upscale with smoothing (crisp enough edges at ~0.8 m)
  const N = Math.max(256, size >> 1), m = (half * 2) / N;
  const rgb = COVER_COLS.map((t) => t.map((h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]));
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const cg = c.getContext('2d')!;
  const img = cg.createImageData(N, N), d = img.data;
  // classifying every pixel is the slow part: classify a coarse grid first, and only look closer
  // inside cells whose corners disagree (the edges between covers)
  const C = 4, M = Math.ceil(N / C) + 1, coarse = new Uint8Array(M * M);
  for (let J = 0; J < M; J++) {
    for (let I = 0; I < M; I++) coarse[J * M + I] = cover.at(-half + (Math.min(N - 1, I * C) + 0.5) * m, -half + (Math.min(N - 1, J * C) + 0.5) * m);
    if (J % 32 === 31) yield;
  }
  // the patches' noise (vnoise), a row at a time: for each cover, the four corners of the square of
  // noise it was last in, which the next several pixels are in too
  const K = COVER_COLS.length, row = new Int32Array(K), rv = new Float64Array(K), col = new Int32Array(K), q = new Float64Array(K * 4), on = new Int32Array(K);
  for (let j = 0; j < N; j++) {
    const z = -half + (j + 0.5) * m, J = Math.floor(j / C);
    for (let cv = 0; cv < K; cv++) { const w = z / 6 - cv * 7, fz = w - (row[cv] = Math.floor(w)); rv[cv] = fz * fz * (3 - 2 * fz); on[cv] = 0; }
    for (let i = 0; i < N; i++) {
      const x = -half + (i + 0.5) * m, I = Math.floor(i / C);
      const c0 = coarse[J * M + I];
      const cv = c0 === coarse[J * M + I + 1] && c0 === coarse[(J + 1) * M + I] && c0 === coarse[(J + 1) * M + I + 1] ? c0 : cover.at(x, z);
      // two-tone cel patches plus sparse light flecks
      const w = x / 6 + cv * 13, wi = Math.floor(w), fx = w - wi, u = fx * fx * (3 - 2 * fx), v = rv[cv], Q = cv * 4;
      if (!on[cv] || col[cv] !== wi) {
        const r = row[cv];
        on[cv] = 1; col[cv] = wi;
        q[Q] = hash(wi, r); q[Q + 1] = hash(wi + 1, r); q[Q + 2] = hash(wi, r + 1); q[Q + 3] = hash(wi + 1, r + 1);
      }
      const a = q[Q], c2 = q[Q + 2], p = (a + (q[Q + 1] - a) * u) * (1 - v) + (c2 + (q[Q + 3] - c2) * u) * v;
      const tone = rgb[cv][p > 0.68 ? 1 : hash(i * 7 + 3, j * 13 + cv) > 0.985 ? 2 : 0];
      const o = (j * N + i) * 4;
      d[o] = tone[0]; d[o + 1] = tone[1]; d[o + 2] = tone[2]; d[o + 3] = 255;
    }
    if (j % 64 === 63) yield;
  }
  cg.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = true;
  g.drawImage(c, 0, 0, size, size);
  return c;
}
