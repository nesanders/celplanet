// Last-resort map source: OpenStreetMap data as pre-built vector tiles (OpenMapTiles schema, served
// by OpenFreeMap from a CDN). Used when the live servers and the quick map (overture.ts) both fail. The tiles carry less than
// a live query (no trees, lamps or crossings, simplified shapes), so they are converted into the
// same element format Overpass returns and the rest of the game doesn't need to know.

import type { OsmData, OsmElement } from './overpass';
import { Proj } from './project';

const TILEJSON = 'https://tiles.openfreemap.org/planet';
const Z = 14;

// ---------------------------------------------------------------------------
// Minimal Mapbox Vector Tile (protobuf) decoder
// ---------------------------------------------------------------------------

type Val = string | number | boolean;
export interface Feature { type: number; tags: Record<string, Val>; geom: number[][][] }
interface Layer { name: string; extent: number; features: Feature[] }

class Pbf {
  pos = 0;
  constructor(public buf: Uint8Array, public end = buf.length) {}
  varint(): number {
    let v = 0, shift = 0, b: number;
    do { b = this.buf[this.pos++]; v += (b & 0x7f) * 2 ** shift; shift += 7; } while (b & 0x80);
    return v;
  }
  svarint() { const v = this.varint(); return v % 2 === 1 ? (v + 1) / -2 : v / 2; }
  bytes() { const n = this.varint(); const s = this.buf.subarray(this.pos, this.pos + n); this.pos += n; return s; }
  sub() { const n = this.varint(); const p = new Pbf(this.buf, this.pos + n); p.pos = this.pos; this.pos += n; return p; }
  skip(wire: number) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) { const n = this.varint(); this.pos += n; }
    else if (wire === 5) this.pos += 4;
    else throw new Error('bad wire type');
  }
  packed(): number[] { const p = this.sub(); const out: number[] = []; while (p.pos < p.end) out.push(p.varint()); return out; }
}

const utf8 = new TextDecoder();

function readValue(p: Pbf): Val {
  let v: Val = '';
  while (p.pos < p.end) {
    const key = p.varint(), f = key >> 3, w = key & 7;
    if (f === 1) v = utf8.decode(p.bytes());
    else if (f === 2) { v = new DataView(p.buf.buffer, p.buf.byteOffset + p.pos, 4).getFloat32(0, true); p.pos += 4; }
    else if (f === 3) { v = new DataView(p.buf.buffer, p.buf.byteOffset + p.pos, 8).getFloat64(0, true); p.pos += 8; }
    else if (f === 4 || f === 5) v = p.varint();
    else if (f === 6) v = p.svarint();
    else if (f === 7) v = p.varint() !== 0;
    else p.skip(w);
  }
  return v;
}

/** Command-encoded geometry into rings / lines / points, in tile units. */
function readGeom(cmds: number[]): number[][][] {
  const parts: number[][][] = [];
  let x = 0, y = 0, cur: number[][] | null = null, i = 0;
  while (i < cmds.length) {
    const c = cmds[i++], id = c & 7, n = c >> 3;
    if (id === 1 || id === 2) {
      for (let k = 0; k < n; k++) {
        const dx = cmds[i++], dy = cmds[i++];
        x += (dx >> 1) ^ -(dx & 1); y += (dy >> 1) ^ -(dy & 1);
        if (id === 1) { cur = []; parts.push(cur); }
        cur!.push([x, y]);
      }
    } else if (id === 7 && cur && cur.length) cur.push([cur[0][0], cur[0][1]]);
  }
  return parts;
}

