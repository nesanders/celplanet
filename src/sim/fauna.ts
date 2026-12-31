import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/math';
import { View } from '../render/view';
import { uploadUsed } from '../render/instdirty';
import { hasField, zone } from '../geo/aero';
import type { MapData, Area, AreaKind } from '../geo/mapdata';
import { pointInRing, ringArea, bounds } from '../geo/geom';
import type { World } from '../world/collision';
import type { Actor, Session } from '../game/session';
import { REGIONS, type Region, type RegionId } from '../geo/region';
import { toon } from '../render/toon';
import { bake, box, sphere as sphereHi, type Part } from './meshes';

/** how round the animals are: 1 = the segment counts written below; set while a shape is being built */
let detail = 1;
const sphere = (r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, seg = 10) =>
  sphereHi(r, x, y, z, sx, sy, sz, Math.max(5, Math.round(seg * detail)));
/** sides of a leg, neck, tail or beak: never fewer than written, they're few enough already */
const sides = (n: number) => Math.round(n * Math.max(1, detail));

// Wildlife in the parks, woods, fields, beaches and ponds: whatever lives around there (squirrels
// and geese in Boston, sika deer in Nara, kangaroos outside Canberra, cows in a Delhi park).
// Groups are scattered through the mapped green and blue areas at a moderate density. They
// graze, peck and wander; skate at them and they scatter: birds take off and land somewhere
// else, ducks paddle off, deer bound away, dogs give chase for a bit.

type Body = 'quad' | 'bird';
type Behave = 'shy' | 'placid' | 'chase';

interface Spec {
  id: string; body: Body;
  habitat: AreaKind[];
  group: [number, number];
  walk: number; run: number;
  /** how close the skater gets before it reacts */
  flee: number;
  behave?: Behave;
  /** paddles on water areas */
  swims?: boolean;
  /** how deep it sits when swimming */
  sink?: number;
  /** birds that fly when scared (chickens run) */
  flies?: boolean;
  /** bounds along instead of walking */
  hop?: boolean;
  /** how common, relative to the others that fit (default 1) */
  w?: number;
  /** only ever in a zoo */
  zoo?: boolean;
  /** lives along the edge of the sea: how far down the beach it keeps (0 the back of it, 0.5 the water's edge), how many of them to a hundred metres and at most, and only this far from the equator */
  shore?: { from: number; to: number; per: number; most: number; lat?: number };
  /** stays where it is */
  fixed?: boolean;
  /** livestock: only on farmland or a big open field, not in a town park */
  pasture?: boolean;
  geo: () => { body: THREE.BufferGeometry; limb: THREE.BufferGeometry; mounts: number[][] };
}

// ---- geometry -----------------------------------------------------------------

interface QuadOpts {
  L: number; R: number; leg: number;
  neck?: number; tilt?: number; head: number; snout?: number;
  tail?: 'thin' | 'bushy' | 'long' | 'short' | 'none' | 'roo' | 'trail' | 'drop';
  ears?: 'up' | 'floppy' | 'round' | 'long' | 'none';
  horns?: 'antler' | 'palm' | 'horns' | 'curl';
  hump?: boolean; wool?: boolean; spots?: boolean; patches?: boolean; upright?: boolean; /** an elephant's; a lion's; a zebra's */ trunk?: boolean; mane?: number; /** a panda's */ legC?: number; stripes?: number;
  c: number; belly?: number; face?: number; dark?: number; tailC?: number;
}

const EYE = 0x14082b, HOOF = 0x2a2030;

/** a tapered cylinder in the animal's middle plane from (y0, z0) up to (y1, z1) */
function strut(top: number, base: number, y0: number, z0: number, y1: number, z1: number, n: number) {
  const len = Math.hypot(y1 - y0, z1 - z0);
  return new THREE.CylinderGeometry(top, base, len, sides(n)).rotateX(Math.atan2(z1 - z0, y1 - y0)).translate(0, (y0 + y1) / 2, (z0 + z1) / 2);
}

/** A cartoon four-legger: egg body, neck, round head with a snout, ears, tail; legs separate. */
function quad(o: QuadOpts) {
  const { L, R, leg } = o;
  const P: Part[] = [];
  const add = (g: THREE.BufferGeometry, c: number) => P.push({ g, c, paint: false });
  const by = leg + R * 0.75;
  add(sphere(R, 0, by, 0, 1, 0.95, L / (2 * R), 12), o.c);
  if (o.belly !== undefined) add(sphere(R * 0.82, 0, by - R * 0.3, 0, 1, 0.7, (L / (2 * R)) * 0.85, 10), o.belly);
  if (o.wool) for (let i = 0; i < 9; i++) add(sphere(R * 0.5, ((i % 3) - 1) * R * 0.5, by + R * 0.45 - (i % 2) * 0.1 * R, (Math.floor(i / 3) - 1) * L * 0.28, 1, 1, 1, 7), o.c);
  if (o.hump) add(sphere(R * 0.6, 0, by + R * 0.8, -L * 0.05, 1, 1, 1.3), o.c);
  // markings sit on the skin of the egg, wherever that is at their height and distance along
  const skin = (y: number, z: number) => R * Math.sqrt(Math.max(0, 1 - (y / (R * 0.95)) ** 2 - (z / (L / 2)) ** 2));
  if (o.spots) for (let i = 0; i < 10; i++) {
    const y = R * (0.1 + (i % 3) * 0.2), z = (i / 10 - 0.45) * L * 0.7;
    add(sphere(R * 0.09, (i % 2 ? 1 : -1) * skin(y, z), by + y, z, 0.4, 1, 1, 5), 0xfaf6ea);
  }
  if (o.patches) for (let i = 0; i < 6; i++) {
    const y = R * (0.05 + 0.2 * (i % 3)), z = ((i >> 1) - 1) * L * 0.27 + (i % 2) * L * 0.07;
    add(sphere(R * (0.4 - (i % 3) * 0.06), (i % 2 ? 1 : -1) * skin(y, z) * 0.88, by + y, z, 0.55, 1, 1.3, 8), 0x2a2838);
  }
  if (o.stripes !== undefined) for (let i = 0; i < 14; i++) {
    const z = ((i >> 1) / 6 - 0.5) * L * 0.78, sx = i % 2 ? 1 : -1;
    for (const y of [R * 0.55, R * 0.1, -R * 0.3]) add(sphere(R * 0.2, sx * skin(y, z) * 0.97, by + y, z + (y > 0 ? 0 : L * 0.015), 0.22, 1.35, 0.3, 5), o.stripes);
  }
  // neck and head
  const neck = o.neck ?? R * 0.4, tilt = o.tilt ?? 0.7;
  const nx = L * 0.42, ny = by + R * 0.35;
  const hz = nx + Math.sin(tilt) * neck, hy = ny + Math.cos(tilt) * neck;
  if (neck > R * 0.45) {
    // from well inside the chest, so its cut end never shows
    const g = strut(o.head * 0.55, R * 0.45, by + R * 0.05, L * 0.25, hy, hz, 8);
    add(g, o.c);
  }
  const hc = o.face ?? o.c, h = o.head;
  add(sphere(h, 0, hy, hz, 0.9, 0.9, 1.05), hc);
  if (o.mane !== undefined) for (let i = 0; i < 11; i++) { const a = (i / 11) * Math.PI * 2; add(sphere(h * 0.62, Math.cos(a) * h * 0.95, hy + Math.sin(a) * h * 0.95, hz - h * 0.35, 1, 1, 0.8, 7), o.mane); }
  if (o.trunk) {
    const p = [[hy - h * 0.2, hz + h * 0.8, 0.36], [hy - h * 1.0, hz + h * 1.35, 0.27], [hy - h * 2.1, hz + h * 1.4, 0.2], [hy - h * 2.8, hz + h * 1.75, 0.14]];
    for (let i = 0; i < 3; i++) add(strut(h * p[i][2], h * p[i + 1][2], p[i + 1][0], p[i + 1][1], p[i][0], p[i][1], 7), o.c);
    for (const sx of [-1, 1]) { add(sphere(h * 0.85, sx * h * 1.25, hy + h * 0.1, hz - h * 0.35, 0.95, 1.15, 0.22, 9), o.dark ?? o.c); add(new THREE.ConeGeometry(h * 0.12, h * 1.3, sides(6)).rotateX(2.1).translate(sx * h * 0.45, hy - h * 0.6, hz + h * 1.2), 0xfff4e0); }
  }
  if (o.legC !== undefined) { add(sphere(R * 1.02, 0, by, L * 0.24, 1, 0.97, 0.5, 12), o.legC); for (const sx of [-1, 1]) add(sphere(h * 0.32, sx * h * 0.5, hy + h * 0.22, hz + h * 0.42, 1, 1.25, 0.6, 7), o.legC); }
  const sn = o.snout ?? h * 0.8;
  add(sphere(h * 0.6, 0, hy - h * 0.25, hz + sn * 0.8, 0.85, 0.75, sn / (h * 0.6)), hc);
  add(sphere(h * 0.18, 0, hy - h * 0.1, hz + sn * 1.55, 1, 0.8, 0.6, 6), o.dark ?? EYE); // nose
  for (const sx of [-1, 1]) {
    add(sphere(h * 0.2, sx * h * 0.58, hy + h * 0.25, hz + h * 0.5, 1, 1.2, 0.6, 6), 0xffffff);
    add(sphere(h * 0.12, sx * h * 0.66, hy + h * 0.25, hz + h * 0.58, 1, 1.2, 0.6, 6), EYE);
    const ex = sx * h * 0.55, ey = hy + h * 0.75, ez = hz - h * 0.15;
    if (o.ears === 'up') add(new THREE.ConeGeometry(h * 0.32, h * 0.8, sides(4)).translate(ex, ey + h * 0.2, ez), o.dark ?? o.c);
    else if (o.ears === 'long') add(sphere(h * 0.22, ex * 0.6, ey + h * 0.9, ez, 0.8, 4, 0.5, 6), o.c);
    else if (o.ears === 'floppy') add(sphere(h * 0.3, sx * h * 0.95, hy + h * 0.1, ez, 0.4, 1.4, 0.8, 6), o.dark ?? o.c);
    else if (o.ears === 'round') add(sphere(h * 0.24, ex * 1.1, ey - h * 0.1, ez, 1, 1, 0.5, 6), o.dark ?? o.c);
    if (o.horns === 'horns') add(new THREE.ConeGeometry(h * 0.14, h * 0.9, sides(6)).rotateZ(-sx * 0.9).translate(sx * h * 0.85, hy + h * 0.75, hz - h * 0.1), 0xf2ead8);
    if (o.horns === 'curl') add(new THREE.TorusGeometry(h * 0.35, h * 0.1, 5, 10, Math.PI * 1.3).rotateY(Math.PI / 2).translate(sx * h * 0.55, hy + h * 0.7, hz - h * 0.3), o.dark ?? 0x6a5a48);
    if (o.horns === 'antler') {
      const ax = sx * h * 0.4, ay = hy + h * 0.8;
      add(new THREE.CylinderGeometry(0.02, 0.03, h * 2.2, sides(5)).translate(0, h * 1.1, 0).rotateZ(-sx * 0.45).translate(ax, ay, hz - h * 0.2), 0xe8dcc0);
      for (let k = 1; k <= 2; k++) add(new THREE.CylinderGeometry(0.015, 0.02, h * 0.8, sides(4)).translate(0, h * 0.4, 0).rotateX(0.6).translate(ax + sx * h * 0.42 * k, ay + h * 0.8 * k, hz - h * 0.2), 0xe8dcc0);
    }
    if (o.horns === 'palm') add(box(h * 1.6, 0.06, h * 0.9, sx * h * 1.3, hy + h * 1.0, hz - h * 0.2).rotateZ(0), 0xd8c8a0);
  }
  // tail
  const tz = -L * 0.5, ty = by + R * 0.3;
  if (o.tail === 'thin') add(new THREE.CylinderGeometry(R * 0.06, R * 0.12, Math.min(L * 0.4, 0.5), sides(5)).translate(0, Math.min(L * 0.2, 0.25), 0).rotateX(R > 0.3 ? -2.75 : -2.3).translate(0, ty, tz), o.c);
  else if (o.tail === 'long') add(new THREE.CylinderGeometry(R * 0.08, R * 0.14, L * 0.9, sides(6)).translate(0, L * 0.45, 0).rotateX(-0.5).translate(0, ty, tz), o.c);
  // a lizard's runs on from its body and droops to the ground; a horse's hangs
  else if (o.tail === 'trail') add(new THREE.CylinderGeometry(R * 0.08, R * 0.5, L * 0.9, sides(7)).translate(0, L * 0.45, 0).rotateX(-Math.PI / 2 - Math.atan2(by - R * 0.2, L * 0.9)).translate(0, by, tz + L * 0.12), o.c);
  else if (o.tail === 'drop') add(sphere(R * 0.24, 0, ty - R * 0.75, tz - R * 0.12, 0.8, 4.2, 1, 8), o.dark ?? o.c);
  else if (o.tail === 'bushy') add(sphere(R * 0.9, 0, ty + R * 1.1, tz - R * 0.3, 0.7, 1.7, 0.8), o.tailC ?? o.c);
  else if (o.tail === 'short') add(sphere(R * 0.25, 0, ty, tz - R * 0.1, 1, 1, 1, 6), o.belly ?? o.c);
  else if (o.tail === 'roo') add(new THREE.CylinderGeometry(R * 0.12, R * 0.4, L * 1.1, sides(7)).translate(0, L * 0.55, 0).rotateX(-2.0).translate(0, by - R * 0.4, tz + R * 0.2), o.c);
  let body = bake(P);
  // upright animals (kangaroos) lean back on their haunches
  if (o.upright) body = body.translate(0, -leg, 0).rotateX(-0.75).translate(0, leg + R * 0.2, -L * 0.15);
  // one leg, hinged where it leaves the body, with a rounded thigh reaching up into the egg's curve
  const lr = Math.max(0.018, R * (R > 0.3 ? 0.27 : 0.2));
  const thigh = R * 0.5;
  const limb = bake([
    { g: new THREE.CylinderGeometry(lr * 0.95, lr * 0.65, leg + thigh * 0.4, sides(6), 1, true).translate(0, (thigh * 0.4 - leg) / 2, 0), c: (o.legC ?? o.c), paint: false },
    { g: sphere(lr * 1.12, 0, thigh * 0.35, 0, 0.9, (thigh * 0.8) / (lr * 1.12), 1.15, 8), c: (o.legC ?? o.c), paint: false },
    { g: new THREE.CylinderGeometry(lr * 0.75, lr * 0.85, Math.min(0.08, leg * 0.2), sides(6)).translate(0, -leg + Math.min(0.04, leg * 0.1), 0.01), c: o.dark ?? HOOF, paint: false },
  ]);
  const mx = R * 0.55, mz = L * 0.32;
  const mounts = o.upright
    ? [[-mx, leg, -L * 0.2, 1], [mx, leg, -L * 0.2, 1], [-mx * 0.7, leg + R * 1.3, L * 0.05, 0.5], [mx * 0.7, leg + R * 1.3, L * 0.05, 0.5]]
    : [[-mx, leg, mz, 1], [mx, leg, mz, 1], [-mx, leg, -mz, 1], [mx, leg, -mz, 1]];
  return { body, limb, mounts };
}

