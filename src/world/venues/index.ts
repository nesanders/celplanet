import * as THREE from 'three';
import type { MapData } from '../../geo/mapdata';
import type { World } from '../collision';
import type { RoadIndex } from '../props';
import type { SpringPad } from '../skatekit';
import { Paint } from '../paint';
import { toon } from '../../render/toon';
import { Crew } from './crew';
import { Wire, areaOf, type Ctx } from './kit';
import { skatepark } from './skatepark';

// The places people go to do something: skateparks, courts, pools, building sites, outdoor gyms,
// dog parks, graveyards and marinas, each built inside the outline the map gives it. They go in
// before the ground is painted (it's marked out to suit) and before anything else is put down.

export interface Venues {
  group: THREE.Group; big: THREE.Group; small: THREE.Group; movers: THREE.Object3D[]; pads: SpringPad[]; counts: Record<string, number>;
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

export function buildVenues(md: MapData, world: World, roads: RoadIndex, seed: number): Venues {
  const c: Ctx = { md, world, roads, P: new Paint(200), D: new Paint(130), G: new Paint(200), W: new Wire(), ink: (md.venueInk = []), pads: [], counts: {}, crew: new Crew(), used: [] };
  const each = (kind: string, f: (v: MapData['venues'][number], seed: number) => void, max: number) => md.venues.filter((v) => v.kind === kind).sort((a, b) => areaOf(b) - areaOf(a)).slice(0, max).forEach((v, i) => f(v, (seed ^ Math.round(v.outer[0] * 31 + v.outer[1] * 17)) + i));
  each('skatepark', (v, s) => skatepark(c, v, s), 8);

  const group = new THREE.Group(), big = new THREE.Group(), small = new THREE.Group();
  group.name = 'venues'; big.name = 'venues far'; small.name = 'venues near';
  const mat = toon(0xffffff, { vertexColors: true });
  const lamp = new THREE.MeshBasicMaterial({ vertexColors: true });
  for (const m of c.P.build(mat)) big.add(m);
  for (const m of c.D.build(mat, true)) small.add(m);
  for (const m of c.G.build(lamp)) big.add(m);
  const wire = toon(0xe4def0, { map: meshTex(), side: THREE.DoubleSide, detail: false });
  wire.alphaTest = 0.4;
  for (const m of c.W.build(wire)) small.add(m);
  c.crew.build(mat);
  group.add(big, small, c.crew.group);
  lamp.color.setScalar(0.72);
  return {
    group, big, small, movers: c.crew.movers, pads: c.pads, counts: c.counts,
    update(dt, who) { c.crew.update(dt, who); },
    setNight(k) { c.crew.setNight(k); lamp.color.setScalar(0.72 + 0.9 * k); },
  };
}
