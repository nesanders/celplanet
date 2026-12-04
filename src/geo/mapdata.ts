// OpenStreetMap elements -> a compact model of one square mile in local metres:
// buildings, roads and paths, water, land cover, trees and points of interest.

import type { OsmData, OsmWay, OsmRel } from './overpass';
import { Proj } from './project';
import { Pts, assembleRings, clipRing, clipLine, ringArea, orient, simplifyRing, bounds, lineLength, pointInRing } from './geom';

export interface Building {
  id: number;
  outer: Pts; holes: Pts[];
  /** height of the roof above the building's base, and of the underside for raised parts */
  height: number; minHeight: number;
  /** whether height came from the map or was estimated */
  tagged: boolean;
  kind: string;
  area: number;
  name?: string;
  colour?: string;
}

export type RoadClass =
  | 'motorway' | 'trunk' | 'primary' | 'secondary' | 'tertiary' | 'unclassified' | 'residential' | 'living_street' | 'service'
  | 'pedestrian' | 'footway' | 'path' | 'cycleway' | 'steps' | 'track';

export interface Road {
  id: number;
  pts: Pts;
  /** OSM node id at each point (0 where the line was clipped) */
  nodes: number[];
  cls: RoadClass;
  width: number;
  lanes: number;
  /** 1: one way along the points, -1: against them */
  oneway: 0 | 1 | -1;
  bridge: boolean;
  layer: number;
  car: boolean;
  foot: boolean;
  name?: string;
  sidewalk: boolean;
}

export type AreaKind = 'park' | 'grass' | 'wood' | 'water' | 'sand' | 'parking' | 'plaza' | 'pitch' | 'industrial' | 'school' | 'farmland' | 'railway' | 'rock' | 'snow' | 'scrub' | 'wetland';
export interface Area { kind: AreaKind; outer: Pts; holes: Pts[]; name?: string }

export interface Waterline { pts: Pts; width: number }
export interface Railway { pts: Pts; bridge: boolean; layer: number; tunnel: boolean; kind: string }

export type PoiKind = 'shop' | 'food' | 'amenity' | 'tree' | 'lamp' | 'signals' | 'crossing' | 'bus' | 'station' | 'tourism' | 'office';
export interface Poi { x: number; z: number; kind: PoiKind; name?: string }

export interface Barrier { pts: Pts; kind: string }

export interface MapData {
  proj: Proj;
  half: number;
  buildings: Building[];
  roads: Road[];
  areas: Area[];
  waterlines: Waterline[];
  railways: Railway[];
  pois: Poi[];
  barriers: Barrier[];
  /** a nearby place name for the HUD */
  label: string;
}

const CAR: Record<string, RoadClass> = {
  motorway: 'motorway', motorway_link: 'motorway', trunk: 'trunk', trunk_link: 'trunk', primary: 'primary', primary_link: 'primary',
  secondary: 'secondary', secondary_link: 'secondary', tertiary: 'tertiary', tertiary_link: 'tertiary', unclassified: 'unclassified',
  residential: 'residential', living_street: 'living_street', service: 'service', road: 'unclassified', busway: 'service',
};
const FOOT: Record<string, RoadClass> = {
  pedestrian: 'pedestrian', footway: 'footway', path: 'path', cycleway: 'cycleway', steps: 'steps', track: 'track', bridleway: 'path',
};
export const ROAD_WIDTH: Record<RoadClass, number> = {
  motorway: 15, trunk: 13, primary: 12, secondary: 10, tertiary: 8.5, unclassified: 7, residential: 6.5, living_street: 5.5, service: 4.5,
  pedestrian: 6, footway: 2.6, path: 2.2, cycleway: 2.5, steps: 3, track: 3,
};
const LANES: Partial<Record<RoadClass, number>> = { motorway: 4, trunk: 4, primary: 4, secondary: 2, tertiary: 2 };