interface BirdOpts {
  s: number; c: number; wing?: number; head?: number; beak?: number; neck?: number; legs?: number;
  long?: boolean; crest?: number; comb?: boolean; tail?: number; belly?: number; curve?: boolean;
}

/** A round little bird at scale 1 (a pigeon); wings are separate so they can fold and flap. */
function bird(o: BirdOpts) {
  const s = o.s, P: Part[] = [];
  const add = (g: THREE.BufferGeometry, c: number) => P.push({ g: g.scale(s, s, s), c, paint: false });
  const leg = o.legs ?? 0.06, by = leg + 0.1;
  add(sphere(0.11, 0, by, 0, 1, 0.95, 1.45, 10), o.c);
  if (o.belly !== undefined) add(sphere(0.092, 0, by - 0.04, 0.03, 1, 0.85, 1.4, 10), o.belly);
  add(box(0.12, 0.03, 0.16, 0, by + 0.02, -0.19).rotateX(0.35), o.tail ?? o.wing ?? o.c);
  const nk = o.neck ?? 0.04;
  const hy = by + 0.08 + nk, hz = 0.12 + (nk > 0.1 ? 0.05 : 0);
  if (nk > 0.06) add(strut(0.03, 0.045, by, 0.07, hy, hz - 0.01, 6), o.c);
  add(sphere(0.065, 0, hy, hz, 1, 1, 1.1, 8), o.head ?? o.c);
  const bl = o.curve ? 0.16 : o.long ? 0.1 : 0.05;
  const beak = new THREE.ConeGeometry(0.022, bl, sides(5)).rotateX(Math.PI / 2 + (o.curve ? 0.5 : 0.1)).translate(0, hy - 0.01 - (o.curve ? bl * 0.2 : 0), hz + 0.05 + bl / 2);
  add(beak, o.beak ?? 0x2a2838);
  for (const sx of [-1, 1]) {
    add(sphere(0.018, sx * 0.05, hy + 0.015, hz + 0.03, 1, 1, 1, 5), 0xffffff);
    add(sphere(0.011, sx * 0.058, hy + 0.017, hz + 0.036, 1, 1, 1, 5), EYE);
    add(new THREE.CylinderGeometry(0.008, 0.008, leg + 0.02, sides(4)).translate(sx * 0.035, leg / 2, 0), o.beak && o.long ? o.beak : 0xff8a6a);
  }
  if (o.crest !== undefined) add(new THREE.ConeGeometry(0.03, 0.1, sides(4)).rotateX(-0.5).translate(0, hy + 0.08, hz - 0.03), o.crest);
  if (o.comb) add(box(0.015, 0.05, 0.07, 0, hy + 0.06, hz), 0xe0202a);
  const body = bake(P);
  // a wing: span along +x from the shoulder, chord along z, rounded tip
  const W: Part[] = [{ g: sphere(0.12, 0.12, 0, -0.02, 1, 0.12, 0.55, 8).scale(s, s, s), c: o.wing ?? o.c, paint: false }];
  const limb = bake(W);
  const mounts = [[-0.07 * s, by * s + 0.04 * s, 0.02 * s, -1], [0.07 * s, by * s + 0.04 * s, 0.02 * s, 1]];
  return { body, limb, mounts };
}

// ---- species ---------------------------------------------------------------

