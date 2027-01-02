import { raiseFlags, strikeFlags } from './flags';
import { Drift, carriedAt, type Carried } from './drift';
import { setWind } from '../render/wind';
import { buildFalls, type Falls } from './falls';
import { freezeStatic } from '../render/freeze';
import { Interiors } from './interiors';
import { Lifts } from './lobby';
import { pause, steps } from '../core/breathe';
import { gameFonts } from '../core/fonts';
import { dropSourceAfterUpload } from '../render/dispose';
import * as THREE from 'three';
import type { MapData } from '../geo/mapdata';
import { clearOfRides, rideRoom } from '../geo/parks';
import type { Terrain } from '../geo/elevation';
import { World, Oriented, clearRamps, type Surface } from './collision';
import { Batcher } from './batcher';
import { Cover, landCover } from './landcover';
import { mendNetwork } from '../geo/mend';
import { buildQuays } from './quays';
import { sketchRing } from './sketchring';
import { carveWater, gradeRoads, GroundArt, NearGround, terrainMeshes, dioramaEdge, cloudSea, PAINT } from './ground';
import { buildBuildings, liftOverRoads, BuildingSet } from './buildings';
import { elevate, buildDecks, bridgeCrossings, Elevation } from './bridges';
import { buildProps, RoadIndex, Props, openGround } from './props';
import { buildHeights, type Heights } from './heights';
import { buildParks, type Parks } from './parklife';
import { planPlay, buildPlay, type Play } from './playground';
import { buildVenues, type Venues } from './venues';
import { buildField, clearOfField, gradeField, smoothField, type Field } from './airport';
import { regionAt } from '../geo/region';
import { buildFeatures, Features } from './mapfeatures';
import { buildSigns } from './signs';
import { buildBillboards } from './billboards';
import { buildScaffolds } from './scaffold';
import { buildStreetWorks } from './streetworks';
import { buildBanners } from './banners';
import { edgeFence, gatesOf } from './gateways';
import { buildSkateKit, SkateKit } from './skatekit';
import { buildRoughness, ROUGH_CELL } from './surfaces';
import { toon } from '../render/toon';
import { prof } from '../core/prof';
import { DistanceCull, releaseAfterUpload } from '../render/cull';

export interface City {
  md: MapData;
  world: World;
  group: THREE.Group;
  /** what the wind carries */
  drift: Drift;
  el: Elevation;
  buildings: BuildingSet;
  props: Props;
  kit: SkateKit;
  /** tall structures and public art from the map */
  features: Features;
  /** amusement parks: coasters, rides, gates and stalls */
  parks: Parks;
  /** playground equipment */
  play: Play;
  venues: Venues;
  /** the airport, if there's any of one here, and the runways it's in line with */
  field: Field;
  /** the high route, the lifts and the updrafts */
  high: Heights;
  falls: Falls;
  /** the lifts from the skyscrapers' lobbies up to their roofs */
  lifts: Lifts;
  roads: RoadIndex;
  spawn: THREE.Vector3;
  /** sharp ground tiles around the skater */
  near: NearGround;
  /** `who`: where the skater is */
  update(dt: number, t: number, who?: THREE.Vector3): void;
  setNight(k: number): void;
  stats: Record<string, number>;
  /** where the street works, trucks and docks went (for tests and the map) */
  extras: { kind: string; x: number; z: number; ang: number }[];
  /** hides what's past the view and detail distances */
  cull: DistanceCull;
}


function stripeTex(draw: (g: CanvasRenderingContext2D) => void, w = 64, h = 64) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

