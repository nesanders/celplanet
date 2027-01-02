import * as THREE from 'three';
import type { MapData, Building } from '../geo/mapdata';
import { World, PolySurface, WallSeg, Rail, Oriented } from './collision';
import { pointInRing, ringCentroid, ringArea, orient, bounds, type Pts } from '../geo/geom';
import polygonClipping from 'polygon-clipping';
import { toon, GRADIENT_3 } from '../render/toon';
import { mulberry32, clamp } from '../core/math';
import { localeAt } from '../geo/locale';
import { addRooms, ROOM_KINDS, ROOMS } from '../render/rooms';
import { pour, soup, weld, type Soup } from '../render/soup';
import { nearOrder } from '../render/nearorder';
import type { Design } from '../render/layers';
import { BoxGrid } from '../geo/boxgrid';
import { loadCountries } from '../geo/country';
import { pause, steps } from '../core/breathe';
import { gameFonts } from '../core/fonts';
import { bigIndex, roomKindFor, STREET_LEVEL } from '../render/bigrooms';
import { paintRooms } from '../render/roomart';
import { FLATS_BY_REGION } from '../render/facades';
import { townAt } from '../render/writers';
import { facadeLayers, paintDesign, paintStorefronts, type Storefronts, roofTexture, shingleTexture, tinTexture, STORE, MONUMENT, type Facade } from '../render/streetart';
import { dress, parkingDecks, USE_TINTS, face, obox } from './civic';
import { planInteriors, type Interiors } from './interiors';
import { garageHole, garageItems, garageWall } from './garage';
import { mallHole, mallItems } from './mall';
import { secretHole, secretItems } from './secret';
import { lobbyHole, lobbyItems } from './lobby';
import { cornerRooms, wallPanel, type Side } from './cornerrooms';
import { carveCourts, buildCourt, insetRing } from './courtyards';
import { segDist, minRect } from '../geo/geom';
import { rooftop, shikhara } from './rooftop';
import { wallDecor } from './walldecor';
import { regionAt, pickWeighted, mixPairs, mixPal, type Region, type HouseStyle } from '../geo/region';
import { transitLivery } from '../geo/brands';

// Buildings: real footprints extruded to their mapped height (or a height guessed from the
// building type and how dense the neighbourhood is), with cel facades, flat roofs you can skate,
// grindable roof edges and wall-rideable walls.

export type { Facade };

export interface BuildingInfo {
  b: Building;
  base: number; top: number; height: number;
  cx: number; cz: number;
  facade: Facade;
  /** the big rooms behind its lower windows: 0 none, else a kind (1-based, see RECIPE_NAMES in render/bigrooms.ts) */
  rooms?: number;
  /** 0..1 how built-up the neighbourhood is */
  density: number;
  /** a house with a pitched roof: `top` is the eaves, `ridge` the top of the roof */
  pitched?: boolean;
  ridge?: number;
  /** what it looks like, as a short signature (for counting variety) */
  sig?: string;
  /** things standing on the flat roof, [x, z, r] each */
  roofItems?: number[];
  /** there's a room to skate into inside it (see interiors.ts) */
  room?: boolean;
  /** a garage with ramps up through it: the way in off the street, and where they come out on the roof */
  garage?: { x: number; z: number; nx: number; nz: number; out: { x: number; z: number } };
  /** the roof is a shape of its own (tiers, a mansard, a sawtooth): nothing else goes on it */
  crowned?: boolean;
  /** there are shop fronts along the bottom of it */
  shops?: boolean;
  /** a lift goes up through it from a lobby (lobby.ts) */
  lobby?: boolean;
  /** solid from the ground to the top of its walls, and no way in: what's behind it can't be seen through it */
  opaque?: boolean;
}

// sunny, saturated pastels: the street-level palette of the genre
const TINTS = ['#fff1c9', '#ffd9b0', '#c9e8ff', '#ffcfe0', '#cdf3d2', '#e2d4ff', '#fff6e0', '#ffc9a8', '#bff0e8', '#f6f0b8', '#d6e0ff', '#ffb8b8', '#ffe08a'];
const GLASS_TINTS = ['#9fd8ff', '#c8ccdc', '#e6c7a0', '#c9b4ff', '#a8f0d8', '#8fb0ff', '#ffc4d8', '#7a9cff'];
const ROOF_TINTS = ['#b9b3cf', '#a8a3c4', '#c9bfd3', '#9fb0c8', '#c3b49c'];
// brick carries its own colour in the texture; the tint only shifts it a little
// travertine, marble, limestone, sandstone
const STONE_TINTS = ['#fbf8f0', '#f4eee0', '#efe6d2', '#fffdf8', '#ece4d6', '#f6ecda'];
// grey and honey limestone for Gothic, plaster for Islamic, near white where the texture carries the colour
const MONUMENT_TINTS: Partial<Record<Facade, string[]>> = {
  stone: STONE_TINTS,
  gothic: ['#e4e0e8', '#dcd8e2', '#efe6d2', '#e8dcc4', '#d8d4dc'],
  islamic: ['#fff8ec', '#f6ead2', '#fbf3e4', '#efe2c8', '#ffffff'],
  eastasian: ['#ffffff', '#fff8f2', '#fbf0ea'],
  indic: ['#f2c89a', '#e8b888', '#fff4e8', '#f6d6b0', '#f8e0c8'],
  castle: ['#e8e2d6', '#dcd6cc', '#e6dcc4', '#d4cfc8', '#c8c4bc'],
};
/** how a landmark is dressed: as the map says, else as the region builds them */
function monumentStyle(b: Building, region: Region): Facade {
  // a skyscraper that happens to be famous is still a glass tower (unless the map says otherwise)
  // (not a dome's drum or a statue on top, a stone or marble building, or a capitol, church or museum)
  if (!b.lstyle && isFinite(b.height) && b.height > 60 && b.minHeight < 20 && !/^(stone|marble|limestone|sandstone|granite|travertine|brick)$/i.test(b.material ?? '')
    && !/^(dome|onion|round)$/i.test(b.roofShape ?? '') && !/^(church|cathedral|basilica|chapel|mosque|synagogue|monastery|civic|government|public|museum|palace|castle|monument|townhall|courthouse|parliament|fort)$/.test(b.kind)) return 'glass';
  const asia = region.id === 'east_asia' || region.id === 'japan';
  // (gates, walls and castles in China and Japan are timber and lacquer on a stone base too)
  const s = asia && (!b.lstyle || b.lstyle === 'castle') ? 'eastasian' : b.lstyle ?? (region.id === 'mena' ? 'islamic' : 'classical');
  return s === 'classical' ? 'stone' : s;
}
// colour words the map uses that three.js doesn't know (or knows as something garish)
const COLOUR_WORDS: Record<string, string> = {
  sand: '#e8d4a8', cream: '#f6ecd0', ochre: '#d8a850', terracotta: '#d0785a', brick: '#c8735a', stone: '#e6dccb', sandstone: '#e8c890',
  lightgrey: '#d8d8d8', lightgray: '#d8d8d8', darkgrey: '#8a8a90', darkgray: '#8a8a90', grey: '#b8b8bc', gray: '#b8b8bc', yellow: '#f6e08a',
  red: '#d86a5a', brown: '#a8785a', green: '#9ac89a', blue: '#a8c0e0', orange: '#f0a868', pink: '#f4c0c8', black: '#4a4850',
};
// building:material and roof:material, where no colour is mapped
const MATERIAL_TINTS: Record<string, string> = {
  brick: '#c8735a', stone: '#e6dccb', limestone: '#efe6d2', sandstone: '#e8c890', marble: '#fbf8f2', granite: '#c8c0bc',
  concrete: '#d8d4cc', plaster: '#f4ecdc', wood: '#b08058', timber_framing: '#f0e6d0', glass: '#a8d0ec', metal: '#c0c8d8',
  steel: '#b8c0d0', copper: '#6fbf9f', mirror: '#b8d8f0', adobe: '#d8a878', clay: '#d09068', cement_block: '#d0ccc4', tiles: '#e8e0d0',
};
const ROOF_MATERIAL_TINTS: Record<string, string> = {
  roof_tiles: '#c8644a', tile: '#c8644a', tiles: '#c8644a', slate: '#6a6a80', copper: '#6fbf9f', metal: '#a8b0c0', metal_sheet: '#a8b0c0',
  tin: '#b0b8c4', zinc: '#a0a8b8', lead: '#8a90a0', gold: '#f2c84a', glass: '#a8d0ec', thatch: '#c8a060', wood: '#9a6a48',
  concrete: '#c8c4bc', asphalt: '#7a7888', tar_paper: '#6a6878', eternit: '#a8a8a8', stone: '#d8d0c0', grass: '#7cc070', plants: '#7cc070',
};
const BRICK_TINTS = ['#ffffff', '#fff4ec', '#f4ecec', '#ffeedd', '#ece6f0'];

export { minRect as obb };

/** a mapped colour (#hex or a CSS name), softened toward the cel palette */
export function mappedColour(c?: string): THREE.Color | null {
  if (!c) return null;
  const t = c.trim().toLowerCase();
  const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.test(t) ? (t.startsWith('#') ? t : '#' + t) : null;
  const w = t.replace(/[\s_-]/g, '');
  const named = hex ? null : COLOUR_WORDS[w] ?? (w in THREE.Color.NAMES ? w : null);
  if (!hex && !named) return null;
  return new THREE.Color(hex ?? named!).lerp(new THREE.Color(0xffffff), 0.25);
}

// building:material, read as the wall finish of the houses round about
const MATERIAL_STYLE: Record<string, HouseStyle> = {
  brick: 'brick', wood: 'timber', timber_framing: 'timber', log: 'timber', plaster: 'render', stucco: 'render', render: 'render', stone: 'render',
  concrete: 'panel', cement_block: 'panel', panel: 'panel', vinyl: 'siding', siding: 'siding', weatherboard: 'siding', wood_siding: 'siding',
};
const localCache = new WeakMap<MapData, Region>();

/**
 * The region as this square's own map shows it: the country's profile (regionAt), leaned toward
 * what's actually tagged here. Where enough buildings carry building:material, building:colour or
 * roof:colour, the untagged ones round them take after them (a city mapped mostly in brick builds
 * its unmapped houses in brick too), and buses wear the livery of the operator running the routes.
 */
export function localRegion(md: MapData): Region {
  const have = localCache.get(md);
  if (have) return have;
  const base = regionAt(md.proj.lat0, md.proj.lon0);
  let r: Region = base;
  const bs = md.buildings.filter((b) => !b.part && !b.landmark && !b.solid);
  const styles = new Map<HouseStyle, number>();
  const walls: string[] = [], roofCols: string[] = [];
  let nm = 0;
  for (const b of bs) {
    const st = MATERIAL_STYLE[(b.material ?? '').toLowerCase()];
    if (st) { styles.set(st, (styles.get(st) ?? 0) + 1); nm++; }
    // (softened as a mapped colour is on the building itself)
    const wc = mappedColour(b.colour);
    if (wc) walls.push('#' + wc.lerp(new THREE.Color(0xffffff), 0.35).getHexString());
    const rc = mappedColour(b.roofColour);
    if (rc) roofCols.push('#' + rc.getHexString());
  }
  if (nm >= 25) r = { ...r, houseStyles: mixPairs(r.houseStyles, [...styles], Math.min(0.7, nm / 80)) };
  if (walls.length >= 25) { const t = Math.min(0.6, walls.length / 100); r = { ...r, houseTints: mixPal(r.houseTints, walls, t), flatTints: mixPal(r.flatTints, walls, t) }; }
  if (roofCols.length >= 15) r = { ...r, roofTints: mixPal(r.roofTints, roofCols, Math.min(0.6, roofCols.length / 60)) };
  const bus = transitLivery(md.transit?.operators);
  if (bus) r = { ...r, busPaint: bus };
  localCache.set(md, r);
  return r;
}

