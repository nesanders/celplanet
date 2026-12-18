import { groundFrom, type Terrain } from './elevation';
import type { MapData } from './mapdata';

// Some elevation sources aren't bare earth where a city is dense and tall: radar (SRTM) heights
// over Hong Kong's towers come back as the towers, blurred by the coarse grid into smooth 10-20 m
// swells every block or two (and dips below sea level between them), on what is really flat
// reclaimed land. The map gives it away: on that ground the main roads would climb 8-14% half the
// time (elsewhere, hilly San Francisco and Cape Town included, it's 1-5%). There only the broad
// shape of the land is kept: it's smoothed, more until the main roads come out gentle, which keeps
// hillsides a few hundred metres across and takes out the swells. The raw heights stay as
// they were, for finding the sea.

/** Gaussian-ish blur by three box passes of radius r cells, each way */
function smooth(a: Float32Array, n: number, r: number) {
  const out = a.slice(), tmp = new Float32Array(a.length);
  for (let pass = 0; pass < 3; pass++) {
    for (const dir of [0, 1]) {
      const src = dir ? tmp : out, dst = dir ? out : tmp;
      for (let l = 0; l < n; l++) {
        const at = (k: number) => (dir ? k * n + l : l * n + k);
        let s = 0;
        for (let k = -r; k <= r; k++) s += src[at(Math.min(n - 1, Math.max(0, k)))];
        for (let k = 0; k < n; k++) {
          dst[at(k)] = s / (2 * r + 1);
          s += src[at(Math.min(n - 1, k + r + 1))] - src[at(Math.max(0, k - r))];
        }
      }
    }
  }
  return out;
}

const OPEN_R = 90, SMOOTH_R = 24;

/** running min (or max) over a square window of radius r cells: the separable erosion (dilation) */
function morph(a: Float32Array, n: number, r: number, max: boolean) {
  const tmp = new Float32Array(a.length), out = new Float32Array(a.length);
  const pick = max ? Math.max : Math.min;
  for (const dir of [0, 1]) {
    const src = dir ? tmp : a, dst = dir ? out : tmp;
    for (let l = 0; l < n; l++) {
      for (let k = 0; k < n; k++) {
        let v = max ? -Infinity : Infinity;
        for (let d = Math.max(0, k - r), e = Math.min(n - 1, k + r); d <= e; d++) v = pick(v, src[dir ? d * n + l : l * n + d]);
        dst[dir ? k * n + l : l * n + k] = v;
      }
    }
  }
  return out;
}

/**
 * Take the buildings (and tree canopy) out of a surface model: an opening (erode, then dilate)
 * removes anything narrower than about twice the radius and leaves broader landforms (hillsides,
 * valleys, embankments) where they were. The streets between the blocks are what's left.
 */
function opening(a: Float32Array, n: number, r: number) { return morph(morph(a, n, r, false), n, r, true); }

