import { COAL } from '../render/style';
import { cast } from '../render/castshadow';
import * as THREE from 'three';
import { mulberry32 } from '../core/math';
import type { MapData } from '../geo/mapdata';
import type { RegionId } from '../geo/region';
import { pointInRing, lineLength, segDist, type Pts } from '../geo/geom';
import type { World } from '../world/collision';
import { openGround } from '../world/props';
import type { Actor, Session } from '../game/session';
import { gatherPieces } from '../render/rig';
import { toon } from '../render/toon';
import { bake, box, sphere, personParts, RIG, type PersonParts } from './meshes';

// The locals: two dozen one-of-a-kind characters (a balloon seller, a living statue, a man
// walking five dogs, a window cleaner halfway up a tower, an astronaut moonwalking across a
// plaza…). Each square mile gets a few of them, picked by the place's own dice, so every map has a
// different handful and nobody turns up twice in the same one. Each stands where they belong (the
// angler at the water's edge, the crossing guard at a crossing, the mountaineer out in the wilds)
// and does their thing; roll up to one and they wave, and they join your collection of locals met.

/** where someone can be: open plazas, parks, pavements, the water's edge, tall facades, the wilds */
export type SpotKind = 'plaza' | 'park' | 'ped' | 'street' | 'crossing' | 'food' | 'water' | 'beach' | 'tall' | 'wild' | 'station' | 'arena';

export interface Spot {
  kind: SpotKind; x: number; z: number; y: number; yaw: number;
  /** walkers: a stretch of path to stroll up and down (x, z pairs) */
  route?: number[];
  /** facades: the building's height above the ground here */
  top?: number;
  /** stadiums: what the home team plays, and its colours */
  sport?: Sport; kit?: [number, number];
}

interface Look {
  skin: number; shirt: number; pants: number; shoe: number;
  sleeve?: number; hair: number; hairC?: number; scale?: number;
  /** extra pieces on the head (hats, helmets), in neck space */
  hat?: P[];
  /** extra pieces on the torso (aprons, vests, ties), in chest space */
  wear?: P[];
  /** replaces the hands' colour (gloves) */
  hands?: number;
  /** hide the head (a helmet replaces it) */
  noHead?: boolean;
}

/** what a character does each frame: pose the rig, move props */
type Anim = (c: Local, t: number, dt: number, ses: Session) => void;

export interface CharDef {
  id: string;
  name: string;
  blurb: string;
  where: SpotKind[];
  /** how often they're considered at all (0..1) */
  chance: number;
  region?: Partial<Record<RegionId, number>>;
  /** weight multiplier at night */
  night?: number;
  look: Look;
  /** walks a short stretch of path back and forth at this speed (m/s) */
  walks?: number;
  /** turns to face a skater who comes close */
  faces?: boolean;
  build?: (c: Local) => void;
  anim: Anim;
}

// ---- geometry helpers ---------------------------------------------------------

type P = [THREE.BufferGeometry, number];
const B = (w: number, h: number, d: number, x = 0, y = 0, z = 0): THREE.BufferGeometry => box(w, h, d, x, y, z);
const S = (r: number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, seg = 10) => sphere(r, x, y, z, sx, sy, sz, seg);
const C = (rt: number, rb: number, h: number, x = 0, y = 0, z = 0, seg = 10) => new THREE.CylinderGeometry(rt, rb, h, seg).translate(x, y, z);
const CONE = (r: number, h: number, x = 0, y = 0, z = 0, seg = 10) => new THREE.ConeGeometry(r, h, seg).translate(x, y, z);
const TOR = (r: number, t: number, x = 0, y = 0, z = 0, seg = 14) => new THREE.TorusGeometry(r, t, 6, seg).rotateX(Math.PI / 2).translate(x, y, z);
/** a thin rod from a to b */
function ROD(r: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, seg = 5) {
  const a = new THREE.Vector3(ax, ay, az), b = new THREE.Vector3(bx, by, bz), d = b.clone().sub(a), L = d.length();
  const g = new THREE.CylinderGeometry(r, r, L, seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return g.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
}

let MAT: THREE.Material | null = null;
const mat = () => (MAT ??= toon(0xffffff, { vertexColors: true, detail: false, volume: true }));
function mesh(parts: P[]) {
  const m = new THREE.Mesh(bake(parts.map(([g, c]) => ({ g, c, paint: false }))), mat());
  m.frustumCulled = false;
  return m;
}
/** a person part in a colour: the paintable bits take it, the fixed details (eyes, soles) stay */
function tint(g: THREE.BufferGeometry, hex: number) {
  const o = g.clone();
  const col = o.getAttribute('color') as THREE.BufferAttribute, pm = o.getAttribute('paint') as THREE.BufferAttribute;
  const c = new THREE.Color(hex);
  const a = new Float32Array(col.array as Float32Array);
  for (let i = 0; i < col.count; i++) if (pm.getX(i) > 0.5) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  o.setAttribute('color', new THREE.BufferAttribute(a, 3));
  const m = new THREE.Mesh(o, mat());
  m.frustumCulled = false;
  return m;
}

// ---- the rig ------------------------------------------------------------------

const v = new THREE.Vector3(), v2 = new THREE.Vector3();

/** a person as a hierarchy of joints (same proportions as the crowd's people) */
class Rig {
  root = new THREE.Group();
  hips = new THREE.Group(); chest = new THREE.Group(); neck = new THREE.Group();
  sh = [new THREE.Group(), new THREE.Group()]; el = [new THREE.Group(), new THREE.Group()]; wr = [new THREE.Group(), new THREE.Group()];
  th = [new THREE.Group(), new THREE.Group()]; kn = [new THREE.Group(), new THREE.Group()]; an = [new THREE.Group(), new THREE.Group()];
  // the current pose (index 0 = left, at +x)
  p = { sh: [0, 0], el: [0, 0], ab: [0, 0], th: [0, 0], kn: [0, 0], la: [0, 0], lean: 0, twist: 0, roll: 0, hx: 0, hy: 0, lift: 0 };
  constructor(L: Look, parts: PersonParts) {
    const s = L.scale ?? 1;
    this.root.scale.setScalar(s);
    this.root.add(this.hips);
    this.hips.position.y = RIG.hip;
    this.hips.add(this.chest);
    this.chest.position.y = 0.86 - RIG.hip;
    this.chest.add(tint(parts.torso, L.shirt));
    if (L.wear) this.chest.add(mesh(L.wear));
    this.chest.add(this.neck);
    this.neck.position.y = 1.45 - 0.86;
    if (!L.noHead) this.neck.add(tint(parts.head, L.skin));
    if (L.hair >= 0) this.neck.add(tint(parts.hair[L.hair], L.hairC ?? 0x1c1420));
    if (L.hat) this.neck.add(mesh(L.hat));
    for (const o of [...this.sh, ...this.el, ...this.wr, ...this.th, ...this.kn, ...this.an, this.chest, this.neck]) o.rotation.order = 'YXZ';
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1;
      this.chest.add(this.sh[i]);
      this.sh[i].position.set(side * RIG.shoulderX, RIG.shoulderY - 0.86, 0);
      this.sh[i].add(tint(parts.upperArm, L.sleeve ?? L.shirt), this.el[i]);
      this.el[i].position.y = -RIG.upper;
      this.el[i].add(tint(parts.forearm, L.sleeve ?? L.shirt), this.wr[i]);
      this.wr[i].position.y = -RIG.fore;
      this.wr[i].add(tint(parts.hand, L.hands ?? L.skin));
      this.hips.add(this.th[i]);
      this.th[i].position.x = side * 0.1;
      this.th[i].add(tint(parts.thigh, L.pants), this.kn[i]);
      this.kn[i].position.y = -RIG.thigh;
      this.kn[i].add(tint(parts.shin, L.pants), this.an[i]);
      this.an[i].position.y = -RIG.shin;
      this.an[i].add(tint(parts.shoe, L.shoe));
    }
    this.rest();
  }
  /** standing easy */
  rest() {
    const p = this.p;
    for (let i = 0; i < 2; i++) { p.sh[i] = 0.05; p.el[i] = -0.15; p.ab[i] = 0.08; p.th[i] = 0; p.kn[i] = 0.04; p.la[i] = 0; }
    p.lean = 0; p.twist = 0; p.roll = 0; p.hx = 0; p.hy = 0; p.lift = 0;
    return p;
  }
  /** a walking stride at cycle phase ph with stride amplitude A */
  gait(ph: number, A = 0.4, arms = 1) {
    const p = this.p, sn = Math.sin(ph), cs = Math.cos(ph);
    for (let i = 0; i < 2; i++) {
      const s1 = i === 0 ? sn : -sn, c1 = i === 0 ? cs : -cs;
      p.th[i] = -s1 * A;
      p.kn[i] = 0.08 + 0.95 * Math.pow(Math.max(0, c1), 1.6) * (A / 0.4);
      if (arms) { p.sh[i] = s1 * A * 1.1 * arms; p.el[i] = -0.3 - 0.3 * Math.max(0, -s1); }
    }
    p.lift = Math.cos(2 * ph) * 0.02;
    p.twist = -sn * 0.15;
  }
  apply() {
    const p = this.p;
    this.hips.position.y = RIG.hip + p.lift;
    this.chest.rotation.set(p.lean, p.twist, p.roll);
    this.neck.rotation.set(p.hx, p.hy, 0);
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1;
      this.sh[i].rotation.set(p.sh[i], 0, side * p.ab[i]);
      this.el[i].rotation.set(p.el[i], 0, 0);
      this.th[i].rotation.set(p.th[i], 0, side * (0.03 + p.la[i]));
      this.kn[i].rotation.set(p.kn[i], 0, 0);
      this.an[i].rotation.set(-(p.th[i] + p.kn[i]) * 0.85, 0, 0);
    }
  }
  /** where a hand is, in the root's own frame (call after apply) */
  hand(i: number, out: THREE.Vector3) {
    this.root.updateMatrixWorld(true);
    this.wr[i].getWorldPosition(out);
    out.y -= 0.06;
    return this.root.worldToLocal(out);
  }
}

/** one character placed in this square */
export class Local {
  readonly g = new THREE.Group();
  /** fixed props at their spot (easels, carts, benches), in the spot's frame */
  readonly base = new THREE.Group();
  rig: Rig;
  x: number; y: number; z: number; yaw: number;
  t = 0;
  /** walkers: distance along the route, direction */
  s = 0; dir: 1 | -1 = 1;
  /** a wave for the skater, seconds left */
  waveT = 0;
  met = false;
  on = false;
  /** whatever the character keeps for its animation */
  d: Record<string, any> = {};
  constructor(readonly def: CharDef, readonly spot: Spot, readonly parts: PersonParts, readonly world: World, readonly rnd: () => number) {
    this.rig = new Rig(def.look, parts);
    this.x = spot.x; this.y = spot.y; this.z = spot.z; this.yaw = spot.yaw;
    this.base.position.set(spot.x, spot.y, spot.z);
    this.base.rotation.y = spot.yaw;
    this.g.add(this.base, this.rig.root); cast.follow(this.rig.root);
    if (spot.route) this.s = lineLength(spot.route) * 0.5;
    this.t = rnd() * 30;
    def.build?.(this);
    this.place();
    gatherPieces(this.g);
  }
  place() {
    this.rig.root.position.set(this.x, this.y, this.z);
    this.rig.root.rotation.y = this.yaw;
  }
  /** walk the route at speed sp; returns the stride phase */
  stroll(dt: number, sp: number) {
    const r = this.spot.route!, L = lineLength(r);
    this.s += this.dir * sp * dt;
    if (this.s > L - 1) this.dir = -1; else if (this.s < 1) this.dir = 1;
    routeAt(r, this.s, pt);
    this.x = pt.x; this.z = pt.z;
    // (a height that ever went bad would stick through the hint: start the search afresh then)
    const y = this.world.groundAt(pt.x, pt.z, Number.isFinite(this.y) ? this.y + 1 : Infinity);
    if (Number.isFinite(y)) this.y = y; else if (!Number.isFinite(this.y)) this.y = this.world.terrain.at(pt.x, pt.z) || 0;
    const want = Math.atan2(pt.dx * this.dir, pt.dz * this.dir);
    let dy = want - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += dy * Math.min(1, dt * 4);
    this.d.ph = (this.d.ph ?? 0) + (sp * Math.PI) / (2 * RIG.hip * Math.sin(0.4)) * dt;
    return this.d.ph as number;
  }
}

const pt = { x: 0, z: 0, dx: 0, dz: 1 };
function routeAt(pts: number[], s: number, out: typeof pt) {
  let acc = 0;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3], l = Math.hypot(bx - ax, bz - az);
    if (acc + l >= s || i + 4 >= pts.length) {
      const t = l > 0 ? Math.min(1, Math.max(0, (s - acc) / l)) : 0;
      out.x = ax + (bx - ax) * t; out.z = az + (bz - az) * t; out.dx = (bx - ax) / (l || 1); out.dz = (bz - az) / (l || 1);
      return;
    }
    acc += l;
  }
}

// ---- small shared props --------------------------------------------------------

const BUBBLE = [new THREE.Color(0xcff4ff), new THREE.Color(0xffc8f0)];
const WHITE = 0xfaf8ff, GOLD = 0xf2c14a, BLACK = 0x302a5c, HIVIS = 0xd8ff2a, ORANGE = 0xff7a1a;
const tri = (t: number) => 1 - Math.abs(((t % 2) + 2) % 2 - 1) * 2; // -1..1 triangle wave
const sw = (t: number, a = 1) => Math.sin(t) * a;
function line(color = COAL, n = 2) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color }));
  l.frustumCulled = false;
  return l;
}
function setLine(l: THREE.Line, ...pts: THREE.Vector3[]) {
  const a = l.geometry.getAttribute('position') as THREE.BufferAttribute;
  pts.forEach((p, i) => a.setXYZ(i, p.x, p.y, p.z));
  a.needsUpdate = true;
}
const tophat = (c = BLACK, band = 0xd8323c): P[] => [[C(0.17, 0.17, 0.02, 0, 0.29, 0, 14), c], [C(0.11, 0.11, 0.2, 0, 0.4, 0, 14), c], [C(0.112, 0.112, 0.04, 0, 0.32, 0, 14), band]];
const beret = (c: number): P[] => [[S(0.16, 0.02, 0.3, -0.01, 1, 0.35, 1), c], [C(0.01, 0.01, 0.04, 0.02, 0.36, 0), c]];
const hardhat = (c: number): P[] => [[S(0.16, 0, 0.25, 0, 1, 0.75, 1.05), c], [C(0.19, 0.19, 0.02, 0, 0.22, 0.02, 14), c]];
const vest = (c: number, stripe = 0xe8e8e8): P[] => [
  [new THREE.CylinderGeometry(0.235, 0.205, 0.46, 10).scale(1, 1, 0.72).translate(0, 0.3, 0), c],
  [new THREE.CylinderGeometry(0.237, 0.237, 0.04, 10).scale(1, 1, 0.73).translate(0, 0.24, 0), stripe],
  [new THREE.CylinderGeometry(0.235, 0.235, 0.04, 10).scale(1, 1, 0.73).translate(0, 0.4, 0), stripe],
];
const skirt = (c: number, h = 0.36, y = 0.02): P[] => [[C(0.21, 0.29, h, 0, y - h / 2 + 0.06, 0, 12).scale(1, 1, 0.8), c]];
const apron = (c: number): P[] => [[B(0.3, 0.55, 0.02, 0, 0.12, 0.15), c], [B(0.42, 0.03, 0.3, 0, 0.3, 0.0), c]];