/** every layer, or one (`only`), of which the features whose tags pass `want`; `keep`: only the tags with these names */
export function decodeTile(buf: Uint8Array, only?: string, want?: (t: Record<string, Val>) => boolean, keep?: Set<string>): Layer[] {
  const p = new Pbf(buf);
  const layers: Layer[] = [];
  while (p.pos < p.end) {
    const key = p.varint();
    if (key >> 3 !== 3) { p.skip(key & 7); continue; }
    const l = p.sub();
    let name = '', extent = 4096;
    const keys: string[] = [], at: number[] = [], vals: Val[] = [], raw: { type: number; tags: number[]; geom: number[] }[] = [];
    while (l.pos < l.end) {
      const k = l.varint(), f = k >> 3;
      if (f === 1) { name = utf8.decode(l.bytes()); if (only !== undefined && name !== only) break; }
      else if (f === 3) keys.push(utf8.decode(l.bytes()));
      else if (f === 4) { at.push(l.pos); l.skip(2); } // (read when something has it: many are whole lists nobody asks for)
      else if (f === 5) extent = l.varint();
      else if (f === 2) {
        const fp = l.sub();
        const ft = { type: 0, tags: [] as number[], geom: [] as number[] };
        while (fp.pos < fp.end) {
          const fk = fp.varint(), ff = fk >> 3;
          if (ff === 2) ft.tags = fp.packed();
          else if (ff === 3) ft.type = fp.varint();
          else if (ff === 4) ft.geom = fp.packed();
          else fp.skip(fk & 7);
        }
        raw.push(ft);
      } else l.skip(k & 7);
    }
    if (only !== undefined && name !== only) continue;
    const features: Feature[] = [];
    for (const r of raw) {
      const tags: Record<string, Val> = {};
      for (let i = 0; i + 1 < r.tags.length; i += 2) {
        const key = keys[r.tags[i]], v = r.tags[i + 1];
        if (keep && !keep.has(key)) continue;
        if (vals[v] === undefined && v < at.length) { l.pos = at[v]; vals[v] = readValue(l.sub()); }
        tags[key] = vals[v];
      }
      // (the outlines are most of the work: only of what's wanted)
      if (!want || want(tags)) features.push({ type: r.type, tags, geom: readGeom(r.geom) });
    }
    layers.push({ name, extent, features });
  }
  return layers;
}

// ---------------------------------------------------------------------------
// OpenMapTiles features -> Overpass-style elements
// ---------------------------------------------------------------------------

const ROAD: Record<string, string> = {
  motorway: 'motorway', trunk: 'trunk', primary: 'primary', secondary: 'secondary', tertiary: 'tertiary',
  minor: 'residential', service: 'service', track: 'track', busway: 'service', raceway: 'service',
};
const PATH: Record<string, string> = { footway: 'footway', cycleway: 'cycleway', steps: 'steps', pedestrian: 'pedestrian', path: 'footway', bridleway: 'bridleway', corridor: 'footway', platform: 'platform' };
const RAIL = new Set(['rail', 'light_rail', 'subway', 'tram', 'narrow_gauge', 'monorail']);

