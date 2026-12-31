import * as THREE from 'three';
import type { MapData, Building } from '../geo/mapdata';
import { World, PolySurface, Oriented, Rail, WallSeg, type Surface } from './collision';
import { pointInRing, ringCentroid, segDist, minRect, bounds, type Pts } from '../geo/geom';
import { BoxGrid } from '../geo/boxgrid';
import { pour, soup, weld, type Soup } from '../render/soup';
import { RoadIndex } from './props';
import { keepAlive } from '../render/dispose';
import type { Anchor } from '../sim/indoors';
import { planGarages, buildGarage, type GaragePlan } from './garage';
import { planMalls, buildMall, type GlassRoof, type Ride } from './mall';
import { planSecrets, buildSecret, backDoor, type SecretKind, type DanceFloor } from './secret';
import { planLobbies, buildLobby, liftPolys, showLift, stripMat, paletteOf, type Lift, type LiftPlan } from './lobby';
import { beatClock } from '../game/anim';
import type { SpringPad } from './skatekit';
import { FITS, NEW_LOOKS, SIGNS, STYLES, Film, digPool, fillHall, isNew, layFloor, layRoof, mapped, ownDie, type Filled, type Fit, type NewLook, type Wall } from './halls';
import type { Pit } from './pits';

// Rooms you skate into straight off the street: an arcade running through a block from one street
// to the next, or a big hall with doorways on two or three sides. They're cut out of real buildings:
// the footprint stays as it was (so nothing else on the map moves), the ground floor is hollowed
// under a slab, and the storeys above sit on top. Which buildings, and where the doors go, is worked
// out from the footprints alone, with what the map says about a building only making it likelier.

export type V2 = [number, number];
export type C3 = [number, number, number];

export interface Door {
  /** the footprint edge it's in, and from where to where along it */
  edge: number; s0: number; s1: number;
  /** its two sides on the facade, and the same two at the inner end of the passage */
  A: V2; B: V2; C: V2; D: V2;
  /** the middle of the opening on the facade, and which way is out */
  x: number; z: number; nx: number; nz: number;
  len: number;
  /** the floor at the facade, and the top of the opening */
  y: number; top: number;
}
export type Look = 'station' | 'gallery' | 'market' | 'warehouse' | 'garage' | 'mall' | 'bowl' | 'club' | 'lobby' | NewLook;
export interface RoomPlan {
  b: Building;
  kind: 'arcade' | 'hall' | 'garage' | 'mall' | 'bowl' | 'club' | 'lobby';
  look: Look;
  name: string;
  doors: Door[];
  /** the ramps and floors of a parking garage (garage.ts); `hall` is its street floor */
  garage?: GaragePlan;
  /** a lobby's lift to the roof (lobby.ts) */
  lift?: LiftPlan;
  /** the big room of a hall: a box along `ang`, half sizes hl and hw */
  hall?: { cx: number; cz: number; ang: number; hl: number; hw: number };
  /** the arcade's walk: from the first door along `ang` */
  hw: number;
  /** the hall's floor (an arcade's runs from door to door) */
  floor: number;
  /** how high it would like to be inside, and the least it takes */
  clear: number;
  need: number;
  /** which of the arcade (or mall) colourings */
  tint?: number;
  /** one of the last lot planned: it goes after everything else in every list */
  late?: boolean;
  /** the hole in the floor of the baths */
  pool?: Pit;
}

/** a corner of someone's round through a room: how long they stop there, looking which way */
export interface Stop { x: number; z: number; wait?: number; face?: number }
/** where a room's people go (src/sim/indoors.ts puts them there) */
export interface Folk { anchors: Anchor[]; loops: Stop[][]; rings: { x: number; z: number }[]; /** a ball game: its middle, how far it spreads each way, and which way it's played */ game?: { x: number; z: number; hu: number; hv: number; yaw: number; hoops?: C3[] } }
/** something that can be knocked about (src/sim/clutter.ts): `rack` is the ten pins it's one of */
export interface Loose { id: string; x: number; y: number; z: number; ang: number; tint?: string; rack?: number }
/** a board on a wall inside to paint on: its middle, which way it faces, and how big a picture it takes */
export interface Board { x: number; y: number; z: number; nx: number; nz: number; w: number; h: number; big: boolean; floor: number }

/** a room as the game sees it: what's inside it, how high it is, where its doors are */
export interface Room {
  minX: number; maxX: number; minZ: number; maxZ: number;
  polys: Pts[];
  kind: 'arcade' | 'hall' | 'garage' | 'mall' | 'bowl' | 'club' | 'lobby'; name: string;
  /** the floors of a garage or a mall, each with its own people */
  floors?: Floor[];
  /** what stands in for the inside when it's too far off to draw */
  far?: THREE.Object3D;
  /** a mall's glass roof, its escalators (where people get on and off, and their moving steps) and its fountain */
  sky?: GlassRoof; rides?: Ride[]; steps?: { pos: number[]; uv: number[] }; pads?: SpringPad[];
  /** nobody tells you about this one: off the map till you've found it. Its hatch on the roof, and where its music comes from */
  secret?: SecretKind; found?: boolean; hatch?: { x: number; z: number; y: number }; music?: { x: number; y: number; z: number };
  /** (`side`: how much of the wall either side goes with it) */
  doors: { x: number; z: number; nx: number; nz: number; y: number; w: number; top: number; side?: number }[];
  /** the lowest floor and the highest ceiling */
  y0: number; y1: number;
  group: THREE.Group;
  look: Look; folk: Folk;
  boards: Board[];
  /** where cans of paint hang */
  cans: { x: number; y: number; z: number }[];
  /** what's lying about in it, where its people don't walk, and the lights that go on and off by turns */
  loose?: Loose[]; keepOut?: Pts[]; blink?: THREE.Object3D[]; late?: boolean;
}

/** one floor of a garage or a mall: its outline, what stands on it, and who's there */
export interface Floor { y: number; ring: Pts | null; blocks: { x: number; z: number; ang: number; hu: number; hv: number }[]; folk: Folk; roof?: boolean }

const DOOR_H = 4.6, ARC_DOOR_H = 5.2;
const SHOP_H = 4.2;

const inPoly = (x: number, z: number, polys: Pts[]) => polys.some((p) => pointInRing(x, z, p));

// ---------------------------------------------------------------------------------------------
// planning
// ---------------------------------------------------------------------------------------------

export const inside = (b: Building, x: number, z: number) => pointInRing(x, z, b.outer) && !b.holes.some((h) => pointInRing(x, z, h));

interface Cast { edge: number; s0: number; s1: number; A: V2; B: V2; dist: number; swap: boolean }

/**
 * From a point inside a building, a passage 2*hw wide straight out through one wall: where it comes
 * out, or null when it would meet a corner, a courtyard or a wall at a slant.
 */
function cast(b: Building, ox: number, oz: number, dx: number, dz: number, hw: number, max: number): Cast | null {
  const lx = -dz, lz = dx, rings = [b.outer, ...b.holes];
  const hits: { edge: number; t: number; s: number }[] = [];
  for (const l of [-hw, 0, hw]) {
    const px = ox + lx * l, pz = oz + lz * l;
    let best: { ring: number; edge: number; t: number; s: number } | null = null;
    for (let r = 0; r < rings.length; r++) {
      const R = rings[r], n = R.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, ax = R[i * 2], az = R[i * 2 + 1], ex = R[j * 2] - ax, ez = R[j * 2 + 1] - az;
        const den = dx * ez - dz * ex;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((ax - px) * ez - (az - pz) * ex) / den, u = ((ax - px) * dz - (az - pz) * dx) / den;
        if (t < 0.05 || u < 0 || u > 1 || (best && t >= best.t)) continue;
        best = { ring: r, edge: i, t, s: u * Math.hypot(ex, ez) };
      }
    }
    if (!best || best.ring !== 0 || best.t > max || (hits.length && hits[0].edge !== best.edge)) return null;
    hits.push(best);
  }
  const O = b.outer, n = O.length / 2, i = hits[0].edge, j = (i + 1) % n;
  const ex = O[j * 2] - O[i * 2], ez = O[j * 2 + 1] - O[i * 2 + 1], L = Math.hypot(ex, ez);
  if (Math.abs(dx * ez - dz * ex) / L < 0.86) return null;
  const s0 = Math.min(hits[0].s, hits[2].s), s1 = Math.max(hits[0].s, hits[2].s);
  if (s0 < 0.6 || s1 > L - 0.6) return null;
  // solid building either side, the whole way
  for (let t = 0.4; t < hits[1].t - 0.6; t += 1.2) for (const l of [-hw - 0.7, hw + 0.7]) {
    if (!inside(b, ox + dx * t + lx * l, oz + dz * t + lz * l)) return null;
  }
  const at = (s: number): V2 => [O[i * 2] + (ex / L) * s, O[i * 2 + 1] + (ez / L) * s];
  return { edge: i, s0, s1, A: at(s0), B: at(s1), dist: hits[1].t, swap: hits[0].s > hits[2].s };
}

/** what the map says a big building is for, as a look, with how much it wants to be a hall */
function hallLook(b: Building, tags: string[]): [Look, number] {
  const t = tags.join(' ') + ' ' + b.kind + ' ' + (b.use ?? '') + ' ' + (b.inside ?? '');
  if (/station|transportation|terminal|ferry/.test(t) && !/fire_station|police/.test(t)) return ['station', 60];
  if (/marketplace|\bmarket\b/.test(t)) return ['market', 48];
  if (/museum|gallery|library|arts_centre|exhibition/.test(t)) return ['gallery', 44];
  if (/warehouse|industrial|hangar|manufacture|factory|depot/.test(t)) return ['warehouse', 42];
  if (/mall|department_store|supermarket/.test(t)) return ['market', 34];
  if (/theatre|townhall|civic|public|conference|events_venue|university|college/.test(t)) return ['gallery', 26];
  // nothing said: a low wide block is a warehouse, a city one a market hall
  return [isFinite(b.height) && b.height > 16 ? 'market' : 'warehouse', 4];
}

/** how built up a square is, on the scale its rooms are counted out by: 0.3 for bare hills, 2 in a town, 7 in Tokyo, 13 in the Loop */
function builtUp(md: MapData) {
  // floors stacked over each square metre of ground: 0.5-0.8 in a town, 1.3 in Venice, 4 in Manhattan
  let floors = 0;
  for (const b of md.buildings) if (!b.part) floors += b.area * Math.max(1, (isFinite(b.height) ? b.height : 7) / 3.4);
  return 0.3 + (2.6 * floors) / (4 * md.half * md.half);
}

/**
 * How many of each suit a square this built up. They're chosen in two goes. The first is a few to
 * give any square one of everything; the second fills in round those, the more the denser it is, up
 * to about 25 in all. (In that order so that adding to the second never moves a room, or a secret
 * someone's found, from where it was. And by the map alone, never the device: a phone has the same.)
 */
function roomsFor(built: number) {
  const n = Math.max(1, Math.round(Math.min(8, built)));
  return {
    halls: Math.ceil(n / 2), arcades: Math.max(n > 1 ? 1 : 0, Math.floor(n / 2)),
    more: { through: Math.min(15, Math.round(built * 1.45)), malls: built > 6 ? 2 : 1, garages: built > 9 ? 4 : built > 6 ? 3 : built > 4 ? 2 : 1, secrets: built > 9 ? 4 : built > 5 ? 3 : built > 1.6 ? 2 : 1 },
  };
}