// ---- the cast -----------------------------------------------------------------

export const CHARACTERS: CharDef[] = [
  {
    id: 'balloons', name: 'The Balloon Seller', blurb: 'a whole sky on strings', where: ['plaza', 'park', 'beach', 'ped'], chance: 0.8,
    look: { skin: 0xe0a878, shirt: 0xff5a8a, pants: 0x3b4a7a, shoe: 0xffd24a, hair: 2, hairC: 0x2fb0a0 }, faces: true,
    build(c) {
      const cols = [0xff3b4e, 0xffd24a, 0x2f8bff, 0x3cd38a, 0xff8ac0, 0xa75cff, 0xff8a3c, 0x22e4ff];
      const bunch = new THREE.Group(); c.d.bunch = bunch; c.d.balls = [];
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4, r = 0.18 + (i % 3) * 0.14, h = 1.45 + (i % 4) * 0.22;
        const bx = Math.sin(a) * r, bz = Math.cos(a) * r;
        const b = mesh([[S(0.17, 0, 0, 0, 0.9, 1.1, 0.9, 12), cols[i % cols.length]], [CONE(0.03, 0.05, 0, -0.2, 0), cols[i % cols.length]]]);
        b.position.set(bx, h, bz);
        bunch.add(b, mesh([[ROD(0.003, 0, 0, 0, bx, h - 0.2, bz), WHITE]]));
        c.d.balls.push(b);
      }
      c.rig.root.add(bunch);
    },
    anim(c, t) {
      const p = c.rig.rest();
      p.sh[1] = -1.35; p.el[1] = -0.5; p.ab[1] = 0.2; p.hy = sw(t * 0.4, 0.6); p.lift = sw(t * 1.3, 0.01);
      p.sh[0] = 0.1 + sw(t * 0.7, 0.1);
      c.rig.apply();
      c.rig.hand(1, v);
      c.d.bunch.position.copy(v);
      c.d.bunch.rotation.set(sw(t * 0.9, 0.06), t * 0.1, sw(t * 1.1, 0.08));
      c.d.balls.forEach((b: THREE.Mesh, i: number) => { b.rotation.y = t * 0.3 + i; b.position.y += sw(t * 1.7 + i, 0.0015); });
    },
  },
  {
    id: 'statue', name: 'The Living Statue', blurb: 'gold from head to toe, and not a twitch… mostly', where: ['plaza', 'ped'], chance: 0.6,
    region: { eu: 1.5, med: 1.8, uk: 1.3 },
    look: { skin: GOLD, shirt: GOLD, pants: GOLD, shoe: GOLD, hair: -1, hands: GOLD, hat: [[S(0.15, 0, 0.21, -0.01, 1, 0.75, 1), 0xd8a030], [TOR(0.15, 0.03, 0, 0.27, 0), 0x6a9a2a]], wear: [[C(0.24, 0.32, 0.5, 0, 0.0, 0, 12).scale(1, 1, 0.75), 0xe0b040]] },
    build(c) {
      c.base.add(mesh([[B(0.8, 0.5, 0.8, 0, 0.25, 0), 0xe8e0d0], [B(0.9, 0.06, 0.9, 0, 0.5, 0), 0xd8d0c0], [C(0.16, 0.12, 0.1, 0.6, 0.05, 0.5, 10), 0x6a4a2a]]));
      c.d.k = 0;
      c.d.poses = [
        { sh: [0.1, -2.9], el: [-0.1, -0.1], ab: [0.1, 0.25], hy: 0.4, hx: -0.2 },
        { sh: [-1.5, -1.5], el: [-1.4, -1.4], ab: [0.3, 0.3], hy: 0, hx: 0.15 },
        { sh: [-1.6, 0.2], el: [0, -1.8], ab: [1.2, 0.3], hy: -0.7, hx: 0 },
      ];
    },
    anim(c, t, dt) {
      const p = c.rig.rest();
      const P = c.d.poses;
      // frozen, then every nine seconds a quick robotic shift into the next pose
      const k = Math.floor(t / 9), u = (t % 9);
      const a = P[k % 3], b = P[(k + 1) % 3];
      const m = u < 8.2 ? 0 : Math.min(1, Math.floor((u - 8.2) / 0.8 * 4) / 3);
      for (let i = 0; i < 2; i++) { p.sh[i] = a.sh[i] + (b.sh[i] - a.sh[i]) * m; p.el[i] = a.el[i] + (b.el[i] - a.el[i]) * m; p.ab[i] = a.ab[i] + (b.ab[i] - a.ab[i]) * m; }
      p.hy = a.hy + (b.hy - a.hy) * m; p.hx = a.hx + (b.hx - a.hx) * m;
      c.rig.apply();
      c.rig.root.position.y = c.y + 0.53;
      void dt;
    },
  },
  {
    id: 'juggler', name: 'The Juggler', blurb: 'three balls, never two', where: ['plaza', 'ped', 'park'], chance: 0.8,
    look: { skin: 0xf2c49b, shirt: 0x7a2cff, sleeve: 0xffd24a, pants: 0xd8323c, shoe: 0x2a2838, hair: -1, hat: [[CONE(0.12, 0.3).rotateZ(0.7).translate(-0.2, 0.4, 0), 0xd8323c], [CONE(0.12, 0.3).rotateZ(-0.7).translate(0.2, 0.4, 0), 0xffd24a], [S(0.15, 0, 0.245, 0, 1, 0.56, 1), 0x7a2cff], [S(0.04, -0.31, 0.5, 0), 0xffd24a], [S(0.04, 0.31, 0.5, 0), 0xd8323c]] },
    faces: true,
    build(c) {
      c.d.balls = [0xff3b4e, 0x22e4ff, 0xb4ff3a].map((col) => { const b = mesh([[S(0.055, 0, 0, 0, 1, 1, 1, 8), col]]); c.rig.root.add(b); return b; });
    },
    anim(c, t) {
      const p = c.rig.rest(), f = 1.5;
      for (let i = 0; i < 2; i++) {
        const k = Math.sin(t * f * Math.PI * 2 + i * Math.PI);
        p.sh[i] = -0.55 + k * 0.12; p.el[i] = -1.25 - k * 0.15; p.ab[i] = 0.12;
      }
      p.hx = -0.35; p.lift = Math.abs(sw(t * f * Math.PI * 2, 0.015));
      c.rig.apply();
      // a cascade: each ball flies from one hand to the other in turn
      c.d.balls.forEach((b: THREE.Mesh, i: number) => {
        const u = (t * f + i / 3) % 1, from = Math.floor(t * f + i / 3) % 2 ? 1 : -1;
        b.position.set(from * 0.2 * (1 - 2 * u), 1.1 + 4 * u * (1 - u) * 0.75, 0.38);
      });
    },
  },
  {
    id: 'unicycle', name: 'The Unicyclist', blurb: 'one wheel, no brakes, total confidence', where: ['ped', 'plaza', 'park'], chance: 0.6, walks: 1.6,
    look: { skin: 0xc68a5e, shirt: 0x3cd38a, pants: 0x2a2838, shoe: 0xff3b4e, hair: 0, hairC: 0xff5a8a, hat: hardhat(0xff8a3c) },
    build(c) {
      const wheel = mesh([[TOR(0.28, 0.035, 0, 0, 0, 18).rotateZ(Math.PI / 2), COAL], ...[0, 1, 2, 3].map((k): P => [ROD(0.008, 0, Math.cos(k * 0.785) * 0.27, Math.sin(k * 0.785) * 0.27, 0, -Math.cos(k * 0.785) * 0.27, -Math.sin(k * 0.785) * 0.27), 0xc9ccd6]), [C(0.04, 0.04, 0.12, 0, 0, 0).rotateZ(Math.PI / 2), 0xc9ccd6]]);
      wheel.position.y = 0.31;
      c.d.wheel = wheel;
      const frame = mesh([[ROD(0.02, 0, 0.31, 0, 0, 1.0, 0), 0xc9ccd6], [B(0.12, 0.05, 0.28, 0, 1.03, 0), BLACK]]);
      c.rig.root.add(wheel, frame);
    },
    anim(c, t, dt) {
      c.stroll(dt, c.def.walks!);
      const p = c.rig.rest(), a = c.s / 0.31;
      c.d.wheel.rotation.x = a * c.dir;
      for (let i = 0; i < 2; i++) {
        const ph = a + i * Math.PI;
        p.th[i] = -1.1 + Math.sin(ph) * 0.35; p.kn[i] = 1.2 + Math.cos(ph) * 0.35;
        p.sh[i] = -0.3 + sw(t * 2.3 + i, 0.4); p.ab[i] = 1.25 + sw(t * 3.1 + i * 2, 0.25); p.el[i] = -0.2;
      }
      p.roll = sw(t * 2.1, 0.08); p.lean = sw(t * 1.7, 0.06);
      c.rig.apply();
      c.rig.hips.position.y = 1.08 + 0.03;
      c.place();
    },
  },
  {
    id: 'guard', name: 'The Crossing Guard', blurb: 'traffic stops when the lollipop goes up', where: ['crossing'], chance: 0.9,
    region: { uk: 2.5, oceania: 2, na: 1.5 },
    look: { skin: 0xf6d6b8, shirt: HIVIS, pants: 0x2a2838, shoe: BLACK, hair: 1, hairC: 0xe8e4dc, hat: [[S(0.155, 0, 0.26, 0, 1, 0.55, 1), WHITE], [C(0.12, 0.12, 0.02, 0, 0.24, 0.1, 12).scale(1, 1, 1.3), BLACK]], wear: [[C(0.24, 0.33, 0.62, 0, 0.0, 0, 12).scale(1, 1, 0.76), HIVIS], [C(0.335, 0.335, 0.05, 0, -0.2, 0, 12).scale(1, 1, 0.77), 0xe8e8e8], [C(0.31, 0.31, 0.05, 0, -0.04, 0, 12).scale(1, 1, 0.77), 0xe8e8e8]] },
    faces: true,
    build(c) {
      c.d.sign = mesh([[ROD(0.02, 0, 0, 0, 0, 1.5, 0), WHITE], [C(0.3, 0.3, 0.03, 0, 1.75, 0, 18).rotateX(Math.PI / 2).translate(0, 1.75 * 0, 0), 0xfaf8ff], [C(0.26, 0.26, 0.035, 0, 0, 0, 18).rotateX(Math.PI / 2).translate(0, 0, 0), 0xe8323c]]);
      // the disc sits at the top of the pole
      (c.d.sign as THREE.Mesh).geometry = bake([
        { g: ROD(0.02, 0, 0, 0, 0, 1.5, 0), c: WHITE, paint: false },
        { g: C(0.3, 0.3, 0.03, 0, 0, 0, 18).rotateX(Math.PI / 2).translate(0, 1.75, 0), c: 0xfaf8ff, paint: false },
        { g: C(0.26, 0.26, 0.035, 0, 0, 0, 18).rotateX(Math.PI / 2).translate(0, 1.75, 0), c: 0xe8323c, paint: false },
        { g: B(0.32, 0.07, 0.04, 0, 1.75, 0), c: WHITE, paint: false },
      ]);
      c.rig.root.add(c.d.sign);
    },
    anim(c, t) {
      const p = c.rig.rest();
      // every twelve seconds: step out, lollipop high
      const u = t % 12, up = u > 7 && u < 11 ? Math.min(1, (u - 7) * 2, (11 - u) * 2) : 0;
      p.sh[1] = -0.6 - up * 1.9; p.el[1] = -1.2 + up * 1.0; p.ab[1] = 0.15;
      p.sh[0] = up * -0.9 + sw(t * 6, 0.25) * up; p.el[0] = -0.3; p.ab[0] = 0.3 + up * 0.5;
      p.hy = up ? sw(t * 0.8, 0.7) : sw(t * 0.3, 0.3);
      c.rig.apply();
      c.rig.hand(1, v);
      c.d.sign.position.set(v.x, v.y - 0.5 - up * 0.3, v.z + 0.02);
    },
  },
  {
    id: 'chef', name: 'The Pizza Chef', blurb: 'spins the dough higher every time', where: ['food', 'ped', 'plaza'], chance: 0.7,
    region: { med: 2.5, eu: 1.3, na: 1.2 },
    look: { skin: 0xe0a878, shirt: WHITE, pants: 0x2a2838, shoe: BLACK, hair: -1, hat: [[C(0.15, 0.13, 0.12, 0, 0.3, 0), WHITE], [S(0.17, 0, 0.45, 0, 1, 0.7, 1), WHITE]], wear: [...apron(0xf6f6f2), [TOR(0.08, 0.03, 0, 0.56, 0.02), 0xd8323c], [S(0.04, 0.0, 0.34, 0.2, 1.3, 0.6, 0.6), 0x3a2418]] },
    faces: true,
    build(c) {
      c.d.dough = mesh([[C(0.22, 0.22, 0.02, 0, 0, 0, 16), 0xf2e0b0], [TOR(0.21, 0.02, 0, 0.005, 0, 16), 0xe0b070]]);
      c.rig.root.add(c.d.dough);
      c.base.add(mesh([[B(1.1, 0.85, 0.6, 0, 0.425, 0.9), 0xd8c0a0], [B(1.14, 0.04, 0.64, 0, 0.87, 0.9), 0xeae0d0], [C(0.18, 0.18, 0.02, -0.2, 0.9, 0.9, 14), 0xd8323c], [C(0.14, 0.14, 0.02, 0.25, 0.9, 0.85, 14), 0xf2e0b0]]));
    },
    anim(c, t) {
      const p = c.rig.rest();
      const u = t % 3.2, toss = u > 2.2 ? (u - 2.2) / 1.0 : 0; // 0..1 while in the air
      p.sh[0] = p.sh[1] = -2.5 + (toss ? 0 : sw(t * 8, 0.08)); p.el[0] = p.el[1] = -0.5; p.ab[0] = p.ab[1] = 0.35;
      p.hx = -0.5 - toss * 0.3;
      c.rig.apply();
      c.rig.hand(0, v); c.rig.hand(1, v2); v.add(v2).multiplyScalar(0.5);
      c.d.dough.position.set(v.x, v.y + 0.1 + 4 * toss * (1 - toss) * 1.4, v.z);
      c.d.dough.rotation.set(toss * 6, t * 9, 0);
    },
  },
  {
    id: 'painter', name: 'The Painter', blurb: 'is painting you, right now, badly', where: ['park', 'water', 'plaza'], chance: 0.7,
    region: { eu: 1.6, med: 1.3 },
    look: { skin: 0xf6d6b8, shirt: 0xe8e0f8, pants: 0x6a7a9a, shoe: 0x6a4a2a, hair: 4, hairC: 0xb08040, hat: beret(0xd8323c), wear: [[B(0.38, 0.5, 0.02, 0, 0.25, 0.15), 0xeae6dc], [S(0.03, 0.08, 0.3, 0.165), 0x2f8bff], [S(0.025, -0.05, 0.18, 0.165), 0xff3b4e], [S(0.02, 0.1, 0.12, 0.165), 0xffd24a]] },
    build(c) {
      const cols = [0x2f8bff, 0xffd24a, 0x3cd38a, 0xff8ac0, 0x22e4ff];
      c.base.add(mesh([
        [ROD(0.02, -0.35, 0, 0.55, -0.1, 1.75, 0.75), 0x8a5a30], [ROD(0.02, 0.35, 0, 0.55, 0.1, 1.75, 0.75), 0x8a5a30], [ROD(0.02, 0, 0, 1.15, 0, 1.6, 0.8), 0x8a5a30],
        [B(0.8, 0.04, 0.08, 0, 0.95, 0.68), 0x8a5a30],
        [B(0.78, 0.62, 0.03).rotateX(-0.12).translate(0, 1.3, 0.7), 0xfaf8f0],
        ...cols.map((col, i): P => [B(0.6 - i * 0.07, 0.07, 0.01, -0.03 + i * 0.02, 0.18 - i * 0.09, 0).rotateX(-0.12).translate(0, 1.3, 0.685), col]),
        [S(0.12, 0.15, 1.2, 0.68, 1, 1, 0.1), 0xffd24a],
      ]));
      c.d.palette = mesh([[C(0.16, 0.16, 0.015, 0, 0, 0, 12).scale(1.3, 1, 1), 0xd8b080], ...[0xff3b4e, 0x2f8bff, 0xffd24a, 0x3cd38a].map((col, i): P => [S(0.03, Math.cos(i * 1.2) * 0.11, 0.015, Math.sin(i * 1.2) * 0.09, 1, 0.4, 1, 6), col])]);
      c.d.brush = mesh([[ROD(0.008, 0, 0, 0, 0, 0.26, 0.1), 0x8a5a30], [S(0.015, 0, 0.27, 0.105), 0x2f8bff]]);
      c.rig.root.add(c.d.palette, c.d.brush);
    },
    anim(c, t) {
      const p = c.rig.rest();
      // dab, dab, step back and squint
      const u = t % 10, look = u > 7.5;
      p.sh[1] = look ? -0.4 : -1.25 + sw(t * 5, 0.15); p.el[1] = look ? -1.6 : -0.6 + sw(t * 7, 0.2); p.ab[1] = 0.05;
      p.sh[0] = -0.6; p.el[0] = -1.3; p.ab[0] = 0.3;
      p.hx = look ? -0.1 : 0.1; p.hy = look ? sw(t * 2, 0.15) : 0; p.lean = look ? -0.12 : 0.05;
      if (look) { p.th[0] = 0.25; p.kn[1] = 0.25; }
      c.rig.apply();
      c.rig.hand(0, v); c.d.palette.position.copy(v);
      c.rig.hand(1, v); c.d.brush.position.copy(v);
      c.d.brush.rotation.x = look ? 0.6 : -0.3;
    },
  },
  {
    id: 'sax', name: 'The Saxophonist', blurb: 'plays the same eight bars until you tip', where: ['ped', 'station', 'plaza', 'water'], chance: 0.8,
    region: { na: 1.4, eu: 1.2 },
    look: { skin: 0x6e4630, shirt: 0x6a4a8a, pants: BLACK, shoe: 0xc8643c, hair: -1, hat: [[C(0.16, 0.16, 0.02, 0, 0.27, 0, 14), 0x2a2838], [C(0.11, 0.12, 0.12, 0, 0.33, 0, 14), 0x2a2838], [C(0.122, 0.122, 0.03, 0, 0.3, 0, 14), 0xffd24a]] },
    faces: false,
    build(c) {
      const sax = mesh([
        [ROD(0.03, 0, 0.0, 0, 0, -0.5, 0.02), GOLD], [TOR(0.07, 0.03, 0, 0, 0, 10).rotateZ(Math.PI / 2).translate(0, -0.55, 0.06), GOLD],
        [ROD(0.04, 0, -0.55, 0.13, 0, -0.35, 0.2), GOLD], [C(0.09, 0.05, 0.1, 0, -0.3, 0.22, 12), GOLD],
        [ROD(0.012, 0, 0.0, 0, 0, 0.12, -0.08), 0x2a2838],
      ]);
      c.d.sax = sax; c.rig.root.add(sax);
      c.base.add(mesh([[B(0.75, 0.1, 0.32, 0.1, 0.05, 1.0), 0x2a1a3a], [B(0.7, 0.02, 0.28, 0.1, 0.1, 1.0), 0xb02a5a], [B(0.75, 0.32, 0.03).rotateX(-0.4).translate(0.1, 0.2, 1.17), 0x2a1a3a], ...[0, 1, 2, 3, 4].map((i): P => [C(0.02, 0.02, 0.008, -0.1 + i * 0.09, 0.115, 0.95 + (i % 2) * 0.06, 8), GOLD])]));
    },
    anim(c, t) {
      const p = c.rig.rest(), beat = t * Math.PI * 2 * (112 / 60) / 2;
      p.sh[0] = -0.75; p.el[0] = -1.55; p.ab[0] = 0.1;
      p.sh[1] = -0.35; p.el[1] = -1.6; p.ab[1] = 0.25;
      p.lean = -0.1 + sw(beat, 0.08); p.hx = -0.15 + sw(beat, 0.08);
      p.kn[0] = p.kn[1] = 0.15 + Math.abs(sw(beat)) * 0.15; p.th[0] = p.th[1] = -0.08 - Math.abs(sw(beat)) * 0.08; p.lift = -Math.abs(sw(beat)) * 0.04;
      p.twist = sw(beat / 2, 0.15);
      c.rig.apply();
      c.rig.hand(0, v); c.rig.hand(1, v2);
      c.d.sax.position.set((v.x + v2.x) / 2, Math.max(v.y, v2.y) + 0.25, (v.z + v2.z) / 2 + 0.06);
      c.d.sax.rotation.set(-0.25 + p.lean, 0, 0);
    },
  },
  {
    id: 'mime', name: 'The Mime', blurb: 'stuck in an invisible box since 1987', where: ['plaza', 'ped'], chance: 0.6,
    region: { eu: 2, med: 1.2 },
    look: { skin: 0xfaf8ff, shirt: WHITE, sleeve: WHITE, pants: BLACK, shoe: BLACK, hair: -1, hands: WHITE, hat: beret(BLACK), wear: [0.05, 0.15, 0.25, 0.35, 0.45].map((y): P => [new THREE.CylinderGeometry(0.212, 0.205, 0.045, 12).scale(1.02, 1, 0.71).translate(0, y, 0), 0x1b2a52]) },
    faces: true,
    anim(c, t) {
      const p = c.rig.rest();
      const k = Math.floor(t / 6) % 3, u = t % 6;
      if (k === 0) {
        // the wall: flat palms, feeling for the edge
        for (let i = 0; i < 2; i++) { p.sh[i] = -1.45 + sw(u * 1.3 + i * 2, 0.35); p.el[i] = -0.5; p.ab[i] = 0.25 + sw(u * 0.9 + i, 0.15); }
        p.hy = sw(u * 0.7, 0.4);
      } else if (k === 1) {
        // the rope: hand over hand, leaning back
        const r = (u * 1.4) % 1;
        p.sh[0] = -1.3 + r * 0.8; p.sh[1] = -1.3 + ((r + 0.5) % 1) * 0.8; p.el[0] = p.el[1] = -0.4; p.ab[0] = p.ab[1] = 0.05;
        p.lean = -0.25; p.th[0] = -0.4; p.kn[0] = 0.3; p.th[1] = 0.2;
      } else {
        // the wind: leaning into a gale that isn't there
        p.lean = 0.4 + sw(u * 3, 0.05); p.sh[0] = -1.6; p.el[0] = -1.9; p.ab[0] = 0.1; p.sh[1] = 0.4; p.ab[1] = 0.4;
        p.th[0] = -0.5; p.kn[0] = 0.5; p.th[1] = 0.35; p.hx = 0.2;
      }
      c.rig.apply();
    },
  },
  {
    id: 'dogs', name: 'The Dog Walker', blurb: 'five dogs, five opinions about where to go', where: ['park', 'ped', 'street'], chance: 0.9, walks: 1.25,
    look: { skin: 0xf2c49b, shirt: 0x2fb0a0, pants: 0xc8b89a, shoe: 0x3a2418, hair: 5, hairC: 0xff8a3c },
    build(c) {
      const furs = [[0xc8843c, 1], [0xf6f0e0, 0.7], [0x2a2420, 1.25], [0xd8b070, 0.85], [0x8a8a96, 0.6]] as const;
      c.d.dogs = furs.map(([fur, s], i) => {
        const g = new THREE.Group();
        const body = mesh([[S(0.2, 0, 0.42, 0, 0.8, 0.75, 1.5), fur], [S(0.13, 0, 0.58, 0.3, 1, 1, 1.1), fur], [S(0.06, 0, 0.55, 0.43, 0.9, 0.8, 1), fur], [S(0.025, 0, 0.57, 0.48), COAL], [B(0.05, 0.1, 0.03, 0.08, 0.7, 0.28).rotateZ(-0.3), fur], [B(0.05, 0.1, 0.03, -0.08, 0.7, 0.28).rotateZ(0.3), fur], [TOR(0.1, 0.015, 0, 0.5, 0.24, 10), [0xff3b4e, 0x2f8bff, 0xffd24a, 0x3cd38a, 0xa75cff][i]]]);
        const legs = [0, 1, 2, 3].map((k) => { const l = mesh([[C(0.04, 0.035, 0.3, 0, -0.15, 0, 6), fur]]); l.position.set(k % 2 ? 0.09 : -0.09, 0.3, k < 2 ? 0.2 : -0.2); g.add(l); return l; });
        const tail = mesh([[ROD(0.025, 0, 0, 0, 0, 0.18, -0.12), fur]]);
        tail.position.set(0, 0.5, -0.28);
        g.add(body, tail); g.scale.setScalar(s);
        c.g.add(g);
        const leash = line(0xff3b4e); c.g.add(leash);
        return { g, legs, tail, leash, off: (i - 2) * 0.45, lead: 1.4 + (i % 2) * 0.6 + Math.random() * 0.2, s };
      });
    },
    anim(c, t, dt) {
      const ph = c.stroll(dt, c.def.walks!);
      const p = c.rig.rest(); c.rig.gait(ph, 0.36, 0);
      p.sh[1] = -0.9; p.el[1] = -0.4; p.ab[1] = 0.15; p.sh[0] = sw(ph, 0.3); p.lean = 0.1;
      c.rig.apply(); c.place();
      c.rig.hand(1, v); c.rig.root.localToWorld(v);
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
      c.d.dogs.forEach((d: any, i: number) => {
        const lead = d.lead + sw(t * 0.7 + i * 1.3, 0.35), side = d.off + sw(t * 0.5 + i, 0.3);
        const x = c.x + fx * lead + fz * side, z = c.z + fz * lead - fx * side;
        d.g.position.set(x, c.world.groundAt(x, z, c.y + 1), z);
        d.g.rotation.y = c.yaw + sw(t * 1.1 + i * 2, 0.35);
        d.legs.forEach((l: THREE.Mesh, k: number) => { l.rotation.x = sw(t * 11 / d.s + (k === 0 || k === 3 ? 0 : Math.PI), 0.6); });
        d.tail.rotation.z = sw(t * 14 + i, 0.6);
        v2.set(0, 0.55, 0.24).multiplyScalar(d.s).applyAxisAngle(THREE.Object3D.DEFAULT_UP, d.g.rotation.y).add(d.g.position);
        setLine(d.leash, v, v2);
      });
    },
  },
  {
    id: 'angler', name: 'The Angler', blurb: 'has been here since dawn. caught: one boot', where: ['water'], chance: 1,
    look: { skin: 0xc68a5e, shirt: 0x6a7a5a, pants: 0x4a4458, shoe: 0x3a3a2a, hair: -1, hat: [[S(0.155, 0, 0.22, 0, 1, 0.6, 1), 0xb8a070], [C(0.22, 0.24, 0.03, 0, 0.21, 0, 14), 0xb8a070]], wear: vest(0x8a9a6a, 0x6a7a4a) },
    build(c) {
      c.d.rod = mesh([[ROD(0.015, 0, 0, 0, 0, 2.6, 1.6), 0x3a2a1a], [C(0.04, 0.04, 0.06, 0.05, 0.4, 0.25, 8).rotateX(0.55), 0xc9ccd6]]);
      c.d.line = line(0xe8e8f0); c.d.float = mesh([[S(0.05, 0, 0, 0), 0xff3b4e], [S(0.05, 0, 0.04, 0, 1, 0.5, 1), WHITE]]);
      c.d.fish = mesh([[S(0.12, 0, 0, 0, 0.5, 0.8, 1.4), 0xff8a3c], [CONE(0.08, 0.12).rotateX(-Math.PI / 2).translate(0, 0, -0.2), 0xff8a3c]]);
      c.rig.root.add(c.d.rod, c.d.line, c.d.float, c.d.fish);
      c.base.add(mesh([[C(0.17, 0.14, 0.3, 0.55, 0.15, -0.1, 12), 0x3a6aa0], [TOR(0.17, 0.015, 0.55, 0.3, -0.1, 12), 0x2a4a80]]));
    },
    anim(c, t) {
      const p = c.rig.rest(), u = t % 16, bite = u > 12 && u < 13.6, reel = u >= 13.6;
      p.sh[0] = p.sh[1] = -0.85; p.el[0] = p.el[1] = -0.7 + (bite ? sw(t * 25, 0.1) : 0); p.ab[0] = 0.25; p.ab[1] = 0.05;
      if (reel) { p.sh[0] = p.sh[1] = -1.6; p.lean = -0.15; }
      c.rig.apply();
      c.rig.hand(1, v);
      const lift = reel ? Math.min(1, (u - 13.6) * 1.5) : 0;
      c.d.rod.position.copy(v); c.d.rod.rotation.x = -0.35 - lift * 0.5 + (bite ? sw(t * 20, 0.05) : 0);
      const tip = v2.set(0, 2.6, 1.6).applyEuler(c.d.rod.rotation).add(v);
      const fz = 4.4 - lift * 3, fy = -0.4 + Math.max(0, lift - 0.4) * 3;
      c.d.float.position.set(0, (c.d.wy ?? -0.4) + (bite ? sw(t * 12, 0.06) - 0.05 : sw(t * 2, 0.02)), fz);
      c.d.fish.visible = lift > 0.4;
      c.d.fish.position.set(0, fy + 0.4, fz); c.d.fish.rotation.set(sw(t * 18, 0.6), 0, sw(t * 14, 0.4));
      setLine(c.d.line, tip, lift > 0.4 ? c.d.fish.position : c.d.float.position);
    },
  },
  {
    id: 'astronomer', name: 'The Astronomer', blurb: 'found a new star. it was a plane', where: ['wild', 'park'], chance: 0.7, night: 4,
    region: { latam: 1.5 },
    look: { skin: 0xf6d6b8, shirt: 0x3b4a7a, pants: 0x2a2838, shoe: 0x3a2418, hair: 3, hairC: 0x8a8a96, wear: [[C(0.24, 0.34, 0.7, 0, -0.02, 0, 12).scale(1, 1, 0.75), 0x3b4a7a]], hat: [[TOR(0.035, 0.008, 0, 0, 0, 10).rotateX(Math.PI / 2).translate(0.05, 0.19, 0.125), COAL]] },
    build(c) {
      c.base.add(mesh([
        [ROD(0.02, 0, 1.25, 0.7, -0.35, 0, 0.5), 0x2a2838], [ROD(0.02, 0, 1.25, 0.7, 0.35, 0, 0.5), 0x2a2838], [ROD(0.02, 0, 1.25, 0.7, 0, 0, 1.1), 0x2a2838],
        [C(0.1, 0.1, 1.3, 0, 0, 0, 14).rotateX(-0.9).translate(0, 1.55, 0.9), WHITE], [C(0.115, 0.115, 0.12, 0, 0, 0, 14).rotateX(-0.9).translate(0, 1.93, 1.17), COAL],
        [C(0.03, 0.03, 0.12, 0, 0, 0, 8).rotateX(-0.9).translate(0, 1.18, 0.62), COAL],
      ]));
    },
    anim(c, t) {
      const p = c.rig.rest(), u = t % 14, peek = u < 8, point = u > 10.5;
      if (peek) { p.lean = 0.45; p.hx = -0.35; p.sh[1] = -1.2; p.el[1] = -0.6; p.sh[0] = -0.4; p.el[0] = -1.4; p.kn[0] = p.kn[1] = 0.2; p.th[0] = p.th[1] = -0.15; }
      else if (point) { p.hx = -0.7; p.sh[1] = -2.6; p.el[1] = -0.1; p.ab[1] = 0.2; p.sh[0] = -0.3; p.el[0] = -1.6; }
      else { p.hx = -0.5; p.hy = sw(t * 0.6, 0.5); p.sh[0] = p.sh[1] = 0.25; p.el[0] = p.el[1] = -0.5; p.ab[0] = p.ab[1] = -0.2; }
      c.rig.apply();
      c.rig.root.position.set(c.x, c.y, c.z);
    },
  },
  {
    id: 'mountaineer', name: 'The Mountaineer', blurb: 'made it. now for the selfie', where: ['wild'], chance: 1,
    look: { skin: 0xc68a5e, shirt: 0xff3b4e, sleeve: 0xff3b4e, pants: 0x2a2838, shoe: 0xffd24a, hair: -1, hands: BLACK, hat: [[S(0.16, 0, 0.22, -0.01, 1, 0.85, 1.02), 0x2f8bff], [B(0.24, 0.06, 0.06, 0, 0.2, 0.12), 0xff8a3c], [S(0.05, 0, 0.37, 0), WHITE]], wear: [[S(0.25, 0, 0.32, 0, 1.05, 1.1, 0.85), 0xff3b4e], [B(0.34, 0.6, 0.26, 0, 0.35, -0.27), 0xffd24a], [C(0.1, 0.1, 0.4, 0, 0.0, 0, 10).rotateZ(Math.PI / 2).translate(0, 0.72, -0.27), 0x3cd38a]] },
    faces: true,
    build(c) {
      c.base.add(mesh([[ROD(0.02, 0, 0, 0.6, 0, 2.2, 0.6), 0xc9ccd6], [S(0.03, 0, 2.22, 0.6), GOLD]]));
      const flag = new THREE.Group(); flag.position.set(0, 1.9, 0.6);
      c.d.strips = [0xff3b4e, WHITE, 0x2f8bff].map((col, i) => { const s = mesh([[B(0.25, 0.42, 0.015, 0.125, 0, 0), col]]); s.position.x = i * 0.25; flag.add(s); return s; });
      c.base.add(flag);
      c.d.axe = mesh([[ROD(0.015, 0, -0.1, 0, 0, 0.55, 0), 0x3a2a1a], [B(0.03, 0.04, 0.3, 0, 0.55, 0.05), 0xc9ccd6]]);
      c.rig.root.add(c.d.axe);
    },
    anim(c, t) {
      const p = c.rig.rest(), u = t % 9, cheer = u > 6;
      p.sh[0] = -0.7; p.el[0] = -0.6; p.ab[0] = 0.4;
      p.sh[1] = cheer ? -2.8 + sw(t * 9, 0.2) : -0.2; p.el[1] = cheer ? -0.3 : -0.4; p.ab[1] = 0.2;
      p.lift = sw(t * 1.5, 0.015); p.hx = cheer ? -0.4 : sw(t * 0.4, 0.15); p.hy = cheer ? 0 : sw(t * 0.3, 0.6);
      c.rig.apply();
      c.rig.hand(1, v); c.d.axe.position.copy(v); c.d.axe.rotation.x = cheer ? 0 : 0.2;
      // the flag snaps in the jet-stream wind
      c.d.strips.forEach((s: THREE.Mesh, i: number) => { s.rotation.y = sw(t * 7 - i * 1.2, 0.35 + i * 0.12); s.position.z = sw(t * 7 - i * 1.2 - 0.6, 0.05 * i); });
    },
  },
  {
    id: 'bubbles', name: 'The Bubble Maker', blurb: 'bubbles the size of a car. pop one', where: ['park', 'plaza', 'beach'], chance: 0.8,
    look: { skin: 0xe0a878, shirt: 0xb4ff3a, pants: 0x7a2cff, shoe: WHITE, hair: 4, hairC: 0x5ad8ff },
    faces: false,
    build(c) {
      c.d.wand = mesh([[ROD(0.012, -0.5, 0, 0, 0.5, 0, 0), 0x8a5a30]]);
      c.d.loop = line(0xfaf8ff, 9);
      const m = new THREE.MeshBasicMaterial({ color: 0xe8fbff, transparent: true, opacity: 0.14, depthWrite: false });
      const rim = new THREE.MeshBasicMaterial({ color: 0xffd0f4, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.BackSide });
      c.d.bub = Array.from({ length: 6 }, () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), m), new THREE.Mesh(new THREE.SphereGeometry(1.02, 16, 12), rim)); g.visible = false; c.g.add(g); return { g, age: 99, x: 0, y: 0, z: 0, vx: 0, vz: 0, r: 0 }; });
      c.rig.root.add(c.d.wand, c.d.loop);
      c.d.next = 0;
    },
    anim(c, t, dt, ses) {
      const p = c.rig.rest(), sweep = sw(t * 0.9);
      for (let i = 0; i < 2; i++) { p.sh[i] = -1.4 - sweep * 0.6; p.el[i] = -0.3; p.ab[i] = 0.5 + Math.abs(sweep) * 0.3; }
      p.twist = sweep * 0.5; p.hy = sweep * 0.5;
      c.rig.apply();
      c.rig.hand(0, v); c.rig.hand(1, v2);
      // the rope loop hangs between the two sticks
      const lp: THREE.Vector3[] = [];
      for (let k = 0; k < 9; k++) { const a = k / 8; lp.push(new THREE.Vector3(v.x + (v2.x - v.x) * a, v.y + (v2.y - v.y) * a - Math.sin(a * Math.PI) * (0.5 + Math.abs(sweep) * 0.3), v.z + (v2.z - v.z) * a + 0.2)); }
      setLine(c.d.loop, ...lp);
      c.d.wand.visible = false;
      // let a bubble go at the end of each sweep
      c.d.next -= dt;
      if (c.d.next <= 0 && Math.abs(sweep) > 0.97) {
        c.d.next = 2.6;
        const b = c.d.bub.find((x: any) => x.age > 8);
        if (b) {
          c.rig.root.localToWorld(lp[4].clone()).toArray().forEach((n, k) => { if (k === 0) b.x = n; if (k === 1) b.y = n; if (k === 2) b.z = n; });
          b.age = 0; b.r = 0.35 + c.rnd() * 0.5; b.vx = (c.rnd() - 0.5) * 1.2 + Math.sin(c.yaw) * 0.5; b.vz = (c.rnd() - 0.5) * 1.2 + Math.cos(c.yaw) * 0.5;
        }
      }
      const P = ses.player.pos;
      for (const b of c.d.bub) {
        b.age += dt;
        // skate through one and it pops
        if (b.age < 8 && Math.hypot(P.x - b.x, P.y + 1 - b.y, P.z - b.z) < b.r + 0.5) { b.age = 99; ses.particles.burst(v.set(b.x, b.y, b.z), 14, BUBBLE, 3, 0.6, 2); }
        b.g.visible = b.age < 8;
        if (!b.g.visible) continue;
        b.x += b.vx * dt; b.z += b.vz * dt; b.y += (0.25 - b.age * 0.03) * dt;
        const k = Math.min(1, b.age * 2);
        b.g.position.set(b.x, b.y, b.z);
        b.g.scale.set(b.r * k * (1 + sw(t * 5 + b.r * 9, 0.08)), b.r * k * (1 - sw(t * 5 + b.r * 9, 0.08)), b.r * k);
      }
    },
  },
  {
    id: 'window', name: 'The Window Cleaner', blurb: 'best view in the city, worst commute', where: ['tall'], chance: 1,
    look: { skin: 0xf2c49b, shirt: 0x2f8bff, pants: 0x2f8bff, shoe: BLACK, hair: -1, hat: hardhat(WHITE), wear: [[B(0.4, 0.06, 0.3, 0, 0.1, 0), 0xffd24a], [B(0.05, 0.5, 0.29, 0.12, 0.35, 0), 0xffd24a], [B(0.05, 0.5, 0.29, -0.12, 0.35, 0), 0xffd24a]] },
    build(c) {
      const top = c.spot.top!;
      c.d.top = top;
      c.d.cradle = new THREE.Group();
      c.d.cradle.add(mesh([[B(2.4, 0.08, 0.8, 0, 0, 0), 0xc9ccd6], [B(2.4, 0.05, 0.05, 0, 1.0, -0.38), 0xc9ccd6], [B(2.4, 0.05, 0.05, 0, 1.0, 0.38), 0xc9ccd6], [B(0.05, 0.05, 0.8, 1.18, 1.0, 0), 0xc9ccd6], [B(0.05, 0.05, 0.8, -1.18, 1.0, 0), 0xc9ccd6],
        ...[-1.18, 1.18].flatMap((x): P[] => [[B(0.05, 1.0, 0.05, x, 0.5, -0.38), 0xc9ccd6], [B(0.05, 1.0, 0.05, x, 0.5, 0.38), 0xc9ccd6]]),
        [B(2.36, 0.35, 0.02, 0, 0.2, 0.39), 0xff7a1a], [C(0.15, 0.12, 0.25, 0.8, 0.17, 0, 10), 0x3a6aa0]]));
      c.d.cables = [line(COAL), line(COAL)];
      c.g.add(c.d.cradle, ...c.d.cables);
      c.d.squeegee = mesh([[ROD(0.012, 0, 0, 0, 0, 0.3, 0.05), 0x2a2838], [B(0.35, 0.05, 0.03, 0, 0.32, 0.06), 0x2a2838]]);
      c.rig.root.add(c.d.squeegee);
    },
    anim(c, t) {
      const p = c.rig.rest();
      const h = 2.5 + (c.d.top - 5) * (0.5 + 0.5 * Math.sin(t * 0.05));
      // the cradle hangs just off the facade; the cleaner faces the glass
      const fx = Math.sin(c.spot.yaw), fz = Math.cos(c.spot.yaw);
      const cx = c.spot.x + fx * 0.6, cz = c.spot.z + fz * 0.6;
      c.d.cradle.position.set(cx, c.spot.y + h, cz); c.d.cradle.rotation.y = c.spot.yaw;
      c.x = cx + fx * 0.1; c.z = cz + fz * 0.1; c.y = c.spot.y + h + 0.05; c.yaw = c.spot.yaw + Math.PI;
      c.place();
      const scrub = sw(t * 3.2);
      p.sh[1] = -2.0 + sw(t * 1.6, 0.4); p.el[1] = -0.6; p.ab[1] = 0.4 + scrub * 0.5; p.twist = scrub * 0.15;
      p.sh[0] = -0.3; p.el[0] = -0.4;
      c.rig.apply();
      c.rig.hand(1, v); c.d.squeegee.position.copy(v); c.d.squeegee.rotation.z = scrub * 0.4;
      const ty = c.spot.y + c.d.top + 0.3;
      for (let k = 0; k < 2; k++) {
        const ox = (k ? 1.1 : -1.1);
        setLine(c.d.cables[k], v.set(cx + fz * ox, c.spot.y + h + 1.05, cz - fx * ox), v2.set(c.spot.x + fz * ox - fx * 0.2, ty, c.spot.z - fx * ox - fz * 0.2));
      }
    },
  },
  {
    id: 'icecream', name: 'The Ice Cream Seller', blurb: 'ding ding! one scoop or two?', where: ['beach', 'park', 'plaza', 'water'], chance: 0.8,
    region: { med: 1.6, latam: 1.4, oceania: 1.3 },
    look: { skin: 0xc68a5e, shirt: WHITE, pants: 0x3b4a7a, shoe: WHITE, hair: -1, hat: [[S(0.155, 0, 0.25, 0, 1, 0.5, 1), 0xff8ac0], [C(0.17, 0.17, 0.02, 0, 0.245, 0.05, 14), 0xff8ac0]], wear: apron(0xff8ac0) },
    faces: true,
    build(c) {
      const stripes = [0xff8ac0, WHITE, 0x7fd8ff, WHITE, 0xff8ac0, WHITE, 0x7fd8ff, WHITE];
      c.base.add(mesh([
        [B(1.3, 0.75, 0.7, 0, 0.6, 0.85), 0xfaf4e8], [B(1.32, 0.12, 0.72, 0, 0.98, 0.85), 0x7fd8ff], [B(1.32, 0.08, 0.72, 0, 0.3, 0.85), 0xff8ac0],
        [TOR(0.22, 0.05, 0, 0, 0, 12).rotateZ(Math.PI / 2).translate(0.55, 0.22, 0.85), COAL], [TOR(0.22, 0.05, 0, 0, 0, 12).rotateZ(Math.PI / 2).translate(-0.55, 0.22, 0.85), COAL],
        [ROD(0.02, 0.45, 1.0, 0.85, 0.45, 2.3, 0.85), 0xc9ccd6],
        ...stripes.map((col, i): P => [new THREE.ConeGeometry(0.95, 0.45, 8, 1, true, (i / 8) * Math.PI * 2, Math.PI * 2 / 8).translate(0.45, 2.45, 0.85), col]),
        ...[[0xff8ac0, -0.3], [0xfff4d0, 0], [0x8a5a30, 0.3]].map(([col, x]): P => [S(0.09, x, 1.08, 0.85, 1, 0.6, 1), col]),
      ]));
      c.d.bell = mesh([[CONE(0.05, 0.08, 0, 0, 0, 8), GOLD]]);
      c.rig.root.add(c.d.bell);
    },
    anim(c, t, _dt, ses) {
      const p = c.rig.rest(), u = t % 7, ring = u < 1.2;
      p.sh[1] = ring ? -2.3 : -0.9; p.el[1] = ring ? -0.4 + sw(t * 30, 0.25) : -0.8; p.ab[1] = 0.2;
      p.sh[0] = -0.9; p.el[0] = -0.7; p.lean = 0.05; p.hy = sw(t * 0.5, 0.5);
      c.rig.apply();
      c.rig.hand(1, v); c.d.bell.position.copy(v);
      if (ring && !c.d.rang && c.on) { c.d.rang = true; ses.sfx('tick', v.set(c.x, c.y + 2, c.z), 0.6); }
      if (!ring) c.d.rang = false;
    },
  },
  {
    id: 'conductor', name: 'The Conductor', blurb: 'conducting the traffic. it isn\'t listening', where: ['plaza', 'park'], chance: 0.6,
    region: { eu: 1.6, nordic: 1.5 },
    look: { skin: 0xf6d6b8, shirt: BLACK, pants: BLACK, shoe: BLACK, hair: 3, hairC: 0xf0f0f0, wear: [[B(0.16, 0.34, 0.02, 0, 0.38, 0.135), WHITE], [B(0.1, 0.04, 0.02, 0, 0.55, 0.15), BLACK], [B(0.3, 0.4, 0.03, 0, -0.08, -0.14).rotateX(0.1), BLACK]] },
    build(c) {
      c.d.baton = mesh([[ROD(0.007, 0, 0, 0, 0, 0.4, 0.15), WHITE]]);
      c.rig.root.add(c.d.baton);
      c.base.add(mesh([[B(0.7, 0.2, 0.6, 0, 0.1, 0), 0x8a2a3a], [ROD(0.015, 0, 0.2, 0.55, 0, 1.15, 0.55), COAL], [B(0.45, 0.3, 0.03).rotateX(0.4).translate(0, 1.2, 0.55), COAL]]));
    },
    anim(c, t) {
      const p = c.rig.rest(), b = t * (100 / 60) * Math.PI, beat = Math.floor(t * 100 / 60) % 4, u = (t * 100 / 60) % 1;
      // four to the bar: down, in, out, up
      const X = [0, -0.5, 0.6, 0][beat] * (1 - u) + [-0.5, 0.6, 0, 0][beat] * u, Y = [1, 0.3, 0.3, 0.6][beat] * (1 - u) + [0.3, 0.3, 0.6, 1][beat] * u;
      p.sh[1] = -1.1 - Y * 0.9; p.el[1] = -0.5; p.ab[1] = 0.3 + X * 0.6;
      p.sh[0] = -1.4 + sw(b * 0.25, 0.5); p.el[0] = -0.9; p.ab[0] = 0.5 + sw(b * 0.5, 0.3);
      p.hx = -0.1 + sw(b, 0.08); p.lean = sw(b * 0.25, 0.08); p.twist = X * 0.2;
      c.rig.apply();
      c.rig.root.position.y = c.y + 0.2;
      c.rig.hand(1, v); c.d.baton.position.copy(v); c.d.baton.rotation.x = -1 + Y;
    },
  },
  {
    id: 'pigeons', name: 'The Pigeon Whisperer', blurb: 'knows every bird by name', where: ['park', 'plaza'], chance: 0.8,
    region: { eu: 1.4, uk: 1.5, med: 1.3 },
    look: { skin: 0xf2c49b, shirt: 0x8a5a7a, pants: 0x6a7a9a, shoe: 0x3a2418, hair: 1, hairC: 0xe8e4dc, hat: [[S(0.16, 0, 0.24, -0.02, 1, 0.55, 1), 0x6a4a3a], [C(0.21, 0.21, 0.02, 0, 0.23, 0, 14), 0x6a4a3a]], wear: [[TOR(0.12, 0.05, 0, 0.53, 0), 0xd8323c], [B(0.08, 0.3, 0.04, 0.08, 0.35, 0.15), 0xd8323c]] },
    build(c) {
      c.base.add(mesh([[B(1.6, 0.06, 0.45, 0, 0.45, 0.05), 0x8a5a30], [B(1.6, 0.35, 0.05, 0, 0.75, -0.2), 0x8a5a30], [B(0.06, 0.45, 0.45, 0.7, 0.22, 0.05), COAL], [B(0.06, 0.45, 0.45, -0.7, 0.22, 0.05), COAL], [C(0.08, 0.07, 0.12, 0.45, 0.54, 0.05, 10), 0xd8b070]]));
      c.d.birds = Array.from({ length: 9 }, (_, i) => {
        const g = new THREE.Group();
        const col = i % 4 === 0 ? 0xf0f0f0 : i % 3 === 0 ? 0x6a5a5a : 0x8a8a9a;
        const body = mesh([[S(0.09, 0, 0.1, 0, 0.8, 0.8, 1.3), col], [S(0.055, 0, 0.18, 0.09), 0x5a6a7a], [CONE(0.015, 0.04).rotateX(Math.PI / 2).translate(0, 0.18, 0.15), 0xffa040], [S(0.07, 0, 0.13, -0.02, 0.4, 0.5, 1.2), 0x6a7a9a]]);
        const wl = mesh([[B(0.16, 0.01, 0.1, 0.08, 0, 0), col]]), wr = mesh([[B(0.16, 0.01, 0.1, -0.08, 0, 0), col]]);
        wl.position.set(0.04, 0.13, 0); wr.position.set(-0.04, 0.13, 0);
        g.add(body, wl, wr); c.g.add(g);
        const a = c.rnd() * 6.28, r = 0.8 + c.rnd() * 2.2;
        return { g, wl, wr, hx: Math.sin(a) * r, hz: Math.cos(a) + 1.1 * r * 0.6 + 0.6, fly: 0, ph: c.rnd() * 9 };
      });
    },
    anim(c, t, dt, ses) {
      const p = c.rig.rest();
      p.th[0] = p.th[1] = -1.5; p.kn[0] = p.kn[1] = 1.5; p.lift = -0.4;
      const toss = (t % 3.5) < 0.5;
      p.sh[1] = toss ? -1.6 : -0.6; p.el[1] = toss ? -0.2 : -1.2; p.ab[1] = 0.2;
      p.sh[0] = -0.5; p.el[0] = -1.3; p.hx = 0.25; p.hy = sw(t * 0.3, 0.5); p.lean = 0.1;
      c.rig.apply();
      c.rig.root.position.set(c.x, c.y + 0.05, c.z - Math.cos(c.yaw) * 0.0);
      const P = ses.player.pos;
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
      for (const b of c.d.birds) {
        const hx = c.x + fz * b.hx + fx * b.hz, hz = c.z - fx * b.hx + fz * b.hz;
        // a skater rolling through sends them all up
        if (Math.hypot(P.x - hx, P.z - hz) < 5 && b.fly <= 0) b.fly = 3 + c.rnd() * 2;
        b.fly -= dt;
        const up = b.fly > 0 ? Math.sin(Math.min(1, b.fly / 4) * Math.PI) * 3.5 : 0;
        const gy = c.world.groundAt(hx, hz, c.y + 1);
        b.g.position.set(hx + (up ? sw(t * 2 + b.ph, 1.5) : 0), gy + up, hz + (up ? Math.cos(t * 2 + b.ph) * 1.5 : 0));
        const peck = !up && Math.sin(t * 3 + b.ph) > 0.6;
        b.g.rotation.set(peck ? 0.6 : 0, up ? t * 2 + b.ph : c.yaw + Math.PI + sw(t * 0.5 + b.ph, 1), 0);
        const flap = up ? sw(t * 30 + b.ph, 0.9) : 0;
        b.wl.rotation.z = flap; b.wr.rotation.z = -flap;
      }
    },
  },
  {
    id: 'stilts', name: 'The Stilt Walker', blurb: 'three metres tall and still asks you to look up', where: ['ped', 'plaza', 'park'], chance: 0.6, walks: 0.7,
    region: { latam: 1.5, eu: 1.3 },
    look: { skin: 0xe0a878, shirt: 0xffd24a, sleeve: 0xff3b4e, pants: WHITE, shoe: BLACK, hair: 0, hairC: 0xff3b4e, hat: tophat(0x7a2cff, 0xffd24a) },
    build(c) {
      // the trousers run all the way down the stilts, in stripes
      for (let i = 0; i < 2; i++) {
        c.rig.an[i].add(mesh([...[0, 1, 2, 3, 4, 5].map((k): P => [C(0.075, 0.07, 0.2, 0, -0.1 - k * 0.2, 0, 8), k % 2 ? 0xff3b4e : WHITE]), [B(0.14, 0.05, 0.24, 0, -1.22, 0.04), BLACK]]));
      }
    },
    anim(c, t, dt) {
      const ph = c.stroll(dt, c.def.walks!) * 0.62;
      c.rig.rest(); c.rig.gait(ph, 0.3, 0);
      const p = c.rig.p;
      for (let i = 0; i < 2; i++) { p.sh[i] = -0.3 + sw(ph + i * Math.PI, 0.5); p.ab[i] = 0.9; p.el[i] = -0.3; }
      p.roll = sw(ph, 0.05);
      // stilts: shins don't bend much; the whole person rides 1.2 m up
      p.kn[0] *= 0.4; p.kn[1] *= 0.4;
      c.rig.apply(); c.place();
      c.rig.root.position.y = c.y + 1.2;
    },
  },
  {
    id: 'astronaut', name: 'The Astronaut', blurb: 'still adjusting to the gravity here', where: ['plaza', 'park', 'wild', 'beach'], chance: 0.25,
    look: { skin: 0xf6d6b8, shirt: WHITE, pants: WHITE, shoe: 0xd8d8e0, hair: -1, hands: 0xd8d8e0, noHead: true, scale: 1.08,
      hat: [[S(0.22, 0, 0.18, 0.0, 1, 1, 1, 14), WHITE], [S(0.17, 0, 0.18, 0.08, 1, 0.8, 0.75, 14), 0xffb21e], [TOR(0.16, 0.035, 0, -0.01, 0), 0xc9ccd6]],
      wear: [[B(0.4, 0.5, 0.22, 0, 0.3, -0.24), 0xe8e8ee], [B(0.18, 0.12, 0.03, 0, 0.38, 0.15), 0x2f8bff], [S(0.02, -0.05, 0.4, 0.17), 0xff3b4e], [S(0.02, 0.05, 0.4, 0.17), 0x3cd38a], [S(0.26, 0, 0.3, 0, 1.05, 1.1, 0.85), WHITE]] },
    faces: true,
    anim(c, t, dt) {
      // slow moon-hops in a lazy circle around the spot
      c.d.a = (c.d.a ?? 0) + dt * 0.12;
      const R = 4, a = c.d.a, hop = (t % 1.8) / 1.8, air = Math.sin(hop * Math.PI);
      c.x = c.spot.x + Math.sin(a) * R; c.z = c.spot.z + Math.cos(a) * R;
      c.y = c.world.groundAt(c.x, c.z, c.y + 2);
      c.yaw = a + Math.PI / 2;
      const p = c.rig.rest();
      for (let i = 0; i < 2; i++) { p.th[i] = -0.3 * air - 0.1; p.kn[i] = 0.3 + 0.3 * (1 - air); p.sh[i] = -0.6 * air + sw(t, 0.1); p.ab[i] = 0.45 + air * 0.3; p.el[i] = -0.5; }
      p.lean = 0.1; p.lift = -0.06 * (1 - air);
      c.rig.apply(); c.place();
      c.rig.root.position.y = c.y + air * 0.55;
    },
  },
  {
    id: 'piper', name: 'The Piper', blurb: 'you heard them two streets ago', where: ['ped', 'plaza', 'park'], chance: 0.6, walks: 0.8,
    region: { uk: 6, nordic: 1.5, oceania: 1.5, na: 1.2, _: 0.3 } as Partial<Record<RegionId, number>>,
    look: { skin: 0xf6d6b8, shirt: 0x1b2a52, pants: 0xf6d6b8, shoe: BLACK, hair: -1, hat: [[S(0.15, 0, 0.27, 0, 0.7, 0.55, 1.1), 0x1b2a52], [TOR(0.12, 0.02, 0, 0.23, 0, 12), 0xd8323c], [B(0.03, 0.15, 0.02, 0.0, 0.2, -0.17), 0x1b2a52]],
      wear: [...skirt(0xb02a2a, 0.42, 0.06), ...[0, 1, 2].map((k): P => [C(0.27 + k * 0.012, 0.27 + k * 0.012, 0.025, 0, -0.06 - k * 0.12, 0, 12).scale(1, 1, 0.8), 0x1b4a2a]), [B(0.12, 0.14, 0.04, 0, -0.1, 0.24), 0xf6f0e0]] },
    build(c) {
      c.d.pipes = mesh([[S(0.2, 0, 0, 0, 0.8, 1, 1.1), 0xb02a2a], ...[[-0.06, 0.6], [0.02, 0.75], [0.1, 0.6]].map(([x, h]): P => [ROD(0.018, x, 0.05, -0.05, x * 2.5, h, -0.2), BLACK]), [ROD(0.014, 0, -0.05, 0.15, 0, -0.35, 0.4), BLACK], [ROD(0.01, 0, 0.1, 0.1, -0.08, 0.3, 0.25), BLACK]]);
      c.rig.root.add(c.d.pipes);
    },
    anim(c, t, dt) {
      const ph = c.stroll(dt, c.def.walks!);
      c.rig.rest(); c.rig.gait(ph, 0.3, 0);
      const p = c.rig.p;
      p.sh[0] = -0.6; p.el[0] = -1.3; p.ab[0] = 0.35;
      p.sh[1] = -0.9; p.el[1] = -1.1; p.ab[1] = 0.1;
      p.hx = -0.1;
      c.rig.apply(); c.place();
      c.d.pipes.position.set(0.18, 1.2, 0.12); c.d.pipes.scale.setScalar(1 + sw(t * 3, 0.04));
    },
  },
  {
    id: 'waiter', name: 'The Roller Waiter', blurb: 'three drinks, eight wheels, zero spills', where: ['plaza', 'ped'], chance: 0.6,
    region: { na: 1.5, eu: 1.2 },
    look: { skin: 0x9a6440, shirt: WHITE, pants: BLACK, shoe: WHITE, hair: 6, hairC: 0xffd24a, wear: vest(BLACK, BLACK).concat([[B(0.12, 0.05, 0.03, 0, 0.56, 0.15), 0xd8323c]]) },
    build(c) {
      for (let i = 0; i < 2; i++) c.rig.an[i].add(mesh([[B(0.14, 0.04, 0.3, 0, -0.1, 0.04), 0xd8d8e0], ...[-0.08, 0.16].flatMap((z): P[] => [[C(0.035, 0.035, 0.05, 0, 0, 0, 8).rotateZ(Math.PI / 2).translate(0.05, -0.14, z), 0xff3b4e], [C(0.035, 0.035, 0.05, 0, 0, 0, 8).rotateZ(Math.PI / 2).translate(-0.05, -0.14, z), 0xff3b4e]])]));
      c.d.tray = mesh([[C(0.22, 0.22, 0.02, 0, 0, 0, 14), 0xc9ccd6], ...[[0.08, 0.05, 0xff8a3c], [-0.08, 0.06, 0xb4ff3a], [0, -0.1, 0xff8ac0]].map(([x, z, col]): P => [C(0.035, 0.028, 0.14, x, 0.08, z, 8), col])]);
      c.rig.root.add(c.d.tray);
    },
    anim(c, t, dt) {
      // figure eights round the spot
      c.d.a = (c.d.a ?? 0) + dt * 0.45;
      const a = c.d.a, R = 5;
      const nx = c.spot.x + Math.sin(a) * R, nz = c.spot.z + Math.sin(a * 2) * R * 0.5;
      const dx = Math.cos(a) * R, dz = Math.cos(a * 2) * R;
      c.x = nx; c.z = nz; c.y = c.world.groundAt(nx, nz, c.y + 1); c.yaw = Math.atan2(dx, dz);
      const turn = -Math.sin(a * 2) * 0.2;
      const p = c.rig.rest(), push = sw(t * 3.5);
      p.th[0] = -0.4 + push * 0.25; p.kn[0] = 0.6; p.la[0] = Math.max(0, push) * 0.35;
      p.th[1] = -0.4 - push * 0.25; p.kn[1] = 0.6; p.la[1] = Math.max(0, -push) * 0.35;
      p.lift = -0.12; p.lean = 0.3; p.roll = turn;
      p.sh[0] = -1.2; p.el[0] = -1.6; p.ab[0] = 0.75; p.sh[1] = 0.3 + push * 0.3; p.ab[1] = 0.4;
      c.rig.apply(); c.place();
      c.rig.root.rotation.z = turn;
      c.rig.hand(0, v); c.d.tray.position.set(v.x, v.y + 0.12, v.z);
    },
  },
  {
    id: 'surveyor', name: 'The Surveyor', blurb: 'measured this square mile. it\'s a mile', where: ['street', 'park', 'plaza'], chance: 0.6,
    look: { skin: 0x9a6440, shirt: 0x3b4a7a, pants: 0x4a4458, shoe: 0x3a2418, hair: -1, hat: hardhat(ORANGE), wear: vest(ORANGE) },
    build(c) {
      c.base.add(mesh([
        [ROD(0.018, 0, 1.3, 0.75, -0.3, 0, 0.55), 0xffd24a], [ROD(0.018, 0, 1.3, 0.75, 0.3, 0, 0.55), 0xffd24a], [ROD(0.018, 0, 1.3, 0.75, 0, 0, 1.15), 0xffd24a],
        [B(0.16, 0.18, 0.14, 0, 1.42, 0.75), 0xf2c14a], [C(0.04, 0.04, 0.26, 0, 0, 0, 10).rotateX(Math.PI / 2).translate(0, 1.47, 0.75), COAL],
      ]));
      c.d.board = mesh([[B(0.24, 0.32, 0.02, 0, 0, 0), 0x8a5a30], [B(0.2, 0.26, 0.005, 0, -0.01, 0.012), WHITE]]);
      c.rig.root.add(c.d.board);
      // a striped pole planted thirty metres away for the other end of the sight line
      const pole = mesh([...[0, 1, 2, 3, 4].map((k): P => [C(0.03, 0.03, 0.4, 0, 0.2 + k * 0.4, 0, 8), k % 2 ? WHITE : 0xd8323c])]);
      pole.position.set(0, 0, 14); c.base.add(pole);
    },
    anim(c, t) {
      const p = c.rig.rest(), u = t % 12, look = u < 6;
      if (look) { p.lean = 0.35; p.hx = -0.1; p.sh[0] = p.sh[1] = -1.2; p.el[0] = p.el[1] = -0.8; p.ab[0] = p.ab[1] = 0.2; }
      else { p.hx = 0.55; p.sh[0] = -0.7; p.el[0] = -1.4; p.sh[1] = -0.5; p.el[1] = -1.5 + sw(t * 8, 0.1); p.ab[1] = 0.05; }
      c.rig.apply();
      c.d.board.visible = !look;
      c.rig.hand(0, v); c.d.board.position.set(v.x - 0.08, v.y + 0.08, v.z + 0.05); c.d.board.rotation.x = -0.9;
    },
  },
  {
    id: 'kite', name: 'The Kite Flyer', blurb: 'the wind is up there somewhere', where: ['park', 'beach', 'wild', 'water'], chance: 0.6,
    region: { south_asia: 2, east_asia: 1.5 },
    look: { skin: 0xc68a5e, shirt: 0xff8a3c, pants: 0x3b4a7a, shoe: 0x3cd38a, hair: 3, hairC: 0x1c1420 },
    build(c) {
      const k = new THREE.Group();
      const shape = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.9, 0), new THREE.Vector3(0.6, 0, 0), new THREE.Vector3(0, -1.1, 0), new THREE.Vector3(-0.6, 0, 0)]);
      shape.setIndex([0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]);
      shape.computeVertexNormals();
      k.add(new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ color: 0xff2e88, side: THREE.DoubleSide })));
      k.add(mesh([[ROD(0.015, 0, 0.9, 0.01, 0, -1.1, 0.01), COAL], [ROD(0.015, -0.6, 0, 0.01, 0.6, 0, 0.01), COAL]]));
      c.d.tail = [0, 1, 2, 3, 4, 5].map((i) => { const b = mesh([[B(0.18, 0.08, 0.02, 0, 0, 0), [0xffd24a, 0x22e4ff, 0xb4ff3a][i % 3]]]); c.g.add(b); return b; });
      c.d.k = k; c.g.add(k);
      c.d.string = line(0xfaf8ff);
      c.g.add(c.d.string);
    },
    anim(c, t) {
      const p = c.rig.rest(), tug = sw(t * 1.3);
      p.sh[0] = p.sh[1] = -2.0 + tug * 0.3; p.el[0] = p.el[1] = -0.5; p.ab[0] = 0.15; p.ab[1] = 0.05; p.hx = -0.6; p.lean = -0.15;
      p.th[0] = -0.3; p.kn[0] = 0.25; p.th[1] = 0.15;
      c.rig.apply();
      // the kite swoops figure eights 25 m up, downwind
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), sx = sw(t * 0.5, 7), sy = Math.sin(t) * 3;
      const kx = c.x + fx * 20 + fz * sx, kz = c.z + fz * 20 - fx * sx, ky = c.y + 24 + sy;
      c.d.k.position.set(kx, ky, kz);
      c.d.k.rotation.set(-0.4, c.yaw + Math.PI, Math.cos(t * 0.5) * 0.9);
      c.d.tail.forEach((b: THREE.Mesh, i: number) => {
        const lag = t - (i + 1) * 0.12;
        b.position.set(c.x + fx * (20.3 + i * 0.1) + fz * sw(lag * 0.5, 7), c.y + 24 + Math.sin(lag) * 3 - 1.2 - i * 0.45, c.z + fz * (20.3 + i * 0.1) - fx * sw(lag * 0.5, 7));
        b.rotation.z = sw(t * 6 + i, 0.6);
      });
      c.rig.hand(0, v); c.rig.root.localToWorld(v);
      setLine(c.d.string, v, v2.set(kx, ky - 0.6, kz));
    },
  },  {
    // added on its own wherever there's a stadium (see Locals), never picked at random
    id: 'team', name: 'The Home Team', blurb: 'training for Saturday', where: ['arena'], chance: 0,
    look: { skin: 0xc68a5e, shirt: 0x302a5c, pants: 0x302a5c, shoe: WHITE, hair: 0 },
    build(c) { buildTeam(c); },
    anim(c, t, dt, ses) { animTeam(c, t, dt, ses); },
  },
];

