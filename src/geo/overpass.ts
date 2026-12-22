// Fetches the raw OpenStreetMap data for one square mile from an Overpass API server, trying
// several public servers in turn, and keeps a copy in the browser cache so a revisit is instant.

import { Proj } from './project';
import { HALF } from '../config';
import { fetchVectorOsm } from './vectortiles';
import { readFav } from './favorites';
import { presetAt } from '../ui/places';
import { ATTRACTIONS } from './parks';

export interface OsmNode { type: 'node'; id: number; lat: number; lon: number; tags?: Record<string, string> }
export interface OsmWay { type: 'way'; id: number; nodes?: number[]; geometry?: ({ lat: number; lon: number } | null)[]; tags?: Record<string, string> }
export interface OsmRel {
  type: 'relation'; id: number; tags?: Record<string, string>;
  members: { type: string; ref: number; role: string; geometry?: ({ lat: number; lon: number } | null)[] }[];
}
export type OsmElement = OsmNode | OsmWay | OsmRel;
/** fromTiles: built from the simpler vector-tile fallback rather than a live Overpass answer */
export interface OsmData { elements: OsmElement[]; fromTiles?: boolean }

/** where each map that fetchOsm returned came from (a favourite's own copy needs no saving again) */
export const osmSource = new WeakMap<OsmData, 'fav' | 'cache' | 'preset' | 'live' | 'tiles'>();
const from = (d: OsmData, s: 'fav' | 'cache' | 'preset' | 'live' | 'tiles') => (osmSource.set(d, s), d);

export const OVERPASS_SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  // often blocked by ad blockers, so it goes last
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

/** the map margin around the square, in metres (roads leaving the square still connect) */
const MARGIN = 40;

export function overpassQuery(lat: number, lon: number) {
  const b = new Proj(lat, lon).bbox(HALF + MARGIN);
  const bb = `${b.s.toFixed(6)},${b.w.toFixed(6)},${b.n.toFixed(6)},${b.e.toFixed(6)}`;
  // district names are points, often outside the square they cover: look further for those
  const w = new Proj(lat, lon).bbox(HALF + 2500);
  const wide = `${w.s.toFixed(6)},${w.w.toFixed(6)},${w.n.toFixed(6)},${w.e.toFixed(6)}`;
  return `[out:json][timeout:90][maxsize:268435456];
(
  way["building"](${bb});
  way["highway"](${bb});
  way["railway"~"^(rail|light_rail|subway|tram|narrow_gauge|monorail|platform)$"](${bb});
  way["public_transport"="platform"](${bb});
  way["natural"~"^(water|wood|scrub|grassland|beach|sand|heath|wetland|bare_rock|coastline)$"](${bb});
  way["waterway"](${bb});
  way["landuse"](${bb});
  way["leisure"](${bb});
  way["amenity"~"^(parking|school|kindergarten|university|college|hospital|fountain|fuel|fire_station|place_of_worship)$"](${bb});
  way["place"="square"](${bb});
  way["man_made"~"^(bridge|pier)$"](${bb});
  way["barrier"~"^(wall|retaining_wall|fence|hedge)$"](${bb});
  relation["type"="multipolygon"]["natural"~"^(water|wood|beach|sand)$"](${bb});
  relation["type"="multipolygon"]["water"](${bb});
  relation["type"="multipolygon"]["building"](${bb});
  way["building:part"](${bb});
  relation["type"="multipolygon"]["building:part"](${bb});
  relation["type"="multipolygon"]["landuse"](${bb});
  relation["type"="multipolygon"]["leisure"](${bb});
  relation["type"="multipolygon"]["place"="square"](${bb});
  relation["type"="multipolygon"]["highway"="pedestrian"](${bb});
  node["natural"="tree"](${bb});
  node["amenity"](${bb});
  node["shop"](${bb});
  node["tourism"](${bb});
  node["office"](${bb});
  node["highway"~"^(traffic_signals|crossing|street_lamp|bus_stop)$"](${bb});
  node["emergency"="fire_hydrant"](${bb});
  node["barrier"="bollard"](${bb});
  node["railway"~"^(station|subway_entrance|halt|tram_stop)$"](${bb});
  node["public_transport"="station"](${bb});
  node["man_made"~"^(crane|water_tower|chimney|lighthouse|tower|mast|windmill)$"](${bb});
  way["man_made"~"^(crane|water_tower|chimney|lighthouse|tower|windmill)$"](${bb});
  way["tourism"="artwork"](${bb});
  nwr["man_made"="obelisk"](${bb});
  way["roller_coaster"](${bb});
  relation["type"="multipolygon"]["roller_coaster"](${bb});
  nwr["attraction"~"${ATTRACTIONS}"](${bb});
  way["tourism"="theme_park"](${bb});
  relation["type"="multipolygon"]["tourism"="theme_park"](${bb});
  node["historic"="monument"](${bb});
  node["historic"="memorial"]["memorial"~"^(obelisk|war_memorial|stele|monument|column|statue|cross)$"](${bb});
);
out geom(${bb}) qt;
relation["type"="route"]["route"~"^(bus|trolleybus|tram|share_taxi|minibus)$"](${bb});
out tags qt;
node["place"~"^(neighbourhood|suburb|quarter|borough|village|hamlet)$"]["name"](${wide});
out qt;`;
}