/** choose the buildings and cut the plans; `taken` are buildings already cut for something else */
export function* planInteriors(md: MapData, world: World, taken: Map<Building, unknown>): Generator<void, Map<Building, RoomPlan>> {
  const out = new Map<Building, RoomPlan>();
  const boxes = md.buildings.map((b) => bounds(b.outer)), grid = new BoxGrid(boxes), roads = new RoadIndex(md.roads);
  const other = (x: number, z: number, self: Building, below: number) => {
    for (const j of grid.at(x, z)) {
      const o = md.buildings[j], q = boxes[j];
      if (o === self || o.minHeight >= below || x < q.minX || x > q.maxX || z < q.minZ || z > q.maxZ) continue;
      if (pointInRing(x, z, o.outer) && !o.holes.some((h) => pointInRing(x, z, h))) return true;
    }
    return false;
  };
  const lim = md.half - 12;
  // raised ways and mapped walls, by the 20 m square, for the second go to keep its doorways clear of
  let bars: Map<number, number[][]> | null = null;
  const cellOf = (x: number, z: number) => Math.floor(x / 20) * 4096 + Math.floor(z / 20);
  const gather = () => {
    bars = new Map();
    const run = (pts: Pts, half: number) => {
      for (let i = 2; i < pts.length; i += 2) {
        const q = [pts[i - 2], pts[i - 1], pts[i], pts[i + 1], half], n = Math.max(1, Math.ceil(Math.hypot(q[2] - q[0], q[3] - q[1]) / 8)), seen = new Set<number>();
        for (let k = 0; k <= n; k++) for (const dx of [-8, 8]) for (const dz of [-8, 8]) seen.add(cellOf(q[0] + ((q[2] - q[0]) * k) / n + dx, q[1] + ((q[3] - q[1]) * k) / n + dz));
        for (const c of seen) { const l = bars!.get(c); if (l) l.push(q); else bars!.set(c, [q]); }
      }
    };
    // (and the footpaths that lead onto them, which climb to get there)
    const up = md.roads.filter((w) => w.bridge || w.layer > 0), ends = new Set(up.flatMap((w) => w.nodes.filter((n) => n)));
    for (const w of up) run(w.pts, w.width / 2);
    for (const w of md.roads) if (!w.bridge && !(w.layer > 0) && !w.car && w.nodes.some((n) => ends.has(n))) run(w.pts, w.width / 2);
    for (const b of md.barriers) run(b.pts, 0.3);
  };
  const barred = (x: number, z: number, pad: number) => (bars!.get(cellOf(x, z)) ?? []).some(([ax, az, bx, bz, half]) => {
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(ax + dx * t - x, az + dz * t - z) < half + pad;
  });
  /** open, dry, level ground outside a doorway, with a street or a path not far off */
  const street = (self: Building, c: Cast, dx: number, dz: number, hw: number): number | null => {
    const x = (c.A[0] + c.B[0]) / 2, z = (c.A[1] + c.B[1]) / 2, g = world.terrainAt(x + dx, z + dz);
    for (const k of [0.8, 2.6, 4.6]) for (const l of [-hw, 0, hw]) {
      const px = x + dx * k - dz * l, pz = z + dz * k + dx * l;
      if (Math.abs(px) > lim || Math.abs(pz) > lim || other(px, pz, self, 4) || !isNaN(world.waterAt(px, pz)) || Math.abs(world.terrainAt(px, pz) - g) > 0.35 + k * 0.1) return null;
    }
    if (bars) for (const k of [1, 2.6, 4.2]) for (const l of [-hw * 0.6, hw * 0.6]) if (barred(x + dx * k - dz * l, z + dz * k + dx * l, 0.9)) return null;
    const d = roads.clearance(x + dx * 3, z + dz * 3);
    return d > 20 ? null : g;
  };
  const tagsIn = new Map<Building, string[]>();
  for (const q of md.pois) {
    const tag = q.sub ?? q.tour;
    if (!tag) continue;
    for (const j of grid.at(q.x, q.z)) { const b = md.buildings[j]; if (b.area > 500 && !b.part && pointInRing(q.x, q.z, b.outer)) { const l = tagsIn.get(b); if (l) l.push(tag); else tagsIn.set(b, [tag]); break; } }
  }
  const walked = new Set<Building>();
  for (const p of md.passages ?? []) {
    for (let k = 0; k + 3 < p.length; k += 2) { const x = (p[k] + p[k + 2]) / 2, z = (p[k + 1] + p[k + 3]) / 2; for (const j of grid.at(x, z)) if (pointInRing(x, z, md.buildings[j].outer)) walked.add(md.buildings[j]); }
  }
  const usable = md.buildings.filter((b) => b.area >= 650 && !b.part && !b.solid && !b.landmark && b.minHeight <= 0.5 && b.kind !== 'roof' && !b.arena && !taken.has(b)
    && !/^(church|mosque|temple|parking|fuel|greenhouse|hospital|fire|park|school)$/.test(b.use ?? '')
    && !/^(house|detached|semidetached_house|bungalow|terrace|farm|church|cathedral|chapel|mosque|temple|synagogue|shrine|prison|garage|garages|parking)$/.test(b.kind)
    && (!b.roofShape || b.roofShape === 'flat') && !(b.height < 6.6));
  const away = (b: Building) => { const [x, z] = ringCentroid(b.outer); return Math.hypot(x, z); };
  /** (a house's roof may be pitched, and a building of unknown height may turn out low) */
  const sure = (b: Building) => (isFinite(b.height) ? 0 : -6) + (b.area < 1400 && !(b.height >= 20) ? -14 : 0);
  /** a good way from any room there is already */
  const far = (b: Building, d: number) => { const [x, z] = ringCentroid(b.outer); return [...out.values()].every((r) => { const [u, w] = ringCentroid(r.b.outer); return Math.hypot(x - u, z - w) > d; }); };
  const built = builtUp(md), want = roomsFor(built), count = (...kinds: RoomPlan['kind'][]) => [...out.values()].filter((p) => kinds.includes(p.kind)).length;

  /** n more rooms of the new kinds, each what the map says it is or else whichever there's least of that will go in */
  const addMore = function* (n: number, tally: Record<NewLook, number>, only?: NewLook) {
    const list = md.buildings.filter((b) => b.area >= 330 && !b.part && !b.solid && !b.landmark && b.minHeight <= 0.5 && !b.arena && !taken.has(b) && !out.has(b)
      && !/^(church|mosque|temple|parking|fuel|greenhouse|hospital|fire|park|school)$/.test(b.use ?? '')
      && !/^(roof|house|detached|semidetached_house|bungalow|terrace|farm|church|cathedral|chapel|mosque|temple|synagogue|shrine|prison|garage|garages|parking|hut|shed)$/.test(b.kind)
      && (!b.roofShape || b.roofShape === 'flat') && !(b.height < 5.6))
      .map((b) => { const [x, z] = ringCentroid(b.outer), look = mapped(b, tagsIn.get(b) ?? []), die = ownDie(b, md, x, z); return { b, look, die, failed: new Set<NewLook>(), s: (look ? 60 : 0) - away(b) / 40 + Math.min(b.area, 2400) / 400 + (isFinite(b.height) ? 0 : -4) + (b.name ? 2 : 0) + die * 6 }; }).filter((c) => !only || c.look === only)
      .sort((a, c) => c.s - a.s).slice(0, 420);
    let made = 0, tries = 0;
    for (const gap of [150, 95, 60, 38]) for (const c of list) {
      if (made >= n || tries > 900) return;
      if (out.has(c.b) || !far(c.b, gap)) continue;
      const want = c.look ? [c.look] : [...NEW_LOOKS].sort((a, d) => tally[a] - tally[d] || ((c.die * 7919 * (NEW_LOOKS.indexOf(a) + 3)) % 1) - ((c.die * 7919 * (NEW_LOOKS.indexOf(d) + 3)) % 1));
      let looked = 0;
      for (const l of want) {
        // (only what there's least of, or next to least)
        if (looked >= 3 || (!c.look && tally[l] > tally[want[0]] + 1)) break;
        if (c.failed.has(l) || c.b.area < FITS[l].area || c.b.height < FITS[l].need) continue;
        yield; looked++; tries++;
        const p = planHall(c.b, l, world, other, street, FITS[l]);
        if (!p) { c.failed.add(l); continue; }
        p.late = true; tally[l]++; made++; out.set(c.b, p); break;
      }
    }
  };

  // --- malls, where the map has them
  yield;
  planMalls(md, world, other, street, tagsIn, taken, out, built, built > 4 ? 2 : 1, true);

  // --- halls: the biggest box that fits, with ways out on two sides or more
  const halls = usable.filter((b) => b.area >= 900 && !out.has(b)).map((b) => { const [look, w] = hallLook(b, tagsIn.get(b) ?? []); return { b, look, sure: w > 10, s: w + Math.min(b.area, 4000) / 200 - away(b) / 40 + sure(b) }; }).sort((a, c) => c.s - a.s);
  const tried = new Map<Building, RoomPlan | null>(), looks: Partial<Record<Look, number>> = {};
  // (spread over the square if they'll go, and only then closer together)
  const addHalls = function* (n: number, gaps: number[], most = 80) { let made = 0; for (const gap of gaps) while (made < n) {
    // (each one of a kind makes the next of it less wanted: a square's rooms shouldn't all be stations)
    let best: (typeof halls)[number] | null = null, bs = -Infinity;
    for (let i = 0; i < Math.min(most, halls.length); i++) {
      const h = halls[i];
      const s = h.s - (h.sure ? 24 : 0) * (looks[h.look] ?? 0);
      if (s <= bs || out.has(h.b) || tried.get(h.b) === null || !far(h.b, gap)) continue;
      best = h; bs = s;
    }
    if (!best) break;
    let p = tried.get(best.b);
    if (p === undefined) yield;
    if (p === undefined) tried.set(best.b, (p = planHall(best.b, best.look, world, other, street)));
    if (!p) continue;
    // where the map doesn't say what a building's for, whatever there's least of so far
    const h = best, liked = (l: Look) => (looks[l] ?? 0) - (l === h.look ? 0.5 : 0);
    if (!h.sure) p.look = (['market', 'gallery', 'warehouse'] as Look[]).filter((l) => l !== 'warehouse' || !(h.b.height > 16)).sort((a, c) => liked(a) - liked(c))[0];
    looks[p.look] = (looks[p.look] ?? 0) + 1;
    out.set(h.b, p); made++;
  } };
  yield* addHalls(want.halls, [210, 110]);

  // --- arcades: straight through from one street to another
  const arcs = usable.filter((b) => b.area <= 20000 && !out.has(b)).map((b) => {
    const t = (tagsIn.get(b) ?? []).join(' ') + ' ' + b.kind;
    return { b, s: (walked.has(b) ? 34 : 0) + (/mall|retail|department_store|marketplace|commercial/.test(t) ? 18 : /hotel|office|shop|clothes|gift|cafe/.test(t) ? 8 : 0) - away(b) / 32 + sure(b) };
  }).sort((a, c) => c.s - a.s);
  const cut = new Map<Building, { s: number; p: RoomPlan } | null>();
  let tints = 0;
  const addArcades = function* (n: number, gaps: number[], most = 110) { for (let made = 0; made < n; made++) {
    let best: { s: number; p: RoomPlan } | null = null;
    for (const gap of gaps) {
      for (let i = 0; i < Math.min(most, arcs.length); i++) {
        const a = arcs[i];
        if (best && a.s + 22 < best.s) break;
        if (out.has(a.b) || !far(a.b, gap)) continue;
        let p = cut.get(a.b);
        if (p === undefined) yield;
        if (p === undefined) cut.set(a.b, (p = planArcade(a.b, world, other, street)));
        if (p && (!best || a.s + p.s > best.s)) best = { s: a.s + p.s, p: p.p };
      }
      if (best) break;
    }
    if (!best) break;
    best.p.tint = tints++ % ARCADES.length;
    out.set(best.p.b, best.p);
  } };
  yield* addArcades(want.arcades, [190, 110]);
  yield;
  planGarages(md, world, other, street, tagsIn, taken, out, built, 0);
  yield;
  if (!count('mall')) planMalls(md, world, other, street, tagsIn, taken, out, built, 1, false);
  yield;
  planSecrets(md, world, roads, other, street, tagsIn, taken, out, built > 1.6 ? 2 : 1);

  // --- and the second go, round those: half halls and half arcades, or whichever will still go
  gather();
  for (const m of [tried, cut] as Map<Building, unknown>[]) for (const [b, p] of m) if (p) m.delete(b); // (looked at again, more fussily)
  const { more } = want, left = () => more.through - count('hall', 'arcade');
  yield;
  if (count('mall') < more.malls) planMalls(md, world, other, street, tagsIn, taken, out, built, more.malls, false);
  yield;
  if (count('garage') < more.garages) planGarages(md, world, other, street, tagsIn, taken, out, built, more.garages);
  if (left() > 0) yield* addHalls(Math.ceil(left() / 2), [150, 90], 240);
  if (left() > 0) yield* addArcades(left(), [150, 90, 60], 240);
  if (left() > 0) yield* addHalls(left(), [90, 60], 240);
  yield;
  if (count('bowl', 'club') < more.secrets) planSecrets(md, world, roads, other, street, tagsIn, taken, out, more.secrets);
  // --- and last, with the rest settled, lobbies in a few of the tallest towers
  yield;
  yield* planLobbies(md, world, other, street, taken, out);
  // --- and after all that, half as many again of ten more kinds (halls.ts). (Last, so every room
  // there was before them is where it was; and what the map calls a library is one, wherever it came.)
  yield;
  const tally = Object.fromEntries(NEW_LOOKS.map((l) => [l, 0])) as Record<NewLook, number>;
  for (const [b, p] of out) if (p.kind === 'hall') { const l = mapped(b, tagsIn.get(b) ?? []), h = p.hall!; if (l && h.hl * 2 >= FITS[l].minU && h.hw * 2 >= FITS[l].minV) { p.look = l; p.clear = FITS[l].clear; tally[l]++; } }
  yield* addMore(Math.ceil(out.size * 0.5), tally);
  // (docks and industrial estates have few rooms by that reckoning: where warehouses are mapped, three of them can be gone into)
  if (tally.depot < 3) yield* addMore(3 - tally.depot, tally, 'depot');
  for (const p of out.values()) settle(p, world);
  return out;
}

export type Other = (x: number, z: number, self: Building, below: number) => boolean;
export type Street = (self: Building, c: Cast, dx: number, dz: number, hw: number) => number | null;

const doorOf = (c: Cast, C: V2, D: V2, dx: number, dz: number, len: number, y: number, h: number): Door =>
  ({ edge: c.edge, s0: c.s0, s1: c.s1, A: c.A, B: c.B, C, D, x: (c.A[0] + c.B[0]) / 2, z: (c.A[1] + c.B[1]) / 2, nx: dx, nz: dz, len, y, top: y + h });

function planArcade(b: Building, world: World, other: Other, street: Street): { s: number; p: RoomPlan } | null {
  const O = b.outer, n = O.length / 2;
  let best: { s: number; p: RoomPlan } | null = null;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ex = O[j * 2] - O[i * 2], ez = O[j * 2 + 1] - O[i * 2 + 1], L = Math.hypot(ex, ez);
    if (L < 9.5) continue;
    let nx = -ez / L, nz = ex / L; // inward
    if (!pointInRing(O[i * 2] + ex / 2 + nx * 0.3, O[i * 2 + 1] + ez / 2 + nz * 0.3, O)) { nx = -nx; nz = -nz; }
    for (const hw of [4.4, 3.6]) for (const f of [0.5, 0.36, 0.64, 0.22, 0.78]) {
      const x = O[i * 2] + ex * f, z = O[i * 2 + 1] + ez * f;
      const ix = x + nx * 0.7, iz = z + nz * 0.7;
      const back = cast(b, ix, iz, -nx, -nz, hw, 3);
      if (!back) continue;
      const on = cast(b, ix, iz, nx, nz, hw, 115);
      if (!on || on.dist < 17) continue;
      const len = on.dist + 0.7;
      const s = 14 - Math.abs(len - 46) * 0.25 - Math.abs(f - 0.5) * 4 + (hw > 4 ? 4 : 0);
      if (best && s <= best.s) continue;
      const y0 = street(b, back, -nx, -nz, hw), y1 = street(b, on, nx, nz, hw);
      if (y0 === null || y1 === null || Math.abs(y1 - y0) / len > 0.06) continue;
      let clash = false;
      for (let t = 0; t <= len && !clash; t += 2) for (const l of [-hw, 0, hw]) if (other(x + nx * t - nz * l, z + nz * t + nx * l, b, 9)) { clash = true; break; }
      if (clash) continue;
      const d0 = doorOf(back, back.B, back.A, -nx, -nz, 0.6, y0, ARC_DOOR_H), d1 = doorOf(on, on.B, on.A, nx, nz, 0.6, y1, ARC_DOOR_H);
      for (const d of [d0, d1]) { d.D = [d.A[0] - d.nx * 0.6, d.A[1] - d.nz * 0.6]; d.C = [d.B[0] - d.nx * 0.6, d.B[1] - d.nz * 0.6]; }
      best = { s, p: { b, kind: 'arcade', look: 'market', name: b.name ?? '', doors: [d0, d1], hw, floor: Math.max(y0, y1), clear: 9, need: 6.6 } };
    }
  }
  return best;
}

/** the biggest box inside a building, well clear of its outside walls: in the frame of the footprint's own box, as far as it matters (maxU by maxV) */
export function boxIn(b: Building, other: Other, maxU: number, maxV: number, below: number) {
  const o = minRect(b.outer), c = Math.cos(o.ang), s = Math.sin(o.ang);
  const W = (u: number, v: number): V2 => [o.cx + u * c - v * s, o.cz + u * s + v * c];
  // the footprint as cells: solid building, well clear of every outside wall
  const cell = Math.max(1.5, Math.sqrt(4 * o.hl * o.hw) / 56), nu = Math.floor((2 * o.hl) / cell), nv = Math.floor((2 * o.hw) / cell);
  if (nu < 8 || nv < 6) return null;
  const rings = [b.outer, ...b.holes], ok = new Uint8Array(nu * nv);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const [x, z] = W(-o.hl + (i + 0.5) * cell, -o.hw + (j + 0.5) * cell);
    if (!inside(b, x, z) || other(x, z, b, below)) continue;
    let near = false;
    for (const R of rings) { for (let k = 0, n = R.length / 2; k < n && !near; k++) { const q = (k + 1) % n; near = segDist(x, z, R[k * 2], R[k * 2 + 1], R[q * 2], R[q * 2 + 1])[0] < cell * 0.75 + 0.9; } if (near) break; }
    if (!near) ok[j * nu + i] = 1;
  }
  // the biggest rectangle of them (no more than the room needs counted either way)
  const up = new Int32Array(nu);
  let best = { a: 0, i0: 0, i1: 0, j0: 0, j1: 0 };
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) up[i] = ok[j * nu + i] ? up[i] + 1 : 0;
    for (let i = 0; i < nu; i++) { let h = Infinity; for (let k = i; k < nu && up[k]; k++) { h = Math.min(h, up[k]); const w = (k - i + 1) * cell, d = h * cell, a = Math.min(Math.max(w, d), maxU * 1.6) * Math.min(Math.min(w, d), maxV * 1.5); if (a > best.a) best = { a, i0: i, i1: k + 1, j0: j - h + 1, j1: j + 1 }; } }
  }
  if (!best.a) return null;
  const u0 = -o.hl + best.i0 * cell, u1 = -o.hl + best.i1 * cell, v0 = -o.hw + best.j0 * cell, v1 = -o.hw + best.j1 * cell;
  return { ang: o.ang, W, u0, u1, v0, v1 };
}

/** ways out of a box inside a building, 2 * DW wide: the best on each side, best first */
export function waysOut(b: Building, world: World, other: Other, street: Street, hx: number, hz: number, ang: number, hl: number, hw: number, DW: number, max: number, high: number) {
  const ca = Math.cos(ang), sa = Math.sin(ang), found: { side: number; d: Door; s: number }[] = [];
  for (const [side, dx, dz, ex, ez, reach, span] of [[0, ca, sa, -sa, ca, hl, hw], [1, -ca, -sa, sa, -ca, hl, hw], [2, -sa, ca, -ca, -sa, hw, hl], [3, sa, -ca, ca, sa, hw, hl]] as const) {
    let bd: { side: number; d: Door; s: number } | null = null;
    for (const f of [0, 0.35, -0.35, 0.65, -0.65]) {
      const l = f * span;
      if (Math.abs(l) > span - DW - 0.8) continue;
      const ox = hx + dx * (reach - 0.05) + ex * l, oz = hz + dz * (reach - 0.05) + ez * l;
      const hit = cast(b, ox, oz, dx, dz, DW, max);
      if (!hit) continue;
      const sc = -hit.dist * 0.5 - Math.abs(f) * 5;
      if (bd && sc <= bd.s) continue;
      const y = street(b, hit, dx, dz, DW);
      if (y === null) continue;
      let clash = false;
      for (let t = 0; t < hit.dist && !clash; t += 2) clash = other(ox + dx * t, oz + dz * t, b, 6);
      if (clash) continue;
      // (the inner end lines up with the sides: A runs to D, B to C)
      const L: V2 = [ox - dz * DW, oz + dx * DW], R: V2 = [ox + dz * DW, oz - dx * DW];
      const nearL = Math.hypot(L[0] - hit.A[0], L[1] - hit.A[1]) + Math.hypot(R[0] - hit.B[0], R[1] - hit.B[1]) < Math.hypot(R[0] - hit.A[0], R[1] - hit.A[1]) + Math.hypot(L[0] - hit.B[0], L[1] - hit.B[1]);
      bd = { side, s: sc, d: doorOf(hit, nearL ? R : L, nearL ? L : R, dx, dz, hit.dist, y, high) };
    }
    if (bd) found.push(bd);
  }
  return found.sort((p, q) => q.s - p.s);
}