// ---- the home team -------------------------------------------------------------
// Wherever the map has a stadium or an arena, its team is out training: half a dozen players in a
// made-up club's colours running a drill of whatever the ground is for (the map's sport tag, or
// failing that what the region plays), with the coach in the middle keeping an eye on it.

export type Sport = 'soccer' | 'american_football' | 'baseball' | 'basketball' | 'ice_hockey' | 'cricket' | 'rugby' | 'aussie_rules' | 'field_hockey' | 'athletics';

const SPORT_TAGS: Record<string, Sport> = {
  soccer: 'soccer', football: 'soccer', futsal: 'soccer', american_football: 'american_football', canadian_football: 'american_football',
  baseball: 'baseball', softball: 'baseball', basketball: 'basketball', ice_hockey: 'ice_hockey', cricket: 'cricket',
  rugby: 'rugby', rugby_union: 'rugby', rugby_league: 'rugby', australian_football: 'aussie_rules', field_hockey: 'field_hockey',
  hockey: 'field_hockey', athletics: 'athletics', running: 'athletics',
};
/** the first sport in an OSM sport= value that we have a drill for */
export function parseSport(tag?: string): Sport | undefined {
  for (const s of (tag ?? '').split(';')) { const k = SPORT_TAGS[s.trim()]; if (k) return k; }
  return undefined;
}
/** what the home team plays when the map doesn't say */
export function homeSport(region: RegionId, indoor: boolean): Sport {
  if (indoor) return region === 'nordic' ? 'ice_hockey' : 'basketball';
  switch (region) {
    case 'na': return 'american_football';
    case 'south_asia': return 'cricket';
    case 'japan': return 'baseball';
    case 'oceania': return 'rugby';
    default: return 'soccer';
  }
}