export async function buildCity(md: MapData, terrain: Terrain, opts: {
  detail: number; texSize: number; sunDir: THREE.Vector3;
  /** you're coming in from the square next door, here */
  enter?: { x: number; z: number } | null;
  /** keep small things apart, in squares, so they can be hidden past a detail distance (more draw calls up close, far fewer in all) */
  split?: boolean;
  /** there's real sunlight (render/sunlight.ts): no shadows painted on the ground */
  sunlit?: boolean;
  /** let go of the JS copies of vertex arrays once they're on the GPU */
  lean?: boolean;
  /** the map read again with a margin, to draw past the edge as a sketch */
  ring?: MapData | null;
  /** rooms to skate into, cut into buildings: how many of each kind */
  interiors?: boolean;
  /** what's in the air, whatever the season (tests) */
  carried?: Carried;
}, progress: (p: number, msg: string) => void): Promise<City> {
  strikeFlags();
  setWind(Math.abs(Math.round(md.proj.lat0 * 1e4) * 7 ^ Math.round(md.proj.lon0 * 1e4) * 3));
  const world = new World(md.half, terrain.hf);
  const group = new THREE.Group();
  group.name = 'city';
  progress(0.05, 'filling the rivers…');
  const urbanWater = await steps(carveWater(world, md, terrain));
  const crossings = bridgeCrossings(md, world);
  await steps(gradeRoads(world, md));
  prof.mark('water');
  await steps(gradeField(world, md));
  prof.mark('level airfield');
  await pause();
  // shop signs and tags are painted with the game's fonts: make sure they've arrived
  await gameFonts();
  progress(0.15, 'raising the buildings…');
  prof.mark('fonts');
  const overRoads = liftOverRoads(md);
  const interiors = opts.interiors ? new Interiors() : null;
  const buildings = await buildBuildings(md, world, 8, undefined, !!opts.split, interiors);
  prof.mark('buildings');
  group.add(buildings.group);
  // quay walls along city canals (after the buildings, so they stop where a house stands on the water)
  const quays = await steps(buildQuays(world, md, urbanWater));
  group.add(quays.group);
  prof.mark('quays');
  await pause();
  progress(0.35, 'lifting the bridges…');
  // join up viaducts and skywalks the map leaves in pieces
  const mended = mendNetwork(md);
  prof.mark('mend');
  await pause();
  const el = elevate(md, world);
  prof.mark('elevate');
  await pause();
  const groundRoads = md.roads.filter((r) => !el.decks.has(r));
  world.rough = buildRoughness(md, groundRoads);
  smoothField(md, world.rough, ROUGH_CELL);
  // small things (the skate kit, props, scaffolds, street works) and big ones (decks, towers, cranes)
  // merge apart, in squares of a chunk when they're to be culled
  const cell = opts.split ? (md.half * 2) / 8 : 0;
  const patch = (md.half * 2) / (opts.split ? 7 : 5), B = new Batcher(patch, cell, true), BF = new Batcher(patch, cell);
  const asphalt = toon(0xffffff, { map: stripeTex((g) => { g.fillStyle = PAINT.asphalt; g.fillRect(0, 0, 64, 64); g.fillStyle = PAINT.marking; g.fillRect(31, 0, 2, 32); g.fillRect(0, 0, 3, 64); g.fillRect(61, 0, 3, 64); }), bands: 3 });
  const walk = toon(0xffffff, { map: stripeTex((g) => { g.fillStyle = PAINT.footway; g.fillRect(0, 0, 64, 64); g.strokeStyle = 'rgba(120,100,80,0.3)'; g.strokeRect(0, 0, 32, 32); g.strokeRect(32, 32, 32, 32); }), bands: 3 });
  const stairs = toon(0xffffff, { map: stripeTex((g) => { g.fillStyle = PAINT.steps; g.fillRect(0, 0, 64, 64); g.fillStyle = 'rgba(90,70,120,0.45)'; g.fillRect(0, 0, 64, 10); }), bands: 3 });
  await steps(buildDecks(md, world, el, BF, { asphalt, walk, stairs }));
  prof.mark('decks');
  await pause();
  progress(0.45, 'painting the streets…');
  let cover = landCover(terrain, md.proj);
  // (where people ski it's winter: snow all over, but for the crags)
  if (md.snow) { const was = cover; cover = { ...was, plain: false, at: (x, z) => (was.at(x, z) === Cover.Rock ? Cover.Rock : Cover.Snow) }; }
  prof.mark('landcover');
  // (what stands in the playgrounds is settled first: the ground is painted to suit)
  const roads = new RoadIndex(md.roads);
  const vseed = Math.abs(Math.round(md.proj.lat0 * 1e4) * 11 ^ Math.round(md.proj.lon0 * 1e4) * 3);
  const venues = await steps(buildVenues(md, world, roads, vseed, regionAt(md.proj.lat0, md.proj.lon0).id));
  prof.mark('venues');
  const field = await steps(buildField(md, world, buildings.infos, roads, regionAt(md.proj.lat0, md.proj.lon0).id, vseed));
  prof.mark('airport');
  const gear = planPlay(md, world, roads, Math.abs(Math.round(md.proj.lat0 * 1e4) * 5 ^ Math.round(md.proj.lon0 * 1e4)));
  prof.mark('plan playgrounds');
  const art = new GroundArt(md, groundRoads, { cast: !opts.sunlit, sunDir: opts.sunDir, roofOf: (i) => buildings.infos[i].height, size: opts.texSize, cover });
  const tex = await art.paintAllAsync(pause);
  world.paint = art.small;
  dropSourceAfterUpload(tex);
  prof.mark('paint ground');
  const nearGround = new NearGround(art, opts.texSize >= 4096);
  await pause();
  progress(0.6, 'shaping the hills…');
  const ground = await steps(terrainMeshes(world, tex, nearGround, 8, quays.caps));
  group.add(ground.group);
  prof.mark('terrain mesh');
  group.add(dioramaEdge(world));
  prof.mark('edge');
  const ring = opts.ring ? sketchRing(world, opts.ring, buildings.infos, opts.sunDir) : null;
  if (ring) group.add(ring.mesh);
  prof.mark('sketch ring');
  let minY = Infinity;
  for (const v of terrain.hf.data) minY = Math.min(minY, v);
  group.add(cloudSea(minY - 160));
  await pause();
  progress(0.7, 'planting trees…');
  prof.mark('edge+clouds');
  // ground kept for the rides: no ramp, bench or can goes there (moving things pass through)
  for (const r of md.rides) { const R = rideRoom(r), s = new Oriented(r.x, r.z, 0, world.terrainAt(r.x, r.z), -R, R, -R, R, (u, v) => (u * u + v * v < R * R ? 1 : -Infinity), 'ride ground'); (s as Surface).soft = true; world.add(s); }
  const play = buildPlay(gear, world);
  group.add(play.group, venues.group, field.group);
  prof.mark('playgrounds');
  world.asking = 'trees';
  const props = await steps(buildProps(md, world, roads, groundRoads, B, opts.detail, clearOfField(md, clearOfRides(md, cover.treeOk))));
  world.asking = '';
  group.add(props.group);
  prof.mark('props');
  await pause();
  progress(0.8, 'building the skate spots…');
  const kit = await steps(buildSkateKit(md, world, buildings.infos, el, roads, B, opts.detail));
  group.add(kit.group);
  clearRamps(world);
  prof.mark('skate kit');
  await pause();
  const features = buildFeatures(md, world, buildings.infos, roads, BF, kit.pads, Math.round(md.proj.lat0 * 1e4) ^ Math.round(md.proj.lon0 * 1e4) * 31);
  const hseed = Math.abs(Math.round(md.proj.lat0 * 1e4) * 13 ^ Math.round(md.proj.lon0 * 1e4));
  const parks = buildParks(md, world, roads, kit.pads, Math.abs(Math.round(md.proj.lat0 * 1e4) ^ Math.round(md.proj.lon0 * 1e4) * 17));
  if (interiors) for (const r of interiors.rooms) if (r.pads) kit.pads.push(...r.pads); // (a mall's fountain)
  kit.pads.push(...venues.springs);
  kit.showPads();
  kit.pads.push(...play.pads, ...venues.pads); // (trampolines: they're their own look)
  group.add(features.group, parks.group);
  prof.mark('map features');
  await pause();
  // buildings' own grind edges stop where they meet a taller neighbour
  await steps(world.trimEdgesAtWalls());
  prof.mark('trim edges');
  const boards = buildBillboards(md, world, buildings.infos, roads, Math.round(md.proj.lat0 * 1e4));
  group.add(boards.group);
  prof.mark('billboards');
  await pause();
  const signs = await steps(buildSigns(md, world, buildings.infos, Math.round(md.proj.lon0 * 1e4), boards.rects));
  group.add(signs.group);
  prof.mark('shop signs');
  await pause();
  const scaffolds = buildScaffolds(md, world, buildings.infos, roads, B, Math.round(md.proj.lat0 * 1e4) ^ Math.round(md.proj.lon0 * 1e4), boards.rects);
  prof.mark('scaffolding');
  const street = buildStreetWorks(md, world, buildings.infos, roads, B, Math.round(md.proj.lat0 * 1e4) * 7 ^ Math.round(md.proj.lon0 * 1e4));
  prof.mark('street works');
  await pause();
  const banners = buildBanners(md, world, buildings.infos, roads, B, Math.round(md.proj.lat0 * 1e4) ^ 0x51);
  prof.mark('banners');
  // the way up: roofs joined high over the street, lifts up to them, and warm air to glide up in
  // (last of all, so what's placed before it, and the walls picked for paint, stay where they were)
  const high = buildHeights(md, world, buildings.infos, features, kit, roads, signs.hung, opts.detail, hseed);
  group.add(high.group);
  const falls = buildFalls(md, world, roads, opts.sunDir, hseed ^ 0x3a7e, opts.detail);
  group.add(falls.group);
  // (whatever now stands on a roof with a room under it stops at the roof)
  if (interiors) { interiors.propUp(world); group.add(interiors.group); }
  prof.mark('high route');
  await pause();
  for (const f of raiseFlags()) group.add(f);
  const smalls = new THREE.Group(), bigs = new THREE.Group();
  smalls.name = 'small'; bigs.name = 'big';
  await steps(B.build(smalls)); await steps(BF.build(bigs));
  group.add(smalls, bigs);
  prof.mark('batch merge');
  await pause();

  // spawn: a skate spot near the middle, else open ground near the centre
  let spawn = new THREE.Vector3();
  const near = kit.spots.slice().sort((a, b) => a.length() - b.length())[0];
  if (near && near.length() < 500) spawn.copy(near).add(new THREE.Vector3(0, 0, 11));
  if (!near || !openGround(world, spawn.x, spawn.z, 1)) {
    let found = false;
    for (let r = 0; r < 600 && !found; r += 6) for (let a = 0; a < 12 && !found; a++) {
      const x = Math.cos(a / 12 * Math.PI * 2) * r, z = Math.sin(a / 12 * Math.PI * 2) * r;
      // and not on a cliff: bare hills especially can start you on a steep face
      const g = (dx: number, dz: number) => world.groundAt(x + dx, z + dz);
      const slope = Math.max(Math.abs(g(3, 0) - g(-3, 0)), Math.abs(g(0, 3) - g(0, -3))) / 6;
      if (openGround(world, x, z, 1.5) && roads.clearance(x, z, true) > 1 && (slope < 0.2 || r > 400)) { spawn.set(x, 0, z); found = true; }
    }
  }
  spawn.y = world.groundAt(spawn.x, spawn.z);
  // the ways out of it, and a fence round the rest
  world.gates = gatesOf(md, world, opts.enter);
  if (!opts.ring) group.add(edgeFence(world, world.gates));
  prof.mark('spawn');
  const stats: Record<string, number> = {
    buildings: md.buildings.length, roads: md.roads.length, trees: props.trees, rails: world.allRails.length, ...kit.counts, ...features.counts, ...parks.counts, playgrounds: md.playgrounds.length, ...play.counts, ...venues.counts, ...field.counts, ...high.counts, interiors: interiors?.rooms.length ?? 0, signs: signs.count, blades: signs.blades, billboards: boards.count, screens: boards.screens, scaffolds: scaffolds.count, works: street.works, foodTrucks: street.foodTrucks, movers: street.movers, docks: street.docks, banners: banners.count, quays: quays.count, mendPromoted: mended.promoted + mended.railPromoted, mendJoined: mended.joined + mended.railJoined, crossings, overRoads,
  };
  // the beacons turn; everything else stays put
  freezeStatic(group, [...features.movers, ...parks.movers, ...play.movers, ...venues.movers, ...field.movers, ...high.movers, ...(interiors?.movers ?? [])]);
  const cull = new DistanceCull();
  for (const g of [buildings.group, quays.group, bigs, features.group, boards.group, signs.group, props.group, parks.big, play.big, venues.big, field.big, high.still]) cull.add(g, false);
  for (const g of group.children) if (g.name === 'terrain') cull.add(g, false);
  for (const g of [smalls, kit.group, parks.small, play.small, venues.small, field.small]) cull.add(g, true);
  cull.moved = ground.at;
  stats.culled = cull.count;
  if (opts.lean) stats.released = releaseAfterUpload(group);
  prof.mark('cull setup');
  progress(0.9, 'ready');
  const drift = new Drift(world, opts.carried ?? carriedAt(md, terrain.base + spawn.y), props.leafy, props.grassy, Math.abs(hseed));
  group.add(drift.group);
  return {
    md, world, group, drift, el, buildings, props, kit, features, parks, play, venues, field, high, falls, lifts: new Lifts(world, interiors?.lifts ?? []), roads, spawn, stats, near: nearGround, extras: [...street.where, ...banners.where], cull,
    update(dt, t, who) { props.update(dt, t); kit.update(dt, t); features.update(dt, t); parks.update(dt, t, who ?? null, cull.view); play.update(dt, who ?? null); venues.update(dt, who ?? null); field.update(dt, who ?? null); boards.update(t); high.update(dt); falls.update(dt); if (who) interiors?.update(who); interiors?.tick(dt); },
    setNight(k) { ring?.setNight(k); buildings.setNight(k); props.setNight(k); features.setNight(k); parks.setNight(k); play.setNight(k); venues.setNight(k); field.setNight(k); falls.setNight(k); signs.setNight(k); boards.setNight(k); drift.setNight(k); },
  };
}