function planHall(b: Building, look: Look, world: World, other: Other, street: Street, fit?: Fit): RoomPlan | null {
  const MAXU = fit?.maxU ?? 46, MAXV = fit?.maxV ?? 25, box = boxIn(b, other, MAXU, MAXV, 11);
  if (!box) return null;
  const { W, u0, u1, v0, v1 } = box, o = box;
  const longU = u1 - u0 >= v1 - v0, du = Math.min(u1 - u0, longU ? MAXU : MAXV), dv = Math.min(v1 - v0, longU ? MAXV : MAXU);
  if (Math.max(du, dv) < (fit?.minU ?? 20) || Math.min(du, dv) < (fit?.minV ?? 12.5)) return null;
  let pick: { s: number; p: RoomPlan } | null = null;
  const places = (a: number, e: number, d: number) => (e - a - d < 1.5 ? [(a + e) / 2] : [(a + e) / 2, a + d / 2, e - d / 2]);
  for (const cu of places(u0, u1, du)) for (const cv of places(v0, v1, dv)) {
    const [hx, hz] = W(cu, cv), ang = o.ang + (longU ? 0 : Math.PI / 2), hl = (longU ? du : dv) / 2, hw = (longU ? dv : du) / 2;
    const DW = fit?.dw ?? 3, found = waysOut(b, world, other, street, hx, hz, ang, hl, hw, DW, 36, fit ? Math.min(DOOR_H, fit.need - 1.5) : DOOR_H);
    if (found.length < 2) continue;
    // (most of them have something to put across the far end: a way in at each end and one in the side won't do)
    if (fit && found.length > 2 && found.some((q) => q.side === 0) && found.some((q) => q.side === 1)) found.splice(found.map((q) => q.side < 2).lastIndexOf(true), 1);
    // the floor is level, so the doors have to be too (what's left over is a ramp in the passage)
    for (let k = found.length; k >= 2; k--) {
      const set = found.slice(0, Math.min(3, k)), y = set.reduce((t, q) => t + q.d.y, 0) / set.length;
      if (set.some((q) => Math.abs(q.d.y - y) > 0.12 + q.d.len * 0.11)) { continue; }
      const sc = set.reduce((t, q) => t + q.s + 12, 0) + (set.length >= 2 && set.some((p) => set.some((q) => p.side + q.side === 1 || p.side + q.side === 5)) ? 8 : 0);
      if (!pick || sc > pick.s) pick = { s: sc, p: { b, kind: 'hall', look, name: b.name ?? '', doors: set.map((q) => q.d), hall: { cx: hx, cz: hz, ang, hl, hw }, hw: DW, floor: y, clear: fit?.clear ?? Math.min(12, 7 + hw * 0.4), need: fit?.need ?? 7 } };
      break;
    }
  }
  return pick?.p ?? null;
}

/** bring the ground under a room down below its floor, then read the doorsteps off what's left */
function settle(p: RoomPlan, world: World) {
  const hf = world.terrain, st = hf.step, polys = roomPolys(p), all = polys.flat(), bb = bounds(all);
  const under = (x: number, z: number) => (p.kind === 'arcade' ? arcadeFloor(p, x, z) : hallFloor(p, x, z)) - 0.12;
  for (let j = Math.floor((bb.minZ - hf.z0) / st) - 1; j <= Math.ceil((bb.maxZ - hf.z0) / st) + 1; j++) for (let i = Math.floor((bb.minX - hf.x0) / st) - 1; i <= Math.ceil((bb.maxX - hf.x0) / st) + 1; i++) {
    if (i < 0 || j < 0 || i >= hf.n || j >= hf.n) continue;
    const x = hf.x0 + i * st, z = hf.z0 + j * st;
    if (!inside(p.b, x, z)) continue;
    // (a sample reaches a step out: any that touches the room)
    let near = inPoly(x, z, polys);
    for (let k = 0; k < 8 && !near; k++) near = inPoly(x + Math.cos(k * 0.785) * st * 1.2, z + Math.sin(k * 0.785) * st * 1.2, polys);
    if (near) hf.data[j * hf.n + i] = Math.min(hf.data[j * hf.n + i], under(x, z));
  }
  for (const d of p.doors) { const y = Math.max(world.terrainAt(d.A[0], d.A[1]), world.terrainAt(d.B[0], d.B[1]), world.terrainAt(d.x, d.z)) + 0.03; d.top += y - d.y; d.y = y; }
  if (p.kind === 'arcade') p.floor = Math.max(p.doors[0].y, p.doors[1].y);
  // (samples outside the building are the street's, and stay put: where one of those still holds the
  // ground up through the floor, the ground stops at the room's edge instead)
  for (const outer of polys) {
    const b = bounds(outer); let up = false;
    for (let x = b.minX; x <= b.maxX && !up; x += 0.8) for (let z = b.minZ; z <= b.maxZ && !up; z += 0.8) up = pointInRing(x, z, outer) && hf.at(x, z) > under(x, z) + 0.09;
    if (up) world.addSink({ outer, ...b, y: under });
  }
  if (p.look === 'baths') { const pit = digPool(p); if (pit) p.pool = world.addPit(pit); }
}

/** the plan's shapes: an arcade's walk and its two thresholds, or a hall and its passages */
export function roomPolys(p: RoomPlan): Pts[] {
  const quad = (a: V2, b: V2, c: V2, d: V2): Pts => [...a, ...b, ...c, ...d];
  const out: Pts[] = [];
  if (p.kind === 'arcade') {
    const [d, e] = p.doors;
    // which of the far door's sides is opposite which of the near one's
    const flip = Math.hypot(d.A[0] - e.A[0], d.A[1] - e.A[1]) + Math.hypot(d.B[0] - e.B[0], d.B[1] - e.B[1]) > Math.hypot(d.A[0] - e.B[0], d.A[1] - e.B[1]) + Math.hypot(d.B[0] - e.A[0], d.B[1] - e.A[1]);
    out.push(quad(d.A, d.B, flip ? e.A : e.B, flip ? e.B : e.A));
  } else {
    const h = p.hall!, c = Math.cos(h.ang), s = Math.sin(h.ang), W = (u: number, v: number): V2 => [h.cx + u * c - v * s, h.cz + u * s + v * c];
    out.push(quad(W(-h.hl, -h.hw), W(h.hl, -h.hw), W(h.hl, h.hw), W(-h.hl, h.hw)));
  }
  // (a hand's breadth into the hall, so no sliver of wall is left between the two)
  for (const d of p.doors) out.push(quad(d.A, d.B, [d.C[0] - d.nx * 0.1, d.C[1] - d.nz * 0.1], [d.D[0] - d.nx * 0.1, d.D[1] - d.nz * 0.1]));
  if (p.lift) out.push(...liftPolys(p)); // (these two last)
  return out;
}

function arcadeFloor(p: RoomPlan, x: number, z: number) {
  const [d, e] = p.doors, dx = e.x - d.x, dz = e.z - d.z, t = ((x - d.x) * dx + (z - d.z) * dz) / (dx * dx + dz * dz);
  return d.y + (e.y - d.y) * Math.max(0, Math.min(1, t));
}
export function hallFloor(p: RoomPlan, x: number, z: number) {
  // the level floor, and a ramp out through each passage to the street
  for (const d of p.doors) {
    const t = (d.x - x) * d.nx + (d.z - z) * d.nz, l = Math.abs(-(x - d.x) * d.nz + (z - d.z) * d.nx);
    if (l <= p.hw + 0.3 && t < d.len && t > -1) return d.y + (p.floor - d.y) * Math.max(0, Math.min(1, t / Math.max(0.5, d.len)));
  }
  return p.floor;
}

// ---------------------------------------------------------------------------------------------
// building
// ---------------------------------------------------------------------------------------------

export const hex = (h: string): C3 => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const mul = (c: C3, k: number): C3 => [c[0] * k, c[1] * k, c[2] * k];

/** arcades come in a few colourings, so two in one square aren't the same */
const ARCADES: Partial<Record<keyof Palette, string>>[] = [
  {},
  { floorA: '#f4efe2', floorB: '#4f8f86', edge: '#28505a', wall: '#f7e6cf', ceil: '#bdeed8', rib: '#2f6a62', accent: '#ffb52e', bench: '#7a4a2c' },
  { floorA: '#f6e6c8', floorB: '#6d63b8', edge: '#3a2f6a', wall: '#f3dfe8', ceil: '#b8d2ff', rib: '#5a4a9a', accent: '#2ee6c8', bench: '#8a5a3a' },
  { floorA: '#efe9dc', floorB: '#d79a3a', edge: '#6a4420', wall: '#f8ecd4', ceil: '#ffe0b0', rib: '#8a5a2a', accent: '#e8475a', bench: '#5a3a28' },
];
export interface Palette { floorA: C3; floorB: C3; edge: C3; dado: C3; wall: C3; trim: C3; ceil: C3; rib: C3; glow: C3; accent: C3; bench: C3 }
const pal = (o: Record<keyof Palette, string>): Palette => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, hex(v)])) as unknown as Palette;
export const LOOKS: Record<Look | 'arcade', Palette> = {
  garage: pal({ floorA: '#c6c3cc', floorB: '#d2cfd6', edge: '#8a8698', dado: '#8a8698', wall: '#dcd8d2', trim: '#f2efe8', ceil: '#a09cae', rib: '#6a6680', glow: '#fff8dc', accent: '#ffc21a', bench: '#8a5a38' }),
  mall: pal({ floorA: '#f8f2ea', floorB: '#ead9e2', edge: '#8a7ac0', dado: '#d8c8e8', wall: '#fbeee4', trim: '#ffffff', ceil: '#f2ecf8', rib: '#8a90b0', glow: '#fff6d0', accent: '#ff5c8a', bench: '#b8764a' }),
  bowl: pal({ floorA: '#e8c08a', floorB: '#deb27a', edge: '#ff5c8a', dado: '#5a6a9a', wall: '#8fa4d8', trim: '#fff6e0', ceil: '#5a5078', rib: '#7a4a38', glow: '#ffe9a0', accent: '#ffc83a', bench: '#a8643a' }),
  club: pal({ floorA: '#2c2248', floorB: '#342853', edge: '#ff3fa4', dado: '#2a1c4a', wall: '#3c2a68', trim: '#e8e0ff', ceil: '#1c1434', rib: '#4a3c78', glow: '#ff8ad0', accent: '#ff3fa4', bench: '#8a4a6a' }),
  lobby: pal({ floorA: '#e6e9fc', floorB: '#bcc6f0', edge: '#322a72', dado: '#3f4396', wall: '#b4c4f6', trim: '#ffffff', ceil: '#3f4aa0', rib: '#6a78d0', glow: '#dffcff', accent: '#18cdea', bench: '#5a4ac0' }),
  arcade: pal({ floorA: '#f2e7d2', floorB: '#c96f5a', edge: '#5a4a78', dado: '#3a5a68', wall: '#f4dfb8', trim: '#fff6e0', ceil: '#a8e4f6', rib: '#4c6f86', glow: '#ffe7a0', accent: '#ff5c8a', bench: '#a8643a' }),
  station: pal({ floorA: '#efe6d6', floorB: '#cdb9a4', edge: '#7a5a50', dado: '#3f7a6c', wall: '#f3e4c4', trim: '#fff5dc', ceil: '#6fb7ae', rib: '#e8c860', glow: '#fff0b4', accent: '#e8574a', bench: '#9a5a34' }),
  gallery: pal({ floorA: '#d9b98a', floorB: '#cba873', edge: '#6a4a38', dado: '#ece6e0', wall: '#fbf7f0', trim: '#ffffff', ceil: '#e8eef4', rib: '#b8c2d0', glow: '#ffffff', accent: '#5a7ae0', bench: '#3a3a4c' }),
  market: pal({ floorA: '#d8dcdc', floorB: '#b8c2c6', edge: '#4a5a6a', dado: '#c2543f', wall: '#f6ead0', trim: '#fdf6e6', ceil: '#8fc7c0', rib: '#2f6a5a', glow: '#fff2b8', accent: '#ffb52e', bench: '#8a5a38' }),
  warehouse: pal({ floorA: '#b9bcc4', floorB: '#aeb2bb', edge: '#e8b830', dado: '#7a4a40', wall: '#b8705c', trim: '#d8d4cc', ceil: '#5a6478', rib: '#e07a3a', glow: '#fff4c8', accent: '#e8b830', bench: '#c89458' }),
  skate: pal({ floorA: '#c9cfe0', floorB: '#b4bcd4', edge: '#4a5488', dado: '#1f9a98', wall: '#e8ecf8', trim: '#ffffff', ceil: '#39406c', rib: '#ff7a4a', glow: '#f4fdff', accent: '#ff5a3c', bench: '#d9a25e' }),
  bowling: pal({ floorA: '#2a1c52', floorB: '#5a3aa8', edge: '#22e4ff', dado: '#4a2a9a', wall: '#5c34b0', trim: '#e8dcff', ceil: '#241848', rib: '#8a6ae0', glow: '#ffd8f4', accent: '#ff3fa4', bench: '#b87a3e' }),
  games: pal({ floorA: '#1a1a44', floorB: '#3a4ae0', edge: '#ff7a3a', dado: '#243a9a', wall: '#3044b4', trim: '#c8d4ff', ceil: '#141436', rib: '#5a7aff', glow: '#d0f0ff', accent: '#ffd23a', bench: '#8a5a38' }),
  court: pal({ floorA: '#f0c080', floorB: '#e4ae68', edge: '#3a5ac0', dado: '#2f62d0', wall: '#f8f0dc', trim: '#ffffff', ceil: '#48608c', rib: '#d8e0f0', glow: '#fffbe0', accent: '#ff6a2a', bench: '#c8843c' }),
  baths: pal({ floorA: '#f4fbfb', floorB: '#d8eef0', edge: '#2a8ab0', dado: '#2fb0c4', wall: '#e8f8f4', trim: '#ffffff', ceil: '#8cd8f4', rib: '#ffffff', glow: '#e4fcff', accent: '#ff7a5a', bench: '#d8a868' }),
  food: pal({ floorA: '#f6e2c0', floorB: '#d8694a', edge: '#6a3a2a', dado: '#2f7a5a', wall: '#ffe9b8', trim: '#fff8e8', ceil: '#6a4438', rib: '#3a2a34', glow: '#fff0b8', accent: '#ffb52e', bench: '#b8743c' }),
  theatre: pal({ floorA: '#5a1430', floorB: '#8a2444', edge: '#ffc83a', dado: '#6a1a3a', wall: '#a83050', trim: '#ffd87a', ceil: '#3a1840', rib: '#e8a83a', glow: '#fff0b0', accent: '#d8283c', bench: '#8a4a2a' }),
  garden: pal({ floorA: '#ece4d0', floorB: '#d4cbb0', edge: '#a89c7c', dado: '#5aa078', wall: '#d8f0dc', trim: '#fffdf2', ceil: '#90d4f8', rib: '#f8fff8', glow: '#e8fcf4', accent: '#ff7a9a', bench: '#b87a44' }),
  depot: pal({ floorA: '#aeb4d0', floorB: '#a2a8c6', edge: '#5a5f8a', dado: '#7a88c0', wall: '#e4e8f8', trim: '#ffffff', ceil: '#4a5488', rib: '#39407a', glow: '#fff6cc', accent: '#ff6a2a', bench: '#e0a868' }),
  servers: pal({ floorA: '#5a70b8', floorB: '#7d92d4', edge: '#26326a', dado: '#2f49a8', wall: '#6f8ee8', trim: '#e0ecff', ceil: '#34468e', rib: '#5a78d0', glow: '#c8f4ff', accent: '#22e4ff', bench: '#4a5a9a' }),
  library: pal({ floorA: '#a8683c', floorB: '#94582f', edge: '#4a2a1c', dado: '#1f6a54', wall: '#f4e4c0', trim: '#fff4d8', ceil: '#c8925a', rib: '#6a3f24', glow: '#ffeeb0', accent: '#d8453a', bench: '#8a4c28' }),
};