type Flight = 'ground' | 'arc' | 'bounce' | 'none';
const SPORTS: Record<Sport, { label: string; blurb: string; flight: Flight; up: number; speed: number; style: 'kick' | 'throw' | 'pass' | 'stick' | 'run'; r: number; n: number }> = {
  soccer: { label: 'football', blurb: 'passing drills before the big match', flight: 'ground', up: 0, speed: 9, style: 'kick', r: 5.5, n: 6 },
  american_football: { label: 'football', blurb: 'running routes, the QB is on fire', flight: 'arc', up: 2.4, speed: 13, style: 'throw', r: 7, n: 6 },
  baseball: { label: 'baseball', blurb: 'playing catch before first pitch', flight: 'arc', up: 1.3, speed: 15, style: 'throw', r: 7, n: 6 },
  basketball: { label: 'basketball', blurb: 'out for some air between practice drills', flight: 'bounce', up: 0, speed: 8, style: 'pass', r: 4, n: 5 },
  ice_hockey: { label: 'hockey', blurb: 'dry-land training, sticks out', flight: 'ground', up: 0, speed: 8, style: 'stick', r: 4.5, n: 6 },
  cricket: { label: 'cricket', blurb: 'fielding practice: nothing gets past', flight: 'arc', up: 1.6, speed: 15, style: 'throw', r: 7.5, n: 7 },
  rugby: { label: 'rugby', blurb: 'passing drills, hands like glue', flight: 'arc', up: 0.5, speed: 9, style: 'pass', r: 5, n: 6 },
  aussie_rules: { label: 'footy', blurb: 'marking practice: up and over', flight: 'arc', up: 6, speed: 13, style: 'kick', r: 9, n: 6 },
  field_hockey: { label: 'hockey', blurb: 'passing drills, quick sticks', flight: 'ground', up: 0, speed: 9, style: 'stick', r: 5, n: 6 },
  athletics: { label: 'athletics', blurb: 'laps, laps and more laps', flight: 'none', up: 0, speed: 0, style: 'run', r: 6, n: 6 },
};
/** made-up club colours: a main colour and a second */
const KITS: [number, number][] = [
  [0xd8283a, WHITE], [0x2f5bd8, WHITE], [0xffd24a, 0x1a3a8a], [0x2a9a4a, WHITE], [0x6a2a8a, 0xffd24a],
  [ORANGE, BLACK], [BLACK, WHITE], [0x8a1a2a, 0x7ab8ff], [0x1aa8c8, 0xff3b6e], [0xf6f0e0, 0x2a2a6a],
];
const SKINS = [0xf6d6b8, 0xf2c49b, 0xd8a070, 0xc68a5e, 0x8a5a3a, 0x5a3a24];
const HAIRS = [0x1c1420, 0x3a2418, 0x6a3a1a, 0xe8c86a, 0x1c1420, 0xa83a1a];

