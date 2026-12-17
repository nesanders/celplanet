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
  const land = new Float32Array(N);
  for (let k = 0; k < N; k++) land[k] = Math.max(0, raw.data[k]);
  const g0 = grade(smooth(land, n, Math.round(12 / st)));
  if (g0.n < 60 || g0.p50 < 0.07) return t;
  // ...and only where there are towers to carry: mountain roads (Mount Rushmore, the Alps) climb
  // steeply over ground that really is that steep
  let tall = 0, cover = 0;
  for (const b of md.buildings) { if (b.height >= 30) tall++; cover += b.area; }
  if (tall < 20 && cover / ((md.half * 2) ** 2) < 0.2) return t;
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
