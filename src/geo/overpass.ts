// Fetches the raw OpenStreetMap data for one square mile from an Overpass API server, trying
// several public servers in turn, and keeps a copy in the browser cache so a revisit is instant.

import { Proj, wrapLon } from './project';
import { HALF, MARGIN } from '../config';
import { fetchVectorOsm } from './vectortiles';
import { fetchOverture } from './overture';
import { fillText, seekHouses } from './footprints';
import { favorites, readFav, storeFav } from './favorites';
import { presetAt } from '../ui/places';
import { ATTRACTIONS } from './parks';
import { MapWait } from './mapwait';

export interface OsmNode { type: 'node'; id: number; lat: number; lon: number; tags?: Record<string, string> }
export interface OsmWay { type: 'way'; id: number; nodes?: number[]; geometry?: ({ lat: number; lon: number } | null)[]; tags?: Record<string, string> }
export interface OsmRel {
  type: 'relation'; id: number; tags?: Record<string, string>;
  members: { type: string; ref: number; role: string; geometry?: ({ lat: number; lon: number } | null)[] }[];
}
export type OsmElement = OsmNode | OsmWay | OsmRel;
/** fromTiles: built from ready-made tiles (the quick map, or the last resort) rather than a live Overpass answer */
/** `filled`: missing buildings have been added, and how (footprints.ts) */
export interface OsmData { elements: OsmElement[]; fromTiles?: boolean; filled?: boolean | number }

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

export function overpassQuery(lat: number, lon: number) {
  const b = new Proj(lat, lon).bbox(HALF + MARGIN);
  // (a box whose west is past its east is one across the date line)
  const bb = `${b.s.toFixed(6)},${wrapLon(b.w).toFixed(6)},${b.n.toFixed(6)},${wrapLon(b.e).toFixed(6)}`;
  // district names are points, often outside the square they cover: look further for those
  const w = new Proj(lat, lon).bbox(HALF + 2500);
  const wide = `${w.s.toFixed(6)},${wrapLon(w.w).toFixed(6)},${w.n.toFixed(6)},${wrapLon(w.e).toFixed(6)}`;
  return `[out:json][timeout:90][maxsize:268435456];
(
  way["building"](${bb});
  way["highway"](${bb});
  way["railway"~"^(rail|light_rail|subway|tram|narrow_gauge|monorail|platform)$"](${bb});
  way["public_transport"="platform"](${bb});
  nwr["aeroway"](${bb});
  way["natural"~"^(water|wood|scrub|grassland|beach|sand|heath|wetland|bare_rock|coastline)$"](${bb});
  way["waterway"](${bb});
  node["waterway"="waterfall"](${bb});
  node["natural"="waterfall"](${bb});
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
  nwr["man_made"="statue"](${bb});
  relation["type"="multipolygon"]["tourism"="artwork"](${bb});
  way["memorial"="statue"](${bb});
  way["roller_coaster"](${bb});
  relation["type"="multipolygon"]["roller_coaster"](${bb});
  nwr["attraction"~"${ATTRACTIONS}"](${bb});
  way["tourism"="theme_park"](${bb});
  nwr["historic"~"^(archaeological_site|ruins|tomb|pillar|pilar|column|stone|citywalls|temple|stoa|odeon)$"](${bb});
  nwr["man_made"="column"](${bb});
  way["ruins"](${bb});
  relation["type"="multipolygon"]["ruins"](${bb});
  way["barrier"="city_wall"](${bb});
  nwr["piste:type"~"^(downhill|snow_park|sled|sleigh|playground)"](${bb});
  way["aerialway"](${bb});
  node["aerialway"="pylon"](${bb});
  node["man_made"~"^(snow_cannon|storage_tank|silo|gasometer)$"](${bb});
  way["man_made"~"^(storage_tank|gasometer|silo|pipeline|goods_conveyor)$"](${bb});
  relation["type"="multipolygon"]["man_made"="storage_tank"](${bb});
  nwr["historic"~"^(city_gate|castle|fort|fortress|castle_wall|cannon)$"](${bb});
  relation["type"="multipolygon"]["barrier"="city_wall"](${bb});
  way["power"~"^(line|minor_line|substation|generator|plant)$"](${bb});
  node["power"="generator"]["generator:source"="wind"](${bb});
  relation["type"="multipolygon"]["power"~"^(generator|plant)$"](${bb});
  way["golf"](${bb});
  relation["type"="multipolygon"]["golf"](${bb});
  node["golf"="pin"](${bb});
  way["tourism"="zoo"](${bb});
  relation["type"="multipolygon"]["tourism"="zoo"](${bb});
  nwr["attraction"="animal"](${bb});
  nwr["zoo"](${bb});
  node["emergency"~"^lifeguard"](${bb});
  node["waterway"="lock_gate"](${bb});
  node["natural"~"^(geyser|hot_spring)$"](${bb});
  way["natural"="hot_spring"](${bb});
  relation["type"="multipolygon"]["tourism"="theme_park"](${bb});
  nwr["playground"](${bb});
  node["leisure"="playground"](${bb});
  way["amenity"="grave_yard"](${bb});
  node["leisure"="fitness_station"](${bb});
  node["historic"="monument"](${bb});
  node["historic"="memorial"]["memorial"~"^(obelisk|war_memorial|stele|monument|column|statue|bust|cross)$"](${bb});
);
out geom(${bb}) qt;
relation["type"="route"]["route"~"^(bus|trolleybus|tram|share_taxi|minibus)$"](${bb});
out tags qt;
node["place"~"^(neighbourhood|suburb|quarter|borough|village|hamlet)$"]["name"](${wide});
out qt;`;
}