const CAP = (c: number): P[] => [[S(0.155, 0, 0.22, 0, 1, 0.6, 1), c], [C(0.12, 0.12, 0.02, 0, 0.22, 0.12, 12).scale(1, 1, 1.3), c]];

/** one player's kit, for this sport in these colours */
function kitLook(sp: Sport, A: number, Bc: number, rnd: () => number): Look {
  const skin = SKINS[Math.floor(rnd() * SKINS.length)], hair = Math.floor(rnd() * 2), hairC = HAIRS[Math.floor(rnd() * HAIRS.length)];
  const base: Look = { skin, shirt: A, sleeve: A, pants: Bc, shoe: BLACK, hair, hairC };
  switch (sp) {
    case 'american_football':
      return { ...base, pants: WHITE, hair: -1,
        hat: [[S(0.19, 0, 0.19, 0, 1, 1.05, 1.1, 12), A], [B(0.045, 0.03, 0.42, 0, 0.385, 0), Bc], [ROD(0.012, -0.11, 0.12, 0.19, 0.11, 0.12, 0.19), 0xd8d8e0], [ROD(0.012, -0.1, 0.05, 0.18, 0.1, 0.05, 0.18), 0xd8d8e0], [ROD(0.012, 0, 0.03, 0.18, 0, 0.14, 0.2), 0xd8d8e0]],
        wear: [[S(0.2, 0, 0.5, 0, 1.6, 0.45, 1.05), A], [B(0.12, 0.12, 0.02, 0, 0.25, 0.14), Bc]] };
    case 'baseball': return { ...base, shirt: WHITE, sleeve: A, pants: 0xe8e4dc, hat: CAP(A), wear: [[B(0.14, 0.04, 0.02, 0, 0.32, 0.15), A]] };
    case 'basketball': return { ...base, sleeve: skin, pants: A, shoe: WHITE, wear: [[B(0.14, 0.12, 0.02, 0, 0.25, 0.14), Bc]] };
    case 'ice_hockey': return { ...base, pants: BLACK, hands: A, hair: -1, hat: [[S(0.17, 0, 0.21, 0, 1, 0.85, 1.08, 12), A], [B(0.26, 0.05, 0.02, 0, 0.17, 0.17), 0xcfe8ff]] };
    case 'cricket': return { ...base, shirt: WHITE, sleeve: WHITE, pants: WHITE, shoe: WHITE, hat: CAP(A) };
    case 'aussie_rules': case 'athletics': return { ...base, sleeve: skin };
    default: return base;
  }
}

