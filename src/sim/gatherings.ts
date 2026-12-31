import type { MapData } from '../geo/mapdata';
import type { RegionId } from '../geo/region';
import { pointInRing, lineLength } from '../geo/geom';
import type { World } from '../world/collision';
import { openGround, type RoadIndex } from '../world/props';
import type { DensityMap } from './density';
import type { Room } from '../world/interiors';
import type { Loop, Nav } from './indoors';
import type { Carry } from './outfits';

// Groups of people doing something together, in the places a city gathers: plazas, pedestrian
// streets and parks. What kind turns up depends on where on Earth you are: b-boy cyphers in New
// York and Tokyo, capoeira rodas in Brazil, a soapbox speaker in London, tai chi in a Chinese
// park at any hour, drum circles in West Africa and Salvador, bhangra in Delhi, and marches with
// placards wherever people have something to say. The crowd sim (crowd.ts) brings them to life.

export type GatherKind = 'cypher' | 'capoeira' | 'speech' | 'protest' | 'taichi' | 'drums' | 'dance'
  // everyday life (life.ts): who's out depends on the place, the weather and the hour
  | 'picnic' | 'beach' | 'yard' | 'pickup' | 'cafe' | 'yoga' | 'busstop' | 'chess' | 'market' | 'fishing'
  // everyone in a room (indoors.ts)
  | 'indoor';
export type Role = 'clap' | 'bboy' | 'capo' | 'speaker' | 'listener' | 'marcher' | 'sign' | 'taichi' | 'drummer' | 'dancer'
  | 'sitter' | 'lounger' | 'swimmer' | 'kid' | 'parent' | 'baller' | 'diner' | 'yogi' | 'queuer' | 'player' | 'kibitz' | 'vendor' | 'browser' | 'angler'
  | 'passer' | 'clerk' | 'gazer' | 'leaner';

/** how a member is dressed, when the part calls for it */
export type Look = 'swim' | 'sport' | 'kid' | 'apron';

export interface Slot {
  role: Role; x: number; z: number; yaw: number; y: number;
  /** marchers: offset along the route */ s?: number; lat?: number;
  /** which variation of the part (sitting cross-legged or lying back, …) */
  v?: number;
  look?: Look;
  /** what's in their hands */
  carry?: Carry;
  /** a round walk, joined s seconds in and kept lat m to one side */
  loop?: Loop;
  /** how far a browser drifts either way (1.8 m if not said) */
  reach?: number;
}

/** a thing that belongs to a scene: a picnic blanket, a parasol, a café table */
export type PropKind = 'blanket' | 'basket' | 'towel' | 'parasol' | 'cooler' | 'table' | 'stool' | 'mat' | 'chess' | 'toy' | 'stall' | 'bucket';
export interface GProp { kind: PropKind; x: number; y: number; z: number; yaw: number; c: number }

export interface Gathering {
  kind: GatherKind;
  x: number; z: number; y: number;
  /** ring radius (or the march's width) */
  r: number;
  slots: Slot[];
  /** marches: the route walked up and down (x, z pairs) */
  route?: number[];
  routeLen?: number;
  /** everyday scenes: no cheering, and a few things set out */
  life?: boolean;
  /** the room they're in: out only while that's drawn */
  room?: Room;
  /** and its floor, for finding their way about */
  nav?: Nav;
  /** on a garage's roof, in the open */
  roof?: boolean;
  props?: GProp[];
  /** a ball in play: basketball or football */
  ball?: 'basket' | 'soccer';
  /** the middle of each hoop */
  hoops?: [number, number, number][];
}

type BigKind = 'cypher' | 'capoeira' | 'speech' | 'protest' | 'taichi' | 'drums' | 'dance';
const W: Record<BigKind, Partial<Record<RegionId, number>> & { _: number }> = {
  cypher: { na: 3, eu: 2, uk: 2, japan: 2.5, east_asia: 2, latam: 1, oceania: 1, nordic: 1, _: 0.8 },
  capoeira: { latam: 3, eu: 0.4, _: 0.15 },
  speech: { uk: 3.5, na: 1.5, eu: 1.5, nordic: 1, south_asia: 1.5, africa: 1.2, oceania: 1, _: 0.8 },
  protest: { eu: 2, med: 2, latam: 2, na: 1.5, uk: 1.5, mena: 1, africa: 1, south_asia: 1, east_asia: 0.4, _: 1 },
  taichi: { east_asia: 4, japan: 2, se_asia: 2, _: 0.2 },
  drums: { africa: 4, latam: 2.5, med: 1, mena: 1, na: 0.6, _: 0.5 },
  dance: { south_asia: 4, africa: 1.5, se_asia: 1, mena: 1, latam: 1, _: 0.4 },
};

