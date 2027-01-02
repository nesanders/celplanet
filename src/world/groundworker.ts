import { GroundInk, GroundPainter, sheet, type GroundMap } from './groundart';
import type { Road } from '../geo/mapdata';

// Paints the sharp ground round the skater, off the thread the game runs on. It's told the map once, and
// then a tile at a time: what comes back is its pixels, and those of every smaller copy of it, in a row,
// ready for the GPU as they are.

export type ToInk =
  | { k: 'map'; map: GroundMap; roads: Road[]; urban: Float32Array; arid: number; cover: ImageData | null; words: { i: number; w: number; h: number; px: ImageData }[]; cast: boolean; sun: { x: number; y: number; z: number }; roofs: number[] | null;
    /** dots across a tile, metres across, how many times it halves evenly, and how many more the nine together do */ S: number; T: number; even: number; tail: number }
  | { k: 'tile'; ti: number; tj: number; si: number; sj: number };
export interface FromInk { ti: number; tj: number; px: Uint8Array }

let ink: GroundInk | null = null, S = 0, T = 0, even = 0, tail = 0;
/** (their pixels are all read back: no use having them on the GPU) */
const plain = (n: number) => { const c = sheet(n, n); c.getContext('2d', { willReadFrequently: true }); return c; };
let tile: HTMLCanvasElement, halves: HTMLCanvasElement[] = [], small: HTMLCanvasElement, ends: HTMLCanvasElement[] = [];

self.onmessage = (e: MessageEvent<ToInk>) => {
  const m = e.data;
  if (m.k === 'map') {
    ({ S, T, even, tail } = m);
    ink = new GroundInk(m.map, m.roads, { cast: m.cast, sunDir: m.sun, roofOf: (i) => m.roofs![i] });
    ink.urbanC = m.urban; ink.arid = m.arid;
    if (m.cover) { const c = sheet(m.cover.width, m.cover.height); c.getContext('2d')!.putImageData(m.cover, 0, 0); ink.coverC = c; }
    ink.words = new Map(m.words.map(({ i, w, h, px }) => { const c = sheet(w, h); c.getContext('2d')!.putImageData(px, 0, 0); return [m.map.venueInk![i] as object, { pic: c, w, h, x: -w / 2, y: 36 - 82 }]; }));
    tile = plain(S); halves = Array.from({ length: even }, (_, l) => plain(S >> (l + 1))); small = plain((S >> even) * 3); ends = Array.from({ length: tail }, (_, l) => plain(small.width >> (l + 1)));
    return;
  }
  if (!ink) return;
  const P = new GroundPainter(m.ti * T, m.tj * T, T, S, tile); for (const _ of ink.paint(P)) { /* all in one go */ }
  let size = 0; for (let l = 0; l <= even; l++) size += (S >> l) ** 2; for (const c of ends) size += c.width ** 2;
  const px = new Uint8Array(size * 4); let at = 0;
  const put = (c: HTMLCanvasElement) => { const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; px.set(d, at); at += d.length; };
  let from = tile; put(tile);
  for (const c of halves) { c.getContext('2d')!.drawImage(from, 0, 0, c.width, c.height); put(c); from = c; }
  const s = S >> even; small.getContext('2d')!.drawImage(from, m.si * s, m.sj * s);
  for (const c of ends) { const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(small, 0, 0, c.width, c.height); put(c); }
  (self as unknown as { postMessage(v: FromInk, t: Transferable[]): void }).postMessage({ ti: m.ti, tj: m.tj, px }, [px.buffer]);
};