function tagsFor(layer: string, t: Record<string, Val>, type: number): Record<string, string> | null {
  const cls = String(t.class ?? ''), sub = String(t.subclass ?? '');
  const out: Record<string, string> = {};
  const name = t['name:latin'] ?? t.name;
  if (name) out.name = String(t.name ?? name);
  switch (layer) {
    case 'building': {
      if (type !== 3 || t.hide_3d) return null;
      out.building = 'yes';
      if (typeof t.render_height === 'number') out.height = String(t.render_height);
      if (typeof t.render_min_height === 'number' && t.render_min_height > 0) out.min_height = String(t.render_min_height);
      if (t.colour) out['building:colour'] = String(t.colour);
      return out;
    }
    case 'transportation': {
      if (cls === 'path') out.highway = PATH[sub] ?? 'footway';
      else if (cls === 'rail' || cls === 'transit') { if (!RAIL.has(sub)) return null; out.railway = sub; }
      else if (ROAD[cls]) out.highway = ROAD[cls];
      else return null;
      if (type === 3) { if (out.highway !== 'pedestrian' && out.highway !== 'footway') return null; out.area = 'yes'; }
      if (t.brunnel === 'bridge') out.bridge = 'yes';
      if (t.brunnel === 'tunnel') out.tunnel = 'yes';
      if (typeof t.layer === 'number') out.layer = String(t.layer);
      if (t.oneway === 1 || t.oneway === -1) out.oneway = 'yes';
      if (t.service) out.service = String(t.service);
      if (t.access === 'no') out.access = 'no';
      return out;
    }
    case 'water': if (type !== 3) return null; out.natural = 'water'; return out;
    case 'waterway': if (type !== 2) return null; out.waterway = cls === 'canal' || cls === 'river' || cls === 'drain' || cls === 'ditch' ? cls : 'stream'; return out;
    case 'landcover': {
      if (type !== 3) return null;
      if (cls === 'wood') out.natural = 'wood';
      else if (cls === 'sand') out.natural = 'sand';
      else if (cls === 'wetland') out.natural = 'wetland';
      else if (cls === 'rock') out.natural = 'bare_rock';
      else if (cls === 'ice') out.natural = 'glacier';
      else if (cls === 'farmland') out.landuse = 'farmland';
      else if (cls === 'grass') { if (sub === 'park' || sub === 'garden') out.leisure = sub; else out.landuse = 'grass'; }
      else return null;
      return out;
    }
    case 'landuse': {
      if (type !== 3) return null;
      if (/^(school|university|college|kindergarten|hospital)$/.test(cls)) out.amenity = cls;
      else if (/^(pitch|playground|stadium|track|theme_park|zoo)$/.test(cls)) { out.leisure = cls === 'zoo' || cls === 'theme_park' ? 'park' : cls; if (cls === 'theme_park') out.tourism = 'theme_park'; }
      else if (/^(residential|commercial|industrial|retail|railway|cemetery|military|garages|quarry)$/.test(cls)) out.landuse = cls;
      else return null;
      return out;
    }
    // the park layer also holds national parks and nature reserves: those are protected land, not lawns
    case 'park': if (type !== 3 || (cls && cls !== 'park')) return null; out.leisure = 'park'; return out;
    case 'poi': {
      if (type !== 1) return null;
      if (cls === 'shop' || /^(grocery|clothing_store|alcohol_shop|bakery|butcher|shoes|jewelry|hairdresser)$/.test(cls)) out.shop = sub || 'yes';
      else if (cls === 'lodging') out.tourism = sub || 'hotel';
      else if (cls === 'railway' && sub === 'station') out.railway = 'station';
      else if (cls === 'bus') out.highway = 'bus_stop';
      else out.amenity = sub || cls;
      return out;
    }
    default: return null;
  }
}

export const tileOf = (lat: number, lon: number) => {
  const n = 2 ** Z;
  return { x: ((lon + 180) / 360) * n, y: ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n };
};