/** the team for this ground: name, blurb, and the coach in a club tracksuit */
export function teamDef(base: CharDef, spot: Spot, rnd: () => number): CharDef {
  const sp = spot.sport ?? 'soccer', info = SPORTS[sp];
  const [A, Bc] = KITS[Math.floor(rnd() * KITS.length)];
  spot.kit = [A, Bc];
  return {
    ...base, name: 'The Home Team', blurb: `${info.label}: ${info.blurb}`,
    look: { skin: SKINS[Math.floor(rnd() * SKINS.length)], shirt: A === WHITE || A === 0xf6f0e0 ? Bc : A, sleeve: Bc, pants: BLACK, shoe: WHITE, hair: 0, hairC: 0x8a8a96,
      hat: sp === 'baseball' || sp === 'cricket' ? CAP(A) : undefined, wear: [[S(0.03, 0.06, 0.3, 0.15), GOLD], [ROD(0.006, 0.06, 0.3, 0.15, -0.08, 0.55, 0.12), 0xd8283a]] },
  };
}

function buildTeam(c: Local) {
  const sp = c.spot.sport ?? 'soccer', info = SPORTS[sp];
  const [A, Bc] = c.spot.kit ?? KITS[0];
  // the drill's ring of players, on open ground (the ring shrinks to fit)
  const pos: { x: number; z: number; y: number }[] = [];
  for (const k of [1, 0.75, 0.55]) {
    pos.length = 0;
    for (let i = 0; i < info.n; i++) {
      const a = c.yaw + (i / info.n) * Math.PI * 2, x = c.x + Math.sin(a) * info.r * k, z = c.z + Math.cos(a) * info.r * k;
      if (openGround(c.world, x, z, 0.5)) pos.push({ x, z, y: c.world.groundAt(x, z, c.y + 2) });
    }
    if (pos.length >= Math.min(4, info.n)) break;
  }
  c.d.players = pos.map((p, i) => {
    const rig = new Rig(kitLook(sp, A, Bc, c.rnd), c.parts);
    if (sp === 'ice_hockey' || sp === 'field_hockey') rig.wr[1].add(mesh([[ROD(0.018, 0, 0, 0, 0, -0.74, 0.32), sp === 'ice_hockey' ? BLACK : 0x8a5a3a], [B(0.05, 0.07, 0.26, 0, -0.76, 0.44), sp === 'ice_hockey' ? BLACK : GOLD]]));
    if (sp === 'baseball') rig.wr[0].add(mesh([[S(0.09, 0, -0.08, 0.02, 1, 1.25, 0.7), 0x8a5a2a]]));
    rig.root.position.set(p.x, p.y, p.z);
    c.g.add(rig.root);
    return { rig, ...p, yaw: Math.atan2(c.x - p.x, c.z - p.z), i };
  });
  const ball: P[] = sp === 'soccer' ? [[S(0.11, 0, 0, 0, 1, 1, 1, 10), WHITE], [S(0.05, 0, 0.02, 0.08, 1, 1, 0.6), BLACK], [S(0.05, 0.08, 0.03, -0.03, 0.6, 1, 1), BLACK], [S(0.05, -0.07, -0.04, -0.04, 0.6, 1, 1), BLACK]]
    : sp === 'basketball' ? [[S(0.12, 0, 0, 0, 1, 1, 1, 10), ORANGE], [TOR(0.121, 0.006, 0, 0, 0), BLACK]]
    : sp === 'ice_hockey' ? [[C(0.04, 0.04, 0.025, 0, 0, 0, 10), BLACK]]
    : sp === 'baseball' || sp === 'field_hockey' ? [[S(0.04, 0, 0, 0, 1, 1, 1, 8), WHITE]]
    : sp === 'cricket' ? [[S(0.04, 0, 0, 0, 1, 1, 1, 8), 0xc8283a]]
    : [[S(0.1, 0, 0, 0, 0.62, 0.62, 1, 10), sp === 'rugby' ? 0xf0ece0 : sp === 'aussie_rules' ? 0xc8283a : 0x8a4a2a]];
  c.d.ball = mesh(ball);
  c.d.ball.visible = info.flight !== 'none';
  c.g.add(c.d.ball);
  c.d.holder = 0; c.d.recv = Math.min(1, pos.length - 1); c.d.fly = false; c.d.tau = 0; c.d.dur = 1; c.d.spin = 0;
}