const PARK: AreaKind[] = ['park', 'grass'];
const SPECIES: Record<string, Spec> = {
  pigeon: { id: 'pigeon', w: 1.4, body: 'bird', habitat: ['park', 'grass', 'plaza'], group: [4, 9], walk: 0.5, run: 1.5, flee: 7, flies: true, geo: () => bird({ s: 1, c: 0x9aa0b8, wing: 0x8a90a8, head: 0x5a6a8a, tail: 0x4a4e66, beak: 0x3a3848 }) },
  crow: { id: 'crow', body: 'bird', habitat: ['park', 'grass', 'wood', 'plaza'], group: [1, 3], walk: 0.6, run: 2, flee: 6, flies: true, geo: () => bird({ s: 1.35, c: 0x2a2838, beak: 0x302a5c }) },
  magpie: { id: 'magpie', body: 'bird', habitat: PARK, group: [1, 3], walk: 0.6, run: 2, flee: 6, flies: true, geo: () => bird({ s: 1.3, c: 0x302a5c, belly: 0xfaf8ff, wing: 0x2a2838, beak: 0x302a5c }) },
  gull: { id: 'gull', shore: { from: 0.08, to: 0.48, per: 2.6, most: 30 }, sink: 0.12, body: 'bird', habitat: ['water', 'sand', 'plaza', 'grass'], group: [2, 6], walk: 0.6, run: 2, flee: 7, flies: true, swims: true, geo: () => bird({ s: 1.55, c: 0xfaf8ff, wing: 0xb8c0d4, tail: 0x3a3848, beak: 0xffc23a, long: true }) },
  duck: { id: 'duck', sink: 0.13, body: 'bird', habitat: ['water', 'park', 'wetland'], group: [2, 6], walk: 0.4, run: 1.6, flee: 6, flies: true, swims: true, geo: () => bird({ s: 1.6, c: 0x9a7a5a, wing: 0x7a5a40, head: 0x2f7a4a, beak: 0xffc23a, neck: 0.03 }) },
  swan: { id: 'swan', w: 0.6, sink: 0.25, body: 'bird', habitat: ['water'], group: [1, 2], walk: 0.4, run: 1.2, flee: 5, swims: true, geo: () => bird({ s: 2.7, c: 0xffffff, beak: 0xff8a3c, neck: 0.2 }) },
  goose: { id: 'goose', sink: 0.18, body: 'bird', habitat: ['water', 'grass', 'park', 'wetland'], group: [3, 8], walk: 0.5, run: 1.8, flee: 6, flies: true, swims: true, geo: () => bird({ s: 2.2, c: 0x9a8a78, wing: 0x7a6a5a, head: 0x302a5c, belly: 0xe8e0d0, beak: 0x302a5c, neck: 0.14 }) },
  ibis: { id: 'ibis', body: 'bird', habitat: ['park', 'grass', 'water'], group: [2, 5], walk: 0.5, run: 2, flee: 6, flies: true, geo: () => bird({ s: 2, c: 0xfaf8ff, head: 0x302a5c, beak: 0x302a5c, neck: 0.1, legs: 0.2, long: true, curve: true, tail: 0x2a2838 }) },
  cockatoo: { id: 'cockatoo', body: 'bird', habitat: ['park', 'wood'], group: [2, 5], walk: 0.4, run: 1.5, flee: 7, flies: true, geo: () => bird({ s: 1.4, c: 0xffffff, beak: 0x2a2838, crest: 0xffe14a }) },
  parrot: { id: 'parrot', w: 0.5, body: 'bird', habitat: ['park', 'wood'], group: [2, 5], walk: 0.4, run: 1.5, flee: 7, flies: true, geo: () => bird({ s: 1.15, c: 0x3cd38a, wing: 0x2fa0ff, head: 0xff4a5a, beak: 0xf2ead8, tail: 0x2fa0ff }) },
  chicken: { id: 'chicken', pasture: true, body: 'bird', habitat: ['farmland', 'grass', 'park'], group: [3, 7], walk: 0.5, run: 3, flee: 5, geo: () => bird({ s: 1.7, c: 0xc8743a, wing: 0xa85a2a, tail: 0x2a2838, beak: 0xffc23a, comb: true }) },
  sparrow: { id: 'sparrow', w: 1.2, body: 'bird', habitat: ['park', 'plaza', 'grass', 'scrub'], group: [5, 12], walk: 0.5, run: 1.6, flee: 5, flies: true, geo: () => bird({ s: 0.7, c: 0x9a7a5a, wing: 0x6a4a3a, head: 0x7a6a5a, belly: 0xe8dcc8, beak: 0x3a3030 }) },
  heron: { id: 'heron', w: 0.5, sink: 0.55, body: 'bird', habitat: ['water', 'wetland', 'grass'], group: [1, 2], walk: 0.4, run: 1.5, flee: 9, flies: true, swims: true, geo: () => bird({ s: 2.6, c: 0x9aa4b8, wing: 0x7a849a, head: 0xf2f2f8, beak: 0xffc23a, neck: 0.2, legs: 0.3, long: true, crest: 0x302a5c }) },
  egret: { id: 'egret', w: 0.7, sink: 0.45, body: 'bird', habitat: ['water', 'wetland', 'grass', 'farmland'], group: [1, 4], walk: 0.4, run: 1.5, flee: 8, flies: true, swims: true, geo: () => bird({ s: 2.1, c: 0xffffff, beak: 0xffc23a, neck: 0.18, legs: 0.28, long: true }) },
  flamingo: { id: 'flamingo', w: 0.4, sink: 0.7, body: 'bird', habitat: ['water', 'wetland', 'sand'], group: [4, 10], walk: 0.4, run: 1.5, flee: 9, flies: true, swims: true, geo: () => bird({ s: 2.6, c: 0xff8aa8, wing: 0xff5a80, beak: 0x302a5c, neck: 0.22, legs: 0.36, long: true, curve: true }) },
  stork: { id: 'stork', w: 0.5, body: 'bird', habitat: ['farmland', 'wetland', 'grass'], group: [1, 3], walk: 0.4, run: 1.6, flee: 9, flies: true, geo: () => bird({ s: 2.6, c: 0xffffff, wing: 0x302a5c, beak: 0xff4a3a, neck: 0.12, legs: 0.3, long: true }) },
  peacock: { id: 'peacock', w: 0.6, body: 'bird', habitat: ['park', 'grass', 'wood'], group: [1, 3], walk: 0.4, run: 2.5, flee: 6, geo: () => bird({ s: 2.0, c: 0x1f5ad8, wing: 0x8a7a50, head: 0x1f7ae8, tail: 0x2fa05a, beak: 0xd8d0c0, neck: 0.1, crest: 0x1f5ad8 }) },
  emu: { id: 'emu', w: 0.5, body: 'bird', habitat: ['grass', 'scrub', 'wood', 'farmland'], group: [1, 4], walk: 0.6, run: 6, flee: 12, geo: () => bird({ s: 4.4, c: 0x6a5446, wing: 0x5a463a, head: 0x3a4a6a, beak: 0x2a2838, neck: 0.22, legs: 0.34 }) },
  vulture: { id: 'vulture', w: 0.4, body: 'bird', habitat: ['grass', 'farmland', 'sand'], group: [1, 3], walk: 0.4, run: 1.5, flee: 8, flies: true, geo: () => bird({ s: 2.3, c: 0x2a2838, head: 0x8a8090, beak: 0xd8d0c0, neck: 0.08 }) },

  squirrel: { id: 'squirrel', body: 'quad', habitat: ['park', 'wood', 'grass'], group: [1, 3], walk: 0.8, run: 4.5, flee: 6, geo: () => quad({ L: 0.24, R: 0.07, leg: 0.07, head: 0.055, tail: 'bushy', ears: 'up', c: 0x9a6a50, belly: 0xf2e6cf }) },
  rabbit: { id: 'rabbit', body: 'quad', habitat: ['park', 'grass', 'scrub'], group: [2, 5], walk: 0.6, run: 4.5, flee: 7, hop: true, geo: () => quad({ L: 0.32, R: 0.12, leg: 0.1, head: 0.08, snout: 0.05, tail: 'short', ears: 'long', c: 0x9a8a7a, belly: 0xfaf6ea }) },
  fox: { id: 'fox', w: 0.35, body: 'quad', habitat: ['park', 'wood', 'grass'], group: [1, 1], walk: 1, run: 5.5, flee: 9, geo: () => quad({ L: 0.62, R: 0.13, leg: 0.28, head: 0.1, snout: 0.12, tail: 'bushy', ears: 'up', tailC: 0xe0702a, c: 0xe0702a, belly: 0xfaf6ea, dark: 0x2a2030 }) },
  cat: { id: 'cat', body: 'quad', habitat: ['park', 'plaza', 'grass'], group: [1, 2], walk: 0.6, run: 4.5, flee: 5, geo: () => quad({ L: 0.45, R: 0.1, leg: 0.2, head: 0.09, snout: 0.04, tail: 'long', ears: 'up', c: 0xe0a060, belly: 0xfaf6ea }) },
  dog: { id: 'dog', body: 'quad', habitat: ['park', 'grass', 'sand'], group: [1, 3], walk: 1, run: 5.5, flee: 10, behave: 'chase', geo: () => quad({ L: 0.65, R: 0.16, leg: 0.34, head: 0.12, snout: 0.12, tail: 'thin', ears: 'floppy', c: 0xc89a5a, belly: 0xf2e6cf, dark: 0x5a3a28 }) },
  deer: { id: 'deer', w: 0.6, body: 'quad', habitat: ['wood', 'grass', 'farmland'], group: [2, 5], walk: 0.8, run: 8, flee: 22, hop: false, geo: () => quad({ L: 1.15, R: 0.25, leg: 0.78, neck: 0.45, tilt: 0.45, head: 0.12, snout: 0.12, tail: 'short', ears: 'up', horns: 'antler', c: 0xa8744a, belly: 0xf2e6cf }) },
  sika: { id: 'sika', body: 'quad', habitat: ['park', 'wood', 'grass'], group: [3, 8], walk: 0.7, run: 6, flee: 4, behave: 'placid', geo: () => quad({ L: 1.0, R: 0.23, leg: 0.68, neck: 0.4, tilt: 0.45, head: 0.11, snout: 0.1, tail: 'short', ears: 'up', horns: 'antler', spots: true, c: 0x9a6a40, belly: 0xf2e6cf }) },
  moose: { id: 'moose', w: 0.35, body: 'quad', habitat: ['wood', 'water', 'grass'], group: [1, 2], walk: 0.7, run: 6, flee: 14, geo: () => quad({ L: 2.0, R: 0.45, leg: 1.05, neck: 0.45, tilt: 0.8, head: 0.2, snout: 0.3, tail: 'short', ears: 'up', horns: 'palm', hump: true, c: 0x4a3428, dark: 0x2a1c18 }) },
  cow: { id: 'cow', pasture: true, body: 'quad', habitat: ['farmland', 'grass', 'park'], group: [2, 6], walk: 0.5, run: 2.5, flee: 3.5, behave: 'placid', geo: () => quad({ L: 1.7, R: 0.42, leg: 0.62, neck: 0.3, tilt: 1.0, head: 0.2, snout: 0.2, tail: 'thin', ears: 'round', horns: 'horns', patches: true, c: 0xfaf6ea, face: 0xfaf6ea, dark: 0xff9ab0 }) },
  sheep: { id: 'sheep', pasture: true, body: 'quad', habitat: ['farmland', 'grass'], group: [4, 10], walk: 0.4, run: 3.5, flee: 7, geo: () => quad({ L: 0.95, R: 0.32, leg: 0.4, head: 0.13, snout: 0.1, tail: 'short', ears: 'floppy', wool: true, c: 0xfaf6ea, face: 0x2a2030, dark: 0x2a2030 }) },
  goat: { id: 'goat', pasture: true, body: 'quad', habitat: ['grass', 'farmland', 'sand', 'park'], group: [2, 6], walk: 0.5, run: 4, flee: 5, geo: () => quad({ L: 0.85, R: 0.24, leg: 0.5, neck: 0.25, tilt: 0.6, head: 0.11, snout: 0.12, tail: 'short', ears: 'floppy', horns: 'curl', c: 0xe8dcc8, dark: 0x5a4a3a }) },
  camel: { id: 'camel', pasture: true, body: 'quad', habitat: ['sand', 'farmland', 'grass'], group: [1, 4], walk: 0.6, run: 4, flee: 5, behave: 'placid', geo: () => quad({ L: 1.8, R: 0.38, leg: 1.25, neck: 0.95, tilt: 0.55, head: 0.15, snout: 0.22, tail: 'thin', ears: 'round', hump: true, c: 0xd0a870 }) },
  buffalo: { id: 'buffalo', pasture: true, sink: 0.75, body: 'quad', habitat: ['farmland', 'grass', 'water'], group: [2, 4], walk: 0.4, run: 2.5, flee: 4, behave: 'placid', swims: true, geo: () => quad({ L: 1.8, R: 0.5, leg: 0.6, neck: 0.25, tilt: 1.1, head: 0.22, snout: 0.22, tail: 'thin', ears: 'round', horns: 'curl', c: 0x4a4a58, dark: 0x2a2838 }) },
  capybara: { id: 'capybara', sink: 0.5, body: 'quad', habitat: ['grass', 'water', 'park'], group: [3, 7], walk: 0.4, run: 3, flee: 3, behave: 'placid', swims: true, geo: () => quad({ L: 1.0, R: 0.3, leg: 0.24, head: 0.17, snout: 0.22, tail: 'none', ears: 'round', c: 0x9a6a40 }) },
  monkey: { id: 'monkey', w: 0.5, body: 'quad', habitat: ['park', 'wood'], group: [3, 6], walk: 0.8, run: 5, flee: 6, geo: () => quad({ L: 0.5, R: 0.14, leg: 0.3, head: 0.1, snout: 0.05, tail: 'long', ears: 'round', c: 0x9a9a8a, face: 0x3a3438 }) },
  macaque: { id: 'macaque', w: 0.6, body: 'quad', habitat: ['park', 'wood'], group: [3, 6], walk: 0.8, run: 5, flee: 5, geo: () => quad({ L: 0.55, R: 0.16, leg: 0.3, head: 0.11, snout: 0.05, tail: 'short', ears: 'round', c: 0x9a7a60, face: 0xff9a9a }) },
  lizard: { id: 'lizard', w: 0.5, sink: 0.25, body: 'quad', habitat: ['park', 'water', 'grass'], group: [1, 1], walk: 0.5, run: 3.5, flee: 5, swims: true, geo: () => quad({ L: 1.0, R: 0.12, leg: 0.1, head: 0.09, snout: 0.14, tail: 'trail', ears: 'none', c: 0x5a6a4a, dark: 0x2a3a2a }) },
  raccoon: { id: 'raccoon', w: 0.7, body: 'quad', habitat: ['park', 'wood', 'grass'], group: [1, 3], walk: 0.6, run: 3.5, flee: 6, geo: () => quad({ L: 0.6, R: 0.16, leg: 0.17, head: 0.11, snout: 0.07, tail: 'bushy', tailC: 0x5a5a62, ears: 'round', c: 0x8a8a92, face: 0xe8e8f0, dark: 0x302a5c }) },
  tanuki: { id: 'tanuki', w: 0.6, body: 'quad', habitat: ['park', 'wood'], group: [1, 2], walk: 0.6, run: 3.5, flee: 7, geo: () => quad({ L: 0.6, R: 0.17, leg: 0.16, head: 0.11, snout: 0.07, tail: 'bushy', tailC: 0x4a3a30, ears: 'round', c: 0x9a7a5a, face: 0xd8c8a8, dark: 0x302a5c }) },
  hedgehog: { id: 'hedgehog', w: 0.6, body: 'quad', habitat: ['park', 'grass', 'wood'], group: [1, 2], walk: 0.3, run: 1.2, flee: 3, behave: 'placid', geo: () => quad({ L: 0.26, R: 0.1, leg: 0.04, head: 0.055, snout: 0.06, tail: 'none', ears: 'round', wool: true, c: 0x6a5446, face: 0xd8c0a0, dark: 0x302a5c }) },
  boar: { id: 'boar', w: 0.4, body: 'quad', habitat: ['wood', 'scrub', 'grass'], group: [2, 5], walk: 0.6, run: 6, flee: 14, geo: () => quad({ L: 1.1, R: 0.32, leg: 0.34, head: 0.17, snout: 0.2, tail: 'thin', ears: 'up', hump: true, c: 0x4a3a30, dark: 0x1c1418 }) },
  warthog: { id: 'warthog', w: 0.6, body: 'quad', habitat: ['grass', 'scrub', 'park'], group: [2, 4], walk: 0.6, run: 5, flee: 9, geo: () => quad({ L: 1.0, R: 0.3, leg: 0.34, head: 0.18, snout: 0.2, tail: 'thin', ears: 'up', horns: 'horns', c: 0x7a6a62, dark: 0x2a2030 }) },
  horse: { id: 'horse', pasture: true, body: 'quad', habitat: ['farmland', 'grass'], group: [1, 4], walk: 0.6, run: 6, flee: 6, behave: 'placid', geo: () => quad({ L: 1.8, R: 0.38, leg: 1.0, neck: 0.7, tilt: 0.5, head: 0.16, snout: 0.3, tail: 'drop', tailC: 0x2a1c18, ears: 'up', c: 0x8a5a3a, dark: 0x2a1c18 }) },
  donkey: { id: 'donkey', pasture: true, body: 'quad', habitat: ['farmland', 'grass', 'sand', 'scrub'], group: [1, 3], walk: 0.5, run: 3.5, flee: 4, behave: 'placid', geo: () => quad({ L: 1.2, R: 0.3, leg: 0.65, neck: 0.4, tilt: 0.55, head: 0.15, snout: 0.22, tail: 'thin', ears: 'long', c: 0x9a948a, belly: 0xe8e4dc, dark: 0x2a2838 }) },
  pig: { id: 'pig', pasture: true, body: 'quad', habitat: ['farmland', 'grass'], group: [2, 6], walk: 0.4, run: 3, flee: 4, geo: () => quad({ L: 1.0, R: 0.32, leg: 0.25, head: 0.17, snout: 0.12, tail: 'thin', ears: 'floppy', c: 0xffb0b8, dark: 0xd87a8a }) },
  llama: { id: 'llama', body: 'quad', habitat: ['grass', 'farmland', 'park', 'scrub'], group: [2, 5], walk: 0.5, run: 4, flee: 5, behave: 'placid', geo: () => quad({ L: 1.2, R: 0.3, leg: 0.8, neck: 0.8, tilt: 0.2, head: 0.13, snout: 0.14, tail: 'short', ears: 'up', wool: true, c: 0xf2ead8, face: 0xf2ead8, dark: 0x5a4a3a }) },
  coati: { id: 'coati', w: 0.7, body: 'quad', habitat: ['park', 'wood'], group: [2, 6], walk: 0.7, run: 4, flee: 6, geo: () => quad({ L: 0.6, R: 0.13, leg: 0.2, head: 0.09, snout: 0.14, tail: 'long', ears: 'round', c: 0x9a6a40, face: 0xe8d8c0, dark: 0x2a2030 }) },
  baboon: { id: 'baboon', w: 0.5, body: 'quad', habitat: ['park', 'wood', 'scrub', 'grass'], group: [3, 7], walk: 0.8, run: 5, flee: 6, geo: () => quad({ L: 0.8, R: 0.2, leg: 0.4, head: 0.13, snout: 0.12, tail: 'thin', ears: 'round', c: 0x8a7a5a, face: 0x4a3a3a }) },
  iguana: { id: 'iguana', w: 0.6, body: 'quad', habitat: ['park', 'grass', 'wood'], group: [1, 2], walk: 0.4, run: 3, flee: 4, geo: () => quad({ L: 0.9, R: 0.11, leg: 0.1, head: 0.08, snout: 0.1, tail: 'trail', ears: 'none', c: 0x5aa04a, dark: 0x2a5a2a }) },
  turtle: { id: 'turtle', w: 0.5, sink: 0.12, body: 'quad', habitat: ['water', 'wetland', 'park'], group: [1, 4], walk: 0.15, run: 0.5, flee: 3, behave: 'placid', swims: true, geo: () => quad({ L: 0.42, R: 0.15, leg: 0.06, head: 0.06, snout: 0.05, tail: 'short', ears: 'none', c: 0x4a6a3a, face: 0x8aa06a, dark: 0x2a3a2a }) },
  piper: { id: 'piper', shore: { from: 0.33, to: 0.497, per: 5, most: 54 }, body: 'bird', habitat: ['sand'], group: [5, 9], walk: 1, run: 3, flee: 5, flies: true, geo: () => bird({ s: 1.05, c: 0xc8a888, wing: 0xa88868, belly: 0xffffff, head: 0xd8bc9c, beak: 0x302a5c, legs: 0.13, long: true, neck: 0.055 }) },
  pelican: { id: 'pelican', shore: { from: 0.2, to: 0.47, per: 0.9, most: 14, lat: 0 }, body: 'bird', habitat: ['sand'], group: [2, 4], walk: 0.4, run: 1.4, flee: 5, flies: true, geo: () => pelican() },
  seal: { id: 'seal', shore: { from: 0.22, to: 0.46, per: 1, most: 14, lat: 26 }, body: 'quad', habitat: ['sand'], group: [4, 7], walk: 0.35, run: 1.3, flee: 3.2, behave: 'placid', hop: true, geo: () => seal() },
  crab: { id: 'crab', shore: { from: 0.12, to: 0.48, per: 2.4, most: 30 }, body: 'quad', habitat: ['sand'], group: [1, 3], walk: 0.5, run: 2.6, flee: 4.5, geo: () => crab() },
  shell: { id: 'shell', shore: { from: 0.2, to: 0.485, per: 4, most: 56 }, fixed: true, body: 'quad', habitat: ['sand'], group: [1, 3], walk: 0, run: 0, flee: 0, geo: () => shells() },
  starfish: { id: 'starfish', shore: { from: 0.38, to: 0.492, per: 1.6, most: 24 }, fixed: true, body: 'quad', habitat: ['sand'], group: [1, 2], walk: 0, run: 0, flee: 0, geo: () => starfish() },
  elephant: { id: 'elephant', zoo: true, body: 'quad', habitat: ['park'], group: [2, 3], walk: 0.6, run: 2.4, flee: 3, behave: 'placid', geo: () => quad({ L: 3.1, R: 0.95, leg: 1.25, neck: 0.55, tilt: 1.1, head: 0.52, snout: 0.2, tail: 'thin', trunk: true, c: 0x9a94b4, dark: 0x857ea4 }) },
  giraffe: { id: 'giraffe', zoo: true, body: 'quad', habitat: ['park'], group: [2, 3], walk: 0.7, run: 4, flee: 4, behave: 'placid', geo: () => quad({ L: 1.9, R: 0.46, leg: 1.9, neck: 2.3, tilt: 0.32, head: 0.21, snout: 0.3, tail: 'thin', ears: 'round', horns: 'antler', patches: true, c: 0xf4c060, dark: 0xb0683a }) },
  zebra: { id: 'zebra', zoo: true, body: 'quad', habitat: ['park'], group: [3, 5], walk: 0.7, run: 5, flee: 5, geo: () => quad({ L: 1.65, R: 0.38, leg: 0.85, neck: 0.6, tilt: 0.7, head: 0.17, snout: 0.26, tail: 'drop', ears: 'up', c: 0xfaf6ff, stripes: 0x2a2448, dark: 0x2a2448 }) },
  lion: { id: 'lion', zoo: true, body: 'quad', habitat: ['park'], group: [2, 3], walk: 0.6, run: 5, flee: 6, behave: 'chase', geo: () => quad({ L: 1.7, R: 0.36, leg: 0.6, neck: 0.3, tilt: 0.9, head: 0.27, snout: 0.2, tail: 'thin', ears: 'round', c: 0xf0b050, belly: 0xffd890, mane: 0xb05a2a }) },
  tiger: { id: 'tiger', zoo: true, body: 'quad', habitat: ['park'], group: [1, 2], walk: 0.6, run: 5, flee: 6, behave: 'chase', geo: () => quad({ L: 1.8, R: 0.36, leg: 0.58, neck: 0.28, tilt: 0.95, head: 0.27, snout: 0.18, tail: 'thin', ears: 'round', c: 0xff9838, belly: 0xfff4e0, stripes: 0x2a2040 }) },
  bear: { id: 'bear', zoo: true, body: 'quad', habitat: ['park'], group: [1, 2], walk: 0.5, run: 4, flee: 5, behave: 'placid', geo: () => quad({ L: 1.7, R: 0.5, leg: 0.55, neck: 0.3, tilt: 1, head: 0.29, snout: 0.24, tail: 'short', ears: 'round', c: 0x8a5a3a, belly: 0x9c6a46 }) },
  polarbear: { id: 'polarbear', zoo: true, body: 'quad', habitat: ['park'], group: [1, 2], walk: 0.5, run: 4, flee: 5, behave: 'placid', geo: () => quad({ L: 1.9, R: 0.5, leg: 0.6, neck: 0.42, tilt: 1, head: 0.27, snout: 0.27, tail: 'short', ears: 'round', c: 0xf8f4ff, belly: 0xffffff }) },
  panda: { id: 'panda', zoo: true, body: 'quad', habitat: ['park'], group: [1, 2], walk: 0.3, run: 2, flee: 3, behave: 'placid', geo: () => quad({ L: 1.35, R: 0.46, leg: 0.42, neck: 0.25, tilt: 1, head: 0.31, snout: 0.16, tail: 'short', ears: 'round', c: 0xfaf6ff, dark: 0x2a2448, legC: 0x2a2448 }) },
  rhino: { id: 'rhino', zoo: true, body: 'quad', habitat: ['park'], group: [1, 2], walk: 0.5, run: 4, flee: 4, behave: 'placid', geo: () => quad({ L: 2.5, R: 0.7, leg: 0.75, neck: 0.4, tilt: 1.35, head: 0.36, snout: 0.5, tail: 'thin', ears: 'up', horns: 'horns', c: 0xa8a0b8, dark: 0x8a8298 }) },
  hippo: { id: 'hippo', zoo: true, sink: 0.7, body: 'quad', habitat: ['park'], group: [2, 3], walk: 0.4, run: 3, flee: 4, behave: 'placid', geo: () => quad({ L: 2.4, R: 0.74, leg: 0.42, neck: 0.3, tilt: 1.35, head: 0.42, snout: 0.5, tail: 'short', ears: 'round', c: 0x9a7a9a, belly: 0xd8a0b0 }) },
  gorilla: { id: 'gorilla', zoo: true, body: 'quad', habitat: ['park'], group: [2, 4], walk: 0.5, run: 4, flee: 5, behave: 'placid', geo: () => quad({ L: 1.15, R: 0.46, leg: 0.62, neck: 0.2, tilt: 0.7, head: 0.27, snout: 0.1, tail: 'none', ears: 'none', hump: true, c: 0x3a3450, face: 0x5a5070, belly: 0x5a5472 }) },
  meerkat: { id: 'meerkat', zoo: true, body: 'quad', habitat: ['park'], group: [5, 9], walk: 0.5, run: 3.5, flee: 6, geo: () => quad({ L: 0.42, R: 0.1, leg: 0.16, neck: 0.1, tilt: 0.5, head: 0.09, snout: 0.09, tail: 'thin', ears: 'round', upright: true, c: 0xd8b078, dark: 0x4a3a3a }) },
  penguin: { id: 'penguin', zoo: true, body: 'bird', habitat: ['park'], group: [6, 14], walk: 0.35, run: 1.2, flee: 3, geo: () => penguin() },
  kangaroo: { id: 'kangaroo', body: 'quad', habitat: ['grass', 'wood', 'park', 'farmland'], group: [2, 6], walk: 0.6, run: 7, flee: 14, hop: true, geo: () => quad({ L: 0.75, R: 0.27, leg: 0.5, neck: 0.25, tilt: 0.3, head: 0.12, snout: 0.12, tail: 'roo', ears: 'up', upright: true, c: 0xb07a50, belly: 0xe8d0b0 }) },
};

