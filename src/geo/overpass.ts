// Fetches the raw OpenStreetMap data for one square mile from an Overpass API server, trying
// several public servers in turn, and keeps a copy in the browser cache so a revisit is instant.

import { Proj } from './project';
import { HALF } from '../config';
import { fetchVectorOsm } from './vectortiles';

export interface OsmNode { type: 'node'; id: number; lat: number; lon: number; tags?: Record<string, string> }
export interface OsmWay { type: 'way'; id: number; nodes?: number[]; geometry?: ({ lat: number; lon: number } | null)[]; tags?: Record<string, string> }
export interface OsmRel {
  type: 'relation'; id: number; tags?: Record<string, string>;
  members: { type: string; ref: number; role: string; geometry?: ({ lat: number; lon: number } | null)[] }[];
}
export type OsmElement = OsmNode | OsmWay | OsmRel;
export interface OsmData { elements: OsmElement[] }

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
  way["amenity"~"^(parking|school|university|college|hospital|fountain)$"](${bb});
  way["place"="square"](${bb});
  way["man_made"~"^(bridge|pier)$"](${bb});
  way["barrier"~"^(wall|retaining_wall|fence|hedge)$"](${bb});
  relation["type"="multipolygon"]["natural"~"^(water|wood|beach|sand)$"](${bb});
  relation["type"="multipolygon"]["water"](${bb});
  relation["type"="multipolygon"]["building"](${bb});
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
  node["railway"~"^(station|subway_entrance|halt|tram_stop)$"](${bb});
  node["public_transport"="station"](${bb});
);
out geom(${bb}) qt;`;
}

const CACHE = 'celplanet-osm-v1';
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

export async function fetchOsm(lat: number, lon: number, status: (msg: string) => void, signal?: AbortSignal, source: 'auto' | 'tiles' = 'auto'): Promise<OsmData> {
  if (source === 'tiles') return fetchVectorOsm(lat, lon, HALF + MARGIN, status, signal);
  const cached = await fromCache(lat, lon);
  if (cached) { status('map data from cache'); return cached; }
  const q = overpassQuery(lat, lon);
  const errors: string[] = [];
  // two passes: busy public servers often free up within a few seconds
  for (let pass = 0; pass < 2; pass++) for (const url of OVERPASS_SERVERS) {
    const host = new URL(url).host;
    if (pass && errors.some((e) => e.startsWith(host) && /CORS|Failed to fetch/i.test(e))) continue;
    if (pass && url === OVERPASS_SERVERS[0]) { status('map servers are busy — trying again…'); await new Promise((r) => setTimeout(r, 4000)); }
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    status(`asking ${host} for the map…`);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 100_000);
    const abort = () => ctl.abort();
    signal?.addEventListener('abort', abort);
    try {
      const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }), signal: ctl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      status(`downloading from ${host}…`);
      const text = await res.text();
      if (!text.trimStart().startsWith('{')) throw new Error('server busy');
      const data = JSON.parse(text) as OsmData & { remark?: string };
      if (!Array.isArray(data.elements)) throw new Error('bad response');
      if (data.remark && /runtime error/i.test(data.remark) && data.elements.length === 0) throw new Error(data.remark.slice(0, 80));
      void toCache(lat, lon, text);
      return data;
    } catch (e) {
      if (signal?.aborted) throw e;
      errors.push(`${host}: ${(e as Error).message}`);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
  // every live server failed: build the square from pre-made vector tiles instead (less detail,
  // but served from a CDN). Not cached, so the next visit tries for the full data again.
  console.warn('Overpass unavailable, falling back to vector tiles:', errors);
  try {
    status('map servers are busy — using the simpler tile map…');
    return await fetchVectorOsm(lat, lon, HALF + MARGIN, status, signal);
  } catch (e) {
    if (signal?.aborted) throw e;
    errors.push(`tiles: ${(e as Error).message}`);
  }
  throw new Error(`The public OpenStreetMap servers are busy right now (${errors.length} attempts). Try again in a minute, or pick another spot.`);
}
