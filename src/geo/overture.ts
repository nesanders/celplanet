// The quick map. Overture Maps republishes OpenStreetMap once a month as ready-made tile files on
// Amazon's public storage: any page can read the few pieces it needs in a second or so, where the
// live map servers work each square out on request. Not everything survives the trip (many walls and
// fences, rides, playground gear, some parks), so the live map comes first and this one stands in.
// Its features are turned back into the elements the live servers send: most of them carry their
// original tags and ids, buildings and streets carry their own names for the same things.

import type { OsmData, OsmElement } from './overpass';
import { Proj } from './project';
import { clipLine, clipSquare, decodeTile, ringArea, type Feature } from './vectortiles';

const BUCKET = 'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com';
export type Theme = 'buildings' | 'base' | 'transportation' | 'places';
/** a whole square has this long, and shop names no more than this many bytes (central Paris has 7 MB) */
const PATIENCE = 30_000, SHOP_BYTES = 3_000_000, MOST_SHOPS = 3000;

// ---- the tile files (PMTiles v3: a header, a directory of directories, then the tiles) ----------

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

/** one tile over the square */
export interface OvTile { z: number; x: number; y: number; buf: Uint8Array }

/** the last square's building tiles: the quick map and the missing buildings (footprints.ts) both read them */
let last: { key: string; signal: AbortSignal; tiles: Promise<OvTile[]> } | null = null;

/** done with them */
export const dropTiles = () => { last = null; };

/** the tiles of one theme over a square, at the file's finest zoom; with `limit` bytes, the ones covering most of it */
export function overtureTiles(theme: Theme, lat: number, lon: number, half: number, signal: AbortSignal, limit = Infinity): Promise<OvTile[]> {
  if (theme !== 'buildings') return readTiles(theme, lat, lon, half, signal, limit);
  const key = `${lat},${lon},${half}`;
  // (whoever asked first may have given up on it, or been let down)
  if (last?.key === key && !last.signal.aborted) return last.tiles;
  const tiles = readTiles(theme, lat, lon, half, signal, limit), mine = { key, signal, tiles };
  last = mine;
  tiles.catch(() => { if (last === mine) last = null; });
  return tiles;
}

async function readTiles(theme: Theme, lat: number, lon: number, half: number, signal: AbortSignal, limit: number): Promise<OvTile[]> {
  // the newest release (they come out monthly, and only the last couple are kept)
  const list = await (await fetch(`${BUCKET}/?list-type=2&prefix=tiles/&delimiter=/`, { signal })).text();
  const release = [...list.matchAll(/<Prefix>tiles\/([\d.-]+)\/<\/Prefix>/g)].map((m) => m[1]).sort().pop();
  if (!release) throw new Error('no release');
  const url = `${BUCKET}/tiles/${release}/${theme}.pmtiles`;
  const read = async (at: number, len: number) => {
    const r = await fetch(url, { headers: { range: `bytes=${at}-${at + len - 1}` }, signal });
    // (a whole 180 GB file is not what we asked for)
    if (r.status !== 206) { void r.body?.cancel(); throw new Error(`HTTP ${r.status}`); }
    return new Uint8Array(await r.arrayBuffer());
  };
  const head = await read(0, 16384), dv = new DataView(head.buffer), at = (o: number) => Number(dv.getBigUint64(o, true));
  if (new TextDecoder().decode(head.subarray(0, 7)) !== 'PMTiles' || head[7] !== 3) throw new Error('not a tile file');
  const z = head[101], n = 2 ** z, b = new Proj(lat, lon).bbox(half);
  const tx = (lo: number) => ((lo + 180) / 360) * n, ty = (la: number) => ((1 - Math.asinh(Math.tan((la * Math.PI) / 180)) / Math.PI) / 2) * n;
  const x0 = tx(b.w), x1 = tx(b.e), y0 = ty(b.n), y1 = ty(b.s);
  const root = directory(await unpack(head.subarray(at(8), at(8) + at(16)))), leaves = at(40), data = at(56);
  const opened = new Map<number, Promise<Entry[]>>();
  const want: { x: number; y: number; cover: number }[] = [];
  for (let y = Math.floor(y0); y <= Math.floor(y1); y++) for (let x = Math.floor(x0); x <= Math.floor(x1); x++) {
    want.push({ x, y, cover: (Math.min(x1, x + 1) - Math.max(x0, x)) * (Math.min(y1, y + 1) - Math.max(y0, y)) });
  }
  const found = await Promise.all(want.map(async (w) => {
    const id = tileId(z, ((w.x % n) + n) % n, w.y); // (over the date line they start again from the other side)
    let dir = root;
    for (let depth = 0; depth < 4; depth++) {
      let e: Entry | undefined;
      for (const q of dir) { if (q.id > id) break; e = q; }
      if (!e) return null;
      if (e.run) return id < e.id + e.run ? { ...w, off: e.off, len: e.len } : null;
      const { off, len } = e;
      let l = opened.get(off);
      if (!l) opened.set(off, (l = read(leaves + off, len).then(unpack).then(directory)));
      dir = await l;
    }
    return null;
  }));
  let total = 0;
  const take = found.filter((f) => !!f).sort((p, q) => q.cover - p.cover).filter((f) => (total += f.len) <= limit);
  return Promise.all(take.map(async (f) => ({ z, x: f.x, y: f.y, buf: await unpack(await read(data + f.off, f.len)) })));
}