// v3: 3D building parts, obelisks and monuments joined the query; v4: amusement parks and their rides; v5: ruins; v6: ski runs, tanks, power, golf, zoos… (features.ts)
const CACHE = 'celplanet-osm-v6';
const cacheKey = (lat: number, lon: number) => `https://cache.celplanet.local/osm/${lat.toFixed(5)},${lon.toFixed(5)}.json`;

/** a map the browser wouldn't store (private mode, no room), kept until it's played */
let unsaved: { key: string; text: string } | null = null;

async function fromCache(lat: number, lon: number): Promise<OsmData | null> {
  if (unsaved?.key === cacheKey(lat, lon)) { const t = unsaved.text; unsaved = null; return JSON.parse(t) as OsmData; }
  try {
    if (!('caches' in window)) return null;
    const c = await caches.open(CACHE);
    const r = await c.match(cacheKey(lat, lon));
    return r ? ((await r.json()) as OsmData) : null;
  } catch { return null; }
}

async function toCache(lat: number, lon: number, text: string): Promise<boolean> {
  try {
    if (!('caches' in window)) return false;
    const c = await caches.open(CACHE);
    // keep the cache from growing forever: drop the oldest squares past a dozen
    const keys = await c.keys();
    for (const k of keys.slice(0, Math.max(0, keys.length - 11))) await c.delete(k);
    await c.put(cacheKey(lat, lon), new Response(text, { headers: { 'content-type': 'application/json' } }));
    return true;
  } catch { return false; /* storage full or private mode */ }
}

/** a square played on the quick map stays on the device like any other, until the full one takes its place */
export const keepQuick = (lat: number, lon: number, osm: OsmData) => toCache(lat, lon, JSON.stringify(osm));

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

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** a pause that ends early when the signal aborts */
const nap = (ms: number, signal: AbortSignal) => new Promise<void>((r) => { if (signal.aborted) return r(); const t = setTimeout(r, ms); signal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); });

/** no map to be had, and why (the title and the text of the error screen) */
export class MapError extends Error { constructor(public title: string, text: string) { super(text); } }