/** more of what lives around each family of places, on top of the region's own list */
const EXTRA: Record<string, string[]> = {
  na: ['raccoon', 'heron', 'sparrow', 'turtle', 'horse'],
  latam: ['iguana', 'coati', 'egret', 'llama', 'sparrow', 'donkey', 'pig', 'flamingo'],
  uk: ['hedgehog', 'heron', 'sparrow', 'horse', 'magpie'],
  nordic: ['hedgehog', 'heron', 'sparrow', 'horse', 'boar'],
  eu: ['hedgehog', 'boar', 'stork', 'heron', 'sparrow', 'horse', 'pig'],
  med: ['sparrow', 'donkey', 'flamingo', 'heron', 'turtle'],
  mena: ['sparrow', 'donkey', 'flamingo', 'egret'],
  africa: ['baboon', 'warthog', 'egret', 'stork', 'donkey', 'flamingo', 'sparrow'],
  south_asia: ['peacock', 'egret', 'donkey', 'sparrow', 'turtle', 'pig'],
  se_asia: ['egret', 'pig', 'turtle', 'sparrow', 'heron'],
  japan: ['tanuki', 'heron', 'egret', 'sparrow', 'turtle', 'boar'],
  east_asia: ['sparrow', 'magpie', 'egret', 'heron', 'pig', 'turtle'],
  oceania: ['emu', 'heron', 'turtle', 'horse'],
};

