import * as THREE from 'three';
import { mulberry32 } from '../core/math';
import type { MapData, Road } from '../geo/mapdata';
import { offsetLine } from '../geo/geom';
import type { Elevation } from '../world/bridges';
import type { World } from '../world/collision';
import type { Actor, Session } from '../game/session';
import type { DensityMap } from './density';
import { personMaterial, personParts, RIG, bake } from './meshes';
import { planGatherings, type Gathering, type Role, type Slot, type GatherKind } from './gatherings';
import type { RegionId } from '../geo/region';
import type { RoadIndex } from '../world/props';
import { BUSY, CARRY, PAL, dressFor, outfitParts, pickArchetype, type Archetype, type Carry, type Climate, type Outfit } from './outfits';

// Pedestrians walk the real sidewalks, footways, shopping streets and park paths, as thick as the
// neighbourhood suggests. Skate at them and they throw themselves out of the way, land in a heap,
// pick themselves up and carry on. Only people near the player exist; the rest are recycled.

interface Walk {
  p: Float32Array; cum: Float32Array; len: number; rho: number;
  mx: number; mz: number;
  /** walks touching each end */
  ends: [Walk[], Walk[]];
}

type PedState = 'walk' | 'idle' | 'dive' | 'down' | 'getup' | 'return' | 'gather';

/** people further off than this aren't drawn */
const DRAW_DIST = 120;

class Ped {
  active = false;
  walk!: Walk; s = 0; dir: 1 | -1 = 1; off = 0;
  speed = 1.3;
  state: PedState = 'walk';
  t = 0;
  x = 0; y = 0; z = 0; yaw = 0;
  vx = 0; vy = 0; vz = 0;
  pitch = 0; roll = 0;
  phase = 0;
  scale = 1;
  hair = 0;
  shirt = new THREE.Color(); pants = new THREE.Color(); skin = new THREE.Color(); hairC = new THREE.Color(); shoe = new THREE.Color();
  arms = 0; // 0 walking, 1 flailing overhead
  cd = 0;
  /** walking style: stride swing (rad), arm swing, bounce, slouch */
  stride = 0.4; armSwing = 0.7; bounce = 1; slouch = 0;
  /** what they do standing still: 0 phone, 1 look around, 2 arms folded, 3 hands in pockets */
  idleKind = 0;
  idleT = 0;
  bag = false;
  /** heading they're turning toward */
  yawT = 0;
  /** 0 striding .. 1 standing (blends gait into the idle pose) */
  still = 0;
  /** member of a gathering: what they're doing there, and where */
  role: Role | null = null;
  gs: GState | null = null;
  slot: Slot | null = null;
  /** index among the gathering's members of the same role */
  ri = 0;
  /** personal timing offset */
  act = 0;
  /** who they are (jogger, dog walker, commuter…), what they carry, and what they're wearing */
  arch: Archetype = 'none';
  carry: Carry = 'none';
  fit: Outfit | null = null;
  coatC = new THREE.Color(); scarfC = new THREE.Color(); hatC = new THREE.Color(); handC = new THREE.Color(); propC = new THREE.Color(); petC = new THREE.Color();
  baseSpeed = 1.3;
  /** walking with their hands in their pockets against the cold */
  pockets = false;
  /** a little unsteady (late at night) */
  tipsy = false;
  scaleDog = 1;
}

/** a gathering as it runs: who's in it, whether it's near enough to be out, cheering */
interface GState { g: Gathering; members: Ped[]; on: boolean; t: number; cheer: number; cd: number; s: number; dir: 1 | -1 }

const CHEER_LABEL: Record<GatherKind, string> = {
  cypher: 'CYPHER SESSION', capoeira: 'RODA!', speech: 'HECKLER', protest: 'SOLIDARITY', taichi: 'INNER PEACE', drums: 'ON THE BEAT', dance: 'DANCE OFF',
};
const PLACARDS = [0xfff4d0, 0xffffff, 0xffd24a, 0xff6a6a, 0x7fd8ff, 0xb8ff7a, 0xffa8d8];
const DRUMS = [0xc8643c, 0x8a4a2a, 0xd8a04a, 0x3a8a6a, 0xd83a3a];

/** pose overrides for gathering roles (NaN = leave the default) */
const RP = {
  sh: [0, 0], el: [0, 0], ab: [0, 0], th: [0, 0], kn: [0, 0], la: [0, 0],
  arms: [false, false], legs: false, walk: false, lean: 0, twist: 0, sway: 0, hx: 0, hy: NaN,
  pitch: 0, roll: 0, spin: 0, lift: 0, hipH: -1, kind: -1,
};

const SHIRTS = [0xf6f6f2, 0x2a2838, 0x3b4a7a, 0xd8323c, 0xffd24a, 0x7fd8a0, 0xff8ac0, 0x8fb0ff, 0xc9ccd6, 0xff8a3c, 0x6a4a8a, 0x2fb0a0, 0xb8a080];
const SHOES = [0xff3b4e, 0x2f8bff, 0xffd24a, 0xfaf8ff, 0xfaf8ff, 0x1c1828, 0x3cd38a, 0xff8a3c, 0xa75cff];
const PANTS = [0x2a2838, 0x3b4a7a, 0x4a4458, 0xc8b89a, 0x1c1828, 0x6a7a9a, 0xe8e4dc];
const SKINS = [0xf6d6b8, 0xf2c49b, 0xe0a878, 0xc68a5e, 0x9a6440, 0x6e4630];
const HAIRS = [0x1c1420, 0x1c1420, 0x3a2418, 0x5a3a20, 0xb08040, 0xe8d8b0, 0x8a8a96, 0xff5a8a, 0x5ad8ff];

const UP = new THREE.Vector3(0, 1, 0), XA = new THREE.Vector3(1, 0, 0), ZA = new THREE.Vector3(0, 0, 1);
const tmpC = new THREE.Color();
const mRoot = new THREE.Matrix4(), mPart = new THREE.Matrix4(), mTmp = new THREE.Matrix4();
const mHip = new THREE.Matrix4(), mChest = new THREE.Matrix4(), mNeck = new THREE.Matrix4(), mA = new THREE.Matrix4(), mB = new THREE.Matrix4(), mC = new THREE.Matrix4();
const CHEST_Y = 0.86, NECK_Y = 1.45;
const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), e = new THREE.Euler();
const v = new THREE.Vector3(), sc = new THREE.Vector3(), tmpV = new THREE.Vector3();

export class Crowd implements Actor {
  /** seeded from the location, so everyone gets the same street life */
  private rnd: () => number;
  readonly group = new THREE.Group();
  walks: Walk[] = [];
  peds: Ped[] = [];
  radius = 150;
  private target = 0;
  private recount = 0;
  private mesh: Record<'head' | 'torso' | 'upperArm' | 'forearm' | 'hand' | 'thigh' | 'shin' | 'shoe' | 'bag', THREE.InstancedMesh>;
  private hairMesh: THREE.InstancedMesh[];
  /** groups doing something together (cyphers, speeches, marches…) */
  gatherings: GState[] = [];
  private time = 0;
  private props: { board: THREE.InstancedMesh; pole: THREE.InstancedMesh; crate: THREE.InstancedMesh; drum: THREE.InstancedMesh };