const num = (s: string | undefined) => {
  if (!s) return NaN;
  const m = /-?\d+(\.\d+)?/.exec(s.replace(',', '.'));
  if (!m) return NaN;
  let v = parseFloat(m[0]);
  if (/ft|'/.test(s)) v *= 0.3048;
  return v;
};

function areaKind(t: Record<string, string>): AreaKind | null {
  const n = t.natural, lu = t.landuse, le = t.leisure, am = t.amenity;
  if (n === 'water' || t.water || lu === 'reservoir' || lu === 'basin' || t.waterway === 'riverbank' || t.waterway === 'dock' || am === 'fountain') return 'water';
  if (n === 'glacier') return 'snow';
  if (n === 'wood' || lu === 'forest') return 'wood';
  if (n === 'scrub' || n === 'heath' || n === 'fell' || n === 'tundra') return 'scrub';
  if (n === 'wetland' || n === 'mud') return 'wetland';
  if (n === 'bare_rock' || n === 'scree' || n === 'shingle' || n === 'rock' || n === 'cliff' || n === 'stone' || lu === 'quarry') return 'rock';
  if (n === 'beach' || n === 'sand' || n === 'dune') return 'sand';
  if (le === 'park' || le === 'garden' || le === 'playground' || le === 'dog_park' || lu === 'recreation_ground' || lu === 'village_green' || le === 'golf_course' || lu === 'cemetery') return 'park';
  if (lu === 'grass' || n === 'grassland' || lu === 'meadow' || lu === 'allotments' || lu === 'orchard' || lu === 'vineyard' || lu === 'greenfield') return 'grass';
  if (lu === 'farmland' || lu === 'farmyard') return 'farmland';
  if (le === 'pitch' || le === 'track' || le === 'stadium' || le === 'sports_centre') return 'pitch';
  if (am === 'parking' || lu === 'garages') return 'parking';
  if (t.place === 'square' || (t.highway === 'pedestrian' && (t.area === 'yes' || t.type === 'multipolygon'))) return 'plaza';
  if (am === 'school' || am === 'university' || am === 'college' || lu === 'education') return 'school';
  if (lu === 'industrial' || lu === 'construction' || lu === 'brownfield' || lu === 'port') return 'industrial';
  if (lu === 'railway') return 'railway';
  return null;
}

function poiKind(t: Record<string, string>): PoiKind | null {
  if (t.natural === 'tree') return 'tree';
  if (t.highway === 'street_lamp') return 'lamp';
  if (t.highway === 'traffic_signals') return 'signals';
  if (t.highway === 'crossing') return 'crossing';
  if (t.highway === 'bus_stop') return 'bus';
  if (t.railway || t.public_transport === 'station') return 'station';
  if (t.amenity && /^(restaurant|cafe|fast_food|bar|pub|food_court|ice_cream|biergarten)$/.test(t.amenity)) return 'food';
  if (t.shop) return 'shop';
  if (t.tourism) return 'tourism';
  if (t.office) return 'office';
  if (t.amenity) return 'amenity';
  return null;
}

export function parseOsm(osm: OsmData, lat: number, lon: number, half: number): MapData {
  const proj = new Proj(lat, lon);
  const geomPts = (g: ({ lat: number; lon: number } | null)[] | undefined): Pts => {
    const out: Pts = [];
    for (const p of g ?? []) if (p) out.push(proj.x(p.lon), proj.z(p.lat));
    return out;
  };
  const md: MapData = { proj, half, buildings: [], roads: [], areas: [], waterlines: [], railways: [], pois: [], barriers: [], label: '' };
  const closed = (p: Pts) => p.length >= 8 && Math.abs(p[0] - p[p.length - 2]) < 0.01 && Math.abs(p[1] - p[p.length - 1]) < 0.01;
  const placeCounts = new Map<string, number>();

  const addPolygon = (t: Record<string, string>, outers: Pts[], inners: Pts[], id: number) => {
    for (let outer of outers) {
      outer = simplifyRing(outer);
      // inner rings that sit inside this outer ring
      const b = bounds(outer);
      const holes = inners.filter((h) => { const hb = bounds(h); return hb.minX >= b.minX && hb.maxX <= b.maxX && hb.minZ >= b.minZ && hb.maxZ <= b.maxZ; });
      const co = clipRing(outer, half);
      if (co.length < 6 || Math.abs(ringArea(co)) < 1) continue;
      const ch = holes.map((h) => clipRing(simplifyRing(h), half)).filter((h) => h.length >= 6).map((h) => orient(h, false));
      const ring = orient(co, true);
      if (t.building && t.building !== 'no' && !t['building:part'] && t.building !== 'roof' && t.location !== 'underground' && !(num(t.layer) < 0)) {
        const levels = num(t['building:levels']);
        const minLevel = num(t['building:min_level']);
        let height = num(t.height);
        const tagged = isFinite(height) || isFinite(levels);
        if (!isFinite(height) && isFinite(levels)) height = levels * 3.2 + (t['roof:levels'] ? num(t['roof:levels']) * 2 : 0.8);
        let minHeight = num(t.min_height);
        if (!isFinite(minHeight) && isFinite(minLevel)) minHeight = minLevel * 3.2;
        md.buildings.push({
          id, outer: ring, holes: ch, height: isFinite(height) ? Math.max(2.5, Math.min(height, 400)) : NaN, minHeight: isFinite(minHeight) ? minHeight : 0,
          tagged, kind: t.building, area: Math.abs(ringArea(ring)), name: t.name, colour: t['building:colour'],
        });
        continue;
      }
      const k = areaKind(t);
      if (k) md.areas.push({ kind: k, outer: ring, holes: ch, name: t.name });
    }
  };

  for (const e of osm.elements) {
    const t = e.tags ?? {};
    if (e.type === 'node') {
      const k = poiKind(t);
      const x = proj.x(e.lon), z = proj.z(e.lat);
      if (k && Math.abs(x) <= half && Math.abs(z) <= half) md.pois.push({ x, z, kind: k, name: t.name });
      if (k === 'station' && t.name) placeCounts.set(t.name, (placeCounts.get(t.name) ?? 0) + 5);
      continue;
    }
    if (e.type === 'relation') {
      const r = e as OsmRel;
      const outers = assembleRings(r.members.filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => geomPts(m.geometry)));
      const inners = assembleRings(r.members.filter((m) => m.type === 'way' && m.role === 'inner').map((m) => geomPts(m.geometry)));
      addPolygon(t, outers, inners, r.id);
      continue;
    }
    const w = e as OsmWay;
    const pts = geomPts(w.geometry);
    if (pts.length < 4) continue;
    const hw = t.highway;
    if (hw && (CAR[hw] || FOOT[hw]) && t.area !== 'yes') {
      if (t.tunnel === 'yes' || t.tunnel === 'building_passage' || t.location === 'underground' || t.indoor === 'yes' || t.level?.startsWith('-') || num(t.layer) < 0) continue;
      if (t.access === 'private' && hw === 'service') continue;
      const cls = (CAR[hw] ?? FOOT[hw])!;
      const car = !!CAR[hw] && t.service !== 'parking_aisle' && t.access !== 'no' && t.motor_vehicle !== 'no';
      const lanes = num(t.lanes);
      let width = num(t.width);
      if (!isFinite(width)) width = isFinite(lanes) && car ? Math.max(ROAD_WIDTH[cls] * 0.6, lanes * 3.3) : ROAD_WIDTH[cls];
      if (t.service === 'parking_aisle' || t.service === 'driveway') width = Math.min(width, 4);
      const ow = t.oneway === 'yes' || t.oneway === '1' || t.junction === 'roundabout' || hw === 'motorway' || hw === 'motorway_link' ? 1 : t.oneway === '-1' ? -1 : 0;
      const bridge = !!t.bridge && t.bridge !== 'no';
      const layer = isFinite(num(t.layer)) ? num(t.layer) : bridge ? 1 : 0;
      const nodes = w.nodes ?? [];
      for (const piece of clipLine(pts, half + 30)) {
        if (lineLength(piece.pts) < 0.5) continue;
        md.roads.push({
          id: w.id, pts: piece.pts, nodes: piece.src.map((s) => (s >= 0 ? nodes[s] ?? 0 : 0)), cls, width: Math.min(width, 40),
          lanes: isFinite(lanes) ? lanes : LANES[cls] ?? (car ? 2 : 0), oneway: ow, bridge, layer, car, foot: !car || !/motorway|trunk/.test(cls) && t.foot !== 'no',
          name: t.name, sidewalk: car && !/motorway|trunk|service/.test(cls) && t.sidewalk !== 'no' && t.sidewalk !== 'none',
        });
        if (t.name && car) placeCounts.set(t.name, (placeCounts.get(t.name) ?? 0) + (cls === 'primary' || cls === 'trunk' ? 2 : 1));
      }
      continue;
    }
    if (t.railway && /^(rail|light_rail|subway|tram|narrow_gauge|monorail)$/.test(t.railway)) {
      const tunnel = t.tunnel === 'yes' || num(t.layer) < 0 || t.railway === 'subway' && t.bridge !== 'yes';
      if (tunnel) continue;
      for (const piece of clipLine(pts, half + 30)) md.railways.push({ pts: piece.pts, bridge: !!t.bridge && t.bridge !== 'no', layer: num(t.layer) || (t.bridge ? 1 : 0), tunnel, kind: t.railway });
      continue;
    }
    if (t.waterway && /^(river|canal|stream)$/.test(t.waterway) && t.tunnel !== 'yes' && t.tunnel !== 'culvert') {
      const width = num(t.width) || (t.waterway === 'river' ? 14 : t.waterway === 'canal' ? 9 : 2.5);
      for (const piece of clipLine(pts, half + 30)) md.waterlines.push({ pts: piece.pts, width });
      continue;
    }
    if (t.barrier && !closed(pts)) {
      for (const piece of clipLine(pts, half)) md.barriers.push({ pts: piece.pts, kind: t.barrier });
      continue;
    }
    if (closed(pts)) addPolygon(t, [pts.slice(0, -2)], [], w.id);
  }

  let best = '', bestN = 0;
  for (const [k, v] of placeCounts) if (v > bestN) { best = k; bestN = v; }
  md.label = best;
  dedupeBuildings(md);
  return md;
}

