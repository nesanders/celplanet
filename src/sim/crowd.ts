import { cast } from '../render/castshadow';
import { uploadUsed } from '../render/instdirty';
import * as THREE from 'three';
import { View } from '../render/view';
import { mulberry32 } from '../core/math';
import type { MapData, Road } from '../geo/mapdata';
import { offsetLine } from '../geo/geom';
import type { Elevation } from '../world/bridges';
import type { World } from '../world/collision';
import type { Actor, Session } from '../game/session';
import type { DensityMap } from './density';
import type { VoiceName } from '../audio/babble';
import { voiced } from './chatter';
import { augmentParts, personMaterial, personParts, RIG, bake, box } from './meshes';
import { GLOWS, glowMaterial } from '../game/face';
import { planGatherings, type Gathering, type Role, type Slot, type GatherKind, type PropKind } from './gatherings';
import { planLife } from './life';
import { onLoop } from './indoors';
import { dance, indoors, type Pose, type Scene } from './acts';
import { GRIP, HELD, TIP, heldParts, tints, type Held } from './handheld';
import { beatClock } from '../game/anim';
import type { RegionId } from '../geo/region';
import type { RoadIndex } from '../world/props';
import { BUSY, CARRY, PAL, dressFor, outfitParts, pickArchetype, type Archetype, type Carry, type Climate, type Outfit } from './outfits';

// Pedestrians walk the real sidewalks, footways, shopping streets and park paths, as thick as the
// neighbourhood suggests. Skate at them and they throw themselves out of the way, land in a heap,
// pick themselves up and carry on. Only people near the player exist; the rest are recycled.

export interface Walk {
  p: Float32Array; cum: Float32Array; len: number; rho: number;
  mx: number; mz: number;
  /** walks touching each end */
  ends: [Walk[], Walk[]];
}

type PedState = 'walk' | 'idle' | 'dive' | 'down' | 'getup' | 'return' | 'gather';

/** how far to one side to go round something, nearest first */
const SIDES = [0.5, -0.5, 0.9, -0.9, 1.4, -1.4, 2, -2];
/** seconds to get up off the ground */
const GETUP = 1.05;

/** people further off than this aren't drawn */
const DRAW_DIST = 120;
/** and further than this they're drawn with coarser bodies */
const COARSE = 30, COARSE_IN = 15;
type Body = Record<'head' | 'torso' | 'upperArm' | 'forearm' | 'hand' | 'thigh' | 'shin' | 'shoe', THREE.InstancedMesh>;

export class Ped {
  active = false;
  /** how they sound (chatter.ts), and how wide their mouth is just now */
  voice: VoiceName = 'chatty'; who = 0; talk = 0;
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
  /** watching you pull something off: seconds left, and how (0 clapping, 1 arms up, 2 just watching) */
  cheerT = 0; cheerDur = 1; cheerHow = 0;
  /** how far their head's turned to watch you go by; a flinch as you do, and to which side */
  look = 0; flinch = 0; flinchSide = 1;
  /** stepped to one side of their line to get by something, how far they mean to, and when they next look */
  by = 0; byT = 0; byCd = 0;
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
  /** what they've had done to their face: which of the crowd's augments (-1: nothing, like most), and its light */
  aug = -1; glow = new THREE.Color();
  /** walking with their hands in their pockets against the cold */
  pockets = false;
  /** corners still to turn on the way back to their place in a room */
  way: [number, number][] | null = null;
  /** ducked behind something: seconds left */
  duck = 0;
  /** where their joints were when they were last seen in a gathering, and when that was (less than nothing: not in one) */
  ease: Float32Array | null = null; easeT = -1;
  /** what's in each hand, and how much of it's there yet (it comes and goes, rather than appearing) */
  held: (Held | '')[] = ['', '']; heldS = [0, 0]; heldT = 0;
  /** a little unsteady (late at night) */
  tipsy = false;
  scaleDog = 1;
  /** how fast they're moving about in a gathering (m/s, smoothed) */
  mvS = 0;
}

/** a gathering as it runs: who's in it, whether it's near enough to be out, cheering */
interface GState {
  g: Gathering; members: Ped[]; on: boolean; t: number; cheer: number; cd: number; s: number; dir: 1 | -1;
  /** somebody's just scored: seconds left of it, and who did */
  buzz: number; scorer?: Ped;
  /** a ball in play: who has it, who it's going to, and where it is; `shot`: at which hoop, how long since they went up, whether it's going in, and whether it's got there */
  ball?: { shot?: { x: number; y: number; z: number; u: number; dur: number; good: boolean; there: boolean }; passes: number; from: Ped; to: Ped | null; t: number; dur: number; hold: number; x: number; y: number; z: number; sx: number; sy: number; sz: number };
}

const CHEER_LABEL: Record<GatherKind, string> = {
  cypher: 'CYPHER SESSION', capoeira: 'RODA!', speech: 'HECKLER', protest: 'SOLIDARITY', taichi: 'INNER PEACE', drums: 'ON THE BEAT', dance: 'DANCE OFF',
  picnic: 'PICNIC CRASHER', beach: 'BEACH BUM', yard: 'KIDS LOVE IT', pickup: 'AND ONE!', cafe: 'TABLE SERVICE', yoga: 'NAMASTE', busstop: 'MIND THE QUEUE',
  chess: 'CHECKMATE', market: 'BARGAIN', fishing: 'CATCH OF THE DAY', indoor: 'INDOOR VOICES',
};
/** the scenes that cheer out loud when you pull something off over them */
const LOUD = new Set<GatherKind>(['cypher', 'capoeira', 'speech', 'protest', 'drums', 'dance', 'pickup', 'yard', 'beach', 'indoor']);
/** roles that get about rather than holding a spot */
const ROAM = new Set<Role>(['kid', 'baller', 'browser', 'swimmer', 'passer']);
const PLACARDS = [0xfff4d0, 0xffffff, 0xffd24a, 0xff6a6a, 0x7fd8ff, 0xb8ff7a, 0xffa8d8];
const DRUMS = [0xc8643c, 0x8a4a2a, 0xd8a04a, 0x3a8a6a, 0xd83a3a];

/** pose overrides for gathering roles (NaN = leave the default) */
const RP: Pose & { wa: number[]; wl: number; wh: number } = {
  sh: [0, 0], el: [0, 0], ab: [0, 0], th: [0, 0], kn: [0, 0], la: [0, 0], kt: [0, 0],
  arms: [false, false], legs: false, walk: false, lean: 0, twist: 0, sway: 0, hx: 0, hy: NaN,
  pitch: 0, roll: 0, spin: 0, lift: 0, hipH: -1, kind: -1, run: false, rate: 10, held: ['', ''], tilt: 0, toss: -1, lane: -1,
  /** how much of each arm's, the legs' and the head's pose shows over what they'd be doing anyway */
  wa: [1, 1], wl: 1, wh: 1,
};
/** seconds from gathering the ball to letting go of it */
const WIND = 0.55;
/** who looks round when somebody comes by */
const NOTICE = new Set<Role>(['passer', 'queuer', 'gazer', 'kibitz', 'listener', 'clerk', 'leaner', 'browser', 'diner', 'clap', 'parent', 'vendor']);

const SHIRTS = [0xf6f6f2, 0x302a5c, 0x2f6ad0, 0xd8323c, 0xffd24a, 0x7fd8a0, 0xff8ac0, 0x8fb0ff, 0xc9ccd6, 0xff8a3c, 0x8a4ac8, 0x2fb0a0, 0xe0b060];
const SHOES = [0xff3b4e, 0x2f8bff, 0xffd24a, 0xfaf8ff, 0xfaf8ff, 0x302a5c, 0x3cd38a, 0xff8a3c, 0xa75cff];
const PANTS = [0x302a5c, 0x2f5fb0, 0x7a4a9a, 0xdcb870, 0x302a5c, 0x6a9ae0, 0xf0ece0];
const SKINS = [0xf6d6b8, 0xf2c49b, 0xe0a878, 0xc68a5e, 0x9a6440, 0x6e4630];
const HAIRS = [0x1c1420, 0x1c1420, 0x3a2418, 0x5a3a20, 0xb08040, 0xe8d8b0, 0x8a8a96, 0xff5a8a, 0x5ad8ff];

const UP = new THREE.Vector3(0, 1, 0), XA = new THREE.Vector3(1, 0, 0), ZA = new THREE.Vector3(0, 0, 1);
const tmpC = new THREE.Color();
const hq = new THREE.Quaternion();
/** a joint's place on its parent and how it's turned. (Numbers handed to a function each cost a little garbage, and there are thousands of these a second: they go by way of here) */
const J = new Float64Array(6), PAIR = [1, -1] as const;
/** parent * translate(J[0..2]) * rotate(J[3], J[4], J[5] as YXZ) into out. (Nothing here leans or shrinks the last row: it's left out) */
function joint(out: THREE.Matrix4, parent: THREE.Matrix4) {
  const P = parent.elements, O = out.elements, x = J[0], y = J[1], z = J[2], rx = J[3], ry = J[4], rz = J[5];
  const a = Math.cos(rx), b = Math.sin(rx), c = ry ? Math.cos(ry) : 1, d = ry ? Math.sin(ry) : 0, e = rz ? Math.cos(rz) : 1, f = rz ? Math.sin(rz) : 0;
  const m0 = c * e + d * f * b, m1 = a * f, m2 = c * f * b - d * e, m4 = d * e * b - c * f, m5 = a * e, m6 = d * f + c * e * b, m8 = a * d, m9 = -b, m10 = a * c;
  for (let r = 0; r < 3; r++) {
    const p = P[r], q = P[r + 4], s = P[r + 8], t = P[r + 12];
    O[r] = p * m0 + q * m1 + s * m2; O[r + 4] = p * m4 + q * m5 + s * m6; O[r + 8] = p * m8 + q * m9 + s * m10; O[r + 12] = p * x + q * y + s * z + t;
  }
  O[3] = O[7] = O[11] = 0; O[15] = 1;
  return out;
}
/**
 * Is there room for an i-th one of these? There's made to be, up to the most there could ever be: with
 * room for everybody in town under every kind of hat from the start, it was mostly empty, and big.
 */