/** what buildBuildings lends for the shop fronts along an arcade: a stretch of them from P to Q */
const coloursOf = (p: RoomPlan): Palette => (p.kind === 'lobby' ? paletteOf(p) : p.kind !== 'arcade' ? LOOKS[p.look] : p.tint ? { ...LOOKS.arcade, ...Object.fromEntries(Object.entries(ARCADES[p.tint]).map(([k, v]) => [k, hex(v)])) } : LOOKS.arcade);

export interface RoomCtx {
  world: World; top: number;
  shops(px: number, pz: number, qx: number, qz: number, nx: number, nz: number, y: number, u: number): void;
  /** where a garage's own outside goes, and the building's colour and foot */
  shell: Soup; wall: C3; bottom: number;
}

let glowMat: THREE.MeshBasicMaterial | null = null;
/** what's inside has its light painted in: lamps on by day and by night */
export const lit = () => (glowMat ??= keepAlive(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));

const _spin = new THREE.Matrix4();
/** `w`: how fast it goes round, radians a second */
export interface Spin { kind: 'fan' | 'record'; x: number; y: number; z: number; w: number }
const spinGeo = new Map<Spin['kind'], THREE.BufferGeometry>();
function geoOf(kind: Spin['kind']) {
  let g = spinGeo.get(kind); if (g) return g;
  const k = new Kit(0, 0, 0), wood = hex('#a8623a'), brass = hex('#e8b830');
  if (kind === 'fan') { k.drum(0, 0, 0.13, 0.16, -0.1, 0.08, brass, 8); for (let i = 0; i < 4; i++) k.turned((i * Math.PI) / 2).box(0.72, 0, 0.56, 0.12, -0.02, 0.01, wood); }
  else { k.drum(0, 0, 0.29, 0.29, 0, 0.012, hex('#2a2440'), 14); k.drum(0, 0, 0.1, 0.1, 0.012, 0.02, hex('#ff3a8c'), 10); k.box(0.2, 0, 0.08, 0.012, 0.012, 0.02, hex('#8a80b0')); k.box(-0.2, 0, 0.08, 0.012, 0.012, 0.02, hex('#8a80b0')); k.box(0.05, 0, 0.03, 0.02, 0.02, 0.026, [1, 1, 1]); }
  spinGeo.set(kind, (g = keepAlive(weld([k.s])!))); return g;
}
export class Kit {
  readonly s: Soup = soup();
  constructor(public cx: number, public cz: number, public ang: number) { this.c = Math.cos(ang); this.n = Math.sin(ang); }
  readonly c: number; readonly n: number;
  readonly folk: Folk = { anchors: [], loops: [], rings: [] };
  /** the side with a balcony over it (0 or 1), if there is one */
  balcony = -1;
  readonly boards: Board[] = [];
  readonly cans: { x: number; y: number; z: number }[] = [];
  can(u: number, v: number, y: number) { const [x, , z] = this.W(u, v, 0); this.cans.push({ x, y, z }); }
  /** a blank board standing `o` proud of a wall, for painting on: its middle at (x, z) on the wall, n into the room */
  board(x: number, z: number, nx: number, nz: number, w: number, h: number, y: number, o: number, big: boolean, floor: number, c: C3, rim: C3) {
    const tx = nz, tz = -nx, P = (s: number, d: number, yy: number) => [x + tx * s + nx * d, yy, z + tz * s + nz * d];
    const W = w / 2 + 0.28, y0 = y - h / 2 - 0.2, y1 = y + h / 2 + 0.2;
    this.quad([P(-W, o, y0), P(W, o, y0), P(W, o, y1), P(-W, o, y1)], rim, 0.95);
    this.quad([P(-W + 0.12, o + 0.02, y0 + 0.12), P(W - 0.12, o + 0.02, y0 + 0.12), P(W - 0.12, o + 0.02, y1 - 0.12), P(-W + 0.12, o + 0.02, y1 - 0.12)], c, [0.86, 0.86, 1, 1]);
    for (const s of [-W, W]) this.quad([P(s, 0, y0), P(s, o, y0), P(s, o, y1), P(s, 0, y1)], rim, 0.7);
    this.quad([P(-W, 0, y1), P(W, 0, y1), P(W, o, y1), P(-W, o, y1)], rim, 1); this.quad([P(-W, 0, y0), P(W, 0, y0), P(W, o, y0), P(-W, o, y0)], rim, 0.5);
    this.boards.push({ x: x + nx * (o + 0.05), y, z: z + nz * (o + 0.05), nx, nz, w, h, big, floor });
  }
  /** things in the room worth stopping for */
  readonly sights: Stop[] = [];
  readonly loose: Loose[] = [];
  /** how many sets of pins there are so far */
  readonly racks = { n: 0 };
  /** floor its people don't walk on */
  readonly keepOut: Pts[] = [];
  /** what's lit by turns: one lot, then the other */
  readonly blink: [Soup, Soup] = [soup(), soup()];
  /** what goes round and round: ceiling fans, and the records on a pair of decks */
  readonly spins: Spin[] = [];
  /** the same kit, drawing what's only there every other beat */
  on(i: number): Kit { return Object.assign(Object.create(this) as Kit, { s: this.blink[i & 1] }); }
  /** the same kit, with its frame turned by `a` */
  turned(a: number): Kit { const ang = this.ang + a; return Object.assign(Object.create(this) as Kit, { ang, c: Math.cos(ang), n: Math.sin(ang) }); }
  /** which way (du, dv) is, as a heading */
  yaw(du: number, dv: number) { return Math.atan2(du * this.c - dv * this.n, du * this.n + dv * this.c); }
  /** somebody belongs here, facing (du, dv) */
  who(role: Anchor['role'], u: number, v: number, y: number, du: number, dv: number, o: Partial<Anchor> = {}) { const [x, , z] = this.W(u, v, 0); this.folk.anchors.push({ role, x, y, z, yaw: this.yaw(du, dv), ...o }); }
  stop(u: number, v: number, wait = 0, du = 0, dv = 0): Stop { const [x, , z] = this.W(u, v, 0); return wait ? { x, z, wait, face: this.yaw(du, dv) } : { x, z }; }
  W(u: number, v: number, y: number) { return [this.cx + u * this.c - v * this.n, y, this.cz + u * this.n + v * this.c]; }
  /** a flat quad with its light baked in: `k` darkens each corner */
  quad(P: number[][], c: C3, k: number | number[] = 1) {
    const s = this.s, e = [P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]], f = [P[2][0] - P[0][0], P[2][1] - P[0][1], P[2][2] - P[0][2]];
    let nx = e[1] * f[2] - e[2] * f[1], ny = e[2] * f[0] - e[0] * f[2], nz = e[0] * f[1] - e[1] * f[0];
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const q = P[i], g = typeof k === 'number' ? k : k[i];
      s.pos.push(q[0], q[1], q[2]); s.nor.push(nx, ny, nz); s.uv.push(0, 0); s.col.push(c[0] * g, c[1] * g, c[2] * g);
    }
  }
  /** a box in the room's frame */
  box(u: number, v: number, hu: number, hv: number, y0: number, y1: number, c: C3, turn = 0) {
    const co = Math.cos(turn), si = Math.sin(turn);
    const P = (a: number, b: number, y: number) => this.W(u + a * co - b * si, v + a * si + b * co, y);
    this.quad([P(-hu, -hv, y1), P(hu, -hv, y1), P(hu, hv, y1), P(-hu, hv, y1)], c, 1);
    this.quad([P(-hu, -hv, y0), P(hu, -hv, y0), P(hu, -hv, y1), P(-hu, -hv, y1)], c, 0.74); this.quad([P(-hu, hv, y0), P(hu, hv, y0), P(hu, hv, y1), P(-hu, hv, y1)], c, 0.74);
    this.quad([P(-hu, -hv, y0), P(-hu, hv, y0), P(-hu, hv, y1), P(-hu, -hv, y1)], c, 0.6); this.quad([P(hu, -hv, y0), P(hu, hv, y0), P(hu, hv, y1), P(hu, -hv, y1)], c, 0.6);
    this.quad([P(-hu, -hv, y0), P(hu, -hv, y0), P(hu, hv, y0), P(-hu, hv, y0)], c, 0.5);
  }
  /** everything drawn with another one, as well */
  take(o: Kit) { pour(this.s, o.s); }
  drum(u: number, v: number, r0: number, r1: number, y0: number, y1: number, c: C3, n = 10, cap = true) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832, P = (r: number, t: number, y: number) => this.W(u + Math.cos(t) * r, v + Math.sin(t) * r, y);
      this.quad([P(r0, a, y0), P(r0, b, y0), P(r1, b, y1), P(r1, a, y1)], c, 0.7 + 0.22 * Math.cos(a - 0.6));
      if (cap) this.quad([this.W(u, v, y1), P(r1, a, y1), P(r1, b, y1), this.W(u, v, y1)], c, 1);
    }
  }
  /** an upright disc (a clock, a round window) facing along v (dv = 1 or -1) or along u */
  disc(u: number, v: number, y: number, r: number, c: C3, alongU = false, n = 20) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832;
      const P = (t: number) => (alongU ? this.W(u, v + Math.cos(t) * r, y + Math.sin(t) * r) : this.W(u + Math.cos(t) * r, v, y + Math.sin(t) * r));
      const m = alongU ? this.W(u, v, y) : this.W(u, v, y);
      this.quad([m, P(a), P(b), m], c);
    }
  }
}

export class Interiors {
  readonly rooms: Room[] = [];
  readonly group = new THREE.Group();
  private voids: { polys: Pts[]; top: number; mine: Set<Surface>; whole?: boolean }[] = [];
  constructor() { this.group.name = 'interiors'; }

  /** hollow the building out (its solid roof and the slab over the room), then furnish it */
  build(p: RoomPlan, ctx: RoomCtx): THREE.Group {
    if (p.kind === 'garage') return this.garage(p, ctx);
    if (p.kind === 'mall') return this.mall(p, ctx);
    if (p.kind === 'bowl' || p.kind === 'club') return this.hidden(p, ctx);
    if (p.kind === 'lobby') return this.lobby(p, ctx);
    const { world, top } = ctx, polys = roomPolys(p), all = polys.flat(), bb = bounds(all);
    const ceil = Math.min(p.floor + p.clear, top - 0.9);
    for (const d of p.doors) d.top = Math.min(d.top, ceil - 0.4);
    const mine = new Set<Surface>();
    const own = <T extends Surface>(s: T) => { mine.add(s); return world.add(s); };
    own(new PolySurface(p.b.outer, [...p.b.holes, ...polys], top, 'roof'));
    // (the slab's thickness is what's between the ceiling and the roof)
    own(new PolySurface(polys[0], [], top, 'roof', true, top - ceil));
    p.doors.forEach((d, i) => own(new PolySurface(polys[i + 1], [], top, 'roof', true, top - d.top)));
    const floorAt = p.kind === 'arcade' ? (x: number, z: number) => arcadeFloor(p, x, z) : (x: number, z: number) => hallFloor(p, x, z);
    const box = { minX: bb.minX, maxX: bb.maxX, minZ: bb.minZ, maxZ: bb.maxZ };
    const pool = p.pool;
    if (pool) own(pool);
    own({ ...box, name: 'interior floor', height: (x: number, z: number) => (x >= bb.minX && x <= bb.maxX && z >= bb.minZ && z <= bb.maxZ && !pool?.aim(x, z, 0.6) && inPoly(x, z, polys) ? floorAt(x, z) : -Infinity) });
    // nothing from the street's own furniture gets put inside, or in front of a door
    own({ ...box, name: 'interior', soft: true, height: (x: number, z: number) => (inPoly(x, z, polys) ? floorAt(x, z) + 3 : -Infinity) });
    for (const d of p.doors) {
      const m = new Oriented(d.x + d.nx * 2.2, d.z + d.nz * 2.2, Math.atan2(d.nz, d.nx), d.y, -2.2, 2.2, -p.hw - 0.4, p.hw + 0.4, () => 2, 'doorway') as Surface;
      m.soft = true; own(m as Oriented);
      const ex = (d.B[0] - d.A[0]) / (d.s1 - d.s0), ez = (d.B[1] - d.A[1]) / (d.s1 - d.s0);
      world.addFacade(d.x, d.z, ex, ez, d.nx, d.nz, d.s1 - d.s0 + 1.6, 1.6, d.y, d.top + 2, 'doorway');
    }
    const g = new THREE.Group();
    const k = p.kind === 'arcade' ? this.arcade(p, ctx, ceil, own) : this.hall(p, ctx, ceil, own);
    for (const d of p.doors) portal(k, p, d);
    const geo = weld([k.s]);
    if (geo) g.add(new THREE.Mesh(geo, lit()));
    const blink = k.blink.flatMap((s) => { const q = s.pos.length ? weld([s]) : null; return q ? [new THREE.Mesh(q, lit())] : []; });
    if (blink.length) g.add(...blink);
    const turning = this.turning(g, k.spins);
    if (this.shows) { const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(this.shows.pos, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(this.shows.uv, 2)); q.computeBoundingSphere(); g.add(new THREE.Mesh(q, new THREE.MeshBasicMaterial({ map: (this.film ??= new Film()).tex, side: THREE.DoubleSide }))); this.shows = undefined; }
    const signs = doorSigns(p);
    if (signs) this.group.add(signs); // (seen from down the street, room shown or not)
    g.visible = false;
    this.group.add(g);
    this.voids.push({ polys, top, mine });
    const room: Room = { ...box, polys, kind: p.kind, name: p.name, doors: p.doors.map((d) => ({ x: d.x, z: d.z, nx: d.nx, nz: d.nz, y: d.y, w: d.s1 - d.s0, top: d.top })), y0: Math.min(p.floor, ...p.doors.map((d) => d.y)), y1: ceil, group: g, look: p.look, folk: k.folk, boards: k.boards, cans: k.cans, loose: k.loose, keepOut: k.keepOut, blink: blink.length > 1 ? blink : undefined, late: p.late };
    turning(room);
    this.rooms.push(room); world.rooms.push(room);
    return g;
  }

  private garage(p: RoomPlan, ctx: RoomCtx) {
    const mine = new Set<Surface>(), own: Own = (s) => { mine.add(s); return ctx.world.add(s); };
    const { room, near, far } = buildGarage(p, ctx, own), g = room.group, geo = weld([near.s]), back = weld([far.s]);
    if (geo) g.add(new THREE.Mesh(geo, lit()));
    if (back) { room.far = new THREE.Mesh(back, lit()); this.group.add(room.far); }
    const signs = doorSigns(p);
    if (signs) this.group.add(signs);
    g.visible = false;
    this.group.add(g);
    this.voids.push({ polys: [p.b.outer], top: ctx.top, mine, whole: true });
    this.rooms.push(room); ctx.world.rooms.push(room);
    return g;
  }