  constructor(private md: MapData, private world: World, el: Elevation, private dens: DensityMap, public max = 220, seed = 1, opts: { region?: RegionId; roads?: RoadIndex; near?: { x: number; z: number }; climate?: Climate } = {}) {
    this.rnd = mulberry32(seed);
    this.group.name = 'crowd';
    this.climate = opts.climate ?? { temp: 18, hour: 13, part: 'day' };
    this.buildWalks(el);
    // gatherings get their own people (and their own dice, so the street crowd stays as it was)
    const grnd = mulberry32(seed ^ 0x6a09e667);
    const plans = opts.region ? planGatherings(md, world, opts.roads, dens, opts.region, grnd, opts.near) : [];
    const gN = plans.reduce((n, g) => n + g.slots.length, 0);
    const walkers = max;
    max += gN;
    const parts = personParts(), mat = personMaterial();
    const im = (g: THREE.BufferGeometry, n: number) => { const m = new THREE.InstancedMesh(g, mat, Math.max(1, n)); m.count = 0; m.frustumCulled = false; this.group.add(m); return m; };
    this.mesh = {
      head: im(parts.head, max), torso: im(parts.torso, max), bag: im(parts.bag, max),
      upperArm: im(parts.upperArm, max * 2), forearm: im(parts.forearm, max * 2), hand: im(parts.hand, max * 2),
      thigh: im(parts.thigh, max * 2), shin: im(parts.shin, max * 2), shoe: im(parts.shoe, max * 2),
    };
    this.hairMesh = parts.hair.map((g) => im(g, max));
    const op = outfitParts();
    this.wear = {
      armBare: im(op.armBare, max * 2), shinBare: im(op.shinBare, max * 2), coat: im(op.coat, max), skirt: im(op.skirt, max), scarf: im(op.scarf, max),
      sunhat: im(op.sunhat, max), hood: im(op.hood, max),
      cane: im(op.cane, walkers), case: im(op.case, walkers), cup: im(op.cup, walkers), phone: im(op.phone, walkers), parcel: im(op.parcel, walkers),
      shopbag: im(op.shopbag, walkers * 2), stroller: im(op.stroller, walkers), dog: im(op.dog, walkers), leash: im(op.leash, walkers), camera: im(op.camera, walkers),
    };
    const white = new THREE.Color(1, 1, 1);
    for (const m of [...Object.values(this.mesh), ...this.hairMesh, ...Object.values(this.wear)]) m.setColorAt(0, white);
    // the dice for who's out and what they wear are their own, so the rest of the street stays as it was
    const wr = mulberry32(seed ^ 0x2545f491);
    const cl = this.climate, hot = cl.temp > 26, cold = cl.temp < 5;
    for (let i = 0; i < max; i++) {
      const p = new Ped();
      const pick = (a: number[]) => a[Math.floor(this.rnd() * a.length)];
      p.shirt.setHex(pick(SHIRTS)); p.pants.setHex(pick(PANTS)); p.skin.setHex(pick(SKINS)); p.hairC.setHex(pick(HAIRS)); p.shoe.setHex(pick(SHOES));
      p.hair = Math.floor(this.rnd() * parts.hair.length);
      p.scale = 0.9 + this.rnd() * 0.18;
      p.phase = this.rnd() * 10;
      // everyone walks a little differently: brisk commuters, strollers, bouncy kids at heart
      p.speed = 1.05 + this.rnd() * 0.55;
      p.stride = 0.3 + (p.speed - 1.05) * 0.18 + this.rnd() * 0.05;
      p.armSwing = 0.45 + this.rnd() * 0.5;
      p.bounce = 0.6 + this.rnd() * 0.9;
      p.slouch = this.rnd() < 0.3 ? 0.08 + this.rnd() * 0.1 : this.rnd() * 0.04;
      p.idleKind = Math.floor(this.rnd() * 4);
      p.bag = this.rnd() < 0.28;
      if (i >= walkers) p.bag = false;
      p.baseSpeed = p.speed;
      if (i < walkers) this.dress(p, wr, hot, cold);
      else p.fit = dressFor(cl.temp, 'none', wr);
      this.peds.push(p);
    }
    // hand the extra people their places
    let k = walkers;
    for (const g of plans) {
      const st: GState = { g, members: [], on: false, t: grnd() * 20, cheer: 0, cd: 0, s: 0, dir: 1, };
      if (g.route) st.s = Math.min(g.routeLen! - 4, 12 + grnd() * Math.max(0, g.routeLen! - 30));
      const seen: Partial<Record<Role, number>> = {};
      for (const sl of g.slots) {
        const p = this.peds[k++];
        p.role = sl.role; p.slot = sl; p.gs = st; p.act = grnd() * 10;
        p.ri = seen[sl.role] = (seen[sl.role] ?? -1) + 1;
        st.members.push(p);
      }
      this.gatherings.push(st);
    }
    // their props: placards, a soapbox, drums
    const WHITE = 0xffffff;
    const board = bake([
      { g: new THREE.BoxGeometry(0.78, 0.52, 0.03), c: WHITE },
      { g: new THREE.BoxGeometry(0.56, 0.06, 0.01).translate(0, 0.1, 0.02), c: 0x2a1a3a, paint: false },
      { g: new THREE.BoxGeometry(0.42, 0.06, 0.01).translate(-0.05, -0.04, 0.02), c: 0x2a1a3a, paint: false },
      { g: new THREE.BoxGeometry(0.56, 0.06, 0.01).translate(0, 0.1, -0.02), c: 0x2a1a3a, paint: false },
    ]);
    const pole = bake([{ g: new THREE.CylinderGeometry(0.018, 0.018, 0.95, 5).translate(0, -0.45, 0), c: 0xc8a070, paint: false }]);
    const crate = bake([{ g: new THREE.BoxGeometry(0.62, 0.44, 0.5).translate(0, 0.22, 0), c: 0xc89a5a, paint: false }, { g: new THREE.BoxGeometry(0.64, 0.05, 0.52).translate(0, 0.3, 0), c: 0x8a6438, paint: false }]);
    const drum = bake([
      { g: new THREE.CylinderGeometry(0.21, 0.15, 0.5, 10).translate(0, 0.25, 0), c: WHITE },
      { g: new THREE.CylinderGeometry(0.22, 0.22, 0.04, 10).translate(0, 0.52, 0), c: 0xf2ead8, paint: false },
      { g: new THREE.CylinderGeometry(0.155, 0.155, 0.12, 10).translate(0, 0.06, 0), c: 0x3a2a1a, paint: false },
    ]);
    const count = (r: Role) => plans.reduce((n, g) => n + g.slots.filter((x) => x.role === r).length, 0);
    this.props = { board: im(board, count('sign')), pole: im(pole, count('sign')), crate: im(crate, count('speaker')), drum: im(drum, count('drummer')) };
    const c = new THREE.Color();
    for (let i = 0; i < count('sign'); i++) this.props.board.setColorAt(i, c.setHex(PLACARDS[i % PLACARDS.length]));
    for (let i = 0; i < count('drummer'); i++) this.props.drum.setColorAt(i, c.setHex(DRUMS[i % DRUMS.length]));
    for (const m of Object.values(this.props)) { if (!m.instanceColor) m.setColorAt(0, c.setHex(0xffffff)); }
  }

  private climate: Climate;
  private wear: Record<'armBare' | 'shinBare' | 'coat' | 'skirt' | 'scarf' | 'sunhat' | 'hood' | 'cane' | 'case' | 'cup' | 'phone' | 'parcel' | 'shopbag' | 'stroller' | 'dog' | 'leash' | 'camera', THREE.InstancedMesh>;

