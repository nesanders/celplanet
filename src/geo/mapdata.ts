// OpenStreetMap elements -> a compact model of one square mile in local metres:
// buildings, roads and paths, water, land cover, trees and points of interest.

import { featOf, makeFeat, settleFeats, skiing, type Feat } from './features';
import { homeHand, isRuin, oldWall, ruinAt, ruinOf, settleRuins, type Hand, type Ruin, type Site } from './ruins';
import type { OsmData, OsmWay, OsmRel } from './overpass';
import { Proj } from './project';
import { Pts, assembleRings, clipRing, clipLine, ringArea, orient, simplifyRing, bounds, lineLength, pointInRing, ringCentroid, segDist, minRect } from './geom';
import { besideOf, clearOf, nearSeg, overlap, smoothRing } from './trim';
import { gearAt, gearKind, patchAt, settlePlay, type Gear, type Playground } from './playgrounds';
import type { PlayPaint } from '../world/playground';
import { settleVenues, venueOf, type Venue } from './venues';
import type { Ink } from '../world/venues/kit';
import { isControl, noAero, readAero, readAeroArea, settleAero, markAirside, type Aero, type Listed, type Strip } from './aero';
import { joinTrack, rideKind, settleParks, trackWay, type CoasterRun, type Park, type Ride, type SlideLine, type TrackWay } from './parks';

export interface Building {
  id: number;
  /** what the building itself is tagged as being for, when the map says (amenity=, shop=,
   *  tourism=, leisure=, healthcare=, office= on the outline): it picks the big rooms inside */
  inside?: string;
  outer: Pts; holes: Pts[];
  /** height of the roof above the building's base, and of the underside for raised parts */
  height: number; minHeight: number;
  /** whether height came from the map or was estimated */
  tagged: boolean;
  /** a stadium or arena building, and the sport it hosts when the map says */
  arena?: boolean; sport?: string;
  /** roof:shape, roof:colour, roof:height as mapped */
  roofShape?: string; roofColour?: string; roofHeight?: number;
  kind: string;
  area: number;
  name?: string;
  colour?: string;
  /** a monument, temple, museum, palace…: built in stone, dressed for show */
  landmark?: boolean;
  /** how a landmark is dressed, where the map says (otherwise the region decides) */
  lstyle?: LStyle;
  /** one piece of a building mapped in 3D (building:part): drawn instead of the outline it sits in */
  part?: boolean;
  /** a mass with no floors inside (a pyramid, an obelisk's base, a tomb, a canopy's fascia): no windows */
  solid?: boolean;
  /** whether a mapped height runs to the top of the roof (an explicit height tag, or levels with roof levels) */
  roofIncluded?: boolean;
  /** building:material / roof:material as mapped */
  material?: string; roofMaterial?: string;
  /** which way the ridge of a pitched roof runs, in radians on the map (roof:direction), or across the long side */
  ridge?: number; across?: boolean;
  /** the outline of an obelisk (drawn as one, unless it's mapped in parts) */
  obelisk?: boolean;
  /** not drawn by hand: traced from aerial photos (footprints.ts) */
  traced?: boolean;
  /** the whole thing is a statue */
  statue?: StatueTags & { bust: boolean };
  /** what it's for, where that changes how it's built: from its own tags, or the grounds or point it's in */
  use?: Use;
  /** building:architecture, lower case (art_deco, brutalist, ...) */
  arch?: string;
  /** the brand or operator (a petrol station's colours come from it) */
  brand?: string;
}

/** building uses that get their own look */
export type Use = 'church' | 'mosque' | 'school' | 'hospital' | 'fuel' | 'parking' | 'fire' | 'greenhouse' | 'market' | 'park';
function useOf(t: Record<string, string>): Use | undefined {
  const b = t.building ?? '', a = t.amenity ?? '', rel = t.religion ?? '';
  if (b === 'mosque' || (a === 'place_of_worship' && rel === 'muslim')) return 'mosque';
  if (/^(church|cathedral|chapel|basilica)$/.test(b) || (a === 'place_of_worship' && rel === 'christian')) return 'church';
  if (a === 'fuel') return 'fuel';
  if (b === 'fire_station' || a === 'fire_station') return 'fire';
  if (b === 'hospital' || a === 'hospital') return 'hospital';
  if (/^(school|kindergarten)$/.test(b) || /^(school|kindergarten)$/.test(a)) return 'school';
  if (b === 'parking' || (a === 'parking' && !!b) || t.parking === 'multi-storey') return 'parking';
  if (/^(greenhouse|glasshouse)$/.test(b)) return 'greenhouse';
  if (b === 'supermarket' || /^(supermarket|department_store|mall|hardware|doityourself|wholesale)$/.test(t.shop ?? '')) return 'market';
  return undefined;
}
/** grounds and points that say what the buildings on or around them are */
interface UseMark { use: Use; ring?: Pts; x: number; z: number; brand?: string }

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
  /** a lane for an airport's own trucks, painted with the apron (world/airport.ts) */
  airside?: boolean;
  /** closed to traffic for the session (road works, a moving truck in the way) */
  closed?: boolean;
  foot: boolean;
  name?: string;
  sidewalk: boolean;
  /** how it rolls, from surface= and smoothness= (see surfaceClass); undefined when the map doesn't say */
  surface?: SurfaceClass;
  /** lit=yes / lit=no, when tagged */
  lit?: boolean;
}

/**
 * How a surface skates: 1 fresh and smooth (asphalt, concrete), 2 paving (slabs, bricks: a light
 * hum), 3 cobbles (sett, cobblestone: a rattle that slows you), 4 loose (gravel, dirt, grass: you
 * barely roll). 0 is unknown and skates as it always has.
 */
export type SurfaceClass = 0 | 1 | 2 | 3 | 4;
export function surfaceClass(t: Record<string, string>): SurfaceClass {
  const s = t.surface ?? '', sm = t.smoothness ?? '';
  let k: SurfaceClass = 0;
  if (/^(asphalt|concrete|paved|concrete:plates|concrete:lanes|tartan|rubber|metal|acrylic|chipseal)$/.test(s)) k = 1;
  else if (/^(paving_stones|paving_stones:lanes|bricks|brick|stone|clay|wood|metal_grid|grass_paver:no)$/.test(s)) k = 2;
  else if (/^(sett|cobblestone|unhewn_cobblestone|cobblestone:flattened|cobblestones|pebblestone)$/.test(s)) k = 3;
  else if (/^(gravel|fine_gravel|compacted|dirt|ground|earth|mud|sand|grass|unpaved|woodchips|grass_paver|rock|shells|snow|ice)$/.test(s)) k = 4;
  // a smoothness tag overrides (bad asphalt rattles too; excellent setts are almost smooth)
  if (/^(excellent|good)$/.test(sm) && k !== 4) k = k === 3 ? 2 : 1;
  else if (/^(bad|very_bad)$/.test(sm) && k !== 4) k = 3;
  else if (/^(horrible|very_horrible|impassable)$/.test(sm)) k = 4;
  return k;
}

export type AreaKind = 'park' | 'grass' | 'wood' | 'water' | 'sand' | 'parking' | 'plaza' | 'pitch' | 'industrial' | 'school' | 'farmland' | 'railway' | 'rock' | 'snow' | 'scrub' | 'wetland';
export interface Area {
  kind: AreaKind; outer: Pts; holes: Pts[]; name?: string;
  /** pitches: what's played here (OSM sport=, may list several: soccer;athletics), and whether it's a stadium */
  sport?: string; stadium?: boolean;
  /** plazas and pedestrian areas: how it skates; woods: needle- or broad-leaved */
  surface?: SurfaceClass; leaf?: 'needle' | 'broad' | 'mixed';
  /** a beach, and not just sand */
  beach?: boolean;
  /** wetlands: marsh, reedbed, swamp, bog, mangrove… (OSM wetland=) */
  wet?: string;
  /** grass left to grow (natural=grassland, landuse=meadow), not a mown lawn */
  wild?: boolean;
}

/** street clutter something else asked for (cones round road works, a food truck's tables) */
export interface ClutterAsk { id: string; x: number; z: number; ang: number; onRoad?: boolean }

export interface Waterline { pts: Pts; width: number; kind: 'river' | 'canal' | 'stream' }
export interface Railway {
  pts: Pts; bridge: boolean; layer: number; tunnel: boolean; kind: string; name?: string;
  /** a siding, a yard or a crossover: not somewhere trains run through */
  siding?: boolean;
  /** station floor the tracks are on (level=2), when that's the only hint they're raised */
  level?: number;
  /** a bridge end that carries on up (onto another viaduct, or off the square) rather than coming down */
  upA?: boolean; upB?: boolean;
}

/** a statue as mapped: the height its feet are at, what it's of and made of, the way it faces (a bearing, radians) */
export interface StatueTags { min?: number; colour?: string; material?: string; dir?: number; words: (string | undefined)[] }

export type PoiKind = 'shop' | 'food' | 'amenity' | 'tree' | 'lamp' | 'signals' | 'crossing' | 'bus' | 'station' | 'tourism' | 'office';
export interface Poi {
  x: number; z: number; kind: PoiKind; name?: string;
  /** tourism=: hotel, museum, gallery… (tourism points keep `sub` for their amenity) */
  tour?: string;
  /** the specific tag value: bench, post_box, supermarket, fire_hydrant, artwork… */
  sub?: string;
  /** trees: needle- or broad-leaved, and evergreen or not, when mapped */
  leaf?: 'needle' | 'broad'; evergreen?: boolean;
  /** obelisks and monuments: their mapped height and base width, in metres */
  h?: number; w?: number;
  /** artworks: artwork_type (mural, statue, sculpture…) */
  art?: string;
  /** statues: what else the map says about them */
  fig?: StatueTags;
  /** shops and food: the chain (brand=, else operator=), for its colours */
  brand?: string;
  /** not on the map: put there to go with something that is */
  made?: boolean;
}

/** a named district (place=neighbourhood, suburb, quarter…), possibly outside the square */
export interface Place { x: number; z: number; name: string; kind: string }
/** a tall made thing: crane, water tower, chimney, lighthouse, tower, mast, windmill */
export interface Structure { x: number; z: number; kind: string; height: number; name?: string; sub?: string; outer?: Pts; radius: number; made?: boolean; /** built already, by venues/port.ts */ done?: boolean }
/** a mural mapped as a line along a wall */
export interface ArtLine { pts: Pts; art: string; name?: string }