// v3: 3D building parts, obelisks and monuments joined the query; v4: amusement parks and their rides
const CACHE = 'celplanet-osm-v4';
const cacheKey = (lat: number, lon: number) => `https://cache.celplanet.local/osm/${lat.toFixed(5)},${lon.toFixed(5)}.json`;

async function fromCache(lat: number, lon: number): Promise<OsmData | null> {
  try {
    if (!('caches' in window)) return null;
    const c = await caches.open(CACHE);
    const r = await c.match(cacheKey(lat, lon));
    return r ? ((await r.json()) as OsmData) : null;
  } catch { return null; }
}

async function toCache(lat: number, lon: number, text: string) {
  try {
    if (!('caches' in window)) return;
    const c = await caches.open(CACHE);
    // keep the cache from growing forever: drop the oldest squares past a dozen
    const keys = await c.keys();
    for (const k of keys.slice(0, Math.max(0, keys.length - 11))) await c.delete(k);
    await c.put(cacheKey(lat, lon), new Response(text, { headers: { 'content-type': 'application/json' } }));
  } catch { /* storage full or private mode */ }
}

/** The menu's presets ship with their maps (public/presets, made by tools/fetch_presets.ts). */
async function fromPreset(lat: number, lon: number, signal?: AbortSignal): Promise<OsmData | null> {
  const p = presetAt(lat, lon);
  if (!p || typeof DecompressionStream === 'undefined') return null;
  try {
    const r = await fetch(`presets/${p.slug}.json.gz`, { signal });
    if (!r.ok || !r.body) return null;
    // some servers send .gz with Content-Encoding: gzip, so the browser has already unpacked it
    const buf = new Uint8Array(await r.arrayBuffer());
    const gz = buf[0] === 0x1f && buf[1] === 0x8b;
    const text = gz ? await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text() : new TextDecoder().decode(buf);
    const d = JSON.parse(text) as OsmData;
    return Array.isArray(d.elements) ? d : null;
  } catch (e) {
    if (signal?.aborted) throw e;
    return null; // missing or damaged: fetch it live
  }
}