/** close enough to convex that rays from the centroid cross the outline once */
function convexish(ring: number[]) {
  const n = ring.length / 2;
  let hullArea = 0, area = 0;
  // area against the convex hull (gift wrap is fine for small rings)
  const pts = Array.from({ length: n }, (_, k) => [ring[k * 2], ring[k * 2 + 1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: number[][] = [], hi: number[][] = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of pts.reverse()) { while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
  const hull = lo.slice(0, -1).concat(hi.slice(0, -1));
  for (let k = 0; k < hull.length; k++) { const a = hull[k], b = hull[(k + 1) % hull.length]; hullArea += a[0] * b[1] - b[0] * a[1]; }
  for (let k = 0; k < n; k++) { const f = (k + 1) % n; area += ring[k * 2] * ring[f * 2 + 1] - ring[f * 2] * ring[k * 2 + 1]; }
  return Math.abs(area) / Math.max(1e-6, Math.abs(hullArea)) > 0.9;
}

type Acc = Soup;
const acc = soup;

export interface BuildingSet {
  infos: BuildingInfo[];
  group: THREE.Group;
  materials: THREE.MeshToonMaterial[];
  setNight(k: number): void;
}

/** what a tower is called, in a few languages */
const TOWER_NAME = /(^|\s)(torre|tower|turm|toren|tour|torn|wieża|башня)(\s|$)/i;

function guessLevels(b: Building, density: number, r: () => number) {
  const k = b.kind;
  // what it's for says more than what it's called
  switch (b.use) {
    case 'fuel': case 'greenhouse': return 1;
    case 'fire': return 2;
    case 'market': return b.area > 2500 ? 2 : 1;
    case 'school': return 2 + Math.round(r() * 1.2 + density);
    case 'hospital': return 3 + Math.round(r() * 3 + density * 4);
    case 'parking': return 3 + Math.round(r() * 3);
    // kiosks, shops and cafés in the lanes; the big ones are ride halls, about as tall as a warehouse
    case 'park': return b.area < 70 ? 1 : b.area < 500 ? 1 + Math.round(r()) : b.area < 1800 ? 2 + Math.round(r()) : 3 + Math.round(r() * 0.8);
  }
  // a tower (a medieval town's, a belfry, a castle keep): slender and tall, about five times its width
  if (b.area < 400 && (k === 'tower' || TOWER_NAME.test(b.name ?? ''))) return Math.round(Math.min(50, Math.max(12, Math.sqrt(b.area) * 5)) / 3.2);
  if (/^(garage|garages|shed|carport|hut|kiosk|cabin|toilets|service|transformer_tower|bunker)$/.test(k)) return 1;
  if (/^(house|detached|semidetached_house|bungalow|farm|static_caravan)$/.test(k)) return 2;
  if (k === 'terrace') return 3;
  if (/^(industrial|warehouse|manufacture|hangar|barn|greenhouse|farm_auxiliary)$/.test(k)) return 2;
  if (/^(church|cathedral|mosque|temple|chapel)$/.test(k)) return 4;
  if (k === 'school' || k === 'kindergarten' || k === 'terminal') return 3;
  // (nobody has mapped it, so it's no landmark tower: a few floors, the small ones fewer)
  if (b.traced) return b.area < 45 ? 1 + Math.round(r() * 1.6) : b.area < 350 ? 2 + Math.round(r() * 2.2) : 1 + Math.round(r() * (1 + density * 3));
  if (b.area < 60) return 1 + Math.round(r() * 1.5 + density * 2);
  const base = /^(apartments|residential|dormitory|hotel)$/.test(k) ? 4 : /^(commercial|office|retail)$/.test(k) ? 4 : 2;
  // a plain "building" out on its own (a farm, a mountain hut, an observatory's offices) stays low:
  // the random extra floors come with the neighbourhood's density
  const spread = base === 2 ? 1 + density * 12 : 2 + density * 10;
  return Math.max(1, Math.round(base * (0.5 + density) + r() * spread * Math.min(1, b.area / 400)));
}

/** greedy colouring of the footprint-neighbour graph into 8 steps (0..7), smallest free step first */
function layerSteps(bs: MapData['buildings']): Uint8Array {
  const n = bs.length, steps = new Uint8Array(n);
  const bb = bs.map((b) => { const r = bounds(b.outer); return [r.minX - 0.5, r.maxX + 0.5, r.minZ - 0.5, r.maxZ + 0.5]; });
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => bb[a][0] - bb[b][0]);
  const nb: number[][] = Array.from({ length: n }, () => []);
  for (let oi = 0; oi < n; oi++) {
    const a = order[oi], A = bb[a];
    for (let oj = oi + 1; oj < n; oj++) {
      const b = order[oj], B = bb[b];
      if (B[0] > A[1]) break;
      if (B[3] < A[2] || B[2] > A[3]) continue;
      nb[a].push(b); nb[b].push(a);
    }
  }
  // most-connected first, so the crowded clusters get distinct steps
  const byDeg = Array.from({ length: n }, (_, i) => i).sort((a, b) => nb[b].length - nb[a].length);
  const done = new Uint8Array(n);
  for (const i of byDeg) {
    let used = 0;
    for (const j of nb[i]) if (done[j]) used |= 1 << steps[j];
    let c = 0;
    while (c < 8 && used & (1 << c)) c++;
    steps[i] = c < 8 ? c : i % 8;
    done[i] = 1;
  }
  return steps;
}

/**
 * A street the map runs right through a building at ground level (no tunnel or passage tagged):
 * a deck, a station concourse or an office block built over the road (Shibuya's west deck, the
 * bridges between station buildings). On the ground it would be a wall across the street. Lift it
 * clear of the traffic instead, so the street runs on underneath. A road that only clips a corner
 * is left as it is. Returns how many were lifted.
 */
export function liftOverRoads(md: MapData) {
  const CLEAR = 5, RUN = 8;
  const streets = md.roads.filter((r) => !r.bridge && r.layer === 0 && (r.car || r.cls === 'pedestrian'));
  // nodes where streets meet: a street ending there carries on as another
  const uses = new Map<number, number>();
  for (const r of streets) for (const nd of [r.nodes[0], r.nodes[r.nodes.length - 1]]) if (nd) uses.set(nd, (uses.get(nd) ?? 0) + 1);
  // every street every metre, on a coarse grid (x, z, street, along, and whether this point is a
  // street end that stops there)
  const C = 50, grid = new Map<number, number[]>(), pts: number[] = [];
  streets.forEach((r, ri) => {
    const p = r.pts, n = p.length / 2;
    const deadA = !((uses.get(r.nodes[0]) ?? 0) > 1), deadB = !((uses.get(r.nodes[n - 1]) ?? 0) > 1);
    let along = 0;
    for (let i = 1; i < n; i++) {
      const L = Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
      for (let s = i === 1 ? 0 : 1; s <= L; s += 1) {
        const x = p[i * 2 - 2] + ((p[i * 2] - p[i * 2 - 2]) * s) / L, z = p[i * 2 - 1] + ((p[i * 2 + 1] - p[i * 2 - 1]) * s) / L;
        const dead = (i === 1 && s === 0 && deadA) || (i === n - 1 && s + 1 > L && deadB);
        const k = pts.length; pts.push(x, z, ri, along + s, dead ? 1 : 0);
        const key = Math.floor(x / C) * 100003 + Math.floor(z / C);
        let l = grid.get(key); if (!l) grid.set(key, l = []); l.push(k);
      }
      along += L;
    }
  });
  let lifted = 0; const more: MapData['buildings'] = [];
  for (const b of md.buildings) {
    if (b.minHeight > 1 || b.solid || b.landmark) continue;
    const bb = bounds(b.outer);
    // the street points inside the footprint, per street: how far along each one runs inside
    const per = new Map<number, { lo: number; hi: number; dead: boolean }>();
    for (let gx = Math.floor(bb.minX / C); gx <= Math.floor(bb.maxX / C); gx++) for (let gz = Math.floor(bb.minZ / C); gz <= Math.floor(bb.maxZ / C); gz++) {
      for (const k of grid.get(gx * 100003 + gz) ?? []) {
        const x = pts[k], z = pts[k + 1];
        if (x < bb.minX || x > bb.maxX || z < bb.minZ || z > bb.maxZ) continue;
        if (!pointInRing(x, z, b.outer) || b.holes.some((h) => pointInRing(x, z, h))) continue;
        const ri = pts[k + 2], d = pts[k + 3];
        const e = per.get(ri);
        if (!e) per.set(ri, { lo: d, hi: d, dead: !!pts[k + 4] });
        else { e.lo = Math.min(e.lo, d); e.hi = Math.max(e.hi, d); e.dead ||= !!pts[k + 4]; }
      }
    }
    // a street that stops dead inside isn't running through (a service way into a loading bay)
    let best = 0;
    for (const e of per.values()) if (!e.dead) best = Math.max(best, e.hi - e.lo);
    if (best < RUN) continue;
    // a driveway through a corner of a hall, a lane under an arch: the building stays where it is, and
    // only what's over the road is left open. (A deck or a bridge is mostly road underneath.)
    const inside = [...per.entries()].filter(([, e]) => !e.dead), share = inside.reduce((n, [ri, e]) => n + (e.hi - e.lo) * streets[ri].width, 0) / b.area;
    const h = isFinite(b.height) ? b.height : 0;
    // a slab of a deck keeps a few metres of itself; a taller building stands on the clearance
    const clear = h && h < CLEAR + 3 ? Math.max(3.2, h - 2.5) : CLEAR;
    if (share < 0.2 && !(h && h < clear + 0.4)) {
      const cut = undercut(b, inside.map(([ri]) => streets[ri]), clear);
      if (cut) { b.minHeight = clear; more.push(...cut); lifted++; continue; }
      // (nothing but a service lane, and no way to cut it: that's a door to a yard, not a street)
      if (inside.every(([ri]) => streets[ri].cls === 'service')) continue;
    }
    b.minHeight = clear;
    lifted++;
  }
  md.buildings.push(...more);
  return lifted;
}

/**
 * The ground floor of a building with streets running through it: its outline, courtyards and all, less
 * a strip along each street. Null if that can't be worked out, or leaves next to nothing.
 */
function undercut(b: MapData['buildings'][number], streets: MapData['roads'], top: number): MapData['buildings'] | null {
  type Ring = [number, number][];
  const ring = (r: Pts): Ring => Array.from({ length: r.length / 2 }, (_, i) => [r[i * 2], r[i * 2 + 1]] as [number, number]), bb = bounds(b.outer), strips: Ring[][] = [];
  for (const r of streets) {
    const w = r.width / 2 + 1.3, p = r.pts;
    for (let i = 2; i < p.length; i += 2) {
      const ax = p[i - 2], az = p[i - 1], bx = p[i], bz = p[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue;
      if (Math.max(ax, bx) < bb.minX - w || Math.min(ax, bx) > bb.maxX + w || Math.max(az, bz) < bb.minZ - w || Math.min(az, bz) > bb.maxZ + w) continue;
      // each stretch a little long, so the bends join up
      const ux = (bx - ax) / L, uz = (bz - az) / L, k = w * 0.55, c = (x: number, z: number, s: number): [number, number] => [x - uz * w * s, z + ux * w * s];
      const x0 = ax - ux * k, z0 = az - uz * k, x1 = bx + ux * k, z1 = bz + uz * k;
      strips.push([[c(x0, z0, 1), c(x1, z1, 1), c(x1, z1, -1), c(x0, z0, -1)]]);
    }
  }
  if (!strips.length) return null;
  let left: Ring[][];
  try { left = polygonClipping.difference([ring(b.outer), ...b.holes.map(ring)], ...strips); } catch { return null; }
  const out: MapData['buildings'] = [], way = ringArea(b.outer) > 0, flat = (r: Ring): Pts => r.slice(0, -1).flat(); let sum = 0;
  for (const poly of left) {
    const outer = flat(poly[0]), holes = poly.slice(1).map(flat).filter((h) => Math.abs(ringArea(h)) > 2), area = Math.abs(ringArea(outer)) - holes.reduce((n, h) => n + Math.abs(ringArea(h)), 0);
    if (area < 12) continue;
    sum += area;
    out.push({ ...b, outer: orient(outer, way), holes: holes.map((h) => orient(h, b.holes.length ? ringArea(b.holes[0]) > 0 : !way)), area, height: top, minHeight: 0, tagged: true, part: true, roofShape: 'flat', roofHeight: undefined, roofIncluded: false, arena: false });
  }
  return sum > b.area * 0.4 ? out : null;
}

/**
 * `split`: balconies, bays and rooftop clutter go into meshes of their own per chunk (marked
 * userData.detail), so they can be hidden past a detail distance; otherwise they're merged into
 * the walls and roofs (fewer draw calls when everything is drawn anyway).
 */
/** a facade family's designs */
function familyDesigns(k: string, region: Region): string[] {
  return k.startsWith('house:') ? ['v0', 'v1', 'v2', 'v3'] : k === 'glass' ? ['', 'ribbon', 'fins', 'diagrid']
    : k === 'flats' ? (region.flats ?? FLATS_BY_REGION[region.id] ?? FLATS_BY_REGION.na).map((d) => d === 'modern' ? '' : d) : k === 'shed' ? ['', 'warehouse', 'tiltup', 'blockwork'] : k === 'park' ? ['storybook', 'showbox', 'bigtop', 'rockwork'] : [];
}
/** what it takes to paint design d of family k, the nth of the houses or of the rest */
function designJob(k: string, d: number, nth: number, region: Region) {
  const house = k.startsWith('house:'), seed = (house ? 34 : 31) + nth, design = familyDesigns(k, region)[d] ?? '';
  return { key: [k, seed, d, design].join('|'), paint: () => paintDesign(house ? 'house' : (k as Facade), seed, d, house ? (k.slice(6) as HouseStyle) : undefined, design) };
}
/** the shop fronts, seeded by the square, so each city's walls carry their own posters and tags; in the local language (a little) */
function storeJob(lat: number, lon: number) {
  const seed = 53 + ((Math.round(lat * 100) * 7919 + Math.round(lon * 100) * 31) & 0xffff);
  return { key: `${lat},${lon}`, paint: () => paintStorefronts(seed, localeAt(lat, lon), townAt(lat, lon)) };
}
async function slowly<T>(it: Generator<void, T>, stop?: AbortSignal): Promise<T | null> {
  for (;;) { const r = it.next(); if (r.done) return r.value; await pause(); if (stop?.aborted) return null; }
}

interface Ahead { designs: Map<string, Design>; store: { key: string; set: Storefronts } | null; done: Promise<void> }
let ahead: Ahead | null = null;
function dropAhead() {
  const s = ahead?.store?.set;
  if (s) for (const t of [s.map.tex, s.lit.tex, s.glass.tex, s.signs]) t.dispose();
  ahead = null;
}
/**
 * Paint the walls and shop fronts this place is likely to need while its map is still downloading
 * (they depend on where it is, not on what's mapped). buildBuildings paints whatever this didn't:
 * a landmark's stone, or a wall finish only the map knew about.
 */
export function paintAhead(lat: number, lon: number, stop: AbortSignal) {
  dropAhead();
  const mine: Ahead = (ahead = { designs: new Map(), store: null, done: Promise.resolve() });
  stop.addEventListener('abort', () => { if (ahead === mine) dropAhead(); }, { once: true });
  mine.done = (async () => {
    await Promise.all([loadCountries(), gameFonts()]);
    const region = regionAt(lat, lon);
    const houses = [...new Set(region.houseStyles.map(([st]) => 'house:' + st))];
    for (const list of [['glass', 'flats', 'shed'], houses]) for (const [n, k] of list.entries()) for (let d = 0; d < Math.min(4, Math.max(1, familyDesigns(k, region).length)); d++) {
      await pause();
      if (stop.aborted) return;
      const job = designJob(k, d, n, region);
      mine.designs.set(job.key, job.paint());
    }
    const job = storeJob(lat, lon), set = await slowly(job.paint(), stop);
    if (set && ahead === mine) mine.store = { key: job.key, set };
    await paintRooms(pause, stop);
  })().catch((e) => console.warn('painting ahead', e));
}

/**
 * The walls with a corner room or a big one behind them (see RoomKind in rooms.ts), out of a welded
 * lot: a second geometry with the same vertices, and the rest left in the first. Null if there are none.
 */
function special(g: THREE.BufferGeometry): THREE.BufferGeometry | null {
  const ix = g.index!.array, uv = g.getAttribute('uv').array, box = g.getAttribute('aCornerBox')?.array, n = ix.length;
  const is = (t: number) => { const v = ix[t]; return uv[v * 2] >= 512 || (!!box && box[v * 4] > 0); };
  let k = 0;
  for (let t = 0; t < n; t += 3) if (is(t)) k++;
  if (!k) return null;
  const A = ix instanceof Uint16Array ? Uint16Array : Uint32Array, a = new A(n - k * 3), b = new A(k * 3);
  for (let t = 0, p = 0, q = 0; t < n; t += 3) { if (is(t)) { b[q++] = ix[t]; b[q++] = ix[t + 1]; b[q++] = ix[t + 2]; } else { a[p++] = ix[t]; a[p++] = ix[t + 1]; a[p++] = ix[t + 2]; } }
  const o = new THREE.BufferGeometry();
  for (const name in g.attributes) o.setAttribute(name, g.attributes[name]);
  o.setIndex(new THREE.BufferAttribute(b, 1)); g.setIndex(new THREE.BufferAttribute(a, 1));
  o.boundingSphere = g.boundingSphere;
  return o;
}

export async function buildBuildings(md: MapData, world: World, chunks = 8, region: Region = localRegion(md), split = false, interiors: Interiors | null = null): Promise<BuildingSet> {
  const half = md.half, rnd = mulberry32(99);
  // gates through courtyard blocks and bowls in stadiums: cut into the footprints before anything is built
  const courts = carveCourts(md);
  // and rooms to skate into: chosen here, hollowed out as their building goes up
  const rooms = interiors ? await steps(planInteriors(md, world, courts)) : null;
  await pause();
  // neighbourhood density: footprint coverage on a 50 m grid, smoothed
  const G = Math.ceil((half * 2) / 50), cov = new Float32Array(G * G);
  const cell = (x: number, z: number) => Math.min(G - 1, Math.max(0, Math.floor((x + half) / 50))) + Math.min(G - 1, Math.max(0, Math.floor((z + half) / 50))) * G;
  for (const b of md.buildings) { const [cx, cz] = ringCentroid(b.outer); cov[cell(cx, cz)] += b.area / 2500; }
  const dens = new Float32Array(G * G);
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    let s = 0, w = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= G || jj >= G) continue; s += cov[jj * G + ii]; w++; }
    dens[j * G + i] = Math.min(1, (s / w) * 1.6);
  }
  // houses come in the region's wall finishes, each its own texture
  const kinds: string[] = [...new Set(['glass', 'flats', 'shed', ...md.buildings.filter((b) => b.landmark).map((b) => monumentStyle(b, region)),
    // (a town's stone tower that isn't a mapped landmark still dresses in stone)
    ...(md.buildings.some((b) => !b.landmark && b.area < 400 && (b.kind === 'tower' || TOWER_NAME.test(b.name ?? ''))) ? ['stone'] : []), ...(md.buildings.some((b) => b.use === 'park') ? ['park'] : []), ...region.houseStyles.map(([st]) => 'house:' + st)])];
  // a family has up to four designs, so its walls still differ building to building; which one is
  // said by the wall's v (k * 256 + v)
  const designsOf = (k: string) => familyDesigns(k, region);
  // every design of every family is a layer of one texture array; family i's start at layer0[i]
  const counts = kinds.map((k) => (designsOf(k).length > 1 ? 4 : 1)), layer0: number[] = [];
  let layerN = 0;
  for (const n of counts) { layer0.push(layerN); layerN += n; }
  const wallSet = facadeLayers(layerN);
  // (most of them were painted while the map downloaded: see paintAhead)
  await ahead?.done;
  for (const [i, k] of kinds.entries()) for (let d = 0; d < counts[i]; d++) {
    const job = designJob(k, d, kinds.filter((x) => x.startsWith('house:') === k.startsWith('house:')).indexOf(k), region);
    const px = ahead?.designs.get(job.key) ?? job.paint();
    ahead?.designs.delete(job.key);
    wallSet.map.set(layer0[i] + d, px.map); wallSet.lit.set(layer0[i] + d, px.lit); wallSet.glass.set(layer0[i] + d, px.glass);
    await pause();
  }
  // (walls with a corner room or a big one behind them have a shader of their own: see RoomKind)
  const [wallMat, wallMatX] = [0, 1].map(() => new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: GRADIENT_3, vertexColors: true, emissive: 0xffffff, emissiveIntensity: 0 }));
  // rooms behind the windows (towers get deeper office floors)
  const gl = kinds.indexOf('glass');
  addRooms(wallMat, wallSet, 3.6, [layer0[gl], layer0[gl] + counts[gl]], undefined, ROOM_KINDS.plain);
  addRooms(wallMatX, wallSet, 3.6, [layer0[gl], layer0[gl] + counts[gl]], undefined, ROOM_KINDS.any);
  // roofs are seen from below too (eaves, canopies, parts raised over an arch or a passage): both sides drawn
  const roofMat = toon(0xffffff, { vertexColors: true, bands: 3, detail: true, map: roofTexture(77), side: THREE.DoubleSide });
  // street level: shop fronts, shutters and tags under anything that isn't a house
  // the shop fronts speak the local language (a little)
  // (seeded by the square, so each city's walls carry their own posters and tags)
  const strip = storeJob(md.proj.lat0, md.proj.lon0);
  let store = ahead?.store?.key === strip.key ? ahead.store.set : null;
  if (store) ahead!.store = null; else store = (await slowly(strip.paint()))!;
  dropAhead();
  const [storeMat, storeMatX] = [0, 1].map(() => new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: GRADIENT_3, vertexColors: true, emissive: 0xffffff, emissiveIntensity: 0 }));
  addRooms(storeMat, store, 4, [0, 0], store, ROOM_KINDS.store);
  addRooms(storeMatX, store, 4, [0, 0], store, ROOM_KINDS['store corner']);
  await pause();
  /** the shop fronts along an arcade */
  let innerMat: THREE.MeshToonMaterial | null = null;
  const decorQ: (() => void)[] = [];
  const stores: Acc[] = Array.from({ length: chunks * chunks }, () => acc());
  const C = chunks, cs = (half * 2) / C;
  const walls: Acc[][] = Array.from({ length: C * C }, () => kinds.map(() => acc()));
  const roofs: Acc[] = Array.from({ length: C * C }, () => acc());
  // the small stuff, when it's kept apart (see `split`)
  const dWalls: Acc[][] = split ? Array.from({ length: C * C }, () => kinds.map(() => acc())) : walls;
  /** the low lips round roofs: half of all there is up there */
  const lips: Acc[] = Array.from({ length: C * C }, () => acc());
  /** those on a wall or a narrow wing, where they're most of the top and its colour */
  const rims: Acc[] = Array.from({ length: C * C }, () => acc());
  const dRoofs: Acc[] = split ? Array.from({ length: C * C }, () => acc()) : roofs;
  const infos: BuildingInfo[] = [];
  const col = new THREE.Color();

  const tileMat = toon(0xffffff, { vertexColors: true, bands: 3, detail: false, map: shingleTexture(5), side: THREE.DoubleSide });
  const tinMat = toon(0xffffff, { vertexColors: true, bands: 3, detail: false, map: tinTexture(6), side: THREE.DoubleSide });
  const tiles: Acc[] = Array.from({ length: C * C }, () => acc());
  const tins: Acc[] = Array.from({ length: C * C }, () => acc());
  /** push a flat-shaded triangle, wound so its normal faces `up` (roughly) */
  const tri = (a: Acc, p: number[][], uvs: number[][], c: number[], up: number[]) => {
    const ux = p[1][0] - p[0][0], uy = p[1][1] - p[0][1], uz = p[1][2] - p[0][2];
    const vx = p[2][0] - p[0][0], vy = p[2][1] - p[0][1], vz = p[2][2] - p[0][2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    let ord = [0, 1, 2];
    if (nx * up[0] + ny * up[1] + nz * up[2] < 0) { ord = [0, 2, 1]; nx = -nx; ny = -ny; nz = -nz; }
    for (const i of ord) { a.pos.push(p[i][0], p[i][1], p[i][2]); a.nor.push(nx, ny, nz); a.uv.push(uvs[i][0], uvs[i][1]); a.col.push(c[0], c[1], c[2]); }
  };
  type Box = ReturnType<typeof minRect>;
  /**
   * A gable or hip roof over the house's rectangle: overhanging tiled planes (and their dark
   * undersides), wall-coloured gable ends, sometimes a chimney. It's skateable: the slopes are a
   * surface, the ridge and the gutters are grind rails.
   */
  const pitchedRoof = (o: Box, eave: number, rise: number, ci: number, wall: number[], base: number, fill: number, wa: Acc, tin: boolean, shape?: 'gable' | 'hip', tint?: THREE.Color | null, vo = 0, dutch = false) => {
    const c = Math.cos(o.ang), s = Math.sin(o.ang);
    const W = (u: number, v: number, y: number) => [o.cx + u * c - v * s, y, o.cz + u * s + v * c];
    // gables only on true rectangles (an L-shape would leave a gable end hanging over its notch)
    // (unless the map says which it is)
    const gable = shape ? shape === 'gable' : fill > 0.88 && rnd() < (o.hl / o.hw > 1.25 ? region.gable : region.gable * 0.45);
    // (a Dutch gable stands up past the roof at each end, and the roof stops at it)
    const { hl, hw } = o, ov = dutch ? 0.06 : 0.45, slope = rise / hw;
    const ridgeH = hl - (gable ? 0 : hw); // half length of the ridge line
    const ridgeY = eave + rise, eY = eave - ov * slope;
    const tc = tint ?? new THREE.Color(region.roofTints[Math.floor(rnd() * region.roofTints.length)]);
    const t = [tc.r, tc.g, tc.b], under = [tc.r * 0.45, tc.g * 0.45, tc.b * 0.5];
    const ta = (tin ? tins : tiles)[ci];
    const run = Math.hypot(hw + ov, rise + ov * slope);
    // the two long slopes (trapezoids for a hip, rectangles for a gable)
    for (const sv of [1, -1]) {
      const E0 = W(-hl - ov, sv * (hw + ov), eY), E1 = W(hl + ov, sv * (hw + ov), eY);
      const R0 = W(-(gable ? hl + ov : ridgeH), 0, ridgeY), R1 = W(gable ? hl + ov : ridgeH, 0, ridgeY);
      const uv = [[(-hl - ov) / 2, 0], [(hl + ov) / 2, 0], [(gable ? hl + ov : ridgeH) / 2, run / 2], [-(gable ? hl + ov : ridgeH) / 2, run / 2]];
      const up = [-s * sv * 0.5, 1, c * sv * 0.5];
      tri(ta, [E0, E1, R1], [uv[0], uv[1], uv[2]], t, up); tri(ta, [E0, R1, R0], [uv[0], uv[2], uv[3]], t, up);
      const d = 0.14, dn = [0, -1, 0];
      const lo = (p: number[]) => [p[0], p[1] - d, p[2]];
      tri(ta, [lo(E0), lo(E1), lo(R1)], uv.slice(0, 3), under, dn); tri(ta, [lo(E0), lo(R1), lo(R0)], [uv[0], uv[2], uv[3]], under, dn);
      // fascia board along the eave
      const F0 = W(-hl - ov, sv * (hw + ov), eY - d), F1 = W(hl + ov, sv * (hw + ov), eY - d);
      const out = [-s * sv, 0, c * sv];
      tri(ta, [E0, E1, F1], [[0, 0], [0, 0], [0, 0]], [0.95, 0.95, 0.98], out); tri(ta, [E0, F1, F0], [[0, 0], [0, 0], [0, 0]], [0.95, 0.95, 0.98], out);
    }
    for (const su of [1, -1]) {
      if (gable && dutch) {
        // a stepped or neck gable: the end wall climbs past the roof in steps to a narrow top
        const neck = rnd() < 0.35, steps = neck ? 1 : 3;
        const tw = hw * (neck ? 0.38 : 0.26), ytop = ridgeY + (neck ? 1.4 : 0.8);
        const roofAt = (v: number) => eave + rise * (1 - Math.abs(v) / hw);
        const d = (hw - tw) / steps;
        const left: number[][] = [[-hw, eave]];
        for (let k = 0; k < steps; k++) {
          const x0 = -hw + k * d, x1 = x0 + d, yk = roofAt(x1) + (neck ? 0.25 : 0.45);
          left.push([x0, yk], [x1, yk]);
        }
        left.push([-tw, ytop]);
        const outline = [...left, ...left.slice().reverse().map(([v, y]) => [-v, y])];
        const tv = (y: number) => vo + (y - base) / 12.8;
        const nrm = [su * c, 0, su * s], back = [-su * c, 0, -su * s];
        const C = W(su * hl, 0, eave);
        world.add(new Oriented(o.cx, o.cz, o.ang, eave, Math.min(su * hl, su * (hl - 0.2)), Math.max(su * hl, su * (hl - 0.2)), -hw, hw, (_, v) => (Math.abs(v) < tw ? ytop : left[2 + 2 * Math.min(steps - 1, Math.floor((hw - Math.abs(v)) / d))][1]) - eave, 'gable'));
        for (let i = 0; i < outline.length - 1; i++) {
          const [va, ya] = outline[i], [vb, yb] = outline[i + 1];
          if (Math.abs(va - vb) < 1e-4 && Math.abs(ya - yb) < 1e-4) continue;
          const A = W(su * hl, va, ya), B = W(su * hl, vb, yb);
          const uvs = [[hw / 12, tv(eave)], [(va + hw) / 12, tv(ya)], [(vb + hw) / 12, tv(yb)]];
          tri(wa, [C, A, B], uvs, wall, nrm);
          // its back, seen from the roof
          const Ci = W(su * (hl - 0.2), 0, eave), Ai = W(su * (hl - 0.2), va, ya), Bi = W(su * (hl - 0.2), vb, yb);
          tri(wa, [Ci, Ai, Bi], uvs, wall, back);
        }
      } else if (gable) {
        // gable end: a wall triangle up to the ridge, with the facade (an attic window) on it
        const A = W(su * hl, -hw, eave), B = W(su * hl, hw, eave), R = W(su * hl, 0, ridgeY);
        const tv = (y: number) => vo + (y - base) / 12.8;
        tri(wa, [A, B, R], [[0, tv(eave)], [(2 * hw) / 12, tv(eave)], [hw / 12, tv(ridgeY)]], wall, [su * c, 0, su * s]);
        // the verge: tile edge over the gable
        const V0 = W(su * (hl + ov), -(hw + ov), eY), V1 = W(su * (hl + ov), hw + ov, eY), VR = W(su * (hl + ov), 0, ridgeY);
        const lo = (p: number[]) => [p[0], p[1] - 0.14, p[2]];
        tri(ta, [V0, VR, lo(VR)], [[0, 0], [0, 0], [0, 0]], [0.95, 0.95, 0.98], [su * c, 0, su * s]); tri(ta, [V0, lo(VR), lo(V0)], [[0, 0], [0, 0], [0, 0]], [0.95, 0.95, 0.98], [su * c, 0, su * s]);
        tri(ta, [V1, VR, lo(VR)], [[0, 0], [0, 0], [0, 0]], [0.95, 0.95, 0.98], [su * c, 0, su * s]); tri(ta, [V1, lo(VR), lo(V1)], [[0, 0], [0, 0], [0, 0]], [0.95, 0.95, 0.98], [su * c, 0, su * s]);
      } else {
        // hip end: a tiled triangle sloping up to the ridge end
        const E0 = W(su * (hl + ov), -(hw + ov), eY), E1 = W(su * (hl + ov), hw + ov, eY), R = W(su * ridgeH, 0, ridgeY);
        const up = [su * c * 0.5, 1, su * s * 0.5];
        tri(ta, [E0, E1, R], [[-(hw + ov) / 2, 0], [(hw + ov) / 2, 0], [0, run / 2]], t, up);
        const lo = (p: number[]) => [p[0], p[1] - 0.14, p[2]];
        tri(ta, [lo(E0), lo(E1), lo(R)], [[0, 0], [0, 0], [0, 0]], under, [0, -1, 0]);
      }
    }
    // ridge cap
    const r0 = W(-(gable ? hl + ov : ridgeH), 0, ridgeY + 0.06), r1 = W(gable ? hl + ov : ridgeH, 0, ridgeY + 0.06);
    const cap = [t[0] * 0.75, t[1] * 0.75, t[2] * 0.75];
    for (const sv of [1, -1]) {
      const q0 = W(-(gable ? hl + ov : ridgeH), sv * 0.18, ridgeY - 0.06), q1 = W(gable ? hl + ov : ridgeH, sv * 0.18, ridgeY - 0.06);
      tri(ta, [q0, q1, r1], [[0, 0], [0, 0], [0, 0]], cap, [0, 1, 0]); tri(ta, [q0, r1, r0], [[0, 0], [0, 0], [0, 0]], cap, [0, 1, 0]);
    }
    // a chimney on some
    if (rnd() < 0.4) {
      const cu = (rnd() < 0.5 ? -1 : 1) * Math.min(hl * 0.55, Math.max(0, ridgeH - 0.6)), cv = hw * (rnd() < 0.5 ? 0.35 : -0.35);
      const y0 = eave + rise * (1 - Math.abs(cv) / hw) - 0.4, y1 = ridgeY + 0.9, k = 0.38;
      const brick = [0.66, 0.3, 0.24];
      const P = (du: number, dv: number, y: number) => W(cu + du, cv + dv, y);
      const faces: [number[], number[], number[]][] = [
        [[k, -k], [k, k], [c, 0, s]], [[-k, k], [-k, -k], [-c, 0, -s]], [[k, k], [-k, k], [-s, 0, c]], [[-k, -k], [k, -k], [s, 0, -c]],
      ];
      for (const [p0, p1, n] of faces) {
        const a = P(p0[0], p0[1], y0), b2 = P(p1[0], p1[1], y0), a1 = P(p0[0], p0[1], y1), b1 = P(p1[0], p1[1], y1);
        tri(ta, [a, b2, b1], [[0, 0], [0, 0], [0, 0]], brick, n); tri(ta, [a, b1, a1], [[0, 0], [0, 0], [0, 0]], brick, n);
      }
      const T = [P(-k, -k, y1), P(k, -k, y1), P(k, k, y1), P(-k, k, y1)];
      tri(ta, [T[0], T[1], T[2]], [[0, 0], [0, 0], [0, 0]], [0.3, 0.2, 0.25], [0, 1, 0]); tri(ta, [T[0], T[2], T[3]], [[0, 0], [0, 0], [0, 0]], [0.3, 0.2, 0.25], [0, 1, 0]);
      world.add(new Oriented(o.cx + cu * c - cv * s, o.cz + cu * s + cv * c, o.ang, y0, -k, k, -k, k, () => y1 - y0, 'chimney'));
    }
    // collision: the slopes over the footprint (not the overhang, so pavements stay clear)
    world.add(new Oriented(o.cx, o.cz, o.ang, eave, -hl, hl, -hw, hw, (u, v) => {
      const h = gable ? rise * (1 - Math.abs(v) / hw) : rise * Math.min(1 - Math.abs(v) / hw, (hl - Math.abs(u)) / hw);
      return h;
    }, 'roof'));
    // the ridge and both gutters grind
    if (ridgeH > 1) world.addRail(new Rail(new THREE.Vector3(...W(-ridgeH, 0, ridgeY + 0.05)), new THREE.Vector3(...W(ridgeH, 0, ridgeY + 0.05)), 'roof ridge', 'coping'));
    for (const sv of [1, -1]) world.addRail(new Rail(new THREE.Vector3(...W(-hl + 0.3, sv * hw, eave + 0.06)), new THREE.Vector3(...W(hl - 0.3, sv * hw, eave + 0.06)), 'gutter', 'coping'));
  };

  /**
   * Roofs that rise to a point over the middle of the footprint, built as shrinking copies of
   * the outline: pyramids and cones (straight), domes (a quarter circle) and onions (a bulb and a
   * spike). Skateable: the height at a point is the profile at its fraction of the way out.
   */
  const apexRoof = (b: Building, top: number, rise: number, kind: 'pyramid' | 'dome' | 'onion' | 'shikhara', tint: THREE.Color, ra: Acc) => {
    const ring = b.outer, n = ring.length / 2;
    const [cx, cz] = ringCentroid(ring);
    // profile: (scale of the outline, height fraction) from the eave up
    const prof: [number, number][] = kind === 'pyramid' ? [[1, 0], [0, 1]]
      : kind === 'dome' ? Array.from({ length: 7 }, (_, k) => { const a = (k / 6) * Math.PI / 2; return [Math.cos(a), Math.sin(a)] as [number, number]; })
        : kind === 'shikhara' ? [[0.92, 0], [0.92, 0.08], [0.86, 0.1], [0.86, 0.22], [0.8, 0.24], [0.78, 0.38], [0.72, 0.4], [0.68, 0.54], [0.6, 0.56], [0.54, 0.68], [0.46, 0.7], [0.38, 0.8], [0.3, 0.83], [0.24, 0.86], [0.08, 0.9], [0.02, 1]]
        : [[1, 0], [1.12, 0.12], [1.18, 0.26], [1.08, 0.42], [0.78, 0.58], [0.4, 0.72], [0.14, 0.84], [0.04, 1]];
    const P = (k: number, j: number) => { const [f, h] = prof[j]; return [cx + (ring[k * 2] - cx) * f, top + h * rise, cz + (ring[k * 2 + 1] - cz) * f]; };
    const c = [tint.r, tint.g, tint.b];
    for (let j = 0; j < prof.length - 1; j++) for (let k = 0; k < n; k++) {
      const f = (k + 1) % n;
      const a = P(k, j), b2 = P(f, j), a1 = P(k, j + 1), b1 = P(f, j + 1);
      const mx = (a[0] + b2[0]) / 2 - cx, mz = (a[2] + b2[2]) / 2 - cz, ml = Math.hypot(mx, mz) || 1;
      const up = [mx / ml, 0.6, mz / ml];
      // a shikhara's courses: bands of carving, alternately shaded, and its ribs
      const cc = kind === 'shikhara' ? (j % 2 ? [c[0] * 0.82, c[1] * 0.8, c[2] * 0.82] : k % 2 ? [c[0] * 0.94, c[1] * 0.93, c[2] * 0.94] : c) : c;
      tri(ra, [a, b2, b1], [[0, 0], [0, 0], [0, 0]], cc, up);
      if (prof[j + 1][0] > 0.001) tri(ra, [a, b1, a1], [[0, 0], [0, 0], [0, 0]], cc, up);
    }
    // a finial
    if (kind !== 'pyramid' || rise > 4) {
      const y = top + rise, h = Math.max(0.8, rise * 0.25), gold = [1, 0.82, 0.3];
      for (let k = 0; k < 6; k++) {
        const a0 = (k / 6) * Math.PI * 2, a1 = ((k + 1) / 6) * Math.PI * 2, r = 0.12;
        tri(ra, [[cx + Math.cos(a0) * r, y, cz + Math.sin(a0) * r], [cx + Math.cos(a1) * r, y, cz + Math.sin(a1) * r], [cx, y + h, cz]], [[0, 0], [0, 0], [0, 0]], gold, [Math.cos((a0 + a1) / 2), 0.3, Math.sin((a0 + a1) / 2)]);
      }
    }
    // collision: fraction of the way out to the outline along the ray from the centre
    const bb = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
    for (let k = 0; k < n; k++) { bb.minX = Math.min(bb.minX, ring[k * 2]); bb.maxX = Math.max(bb.maxX, ring[k * 2]); bb.minZ = Math.min(bb.minZ, ring[k * 2 + 1]); bb.maxZ = Math.max(bb.maxZ, ring[k * 2 + 1]); }
    const hAt = (t: number) => {
      // t: 0 at the centre, 1 at the eave; walk the profile (only the part inside the outline)
      for (let j = prof.length - 1; j > 0; j--) {
        const [f0, h0] = prof[j], [f1, h1] = prof[j - 1];
        if (t >= Math.min(f0, 1) && t <= Math.min(f1, 1) + 1e-6) { const k = (t - Math.min(f0, 1)) / Math.max(1e-6, Math.min(f1, 1) - Math.min(f0, 1)); return h0 + (h1 - h0) * k; }
      }
      return 0;
    };
    world.add({
      ...bb, name: kind === 'pyramid' ? 'roof' : kind,
      height(x: number, z: number) {
        if (x < bb.minX || x > bb.maxX || z < bb.minZ || z > bb.maxZ || !pointInRing(x, z, ring)) return -Infinity;
        const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
        if (d < 1e-3) return top + rise;
        // distance from the centre to the outline along this direction
        let R = Infinity;
        for (let k = 0; k < n; k++) {
          const f = (k + 1) % n, ax = ring[k * 2] - cx, az = ring[k * 2 + 1] - cz, ex = ring[f * 2] - cx - ax, ez = ring[f * 2 + 1] - cz - az;
          const den = dx * ez - dz * ex;
          if (Math.abs(den) < 1e-9) continue;
          const t = (ax * ez - az * ex) / den, u = (ax * dz - az * dx) / den;
          if (t > 0 && u >= 0 && u <= 1) R = Math.min(R, t * d);
        }
        return top + rise * hAt(isFinite(R) ? Math.min(1, d / R) : 1);
      },
    });
  };

  // walls sit a few centimetres in from the footprint and flat roofs a touch up or down, by a
  // different step for every pair of neighbours (touching or overlapping footprints, as stacked
  // parts and duplicates in dense cities are), so no two of them ever draw on the same plane
  const shade = layerSteps(md.buildings);
  // a part held up in the air (a portico's roof, a dome's drum) stands on the building under it, so it
  // measures its heights from that building's ground, not from the ground beneath its own outline
  // (on a hill the two differ by metres, and the part floats or sinks)
  const groundOf = (b: Building) => { let m = Infinity; for (let k = 0; k < b.outer.length; k += 2) m = Math.min(m, world.terrainAt(b.outer[k], b.outer[k + 1])); return m; };
  const heldBase = new Map<Building, number>();
  {
    const low = md.buildings.filter((b) => b.minHeight < 1 && b.outer.length >= 6);
    const lb = low.map((b) => bounds(b.outer)), grid = new BoxGrid(lb);
    for (const b of md.buildings) {
      if (b.minHeight <= 2.3) continue;
      const [x, z] = ringCentroid(b.outer);
      let best: Building | null = null, bestA = Infinity;
      for (const j of grid.at(x, z)) {
        const o = low[j], ob = lb[j];
        if (x < ob.minX || x > ob.maxX || z < ob.minZ || z > ob.maxZ || !pointInRing(x, z, o.outer)) continue;
        // (the tightest footprint round it: the wing it sits on, not the whole complex's outline;
        // but not a kiosk under a canopy)
        if (o.area >= bestA || o.area < b.area * 0.3) continue;
        best = o; bestA = o.area;
      }
      if (best) heldBase.set(b, groundOf(best));
    }
  }
  let bIdx = 0;
  // what's inside the big rooms behind the lower windows (see render/bigrooms.ts): whatever is
  // mapped inside the footprint (a cinema, a pool, a bakery), else what the building is
  const bbs = md.buildings.map((b) => bounds(b.outer)), bGrid = new BoxGrid(bbs);
  const tagsIn = new Map<Building, string[]>();
  for (const q of md.pois) {
    const tag = q.sub ?? q.tour;
    if (!tag) continue;
    for (const j of bGrid.at(q.x, q.z)) {
      const b = md.buildings[j], bb = bbs[j];
      if (b.part || b.solid) continue;
      if (q.x < bb.minX || q.x > bb.maxX || q.z < bb.minZ || q.z > bb.maxZ || !pointInRing(q.x, q.z, b.outer)) continue;
      const l = tagsIn.get(b); if (l) l.push(tag); else tagsIn.set(b, [tag]);
      break;
    }
  }
  const schoolAreas = md.areas.filter((a) => a.kind === 'school').map((a) => ({ a, bb: bounds(a.outer) }));
  const inSchool = (x: number, z: number) => schoolAreas.some(({ a, bb }) => x >= bb.minX && x <= bb.maxX && z >= bb.minZ && z <= bb.maxZ && pointInRing(x, z, a.outer));
  for (const b of md.buildings) {
    await pause();
    const step = shade[bIdx++];
    const wallInset = 0.03 + step * 0.03;
    const [cx, cz] = ringCentroid(b.outer);
    const density = dens[cell(cx, cz)];
    let base = Infinity, hi = -Infinity;
    for (let k = 0; k < b.outer.length; k += 2) { const t = world.terrainAt(b.outer[k], b.outer[k + 1]); base = Math.min(base, t); hi = Math.max(hi, t); }
    const held = heldBase.get(b);
    if (held !== undefined) { hi = Math.max(hi, held); base = held; }
    let height = b.height;
    // a roof part on the ground with no height: a skylight over something underground (a visitor
    // centre under a plaza, a station concourse), not a storeys-high block
    const skylight = !isFinite(height) && b.part && b.kind === 'roof' && b.minHeight < 1;
    if (skylight) height = 0.9 + (hi - base);
    else if (!isFinite(height)) height = guessLevels(b, density, rnd) * 3.2 + 0.6 + rnd() * 0.8;
    // on a slope the roof sits above the uphill side, not the lowest corner
    if (!skylight) height = Math.max(height, hi - base + 2.6);
    const court = courts.get(b);
    const room = rooms?.get(b), garage = room?.kind === 'garage', mall = room?.kind === 'mall', hidden = room?.kind === 'bowl' || room?.kind === 'club', lobby = room?.kind === 'lobby', skyroof = garage || mall || hidden || lobby;
    if (room) height = Math.max(height, room.floor - base + room.need);
    // a stadium's stands stop at a believable height
    if (court?.stand) height = clamp(height, Math.max(14, hi - base + 6), Math.max(28, hi - base + 8));
    let top = base + height;
    // a telescope's enclosure: a white drum under a dome (the map rarely says more than its name)
    const scope = !b.landmark && !b.part && (b.kind === 'observatory' || /telescope|observator|teleskop|telescopio|observatoire/i.test(b.name ?? '')) && b.area < 2500 && !b.roofShape;
    const towerish = b.area < 400 && (b.kind === 'tower' || TOWER_NAME.test(b.name ?? ''));
    const facade: Facade = b.use === 'park' ? 'park' : b.landmark ? monumentStyle(b, region) : scope ? 'shed' : towerish && height > 12 ? 'stone' : b.use === 'greenhouse' || (b.kind === 'terminal' && b.area > 400) ? 'glass' : /^(garage|garages|shed|industrial|warehouse|manufacture|hangar|barn|carport|service)$/.test(b.kind) ? 'shed'
      : b.use === 'market' && height < 12 ? 'shed'
      : height > 24 && !b.use && b.area > 150 && (/^(commercial|office|retail|hotel|yes)$/.test(b.kind)) ? 'glass'
        : /^(house|detached|semidetached_house|bungalow|terrace|farm|cabin|church|chapel)$/.test(b.kind) || height < 8 ? 'house' : 'flats';
    // ordinary houses get a pitched roof when their footprint is close to a rectangle
    // the roof the map says it has, where it says
    const shapeTag = (b.roofShape ?? '').toLowerCase();
    const mappedPitch = /^(gabled|hipped|half-hipped|side_hipped|gambrel|mansard|saltbox)$/.test(shapeTag) ? (shapeTag === 'gabled' || shapeTag === 'saltbox' || shapeTag === 'gambrel' ? 'gable' as const : 'hip' as const) : undefined;
    const apex = /^(pyramidal|cone|conical)$/.test(shapeTag) ? 'pyramid' as const : /^(dome|round)$/.test(shapeTag) || scope ? 'dome' as const : shapeTag === 'onion' ? 'onion' as const
      // a Hindu or Jain temple: the curved shikhara over the sanctum
      : facade === 'indic' && (!shapeTag || shapeTag === 'flat') && b.area < 2500 ? 'shikhara' as const : undefined;
    // pyramids, cones, domes and onions over (roughly convex) footprints, and how tall
    const apexOk = !!apex && !room && !b.holes.length && b.area > 6 && pointInRing(cx, cz, b.outer) && convexish(b.outer);
    const apexR = Math.sqrt(b.area / Math.PI);
    const apexRise = !apexOk ? 0 : b.roofHeight ? clamp(b.roofHeight, 1, apexR * 3) : apex === 'pyramid' ? apexR * 0.6 : apex === 'dome' ? apexR * 0.9 : apex === 'shikhara' ? clamp(apexR * 2.6, 4, 45) : apexR * 2;
    // a mapped height includes the roof: a pyramid tagged 138.8 m with a 138 m roof is all roof
    if (apexOk && b.roofIncluded) {
      const walls = b.height - b.minHeight - (b.roofHeight ?? apexRise);
      // (a guessed roof only takes what leaves the walls a sensible height)
      top = base + b.minHeight + Math.max(hi - base + 0.3 - b.minHeight, b.roofHeight ? walls : Math.max(walls, Math.min(2.5, b.height - b.minHeight)));
      height = top - base;
    }
    // a part that starts above the ground (a drum on a nave, a spire on a tower, a canopy on posts)
    // (a canopy is a thin slab: raised however little it is thick)
    const raised = b.minHeight > 2.3 && (b.kind === 'roof' || b.minHeight < Math.max(height, isFinite(b.height) ? b.height : 0) - 0.5);
    if (raised && top < base + b.minHeight + 0.05) { top = base + b.minHeight + 0.05; height = top - base; }
    // a church gets a steep gable roof, unless the map says otherwise (or it's mapped in 3D parts)
    const churchRoof = b.use === 'church' && !b.part && !apex && (!shapeTag || shapeTag === 'gabled');
    const roofMatTint = ROOF_MATERIAL_TINTS[(b.roofMaterial ?? '').toLowerCase()];
    const roofTint = mappedColour(b.roofColour) ?? (roofMatTint ? new THREE.Color(roofMatTint) : null);
    // the Low Countries' terraces: narrow houses (and walk-up flats) with their gable on the street
    const gableFront = !!region.gableFronts && !mappedPitch && !churchRoof && !apex && !b.landmark && !b.use && (facade === 'house' || facade === 'flats') && b.area < 450 && height < 25 && (!shapeTag || shapeTag === 'gabled');
    // a low block of flats under a pitched roof (most of Europe), where the footprint is a plain box
    const pitchedFlat = !!region.pitchedFlats && facade === 'flats' && !b.use && !b.landmark && !shapeTag && height < 20 && b.area < 1400 && !gableFront && rnd() < region.pitchedFlats;
    // half the little shops in a park have a pointed roof
    const parkRoof = b.use === 'park' && !apex && !shapeTag && b.area < 420 && height < 10 && rnd() < 0.65;
    const box = !raised && !b.holes.length && b.area > 18 && (parkRoof || mappedPitch || churchRoof ? b.area < 3000 && height < 60 : gableFront || pitchedFlat || (facade === 'house' && b.area < 500 && height < 14 && !/^(church|chapel|cathedral)$/.test(b.kind) && !/^(fuel|market|parking|hospital|fire|greenhouse)$/.test(b.use ?? ''))) ? minRect(b.outer) : null;
    // some regions build houses flat-roofed (courtyard houses, concrete blocks you can sit on)
    let pitch = box && b.area / box.area > (mappedPitch || churchRoof ? 0.6 : gableFront ? 0.8 : 0.7) && box.hw > 1.6 && (mappedPitch || churchRoof || gableFront || pitchedFlat || parkRoof || rnd() >= region.flatHouses) ? box : null;
    // (a Dutch gable faces the street: on a narrow house that's the short side, so the ridge runs front to back)
    const dutch = gableFront && !!pitch && box!.hw <= 5.5;
    if (gableFront && pitch && !dutch) pitch = null;
    if (room) pitch = null; // (a room needs the whole height, wall to wall)
    // the ridge runs along the long side, unless the map says it runs across or which way it points
    if (pitch && (b.across || (b.ridge !== undefined && Math.abs(Math.cos(b.ridge - pitch.ang)) < Math.SQRT1_2))) {
      pitch = { ...pitch, ang: pitch.ang + Math.PI / 2, hl: pitch.hw, hw: pitch.hl };
    }
    let rise = 0;
    const style = facade === 'house' ? pickWeighted(region.houseStyles, rnd()) : null;
    if (pitch) {
      const [p0, p1] = region.pitch;
      rise = b.roofHeight ? clamp(b.roofHeight, 0.8, pitch.hw * 1.6) : churchRoof ? clamp(pitch.hw * 1.1, 2.5, 14) : dutch ? clamp(pitch.hw * (1.3 + rnd() * 0.4), 2.4, 8) : Math.min(mappedPitch ? 9 : 5.5, pitch.hw * (p0 + rnd() * (p1 - p0)));
      // a mapped height includes the roof; a guessed one is the walls
      if (b.roofIncluded) { top = Math.max(base + 2.8, hi + 2.4, top - rise); height = top - base; }
    }
    const info: BuildingInfo = { b, base, top, height, cx, cz, facade, density, pitched: !!pitch, ridge: top + rise, opaque: !raised && !room && !court && height > 2.5 };
    infos.push(info);
    const bottom = raised ? base + b.minHeight : base - 1.5;
    // (raised: passed under, never through; how deep it is from below is what's drawn there: a
    // filling station's canopy hangs its branded fascia a metre down, a cloth one its valance)
    const thinCanopy = raised && b.kind === 'roof' && b.minHeight < 8;
    if (!room) world.add(new PolySurface(b.outer, b.holes, top, 'roof', raised, raised ? Math.max(thinCanopy ? (b.use === 'fuel' ? 1.05 : 0.6) : 0.15, top - (base + b.minHeight)) : undefined));

    const ci = Math.min(C - 1, Math.max(0, Math.floor((cx + half) / cs))) + Math.min(C - 1, Math.max(0, Math.floor((cz + half) / cs))) * C;
    // masses with no floors in them (pyramids, tombs, canopy fascias) get plain walls: the roof material, no windows
    // (a facade family no atlas was made for falls back to flats rather than failing the city)
    const kf = kinds.indexOf(style ? 'house:' + style : facade), ki = kf >= 0 ? kf : kinds.indexOf('flats');
    const wa = b.solid ? roofs[ci] : walls[ci][ki];
    // which of the family's designs (the region's commonest first; greenhouses keep the plain glass)
    // (building:architecture picks the design where the family has it: art deco, brutalist, Haussmann…)
    // (an observatory's walls are plain painted concrete: the tilt-up design)
    const want = scope ? Math.max(0, designsOf(kinds[ki]).indexOf('tiltup')) : !b.arch ? -1 : designsOf(kinds[ki]).indexOf(/deco/.test(b.arch) ? 'deco' : /brutal/.test(b.arch) ? 'block' : /haussmann|second_empire/.test(b.arch) ? 'haussmann' : /victorian|georgian|federal|edwardian/.test(b.arch) ? 'walkup' : /mediterr|spanish|colonial/.test(b.arch) ? 'stucco' : '#');
    // (a park: big halls are painted boxes or rockwork, the lanes storybook fronts and stripes)
    const parkDesign = b.use !== 'park' ? -1 : /castle|temple|jungle|jurassic|island|pirate|mine|village|river|kong|dragon|adventure|safari|lodge/i.test(b.name ?? '') || seedOf(cx, cz) % 5 === 0 ? 3 : b.area > 1300 ? (seedOf(cx, cz) % 3 ? 1 : 2) : seedOf(cx, cz) % 4 ? 0 : 2;
    const dr = rnd(), design = parkDesign >= 0 ? parkDesign : b.solid || counts[ki] === 1 || b.use === 'greenhouse' ? 0 : want >= 0 ? want : dr < 0.34 ? 0 : dr < 0.6 ? 1 : dr < 0.82 ? 2 : 3;
    const vo = design * 256;
    info.sig = `${b.solid ? 'solid' : style ? 'house:' + style : facade}:${design}|${pitch ? 'pitch' : apexOk ? apex : raised && b.kind === 'roof' && b.minHeight < 8 ? 'canopy' : 'flat'}`;
    const hex = b.colour && /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(b.colour) ? (b.colour.startsWith('#') ? b.colour : '#' + b.colour) : null;
    const cw = b.colour?.toLowerCase().replace(/[\s_-]/g, '');
    const named = cw && /^[a-z]+$/.test(cw) ? (COLOUR_WORDS[cw] ?? (cw in THREE.Color.NAMES ? cw : null)) : null;
    const useTints = !b.landmark && b.use ? USE_TINTS[b.use] : undefined;
    const pal = useTints ? useTints : facade === 'glass' ? GLASS_TINTS : style === 'brick' ? BRICK_TINTS : facade === 'house' ? region.houseTints : facade === 'flats' ? region.flatTints : MONUMENT_TINTS[facade] ?? TINTS;
    const matCol = !hex && !named ? MATERIAL_TINTS[(b.material ?? '').toLowerCase()] : undefined;
    col.set(hex ?? named ?? matCol ?? pal[Math.floor(rnd() * pal.length)]);
    if (b.colour || matCol) col.lerp(new THREE.Color(0xffffff), 0.35); // mapped colours, softened toward the cel palette
    else if (scope) col.set('#f4f2ee');
    // a canopy: a thin awning-coloured slab on posts, not a floating block
    // (a roof mapped high up is part of something bigger, the roofs of a palace in pieces: no awning on posts)
    const canopy = raised && b.kind === 'roof' && b.minHeight < 8;
    if (canopy && !b.colour && !roofTint) col.set(CANOPY_TINTS[Math.floor(rnd() * CANOPY_TINTS.length)]);
    else if (canopy && roofTint && !b.colour) col.copy(roofTint);
    const wr = col.r, wg = col.g, wb = col.b;
    // shop fronts where the street is busy enough to have shops, on anything but houses
    let hasShops = !b.solid && !scope && !garage && !/^(church|mosque|school|hospital|fire|parking|greenhouse|fuel|park)$/.test(b.use ?? '') && facade !== 'house' && !MONUMENT.has(facade) && height > STORE.height + 2 && (facade === 'shed' || density > 0.2 || /^(commercial|retail)$/.test(b.kind)) && b.minHeight < 1;
    // (one draw picks both the starting bay and which strip of the texture: see STORE.rows)
    const shopPick = Math.floor(rnd() * STORE.bays * STORE.rows);
    const shopOff = (shopPick % STORE.bays) * STORE.bayW, shopRow = Math.floor(shopPick / STORE.bays);
    // v of a height w (0 at the pavement, 1 at the fascia) within this building's strip, kept a
    // couple of texels off the neighbouring strip
    const shopV = (w: number) => (STORE.rows - 1 - shopRow + 0.006 + Math.max(0, Math.min(1, w)) * 0.988) / STORE.rows;
    // the big rooms' kind (see render/bigrooms.ts): a coded wall carries a flag of 1024 on its u
    // (the texture repeats, so it doesn't show) and the kind in its colour's red below the 8-bit
    // step (and a per-building number in the green, so neighbouring cinemas differ)
    const kh = (((Math.floor(cx * 0.37) * 73856093) ^ (Math.floor(cz * 0.29) * 19349663)) >>> 0) % 1000 / 1000;
    let kind = b.use === 'park' || b.solid || b.part || height < 6 || facade === 'house' || MONUMENT.has(facade) && !/^(museum|library|theatre|civic|townhall)$/.test(b.kind)
      ? '' : roomKindFor(b, tagsIn.get(b) ?? [], kh, facade, height);
    if ((!kind || kind === 'lobby') && height >= 6 && !b.solid && !b.part && !b.use && !hasShops && height < 30 && facade !== 'house' && inSchool(cx, cz)) kind = 'school';
    if (kind === 'school' || kind === 'kindergarten') hasShops = false;
    // (a reading room, a hall or a museum has no shop fronts, and half the glass towers open onto a lobby)
    if (/^(library|hall|museum|theatre|cinema|pool|station|clinic|hotel)$/.test(kind) || (kind === 'lobby' && facade === 'glass' && kh < 0.5)) hasShops = false;
    info.shops = hasShops;
    const kIdx = kind ? bigIndex(kind) : 0;
    // a shop or café with shop fronts shows through those; the storeys above keep their own rooms
    const onStore = kIdx > 0 && hasShops && STREET_LEVEL.has(kind);
    const enc = (c: number, k: number) => (Math.min(254, Math.round(c * 255)) + 0.25 + k / 128) / 255; // (no more than 1 in all)
    const kVar = bIdx & 63;
    const wc = kIdx > 0 && !onStore ? [enc(wr, kIdx), enc(wg, kVar), wb] : [wr, wg, wb];
    const sc = onStore ? [enc(1, kIdx), enc(1, kVar), 1] : [1, 1, 1];
    const uCls = kIdx > 0 && !onStore ? 1024 : 0;
    info.rooms = kIdx;
    const decks = b.use === 'parking' && !b.solid && !raised && height > 5;
    // a stadium's outside is bare concrete, piers and its open concourse, not rows of windows
    const arena = !!court?.stand;
    // (a garage is open from its first floor up)
    const wallTop = garage ? garageWall(room!, top) : top;
    for (const ring of [b.outer, ...b.holes]) {
      const n = ring.length / 2;
      const R = insetRing(ring, ring === b.outer ? wallInset : -wallInset);
      const corners = b.solid || canopy || garage || decks || arena || ring !== b.outer ? null : ringCorners(ring, room?.doors, shopOff, hasShops, facade === 'house', kIdx > 0, (x, z) => {
        // (a neighbour about as tall built against that wall: a terrace, or this building's other parts)
        for (const j of bGrid.at(x, z)) {
          const o = md.buildings[j], q = bbs[j];
          if (o !== b && x > q.minX && x < q.maxX && z > q.minZ && z < q.maxZ && o.kind !== 'roof' && o.minHeight < 3 && !(o.height < height * 0.7) && pointInRing(x, z, o.outer)) return true;
        }
        return false;
      });
      let u = 0;
      for (let e = 0; e < n; e++) {
        const f = (e + 1) % n;
        const ax = ring[e * 2], az = ring[e * 2 + 1], bx = ring[f * 2], bz = ring[f * 2 + 1];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.01 || canopy) continue;
        const dx = (bx - ax) / len, dz = (bz - az) / len;
        // outward: the side of the edge that isn't the building
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        const inside = pointInRing(mx - dz * 0.05, mz + dx * 0.05, b.outer) && !b.holes.some((h) => pointInRing(mx - dz * 0.05, mz + dx * 0.05, h));
        const out: 1 | -1 = inside ? -1 : 1;
        const nx = -dz * out, nz = dx * out;
        // texture u must run left to right as seen from outside; edges wound the other way read
        // mirrored (backwards shop signs), so their u runs negative instead (both textures repeat in u)
        const fu = out > 0 ? 1 : -1;
        // (rings longer than 6 km would collide with the class code: those keep ordinary rooms)
        const uc = u < 6000 ? uCls : 0;
        const u0 = (fu * u) / 12 + uc, u1 = (fu * (u + len)) / 12 + uc;
        const shopTop = base + STORE.height;
        // (a stadium's pitch-side wall is its stands instead: see buildCourt)
        const onStand = !!court?.stand && segDist(mx, mz, ...standEdge(court.stand.ring, mx, mz))[0] < 0.2;
        const shop = !onStand && !arena && hasShops && ring === b.outer && len >= 2.5;
        const lo = shop ? shopTop : bottom;
        const v0 = vo + (lo - base) / 12.8, v1 = vo + (top - base) / 12.8;
        const [ix, iz, jx, jz] = [R[e * 2], R[e * 2 + 1], R[f * 2], R[f * 2 + 1]];
        const P = [[ix, lo, iz, u0, v0], [jx, lo, jz, u1, v0], [jx, top, jz, u1, v1], [ix, top, iz, u0, v1]];
        const tri = out > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        // doorways into a room inside
        const doors = room && ring === b.outer ? room.doors.filter((d) => d.edge === e).sort((p, q) => p.s0 - q.s0) : null;
        // a car park's walls are its open decks
        if (garage) { /* (its own outside: see garage.ts) */ }
        else if (decks) parkingDecks(roofs[ci], ix, iz, jx, jz, nx, nz, Math.max(base, bottom + 1.5), top);
        else if (arena) { if (!onStand) arenaWall(roofs[ci], ix, iz, jx, jz, nx, nz, len, bottom, base, top, [wr, wg, wb]); }
        else if (!onStand) wallPanel(wa, P, tri, nx, nz, wc, len, doors, corners?.walls.get(e), fu * u, fu, 12, 12);
        if (shop) {
          // a random starting bay per building, so neighbours don't repeat the same shops
          const s0 = (fu * (u + shopOff)) / STORE.bayW / STORE.bays, s1 = (fu * (u + shopOff + len)) / STORE.bayW / STORE.bays;
          // where the ground falls away below the building's base, a plinth of kerb colour first
          const lo2 = Math.max(bottom, base), w0 = (lo2 - base) / STORE.height;
          const Q = [[ix, lo2, iz, s0, shopV(w0)], [jx, lo2, jz, s1, shopV(w0)], [jx, shopTop, jz, s1, shopV(1)], [ix, shopTop, iz, s0, shopV(1)]];
          const sa = stores[ci];
          wallPanel(sa, Q, tri, nx, nz, sc, len, doors, corners?.shops?.get(e), fu * (u + shopOff), fu, STORE.bayW, STORE.bayW * STORE.bays);
          if (bottom < base - 0.01) {
            const K = [[ix, bottom, iz, s0, shopV(0)], [jx, bottom, jz, s1, shopV(0)], [jx, base, jz, s1, shopV(0)], [ix, base, iz, s0, shopV(0)]];
            for (const t of tri) { const q = K[t]; sa.pos.push(q[0], q[1], q[2]); sa.nor.push(nx, 0, nz); sa.uv.push(q[3], q[4]); sa.col.push(sc[0], sc[1], sc[2]); }
          }
        }
        u += len;
        if (doors?.length) {
          // the wall either side of a doorway, and the wall over it
          const g = Math.max(base, bottom), at = (s: number) => [ax + dx * s, az + dz * s], top = wallTop;
          let s = 0;
          const seg = (s0: number, s1: number, y: number) => { if (s1 - s0 >= 3 && top - y >= 3) world.addWall(new WallSeg(at(s0)[0], at(s0)[1], at(s1)[0], at(s1)[1], y, top, out, 'wall')); };
          for (const d of doors) { seg(s, d.s0, g); seg(d.s0, d.s1, d.top); s = d.s1; }
          seg(s, len, g);
        } else if (ring === b.outer && len >= 3.5 && wallTop - Math.max(base, bottom) >= 3) world.addWall(new WallSeg(ax, az, bx, bz, Math.max(base, bottom), wallTop, out, 'wall'));
      }
    }
    let roofHole: number[] | null = null;
    if (room) {
      const sa = acc();
      info.room = true;
      const hole = garage ? garageHole(room, top) : mall ? mallHole(room, top) : hidden ? secretHole(room) : lobby ? lobbyHole(room) : null;
      const inside = interiors!.build(room, { world, top, shell: roofs[ci], wall: [wr, wg, wb], bottom, shops(px, pz, qx, qz, nx, nz, y, off) {
        // shop fronts along an arcade: the same strip as the street's, read left to right from inside
        if (-(qz - pz) * nx + (qx - px) * nz < 0) [px, pz, qx, qz] = [qx, qz, px, pz];
        const len = Math.hypot(qx - px, qz - pz), s0 = (off + shopOff) / STORE.bayW / STORE.bays, s1 = s0 + len / STORE.bayW / STORE.bays;
        const Q = [[px, y, pz, s0, shopV(0)], [qx, y, qz, s1, shopV(0)], [qx, y + STORE.height, qz, s1, shopV(1)], [px, y + STORE.height, pz, s0, shopV(1)]];
        for (const t of [0, 1, 2, 0, 2, 3]) { const q = Q[t]; sa.pos.push(q[0], q[1], q[2]); sa.nor.push(nx, 0, nz); sa.uv.push(q[3], q[4]); sa.col.push(1, 1, 1); }
      } });
      // (lit from inside, whatever the hour: never darker than the paint itself)
      if (sa.pos.length) {
        if (!innerMat) {
          innerMat = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: GRADIENT_3, vertexColors: true, emissive: 0xffffff, emissiveIntensity: 0 });
          addRooms(innerMat, store, 4, [0, 0], store);
          const was = innerMat.onBeforeCompile, key = innerMat.customProgramCacheKey();
          innerMat.onBeforeCompile = (sh, r) => { was.call(innerMat, sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight = max(outgoingLight, diffuseColor.rgb * 0.92);\n#include <opaque_fragment>'); };
          innerMat.customProgramCacheKey = () => key + '|in';
        }
        inside.add(new THREE.Mesh(weld([sa])!, innerMat));
      }
      if (mall) { roofHole = hole; info.roofItems = mallItems(room, top); info.sig += '|mall'; }
      else if (hidden) { roofHole = hole; info.roofItems = secretItems(room); info.sig += '|hatch'; }
      else if (lobby) { roofHole = hole; info.roofItems = lobbyItems(room); info.lobby = true; info.sig += '|lobby'; }
      else if (hole) {
        const d = room.doors[0];
        info.garage = { x: d.x, z: d.z, nx: d.nx, nz: d.nz, out: room.garage!.exit! }; info.roofItems = garageItems(room); info.sig += '|garage';
        roofHole = hole;
      }
    }
    if (court) buildCourt(court, { ra: roofs[ci], wa, world, base, top, vo, wall: [wr, wg, wb], rnd, b });
    // what stands out from the walls (balconies, bays, turrets, fins, canopies): after every
    // building is placed, so each piece can see whether the next building is in its way
    if (!b.solid && !b.landmark && !b.use && !garage && !raised && !canopy && b.minHeight < 1) {
      const ctx = { ra: dRoofs[ci], wa: wa === walls[ci][ki] ? dWalls[ci][ki] : wa, world, rnd: mulberry32((cx * 73856093) ^ (cz * 19349663)), b, base, top, bottom, firstFloor: hasShops ? base + STORE.height : base + 3.2, vo, wall: [wr, wg, wb], facade, design: designsOf(kinds[ki])[design] ?? '', region: region.id, pitched: !!pitch, doors: room?.doors.map((d) => ({ x: d.x, z: d.z, w: d.s1 - d.s0, top: d.top })) ?? [] };
      decorQ.push(() => { const k = wallDecor(ctx); if (k) info.sig += '|' + k; });
    }
    // what it's for: a bell tower, a dome and minaret, pumps under a branded canopy…
    if (b.use) dress({ a: roofs[ci], world, rnd, b, base, top, wall: [wr, wg, wb], box: pitch ?? (b.area > 18 && !b.holes.length ? minRect(b.outer) : null), ridge: pitch ? top + rise : apexOk ? top + apexRise : top, flat: !pitch && !apexOk && !canopy });
    if (canopy && b.use === 'fuel') continue;
    if (pitch) {
      const ct = churchRoof && !roofTint ? new THREE.Color(rnd() < 0.55 ? '#6a6a80' : region.roofTints[0]) : b.use === 'park' && !roofTint ? new THREE.Color(PARK_ROOFS[seedOf(cx, cz) % PARK_ROOFS.length]) : roofTint;
      pitchedRoof(pitch, top, rise, ci, [wr, wg, wb], base, b.area / pitch.area, wa, !churchRoof && !dutch && pickWeighted(region.roofKinds, rnd()) === 'tin', churchRoof || dutch ? 'gable' : mappedPitch, ct, vo, dutch);
      continue;
    }
    // roof
    const contour = [] as THREE.Vector2[];
    for (let k = 0; k < b.outer.length; k += 2) contour.push(new THREE.Vector2(b.outer[k], b.outer[k + 1]));
    const holes = b.holes.map((h) => { const a: THREE.Vector2[] = []; for (let k = 0; k < h.length; k += 2) a.push(new THREE.Vector2(h[k], h[k + 1])); return a; });
    if (roofHole) { const a: THREE.Vector2[] = []; for (let k = 0; k < 8; k += 2) a.push(new THREE.Vector2(roofHole[k], roofHole[k + 1])); holes.push(a); }
    let tris: number[][] = [];
    try { tris = THREE.ShapeUtils.triangulateShape(contour, holes); } catch { tris = []; }
    const all = contour.concat(...holes);
    col.set(ROOF_TINTS[Math.floor(rnd() * ROOF_TINTS.length)]);
    if (b.use === 'park') col.set((b.area > 900 ? PARK_HALLS : PARK_ROOFS)[seedOf(cx, cz) % 7]);
    if (roofTint) col.copy(roofTint);
    if (canopy) col.setRGB(wr, wg, wb);
    const ra = roofs[ci];
    if (canopy) {
      // cloth stretched over a frame: a low peak in the middle (on simple outlines), striped, with
      // a scalloped valance hanging round the edge and posts down to the ground
      const fab = canopyCloth(b.roofColour || b.colour ? `#${col.getHexString()}` : CANOPY_TINTS[Math.floor(rnd() * CANOPY_TINTS.length)]);
      const peakOk = !b.holes.length && pointInRing(cx, cz, b.outer) && convexish(b.outer);
      const rise = peakOk ? Math.min(0.55, Math.sqrt(b.area) * 0.07) : 0;
      // (the edge drops and the peak rises about the slab you skate on, so neither strays far from it)
      const edgeY = top - rise * 0.5, peakY = top + rise * 0.5;
      // stripes run across the longest edge
      let ux = 1, uz = 0, best = 0;
      for (let e = 0; e < b.outer.length / 2; e++) {
        const f = (e + 1) % (b.outer.length / 2), dx = b.outer[f * 2] - b.outer[e * 2], dz = b.outer[f * 2 + 1] - b.outer[e * 2 + 1], l = Math.hypot(dx, dz);
        if (l > best) { best = l; ux = dx / l; uz = dz / l; }
      }
      const U = (x: number, z: number) => (x * ux + z * uz) / 1.3;
      const A = fab.acc;
      const tri = (P: number[][], under: boolean) => {
        // normal from the triangle, flipped to face up (or down, underneath)
        const e1 = [P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]], e2 = [P[2][0] - P[0][0], P[2][1] - P[0][1], P[2][2] - P[0][2]];
        let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
        const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        const flip = (ny < 0) !== under;
        const ord = flip ? [0, 2, 1] : [0, 1, 2], sg = flip ? -1 : 1;
        const shadeK = under ? 0.78 : 1;
        for (const k of ord) { const q = P[k]; A.pos.push(q[0], q[1], q[2]); A.nor.push(nx * sg, ny * sg, nz * sg); A.uv.push(U(q[0], q[2]), 0.5); A.col.push(shadeK, shadeK, shadeK * 0.97); }
      };
      if (peakOk) {
        const r = b.outer, n = r.length / 2;
        for (let e = 0; e < n; e++) {
          const f = (e + 1) % n;
          const P = [[cx, peakY, cz], [r[e * 2], edgeY, r[e * 2 + 1]], [r[f * 2], edgeY, r[f * 2 + 1]]];
          tri(P, false); tri(P, true);
        }
      } else for (const t of tris) {
        const P = t.map((k) => [all[k].x, edgeY, all[k].y]);
        tri(P, false); tri(P, true);
      }
      // the valance: a strip hanging from the edge, its hem cut in scallops
      const drop = 0.32;
      for (const ring of [b.outer, ...b.holes]) {
        const n = ring.length / 2;
        for (let e = 0; e < n; e++) {
          const f = (e + 1) % n, ax = ring[e * 2], az = ring[e * 2 + 1], bx = ring[f * 2], bz = ring[f * 2 + 1];
          const len = Math.hypot(bx - ax, bz - az);
          if (len < 0.05) continue;
          const nx = -(bz - az) / len, nz = (bx - ax) / len;
          const m = Math.max(1, Math.round(len / 0.65)) * 4;
          for (let i = 0; i < m; i++) {
            const t0 = i / m, t1 = (i + 1) / m;
            // each scallop is four slices: shallow at the seams, deepest in the middle
            const hem = (k: number) => edgeY - drop * (0.55 + 0.45 * Math.sin(((k % 4) / 4) * Math.PI));
            const x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
            const y0 = hem(i), y1 = (i + 1) % 4 === 0 ? edgeY - drop * 0.55 : hem(i + 1);
            const Q = [[x0, edgeY + 0.02, z0], [x1, edgeY + 0.02, z1], [x1, y1, z1], [x0, y0, z0]];
            for (const k of [0, 1, 2, 0, 2, 3]) {
              const q = Q[k];
              A.pos.push(q[0], q[1], q[2]); A.nor.push(nx, 0, nz); A.uv.push(((t0 + (k === 1 || k === 2 ? t1 - t0 : 0)) * len) / 0.65, 0.5); A.col.push(0.94, 0.94, 0.92);
            }
          }
        }
      }
      // posts: at the corners and every few metres along the edges, just inside
      const ring = b.outer, n = ring.length / 2, R = insetRing(ring, 0.35);
      const pc: [number, number, number] = [0.36, 0.37, 0.46];
      for (let e = 0; e < n; e++) {
        const f = (e + 1) % n, ax = R[e * 2], az = R[e * 2 + 1], bx = R[f * 2], bz = R[f * 2 + 1];
        const len = Math.hypot(bx - ax, bz - az), k = Math.max(1, Math.round(len / 6));
        if (len < 1.2) continue;
        for (let i = 0; i < k; i++) {
          const x = ax + ((bx - ax) * i) / k, z = az + ((bz - az) * i) / k;
          const g = world.terrainAt(x, z);
          postBox(ra, x, z, g - 0.2, edgeY, 0.06, pc);
          if (edgeY - g > 1) world.add(new Oriented(x, z, 0, g, -0.08, 0.08, -0.08, 0.08, () => Math.max(0, edgeY - g - 0.3), 'canopy post'));
        }
      }
      if (peakOk) { info.ridge = peakY; }
      continue;
    }
    if (apexOk) {
      const r = apexRise;
      const tint = apex === 'shikhara' && !roofTint ? new THREE.Color(wr, wg, wb) : roofTint ?? new THREE.Color(scope ? '#f8f8f6' : apex === 'dome' ? (rnd() < 0.5 ? '#7fc4a8' : '#e8e4dc') : apex === 'onion' ? (rnd() < 0.5 ? '#f2c84a' : '#5ab89a') : region.roofTints[Math.floor(rnd() * region.roofTints.length)]);
      apexRoof(b, top, r, apex!, tint, ra);
      info.ridge = top + r; info.pitched = true;
    }
    for (const t of tris) {
      const [a, bq, c] = [all[t[0]], all[t[1]], all[t[2]]];
      // up-facing winding
      const cross = (bq.x - a.x) * (c.y - a.y) - (bq.y - a.y) * (c.x - a.x);
      const ord = cross < 0 ? [a, bq, c] : [a, c, bq];
      for (const q of ord) { ra.pos.push(q.x, top + step * 0.02, q.y); ra.nor.push(0, 1, 0); ra.uv.push(q.x / 8, q.y / 8); ra.col.push(col.r, col.g, col.b); }
    }
    // raised parts get an underside
    if (raised) for (const t of tris) {
      const [a, bq, c] = [all[t[0]], all[t[1]], all[t[2]]];
      const cross = (bq.x - a.x) * (c.y - a.y) - (bq.y - a.y) * (c.x - a.x);
      const ord = cross < 0 ? [a, c, bq] : [a, bq, c];
      for (const q of ord) { ra.pos.push(q.x, bottom, q.y); ra.nor.push(0, -1, 0); ra.uv.push(0, 0); ra.col.push(col.r * 0.7, col.g * 0.7, col.b * 0.7); }
    }
    // a parapet lip around the roof edge (visual) and grindable coping just inside it
    const ring = b.outer, n = ring.length / 2;
    const inset: THREE.Vector3[] = [];
    for (let e = 0; e < n; e++) {
      const pv = (e + n - 1) % n, nx_ = (e + 1) % n;
      const x = ring[e * 2], z = ring[e * 2 + 1];
      let ux = 0, uz = 0;
      for (const [a0, b0] of [[pv, e], [e, nx_]]) {
        const dx = ring[b0 * 2] - ring[a0 * 2], dz = ring[b0 * 2 + 1] - ring[a0 * 2 + 1], l = Math.hypot(dx, dz) || 1;
        ux += -dz / l; uz += dx / l;
      }
      const l = Math.hypot(ux, uz) || 1;
      ux /= l; uz /= l;
      const d = LIP;
      const ok = pointInRing(x + ux * d, z + uz * d, ring);
      inset.push(new THREE.Vector3(x + (ok ? ux : -ux) * d, top + 0.06, z + (ok ? uz : -uz) * d));
    }
    if (b.area > 12 && !apexOk) for (let e = 0; e < n; e++) {
      const a = inset[e], c = inset[(e + 1) % n];
      if (a.distanceTo(c) > 1.2) world.addRail(new Rail(a, c, 'roof edge', 'coping'));
    }
    // lip geometry
    let round = 0;
    for (let e = 0; e < n; e++) round += Math.hypot(ring[((e + 1) % n) * 2] - ring[e * 2], ring[((e + 1) % n) * 2 + 1] - ring[e * 2 + 1]);
    const lip = (b.area * 2) / round < 2.6 ? rims[ci] : lips[ci];
    const lipH = 0.22;
    for (let e = 0; e < n; e++) {
      const a = inset[e], c = inset[(e + 1) % n];
      const ox = ring[e * 2], oz = ring[e * 2 + 1], px = ring[((e + 1) % n) * 2], pz = ring[((e + 1) % n) * 2 + 1];
      // top of the lip: quad between outer edge and inset edge
      const quad = [[ox, top + lipH, oz], [px, top + lipH, pz], [c.x, top + lipH, c.z], [a.x, top + lipH, a.z]];
      const cross = (px - ox) * (a.z - oz) - (pz - oz) * (a.x - ox);
      const ord = cross < 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      for (const t of ord) { const q = quad[t]; lip.pos.push(q[0], q[1], q[2]); lip.nor.push(0, 1, 0); lip.uv.push(0, 0); lip.col.push(wr * 0.92, wg * 0.92, wb * 0.92); }
      // outer face of the lip continues the wall
      const len = Math.hypot(px - ox, pz - oz);
      if (len < 0.01) continue;
      const dx = (px - ox) / len, dz = (pz - oz) / len;
      const inside = pointInRing((ox + px) / 2 - dz * 0.05, (oz + pz) / 2 + dx * 0.05, ring);
      const out = inside ? -1 : 1;
      const P = [[ox, top, oz], [px, top, pz], [px, top + lipH, pz], [ox, top + lipH, oz]];
      const tri = out > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      for (const t of tri) { const q = P[t]; lip.pos.push(q[0], q[1], q[2]); lip.nor.push(-dz * out, 0, dx * out); lip.uv.push(0, 0); lip.col.push(wr * 0.85, wg * 0.85, wb * 0.85); }
      const Q = [[a.x, top, a.z], [c.x, top, c.z], [c.x, top + lipH, c.z], [a.x, top + lipH, a.z]];
      const tri2 = out > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
      for (const t of tri2) { const q = Q[t]; lip.pos.push(q[0], q[1], q[2]); lip.nor.push(dz * out, 0, -dx * out); lip.uv.push(0, 0); lip.col.push(wr * 0.7, wg * 0.7, wb * 0.7); }
    }
    if (facade === 'indic' && !apexOk && !raised && b.area > 30) {
      const o = minRect(b.outer);
      if (pointInRing(o.cx, o.cz, b.outer)) { info.ridge = shikhara({ ra, wa, world, rnd, b, o, base, top, vo, wall: [wr, wg, wb], facade, design: '', region: region.id }); info.sig += '|shikhara'; }
    }
    // what stands on the roof, and the shape of the top
    if (!b.solid && !b.landmark && !b.use && !b.part && !apexOk && !raised) {
      // drawn into scratch, then kept with the walls if it changes the building's outline (a
      // mansard, tiers, a crown) or with the detail if it's only things standing on the roof
      const tr = split ? acc() : ra, tw = split ? acc() : wa;
      // (a garage keeps its roof clear for skating, a mall for its glass; the dice are thrown all the same, so the buildings after it come out as they would have)
      const rt = rooftop({ ra: skyroof ? acc() : tr, wa: skyroof ? acc() : tw, world: skyroof ? ghost(world) : world, rnd, b, o: minRect(b.outer), base, top, vo, wall: [wr, wg, wb], facade, design: designsOf(kinds[ki])[design] ?? '', region: region.id });
      if (split) { pour(rt.big ? ra : dRoofs[ci], tr); pour(rt.big || wa !== walls[ci][ki] ? wa : dWalls[ci][ki], tw); }
      if (rt.kind !== 'plain' && !skyroof) { info.sig += '|' + rt.kind; info.roofItems = rt.items; info.ridge = Math.max(info.ridge ?? top, rt.ridge); if (rt.big) info.crowned = true; }
    }
  }

  for (const f of decorQ) f();
  const group = new THREE.Group();
  group.name = 'buildings';
  // (the soups empty as they're welded: they'd otherwise live as long as the closures below, V8
  // keeping a function's whole scope for them: well over 100 MB in a big city)
  const mk = (a: Acc | Acc[], mat: THREE.Material, detail = false, layers?: number[], sized?: number[]) => {
    // (soups after the first, by how big their pieces are)
    let from = 0;
    const small = sized?.map((size, i) => ({ from: (from += (a as Acc[])[i].pos.length / 9), size }));
    const g = weld(Array.isArray(a) ? a : [a], layers);
    if (!g) return;
    const more = mat === wallMat ? wallMatX : mat === storeMat ? storeMatX : null, rest = more && special(g);
    for (const [q, mm] of [[g, mat], [rest, more]] as const) {
      if (!q?.index?.count) continue;
      const m = new THREE.Mesh(q, mm!);
      if (detail) { m.userData.detail = true; m.name = 'detail'; }
      nearOrder(m, !more, small);
      group.add(m);
    }
  };
  for (const c of CLOTH.values()) mk(c.acc, c.mat);
  CLOTH.clear();
  for (let i = 0; i < C * C; i++) {
    mk(walls[i], wallMat, false, layer0);
    mk([roofs[i], rims[i], lips[i]], roofMat, false, undefined, [LIP * 5, LIP]);
    mk(stores[i], storeMat);
    mk(tiles[i], tileMat);
    mk(tins[i], tinMat);
    if (split) { mk(dWalls[i], wallMat, true, layer0); mk(dRoofs[i], roofMat, true); }
    await pause();
  }
  return {
    infos, group, materials: [wallMat, wallMatX, storeMat, storeMatX, ...(innerMat ? [innerMat] : [])],
    setNight(k: number) { ROOMS.uRoomNight.value = k; wallMat.emissiveIntensity = wallMatX.emissiveIntensity = k * 0.6; storeMat.emissiveIntensity = storeMatX.emissiveIntensity = k * 0.9; },
  };
}

