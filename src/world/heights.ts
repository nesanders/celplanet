import * as THREE from 'three';
import type { MapData } from '../geo/mapdata';
import type { World } from './collision';
import type { BuildingInfo } from './buildings';
import type { Features } from './mapfeatures';
import type { SkateKit } from './skatekit';
import type { RoadIndex } from './props';
import { Paint } from './paint';
import { buildHighRoute, garageWays, type HighRoute } from './highroute';
import { Hoists } from './hoists';
import { buildUpdrafts, type Updrafts } from './updrafts';
import { toon } from '../render/toon';

// What's up high and how you get there: the high route over the tall roofs, the lifts up to it, and
// the updrafts to glide up in.

export interface Heights {
  group: THREE.Group;
  /** what stands still (to be hidden past the view distance) */
  still: THREE.Group;
  route: HighRoute; hoists: Hoists; drafts: Updrafts;
  /** roofs there's a way up to without a power-up */
  reach: Set<BuildingInfo>;
  movers: THREE.Object3D[];
  counts: Record<string, number>;
  update(dt: number): void;
}

export function buildHeights(md: MapData, world: World, infos: BuildingInfo[], features: Features, kit: SkateKit, roads: RoadIndex, signs: { x: number; z: number }[], detail: number, seed: number): Heights {
  const group = new THREE.Group(), still = new THREE.Group();
  group.name = 'heights'; still.name = 'heights still';
  const P = new Paint(330), L = new Paint(420), mat = toon(0xffffff, { vertexColors: true, thin: true });
  const route = buildHighRoute(md, world, infos, P, L, detail, seed);
  const hoists = new Hoists(md, world, infos, route.groups, features.cranes, roads, P, L, signs, detail, seed);
  const lifted = hoists.list.map((h) => h.roof).filter((i): i is BuildingInfo => !!i);
  const drafts = buildUpdrafts(md, world, infos, [...route.groups.flat(), ...lifted], roads, kit.pads, P, detail, seed);
  // up through a garage, and on from its roof
  const garages = infos.filter((i) => i.garage), ways = garageWays(world, infos, route, P, L, md.half);
  // (what glows after dark: the wires and their lanterns, the arrows up the walls, the lifts' lamps)
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true });
  glow.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.a = 0.5;'); };
  glow.customProgramCacheKey = () => 'bulb';
  for (const m of [...P.build(mat), ...L.build(glow)]) still.add(m);
  hoists.finish(mat, glow);
  group.add(still, hoists.group);
  if (drafts.mesh) group.add(drafts.mesh);
  // a chain counts as reachable when a lift or an updraft serves one of its roofs; so do the roof lines
  const reach = new Set<BuildingInfo>([...lifted, ...garages, ...ways, ...infos.filter((i) => i.lobby)]), rings = new Set(kit.lines.roofs.map((r) => r.ring));
  for (const g of route.groups) if (g.some((i) => reach.has(i) || drafts.list.some((u) => u.y1 > i.top + 4 && Math.hypot(u.x - i.cx, u.z - i.cz) < 160))) for (const i of g) reach.add(i);
  for (const i of infos) if (rings.has(i.b.outer)) reach.add(i);
  const counts: Record<string, number> = {}, set = (k: string, n: number) => { if (n) counts[k] = n; };
  set('high route roofs', route.groups.flat().length); set('high wires', route.links.filter((l) => l.kind === 'wire').length); set('skybridges', route.links.filter((l) => l.kind === 'bridge').length);
  set('garage wires', ways.length); set('lifts', hoists.list.length); set('updrafts', drafts.list.length);
  return { group, still, route, hoists, drafts, reach, movers: hoists.movers, counts, update: (dt) => drafts.update(dt) };
}