// ---- features back into map elements --------------------------------------------------------------

type Tags = Record<string, string>;
type LL = { lat: number; lon: number };
const text = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : String(v));
const json = <T>(v: unknown): T | null => { if (typeof v !== 'string' || !v) return null; try { return JSON.parse(v) as T; } catch { return null; } };
/** which map object a feature was made from: "w123" */
const origin = (f: Feature) => /"record_id":"([nwr]\d+)@/.exec(String(f.tags.sources ?? ''))?.[1];

/** the properties anything here looks at: the rest (names in forty languages, brands, addresses) are most of a tile */
const READ = new Set(['id', '@name', 'class', 'subclass', 'subtype', 'sources', 'source_tags', '@geometry_source', 'confidence', 'is_underground', 'height', 'min_height', 'num_floors', 'min_floor', 'facade_color', 'facade_material',
  'roof_shape', 'roof_color', 'roof_material', 'roof_height', 'roof_direction', 'roof_orientation', 'road_flags', 'rail_flags', 'level_rules', 'road_surface', 'width_rules', 'access_restrictions', 'connectors', 'taxonomy', 'operating_status']);

/** what the live query asks for (overpass.ts), of points and of everything else */
function wanted(t: Tags, point: boolean): boolean {
  const is = (k: string, re: RegExp) => re.test(t[k] ?? '');
  if (t.playground || t.attraction || t.aeroway || is('man_made', /^(obelisk|statue|crane|water_tower|chimney|lighthouse|tower|windmill)$/)) return true;
  if (point) return !!(t.amenity || t.shop || t.tourism || t.office) || t.natural === 'tree' || t.natural === 'waterfall' || t.waterway === 'waterfall' || t.man_made === 'mast' || t.emergency === 'fire_hydrant' || t.barrier === 'bollard'
    || is('highway', /^(traffic_signals|crossing|street_lamp|bus_stop)$/) || is('railway', /^(station|subway_entrance|halt|tram_stop)$/) || t.public_transport === 'station'
    || is('leisure', /^(playground|fitness_station)$/) || t.historic === 'monument' || (t.historic === 'memorial' && is('memorial', /^(obelisk|war_memorial|stele|monument|column|statue|bust|cross)$/));
  return !!(t.building || t['building:part'] || t.landuse || t.leisure || t.waterway || t.roller_coaster || t.water) || t.railway === 'platform' || t.public_transport === 'platform'
    || is('natural', /^(water|wood|scrub|grassland|beach|sand|heath|wetland|bare_rock)$/) || is('tourism', /^(artwork|theme_park)$/) || t.memorial === 'statue' || t.place === 'square'
    || is('amenity', /^(parking|school|kindergarten|university|college|hospital|fountain|fuel|fire_station|place_of_worship|grave_yard)$/)
    || is('man_made', /^(bridge|pier)$/) || is('barrier', /^(wall|retaining_wall|fence|hedge)$/) || (t.highway === 'pedestrian' && t.area !== 'no');
}