  /** a walker's part in the street's life, their clothes for the weather and their way of moving */
  private dress(p: Ped, r: () => number, hot: boolean, cold: boolean) {
    const cl = this.climate;
    const pick = (a: number[]) => a[Math.floor(r() * a.length)];
    const a = p.arch = pickArchetype(cl, r);
    p.carry = CARRY[a];
    const f = p.fit = dressFor(cl.temp, a, r);
    // the weather's palette: pale and bright in the heat, dark and muted in the cold
    if (f.bareArms && r() < 0.6) p.shirt.setHex(pick(PAL.summer));
    if (cold && r() < 0.5) p.pants.setHex(pick(PAL.winter));
    p.coatC.setHex(pick(PAL.coats)); p.scarfC.setHex(pick(PAL.scarves)); p.hatC.setHex(pick(PAL.hats));
    p.handC.copy(p.skin);
    if (f.gloves) p.handC.setHex(pick([0x1c1828, 0x3a2a2a, 0x8a2a2a, 0x2a3a5a]));
    if (f.beanie) { p.hair = 5; p.hairC.setHex(pick(PAL.scarves)); }
    if (f.coat) p.shirt.copy(p.coatC);
    // feeling the cold: hunched, hands in pockets, a quicker step; in the heat, an easy amble
    if (cold) { p.slouch += 0.07; p.armSwing *= 0.5; p.speed *= 1.1; p.pockets = !f.gloves && r() < 0.45; p.idleKind = r() < 0.5 ? 4 : r() < 0.5 ? 2 : 3; }
    if (hot) { p.speed *= 0.86; p.bounce *= 0.8; if (r() < 0.45) p.idleKind = 5; }
    switch (a) {
      case 'jogger':
        p.speed = 2.7 + r() * 0.8; p.stride = 0.62 + r() * 0.08; p.armSwing = 1; p.bounce = 2.4; p.slouch = 0; p.bag = false; p.pockets = false;
        p.shirt.setHex(pick(PAL.sport)); p.pants.setHex(f.bareLegs ? pick([0x1c1828, 0x2a2838, 0x3b4a7a, 0xff3b4e]) : pick([0x1c1828, 0x2a2838]));
        p.shoe.setHex(pick([0xff3b4e, 0x3cd38a, 0xffd24a, 0x2f8bff, 0xfaf8ff]));
        break;
      case 'elder':
        p.speed = 0.62 + r() * 0.2; p.stride = 0.2 + r() * 0.05; p.slouch = 0.16 + r() * 0.06; p.bounce = 0.4; p.armSwing = 0.3; p.scale = 0.88 + r() * 0.08;
        p.hairC.setHex(pick(PAL.greys)); if (p.hair === 3 || p.hair === 6 || p.hair === 0) p.hair = 1;
        p.shirt.setHex(pick([0x8a6a5a, 0x6a7a5a, 0xc8b89a, 0x5a6a8a, 0xa87a6a, 0x3a3a48])); p.pants.setHex(pick([0x4a4458, 0x6a5a4a, 0x2a2838, 0x8a8278]));
        p.propC.setHex(0x6a4a30); p.bag = false; p.pockets = false;
        break;
      case 'suit':
        p.speed = 1.45 + r() * 0.25; p.stride = 0.42; p.armSwing = 0.5; p.bounce = 0.6; p.slouch = 0.02;
        p.shirt.setHex(pick(PAL.suits)); p.pants.copy(p.shirt); p.shoe.setHex(pick([0x1c1828, 0x3a2418])); p.propC.setHex(pick([0x3a2418, 0x1c1828, 0x6a4028]));
        if (p.hair === 6 || p.hair === 0) p.hair = 1; p.bag = false; p.pockets = false;
        break;
      case 'stroller':
        p.speed = 0.95 + r() * 0.2; p.stride = 0.32; p.bag = r() < 0.4; p.propC.setHex(pick(PAL.pram)); p.pockets = false;
        break;
      case 'dog':
        p.speed = 1.0 + r() * 0.25; p.stride = 0.34; p.petC.setHex(pick(PAL.dogs)); p.propC.setHex(pick([0xd8323c, 0x2f8bff, 0x1c1828, 0x3cd38a])); p.pockets = false;
        p.scaleDog = 0.8 + r() * 0.6;
        break;
      case 'tourist':
        p.speed = 0.9 + r() * 0.2; p.stride = 0.32; p.bag = true; p.propC.setHex(pick([0x1c1828, 0x3a3a44, 0xc8c8d0]));
        if (!f.beanie && !f.hood && r() < 0.5) f.sunhat = !cold;
        p.idleKind = 6; p.pockets = false;
        break;
      case 'courier':
        p.speed = 1.5 + r() * 0.3; p.stride = 0.42; p.shirt.setHex(pick(PAL.courier)); p.bag = false; p.propC.setHex(0xc89a5a); p.pockets = false;
        if (r() < 0.6) { p.hair = 2; p.hairC.copy(p.shirt); }
        break;
      case 'kid':
        p.scale = 0.6 + r() * 0.12; p.speed = 1.25 + r() * 0.35; p.stride = 0.48; p.bounce = 2.2; p.armSwing = 1.1; p.slouch = 0;
        p.shirt.setHex(pick(PAL.kid)); p.shoe.setHex(pick(PAL.kid)); p.bag = r() < 0.7; p.pockets = false;
        break;
      case 'shopper':
        p.speed = 1.0 + r() * 0.25; p.stride = 0.34; p.armSwing = 0.2; p.propC.setHex(pick([0xfaf8ff, 0xffd24a, 0xd8323c, 0x7a5030, 0x2fb07a, 0xff8ac0])); p.pockets = false;
        break;
      case 'party':
        p.speed = 1.0 + r() * 0.3; p.stride = 0.36; p.bounce = 1.8; p.armSwing = 0.9;
        p.shirt.setHex(pick(PAL.party)); p.pants.setHex(pick([0x14101c, 0x2a2838, 0xf6f6f2, 0x3b4a7a])); p.shoe.setHex(pick(PAL.party));
        p.tipsy = cl.part === 'late' ? r() < 0.55 : r() < 0.15; p.pockets = false;
        if (r() < 0.3) { p.hairC.setHex(pick([0xff5a8a, 0x5ad8ff, 0xffd24a, 0xa75cff])); }
        break;
      case 'phone':
        p.speed = 0.95 + r() * 0.2; p.stride = 0.3; p.propC.setHex(pick([0x1c1828, 0xf6f6f2, 0xff8ac0, 0x2f8bff])); p.pockets = false;
        break;
      case 'coffee':
        p.speed = 1.35 + r() * 0.25; p.stride = 0.4; p.propC.setHex(pick([0xfaf8ff, 0xf2e0b0, 0x3a8a5a, 0xd8323c])); p.pockets = false;
        break;
    }
    // late at night everyone takes it a little slower
    if (cl.part === 'late') p.speed *= 0.92;
    p.baseSpeed = p.speed;
    // the ones with their hands full don't fold their arms or reach for a phone with them
    if (p.carry !== 'none' && p.arch !== 'tourist' && p.idleKind !== 5) p.idleKind = p.carry === 'phone' ? 0 : 1;
  }

  // ---- gatherings ------------------------------------------------------------

  /** where a member stands (or walks) right now */
  private slotPos(p: Ped, out: { x: number; y: number; z: number; yaw: number }) {
    const st = p.gs!, g = st.g, sl = p.slot!, t = st.t;
    out.x = sl.x; out.z = sl.z; out.y = g.y; out.yaw = sl.yaw;
    const toC = (x: number, z: number) => Math.atan2(g.x - x, g.z - z);
    switch (p.role) {
      case 'bboy': {
        const nb = st.members.filter((m) => m.role === 'bboy').length;
        if (Math.floor(t / 7) % nb === p.ri) {
          // on: in the middle, drifting a little as they move
          out.x = g.x + Math.sin(t * 0.7) * 0.4; out.z = g.z + Math.cos(t * 0.5) * 0.4; out.yaw = t * 0.6;
        } else {
          // waiting their turn at the edge of the ring
          const a = p.ri * 2.3 + 0.8;
          out.x = g.x + Math.sin(a) * (g.r - 0.9); out.z = g.z + Math.cos(a) * (g.r - 0.9); out.yaw = toC(out.x, out.z);
        }
        break;
      }
      case 'capo': {
        const a = t * 0.45 + p.ri * Math.PI;
        out.x = g.x + Math.sin(a) * 0.95; out.z = g.z + Math.cos(a) * 0.95; out.yaw = toC(out.x, out.z);
        break;
      }
      case 'speaker': out.y = g.y + 0.44; out.yaw = sl.yaw + Math.sin(t * 0.35) * 0.7; break;
      case 'dancer': out.x = sl.x + Math.sin(t * 0.6 + p.act) * 0.5; out.z = sl.z + Math.cos(t * 0.5 + p.act) * 0.5; out.yaw = sl.yaw + t * 0.5 + Math.sin(t + p.act); break;
      case 'taichi': out.yaw = sl.yaw + Math.sin(t * 0.11) * 0.9; break;
      case 'marcher': case 'sign': {
        const s = st.s + (sl.s ?? 0), lat = sl.lat ?? 0;
        if (g.route) {
          this.routeAt(g.route, Math.max(0, Math.min(g.routeLen!, s)), this.pt);
          const nx = -this.pt.dz, nz = this.pt.dx;
          out.x = this.pt.x + nx * lat; out.z = this.pt.z + nz * lat;
          out.yaw = Math.atan2(this.pt.dx * st.dir, this.pt.dz * st.dir);
        } else {
          // round and round the plaza
          const R = 6.5 + lat, a = s / 6.5;
          out.x = g.x + Math.sin(a) * R; out.z = g.z + Math.cos(a) * R;
          out.yaw = a + Math.PI / 2;
        }
        out.y = this.world.groundAt(out.x, out.z, g.y + 1.5);
        break;
      }
    }
    return out;
  }
  private spos = { x: 0, y: 0, z: 0, yaw: 0 };