export const ANIMALS = Object.keys(SPECIES);
const none = () => ({ limb: bake([{ g: sphere(0.01, 0, 0, 0, 1, 1, 1, 5), c: EYE, paint: false }]), mounts: [[0, 0.02, 0, 0.01]] });
/** a gull's cousin with a bag under its beak */
function pelican() {
  const b = bird({ s: 3.5, c: 0xf6efe0, wing: 0x8a7c84, tail: 0x5a4e5c, head: 0xfff2c8, beak: 0xff9a3a, neck: 0.15, legs: 0.09 }), P: Part[] = [], add = (g: THREE.BufferGeometry, c: number) => P.push({ g, c, paint: false }), s = 3.5, by = 0.19, hy = by + 0.23, hz = 0.17;
  add(sphere(0.11 * s, 0, by * s, 0, 1, 0.95, 1.45, 12), 0xf6efe0); add(box(0.12 * s, 0.03 * s, 0.16 * s, 0, (by + 0.02) * s, -0.19 * s).rotateX(0.2), 0x5a4e5c); add(strut(0.034 * s, 0.055 * s, by * s, 0.08 * s, hy * s, (hz - 0.01) * s, 8), 0xf6efe0); add(sphere(0.066 * s, 0, hy * s, hz * s, 1, 1, 1.1, 9), 0xfff2c8);
  // the bill: a long flat top with a hook at its tip, and the pouch slung under it from the tip back to the throat
  const Y = hy * s - 0.03, Z = hz * s + 0.12, L = 0.98, dip = 0.3, at = (t: number): [number, number] => [Y - t * L * dip, Z + t * L];
  /** skin over rings along the bill: how wide, how far above its line and how far below at each */
  const loft = (n: number, ring: (t: number) => [w: number, up: number, down: number]) => {
    const K = 10, P3: number[] = [], pt = (i: number, k: number): number[] => { const t = i / n, [w, u, d] = ring(t), [y, z] = at(t), a = (k / K) * Math.PI * 2, sn = Math.sin(a); return [Math.cos(a) * w, y + (sn > 0 ? sn * u : sn * d), z]; };
    for (let i = 0; i < n; i++) for (let k = 0; k < K; k++) { const A = pt(i, k), B = pt(i, k + 1), C = pt(i + 1, k), D = pt(i + 1, k + 1); P3.push(...A, ...B, ...C, ...B, ...D, ...C); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P3, 3)); const m = mergeVertices(g, 1e-4); m.computeVertexNormals(); return m;
  };
  add(loft(8, (t) => { const k = Math.sqrt(Math.min(1, (1 - t) * 6)); return [(0.105 - 0.045 * t) * k, 0.05 * (1 - 0.55 * t) * k, 0.012]; }), 0xffd25a);
  add(loft(9, (t) => { const u = Math.min(1, t / 0.94), k = Math.sin(Math.PI * Math.pow(u, 0.62)); return [Math.max(0.004, 0.095 * Math.pow(Math.max(0, 1 - u), 0.45) * Math.min(1, 0.55 + u * 3)), 0.004, 0.06 * (1 - u) + 0.2 * Math.max(0, k)]; }), 0xff7f3a);
  { const [y, z] = at(1); add(new THREE.ConeGeometry(0.027, 0.085, sides(6)).rotateX(Math.PI * 0.9).translate(0, y - 0.022, z - 0.034), 0xe8452f); }
  for (const sx of [-1, 1]) { add(sphere(0.018 * s, sx * 0.05 * s, (hy + 0.02) * s, (hz + 0.03) * s, 1, 1, 1, 6), 0xffffff); add(sphere(0.011 * s, sx * 0.058 * s, (hy + 0.017) * s, (hz + 0.036) * s, 1, 1, 1, 5), EYE); add(new THREE.CylinderGeometry(0.03, 0.03, 0.34, sides(5)).translate(sx * 0.13, 0.17, 0), 0xff8a3c); add(box(0.16, 0.03, 0.22, sx * 0.13, 0.015, 0.06), 0xff8a3c); }
  return { ...b, body: bake(P) };
}
/** hauled out on its belly, head up, flippers at its sides */
function seal() {
  const C = 0x7a86a8, B = 0xb4bed4, P: Part[] = [], add = (g: THREE.BufferGeometry, c: number) => P.push({ g, c, paint: false });
  add(sphere(0.34, 0, 0.3, 0.12, 1, 0.92, 1.75, 13), C); add(sphere(0.3, 0, 0.23, 0.16, 0.95, 0.78, 1.7, 12), B); add(sphere(0.24, 0, 0.2, -0.5, 0.95, 0.78, 1.7, 10), C); add(strut(0.21, 0.29, 0.34, 0.5, 0.68, 0.78, 9), C); add(sphere(0.21, 0, 0.74, 0.86, 1, 0.95, 1.1, 11), C); add(sphere(0.125, 0, 0.68, 1.03, 1.15, 0.8, 0.9, 8), B); add(sphere(0.045, 0, 0.73, 1.13, 1.2, 0.8, 0.8, 6), EYE);
  for (const sx of [-1, 1]) { add(sphere(0.052, sx * 0.12, 0.8, 1.02, 1, 1.1, 0.8, 7), EYE); add(sphere(0.016, sx * 0.13, 0.825, 1.055, 1, 1, 1, 5), 0xffffff); add(box(0.2, 0.05, 0.34, 0, 0, 0).rotateY(sx * 0.5).translate(sx * 0.14, 0.14, -1.02), 0x5f6a8c); for (const q of [0, 1, 2]) add(new THREE.CylinderGeometry(0.006, 0.006, 0.2, 3).rotateZ(Math.PI / 2 + sx * (q - 1) * 0.22).translate(sx * 0.2, 0.68 + (q - 1) * 0.03, 1.05), 0xffffff); }
  for (let i = 0; i < 7; i++) add(sphere(0.05 + (i % 3) * 0.015, (i % 2 ? 1 : -1) * (0.12 + (i % 3) * 0.06), 0.56 - (i % 3) * 0.05, -0.4 + i * 0.15, 1.2, 0.35, 1.1, 6), 0x5f6a8c);
  const limb = bake([{ g: sphere(0.17, 0, -0.12, 0, 0.35, 1.05, 0.85, 7).rotateZ(0.5), c: 0x5f6a8c, paint: false }]);
  return { body: bake(P), limb, mounts: [[0.3, 0.24, 0.42, 1], [-0.3, 0.24, 0.42, -1]] };
}
/** it goes sideways, so it's built that way round */
function crab() {
  const C = 0xf0502f, P: Part[] = [], add = (g: THREE.BufferGeometry, c: number) => P.push({ g, c, paint: false });
  add(sphere(0.14, 0, 0.13, 0, 0.85, 0.5, 1.2, 10), C); add(sphere(0.12, 0.01, 0.1, 0, 0.8, 0.4, 1.15, 9), 0xffb08a);
  for (const z of [-1, 1]) { add(new THREE.CylinderGeometry(0.01, 0.012, 0.09, 4).translate(0.09, 0.22, z * 0.05), C); add(sphere(0.026, 0.09, 0.275, z * 0.05, 1, 1, 1, 7), 0xffffff); add(sphere(0.014, 0.11, 0.28, z * 0.05, 1, 1, 1, 5), EYE); add(sphere(0.045, 0.12, 0.12, z * 0.18, 1.4, 0.8, 0.9, 7), C); add(sphere(0.062, 0.2, 0.15, z * 0.15, 1.35, 0.9, 0.8, 8), 0xff6a42); add(new THREE.ConeGeometry(0.025, 0.09, 5).rotateZ(-1.3).translate(0.29, 0.17, z * 0.13), C); }
  const limb = bake([{ g: new THREE.CylinderGeometry(0.014, 0.008, 0.15, 5).translate(0, -0.06, 0), c: 0xd83f22, paint: false }]);
  return { body: bake(P), limb, mounts: [-0.09, 0, 0.09].flatMap((x) => [[x, 0.12, 0.17, 1], [x, 0.12, -0.17, 1]]) };
}
/** a scallop, a whelk and a cockle, as the tide left them */
function shells() {
  const P: Part[] = [], add = (g: THREE.BufferGeometry, c: number) => P.push({ g, c, paint: false });
  for (let i = 0; i < 7; i++) { const a = (i - 3) * 0.3; add(sphere(0.06, 0, 0, 0.1, 0.55, 0.42, 1.55, 6).rotateY(a).translate(-0.16, 0.03, 0), i % 2 ? 0xff9ab4 : 0xffd2dc); } add(box(0.09, 0.04, 0.05, -0.16, 0.03, -0.01), 0xff9ab4);
  for (let i = 0; i < 5; i++) add(sphere(0.075 - i * 0.014, 0.2, 0.05, -0.1 + i * 0.065, 1, 0.9, 0.7, 7), i % 2 ? 0xfff2d8 : 0xe8a868); add(new THREE.ConeGeometry(0.025, 0.09, 6).rotateX(Math.PI / 2).translate(0.2, 0.05, 0.22), 0xe8a868);
  add(sphere(0.08, 0.02, 0.02, 0.28, 1.1, 0.55, 0.9, 8), 0xb49af0); add(sphere(0.055, 0.02, 0.035, 0.28, 1.05, 0.55, 0.85, 7), 0xe0d4ff);
  return { body: bake(P), ...none() };
}
function starfish() {
  const P: Part[] = [], add = (g: THREE.BufferGeometry, c: number) => P.push({ g, c, paint: false }); add(sphere(0.1, 0, 0.03, 0, 1, 0.5, 1, 9), 0xff7a2a);
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; add(new THREE.ConeGeometry(0.075, 0.27, sides(6)).scale(1, 1, 0.5).rotateX(Math.PI / 2).translate(0, 0.028, 0.17).rotateY(a), 0xff7a2a); for (const d of [0.08, 0.15, 0.21]) add(sphere(0.017, 0, 0.066 - d * 0.1, d, 1, 0.7, 1, 5).rotateY(a), 0xffe08a); }
  return { body: bake(P), ...none() };
}
/** upright, in a dinner jacket (its flippers are a bird's wings) */
function penguin() {
  const b = bird({ s: 1.9, c: 0x2a2850, wing: 0x3a3870, beak: 0xff9a2a, legs: 0.13 }), P: Part[] = [], add = (g: THREE.BufferGeometry, c: number) => P.push({ g, c, paint: false });
  add(sphere(0.23, 0, 0.42, 0, 1, 1.6, 0.95, 12), 0x34326a); add(sphere(0.2, 0, 0.4, 0.06, 0.92, 1.55, 0.9, 12), 0xfffaf0); add(sphere(0.15, 0, 0.84, 0.02, 1, 1, 1, 10), 0x34326a);
  for (const sx of [-1, 1]) { add(sphere(0.07, sx * 0.075, 0.84, 0.115, 1, 1.2, 0.5, 7), 0xfffaf0); add(sphere(0.028, sx * 0.075, 0.86, 0.15, 1, 1, 0.6, 6), EYE); add(sphere(0.09, sx * 0.1, 0.03, 0.08, 0.9, 0.35, 1.4, 7), 0xff9a2a); }
  add(new THREE.ConeGeometry(0.045, 0.16, sides(6)).rotateX(Math.PI / 2).translate(0, 0.81, 0.21), 0xff9a2a); add(sphere(0.1, 0, 0.62, 0.13, 1.1, 0.5, 0.6, 7), 0xffc628);
  return { ...b, body: bake(P), mounts: b.mounts.map((m) => [Math.sign(m[0]) * 0.2, 0.6, 0, m[3]]) };
}
/** where an animal likes to be, the likeliest first; and the parts of the world it lives in */
export const homeOf = (id: string): AreaKind[] => SPECIES[id].habitat;
/** seen only where the waves come in */
export const byTheSea = (id: string) => !!SPECIES[id].shore;
export const rangeOf = (id: string) => (Object.keys(REGIONS) as RegionId[]).filter((r) => REGIONS[r].fauna.includes(id) || EXTRA[r]?.includes(id));
/** one of them, standing still, by itself (for its picture) */
export function animalModel(id: string) {
  const sp = SPECIES[id], { body, limb, mounts } = animalShape(sp, 1.8), g = new THREE.Group(), mat = toon(0xffffff, { vertexColors: true, detail: false, volume: true }), m = new THREE.Matrix4();
  g.add(new THREE.Mesh(body, mat));
  const limbs = new THREE.InstancedMesh(limb, mat, mounts.length);
  mounts.forEach((a, i) => limbs.setMatrixAt(i, sp.body === 'bird' ? wingPose(m, a, 1, 0) : m.makeScale(a[3], a[3], a[3]).setPosition(a[0], a[1], a[2])));
  g.add(limbs);
  return g;
}
/** one animal's shapes at a given roundness */
export function animalShape(sp: string | Spec, d: number) {
  detail = d;
  try { return (typeof sp === 'string' ? SPECIES[sp] : sp).geo(); } finally { detail = 1; }
}

