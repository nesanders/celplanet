import * as THREE from 'three';
import type { MapData } from '../../geo/mapdata';
import type { World } from '../collision';
import type { RoadIndex } from '../props';
import type { SpringPad } from '../skatekit';
import { Paint } from '../paint';
import { toon } from '../../render/toon';
import { Crew } from './crew';
import { Wire, areaOf, type Ctx } from './kit';
import { court, track } from './courts';
import { farms, type Plants } from './farm';
import { marina } from './marina';
import { pools } from './pools';
import { buildRuins } from './ruins';
import { buildFeats } from './feats';
import { Fleet } from './fleet';
import { buildSurf, type Surf } from './surf';
import { site } from './sites';
import { skatepark } from './skatepark';
import { dogs, graves, gym } from './yards';
import type { RegionId } from '../../geo/region';

// The places people go to do something: skateparks, courts, pools, building sites, outdoor gyms,
// dog parks, graveyards and marinas, each built inside the outline the map gives it. They go in
// before the ground is painted (it's marked out to suit) and before anything else is put down.

export interface Venues {
  crops: Plants; group: THREE.Group; big: THREE.Group; small: THREE.Group; movers: THREE.Object3D[]; fleet: Fleet; surf: Surf; springs: SpringPad[]; pads: SpringPad[]; counts: Record<string, number>;
  update(dt: number, who: THREE.Vector3 | null): void;
  setNight(k: number): void;
}

function meshTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!; g.strokeStyle = '#fff'; g.lineWidth = 2.6;
  for (let i = -64; i <= 128; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 64, 64); g.moveTo(i + 64, 0); g.lineTo(i, 64); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

/** bright water with a net of light over it */
function waterTex() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d')!; g.fillStyle = '#35c4ea'; g.fillRect(0, 0, S, S);
  const n = 7, at = (i: number, j: number) => { const a = ((i + n) % n) * 7.3 + ((j + n) % n) * 3.1; return [(i + 0.5 + Math.sin(a * 5.1) * 0.34) * (S / n), (j + 0.5 + Math.cos(a * 3.7) * 0.34) * (S / n)]; };
  for (const [w, col] of [[8, 'rgba(110,222,244,0.5)'], [2.2, 'rgba(225,252,255,0.75)']] as const) {
    g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round';
    for (let i = -1; i <= n; i++) for (let j = -1; j <= n; j++) for (const [di, dj] of [[1, 0], [0, 1]]) { const [x, y] = at(i, j), [p, q] = at(i + di, j + dj); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo((x + p) / 2 + dj * 14, (y + q) / 2 + di * 14, p, q); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function* buildVenues(md: MapData, world: World, roads: RoadIndex, seed: number, region: RegionId): Generator<void, Venues> {
  const c: Ctx = { md, world, roads, P: new Paint(300), D: new Paint(170), G: new Paint(300), F: new Paint(170), W: new Wire(), A: new Wire(), region, ink: (md.venueInk = []), pads: [], counts: {}, crew: new Crew(), fleet: new Fleet(world), springs: [], used: [] };
  // (a square built twice from the same map starts afresh)
  md.structures = md.structures.filter((s) => !s.made); md.pois = md.pois.filter((p) => !p.made);
  const seedOf = (v: MapData['venues'][number]) => Math.abs(seed ^ Math.round(v.outer[0] * 31 + v.outer[1] * 17));
  const each = (kind: string, f: (v: MapData['venues'][number], seed: number) => void, max: number) => md.venues.filter((v) => v.kind === kind).sort((a, b) => areaOf(b) - areaOf(a)).slice(0, max).forEach((v, i) => f(v, seedOf(v) + i));
  yield* buildRuins(c, seed);
  yield;
  yield* buildFeats(c, seed);
  yield;
  each('skatepark', (v, s) => skatepark(c, v, s), 8);
  each('track', (v) => track(c, v), 8);
  yield;
  each('court', (v, s) => court(c, v, s), 90);
  yield;
  pools(c, md.venues.filter((v) => v.kind === 'pool').sort((a, b) => areaOf(b) - areaOf(a)).slice(0, 30), seedOf);
  yield;
  each('site', (v, s) => site(c, v, s), 24);
  each('gym', (v, s) => gym(c, v, s), 16);
  each('dogs', (v, s) => dogs(c, v, s), 10);
  yield;
  each('graves', (v, s) => graves(c, v, s), 8);
  each('marina', (v, s) => marina(c, v, s), 6);
  yield;
  const crops = farms(c, md.venues.filter((v) => v.kind === 'farm').sort((a, b) => areaOf(b) - areaOf(a)).slice(0, 120), seedOf);

  yield;
  const group = new THREE.Group(), big = new THREE.Group(), small = new THREE.Group();
  group.name = 'venues'; big.name = 'venues far'; small.name = 'venues near';
  const mat = toon(0xffffff, { vertexColors: true });
  const lamp = new THREE.MeshBasicMaterial({ vertexColors: true });
  for (const m of c.P.build(mat)) big.add(m);
  for (const m of c.D.build(mat, true)) small.add(m);
  for (const m of c.G.build(lamp)) small.add(m);
  yield;
  const wire = toon(0xe4def0, { map: meshTex(), side: THREE.DoubleSide, detail: false });
  wire.alphaTest = 0.4;
  for (const m of c.W.build(wire)) small.add(m);
  const water = new THREE.MeshBasicMaterial({ map: waterTex() });
  for (const m of c.A.build(water)) { m.userData.detail = false; big.add(m); }
  c.crew.build(mat); c.fleet.build(mat);
  const surf = yield* buildSurf(md, world); if (surf.mesh) big.add(surf.mesh);
  const fine = mat.clone(), leafy = mat.clone();
  // (no depth from the fine ones, or every blade would be inked round)
  fine.side = THREE.DoubleSide; fine.depthWrite = false;
  leafy.side = THREE.DoubleSide;
  for (const m of c.F!.build(fine)) { m.userData.detail = true; small.add(m); }
  crops.build(leafy, fine);
  group.add(big, small, c.crew.group, c.fleet.group, crops.group);
  lamp.color.setScalar(0.72);
  let clock = 0;
  return {
    crops, group, big, small, movers: [...c.crew.movers, ...c.fleet.movers, ...crops.movers], fleet: c.fleet, surf, springs: c.springs, pads: c.pads, counts: c.counts,
    update(dt, who) { water.map!.offset.x = (water.map!.offset.x + dt * 0.02) % 1; water.map!.offset.y = Math.sin((clock += dt) * 0.5) * 0.05; c.crew.update(dt, who); crops.update(who); surf.update(dt); },
    setNight(k) { c.crew.setNight(k); surf.setNight(k); lamp.color.setScalar(0.72 + 0.9 * k); water.color.setRGB(1 - 0.5 * k, 1 - 0.38 * k, 1 - 0.15 * k); },
  };
}