/** how long to wait for a live Overpass answer before the tile map may take over */
const PATIENCE = 25_000;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function fetchOsm(lat: number, lon: number, status: (msg: string) => void, signal?: AbortSignal, source: 'auto' | 'tiles' = 'auto'): Promise<OsmData> {
  if (source === 'tiles') return from(await fetchVectorOsm(lat, lon, HALF + MARGIN, status, signal), 'tiles');
  // a favourite square keeps its own copy (nothing trims it)
  const fav = await readFav('osm', lat, lon);
  let favData: OsmData | null = null;
  if (fav) { try { const d = (await fav.json()) as OsmData; if (Array.isArray(d.elements)) favData = d; } catch { /* damaged: fetch it again */ } }
  if (favData && !favData.fromTiles) { status('map data saved on this device'); return from(favData, 'fav'); }
  if (favData && !navigator.onLine) { status('map data saved on this device'); return from(favData, 'fav'); }
  if (favData) {
    // saved from the simpler tile map: give the full map one short chance to replace it
    const ctl = new AbortController(), stop = () => ctl.abort();
    signal?.addEventListener('abort', stop);
    const t = setTimeout(stop, 15_000);
    try {
      const live = await overpassLoop(lat, lon, status, ctl.signal, []);
      if (live) return from(live, 'live');
    } finally { clearTimeout(t); signal?.removeEventListener('abort', stop); }
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    status('map data saved on this device');
    return from(favData, 'fav');
  }
  const cached = await fromCache(lat, lon);
  if (cached) { status('map data from cache'); return from(cached, 'cache'); }
  const bundled = await fromPreset(lat, lon, signal);
  if (bundled) { status('map data bundled with the game'); return from(bundled, 'preset'); }
  const errors: string[] = [];
  // Overpass and the tile map run side by side: the live query (full detail) is preferred, but
  // once it has kept us waiting PATIENCE ms, whichever arrives first wins.
  const live = new AbortController();
  const stop = () => live.abort();
  signal?.addEventListener('abort', stop);
  let tilesP: Promise<OsmData | null> | undefined;
  const tiles = () => (tilesP ??= fetchVectorOsm(lat, lon, HALF + MARGIN, () => {}, live.signal).catch((e) => { errors.push(`tiles: ${(e as Error).message}`); return null; }));
  const early = setTimeout(tiles, 3000); // a head start, so the fallback is ready when it's needed
  const overpassP = overpassLoop(lat, lon, status, live.signal, errors);
  try {
    const first = await Promise.race([overpassP, sleep(PATIENCE).then(() => undefined)]);
    if (first) return from(first, 'live');
    if (first === undefined) status('map servers are slow — using the tile map if it is ready first…');
    else status('map servers are busy — using the simpler tile map…');
    const fb = tiles();
    const win = await Promise.race([fb.then((d) => d ?? overpassP), overpassP.then((d) => d ?? fb)]);
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    if (win) return from(win, win.fromTiles ? 'tiles' : 'live');
  } finally {
    clearTimeout(early);
    signal?.removeEventListener('abort', stop);
    live.abort(); // stop whichever source lost
  }
  console.warn('map sources failed:', errors);
  throw new Error(`The OpenStreetMap servers are busy right now (${errors.length} attempts). Try again in a minute, or pick another spot.`);
}

/** Ask the Overpass servers in turn; the full-detail result, cached for next time, or null. */
async function overpassLoop(lat: number, lon: number, status: (msg: string) => void, signal: AbortSignal, errors: string[]): Promise<OsmData | null> {
  const q = overpassQuery(lat, lon);
  // two passes: busy public servers often free up within a few seconds
  for (let pass = 0; pass < 2; pass++) for (const url of OVERPASS_SERVERS) {
    const host = new URL(url).host;
    if (pass && errors.some((e) => e.startsWith(host) && /CORS|Failed to fetch|NetworkError|service ?worker/i.test(e))) continue;
    if (pass && url === OVERPASS_SERVERS[0]) await sleep(4000);
    if (signal.aborted) return null;
    status(`asking ${host} for the map…`);
    const ctl = new AbortController();
    let timer = setTimeout(() => ctl.abort(), 60_000);
    const abort = () => ctl.abort();
    signal.addEventListener('abort', abort);
    try {
      const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }), signal: ctl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // the server has answered: give the download itself its own allowance
      clearTimeout(timer); timer = setTimeout(() => ctl.abort(), 90_000);
      status(`downloading from ${host}…`);
      const text = await res.text();
      if (!text.trimStart().startsWith('{')) throw new Error('server busy');
      const data = JSON.parse(text) as OsmData & { remark?: string };
      if (!Array.isArray(data.elements)) throw new Error('bad response');
      if (data.remark && /runtime error/i.test(data.remark) && data.elements.length === 0) throw new Error(data.remark.slice(0, 80));
      void toCache(lat, lon, text);
      return data;
    } catch (e) {
      if (signal.aborted) return null;
      errors.push(`${host}: ${(e as Error).message}`);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
  }
  return null;
}