// ---- the actor ---------------------------------------------------------------

type State = 'idle' | 'walk' | 'flee' | 'fly' | 'chase';

interface Habitat { /** for what lives along the sea's edge: how far down the beach, and the places there are to stand */ shore?: { from: number; to: number; at: [number, number][] }; area: Area; kind: AreaKind; b: { x0: number; z0: number; x1: number; z1: number } }

/**
 * A wing at its shoulder. The span runs along +x. Folded, it is turned back towards the tail and
 * rolled to lie flat against the flank; spread, both tips rise and dip together.
 */
export function wingPose(out: THREE.Matrix4, [x, y, z, f]: number[], fold: number, flap: number) {
  ea.set(f * fold * 1.15, f * fold * 1.62 + (f < 0 ? Math.PI : 0), flap * (1 - fold) - fold * 0.12, 'YZX');
  const e = 1 + fold * 0.6;
  return out.compose(va.set(x * e, y, z * (1 + fold * 2)), qa.setFromEuler(ea), sa.set(1, 1, 1));
}

class Animal {
  /** ground covered: what the legs go by */
  gait?: number;
  x = 0; y = 0; z = 0; yaw = 0; pitch = 0;
  state: State = 'idle';
  t = 0; tx = 0; tz = 0; phase = 0; speed = 0;
  /** flight: height above the ground, and where it lands */
  alt = 0; flap = 0; fold = 1;
  swim = false;
  /** close enough to be drawn with the rounder shapes */
  near = false;
  cd = 0;
  constructor(public sp: Spec, public home: Habitat, public group: number, public scale: number) {}
}

const NATURAL = new Set<AreaKind>(['park', 'grass', 'wood', 'water', 'sand', 'farmland', 'plaza', 'scrub', 'wetland']);
const mR = new THREE.Matrix4(), mL = new THREE.Matrix4(), mT = new THREE.Matrix4();
const qa = new THREE.Quaternion(), ea = new THREE.Euler(0, 0, 0, 'YXZ'), va = new THREE.Vector3(), sa = new THREE.Vector3();

/** a species' two meshes, twice: coarse ones for the whole map, rounder ones for those near you */
interface Kind {
  sp: Spec; mounts: number[][]; list: Animal[];
  body: THREE.InstancedMesh; limbs: THREE.InstancedMesh;
  nearBody: THREE.InstancedMesh; nearLimbs: THREE.InstancedMesh;
  /** how near counts as near: further out for a cow than for a sparrow */
  reach: number;
}
/** roundness [near, far] on LOW and HIGH quality */
export const ANIMAL_DETAIL: [number, number][] = [[1, 0.7], [1.8, 1]];
/** an animal isn't drawn past this many times the distance at which it turns coarse (about 3 pixels tall) */
const SPECK = 9;

export class Fauna implements Actor {
  readonly group = new THREE.Group();
  animals: Animal[] = [];
  private rnd: () => number;
  private habitats: Habitat[] = [];
  private kinds: Kind[] = [];

  constructor(private md: MapData, private world: World, region: Region, max = 150, seed = 1, quality = 1) {
    this.rnd = mulberry32(seed);
    this.group.name = 'fauna';
    // street cows and goats are part of town life in South Asia; elsewhere livestock stays in the fields
    const species = [...new Set([...region.fauna, ...(EXTRA[region.id] ?? [])])].map((id) => SPECIES[id]).filter(Boolean)
      .map((sp) => region.id === 'south_asia' && sp.pasture ? { ...sp, pasture: false, habitat: [...sp.habitat, 'park', 'plaza'] as AreaKind[] } : sp);
    for (const a of md.areas) {
      if (!NATURAL.has(a.kind)) continue;
      const bb = bounds(a.outer);
      this.habitats.push({ area: a, kind: a.kind, b: { x0: bb.minX, z0: bb.minZ, x1: bb.maxX, z1: bb.maxZ } });
    }
    const air = hasField(md.aero) ? zone(md.aero, md.half, 8, 120, 50) : () => false;
    // groups: about one per 3000 m² of green or blue (less on squares and in huge woods)
    const plans: { h: Habitat; sp: Spec }[] = [];
    for (const h of this.habitats) {
      const area = Math.abs(ringArea(h.area.outer));
      const fits = species.filter((s) => s.habitat.includes(h.kind) && (h.kind !== 'water' || s.swims)
        && (h.kind !== 'plaza' || s.body === 'bird' || s.id === 'cat' || !s.pasture && s.habitat.includes('plaza'))
        && !(s.body === 'quad' && air((h.b.x0 + h.b.x1) / 2, (h.b.z0 + h.b.z1) / 2))
        && (!s.pasture || h.kind === 'farmland' || h.kind === 'plaza' || (h.kind === 'grass' && area > 15000) || s.habitat.includes('park') && region.id === 'south_asia'));
      if (!fits.length) continue;
      const tw = fits.reduce((t, f) => t + (f.w ?? 1), 0);
      const per = h.kind === 'plaza' ? 6000 : 3000;
      const n = Math.min(10, Math.floor(area / per + this.rnd() * 0.8));
      for (let i = 0; i < n; i++) {
        let x = this.rnd() * tw, sp = fits[0];
        for (const f of fits) { x -= f.w ?? 1; if (x <= 0) { sp = f; break; } }
        plans.push({ h, sp });
      }
    }
    // the zoo's, in their enclosures, before anything else (and over and above the rest)
    const pens = (md.pens ?? []).filter((p) => SPECIES[p.id]).map((p) => { const bb = bounds(p.outer), sp = SPECIES[p.id]; return { p, sp: { ...sp, flies: false, swims: false, behave: sp.behave === 'chase' ? 'placid' : sp.behave, flee: Math.min(sp.flee, 5) } as Spec, h: { area: { kind: 'park', outer: p.outer, holes: p.holes } as Area, kind: 'park' as AreaKind, b: { x0: bb.minX, z0: bb.minZ, x1: bb.maxX, z1: bb.maxZ } } }; });
    const one = new Map<string, Spec>(); let kept = 0;
    for (const { p, sp, h } of pens) {
      const s = one.get(p.id) ?? sp; one.set(p.id, s);
      for (let k = 0; k < p.n; k++) { const at = this.sample(h, s); if (!at) continue; const a = new Animal(s, h, 5000 + kept, 0.85 + this.rnd() * 0.3); a.x = at[0]; a.z = at[1]; a.yaw = this.rnd() * 6.28; a.t = this.rnd() * 4; a.phase = this.rnd() * 10; a.y = this.groundY(a); this.animals.push(a); }
      kept++;
    }
    this.shoreline(Math.abs(md.proj.lat0));
    max += this.animals.length;
    // shuffle so the budget is spread over the whole map
    for (let i = plans.length - 1; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [plans[i], plans[j]] = [plans[j], plans[i]]; }
    let gid = 0;
    for (const { h, sp } of plans) {
      if (this.animals.length >= max) break;
      const c = this.sample(h, sp);
      if (!c) continue;
      const n = sp.group[0] + Math.floor(this.rnd() * (sp.group[1] - sp.group[0] + 1));
      const spread = sp.body === 'bird' ? 2.5 : 3 + n;
      for (let k = 0; k < n && this.animals.length < max; k++) {
        const x = c[0] + (this.rnd() - 0.5) * spread * 2, z = c[1] + (this.rnd() - 0.5) * spread * 2;
        if (!this.ok(sp, h, x, z) || air(x, z) && sp.body === 'quad') continue;
        const a = new Animal(sp, h, gid, 0.85 + this.rnd() * 0.3);
        a.x = x; a.z = z; a.yaw = this.rnd() * Math.PI * 2; a.t = this.rnd() * 4; a.phase = this.rnd() * 10;
        a.swim = sp.swims === true && isFinite(this.world.waterAt(x, z));
        a.y = this.groundY(a);
        this.animals.push(a);
      }
      gid++;
    }
    // instanced body and limb meshes (legs or wings) per species present
    const mat = toon(0xffffff, { vertexColors: true, detail: false, volume: true });
    const bySp = new Map<Spec, Animal[]>();
    for (const a of this.animals) { if (!bySp.has(a.sp)) bySp.set(a.sp, []); bySp.get(a.sp)!.push(a); }
    for (const [sp, list] of bySp) {
      const [near, far] = ANIMAL_DETAIL[quality ? 1 : 0].map((d) => animalShape(sp, d));
      const mesh = (g: THREE.BufferGeometry, n: number) => {
        const m = new THREE.InstancedMesh(g, mat, n);
        m.frustumCulled = false;
        this.group.add(m);
        return m;
      };
      const n = list.length, L = far.mounts.length;
      const k: Kind = {
        sp, mounts: far.mounts, list, reach: 0,
        body: mesh(far.body, n), limbs: mesh(far.limb, n * L), nearBody: mesh(near.body, n), nearLimbs: mesh(near.limb, n * L),
      };
      k.nearBody.visible = k.nearLimbs.visible = false;
      far.body.computeBoundingSphere();
      k.reach = Math.min(45, 12 + 22 * far.body.boundingSphere!.radius);
      this.kinds.push(k);
    }
    for (const k of this.kinds) k.list.forEach((a, i) => this.pose(k, a, i, k.body, k.limbs, i));
  }