  /** the film on in the picture houses, and the screen in the room being built */
  private film: Film | null = null;
  private shows: Filled['screen'];
  private time = 0;
  private stepMat: THREE.MeshBasicMaterial | null = null;
  private mall(p: RoomPlan, ctx: RoomCtx) {
    const mine = new Set<Surface>(), own: Own = (s) => { mine.add(s); return ctx.world.add(s); };
    const { room, near, glass, far, roof } = buildMall(p, ctx, own), g = room.group;
    for (const d of p.doors) portal(near, p, d);
    g.add(new THREE.Mesh(weld([near.s])!, lit()));
    const pane = new THREE.Mesh(weld([glass.s])!, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide }));
    pane.renderOrder = 1; g.add(pane);
    // the escalators' steps, going by
    const geo = new THREE.BufferGeometry(), S = room.steps!;
    geo.setAttribute('position', new THREE.Float32BufferAttribute(S.pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(S.uv, 2)); geo.computeBoundingSphere(); room.steps = undefined;
    g.add(new THREE.Mesh(geo, (this.stepMat ??= new THREE.MeshBasicMaterial({ map: stepTexture(), side: THREE.DoubleSide }))));
    // from outside: the frame of the roof and the glass in it, and a glow under it when the inside isn't drawn
    pour(ctx.shell, roof.s);
    this.group.add(room.sky!.mesh);
    room.far = new THREE.Mesh(weld([far.s])!, lit()); this.group.add(room.far);
    const signs = doorSigns(p);
    if (signs) this.group.add(signs);
    g.visible = false;
    this.group.add(g);
    this.voids.push({ polys: roomPolys(p), top: ctx.top, mine });
    this.rooms.push(room); ctx.world.rooms.push(room);
    return g;
  }

  private spinning: { room: Room; mesh: THREE.InstancedMesh; at: Spin[] }[] = [];
  /** puts in what goes round, a mesh to each kind; the room's told of once there is one */
  private turning(g: THREE.Group, spins: Spin[]) {
    const made = [...new Set(spins.map((s) => s.kind))].map((kind) => { const at = spins.filter((s) => s.kind === kind), mesh = new THREE.InstancedMesh(geoOf(kind), lit(), at.length); mesh.frustumCulled = false; g.add(mesh); return { mesh, at }; });
    return (room: Room) => { for (const m of made) this.spinning.push({ room, ...m }); };
  }
  private dance: (DanceFloor & { room: Room; ball: THREE.Mesh; spots: THREE.Mesh; step: number })[] = [];
  private hidden(p: RoomPlan, ctx: RoomCtx) {
    const mine = new Set<Surface>(), own: Own = (s) => { mine.add(s); return ctx.world.add(s); };
    const { room, near, far, roof, floor, tiles, beams, ball } = buildSecret(p, ctx, own), g = room.group, door = new Kit(0, 0, 0);
    g.add(new THREE.Mesh(weld([near.s])!, lit()));
    this.turning(g, near.spins)(room);
    if (floor && tiles && beams && ball) {
      const geo = new THREE.BufferGeometry(), n = floor.pos.length, col = new THREE.BufferAttribute(floor.col.a.slice(0, n), 3);
      geo.setAttribute('position', new THREE.BufferAttribute(floor.pos.a.slice(0, n), 3)); geo.setAttribute('color', col); geo.computeBoundingSphere();
      g.add(new THREE.Mesh(geo, lit()));
      const glow = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), rays = new THREE.Mesh(weld([beams])!, glow); rays.renderOrder = 3; g.add(rays);
      const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(ball.r, 2), new THREE.MeshBasicMaterial({ map: mirrorTexture(false) })); orb.position.set(ball.x, ball.y, ball.z);
      const spots = new THREE.Mesh(new THREE.CircleGeometry(p.hall!.hw * 0.96, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: mirrorTexture(true), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); spots.position.set(ball.x, p.floor + 0.06, ball.z); spots.renderOrder = 2;
      g.add(orb, spots); this.dance.push({ col, nu: tiles[0], nv: tiles[1], room, ball: orb, spots, step: -1 });
    }
    // its door, its lamp and its hatch are there to be seen by whoever's looking
    backDoor(door, p); pour(door.s, roof.s); this.group.add(new THREE.Mesh(weld([door.s])!, lit()));
    room.far = new THREE.Mesh(weld([far.s])!, lit()); this.group.add(room.far);
    g.visible = false;
    this.group.add(g);
    this.voids.push({ polys: roomPolys(p), top: ctx.top, mine });
    this.rooms.push(room); ctx.world.rooms.push(room);
    return g;
  }

  readonly lifts: Lift[] = [];
  /** what moves by itself (the lifts' cars and all that's in them) */
  readonly movers: THREE.Object3D[] = [];
  private lobby(p: RoomPlan, ctx: RoomCtx) {
    const mine = new Set<Surface>(), own: Own = (s) => { mine.add(s); return ctx.world.add(s); };
    const { room, near, far, roof, glow, strip, lift, signs, pane, shaft } = buildLobby(p, ctx, own), g = room.group;
    for (const d of p.doors) portal(near, p, d);
    g.add(new THREE.Mesh(weld([near.s])!, lit()), signs[0]);
    // the lift house on the roof and the strip up the front are there for whoever's looking
    pour(ctx.shell, roof.s);
    room.far = new THREE.Mesh(weld([far.s])!, lit());
    this.group.add(new THREE.Mesh(weld([glow.s])!, lit()), signs[1], room.far);
    if (strip.s.pos.length) this.group.add(new THREE.Mesh(weld([strip.s])!, stripMat()));
    if (lift.lamp) this.group.add(lift.lamp);
    lift.shaft.add(new THREE.Mesh(weld([shaft.s])!, lit()));
    if (pane.s.pos.length) { const m = new THREE.Mesh(weld([pane.s])!, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide })); m.renderOrder = 2; lift.shaft.add(m); }
    this.group.add(lift.shaft, lift.car, ...lift.leaves); lift.car.traverse((o) => { this.movers.push(o); });
    const name = doorSigns(p);
    if (name) this.group.add(name);
    g.visible = false;
    this.group.add(g);
    this.voids.push({ polys: roomPolys(p), top: ctx.top, mine });
    this.lifts.push(lift); this.rooms.push(room); ctx.world.rooms.push(room);
    return g;
  }

  /** what moves in the rooms */
  tick(dt: number) {
    this.time += dt;
    const on = Math.floor(this.time * 2.2) % 2;
    for (const r of this.rooms) if (r.group.visible) { if (r.blink) { r.blink[0].visible = !on; r.blink[1].visible = !!on; } if (r.look === 'theatre') this.film?.play(this.time); }
    for (const s of this.spinning) if (s.room.group.visible) { s.at.forEach((q, i) => s.mesh.setMatrixAt(i, _spin.makeRotationY(this.time * q.w + i * 1.7).setPosition(q.x, q.y, q.z))); s.mesh.instanceMatrix.needsUpdate = true; }
    for (const d of this.dance) if (d.room.group.visible) {
      d.ball.rotation.y += dt * 0.7; d.spots.rotation.y += dt * 0.35; for (const m of [d.ball, d.spots]) { m.updateMatrix(); m.matrixWorld.copy(m.matrix); } // (nothing here moves by itself: see freezeStatic)
      const step = Math.floor(beatClock.beats * 2); if (step === d.step) continue; d.step = step;
      // (every half beat another pattern: rings, stripes, a check, or whatever comes)
      const way = Math.floor(step / 32) % 4, a = d.col.array as Float32Array;
      for (let i = 0, o = 0; i < d.nu; i++) for (let j = 0; j < d.nv; j++) {
        const u = i - (d.nu - 1) / 2, v = j - (d.nv - 1) / 2, q = way === 0 ? Math.floor(Math.hypot(u, v)) + step : way === 1 ? i + j + step : way === 2 ? (i + j + step) % 2 * 2 + (step >> 2) : (Math.imul(i * 31 + j * 17 + step, 0x9e3779b1) >>> 28);
        const c = LIGHTS[((q % 5) + 5) % 5], k = step % 2 ? 0.8 : 1; for (let n = 0; n < 6; n++) { a[o++] = c[0] * k; a[o++] = c[1] * k; a[o++] = c[2] * k; }
      }
      d.col.needsUpdate = true;
    }
    const t = this.stepMat?.map; if (t) t.offset.y = (t.offset.y - dt * 1.9 + 1) % 1;
  }

  /**
   * What later stages stand on the roof over a room (tanks, tiers, billboards' feet) is solid all
   * the way down as far as the world knows: over a room it only goes down to the roof.
   */
  propUp(world: World) {
    let n = 0;
    // (nothing to grind across the front of a lift house; and the lobbies go last in the list, so whatever's counted off along it stays put)
    for (const l of this.lifts) world.openEdge(l.x, l.y1, l.z, 3.1);
    for (const list of [this.rooms, world.rooms]) list.sort((a, b) => (a.late ? 2 : Number(a.kind === 'lobby')) - (b.late ? 2 : Number(b.kind === 'lobby')));
    for (const v of this.voids) {
      const bb = bounds(v.polys.flat());
      for (const s of world.surfaces.query(bb.minX, bb.minZ, bb.maxX, bb.maxZ)) {
        if (s.deck || s.soft || v.mine.has(s) || (v.whole && s instanceof PolySurface)) continue; // (the building next door isn't standing on it)
        let lo = Infinity;
        for (const P of v.polys) { const q = bounds(P); for (let x = q.minX + 0.2; x < q.maxX; x += 0.8) for (let z = q.minZ + 0.2; z < q.maxZ; z += 0.8) if (pointInRing(x, z, P)) { const h = s.height(x, z); if (h > v.top - 0.05) lo = Math.min(lo, h); } }
        if (lo === Infinity) continue;
        s.deck = true; s.under = Math.max(0.3, lo - v.top); n++;
      }
    }
    return n;
  }

  /** show the rooms you're in or near the door of */
  update(eye: THREE.Vector3) {
    for (const r of this.rooms) {
      const dx = Math.max(r.minX - eye.x, 0, eye.x - r.maxX), dz = Math.max(r.minZ - eye.z, 0, eye.z - r.maxZ);
      if (r.secret) {
        const d2 = dx * dx + dz * dz, h = r.hatch!, d = r.doors[0], ox = eye.x - d.x, oz = eye.z - d.z;
        r.group.visible = (d2 < 25 && eye.y < r.y1 + 1) || (ox * d.nx + oz * d.nz > -2 && ox * ox + oz * oz < 45 * 45 && eye.y < d.top + 12) || (eye.y > h.y - 2 && Math.hypot(eye.x - h.x, eye.z - h.z) < 40);
        r.far!.visible = !r.group.visible; continue;
      }
      if (r.kind === 'mall') { // (seen from inside, down through the glass, or in at a door)
        const d2 = dx * dx + dz * dz; r.group.visible = d2 < 80 * 80 && (d2 < 81 || eye.y > r.y1 - 3 || r.doors.some((d) => { const x = eye.x - d.x, z = eye.z - d.z; return x * d.nx + z * d.nz > -6 && x * x + z * z < 70 * 70; }));
        r.far!.visible = !r.group.visible; continue;
      }
      if (r.kind === 'garage' && r.far) { // (a garage is open all round, so it's what's in it or a dark stand-in for it)
        r.group.visible = dx * dx + dz * dz < 110 * 110 && eye.y < r.y1 + 90; r.far.visible = !r.group.visible; continue;
      }
      r.group.visible = dx * dx + dz * dz < 75 * 75 && eye.y < r.y1 + 60 && (dx * dx + dz * dz < 81 && eye.y < r.y1 + 1
        // (from the street, the only way to see in is through a doorway: is one of them facing you, or nearly?)
        || r.doors.some((d) => { const x = eye.x - d.x, z = eye.z - d.z, o = x * d.nx + z * d.nz; return o > -6 && x * x + z * z < 80 * 80 && eye.y < d.top + 4 + Math.max(0, o) * 1.2; }));
      if (r.far) r.far.visible = !r.group.visible;
    }
    for (const l of this.lifts) showLift(l, eye);
  }

  // --- an arcade: shop fronts down both sides, a gallery over them, a glass vault
  private arcade(p: RoomPlan, ctx: RoomCtx, ceil: number, own: <T extends Surface>(s: T) => T): Kit {
    const { world } = ctx, [d, e] = p.doors, C = coloursOf(p);
    const len = Math.hypot(e.x - d.x, e.z - d.z), ang = Math.atan2(e.z - d.z, e.x - d.x), k = new Kit(d.x, d.z, ang);
    // each side's own start and end (the far wall may not be square to the near one)
    const side = (x: number, z: number) => [(x - d.x) * k.c + (z - d.z) * k.n, -(x - d.x) * k.n + (z - d.z) * k.c];
    const ends = [side(...d.A), side(...d.B)].sort((a, b) => a[1] - b[1]), far = [side(...e.A), side(...e.B)].sort((a, b) => a[1] - b[1]);
    const L = (t: number) => [ends[0][0] + (far[0][0] - ends[0][0]) * t, ends[0][1] + (far[0][1] - ends[0][1]) * t];
    const R = (t: number) => [ends[1][0] + (far[1][0] - ends[1][0]) * t, ends[1][1] + (far[1][1] - ends[1][1]) * t];
    const yf = (t: number) => d.y + (e.y - d.y) * t;
    /** the point w (0 left wall, 1 right) of the way across, t of the way along */
    const P = (t: number, w: number, y: number) => { const a = L(t), b = R(t); return k.W(a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, y); };
    // the floor: a dark border, and a checker with a light runner down the middle
    const rows = Math.max(6, Math.round(len / 1.5)), cols = [0, 0.09, 0.13, 0.32, 0.5, 0.68, 0.87, 0.91, 1];
    for (let i = 0; i < rows; i++) for (let c = 0; c < cols.length - 1; c++) {
      const t0 = i / rows, t1 = (i + 1) / rows, col = c === 0 || c === 7 ? C.edge : c === 1 || c === 6 ? C.trim : (i + c) % 2 ? C.floorB : C.floorA;
      k.quad([P(t0, cols[c], yf(t0) + 0.01), P(t1, cols[c], yf(t1) + 0.01), P(t1, cols[c + 1], yf(t1) + 0.01), P(t0, cols[c + 1], yf(t0) + 0.01)], col, 0.92);
    }
    const bays = Math.max(2, Math.round(len / 6)), rise = Math.min(1.9, Math.max(0.7, (ceil - p.floor) * 0.22)), ys = ceil - rise;
    const shopTop = (t: number) => yf(t) + SHOP_H;
    const SEG = 8, arch = (w: number) => ys + rise * Math.sin(Math.PI * w);
    const E = 0.34 / len; // (stopping short of the outside walls: the door's frame covers the rest)
    for (let b = 0; b < bays; b++) {
      const t0 = Math.max(E, b / bays), t1 = Math.min(1 - E, (b + 1) / bays), tm = (t0 + t1) / 2, y = yf(tm);
      for (const w of [0, 1]) {
        const a = P(t0, w, 0), q = P(t1, w, 0), sg = w ? -1 : 1, nx = -k.n * sg, nz = k.c * sg; // into the walk
        ctx.shops(a[0], a[2], q[0], q[2], nx, nz, y, b * 6 + (w ? 36 : 0));
        // the skirting hides the step between bays where the floor slopes
        const inn = (t: number, d2: number, yy: number) => { const m = P(t, w, yy); return [m[0] + nx * d2, yy, m[2] + nz * d2]; };
        k.quad([inn(t0, 0.03, yf(t0) - 0.1), inn(t1, 0.03, yf(t1) - 0.1), inn(t1, 0.03, yf(t1) + 0.22), inn(t0, 0.03, yf(t0) + 0.22)], C.edge, 0.8);
        // over the shops: a cornice, then the gallery's lit windows
        const y0 = shopTop(tm);
        k.quad([inn(t0, 0.28, y0 - 0.05), inn(t1, 0.28, y0 - 0.05), inn(t1, 0.28, y0 + 0.3), inn(t0, 0.28, y0 + 0.3)], C.trim, 1);
        k.quad([inn(t0, 0, y0 + 0.3), inn(t1, 0, y0 + 0.3), inn(t1, 0.28, y0 + 0.3), inn(t0, 0.28, y0 + 0.3)], C.trim, 0.85);
        k.quad([inn(t0, 0, y0 - 0.05), inn(t1, 0, y0 - 0.05), inn(t1, 0.28, y0 - 0.05), inn(t0, 0.28, y0 - 0.05)], C.trim, 0.5);
        k.quad([inn(t0, 0, y0 + 0.25), inn(t1, 0, y0 + 0.25), inn(t1, 0, ys), inn(t0, 0, ys)], C.wall, [0.8, 0.8, 0.98, 0.98]);
        const h = ys - 0.35 - (y0 + 0.75);
        if (h > 0.7) for (const f of [0.28, 0.72]) {
          const c0 = t0 + (t1 - t0) * (f - 0.14), c1 = t0 + (t1 - t0) * (f + 0.14), g0 = t0 + (t1 - t0) * (f - 0.17), g1 = t0 + (t1 - t0) * (f + 0.17);
          k.quad([inn(g0, 0.04, y0 + 0.65), inn(g1, 0.04, y0 + 0.65), inn(g1, 0.04, y0 + 0.85 + h), inn(g0, 0.04, y0 + 0.85 + h)], C.trim, 0.92);
          k.quad([inn(c0, 0.07, y0 + 0.75), inn(c1, 0.07, y0 + 0.75), inn(c1, 0.07, y0 + 0.75 + h), inn(c0, 0.07, y0 + 0.75 + h)], C.glow, [0.75, 0.75, 1, 1]);
          const cm = (c0 + c1) / 2, hb = 0.05 / len;
          k.quad([inn(cm - hb, 0.09, y0 + 0.75), inn(cm + hb, 0.09, y0 + 0.75), inn(cm + hb, 0.09, y0 + 0.75 + h), inn(cm - hb, 0.09, y0 + 0.75 + h)], C.rib, 0.9);
        }
        // a pilaster at each joint, floor to vault
        if (b > 0) {
          const hb = 0.32 / len, F = (t: number, o: number, yy: number) => inn(t, o, yy), y1 = yf(t0);
          k.quad([F(t0 - hb, 0.3, y1), F(t0 + hb, 0.3, y1), F(t0 + hb, 0.3, ys), F(t0 - hb, 0.3, ys)], C.trim, [0.72, 0.72, 0.96, 0.96]);
          k.quad([F(t0 - hb, 0, y1), F(t0 - hb, 0.3, y1), F(t0 - hb, 0.3, ys), F(t0 - hb, 0, ys)], C.trim, 0.66); k.quad([F(t0 + hb, 0, y1), F(t0 + hb, 0.3, y1), F(t0 + hb, 0.3, ys), F(t0 + hb, 0, ys)], C.trim, 0.66);
        }
      }
      // the vault: panes of sky with bars between, and an iron rib at each joint
      for (let s = 0; s < SEG; s++) {
        const w0 = s / SEG, w1 = (s + 1) / SEG;
        for (let h = 0; h < 3; h++) {
          const a = t0 + ((t1 - t0) * h) / 3, c = t0 + ((t1 - t0) * (h + 1)) / 3, m = 0.07 / len, mw = 0.012;
          k.quad([P(a, w0, arch(w0) + 0.03), P(c, w0, arch(w0) + 0.03), P(c, w1, arch(w1) + 0.03), P(a, w1, arch(w1) + 0.03)], C.rib, 0.9);
          k.quad([P(a + m, w0 + mw, arch(w0 + mw)), P(c - m, w0 + mw, arch(w0 + mw)), P(c - m, w1 - mw, arch(w1 - mw)), P(a + m, w1 - mw, arch(w1 - mw))], (s + h + b) % 5 === 0 ? C.glow : C.ceil, 0.9 + 0.12 * Math.sin(Math.PI * (w0 + 0.5 / SEG)));
        }
        if (b > 0) { const hb = 0.16 / len; k.quad([P(t0 - hb, w0, arch(w0) - 0.14), P(t0 + hb, w0, arch(w0) - 0.14), P(t0 + hb, w1, arch(w1) - 0.14), P(t0 - hb, w1, arch(w1) - 0.14)], C.rib, 0.7); }
      }
    }
    // the inside of the two end walls, over the doors, each with a clock
    for (const [t, dr] of [[0.02 / len + 0.3 / len, d], [1 - 0.32 / len, e]] as const) {
      for (let s = 0; s < SEG; s++) { const w0 = s / SEG, w1 = (s + 1) / SEG; k.quad([P(t, w0, dr.top), P(t, w1, dr.top), P(t, w1, arch(w1)), P(t, w0, arch(w0))], C.wall, [0.82, 0.82, 1, 1]); }
      const cy = (dr.top + ceil) / 2, r = Math.min(1.1, (ceil - dr.top) * 0.34), u = len * t + (t < 0.5 ? 0.06 : -0.06), s = t < 0.5 ? 0.03 : -0.03;
      if (r > 0.4) { k.disc(u, 0, cy, r, C.rib, true); k.disc(u + s, 0, cy, r * 0.86, C.trim, true); clockHands(k, u + s * 2, 0, cy, r * 0.8, true); }
    }
    for (const w of [0, 1]) { const a = P(0, w, 0), q = P(1, w, 0), sg = w ? -1 : 1; wallRide(world, a[0], a[2], q[0], q[2], -k.n * sg, k.c * sg, p.floor, ys); }
    // down the middle: benches to grind and tubs of green, with a clear line either side
    const items = Math.max(1, Math.floor((len - 10) / 8.5));
    for (let i = 0; i < items; i++) {
      const u = 5 + ((len - 10) * (i + 0.5)) / items, y = yf(u / len);
      if (i % 2 === 0) bench(k, own, world, u, 0, 1.9, 0.34, y, C.bench, C.rib, 0);
      else tub(k, own, u, 0, y, C);
      if (i % 3 === 0) k.can(u, i % 2 ? 1.6 : 0, y + (i % 2 ? 0.9 : 1.7));
      // a globe lamp over each
      k.box(u, 0, 0.02, 0.02, ys + 0.1, ceil, C.rib); k.drum(u, 0, 0.1, 0.36, ys - 0.5, ys - 0.2, C.glow, 8, false); k.drum(u, 0, 0.36, 0.1, ys - 0.2, ys + 0.1, C.glow, 8);
    }
    // people: at the windows, and two streams up one side and down the other, against each other
    const wv = p.hw - 0.95, bay = len / bays, B0 = Math.round((bays - 1) * 0.35), shut = new Map<string, boolean>([[`${B0},1`, true]]);
    if (bays > 3) shut.set(`${Math.round((bays - 1) * 0.7)},-1`, false);
    if (bays > 7) { shut.set(`${Math.round((bays - 1) * 0.12)},-1`, false); shut.set(`${Math.round((bays - 1) * 0.88)},1`, false); }
    for (const [key, big] of shut) {
      const [b, g] = key.split(',').map(Number), t = (b + 0.5) / bays, m = P(t, g > 0 ? 1 : 0, 0), w = big ? Math.min(bay - 1.1, 7) : Math.min(bay - 1.4, 3.2), y = yf(t);
      k.board(m[0], m[2], k.n * g, -k.c * g, w, w / 2, y + (big ? 0.55 + w / 4 : 1 + w / 4), 0.14, big, y, C.wall, C.rib);
    }
    for (let b = 0; b < bays; b++) for (const g of [-1, 1]) {
      const u = (b + 0.5) * bay; if (u < 4 || u > len - 4 || shut.has(`${b},${g}`)) continue;
      k.who('browser', u - 1.1, g * wv, yf(u / len), 0, g, { p: 0.7 }); if ((b + (g > 0 ? 1 : 0)) % 2) k.who('kibitz', u + 1.6, g * wv, yf(u / len), 0, g, { p: 0.6 });
    }
    const lane = p.hw * 0.5;
    for (const g of [1, -1]) {
      const at = (f: number, s: number) => k.stop(len * f, s * (wv - 0.5), 4, 0, s);
      k.folk.loops.push([k.stop(-1.4, g * lane * 0.7), at(0.22 + g * 0.05, g), at(0.62 + g * 0.07, g), k.stop(len + 1.4, g * lane * 0.7), k.stop(len + 1.4, -g * lane * 0.7), at(0.74 - g * 0.05, -g), at(0.34 + g * 0.04, -g), k.stop(-1.4, -g * lane * 0.7)]);
    }
    return k;
  }

  // --- a hall: one big room with things to skate in it, dressed for what the building is
  private hall(p: RoomPlan, ctx: RoomCtx, ceil: number, own: <T extends Surface>(s: T) => T): Kit {
    const { world } = ctx, h = p.hall!, C = LOOKS[p.look], k = new Kit(h.cx, h.cz, h.ang), y = p.floor, { hl, hw } = h, st = isNew(p.look) ? STYLES[p.look] : null;
    const loc = (x: number, z: number): V2 => [(x - h.cx) * k.c + (z - h.cz) * k.n, -(x - h.cx) * k.n + (z - h.cz) * k.c];
    // big floor tiles with a border
    if (st) layFloor(k, C, st.floor, hl, hw, y, p.pool && ((u, v) => { const [x, , z] = k.W(u, v, 0); return p.pool!.aim(x, z, 0.1); }));
    const nu = Math.max(6, Math.round((2 * hl) / 2.4)), nv = Math.max(5, Math.round((2 * hw) / 2.4));
    if (!st) for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const a = -hl + (2 * hl * i) / nu, b = -hl + (2 * hl * (i + 1)) / nu, c = -hw + (2 * hw * j) / nv, e = -hw + (2 * hw * (j + 1)) / nv;
      const rim = i === 0 || j === 0 || i === nu - 1 || j === nv - 1;
      k.quad([k.W(a, c, y + 0.01), k.W(b, c, y + 0.01), k.W(b, e, y + 0.01), k.W(a, e, y + 0.01)], rim ? C.edge : (i + j) % 2 ? C.floorB : C.floorA, rim ? 0.8 : 0.93);
    }
    // the four walls, open where a passage comes in
    const rise = st?.roof === 'panels' || st?.roof === 'truss' ? 0 : Math.min(2.6, (ceil - y) * 0.24), ys = ceil - rise;
    const doorLoc = p.doors.map((d) => ({ c: loc(d.C[0], d.C[1]), d: loc(d.D[0], d.D[1]), door: d }));
    const walls: Wall[] = [], freeSide: boolean[] = [], blank: { S: (typeof sides)[number]; si: number; a: number; b: number }[] = [];
    const sides: { P: (s: number, o: number, y: number) => number[]; L: number; long: boolean; v: number }[] = [
      { P: (s, o, yy) => k.W(-hl + s, -hw + o, yy), L: 2 * hl, long: true, v: -1 }, { P: (s, o, yy) => k.W(-hl + s, hw - o, yy), L: 2 * hl, long: true, v: 1 },
      { P: (s, o, yy) => k.W(-hl + o, -hw + s, yy), L: 2 * hw, long: false, v: -1 }, { P: (s, o, yy) => k.W(hl - o, -hw + s, yy), L: 2 * hw, long: false, v: 1 },
    ];
    sides.forEach((S, si) => {
      const gaps = doorLoc.filter((q) => (S.long ? Math.abs((q.c[1] + q.d[1]) / 2 - S.v * hw) < 0.8 && Math.abs((q.c[0] + q.d[0]) / 2) < hl : Math.abs((q.c[0] + q.d[0]) / 2 - S.v * hl) < 0.8 && Math.abs((q.c[1] + q.d[1]) / 2) < hw))
        .map((q) => { const o = S.long ? hl : hw, a = (S.long ? q.c[0] : q.c[1]) + o, b = (S.long ? q.d[0] : q.d[1]) + o; return { a: Math.min(a, b), b: Math.max(a, b), top: q.door.top }; }).sort((a, b) => a.a - b.a);
      freeSide[si] = !gaps.length;
      const DADO = 1.5, rect = (a: number, b: number, y0: number, y1: number, o: number, c: C3, sh: number | number[] = 1) => { if (b - a > 0.01 && y1 - y0 > 0.01) k.quad([S.P(a, o, y0), S.P(b, o, y0), S.P(b, o, y1), S.P(a, o, y1)], c, sh); };
      const spans: [number, number][] = []; let at = 0;
      for (const g of gaps) { spans.push([at, g.a]); at = g.b; }
      spans.push([at, S.L]); walls[si] = { at: S.P, L: S.L, spans };
      for (const [a, b] of spans) { rect(a, b, y, y + DADO, 0, C.dado, [0.7, 0.7, 0.92, 0.92]); rect(a, b, y + DADO, y + DADO + 0.18, 0.06, C.trim); rect(a, b, y + DADO, ys, 0, C.wall, [0.8, 0.8, 0.98, 0.98]);
        const p0 = S.P(a, 0, 0), p1 = S.P(b, 0, 0), q = S.P(a, 1, 0); if (b - a > 4.4) blank.push({ S, si, a, b }); if (b - a > 3) wallRide(world, p0[0], p0[2], p1[0], p1[2], q[0] - p0[0], q[2] - p0[2], y, ys); }
      for (const g of gaps) {
        rect(g.a, g.b, g.top, ys, 0, C.wall, [0.85, 0.85, 0.98, 0.98]);
        rect(g.a - 0.35, g.a, y, g.top + 0.35, 0.1, C.trim); rect(g.b, g.b + 0.35, y, g.top + 0.35, 0.1, C.trim); rect(g.a - 0.35, g.b + 0.35, g.top, g.top + 0.35, 0.1, C.trim);
      }
      rect(0, S.L, ys - 0.3, ys, 0.12, C.trim);
      // tall windows between pilasters
      const n = Math.max(2, Math.round(S.L / 5.2)), w = S.L / n;
      for (let i = 0; i < n; i++) {
        const m = (i + 0.5) * w, over = gaps.find((g) => m + 1.3 > g.a - 0.4 && m - 1.3 < g.b + 0.4), y0 = Math.max(st?.windows === 'high' ? ys - 2.3 : y + 2.6, over ? over.top + 0.7 : 0), y1 = ys - (st?.windows === 'high' ? 0.5 : 0.75);
        if (i > 0 && !gaps.some((g) => i * w > g.a - 0.6 && i * w < g.b + 0.6)) { rect(i * w - 0.3, i * w + 0.3, y, ys, 0.22, C.trim, [0.7, 0.7, 0.95, 0.95]); }
        if (y1 - y0 < 1.2 || st?.windows === 'none') continue;
        rect(m - 1.35, m + 1.35, y0 - 0.15, y1 + 0.15, 0.04, C.trim, 0.9); rect(m - 1.2, m + 1.2, y0, y1, 0.07, C.glow, [0.8, 0.8, 1, 1]);
        rect(m - 0.05, m + 0.05, y0, y1, 0.09, C.rib, 0.8); for (let q = y0 + 1.1; q < y1 - 0.3; q += 1.1) rect(m - 1.2, m + 1.2, q, q + 0.08, 0.09, C.rib, 0.8);
      }
      // the end walls fill in under the vault
      if (!S.long && rise) { const N = 10; for (let i = 0; i < N; i++) { const a = i / N, b = (i + 1) / N, f = (t: number) => ys + rise * Math.sin(Math.PI * t); k.quad([S.P(a * S.L, 0, ys), S.P(b * S.L, 0, ys), S.P(b * S.L, 0, f(b)), S.P(a * S.L, 0, f(a))], C.wall, 0.96); } }
    });
    // the vault over it, coffered, with a strip of skylight
    const nb = Math.max(4, Math.round((2 * hl) / 3.6)), SEG = 10, arch = (w: number) => ys + rise * Math.sin(Math.PI * w);
    const deep = Math.min(1.1, (ceil - y) * 0.13), under = st?.roof === 'truss' ? ceil - deep : ys;
    if (st && st.roof !== 'vault') layRoof(k, C, st.roof, hl, hw, under, ceil);
    else for (let i = 0; i < nb; i++) for (let s = 0; s < SEG; s++) {
      const a = -hl + (2 * hl * i) / nb, b = -hl + (2 * hl * (i + 1)) / nb, w0 = s / SEG, w1 = (s + 1) / SEG, V = (w: number) => -hw + 2 * hw * w;
      const Q = (m: number, mw: number, dy: number) => [k.W(a + m, V(w0 + mw), arch(w0 + mw) + dy), k.W(b - m, V(w0 + mw), arch(w0 + mw) + dy), k.W(b - m, V(w1 - mw), arch(w1 - mw) + dy), k.W(a + m, V(w1 - mw), arch(w1 - mw) + dy)];
      k.quad(Q(0, 0, 0.02), s === 4 || s === 5 ? C.rib : C.ceil, s === 4 || s === 5 ? 0.85 : 0.72);
      k.quad(Q(0.28, 0.012, 0), s === 4 || s === 5 ? C.glow : C.ceil, s === 4 || s === 5 ? 1 : 0.92);
    }
    passages(k, p, C, y);
    const did = furnish(k, p, own, world, y, st ? under : ys, ceil, freeSide, (u, v, r) => doorLoc.every((q) => { const m = [(q.c[0] + q.d[0]) / 2, (q.c[1] + q.d[1]) / 2]; return Math.hypot(u - m[0], v - m[1]) > r; }), walls, doorLoc.map((q): V2 => [(q.c[0] + q.d[0]) / 2, (q.c[1] + q.d[1]) / 2]));
    this.shows = did?.screen;
    // boards to paint: a big one on the widest wall there is, and a few for a quick tag
    const bal = k.balcony, taken: [number, number, number][] = [];
    const hang = (q: (typeof blank)[number], s: number, big: boolean, w: number) => {
      const m = q.S.P(s, 0, 0), i = q.S.P(s, 1, 0), low = big ? 0.55 : 1;
      k.board(m[0], m[2], i[0] - m[0], i[2] - m[2], w, w / 2, y + low + w / 4, 0.26, big, y, C.wall, C.rib); taken.push([q.si, s - w / 2 - 1.2, s + w / 2 + 1.2]);
    };
    if (st) {
      // (wherever nothing's been stood against the wall: as wide as will go, up to what the room's height takes)
      const clear = (q: (typeof blank)[number], s: number, w: number) => { if (did?.covered.includes(q.si) || s - w / 2 < q.a + 0.5 || s + w / 2 > q.b - 0.5 || (q.si === bal && s < 11) || taken.some(([i, a, b]) => i === q.si && s + w / 2 > a && s - w / 2 < b)) return false; for (let d = -w / 2; d <= w / 2 + 0.01; d += w / 8) for (const o of [0.5, 1.1]) { const m = q.S.P(s + d, o, 0); if (world.groundAt(m[0], m[2], y + 0.6) > y + 0.12) return false; } return true; };
      const find = (w: number, first: number) => { for (let n = 0; n < blank.length; n++) { const q = blank[(n + first) % blank.length], L = q.b - q.a; for (const f of [0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9]) if (clear(q, q.a + L * f, w)) return [q, q.a + L * f] as const; } return null; };
      blank.sort((a, b) => b.b - b.a - (a.b - a.a));
      for (let w = Math.min(st.windows === 'none' ? 4.4 : 8, (under - y - 1.2) * 2); w >= 3.4; w -= 0.7) { const q = find(w, 0); if (q) { hang(q[0], q[1], true, w); break; } }
      for (let i = 0, n = hl > 11 ? 3 : 2; i < n; i++) { const w = 3 - (i % 2) * 0.6, q = find(w, i + 1); if (q) hang(q[0], q[1], false, w); }
    }
    const wide = st ? undefined : blank.filter((q) => q.si !== bal).sort((a, b) => b.b - b.a - (a.b - a.a))[0];
    if (wide) { const w = Math.min(wide.b - wide.a - 1.4, 8.4, (ys - y - 1.2) * 2); hang(wide, (wide.a + wide.b) / 2, w > 4.4, w > 4.4 ? w : Math.min(w, 3.2)); }
    let small = 0;
    for (const f of [0.5, 0.2, 0.8]) for (const q of blank) {
      if (st || small >= 3) break;
      const s = q.a + (q.b - q.a) * f, w = Math.min(3.2, q.b - q.a - 1.2);
      // (not behind the stairs, and one to a wall)
      if (s - w / 2 < q.a + 0.5 || s + w / 2 > q.b - 0.5 || (q.si === bal && s < 11) || taken.some(([i, a, b]) => i === q.si && (small < 2 || (s + w / 2 > a && s - w / 2 < b)))) continue;
      hang(q, s, false, w); small++;
    }
    // people passing through: in at one door, by way of a sight or two, and out at the next
    const n = p.doors.length, S = k.sights, rounds = hl * hw > 160 && p.look !== 'warehouse' ? 3 : 2; // (a warehouse has crews at work rather than a throng)
    for (let i = 0; i < rounds; i++) {
      const stops: Stop[] = [];
      for (let j = 0; j < n; j++) {
        const d = p.doors[i % 2 ? n - 1 - j : (i + j) % n], side = 0.9;
        // (in on the one side of the doorway and out on the other)
        for (const s of [1, -1]) stops.push({ x: d.x + d.nx * 1.4 - d.nz * side * s, z: d.z + d.nz * 1.4 + d.nx * side * s });
        for (let q = 0; q < (S.length > 5 ? 2 : 1) && S.length; q++) stops.push(S[(i * 5 + j * 3 + q * 2 + (i * 7 + j)) % S.length]);
      }
      k.folk.loops.push(stops);
    }
    return k;
  }
}

