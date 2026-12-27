// Up to ten squares of the player's own, beyond the menu's presets. A favourite keeps its map
// (OpenStreetMap data) and topography in the browser's cache, which nothing trims: they play with
// no connection, like the bundled presets (and survive in the installed app).

/** `place`: what the map calls it, kept once the player has named it something else */
export interface Fav { lat: number; lon: number; name: string; place?: string }

export const MAX_FAVS = 10;
const KEY = 'celplanet-favs';
const CACHE = 'celplanet-favs-v1';
/** a pick within this many degrees (about 3 m) of a favourite is that favourite */
const NEAR = 3e-5;

// (there can be more than ten, when two devices' have come together: they all stay, but no more can be starred)
const read = (): Fav[] => {
  try {
    const l = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(l) ? l.filter((f) => f && isFinite(f.lat) && isFinite(f.lon)).slice(0, 40) : [];
  } catch { return []; }
};

export const favorites = {
  list(): Fav[] { return read(); },
  find(lat: number, lon: number): Fav | undefined { return read().find((f) => Math.abs(f.lat - lat) < NEAR && Math.abs(f.lon - lon) < NEAR); },
  has(lat: number, lon: number) { return !!this.find(lat, lon); },
  /** the player's own name for this square, if they gave it one */
  title(lat: number, lon: number): string | undefined { const f = this.find(lat, lon); return f?.place !== undefined ? f.name : undefined; },
  /** name it; nothing (or the map's own name) puts it back. Returns the name it has now */
  rename(lat: number, lon: number, name: string): string | undefined {
    const l = read(), at = this.find(lat, lon), f = at && l.find((o) => o.lat === at.lat && o.lon === at.lon);
    if (!f) return undefined;
    const place = f.place ?? f.name;
    if (!name || name === place) { f.name = place; delete f.place; } else { f.name = name; f.place = place; }
    try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* private mode */ }
    return f.name;
  },
  /** false when there are already ten */
  add(f: Fav): boolean {
    const l = read();
    if (this.has(f.lat, f.lon)) return true;
    if (l.length >= MAX_FAVS) return false;
    l.push({ lat: f.lat, lon: f.lon, name: f.name || 'Somewhere' });
    try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* private mode */ }
    return true;
  },
  remove(lat: number, lon: number) {
    const f = this.find(lat, lon);
    if (!f) return;
    try { localStorage.setItem(KEY, JSON.stringify(read().filter((o) => o !== f && (o.lat !== f.lat || o.lon !== f.lon)))); } catch { /* private mode */ }
    void dropFav(f.lat, f.lon);
  },
};

const url = (kind: 'osm' | 'elev', lat: number, lon: number) => `https://cache.celplanet.local/fav/${kind}/${lat.toFixed(5)},${lon.toFixed(5)}`;

export async function storeFav(kind: 'osm' | 'elev', lat: number, lon: number, body: string | ArrayBuffer): Promise<boolean> {
  try {
    if (!('caches' in window)) return false;
    const c = await caches.open(CACHE);
    if (kind === 'osm') simple.delete(url(kind, lat, lon));
    await c.put(url(kind, lat, lon), new Response(body, { headers: { 'content-type': kind === 'osm' ? 'application/json' : 'application/octet-stream' } }));
    return true;
  } catch { return false; /* storage full or private mode */ }
}

export async function readFav(kind: 'osm' | 'elev', lat: number, lon: number): Promise<Response | null> {
  try {
    if (!('caches' in window) || !favorites.has(lat, lon)) return null;
    return (await (await caches.open(CACHE)).match(url(kind, lat, lon))) ?? null;
  } catch { return null; }
}

const simple = new Map<string, boolean>();
/** was this favourite saved from the quick map? (that map ends with a mark saying so: fromTiles) */
export async function favSimple(lat: number, lon: number): Promise<boolean> {
  const k = url('osm', lat, lon), was = simple.get(k);
  if (was !== undefined) return was;
  try {
    const r = await (await caches.open(CACHE)).match(k);
    if (!r) return false;
    const is = (await (await r.blob()).slice(-60).text()).includes('"fromTiles":true');
    simple.set(k, is);
    return is;
  } catch { return false; }
}

/** does the saved copy have the buildings OpenStreetMap lacks in it (`mark`: footprints.ts)? null when there's no saved copy */
export async function favWhole(lat: number, lon: number, mark: number): Promise<boolean | null> {
  try {
    const r = await (await caches.open(CACHE)).match(url('osm', lat, lon));
    return r ? (await (await r.blob()).slice(-60).text()).includes(`"filled":${mark}`) : null;
  } catch { return null; }
}

/** forget a square's saved map */
export async function dropFav(lat: number, lon: number) {
  try {
    const c = await caches.open(CACHE);
    simple.delete(url('osm', lat, lon));
    await Promise.all([c.delete(url('osm', lat, lon)), c.delete(url('elev', lat, lon))]);
  } catch { /* nothing to drop */ }
}

/** is this favourite saved for offline play (both its map and its topography)? */
export async function favSaved(lat: number, lon: number): Promise<boolean> {
  try {
    const c = await caches.open(CACHE);
    return !!(await c.match(url('osm', lat, lon))) && !!(await c.match(url('elev', lat, lon)));
  } catch { return false; }
}