function buildingTags(f: Feature, part: boolean): Tags | null {
  const t = f.tags;
  if (t.is_underground === true || t.is_underground === 1) return null;
  const cls = text(t.class), out: Tags = part ? { 'building:part': cls ?? 'yes' } : { building: cls ?? 'yes' };
  const put = (k: string, v: unknown) => { const s = text(v); if (s !== undefined) out[k] = s; };
  put('name', t['@name']); put('height', t.height); put('min_height', t.min_height);
  put('building:levels', t.num_floors); put('building:min_level', t.min_floor);
  put('building:colour', t.facade_color); put('building:material', t.facade_material);
  put('roof:shape', text(t.roof_shape)?.replace('half_hipped', 'half-hipped')); put('roof:colour', t.roof_color); put('roof:material', t.roof_material);
  put('roof:height', t.roof_height); put('roof:direction', t.roof_direction); put('roof:orientation', t.roof_orientation);
  return out;
}

const RAIL: Record<string, string> = { standard_gauge: 'rail', light_rail: 'light_rail', subway: 'subway', tram: 'tram', narrow_gauge: 'narrow_gauge', monorail: 'monorail' };
interface Rule { between?: [number, number] | null; value?: string | number; values?: string[] }
interface Access { access_type: string; when?: { heading?: string; mode?: string[]; using?: string[]; recognized?: string[]; during?: string; vehicle?: unknown[] } }

/** a street's tags, for the stretch of it around `at` (0..1): bridges, layers and surfaces can cover only part */
function streetTags(f: Feature, at: number, rules: { flags: Rule[]; level: Rule[]; surface: Rule[]; width: Rule[]; access: Access[] }): Tags | null {
  const t = f.tags, cls = String(t.class ?? ''), here = (r: Rule) => !r.between || (at >= r.between[0] && at <= r.between[1]);
  const flags = new Set(rules.flags.filter(here).flatMap((r) => r.values ?? []));
  if (flags.has('is_under_construction') || flags.has('is_abandoned') || flags.has('is_disused')) return null;
  const out: Tags = {};
  if (t.subtype === 'rail') { if (!RAIL[cls]) return null; out.railway = RAIL[cls]; }
  else if (t.subtype === 'road' && cls && cls !== 'unknown') out.highway = flags.has('is_link') || t.subclass === 'link' ? `${cls}_link` : cls;
  else return null;
  const name = text(t['@name']); if (name) out.name = name;
  if (flags.has('is_bridge')) out.bridge = 'yes';
  if (flags.has('is_tunnel')) out.tunnel = 'yes';
  if (flags.has('is_covered')) out.covered = 'yes';
  if (flags.has('is_indoor')) out.indoor = 'yes';
  const level = rules.level.find(here)?.value; if (level) out.layer = String(level);
  const surface = text(rules.surface.find(here)?.value); if (surface && surface !== 'unknown') out.surface = surface;
  const width = rules.width.find(here)?.value; if (width) out.width = String(width);
  if (/^(parking_aisle|driveway|alley)$/.test(String(t.subclass ?? ''))) out.service = String(t.subclass);
  if (t.subclass === 'crosswalk') out.footway = 'crossing'; else if (t.subclass === 'sidewalk') out.footway = 'sidewalk';
  for (const a of rules.access) {
    const w = a.when;
    // (no entry one way for everybody, not just for lorries or at night)
    if (a.access_type === 'denied' && w?.heading && !w.mode && !w.using && !w.recognized && !w.during && !w.vehicle) out.oneway = w.heading === 'backward' ? 'yes' : '-1';
    if (a.access_type === 'denied' && !w) out.access = 'no';
    if (a.access_type === 'denied' && w?.mode?.some((m) => m === 'motor_vehicle' || m === 'car') && !w.heading) out.motor_vehicle = 'no';
  }
  if (rules.access.some((a) => a.access_type === 'allowed' && a.when?.recognized?.includes('as_private'))) out.access = 'private';
  return out;
}