/** the passages: a floor, two walls and a low ceiling with a lamp along it */
export function passages(k: Kit, p: RoomPlan, C: Palette, y: number) {
  for (const d of p.doors) {
    const m0 = [(d.C[0] + d.D[0]) / 2, (d.C[1] + d.D[1]) / 2], q = (a: V2, yy: number) => [a[0], yy, a[1]], n = Math.max(1, Math.round(d.len / 1.6));
    const mix = (a: V2, b: V2, t: number): V2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], fy = (t: number) => d.y + (y - d.y) * t;
    for (let i = 0; i < n; i++) { const t0 = i / n, t1 = (i + 1) / n; k.quad([q(mix(d.A, d.D, t0), fy(t0) + 0.01), q(mix(d.B, d.C, t0), fy(t0) + 0.01), q(mix(d.B, d.C, t1), fy(t1) + 0.01), q(mix(d.A, d.D, t1), fy(t1) + 0.01)], i % 2 ? C.floorA : C.floorB, 0.88); }
    for (const [a, b] of [[d.A, d.D], [d.B, d.C]] as const) {
      k.quad([q(a, d.y), q(b, y), q(b, y + 1.5), q(a, d.y + 1.5)], C.dado, [0.7, 0.7, 0.9, 0.9]); k.quad([q(a, d.y + 1.5), q(b, y + 1.5), q(b, d.top), q(a, d.top)], C.wall, 0.88);
    }
    k.quad([q(d.A, d.top), q(d.B, d.top), q(d.C, d.top), q(d.D, d.top)], C.ceil, 0.7);
    if (d.len > 2) { const px = -d.nz * 0.35, pz = d.nx * 0.35, a = [d.x - d.nx * 0.6, d.z - d.nz * 0.6]; k.quad([[a[0] - px, d.top - 0.05, a[1] - pz], [a[0] + px, d.top - 0.05, a[1] + pz], [m0[0] + px, d.top - 0.05, m0[1] + pz], [m0[0] - px, d.top - 0.05, m0[1] - pz]], C.glow, 1); }
  }
}