export function bareEarth(t: Terrain, md: MapData): Terrain {
  if (!t.ok) return t;
  const raw = t.raw, n = raw.n, st = raw.step, x0 = raw.x0, z0 = raw.z0, N = n * n;
  // the main roads, every 40 m along them (on the ground: not bridges, not raised)
  const pts: number[][] = [];
  for (const r of md.roads) {
    if (!/^(motorway|trunk|primary|secondary)$/.test(r.cls) || r.bridge || r.layer !== 0) continue;
    const line: number[] = [r.pts[0], r.pts[1]];
    let acc = 0;
    for (let k = 2; k < r.pts.length; k += 2) {
      const L = Math.hypot(r.pts[k] - r.pts[k - 2], r.pts[k + 1] - r.pts[k - 1]);
      for (let s = 4; s <= L; s += 4) {
        if ((acc += 4) < 40) continue;
        acc = 0;
        line.push(r.pts[k - 2] + ((r.pts[k] - r.pts[k - 2]) * s) / L, r.pts[k - 1] + ((r.pts[k + 1] - r.pts[k - 1]) * s) / L);
      }
    }
    if (line.length >= 4) pts.push(line);
  }
  /** the typical grade of a main road over this ground */
  const grade = (g: Float32Array) => {
    const at = (x: number, z: number) => g[Math.min(n - 1, Math.max(0, Math.round((z - z0) / st))) * n + Math.min(n - 1, Math.max(0, Math.round((x - x0) / st)))];
    const gr: number[] = [];
    for (const l of pts) for (let k = 2; k < l.length; k += 2) gr.push(Math.abs(at(l[k], l[k + 1]) - at(l[k - 2], l[k - 1])) / Math.max(1, Math.hypot(l[k] - l[k - 2], l[k + 1] - l[k - 1])));
    gr.sort((a, b) => a - b);
    return { n: gr.length, p50: gr[gr.length >> 1] ?? 0 };
  };
  const raw0 = new Float32Array(N);
  for (let k = 0; k < N; k++) raw0[k] = Math.max(0, raw.data[k]);
  // only where there are blocks of buildings to carry: mountain roads (Mount Rushmore, the Alps)
  // climb steeply over ground that really is that steep, and a lone farmhouse is no tower
  let tall = 0, cover = 0;
  for (const b of md.buildings) { if (b.height >= 30) tall++; cover += b.area; }
  if (tall < 20 && cover / ((md.half * 2) ** 2) < 0.2) return t;
  // the blocks first: an opening a little wider than a city block's buildings (Tokyo's tiles carry
  // every rooftop of Shibuya as a 5-15 m swell, and the streets rose and fell over each one)
  // ...as far as the tiles carry rooftops at all. They give it away by how sharply the streets bend:
  // a real hill bends a street gently (San Francisco's and Lisbon's, from bare-earth surveys, by
  // 0.2-0.3 m over 10 m at the most), rooftop swells bend them twice as hard and more (Osaka 0.4,
  // Shibuya 0.5, Paris 0.55, Hong Kong 0.85). In between, a blend of the two.
  const bil = (g: Float32Array, x: number, z: number) => {
    const fx = Math.max(0, Math.min(n - 1.001, (x - x0) / st)), fz = Math.max(0, Math.min(n - 1.001, (z - z0) / st)), i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    return (g[j * n + i] * (1 - tx) + g[j * n + i + 1] * tx) * (1 - tz) + (g[(j + 1) * n + i] * (1 - tx) + g[(j + 1) * n + i + 1] * tx) * tz;
  };
  const bends: number[] = [];
  for (const r of md.roads) {
    if (r.bridge || r.layer !== 0 || !r.car) continue;
    const p = r.pts, line: number[] = [];
    for (let k = 2; k < p.length; k += 2) { const L = Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]); for (let s = 0; s < L; s += 5) line.push(p[k - 2] + ((p[k] - p[k - 2]) * s) / L, p[k - 1] + ((p[k + 1] - p[k - 1]) * s) / L); }
    const h = (m: number) => bil(raw0, line[m * 2], line[m * 2 + 1]);
    for (let k = 2; k + 2 < line.length / 2; k += 2) bends.push(Math.abs(h(k) - (h(k - 2) + h(k + 2)) / 2));
  }
  bends.sort((a, b) => a - b);
  const bend90 = bends.length > 200 ? bends[Math.floor(bends.length * 0.9)] : 0;
  const mix = Math.max(0, Math.min(1, (bend90 - 0.28) / 0.12));
  if (mix <= 0) return t;
  const opened = opening(raw0, n, Math.round(OPEN_R / st));
  const flat = smooth(opened, n, Math.round(SMOOTH_R / st)), land = new Float32Array(N);
  for (let k = 0; k < N; k++) land[k] = raw0[k] + (flat[k] - raw0[k]) * mix;
  const g0 = grade(smooth(land, n, Math.round(12 / st)));
  if (g0.n < 60 || g0.p50 < 0.07) {
    console.info(`elevation: the tiles carry rooftops (streets bend ${bend90.toFixed(2)} m in 10): ${Math.round(mix * 100)}% taken out, main roads climb ${(g0.p50 * 100).toFixed(1)}%`);
    for (let k = 0; k < N; k++) if (raw.data[k] < -2) land[k] = Math.min(land[k], raw.data[k]);
    const { hf, base } = groundFrom(raw, land, 3);
    return { ...t, hf, base, dsm: bend90 };
  }
  // smooth it until they'd be roads again (keeping the broad lie of the land: a hillside a few
  // hundred metres across stays a hillside)
  let g = land, r = 0, p = g0.p50;
  for (const R of [90, 150, 220, 320]) {
    r = R; g = smooth(land, n, Math.round(R / st));
    if ((p = grade(g).p50) < 0.05) break;
  }
  console.info(`elevation: main roads here would climb ${(g0.p50 * 100).toFixed(0)}% (the tiles carry the towers): smoothed over ${r} m, now ${(p * 100).toFixed(1)}%`);
  for (let k = 0; k < N; k++) if (raw.data[k] < -2) g[k] = Math.min(g[k], raw.data[k]);
  const { hf, base } = groundFrom(raw, g, 1);
  return { ...t, hf, base, dsm: g0.p50 };
}