  /** the QUALITY setting changed: rounder or coarser animals, straight away */
  setQuality(quality: number) {
    for (const k of this.kinds) {
      const [near, far] = ANIMAL_DETAIL[quality ? 1 : 0].map((d) => animalShape(k.sp, d));
      for (const [m, g] of [[k.body, far.body], [k.limbs, far.limb], [k.nearBody, near.body], [k.nearLimbs, near.limb]] as const) {
        m.geometry.dispose();
        m.geometry = g;
      }
    }
  }

  /** which way the last wave went up the beach by (x, z): 0 out, 1 all the way up (venues/surf.ts) */
  tide: ((x: number, z: number) => number) | null = null;
  /** 0 at the back of the beach, a half at the water's edge */
  private down(x: number, z: number) {
    const b = this.world.beach, t = this.world.terrain; if (!b) return 0;
    const u = (x - t.x0) / t.step, v = (z - t.z0) / t.step, i = Math.floor(u), j = Math.floor(v), n = t.n; if (i < 0 || j < 0 || i + 1 >= n || j + 1 >= n) return 0;
    const p = u - i, q = v - j, k = j * n + i; return (b.f[k] * (1 - p) + b.f[k + 1] * p) * (1 - q) + (b.f[k + n] * (1 - p) + b.f[k + n + 1] * p) * q;
  }
  /** the ones that live where the waves come in: as many as there's beach for, over and above the rest */
  private shoreline(lat: number) {
    const b = this.world.beach, t = this.world.terrain; if (!b) return;
    const spots: [number, number, number][] = []; let edge = 0;
    for (let k = 0; k < b.near.length; k++) { if (!b.near[k] || b.f[k] < 0.1 || b.f[k] > 0.6) continue; const x = t.x0 + (k % t.n) * t.step, z = t.z0 + Math.floor(k / t.n) * t.step; if (Math.abs(x) > this.md.half - 12 || Math.abs(z) > this.md.half - 12) continue; for (let q = 0; q < 3; q++) { const px = x + (this.rnd() - 0.5) * t.step, pz = z + (this.rnd() - 0.5) * t.step; spots.push([px, pz, this.down(px, pz)]); } if (b.f[k] > 0.4 && b.f[k] <= 0.5) edge++; }
    // (about one sample in every step of shore falls in that band)
    const long = edge * t.step, H = this.md.half; if (spots.length < 12) return; let g = 8000;
    for (const sp of Object.values(SPECIES)) {
      const s = sp.shore; if (!s || (s.lat ?? 0) > lat) continue; const at = spots.filter((p) => p[2] > s.from && p[2] < s.to).map(([x, z]): [number, number] => [x, z]); if (!at.length) continue;
      const h: Habitat = { shore: { from: s.from, to: s.to, at }, area: { kind: 'sand', outer: [-H, -H, H, -H, H, H, -H, H], holes: [] }, kind: 'sand', b: { x0: -H, z0: -H, x1: H, z1: H } }; this.habitats.push(h);
      let left = Math.min(s.most, Math.round((long / 100) * s.per + this.rnd()));
      for (let tries = 0; left > 0 && tries < 60; tries++) { const c = this.sample(h, sp); if (!c) break; g++; const n = Math.min(left, sp.group[0] + Math.floor(this.rnd() * (sp.group[1] - sp.group[0] + 1))), wide = sp.id === 'seal' ? 4.5 : sp.id === 'piper' ? 4 : 3; for (let k = 0; k < n; k++) { const x = c[0] + (this.rnd() - 0.5) * wide * 2, z = c[1] + (this.rnd() - 0.5) * wide * 2; if (!this.ok(sp, h, x, z) || this.animals.some((o) => o.home === h && Math.hypot(o.x - x, o.z - z) < (sp.id === 'seal' ? 1.7 : 0.5))) continue; const a = new Animal(sp, h, g, 0.85 + this.rnd() * 0.3); a.x = x; a.z = z; a.yaw = this.rnd() * 6.28; a.t = this.rnd() * 4; a.phase = this.rnd() * 10; a.y = this.groundY(a); this.animals.push(a); left--; } }
    }
  }

  private view = new View();
  get count() { return this.animals.length; }
  /** species present, for the HUD/tests */
  get species() { return this.kinds.map((k) => `${k.sp.id}×${k.list.length}`); }

  private ok(sp: Spec, h: Habitat, x: number, z: number) {
    if (!pointInRing(x, z, h.area.outer) || h.area.holes.some((r) => pointInRing(x, z, r))) return false;
    const w = this.world.waterAt(x, z);
    if (h.shore) { const d = this.down(x, z); if (d < h.shore.from || d > h.shore.to) return false; }
    else if (isFinite(w) && !sp.swims) return false;
    if (h.kind === 'water' && !isFinite(w)) return false;
    // not on a roof or a deck
    const t = this.world.terrainAt(x, z);
    return this.world.groundAt(x, z, t + 1) - t < 0.6;
  }

  private sample(h: Habitat, sp: Spec): [number, number] | null {
    if (h.shore) { for (let i = 0; i < 14; i++) { const p = h.shore.at[Math.floor(this.rnd() * h.shore.at.length)]; if (this.ok(sp, h, p[0], p[1])) return p; } return null; }
    const { x0, z0, x1, z1 } = h.b;
    for (let i = 0; i < 20; i++) {
      const x = x0 + this.rnd() * (x1 - x0), z = z0 + this.rnd() * (z1 - z0);
      if (this.ok(sp, h, x, z)) return [x, z];
    }
    return null;
  }

  private groundY(a: Animal) {
    if (a.swim) { const w = this.world.waterAt(a.x, a.z); if (isFinite(w)) return w - (a.sp.sink ?? 0.12); }
    const t = this.world.terrainAt(a.x, a.z), g = this.world.groundAt(a.x, a.z, t + 0.5);
    // in among the trees of a wood (the inside is marked taken, up to the canopy) they stay on the ground
    return g - t > 3 && this.world.surfaceAt(a.x, a.z, t + 0.5)?.name === 'woods' ? t : Math.max(t, g);
  }

  /** a landing spot for a bird: another habitat it likes within reach, or a point further off */
  private landing(a: Animal, fx: number, fz: number): [number, number, Habitat] {
    // (along the beach a way, for one that lives on it)
    if (a.home.shore) for (let i = 0; i < 40; i++) { const p = a.home.shore.at[Math.floor(this.rnd() * a.home.shore.at.length)], d = Math.hypot(p[0] - a.x, p[1] - a.z); if (d > 16 && d < 75 && this.ok(a.sp, a.home, p[0], p[1])) return [p[0], p[1], a.home]; }
    for (let i = 0; i < 8; i++) {
      const h = this.habitats[Math.floor(this.rnd() * this.habitats.length)];
      if (!a.sp.habitat.includes(h.kind) || (h.kind === 'water' && !a.sp.swims)) continue;
      const cx = (h.b.x0 + h.b.x1) / 2, cz = (h.b.z0 + h.b.z1) / 2;
      const d = Math.hypot(cx - a.x, cz - a.z);
      if (d < 25 || d > 160) continue;
      const p = this.sample(h, a.sp);
      if (p) return [p[0], p[1], h];
    }
    const p = this.sample(a.home, a.sp);
    if (p && Math.hypot(p[0] - a.x, p[1] - a.z) > 10) return [p[0], p[1], a.home];
    return [a.x + fx * 30, a.z + fz * 30, a.home];
  }