/**
 * The same building is sometimes mapped twice (a way and a multipolygon, an import over a hand-drawn
 * outline, or a vector-tile edge). Two copies get two different facades on the same plane, which
 * flicker through each other, so of any two footprints that mostly cover each other keep one: the
 * one with real height data, else the taller.
 */
function dedupeBuildings(md: MapData) {
  const bs = md.buildings;
  const bb = bs.map((b) => bounds(b.outer));
  const order = bs.map((_, i) => i).sort((a, b) => bb[a].minX - bb[b].minX);
  const gone = new Set<number>();
  // share of a's footprint inside b, sampled on a grid of ~200 points
  const cover = (a: number, b: number) => {
    const A = bb[a], st = Math.max(0.4, Math.sqrt(((A.maxX - A.minX) * (A.maxZ - A.minZ)) / 200));
    let n = 0, k = 0;
    for (let x = A.minX + st / 2; x < A.maxX; x += st) for (let z = A.minZ + st / 2; z < A.maxZ; z += st) {
      if (!pointInRing(x, z, bs[a].outer)) continue;
      n++;
      if (pointInRing(x, z, bs[b].outer)) k++;
    }
    return n ? k / n : 0;
  };
  const score = (i: number) => (bs[i].tagged ? 1e6 : 0) + (isFinite(bs[i].height) ? bs[i].height : 0) + bs[i].area * 1e-3;
  for (let oi = 0; oi < order.length; oi++) {
    const a = order[oi];
    if (gone.has(a)) continue;
    for (let oj = oi + 1; oj < order.length; oj++) {
      const b = order[oj];
      if (bb[b].minX > bb[a].maxX) break;
      if (gone.has(b) || bb[b].maxZ < bb[a].minZ || bb[b].minZ > bb[a].maxZ) continue;
      const ra = bs[a].area / bs[b].area;
      if (ra < 0.6 || ra > 1.67) continue;
      if (cover(a, b) < 0.8 || cover(b, a) < 0.8) continue;
      const drop = score(a) >= score(b) ? b : a;
      gone.add(drop);
      if (drop === a) break;
    }
  }
  if (gone.size) md.buildings = bs.filter((_, i) => !gone.has(i));
}