/** a business as the map would tag it; only shops, food and places to stay go on signs */
function shopTags(f: Feature): Tags | null {
  const t = f.tags, name = text(t['@name']), h = json<{ hierarchy?: string[] }>(t.taxonomy)?.hierarchy ?? [];
  if (!name || name.length > 40 || /closed/.test(String(t.operating_status ?? '')) || Number(t.confidence ?? 0) < 0.75) return null;
  const all = h.join(' '), leaf = h[h.length - 1] ?? '';
  if (h[0] === 'food_and_drink') return { name, amenity: /coffee|cafe|tea_/.test(all) ? 'cafe' : /ice_cream|gelato/.test(all) ? 'ice_cream' : /pub\b/.test(all) ? 'pub' : /\bbar\b|_bar\b|brewery|lounge/.test(all) ? 'bar' : /fast_food|burger|sandwich|pizza|taco/.test(all) ? 'fast_food' : 'restaurant' };
  if (h[0] === 'shopping') return { name, shop: /cloth|fashion|apparel/.test(all) ? 'clothes' : /shoe/.test(all) ? 'shoes' : /book/.test(all) ? 'books' : /jewel/.test(all) ? 'jewelry' : /bakery/.test(all) ? 'bakery' : /supermarket|grocery/.test(all) ? 'supermarket' : /convenience/.test(all) ? 'convenience' : /flower|florist/.test(all) ? 'florist' : /electronic|computer|phone/.test(all) ? 'electronics' : leaf.replace(/_(store|shop)$/, '') || 'yes' };
  if (h[0] === 'lodging' && /hotel|hostel|motel/.test(all)) return { name, tourism: /hostel/.test(all) ? 'hostel' : 'hotel' };
  // (and what a building is, where the map's own word for it got lost on the way)
  const faith = /christian|catholic|church/.test(all) ? 'christian' : /mosque|muslim|islam/.test(all) ? 'muslim' : /buddhis/.test(all) ? 'buddhist' : /hindu/.test(all) ? 'hindu' : /jewish|synagogue/.test(all) ? 'jewish' : undefined;
  const sure = Number(t.confidence) > 0.93;
  if (sure && faith && !/masonic/i.test(name) && /place_of_worship|church|mosque|temple|synagogue/.test(all)) return { name, amenity: 'place_of_worship', religion: faith };
  if (sure && /gas_station|fuel_station/.test(all)) return { name, amenity: 'fuel' };
  if (sure && /fire_station|fire_department/.test(all)) return { name, amenity: 'fire_station' };
  if (/hair_salon|barber/.test(all)) return { name, shop: 'hairdresser' };
  return null;
}

const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