/** how wide the lip round a roof's edge is */
const LIP = 0.28;

/** a world to build something in that isn't kept */
const ghost = (w: World): World => Object.assign(Object.create(w) as World, { add: <T>(s: T) => s, addRail: <T>(r: T) => r, addWall: <T>(s: T) => s, addFacade() {} });

/** awnings and canopies: white, teal, red, orange, sky, sunflower */
/** a number that belongs to a building's spot, without touching the shared random sequence */
const seedOf = (x: number, z: number) => ((Math.floor(x * 1.7) * 73856093) ^ (Math.floor(z * 1.3) * 19349663)) >>> 3;
/** the big halls' flat roofs stay pale: nobody paints four acres of felt */
const PARK_HALLS = ['#f0e8f4', '#d8e8f4', '#f6e8d0', '#e0dcf4', '#d8ecdc', '#f4dce4', '#e8e4ec'];
const PARK_ROOFS = ['#ff6a7a', '#35b8d8', '#ffb83a', '#8a5ad8', '#4ac07a', '#f0708a', '#4a86e8'];
const CANOPY_TINTS = ['#f4f1ea', '#3fb7a8', '#e8534a', '#f39a3c', '#5aa9e6', '#f2c84a'];

/** awning cloth by colour: stripes of the colour and cream (white ones: white and pale blue) */
const CLOTH = new Map<string, { acc: Acc; mat: THREE.Material }>();
function canopyCloth(hex: string) {
  let c = CLOTH.get(hex);
  if (c) return c;
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 4;
  const g = cv.getContext('2d')!;
  const plain = new THREE.Color(hex).getHSL({ h: 0, s: 0, l: 0 }).l > 0.88;
  g.fillStyle = hex; g.fillRect(0, 0, 64, 4);
  g.fillStyle = plain ? '#d6dfea' : '#f6f0e2'; g.fillRect(32, 0, 32, 4);
  // a soft seam between the stripes, so they read as sewn panels
  g.fillStyle = 'rgba(40,25,80,0.18)'; g.fillRect(31, 0, 2, 4); g.fillRect(63, 0, 1, 4); g.fillRect(0, 0, 1, 4);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  c = { acc: acc(), mat: toon(0xffffff, { map: tex, vertexColors: true, bands: 3, side: THREE.DoubleSide, detail: false }) };
  CLOTH.set(hex, c);
  return c;
}