  update(dt: number, ses: Session) {
    dt = Math.min(dt, 0.05);
    const P = ses.player, px = P.pos.x, py = P.pos.y, pz = P.pos.z;
    const pspeed = Math.hypot(P.vel.x, P.vel.z);
    const scared = new Set<number>();
    for (const a of this.animals) {
      const dx = a.x - px, dz = a.z - pz, d = Math.hypot(dx, dz);
      if (d > 200) continue;
      a.cd -= dt;
      const calm = a.state === 'idle' || a.state === 'walk';
      const close = a.sp.behave === 'placid' ? d < a.sp.flee : d < a.sp.flee * (pspeed > 3 ? 1.4 : 0.7);
      if (calm && a.cd <= 0 && close && Math.abs(py - a.y) < 4) scared.add(a.group);
    }
    for (const a of this.animals) {
      const dx = a.x - px, dz = a.z - pz, d = Math.hypot(dx, dz) || 1;
      if (d > 200) continue;
      if (a.sp.fixed) continue;
      a.t -= dt;
      a.phase += dt; a.gait = (a.gait ?? 0) + dt * a.speed;
      if ((a.state === 'idle' || a.state === 'walk') && scared.has(a.group) && d < a.sp.flee * 3) {
        a.cd = 3;
        if (a.sp.behave === 'chase' && this.rnd() < 0.6) { a.state = 'chase'; a.t = 3 + this.rnd() * 3; }
        else if (a.sp.flies && !(a.swim && this.rnd() < 0.5)) {
          a.state = 'fly';
          const [lx, lz, h] = this.landing(a, dx / d, dz / d);
          a.tx = lx; a.tz = lz; a.home = h; a.alt = 0; a.t = 12;
        } else { a.state = 'flee'; a.t = 1.5 + this.rnd() * 2; }
      }
      let mv = 0;
      if (a.sp.id === 'piper' && this.tide && (a.state === 'idle' || a.state === 'walk')) {
        // down after each wave as it goes out, pecking, and back up the sand ahead of the next
        const up = this.tide(a.x, a.z), f = this.down(a.x, a.z), want = 0.486 - 0.1 * up - (Math.round(a.scale * 40) % 5) * 0.006, off = want - f;
        if (Math.abs(off) > (a.state === 'walk' ? 0.006 : 0.016)) { const gx = this.down(a.x + 1, a.z) - this.down(a.x - 1, a.z), gz = this.down(a.x, a.z + 1) - this.down(a.x, a.z - 1), s = Math.sign(off); this.turn(a, Math.atan2(gx * s, gz * s) + Math.sin(a.scale * 90) * 0.4, dt * 14); a.state = 'walk'; mv = off < 0 ? 3 : 2; a.t = 1; } else { a.state = 'idle'; a.t = 1; }
      } else if (a.state === 'idle') {
        a.speed = 0;
        if (a.t <= 0) {
          const r = 3 + this.rnd() * (a.sp.body === 'bird' ? 4 : 10);
          const ang = this.rnd() * Math.PI * 2;
          const tx = a.x + Math.cos(ang) * r, tz = a.z + Math.sin(ang) * r;
          if (this.ok(a.sp, a.home, tx, tz) || (a.swim && Math.abs(this.world.waterAt(tx, tz) - this.world.waterAt(a.x, a.z)) < 0.7)) { a.tx = tx; a.tz = tz; a.state = 'walk'; a.t = 12; }
          else a.t = 1 + this.rnd() * 2;
        }
      } else if (a.state === 'walk') {
        const ex = a.tx - a.x, ez = a.tz - a.z, l = Math.hypot(ex, ez);
        if (l < 0.3 || a.t <= 0) { a.state = 'idle'; a.t = 2 + this.rnd() * 7; }
        else { this.turn(a, Math.atan2(ex, ez), dt * 3); mv = a.sp.walk; }
      } else if (a.state === 'flee' || a.state === 'chase') {
        const away = Math.atan2(dx, dz), want = a.state === 'chase' ? away + Math.PI : away;
        this.turn(a, want, dt * 8);
        mv = a.sp.run;
        if (a.state === 'chase' && d < 2.2) mv = 0;
        if (a.t <= 0) { a.state = 'idle'; a.t = 1 + this.rnd() * 3; }
      } else if (a.state === 'fly') {
        const ex = a.tx - a.x, ez = a.tz - a.z, l = Math.hypot(ex, ez);
        this.turn(a, Math.atan2(ex, ez), dt * 4);
        const cruise = Math.min(10, 4 + l * 0.3);
        a.alt += ((l > 6 ? cruise : 0) - a.alt) * Math.min(1, dt * (l > 6 ? 2 : 1.5));
        mv = l > 0.4 ? Math.min(9, 2 + l) : 0;
        a.fold = Math.max(0, a.fold - dt * 6);
        if ((l < 0.6 && a.alt < 0.15) || a.t <= 0) {
          a.state = 'idle'; a.t = 2 + this.rnd() * 5; a.alt = 0;
          a.swim = a.sp.swims === true && isFinite(this.world.waterAt(a.x, a.z));
        }
      }
      if (a.state !== 'fly') a.fold = Math.min(1, a.fold + dt * 4);
      if (mv > 0) {
        const sx = Math.sin(a.yaw), sz = Math.cos(a.yaw);
        let nx = a.x + sx * mv * dt, nz = a.z + sz * mv * dt;
        if (a.state !== 'fly') {
          // keep to the habitat (or the water, for paddlers); slide along the edge otherwise
          const good = (x: number, z: number) => a.swim ? Math.abs(this.world.waterAt(x, z) - this.world.waterAt(a.x, a.z)) < 0.7 : this.ok(a.sp, a.home, x, z);
          if (!good(nx, nz)) {
            a.yaw += (this.rnd() < 0.5 ? 1 : -1) * Math.PI * 0.5;
            nx = a.x; nz = a.z;
            if (a.state === 'walk') { a.state = 'idle'; a.t = 1; }
          }
        }
        a.x = nx; a.z = nz;
        a.speed = mv;
      } else a.speed = 0;
      a.y = this.groundY(a) + a.alt;
    }
    // only the ones in the picture, and not once they're a speck
    const view = this.view.look(ses.camera.cam), eye = ses.camera.cam.position;
    for (const k of this.kinds) {
      let far = 0, near = 0;
      const L = k.mounts.length, r = k.reach / 12, speck = k.reach * SPECK;
      k.list.forEach((a, i) => {
        a.near = Math.hypot(a.x - px, a.y - py, a.z - pz) < k.reach * (a.near ? 1.1 : 1);
        if (Math.abs(a.x - eye.x) > speck || Math.abs(a.z - eye.z) > speck || !view.sees(a.x, a.y + r * 0.5, a.z, r)) return;
        if (a.near) this.pose(k, a, i, k.nearBody, k.nearLimbs, near++);
        else this.pose(k, a, i, k.body, k.limbs, far++);
      });
      for (const [b, l, n] of [[k.body, k.limbs, far], [k.nearBody, k.nearLimbs, near]] as const) {
        b.count = n; l.count = n * L;
        b.visible = l.visible = n > 0;
        uploadUsed(b); uploadUsed(l);
      }
    }
  }

  private turn(a: Animal, want: number, k: number) {
    let d = want - a.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    a.yaw += Math.max(-k, Math.min(k, d));
  }

  /** writes animal `i` of its kind into slot `at` of a body and a limb mesh */
  private pose(k: Kind, a: Animal, i: number, body: THREE.InstancedMesh, limbs: THREE.InstancedMesh, at: number) {
    const sp = a.sp, s = a.scale;
    const moving = a.speed > 0.05;
    let lift = 0, pitch = 0, roll = 0, breath = 1;
    const gait = (a.gait ?? 0) * (2.2 / Math.max(0.2, k.mounts[0][1] * 2)) * 3, four = sp.body !== 'bird' && !sp.hop && k.mounts.length === 4, gallop = four && a.state === 'flee';
    // (a flap and a glide, the big slow ones higher up)
    const glide = a.state === 'fly' && a.alt > 3 ? Math.max(0, Math.min(1, Math.sin(a.phase * 0.75 + i * 1.9) * 3)) : 0;
    if (sp.body === 'bird') {
      // pecking while idle on land, a bob while walking
      if (a.state === 'idle' && !a.swim) pitch = Math.max(0, Math.sin(a.phase * 2.3 + i)) > 0.8 ? 0.5 : 0;
      if (moving && a.state !== 'fly') { lift = Math.abs(Math.sin(a.phase * 14)) * 0.02 * s; roll = Math.sin(a.phase * 14) * 0.07; }
      if (a.state === 'fly') { lift = -Math.sin(a.phase * (a.alt > 3 ? 12 : 20) - 0.5) * 0.045 * s * (1 - glide); roll = Math.sin(a.phase * 0.9 + i) * 0.22 * glide; }
    } else if (sp.hop && moving) {
      const hop = Math.abs(Math.sin(a.phase * (a.state === 'flee' ? 7 : 5)));
      lift = hop * (sp.id === 'kangaroo' ? 0.6 : 0.18);
      pitch = (hop - 0.5) * 0.25;
    } else if (a.state === 'idle' && (sp.id === 'cow' || sp.id === 'sheep' || sp.id === 'deer' || sp.id === 'sika' || sp.id === 'goat' || sp.id === 'camel' || sp.id === 'buffalo' || sp.id === 'moose')) {
      // grazing: lean the whole animal a touch nose-down now and then
      const u = Math.sin(a.phase * 0.5 + i); pitch = 0.12 * Math.max(0, Math.min(1, (u - 0.15) * 4)) + (u > 0.4 ? Math.sin(a.phase * 5) * 0.012 : 0);
    } else if (gallop && moving) {
      // flat out: rocking from the back legs to the front, off the ground in the middle of it
      pitch = Math.sin(gait) * 0.13; lift = Math.max(0, Math.sin(gait + 1.2)) * k.mounts[0][1] * 0.22 * s;
    } else if (four && moving) { roll = Math.sin(gait) * 0.025; lift = Math.abs(Math.sin(gait)) * k.mounts[0][1] * 0.035 * s; }
    if (!moving && four) breath = 1 + Math.sin(a.phase * 2.1 + i) * 0.012;
    if (four) {
      // its feet are out at the ends of it: up enough that tipping doesn't put them in the ground, and along the slope
      const mz = Math.abs(k.mounts[0][2]) * s;
      lift += Math.abs(pitch) * mz * (gallop ? 1 : 0.6) + Math.abs(roll) * Math.abs(k.mounts[0][0]) * s;
      if (a.near) { const fx = Math.sin(a.yaw) * mz, fz = Math.cos(a.yaw) * mz, r = this.world.terrainAt(a.x + fx, a.z + fz) - this.world.terrainAt(a.x - fx, a.z - fz); if (Math.abs(r) < mz * 2) pitch -= Math.atan2(r, mz * 2); }
    }
    ea.set(pitch, a.yaw, roll, 'YXZ');
    qa.setFromEuler(ea);
    mR.compose(va.set(a.x, a.y + lift, a.z), qa, sa.set(s * breath, s, s));
    body.setMatrixAt(at, mR);
    const n = k.mounts.length;
    for (let m = 0; m < n; m++) {
      const [mx, my, mz, f] = k.mounts[m];
      if (sp.body === 'bird') {
        // wings: folded back along the body, or flapping
        const flap = a.state === 'fly' ? Math.sin(a.phase * (a.alt > 3 ? 12 : 20)) * 0.9 * (1 - glide) + 0.12 * glide : 0;
        const fold = a.fold;
        wingPose(mL, k.mounts[m], fold, flap);
      } else {
        // legs swing in diagonal pairs; hoppers tuck them together
        const diag = (m === 0 || m === 3) ? 1 : -1;
        const swing = moving ? (sp.hop ? -Math.abs(Math.sin(a.phase * 6)) * 0.6 : gallop ? Math.sin(gait + (mz > 0 ? 0 : 2.2) + (mx > 0 ? 0.35 : 0)) * 0.85 : Math.sin(gait) * 0.55 * diag) : 0;
        ea.set(swing, 0, 0, 'YXZ');
        qa.setFromEuler(ea);
        mL.compose(va.set(mx, my, mz), qa, sa.set(f, f, f));
      }
      mT.multiplyMatrices(mR, mL);
      limbs.setMatrixAt(at * n + m, mT);
    }
  }
}