/** a wall inside, to ride: the normal given points into the room */
export function wallRide(world: World, ax: number, az: number, bx: number, bz: number, nx: number, nz: number, y0: number, y1: number) {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 3) return;
  world.addWall(new WallSeg(ax, az, bx, bz, y0, y1, -(bz - az) * nx + (bx - ax) * nz > 0 ? 1 : -1, 'wall'));
}

export type Own = <T extends Surface>(s: T) => T;

function solid(k: Kit, own: Own, u: number, v: number, hu: number, hv: number, y: number, h: number, name: string, turn = 0) {
  const [x, , z] = k.W(u, v, 0);
  own(new Oriented(x, z, k.ang + turn, y, -hu, hu, -hv, hv, () => h, name));
}
function edgeRails(k: Kit, world: World, u: number, v: number, hu: number, hv: number, y: number, name: string, turn = 0) {
  const c = Math.cos(turn), s = Math.sin(turn), P = (a: number, b: number) => new THREE.Vector3(...(k.W(u + a * c - b * s, v + a * s + b * c, y) as C3));
  for (const g of [-1, 1]) world.addRail(new Rail(P(-hu, hv * g), P(hu, hv * g), name, 'coping'));
}

export function bench(k: Kit, own: Own, world: World, u: number, v: number, hu: number, hv: number, y: number, seat: C3, leg: C3, turn: number) {
  const c = Math.cos(turn), s = Math.sin(turn);
  k.box(u, v, hu, hv, y + 0.38, y + 0.48, seat, turn);
  for (const g of [-0.72, 0, 0.72]) k.box(u + g * hu * c, v + g * hu * s, 0.07, hv * 0.8, y, y + 0.38, leg, turn);
  solid(k, own, u, v, hu, hv, y, 0.48, 'bench', turn);
  edgeRails(k, world, u, v, hu, hv, y + 0.5, 'bench', turn);
  for (const g of [-1, 1]) for (const a of [-0.68, 0, 0.68]) k.who('diner', u + a * hu * c - g * 0.14 * s, v + a * hu * s + g * 0.14 * c, y, -g * s, g * c, { v: (Math.round(a) + g + 3) % 3, p: 0.5 });
}

export function tub(k: Kit, own: Own, u: number, v: number, y: number, C: Palette) {
  k.drum(u, v, 0.62, 0.78, y, y + 0.62, C.trim, 10); k.drum(u, v, 0.66, 0.66, y + 0.6, y + 0.64, hex('#5a4030'), 10);
  k.drum(u, v, 0.55, 0.9, y + 0.62, y + 1.3, hex('#3f9a5a'), 9, false); k.drum(u, v, 0.9, 0.15, y + 1.3, y + 2.3, hex('#58b86a'), 9);
  solid(k, own, u, v, 0.66, 0.66, y, 1.4, 'planter');
}

function clockHands(k: Kit, u: number, v: number, y: number, r: number, alongU: boolean) {
  const ink = hex('#2a2340');
  for (const [a, l, w] of [[0.9, 0.62, 0.07], [2.6, 0.88, 0.045]]) {
    const ca = Math.cos(a), sa = Math.sin(a), P = (s: number, t: number) => { const p = (ca * s - sa * t) * r, q = (sa * s + ca * t) * r; return alongU ? k.W(u, v + p, y + q) : k.W(u + p, v, y + q); };
    k.quad([P(-0.1, -w), P(l, -w), P(l, w), P(-0.1, w)], ink);
  }
}

