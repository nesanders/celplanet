// Real topography from the open Terrarium elevation tiles (Mapzen / AWS Open Data: SRTM, NED,
// GMTED and others). Tiles are decoded through a canvas and resampled onto a regular grid in local
// metres. Ocean bathymetry comes through as negative heights, which the map uses to find the sea.

import { Proj } from './project';
import { readFav, storeFav, favorites } from './favorites';

const TILE_URL = (z: number, x: number, y: number) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;

/** A regular height grid over [x0, x0 + (n-1)*step] x [z0, ...] in local metres. */
export class Heightfield {
  readonly data: Float32Array;
  constructor(public n: number, public x0: number, public z0: number, public step: number, data?: Float32Array) {
    this.data = data ?? new Float32Array(n * n);
  }
  get(i: number, j: number) {
    i = i < 0 ? 0 : i >= this.n ? this.n - 1 : i;
    j = j < 0 ? 0 : j >= this.n ? this.n - 1 : j;
    return this.data[j * this.n + i];
  }
  /** bilinear sample */
  at(x: number, z: number) {
    const fx = (x - this.x0) / this.step, fz = (z - this.z0) / this.step;
    const i = Math.floor(fx), j = Math.floor(fz);
    const tx = fx - i, tz = fz - j;
    const a = this.get(i, j), b = this.get(i + 1, j), c = this.get(i, j + 1), d = this.get(i + 1, j + 1);
    return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
  }
  blur(passes = 1) {
    const n = this.n, src = this.data, tmp = new Float32Array(src.length);
    for (let p = 0; p < passes; p++) {
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        let s = 0, w = 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const ii = i + di, jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
          const k = di === 0 && dj === 0 ? 4 : di === 0 || dj === 0 ? 2 : 1;
          s += src[jj * n + ii] * k; w += k;
        }
        tmp[j * n + i] = s / w;
      }
      src.set(tmp);
    }
  }
}

function lon2tile(lon: number, z: number) { return ((lon + 180) / 360) * 2 ** z; }
function lat2tile(lat: number, z: number) {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
}

/** an RGBA tile as decoded: a canvas's ImageData in the browser, a PNG decoder's output in the tools */
export interface TileImage { width: number; data: Uint8ClampedArray | Uint8Array }
export type TileLoader = (z: number, x: number, y: number) => Promise<TileImage>;
export const tileUrl = TILE_URL;

async function loadTile(z: number, x: number, y: number, signal?: AbortSignal): Promise<ImageData> {
  // (over the date line the tiles start again from the other side)
  const N = 2 ** z, res = await fetch(TILE_URL(z, ((x % N) + N) % N, y), { signal, mode: 'cors' });
  if (!res.ok) throw new Error(`elevation tile HTTP ${res.status}`);
  const bmp = await createImageBitmap(await res.blob());
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  return ctx.getImageData(0, 0, c.width, c.height);
}

export interface Terrain {
  /** heights relative to `base` (the lowest land in the square sits near 0) */
  hf: Heightfield;
  /** absolute height above sea level of y = 0 */
  base: number;
  /** raw DEM heights above sea level, same grid (negative = sea) */
  raw: Heightfield;
  ok: boolean;
  /** set when the tiles turned out to carry rooftops: how far the footprints stood over the streets */
  dsm?: number;
}

/**
 * Heights above sea level over a square of side 2*half around the projection centre, on a grid of
 * n x n points `step` apart, read from the Terrarium tiles that `load` decodes. Throws if a tile
 * can't be had. The game and tools/bake_elevation.ts both sample through here, so a preset's
 * bundled grid is exactly what the game would have read from the tiles.
 */
export async function sampleTerrain(proj: Proj, half: number, step: number, load: TileLoader): Promise<Float32Array> {
  const n = Math.ceil((half * 2) / step) + 1;
  const out = new Float32Array(n * n);
  const bb = proj.bbox(half);
  let z = 15;
  // keep to a handful of tiles even near the poles
  while (z > 10 && (Math.floor(lon2tile(bb.e, z)) - Math.floor(lon2tile(bb.w, z)) + 1) * (Math.floor(lat2tile(bb.s, z)) - Math.floor(lat2tile(bb.n, z)) + 1) > 12) z--;
  const tx0 = Math.floor(lon2tile(bb.w, z)), tx1 = Math.floor(lon2tile(bb.e, z));
  const ty0 = Math.floor(lat2tile(bb.n, z)), ty1 = Math.floor(lat2tile(bb.s, z));
  const tiles = new Map<string, TileImage>();
  const jobs: Promise<void>[] = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    jobs.push(load(z, tx, ty).then((img) => { tiles.set(`${tx},${ty}`, img); }));
  }
  await Promise.all(jobs);
  const px = (tx: number, ty: number, ix: number, iy: number) => {
    // pixel (ix, iy) of the global pixel grid at zoom z, clamped into the loaded tiles
    const img = tiles.get(`${tx},${ty}`);
    if (!img) return 0;
    const w = img.width;
    ix = Math.max(0, Math.min(w - 1, ix)); iy = Math.max(0, Math.min(w - 1, iy));
    const o = (iy * w + ix) * 4, d = img.data;
    return d[o] * 256 + d[o + 1] + d[o + 2] / 256 - 32768;
  };
  const sample = (lat: number, lon: number) => {
    const size = 256;
    const gx = lon2tile(lon, z) * size - 0.5, gy = lat2tile(lat, z) * size - 0.5;
    const ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy;
    const v = (x: number, y: number) => {
      const tx = Math.max(tx0, Math.min(tx1, Math.floor(x / size))), ty = Math.max(ty0, Math.min(ty1, Math.floor(y / size)));
      return px(tx, ty, x - tx * size, y - ty * size);
    };
    const a = v(ix, iy), b = v(ix + 1, iy), c = v(ix, iy + 1), d = v(ix + 1, iy + 1);
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = -half + i * step, zz = -half + j * step;
    out[j * n + i] = sample(proj.lat(zz), proj.lon(x));
  }
  return out;
}