/** the quick map, or if that isn't to be had either, the plain one */
async function quickMap(lat: number, lon: number, signal: AbortSignal, errors: string[]): Promise<OsmData> {
  try { return await fetchOverture(lat, lon, HALF + MARGIN, signal); }
  catch (e) { if (signal.aborted) throw e; errors.push(`overture: ${(e as Error).message}`); }
  return Promise.race([fetchVectorOsm(lat, lon, HALF + MARGIN, () => {}, signal), sleep(30_000).then(() => { throw new Error('no answer'); })]);
}


/**
 * A square's map: the player's saved copy, the browser's, the one bundled with a preset, or live.
 * Live, the Overpass servers are waited for: theirs is the full map. The quick map (overture.ts) comes
 * in when the player skips the wait, or when the wait has run out. Pass a `wait` to let the player see
 * it and decide; without one the quick map takes over once every server has refused. `quick`: the
 * player always wants the quick map, unless the full one is already on the device.
 */
export async function fetchOsm(lat: number, lon: number, status: (msg: string) => void, signal?: AbortSignal, source: 'auto' | 'quick' | 'tiles' = 'auto', wait?: MapWait): Promise<OsmData> {
  if (source === 'tiles') return from(await fetchVectorOsm(lat, lon, HALF + MARGIN, status, signal), 'tiles');
  // a favourite square keeps its own copy (nothing trims it)
  const fav = await readFav('osm', lat, lon);
  let favData: OsmData | null = null;
  if (fav) { try { const d = (await fav.json()) as OsmData; if (Array.isArray(d.elements)) favData = d; } catch { /* damaged: fetch it again */ } }
  if (favData && !favData.fromTiles) { status('map data saved on this device'); return from(favData, 'fav'); }
  const cached = await fromCache(lat, lon);
  if (cached && !cached.fromTiles) { status('map data from cache'); return from(cached, 'cache'); }
  const its = favData ? 'fav' : 'cache';
  favData ??= cached; // (from here on: whichever copy of the quick map is on the device)
  if (favData && !navigator.onLine) { status('map data saved on this device'); return from(favData, its); }
  const bundled = await fromPreset(lat, lon, signal);
  if (bundled) { status('map data bundled with the game'); return from(bundled, 'preset'); }

  // (the buildings the map lacks come from elsewhere: no need to wait for one to ask for the other)
  void seekHouses(lat, lon, signal);

  const w = wait ?? new MapWait();
  if (source === 'quick') w.takeSimple();
  // (a square saved from the quick map: the full one gets a shorter chance to replace it)
  if (favData) { w.saved = true; w.deadline = w.start + 15_000; }
  const errors: string[] = [];
  const live = new AbortController();
  const stop = () => live.abort();
  signal?.addEventListener('abort', stop);
  let full: OsmData | null = null, simple = favData, asked = !!favData;
  if (simple) w.simple = 'ready';
  const tiles = () => {
    if (asked) return;
    asked = true;
    w.simple = 'loading';
    void quickMap(lat, lon, live.signal, errors)
      .then((d) => { simple = d; w.simple = 'ready'; }, (e) => { errors.push(`tiles: ${(e as Error).message}`); w.simple = 'failed'; w.wantsSimple = false; if (source === 'quick') ask(); });
  };
  let asking = false;
  const ask = () => { if (!asking) { asking = true; void askServers(lat, lon, status, live.signal, errors, w).then((d) => { full = d; }); } };
  if (source === 'quick') { status('getting the quick map…'); if (favData) w.saved = true; } else ask();
  try {
    for (;;) {
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      if (full) return from(full, 'live');
      // (not before it's needed: it's a few megabytes)
      if (w.wantsSimple || w.left < 5000 || !navigator.onLine) tiles();
      // (nobody to ask: no reason to hold the quick map back)
      if (w.exhausted && !wait) w.deadline = 0;
      if (w.settle()) {
        tiles();
        if (simple) { status(favData ? 'map data saved on this device' : 'using the quick map…'); return from(simple, favData ? its : 'tiles'); }
      }
      if (w.exhausted && w.simple === 'failed' && (w.left <= 0 || !navigator.onLine)) break;
      await sleep(100);
    }
  } finally {
    w.done = true;
    signal?.removeEventListener('abort', stop);
    live.abort(); // stop whichever source lost
  }
  console.warn('map sources failed:', errors);
  if (!navigator.onLine) throw new MapError("YOU'RE OFFLINE", "This square isn't saved on this device. Your ★ favorites and the squares you skated last still play offline.");
  throw new MapError('THE MAP SERVERS ARE BUSY', 'None of the free OpenStreetMap servers could send this square just now, and neither could the backup. Try again in a minute, or pick another spot: the presets come with the game.');
}

