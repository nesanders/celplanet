// Houses the map hasn't got. OpenStreetMap is drawn by hand, and in plenty of places (small towns,
// lake colonies, most of the countryside) someone has traced the streets but not the houses along
// them. Overture Maps publishes the buildings that software has traced from aerial photos all over
// the world, as one big tile file any page can read pieces of. Where a square has streets with
// nothing standing along them, the missing buildings come from there: real ones, where they stand.

import type { OsmData, OsmElement } from './overpass';
import { HALF } from '../config';
import { Proj } from './project';
import { decodeTile, tileOf } from './vectortiles';

const BUCKET = 'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com';
const Z = 14;
/** streets people live on: with no building within REACH of them for this long in all, houses are missing */
const HOMES = /^(residential|living_street|unclassified|tertiary)$/, REACH = 45, BARE = 350;
/** the most added to a square, and the smallest worth it (m²) */
const MOST = 2500, SMALLEST = 22;
/** all of it has this long: the square is fine without */
const PATIENCE = 9000;
const CACHE = 'celplanet-traced-v1', KEEP = 24;

/** metres of street where people should live with no building near, inside the square */
export function bareStreets(osm: OsmData, proj: Proj): number {
  const G = REACH, near = new Set<number>(), key = (i: number, j: number) => i * 4001 + j;
  const cell = (v: number) => Math.floor((v + HALF) / G) + 5;
  const streets: [number, number][][] = [];
  const mark = (g: ({ lat: number; lon: number } | null)[] | undefined) => {
    for (const p of g ?? []) if (p) near.add(key(cell(proj.x(p.lon)), cell(proj.z(p.lat))));
  };
  for (const e of osm.elements) {
    const t = e.tags;
    if (!t) continue;
    if (e.type === 'relation') { if (t.building && t.building !== 'no') for (const m of e.members ?? []) mark(m.geometry); continue; }
    if (e.type !== 'way' || !e.geometry) continue;
    if (t.building && t.building !== 'no' || t['building:part']) mark(e.geometry);
    else if (HOMES.test(t.highway ?? '') && !t.bridge && !t.tunnel) streets.push(e.geometry.flatMap((p) => (p ? [[proj.x(p.lon), proj.z(p.lat)] as [number, number]] : [])));
  }
  let bare = 0;
  for (const s of streets) for (let k = 0; k + 1 < s.length; k++) {
    const [ax, az] = s[k], [bx, bz] = s[k + 1], l = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(l / 20));
    for (let q = 0; q < n; q++) {
      const x = ax + (bx - ax) * (q + 0.5) / n, z = az + (bz - az) * (q + 0.5) / n;
      if (Math.abs(x) > HALF || Math.abs(z) > HALF) continue;
      const i = cell(x), j = cell(z);
      let any = false;
      for (let di = -1; di <= 1 && !any; di++) for (let dj = -1; dj <= 1; dj++) if (near.has(key(i + di, j + dj))) { any = true; break; }
      if (!any) bare += l / n;
    }
  }
  return bare;
}

// ---- the tile file (PMTiles v3: a header, a directory of directories, then the tiles) -----------

interface Entry { id: number; run: number; len: number; off: number }

