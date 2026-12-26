import { groundFrom, Heightfield, type Terrain } from './elevation';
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
/** the lone spikes: how narrow (the opening's radius, metres) and how high above their surroundings */
const SPIKE_R = 60, SPIKE_H = 8;
/** ...and how steeply (drop over run, to the ground outside within two cells) most of its edge falls away */
const SPIKE_STEEP = 0.8;

/** running min (or max) over a square window of radius r cells: the separable erosion (dilation) */
function morph(a: Float32Array, n: number, r: number, max: boolean) {
  const tmp = new Float32Array(a.length), out = new Float32Array(a.length), w = max ? -1 : 1;
  // a queue of the places that could still be the smallest, smallest first: each goes in and out once
  const at = new Int32Array(n), val = new Float32Array(n);
  for (const dir of [0, 1]) {
    const src = dir ? tmp : a, dst = dir ? out : tmp, step = dir ? n : 1;
    for (let l = 0; l < n; l++) {
      const o = dir ? l : l * n;
      let head = 0, tail = 0;
      for (let k = 0, d = 0; k < n; k++) {
        for (const e = Math.min(n - 1, k + r); d <= e; d++) {
          const v = src[o + d * step] * w;
          while (tail > head && val[tail - 1] >= v) tail--;
          val[tail] = v; at[tail++] = d;
        }
        if (at[head] < k - r) head++;
        dst[o + k * step] = val[head] * w;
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

/**
 * Land below sea level (Death Valley, the Dead Sea, Baku, a polder): heights under zero are the sea
 * bed anywhere else, and came out flooded. It's land if a good part of what's mapped on the ground
 * stands down there; how far to lift it all, so that only what's lower still counts as sea.
 */
function sunken(t: Terrain, md: MapData): number {
  const { raw } = t, at: number[] = [];
  for (const r of md.roads) if (!r.bridge && r.layer === 0) for (let k = 0; k < r.pts.length; k += 2) at.push(raw.at(r.pts[k], r.pts[k + 1]));
  for (const b of md.buildings) if (!b.traced) at.push(raw.at(b.outer[0], b.outer[1]));
  if (at.length < 20 || at.filter((h) => h < -2).length < at.length * 0.3) return 0;
  // (with no coast in the square there's no sea in it: what water there is, is mapped)
  let low = Infinity;
  if (md.coast?.length) low = at.sort((a, b) => a - b)[Math.floor(at.length * 0.01)];
  else for (const h of raw.data) low = Math.min(low, h);
  return Math.max(0, 3 - low);
}

/** the terrain with what isn't land taken out of it, and land that's under sea level told from the sea bed */
export function* bareEarth(t: Terrain, md: MapData): Generator<void, Terrain> {
  const lift = t.ok ? sunken(t, md) : 0;
  if (!lift) return yield* settle(t, md);
  const raw = new Heightfield(t.raw.n, t.raw.x0, t.raw.z0, t.raw.step, t.raw.data.map((h) => h + lift)), g = groundFrom(raw, raw.data);
  yield;
  const r = yield* settle({ ...t, raw, hf: g.hf, base: g.base }, md);
  return { ...r, base: r.base - lift };
}

function* settle(t: Terrain, md: MapData): Generator<void, Terrain> {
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
  let raw0 = new Float32Array(N);
  for (let k = 0; k < N; k++) raw0[k] = Math.max(0, raw.data[k]);
  // only where there are blocks of buildings to carry: mountain roads (Mount Rushmore, the Alps)
  // climb steeply over ground that really is that steep, and a lone farmhouse is no tower
  let tall = 0, cover = 0;
  for (const b of md.buildings) { if (b.height >= 30) tall++; cover += b.area; }
  if (tall < 20 && cover / ((md.half * 2) ** 2) < 0.2) return t;
  // Lone spikes, even where the tiles are bare earth: a structure the survey kept (a garage over a
  // tunnel mouth, a tower's podium) stands 25-50 m out of the flat streets of lower Manhattan, a
  // grassy hill a block across with the motorway running over it. Anything narrower than about
  // 120 m that rises more than 8 m above the ground around it goes (fully by 12 m); a real hill is
  // broader than that, or gentler.
  yield;
  const opSp = opening(raw0, n, Math.max(1, Math.round(SPIKE_R / st)));
  // ...and only where it stands up like a building, falling away steeply all round: a hilltop's sides
  // slope (San Francisco's summits are as narrow, but rise gently) and a ledge on a hillside (the
  // quarried face of Telegraph Hill) drops on one side only; a rooftop drops all round in a few metres
  yield;
  const flag = new Uint8Array(N);
  for (let k = 0; k < N; k++) if (raw0[k] - opSp[k] > SPIKE_H) flag[k] = 1;
  // (steep down from the blob's edge to the ground outside it, within two cells)
  const steepAt = (i: number, j: number) => {
    let lo = Infinity;
    for (let b = Math.max(0, j - 2); b <= Math.min(n - 1, j + 2); b++) for (let a = Math.max(0, i - 2); a <= Math.min(n - 1, i + 2); a++) if (!flag[b * n + a]) lo = Math.min(lo, raw0[b * n + a]);
    return lo < Infinity && (raw0[j * n + i] - lo) / (2 * st) > SPIKE_STEEP;
  };
  const seen = new Uint8Array(N), keep = new Uint8Array(N);
  for (let k0 = 0; k0 < N; k0++) {
    if (!flag[k0] || seen[k0]) continue;
    // one blob: its cells, and how much of its edge is steep
    const cells: number[] = [k0];
    seen[k0] = 1;
    let edge = 0, steep = 0;
    for (let q = 0; q < cells.length; q++) {
      const k = cells[q], i = k % n, j = (k / n) | 0;
      let border = false;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= n || b >= n) continue;
        const kk = b * n + a;
        if (!flag[kk]) border = true;
        else if (!seen[kk]) { seen[kk] = 1; cells.push(kk); }
      }
      if (border) { edge++; if (steepAt(i, j)) steep++; }
    }
    // (a ledge on a hillside drops on its downhill side only; a rooftop drops all round)
    if (edge && steep / edge >= 0.7) for (const k of cells) keep[k] = 1;
  }
  let spikes = 0;
  const desp = raw0.slice();
  for (let k = 0; k < N; k++) {
    if (!keep[k]) continue;
    const d = raw0[k] - opSp[k];
    desp[k] = raw0[k] - d * Math.min(1, (d - SPIKE_H) / 4); spikes++;
  }
  // (and a cell's width round each, so no rim is left standing)
  const orig = raw0;
  if (spikes) {
    const lo = morph(desp, n, 1, false);
    // (the rim: cells next to a blob taken out)
    const near = morph(Float32Array.from(keep), n, 1, true);
    for (let k = 0; k < N; k++) if (near[k] > 0 && raw0[k] - opSp[k] > SPIKE_H * 0.6) desp[k] = Math.min(desp[k], Math.max(lo[k], opSp[k]));
    raw0 = desp;
  }
  const despiked = (): Terrain => {
    if (!spikes) return t;
    let most = 0, at = 0;
    for (let k = 0; k < N; k++) if (orig[k] - raw0[k] > most) { most = orig[k] - raw0[k]; at = k; }
    console.info(`elevation: lone spikes taken out (${spikes} of ${N} cells, up to ${most.toFixed(0)} m at ${Math.round(x0 + (at % n) * st)},${Math.round(z0 + Math.floor(at / n) * st)})`);
    // (the tiles' own heights everywhere else, exactly as elevation.ts made them)
    const land = new Float32Array(N);
    for (let k = 0; k < N; k++) land[k] = raw.data[k] - (orig[k] - raw0[k]);
    const { hf, base } = groundFrom(raw, land);
    return { ...t, hf, base };
  };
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
  yield;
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
  if (mix <= 0) return despiked();
  yield;
  const opened = opening(raw0, n, Math.round(OPEN_R / st));
  yield;
  const flat = smooth(opened, n, Math.round(SMOOTH_R / st)), land = new Float32Array(N);
  for (let k = 0; k < N; k++) land[k] = raw0[k] + (flat[k] - raw0[k]) * mix;
  yield;
  const g0 = grade(smooth(land, n, Math.round(12 / st)));
  if (g0.n < 60 || g0.p50 < 0.07) {
    console.info(`elevation: the tiles carry rooftops (streets bend ${bend90.toFixed(2)} m in 10): ${Math.round(mix * 100)}% taken out, main roads climb ${(g0.p50 * 100).toFixed(1)}%`);
    for (let k = 0; k < N; k++) if (raw.data[k] < -2) land[k] = Math.min(land[k], raw.data[k]);
    yield;
    const { hf, base } = groundFrom(raw, land, 3);
    return { ...t, hf, base, dsm: bend90 };
  }
  // smooth it until they'd be roads again (keeping the broad lie of the land: a hillside a few
  // hundred metres across stays a hillside)
  let g = land, r = 0, p = g0.p50;
  for (const R of [90, 150, 220, 320]) {
    yield;
    r = R; g = smooth(land, n, Math.round(R / st));
    if ((p = grade(g).p50) < 0.05) break;
  }
  console.info(`elevation: main roads here would climb ${(g0.p50 * 100).toFixed(0)}% (the tiles carry the towers): smoothed over ${r} m, now ${(p * 100).toFixed(1)}%`);
  for (let k = 0; k < N; k++) if (raw.data[k] < -2) g[k] = Math.min(g[k], raw.data[k]);
  yield;
  const { hf, base } = groundFrom(raw, g, 1);
  return { ...t, hf, base, dsm: g0.p50 };
}