/** a square post from y0 to y1 (four sides, no caps: the ground and the slab hide them) */
function postBox(a: Acc, x: number, z: number, y0: number, y1: number, r: number, c: [number, number, number]) {
  const S = [[-r, -r, r, -r, 0, -1], [r, -r, r, r, 1, 0], [r, r, -r, r, 0, 1], [-r, r, -r, -r, -1, 0]];
  for (const [x0, z0, x1, z1, nx, nz] of S) {
    const P = [[x + x0, y0, z + z0], [x + x1, y0, z + z1], [x + x1, y1, z + z1], [x + x0, y1, z + z0]];
    for (const t of [0, 2, 1, 0, 3, 2]) { const q = P[t]; a.pos.push(q[0], q[1], q[2]); a.nor.push(nx, 0, nz); a.uv.push(0, 0); a.col.push(c[0], c[1], c[2]); }
  }
}

/** a ring's corners, for its walls and for the shop fronts along their foot */
function ringCorners(ring: number[], doors: { edge: number; s0: number; s1: number }[] | undefined, shopOff: number, shops: boolean, house: boolean, big: boolean, shut?: (x: number, z: number) => boolean) {
  const n = ring.length / 2, S: Side[] = [];
  // which way round it goes: walls are read left to right from outside
  let area = 0, u = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) area += ring[j * 2] * ring[i * 2 + 1] - ring[i * 2] * ring[j * 2 + 1];
  const fu = area < 0 ? 1 : -1;
  for (let e = 0; e < n; e++) {
    const f = (e + 1) % n, ax = ring[e * 2], az = ring[e * 2 + 1], bx = ring[f * 2], bz = ring[f * 2 + 1], len = Math.hypot(bx - ax, bz - az);
    if (len < 0.01) continue;
    const D = doors?.filter((d) => d.edge === e) ?? [], a = D.length ? Math.min(...D.map((d) => d.s0)) - 0.3 : len, b = D.length ? len - Math.max(...D.map((d) => d.s1)) - 0.3 : len;
    S.push(fu > 0 ? { x0: ax, z0: az, x1: bx, z1: bz, u0: u, u1: u + len, e, free0: Math.max(0, a), free1: Math.max(0, b) } : { x0: bx, z0: bz, x1: ax, z1: az, u0: -(u + len), u1: -u, e, free0: Math.max(0, b), free1: Math.max(0, a) });
    u += len;
  }
  if (fu < 0) S.reverse();
  if (shut) for (const s of S) {
    const len = s.u1 - s.u0, dx = (s.x1 - s.x0) / len, dz = (s.z1 - s.z0) / len, near = (d: number) => shut(s.x0 + dx * d - dz * 0.5, s.z0 + dz * d + dx * 0.5), d = Math.min(1.2, len / 2);
    s.shut0 = near(d); s.shut1 = near(len - d);
  }
  // (some corners' rooms are bigger than others')
  const big1 = seedOf(ring[0], ring[1]) % 10;
  return {
    // (a house hasn't a window in every bay: its corners' rooms go on to the next)
    walls: cornerRooms(S, { bay: 3, least: house ? 3 : big1 < 6 ? 1.5 : 3.2, size: big ? 7 : house ? 3.6 : 3.8 + big1 * 0.16, end: house ? 9 : 6.5 }),
    shops: shops ? cornerRooms(S.map((s) => ({ ...s, u0: s.u0 + fu * shopOff, u1: s.u1 + fu * shopOff })), { bay: STORE.bayW, least: 2.6, size: 6, end: 9.5, oneFront: true }) : null,
  };
}