/** one server's answer to a query, as text, checked as far as it can be without parsing it */
async function ask(url: string, q: string, signal: AbortSignal, answered?: () => void): Promise<string> {
  const ctl = new AbortController();
  let timer = setTimeout(() => ctl.abort(), 60_000);
  const abort = () => ctl.abort();
  signal.addEventListener('abort', abort);
  try {
    const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }), signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    // the server has answered: give the download itself its own allowance
    clearTimeout(timer); timer = setTimeout(() => ctl.abort(), 90_000);
    answered?.();
    const text = await res.text();
    if (!text.trimStart().startsWith('{')) throw new Error('server busy');
    return text;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

/**
 * Ask the Overpass servers in turn; the full-detail result, cached for next time, or null once
 * aborted. Two rounds (busy public servers often free up within seconds), then more, spaced out,
 * for as long as there's somebody waiting.
 */
async function askServers(lat: number, lon: number, status: (msg: string) => void, signal: AbortSignal, errors: string[], w: MapWait): Promise<OsmData | null> {
  const q = overpassQuery(lat, lon);
  w.of = OVERPASS_SERVERS.length;
  for (let round = 0; ; round++) {
    if (round === 1 && navigator.onLine) await nap(4000, signal);
    if (round >= 2) {
      w.server = 0;
      w.exhausted = true;
      await nap(round > 2 ? 15_000 : 5000, signal);
    }
    for (const [i, url] of OVERPASS_SERVERS.entries()) {
      if (signal.aborted) return null;
      const host = new URL(url).host;
      if (round === 1 && errors.some((e) => e.startsWith(host) && /CORS|Failed to fetch|NetworkError|service ?worker/i.test(e))) continue;
      status(`asking ${host} for the map…`);
      w.server = i + 1;
      try {
        const text = await ask(url, q, signal, () => status(`downloading from ${host}…`));
        const data = JSON.parse(text) as OsmData & { remark?: string };
        if (!Array.isArray(data.elements)) throw new Error('bad response');
        if (data.remark && /runtime error/i.test(data.remark) && data.elements.length === 0) throw new Error(data.remark.slice(0, 80));
        void toCache(lat, lon, text);
        return data;
      } catch (e) {
        if (signal.aborted) return null;
        errors.push(`${host}: ${(e as Error).message}`);
        w.refused++;
      }
    }
  }
}

/**
 * While a square is being skated on the quick map: one quiet round of the servers for the full one.
 * It's saved for the next load (and with the favourite, if it is one), not parsed: that would hold up
 * the game. True once it's there.
 */
export async function fetchFullMap(lat: number, lon: number, signal: AbortSignal): Promise<boolean> {
  const q = overpassQuery(lat, lon);
  for (const url of OVERPASS_SERVERS) {
    if (signal.aborted) return false;
    try {
      const sent = await ask(url, q, signal);
      const end = sent.slice(-600);
      if (!end.trimEnd().endsWith('}') || /runtime error/i.test(end) || !/"elements":\s*\[\s*\{/.test(sent.slice(0, 2000))) continue;
      const text = await fillText(sent, lat, lon, signal);
      if (signal.aborted) return false;
      if (!(await toCache(lat, lon, text))) unsaved = { key: cacheKey(lat, lon), text };
      if (favorites.has(lat, lon)) await storeFav('osm', lat, lon, text);
      return true;
    } catch { /* busy: on to the next */ }
  }
  return false;
}