const FEW = 48;
function fits(m: THREE.InstancedMesh, i: number): boolean {
  const was = m.instanceMatrix, n = was.count; if (i < n) return true;
  const most = (m.userData.most as number | undefined) ?? n; if (i >= most) return false;
  const to = Math.min(most, Math.max(i + 1, n * 2)), c = m.instanceColor;
  // (what it had on the GPU goes)
  m.dispose();
  m.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(to * 16), 16); (m.instanceMatrix.array as Float32Array).set(was.array);
  if (c) { m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(to * 3), 3); (m.instanceColor.array as Float32Array).set(c.array); }
  return true;
}
const put = (m: THREE.InstancedMesh, i: number, mat: THREE.Matrix4, col: THREE.Color) => { if (!fits(m, i)) return; m.setMatrixAt(i, mat); m.setColorAt(i, col); };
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
  /** lit irises and seams, worn over the plain face by some of those near enough to see it */
  private augMesh: THREE.InstancedMesh[];
  private farMesh: Body;
  private farHair: THREE.InstancedMesh[];
  /** groups doing something together (cyphers, speeches, marches…) */
  gatherings: GState[] = [];
  private time = 0;
  private props: { board: THREE.InstancedMesh; pole: THREE.InstancedMesh; crate: THREE.InstancedMesh; drum: THREE.InstancedMesh };

  /** how far off people are drawn (phones: nearer; specks at 120 m cost as much as anyone) */
  drawDist = DRAW_DIST;

  constructor(private md: MapData, private world: World, el: Elevation, private dens: DensityMap, public max = 220, seed = 1, opts: { region?: RegionId; /** who's in the rooms (planIndoors) */ indoor?: Gathering[]; roads?: RoadIndex; near?: { x: number; z: number }; climate?: Climate } = {}) {
    this.rnd = mulberry32(seed);
    this.group.name = 'crowd';
    this.climate = opts.climate ?? { temp: 18, hour: 13, part: 'day' };
    this.buildWalks(el);
    // gatherings get their own people (and their own dice, so the street crowd stays as it was)
    const grnd = mulberry32(seed ^ 0x6a09e667);
    const big = opts.region ? planGatherings(md, world, opts.roads, dens, opts.region, grnd, opts.near) : [];
    // and everyday life: picnics, sunbathers, kids in the yard, a game on the court… (their own dice again)
    const life = opts.region ? planLife(md, world, opts.roads, dens, opts.region, this.climate, mulberry32(seed ^ 0x3c6ef372), opts.near, big) : [];
    // and whoever's in the rooms
    const indoor = opts.indoor ?? [];
    const plans = [...big, ...life, ...indoor];
    const gN = plans.reduce((n, g) => n + g.slots.length, 0);
    const walkers = max;
    max += gN;
    const parts = personParts(), mat = personMaterial();
    const im = (g: THREE.BufferGeometry, n: number) => { const m = new THREE.InstancedMesh(g, mat, Math.max(1, Math.min(FEW, n))); m.userData.most = Math.max(1, n); m.count = 0; m.frustumCulled = false; this.group.add(m); return m; };
    this.mesh = {
      head: im(parts.head, max), torso: im(parts.torso, max), bag: im(parts.bag, max),
      upperArm: im(parts.upperArm, max * 2), forearm: im(parts.forearm, max * 2), hand: im(parts.hand, max * 2),
      thigh: im(parts.thigh, max * 2), shin: im(parts.shin, max * 2), shoe: im(parts.shoe, max * 2),
    };
    this.hairMesh = parts.hair.map((g) => im(g, max));
    const ap = augmentParts(), gm = glowMaterial(), augs = [...ap.some, ...ap.full];
    this.augMesh = augs.map((g) => { const m: THREE.InstancedMesh = im(g, max); (m as THREE.Mesh).material = gm; return m; });
    const cp = personParts(true);
    this.farMesh = {
      head: im(cp.head, max), torso: im(cp.torso, max), upperArm: im(cp.upperArm, max * 2), forearm: im(cp.forearm, max * 2),
      hand: im(cp.hand, max * 2), thigh: im(cp.thigh, max * 2), shin: im(cp.shin, max * 2), shoe: im(cp.shoe, max * 2),
    };
    this.farHair = cp.hair.map((g) => im(g, max));
    const op = outfitParts(), hands = walkers + indoor.reduce((n, g) => n + g.slots.length, 0);
    this.wear = {
      armBare: im(op.armBare, max * 2), shinBare: im(op.shinBare, max * 2), coat: im(op.coat, max), skirt: im(op.skirt, max), scarf: im(op.scarf, max),
      sunhat: im(op.sunhat, max), hood: im(op.hood, max),
      cane: im(op.cane, walkers), case: im(op.case, hands), cup: im(op.cup, hands), phone: im(op.phone, hands), parcel: im(op.parcel, hands),
      shopbag: im(op.shopbag, hands * 2), stroller: im(op.stroller, walkers), dog: im(op.dog, walkers), leash: im(op.leash, walkers), camera: im(op.camera, hands),
    };
    const hp = heldParts(), room = indoor.length ? 1 : 0.25;
    this.heldMesh = Object.fromEntries(HELD.map((k) => [k, im(hp[k], Math.ceil((k === 'tub' ? 150 : k === 'book' || k === 'fork' || k === 'forkful' || k === 'mobile' ? 100 : 48) * room))])) as unknown as Record<Held, THREE.InstancedMesh>;
    const white = new THREE.Color(1, 1, 1);
    for (const m of [...Object.values(this.heldMesh), ...Object.values(this.mesh), ...this.hairMesh, ...this.augMesh, ...Object.values(this.farMesh), ...this.farHair, ...Object.values(this.wear)]) m.setColorAt(0, white);
    // the dice for who's out and what they wear are their own, so the rest of the street stays as it was
    const wr = mulberry32(seed ^ 0x2545f491);
    const ar = mulberry32(seed ^ 0x7f4a7c15);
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
      // one in five has a little light about them, one in thirty the lot
      const au = ar(), ai = ar(), ac = ar();
      if (au < 0.035) p.aug = ap.some.length + Math.floor(ai * ap.full.length); else if (au < 0.2) p.aug = Math.floor(ai * ap.some.length);
      p.glow.setHex(GLOWS[Math.floor(ac * GLOWS.length)]);
      this.peds.push(p);
    }
    // hand the extra people their places
    let k = walkers;
    for (const g of plans) {
      const st: GState = { g, members: [], on: false, t: grnd() * 20, cheer: 0, buzz: 0, cd: 0, s: 0, dir: 1, };
      if (g.route) st.s = Math.min(g.routeLen! - 4, 12 + grnd() * Math.max(0, g.routeLen! - 30));
      const seen: Partial<Record<Role, number>> = {};
      for (const sl of g.slots) {
        const p = this.peds[k++];
        p.role = sl.role; p.slot = sl; p.gs = st; p.act = grnd() * 10; if (sl.loop) p.act = sl.s!;
        p.ri = seen[sl.role] = (seen[sl.role] ?? -1) + 1;
        this.cast(p, sl, wr);
        st.members.push(p);
      }
      if (g.ball) {
        const f = st.members.find((m) => m.role === 'baller')!;
        st.ball = { passes: 0, from: f, to: null, t: 0, dur: 1, hold: 1, x: g.x, y: g.y, z: g.z, sx: 0, sy: 0, sz: 0 };
      }
      this.gatherings.push(st);
    }
    // and a voice each
    this.peds.forEach((p, i) => {
      Object.assign(p, voiced((seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 8, p.scale < 0.78 ? 'kid' : p.role === 'speaker' ? 'orator' : p.arch === 'elder' || p.role === 'player' || p.role === 'kibitz' ? 'elder' : p.aug >= 0 ? 'wired' : 'any'));
    });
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
    // the everyday scenes' things: blankets, towels, parasols, tables, mats, stalls…
    const sp = scenePropParts();
    const nProp: Partial<Record<PropKind, number>> = {};
    for (const g of plans) for (const pr of g.props ?? []) nProp[pr.kind] = (nProp[pr.kind] ?? 0) + 1;
    for (const k of Object.keys(sp) as PropKind[]) {
      const m = im(sp[k], nProp[k] ?? 0);
      m.setColorAt(0, c.setHex(0xffffff));
      this.sceneProps[k] = m;
    }
    const balls = plans.filter((g) => g.ball).length, anglers = count('angler');
    this.ballMesh = im(bake([{ g: new THREE.SphereGeometry(0.12, 10, 8), c: 0xffffff }]), balls);
    this.ballMesh.setColorAt(0, c.setHex(0xffffff));
    this.rodMesh = im(bake([{ g: new THREE.CylinderGeometry(0.008, 0.016, 1, 4).translate(0, 0.5, 0), c: 0x2a2a30, paint: false }]), anglers);
    this.rodMesh.setColorAt(0, c.setHex(0xffffff));
  }

  private sceneProps = {} as Record<PropKind, THREE.InstancedMesh>;
  private ballMesh: THREE.InstancedMesh;
  private heldMesh: Record<Held, THREE.InstancedMesh>;
  private rodMesh: THREE.InstancedMesh;

  /** dress a gathering member for their part: swimwear on the beach, kit on the court, kids' sizes */
  private cast(p: Ped, sl: Slot, r: () => number) {
    const cl = this.climate;
    const pick = (a: number[]) => a[Math.floor(r() * a.length)];
    const f = p.fit!;
    switch (sl.look) {
      case 'swim': {
        Object.assign(f, { bareArms: true, bareLegs: true, skirt: false, coat: false, scarf: false, beanie: false, gloves: false, hood: false, sunhat: r() < 0.3 });
        const sw = pick([0x302a5c, 0xff3b4e, 0x2f8bff, 0xffd24a, 0x3cd38a, 0xff8ac0, 0xa75cff, 0xff8a3c]);
        p.pants.setHex(sw);
        // a swimsuit, a bikini top, or just trunks
        const k = r();
        p.shirt.setHex(k < 0.4 ? sw : k < 0.75 ? 0 : sw);
        if (k >= 0.4 && k < 0.75) p.shirt.copy(p.skin);
        p.shoe.copy(p.skin); p.hatC.setHex(pick(PAL.hats)); p.handC.copy(p.skin);
        if (p.hair === 5) p.hair = 1;
        break;
      }
      case 'sport':
        p.shirt.setHex(pick(PAL.sport)); p.pants.setHex(pick([0x302a5c, 0x302a5c, 0x2f5fb0, 0xf6f6f2, 0xff3b4e]));
        p.shoe.setHex(pick([0xff3b4e, 0x3cd38a, 0xffd24a, 0x2f8bff, 0xfaf8ff]));
        f.coat = f.scarf = f.hood = f.skirt = false;
        f.bareLegs = cl.temp > 12; f.bareArms = cl.temp > 15;
        p.stride = 0.55; p.handC.copy(p.skin);
        break;
      case 'kid':
        p.scale = 0.55 + r() * 0.14; p.stride = 0.5;
        p.shirt.setHex(pick(PAL.kid)); p.shoe.setHex(pick(PAL.kid)); p.arch = 'kid';
        f.scarf = false;
        break;
      case 'apron':
        p.shirt.setHex(pick([0xf6f6f2, 0xd8323c, 0x2f8bff, 0x3a8a5a, 0xffd24a, 0x8a5a3a]));
        f.coat = false;
        if (r() < 0.5) { f.sunhat = true; p.hatC.setHex(pick([0xe8d8a0, 0xc8a870, 0xf6f6f2])); }
        break;
    }
    if (f.coat) p.shirt.copy(p.coatC.setHex(pick(PAL.coats)));
    p.scarfC.setHex(pick(PAL.scarves)); if (!sl.look) p.hatC.setHex(pick(PAL.hats));
    // chess in the park is an old man's game, mostly
    if ((sl.role === 'player' || sl.role === 'kibitz') && r() < 0.7) { p.hairC.setHex(pick(PAL.greys)); p.slouch = 0.12; p.scale = 0.9 + r() * 0.06; }
    if (sl.role === 'diner' && r() < 0.6) { p.carry = 'cup'; p.propC.setHex(pick([0xfaf8ff, 0xf2e0b0, 0xd8323c])); }
    if (sl.role === 'browser' && r() < 0.6) { p.carry = 'bags'; p.propC.setHex(pick([0xfaf8ff, 0xffd24a, 0xd8323c, 0x7a5030, 0x2fb07a])); }
    if (sl.carry) { p.carry = sl.carry; p.propC.setHex(sl.carry === 'phone' || sl.carry === 'camera' ? 0x302a5c : pick(sl.carry === 'case' ? [0x3a2418, 0xd8323c, 0x2f8bff, 0x302a5c, 0x3a8a6a] : sl.carry === 'parcel' ? [0xc8a070, 0xb08850] : [0xfaf8ff, 0xffd24a, 0xd8323c, 0x7a5030, 0x2fb07a])); }
    if (sl.role === 'passer') { p.idleKind = Math.floor(r() * 3); if (sl.look !== 'kid') p.stride = 0.34 + r() * 0.06; }
    if (sl.role === 'gazer' || sl.role === 'clerk') p.idleKind = 1 + Math.floor(r() * 3);
    if (sl.role === 'queuer') p.idleKind = Math.floor(r() * 4);
    if (sl.role === 'parent' || sl.role === 'kibitz') p.idleKind = 2 + Math.floor(r() * 2);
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
    if (f.gloves) p.handC.setHex(pick([0x302a5c, 0x3a2a2a, 0x8a2a2a, 0x2a3a5a]));
    if (f.beanie) { p.hair = 5; p.hairC.setHex(pick(PAL.scarves)); }
    if (f.coat) p.shirt.copy(p.coatC);
    // feeling the cold: hunched, hands in pockets, a quicker step; in the heat, an easy amble
    if (cold) { p.slouch += 0.07; p.armSwing *= 0.5; p.speed *= 1.1; p.pockets = !f.gloves && r() < 0.45; p.idleKind = r() < 0.5 ? 4 : r() < 0.5 ? 2 : 3; }
    if (hot) { p.speed *= 0.86; p.bounce *= 0.8; if (r() < 0.45) p.idleKind = 5; }
    switch (a) {
      case 'jogger':
        p.speed = 2.7 + r() * 0.8; p.stride = 0.62 + r() * 0.08; p.armSwing = 1; p.bounce = 2.4; p.slouch = 0; p.bag = false; p.pockets = false;
        p.shirt.setHex(pick(PAL.sport)); p.pants.setHex(f.bareLegs ? pick([0x302a5c, 0x302a5c, 0x2f5fb0, 0xff3b4e]) : pick([0x302a5c, 0x302a5c]));
        p.shoe.setHex(pick([0xff3b4e, 0x3cd38a, 0xffd24a, 0x2f8bff, 0xfaf8ff]));
        break;
      case 'elder':
        p.speed = 0.62 + r() * 0.2; p.stride = 0.2 + r() * 0.05; p.slouch = 0.16 + r() * 0.06; p.bounce = 0.4; p.armSwing = 0.3; p.scale = 0.88 + r() * 0.08;
        p.hairC.setHex(pick(PAL.greys)); if (p.hair === 3 || p.hair === 6 || p.hair === 0) p.hair = 1;
        p.shirt.setHex(pick([0x8a6a5a, 0x6a7a5a, 0xc8b89a, 0x5a6a8a, 0xa87a6a, 0x3a3a48])); p.pants.setHex(pick([0x4a4458, 0x6a5a4a, 0x302a5c, 0x8a8278]));
        p.propC.setHex(0x6a4a30); p.bag = false; p.pockets = false;
        break;
      case 'suit':
        p.speed = 1.45 + r() * 0.25; p.stride = 0.42; p.armSwing = 0.5; p.bounce = 0.6; p.slouch = 0.02;
        p.shirt.setHex(pick(PAL.suits)); p.pants.copy(p.shirt); p.shoe.setHex(pick([0x302a5c, 0x3a2418])); p.propC.setHex(pick([0x3a2418, 0x302a5c, 0x6a4028]));
        if (p.hair === 6 || p.hair === 0) p.hair = 1; p.bag = false; p.pockets = false;
        break;
      case 'stroller':
        p.speed = 0.95 + r() * 0.2; p.stride = 0.32; p.bag = r() < 0.4; p.propC.setHex(pick(PAL.pram)); p.pockets = false;
        break;
      case 'dog':
        p.speed = 1.0 + r() * 0.25; p.stride = 0.34; p.petC.setHex(pick(PAL.dogs)); p.propC.setHex(pick([0xd8323c, 0x2f8bff, 0x302a5c, 0x3cd38a])); p.pockets = false;
        p.scaleDog = 0.8 + r() * 0.6;
        break;
      case 'tourist':
        p.speed = 0.9 + r() * 0.2; p.stride = 0.32; p.bag = true; p.propC.setHex(pick([0x302a5c, 0x3a3a44, 0xc8c8d0]));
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
        p.shirt.setHex(pick(PAL.party)); p.pants.setHex(pick([0x302a5c, 0x302a5c, 0xf6f6f2, 0x2f5fb0])); p.shoe.setHex(pick(PAL.party));
        p.tipsy = cl.part === 'late' ? r() < 0.55 : r() < 0.15; p.pockets = false;
        if (r() < 0.3) { p.hairC.setHex(pick([0xff5a8a, 0x5ad8ff, 0xffd24a, 0xa75cff])); }
        break;
      case 'phone':
        p.speed = 0.95 + r() * 0.2; p.stride = 0.3; p.propC.setHex(pick([0x302a5c, 0xf6f6f2, 0xff8ac0, 0x2f8bff])); p.pockets = false;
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
    const gy = g.kind === 'indoor' ? sl.y : g.y; // (rooms have more than one level)
    out.x = sl.x; out.z = sl.z; out.y = gy; out.yaw = sl.yaw;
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
      case 'dancer': out.x = sl.x + Math.sin(t * 0.6 + p.act) * 0.5; out.z = sl.z + Math.cos(t * 0.5 + p.act) * 0.5; out.yaw = sl.yaw + (g.room ? Math.sin(t * 0.35 + p.act * 3) * 0.9 : t * 0.5 + Math.sin(t + p.act)); break;
      case 'taichi': out.yaw = sl.yaw + Math.sin(t * 0.11) * 0.9; break;
      case 'kid': {
        if (sl.v) break;
        // tag: round and round the yard, doubling back now and then
        const a = p.ri * 2.1 + t * 0.35 + Math.sin(t * 0.3 + p.ri) * 3, R = Math.min(g.r - 0.4, 2.1 + Math.sin(t * 0.7 + p.act) * 0.6);
        out.x = g.x + Math.sin(a) * R; out.z = g.z + Math.cos(a) * R;
        out.y = this.world.groundAt(out.x, out.z, g.y + 1);
        break;
      }
      case 'baller': {
        // each keeps to a patch of the court, cutting about it
        const pt = t + p.act;
        out.x = sl.x + Math.sin(pt * 0.42) * 2 + Math.sin(pt * 1.07 + 1) * 0.5;
        out.z = sl.z + Math.cos(pt * 0.35 + 2) * 1.8 + Math.sin(pt * 0.9) * 0.4;
        out.y = this.world.groundAt(out.x, out.z, g.y + 1);
        break;
      }
      case 'browser': {
        // stall to stall: look a while, then move on along the row
        const u = t * 0.08 + p.act, k = Math.floor(u), f = u - k;
        const sm = Math.min(1, Math.max(0, (f - 0.7) / 0.3)), e2 = sm * sm * (3 - 2 * sm);
        const at = (i: number) => Math.sin(i * 12.9898 + p.act * 3.1) * (sl.reach ?? 1.8);
        const o = at(k) + (at(k + 1) - at(k)) * e2;
        out.x = sl.x + Math.cos(sl.yaw) * o; out.z = sl.z - Math.sin(sl.yaw) * o;
        out.y = this.world.groundAt(out.x, out.z, gy + (g.room ? 0.4 : 1));
        break;
      }
      case 'passer': onLoop(sl.loop!, p.act + t, sl.lat ?? 0, out); break;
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
      const g = st.g, rm = g.room, up = P.pos.y - g.y;
      // (a room's people are out when the room is drawn: how far to its walls, not its middle)
      let d = rm ? Math.hypot(Math.max(rm.minX - P.pos.x, 0, P.pos.x - rm.maxX), Math.max(rm.minZ - P.pos.z, 0, P.pos.z - rm.maxZ)) : Math.hypot(g.x - P.pos.x, g.z - P.pos.z);
      if (rm?.floors) d += Math.max(0, Math.abs(up) - 6) * 12; // (floors a long way up or down aren't worth the walking about)
      st.t += dt; st.cheer -= dt; st.cd -= dt; st.buzz -= dt;
      if (g.route) {
        // march up the street and back
        st.s += st.dir * 0.75 * dt;
        if (st.s > g.routeLen! - 3) st.dir = -1; else if (st.s < 3 + st.members.length / 3 * 1.3) st.dir = 1;
      } else if (g.kind === 'protest') st.s += 0.75 * dt;
      if (!st.on && d < (rm ? 78 : 190)) {
        st.on = true;
        for (const p of st.members) {
          const o = this.slotPos(p, this.spos);
          p.active = true; p.state = 'gather'; p.x = o.x; p.y = o.y; p.z = o.z; p.yaw = p.yawT = o.yaw; p.pitch = 0; p.arms = 0; p.still = 1; p.cd = 0;
        }
      } else if (st.on && d > (rm ? 90 : 230)) {
        st.on = false;
        for (const p of st.members) p.active = false;
      }
      if (!st.on) continue;
      // big air or a grind over the crowd: they love it
      if ((P.state === 'air' || P.state === 'grind') && (rm ? (rm.floors ? d === 0 && up > -0.5 && up < (g.roof ? 9 : 3.6) : this.world.roomAt(P.pos.x, P.pos.y, P.pos.z) === rm) && (g.kind === 'indoor' ? P.pos.y - g.y > 1.4 : Math.hypot(g.x - P.pos.x, g.z - P.pos.z) < g.r + 5) : d < g.r + 9 && P.pos.y - g.y < 9) && st.cd <= 0) {
        st.cheer = 3; st.cd = 9;
        P.addTrick(ses, CHEER_LABEL[g.kind], 150);
        if (LOUD.has(g.kind)) ses.sfx('cheer', rm ? v.copy(P.pos) : v.set(g.x, g.y + 1.5, g.z));
      }
      if (st.ball) this.updateBall(st, dt);
    }
  }

  /** the ball goes round: held (dribbled, or at their feet) a moment, then passed to someone else */
  private updateBall(st: GState, dt: number) {
    const b = st.ball!, basket = st.g.ball === 'basket';
    if (b.shot) { this.shoot(st, dt); return; }
    if (b.to) {
      b.t += dt;
      const s = Math.min(1, b.t / b.dur), q2 = b.to;
      const tx = q2.x + Math.sin(q2.yaw) * 0.35, tz = q2.z + Math.cos(q2.yaw) * 0.35, ty = q2.y + (basket ? 1.0 * q2.scale : 0.12);
      b.x = b.sx + (tx - b.sx) * s; b.z = b.sz + (tz - b.sz) * s;
      b.y = b.sy + (ty - b.sy) * s + (basket ? 1.3 : 0.35) * 4 * s * (1 - s) * Math.min(1, b.dur);
      if (s >= 1) { b.from = q2; b.to = null; b.hold = 0.6 + this.rnd() * 1.8; }
      return;
    }
    const h = b.from;
    b.hold -= dt;
    const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw);
    if (basket) {
      // dribbled at the right hand's side
      b.x = h.x + fx * 0.32 + fz * 0.22; b.z = h.z + fz * 0.32 - fx * 0.22;
      b.y = h.y + 0.12 + Math.abs(Math.sin(this.time * 7.5)) * 0.72 * h.scale;
    } else {
      b.x = h.x + fx * 0.42; b.z = h.z + fz * 0.42; b.y = h.y + 0.12;
    }
    const players = st.members.filter((m) => m.role === 'baller' && m !== h && m.state === 'gather');
    // near enough the hoop, and it's been round a few of them: up it goes
    const hoop = st.g.hoops && b.passes >= 2 && h.state === 'gather' ? st.g.hoops.map((q) => ({ q, d: Math.hypot(q[0] - h.x, q[2] - h.z) })).sort((a, c) => a.d - c.d)[0] : null;
    if (b.hold <= 0 && hoop && hoop.d > 1.2 && hoop.d < 8.5 && this.rnd() < 0.7) {
      b.shot = { x: hoop.q[0], y: hoop.q[1], z: hoop.q[2], u: 0, dur: 0.6 + hoop.d * 0.075, good: this.rnd() < 0.62, there: false }; b.passes = 0;
      return;
    }
    if ((b.hold <= 0 || h.state !== 'gather') && players.length) {
      b.passes++;
      const q2 = players[Math.floor(this.rnd() * players.length)];
      b.to = q2; b.t = 0; b.sx = b.x; b.sy = basket ? h.y + 1.1 * h.scale : b.y; b.sz = b.z;
      b.dur = Math.min(1.3, Math.max(0.35, Math.hypot(q2.x - h.x, q2.z - h.z) / (basket ? 8 : 10)));
    }
  }

  /** a shot: gathered, up over their head, away in a high arc, and through the net or off the ring */
  private shoot(st: GState, dt: number) {
    const b = st.ball!, s = b.shot!, h = b.from, fx = Math.sin(h.yaw), fz = Math.cos(h.yaw);
    s.u += dt;
    if (s.u < WIND) {
      const k = s.u / WIND, e = k * k * (3 - 2 * k), out = 0.34 - 0.1 * e;
      b.x = h.x + fx * out; b.z = h.z + fz * out; b.y = h.y + (0.95 + 1.15 * e) * h.scale + Math.max(0, k - 0.6) * 0.7;
      b.sx = b.x; b.sy = b.y; b.sz = b.z; return;
    }
    const f = (s.u - WIND) / s.dur;
    if (f < 1) {
      // (one that's not going in is a bit long, or a bit wide)
      const m = s.good ? 0 : 0.27, tx = s.x + fx * m, tz = s.z + fz * m;
      b.x = b.sx + (tx - b.sx) * f; b.z = b.sz + (tz - b.sz) * f; b.y = b.sy + (s.y + 0.1 - b.sy) * f + 4 * f * (1 - f) * (0.7 + s.dur * 0.55); return;
    }
    if (!s.there) {
      s.there = true;
      if (s.good) { st.buzz = 2.6; st.scorer = h; for (const o of this.gatherings) if (o !== st && o.on && o.g.room && o.g.room === st.g.room) o.buzz = 2.6; }
      else { b.sx = b.x; b.sy = b.y; b.sz = b.z; }
    }
    // down through the net and a bounce; or up off the ring, and somebody under it has it
    const u = s.u - WIND - s.dur, players = st.members.filter((m) => m.role === 'baller' && m.state === 'gather');
    if (s.good && u < 1.35) { const fall = Math.sqrt((2 * (s.y - st.g.y - 0.12)) / 11), w = u < fall ? s.y - 5.5 * u * u : st.g.y + 0.12 + Math.abs(Math.sin(((u - fall) / 0.62) * Math.PI)) * 0.75 * Math.max(0.2, 1 - (u - fall)); b.x = s.x; b.z = s.z; b.y = Math.max(st.g.y + 0.12, w); return; }
    b.shot = undefined; b.sx = b.x; b.sy = b.y; b.sz = b.z; if (!players.length) { b.to = null; b.hold = 1; return; }
    let near = players[0], nd = Infinity; for (const p of players) { const d = Math.hypot(p.x - s.x, p.z - s.z); if (d < nd && (p !== h || players.length === 1)) { nd = d; near = p; } }
    b.to = near; b.t = 0; b.dur = Math.min(1.4, Math.max(0.6, nd / 6));
  }

  /** where each joint was last time, so that whatever they do next starts from there */
  private easePose(p: Ped, r: typeof RP): typeof RP {
    const E = (p.ease ??= new Float32Array(29)), now = this.time, dt = now - p.easeT, stand = RIG.hip * p.scale;
    // (out of sight a while: they're simply doing it. Just back on their feet: they start from stood up)
    const snap = dt > 0.6 || dt < 0 || p.easeT < 0, fresh = p.easeT < 0, k = snap ? 1 : 1 - Math.exp(-dt * r.rate), kl = snap ? 1 : 1 - Math.exp(-dt * Math.max(20, r.rate));
    p.easeT = now;
    if (fresh) { E.fill(0); E[26] = stand; }
    const kk = fresh ? 0 : k, go = (i: number, to: number, q = kk) => (E[i] += (to - E[i]) * q);
    for (let i = 0; i < 2; i++) {
      const on = r.arms[i];
      if (on && E[6 + i] < 0.02) { E[i] = r.sh[i]; E[2 + i] = r.el[i]; E[4 + i] = r.ab[i]; }
      if (on) { go(i, r.sh[i]); go(2 + i, r.el[i]); go(4 + i, r.ab[i]); }
      go(6 + i, on ? 1 : 0); r.wa[i] = E[6 + i]; r.arms[i] = E[6 + i] > 0.01; r.sh[i] = E[i]; r.el[i] = E[2 + i]; r.ab[i] = E[4 + i];
      if (r.legs && E[16] < 0.02) { E[8 + i] = r.th[i]; E[10 + i] = r.kn[i]; }
      if (r.legs) { go(8 + i, r.th[i]); go(10 + i, r.kn[i]); }
      go(12 + i, r.la[i]); go(14 + i, r.kt[i]);
      r.th[i] = E[8 + i]; r.kn[i] = E[10 + i]; r.la[i] = E[12 + i]; r.kt[i] = E[14 + i];
    }
    go(16, r.legs ? 1 : 0); r.wl = E[16]; r.legs = E[16] > 0.01;
    r.lean = go(17, r.lean); r.twist = go(18, r.twist); r.sway = go(19, r.sway); r.hx = go(20, r.hx);
    const see = r.hy === r.hy; go(21, see ? r.hy : 0); go(22, see ? 1 : 0); r.wh = E[22]; r.hy = E[21];
    r.pitch = go(23, r.pitch); r.roll = go(24, r.roll); r.lift = go(25, r.lift, fresh ? 0 : kl);
    const hip = go(26, r.hipH >= 0 ? r.hipH : stand); r.hipH = r.hipH < 0 && Math.abs(hip - stand) < 0.008 ? -1 : hip;
    return r;
  }

  /** the pose a gathering member strikes this frame (fills RP), or null for an ordinary pedestrian */
  private rolePose(p: Ped): typeof RP | null {
    if (p.state !== 'gather' || !p.role) { p.easeT = -1; return null; }
    const st = p.gs!, t = st.t + p.act, T = st.t, cheer = st.cheer > 0 && st.g.kind !== 'taichi';
    const r = RP;
    r.arms[0] = r.arms[1] = false; r.legs = false; r.walk = false;
    r.lean = 0; r.twist = 0; r.sway = 0; r.hx = 0; r.hy = NaN; r.pitch = 0; r.roll = 0; r.spin = 0; r.lift = 0; r.hipH = -1; r.kind = -1; r.run = false; r.rate = 10; r.held[0] = r.held[1] = ''; r.tilt = 0; r.toss = r.lane = -1; r.wa[0] = r.wa[1] = r.wl = r.wh = 1;
    r.la[0] = r.la[1] = 0; r.kt[0] = r.kt[1] = 0;
    const arms = (i: number, sh: number, el: number, ab: number) => { r.arms[i] = true; r.sh[i] = sh; r.el[i] = el; r.ab[i] = ab; };
    const legs = (thL: number, knL: number, thR: number, knR: number) => { r.legs = true; r.th[0] = thL; r.kn[0] = knL; r.th[1] = thR; r.kn[1] = knR; };
    const cheerPose = () => {
      for (let i = 0; i < 2; i++) arms(i, -2.7 + Math.sin(t * 9 + i * 2) * 0.25, -0.2, 0.35);
      r.lift = Math.max(0, Math.sin(t * 8)) * 0.12;
    };
    const sc = p.scale;
    const wave = (i: number) => { arms(i, -2.7, -0.4 + Math.sin(t * 10) * 0.4, 0.4); };
    // sitting on the ground, on a chair, lying back or on the front
    const leanBack = () => { r.hipH = 0.12 * sc; legs(-1.5, 0.12, -1.42, 0.2); r.lean = -0.35; arms(0, 0.55, 0, 0.3); arms(1, 0.55, 0, 0.3); r.hy = Math.sin(t * 0.3) * 0.6; };
    const crossLegged = (eating: boolean) => {
      // thighs out, shins folded across in front (the knee twisted so it bends sideways)
      r.hipH = 0.12 * sc; legs(-1.5, 1.8, -1.5, 1.8); r.la[0] = r.la[1] = 0.52; r.kt[0] = r.kt[1] = 1.6;
      if (eating) { r.held[0] = 'bun'; const e = Math.max(0, Math.sin(t * 0.9)); arms(0, -0.5 - 0.6 * e, -1.2 - 1.05 * e, 0.15); arms(1, -0.5, -1.3, 0.2); r.hx = 0.15 - 0.15 * e; r.hy = Math.sin(t * 0.4) * 0.4; }
    };
    const lieBack = (kneeUp: boolean) => {
      r.hipH = 0.1 * sc; r.pitch = -1.5;
      legs(0, 0.05, kneeUp ? -0.8 : 0.05, kneeUp ? 1.4 : 0.05);
      arms(0, -2.9, -2.2, 0.5); arms(1, -2.9, -2.2, 0.5);
    };
    const lieFront = (kicking: boolean) => {
      r.hipH = 0.1 * sc; r.pitch = 1.5;
      const k0 = kicking ? 1.1 + Math.sin(t * 2) * 0.5 : 0.1, k1 = kicking ? 1.1 + Math.sin(t * 2 + 2.5) * 0.5 : 0.1;
      legs(0, k0, 0, k1);
      if (kicking) { arms(0, -1.4, -1.5, 0.15); arms(1, -1.4, -1.5, 0.15); r.hx = -0.9; }
      else { arms(0, -2.6, -2.3, 0.4); arms(1, -2.6, -2.3, 0.4); r.hx = 0.2; }
    };
    const hugKnees = () => { r.hipH = 0.12 * sc; legs(-2.1, 2.5, -2.1, 2.5); arms(0, -0.8, -0.9, -0.1); arms(1, -0.8, -0.9, -0.1); r.lean = 0.25; r.hy = Math.sin(t * 0.25) * 0.5; };
    const chair = () => { r.hipH = 0.48; legs(-1.48, 1.5, -1.42, 1.58); };
    let role = p.role;
    if (role === 'bboy') {
      const nb = st.members.filter((m) => m.role === 'bboy').length;
      if (Math.floor(T / 7) % nb !== p.ri) role = 'clap';
    }
    // in a room they've things of their own to do (acts.ts), unless they're ducking, cheering or on their way somewhere
    if (st.g.room && p.duck <= 0 && !cheer && !(role === 'browser' && p.mvS > 0.2) && !(role === 'clap' && st.g.kind === 'cypher')) {
      if (role === 'diner') chair();
      if (indoors(r, role, this.scene(p, st))) return this.easePose(p, r);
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
        dance(r, this.scene(p, st));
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
      // ---- everyday life
      case 'sitter': {
        const k = p.slot!.v ?? 0;
        if (k === 0) leanBack(); else if (k === 1) crossLegged(true); else if (k === 2) lieBack(true); else if (k === 3) hugKnees(); else lieFront(true);
        if (st.cheer > 0 && k !== 2 && k !== 4) wave(0);
        break;
      }
      case 'lounger': {
        const k = p.slot!.v ?? 0;
        if (k === 0) lieBack(false); else if (k === 1) lieFront(false); else if (k === 2) leanBack(); else hugKnees();
        if (st.cheer > 0 && k >= 2) wave(0);
        break;
      }
      case 'swimmer': {
        const k = p.slot!.v ?? 0;
        if (k === 2) { arms(0, -2.3, -2.1, 0.25); r.hy = Math.sin(t * 0.3) * 0.8; } // shading their eyes
        else r.kind = k === 0 ? 1 : 2;
        if (st.cheer > 0) wave(1);
        break;
      }
      case 'kid': {
        const k = p.slot!.v ?? 0, sc = p.scale;
        if (k === 0) {
          r.walk = p.mvS > 0.25; r.run = true;
          if (st.cheer > 0) cheerPose();
        } else if (k === 1) {
          // jumping about
          const j = Math.abs(Math.sin(t * 4.2));
          r.lift = j * 0.28 * sc;
          legs(-0.5 * (1 - j), 0.9 * (1 - j), -0.5 * (1 - j), 0.9 * (1 - j));
          arms(0, -1.2 - j * 1.6, -0.3, 0.4); arms(1, -1.2 - j * 1.6, -0.3, 0.4);
        } else {
          // crouched over something on the ground (a sandcastle, a bug)
          r.hipH = 0.3 * sc; r.lean = 0.55;
          legs(-1.9, 2.5, -1.7, 2.4);
          arms(0, -1.0 + Math.sin(t * 3) * 0.35, -0.5, 0.1); arms(1, -0.9 + Math.sin(t * 3 + 2) * 0.3, -0.6, 0.15);
          r.hx = 0.4;
          if (st.cheer > 0) { r.hipH = -1; r.lean = 0; r.legs = false; cheerPose(); }
        }
        break;
      }
      case 'parent': {
        r.kind = p.idleKind; r.hy = Math.sin(t * 0.4) * 0.6;
        if (st.cheer > 0) cheerPose();
        break;
      }
      case 'baller': {
        const b = st.ball, basket = st.g.ball === 'basket';
        r.walk = p.mvS > 0.25; r.run = p.mvS > 1.2;
        if (!b) break;
        const sh = b.shot;
        if (sh && b.from === p) {
          // down, up, and a wrist left hanging in the air
          const u = sh.u / WIND; r.walk = false; r.rate = 26; r.hy = 0; r.hx = -0.25;
          if (u < 0.45) { const k = u / 0.45; arms(0, -0.8 - k * 0.5, -1.5, -0.05); arms(1, -0.8 - k * 0.5, -1.5, -0.05); legs(-0.55 * k, 1.05 * k, -0.45 * k, 0.95 * k); r.hipH = (0.88 - 0.1 * k) * sc; r.lean = 0.16; }
          else { const k = Math.min(1, (u - 0.45) / 0.55), air = Math.max(0, Math.sin(Math.min(1, (sh.u - WIND * 0.6) / 0.62) * Math.PI)); arms(0, -1.6 - 1.15 * k, -1.5 + 1.3 * k, 0.02); arms(1, -1.6 - 0.85 * k, -1.5 + 0.9 * k, 0.12); r.lift = 0.34 * air; legs(0.12 * air, 0.35 * air, 0.05, 0.2 * air); if (sh.u > WIND + 0.75) { arms(0, -2.4, -0.7, 0.05); arms(1, -0.4, -0.5, 0.2); } }
          break;
        }
        if (sh && Math.hypot(p.x - sh.x, p.z - sh.z) < 3.6) { arms(0, -2.7, -0.15, 0.2); arms(1, -2.4, -0.3, 0.25); r.hx = -0.35; r.lift = sh.u > WIND ? Math.max(0, Math.sin((sh.u - WIND) * 5)) * 0.18 : 0; break; } // under it, for whatever comes off
        if (st.buzz > 0) { if (st.scorer === p) { arms(0, -2.3 + Math.sin(st.buzz * 10) * 0.4, -1.1, 0.2); r.hx = -0.15; if (st.buzz > 1.9) r.lift = Math.abs(Math.sin(st.buzz * 7)) * 0.16; } else if (p.ri % 2) { arms(0, -0.95, -1.3, -0.5 + Math.abs(Math.sin(t * 8)) * 0.36); arms(1, -0.95, -1.3, -0.5 + Math.abs(Math.sin(t * 8)) * 0.36); } break; }
        if (b.from === p && b.to && b.t < 0.28) {
          // the pass: a chest pass, or a kick
          if (basket) { arms(0, -1.55, -0.1, 0.1); arms(1, -1.55, -0.1, 0.1); }
          else { r.walk = false; legs(0.25, 0.15, -1.0 + b.t * 2, 0.3); arms(0, -0.4, -0.4, 0.5); arms(1, 0.3, -0.3, 0.5); }
        } else if (b.from === p && !b.to) {
          if (basket) arms(0, -0.55 + Math.abs(Math.sin(this.time * 7.5)) * 0.35, -0.75, 0.3);
        } else if (b.to === p && basket) { arms(0, -1.3, -0.4, 0.2); arms(1, -1.3, -0.4, 0.2); }
        else if (basket && p.mvS < 0.8) { arms(0, -0.5, -0.8, 0.6); arms(1, -0.5, -0.8, 0.6); r.lean = 0.25; r.lift = -0.06; }
        if (st.cheer > 0 && b.from !== p) cheerPose();
        break;
      }
      case 'diner': {
        chair();
        const k = p.slot!.v ?? 0;
        // a sip now and then
        const e = Math.pow(Math.max(0, Math.sin(t * 0.8)), 6);
        if (k === 0 || p.carry === 'cup') {
          arms(0, -0.6 - 0.55 * e, -1.25 - 1.0 * e, 0.12); arms(1, -0.5 + Math.sin(t * 1.3) * 0.15, -1.2, 0.18);
          r.hx = -0.25 * e; r.hy = Math.sin(t * 0.5) * 0.5;
        } else if (k === 1) { arms(0, -0.45, -1.25, 0.15); arms(1, -0.4, -1.9, 0.25); r.hx = 0.45; if (p.carry !== 'phone') r.held[1] = 'mobile'; }
        else { r.lean = -0.12; arms(0, -0.9, -1.0, 0.25); arms(1, -0.9, -1.0, 0.25); r.hx = 0.3; }
        if (st.cheer > 0) wave(1);
        break;
      }
      case 'yogi': {
        // the class follows the teacher through the same few poses
        const k = Math.floor(T / 9) % 5;
        if (k === 0) { arms(0, -3.0, 0, 0.12); arms(1, -3.0, 0, 0.12); r.hx = -0.3; }
        else if (k === 1) { legs(-0.75, 0.8, 0.55, 0.05); r.la[0] = r.la[1] = 0.12; arms(0, 0, 0, 1.5); arms(1, 0, 0, 1.5); r.lift = -0.12; r.hy = 1.1; }
        else if (k === 2) { legs(0, 0.02, -0.5, 2.2); r.la[1] = 1.0; arms(0, -3.0, -0.4, 0.3); arms(1, -3.0, -0.4, 0.3); }
        else if (k === 3) { r.lean = 1.4; arms(0, 0.05, 0, 0.05); arms(1, 0.05, 0, 0.05); r.hx = 0.3; }
        else { crossLegged(false); arms(0, -0.35, -0.5, 0.35); arms(1, -0.35, -0.5, 0.35); r.hx = 0.1; }
        break;
      }
      case 'queuer': {
        r.kind = p.idleKind;
        // leaning out to see if it's coming
        if (Math.sin(t * 0.21 + p.act) > 0.8) { r.hy = (p.ri % 2 ? 1 : -1) * 0.9; r.lean = 0.08; }
        break;
      }
      case 'player': {
        chair();
        const m = (T * 0.12 + (p.slot!.v ?? 0) * 0.5) % 1;
        r.lean = 0.3; r.hx = 0.45;
        if (m < 0.07) { arms(0, -1.25, -0.35, 0.05); arms(1, -0.6, -1.4, 0.2); r.lean = 0.42; } // a move
        else { arms(0, -0.9, -2.3, -0.12); arms(1, -0.6, -1.4, 0.2); }                       // chin in hand
        break;
      }
      case 'kibitz': {
        r.kind = p.idleKind; r.lean = 0.22; r.hx = 0.5;
        if (Math.sin(t * 0.33) > 0.92) { r.kind = -1; arms(0, -1.2, -0.4, 0.1); } // pointing out the move they'd make
        break;
      }
      case 'vendor': {
        if ((p.slot!.v ?? 0) === 0) {
          arms(0, -0.9 - Math.sin(t * 1.5) * 0.4, -0.9, 0.3); arms(1, -0.4, -1.2, 0.2);
          r.twist = Math.sin(t * 0.6) * 0.2; r.hy = Math.sin(t * 0.45) * 0.5;
        } else {
          r.lean = 0.35; arms(0, -1.1 + Math.sin(t * 2) * 0.2, -0.5, 0.15); arms(1, -1.1 + Math.sin(t * 2 + 1.5) * 0.2, -0.5, 0.15); r.hx = 0.35;
        }
        break;
      }
      case 'browser': {
        r.walk = p.mvS > 0.2;
        if (!r.walk) {
          r.lean = 0.15; r.hx = 0.4;
          if (Math.sin(t * 0.7) > 0.4 && p.carry !== 'bags') arms(0, -1.0, -0.9, 0.1);
        }
        break;
      }
      case 'passer': {
        r.walk = true;
        if (p.still > 0.5) { r.kind = p.idleKind; r.hx = -0.08; if (cheer) { r.kind = -1; cheerPose(); } }
        else if (cheer && p.carry === 'none') wave(0);
        break;
      }
      case 'gazer': {
        // head back, taking it in; now and then a finger pointed at something
        r.kind = p.idleKind; r.hx = -0.32; r.hy = Math.sin(t * 0.35) * 0.35;
        if (cheer) { r.kind = -1; cheerPose(); } else if (p.carry === 'none' && Math.sin(t * 0.27) > 0.93) { r.kind = -1; arms(0, -1.9, -0.15, 0.15); }
        break;
      }
      case 'clerk': {
        if (p.duck > 0) { r.hipH = 0.32; r.lean = 0.7; legs(-1.9, 2.5, -1.7, 2.4); arms(0, -2.6, -2.0, 0.2); arms(1, -2.6, -2.0, 0.2); r.hx = 0.4; break; }
        if ((p.slot!.v ?? 0) === 0) { arms(0, -1.0 + Math.sin(t * 6) * 0.06, -0.7, 0.05); arms(1, -1.0 + Math.sin(t * 6 + 2) * 0.06, -0.7, 0.05); r.hx = 0.3; }
        else { arms(0, -1.3 - Math.max(0, Math.sin(t * 0.7)) * 0.5, -0.35, 0.35); arms(1, -0.7, -1.1, 0.15); r.hy = Math.sin(t * 0.5) * 0.4; }
        if (cheer) wave(0);
        break;
      }
      case 'leaner': {
        if (p.duck > 0) { r.hipH = 0.32; r.lean = 0.6; legs(-1.9, 2.5, -1.7, 2.4); arms(0, -2.6, -2.0, 0.2); arms(1, -2.6, -2.0, 0.2); r.hx = 0.4; break; }
        // elbows on the rail, watching the floor
        const k = p.slot!.v ?? 0;
        if (cheer) { cheerPose(); break; }
        r.lean = 0.32; r.hx = 0.25; r.hy = Math.sin(t * 0.3) * 0.6;
        arms(0, -0.95, -0.75, 0.12); arms(1, -0.95, k === 1 ? -1.9 : -0.75, 0.12);
        if (k === 2 && Math.sin(t * 0.4) > 0.9) wave(0);
        break;
      }
      case 'angler': {
        if (p.slot!.v) chair();
        const c = (t % 14) / 1.2;
        if (c < 1) { const w = Math.sin(c * Math.PI); arms(0, -0.9 - w * 1.8, -0.5, -0.15); arms(1, -0.7 - w * 1.6, -0.8, -0.25); }
        else { arms(0, -0.9, -0.5, -0.15); arms(1, -0.7, -0.8, -0.25); }
        r.hx = 0.15;
        break;
      }
    }
    // (b-boys and capoeira have their timing already)
    if (role === 'bboy' || role === 'capo') { p.easeT = -1; if (r.hy !== r.hy) { r.hy = 0; r.wh = 0; } return r; }
    return this.easePose(p, r);
  }

  /** what's in their hands, where their hands have got to */
  private hold(p: Ped, r: typeof RP, neck: THREE.Matrix4) {
    const dt = Math.min(0.1, Math.max(0, this.time - p.heldT)); p.heldT = this.time;
    const yaw = p.yaw + r.spin + r.twist, fx = Math.sin(yaw), fz = Math.cos(yaw);
    const add = (k: Held, m: THREE.Matrix4) => { const im = this.heldMesh[k]; if (!fits(im, im.count)) return; const c = tints(k); im.setMatrixAt(im.count, m); im.setColorAt(im.count++, tmpC.setHex(c[Math.floor(p.act * 7.7 + p.ri * 3) % c.length])); };
    for (let i = 0; i < 2; i++) {
      const want = r.held[i], was = p.held[i];
      if (want !== was && (p.heldS[i] <= 0.02 || (want && was && want.startsWith('fork') && was.startsWith('fork')))) p.held[i] = want;
      const s = (p.heldS[i] = Math.max(0, Math.min(1, p.heldS[i] + (p.held[i] && p.held[i] === want ? dt : -dt) * 8))), k = p.held[i];
      if (!k || s < 0.02) continue;
      const H = i ? this.handL : this.handR, tip = (TIP[k] ?? 0) + (GRIP[k] === 'out' ? -r.tilt : 0);
      v.copy(H); hq.setFromEuler(e.set(tip, yaw, 0, 'YXZ'));
      switch (GRIP[k]) {
        case 'two': v.lerp(this.handL, 0.5); if (k === 'shaker') hq.multiply(q2.setFromAxisAngle(ZA, 0.9)); break;
        case 'body': { const G = p.held[1] ? this.handR : this.handL, f = (G.x - p.x) * fx + (G.z - p.z) * fz + (k === 'book' || k === 'paper' ? 0.02 : 0.1); v.set(p.x + fx * f, G.y + (k === 'book' || k === 'paper' ? 0.08 : 0), p.z + fz * f); break; }
        case 'mouth': {
          // at the plate, a bit down and in front; near the mouth, at the mouth
          tmpV.set(0, 0.08, 0.16).applyMatrix4(neck).sub(H); const d = tmpV.length(), w = Math.max(0, Math.min(1, (0.5 - d) / 0.25)); tmpV.multiplyScalar(w / (d || 1));
          tmpV.x += fx * 0.8 * (1 - w); tmpV.y -= 0.6 * (1 - w); tmpV.z += fz * 0.8 * (1 - w); hq.setFromUnitVectors(ZA, tmpV.normalize()); break;
        }
      }
      const z = p.scale * s; add(k, mTmp.compose(v, hq, sc.setScalar(z)));
      if (k === 'pan') { tmpV.set(0, 0.04 + Math.max(0, r.toss), 0.33 * z).applyQuaternion(q2.setFromEuler(e.set(r.toss > 0 ? 0 : tip, yaw, 0, 'YXZ'))).add(v); add('patty', mTmp.compose(tmpV, q2.setFromEuler(e.set(r.toss > 0 ? r.toss * 14.8 : tip, yaw, 0, 'YXZ')), sc.setScalar(z))); }
    }
    if (r.lane >= 0) { const a = 0.75 + r.lane; hq.setFromEuler(e.set(r.lane / 0.115, p.yaw, 0, 'YXZ')); tmpV.set(0, -0.02, -0.04).applyQuaternion(hq); add('ball', mTmp.compose(v.set(p.x + Math.sin(p.yaw) * a + tmpV.x, p.y + 0.125 + tmpV.y, p.z + Math.cos(p.yaw) * a + tmpV.z), hq, sc.setScalar(1))); }
  }

  private _scene: Scene = { look: '', carry: 'none', v: 0, T: 0, act: 0, size: 1, beat: 0, buzz: 0 };
  /** what somebody's in the middle of */
  private scene(p: Ped, st: GState): Scene {
    const c = this._scene; c.look = st.g.room?.look ?? ''; c.carry = p.carry; c.v = p.slot!.v ?? 0; c.T = st.t; c.act = p.act + p.ri * 1.37; c.size = p.scale; c.beat = beatClock.beats; c.buzz = st.buzz;
    return c;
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
          let ok = Math.abs(x) < this.md.half - 1 && Math.abs(z) < this.md.half - 1 && !(this.world.rooms.length && this.world.roomAt(x, this.world.terrainAt(x, z) + 1, z));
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

  at(w: Walk, s: number, out: { x: number; y: number; z: number; dx: number; dz: number }) {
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

  private pools = new Map<number, { x: number; z: number; cand: Walk[]; wt: number[]; tot: number }>();
  private spawn(p: Ped, px: number, pz: number, minD: number, fx: number, fz: number) {
    // (which pavements there are to choose from: looked up again once you've moved a bit)
    let L = this.pools.get(minD);
    if (!L) this.pools.set(minD, (L = { x: Infinity, z: Infinity, cand: [], wt: [], tot: 0 }));
    if (Math.hypot(L.x - px, L.z - pz) > 6) {
      L.x = px; L.z = pz; L.cand.length = L.wt.length = 0; L.tot = 0;
      for (const w of this.walks) {
        const dx = w.mx - px, dz = w.mz - pz, d = Math.sqrt(dx * dx + dz * dz);
        if (d > this.radius + w.len / 2 || d < minD - w.len / 2) continue;
        const k = w.len * w.rho; L.cand.push(w); L.wt.push(k); L.tot += k;
      }
    }
    const { cand, wt, tot } = L;
    for (let tries = 0; tries < 10 && tot > 0; tries++) {
      let r = this.rnd() * tot, w = cand[0];
      for (let i = 0; i < cand.length; i++) { r -= wt[i]; if (r <= 0) { w = cand[i]; break; } }
      const s = this.rnd() * w.len;
      this.at(w, s, this.pt);
      const d = Math.hypot(this.pt.x - px, this.pt.z - pz);
      if (d > this.radius || d < minD) continue;
      if (minD > 0 && tries < 7 && (this.pt.x - px) * fx + (this.pt.z - pz) * fz > 0 && d < 70) continue;
      p.active = true; p.walk = w; p.s = s; p.dir = this.rnd() < 0.5 ? 1 : -1;
      p.off = (this.rnd() - 0.5) * 1.4; p.by = p.byT = 0;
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

  /** a tree, a bench or a hydrant in the way: round it, and back to where they were walking */
  private sidestep(p: Ped, dt: number) {
    if ((p.byCd -= dt) <= 0) {
      p.byCd = 0.2 + p.act % 0.1;
      const free = (o: number) => {
        for (const a of [-0.35, 0.4, 1.3]) {
          const s = p.s + p.dir * a; if (s < 0 || s > p.walk.len) continue;
          this.at(p.walk, s, this.pt);
          if (this.world.groundAt(this.pt.x - this.pt.dz * p.dir * o, this.pt.z + this.pt.dx * p.dir * o, this.pt.y + 0.3) - this.pt.y > 0.22) return false;
        }
        return true;
      };
      // (stay round this side of it until it's past)
      if (free(p.off)) p.byT = 0;
      else if (!p.byT || !free(p.off + p.byT)) p.byT = SIDES.find((o) => free(p.off + o * (p.off > 0 ? -1 : 1)))! * (p.off > 0 ? -1 : 1) || 0;
    }
    const d = p.byT - p.by; p.by += Math.max(-1.7 * dt, Math.min(1.7 * dt, d));
  }
  private place(p: Ped) {
    this.at(p.walk, p.s, this.pt);
    const nx = -this.pt.dz * p.dir, nz = this.pt.dx * p.dir;
    const off = p.off + p.by;
    p.x = this.pt.x + nx * off; p.y = this.pt.y; p.z = this.pt.z + nz * off;
    p.yawT = Math.atan2(this.pt.dx * p.dir, this.pt.dz * p.dir);
  }
  /** knocked flying in a room: along whatever's in the way rather than through it */
  private slide(p: Ped, dt: number, r: number) {
    const nav = p.gs!.g.nav!, dx = p.vx * dt, dz = p.vz * dt;
    if (!nav.covers(p.x + dx, p.z + dz) && !nav.covers(p.x, p.z)) { p.x += dx; p.z += dz; return; } // (out in the street)
    const now = nav.space(p.x, p.z), ok = (x: number, z: number) => { const s = nav.space(x, z); return s >= r || s > now || (now === 0 && s === 0); };
    if (ok(p.x + dx, p.z + dz)) { p.x += dx; p.z += dz; }
    else if (Math.abs(dx) > Math.abs(dz) ? ok(p.x + dx, p.z) : !ok(p.x, p.z + dz) && ok(p.x + dx, p.z)) { p.x += dx; p.vz *= 0.5; }
    else if (ok(p.x, p.z + dz)) { p.z += dz; p.vx *= 0.5; }
    else { p.vx *= 0.3; p.vz *= 0.3; }
  }
  /** turn toward the walking heading at a human rate rather than snapping at every bend */
  private steer(p: Ped, dt: number) {
    let d = p.yawT - p.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    p.yaw += d * Math.min(1, dt * 7);
  }

  /**
   * Something worth seeing happened at `at` (k 0..1, how big): people strolling or standing near
   * enough stop, turn to look and clap or throw their arms up; a quiet ripple of applause if
   * there are a few of them.
   */
  witness(at: THREE.Vector3, k: number, ses: Session) {
    const R = 13 + k * 9;
    let n = 0;
    for (const p of this.peds) {
      if (!p.active || p.role || (p.state !== 'walk' && p.state !== 'idle') || p.cheerT > 0) continue;
      const dx = p.x - at.x, dz = p.z - at.z;
      if (dx * dx + dz * dz > R * R || Math.abs(p.y - at.y) > 8) continue;
      if (this.rnd() < 0.25) continue; // not everyone looks up
      p.state = 'idle';
      p.cheerDur = p.cheerT = 2 + this.rnd() * 1.2 + k;
      p.t = Math.max(p.t, p.cheerT + 0.4);
      // hands full (a stroller, a parcel, a dog, shopping): they just turn and watch
      p.cheerHow = p.carry === 'stroller' || p.carry === 'parcel' || p.carry === 'leash' || p.carry === 'bags' ? 2 : this.rnd() < 0.35 + k * 0.3 ? 1 : 0;
      if (++n >= 14) break;
    }
    if (n >= 3) ses.sfx('clap', at, Math.min(1, 0.45 + n * 0.05 + k * 0.3));
  }

  /** somebody's had to jump for it (or duck, with nowhere to go) */
  onStartle: ((p: Ped, down: boolean) => void) | null = null;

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
    const U = this.U; U.px = px; U.pz = pz; U.vx = P.vel.x; U.vz = P.vel.z; U.fx = cam.fx; U.fz = cam.fz; U.active = active; U.dives = 0;
    for (let i = 0; i < this.peds.length; i++) if (this.peds[i].active) this.live(this.peds[i], dt, ses);
    this.draw(ses);
  }

  /** where you are and how you're going, and how many there are about: for `live` */
  private U = { px: 0.5, pz: 0.5, vx: 0.5, vz: 0.5, fx: 0.5, fz: 0.5, active: 0, dives: 0 };
  /** a moment of somebody's life */
  private live(p: Ped, dt: number, ses: Session) {
    const P = ses.player, U = this.U, px = U.px, pz = U.pz, pvx = U.vx, pvz = U.vz, ps2 = pvx * pvx + pvz * pvz;
    const rx = p.x - px, rz = p.z - pz, d = Math.hypot(rx, rz);
    if (d > this.radius + 20 && p.state === 'walk') {
      if (U.active > this.target) { p.active = false; U.active--; } else this.spawn(p, px, pz, 90, U.fx, U.fz);
      return;
    }
    p.cd -= dt;
    if (p.duck > 0) p.duck -= dt;
    // (whoever's been knocked off their round picks it up where they left it)
    if (p.role === 'passer' && p.state !== 'gather') p.act -= dt;
    // a look as you go past, and a start if it's close and fast
    {
      const near = d < 11 && Math.abs(P.pos.y - p.y) < 3 && (p.state === 'walk' || p.state === 'idle' || (p.state === 'gather' && NOTICE.has(p.role!))) && (ps2 > 9 || d < 3.2);
      let w = near ? Math.atan2(-rx, -rz) - p.yaw : 0; w = Math.atan2(Math.sin(w), Math.cos(w));
      // (not right round behind them; and some people have better things to look at)
      const to = near && Math.abs(w) < 2 && p.arch !== 'phone' && (p.act * 7.3) % 1 < 0.8 ? Math.max(-1.15, Math.min(1.15, w)) : 0;
      p.look += (to - p.look) * Math.min(1, dt * (to ? 6 : 2.5));
      if (d < 2.7 && ps2 > 20 && near && p.flinch < 0.05) { p.flinch = 1; p.flinchSide = Math.sin(w) >= 0 ? -1 : 1; }
      p.flinch = Math.max(0, p.flinch - dt * 1.5);
    }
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
      if (threat && (p.role === 'clerk' || p.role === 'leaner')) {
        // nowhere to jump: down behind the counter (or the railing)
        if (p.duck <= 0 && U.dives++ < 2 && this.rnd() < 0.5) { ses.sfx('yelp', v.set(p.x, p.y + 1.5, p.z), 0.8); this.onStartle?.(p, false); }
        p.duck = 0.9 + this.rnd() * 0.5;
      } else if (threat) {
        const sp = Math.sqrt(ps2) || 1;
        // dive sideways off the skater's line
        let side = Math.sign(pvx * rz - pvz * rx) || (this.rnd() < 0.5 ? 1 : -1);
        let dx = (-pvz / sp) * side, dz = (pvx / sp) * side;
        if (ps2 <= 25) { dx = rx / (d || 1); dz = rz / (d || 1); side = 1; }
        // (in a room: to the side with somewhere to land)
        const nav = p.gs?.g.nav;
        if (nav && ps2 > 25 && nav.space(p.x + dx * 1.4, p.z + dz * 1.4) < 0.5 && nav.space(p.x - dx * 1.4, p.z - dz * 1.4) > 0.5) { dx = -dx; dz = -dz; }
        const k = 4.2 + this.rnd() * 1.8;
        p.vx = dx * k + (pvx / sp) * 1.2; p.vz = dz * k + (pvz / sp) * 1.2; p.vy = 3.6 + this.rnd() * 1.2;
        p.yaw = Math.atan2(p.vx, p.vz);
        p.state = 'dive'; p.t = 0; p.still = 0;
        if (U.dives++ < 2 && this.rnd() < 0.6) { ses.sfx('yelp', v.set(p.x, p.y + 1.5, p.z), 0.8); this.onStartle?.(p, true); }
        return;
      }
    }
    switch (p.state) {
      case 'gather': {
        const o = this.slotPos(p, this.spos);
        const mx = o.x - p.x, mz = o.z - p.z, mv = Math.hypot(mx, mz);
        p.x = o.x; p.y = o.y; p.z = o.z; p.yawT = o.yaw;
        const roam = ROAM.has(p.role!);
        if (roam) {
          // face where they're going (ballers keep an eye on the ball)
          p.mvS += (mv / Math.max(dt, 1e-3) - p.mvS) * Math.min(1, dt * 6);
          if (mv > 0.003) p.yawT = Math.atan2(mx, mz);
          const b = p.gs!.ball;
          if (b?.shot && p.role === 'baller') p.yawT = Math.atan2(b.shot.x - p.x, b.shot.z - p.z);
          else if (b && p.role === 'baller' && b.from !== p && p.mvS < 1.6) p.yawT = Math.atan2(b.x - p.x, b.z - p.z);
        }
        if (p.role === 'bboy' || p.role === 'capo' || p.role === 'dancer') p.yaw = o.yaw; else this.steer(p, dt);
        // marchers' feet keep pace with the march
        if (mv > 0) p.phase += (mv * Math.PI) / (2 * RIG.hip * p.scale * Math.sin(p.stride));
        const st0 = p.role === 'marcher' || p.role === 'sign' ? 0 : roam ? (p.mvS > 0.25 ? 0 : 1) : 1;
        p.still += (st0 - p.still) * Math.min(1, dt * 6);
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
        this.sidestep(p, dt);
        this.place(p);
        if (p.cheerT > 0) { p.cheerT -= dt; p.yawT = Math.atan2(px - p.x, pz - p.z); }
        this.steer(p, dt);
        p.pitch *= 0.9; p.arms *= 0.9;
        break;
      }
      case 'dive': {
        p.t += dt;
        p.vy -= 16 * dt;
        const nx = p.x + p.vx * dt, nz = p.z + p.vz * dt;
        const g = this.world.groundAt(nx, nz, p.y + 0.6);
        if (p.gs?.g.nav) this.slide(p, dt, 0.42); else if (g - p.y > 0.6) { p.vx *= -0.2; p.vz *= -0.2; } else { p.x = nx; p.z = nz; }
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
        if (p.gs?.g.nav) { this.slide(p, dt, 0.42); p.y = this.world.groundAt(p.x, p.z, p.y + 0.5); }
        else if (this.world.groundAt(nx, nz, p.y + 0.6) - p.y < 0.4) { p.x = nx; p.z = nz; p.y = this.world.groundAt(p.x, p.z, p.y + 0.5); }
        p.pitch = Math.min(1.5, p.pitch + dt * 4);
        p.arms *= 0.95;
        if (p.t <= 0) { p.state = 'getup'; p.t = GETUP; }
        break;
      }
      case 'getup': {
        p.t -= dt;
        // on their hands first, a knee under them, then up
        { const k = 1 - Math.max(0, p.t) / GETUP, e = Math.max(0, Math.min(1, (k - 0.12) / 0.62)); p.pitch = 1.5 * (1 - e * e * (3 - 2 * e)); }
        p.arms *= 0.9;
        if (p.t <= 0) {
          p.state = 'return'; p.cd = 1.5; p.t = 0;
          const nav = p.gs?.g.nav; // round the furniture, not over it
          if (nav) { const o = this.slotPos(p, this.spos); p.way = nav.way(p.x, p.z, o.x, o.z, 0.42) ?? nav.way(p.x, p.z, o.x, o.z, 0.25); }
        }
        break;
      }
      case 'return': {
        if (p.role) {
          // back to their place in the group
          const o = this.slotPos(p, this.spos), w = p.way;
          let dx = o.x - p.x, dz = o.z - p.z, l = Math.hypot(dx, dz);
          if (l < 0.3 || p.t < (w ? -25 : -8)) { p.state = 'gather'; p.way = null; break; }
          if (w?.length) { dx = w[0][0] - p.x; dz = w[0][1] - p.z; l = Math.hypot(dx, dz); if (l < 0.05) { w.shift(); break; } }
          const step = Math.min(l, 1.6 * dt);
          p.x += (dx / l) * step; p.z += (dz / l) * step; p.y = this.world.groundAt(p.x, p.z, p.y + 0.5);
          p.yawT = Math.atan2(dx, dz); this.steer(p, dt);
          p.still = 0; p.phase += (1.6 * Math.PI) / (2 * RIG.hip * p.scale * Math.sin(p.stride)) * dt;
          p.t -= dt;
          break;
        }
        this.at(p.walk, p.s, this.pt);
        const tx = this.pt.x + -this.pt.dz * p.dir * (p.off + p.by), tz = this.pt.z + this.pt.dx * p.dir * (p.off + p.by);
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

  private turnAtEnd(p: Ped) {
    const n = this.onward(p.walk, p.s > p.walk.len ? 1 : 0, this.rnd);
    if (n) { p.walk = n.walk; p.s = n.s; p.dir = n.dir; } else {
      p.dir = p.dir === 1 ? -1 : 1;
      p.s = Math.max(0, Math.min(p.walk.len, p.s));
    }
  }
  /** the pavement that carries on from one end of this one, and where to start on it (null: turn back) */
  onward(w: Walk, atEnd: 0 | 1, rnd: () => number): { walk: Walk; s: number; dir: 1 | -1 } | null {
    const opts = w.ends[atEnd];
    if (!opts.length || rnd() >= 0.85) return null;
    const o = opts[Math.floor(rnd() * opts.length)];
    // enter from whichever of its ends is here
    const i = (atEnd ? w.p.length / 3 - 1 : 0) * 3, ex = w.p[i], ez = w.p[i + 2], m = o.p.length / 3;
    const d0 = Math.hypot(o.p[0] - ex, o.p[2] - ez), d1 = Math.hypot(o.p[(m - 1) * 3] - ex, o.p[(m - 1) * 3 + 2] - ez);
    return d0 <= d1 ? { walk: o, s: 0.01, dir: 1 } : { walk: o, s: o.len - 0.01, dir: -1 };
  }

  /** how many of everything have been drawn so far this frame, and what the drawing of each person needs to know */
  private D = { nNear: 0, nFar: 0, nb: 0, nBoard: 0, nCrate: 0, nDrum: 0, nRod: 0, coarse: 0, nearHair: [] as number[], farHair: [] as number[], nAug: [] as number[] };
  private wn: Record<string, number> = {};
  private wput(k: keyof Crowd['wear'], mat: THREE.Matrix4, col: THREE.Color) { const m = this.wear[k], i = this.wn[k]; if (!fits(m, i)) return; this.wn[k] = i + 1; m.setMatrixAt(i, mat); m.setColorAt(i, col); }
  /**
   * Everybody in sight. (A person at a time, each a call to `figure`: with the whole of it written out in the
   * loop, the browser kept starting over on making it fast, and never got there.)
   */
  private draw(ses: Session) {
    const D = this.D, WR = this.wear, PR = this.props, wn = this.wn, cp = ses.camera.cam.position;
    D.nNear = D.nFar = D.nb = D.nBoard = D.nCrate = D.nDrum = D.nRod = 0;
    for (const [l, m] of [[D.nearHair, this.hairMesh], [D.farHair, this.farHair], [D.nAug, this.augMesh]] as const) for (let i = 0; i < m.length; i++) l[i] = 0;
    cast.begin('crowd');
    // nobody outside the picture or too far off to make out gets drawn (they still walk about)
    this.view.look(ses.camera.cam);
    for (const k of HELD) this.heldMesh[k].count = 0;
    for (const k in WR) wn[k] = 0;
    // (a full room has a hundred people in it: only those close by need the smooth ones)
    D.coarse = this.world.rooms.length && this.world.roomAt(cp.x, cp.y, cp.z, 9) ? COARSE_IN : COARSE;
    for (let i = 0; i < this.peds.length; i++) if (this.peds[i].active) this.figure(this.peds[i], cp);
    PR.board.count = PR.pole.count = D.nBoard; PR.crate.count = D.nCrate; PR.drum.count = D.nDrum;
    this.rodMesh.count = D.nRod; uploadUsed(this.rodMesh);
    // the scenes' things, and the balls in play
    const pn: Partial<Record<PropKind, number>> = {};
    let nBall = 0;
    for (const st of this.gatherings) {
      if (!st.on) continue;
      const g = st.g, dx = g.x - cp.x, dz = g.z - cp.z;
      if (dx * dx + dz * dz > (this.drawDist + 10) ** 2) continue;
      for (const pr of g.props ?? []) {
        const m = this.sceneProps[pr.kind], i = pn[pr.kind] ?? 0;
        if (i >= m.instanceMatrix.count) continue;
        mTmp.compose(v.set(pr.x, pr.y, pr.z), q.setFromAxisAngle(UP, pr.yaw), sc.setScalar(1));
        m.setMatrixAt(i, mTmp); m.setColorAt(i, tmpC.setHex(pr.c)); pn[pr.kind] = i + 1;
      }
      const b = st.ball;
      if (b && nBall < this.ballMesh.instanceMatrix.count) {
        mTmp.compose(v.set(b.x, b.y, b.z), q.setFromAxisAngle(XA, this.time * 6), sc.setScalar(g.ball === 'basket' ? 1 : 0.95));
        this.ballMesh.setMatrixAt(nBall, mTmp); this.ballMesh.setColorAt(nBall, tmpC.setHex(g.ball === 'basket' ? 0xe8742a : 0xfaf8ff)); nBall++;
      }
    }
    for (const k of Object.keys(this.sceneProps) as PropKind[]) {
      const m = this.sceneProps[k]; m.count = pn[k] ?? 0;
      uploadUsed(m);
    }
    this.ballMesh.count = nBall; uploadUsed(this.ballMesh);
    for (const m of Object.values(PR)) uploadUsed(m);
    this.mesh.bag.count = D.nb;
    for (const [B, k] of [[this.mesh as Body, D.nNear], [this.farMesh, D.nFar]] as const) {
      B.torso.count = B.head.count = k;
      B.upperArm.count = B.forearm.count = B.hand.count = B.thigh.count = B.shin.count = B.shoe.count = k * 2;
    }
    this.hairMesh.forEach((m, i) => { m.count = D.nearHair[i]; });
    this.farHair.forEach((m, i) => { m.count = D.farHair[i]; });
    this.augMesh.forEach((m, i) => { m.count = D.nAug[i]; });
    for (const k in WR) WR[k as keyof typeof WR].count = wn[k];
    for (const k of HELD) { const m = this.heldMesh[k]; m.visible = m.count > 0; if (m.visible) uploadUsed(m); }
    for (const o of this.group.children) {
      const m = o as THREE.InstancedMesh;
      m.visible = m.count > 0; // (an empty one still costs a draw call's set-up)
    }
    for (const B of [this.mesh, this.farMesh]) for (const m of Object.values(B)) uploadUsed(m);
    for (const l of [this.hairMesh, this.farHair, this.augMesh]) for (const m of l) uploadUsed(m);
    for (const k in WR) uploadUsed(WR[k as keyof typeof WR]);
  }

  /** one of them, if they're in the picture */
  private figure(p: Ped, cp: THREE.Vector3) {
    const D = this.D, PR = this.props, T = this.time, view = this.view;
    if (!p.active || (p.gs?.g.room && !p.gs.g.room.group.visible)) return;
    const dx = p.x - cp.x, dz = p.z - cp.z;
    if (dx * dx + dz * dz > this.drawDist * this.drawDist || !view.sees(p.x, p.y + 1, p.z, p.carry === 'leash' || p.carry === 'stroller' ? 3.4 : 2)) return;
    const far = dx * dx + dz * dz + (p.y - cp.y) ** 2 > D.coarse * D.coarse;
    const M: Body = far ? this.farMesh : this.mesh, n = far ? D.nFar++ : D.nNear++;
    const rp = this.rolePose(p);
    const walking = p.state === 'walk' || p.state === 'return' || !!rp?.walk;
    const g = walking ? 1 - p.still : 0; // how much gait shows
    const ph = p.phase, sn = Math.sin(ph), cs = Math.cos(ph);
    const A = p.stride * g;
    // body: bob twice a cycle (highest over the planted leg), sway the hips, lean into the walk
    const run = p.arch === 'jogger' || !!rp?.run;
    // runners leave the ground between strides; walkers bob gently
    const bob = (run ? Math.abs(Math.cos(ph)) * 0.07 : Math.cos(2 * ph) * 0.022 * p.bounce) * g;
    const sway = sn * 0.045 * g;
    const lean = (run ? 0.16 : 0.05) * g + p.slouch;
    q.setFromAxisAngle(UP, p.yaw + (rp ? rp.spin : 0));
    // (laid out along the slope they've landed on)
    let along = 0;
    if (p.pitch > 0.5 && p.state !== 'dive') { const L = 1.5 * p.scale, gx = p.x + Math.sin(p.yaw) * L, gz = p.z + Math.cos(p.yaw) * L, r = this.world.groundAt(gx, gz, p.y + 0.5) - p.y; if (Math.abs(r) < 0.8) along = Math.atan2(r, L) * Math.min(1, p.pitch / 1.5); }
    q2.setFromAxisAngle(XA, p.pitch - along + (rp ? rp.pitch : 0));
    q.multiply(q2);
    if (rp && rp.roll) { q2.setFromAxisAngle(ZA, rp.roll); q.multiply(q2); }
    // a little unsteady on their feet
    if (p.tipsy && p.state !== 'dive' && p.state !== 'down') { q2.setFromAxisAngle(ZA, Math.sin(T * 1.3 + p.act * 7) * 0.09 + Math.sin(T * 0.47 + p.phase) * 0.05); q.multiply(q2); }
    cast.body('crowd', p.x, p.y, p.z, q, p.scale);
    const lift = Math.sin(Math.min(1, p.pitch / 1.5) * Math.PI / 2) * 0.16 + (rp ? rp.lift : 0);
    // a fallen or diving body pivots about the hips; walking keeps feet on the ground
    const upK = p.state === 'getup' ? 1 - Math.max(0, p.t) / GETUP : 0, knee1 = Math.sin(Math.min(1, upK * 1.05) * Math.PI), crouch = p.state === 'getup' ? 0.42 * knee1 * Math.max(0, 1 - p.pitch / 1.3) : 0;
    if (rp && rp.hipH >= 0) {
      // floor moves pivot about the hips: put the hips where they belong and hang the rest off them
      v.set(0, RIG.hip * p.scale, 0).applyQuaternion(q);
      mRoot.compose(v.set(p.x - v.x, p.y + rp.hipH - v.y, p.z - v.z), q, sc.setScalar(p.scale));
    } else mRoot.compose(v.set(p.x, p.y + lift + bob - crouch * p.scale, p.z), q, sc.setScalar(p.scale));
    // hips: the pelvis frame (sway and a little counter-twist)
    J[0] = 0, J[1] = RIG.hip, J[2] = 0, J[3] = 0, J[4] = sn * 0.12 * g, J[5] = sway, joint(mHip, mRoot);
    // torso and shoulders twist against the hips; lean forward
    const idle = 1 - g;
    const kind = rp ? rp.kind : p.state === 'idle' || (p.still > 0.5 && walking) ? p.idleKind : -1;
    // idle extras: weight shift, look around, phone down-look
    const shift = Math.sin(p.idleT * 0.7 + p.phase) * 0.04 * idle;
    // the torso pivots at the waist (just under the hip joints)
    // (a start: shoulders up and away from it; looking round at something brings the shoulders a bit of the way)
    const fl = p.flinch * p.flinch, turn = p.look;
    J[0] = 0, J[1] = CHEST_Y - RIG.hip, J[2] = 0, J[3] = lean + (rp ? rp.lean : 0) - fl * 0.2 + (p.state === 'getup' ? knee1 * 0.35 : 0), J[4] = -sn * 0.22 * g + (rp ? rp.twist : 0) + turn * 0.22, J[5] = -sway * 0.6 + shift + (rp ? rp.sway : 0) - p.flinchSide * fl * 0.24, joint(mChest, mHip);
    put(M.torso, n, mChest, p.shirt);
    if (p.bag) put(this.mesh.bag, D.nb++, mChest, p.arch === 'kid' || p.arch === 'tourist' ? p.propC.equals(p.shirt) ? p.pants : p.propC : p.pants);
    const fit = p.fit;
    if (fit?.coat || fit?.skirt) {
      // (lying down it's flattened under them)
      const flat = p.state === 'dive' ? 0 : Math.max(0, Math.min(1, p.pitch / 1.4)), m = flat > 0.02 ? mTmp.copy(mHip).multiply(mPart.makeScale(1, 1, 1 - 0.6 * flat)) : mHip;
      if (fit.coat) this.wput('coat', m, p.coatC); else this.wput('skirt', m, p.pants);
    }
    if (fit?.scarf) this.wput('scarf', mChest, p.scarfC);
    // head: steady while the shoulders turn; looks about, or down at a phone
    let hy = sn * 0.18 * g, hx = 0;
    if (kind === 1) hy = Math.sin(p.idleT * 0.9) * 0.9 * idle;
    if (kind === 0) hx = 0.45 * idle;
    if (p.state === 'dive' || p.state === 'down') hx = -0.4;
    else if (Math.abs(p.look) > 0.01) hy = hy * (1 - Math.min(1, Math.abs(p.look) * 2)) + p.look * 0.85;
    if (rp) { hx += rp.hx; hy += (rp.hy - hy) * rp.wh; }
    if (p.talk > 0) { hx -= p.talk * 0.2; hy += Math.sin(T * 5 + p.act) * p.talk * 0.12; } // chin up on every syllable
    if (!rp && p.state !== 'dive' && p.state !== 'down') {
      if (p.arch === 'phone') hx += 0.45 * g;                                    // eyes on the screen
      if (p.arch === 'party') hx += Math.sin(ph * 2) * 0.12 * g;                 // nodding along to something
      if (p.arch === 'tourist') { hx -= 0.18 * g; hy += Math.sin(T * 0.6 + p.act) * 0.5 * g; } // looking up at it all
      if (p.arch === 'dog') hx += 0.15 * g;                                       // keeping an eye on the dog
      if (kind === 6) { hx = -0.08 * idle; hy = 0; }                              // lining up a photo
      if (kind === 5) hx -= 0.15 * idle;
    }
    const neck = (J[0] = 0, J[1] = NECK_Y - CHEST_Y, J[2] = 0, J[3] = hx, J[4] = hy, J[5] = 0, joint(mNeck, mChest));
    put(M.head, n, neck, p.skin);
    if (p.aug >= 0 && !far && p.scale > 0.85) put(this.augMesh[p.aug], D.nAug[p.aug]++, neck, p.glow); // (not the kids)
    if (fit?.hood) this.wput('hood', neck, p.coatC);
    else put((far ? this.farHair : this.hairMesh)[p.hair], (far ? D.farHair : D.nearHair)[p.hair]++, neck, p.hairC);
    if (fit?.sunhat) this.wput('sunhat', neck, p.hatC);
    // arms: swing opposite the legs, elbows bend more on the forward swing; idle poses override
    for (const side of PAIR) {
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
      if ((!rp || p.role === 'browser' || p.role === 'passer' || p.role === 'queuer' || p.role === 'gazer' || p.role === 'kibitz') && p.state !== 'dive' && p.state !== 'down') switch (p.carry) {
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
      if (rp && rp.arms[si]) { const w = rp.wa[si]; sh += (rp.sh[si] - sh) * w; el += (rp.el[si] - el) * w; ab += (rp.ab[si] - ab) * w; }
      if (!rp && p.cheerT > 0 && p.cheerHow < 2) {
        // a bystander who saw it: claps in front of the chest, or throws both arms up
        const c = Math.min(1, p.cheerT * 2.5, (p.cheerDur - p.cheerT) * 5);
        const ts = p.cheerHow === 0 ? -1.05 : -2.7 + Math.sin(T * 9 + side * 2 + p.act) * 0.25;
        const te = p.cheerHow === 0 ? -1.15 : -0.2;
        const ta = p.cheerHow === 0 ? -0.55 + Math.abs(Math.sin(T * 14 + p.act)) * 0.38 : 0.35;
        sh += (ts - sh) * c; el += (te - el) * c; ab += (ta - ab) * c;
      }
      // hands up at a start; braced under them when they're down
      if (fl > 0.01) { sh += (-1.1 - sh) * fl; el += (-1.5 - el) * fl; ab += (0.5 - ab) * fl; }
      if (p.state === 'getup') { const b = Math.max(0, 1 - upK * 1.7); sh = sh * (1 - b) - 1.5 * b; el = el * (1 - b) - (0.15 + (1 - b) * 0.9) * b; ab += 0.12 * b; if (side === 1) { const h = knee1 * (1 - b); sh -= 0.75 * h; el -= 0.5 * h; } }
      // fling arms up when diving
      // (thrown out ahead, and once they're flat, along the ground and not into it)
      const flat = Math.max(0, Math.min(1, p.pitch / 1.4));
      sh = sh * (1 - p.arms) - (2.8 + 0.42 * flat) * p.arms + Math.sin(p.phase * 2 + side) * 0.4 * p.arms * (1 - flat);
      el = el * (1 - p.arms) - 0.3 * p.arms * (1 - flat);
      const shoulder = (J[0] = side * RIG.shoulderX, J[1] = RIG.shoulderY - CHEST_Y, J[2] = 0, J[3] = sh, J[4] = 0, J[5] = side * (ab + p.arms * 0.3), joint(mA, mChest));
      put(M.upperArm, k, shoulder, p.shirt);
      const elbow = (J[0] = 0, J[1] = -RIG.upper, J[2] = 0, J[3] = el, J[4] = 0, J[5] = 0, joint(mB, shoulder));
      if (fit?.bareArms) { this.wput('armBare', elbow, p.skin); mPart.makeScale(0, 0, 0); put(M.forearm, k, mPart, p.shirt); }
      else put(M.forearm, k, elbow, p.shirt);
      put(M.hand, k, (J[0] = 0, J[1] = -RIG.fore, J[2] = 0, J[3] = 0, J[4] = 0, J[5] = 0, joint(mC, elbow)), p.handC);
      if (side === 1) this.handR.setFromMatrixPosition(mC); else this.handL.setFromMatrixPosition(mC);
    }
    // legs: thigh swings, knee lifts through the swing, the foot stays flat and rolls off the toe
    for (const side of PAIR) {
      const k = n * 2 + (side === 1 ? 0 : 1);
      const s1 = side === 1 ? sn : -sn, c1 = side === 1 ? cs : -cs;   // s1 > 0: leg ahead; c1 > 0: leg swinging forward
      let th = -s1 * A;                                               // thigh (negative rx = forward)
      let kn = (0.08 + 0.95 * Math.pow(Math.max(0, c1), 1.6) * (A / 0.4)) * g * (run ? 1.7 : 1);
      let an = -(th + kn) * 0.85 + (c1 < 0 && s1 < 0 ? 0.25 * -s1 * g : 0);
      if (idle > 0.5 && kind >= 0) { th = side * shift * 1.5; kn = 0.04 + (side === 1 ? Math.max(0, shift) : Math.max(0, -shift)) * 3; an = -(th + kn); }
      if (p.state === 'dive') { th = (side === 1 ? 0.3 : -0.55) + Math.sin(p.phase + side) * 0.28; kn = side === 1 ? 0.35 : 1.15; an = 0.4; }
      // sprawled, one knee drawn up
      if (p.state === 'down') { th = side === 1 ? 0.06 : 0.02; kn = side === 1 ? 0.1 : 0.75; an = 0.5; }
      if (p.state === 'getup') { const lead = side === 1 ? 1 : 0.35, was = side === 1 ? 0.06 : 0.02, z = Math.max(0, 1 - upK * 3); th = -1.45 * knee1 * lead + was * z + (side === 1 ? 0 : 0.35 * knee1); kn = (side === 1 ? 1.75 : 1.5) * knee1 + (side === 1 ? 0.12 : 1) * z; an = -(th + kn) * 0.8; }
      const li = side === 1 ? 0 : 1;
      if (rp && rp.legs) { th += (rp.th[li] - th) * rp.wl; kn += (rp.kn[li] - kn) * rp.wl; an += (-(th + kn) * 0.85 - an) * rp.wl; }
      const hip = (J[0] = side * 0.1, J[1] = 0, J[2] = 0, J[3] = th, J[4] = 0, J[5] = side * (0.03 + (rp ? rp.la[li] : 0)), joint(mA, mHip));
      put(M.thigh, k, hip, fit?.skirt ? p.skin : p.pants);
      const knee = (J[0] = 0, J[1] = -RIG.thigh, J[2] = 0, J[3] = kn, J[4] = rp ? rp.kt[li] * side : 0, J[5] = 0, joint(mB, hip));
      if (fit?.bareLegs) { this.wput('shinBare', knee, p.skin); mPart.makeScale(0, 0, 0); put(M.shin, k, mPart, p.pants); }
      else put(M.shin, k, knee, p.pants);
      put(M.shoe, k, (J[0] = 0, J[1] = -RIG.shin, J[2] = 0, J[3] = an, J[4] = 0, J[5] = 0, joint(mC, knee)), p.shoe);
    }
    if (rp && !far) this.hold(p, rp, neck);
    // what they're carrying
    if ((!rp || p.role === 'diner' || p.role === 'browser' || p.role === 'passer' || p.role === 'queuer' || p.role === 'gazer' || p.role === 'kibitz') && p.carry !== 'none' && p.state !== 'dive' && p.state !== 'down') {
      const yq = q.setFromAxisAngle(UP, p.yaw), fx2 = Math.sin(p.yaw), fz2 = Math.cos(p.yaw);
      const H = this.handR, Hl = this.handL;
      switch (p.carry) {
        case 'cane': {
          const gy = p.y, len = Math.max(0.3, H.y - gy);
          mTmp.compose(v.copy(H), yq, sc.set(1, len, 1)); this.wput('cane', mTmp, p.propC);
          break;
        }
        case 'case': mTmp.compose(v.copy(H), yq, sc.setScalar(1)); this.wput('case', mTmp, p.propC); break;
        case 'cup': mTmp.compose(v.copy(H), yq, sc.setScalar(1)); this.wput('cup', mTmp, p.propC); break;
        case 'phone': mTmp.compose(v.copy(Hl), q2.setFromEuler(e.set(-0.7, p.yaw, 0, 'YXZ')), sc.setScalar(1)); this.wput('phone', mTmp, p.propC); break;
        case 'camera': mTmp.compose(v.copy(H).lerp(Hl, 0.5), yq, sc.setScalar(1)); this.wput('camera', mTmp, p.propC); break;
        case 'parcel': mTmp.compose(v.copy(H).lerp(Hl, 0.5).add(tmpV.set(0, 0.1, 0)), yq, sc.setScalar(1)); this.wput('parcel', mTmp, p.propC); break;
        case 'bags': mTmp.compose(v.copy(H), yq, sc.setScalar(1)); this.wput('shopbag', mTmp, p.propC); mTmp.compose(v.copy(Hl), yq, sc.setScalar(1)); this.wput('shopbag', mTmp, p.propC); break;
        case 'stroller': {
          const bx = (H.x + Hl.x) / 2 - fx2 * 0.02, bz = (H.z + Hl.z) / 2 - fz2 * 0.02;
          mTmp.compose(v.set(bx, this.world.groundAt(bx, bz, p.y + 0.5), bz), yq, sc.setScalar(1)); this.wput('stroller', mTmp, p.propC);
          break;
        }
        case 'leash': {
          // the dog trots ahead and a little off to one side, on its own quick little gait
          const off = Math.sin(T * 0.4 + p.act) * 0.5;
          const dxp = p.x + fx2 * 1.7 + fz2 * (0.45 + off), dzp = p.z + fz2 * 1.7 - fx2 * (0.45 + off);
          const dyp = this.world.groundAt(dxp, dzp, p.y + 0.5) + Math.abs(Math.sin(p.phase * 2.2)) * 0.04 * g;
          q2.setFromAxisAngle(UP, p.yaw + Math.sin(T * 1.1 + p.act) * 0.25);
          mTmp.compose(v.set(dxp, dyp, dzp), q2, sc.setScalar(p.scaleDog)); this.wput('dog', mTmp, p.petC);
          // the lead: hand to collar
          tmpV.set(dxp + fx2 * 0.18 * p.scaleDog, dyp + 0.42 * p.scaleDog, dzp + fz2 * 0.18 * p.scaleDog).sub(H);
          const L = tmpV.length();
          q2.setFromUnitVectors(UP, tmpV.normalize());
          mTmp.compose(v.copy(H), q2, sc.set(1, L, 1)); this.wput('leash', mTmp, p.propC);
          break;
        }
      }
    }
    // props that go with the part
    if (rp && p.role === 'sign') {
      q.setFromAxisAngle(UP, p.yaw); q2.setFromAxisAngle(ZA, Math.sin(this.time * 2.6 + p.act) * 0.07); q.multiply(q2);
      mTmp.compose(v.set(p.x + Math.sin(p.yaw) * 0.12, p.y + 2.62 * p.scale + lift, p.z + Math.cos(p.yaw) * 0.12), q, sc.setScalar(1));
      PR.board.setMatrixAt(D.nBoard, mTmp); PR.pole.setMatrixAt(D.nBoard, mTmp); D.nBoard++;
    }
    if (rp && p.role === 'angler') {
      // the rod: up and out over the water, whipped back over the head on the cast
      const c = ((p.gs!.t + p.act) % 14) / 1.2;
      const tilt = c < 1 ? 0.95 - Math.sin(c * Math.PI) * 1.6 : 0.95 + Math.sin(T * 0.7 + p.act) * 0.04;
      q2.setFromEuler(e.set(tilt, p.yaw, 0, 'YXZ'));
      mTmp.compose(v.copy(this.handR), q2, sc.set(1, 2.8, 1));
      if (D.nRod < this.rodMesh.instanceMatrix.count) this.rodMesh.setMatrixAt(D.nRod++, mTmp);
    }
    if (p.role === 'speaker' && p.gs) {
      const sl = p.slot!;
      mTmp.compose(v.set(sl.x, p.gs.g.y, sl.z), q.setFromAxisAngle(UP, sl.yaw), sc.setScalar(1));
      PR.crate.setMatrixAt(D.nCrate++, mTmp);
    }
    if (p.role === 'drummer' && p.gs) {
      mTmp.compose(v.set(p.x + Math.sin(p.yaw) * 0.42, p.y, p.z + Math.cos(p.yaw) * 0.42), q.setFromAxisAngle(UP, p.yaw), sc.setScalar(1));
      PR.drum.setMatrixAt(D.nDrum, mTmp); PR.drum.setColorAt(D.nDrum, tmpC.setHex(DRUMS[D.nDrum % DRUMS.length])); D.nDrum++;
    }
  }

  private view = new View();
  private handR = new THREE.Vector3(); private handL = new THREE.Vector3();
  get activeCount() { return this.peds.filter((p) => p.active).length; }
}

/** the everyday scenes' things, each at its own origin on the ground (painted parts take the instance colour) */
function scenePropParts(): Record<PropKind, THREE.BufferGeometry> {
  const W = 0xffffff, cyl = (rt: number, rb: number, h: number, y: number, seg = 10) => new THREE.CylinderGeometry(rt, rb, h, seg).translate(0, y, 0);
  const metal = 0x3a3a44;
  const checker: { g: THREE.BufferGeometry; c: number; paint: boolean }[] = [];
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) checker.push({ g: box(0.06, 0.012, 0.06, (i - 3.5) * 0.06, 0.746, (j - 3.5) * 0.06), c: (i + j) % 2 ? 0x2a2018 : 0xf2ead8, paint: false });
  const goods: { g: THREE.BufferGeometry; c: number; paint: boolean }[] = [];
  const GC = [0xff5a3c, 0xffd24a, 0x7fd85a, 0xff8a3c, 0xd8323c, 0xf2e0b0, 0x8a5a3a, 0x5a8a3a];
  for (let i = 0; i < 10; i++) goods.push({ g: box(0.26, 0.1 + (i % 3) * 0.04, 0.24, -0.75 + (i % 5) * 0.37, 0.93, i < 5 ? -0.17 : 0.17), c: GC[i % GC.length], paint: false });
  return {
    blanket: bake([
      { g: box(1.9, 0.02, 1.5, 0, 0.01, 0), c: W },
      ...[-0.5, 0, 0.5].map((z) => ({ g: box(1.92, 0.022, 0.16, 0, 0.011, z), c: 0xfaf8ff, paint: false })),
      ...[-0.6, 0, 0.6].map((x) => ({ g: box(0.16, 0.023, 1.52, x, 0.011, 0), c: 0xfaf8ff, paint: false })),
    ]),
    basket: bake([
      { g: box(0.42, 0.24, 0.3, 0, 0.12, 0), c: 0xb07a40, paint: false },
      { g: box(0.36, 0.02, 0.26, 0, 0.245, 0), c: 0xd8323c, paint: false },
      { g: box(0.03, 0.16, 0.03, -0.17, 0.32, 0), c: 0x8a5a2a, paint: false }, { g: box(0.03, 0.16, 0.03, 0.17, 0.32, 0), c: 0x8a5a2a, paint: false },
      { g: box(0.37, 0.03, 0.03, 0, 0.4, 0), c: 0x8a5a2a, paint: false },
    ]),
    towel: bake([
      { g: box(0.85, 0.015, 1.85, 0, 0.008, 0), c: W },
      { g: box(0.86, 0.017, 0.18, 0, 0.009, 0.62), c: 0xfaf8ff, paint: false }, { g: box(0.86, 0.017, 0.18, 0, 0.009, -0.62), c: 0xfaf8ff, paint: false },
    ]),
    parasol: bake([
      { g: cyl(0.022, 0.022, 2.3, 1.15, 6), c: 0xe8e8e8, paint: false },
      { g: new THREE.ConeGeometry(1.15, 0.38, 12).translate(0, 2.2, 0), c: W },
      { g: cyl(1.15, 1.15, 0.04, 2.0, 12), c: 0xfaf8ff, paint: false },
    ]),
    cooler: bake([{ g: box(0.52, 0.34, 0.34, 0, 0.17, 0), c: W }, { g: box(0.54, 0.06, 0.36, 0, 0.36, 0), c: 0xfaf8ff, paint: false }]),
    table: bake([
      { g: cyl(0.42, 0.42, 0.035, 0.74, 14), c: 0xe8e4dc, paint: false },
      { g: cyl(0.03, 0.03, 0.72, 0.36, 6), c: metal, paint: false },
      { g: cyl(0.24, 0.24, 0.03, 0.015, 10), c: metal, paint: false },
    ]),
    stool: bake([
      { g: cyl(0.2, 0.2, 0.05, 0.46, 10), c: W },
      ...[0, 1, 2, 3].map((i) => ({ g: box(0.03, 0.45, 0.03, Math.cos(i * Math.PI / 2 + 0.78) * 0.13, 0.22, Math.sin(i * Math.PI / 2 + 0.78) * 0.13), c: metal, paint: false })),
    ]),
    mat: bake([{ g: box(0.62, 0.012, 1.8, 0, 0.006, 0), c: W }]),
    chess: bake([
      { g: box(0.8, 0.04, 0.8, 0, 0.72, 0), c: 0xb89a70, paint: false },
      ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => ({ g: box(0.05, 0.7, 0.05, a * 0.33, 0.35, b * 0.33), c: 0x6a4a30, paint: false })),
      ...checker,
      // a few pieces left on the board
      ...[[-0.15, 0.09, 0], [0.03, -0.09, 1], [0.09, 0.15, 0], [-0.03, -0.15, 1], [0.15, 0.03, 1], [-0.09, 0.03, 0]].map(([x, z, k]) => ({ g: cyl(0.016, 0.02, 0.06, 0.78, 6).translate(x, 0, z), c: k ? 0x1c1414 : 0xfaf4e0, paint: false })),
    ]),
    toy: bake([{ g: new THREE.SphereGeometry(0.14, 10, 8).translate(0, 0.14, 0), c: W }]),
    stall: bake([
      { g: box(1.9, 0.06, 0.9, 0, 0.84, 0), c: 0xc8a070, paint: false },
      ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => ({ g: box(0.06, 2.2, 0.06, a * 0.92, 1.1, b * 0.42), c: 0x6a5a4a, paint: false })),
      { g: box(2.1, 0.05, 1.25, 0, 0, 0).rotateX(0.12).translate(0, 2.2, 0.05), c: W },
      { g: box(2.1, 0.3, 0.02, 0, 2.0, 0.6), c: W },
      ...goods,
    ]),
    bucket: bake([{ g: cyl(0.15, 0.12, 0.26, 0.13, 10), c: W }, { g: cyl(0.135, 0.135, 0.01, 0.25, 10), c: 0x5a7a8a, paint: false }]),
  };
}