const bp = new THREE.Vector3();
function animTeam(c: Local, t: number, dt: number, ses: Session) {
  const sp = c.spot.sport ?? 'soccer', info = SPORTS[sp];
  const pl = c.d.players as { rig: Rig; x: number; y: number; z: number; yaw: number; i: number }[];
  const n = pl.length;
  // the drill: hold, then the ball's in the air (or along the ground) to the next player
  const d = c.d;
  d.tau += dt;
  if (n >= 2 && info.flight !== 'none') {
    if (!d.fly && d.tau > 0.9) { d.fly = true; d.tau = 0; const a = pl[d.holder], b = pl[d.recv]; d.dur = Math.max(0.5, Math.hypot(a.x - b.x, a.z - b.z) / info.speed); }
    else if (d.fly && d.tau >= d.dur) {
      d.fly = false; d.tau = 0; d.holder = d.recv;
      let r = Math.floor(c.rnd() * (n - 1)); if (r >= d.holder) r++;
      d.recv = r;
    }
  }
  const H = pl[d.holder], R = pl[d.recv];
  // the ball
  if (n >= 2 && info.flight !== 'none') {
    if (d.fly) {
      const s = Math.min(1, d.tau / d.dur);
      const ground = info.flight === 'ground', y0 = ground ? 0.1 : info.style === 'kick' ? 0.3 : 1.25, y1 = ground ? 0.1 : 1.2;
      bp.set(H.x + (R.x - H.x) * s, 0, H.z + (R.z - H.z) * s);
      let y = H.y + (R.y - H.y) * s + y0 + (y1 - y0) * s;
      if (info.flight === 'arc') y += 4 * info.up * s * (1 - s);
      if (info.flight === 'bounce') y = H.y + 0.13 + 0.95 * Math.pow(Math.abs(1 - 2 * s), 0.8);
      bp.y = y;
      d.spin += dt * 14;
    } else {
      // held, or at the feet
      const fx = Math.sin(H.yaw), fz = Math.cos(H.yaw);
      if (info.style === 'kick' && sp === 'soccer' || info.style === 'stick') bp.set(H.x + fx * 0.45, H.y + (sp === 'ice_hockey' ? 0.015 : 0.1), H.z + fz * 0.45);
      else { H.rig.hand(1, bp); H.rig.root.localToWorld(bp); }
    }
    d.ball.position.copy(bp);
    d.ball.rotation.set(d.spin, H.yaw, 0);
  }
  for (const P of pl) {
    const g = P.rig, p = g.rest();
    let tx = bp.x, tz = bp.z;
    if (P === H && !d.fly) { tx = R.x; tz = R.z; }
    if (info.style === 'run') {
      // laps round the coach
      const a = c.yaw + (P.i / n) * Math.PI * 2 + t * 0.55, rr = Math.hypot(P.x - c.x, P.z - c.z) || info.r;
      P.x = c.x + Math.sin(a) * rr; P.z = c.z + Math.cos(a) * rr;
      P.y = c.world.groundAt(P.x, P.z, P.y + 1);
      P.yaw = a + Math.PI / 2;
      g.gait(t * 7.5 + P.i, 0.55, 1.2); p.lean = 0.15;
    } else {
      let dy = Math.atan2(tx - P.x, tz - P.z) - P.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      P.yaw += dy * Math.min(1, dt * 6);
      // ready stance: knees soft, bouncing a little
      p.kn[0] = p.kn[1] = 0.3; p.th[0] = p.th[1] = -0.15; p.lean = 0.15; p.ab[0] = p.ab[1] = 0.25; p.lift = -0.05 + Math.abs(Math.sin(t * 5 + P.i)) * 0.03;
      if (info.style === 'stick') { p.sh[1] = -0.5; p.el[1] = -0.3; p.sh[0] = -0.4; p.ab[0] = -0.2; p.lean = 0.35; }
      if (P === H) {
        const w = d.fly ? Math.max(0, 1 - d.tau / 0.35) : Math.min(1, d.tau / 0.9);
        const go = d.fly && d.tau < 0.35;
        switch (info.style) {
          case 'kick': p.th[1] = go ? -1.1 * w : 0.7 * w; p.kn[1] = go ? 0.15 : 1.1 * w; p.sh[0] = -0.5 * w; p.ab[0] = 0.6; if (sp === 'aussie_rules' && !d.fly) { p.sh[1] = -0.9; p.el[1] = -0.6; } break;
          case 'throw': p.sh[1] = go ? -1.9 : 0.9 + 1.4 * w; p.el[1] = go ? -0.2 : -1.4 * w; p.ab[1] = 0.4; p.sh[0] = -1.2 * w; p.twist = go ? -0.5 : 0.5 * w; p.th[0] = -0.4 * w; break;
          case 'pass': p.sh[0] = p.sh[1] = go ? -1.4 : -0.8; p.el[0] = p.el[1] = go ? -0.2 : -1.3; p.ab[0] = p.ab[1] = 0.1; p.twist = go ? 0 : 0.4 * w; break;
          case 'stick': p.sh[1] = go ? -1.0 : 0.2 * w - 0.5; p.sh[0] = go ? -0.9 : -0.4 + 0.5 * w; break;
        }
      } else if (P === R && d.fly) {
        // hands up to take it (or a foot out)
        if (info.flight === 'ground') { p.th[1] = -0.5; p.kn[1] = 0.2; }
        else { p.sh[0] = p.sh[1] = info.up > 3 ? -2.8 : -1.4; p.el[0] = p.el[1] = -0.3; p.ab[0] = p.ab[1] = 0.15; }
      }
    }
    g.apply();
    g.root.position.set(P.x, P.y, P.z);
    g.root.rotation.y = P.yaw;
  }
  // the coach follows the play, or turns to a skater who rolls up; now and then, the whistle
  const Pp = ses.player.pos, near = Math.hypot(Pp.x - c.x, Pp.z - c.z) < 9;
  const want = near ? Math.atan2(Pp.x - c.x, Pp.z - c.z) : Math.atan2(bp.x - c.x, bp.z - c.z);
  let dy = want - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  c.yaw += dy * Math.min(1, dt * 3);
  const p = c.rig.rest();
  const blow = (t % 7) < 1.2;
  p.sh[1] = blow ? -2.2 : -0.6; p.el[1] = blow ? -2.0 : -1.4; p.ab[1] = blow ? -0.25 : -0.5;
  p.sh[0] = -0.6; p.el[0] = -1.4; p.ab[0] = -0.5;
  c.rig.apply(); c.place();
}

// ---- where they can be -------------------------------------------------------