export interface Barrier { pts: Pts; kind: string; /** what's left of an old wall (built by venues/ruins.ts), or a city's; `whole`: still standing (venues/castle.ts) */ old?: 'wall' | 'city'; whole?: boolean }

export interface MapData {
  proj: Proj;
  half: number;
  buildings: Building[];
  roads: Road[];
  areas: Area[];
  /** street clutter asked for by the city builder, placed first */
  extraClutter?: ClutterAsk[];
  waterlines: Waterline[];
  /** waterfalls, weirs and dams as the map has them */
  /** four-metre patches of bare rock face beside falling water: x, z of each corner */
  cliffInk?: number[];
  fallMarks?: { pts: Pts; kind: string; name?: string }[];
  /** ski runs, tanks, pylons, race tracks, golf courses and so on (features.ts); and whether it's a place to ski, under snow */
  feats: Feat[]; snow?: boolean;
  /** zoo enclosures, which animal in each and how many (venues/zoo.ts, for sim/fauna.ts) */
  pens?: { id: string; outer: Pts; holes: Pts[]; n: number }[];
  /** ruins, and the grounds of archaeological sites (ruins.ts); whose they'd be hereabouts */
  old: { ruins: Ruin[]; sites: Site[]; home: Hand };
  /** archaeological sites and graveyards: nothing traced from the air stands there */
  relics?: Pts[];
  /** the shoreline of the sea (natural=coastline), drawn with the land on its left */
  coast?: Pts[];
  railways: Railway[];
  pois: Poi[];
  /** ways on foot mapped through buildings at street level (arcades, covered passages) */
  passages?: Pts[];
  barriers: Barrier[];
  places: Place[];
  structures: Structure[];
  artLines: ArtLine[];
  /** amusement parks, and what's in them (or on a pier, or in a square) */
  parks: Park[]; coasters: CoasterRun[]; slides: SlideLine[]; rides: Ride[];
  /** playgrounds, and the equipment mapped in each; and what the ground's painter draws under it */
  playgrounds: Playground[]; playPaint?: PlayPaint;
  /** skateparks, courts, pools, building sites and so on; and what's painted on the ground for them */
  venues: Venue[]; venueInk?: Ink[];
  /** airports: runways (those in line with the square too), taxiways, stands and the rest */
  aero: Aero;
  /** a nearby place name for the HUD */
  label: string;
  /** the bus, trolleybus and tram routes through the square: how many of each, and who runs them ('operator|network') */
  transit?: { modes: Record<string, number>; operators: [string, number][] };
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

// masses with no floors inside: no windows on these
const SOLID = /^(pyramid|monument|tomb|mausoleum|obelisk|column|pillar|bunker|ruins|stupa|shrine|wall|dome|spire|chimney|roof|balcony|steps|base|plinth)$/;
const COMPASS: Record<string, number> = { N: 0, NNE: 22.5, NE: 45, ENE: 67.5, E: 90, ESE: 112.5, SE: 135, SSE: 157.5, S: 180, SSW: 202.5, SW: 225, WSW: 247.5, W: 270, WNW: 292.5, NW: 315, NNW: 337.5 };
/**
 * roof:direction (a bearing, or N/NE/…) is the way a roof slope faces, so the ridge runs square to
 * it. On the map +z is south: a bearing b points along (sin b, -cos b), and the ridge along (cos b, sin b),
 * which is the angle b itself.
 */
function compass(v: string | undefined) {
  if (!v) return undefined;
  const d = COMPASS[v.trim().toUpperCase()] ?? parseFloat(v);
  return isFinite(d) ? (d * Math.PI) / 180 : undefined;
}

/** free-standing monuments mapped as points: what to put up for one, or null */
function monument(t: Record<string, string>): string | null {
  if (t.man_made === 'obelisk' || t.memorial === 'obelisk') return 'obelisk';
  if (t.historic !== 'monument' && t.historic !== 'memorial') return null;
  if (t.building && t.building !== 'no') return null;
  const m = t.memorial ?? '';
  return m === 'statue' || t.monument === 'statue' ? 'statue' : m === 'bust' ? 'bust' : m === 'cross' ? 'cross' : m === 'column' ? 'column' : 'monument';
}

const isStatue = (t: Record<string, string>) => /^(statue|bust)$/.test(t.artwork_type ?? '') || t.man_made === 'statue' || t.building === 'statue' || t['building:part'] === 'statue'
  || /^(statue|bust)$/.test(t.memorial ?? '') || t.monument === 'statue' || t.historic === 'statue';
const isBust = (t: Record<string, string>) => t.artwork_type === 'bust' || t.memorial === 'bust';
function statueTags(t: Record<string, string>): StatueTags {
  const dir = compass(t.direction), min = num(t.min_height);
  return { min: isFinite(min) ? min : undefined, colour: t.colour ?? t['building:colour'], material: t.material ?? t['building:material'], dir,
    words: [t.statue, t.artwork_subject ?? t.subject, t['name:en'], t.name, t.alt_name, t.description?.slice(0, 160)].filter(Boolean) };
}

const num = (s: string | undefined) => {
  if (!s) return NaN;
  const m = /-?\d+(\.\d+)?/.exec(s.replace(',', '.'));
  if (!m) return NaN;
  let v = parseFloat(m[0]);
  if (/ft|'/.test(s)) v *= 0.3048;
  return v;
};

/** districts worth a title card when you skate into them */
const PLACE = /^(neighbourhood|suburb|quarter|borough|village|hamlet|city_block)$/;
/** made things tall enough to see across the square */
const STRUCT = /^(crane|water_tower|chimney|lighthouse|tower|mast|windmill)$/;
// towers only when they're the tall freestanding kind (bell towers belong to their church)
// a tall tower with no type is a mast of some kind; a stone one (a medieval town's defensive
// towers, a belfry, a clock tower) or one mapped as a building is left to the buildings
const structOk = (t: Record<string, string>) => t.man_made !== 'tower' || /^(communication|observation|lighting|radar|television|radio|cooling)$/.test(t['tower:type'] ?? '')
  || (num(t.height) > 25 && !t.building && !t.historic && !/^(defensive|watchtower|bell_tower|belfry|clock|church|minaret|fortification|siege|monument|tower_house)$/.test(t['tower:type'] ?? ''));
const STRUCT_H: Record<string, number> = { crane: 42, water_tower: 26, chimney: 45, lighthouse: 24, tower: 70, mast: 50, windmill: 16 };

function areaKind(t: Record<string, string>): AreaKind | null {
  const n = t.natural, lu = t.landuse, le = t.leisure, am = t.amenity;
  if (n === 'water' || t.water || lu === 'reservoir' || lu === 'basin' || t.waterway === 'riverbank' || t.waterway === 'dock' || am === 'fountain') return 'water';
  if (n === 'glacier') return 'snow';
  if (n === 'wood' || lu === 'forest') return 'wood';
  if (n === 'scrub' || n === 'heath' || n === 'fell' || n === 'tundra') return 'scrub';
  if (n === 'wetland' || n === 'mud') return 'wetland';
  if (n === 'bare_rock' || n === 'scree' || n === 'shingle' || n === 'rock' || n === 'cliff' || n === 'stone' || lu === 'quarry') return 'rock';
  if (n === 'beach' || n === 'sand' || n === 'dune') return 'sand';
  if (le === 'park' || le === 'garden' || le === 'playground' || le === 'dog_park' || lu === 'recreation_ground' || lu === 'village_green' || le === 'golf_course' || lu === 'cemetery' || am === 'grave_yard') return 'park';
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

// what makes a building a landmark: its own type, or a landmark point inside it (vector tiles carry
// no building types, only these points)
const LANDMARK_BUILDING = /^(church|cathedral|basilica|chapel|mosque|synagogue|monastery|civic|government|public|museum|palace|castle|monument|townhall|courthouse|parliament|fort)$/;
const LANDMARK_POI = /^(monument|memorial|museum|place_of_worship|christian|muslim|jewish|townhall|town_hall|courthouse|castle|palace|ruins|archaeological_site|theatre|opera|library|fort|city_gate|attraction)$/;
const STONE = /^(stone|marble|limestone|sandstone|granite|travertine)$/;
// (Hindu, Jain and Sikh temples keep their ordinary look: none of the styles below fits them)
const isLandmark = (t: Record<string, string>) => (
  LANDMARK_BUILDING.test(t.building ?? '') || STONE.test(t['building:material'] ?? '') || !!(t.historic && t.historic !== 'no')
  || LANDMARK_POI.test(t.amenity ?? '') || LANDMARK_POI.test(t.tourism ?? '') || /^(temple|shrine|pagoda)$/.test(t.building ?? ''));

/** the way a landmark is built: classical stone, Gothic, Islamic, East Asian timber and lacquer, a castle */
export type LStyle = 'classical' | 'gothic' | 'islamic' | 'eastasian' | 'castle' | 'indic';
export function lstyleOf(t: Record<string, string>): LStyle | undefined {
  const rel = t.religion ?? '', b = t.building ?? '', h = t.historic ?? '';
  // what the map says the architecture is, first
  const ar = (t['building:architecture'] ?? '').toLowerCase();
  if (/gothic/.test(ar)) return 'gothic';
  if (/^(islamic|moorish|mughal|ottoman|persian|mamluk)/.test(ar)) return 'islamic';
  if (/^(hindu|dravidian|nagara|vesara|kalinga|jain)/.test(ar)) return 'indic';
  if (/^(romanesque|baroque|neo.?baroque|neoclassic|classicism|renaissance|neo.?renaissance|beaux.?arts|palladian|georgian|empire)/.test(ar)) return 'classical';
  // temples with a shikhara: Hindu and Jain; a gurdwara is white walls and golden domes
  if (/^(hindu|jain)$/.test(rel)) return 'indic';
  if (rel === 'sikh') return 'islamic';
  if (rel === 'muslim' || b === 'mosque' || t.amenity === 'mosque') return 'islamic';
  if (/^(buddhist|shinto|taoist|confucian)$/.test(rel) || /^(temple|shrine|pagoda)$/.test(b) || h === 'pagoda') return 'eastasian';
  if (/^(castle|fort|city_gate|city_walls|tower)$/.test(h) || /^(castle|fort)$/.test(b) || t.amenity === 'fort') return 'castle';
  if (/^(church|cathedral|basilica|chapel|monastery)$/.test(b) || rel === 'christian') return 'gothic';
  return undefined;
}

/**
 * Mark landmark buildings: those tagged as such, and those holding a landmark point (within a few
 * metres of the footprint). The mark then spreads through the stacked parts of the same structure
 * (footprints that overlap rather than merely touch), so a monument mapped as a hundred parts is
 * dressed as one. Tall towers are left alone when only a loose "attraction" point marks them.
 */
function markLandmarks(md: MapData, pts: { x: number; z: number; strong: boolean; style?: LStyle }[]) {
  const bs = md.buildings;
  const box = bs.map((b) => bounds(b.outer));
  const cen = bs.map((b) => ringCentroid(b.outer));
  const weak = new Set<number>();
  for (const p of pts) {
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i], bb = box[i];
      if (b.landmark || p.x < bb.minX - 6 || p.x > bb.maxX + 6 || p.z < bb.minZ - 6 || p.z > bb.maxZ + 6) continue;
      // a point inside a tower (a museum floor, a chapel in a mall) doesn't make the tower a monument
      if (b.height > (p.strong ? 50 : 40) && !LANDMARK_BUILDING.test(b.kind)) continue;
      if (pointInRing(p.x, p.z, b.outer) || ringDist(p.x, p.z, b.outer) < 6) { b.landmark = true; b.lstyle ??= p.style; if (!p.strong) weak.add(i); }
    }
  }
  // spread through overlapping parts (one centroid inside the other's footprint), within 250 m of a seed
  const seeds = bs.map((b, i) => (b.landmark ? i : -1)).filter((i) => i >= 0);
  const origin = new Map<number, number>(seeds.map((i) => [i, i]));
  // stacked parts spread freely; parts that only share a wall spread one step, close to the seed
  const hops = new Map<number, number>(seeds.map((i) => [i, 0]));
  const queue = [...seeds];
  while (queue.length) {
    const i = queue.pop()!, a = box[i], o = cen[origin.get(i)!], h = hops.get(i)!;
    for (let j = 0; j < bs.length; j++) {
      if (bs[j].landmark) continue;
      const c = box[j];
      if (c.minX > a.maxX + 0.6 || c.maxX < a.minX - 0.6 || c.minZ > a.maxZ + 0.6 || c.maxZ < a.minZ - 0.6) continue;
      const d = Math.hypot(cen[j][0] - o[0], cen[j][1] - o[1]);
      if (d > 250) continue;
      let nh = -1;
      if (overlaps(bs[i].outer, bs[j].outer, cen[i], cen[j])) nh = h;
      else if (h < 1 && d < 120 && !weak.has(origin.get(i)!) && touches(bs[i].outer, bs[j].outer)) nh = h + 1;
      if (nh < 0) continue;
      bs[j].landmark = true; bs[j].lstyle ??= bs[i].lstyle; origin.set(j, origin.get(i)!); hops.set(j, nh); queue.push(j);
    }
  }
}

/** footprints sharing a wall (some corner of one within 0.6 m of the other's outline) */
function touches(a: Pts, b: Pts) {
  for (let k = 0; k < b.length; k += 2) if (ringDist(b[k], b[k + 1], a) < 0.6) return true;
  for (let k = 0; k < a.length; k += 2) if (ringDist(a[k], a[k + 1], b) < 0.6) return true;
  return false;
}

/** footprints that overlap rather than share a wall: a centroid inside the other, or a corner well inside it */
function overlaps(a: Pts, b: Pts, ca: [number, number], cb: [number, number]) {
  if (pointInRing(cb[0], cb[1], a) || pointInRing(ca[0], ca[1], b)) return true;
  const deep = (p: Pts, r: Pts) => { for (let k = 0; k < p.length; k += 2) if (pointInRing(p[k], p[k + 1], r) && ringDist(p[k], p[k + 1], r) > 1.2) return true; return false; };
  return deep(b, a) || deep(a, b);
}

function ringDist(x: number, z: number, r: Pts) {
  let d = Infinity;
  const n = r.length / 2;
  for (let k = 0; k < n; k++) { const f = (k + 1) % n; d = Math.min(d, segDist(x, z, r[k * 2], r[k * 2 + 1], r[f * 2], r[f * 2 + 1])[0]); }
  return d;
}

function poiKind(t: Record<string, string>): PoiKind | null {
  if (t.natural === 'tree') return 'tree';
  if (t.highway === 'street_lamp') return 'lamp';
  if (t.highway === 'traffic_signals') return 'signals';
  if (t.highway === 'crossing') return 'crossing';
  if (t.highway === 'bus_stop') return 'bus';
  if (t.emergency === 'fire_hydrant' || t.barrier === 'bollard') return 'amenity';
  if (t.railway || t.public_transport === 'station') return 'station';
  if (t.amenity && /^(restaurant|cafe|fast_food|bar|pub|food_court|ice_cream|biergarten)$/.test(t.amenity)) return 'food';
  if (t.shop) return 'shop';
  if (t.tourism) return 'tourism';
  if (t.office) return 'office';
  if (t.amenity) return 'amenity';
  return null;
}

export function parseOsm(osm: OsmData, lat: number, lon: number, half: number, runways: Listed[] = []): MapData {
  const it = readOsm(osm, lat, lon, half, runways);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}

/** a waterfall somebody built: a fountain, or the one in the mall */
const made = (t: Record<string, string>) => t.amenity === 'fountain' || !!t.artwork_type || t.indoor === 'yes' || !!t.fountain;

/** the same, a step at a time; `runways`: the listed ones round about (aero.ts) */
export function* readOsm(osm: OsmData, lat: number, lon: number, half: number, runways: Listed[] = []): Generator<void, MapData> {
  const proj = new Proj(lat, lon);
  const strips: Strip[] = [];
  const geomPts = (g: ({ lat: number; lon: number } | null)[] | undefined): Pts => {
    const out: Pts = [];
    for (const p of g ?? []) if (p) out.push(proj.x(p.lon), proj.z(p.lat));
    return out;
  };
  // a relation's member way that leaves the downloaded box comes with gaps (null) where its nodes
  // are outside: its pieces either side of a gap, not one line straight across it
  const geomParts = (g: ({ lat: number; lon: number } | null)[] | undefined): Pts[] => {
    const parts: Pts[] = [];
    let cur: Pts = [];
    for (const p of g ?? []) {
      if (p) cur.push(proj.x(p.lon), proj.z(p.lat));
      else { if (cur.length >= 4) parts.push(cur); cur = []; }
    }
    if (cur.length >= 4) parts.push(cur);
    return parts;
  };
  const md: MapData = { proj, half, buildings: [], roads: [], areas: [], waterlines: [], railways: [], pois: [], barriers: [], feats: [], old: { ruins: [], sites: [], home: 'old' }, places: [], structures: [], artLines: [], aero: noAero(), parks: [], coasters: [], slides: [], rides: [], playgrounds: [], venues: [], label: '' };
  const track: TrackWay[] = [], gear: Gear[] = [];
  const old = new Map<Building, Ruin>(), oldWalls = new Map<object, boolean>();
  md.old.home = homeHand(proj.lat0, proj.lon0);
  const closed = (p: Pts) => p.length >= 8 && Math.abs(p[0] - p[p.length - 2]) < 0.01 && Math.abs(p[1] - p[p.length - 1]) < 0.01;
  const placeCounts = new Map<string, number>();

  const addStructure = (t: Record<string, string>, ring?: Pts, at?: [number, number]) => {
    const [x, z] = at ?? ringCentroid(ring!);
    if (Math.abs(x) > half || Math.abs(z) > half) return;
    const kind = t.man_made === 'tower' && /^(communication|observation|lighting|radar|television|radio)$/.test(t['tower:type'] ?? '') ? 'tower' : t.man_made;
    const h = num(t.height);
    const radius = ring ? Math.min(30, Math.sqrt(Math.abs(ringArea(ring)) / Math.PI)) : 0;
    md.structures.push({ x, z, kind, height: isFinite(h) ? Math.min(h, 850) : STRUCT_H[kind] ?? 30, name: t.name, sub: t['crane:type'] ?? t['tower:type'], outer: ring, radius });
  };
  /** a control tower: built as one, unless it's a big building with the tower on its roof */
  const tower = (t: Record<string, string>, ring?: Pts, at?: [number, number]) => {
    const is = isControl(t);
    if (!is && !(t.man_made === 'tower' && !t['tower:type'] && !t.building)) return false;
    const [x, z] = at ?? ringCentroid(ring!), h = num(t.height) || (num(t['building:levels']) || 0) * 3.6, area = ring ? Math.abs(ringArea(ring)) : 60;
    if (Math.abs(x) > half - 6 || Math.abs(z) > half - 6 || area > 420) return false;
    (is ? md.aero.towers : md.aero.maybe).push({ x, z, h: h > 9 ? Math.min(h, 140) : 0, r: Math.min(6, Math.max(2.2, Math.sqrt(area / Math.PI) * 0.75)) });
    return is;
  };
  /**
   * A shoreline that runs off the map is closed outside the square, and nothing in its pieces says
   * which side is the water: a harbour can come out as its own land (Sydney's did). Streets and
   * buildings tell: water that takes in most of them is the wrong way round.
   */
  let landMarks: Pts | null = null;
  const insideOut = (outers: Pts[], inners: Pts[]) => {
    if (!landMarks) {
      landMarks = [];
      for (const e of osm.elements) {
        const t = e.tags;
        if (e.type !== 'way' || !t || !(t.building && t.building !== 'no' && t.building !== 'houseboat' || CAR[t.highway ?? ''] && !t.bridge && !t.tunnel)) continue;
        const g = (e as OsmWay).geometry, p = g?.[g.length >> 1];
        if (!p) continue;
        const x = proj.x(p.lon), z = proj.z(p.lat);
        if (Math.abs(x) < half && Math.abs(z) < half) landMarks.push(x, z);
      }
    }
    const n = landMarks.length / 2;
    let wet = 0;
    for (let k = 0; k < n; k++) {
      const x = landMarks[k * 2], z = landMarks[k * 2 + 1];
      if (outers.some((o) => pointInRing(x, z, o)) && !inners.some((o) => pointInRing(x, z, o))) wet++;
    }
    return n >= 30 && wet > n * 0.6;
  };
  const addPolygon = (t: Record<string, string>, outers: Pts[], inners: Pts[], id: number) => {
    for (let outer of outers) {
      outer = simplifyRing(outer);
      // inner rings that sit inside this outer ring
      const co = clipRing(outer, half);
      if (co.length < 6 || Math.abs(ringArea(co)) < 1) continue;
      // (compared once both are clipped to the square: an island's ring can reach off the map further
      // than the river's own does)
      const b = bounds(co);
      const ch = inners.map((h) => clipRing(simplifyRing(h), half)).filter((h) => {
        if (h.length < 6) return false;
        const hb = bounds(h);
        return hb.minX >= b.minX - 0.5 && hb.maxX <= b.maxX + 0.5 && hb.minZ >= b.minZ - 0.5 && hb.maxZ <= b.maxZ + 0.5;
      }).map((h) => orient(h, false));
      const ring = orient(co, true);
      if (t.aeroway && (!t.building || t.building === 'no') && readAeroArea(md.aero, t, ring, ch)) continue;
      // (a terminal or a hangar is a building whether or not it says so)
      if (/^(terminal|hangar)$/.test(t.aeroway ?? '') && !t['building:part'] && (!t.building || /^(yes|no|transportation|commercial|public|industrial)$/.test(t.building))) t.building = t.aeroway;
      if (tower(t, ring)) continue;
      if (t.tourism === 'theme_park' || t.leisure === 'water_park') md.parks.push({ outer: ring, holes: ch, name: t.name, water: t.leisure === 'water_park' && t.tourism !== 'theme_park' || undefined });
      // a ride mapped as an outline (often tagged as a building too): built as the ride
      if (t.leisure === 'playground') md.playgrounds.push({ outer: ring, holes: ch, name: t.name, gear: [] });
      else if (t.playground) { const q = gearKind(t); if (q) gear.push(gearAt(q, ring, true)); if (!t.building || q) continue; }
      { const q = featOf(t, 'area'); if (q && (!t['building:part'] || t['building:part'] === 'no')) { md.feats.push(makeFeat(t, q, 'area', ring, ch)); if (q.take) continue; } }
      const rk = rideKind(t);
      { const q = venueOf(t); if (q) md.venues.push({ ...q, outer: ring, holes: ch }); }
      if (rk) { const o = minRect(ring); md.rides.push({ kind: rk, x: o.cx, z: o.cz, ang: o.ang, hl: o.hl, hw: o.hw, name: t.name, h: num(t.height) || undefined }); continue; }
      if (STRUCT.test(t.man_made ?? '') && structOk(t)) { addStructure(t, ring); continue; }
      if (t.man_made === 'obelisk') {
        // drawn as an obelisk, however its footprint is tagged (the Washington Monument is also a building)
        const [x, z] = ringCentroid(ring);
        md.pois.push({ x, z, kind: 'tourism', name: t.name, sub: 'artwork', art: 'obelisk', h: num(t.height) || undefined, w: Math.sqrt(Math.abs(ringArea(ring))) });
        // its outline still matters when it's mapped in 3D parts: they take their look from it
        if (!t.building || t.building === 'no') continue;
      }
      const part = !!t['building:part'] && t['building:part'] !== 'no', statue = isStatue(t);
      if (statue && !part && (!t.building || t.building === 'no')) {
        const [x, z] = ringCentroid(ring);
        md.pois.push({ x, z, kind: 'tourism', name: t.name, sub: 'artwork', art: isBust(t) ? 'bust' : 'statue', h: num(t.height) || undefined, w: Math.sqrt(Math.abs(ringArea(ring))), fig: statueTags(t) });
        continue;
      }
      // the grounds of a site; and what's left of something that isn't drawn as a building
      const bare = !t.building || t.building === 'no', deepDown = t.location === 'underground' || num(t.layer) < 0;
      if (bare && !part && t.historic === 'archaeological_site' && !deepDown && !/tumulus|barrow|earthwork/.test(t.archaeological_site ?? '')) md.old.sites.push({ outer: ring, holes: ch, area: Math.abs(ringArea(ring)), name: t.name, green: /^(park|garden|golf_course|pitch)$/.test(t.leisure ?? '') || /^(farmland|residential|forest|meadow)$/.test(t.landuse ?? '') || undefined });
      else if (bare && !part && !deepDown && !t.highway && (isRuin(t) || /tumulus|barrow/.test(t.archaeological_site ?? ''))) { md.old.ruins.push(ruinOf(t, ring, ch, md.old.home)); if (Math.abs(ringArea(ring)) < 12) continue; }
      // a wall round a city or a citadel, drawn as the ground it covers
      if (bare && !part && (t.barrier === 'city_wall' || t.historic === 'citywalls')) { const a = Math.abs(ringArea(ring)) - ch.reduce((s, h) => s + Math.abs(ringArea(h)), 0); let p = 0; for (let i = 0; i < ring.length; i += 2) p += Math.hypot(ring[(i + 2) % ring.length] - ring[i], ring[(i + 3) % ring.length] - ring[i + 1]); if ((2 * a) / p < 9) { md.old.ruins.push({ ...ruinOf(t, ring, ch, md.old.home), kind: 'mass', h: num(t.height) || 5, whole: 1 }); continue; } }
      const usable = t.location !== 'underground' && !(num(t.layer) < 0) && t.building !== 'no';
      // a canopy: a roof on posts (a petrol station, a market hall, a platform), skateable on top and under
      const station = t.roller_coaster === 'station';
      const canopy = !part && (t.building === 'roof' || station);
      // a building cut by the square's edge leaves a sliver standing there like a slab: drop it
      // unless enough of it is left to read as a building
      const cut = Math.abs(ringArea(co)) < Math.abs(ringArea(outer)) * 0.98;
      const sliver = cut && (Math.abs(ringArea(co)) < 25 || (2 * Math.abs(ringArea(co))) / ringPerimeter(co) < 4);
      if (usable && !sliver && (part || canopy || !!t.building)) {
        const levels = num(t['building:levels']);
        const minLevel = num(t['building:min_level']);
        const roofLevels = num(t['roof:levels']);
        let height = num(t.height);
        const tagged = isFinite(height) || isFinite(levels);
        let roofHeight = isFinite(num(t['roof:height'])) ? num(t['roof:height']) : undefined;
        if (roofHeight === undefined && isFinite(roofLevels) && roofLevels > 0 && t['roof:shape'] && t['roof:shape'] !== 'flat') roofHeight = roofLevels * 2.8;
        const roofIncluded = isFinite(height) || (isFinite(levels) && roofHeight !== undefined);
        if (!isFinite(height) && isFinite(levels)) height = levels * 3.2 + (roofHeight !== undefined ? roofHeight : 0.8);
        let minHeight = num(t.min_height);
        if (!isFinite(minHeight) && isFinite(minLevel)) minHeight = minLevel * 3.2;
        if (canopy) {
          // the roof sits at its mapped height (or its storeys, or one storey up), a thin slab
          // thick. `layer` only says what's drawn over what on a map (a kiosk awning tagged layer=1 is
          // still at head height), so it says nothing about how high it is
          // (a coaster's station: the trains come in under it, a floor up for every layer)
          if (station) { height = 5.4 + Math.max(0, num(t.layer) || 0) * 5; minHeight = height - 0.4; }
          else if (!isFinite(height)) height = num(t['building:levels']) > 0 ? num(t['building:levels']) * 3 + 0.6 : 3.6;
          if (!isFinite(minHeight) || minHeight > height - 0.3) minHeight = Math.max(2.4, height - 0.3);
        }
        const kind = canopy ? 'roof' : part ? (t.building && t.building !== 'yes' ? t.building : t['building:part']) : t.building;
        const mat = (t['building:material'] ?? t.material)?.split(';')[0];
        md.buildings.push({
          id, outer: ring, holes: ch, height: isFinite(height) ? Math.max(canopy ? 3.6 : part ? 0.5 : 2.5, Math.min(height, 850)) : NaN, minHeight: isFinite(minHeight) ? minHeight : 0,
          tagged, kind, area: Math.abs(ringArea(ring)), name: t.name, colour: t['building:colour'] ?? t.colour, landmark: isLandmark(t) || undefined, lstyle: isLandmark(t) ? lstyleOf(t) : undefined,
          arena: t.building === 'stadium' || t.leisure === 'stadium' || undefined, sport: t.sport,
          roofShape: t['roof:shape'], roofColour: t['roof:colour'], roofHeight,
          part: part || undefined, roofIncluded,
          solid: canopy || SOLID.test(t.building ?? '') || SOLID.test(t['building:part'] ?? '') || /^(tomb|monument|memorial)$/.test(t.historic ?? '') || !!t.tomb || undefined,
          material: mat, roofMaterial: t['roof:material']?.split(';')[0],
          ridge: compass(t['roof:direction']), across: t['roof:orientation'] === 'across' || undefined,
          obelisk: t.man_made === 'obelisk' || undefined,
          traced: t.traced === 'yes' || undefined,
          statue: statue ? { ...statueTags(t), bust: isBust(t) } : undefined,
          use: useOf(t), brand: t.brand ?? t.operator, arch: t['building:architecture']?.toLowerCase(),
          inside: t.amenity ?? t.shop ?? t.tourism ?? t.leisure ?? t.healthcare ?? (t.office ? 'office' : undefined),
        });
        if (isRuin(t) && !canopy && !(isFinite(minHeight) && minHeight > 1)) old.set(md.buildings[md.buildings.length - 1], ruinOf(t, ring, ch, md.old.home));
        // a shop or café mapped on the building itself
        const pk = (t.shop || t.amenity) && t.name ? poiKind(t) : null;
        if (pk === 'shop' || pk === 'food') { const [cx, cz] = ringCentroid(ring); md.pois.push({ x: cx, z: cz, kind: pk, name: t.name, sub: t.shop ?? t.amenity }); }
        continue;
      }
      // school grounds, a hospital's, a petrol station's forecourt: their buildings take the use
      const u = !t.building ? useOf(t) : undefined;
      if (u && u !== 'parking') { const [x, z] = ringCentroid(ring); useMarks.push({ use: u, ring, x, z, brand: t.brand ?? t.operator }); }
      const k = areaKind(t);
      // (a car park under a park isn't what's on top of it)
      if (k === 'parking' && (num(t.layer) < 0 || t.location === 'underground' || t.parking === 'underground')) continue;
      if (k) md.areas.push({
        kind: k, outer: ring, holes: ch, name: t.name,
        ...(k === 'pitch' ? { sport: t.sport, stadium: t.leisure === 'stadium' || undefined } : {}),
        ...(k === 'plaza' && t.surface ? { surface: surfaceClass(t) } : {}),
        ...(t.natural === 'beach' || t.leisure === 'beach_resort' ? { beach: true } : {}),
        ...(k === 'wetland' && t.wetland ? { wet: t.wetland } : {}),
        ...(k === 'grass' && (t.natural === 'grassland' || t.landuse === 'meadow') ? { wild: true } : {}),
        ...(k === 'wood' && t.leaf_type ? { leaf: t.leaf_type === 'needleleaved' ? 'needle' as const : t.leaf_type === 'broadleaved' ? 'broad' as const : 'mixed' as const } : {}),
      });
    }
  };

  const coordIds = new Map<string, number>();
  const coordNode = (lat: number, lon: number) => {
    const k = `${Math.round(lat * 1e6)},${Math.round(lon * 1e6)}`;
    let id = coordIds.get(k);
    // (negative, so they never clash with real ids)
    if (id === undefined) coordIds.set(k, (id = -1 - coordIds.size));
    return id;
  };
  const marks: { x: number; z: number; strong: boolean; style?: LStyle }[] = [];
  const useMarks: UseMark[] = [];
  /** a polygon that may have been cut off at the edge of the map: water is checked for coming out inside out */
  const addCut = (t: Record<string, string>, outers: Pts[], inners: Pts[], id: number) => {
    if (outers.length && (t.natural === 'water' || t.water) && insideOut(outers, inners)) {
      const B = half + 200;
      addPolygon(t, [[-B, -B, B, -B, B, B, -B, B]], [...outers, ...inners], id);
    } else addPolygon(t, outers, inners, id);
  };

  let tick = 0;
  for (const e of osm.elements) {
    if (++tick % 64 === 0) yield;
    const t = e.tags ?? {};
    if (e.type === 'node') {
      const k = poiKind(t);
      const x = proj.x(e.lon), z = proj.z(e.lat);
      if (t.aeroway && readAero(md.aero, strips, t, [x, z], false, [false, false], half)) continue;
      { const q = featOf(t, 'point'); if (q) { if (Math.abs(x) < half - 3 && Math.abs(z) < half - 3) md.feats.push(makeFeat(t, q, 'point', [x, z])); if (q.take) continue; } }
      if (t.man_made === 'tower' && tower(t, undefined, [x, z])) continue;
      if (t.waterway === 'waterfall' || t.natural === 'waterfall') { if (!made(t) && Math.abs(x) < half && Math.abs(z) < half) (md.fallMarks ??= []).push({ pts: [x, z], kind: 'waterfall', name: t.name }); continue; }
      if (t.leisure === 'playground' && Math.abs(x) < half - 14 && Math.abs(z) < half - 14) { md.playgrounds.push({ outer: patchAt(x, z, 9), holes: [], name: t.name, gear: [], guess: true }); continue; }
      if (t.leisure === 'fitness_station' && Math.abs(x) < half - 14 && Math.abs(z) < half - 14) { md.venues.push({ kind: 'gym', outer: patchAt(x, z, 6), holes: [], name: t.name, guess: true }); continue; }
      if (t.playground) { const q = gearKind(t); if (q && Math.abs(x) < half - 6 && Math.abs(z) < half - 6) gear.push({ kind: q, x, z }); continue; }
      if (t.place && PLACE.test(t.place) && t.name) { md.places.push({ x, z, name: t.name, kind: t.place }); continue; }
      if (STRUCT.test(t.man_made ?? '') && structOk(t)) { addStructure(t, undefined, [x, z]); continue; }
      if (Math.abs(x) < half - 4 && Math.abs(z) < half - 4) { const r = ruinAt(t, x, z, md.old.home); if (r) { md.old.ruins.push(r); continue; } }
      const mono = monument(t);
      if (mono && Math.abs(x) <= half && Math.abs(z) <= half) {
        md.pois.push({ x, z, kind: 'tourism', name: t.name, sub: 'artwork', art: mono, h: num(t.height) || undefined, fig: mono === 'statue' || mono === 'bust' ? statueTags(t) : undefined });
        marks.push({ x, z, strong: true });
        continue;
      }
      if (k && Math.abs(x) <= half && Math.abs(z) <= half && (k === 'tree' || t.tourism === 'artwork')) {
        md.pois.push({
          x, z, kind: k, name: t.name, sub: k === 'tree' ? undefined : 'artwork', art: t.artwork_type,
          h: k === 'tree' ? undefined : num(t.height) || undefined, fig: k !== 'tree' && isStatue(t) ? statueTags(t) : undefined,
          leaf: t.leaf_type === 'needleleaved' ? 'needle' : t.leaf_type === 'broadleaved' ? 'broad' : undefined,
          evergreen: t.leaf_cycle === 'evergreen' ? true : t.leaf_cycle === 'deciduous' ? false : undefined,
        });
        continue;
      }
      const rk = rideKind(t);
      if (rk && Math.abs(x) < half - 12 && Math.abs(z) < half - 12) { md.rides.push({ kind: rk, x, z, ang: 0, hl: 0, hw: 0, name: t.name, h: num(t.height) || undefined }); continue; }
      if (k && Math.abs(x) <= half && Math.abs(z) <= half) md.pois.push({ x, z, kind: k, name: t.name ?? (k === 'shop' || k === 'food' ? t.brand : undefined), brand: t.brand ?? (k === 'shop' || k === 'food' ? t.operator : undefined), sub: t.amenity ?? t.shop ?? (t.emergency === 'fire_hydrant' ? 'fire_hydrant' : t.barrier === 'bollard' ? 'bollard' : t.railway), tour: t.tourism });
      const nu = useOf(t);
      if (nu && nu !== 'parking' && Math.abs(x) <= half + 40 && Math.abs(z) <= half + 40) useMarks.push({ use: nu, x, z, brand: t.brand ?? t.operator });
      if (isLandmark(t) && Math.abs(x) <= half + 50 && Math.abs(z) <= half + 50) marks.push({ x, z, strong: !/^(attraction)$/.test(t.amenity ?? t.tourism ?? ''), style: lstyleOf(t) });
      if (k === 'station' && t.name) placeCounts.set(t.name, (placeCounts.get(t.name) ?? 0) + 5);
      continue;
    }
    if (e.type === 'relation' && t.type === 'route') {
      // (fetched as tags only: who runs the buses, and whether there are trams and trolleybuses)
      const tr = (md.transit ??= { modes: {}, operators: [] });
      if (t.route) tr.modes[t.route] = (tr.modes[t.route] ?? 0) + 1;
      // (operator and network both: London's buses are run by a dozen firms in one network's red)
      const op = t.operator || t.network ? `${t.operator ?? ''}|${t.network ?? ''}` : '';
      if (op && (t.route === 'bus' || t.route === 'trolleybus')) {
        const o = tr.operators.find((q) => q[0] === op);
        if (o) o[1]++; else tr.operators.push([op, 1]);
      }
      continue;
    }
    if (e.type === 'relation') {
      const r = e as OsmRel;
      if (!r.members) continue;
      const outers = assembleRings(r.members.filter((m) => m.type === 'way' && m.role !== 'inner').flatMap((m) => geomParts(m.geometry)), half);
      const inners = assembleRings(r.members.filter((m) => m.type === 'way' && m.role === 'inner').flatMap((m) => geomParts(m.geometry)), half);
      addCut(t, outers, inners, r.id);
      continue;
    }
    const w = e as OsmWay;
    const pts = geomPts(w.geometry);
    if (pts.length < 4) continue;
    // (ruins and tombs look like houses from the air)
    if (!t.building && (t.historic === 'archaeological_site' || t.landuse === 'cemetery' || t.amenity === 'grave_yard') && closed(pts)) (md.relics ??= []).push(pts);
    if (!closed(pts) || t.highway === 'raceway' && t.area !== 'yes') {
      const q = featOf(t, 'line');
      if (q) { for (const piece of clipLine(pts, half)) if (lineLength(piece.pts) > 1) md.feats.push(makeFeat(t, q, 'line', piece.pts, [], [piece.src[0] < 0, piece.src[piece.src.length - 1] < 0])); if (q.take) continue; }
    }
    if (t.aeroway && !t.building) {
      const g = w.geometry ?? [], rim = half + 34, out = (x: number, z: number) => Math.abs(x) > rim || Math.abs(z) > rim, n = pts.length;
      if (readAero(md.aero, strips, t, pts, closed(pts), [!g[0] || out(pts[0], pts[1]), !g[g.length - 1] || out(pts[n - 2], pts[n - 1])], half)) continue;
    }
    if (t.natural === 'coastline') {
      // kept whole (not clipped): which side is sea is read off the nearest stretch of it
      (md.coast ??= []).push(pts);
      continue;
    }
    // coaster track (its maintenance sidings are sometimes tagged as a narrow-gauge railway too: indoors, left out)
    if (t.roller_coaster === 'track' || (t.attraction === 'roller_coaster' && !t.roller_coaster && !t.building && !closed(pts))) {
      if (!t.railway) track.push(trackWay(t, pts, (w.geometry ?? []).filter((g) => !!g).map((g) => coordNode(g!.lat, g!.lon))));
      continue;
    }
    if (/^(water_slide|log_flume|summer_toboggan|alpine_coaster)$/.test(t.attraction ?? '') && !closed(pts) && !t.building) {
      const kind = t.attraction === 'water_slide' ? 'slide' : t.attraction === 'log_flume' ? 'flume' : 'toboggan';
      for (const piece of clipLine(pts, half - 4)) if (lineLength(piece.pts) > 8) md.slides.push({ pts: piece.pts, kind, name: t.name });
      continue;
    }
    if (t.playground && t.leisure !== 'playground' && !closed(pts)) { const q = gearKind(t); if (q && Math.abs(pts[0]) < half - 6 && Math.abs(pts[1]) < half - 6) gear.push(gearAt(q, pts, false)); continue; }
    const hw = t.highway;
    if (hw && (CAR[hw] || FOOT[hw]) && t.area !== 'yes') {
      if (!CAR[hw] && !(num(t.layer) < 0) && !t.level?.startsWith('-') && (t.tunnel === 'building_passage' || (t.covered === 'arcade' || t.covered === 'yes' || t.indoor === 'yes') && (!t.level || /^0\b/.test(t.level)))) (md.passages ??= []).push(pts);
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
      // node ids say which ways meet (and so where a bridge comes down to the street); the bundled
      // preset maps leave them out, so they're made up from the coordinates: ways that share a node
      // share its coordinates exactly
      const nodes = w.nodes?.length ? w.nodes : (w.geometry ?? []).filter((g) => !!g).map((g) => coordNode(g!.lat, g!.lon));
      for (const piece of clipLine(pts, half)) {
        if (lineLength(piece.pts) < 0.5) continue;
        md.roads.push({
          id: w.id, pts: piece.pts, nodes: piece.src.map((s) => (s >= 0 ? nodes[s] ?? 0 : 0)), cls, width: Math.min(width, 40),
          lanes: isFinite(lanes) ? lanes : LANES[cls] ?? (car ? 2 : 0), oneway: ow, bridge, layer, car, foot: !car || !/motorway|trunk/.test(cls) && t.foot !== 'no',
          name: t.name, sidewalk: car && !/motorway|trunk|service/.test(cls) && t.sidewalk !== 'no' && t.sidewalk !== 'none',
          surface: t.surface || t.smoothness ? surfaceClass(t) || undefined : undefined,
          lit: t.lit === 'yes' || t.lit === '24/7' || t.lit === 'automatic' ? true : t.lit === 'no' ? false : undefined,
        });
        if (t.name && car) placeCounts.set(t.name, (placeCounts.get(t.name) ?? 0) + (cls === 'primary' || cls === 'trunk' ? 2 : 1));
      }
      continue;
    }
    if (t.railway && /^(rail|light_rail|subway|tram|narrow_gauge|monorail)$/.test(t.railway)) {
      // up in the air: a bridge of any kind (yes, viaduct…), a positive layer, or tracks on an
      // upper floor of a station (level=2: Shibuya's Yamanote line is tagged only that way). A
      // subway line is underground unless it says otherwise (Tokyo's Ginza line runs on a viaduct)
      const layer = num(t.layer) || 0, level = Math.max(0, ...String(t.level ?? '').split(';').map(Number).filter(Number.isFinite));
      const bridge = !!t.bridge && t.bridge !== 'no';
      const up = t.tunnel !== 'yes' && (bridge || layer >= 1);
      // a floor level alone is trusted only near a station (see mendNetwork): some lines carry it end to end
      const upstairs = t.tunnel !== 'yes' && level >= 1 && layer >= -1 ? level : 0;
      const tunnel = !up && !upstairs && (t.tunnel === 'yes' || layer < 0 || t.railway === 'subway');
      if (tunnel) continue;
      for (const piece of clipLine(pts, half)) md.railways.push({ pts: piece.pts, bridge: up, layer: up ? Math.max(1, layer) : Math.max(0, layer), tunnel, kind: t.railway, name: t.name, level: upstairs || undefined, siding: /^(yard|siding|spur|crossover)$/.test(t.service ?? '') || undefined });
      continue;
    }
    if ((/^(waterfall|weir|dam)$/.test(t.waterway ?? '') || t.natural === 'waterfall') && !made(t) && pts.length > 3) (md.fallMarks ??= []).push({ pts, kind: t.waterway ?? 'waterfall', name: t.name });
    if (t.waterway && /^(river|canal|stream)$/.test(t.waterway) && t.tunnel !== 'yes' && t.tunnel !== 'culvert') {
      const width = num(t.width) || (t.waterway === 'river' ? 14 : t.waterway === 'canal' ? 9 : 2.5);
      for (const piece of clipLine(pts, half + 30)) md.waterlines.push({ pts: piece.pts, width, kind: t.waterway as 'river' | 'canal' | 'stream' });
      continue;
    }
    if (t.tourism === 'artwork') {
      if (!(closed(pts) && isStatue(t))) for (const piece of clipLine(pts, half)) md.artLines.push({ pts: piece.pts, art: t.artwork_type ?? 'artwork', name: t.name });
      if (!closed(pts)) continue;
    }
    if (STRUCT.test(t.man_made ?? '') && structOk(t) && !closed(pts)) { addStructure(t, undefined, [pts[0], pts[1]]); continue; }
    if (t.barrier && !closed(pts)) {
      for (const piece of clipLine(pts, half)) { const q = { pts: piece.pts, kind: t.barrier }; md.barriers.push(q); if (oldWall(t)) oldWalls.set(q, true); }
      continue;
    }
    // an outline that runs off the downloaded box comes with gaps (null) out there: its pieces are
    // closed round the outside. (Starting outside, it looked like an open line and was left out:
    // Central Park lost its reservoir.)
    const g = w.geometry ?? [], gaps = g.some((q) => !q);
    const loop = w.nodes?.length ? w.nodes[0] === w.nodes[w.nodes.length - 1] : !g[0] && !g[g.length - 1];
    if (gaps && (loop || closed(pts))) addCut(t, assembleRings(geomParts(w.geometry), half), [], w.id);
    else if (closed(pts) && t.barrier && /^(wall|city_wall)$/.test(t.barrier) && (!t.building || t.building === 'no') && (oldWall(t) || t.historic)) for (const piece of clipLine(pts, half)) { const q = { pts: piece.pts, kind: t.barrier }; md.barriers.push(q); oldWalls.set(q, true); }
    else if (closed(pts)) addPolygon(t, [pts.slice(0, -2)], [], w.id);
  }

  let best = '', bestN = 0;
  for (const [k, v] of placeCounts) if (v > bestN) { best = k; bestN = v; }
  md.label = best;
  yield* tidyTraced(md, strips);
  settleRuins(md, old, oldWalls);
  yield;
  standStatues(md);
  yield;
  mergeParts(md);
  yield;
  yield* dedupeBuildings(md);
  markLandmarks(md, marks);
  md.coasters = joinTrack(track, half);
  // (the quick map has only some of the pieces: whole circuits, or none, rather than bits of track)
  if (osm.fromTiles) md.coasters = md.coasters.filter((c) => c.closed);
  md.playgrounds = settlePlay(md.playgrounds, gear);
  md.venues = settleVenues(md.venues);
  md.feats = settleFeats(md.feats);
  if (skiing(md.feats)) winter(md);
  // (a zoo's woods are trees among the enclosures, not a thicket over them)
  for (const z of md.feats) if (z.kind === 'zoo') for (const a of md.areas) if (a.kind === 'wood') { const [x, q] = ringCentroid(a.outer); if (pointInRing(x, q, z.pts)) a.kind = 'park'; }
  grandstands(md);
  for (const y of md.feats) if (y.kind === 'yard') for (const b of md.buildings) if (!b.part && !b.use && /^(yes|house|detached|residential)$/.test(b.kind) && pointInRing(b.outer[0], b.outer[1], y.pts)) b.kind = 'warehouse';
  assignUses(md, useMarks);
  settleParks(md);
  seatTowers(md);
  settleAero(md, strips, runways, proj);
  markAirside(md.aero, md.roads);
  return md;
}

/** the stands by a race track, which are mostly mapped as plain buildings: long ones close beside it */
function grandstands(md: MapData) {
  const track = md.feats.filter((f) => f.kind === 'race' && f.shape === 'line' && !/kart|cycl|bmx/.test(f.sub)); if (!track.length) return;
  md.buildings = md.buildings.filter((b) => {
    if (b.part || b.traced && b.area < 300) return true; const m = minRect(b.outer), said = /stand|tribun|スタンド|席|^V\d$/i.test(b.name ?? '');
    const row = said || !b.name && !b.use && /^(yes|roof|public|stadium)$/.test(b.kind) && m.hl / Math.max(1, m.hw) > 3.2 && m.hl > 18 && m.hw < 24; if (!row && b.area < 700) return true;
    let d = Infinity; for (const f of track) for (let i = 0; i + 3 < f.pts.length; i += 2) d = Math.min(d, segDist(m.cx, m.cz, f.pts[i], f.pts[i + 1], f.pts[i + 2], f.pts[i + 3])[0]);
    // (the pits and the offices behind them are low)
    if (d < m.hw + 90 && !b.tagged && b.area > 700 && !said) b.height = 8 + (b.area % 5);
    if (!row || d > m.hw + (said ? 70 : 32) || m.hl < 5) return true;
    md.feats.push({ kind: 'stand', sub: '', shape: 'area', pts: b.outer, holes: [], x: m.cx, z: m.cz, area: b.area, name: b.name, cut: [false, false], t: {} }); return false;
  });
}
/** snow over whatever grows there (the trees stay), and nothing being farmed */
function winter(md: MapData) {
  md.snow = true;
  for (const a of md.areas) if (/^(park|grass|scrub|farmland|wetland|rock|sand)$/.test(a.kind)) a.kind = 'snow';
  for (const b of md.buildings) b.roofColour = '#f6f9ff';
  md.venues = md.venues.filter((v) => !/^(farm|court|track|pool|gym)$/.test(v.kind));
}

/**
 * The same building is sometimes mapped twice (a way and a multipolygon, an import over a hand-drawn
 * outline, or a vector-tile edge). Two copies get two different facades on the same plane, which
 * flicker through each other, so of any two footprints that mostly cover each other keep one: the
 * one with real height data, else the taller.
 */
/** how many 3D building parts a square keeps: the biggest, which carry the shape (Times Square maps ~3,000) */
const MAX_PARTS = 4000;

/**
 * Buildings mapped in 3D come as an outline (the footprint, with the building's tags) and parts
 * (each a piece of it with its own floor range and roof: a nave, a tower, a spire). Where the parts
 * cover the outline it gives way to them, handing down what they don't say themselves; where they
 * only cover a corner (a spire mapped on a plain block) the outline stays and the parts rise from
 * its roof. Slivers and specks go, and past the budget so do the smallest.
 */
function mergeParts(md: MapData) {
  const all = md.buildings;
  let parts = all.filter((b) => b.part && b.area >= 1.5);
  if (!parts.length) { md.buildings = all.filter((b) => !b.part && !b.obelisk); return; }
  const size = (b: Building) => b.area * Math.max(3, isFinite(b.height) ? b.height - b.minHeight : 6);
  if (parts.length > MAX_PARTS) parts = parts.sort((a, b) => size(b) - size(a)).slice(0, MAX_PARTS);
  const outlines = all.filter((b) => !b.part);
  // outlines on a 40 m grid, so each part finds the one it sits in quickly
  const G = 40, grid = new Map<number, number[]>();
  const key = (i: number, j: number) => i * 100003 + j;
  const ob = outlines.map((b) => bounds(b.outer));
  ob.forEach((bb, i) => {
    for (let gi = Math.floor(bb.minX / G); gi <= Math.floor(bb.maxX / G); gi++) for (let gj = Math.floor(bb.minZ / G); gj <= Math.floor(bb.maxZ / G); gj++) {
      const k = key(gi, gj); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(i);
    }
  });
  const byOutline = new Map<number, Building[]>();
  for (const p of parts) {
    const [x, z] = ringCentroid(p.outer);
    let best = -1;
    for (const i of grid.get(key(Math.floor(x / G), Math.floor(z / G))) ?? []) {
      const bb = ob[i];
      if (x < bb.minX || x > bb.maxX || z < bb.minZ || z > bb.maxZ || !pointInRing(x, z, outlines[i].outer)) continue;
      if (best < 0 || outlines[i].area < outlines[best].area) best = i;
    }
    if (best < 0) continue;
    let l = byOutline.get(best); if (!l) byOutline.set(best, (l = [])); l.push(p);
  }
  const drop = new Set<number>();
  const keep = new Set<Building>(parts);
  for (const [i, ps] of byOutline) {
    const o = outlines[i], bb = ob[i];
    // share of the outline the parts cover from the ground up, sampled on a grid
    const ground = ps.filter((p) => p.minHeight <= 3);
    const pb = ground.map((p) => bounds(p.outer));
    const st = Math.max(0.5, Math.sqrt(((bb.maxX - bb.minX) * (bb.maxZ - bb.minZ)) / 150));
    const ab = ps.map((p) => bounds(p.outer));
    let n = 0, k = 0, ka = 0;
    for (let x = bb.minX + st / 2; x < bb.maxX; x += st) for (let z = bb.minZ + st / 2; z < bb.maxZ; z += st) {
      if (!pointInRing(x, z, o.outer)) continue;
      n++;
      if (ground.some((p, j) => x >= pb[j].minX && x <= pb[j].maxX && z >= pb[j].minZ && z <= pb[j].maxZ && pointInRing(x, z, p.outer))) k++;
      else if (ps.some((p, j) => x >= ab[j].minX && x <= ab[j].maxX && z >= ab[j].minZ && z <= ab[j].maxZ && pointInRing(x, z, p.outer))) ka++;
    }
    // (or it's all held up in the air, an arch or a bridge mapped in pieces, and the pieces fill the
    // plan: the outline would be a solid wall where there's sky)
    const covered = n > 0 && (k / n >= 0.5 || (k + ka) / n >= 0.75);
    if (covered) drop.add(i);
    for (const p of ps) {
      // what the parts don't say, the outline does
      if (!isFinite(p.height) && isFinite(o.height)) { p.height = o.height; p.tagged = o.tagged; p.roofIncluded = o.roofIncluded; }
      p.landmark ||= o.landmark;
      p.lstyle ??= o.lstyle;
      p.name ??= o.name;
      p.colour ??= o.colour; p.roofColour ??= o.roofColour;
      p.material ??= o.material; p.roofMaterial ??= o.roofMaterial;
      p.solid ||= o.solid;
      p.use ??= o.use; p.brand ??= o.brand;
      if (p.kind === 'yes') p.kind = o.kind;
      if (covered) continue;
      // the outline stays: parts below its roof are hidden inside it, the rest stand on top
      const top = isFinite(o.height) ? o.height : NaN;
      if (!isFinite(top)) continue;
      if (isFinite(p.height) && p.height <= top + 0.5) keep.delete(p);
      else if (p.minHeight < top) p.minHeight = top;
    }
  }
  md.buildings = [...outlines.filter((o, i) => !drop.has(i) && !o.obelisk), ...parts.filter((p) => keep.has(p))];
}

/**
 * Statues mapped as buildings (or as a stack of building parts) become figures: `mapfeatures.ts`
 * models them. A building tagged as a statue that has one standing on it (the Statue of Liberty's
 * star fort and pedestal) is what it stands on, and stays. A statue with no words of its own takes
 * its building's.
 */
function standStatues(md: MapData) {
  const figs = md.pois.filter((p) => p.fig);
  const gone = new Set<Building>();
  // (parts last: when the whole outline is the statue they go with it)
  for (const b of md.buildings.filter((o) => o.statue).sort((p, q) => Number(!!p.part) - Number(!!q.part) || q.area - p.area)) {
    if (gone.has(b)) continue;
    const st = b.statue!, bb = bounds(b.outer), holds = (x: number, z: number) => x >= bb.minX && x <= bb.maxX && z >= bb.minZ && z <= bb.maxZ && pointInRing(x, z, b.outer);
    if (figs.some((p) => (p.fig!.min ?? 0) > 2 && holds(p.x, p.z))) continue;
    const parts = md.buildings.filter((o) => o !== b && o.part && !gone.has(o) && holds(...ringCentroid(o.outer)));
    if (parts.some((o) => o.statue)) continue;
    const top = Math.max(isFinite(b.height) ? b.height : 0, ...parts.map((o) => (isFinite(o.height) ? o.height : 0))), w = Math.sqrt(b.area);
    // wider than it's tall: a base, or a hall, with who knows what on top
    if (top ? top - b.minHeight < w * 0.7 : b.area > 400) continue;
    const [x, z] = ringCentroid(b.outer);
    const poi: Poi = { x, z, kind: 'tourism', name: b.name, sub: 'artwork', art: st.bust ? 'bust' : 'statue', h: top || undefined, w, fig: { ...st, min: b.minHeight > 0.5 ? b.minHeight : undefined } };
    md.pois.push(poi); figs.push(poi);
    gone.add(b); for (const o of parts) gone.add(o);
  }
  if (gone.size) md.buildings = md.buildings.filter((b) => !gone.has(b));
  // the same statue mapped as a point and an outline: the one that says more
  const more = (p: Poi) => (p.h ? 4 : 0) + (p.fig!.min ? 2 : 0) + (p.w ? 1 : 0);
  const twice = new Set<Poi>();
  for (const p of figs) for (const q of figs) if (p !== q && !twice.has(p) && !twice.has(q) && Math.hypot(p.x - q.x, p.z - q.z) < Math.max(3, (p.w ?? 0) * 0.6)) {
    const [keep, drop] = more(p) >= more(q) ? [p, q] : [q, p];
    keep.fig!.words.push(...drop.fig!.words); keep.name ??= drop.name; twice.add(drop);
  }
  if (twice.size) md.pois = md.pois.filter((p) => !twice.has(p));
  for (const p of figs) if (!p.fig!.words.length) for (const b of md.buildings) if (b.name && pointInRing(p.x, p.z, b.outer)) { p.fig!.words.push(b.name); p.name ??= b.name; break; }
}

/**
 * Buildings traced from the air (footprints.ts), fitted in among what's mapped: those that are already
 * there, or that stand in water or on a pitch, go; those that reach into a street or a neighbour are cut
 * back from it (trim.ts).
 */
function* tidyTraced(md: MapData, strips: Strip[]): Generator<void, void> {
  // (the biggest first: a small one gives way to a big one)
  const traced = md.buildings.filter((b) => b.traced).sort((p, q) => q.area - p.area || p.id - q.id);
  if (!traced.length) return;
  const own = md.buildings.filter((b) => !b.traced);
  const G = 32, c = (v: number) => Math.floor(v / G), key = (i: number, j: number) => i * 100003 + j;
  /** things by the squares they touch */
  const sorter = <T>() => {
    const m = new Map<number, T[]>();
    return {
      add(x0: number, z0: number, x1: number, z1: number, o: T) { for (let i = c(x0); i <= c(x1); i++) for (let j = c(z0); j <= c(z1); j++) { const k = key(i, j), l = m.get(k); if (l) l.push(o); else m.set(k, [o]); } },
      at(b: { minX: number; minZ: number; maxX: number; maxZ: number }) { const s = new Set<T>(); for (let i = c(b.minX); i <= c(b.maxX); i++) for (let j = c(b.minZ); j <= c(b.maxZ); j++) for (const o of m.get(key(i, j)) ?? []) s.add(o); return s; },
    };
  };
  const mapped = sorter<{ r: Pts; bb: ReturnType<typeof bounds>; c: [number, number] }>();
  for (const b of own) { const bb = bounds(b.outer); mapped.add(bb.minX, bb.minZ, bb.maxX, bb.maxZ, { r: b.outer, bb, c: ringCentroid(b.outer) }); }
  // (what a camera takes for a roof there is a boat, a tent, a rock or a stand of parasols)
  const open = [...md.areas.filter((a) => /^(water|pitch|sand|rock|snow|wetland)$/.test(a.kind)), ...(md.relics ?? []).map((outer) => ({ outer, holes: [] as Pts[] }))].map((a) => ({ a, bb: bounds(a.outer) }));
  // streets and tracks, with the width that has to stay clear
  const ways = sorter<[number, number, number, number, number]>();
  const way = (p: Pts, h: number) => { for (let k = 0; k + 3 < p.length; k += 2) ways.add(Math.min(p[k], p[k + 2]) - h, Math.min(p[k + 1], p[k + 3]) - h, Math.max(p[k], p[k + 2]) + h, Math.max(p[k + 1], p[k + 3]) + h, [p[k], p[k + 1], p[k + 2], p[k + 3], h]); };
  for (const r of md.roads) if (!r.bridge) way(r.pts, r.width / 2 + (r.car ? 0.6 : 0.3));
  for (const r of md.railways) if (!r.bridge && !r.tunnel && !r.level) way(r.pts, 2.4);
  // (nor do buildings stand on an airfield: that's the paint on a runway, or a plane on its stand)
  const paved = sorter<[number, number, number, number, number]>();
  for (const [p, h] of [...strips.map((s) => [s.pts, (isFinite(s.width) ? s.width : 24) / 2] as const), ...md.aero.taxiways.map((t) => [t.pts, 4] as const)]) for (let k = 0; k + 3 < p.length; k += 2) paved.add(Math.min(p[k], p[k + 2]) - h, Math.min(p[k + 1], p[k + 3]) - h, Math.max(p[k], p[k + 2]) + h, Math.max(p[k + 1], p[k + 3]) + h, [p[k], p[k + 1], p[k + 2], p[k + 3], h]);
  open.push(...md.aero.aprons.map((a) => ({ a, bb: bounds(a.outer) })));
  const kept: Building[] = [], stood = sorter<{ r: Pts; bb: ReturnType<typeof bounds> }>();
  let spare = 0, tick = 0;
  for (const b of traced) {
    if (++tick % 32 === 0) yield;
    const bb = bounds(b.outer), [x, z] = ringCentroid(b.outer);
    if (open.some(({ a, bb: w }) => x > w.minX && x < w.maxX && z > w.minZ && z < w.maxZ && pointInRing(x, z, a.outer) && !a.holes.some((h) => pointInRing(x, z, h)))) continue;
    let laid = false; for (const [ax, az, bx, bz, h] of paved.at(bb)) if (nearSeg(b.outer, ax, az, bx, bz, h)) { laid = true; break; }
    if (laid) continue;
    // (a camera's outline wavers: half a metre of it is noise)
    let left: Pts[] = [smoothRing(b.outer, 0.6)];
    const whole = left[0];
    if (whole.length < 6) continue;
    for (const o of mapped.at(bb)) {
      if (o.bb.minX > bb.maxX || o.bb.maxX < bb.minX || o.bb.minZ > bb.maxZ || o.bb.maxZ < bb.minZ) continue;
      // the same building drawn twice: the hand-drawn one is it
      if (pointInRing(x, z, o.r) || pointInRing(o.c[0], o.c[1], b.outer)) { left = []; break; }
      left = left.flatMap((r) => (overlap(r, o.r) ? besideOf(r, o.r, 0.15) : [r]));
      if (!left.length) break;
    }
    if (left.length) for (const [ax, az, bx, bz, h] of ways.at(bb)) {
      left = left.flatMap((r) => (nearSeg(r, ax, az, bx, bz, h - 0.05) ? clearOf(r, ax, az, bx, bz, h) : [r]));
      if (!left.length) break;
    }
    // neighbours in a row are traced one at a time, and overlap
    if (left.length) for (const o of stood.at(bb)) {
      if (o.bb.minX > bb.maxX || o.bb.maxX < bb.minX || o.bb.minZ > bb.maxZ || o.bb.maxZ < bb.minZ) continue;
      if (pointInRing(x, z, o.r)) { left = []; break; }
      left = left.flatMap((r) => (overlap(r, o.r) ? besideOf(r, o.r, 0.05) : [r]));
      if (!left.length) break;
    }
    for (const r of left) {
      const outer = r === whole ? r : orient(smoothRing(simplifyRing(r, 0.3), 0.3), true), area = Math.abs(ringArea(outer));
      // (big enough, and thick enough, to be a building still)
      if (outer.length < 6 || area < 20 || (2 * area) / ringPerimeter(outer) < 1.8) continue;
      kept.push(Object.assign(b.outer === outer || left.length === 1 ? b : { ...b, id: 9.5e14 + spare++ }, { outer, area, holes: [] }));
      const o = bounds(outer);
      stood.add(o.minX, o.minZ, o.maxX, o.maxZ, { r: outer, bb: o });
    }
  }
  md.buildings = own.concat(kept);
  // where they stand wall to wall (an old town, a bazaar) they're town houses, not homes with gardens
  const C = 50, cell = (v: number) => Math.floor(v / C), cov = new Map<number, number>();
  const spot = new Map(md.buildings.map((b) => { const [x, z] = ringCentroid(b.outer); return [b, [cell(x), cell(z)] as const]; }));
  for (const b of md.buildings) if (!b.part) { const [i, j] = spot.get(b)!, k = key(i, j); cov.set(k, (cov.get(k) ?? 0) + b.area / (C * C)); }
  for (const b of kept) {
    if (b.kind !== 'house' || b.tagged) continue;
    const [i, j] = spot.get(b)!;
    let sum = 0;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) sum += Math.min(1, cov.get(key(i + di, j + dj)) ?? 0) * (di || dj ? 1 : 2);
    if (sum / 10 > PACKED) b.kind = 'yes';
  }
}
/** this much of the ground built over: a leafy suburb has 0.1 to 0.2, Old Delhi 0.3 to 0.6 */
const PACKED = 0.26;