// A preset's bundled grid (public/presets/<slug>.elev.gz, made by tools/bake_elevation.ts):
// header [magic, n, half cm, step cm, first height dm] as int32, then int16 steps in decimetres,
// each from the point above (the first row: from the point to the left), gzipped.
const MAGIC = 0x454c4543; // 'CELE'
const DM = 10;

export function encodeGrid(h: Float32Array, n: number, half: number, step: number): Uint8Array {
  const head = new Int32Array([MAGIC, n, Math.round(half * 100), Math.round(step * 100), Math.round(h[0] * DM)]);
  const d = new Int16Array(n * n), q = new Int32Array(n * n);
  q[0] = head[4];
  for (let k = 1; k < n * n; k++) {
    // against the decoded neighbour, so a clamped step doesn't carry its error along
    const prev = k < n ? q[k - 1] : q[k - n];
    const v = Math.max(-32768, Math.min(32767, Math.round(h[k] * DM) - prev));
    d[k] = v; q[k] = prev + v;
  }
  const out = new Uint8Array(head.byteLength + d.byteLength);
  out.set(new Uint8Array(head.buffer), 0); out.set(new Uint8Array(d.buffer), head.byteLength);
  return out;
}

export function decodeGrid(buf: ArrayBuffer, n: number, half: number, step: number): Float32Array | null {
  if (buf.byteLength !== 20 + n * n * 2) return null;
  const head = new Int32Array(buf, 0, 5);
  if (head[0] !== MAGIC || head[1] !== n || head[2] !== Math.round(half * 100) || head[3] !== Math.round(step * 100)) return null;
  const d = new Int16Array(buf, 20, n * n), q = new Int32Array(n * n), out = new Float32Array(n * n);
  q[0] = head[4];
  for (let k = 1; k < n * n; k++) q[k] = (k < n ? q[k - 1] : q[k - n]) + d[k];
  for (let k = 0; k < n * n; k++) out[k] = q[k] / DM;
  return out;
}

async function bundledGrid(url: string, n: number, half: number, step: number, signal?: AbortSignal): Promise<Float32Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const r = await fetch(url, { signal });
    if (!r.ok) return null;
    const buf = new Uint8Array(await r.arrayBuffer());
    // some servers send .gz with Content-Encoding: gzip, so the browser has already unpacked it
    const raw = buf[0] === 0x1f && buf[1] === 0x8b ? await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : buf.buffer;
    return decodeGrid(raw, n, half, step);
  } catch (e) {
    if (signal?.aborted) throw e;
    return null;
  }
}

/**
 * Elevation over a square of side 2*half around the projection centre, on a grid with the given
 * spacing. A preset passes its bundled grid's URL, which is read instead of the tiles when it
 * matches this grid. Falls back to flat ground if the tiles can't be fetched.
 */
export async function fetchTerrain(proj: Proj, half: number, step: number, status: (m: string) => void, signal?: AbortSignal, bundled?: string): Promise<Terrain> {
  const n = Math.ceil((half * 2) / step) + 1;
  const raw = new Heightfield(n, -half, -half, step);
  status('reading the topography…');
  let baked = bundled ? await bundledGrid(bundled, n, half, step, signal) : null;
  // a favourite square's own copy
  if (!baked) {
    const r = await readFav('elev', proj.lat0, proj.lon0);
    if (r) baked = decodeGrid(await r.arrayBuffer(), n, half, step);
  }
  if (baked) raw.data.set(baked);
  else {
    try {
      raw.data.set(await sampleTerrain(proj, half, step, (z, x, y) => loadTile(z, x, y, signal)));
    } catch (e) {
      if (signal?.aborted) throw e;
      console.warn('terrain unavailable, using flat ground', e);
      return { hf: new Heightfield(n, -half, -half, step), raw, base: 0, ok: false };
    }
  }
  if (!baked) {
    // (kept to the decimetre, and played that way from the first: a saved square comes back the same to the last rail)
    const e = encodeGrid(raw.data, n, half, step), buf = e.buffer.slice(e.byteOffset, e.byteOffset + e.byteLength) as ArrayBuffer, same = decodeGrid(buf, n, half, step);
    if (same) raw.data.set(same);
    if (favorites.has(proj.lat0, proj.lon0)) void storeFav('elev', proj.lat0, proj.lon0, buf);
  }
  const { hf, base } = groundFrom(raw, raw.data);
  return { hf, raw, base, ok: true };
}

/**
 * The ground the game uses from a grid of heights above sea level: smoothed (DEM noise, trees and
 * buildings baked into some sources make streets bumpy) and moved so the lowest land is y = 0 (the
 * sea floor is clamped to it).
 */
export function groundFrom(raw: Heightfield, heights: Float32Array, passes = 3): { hf: Heightfield; base: number } {
  const hf = new Heightfield(raw.n, raw.x0, raw.z0, raw.step, heights.slice());
  hf.blur(passes);
  const land: number[] = [];
  for (const v of hf.data) if (v > 0.5) land.push(v);
  land.sort((a, b) => a - b);
  const base = land.length ? land[Math.floor(land.length * 0.01)] : 0;
  for (let k = 0; k < hf.data.length; k++) hf.data[k] = Math.max(0, hf.data[k] - base);
  return { hf, base };
}