/** a test for an open, flat, dry disc clear of traffic */
export function openDisc(md: MapData, world: World, roads: RoadIndex | undefined, kerb = 1.5) {
  const edge = md.half - 15;
  const clear = (x: number, z: number, r: number) => {
    if (Math.abs(x) > edge || Math.abs(z) > edge || !openGround(world, x, z, 0.4)) return false;
    const y0 = world.groundAt(x, z);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (!openGround(world, px, pz, 0.3) || Math.abs(world.groundAt(px, pz) - y0) > 0.7) return false;
      if (roads && roads.clearance(px, pz, true) < kerb) return false;
    }
    return true;
  };
  return (x: number, z: number, r: number) => { world.asking = 'games'; const ok = clear(x, z, r); world.asking = ''; return ok; };
}

export function planGatherings(md: MapData, world: World, roads: RoadIndex | undefined, dens: DensityMap, region: RegionId, rnd: () => number, near?: { x: number; z: number }): Gathering[] {
  const open = openDisc(md, world, roads);
  type Cand = { x: number; z: number; w: number; park: boolean; route?: number[] };
  const cands: Cand[] = [];
  for (const a of md.areas) {
    if (a.kind !== 'plaza' && a.kind !== 'park') continue;
    let cx = 0, cz = 0;
    const n = a.outer.length / 2;
    for (let i = 0; i < n; i++) { cx += a.outer[i * 2]; cz += a.outer[i * 2 + 1]; }
    cx /= n; cz /= n;
    if (!pointInRing(cx, cz, a.outer)) continue;
    cands.push({ x: cx, z: cz, w: a.kind === 'plaza' ? 3 : 1.2, park: a.kind === 'park' });
  }
  for (const r of md.roads) {
    if (r.cls !== 'pedestrian' || r.bridge || lineLength(r.pts) < 30) continue;
    const k = Math.floor(r.pts.length / 4) * 2;
    cands.push({ x: r.pts[k], z: r.pts[k + 1], w: 2.5, park: false, route: r.pts });
  }
  // busier squares get more going on
  const want = Math.round(Math.min(6, Math.max(2, 1.5 + dens.urban * 1.5)));
  const out: Gathering[] = [];
  const kinds = Object.keys(W) as BigKind[];
  const pickKind = (park: boolean, hasRoute: boolean) => {
    let tot = 0;
    const ws = kinds.map((k) => {
      let w = W[k][region] ?? W[k]._;
      if (k === 'taichi') w *= park ? 2 : 0.5;
      if (k === 'protest') w *= hasRoute ? 1.6 : 0.8;
      w *= Math.pow(0.2, out.filter((g) => g.kind === k).length); // variety
      tot += w; return w;
    });
    let r = rnd() * tot;
    for (let i = 0; i < kinds.length; i++) { r -= ws[i]; if (r <= 0) return kinds[i]; }
    return kinds[0];
  };
  // the first one close to where the skater starts, the rest weighted at random
  const order = cands.slice();
  if (near) order.sort((a, b) => Math.hypot(a.x - near.x, a.z - near.z) - Math.hypot(b.x - near.x, b.z - near.z));
  for (let tries = 0; tries < 60 && out.length < want && order.length; tries++) {
    let c: Cand;
    if (tries === 0 && near) c = order.shift()!;
    else {
      const tot = order.reduce((s, o) => s + o.w, 0);
      let r = rnd() * tot, i = 0;
      for (; i < order.length - 1; i++) { r -= order[i].w; if (r <= 0) break; }
      c = order.splice(i, 1)[0];
    }
    if (out.some((g) => Math.hypot(g.x - c.x, g.z - c.z) < 110)) continue;
    const kind = pickKind(c.park, !!c.route);
    const r = kind === 'speech' ? 6 : kind === 'protest' ? 5 : kind === 'taichi' ? 6 : 4.2;
    // nudge around the spot until there's room
    let x = c.x, z = c.z;
    const clear = () => open(x, z, r) && (!near || Math.hypot(x - near.x, z - near.z) > r + 4);
    let ok = clear();
    for (let k = 0; k < 10 && !ok; k++) { const a = rnd() * Math.PI * 2, d = 4 + rnd() * 14; x = c.x + Math.cos(a) * d; z = c.z + Math.sin(a) * d; ok = clear(); }
    if (!ok) continue;
    out.push(layout(kind, x, z, world.groundAt(x, z), r, rnd, c.route));
  }
  return out;
}