/** the edge of a ring nearest a point, as the segment's end points (for segDist) */
function standEdge(F: number[], x: number, z: number): [number, number, number, number] {
  let best: [number, number, number, number] = [F[0], F[1], F[2], F[3]], bd = Infinity;
  for (let i = 0, n = F.length / 2; i < n; i++) {
    const j = (i + 1) % n, d = segDist(x, z, F[i * 2], F[i * 2 + 1], F[j * 2], F[j * 2 + 1])[0];
    if (d < bd) { bd = d; best = [F[i * 2], F[i * 2 + 1], F[j * 2], F[j * 2 + 1]]; }
  }
  return best;
}

/** a stadium's outer wall: pale concrete between piers, with a dark open concourse under the rim */
function arenaWall(a: Parameters<typeof face>[0], ix: number, iz: number, jx: number, jz: number, nx: number, nz: number, len: number, bottom: number, base: number, top: number, wall: [number, number, number]) {
  const c: [number, number, number] = [wall[0] * 0.3 + 0.56, wall[1] * 0.3 + 0.55, wall[2] * 0.3 + 0.54];
  const dark: [number, number, number] = [0.22, 0.22, 0.27];
  const q = (y0: number, y1: number, off: number, col: [number, number, number]) =>
    face(a, [[ix + nx * off, y0, iz + nz * off], [jx + nx * off, y0, jz + nz * off], [jx + nx * off, y1, jz + nz * off], [ix + nx * off, y1, iz + nz * off]], [nx, 0, nz], col);
  q(bottom, top, 0, c);
  const h = top - base;
  if (h > 9) q(top - 4.4, top - 2.2, 0.04, dark);
  if (h > 16) q(base + 3.4, base + 5.6, 0.04, dark);
  // piers every 8 m or so, standing a little proud of the wall
  const k = Math.max(1, Math.round(len / 8)), ang = Math.atan2(jz - iz, jx - ix);
  for (let p = 0; p <= k; p++) {
    if ((p === 0 || p === k) && len < 4) continue;
    const t = p / k, x = ix + (jx - ix) * t + nx * 0.35, z = iz + (jz - iz) * t + nz * 0.35;
    obox(a, x, z, ang, 0.45, 0.35, bottom, top + 0.5, [c[0] * 1.06, c[1] * 1.06, c[2] * 1.06]);
  }
}