function* dedupeBuildings(md: MapData): Generator<void, void> {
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
    if (oi % 64 === 63) yield;
    const a = order[oi];
    if (gone.has(a)) continue;
    for (let oj = oi + 1; oj < order.length; oj++) {
      const b = order[oj];
      if (bb[b].minX > bb[a].maxX) break;
      if (gone.has(b) || bb[b].maxZ < bb[a].minZ || bb[b].minZ > bb[a].maxZ) continue;
      // the same footprint at a different floor range is a stacked part, not a copy
      if (Math.abs(bs[a].minHeight - bs[b].minHeight) > 1) continue;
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

/**
 * Buildings that don't say what they're for take it from what they stand in or hold: the halls on
 * school grounds, a hospital's wards, the canopy over a petrol station's pumps (the station is often
 * a point beside it), a church or mosque mapped as a point inside a plain outline.
 */
function assignUses(md: MapData, marks: UseMark[]) {
  if (!marks.length) return;
  const homely = /^(house|detached|semidetached_house|bungalow|terrace|apartments|residential|garage|garages|shed|hut|cabin|carport)$/;
  // a churchyard or a mosque's courtyard: only its biggest building is the church or the mosque
  // (not the hall, the vicarage, the school next door)
  const worship = marks.filter((m) => m.ring && (m.use === 'church' || m.use === 'mosque'));
  marks = marks.filter((m) => !worship.includes(m));
  for (const m of worship) {
    let best: Building | null = null;
    for (const b of md.buildings) {
      if (b.part || b.area < 60 || homely.test(b.kind)) continue;
      const [cx, cz] = ringCentroid(b.outer);
      if (pointInRing(cx, cz, m.ring!) && (!best || b.area > best.area)) best = b;
    }
    if (best && !best.use) best.use = m.use;
  }
  for (const b of md.buildings) {
    if (b.use) continue;
    const bb = bounds(b.outer), [cx, cz] = ringCentroid(b.outer);
    for (const m of marks) {
      if (m.ring) {
        // grounds: the building stands on them (and isn't someone's house or shed)
        if (homely.test(b.kind) || !pointInRing(cx, cz, m.ring)) continue;
        if ((m.use === 'school' && b.area < 120) || (m.use === 'hospital' && b.area < 200) || (m.use === 'fuel' && b.area > 1500)) continue;
      } else {
        // a point: inside the outline, or (a petrol station) a canopy or kiosk next to it
        const inside = m.x >= bb.minX && m.x <= bb.maxX && m.z >= bb.minZ && m.z <= bb.maxZ && pointInRing(m.x, m.z, b.outer);
        const near = m.use === 'fuel' && b.area < 1200 && Math.hypot(m.x - cx, m.z - cz) < 30 && (b.kind === 'roof' || b.area < 250);
        if (!inside && !near) continue;
        if (!inside && homely.test(b.kind)) continue;
        if (m.use === 'market' && b.area < 800) continue;
        // a chapel or prayer room inside an office block or a hospital doesn't make it a church
        if ((m.use === 'church' || m.use === 'mosque') && (b.area > 5000 || b.height > 40)) continue;
      }
      b.use = m.use; b.brand ??= m.brand ?? `${Math.round(m.x)},${Math.round(m.z)}`;
      break;
    }
  }
}

/**
 * Towers mapped from the floor they start at (`building:min_level`, `min_height`: Hong Kong's
 * towers on their podiums) are drawn from there up, and if the podium under them is mapped lower,
 * or with no height, or not at all, they hang over a gap. Each comes down onto what's under it: the
 * podium's roof (a podium with no height of its own is made as tall as the tower's first floor), or,
 * for ordinary floors with nothing mapped under them, the ground (the floors below are there,
 * just not on the map). Arches, canopies, bridges and the like stay up in the air.
 */
function seatTowers(md: MapData) {
  const bs = md.buildings, box = bs.map((b) => bounds(b.outer));
  const floors = /^(apartments|residential|commercial|office|retail|hotel|yes|dormitory|industrial|school|hospital|university|college|public|government|civic|parking|house)$/;
  for (let i = 0; i < bs.length; i++) {
    const t = bs[i];
    if (t.minHeight <= 2.3 || t.kind === 'roof' || /bridge/.test(t.kind)) continue;
    const [cx, cz] = ringCentroid(t.outer);
    // a few points across the footprint
    const pts: number[][] = [[cx, cz]];
    for (let k = 0; k < t.outer.length; k += Math.max(2, (t.outer.length >> 3) << 1)) pts.push([(t.outer[k] + cx) / 2, (t.outer[k + 1] + cz) / 2]);
    let top = -1, under: Building | null = null;
    for (let j = 0; j < bs.length; j++) {
      const o = bs[j], ob = box[j];
      if (j === i || o.minHeight >= t.minHeight - 0.5 || ob.maxX < box[i].minX || ob.minX > box[i].maxX || ob.maxZ < box[i].minZ || ob.minZ > box[i].maxZ) continue;
      if (!pts.some(([x, z]) => pointInRing(x, z, o.outer))) continue;
      const h = isFinite(o.height) ? o.height : NaN;
      if (h === h && h > t.minHeight + 0.5) continue; // something running up through it: not a support
      const ht = h === h ? h : t.minHeight;
      if (ht > top) { top = ht; under = o; }
    }
    if (under) {
      if (!isFinite(under.height)) { under.height = t.minHeight; under.tagged = true; under.roofIncluded = false; }
      if (t.minHeight - top > 0.2) t.minHeight = Math.max(0, top);
    } else if (floors.test(t.kind) && !t.landmark && t.minHeight < 40) t.minHeight = 0;
  }
}

function ringPerimeter(r: Pts) {
  let p = 0;
  for (let k = 0; k < r.length; k += 2) { const j = (k + 2) % r.length; p += Math.hypot(r[j] - r[k], r[j + 1] - r[k + 1]); }
  return p || 1;
}
