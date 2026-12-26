// The buildings the map hasn't got. OpenStreetMap is drawn by hand: in plenty of places (small towns,
// the countryside, whole cities in South Asia and Africa) someone has mapped the streets but not the
// buildings along them, and even well-mapped towns miss a few. Overture Maps publishes the buildings
// that software has traced from aerial photos all over the world, with the ones OpenStreetMap already
// has taken out. Every square gets those that are missing: real ones, where they stand. How they're
// fitted in among what's mapped: tidyTraced (mapdata.ts).

import type { OsmData, OsmElement } from './overpass';
import { HALF, MARGIN } from '../config';
import { Proj } from './project';
import { decodeTile } from './vectortiles';
import { dropTiles, overtureTiles } from './overture';
import { favorites, favWhole, readFav, storeFav } from './favorites';

/** the most added to a square (the biggest first; Old Delhi lacks some 10,000), and the smallest worth it (m²) */
const MOST = 12_000, SMALLEST = 22;
/** all of it has this long, and this long once the map itself is in: the square is fine without */
const PATIENCE = 25_000, HOLD_UP = 6000;
/** `filled` on a map says which way of filling it has had: 2, every missing building */
export const FILLED = 2;
const CACHE = 'celplanet-traced-v2', OLD_CACHES = ['celplanet-traced-v1'], KEEP = 24;

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** the traced buildings of a square that OpenStreetMap doesn't have, as map elements */
export async function tracedBuildings(lat: number, lon: number, signal: AbortSignal): Promise<OsmElement[]> {
  // (the same reach as the quick map, so a square loaded from that has these in hand)
  const b = new Proj(lat, lon).bbox(HALF), tiles = await overtureTiles('buildings', lat, lon, HALF + MARGIN, signal);
  // (a house near a tile's edge is in both tiles: the bigger copy is the whole one)
  const best = new Map<string, { area: number; e: OsmElement }>();
  for (const { z, x: tx, y: ty, buf } of tiles) {
    const n = 2 ** z, m = 40075016 * Math.cos((lat * Math.PI) / 180) / n;
    await new Promise((r) => setTimeout(r, 0));
    for (const l of decodeTile(buf, 'building', (t) => !(t.is_underground === true || t.is_underground === 1) && !/openstreetmap/i.test(String(t['@geometry_source'] ?? 'OpenStreetMap')))) {
      for (const f of l.features) {
        const t = f.tags, ring = f.geom[0];
        if (f.type !== 3 || !ring || ring.length < 4) continue;
        let a = 0;
        for (let k = 0; k + 1 < ring.length; k++) a += ring[k][0] * ring[k + 1][1] - ring[k + 1][0] * ring[k][1];
        const area = Math.abs(a / 2) * (m / l.extent) ** 2;
        if (area < SMALLEST) continue;
        const geometry = ring.map(([px, py]) => ({
          lat: r6((Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + py / l.extent)) / n))) * 180) / Math.PI),
          lon: r6(((tx + px / l.extent) / n) * 360 - 180),
        }));
        if (!geometry.some((p) => p.lat > b.s && p.lat < b.n && p.lon > b.w && p.lon < b.e)) continue;
        const id = String(t.id ?? `${geometry[0].lat},${geometry[0].lon}`), had = best.get(id);
        if (had && had.area >= area) continue;
        const tags: Record<string, string> = { building: typeof t.class === 'string' && t.class ? t.class : area < 350 ? 'house' : 'yes', traced: 'yes' };
        if (typeof t.height === 'number' && t.height > 2.5) tags.height = t.height.toFixed(1);
        best.set(id, { area, e: { type: 'way', id: 0, geometry, tags } as OsmElement });
      }
    }
  }
  const all = [...best.entries()].sort((p, q) => q[1].area - p[1].area || (p[0] < q[0] ? -1 : 1)).slice(0, MOST).map((o) => o[1].e);
  // (ids well away from the map's own; the game goes through things in id order)
  all.forEach((e, i) => { e.id = 9e14 + i; });
  return all;
}