/** what's in the middle of a hall, by its look; `open(u, v, r)`: more than r from any way in */
function furnish(k: Kit, p: RoomPlan, own: Own, world: World, y: number, ys: number, ceil: number, freeSide: boolean[], open: (u: number, v: number, r: number) => boolean, walls: Wall[], doors: V2[]): Filled | undefined {
  const C = LOOKS[p.look], { hl, hw } = p.hall!, fresh = isNew(p.look);
  // --- a balcony down one long side, stairs up at one end, rails to grind along both
  const bal = (!fresh || STYLES[p.look as NewLook].balcony) && ys - y > 5.6 && hl > 12 && hw > 7.5 ? (freeSide[1] ? 1 : freeSide[0] ? -1 : 0) : 0;
  const D = 3.6, BH = 3.4, RUN = 7.2, u0 = -hl + 1.2, stairV = (g: number) => g * (hw - D / 2);
  if (bal) {
    k.balcony = bal > 0 ? 1 : 0; k.can((-hl + 1.2 + 7.2 + hl) / 2, bal * (hw - 1.6), y + BH + 0.9);
    const g = bal, v0 = g > 0 ? hw - D : -hw, v1 = v0 + D, a = u0 + RUN;
    const [x, , z] = k.W(0, 0, 0);
    const deck = own(new Oriented(x, z, k.ang, y, a, hl, v0, v1, () => BH, 'balcony', false, true)); deck.under = 0.4;
    own(new Oriented(x, z, k.ang, y, u0, a + 0.05, v0, v1, (u) => Math.max(0, Math.min(BH, ((u - u0) / RUN) * BH)), 'stairs'));
    k.box((a + hl) / 2, stairV(g), (hl - a) / 2, D / 2, y + BH - 0.4, y + BH, C.trim);
    k.quad([k.W(a, v0, y + BH + 0.01), k.W(hl, v0, y + BH + 0.01), k.W(hl, v1, y + BH + 0.01), k.W(a, v1, y + BH + 0.01)], C.floorB, 0.9);
    const N = 14; for (let i = 0; i < N; i++) k.box(u0 + (RUN * (i + 0.5)) / N, stairV(g), RUN / N / 2, D / 2, y, y + (BH * (i + 0.75)) / N, i % 2 ? C.floorA : C.trim);
    const vr = g > 0 ? v0 + 0.12 : v1 - 0.12, P = (u: number, yy: number) => new THREE.Vector3(...(k.W(u, vr, yy) as C3));
    // the railing along the edge, and the handrail coming down off its end
    world.addRail(new Rail(P(a, y + BH + 0.95), P(hl - 0.3, y + BH + 0.95), 'railing', 'rail')); world.addRail(new Rail(P(a, y + BH + 0.95), P(u0 - 0.2, y + 0.85), 'handrail', 'rail'));
    k.box((a + hl) / 2, vr, (hl - a) / 2, 0.05, y + BH + 0.9, y + BH + 1, C.accent);
    for (let u = a; u <= hl; u += 1.1) k.box(u, vr, 0.03, 0.03, y + BH, y + BH + 0.92, C.rib);
    { const h = (w: number, yy: number, u: number) => k.W(u, vr + w, yy); for (const w of [-0.05, 0.05]) k.quad([h(w, y + 0.8, u0 - 0.2), h(w, y + BH + 0.9, a), h(w, y + BH + 1, a), h(w, y + 0.9, u0 - 0.2)], C.accent, 0.85); k.quad([h(-0.05, y + 0.9, u0 - 0.2), h(0.05, y + 0.9, u0 - 0.2), h(0.05, y + BH + 1, a), h(-0.05, y + BH + 1, a)], C.accent); for (let i = 0; i <= 5; i++) { const u = u0 + (RUN * i) / 5.2; k.box(u, vr, 0.03, 0.03, y + ((u - u0) / RUN) * BH, y + 0.85 + ((u - u0) / RUN) * BH, C.rib); } }
    for (let u = a + 1.6, i = 0; u < hl - 1; u += 1.45, i++) k.who('leaner', u, vr + g * 0.42, y + BH, 0, -g, { p: i % 5 === 4 ? 0.15 : 0.55, v: i % 3 });
    // posts under it
    for (let u = a + 1.5; u < hl - 0.5; u += 5.2) { k.box(u, g > 0 ? v0 + 0.3 : v1 - 0.3, 0.16, 0.16, y, y + BH - 0.4, C.rib); solid(k, own, u, g > 0 ? v0 + 0.3 : v1 - 0.3, 0.16, 0.16, y, BH - 0.45, 'post'); }
  }
  // the floor left over: from wall to balcony
  const lo = bal < 0 ? -hw + D : -hw, hi = bal > 0 ? hw - D : hw, mid = (lo + hi) / 2, half = (hi - lo) / 2;
  // fans turning over where people sit about, or shop (off the lights down the middle, and well over anybody's head)
  if ((p.look === 'food' || p.look === 'library' || p.look === 'market' || p.look === 'gallery') && ceil - y > 4.7) {
    const fy = Math.min(ys - 0.35, ceil - 0.9, y + 5.2), n = Math.max(1, Math.round((2 * hl - 4) / 6.5));
    if (fy - y > 3.7) for (let i = 0; i < n; i++) for (const g of half > 5.5 ? [-0.3, 0.3] : [0.3]) {
      const u = (i - (n - 1) / 2) * 6.5 + 1.1, v = mid + g * half * 1.25, [x, , z] = k.W(u, v, 0); if (Math.abs(u) > hl - 1.8) continue;
      k.spins.push({ kind: 'fan', x, y: fy, z, w: 2.1 + ((i * 7 + (g > 0 ? 3 : 0)) % 5) * 0.12 }); k.box(u, v, 0.025, 0.025, fy, ceil, C.rib);
    }
  }
  if (fresh) return fillHall({ k, p, own, world, y, ys, ceil, walls, doors, lo, hi }, C);
  k.can(hl - 3, -(bal || 1) * (hw - 2.4), y + 0.9);
  if (p.look === 'station' || p.look === 'gallery') {
    // a round desk with a clock over it (or a plinth with something on it), and rows of benches
    if (p.look === 'station') {
      k.drum(0, mid, 1.7, 1.7, y, y + 1.05, C.dado, 12); k.drum(0, mid, 1.85, 1.85, y + 1.05, y + 1.15, C.bench, 12); k.drum(0, mid, 0.5, 0.42, y + 1.15, y + 3.1, C.trim, 8);
      const cy = y + 3.7; k.box(0, mid, 0.62, 0.62, cy - 0.7, cy + 0.7, C.rib); k.drum(0, mid, 0.62, 0, cy + 0.7, cy + 1.2, C.rib, 8, false);
      for (const g of [-1, 1]) { k.disc(0, mid + g * 0.64, cy, 0.54, C.trim); clockHands(k, 0, mid + g * 0.66, cy, 0.5, false); k.disc(g * 0.64, mid, cy, 0.54, C.trim, true); clockHands(k, g * 0.66, mid, cy, 0.5, true); }
      solid(k, own, 0, mid, 1.6, 1.6, y, 1.15, 'desk'); edgeRails(k, world, 0, mid, 1.6, 1.6, y + 1.17, 'desk'); solid(k, own, 0, mid, 0.6, 0.6, y, 4.9, 'clock');
      // two at the desk, a queue for each, and people under the boards working out their platform
      for (const g of [-1, 1]) {
        k.who('clerk', g * 1.05, mid, y, g, 0, { v: g > 0 ? 0 : 1 });
        for (let i = 0; i < 4; i++) k.who('queuer', g * (2.35 + i * 0.85), mid + g * i * 0.12, y, -g, 0, { p: i < 2 ? 0.95 : 0.65, carry: i % 2 ? 'case' : 'none' });
        const b = Math.min(hl - 3, 9);
        for (let i = 0; i < 6; i++) k.who('gazer', g * (b - 3.4 - (i % 2) * 0.9), mid + (i - 2.5) * 1.25, y, g, 0, { p: 0.6, carry: i % 3 ? 'case' : 'none' });
        for (let i = 0; i < 3; i++) if (b + 3 < hl - 1) k.who('gazer', g * (b + 3), mid + (i - 1) * 1.6, y, -g, 0, { p: 0.6, carry: i % 2 ? 'case' : 'none' });
        k.sights.push(k.stop(g * (b - 4), mid + half * 0.72, 5, g, -0.5), k.stop(g * (b - 4), mid - half * 0.72, 5, g, 0.5), k.stop(g * 2.9, mid + g * 1.6, 4, -g, -0.5));
      }
      // the board: a dozen trains nobody's catching
      const bu = Math.min(hl - 3, 9), by = y + 5, w = 3.6; if (ys - by > 1.2) for (const g of [-1, 1]) {
        k.box(g * bu, mid, 0.14, w, by, by + 1.9, hex('#1c2030')); for (const q of [-w + 0.5, w - 0.5]) k.box(g * bu, mid + q, 0.03, 0.03, by + 1.9, ceil - 0.3, C.rib);
        for (const f of [-1, 1]) for (let r = 0; r < 5; r++) for (const [a, l] of [[-0.92, 0.3], [-0.5, 0.62], [0.32, 0.2], [0.66, 0.26]]) { const x = g * bu + f * 0.16, z0 = mid + a * w, z1 = z0 + l * w * (0.7 + ((r * 7 + a * 10) & 3) * 0.1), yy = by + 1.6 - r * 0.34; k.quad([k.W(x, z0, yy - 0.18), k.W(x, z1, yy - 0.18), k.W(x, z1, yy), k.W(x, z0, yy)], r === 0 ? C.trim : C.accent[0] > 0.5 && r === 3 ? hex('#ff7a5a') : hex('#ffc648')); }
      }
    } else {
      k.box(0, mid, 1.3, 1.3, y, y + 0.7, C.trim); solid(k, own, 0, mid, 1.3, 1.3, y, 0.7, 'plinth'); edgeRails(k, world, 0, mid, 1.3, 1.3, y + 0.72, 'plinth');
      const cs = [C.accent, hex('#ff6a5a'), hex('#ffc83a')]; for (let i = 0; i < 3; i++) k.box(0, mid, 0.75 - i * 0.18, 0.18, y + 0.7 + i * 0.95, y + 1.7 + i * 0.95, cs[i], i * 0.9 + 0.3);
      solid(k, own, 0, mid, 0.5, 0.5, y, 3.4, 'sculpture');
      // a ring of people deciding what it means, a guide with a party, and a few strays along the walls
      for (let i = 0; i < 9; i++) { const a = i * 0.698 + 0.3, R = 2.5 + (i % 3) * 0.5; k.who('gazer', Math.cos(a) * R, mid + Math.sin(a) * R, y, -Math.cos(a), -Math.sin(a), { p: 0.75, carry: i % 4 === 1 ? 'camera' : 'none' }); k.sights.push(k.stop(Math.cos(a) * 3.9, mid + Math.sin(a) * 3.9, 5, -Math.cos(a), -Math.sin(a))); }
      for (const g of [-1, 1]) {
        const gu = g * Math.min(hl - 4.5, 10), gv = mid - g * half * 0.1;
        k.who('vendor', gu + g * 1.6, gv, y, -g, 0, { v: 0 });
        for (let i = 0; i < 8; i++) { const a = (i - 3.5) * 0.3, R = 2 + (i % 2) * 0.9; k.who('listener', gu + g * 1.6 - g * Math.cos(a) * R, gv + Math.sin(a) * R, y, g * Math.cos(a), -Math.sin(a), { p: 0.85 }); }
        for (let u = 3; u < hl - 2; u += 4.4) k.who('gazer', g * u, mid + g * (half - 1.3), y, 0, g, { p: 0.6 });
      }
    }
    for (const r of half > 6 ? [-half * 0.42, half * 0.42] : [0]) for (let u = 5.4; u < hl - 3.4; u += 6.4) for (const g of [-1, 1]) if (open(g * u, mid + r, 5)) bench(k, own, world, g * u, mid + r, 1.9, 0.36, y, C.bench, C.rib, 0);
  } else if (p.look === 'market') {
    // stalls in two lanes under striped awnings, counters to grind
    const goods = ['#ff7a4a', '#7ac24a', '#ffd23a', '#e8475a', '#9a6ae0', '#f4a8c0'].map(hex);
    const rowsV = half > 6 ? [-half * 0.45, half * 0.45] : [0];
    rowsV.forEach((r, ri) => { for (let u = -hl + 6, i = ri; u < hl - 5; u += 6.6, i++) {
      if (!open(u, mid + r, 5.5)) continue;
      const v = mid + r, c = goods[i % goods.length];
      k.box(u, v, 1.9, 0.6, y, y + 0.95, C.bench); k.box(u, v, 2, 0.7, y + 0.95, y + 1.03, C.trim);
      for (let q = 0; q < 4; q++) k.box(u - 1.35 + q * 0.9, v, 0.36, 0.45, y + 1.03, y + 1.25, goods[(i + q) % goods.length]);
      for (const a of [-1.9, 1.9]) for (const b of [-0.62, 0.62]) { k.box(u + a, v + b, 0.05, 0.05, y, y + 2.75, C.rib); solid(k, own, u + a, v + b, 0.07, 0.07, y, 2.7, 'stall'); }
      for (let q = 0; q < 6; q++) { const a = u - 2.1 + q * 0.7, col = q % 2 ? C.trim : c; for (const g of [-1, 1]) k.quad([k.W(a, v, y + 3.2), k.W(a + 0.7, v, y + 3.2), k.W(a + 0.7, v + g * 1.05, y + 2.7), k.W(a, v + g * 1.05, y + 2.7)], col, g > 0 ? 1 : 0.85); }
      { const o = r > 0 ? 1 : -1; k.who('vendor', u - 0.5, v + o * 1.1, y, 0, -o, { v: i % 2, look: 'apron' }); if (i % 2) k.who('vendor', u + 1.1, v + o * 1.15, y, 0, -o, { v: 1, look: 'apron', p: 0.5 });
        k.who('browser', u - 0.9, v - o * 1.2, y, 0, o, { p: 0.95 }); k.who('browser', u + 0.9, v - o * 1.55, y, 0, o, { p: 0.75 }); k.who('kibitz', u + 2.5, v - o * 0.7, y, -1, o * 0.6, { p: 0.4, look: i % 3 ? undefined : 'kid' }); k.sights.push(k.stop(u + 0.2, v - o * 1.9, 4, 0, o)); }
      solid(k, own, u, v, 1.95, 0.65, y, 1.05, 'stall'); edgeRails(k, world, u, v, 1.95, 0.65, y + 1.07, 'stall');
    } });
  } else {
    k.folk.rings.push(...[[0, mid], [-hl * 0.45, mid], [hl * 0.45, mid], [-hl * 0.7, mid], [hl * 0.7, mid]].map(([u, v]) => k.stop(u, v)));
    // crates to climb, pallets to jump and a loading ramp up to them
    const wood = [hex('#d8a45c'), hex('#c08a48'), hex('#e0b878')];
    for (let u = -hl + 5.5, i = 0; u < hl - 5; u += 7.4, i++) for (const r of half > 6 ? [-half * 0.45, half * 0.45] : [0]) {
      const v = mid + r; if (!open(u, v, 5.5)) continue;
      const t = (i + (r > 0 ? 1 : 0)) % 3, o = r > 0 ? 1 : -1;
      k.sights.push(k.stop(u + 0.4, v - o * 2.1, 3, 0, o));
      k.who('kibitz', u - 1.4, v - o * 1.75, y, 0.3, o, { p: 0.7, look: 'apron' }); k.who(i % 2 ? 'vendor' : 'queuer', u + 1.5, v + o * 1.75, y, 0, -o, { v: 1, p: 0.75, look: 'apron' });
      if (t === 0) for (const a of [-1.5, -0.5, 0.6, 1.6]) k.who('diner', u + a, v - o * 0.45, y + 0.27, 0, -o, { v: a > 0 ? 0 : 2, p: 0.65, look: 'apron' });
      if (t === 0) { // a long box, the height of a good ledge
        k.box(u, v, 2.3, 0.7, y, y + 0.75, wood[0]); k.box(u, v, 2.34, 0.74, y + 0.3, y + 0.42, wood[1]); solid(k, own, u, v, 2.3, 0.7, y, 0.75, 'crate'); edgeRails(k, world, u, v, 2.3, 0.7, y + 0.77, 'crate');
      } else if (t === 1) { // a ramp up to a stack
        const [x, , z] = k.W(u, v, 0); own(new Oriented(x, z, k.ang, y, -2.6, 1.2, -1.2, 1.2, (q) => Math.min(1.3, ((q + 2.6) / 2.6) * 1.3), 'kicker'));
        k.quad([k.W(u - 2.6, v - 1.2, y + 0.02), k.W(u, v - 1.2, y + 1.3), k.W(u, v + 1.2, y + 1.3), k.W(u - 2.6, v + 1.2, y + 0.02)], wood[2]); for (const g of [-1.2, 1.2]) k.quad([k.W(u - 2.6, v + g, y), k.W(u, v + g, y), k.W(u, v + g, y + 1.3), k.W(u - 2.6, v + g, y + 0.02)], wood[1], 0.7);
        k.box(u + 0.6, v, 0.6, 1.2, y, y + 1.3, wood[0]);
      } else { // stacked crates
        k.box(u, v, 0.95, 0.95, y, y + 1.1, wood[1], 0.2); k.box(u + 0.1, v, 0.7, 0.7, y + 1.1, y + 1.95, wood[2], -0.15); solid(k, own, u, v, 0.95, 0.95, y, 1.1, 'crate', 0.2); solid(k, own, u + 0.1, v, 0.7, 0.7, y, 1.95, 'crate', -0.15);
      }
    }
  }
}

/** the doorway from outside: a frame standing a little proud of the wall, and its lintel */
function portal(k: Kit, p: RoomPlan, d: Door) {
  const C = coloursOf(p), ex = (d.B[0] - d.A[0]) / (d.s1 - d.s0), ez = (d.B[1] - d.A[1]) / (d.s1 - d.s0);
  const wx = -ez, wz = ex, g = wx * d.nx + wz * d.nz > 0 ? 1 : -1, nx = wx * g, nz = wz * g, W = d.s1 - d.s0;
  const P = (s: number, o: number, y: number) => [d.A[0] + ex * s + nx * o, y, d.A[1] + ez * s + nz * o];
  const bar = (a: number, b: number, y0: number, y1: number, o: number, c: C3) => {
    k.quad([P(a, o, y0), P(b, o, y0), P(b, o, y1), P(a, o, y1)], c, 0.95);
    for (const s of [a, b]) k.quad([P(s, -0.35, y0), P(s, o, y0), P(s, o, y1), P(s, -0.35, y1)], c, 0.7);
    k.quad([P(a, -0.35, y0), P(b, -0.35, y0), P(b, o, y0), P(a, o, y0)], c, 0.6); k.quad([P(a, -0.05, y1), P(b, -0.05, y1), P(b, o, y1), P(a, o, y1)], c, 1);
  };
  bar(-0.5, 0, d.y - 0.6, d.top + 0.1, 0.3, C.trim); bar(W, W + 0.5, d.y - 0.6, d.top + 0.1, 0.3, C.trim); bar(-0.5, W + 0.5, d.top, d.top + 0.35, 0.36, C.trim);
  bar(-0.12, 0.02, d.y - 0.6, d.top, 0.34, C.accent); bar(W - 0.02, W + 0.12, d.y - 0.6, d.top, 0.34, C.accent);
}

const LIGHTS = ['#ff3fa4', '#22e4ff', '#ffd23a', '#7a4aff', '#2a1c4a'].map(hex);
/** a mirror ball's facets, or the spots of light it throws */
function mirrorTexture(spots: boolean) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!, tint = ['#ffffff', '#bfeaff', '#ffd0ee', '#fff0b8'];
  if (!spots) { g.fillStyle = '#4a4a6a'; g.fillRect(0, 0, 128, 128); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { g.fillStyle = ['#ffffff', '#9aa4d0', '#c9d3f0', '#6a70a0', '#ffd0ee'][(x * 7 + y * 5 + ((x * y) % 3)) % 5]; g.fillRect(x * 8 + 0.5, y * 8 + 0.5, 7, 7); } }
  else { g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128); for (let r = 1; r < 6; r++) for (let i = 0, n = r * 6; i < n; i++) { const a = (i / n) * 6.2832 + r * 0.4, x = 64 + Math.cos(a) * r * 11, y = 64 + Math.sin(a) * r * 11; g.globalAlpha = 0.6 - r * 0.07; g.fillStyle = tint[(i + r) % 4]; g.beginPath(); g.ellipse(x, y, 2.4, 1.5, a, 0, 7); g.fill(); } }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** an escalator's steps: half the picture for the ones going up, half for the ones coming down */
function stepTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#6a6e86'; g.fillRect(0, 0, 64, 32); g.fillStyle = '#c9ccdc'; g.fillRect(0, 7, 64, 25);
  g.fillStyle = '#a4a8bc'; for (let x = 1; x < 64; x += 4) g.fillRect(x, 10, 1.6, 20); g.fillStyle = '#ffd23a'; g.fillRect(0, 5, 64, 2.5); g.fillStyle = '#4a4e66'; g.fillRect(0, 0, 64, 5);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

/** the lit name over each doorway */
function doorSigns(p: RoomPlan): THREE.Mesh | null {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96;
  const g = cv.getContext('2d'); if (!g) return null;
  const own = isNew(p.look) ? SIGNS[p.look] : null, bg = own ? own[1] : p.kind === 'arcade' ? '#4a2a78' : p.look === 'station' ? '#1f5a50' : p.look === 'gallery' ? '#2c3c8a' : p.look === 'market' ? '#a8362a' : p.look === 'garage' ? '#1f4fc0' : p.look === 'mall' ? '#b82a72' : p.look === 'lobby' ? '#2c2470' : '#3a3440';
  const text = (p.name && p.name.length <= 30 ? p.name : own ? own[0] : p.kind === 'arcade' ? 'ARCADE' : p.look === 'station' ? 'STATION' : p.look === 'gallery' ? 'GALLERY' : p.look === 'market' ? 'MARKET HALL' : p.look === 'garage' ? 'PARKING' : p.look === 'mall' ? 'SHOPPING MALL' : p.look === 'lobby' ? 'SKY LOBBY' : 'LOADING BAY').toUpperCase();
  g.fillStyle = bg; g.fillRect(0, 0, 512, 96); g.strokeStyle = '#ffd84a'; g.lineWidth = 7; g.strokeRect(6, 6, 500, 84);
  g.fillStyle = '#fff6d8'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 56px "Bungee", "Arial Black", sans-serif';
  const w = g.measureText(text).width; if (w > 452) g.font = `700 ${Math.floor((56 * 452) / w)}px "Bungee", "Arial Black", sans-serif`;
  g.fillText(text, 256, 52);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const pos: number[] = [], uv: number[] = [];
  for (const d of p.doors) {
    const L = d.s1 - d.s0, ex = (d.B[0] - d.A[0]) / L, ez = (d.B[1] - d.A[1]) / L, gn = -ez * d.nx + ex * d.nz > 0 ? 1 : -1, nx = -ez * gn, nz = ex * gn;
    // left to right for someone facing the door
    const rx = nz, rz = -nx, hw = Math.min(L * 0.42, 3), o = 0.42, y0 = d.top + 0.4, y1 = y0 + hw * 2 * (96 / 512);
    const P = (s: number, y: number) => [d.x + rx * s + nx * o, y, d.z + rz * s + nz * o];
    const Q = [[P(-hw, y0), 0, 0], [P(hw, y0), 1, 0], [P(hw, y1), 1, 1], [P(-hw, y1), 0, 1]] as [number[], number, number][];
    for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...Q[i][0]); uv.push(Q[i][1], Q[i][2]); }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.computeVertexNormals(); geo.computeBoundingSphere();
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
}