async function unpack(b: Uint8Array): Promise<Uint8Array> {
  if (b[0] !== 0x1f || b[1] !== 0x8b) return b;
  return new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

function directory(b: Uint8Array): Entry[] {
  let p = 0;
  const v = () => { let r = 0, s = 1, c: number; do { c = b[p++]; r += (c & 127) * s; s *= 128; } while (c & 128); return r; };
  const n = v(), e: Entry[] = [];
  let id = 0;
  for (let i = 0; i < n; i++) e.push({ id: (id += v()), run: 0, len: 0, off: 0 });
  for (const x of e) x.run = v();
  for (const x of e) x.len = v();
  // (an offset of 0: right after the one before)
  e.forEach((x, i) => { const o = v(); x.off = o === 0 && i ? e[i - 1].off + e[i - 1].len : o - 1; });
  return e;
}

/** a tile's place along the Hilbert curve the file is laid out by, after all the coarser levels */
function tileId(z: number, x: number, y: number) {
  let id = 0;
  for (let i = 0; i < z; i++) id += 4 ** i;
  for (let s = 2 ** (z - 1); s >= 1; s /= 2) {
    const rx = Math.floor(x / s) % 2, ry = Math.floor(y / s) % 2;
    id += s * s * ((3 * rx) ^ ry);
    if (!ry) { if (rx) { x = s - 1 - (x % s); y = s - 1 - (y % s); } [x, y] = [y % s, x % s]; }
  }
  return id;
}

async function tilesAt(want: [number, number][], signal: AbortSignal): Promise<(Uint8Array | null)[]> {
  // the newest release (they come out monthly, and only the last couple are kept)
  const list = await (await fetch(`${BUCKET}/?list-type=2&prefix=tiles/&delimiter=/`, { signal })).text();
  const release = [...list.matchAll(/<Prefix>tiles\/([\d.-]+)\/<\/Prefix>/g)].map((m) => m[1]).sort().pop();
  if (!release) throw new Error('no release');
  const url = `${BUCKET}/tiles/${release}/buildings.pmtiles`;
  const read = async (at: number, len: number) => {
    const r = await fetch(url, { headers: { range: `bytes=${at}-${at + len - 1}` }, signal });
    // (a whole 180 GB file is not what we asked for)
    if (r.status !== 206) { void r.body?.cancel(); throw new Error(`HTTP ${r.status}`); }
    return new Uint8Array(await r.arrayBuffer());
  };
  const head = await read(0, 16384), dv = new DataView(head.buffer), at = (o: number) => Number(dv.getBigUint64(o, true));
  if (new TextDecoder().decode(head.subarray(0, 7)) !== 'PMTiles' || head[7] !== 3) throw new Error('not a tile file');
  const root = directory(await unpack(head.subarray(at(8), at(8) + at(16)))), leaves = at(40), data = at(56);
  const opened = new Map<number, Promise<Entry[]>>();
  return Promise.all(want.map(async ([x, y]) => {
    const id = tileId(Z, x, y);
    let dir = root;
    for (let depth = 0; depth < 4; depth++) {
      let e: Entry | undefined;
      for (const q of dir) { if (q.id > id) break; e = q; }
      if (!e) return null;
      if (e.run) return id < e.id + e.run ? unpack(await read(data + e.off, e.len)) : null;
      const { off, len } = e;
      let l = opened.get(off);
      if (!l) opened.set(off, (l = read(leaves + off, len).then(unpack).then(directory)));
      dir = await l;
    }
    return null;
  }));
}

/** the traced buildings of a square that OpenStreetMap doesn't have, as map elements */
async function traced(lat: number, lon: number, signal: AbortSignal): Promise<OsmElement[]> {
  const b = new Proj(lat, lon).bbox(HALF), t0 = tileOf(b.n, b.w), t1 = tileOf(b.s, b.e), want: [number, number][] = [];
  for (let y = Math.floor(t0.y); y <= Math.floor(t1.y); y++) for (let x = Math.floor(t0.x); x <= Math.floor(t1.x); x++) want.push([x, y]);
  const bufs = await tilesAt(want, signal), n = 2 ** Z, m = 40075016 * Math.cos((lat * Math.PI) / 180) / n;
  // (a house near a tile's edge is in both tiles: the bigger copy is the whole one)
  const best = new Map<string, { area: number; e: OsmElement }>();
  bufs.forEach((buf, i) => {
    if (!buf) return;
    for (const l of decodeTile(buf)) {
      if (l.name !== 'building') continue;
      for (const f of l.features) {
        const t = f.tags;
        if (f.type !== 3 || t.is_underground === true || /openstreetmap/i.test(String(t['@geometry_source'] ?? 'OpenStreetMap'))) continue;
        const ring = f.geom[0];
        if (!ring || ring.length < 4) continue;
        let a = 0;
        for (let k = 0; k + 1 < ring.length; k++) a += ring[k][0] * ring[k + 1][1] - ring[k + 1][0] * ring[k][1];
        const area = Math.abs(a / 2) * (m / l.extent) ** 2;
        if (area < SMALLEST) continue;
        const [tx, ty] = want[i];
        const geometry = ring.map(([px, py]) => ({
          lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + py / l.extent)) / n))) * 180) / Math.PI,
          lon: ((tx + px / l.extent) / n) * 360 - 180,
        }));
        if (!geometry.some((p) => p.lat > b.s && p.lat < b.n && p.lon > b.w && p.lon < b.e)) continue;
        const id = String(t.id ?? `${geometry[0].lat},${geometry[0].lon}`), had = best.get(id);
        if (had && had.area >= area) continue;
        const tags: Record<string, string> = { building: typeof t.class === 'string' && t.class ? t.class : area < 350 ? 'house' : 'yes', traced: 'yes' };
        if (typeof t.height === 'number' && t.height > 2.5) tags.height = t.height.toFixed(1);
        best.set(id, { area, e: { type: 'way', id: 0, geometry, tags } as OsmElement });
      }
    }
  });
  const all = [...best.values()].sort((p, q) => q.area - p.area).slice(0, MOST).map((o) => o.e);
  // (ids well away from the map's own; the game goes through things in id order)
  all.forEach((e, i) => { e.id = 9e14 + i; });
  return all;
}

/** put them where a map with bare streets lacks them. True when the map changed. */
export async function fillHouses(osm: OsmData, lat: number, lon: number, signal?: AbortSignal): Promise<boolean> {
  if (osm.filled || typeof DecompressionStream === 'undefined' || bareStreets(osm, new Proj(lat, lon)) < BARE) return false;
  const key = `https://cache.celplanet.local/traced/${lat.toFixed(5)},${lon.toFixed(5)}.json`;
  let add: OsmElement[] | null = null, cache: Cache | null = null;
  try { cache = 'caches' in window ? await caches.open(CACHE) : null; const r = await cache?.match(key); if (r) add = (await r.json()) as OsmElement[]; } catch { /* private mode */ }
  if (!add) {
    const ctl = new AbortController(), stop = () => ctl.abort(), timer = setTimeout(stop, PATIENCE);
    signal?.addEventListener('abort', stop);
    try { add = await traced(lat, lon, ctl.signal); } catch (e) { if (!signal?.aborted) console.warn('no traced buildings:', (e as Error).message); return false; }
    finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
    try {
      const keys = (await cache?.keys()) ?? [];
      for (const k of keys.slice(0, Math.max(0, keys.length - KEEP + 1))) await cache!.delete(k);
      await cache?.put(key, new Response(JSON.stringify(add), { headers: { 'content-type': 'application/json' } }));
    } catch { /* no room */ }
  }
  osm.elements.push(...add);
  osm.filled = true;
  return true;
}