const keyOf = (lat: number, lon: number) => `https://cache.celplanet.local/traced/${lat.toFixed(5)},${lon.toFixed(5)}.json`;

async function find(lat: number, lon: number, signal?: AbortSignal): Promise<OsmElement[] | null> {
  let cache: Cache | null = null;
  try {
    cache = 'caches' in window ? await caches.open(CACHE) : null;
    const r = await cache?.match(keyOf(lat, lon));
    if (r) return (await r.json()) as OsmElement[];
  } catch { /* private mode */ }
  if (typeof DecompressionStream === 'undefined' || !navigator.onLine) return null;
  const ctl = new AbortController(), stop = () => ctl.abort(), timer = setTimeout(stop, PATIENCE);
  signal?.addEventListener('abort', stop);
  let add: OsmElement[];
  try { add = await tracedBuildings(lat, lon, ctl.signal); } catch (e) { if (!signal?.aborted) console.warn('no traced buildings:', (e as Error).message); return null; }
  finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
  try {
    for (const c of OLD_CACHES) void caches.delete(c);
    const keys = (await cache?.keys()) ?? [];
    for (const k of keys.slice(0, Math.max(0, keys.length - KEEP + 1))) await cache!.delete(k);
    await cache?.put(keyOf(lat, lon), new Response(JSON.stringify(add), { headers: { 'content-type': 'application/json' } }));
  } catch { /* no room */ }
  return add;
}

let ahead: { key: string; signal?: AbortSignal; found: Promise<OsmElement[] | null> } | null = null;

/** start looking for them while the map itself is on its way */
export function seekHouses(lat: number, lon: number, signal?: AbortSignal) {
  const key = keyOf(lat, lon);
  if (ahead?.key === key && !ahead.signal?.aborted) return ahead.found;
  ahead = { key, signal, found: find(lat, lon, signal) };
  return ahead.found;
}

/** put them on the map. `hold`: how long to wait for them. True when it changed. */
export async function fillHouses(osm: OsmData, lat: number, lon: number, signal?: AbortSignal, hold = HOLD_UP): Promise<boolean> {
  if (osm.filled === FILLED) return false;
  try {
    const add = await Promise.race([seekHouses(lat, lon, signal), new Promise<null>((r) => setTimeout(() => r(null), hold))]);
    if (!add || signal?.aborted) return false;
    // (a saved map filled the old way has some of them already)
    if (osm.filled) osm.elements = osm.elements.filter((e) => e.tags?.traced !== 'yes');
    for (const e of add) osm.elements.push(e);
    osm.filled = FILLED;
    return true;
  } finally { ahead = null; dropTiles(); }
}

/** put them on a map still in the form the server sent it (as text: a few megabytes, not worth reading just for this) */
export async function fillText(text: string, lat: number, lon: number, signal?: AbortSignal): Promise<string> {
  const add = await find(lat, lon, signal), end = text.lastIndexOf(']'), tail = text.slice(end + 1).trim();
  if (!add || end < 0 || tail !== '}' || text.slice(end - 1, end) === '[') return text;
  return `${text.slice(0, end)}${add.map((e) => ',' + JSON.stringify(e)).join('')}],"filled":${FILLED}}`;
}

/** favourites saved without them (before there were any, or while they weren't to be had) get them now. How many did */
export async function topUpFavorites(go: () => boolean): Promise<number> {
  let n = 0;
  for (const f of favorites.list()) {
    if (!go() || !navigator.onLine) break;
    if (await favWhole(f.lat, f.lon, FILLED) !== false) continue;
    try {
      const osm = (await (await readFav('osm', f.lat, f.lon))!.json()) as OsmData, add = await find(f.lat, f.lon);
      if (!add || !go() || !Array.isArray(osm.elements)) continue;
      if (osm.filled) osm.elements = osm.elements.filter((e) => e.tags?.traced !== 'yes');
      for (const e of add) osm.elements.push(e);
      delete osm.filled; osm.filled = FILLED;
      if (await storeFav('osm', f.lat, f.lon, JSON.stringify(osm))) n++;
    } catch { /* damaged: fetched afresh when it's played */ }
  }
  return n;
}