  private routeAt(pts: number[], s: number, out: { x: number; y: number; z: number; dx: number; dz: number }) {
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

  private updateGatherings(dt: number, ses: Session) {
    const P = ses.player;
    for (const st of this.gatherings) {
      const g = st.g, d = Math.hypot(g.x - P.pos.x, g.z - P.pos.z);
      st.t += dt; st.cheer -= dt; st.cd -= dt;
      if (g.route) {
        // march up the street and back
        st.s += st.dir * 0.75 * dt;
        if (st.s > g.routeLen! - 3) st.dir = -1; else if (st.s < 3 + st.members.length / 3 * 1.3) st.dir = 1;
      } else if (g.kind === 'protest') st.s += 0.75 * dt;
      if (!st.on && d < 190) {
        st.on = true;
        for (const p of st.members) {
          const o = this.slotPos(p, this.spos);
          p.active = true; p.state = 'gather'; p.x = o.x; p.y = o.y; p.z = o.z; p.yaw = p.yawT = o.yaw; p.pitch = 0; p.arms = 0; p.still = 1; p.cd = 0;
        }
      } else if (st.on && d > 230) {
        st.on = false;
        for (const p of st.members) p.active = false;
      }
      if (!st.on) continue;
      // big air or a grind over the crowd: they love it
      if ((P.state === 'air' || P.state === 'grind') && d < g.r + 9 && P.pos.y - g.y < 9 && st.cd <= 0) {
        st.cheer = 3; st.cd = 9;
        P.addTrick(ses, CHEER_LABEL[g.kind], 150);
        if (g.kind !== 'taichi') ses.sfx('cheer', v.set(g.x, g.y + 1.5, g.z));
      }
    }
  }

  /** the pose a gathering member strikes this frame (fills RP), or null for an ordinary pedestrian */
  private rolePose(p: Ped): typeof RP | null {
    if (p.state !== 'gather' || !p.role) return null;
    const st = p.gs!, t = st.t + p.act, T = st.t, cheer = st.cheer > 0 && st.g.kind !== 'taichi';
    const r = RP;
    r.arms[0] = r.arms[1] = false; r.legs = false; r.walk = false;
    r.lean = 0; r.twist = 0; r.sway = 0; r.hx = 0; r.hy = NaN; r.pitch = 0; r.roll = 0; r.spin = 0; r.lift = 0; r.hipH = -1; r.kind = -1;
    r.la[0] = r.la[1] = 0;
    const arms = (i: number, sh: number, el: number, ab: number) => { r.arms[i] = true; r.sh[i] = sh; r.el[i] = el; r.ab[i] = ab; };
    const legs = (thL: number, knL: number, thR: number, knR: number) => { r.legs = true; r.th[0] = thL; r.kn[0] = knL; r.th[1] = thR; r.kn[1] = knR; };
    const cheerPose = () => {
      for (let i = 0; i < 2; i++) arms(i, -2.7 + Math.sin(t * 9 + i * 2) * 0.25, -0.2, 0.35);
      r.lift = Math.max(0, Math.sin(t * 8)) * 0.12;
    };
    let role = p.role;
    if (role === 'bboy') {
      const nb = st.members.filter((m) => m.role === 'bboy').length;
      if (Math.floor(T / 7) % nb !== p.ri) role = 'clap';
    }
    switch (role) {
      case 'clap': {
        if (cheer) { cheerPose(); break; }
        // not everyone claps: some watch with folded arms or hands in pockets, some throw a fist up now and then
        const k = p.idleKind;
        if (k >= 2) {
          r.kind = k;
          r.hx = Math.max(0, Math.sin(t * 5.6)) * 0.12;
          if (k === 3 && Math.sin(t * 0.9) > 0.85) { r.kind = -1; arms(0, -2.6 + Math.sin(t * 9) * 0.3, -0.5, 0.2); }
          break;
        }
        const c = Math.pow(0.5 + 0.5 * Math.sin(t * Math.PI * 2 * 1.8), 3);
        for (let i = 0; i < 2; i++) arms(i, -0.3, -1.75, 0.3 - c * 0.24);
        r.hx = Math.sin(t * 11.3) * 0.08; r.lift = Math.abs(Math.sin(t * Math.PI * 1.8)) * 0.02;
        break;
      }
      case 'listener': {
        r.kind = (p.idleKind & 1) ? 2 : 3;
        r.hx = Math.max(0, Math.sin(t * 0.8)) * 0.12;
        if (cheer) arms(0, -2.6 + Math.sin(t * 10) * 0.4, -0.6, 0.2);
        break;
      }
      case 'speaker': {
        arms(0, -1.2 - Math.sin(t * 1.3) * 0.5, -0.6 - Math.sin(t * 2.1) * 0.4, 0.4);
        arms(1, -0.4 + Math.sin(t * 0.9) * 0.3, -1.4, 0.2);
        r.twist = Math.sin(t * 0.7) * 0.2; r.hy = Math.sin(t * 0.5) * 0.4; r.hx = -0.1;
        break;
      }
      case 'bboy': {
        const u = T % 7;
        if (u < 2.5) {
          // top rock
          const w = Math.sin(t * 4.5);
          legs(-0.5 * Math.max(0, w), 0.3 + 0.6 * Math.max(0, w), -0.5 * Math.max(0, -w), 0.3 + 0.6 * Math.max(0, -w));
          arms(0, -0.6 + w * 0.6, -1.2, 0.5); arms(1, -0.6 - w * 0.6, -1.2, 0.5);
          r.twist = w * 0.4; r.lean = 0.2;
        } else if (u < 5) {
          // windmill: on the back, legs wide, spinning
          r.hipH = 0.22; r.pitch = 1.45; r.spin = t * 7;
          legs(0, 0.1, 0, 0.1); r.la[0] = r.la[1] = 0.75;
          arms(0, -1.4, -0.3, 1.2); arms(1, -1.4, -0.3, 1.2);
        } else {
          // freeze: tipped on one hand, knees tucked
          r.hipH = 0.55; r.roll = 1.15; r.pitch = 0.3;
          arms(0, -3.0, 0, 0.1); arms(1, -0.4, -1.4, 0.6);
          legs(-1.3, 1.7, -0.4, 0.3);
        }
        break;
      }
      case 'capo': {
        // ginga: rocking lunge, arms guarding, and every few seconds a spinning kick
        const w = Math.sin(t * 2.4), L = Math.max(0, w), R = Math.max(0, -w);
        legs(-0.9 * L + 0.4 * R, 0.6 + 0.6 * L, -0.9 * R + 0.4 * L, 0.6 + 0.6 * R);
        arms(0, -1.1 - 0.4 * L, -1.5, 0.3); arms(1, -1.1 - 0.4 * R, -1.5, 0.3);
        r.lift = -0.14; r.lean = 0.3;
        const kp = (t % 4.3) / 0.9;
        if (kp < 1) { r.spin = kp * Math.PI * 2; legs(-1.7 * Math.sin(kp * Math.PI), 0.1, 0.2, 0.7); r.lean = -0.2; }
        break;
      }
      case 'taichi': {
        // everyone in time (the gathering's clock, not their own)
        const s = Math.sin(T * 0.45), c = Math.cos(T * 0.45);
        arms(0, -0.9 - 0.5 * s, -0.4 - 0.3 * c, 0.5 + 0.3 * c); arms(1, -0.9 + 0.5 * s, -0.4 + 0.3 * c, 0.5 - 0.3 * c);
        legs(-0.35 + 0.25 * s, 0.55 + 0.2 * s, 0.2 + 0.25 * s, 0.55 - 0.2 * s);
        r.la[0] = r.la[1] = 0.22; r.lift = -0.08; r.twist = 0.3 * s; r.hy = 0.2 * s;
        break;
      }
      case 'drummer': {
        const hit = (ph: number) => Math.pow(Math.max(0, Math.sin(t * Math.PI * 2 * 2.2 + ph)), 2);
        arms(0, -0.8 + hit(0) * 0.3, -1.1 - hit(0) * 0.5, 0.3); arms(1, -0.8 + hit(Math.PI) * 0.3, -1.1 - hit(Math.PI) * 0.5, 0.3);
        r.lean = 0.25; r.hx = Math.abs(Math.sin(t * Math.PI * 2.2)) * 0.15;
        break;
      }
      case 'dancer': {
        if (cheer) { cheerPose(); break; }
        const a = Math.max(0, Math.sin(t * 4.5)), b = Math.max(0, -Math.sin(t * 4.5));
        arms(0, -2.4 + Math.sin(t * 6) * 0.3, -0.5, 0.55); arms(1, -2.4 + Math.sin(t * 6 + 2) * 0.3, -0.5, 0.55);
        legs(-0.6 * a, 0.2 + a, -0.6 * b, 0.2 + b);
        r.lift = Math.abs(Math.sin(t * 9)) * 0.06; r.twist = Math.sin(t * 2.25) * 0.35;
        break;
      }
      case 'marcher': {
        r.walk = true;
        if (Math.sin(t * 1.6) > 0.3) arms(0, -2.7 + Math.sin(t * 8) * 0.3, -0.3, 0.15);
        r.hx = Math.sin(t * 4) * 0.06;
        break;
      }
      case 'sign': {
        r.walk = true;
        arms(0, -2.75, -0.25, 0.12); arms(1, -2.75, -0.25, 0.12);
        break;
      }
    }
    return r;
  }

  private buildWalks(el: Elevation) {
    const urban = this.dens.urban;
    const add = (r: Road, line: number[], deck: boolean, ys: Float32Array | undefined, kind: number) => {
      // resample every ~2.5 m and split wherever the line runs into something solid
      const out: number[][] = [];
      let cur: number[] = [];
      const n = line.length / 2;
      for (let i = 0; i < n - 1; i++) {
        const ax = line[i * 2], az = line[i * 2 + 1], bx = line[i * 2 + 2], bz = line[i * 2 + 3];
        const L = Math.hypot(bx - ax, bz - az);
        const k = Math.max(1, Math.ceil(L / 2.5));
        for (let j = (i === 0 ? 0 : 1); j <= k; j++) {
          const t = j / k, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
          let y: number;
          let ok = Math.abs(x) < this.md.half - 1 && Math.abs(z) < this.md.half - 1;
          if (deck && ys) y = ys[i] + (ys[i + 1] - ys[i]) * t;
          else {
            const g = this.world.terrainAt(x, z);
            const top = this.world.groundAt(x, z, g + 0.6);
            if (top - g > 0.45) ok = false;
            if (!isNaN(this.world.waterAt(x, z))) ok = false;
            y = g;
          }
          if (ok) cur.push(x, y, z);
          else { if (cur.length >= 9) out.push(cur); cur = []; }
        }
      }
      if (cur.length >= 9) out.push(cur);
      for (const pts of out) {
        const p = new Float32Array(pts), m = p.length / 3, cum = new Float32Array(m);
        for (let i = 1; i < m; i++) cum[i] = cum[i - 1] + Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 2] - p[i * 3 - 1]);
        if (cum[m - 1] < 4) continue;
        const mx = p[Math.floor(m / 2) * 3], mz = p[Math.floor(m / 2) * 3 + 2];
        this.walks.push({ p, cum, len: cum[m - 1], rho: 0.035 * kind * this.dens.foot(mx, mz), mx, mz, ends: [[], []] });
      }
    };
    for (const r of this.md.roads) {
      const deck = el.decks.has(r);
      const ys = el.roadY.get(r);
      if (r.car) {
        if (r.cls === 'motorway' || r.cls === 'service') continue;
        if (!r.sidewalk && urban < 0.6 && !/^(primary|secondary|tertiary)$/.test(r.cls)) continue;
        const k = /^(primary|secondary)$/.test(r.cls) ? 1 : r.cls === 'tertiary' ? 0.8 : 0.5;
        for (const sgn of [-1, 1]) add(r, offsetLine(r.pts, sgn * (r.width / 2 + 1.1)), deck, ys, k);
      } else if (r.foot) {
        const k = r.cls === 'pedestrian' ? 2 : r.cls === 'footway' ? 0.9 : r.cls === 'steps' ? 0.6 : r.cls === 'cycleway' ? 0.15 : 0.4;
        if (r.cls === 'pedestrian') { for (const o of [-1.6, 1.6]) add(r, offsetLine(r.pts, o), deck, ys, k); }
        else add(r, r.pts, deck, ys, k);
      }
    }
    // join walks whose ends meet
    const grid = new Map<number, [Walk, 0 | 1][]>();
    const key = (x: number, z: number) => Math.floor(x / 4) * 7919 + Math.floor(z / 4);
    for (const w of this.walks) {
      const m = w.p.length / 3;
      for (const end of [0, 1] as const) {
        const i = end ? m - 1 : 0;
        const k = key(w.p[i * 3], w.p[i * 3 + 2]);
        let l = grid.get(k); if (!l) grid.set(k, l = []); l.push([w, end]);
      }
    }
    for (const w of this.walks) {
      const m = w.p.length / 3;
      for (const end of [0, 1] as const) {
        const i = end ? m - 1 : 0, x = w.p[i * 3], z = w.p[i * 3 + 2];
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
          for (const [o, oe] of grid.get(key(x + dx * 4, z + dz * 4)) ?? []) {
            if (o === w) continue;
            const j = oe ? o.p.length / 3 - 1 : 0;
            if (Math.hypot(o.p[j * 3] - x, o.p[j * 3 + 2] - z) < 3.5 && !w.ends[end].includes(o)) w.ends[end].push(o);
          }
        }
      }
    }
  }

  private at(w: Walk, s: number, out: { x: number; y: number; z: number; dx: number; dz: number }) {
    const cum = w.cum, p = w.p;
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
    const sl = cum[hi] - cum[lo];
    const t = sl > 1e-4 ? Math.min(1, Math.max(0, (s - cum[lo]) / sl)) : 0;
    out.x = p[lo * 3] + (p[hi * 3] - p[lo * 3]) * t;
    out.y = p[lo * 3 + 1] + (p[hi * 3 + 1] - p[lo * 3 + 1]) * t;
    out.z = p[lo * 3 + 2] + (p[hi * 3 + 2] - p[lo * 3 + 2]) * t;
    const l = Math.max(sl, 1e-4);
    out.dx = (p[hi * 3] - p[lo * 3]) / l; out.dz = (p[hi * 3 + 2] - p[lo * 3 + 2]) / l;
  }
  private pt = { x: 0, y: 0, z: 0, dx: 0, dz: 1 };

  private expected(px: number, pz: number) {
    let n = 0;
    for (const w of this.walks) if (Math.hypot(w.mx - px, w.mz - pz) < this.radius) n += w.len * w.rho;
    return Math.min(this.max, Math.round(n * BUSY[this.climate.part]));
  }

  private spawn(p: Ped, px: number, pz: number, minD: number, fx: number, fz: number) {
    const cand: Walk[] = [], wt: number[] = [];
    let tot = 0;
    for (const w of this.walks) {
      const d = Math.hypot(w.mx - px, w.mz - pz);
      if (d > this.radius + w.len / 2 || d < minD - w.len / 2) continue;
      const k = w.len * w.rho; cand.push(w); wt.push(k); tot += k;
    }
    for (let tries = 0; tries < 10 && tot > 0; tries++) {
      let r = this.rnd() * tot, w = cand[0];
      for (let i = 0; i < cand.length; i++) { r -= wt[i]; if (r <= 0) { w = cand[i]; break; } }
      const s = this.rnd() * w.len;
      this.at(w, s, this.pt);
      const d = Math.hypot(this.pt.x - px, this.pt.z - pz);
      if (d > this.radius || d < minD) continue;
      if (minD > 0 && tries < 7 && (this.pt.x - px) * fx + (this.pt.z - pz) * fz > 0 && d < 70) continue;
      p.active = true; p.walk = w; p.s = s; p.dir = this.rnd() < 0.5 ? 1 : -1;
      p.off = (this.rnd() - 0.5) * 1.4;
      p.speed = p.baseSpeed * (0.92 + this.rnd() * 0.16);
      p.state = this.rnd() < 0.12 && p.arch !== 'jogger' ? 'idle' : 'walk'; p.t = 2 + this.rnd() * 6;
      p.still = p.state === 'idle' ? 1 : 0;
      p.pitch = 0; p.roll = 0; p.arms = 0;
      this.place(p);
      p.yaw = p.yawT;
      return true;
    }
    p.active = false;
    return false;
  }

  private place(p: Ped) {
    this.at(p.walk, p.s, this.pt);
    const nx = -this.pt.dz * p.dir, nz = this.pt.dx * p.dir;
    p.x = this.pt.x + nx * p.off; p.y = this.pt.y; p.z = this.pt.z + nz * p.off;
    p.yawT = Math.atan2(this.pt.dx * p.dir, this.pt.dz * p.dir);
  }
  /** turn toward the walking heading at a human rate rather than snapping at every bend */
  private steer(p: Ped, dt: number) {
    let d = p.yawT - p.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    p.yaw += d * Math.min(1, dt * 7);
  }

  update(dt: number, ses: Session) {
    const P = ses.player, px = P.pos.x, pz = P.pos.z;
    const cam = ses.camera.basis();
    this.time += dt;
    this.updateGatherings(dt, ses);
    this.recount -= dt;
    if (this.recount <= 0) { this.recount = 2; this.target = this.expected(px, pz); }
    let active = 0;
    for (const p of this.peds) if (p.active && !p.role) active++;
    const first = active === 0;
    for (const p of this.peds) {
      if (active >= this.target) break;
      if (p.active || p.role) continue;
      if (!this.spawn(p, px, pz, first ? 6 : 70, cam.fx, cam.fz)) break;
      active++;
    }
    const pvx = P.vel.x, pvz = P.vel.z, ps2 = pvx * pvx + pvz * pvz;
    let dives = 0;
    for (const p of this.peds) {
      if (!p.active) continue;
      const rx = p.x - px, rz = p.z - pz, d = Math.hypot(rx, rz);
      if (d > this.radius + 20 && p.state === 'walk') {
        if (active > this.target) { p.active = false; active--; } else this.spawn(p, px, pz, 90, cam.fx, cam.fz);
        continue;
      }
      p.cd -= dt;
      // see the skater coming?
      if ((p.state === 'walk' || p.state === 'idle' || p.state === 'return' || p.state === 'gather') && p.cd <= 0 && d < 9 && Math.abs(P.pos.y - p.y) < 2.2) {
        let threat = false;
        if (ps2 > 25) {
          const tc = -(rx * pvx + rz * pvz) / ps2; // time of closest approach
          if (tc > -0.05 && tc < 0.9) {
            const mx = rx + pvx * tc, mz = rz + pvz * tc;
            if (Math.hypot(mx, mz) < 1.7) threat = true;
          }
        }
        if (d < 1.0 && ps2 > 4) threat = true;
        if (threat) {
          const sp = Math.sqrt(ps2) || 1;
          // dive sideways off the skater's line
          let side = Math.sign(pvx * rz - pvz * rx) || (this.rnd() < 0.5 ? 1 : -1);
          let dx = (-pvz / sp) * side, dz = (pvx / sp) * side;
          if (ps2 <= 25) { dx = rx / (d || 1); dz = rz / (d || 1); side = 1; }
          const k = 4.2 + this.rnd() * 1.8;
          p.vx = dx * k + (pvx / sp) * 1.2; p.vz = dz * k + (pvz / sp) * 1.2; p.vy = 3.6 + this.rnd() * 1.2;
          p.yaw = Math.atan2(p.vx, p.vz);
          p.state = 'dive'; p.t = 0; p.still = 0;
          if (dives++ < 2 && this.rnd() < 0.6) ses.sfx('yelp', v.set(p.x, p.y + 1.5, p.z), 0.8);
          continue;
        }
      }
      switch (p.state) {
        case 'gather': {
          const o = this.slotPos(p, this.spos);
          const mv = Math.hypot(o.x - p.x, o.z - p.z);
          p.x = o.x; p.y = o.y; p.z = o.z; p.yawT = o.yaw;
          if (p.role === 'bboy' || p.role === 'capo' || p.role === 'dancer') p.yaw = o.yaw; else this.steer(p, dt);
          // marchers' feet keep pace with the march
          if (mv > 0) p.phase += (mv * Math.PI) / (2 * RIG.hip * p.scale * Math.sin(p.stride));
          p.still = p.role === 'marcher' || p.role === 'sign' ? 0 : 1;
          p.pitch *= 0.9; p.arms *= 0.9;
          break;
        }
        case 'walk': case 'idle': {
          if (p.state === 'idle') { p.t -= dt; if (p.t <= 0) { p.state = 'walk'; p.t = 8 + this.rnd() * 20; } }
          else {
            p.t -= dt;
            if (p.t <= 0) {
              const stop = p.arch === 'jogger' ? 0 : p.arch === 'tourist' ? 0.55 : p.arch === 'suit' || p.arch === 'courier' ? 0.12 : 0.25;
              if (this.rnd() < stop) { p.state = 'idle'; p.t = 1.5 + this.rnd() * (p.arch === 'tourist' ? 7 : 5); } else p.t = 8 + this.rnd() * 20;
            }
            p.s += p.dir * p.speed * dt;
            // one full cycle is two steps; each step covers the ground the swinging leg spans, so feet plant
            p.phase += (p.speed * Math.PI) / (2 * RIG.hip * p.scale * Math.sin(p.stride)) * dt;
            if (p.s < 0 || p.s > p.walk.len) this.turnAtEnd(p);
          }
          // ease between striding and standing; idle fidgets run on their own clock
          p.still += ((p.state === 'idle' ? 1 : 0) - p.still) * Math.min(1, dt * 5);
          p.idleT += dt;
          this.place(p);
          this.steer(p, dt);
          p.pitch *= 0.9; p.arms *= 0.9;
          break;
        }
        case 'dive': {
          p.t += dt;
          p.vy -= 16 * dt;
          const nx = p.x + p.vx * dt, nz = p.z + p.vz * dt;
          const g = this.world.groundAt(nx, nz, p.y + 0.6);
          if (g - p.y > 0.6) { p.vx *= -0.2; p.vz *= -0.2; } else { p.x = nx; p.z = nz; }
          p.y += p.vy * dt;
          p.pitch = Math.min(1.45, p.pitch + dt * 5.5);
          p.arms = Math.min(1, p.arms + dt * 6);
          p.phase += dt * 14;
          const gy = this.world.groundAt(p.x, p.z, p.y + 0.5);
          if (p.y <= gy && p.vy < 0) {
            p.y = gy; p.state = 'down'; p.t = 0.7 + this.rnd() * 0.9;
            ses.puffs.ring(v.set(p.x, p.y, p.z), 4, 1.2, 0.5, 0.5);
          }
          break;
        }
        case 'down': {
          p.t -= dt;
          p.vx *= Math.exp(-dt * 6); p.vz *= Math.exp(-dt * 6);
          const nx = p.x + p.vx * dt, nz = p.z + p.vz * dt;
          if (this.world.groundAt(nx, nz, p.y + 0.6) - p.y < 0.4) { p.x = nx; p.z = nz; p.y = this.world.groundAt(p.x, p.z, p.y + 0.5); }
          p.pitch = Math.min(1.5, p.pitch + dt * 4);
          p.arms *= 0.95;
          if (p.t <= 0) { p.state = 'getup'; p.t = 0.7; }
          break;
        }
        case 'getup': {
          p.t -= dt;
          p.pitch = Math.max(0, p.pitch - dt * 2.4);
          p.arms *= 0.9;
          if (p.t <= 0) { p.state = 'return'; p.cd = 1.5; p.t = 0; }
          break;
        }
        case 'return': {
          if (p.role) {
            // back to their place in the group
            const o = this.slotPos(p, this.spos);
            const dx = o.x - p.x, dz = o.z - p.z, l = Math.hypot(dx, dz);
            if (l < 0.3 || p.t < -8) { p.state = 'gather'; break; }
            const step = Math.min(l, 1.6 * dt);
            p.x += (dx / l) * step; p.z += (dz / l) * step; p.y = this.world.groundAt(p.x, p.z, p.y + 0.5);
            p.yawT = Math.atan2(dx, dz); this.steer(p, dt);
            p.still = 0; p.phase += (1.6 * Math.PI) / (2 * RIG.hip * p.scale * Math.sin(p.stride)) * dt;
            p.t -= dt;
            break;
          }
          this.at(p.walk, p.s, this.pt);
          const tx = this.pt.x + -this.pt.dz * p.dir * p.off, tz = this.pt.z + this.pt.dx * p.dir * p.off;
          const dx = tx - p.x, dz = tz - p.z, l = Math.hypot(dx, dz);
          if (l < 0.25) { p.state = 'walk'; p.t = 6 + this.rnd() * 10; break; }
          const step = Math.min(l, p.speed * 1.2 * dt);
          const nx = p.x + (dx / l) * step, nz = p.z + (dz / l) * step;
          // stuck (dived into a corner)? just pop back
          if (this.world.groundAt(nx, nz, p.y + 0.6) - p.y > 0.45 || p.t < -6) { this.place(p); p.state = 'walk'; break; }
          p.x = nx; p.z = nz; p.y = this.world.groundAt(p.x, p.z, p.y + 0.5);
          p.yawT = Math.atan2(dx, dz); this.steer(p, dt);
          p.still *= 0.9;
          p.phase += (p.speed * 1.2 * Math.PI) / (2 * RIG.hip * p.scale * Math.sin(p.stride)) * dt;
          p.t -= dt;
          break;
        }
      }
    }
    this.draw(ses);
  }

  private turnAtEnd(p: Ped) {
    const atEnd = p.s > p.walk.len ? 1 : 0;
    const opts = p.walk.ends[atEnd];
    if (opts.length && this.rnd() < 0.85) {
      const o = opts[Math.floor(this.rnd() * opts.length)];
      // enter from whichever of its ends is here
      const ex = p.walk.p[(atEnd ? p.walk.p.length / 3 - 1 : 0) * 3], ez = p.walk.p[(atEnd ? p.walk.p.length / 3 - 1 : 0) * 3 + 2];
      const d0 = Math.hypot(o.p[0] - ex, o.p[2] - ez), m = o.p.length / 3;
      const d1 = Math.hypot(o.p[(m - 1) * 3] - ex, o.p[(m - 1) * 3 + 2] - ez);
      p.walk = o;
      if (d0 <= d1) { p.s = 0.01; p.dir = 1; } else { p.s = o.len - 0.01; p.dir = -1; }
    } else {
      p.dir = p.dir === 1 ? -1 : 1;
      p.s = Math.max(0, Math.min(p.walk.len, p.s));
    }
  }

  private draw(ses: Session) {
    let n = 0, nb = 0;
    // nobody behind the camera or too far off to make out gets drawn (they still walk about)
    const cp = ses.camera.cam.position, cd = ses.camera.cam.getWorldDirection(this.look);
    const fl = Math.hypot(cd.x, cd.z) || 1, fx = cd.x / fl, fz = cd.z / fl;
    const hairUsed = this.hairMesh.map(() => 0);
    const M = this.mesh;
    const put = (m: THREE.InstancedMesh, i: number, mat: THREE.Matrix4, col: THREE.Color) => { m.setMatrixAt(i, mat); m.setColorAt(i, col); };
    /** parent * translate(x, y, z) * rotate(rx, ry, rz) into out */
    const joint = (out: THREE.Matrix4, parent: THREE.Matrix4, x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
      e.set(rx, ry, rz, 'YXZ');
      mPart.makeRotationFromEuler(e).setPosition(x, y, z);
      return out.multiplyMatrices(parent, mPart);
    };
    let nBoard = 0, nCrate = 0, nDrum = 0;
    const PR = this.props, WR = this.wear;
    const wn: Record<string, number> = {};
    for (const k in WR) wn[k] = 0;
    const wput = (k: keyof typeof WR, mat: THREE.Matrix4, col: THREE.Color) => { const m = WR[k]; const i = wn[k]++; if (i >= m.instanceMatrix.count) { wn[k]--; return; } m.setMatrixAt(i, mat); m.setColorAt(i, col); };
    const T = this.time;
    for (const p of this.peds) {
      if (!p.active) continue;
      const dx = p.x - cp.x, dz = p.z - cp.z;
      if (dx * dx + dz * dz > DRAW_DIST * DRAW_DIST || dx * fx + dz * fz < -4) continue;
      const rp = this.rolePose(p);
      const walking = p.state === 'walk' || p.state === 'return' || !!rp?.walk;
      const g = walking ? 1 - p.still : 0; // how much gait shows
      const ph = p.phase, sn = Math.sin(ph), cs = Math.cos(ph);
      const A = p.stride * g;
      // body: bob twice a cycle (highest over the planted leg), sway the hips, lean into the walk
      const run = p.arch === 'jogger';
      // runners leave the ground between strides; walkers bob gently
      const bob = (run ? Math.abs(Math.cos(ph)) * 0.07 : Math.cos(2 * ph) * 0.022 * p.bounce) * g;
      const sway = sn * 0.045 * g;
      const lean = (run ? 0.16 : 0.05) * g + p.slouch;
      q.setFromAxisAngle(UP, p.yaw + (rp ? rp.spin : 0));
      q2.setFromAxisAngle(XA, p.pitch + (rp ? rp.pitch : 0));
      q.multiply(q2);
      if (rp && rp.roll) { q2.setFromAxisAngle(ZA, rp.roll); q.multiply(q2); }
      // a little unsteady on their feet
      if (p.tipsy && p.state !== 'dive' && p.state !== 'down') { q2.setFromAxisAngle(ZA, Math.sin(T * 1.3 + p.act * 7) * 0.09 + Math.sin(T * 0.47 + p.phase) * 0.05); q.multiply(q2); }
      const lift = Math.sin(Math.min(1, p.pitch / 1.5) * Math.PI / 2) * 0.16 + (rp ? rp.lift : 0);
      // a fallen or diving body pivots about the hips; walking keeps feet on the ground
      const crouch = p.state === 'getup' ? 0.18 * Math.max(0, p.t / 0.7) : 0;
      if (rp && rp.hipH >= 0) {
        // floor moves pivot about the hips: put the hips where they belong and hang the rest off them
        v.set(0, RIG.hip * p.scale, 0).applyQuaternion(q);
        mRoot.compose(v.set(p.x - v.x, p.y + rp.hipH - v.y, p.z - v.z), q, sc.setScalar(p.scale));
      } else mRoot.compose(v.set(p.x, p.y + lift + bob - crouch * p.scale, p.z), q, sc.setScalar(p.scale));
      // hips: the pelvis frame (sway and a little counter-twist)
      joint(mHip, mRoot, 0, RIG.hip, 0, 0, sn * 0.12 * g, sway);
      // torso and shoulders twist against the hips; lean forward
      const idle = 1 - g;
      const kind = rp ? rp.kind : p.state === 'idle' || (p.still > 0.5 && walking) ? p.idleKind : -1;
      // idle extras: weight shift, look around, phone down-look
      const shift = Math.sin(p.idleT * 0.7 + p.phase) * 0.04 * idle;
      // the torso pivots at the waist (just under the hip joints)
      joint(mChest, mHip, 0, CHEST_Y - RIG.hip, 0, lean + (rp ? rp.lean : 0), -sn * 0.22 * g + (rp ? rp.twist : 0), -sway * 0.6 + shift);
      put(M.torso, n, mChest, p.shirt);
      if (p.bag) put(M.bag, nb++, mChest, p.arch === 'kid' || p.arch === 'tourist' ? p.propC.equals(p.shirt) ? p.pants : p.propC : p.pants);
      const fit = p.fit;
      if (fit?.coat) wput('coat', mHip, p.coatC);
      else if (fit?.skirt) wput('skirt', mHip, p.pants);
      if (fit?.scarf) wput('scarf', mChest, p.scarfC);
      // head: steady while the shoulders turn; looks about, or down at a phone
      let hy = sn * 0.18 * g, hx = 0;
      if (kind === 1) hy = Math.sin(p.idleT * 0.9) * 0.9 * idle;
      if (kind === 0) hx = 0.45 * idle;
      if (p.state === 'dive' || p.state === 'down') hx = -0.4;
      if (rp) { hx += rp.hx; if (!isNaN(rp.hy)) hy = rp.hy; }
      if (!rp && p.state !== 'dive' && p.state !== 'down') {
        if (p.arch === 'phone') hx += 0.45 * g;                                    // eyes on the screen
        if (p.arch === 'party') hx += Math.sin(ph * 2) * 0.12 * g;                 // nodding along to something
        if (p.arch === 'tourist') { hx -= 0.18 * g; hy += Math.sin(T * 0.6 + p.act) * 0.5 * g; } // looking up at it all
        if (p.arch === 'dog') hx += 0.15 * g;                                       // keeping an eye on the dog
        if (kind === 6) { hx = -0.08 * idle; hy = 0; }                              // lining up a photo
        if (kind === 5) hx -= 0.15 * idle;
      }
      const neck = joint(mNeck, mChest, 0, NECK_Y - CHEST_Y, 0, hx, hy, 0);
      put(M.head, n, neck, p.skin);
      if (fit?.hood) wput('hood', neck, p.coatC);
      else put(this.hairMesh[p.hair], hairUsed[p.hair]++, neck, p.hairC);
      if (fit?.sunhat) wput('sunhat', neck, p.hatC);
      // arms: swing opposite the legs, elbows bend more on the forward swing; idle poses override
      for (const side of [1, -1] as const) {
        const k = n * 2 + (side === 1 ? 0 : 1);
        const legPh = side === 1 ? sn : -sn;       // this side's leg: + forward
        let sh = legPh * A * p.armSwing * 1.6;       // + = arm back (opposite leg)
        let el = -(0.25 + 0.35 * Math.max(0, -legPh)) * g; // elbow: forearm forward
        let ab = 0.08;
        if (kind === 0 && side === -1) { sh = -0.35 * idle; el = -1.9 * idle; ab = 0.25 * idle; }          // phone in hand
        else if (kind === 0) { el += -0.2 * idle; }
        if (kind === 2) { sh = -0.25 * idle; el = -1.75 * idle; ab = -0.35 * idle; }                        // arms folded
        if (kind === 3) { sh = 0.18 * idle; el = -0.35 * idle; ab = 0.15 * idle; }                         // hands in pockets
        if (kind === 1) { el += -0.15 * idle; }
        if (kind === 4) { sh = -0.55 * idle; el = -1.5 * idle; ab = (-0.42 + Math.sin(p.idleT * 9 + side) * 0.08) * idle; }   // rubbing hands
        if (kind === 5 && side === 1) { sh = -0.9 * idle; el = (-2.3 + Math.sin(p.idleT * 14) * 0.25) * idle; ab = 0.35 * idle; } // fanning
        if (kind === 6) { sh = -1.25 * idle; el = -1.55 * idle; ab = -0.18 * idle; }                                         // camera up
        // walking styles and full hands
        const w = g, pocket = p.pockets && !rp;
        if (pocket) { sh = 0.15 * w + sh * idle; el = -0.35 * w + el * idle; ab = 0.14; }
        if (!rp) switch (p.arch) {
          case 'jogger': sh = legPh * A * 1.5; el = -1.55 * w - 0.2 * idle; ab = 0.12; break;
          case 'party': sh = legPh * A * 0.8 + Math.sin(ph * 2 + side) * 0.25 * w; el = -1.1 * w + el * idle + Math.sin(ph * 2) * 0.25 * w; ab = 0.15; break;
          case 'kid': sh = legPh * A * 2.2; break;
        }
        if (!rp && p.state !== 'dive' && p.state !== 'down') switch (p.carry) {
          case 'cane': if (side === 1) { sh = -0.32 + legPh * A * 0.25; el = -0.25; ab = 0.12; } break;
          case 'case': if (side === 1) { sh = legPh * A * 0.4; el = -0.05; ab = 0.06; } break;
          case 'cup': if (side === 1) { sh = -0.2 + legPh * A * 0.3; el = -1.55; ab = 0.1; } break;
          case 'phone': if (side === -1) { sh = -0.35; el = -1.9; ab = 0.25; } else if (kind !== 0) { sh = -0.25 * w + sh * idle; el = -1.7 * w + el * idle; ab = 0.32 * w + ab * idle; } break;
          case 'parcel': sh = -0.5; el = -1.3; ab = -0.02; break;
          case 'stroller': sh = -0.78; el = -0.48; ab = 0.02; break;
          case 'leash': if (side === 1) { sh = -0.5 + Math.sin(T * 3 + p.act) * 0.06; el = -0.3; ab = 0.15; } break;
          case 'bags': sh = legPh * A * 0.4; el = -0.06; ab = 0.24; break;
          case 'camera': if (side === 1 && kind !== 6) { sh = legPh * A * 0.5; el = -0.2; ab = 0.1; } break;
        }
        const si = side === 1 ? 0 : 1;
        if (rp && rp.arms[si]) { sh = rp.sh[si]; el = rp.el[si]; ab = rp.ab[si]; }
        // fling arms up when diving
        sh = sh * (1 - p.arms) - 2.8 * p.arms + Math.sin(p.phase * 2 + side) * 0.4 * p.arms;
        el = el * (1 - p.arms) - 0.3 * p.arms;
        const shoulder = joint(mA, mChest, side * RIG.shoulderX, RIG.shoulderY - CHEST_Y, 0, sh, 0, side * (ab + p.arms * 0.3));
        put(M.upperArm, k, shoulder, p.shirt);
        const elbow = joint(mB, shoulder, 0, -RIG.upper, 0, el, 0, 0);
        if (fit?.bareArms) { wput('armBare', elbow, p.skin); mPart.makeScale(0, 0, 0); put(M.forearm, k, mPart, p.shirt); }
        else put(M.forearm, k, elbow, p.shirt);
        put(M.hand, k, joint(mC, elbow, 0, -RIG.fore, 0, 0, 0, 0), p.handC);
        if (side === 1) this.handR.setFromMatrixPosition(mC); else this.handL.setFromMatrixPosition(mC);
      }
      // legs: thigh swings, knee lifts through the swing, the foot stays flat and rolls off the toe
      for (const side of [1, -1] as const) {
        const k = n * 2 + (side === 1 ? 0 : 1);
        const s1 = side === 1 ? sn : -sn, c1 = side === 1 ? cs : -cs;   // s1 > 0: leg ahead; c1 > 0: leg swinging forward
        let th = -s1 * A;                                               // thigh (negative rx = forward)
        let kn = (0.08 + 0.95 * Math.pow(Math.max(0, c1), 1.6) * (A / 0.4)) * g * (run ? 1.7 : 1);
        let an = -(th + kn) * 0.85 + (c1 < 0 && s1 < 0 ? 0.25 * -s1 * g : 0);
        if (idle > 0.5 && kind >= 0) { th = side * shift * 1.5; kn = 0.04 + (side === 1 ? Math.max(0, shift) : Math.max(0, -shift)) * 3; an = -(th + kn); }
        if (p.state === 'dive') { th = -0.5 + Math.sin(p.phase + side) * 0.5; kn = 0.9; an = 0; }
        if (p.state === 'getup') { th = -1.0 * crouch / 0.18; kn = 1.6 * crouch / 0.18; an = -(th + kn); }
        const li = side === 1 ? 0 : 1;
        if (rp && rp.legs) { th = rp.th[li]; kn = rp.kn[li]; an = -(th + kn) * 0.85; }
        const hip = joint(mA, mHip, side * 0.1, 0, 0, th, 0, side * (0.03 + (rp ? rp.la[li] : 0)));
        put(M.thigh, k, hip, fit?.skirt ? p.skin : p.pants);
        const knee = joint(mB, hip, 0, -RIG.thigh, 0, kn, 0, 0);
        if (fit?.bareLegs) { wput('shinBare', knee, p.skin); mPart.makeScale(0, 0, 0); put(M.shin, k, mPart, p.pants); }
        else put(M.shin, k, knee, p.pants);
        put(M.shoe, k, joint(mC, knee, 0, -RIG.shin, 0, an, 0, 0), p.shoe);
      }
      // what they're carrying
      if (!rp && p.carry !== 'none' && p.state !== 'dive' && p.state !== 'down') {
        const yq = q.setFromAxisAngle(UP, p.yaw), fx2 = Math.sin(p.yaw), fz2 = Math.cos(p.yaw);
        const H = this.handR, Hl = this.handL;
        switch (p.carry) {
          case 'cane': {
            const gy = p.y, len = Math.max(0.3, H.y - gy);
            mTmp.compose(v.copy(H), yq, sc.set(1, len, 1)); wput('cane', mTmp, p.propC);
            break;
          }
          case 'case': mTmp.compose(v.copy(H), yq, sc.setScalar(1)); wput('case', mTmp, p.propC); break;
          case 'cup': mTmp.compose(v.copy(H), yq, sc.setScalar(1)); wput('cup', mTmp, p.propC); break;
          case 'phone': mTmp.compose(v.copy(Hl), q2.setFromEuler(e.set(-0.7, p.yaw, 0, 'YXZ')), sc.setScalar(1)); wput('phone', mTmp, p.propC); break;
          case 'camera': mTmp.compose(v.copy(H).lerp(Hl, 0.5), yq, sc.setScalar(1)); wput('camera', mTmp, p.propC); break;
          case 'parcel': mTmp.compose(v.copy(H).lerp(Hl, 0.5).add(tmpV.set(0, 0.1, 0)), yq, sc.setScalar(1)); wput('parcel', mTmp, p.propC); break;
          case 'bags': mTmp.compose(v.copy(H), yq, sc.setScalar(1)); wput('shopbag', mTmp, p.propC); mTmp.compose(v.copy(Hl), yq, sc.setScalar(1)); wput('shopbag', mTmp, p.propC); break;
          case 'stroller': {
            const bx = (H.x + Hl.x) / 2 - fx2 * 0.02, bz = (H.z + Hl.z) / 2 - fz2 * 0.02;
            mTmp.compose(v.set(bx, this.world.groundAt(bx, bz, p.y + 0.5), bz), yq, sc.setScalar(1)); wput('stroller', mTmp, p.propC);
            break;
          }
          case 'leash': {
            // the dog trots ahead and a little off to one side, on its own quick little gait
            const off = Math.sin(T * 0.4 + p.act) * 0.5;
            const dxp = p.x + fx2 * 1.7 + fz2 * (0.45 + off), dzp = p.z + fz2 * 1.7 - fx2 * (0.45 + off);
            const dyp = this.world.groundAt(dxp, dzp, p.y + 0.5) + Math.abs(Math.sin(p.phase * 2.2)) * 0.04 * g;
            q2.setFromAxisAngle(UP, p.yaw + Math.sin(T * 1.1 + p.act) * 0.25);
            mTmp.compose(v.set(dxp, dyp, dzp), q2, sc.setScalar(p.scaleDog)); wput('dog', mTmp, p.petC);
            // the lead: hand to collar
            tmpV.set(dxp + fx2 * 0.18 * p.scaleDog, dyp + 0.42 * p.scaleDog, dzp + fz2 * 0.18 * p.scaleDog).sub(H);
            const L = tmpV.length();
            q2.setFromUnitVectors(UP, tmpV.normalize());
            mTmp.compose(v.copy(H), q2, sc.set(1, L, 1)); wput('leash', mTmp, p.propC);
            break;
          }
        }
      }
      // props that go with the part
      if (rp && p.role === 'sign') {
        q.setFromAxisAngle(UP, p.yaw); q2.setFromAxisAngle(ZA, Math.sin(this.time * 2.6 + p.act) * 0.07); q.multiply(q2);
        mTmp.compose(v.set(p.x + Math.sin(p.yaw) * 0.12, p.y + 2.62 * p.scale + lift, p.z + Math.cos(p.yaw) * 0.12), q, sc.setScalar(1));
        PR.board.setMatrixAt(nBoard, mTmp); PR.pole.setMatrixAt(nBoard, mTmp); nBoard++;
      }
      if (p.role === 'speaker' && p.gs) {
        const sl = p.slot!;
        mTmp.compose(v.set(sl.x, p.gs.g.y, sl.z), q.setFromAxisAngle(UP, sl.yaw), sc.setScalar(1));
        PR.crate.setMatrixAt(nCrate++, mTmp);
      }
      if (p.role === 'drummer' && p.gs) {
        mTmp.compose(v.set(p.x + Math.sin(p.yaw) * 0.42, p.y, p.z + Math.cos(p.yaw) * 0.42), q.setFromAxisAngle(UP, p.yaw), sc.setScalar(1));
        PR.drum.setMatrixAt(nDrum, mTmp); PR.drum.setColorAt(nDrum, tmpC.setHex(DRUMS[nDrum % DRUMS.length])); nDrum++;
      }
      n++;
    }
    PR.board.count = PR.pole.count = nBoard; PR.crate.count = nCrate; PR.drum.count = nDrum;
    for (const m of Object.values(PR)) m.instanceMatrix.needsUpdate = true;
    if (PR.drum.instanceColor) PR.drum.instanceColor.needsUpdate = true;
    M.torso.count = M.head.count = n;
    M.bag.count = nb;
    M.upperArm.count = M.forearm.count = M.hand.count = M.thigh.count = M.shin.count = M.shoe.count = n * 2;
    this.hairMesh.forEach((m, i) => { m.count = hairUsed[i]; });
    for (const k in WR) WR[k as keyof typeof WR].count = wn[k];
    for (const m of [...Object.values(M), ...this.hairMesh, ...Object.values(WR)]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  private look = new THREE.Vector3();
  private handR = new THREE.Vector3(); private handL = new THREE.Vector3();
  get activeCount() { return this.peds.filter((p) => p.active).length; }
}