function findSpots(md: MapData, world: World, rnd: () => number, region: RegionId, near?: { x: number; z: number }): Spot[] {
  const out: Spot[] = [];
  const edge = md.half - 20;
  const inside = (x: number, z: number) => Math.abs(x) < edge && Math.abs(z) < edge;
  const ok = (x: number, z: number, r = 0.8) => inside(x, z) && openGround(world, x, z, r);
  const y = (x: number, z: number) => world.groundAt(x, z);
  const add = (kind: SpotKind, x: number, z: number, yaw = rnd() * 6.28, extra: Partial<Spot> = {}) => out.push({ kind, x, z, y: y(x, z), yaw, ...extra });
  // nudge to the nearest open spot within a few metres
  const nudge = (x: number, z: number, r = 0.9): [number, number] | null => {
    if (ok(x, z, r)) return [x, z];
    for (let k = 0; k < 14; k++) { const a = rnd() * 6.28, d = 2 + k * 0.8, nx = x + Math.cos(a) * d, nz = z + Math.sin(a) * d; if (ok(nx, nz, r)) return [nx, nz]; }
    return null;
  };
  for (const a of md.areas) {
    const kind = a.kind === 'plaza' ? 'plaza' : a.kind === 'park' || a.kind === 'grass' ? 'park' : a.kind === 'sand' ? 'beach' : null;
    if (!kind) continue;
    let cx = 0, cz = 0;
    const n = a.outer.length / 2;
    for (let i = 0; i < n; i++) { cx += a.outer[i * 2]; cz += a.outer[i * 2 + 1]; }
    cx /= n; cz /= n;
    if (!pointInRing(cx, cz, a.outer)) continue;
    const p = nudge(cx, cz, 1.2);
    if (p) add(kind, p[0], p[1]);
  }
  // paths: pedestrian streets and footways (walkers stroll a stretch of them), car-street pavements
  for (const r of md.roads) {
    if (r.bridge || r.layer) continue;
    const L = lineLength(r.pts);
    if (L < 24) continue;
    const mid = Math.floor(r.pts.length / 4) * 2, x = r.pts[mid], z = r.pts[mid + 1];
    const nx = r.pts[Math.min(r.pts.length - 2, mid + 2)] - x, nz = r.pts[Math.min(r.pts.length - 1, mid + 3)] - z;
    const yaw = Math.atan2(nx, nz);
    if (r.cls === 'pedestrian' || r.cls === 'footway' || r.cls === 'path') {
      if (!inside(x, z) || !openGround(world, x, z, 0.4)) continue;
      // the stretch to walk: up to 30 m of the path either side of the middle
      const route = clip(r.pts, L / 2 - 15, L / 2 + 15);
      if (route.every((_, i) => i % 2 || openGround(world, route[i], route[i + 1], 0.2))) add('ped', x, z, yaw, { route });
    } else if (r.car && r.cls !== 'motorway' && r.cls !== 'trunk') {
      const off = r.width / 2 + 1.6, sx = x + (nz / (Math.hypot(nx, nz) || 1)) * off, sz = z - (nx / (Math.hypot(nx, nz) || 1)) * off;
      if (ok(sx, sz, 0.6)) add('street', sx, sz, yaw + Math.PI / 2 * (rnd() < 0.5 ? 1 : -1), { route: clip(offsetPts(r.pts, -off), L / 2 - 15, L / 2 + 15) });
    }
  }
  // crossings, stations, food
  for (const p of md.pois) {
    if (p.kind === 'crossing' || p.kind === 'signals') {
      // stand on the kerb beside it
      const q = nudge(p.x, p.z, 0.4);
      if (q && Math.hypot(q[0] - p.x, q[1] - p.z) < 7) add('crossing', q[0], q[1], Math.atan2(p.x - q[0], p.z - q[1]));
    } else if (p.kind === 'station' || p.kind === 'food') {
      const q = nudge(p.x, p.z, 0.8);
      if (q && Math.hypot(q[0] - p.x, q[1] - p.z) < 12) add(p.kind, q[0], q[1], Math.atan2(q[0] - p.x, q[1] - p.z));
    }
  }
  // the water's edge: walkable ground with water a few metres off to one side
  for (let k = 0; k < 400 && out.filter((s) => s.kind === 'water').length < 12; k++) {
    const x = (rnd() * 2 - 1) * edge, z = (rnd() * 2 - 1) * edge;
    if (!ok(x, z, 0.6)) continue;
    for (let j = 0; j < 8; j++) {
      const a = (j / 8) * Math.PI * 2, wx = x + Math.sin(a) * 4, wz = z + Math.cos(a) * 4;
      if (!isNaN(world.waterAt(wx, wz)) && !isNaN(world.waterAt(x + Math.sin(a) * 7, z + Math.cos(a) * 7))) {
        const s: Spot = { kind: 'water', x, z, y: y(x, z), yaw: a };
        out.push(s);
        break;
      }
    }
  }
  // tall facades for the window cleaner: a long wall of a tower with open ground at its foot
  for (const b of md.buildings) {
    if (!(b.height >= 26) || b.minHeight > 0) continue;
    const n = b.outer.length / 2;
    for (let i = 0; i < n; i++) {
      const ax = b.outer[i * 2], az = b.outer[i * 2 + 1], bx = b.outer[((i + 1) % n) * 2], bz = b.outer[((i + 1) % n) * 2 + 1];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 8) continue;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      // outward normal: whichever side isn't inside the footprint
      let ox = (bz - az) / L, oz = -(bx - ax) / L;
      if (pointInRing(mx + ox * 1.5, mz + oz * 1.5, b.outer)) { ox = -ox; oz = -oz; }
      const fx = mx + ox * 2.5, fz = mz + oz * 2.5;
      if (!ok(fx, fz, 0.8)) continue;
      out.push({ kind: 'tall', x: mx + ox * 0.15, z: mz + oz * 0.15, y: world.terrainAt(fx, fz), yaw: Math.atan2(ox, oz), top: b.height });
      break;
    }
  }
  // stadiums and arenas: the home team trains on the pitch inside, or out by the doors
  const mid = (r: Pts) => { let x = 0, z = 0; const n = r.length / 2; for (let i = 0; i < n; i++) { x += r[i * 2]; z += r[i * 2 + 1]; } return [x / n, z / n]; };
  const grounds = [
    ...md.areas.filter((a) => a.kind === 'pitch' && a.stadium).map((a) => ({ outer: a.outer, sport: a.sport, building: false })),
    ...md.buildings.filter((b) => b.arena && b.area > 1500).map((b) => ({ outer: b.outer, sport: b.sport, building: true })),
  ];
  // inside a ground (on its pitch) beats outside it; outside, keep off the railway lines
  const offRail = (x: number, z: number) => md.railways.every((r) => {
    for (let i = 0; i + 3 < r.pts.length; i += 2) if (segDist(x, z, r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3])[0] < 10) return false;
    return true;
  });
  const inner: Spot[] = [], outer: Spot[] = [];
  for (const st of grounds) {
    const [cx, cz] = mid(st.outer);
    if (!inside(cx, cz)) continue;
    const pitch = md.areas.find((a) => a.kind === 'pitch' && !a.stadium && pointInRing(mid(a.outer)[0], mid(a.outer)[1], st.outer));
    const sport = parseSport(st.sport) ?? parseSport(pitch?.sport) ?? homeSport(region, st.building && !pitch);
    const mk = (x: number, z: number): Spot => ({ kind: 'arena', x, z, y: y(x, z), yaw: Math.atan2(cx - x, cz - z), sport });
    const tries: [number, number][] = [];
    if (pitch) tries.push(mid(pitch.outer) as [number, number]);
    tries.push([cx, cz]);
    let at: [number, number] | null = null;
    for (const [x, z] of tries) if ((at = nudge(x, z, 1.2)) && pointInRing(at[0], at[1], st.outer)) { inner.push(mk(at[0], at[1])); break; }
    if (at && pointInRing(at[0], at[1], st.outer)) continue;
    // round the outside: each corner, pushed out away from the middle
    const n = st.outer.length / 2;
    for (let i = 0; i < n; i++) {
      const x = st.outer[i * 2], z = st.outer[i * 2 + 1], L = Math.hypot(x - cx, z - cz) || 1;
      const q = nudge(x + ((x - cx) / L) * 12, z + ((z - cz) / L) * 12, 1.2);
      if (q && offRail(q[0], q[1])) { outer.push(mk(q[0], q[1])); break; }
    }
  }
  out.push(...(inner.length ? inner : outer));
  // the wilds: when hardly anything is mapped, open land around where the skater starts
  if (md.buildings.length < 40) {
    const cx = near?.x ?? 0, cz = near?.z ?? 0;
    for (let k = 0; k < 60 && out.filter((s) => s.kind === 'wild').length < 8; k++) {
      const a = rnd() * 6.28, d = 18 + rnd() * 120, x = cx + Math.sin(a) * d, z = cz + Math.cos(a) * d;
      if (ok(x, z, 1.5) && Math.abs(y(x, z + 1.5) - y(x, z - 1.5)) < 1 && Math.abs(y(x + 1.5, z) - y(x - 1.5, z)) < 1) add('wild', x, z);
    }
  }
  return out;
}

function clip(pts: number[], s0: number, s1: number) {
  const out: number[] = [];
  let acc = 0;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3], l = Math.hypot(bx - ax, bz - az);
    const a = Math.max(s0, acc), b = Math.min(s1, acc + l);
    if (b > a && l > 0) {
      const ta = (a - acc) / l, tb = (b - acc) / l;
      if (!out.length) out.push(ax + (bx - ax) * ta, az + (bz - az) * ta);
      out.push(ax + (bx - ax) * tb, az + (bz - az) * tb);
    }
    acc += l;
  }
  return out;
}
function offsetPts(pts: number[], d: number) {
  const out: number[] = [];
  const n = pts.length / 2;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    const dx = pts[b * 2] - pts[a * 2], dz = pts[b * 2 + 1] - pts[a * 2 + 1], l = Math.hypot(dx, dz) || 1;
    out.push(pts[i * 2] - (dz / l) * d, pts[i * 2 + 1] + (dx / l) * d);
  }
  return out;
}

// ---- the locals of one square -------------------------------------------------

const STORE = 'celplanet.locals';
/** everyone the player has ever met, by id */
export function metLocals(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(STORE) ?? '[]') as string[]); } catch { return new Set(); }
}

export class Locals implements Actor {
  readonly group = new THREE.Group();
  readonly list: Local[] = [];
  private met = metLocals();
  constructor(md: MapData, world: World, region: RegionId, night: number, seed: number, near: { x: number; z: number } | undefined,
    private onMeet: (def: CharDef, firstTime: boolean, total: number) => void = () => {}, force: string[] = [],
    /** where groups are already gathered (dancers, a cypher, a picnic): no one sets up in the middle of them */
    avoid: { x: number; z: number; r: number }[] = []) {
    this.group.name = 'locals';
    // scramble the seed first: neighbouring squares have similar seeds, and similar first dice
    let h = (seed ^ 0x51ed270b) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
    const rnd = mulberry32(h >>> 0);
    for (let i = 0; i < 4; i++) rnd();
    const clear = (x: number, z: number) => avoid.every((a) => Math.hypot(a.x - x, a.z - z) > a.r + 5);
    const spots = findSpots(md, world, rnd, region, near).filter((s) => clear(s.x, s.z)
      // walkers too: their beat mustn't cut through a group
      && (!s.route || s.route.every((v, i) => i % 2 || clear(v, s.route![i + 1]))));
    // three to six of them, more in busier places
    const want = Math.min(6, 2 + Math.round(rnd() * 2 + Math.min(2, md.buildings.length / 1500)));
    const pool = CHARACTERS.map((d) => {
      const fits = spots.filter((s) => d.where.includes(s.kind) && (!d.walks || s.route));
      const rw = d.region ? (d.region[region] ?? (d.region as { _?: number })._ ?? 1) : 1;
      return { d, fits, w: fits.length ? d.chance * rw * (night > 0.5 ? d.night ?? 1 : 1) * (0.5 + rnd()) : 0 };
    });
    const parts = personParts();
    const taken: Spot[] = [];
    // tests and screenshots: ?locals=id,id puts those characters at the nearest spot that suits them
    for (const id of force) {
      const o = pool.find((x) => x.d.id === id);
      if (!o) continue;
      o.w = 0;
      const cx = near?.x ?? 0, cz = near?.z ?? 0;
      const free = (o.fits.length ? o.fits : spots).filter((s) => taken.every((t) => Math.hypot(t.x - s.x, t.z - s.z) > 12));
      free.sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz));
      const spot = free[0] ? { ...free[0], route: o.d.walks ? free[0].route ?? [free[0].x - 8, free[0].z, free[0].x + 8, free[0].z] : free[0].route } : null;
      if (!spot) continue;
      taken.push(spot);
      if (o.d.id === 'team') spot.sport ??= homeSport(region, false);
      const c = new Local(o.d.id === 'team' ? teamDef(o.d, spot, rnd) : o.d, spot, parts, world, rnd);
      this.list.push(c); this.group.add(c.g); c.g.visible = false;
    }
    // a stadium in the square: its team is always out training (on top of the usual handful)
    const team = pool.find((x) => x.d.id === 'team')!;
    if (!force.length && team.fits.length) {
      const spot = { ...team.fits[Math.floor(rnd() * team.fits.length)] };
      taken.push(spot);
      const c = new Local(teamDef(team.d, spot, rnd), spot, parts, world, rnd);
      this.list.push(c); this.group.add(c.g); c.g.visible = false;
    }
    const extra = this.list.length;
    while (!force.length && this.list.length < want + extra) {
      const tot = pool.reduce((s, o) => s + o.w, 0);
      if (tot <= 0) break;
      let r = rnd() * tot, k = 0;
      for (; k < pool.length - 1; k++) { r -= pool[k].w; if (r <= 0) break; }
      const o = pool[k];
      o.w = 0; // once per square
      // somewhere not already taken, well apart from the others
      const free = o.fits.filter((s) => taken.every((t) => Math.hypot(t.x - s.x, t.z - s.z) > 50));
      if (!free.length) continue;
      const spot = free[Math.floor(rnd() * free.length)];
      taken.push(spot);
      const c = new Local(o.d, spot, parts, world, rnd);
      this.list.push(c);
      this.group.add(c.g);
      c.g.visible = false;
    }
  }

  update(dt: number, ses: Session) {
    const P = ses.player.pos;
    for (const c of this.list) {
      const d = Math.hypot(c.x - P.x, c.z - P.z);
      c.on = d < 260;
      c.g.visible = c.on;
      if (!c.on) continue;
      c.t += dt;
      c.def.anim(c, c.t, dt, ses);
      // turn toward a skater who rolls up
      if (c.def.faces && d < 9 && !c.def.walks) {
        const want = Math.atan2(P.x - c.x, P.z - c.z);
        let dy = want - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        c.yaw += dy * Math.min(1, dt * 2.5);
        c.rig.root.rotation.y = c.yaw;
      } else if (c.def.faces && !c.def.walks && c.def.id !== 'astronaut') {
        let dy = c.spot.yaw - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        c.yaw += dy * Math.min(1, dt * 1);
        c.rig.root.rotation.y = c.yaw;
      }
      // a wave on meeting (the free arm)
      if (c.waveT > 0) {
        c.waveT -= dt;
        const r = c.rig.p;
        r.sh[0] = -2.7; r.el[0] = -0.4 + Math.sin(c.t * 14) * 0.35; r.ab[0] = 0.35;
        c.rig.apply();
      }
      // meeting them: close enough to say hello (the window cleaner counts from the street below)
      const near = c.def.id === 'window' ? d < 9 : d < 7 && Math.abs(P.y - c.y) < 4;
      if (!c.met && near) {
        c.met = true;
        c.waveT = 2.5;
        const first = !this.met.has(c.def.id);
        if (first) { this.met.add(c.def.id); try { localStorage.setItem(STORE, JSON.stringify([...this.met])); } catch { /* private mode */ } }
        ses.player.addTrick(ses, `MET ${c.def.name.replace(/^The /, '').toUpperCase()}`, first ? 400 : 150);
        this.onMeet(c.def, first, this.met.size);
      }
    }
  }

  get ids() { return this.list.map((c) => c.def.id); }
}