/** the square from the quick map, as the live servers would send it */
export async function fetchOverture(lat: number, lon: number, half: number, signal?: AbortSignal): Promise<OsmData> {
  if (typeof DecompressionStream === 'undefined') throw new Error('this browser cannot unpack it');
  const ctl = new AbortController(), stop = () => ctl.abort(), timer = setTimeout(stop, PATIENCE);
  signal?.addEventListener('abort', stop);
  try {
    const get = (th: Theme, limit?: number) => overtureTiles(th, lat, lon, half, ctl.signal, limit);
    const [buildings, base, streets, shops] = await Promise.all([get('buildings'), get('base'), get('transportation'),
      // (the names on the signs can be made up: not worth failing for)
      get('places', SHOP_BYTES).catch(() => [] as OvTile[])]);
    if (!base.length && !streets.length) throw new Error('nothing there');
    return await convert(lat, lon, half, { buildings, base, streets, shops }, ctl.signal);
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
}

async function convert(lat: number, lon: number, half: number, src: Record<'buildings' | 'base' | 'streets' | 'shops', OvTile[]>, signal: AbortSignal): Promise<OsmData> {
  const box = new Proj(lat, lon).bbox(half), kx = 111320 * Math.cos((lat * Math.PI) / 180), ky = 111320;
  const elements: OsmElement[] = [];
  let spare = 8e14;
  const inBox = (g: LL[]) => {
    let s = Infinity, n = -Infinity, w = Infinity, e = -Infinity;
    for (const p of g) { s = Math.min(s, p.lat); n = Math.max(n, p.lat); w = Math.min(w, p.lon); e = Math.max(e, p.lon); }
    return n > box.s && s < box.n && e > box.w && w < box.e;
  };
  /** a tile's own coordinates to the world's */
  const placer = (t: OvTile, ext: number) => {
    const n = 2 ** t.z;
    return (p: number[]): LL => ({ lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * (t.y + p[1] / ext)) / n))) * 180) / Math.PI, lon: ((t.x + p[0] / ext) / n) * 360 - 180 });
  };
  // Tiles reach a little past their own edges and cut whatever goes further. Something near an edge is
  // in two of them: a copy that wasn't cut is the whole thing, and the only one used.
  const pause = async () => { await breathe(); if (signal.aborted) throw new DOMException('aborted', 'AbortError'); };
  const layers = async (tiles: OvTile[], use: (layer: string, fs: Feature[], ext: number, at: (p: number[]) => LL, cut: (g: number[][][]) => boolean) => void) => {
    for (const t of tiles) {
      await pause();
      for (const l of decodeTile(t.buf, undefined, undefined, READ)) {
        const e = l.extent;
        let lo = 0, hi = e;
        for (const f of l.features) for (const r of f.geom) for (const p of r) { const a = Math.min(p[0], p[1]), b = Math.max(p[0], p[1]); if (a < lo) lo = a; if (b > hi) hi = b; }
        const cut = (g: number[][][]) => g.some((r) => r.some((p) => p[0] <= lo + 1 && lo < 0 || p[1] <= lo + 1 && lo < 0 || p[0] >= hi - 1 && hi > e || p[1] >= hi - 1 && hi > e));
        use(l.name, l.features, e, placer(t, e), cut);
      }
    }
  };

  // ---- shapes and points
  interface Copy { tags: Tags; from?: string; part: boolean; polys: LL[][][]; whole: boolean }
  const shapes = new Map<string, Copy[]>(), byOrigin = new Map<string, { id: string; tags: Tags }>();
  const addShape = (id: string, tags: Tags, from: string | undefined, f: Feature, ext: number, at: (p: number[]) => LL, whole: boolean, house: boolean) => {
    const had = shapes.get(id);
    if (had?.some((c) => c.whole)) return;
    const polys: number[][][][] = [];
    for (const ring of f.geom) {
      if (ring.length < 4) continue;
      if (ringArea(ring) > 0 || !polys.length) polys.push([ring]); else polys[polys.length - 1].push(ring);
    }
    // (halves of a building meet at the tile's edge instead of overlapping: two façades on one plane flicker)
    const cutUp = house && !whole ? polys.map((p) => p.map((r) => clipSquare(r, ext)).filter((r) => r.length >= 4)).filter((p) => p.length) : polys;
    const c: Copy = { tags, from, part: house, whole, polys: cutUp.map((p) => p.map((r) => r.map(at))).filter((p) => inBox(p[0])) };
    if (!c.polys.length) return;
    if (whole || !had) shapes.set(id, [c]); else had.push(c);
  };
  await layers(src.buildings, (layer, fs, ext, at, cut) => {
    if (layer !== 'building' && layer !== 'building_part') return;
    for (const f of fs) {
      // (those traced from the air are added afterwards, where they're needed: footprints.ts)
      if (f.type !== 3 || !/openstreetmap/i.test(String(f.tags['@geometry_source'] ?? 'OpenStreetMap'))) continue;
      const tags = buildingTags(f, layer === 'building_part'), from = origin(f);
      if (!tags) continue;
      // (an outline mapped as a building and as a part of one comes twice)
      const id = String(f.tags.id), had = from && byOrigin.get(from);
      if (had) { for (const k in tags) had.tags[k] ??= tags[k]; if (had.id !== id) continue; } else if (from) byOrigin.set(from, { id, tags });
      addShape(id, had ? had.tags : tags, from, f, ext, at, !cut(f.geom), true);
    }
  });
  const points = new Set<string>();
  /** lines wait for their other tiles too */
  interface Line { f: Feature; pieces: LL[][]; whole: boolean }
  const lines = new Map<string, Line>();
  const addLine = (id: string, f: Feature, ext: number, at: (p: number[]) => LL, whole: boolean) => {
    const had = lines.get(id);
    if (had?.whole) return;
    const parts = (whole ? f.geom : f.geom.flatMap((g) => clipLine(g, ext))).filter((g) => g.length > 1).map((g) => g.map(at));
    if (whole || !had) lines.set(id, { f, pieces: parts, whole }); else had.pieces.push(...parts);
  };
  await layers(src.base, (layer, fs, ext, at, cut) => {
    if (layer === 'land_cover' || layer === 'bathymetry') return;
    for (const f of fs) {
      const sea = layer === 'water' && f.tags.subtype === 'ocean';
      if (sea && f.type !== 3) continue;
      const tags = sea ? { natural: 'water' } : json<Tags>(f.tags.source_tags);
      if (!tags || !wanted(tags, f.type === 1)) continue;
      const id = String(f.tags.id), from = sea ? undefined : origin(f);
      if (f.tags['@name'] && !tags.name) tags.name = String(f.tags['@name']);
      if (f.type === 1) {
        if (points.has(id)) continue;
        for (const p of f.geom.flat()) {
          if (p[0] < 0 || p[1] < 0 || p[0] >= ext || p[1] >= ext) continue;
          const q = at(p);
          if (!inBox([q])) continue;
          points.add(id);
          elements.push({ type: 'node', id: from?.[0] === 'n' ? +from.slice(1) : spare++, lat: q.lat, lon: q.lon, tags });
        }
      } else if (f.type === 2) addLine(id, { ...f, tags: tags as Feature['tags'] }, ext, at, !cut(f.geom));
      else if (f.type === 3) {
        // the same outline is a building as well: one element with everything that's said about it
        const b = from && byOrigin.get(from);
        if (b) { Object.assign(b.tags, tags); continue; }
        addShape(id, tags, from, f, ext, at, !cut(f.geom), !!tags.building);
      }
    }
  });
  for (const copies of shapes.values()) for (const c of copies) {
    const id = c.from ? +c.from.slice(1) : spare++, rel = c.from?.[0] === 'r' || c.polys.length > 1 || c.polys[0].length > 1;
    if (!rel) elements.push({ type: 'way', id, geometry: c.polys[0][0], tags: c.tags });
    else elements.push({
      type: 'relation', id, tags: { ...c.tags, type: 'multipolygon' },
      members: c.polys.flatMap((p) => p.map((r, k) => ({ type: 'way', ref: 0, role: k ? 'inner' : 'outer', geometry: r }))),
    });
  }
  for (const l of lines.values()) for (const g of l.pieces) if (inBox(g)) elements.push({ type: 'way', id: spare++, geometry: g, tags: l.f.tags as Tags });

  // ---- streets: they meet at connectors, points along them that several share
  lines.clear();
  const joints = new Map<string, LL>(), nodeIds = new Map<string, number>();
  let node = 9e14;
  await layers(src.streets, (layer, fs, ext, at, cut) => {
    for (const f of fs) {
      if (layer === 'connector') { const p = f.geom[0]?.[0]; if (p && !(joints.has(String(f.tags.id)) && (p[0] < 0 || p[1] < 0 || p[0] > ext || p[1] > ext))) joints.set(String(f.tags.id), at(p)); }
      else if (layer === 'segment' && f.type === 2) addLine(String(f.tags.id), f, ext, at, !cut(f.geom));
    }
  });
  await pause();
  const far = (a: LL, b: LL) => Math.hypot((a.lon - b.lon) * kx, (a.lat - b.lat) * ky);
  for (const l of lines.values()) {
    const t = l.f.tags;
    if (t.subtype === 'water') continue;
    const rules = { flags: json<Rule[]>(t.road_flags) ?? json<Rule[]>(t.rail_flags) ?? [], level: json<Rule[]>(t.level_rules) ?? [], surface: json<Rule[]>(t.road_surface) ?? [], width: json<Rule[]>(t.width_rules) ?? [], access: json<Access[]>(t.access_restrictions) ?? [] };
    const meets = (json<{ connector_id: string; at: number }[]>(t.connectors) ?? []).flatMap((c) => { const p = joints.get(c.connector_id); return p ? [{ ...c, p }] : []; });
    for (const g of l.pieces) {
      if (!inBox(g)) continue;
      const nodes = g.map(() => 0);
      // each connector is a point of the line: the nearest one there, or a new one where there's none
      const anchors: { at: number; id: number }[] = [];
      for (const m of meets) {
        let best = Infinity, seg = 0, u = 0;
        for (let k = 0; k + 1 < g.length; k++) {
          const ax = (g[k].lon - m.p.lon) * kx, ay = (g[k].lat - m.p.lat) * ky, dx = (g[k + 1].lon - g[k].lon) * kx, dy = (g[k + 1].lat - g[k].lat) * ky;
          const q = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(ax + dx * q, ay + dy * q);
          if (d < best - 0.01) { best = d; seg = k; u = q; }
        }
        if (best > 2.5) continue;
        let id = nodeIds.get(m.connector_id);
        if (id === undefined) nodeIds.set(m.connector_id, (id = node++));
        const near = far(g[seg], m.p) <= far(g[seg + 1], m.p) ? seg : seg + 1;
        if (far(g[near], m.p) < 0.8 && (!nodes[near] || nodes[near] === id)) { g[near] = { ...m.p }; nodes[near] = id; }
        else if (u > 0 && u < 1) { g.splice(seg + 1, 0, { ...m.p }); nodes.splice(seg + 1, 0, id); }
        else continue;
        anchors.push({ at: m.at, id });
      }
      for (let k = 0; k < nodes.length; k++) nodes[k] ||= node++;
      // where along the whole street each point is: a tile may hold only a stretch of it
      const run = [0];
      for (let k = 1; k < g.length; k++) run.push(run[k - 1] + far(g[k - 1], g[k]));
      const len = run[run.length - 1];
      let a0 = 0, a1 = 1;
      if (!l.whole) {
        const known = anchors.map((a) => ({ at: a.at, d: run[nodes.indexOf(a.id)] })).sort((p, q) => p.d - q.d), p = known[0], q = known[known.length - 1];
        if (known.length > 1 && q.d - p.d > 5) { const k = (q.at - p.at) / (q.d - p.d); a0 = p.at - p.d * k; a1 = a0 + len * k; }
        else if (p) a0 = a1 = p.at;
      }
      const cuts = a1 > a0 ? [...new Set([...rules.flags, ...rules.level].flatMap((r) => r.between ?? []))].filter((c) => c > a0 + 1e-4 && c < a1 - 1e-4).map((c) => ((c - a0) / (a1 - a0)) * len).sort((p, q) => p - q) : [];
      let from = 0, fromD = 0;
      for (const c of [...cuts, len]) {
        const mid = a0 + (a1 - a0) * ((fromD + c) / 2 / (len || 1));
        // (to the line's own next point, or a new one at the cut)
        let to = from;
        while (to < g.length - 1 && run[to] < c - 0.3) to++;
        if (to < g.length - 1 && Math.abs(run[to] - c) > 0.6 && to > 0) {
          const f = (c - run[to - 1]) / (run[to] - run[to - 1] || 1), p = g[to - 1], q = g[to];
          g.splice(to, 0, { lat: p.lat + (q.lat - p.lat) * f, lon: p.lon + (q.lon - p.lon) * f }); nodes.splice(to, 0, node++); run.splice(to, 0, c);
        }
        if (to > from) {
          const tags = streetTags(l.f, mid, rules), geometry = g.slice(from, to + 1);
          if (tags && inBox(geometry)) elements.push({ type: 'way', id: spare++, nodes: nodes.slice(from, to + 1), geometry, tags });
        }
        from = to; fromD = c;
      }
    }
  }

  // ---- names for the signs, the surest first
  const signs: { sure: number; e: OsmElement }[] = [], named = new Set<string>();
  await layers(src.shops, (layer, fs, ext, at) => {
    if (layer !== 'place') return;
    for (const f of fs) {
      const p = f.geom[0]?.[0];
      if (f.type !== 1 || !p || p[0] < 0 || p[1] < 0 || p[0] >= ext || p[1] >= ext) continue;
      const q = at(p);
      if (!inBox([q])) continue;
      const tags = shopTags(f), key = tags && `${tags.name.toLowerCase()} ${q.lat.toFixed(3)} ${q.lon.toFixed(3)}`;
      if (!tags || named.has(key!)) continue;
      named.add(key!);
      signs.push({ sure: Number(f.tags.confidence), e: { type: 'node', id: 0, lat: q.lat, lon: q.lon, tags } });
    }
  });
  signs.sort((p, q) => q.sure - p.sure);
  for (const s of signs.slice(0, MOST_SHOPS)) { s.e.id = spare++; elements.push(s.e); }
  return { elements, fromTiles: true };
}