function layout(kind: GatherKind, x: number, z: number, y: number, r: number, rnd: () => number, route?: number[]): Gathering {
  const g: Gathering = { kind, x, z, y, r, slots: [] };
  const face = (sx: number, sz: number) => Math.atan2(x - sx, z - sz);
  const ring = (role: Role, n: number, rr: number, from = 0, span = Math.PI * 2) => {
    for (let i = 0; i < n; i++) {
      const a = from + (span * (i + 0.5)) / n + (rnd() - 0.5) * 0.25, d = rr + (rnd() - 0.5) * 0.7;
      const sx = x + Math.sin(a) * d, sz = z + Math.cos(a) * d;
      g.slots.push({ role, x: sx, z: sz, y, yaw: face(sx, sz) });
    }
  };
  const ang = rnd() * Math.PI * 2;
  switch (kind) {
    case 'cypher':
      for (let i = 0; i < 2 + Math.floor(rnd() * 2); i++) g.slots.push({ role: 'bboy', x, z, y, yaw: rnd() * 6.28 });
      ring('clap', 9 + Math.floor(rnd() * 6), 3.4);
      break;
    case 'capoeira':
      g.slots.push({ role: 'capo', x, z, y, yaw: 0 }, { role: 'capo', x, z, y, yaw: Math.PI });
      ring('clap', 9 + Math.floor(rnd() * 5), 3.1);
      break;
    case 'speech': {
      g.slots.push({ role: 'speaker', x, z, y, yaw: ang });
      // the audience fans out in front of the speaker
      const n = 9 + Math.floor(rnd() * 9);
      for (let i = 0; i < n; i++) {
        const a = ang + (rnd() - 0.5) * 1.9, d = 2.6 + rnd() * 3.4;
        const sx = x + Math.sin(a) * d, sz = z + Math.cos(a) * d;
        g.slots.push({ role: 'listener', x: sx, z: sz, y, yaw: face(sx, sz) });
      }
      break;
    }
    case 'protest': {
      // rows of three or four marching up and down a pedestrian street (or round the plaza)
      if (route && lineLength(route) >= 30) { g.route = route; g.routeLen = lineLength(route); }
      const n = 12 + Math.floor(rnd() * 12), per = 3 + Math.floor(rnd() * 2);
      for (let i = 0; i < n; i++) {
        const row = Math.floor(i / per), col = i % per;
        g.slots.push({ role: rnd() < 0.55 ? 'sign' : 'marcher', x, z, y, yaw: 0, s: -row * 1.3 + (rnd() - 0.5) * 0.3, lat: (col - (per - 1) / 2) * 1.0 + (rnd() - 0.5) * 0.2 });
      }
      break;
    }
    case 'taichi': {
      const cols = 3 + Math.floor(rnd() * 2), rows = 2 + Math.floor(rnd() * 2);
      const cx = Math.cos(ang), sx = Math.sin(ang);
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        const u = (i - (cols - 1) / 2) * 1.9, v = (j - (rows - 1) / 2) * 1.9;
        g.slots.push({ role: 'taichi', x: x + u * cx + v * sx, z: z - u * sx + v * cx, y, yaw: ang });
      }
      break;
    }
    case 'drums':
      ring('drummer', 3 + Math.floor(rnd() * 3), 1.7, ang - 1.1, 2.2);
      for (let i = 0; i < 2 + Math.floor(rnd() * 2); i++) g.slots.push({ role: 'dancer', x: x + (rnd() - 0.5) * 1.6, z: z + (rnd() - 0.5) * 1.6, y, yaw: rnd() * 6.28 });
      ring('clap', 7 + Math.floor(rnd() * 5), 3.8);
      break;
    case 'dance':
      for (let i = 0; i < 5 + Math.floor(rnd() * 4); i++) {
        const a = rnd() * 6.28, d = rnd() * 2.2, sx = x + Math.sin(a) * d, sz = z + Math.cos(a) * d;
        g.slots.push({ role: 'dancer', x: sx, z: sz, y, yaw: rnd() * 6.28 });
      }
      ring('clap', 6 + Math.floor(rnd() * 5), 3.9);
      break;
  }
  return g;
}