/** Clip a polyline to [0, e] x [0, e] (tile coordinates), returning the pieces inside. */
export function clipLine(pts: number[][], e: number): number[][][] {
  const out: number[][][] = [];
  let cur: number[][] = [];
  const inside = (p: number[]) => p[0] >= 0 && p[0] <= e && p[1] >= 0 && p[1] <= e;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    // Liang-Barsky
    let t0 = 0, t1 = 1;
    const dx = bx - ax, dy = by - ay;
    let ok = true;
    for (const [p, q] of [[-dx, ax], [dx, e - ax], [-dy, ay], [dy, e - ay]]) {
      if (p === 0) { if (q < 0) { ok = false; break; } continue; }
      const r = q / p;
      if (p < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; }
    }
    if (!ok) { if (cur.length > 1) out.push(cur); cur = []; continue; }
    const s = [ax + dx * t0, ay + dy * t0], f = [ax + dx * t1, ay + dy * t1];
    if (!cur.length) cur.push(s);
    cur.push(f);
    if (t1 < 1 || !inside([bx, by])) { if (cur.length > 1) out.push(cur); cur = []; }
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

/** Sutherland-Hodgman: a closed ring cut to the square 0..e (returned closed, or empty) */
export function clipSquare(ring: number[][], e: number): number[][] {
  let pts = ring.slice(0, -1);
  const edges: [(p: number[]) => boolean, (a: number[], b: number[]) => number[]][] = [];
  const at = (k: 0 | 1, v: number) => (a: number[], b: number[]) => { const t = (v - a[k]) / (b[k] - a[k]); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
  edges.push([(p) => p[0] >= 0, at(0, 0)], [(p) => p[0] <= e, at(0, e)], [(p) => p[1] >= 0, at(1, 0)], [(p) => p[1] <= e, at(1, e)]);
  for (const [inside, cut] of edges) {
    if (!pts.length) break;
    const out: number[][] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[i];
      if (inside(b)) { if (!inside(a)) out.push(cut(a, b)); out.push(b); } else if (inside(a)) out.push(cut(a, b));
    }
    pts = out;
  }
  return pts.length >= 3 ? [...pts, pts[0]] : [];
}

export const ringArea = (r: number[][]) => { let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return a / 2; };

export async function fetchVectorOsm(lat: number, lon: number, halfMetres: number, status: (m: string) => void, signal?: AbortSignal): Promise<OsmData> {
  status('loading the map from vector tiles…');
  const tj = (await (await fetch(TILEJSON, { signal })).json()) as { tiles: string[] };
  const tmpl = tj.tiles[0];
  const b = new Proj(lat, lon).bbox(halfMetres);
  const t0 = tileOf(b.n, b.w), t1 = tileOf(b.s, b.e);
  const tiles: [number, number][] = [];
  for (let ty = Math.floor(t0.y); ty <= Math.floor(t1.y); ty++) for (let tx = Math.floor(t0.x); tx <= Math.floor(t1.x); tx++) tiles.push([tx, ty]);
  const bufs = await Promise.all(tiles.map(async ([tx, ty]) => {
    const r = await fetch(tmpl.replace('{z}', String(Z)).replace('{x}', String(((tx % 2 ** Z) + 2 ** Z) % 2 ** Z)).replace('{y}', String(ty)), { signal });
    if (!r.ok) throw new Error(`vector tile HTTP ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  }));
  const n = 2 ** Z;
  const elements: OsmElement[] = [];
  let nextId = 1;
  // shared vertices (road junctions) get the same node id, so traffic can find the network
  const nodeIds = new Map<string, number>();
  const nodeId = (la: number, lo: number) => {
    const k = `${Math.round(la * 2e5)},${Math.round(lo * 2e5)}`;
    let id = nodeIds.get(k);
    if (id === undefined) { id = nodeIds.size + 1; nodeIds.set(k, id); }
    return id;
  };
  tiles.forEach(([tx, ty], ti) => {
    for (const layer of decodeTile(bufs[ti])) {
      const e = layer.extent;
      const ll = (p: number[]) => {
        const lo = ((tx + p[0] / e) / n) * 360 - 180;
        const la = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + p[1] / e)) / n))) * 180) / Math.PI;
        return { lat: la, lon: lo };
      };
      for (const f of layer.features) {
        const tags = tagsFor(layer.name, f.tags, f.type);
        if (!tags) continue;
        if (f.type === 1) {
          for (const part of f.geom) for (const p of part) {
            if (p[0] < 0 || p[1] < 0 || p[0] >= e || p[1] >= e) continue;
            const q = ll(p);
            elements.push({ type: 'node', id: nextId++, lat: q.lat, lon: q.lon, tags });
          }
        } else if (f.type === 2) {
          // lines are cut at the tile's own edge, so neighbouring tiles join without overlaps
          for (const part of f.geom) for (const piece of clipLine(part, e)) {
            // one-way streets drawn against the traffic flow are turned around
            if (f.tags.oneway === -1) piece.reverse();
            const geometry = piece.map(ll);
            elements.push({ type: 'way', id: nextId++, nodes: geometry.map((q) => nodeId(q.lat, q.lon)), geometry, tags });
          }
        } else if (f.type === 3) {
          // polygons: an outer ring (positive area) followed by its holes
          const polys: number[][][][] = [];
          for (const ring of f.geom) {
            if (ring.length < 4) continue;
            if (ringArea(ring) > 0 || !polys.length) polys.push([ring]); else polys[polys.length - 1].push(ring);
          }
          for (let [outer, ...holes] of polys) {
            if (tags.building) {
              // tiles overlap a little at the edges, so a building across a tile edge comes in twice:
              // cut each copy at the tile's own edge and the halves meet instead of overlapping
              outer = clipSquare(outer, e);
              if (outer.length < 4) continue;
              holes = holes.map((h) => clipSquare(h, e)).filter((h) => h.length >= 4);
            }
            if (!holes.length) elements.push({ type: 'way', id: nextId++, geometry: outer.map(ll), tags });
            else elements.push({
              type: 'relation', id: nextId++, tags: { ...tags, type: 'multipolygon' },
              members: [{ type: 'way', ref: 0, role: 'outer', geometry: outer.map(ll) }, ...holes.map((h) => ({ type: 'way', ref: 0, role: 'inner', geometry: h.map(ll) }))],
            });
          }
        }
      }
    }
  });
  return { elements, fromTiles: true };
}
