import * as THREE from 'three';
import { PHYS, STYLE, TUNE } from '../config';
import { clamp, damp, dampAngle, hLen, wrapAngle } from '../core/math';
import { GrindTricks } from './grindtricks';
import { GroundTricks } from './groundtricks';
import { Climber, type Hold } from './climber';
import { Blades, bladesAt, CLIMB, CLIMB_MAX, EDGE, HOP, ledge, letGo, SWAP, WALK } from './onfoot';
import { Rail, WallSeg, type Updraft, type World } from '../world/collision';
import { Booster } from './booster';
import { clearance } from './contact';
import { CharacterModel, Look } from './character';
import type { AnimInput, GrindStyle } from './anim';
import { SkateCtx, Intent, emptyIntent } from './types';
import { DEFAULT_STYLE, chooseTrick, trickById, type TrickStyle, type AirPose } from './tricks';
import { blobShadowMaterial } from '../render/fx';
import { toon } from '../render/toon';
import { disposeTree } from '../render/dispose';
import { SURFACE_FEEL } from '../world/surfaces';
import type { SurfaceClass } from '../geo/mapdata';

// The skater from Tokyo Sky Riot, off the court: same skating, grinding, wall rides, vert airs and
// trick system, minus the ball. Walls can run at any angle (building facades), ground queries know
// how high the feet are (so bridges can be skated over and under), and there's water to fall into.

export interface SkaterDef { name: string; look: Look; tricks?: TrickStyle }
export type SkaterState = 'skate' | 'air' | 'grind' | 'wall' | 'climb' | 'stun';

const UP = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const n2 = new THREE.Vector2();
const tmp3 = new THREE.Vector3();
/** this far under the top of something is inside it, not a step below it */
const BURIED = 1.6;
/** a wall round the edge of a roof is no higher than this */
const PARAPET = 1.3;
const buried = (w: World, x: number, y: number, z: number) => w.groundAt(x, z, y + 0.3) - y > BURIED;
/** at least this level to do a trick on the ground */
const LEVEL = 0.75;
const climbM = new THREE.Matrix4();
const climbQ = new THREE.Quaternion();


/** half the narrowest gap a skater fits through (m) */
const TIGHT = 0.6;

/** where the head is, above the feet: decks overhead stop it (crouched, on the ground) */
const HEAD = 1.6, HEAD_LOW = 1.25;

export class Skater {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  readonly normal = new THREE.Vector3(0, 1, 0);
  facing = 0;
  /** standing on something that moves (carry.ts); and the speed it lent you when you jumped off it */
  carried = false;
  readonly lent = new THREE.Vector3();
  state: SkaterState = 'skate';
  grounded = true;
  intent: Intent = emptyIntent();
  model: CharacterModel;
  shadow: THREE.Mesh;
  /** how much of a real shadow they throw (sunlight.ts): the disc under them is then only there in the air, to land by */
  sunK = 0;

  boost = 0.6;
  airTime = 0;
  coyote = 0;
  stun = 0;
  jumpBuffer = 0;
  lastLand = 0;
  wallBonk = 0;
  /** where the body was at the start of the physics step (rails test which side it came from) */
  private prevX = 0; private prevZ = 0;
  /** last place with solid footing (for respawning out of water) */
  readonly safe = new THREE.Vector3();
  private safeT = 0;
  /** time spent steering without getting anywhere, and where that started */
  private stuckT = 0;
  private readonly stuckAt = new THREE.Vector3();

  rail: Rail | null = null;
  railS = 0;
  railSign = 1;
  railSpeed = 0;
  railCd = 0;
  lastRail: Rail | null = null;
  grindTime = 0;

  spin = 0;
  spinTarget = 0;
  flip = 0;
  vertAir = false;
  airTricks: string[] = [];
  combo = { names: [] as string[], points: 0, timer: 0, active: false };

  anim: AnimInput = {
    state: 'skate', speed: 0, push: 0, boost: false, brake: false, lean: 0, velY: 0, grounded: true, shootCharge: -1, hasBall: false,
    spinning: false, vert: false, grab: 'mute', grindStyle: 'frontside', grindSide: 1, dunkName: '', dunkU: 1, hangT: 0, lookYaw: 0, spin: 0, flip: 0,
  };
  braking = false;
  /** stopped with feet planted: holds still on a slope until the stick moves */
  parked = false;
  /** after braking to a halt against the stick, a moment's pause before it pulls the other way */
  private stopHold = 0;
  private brakeDir = 0;
  pushing = 0;
  grab: AirPose = 'mute';
  flipTarget = 0;
  roll = 0;
  rollTarget = 0;
  private rotRate = 15;
  private posing = false;
  private airTrickIds: string[] = [];
  private airTrickPts = 0;
  private recentTricks: string[] = [];
  private leftRailAt = -99;
  get style() { return this.def.tricks ?? DEFAULT_STYLE; }
  private clearRot() { this.spin = this.spinTarget = 0; this.flip = this.flipTarget = 0; this.roll = this.rollTarget = 0; this.posing = false; }
  private get rotLeft() { return Math.max(Math.abs(this.spinTarget - this.spin), Math.abs(this.flipTarget - this.flip), Math.abs(this.rollTarget - this.roll)); }
  private airLeft(ctx: SkateCtx) {
    const g = PHYS.gravity, h = Math.max(0, this.pos.y - ctx.world.groundAt(this.pos.x, this.pos.z, this.pos.y)), vy = this.vel.y;
    return (vy + Math.sqrt(Math.max(0, vy * vy + 2 * g * h))) / g;
  }
  grindStyle: GrindStyle = 'frontside';
  private rails = new GrindTricks();
  grindSide = 1;
  wall: WallSeg | null = null;
  wallSide = 1;
  wallCd = 0;
  wallTime = 0;
  /** MAG traction: seconds left (0 = off). Walls and steep slopes hold the wheels while it runs */
  mag = 0;
  /** climbing a wall face: speed along it and up it */
  private climbUp = 0;
  private climbAlong = 0;
  private climbCd = 0;
  /** the way the body faces on the wall (for the model), smoothed */
  private readonly climbFwd = new THREE.Vector3(0, 1, 0);
  /** out of the blades (onfoot.ts); and while that's changing, how many seconds are left of it */
  foot = false;
  /** painting a piece (graffiti.ts says how) */
  paint: AnimInput['paint'] = null;
  swapT = 0;
  private blades: Blades | null = null;
  private bladesWere = 'boots';
  /** on foot: the height you last stood at, that five storeys are counted from */
  private climbFrom = 0;
  private readonly climber = new Climber();
  private readonly hold: Hold = { top: 0, foot: 0, across: 0, up: 0, spent: 0 };
  /** how long you've been pushing on up with nothing left in your arms, seconds; and told each time it starts */
  armsSpent = 0; onSpent: (() => void) | null = null;
  /** on foot, on a wall that goes up further than your arms do: how high your soles can get on it */
  get limit(): { wall: WallSeg; y: number } | null { const y = this.climbFrom + CLIMB_MAX, w = this.wall; return this.foot && this.state === 'climb' && !this.lip && w && w.name !== 'ladder' && w.top > y + 0.3 ? { wall: w, y } : null; }
  private pressed = 0; private pressAt = -1; private stride = 0;
  /** what's left in your arms, 0..1 */
  get reach() { const w = this.wall; return this.state === 'climb' && w && w.name !== 'ladder' ? clamp(1 - (this.pos.y - this.climbFrom) / (this.lip ? w.top - this.climbFrom : CLIMB_MAX), 0, 1) : 1; }
  /** the top of what you're on is a little further than your arms take you, and it's a roof: you'll make it */
  private lip = false;
  private overEdge(world: World, w: WallSeg) {
    const more = w.top - this.climbFrom - CLIMB_MAX, low = w.name === 'ledge';
    // (a low wall round a roof is one more pull, from the top of the last)
    if (!this.foot || w.name === 'ladder' || more <= 0 || more > EDGE + (low ? PARAPET : 0)) return false;
    // (and not the foot of something taller, set back a hand's width or not at all)
    const a = clamp(w.along(this.pos), 0, w.len), x = w.ax + w.dx * a - w.nx * 0.5, z = w.az + w.dz * a - w.nz * 0.5;
    return world.groundAt(x, z, w.top + 0.3) - w.top < PARAPET;
  }
  /** anything there is to hold on to can be climbed: MAG's on, there's a ladder about, or you're on foot */
  private grips(ctx: SkateCtx) { return this.foot || this.mag > 0 || ctx.world.ladders > 0; }

  /** take the blades off, or put them on again: only standing on something (it takes a second) */
  toggleFoot(ctx: SkateCtx): boolean {
    if (this.swapT > 0 || !this.grounded || this.state !== 'skate' || this.stun > 0 || this.towed) return false;
    this.bankCombo(ctx); this.ground.stop(); this.mag = 0; this.boosting = false;
    this.foot = !this.foot; this.swapT = SWAP;
    this.blades ??= new Blades(this.def.look);
    this.spareBoots();
    ctx.sfx('stroke', this.pos, 0.6);
    return true;
  }
  /** there already, blades on the belt (the same square again, on the full map) */
  startOnFoot() {
    this.foot = true; this.bladesWere = 'belt'; this.blades ??= new Blades(this.def.look);
    this.changeBoots();
  }
  /** partway through: stood still, boots changed on the way */
  private changing(dt: number, ctx: SkateCtx) {
    const it = this.intent;
    // (knocked over in the middle of it: they're off, or on, and that's that)
    this.swapT = this.stun > 0 ? 0 : Math.max(0, this.swapT - dt);
    it.moveX = it.moveZ = 0; it.jump = it.jumpPressed = it.boost = it.trick = it.trickPressed = false;
    this.jumpBuffer = 0;
    if (this.grounded) { const k = Math.exp(-7 * dt); this.vel.x *= k; this.vel.z *= k; }
    const q = bladesAt(this.foot, 1 - this.swapT / SWAP);
    if (q.at === this.bladesWere) return;
    this.bladesWere = q.at;
    if (!!this.model.look.onFoot === q.boots) this.changeBoots(); else this.blades?.put(this.model, q.at);
    ctx.sfx(q.at === 'hands' ? 'unclip' : 'clip', this.pos);
  }

  /** what's left of the power-up's show spin, radians */
  private flourish = 0;
  /** a trick on the ground: a leg up, backwards, a dance */
  readonly ground = new GroundTricks();
  /** being pulled along by a car (powers.ts) */
  towed = false;
  /** how far round you've turned to skate backwards (0..π, either way) */
  private back = 0;
  padCd = 0;
  private prevYaw = 0;
  boosting = false;
  /** the thrusters on the boots that do the boosting */
  readonly booster = new Booster();
  /** boost ran dry: winded until it has refilled a little (no boosting meanwhile) */
  exhausted = false;
  /** 0..1, eased: how winded the skater looks */
  tired = 0;
  /** whether jump in the air opens the glider (power-up trade-ins: only once it's traded for) */
  canGlide = true;
  /**
   * power-ups (trade-ins): asked as a jump leaves the ground, a rail or a wall; returns what the
   * jump's speed is multiplied by (SUPER JUMP doubles the height: sqrt 2). Null: plain jumps
   */
  jumpScale: ((from: 'ground' | 'rail' | 'wall') => number) | null = null;
  /** a hang glider, opened with jump while airborne high enough */
  gliding = false;
  /** seconds glided this flight (for tests and the HUD) */
  glideT = 0;
  /** the rising air the glider is in */
  updraft: Updraft | null = null;
  private glideBank = 0;
  private glideOpen = 0;
  readonly glider = makeGlider();
  private sndBoost = false; private sndBrake = false; private sndStrokes = 0;
  private sndSkidCd = 0; private sndBoostCd = 0; private sndBoostT = 0; private sndBrakeT = 0;

  constructor(public def: SkaterDef) {
    this.model = new CharacterModel(def.look);
    this.booster.attach(this.model);
    this.booster.off = this.pos;
    this.model.animator.style = def.tricks ?? DEFAULT_STYLE;
    const sg = new THREE.PlaneGeometry(1.5, 1.5);
    sg.rotateX(-Math.PI / 2);
    this.shadow = new THREE.Mesh(sg, blobShadowMaterial(0.6));
    this.shadow.renderOrder = 1;
    this.glider.visible = false;
    this.model.root.add(this.glider);
  }

  /**
   * Dress the skater differently (flair put on or taken off): a new model in the old one's place,
   * keeping its pose, animation style and whatever rides on it (the glider, a ladder, the MAG aura).
   */
  setLook(look: Look) {
    const old = this.model, boots = this.bladesWere === 'boots';
    this.booster.detach(); this.dropSpare();
    if (look.wheel !== this.def.look.wheel && this.blades) { this.blades.dispose(); this.blades = new Blades(look); }
    this.def = { ...this.def, look };
    this.adopt(new CharacterModel(boots ? look : { ...look, onFoot: true }));
    disposeTree(old.root);
    if (boots) this.booster.attach(this.model);
  }
  /** the model you're not in: with the blades off, or on */
  private spare: CharacterModel | null = null;
  /** have the other pair of boots ready, so that changing into them takes no time (it's a whole model to build) */
  spareBoots() {
    if (this.spare) return;
    const on = !!this.model.look.onFoot, look = this.def.look;
    this.spare = new CharacterModel(on ? look : { ...look, onFoot: true });
    if (on) this.booster.attach(this.spare);
  }
  private dropSpare() { if (this.spare) disposeTree(this.spare.root); this.spare = null; }
  private changeBoots() {
    this.spareBoots();
    const was = this.model;
    this.adopt(this.spare!);
    this.spare = was;
    // (the jets go with the skates)
    this.booster.away = !!this.model.look.onFoot;
  }
  dispose() { this.booster.detach(); this.dropSpare(); this.blades?.dispose(); }
  /** another model in this one's place, in the pose it's in and carrying what it carries */
  private adopt(m: CharacterModel) {
    const old = this.model;
    for (const b of this.blades?.pair ?? []) b.removeFromParent();
    m.animator.style = old.animator.style;
    m.animator.dances = old.animator.dances;
    m.animator.carryOn(old.animator);
    m.root.position.copy(old.root.position);
    m.root.quaternion.copy(old.root.quaternion);
    m.root.visible = old.root.visible;
    for (const c of old.root.children.slice()) if (c !== old.body) m.root.add(c);
    // the pose it was in (a paused swap shows at once, before the animator runs again)
    for (const k of ['body', 'torso', 'head', 'armL', 'armR', 'foreL', 'foreR', 'handL', 'handR', 'legL', 'legR', 'shinL', 'shinR', 'footL', 'footR'] as const) {
      m[k].position.copy(old[k].position); m[k].quaternion.copy(old[k].quaternion); m[k].scale.copy(old[k].scale);
    }
    old.root.parent?.add(m.root);
    old.root.removeFromParent();
    this.model = m;
    this.blades?.put(m, this.bladesWere as 'boots' | 'hands' | 'belt');
  }

  /** how high above whatever is below (for the glider: it needs room to open) */
  heightAbove(ctx: SkateCtx) { return this.pos.y - ctx.world.groundAt(this.pos.x, this.pos.z, this.pos.y); }

  private setGlide(on: boolean, ctx: SkateCtx) {
    if (on === this.gliding) return;
    this.gliding = on; this.updraft = null;
    if (on) { this.glideT = 0; this.airTricks.push('GLIDE'); ctx.sfx('boost', this.pos, 0.5); }
    else ctx.sfx('stroke', this.pos, 0.6);
  }

  get name() { return this.def.name; }
  get airborne() { return this.state === 'air' || this.state === 'wall'; }

  spawn(p: THREE.Vector3, facing: number) {
    this.pos.copy(p);
    this.vel.set(0, 0, 0);
    this.facing = facing;
    this.state = 'skate';
    this.grounded = true;
    this.rail = null;
    this.wall = null;
    this.stun = 0;
    this.ground.stop(); this.back = 0;
    this.safe.copy(p);
    this.clearRot();
    this.combo = { names: [], points: 0, timer: 0, active: false };
  }

  /** on a bank sloping into the water: you'd slide straight back in from here */
  private slippery(w: SkateCtx['world']) {
    if (this.normal.y > 0.93) return false;
    const { x, y, z } = this.pos;
    return [[3, 0], [-3, 0], [0, 3], [0, -3]].some(([dx, dz]) => w.inWater(x + dx, z + dz, Math.min(y, w.groundAt(x + dx, z + dz, y))));
  }

  /** in the water: everything stops till you're fished out */
  dunk() {
    if (this.gliding) this.gliding = false; this.updraft = null;
    this.rail = null; this.wall = null;
    this.state = 'air'; this.grounded = false; this.stun = 0;
    this.vel.set(0, 0, 0);
    this.boosting = false;
    this.clearRot();
    this.combo = { names: [], points: 0, timer: 0, active: false };
  }

  /** Teleport onto open ground near (x, z): the nearest spot that isn't inside solid geometry. */
  placeNear(ctx: SkateCtx, x: number, z: number, maxY = Infinity) {
    const w = ctx.world;
    const ok = (px: number, pz: number) => Math.abs(px) < w.half - 0.5 && Math.abs(pz) < w.half - 0.5 && w.groundAt(px, pz, maxY) <= maxY && !w.inWater(px, pz, w.groundAt(px, pz, maxY)) && (maxY < Infinity || isNaN(w.waterAt(px, pz)));
    let fx = x, fz = z;
    if (!ok(x, z)) {
      search: for (const r of [0.5, 0.9, 1.4, 2, 2.8, 3.8, 5, 6.5, 8.5, 12, 16, 24, 32]) {
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
          if (ok(px, pz)) { fx = px; fz = pz; break search; }
        }
      }
    }
    this.pos.set(fx, w.groundAt(fx, fz, maxY), fz);
    this.vel.set(this.vel.x * 0.3, 0, this.vel.z * 0.3);
    this.grounded = true;
    if (this.state === 'air' || this.state === 'skate') this.state = 'skate';
    w.normalAt(fx, fz, this.normal, this.pos.y);
  }

  /**
   * Walls close on two opposite sides: a slot between buildings (or a notch in one) too narrow for a
   * body. The height field sees the skater as a point, so without this they could roll into one and
   * get wedged, pushed from both sides at once.
   */
  tight(w: SkateCtx['world'], x: number, z: number, y: number) {
    const R = TIGHT;
    const solid = (sx: number, sz: number) => w.groundAt(sx, sz, y) - y > PHYS.stepHeight && !w.surfaceAt(sx, sz, y)?.vert;
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI, dx = Math.cos(a) * R, dz = Math.sin(a) * R;
      if (solid(x + dx, z + dz) && solid(x - dx, z - dz)) return true;
    }
    return false;
  }

  /** the surface class under the wheels this frame (0 = unknown or not on the ground) */
  rough: SurfaceClass = 0;

  /**
   * The edge of the square is a wall of ground 80 m high: a shove off a wall or a rail near it could
   * leave the skater just past it, and the way back up onto solid ground was on top of that wall.
   */
  private keepInside(w: World) {
    const m = w.half - 0.3, p = this.pos, v = this.vel;
    if (Math.abs(p.x) <= m && Math.abs(p.z) <= m) return;
    // (down one of the ways out there are sides, and an end)
    const g = w.gates.length ? w.gateAt(p.x, p.z, 3) : null;
    if (g) {
      const ux = -g.nz, uz = g.nx, d = (p.x - g.x) * g.nx + (p.z - g.z) * g.nz, u = (p.x - g.x) * ux + (p.z - g.z) * uz, lim = g.hw - 0.4;
      if (d > 1.2 || Math.abs(u) < g.hw) {
        if (Math.abs(u) > lim) { const k = Math.sign(u) * lim - u, vu = v.x * ux + v.z * uz; p.x += ux * k; p.z += uz * k; if (vu * u > 0) { v.x -= ux * vu; v.z -= uz * vu; } }
        if (d > g.len - 0.6) { const vd = v.x * g.nx + v.z * g.nz; p.x -= g.nx * (d - g.len + 0.6); p.z -= g.nz * (d - g.len + 0.6); if (vd > 0) { v.x -= g.nx * vd; v.z -= g.nz * vd; } }
        return;
      }
    }
    if (Math.abs(p.x) > m) { if (p.x * v.x > 0) v.x = 0; p.x = Math.sign(p.x) * m; }
    if (Math.abs(p.z) > m) { if (p.z * v.z > 0) v.z = 0; p.z = Math.sign(p.z) * m; }
  }

  private unstick(ctx: SkateCtx) {
    if (this.state === 'grind' || this.state === 'wall' || this.state === 'climb') return;
    const w = ctx.world, p = this.pos;
    const inside = w.within(p.x, p.z);
    if (inside && w.groundAt(p.x, p.z, p.y) - p.y <= PHYS.stepHeight + 0.05) {
      if (!this.tight(w, p.x, p.z, p.y)) return;
      // wedged in a gap: out to the nearest spot with room, keeping the speed along the way out
      // (on this side of any wall, if there is one)
      const open = (px: number, pz: number, r: number) => { for (let k = 1, n = Math.ceil(r / 0.25); k < n; k++) if (w.groundAt(p.x + ((px - p.x) * k) / n, p.z + ((pz - p.z) * k) / n, p.y) - p.y > PHYS.stepHeight) return false; return true; };
      for (const through of [false, true]) for (const r of [0.3, 0.6, 0.9, 1.3, 1.8, 2.5, 3.5, 5, 7]) {
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2, px = p.x + Math.cos(a) * r, pz = p.z + Math.sin(a) * r;
          const g = w.groundAt(px, pz, p.y + PHYS.stepHeight);
          if (g - p.y > PHYS.stepHeight || w.inWater(px, pz, g) || this.tight(w, px, pz, g) || (!through && !open(px, pz, r))) continue;
          // (off the ground, only sideways: a corner's no reason to come down; and out over a drop, a
          // wall having held you while the train or lift you stood on went on, you fall like anyone)
          const fall = this.state !== 'air' && this.state !== 'stun' && p.y - g > 1.5;
          p.set(px, this.state === 'air' ? Math.max(g, p.y) : fall ? p.y : g, pz);
          if (fall) this.leaveGround(ctx, true);
          const vn = this.vel.x * Math.cos(a) + this.vel.z * Math.sin(a);
          this.vel.x = Math.cos(a) * Math.max(0, vn); this.vel.z = Math.sin(a) * Math.max(0, vn);
          return;
        }
      }
      // sealed in (a lightwell you dropped into off a roof): the nearest place with room, roofs included
      for (const r of [8, 10, 13, 16, 20, 25, 32]) {
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 2, px = p.x + Math.cos(a) * r, pz = p.z + Math.sin(a) * r;
          if (Math.abs(px) > w.half - 1 || Math.abs(pz) > w.half - 1) continue;
          const g = w.groundAt(px, pz);
          if (w.inWater(px, pz, g) || this.tight(w, px, pz, g)) continue;
          p.set(px, g, pz); this.vel.set(0, 0, 0);
          return;
        }
      }
      return;
    }
    // a shade inside a wall in mid-air (a shove, a kick off it): back out at the same height
    if (inside && this.state === 'air') for (const r of [0.15, 0.3, 0.5, 0.8, 1.2]) for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), px = p.x + c * r, pz = p.z + s * r;
      if (w.groundAt(px, pz, p.y) > p.y || this.tight(w, px, pz, p.y)) continue;
      const vn = this.vel.x * c + this.vel.z * s;
      if (vn < 0) { this.vel.x -= c * vn; this.vel.z -= s * vn; }
      p.x = px; p.z = pz;
      return;
    }
    const y = p.y, flying = this.state === 'air';
    this.placeNear(ctx, p.x, p.z, inside ? p.y + PHYS.stepHeight : Infinity);
    // high up, that's only sideways: from there you fall like anyone
    if (inside && y - p.y > 1.5) { p.y = y; if (flying) { this.state = 'air'; this.grounded = false; } else this.leaveGround(ctx, true); }
  }

  update(dt: number, ctx: SkateCtx) {
    const it = this.intent;
    if (this.swapT > 0) this.changing(dt, ctx);
    if (this.grounded) this.climbFrom = this.pos.y;
    this.keepInside(ctx.world);
    this.unstick(ctx);
    this.railCd -= dt; this.wallBonk -= dt; this.wallCd -= dt; this.padCd -= dt; this.climbCd -= dt;
    if (this.mag > 0) this.mag = Math.max(0, this.mag - dt);
    this.jumpBuffer = it.jumpPressed ? 0.12 : this.jumpBuffer - dt;

    if (this.stun > 0) {
      this.stun -= dt;
      if (this.stun <= 0 && this.state === 'stun') this.state = this.grounded ? 'skate' : 'air';
    }

    switch (this.state) {
      case 'grind': this.updateGrind(dt, ctx); break;
      case 'wall': this.updateWall(dt, ctx); break;
      case 'climb': this.updateClimb(dt, ctx); break;
      default: this.updateFree(dt, ctx);
    }

    // the glider folds away on touching anything: ground, a rail, a wall; or on a knock
    if (this.gliding && (this.grounded || this.state !== 'air')) this.setGlide(false, ctx);
    if (!this.grounded || this.state !== 'skate') this.rough = 0;
    if (this.boosting) this.boost = Math.max(0, this.boost - (PHYS.boostDrain / TUNE.boost) * dt);
    else this.boost = Math.min(1, this.boost + PHYS.boostRegen * TUNE.boost * dt);
    // running dry while boosting leaves the skater winded until a fifth of the meter is back
    if (this.boosting && this.boost <= 0.02) this.exhausted = true;
    else if (this.exhausted && this.boost >= 0.2) this.exhausted = false;
    this.tired += ((this.exhausted ? 1 : 0) - this.tired) * Math.min(1, dt * (this.exhausted ? 3 : 1.2));

    // (over a bump in the road it goes on; a jump is a jump)
    this.ground.update(dt, {
      rolling: hLen(this.vel), held: it.trick, time: ctx.time,
      off: !ctx.canAct() || this.towed || this.boosting || this.braking || (this.grounded ? this.state !== 'skate' || this.normal.y < LEVEL : this.state !== 'air' || this.airTime > 0.2 || this.vel.y > 3),
    }, (name, pts) => { if (pts) this.addTrick(ctx, name, pts); else ctx.styleEvent(name, 0); }, (pts) => this.addContinuous(pts));

    const c = this.combo;
    if (c.active) {
      if (this.state === 'skate') {
        c.timer += dt;
        if (c.timer > STYLE.comboWindow) this.bankCombo(ctx);
      } else c.timer = 0;
    }

    // water: sink below the surface and you're fished out
    const wy = ctx.world.floodAt(this.pos.x, this.pos.z);
    if (this.pos.y < wy - 0.35 && this.state !== 'grind') { ctx.splash(this.pos); return; }
    // remember solid footing (a bridge or a quay over the water counts)
    this.safeT -= dt;
    if (this.grounded && this.state === 'skate' && this.safeT <= 0 && !this.carried && !(this.pos.y < wy + 0.1) && !this.slippery(ctx.world)
      // (not something that moves: in the moment you land on it you're not being carried yet)
      && !ctx.world.surfaceAt(this.pos.x, this.pos.z, this.pos.y + 0.1)?.pose) { this.safe.copy(this.pos); this.safeT = 0.5; }
    this.watchdog(dt, ctx);
  }

  /** how many of n directions at radius r lead somewhere a skater can roll (no wall in the way) */
  openings(w: SkateCtx['world'], x: number, z: number, y: number, r: number, n = 16) {
    let k = 0;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      let ok = true;
      for (const f of [0.5, 1]) {
        const px = x + Math.cos(a) * r * f, pz = z + Math.sin(a) * r * f;
        if (w.groundAt(px, pz, y + PHYS.stepHeight) - y > PHYS.stepHeight) { ok = false; break; }
      }
      if (ok) k++;
    }
    return k;
  }

  /**
   * The map's buildings are rough (overlapping footprints, slivers between walls), so a skater can
   * still end up boxed into a pocket the unstick check doesn't see. If they keep steering for a
   * couple of seconds without getting anywhere and there's hardly a way out, lift them out to the
   * nearest roomy open ground.
   */
  private watchdog(dt: number, ctx: SkateCtx) {
    const it = this.intent, p = this.pos;
    const trying = this.state === 'skate' && this.grounded && Math.hypot(it.moveX, it.moveZ) > 0.5 && Math.hypot(this.vel.x, this.vel.z) < 1.5;
    if (!trying || p.distanceTo(this.stuckAt) > 1.5) { this.stuckAt.copy(p); this.stuckT = 0; return; }
    this.stuckT += dt;
    if (this.stuckT < 2.5) return;
    this.stuckAt.copy(p); this.stuckT = 0;
    const w = ctx.world;
    if (this.openings(w, p.x, p.z, p.y, 2.5) > 4) return; // just pushing into a wall: there's a way out
    for (const r of [3, 4.5, 6, 8, 11, 15, 20, 26, 33, 40]) {
      const n = r < 8 ? 16 : 32;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, px = p.x + Math.cos(a) * r, pz = p.z + Math.sin(a) * r;
        if (Math.abs(px) > w.half - 2 || Math.abs(pz) > w.half - 2) continue;
        const g = w.groundAt(px, pz, p.y + 3); // street level, or a low step up: not a rooftop
        if (g < w.groundAt(px, pz) - 0.05 || w.inWater(px, pz, g) || this.tight(w, px, pz, g) || this.openings(w, px, pz, g, 2) < 12) continue;
        p.set(px, g, pz); this.vel.set(0, 0, 0);
        this.safe.copy(p);
        ctx.sfx('land', p, 0.6);
        return;
      }
    }
  }

  // -------------------------------------------------------------------------
  private updateFree(dt: number, ctx: SkateCtx) {
    const it = this.intent;
    const w = ctx.world;
    const canControl = this.state !== 'stun' && ctx.canAct();
    const mx = canControl ? it.moveX : 0, mz = canControl ? it.moveZ : 0;
    const mag = Math.min(1, Math.hypot(mx, mz));

    this.boosting = canControl && it.boost && !this.foot && !this.exhausted && this.boost > 0.02 && mag > 0.2;
    this.braking = false;
    this.pushing = mag > 0.15 ? (this.boosting ? 1 : mag) : 0;
    if (this.grounded) {
      this.coyote = 0.12;
      this.airTime = 0;
      // under MAG traction the wheels hold on anything short of a wall
      const steep = this.normal.y < (this.mag > 0 ? 0.2 : this.foot ? 0.55 : 0.82);
      this.parked = false;
      const hs = hLen(this.vel);
      // what's under the wheels (on the open ground; roofs, decks and ramps skate as they always have)
      this.rough = (w.roughAt(this.pos.x, this.pos.z) as SurfaceClass) && !w.surfaceAt(this.pos.x, this.pos.z, this.pos.y + 0.1) ? w.roughAt(this.pos.x, this.pos.z) as SurfaceClass : 0;
      const feel = SURFACE_FEEL[this.rough];
      if (this.foot && !steep) {
        // on your own two feet you go where you're told, and stop when you're told
        const k = 1 - Math.exp(-13 * dt);
        this.vel.x += (mx * WALK - this.vel.x) * k; this.vel.z += (mz * WALK - this.vel.z) * k;
        this.parked = mag <= 0.1 && hLen(this.vel) < 0.3;
        if (this.parked) this.vel.set(0, 0, 0);
        this.vel.y = -(this.normal.x * this.vel.x + this.normal.z * this.vel.z) / this.normal.y;
      } else if (!steep) {
        const maxS = (this.boosting ? PHYS.boostSpeed * Math.min(1, feel.max + 0.15) : PHYS.maxSpeed * PHYS.cruise * (1 - 0.18 * this.tired) * feel.max * Math.max(0.35, mag));
        let speed = hs;
        let yaw = hs > 0.6 ? Math.atan2(this.vel.x, this.vel.z) : this.facing;
        if (mag > 0.1) {
          const target = Math.atan2(mx, mz);
          const diff = wrapAngle(target - yaw);
          if (this.stopHold > 0 && Math.abs(wrapAngle(target - this.brakeDir)) < 0.8) {
            // halted: hold still a beat, then turn and go the way the stick says
            this.stopHold -= dt;
            speed = 0;
          } else if (Math.abs(diff) > 2.4 && speed > 0.4) {
            // pulling back against the roll brakes, all the way down to a standstill
            this.braking = speed > 2;
            if (speed > 4 && Math.random() < 0.7) { tmp2.set(-this.vel.x * 0.05, 1.5, -this.vel.z * 0.05); ctx.sparks(this.pos, tmp2, 1); }
            speed = Math.max(0, speed - PHYS.brakeDecel * dt * (speed < 4 ? 0.7 : 1));
            if (speed <= 0.4) { speed = 0; this.stopHold = 0.5; this.brakeDir = target; }
          } else {
            this.stopHold = 0;
            // from a standstill, pivot to face the stick rather than rolling off the old way
            if (speed < 1) yaw = target;
            const tr = PHYS.turnRate + (PHYS.turnRateFast - PHYS.turnRate) * clamp(speed / PHYS.boostSpeed, 0, 1);
            yaw += clamp(diff, -tr * dt, tr * dt);
            if (speed < maxS) speed = Math.min(maxS, speed + (this.boosting ? PHYS.boostAccel : PHYS.accel) * feel.accel * dt * (0.4 + 0.6 * mag));
            else speed = damp(speed, maxS, 1.5 * feel.coast, dt);
          }
        } else {
          // rolling to a stop: ordinary friction, then a firmer stop once nearly there
          speed = Math.max(0, speed - PHYS.coastDecel * feel.coast * dt * (speed < 1.5 ? 4 : 1));
          this.stopHold = 0;
        }
        // plant the feet once stopped with nothing on the stick (or still holding the brake)
        this.parked = speed < 0.25 && (mag <= 0.1 || this.stopHold > 0);
        if (this.parked) speed = 0;
        this.vel.x = Math.sin(yaw) * speed;
        this.vel.z = Math.cos(yaw) * speed;
        this.vel.y = -(this.normal.x * this.vel.x + this.normal.z * this.vel.z) / this.normal.y;
      } else if (mag > 0.1) {
        this.vel.x += mx * 6 * dt;
        this.vel.z += mz * 6 * dt;
      }
      const hsNow = hLen(this.vel);
      if (canControl && it.trickPressed && !this.foot && !this.towed && !this.boosting && !this.braking && this.normal.y > LEVEL) this.ground.press(hsNow, this.model.animator.dances);
      if (hsNow > 1) this.facing = dampAngle(this.facing, Math.atan2(this.vel.x, this.vel.z), 18, dt);
      else if (mag > 0.2) this.facing = dampAngle(this.facing, Math.atan2(mx, mz), 10, dt);
    } else {
      this.coyote -= dt;
      this.airTime += dt;
      // jump again in the air: open the glider (with room below), or let go of it
      if (canControl && it.jumpPressed && this.state === 'air' && this.coyote <= 0) {
        if (this.gliding) this.setGlide(false, ctx);
        else if (this.canGlide && !this.foot && this.airTime > 0.15 && this.heightAbove(ctx) > 2.5) this.setGlide(true, ctx);
        this.jumpBuffer = 0;
      }
    }
    if (!this.grounded && this.gliding) {
      // glide: steer with the stick, sink slowly, boost to dive faster
      this.glideT += dt;
      const hs = hLen(this.vel);
      let yaw = hs > 0.5 ? Math.atan2(this.vel.x, this.vel.z) : this.facing, turn = 0;
      if (mag > 0.1) {
        const diff = wrapAngle(Math.atan2(mx, mz) - yaw);
        turn = clamp(diff, -1, 1);
        yaw += clamp(diff, -1.7 * dt, 1.7 * dt);
      }
      // warm air: it carries the glider up, and with the stick let go the glider circles in it
      const up = w.updraftAt(this.pos.x, this.pos.y, this.pos.z);
      if (up && !this.updraft) { if (!this.airTricks.includes('UPDRAFT')) this.airTricks.push('UPDRAFT'); ctx.sfx('spray', this.pos, 0.5); }
      this.updraft = up;
      let sink = this.boosting ? -4 : -1.6;
      if (up) {
        const rx = this.pos.x - up.x, rz = this.pos.z - up.z, d = Math.hypot(rx, rz), R = up.r * 0.55;
        if (!this.boosting) sink += (up.climb + 1.6) * clamp((up.y1 - this.pos.y) / 6, 0, 1) * clamp((up.r - d) / (up.r * 0.25), 0.35, 1);
        if (mag <= 0.1 && d > 0.3) {
          const way = Math.sin(yaw) * rz - Math.cos(yaw) * rx >= 0 ? 1 : -1, pull = clamp((d - R) / R, -1, 1) * 1.1;
          turn = clamp(wrapAngle(Math.atan2((way * rz) / d - (rx / d) * pull, (-way * rx) / d - (rz / d) * pull) - yaw), -1, 1);
          yaw += clamp(turn * 3, -2, 2) * dt;
        }
      }
      this.glideBank = damp(this.glideBank, turn, 4, dt);
      const sp = damp(hs, this.boosting ? 16 : up ? 8.5 : 10.5, this.boosting ? 1.5 : up ? 1.6 : 0.8, dt);
      this.vel.x = Math.sin(yaw) * sp; this.vel.z = Math.cos(yaw) * sp;
      // gravity still pulls in step(): add it back, easing the fall to a gentle sink
      this.vel.y = damp(this.vel.y, sink, 2.5, dt) + PHYS.gravity * dt;
      this.facing = dampAngle(this.facing, yaw, 8, dt);
    } else if (!this.grounded) {
      if (mag > 0.1) {
        const ac = PHYS.airControl * (this.vertAir ? 1.3 : 1);
        const before = hLen(this.vel);
        this.vel.x += mx * ac * dt;
        this.vel.z += mz * ac * dt;
        const after = hLen(this.vel);
        const cap = Math.max(before, this.foot ? WALK : PHYS.maxSpeed);
        if (after > cap) { this.vel.x *= cap / after; this.vel.z *= cap / after; }
      }
      if (canControl && it.trickPressed && !this.foot) this.doTrick(ctx);
      if (this.boosting) { this.vel.x *= 1 + 0.4 * dt; this.vel.z *= 1 + 0.4 * dt; }
    }

    if (canControl && this.jumpBuffer > 0 && (this.grounded || this.coyote > 0) && this.state !== 'stun') {
      this.jumpBuffer = 0;
      this.coyote = 0;
      const j = this.foot ? HOP : PHYS.jumpSpeed * (this.jumpScale?.('ground') ?? 1);
      if (this.normal.y > 0.8) this.vel.y = Math.max(this.vel.y, 0) + j;
      else { this.vel.addScaledVector(this.normal, j * 0.55); this.vel.y += j * 0.55; }
      this.leaveGround(ctx, false);
      this.model.animator.trigger('jump');
      ctx.sfx('jump', this.pos);
    }

    const hs = hLen(this.vel) * dt;
    const n = Math.max(1, Math.ceil(hs / PHYS.maxSubstep));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.step(h, ctx);
      if (this.state === 'grind' || this.state === 'climb') break;
    }
    if (this.state === 'climb') return;
    if (this.state !== 'grind') this.pushOut(ctx);

    if (!this.grounded && this.state === 'air' && !this.foot) this.railAssist(dt, w, ctx);
    // under traction, pressing into a wall close by (the body keeps you a hand's width off it) grabs it
    if ((this.state === 'air' || this.state === 'skate') && this.grips(ctx) && this.climbCd <= 0 && this.tryClimb(ctx)) return;
    if (!this.grounded && this.state === 'air' && !this.foot && this.wallCd <= 0) this.tryWallRide(ctx);
  }

  /** blocked by a wall: slide along it (any angle), bouncing off a little if hit head on */
  private slide(ctx: SkateCtx, nx: number, nz: number, grounded: boolean): boolean {
    const w = ctx.world, v = this.vel, p = this.pos;
    if (!w.wallNormal(nx, nz, p.y, n2, 0.45, PHYS.stepHeight)) return false;
    const vn = v.x * n2.x + v.z * n2.y;
    if (vn >= 0) return false;
    const hs = hLen(v);
    if (grounded) this.bonk(ctx, -vn);
    // head-on: a small rebound; glancing: keep the speed along the wall
    const head = -vn / Math.max(hs, 1e-3);
    const k = head > 0.85 ? 1.25 : 1.0;
    v.x -= n2.x * vn * k; v.z -= n2.y * vn * k;
    return true;
  }

  private step(h: number, ctx: SkateCtx) {
    const w = ctx.world;
    const p = this.pos, v = this.vel;
    this.prevX = p.x; this.prevZ = p.z;
    if (this.grounded && this.parked && this.normal.y >= 0.82) {
      // standing still: the slope doesn't drag a planted skater along
      v.set(0, 0, 0);
      const g = w.groundAt(p.x, p.z, p.y + 0.3);
      // (what you stood on has gone from under you: a train, a lift, a car)
      if (p.y - g > 1.2) { this.leaveGround(ctx, true); return; }
      p.y = g;
      return;
    }
    if (this.grounded) {
      // traction: the slope barely drags (you can stop and stand on a pyramid's face)
      v.y -= PHYS.gravity * h * (this.mag > 0 || this.foot ? 0.12 : 1);
      const vn = v.dot(this.normal);
      v.addScaledVector(this.normal, -vn);
      let nx = p.x + v.x * h, nz = p.z + v.z * h;
      let gNew = w.groundAt(nx, nz, p.y);
      if (gNew - p.y > PHYS.stepHeight && this.grips(ctx) && this.tryClimb(ctx)) return;
      if (gNew - p.y > PHYS.stepHeight) {
        if (this.slide(ctx, nx, nz, true)) { nx = p.x + v.x * h; nz = p.z + v.z * h; gNew = w.groundAt(nx, nz, p.y); }
        if (gNew - p.y > PHYS.stepHeight) {
          const gx = w.groundAt(nx, p.z, p.y), gz = w.groundAt(p.x, nz, p.y);
          const bx = gx - p.y > PHYS.stepHeight, bz = gz - p.y > PHYS.stepHeight;
          if (bx || (!bx && !bz)) { v.x = -v.x * 0.25; nx = p.x; }
          if (bz || (!bx && !bz)) { v.z = -v.z * 0.25; nz = p.z; }
          gNew = w.groundAt(nx, nz, p.y);
        }
      }
      // a gap too narrow to fit through counts as wall (unless you're already in one: then get out)
      if ((nx !== p.x || nz !== p.z) && this.tight(w, nx, nz, gNew) && !this.tight(w, p.x, p.z, p.y)) {
        this.bonk(ctx, hLen(v) * 0.5);
        v.x *= -0.25; v.z *= -0.25; nx = p.x; nz = p.z; gNew = w.groundAt(nx, nz, p.y);
      }
      // the edge of a slab overhead lower than your head (a canopy, a deck coming down): a wall
      if ((nx !== p.x || nz !== p.z) && gNew + HEAD_LOW > w.ceilingAt(nx, nz, gNew) && p.y + HEAD_LOW <= w.ceilingAt(p.x, p.z, p.y) + 0.02) {
        this.bonk(ctx, hLen(v) * 0.5);
        v.x *= -0.25; v.z *= -0.25; nx = p.x; nz = p.z; gNew = w.groundAt(nx, nz, p.y);
      }
      const disp = Math.hypot(nx - p.x, nz - p.z);
      const predY = p.y + v.y * h;
      // (rolled up to the lip of a bowl you drop in; jump it to clear it or land on the coping)
      if (predY > gNew + 0.02 + disp * (this.mag > 0 ? 2.5 : this.foot ? 1.3 : 0.6) && !w.dropsIn(nx, nz, v)) {
        p.set(nx, predY, nz);
        this.leaveGround(ctx, true);
        return;
      }
      p.set(nx, gNew, nz);
      const speed = v.length();
      w.normalAt(nx, nz, this.normal, p.y);
      v.addScaledVector(this.normal, -v.dot(this.normal));
      const l = v.length();
      if (l > 1e-4) v.multiplyScalar(speed / l);
    } else {
      v.y -= PHYS.gravity * h;
      let nx = p.x + v.x * h, nz = p.z + v.z * h;
      let ny = p.y + v.y * h;
      let gNew = w.groundAt(nx, nz, Math.max(ny, p.y));
      if (gNew - Math.max(ny, p.y) > PHYS.stepHeight && this.grips(ctx) && this.tryClimb(ctx)) return;
      if (gNew - Math.max(ny, p.y) > PHYS.stepHeight) {
        if (this.slide(ctx, nx, nz, false)) { nx = p.x + v.x * h; nz = p.z + v.z * h; gNew = w.groundAt(nx, nz, Math.max(ny, p.y)); }
        if (gNew - Math.max(ny, p.y) > PHYS.stepHeight) {
          const gx = w.groundAt(nx, p.z, p.y), gz = w.groundAt(p.x, nz, p.y);
          const bx = gx - p.y > PHYS.stepHeight, bz = gz - p.y > PHYS.stepHeight;
          if (bx || (!bx && !bz)) { v.x = -v.x * 0.3; nx = p.x; }
          if (bz || (!bx && !bz)) { v.z = -v.z * 0.3; nz = p.z; }
          gNew = w.groundAt(nx, nz, Math.max(ny, p.y));
        }
      }
      if (ny <= gNew + PHYS.stepHeight && (nx !== p.x || nz !== p.z) && this.tight(w, nx, nz, Math.max(ny, gNew)) && !this.tight(w, p.x, p.z, p.y)) {
        v.x *= -0.3; v.z *= -0.3; nx = p.x; nz = p.z; gNew = w.groundAt(nx, nz, Math.max(ny, p.y));
      }
      // decks overhead (canopies, bridges, raised parts) are passed under, never through: flying
      // sideways into a slab's edge bounces off it, and a head coming up stops under it
      let ceil = w.ceilingAt(nx, nz, Math.max(ny, p.y));
      if (ny + HEAD > ceil && (nx !== p.x || nz !== p.z)) {
        const was = w.ceilingAt(p.x, p.z, p.y);
        if (p.y + HEAD <= was + 0.02 && ceil < p.y + HEAD - 0.02) {
          this.bonk(ctx, hLen(v) * 0.5);
          v.x *= -0.3; v.z *= -0.3; nx = p.x; nz = p.z; gNew = w.groundAt(nx, nz, Math.max(ny, p.y)); ceil = was;
        }
      }
      if (ny + HEAD > ceil && v.y > 0 && ceil - HEAD >= gNew) {
        ny = Math.max(p.y, ceil - HEAD);
        this.bonk(ctx, v.y);
        v.y = 0;
      }
      if (ny <= gNew) {
        p.set(nx, gNew, nz);
        w.normalAt(nx, nz, this.normal, p.y);
        const vn = v.dot(this.normal);
        v.addScaledVector(this.normal, -vn);
        this.land(ctx, -vn);
      } else p.set(nx, ny, nz);
    }
    if (this.state !== 'grind') this.collideRails(ctx);
  }

  /**
   * The height field treats the skater as a point; a body brushing a wall, tree or lamp post sank
   * half into it. Probe a ring around the feet and push the body out of anything taller than a step.
   */
  private pushOut(ctx: SkateCtx) {
    const w = ctx.world, p = this.pos, v = this.vel;
    const R = PHYS.skaterRadius * 0.9;
    let pushX = 0, pushZ = 0;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
      const sx = p.x + dx * R, sz = p.z + dz * R;
      if (w.groundAt(sx, sz, p.y) - p.y <= PHYS.stepHeight) continue;
      const surf = w.surfaceAt(sx, sz, p.y);
      if (surf?.vert) continue; // quarter pipes are ridden, not walls
      let r = 0.05;
      while (r < R && w.groundAt(p.x + dx * r, p.z + dz * r, p.y) - p.y <= PHYS.stepHeight) r += 0.05;
      const pen = R - r;
      if (pen <= 0) continue;
      if (-dx * pen < 0 ? -dx * pen < pushX : -dx * pen > pushX) pushX = -dx * pen;
      if (-dz * pen < 0 ? -dz * pen < pushZ : -dz * pen > pushZ) pushZ = -dz * pen;
    }
    if (pushX || pushZ) {
      const px = p.x + pushX, pz = p.z + pushZ;
      if (w.groundAt(px, pz, p.y) - p.y <= PHYS.stepHeight && (!this.tight(w, px, pz, p.y) || this.tight(w, p.x, p.z, p.y))) {
        p.x = px; p.z = pz;
        const l = Math.hypot(pushX, pushZ), nx = pushX / l, nz = pushZ / l;
        const vn = v.x * nx + v.z * nz;
        if (vn < 0) { v.x -= nx * vn; v.z -= nz * vn; }
      }
    }
  }

  /** Rails are solid at body height: you bonk off them unless you jump on; glancing hits at speed hop you on. */
  private collideRails(ctx: SkateCtx) {
    const p = this.pos, v = this.vel;
    const R = PHYS.skaterRadius * 0.85;
    for (const r of ctx.world.rails) {
      if (r.kind !== 'rail') continue;
      const ax = r.ax, az = r.az, bx = r.bx - ax, bz = r.bz - az;
      const l2 = bx * bx + bz * bz;
      if (l2 < 1e-6) continue;
      const t = clamp(((p.x - ax) * bx + (p.z - az) * bz) / l2, 0, 1);
      const cx = ax + bx * t, cz = az + bz * t;
      let nx = p.x - cx, nz = p.z - cz;
      const d = Math.hypot(nx, nz);
      // which side of the rail the body was on before this step: a step that crossed the line
      // (or ended a hair past it) is pushed back to that side, never on through
      const ll = Math.sqrt(l2), lx = -bz / ll, lz = bx / ll;
      const sPrev = (this.prevX - ax) * lx + (this.prevZ - az) * lz, sNow = (p.x - ax) * lx + (p.z - az) * lz;
      const crossed = sPrev * sNow < 0 && t > 0 && t < 1;
      if (d >= R && !crossed) continue;
      const ry = r.ay + (r.by - r.ay) * t;
      const above = ry - p.y;
      if (above < 0.1 || above > 1.7) continue;
      if (this.foot) {
        // a rail in your way: a hand on it and over
        if (this.railCd > 0) continue;
        const it = this.intent, sg = (Math.abs(sPrev) > 1e-3 ? sPrev : sNow) >= 0 ? 1 : -1, into = -(it.moveX * lx + it.moveZ * lz) * sg;
        if (into > 0.45 && above < 1.4 && t > 0 && t < 1 && this.stun <= 0) {
          this.leaveGround(ctx, false); this.railCd = 0.7;
          v.set(it.moveX * WALK, Math.sqrt(2 * PHYS.gravity * (above + 0.18)), it.moveZ * WALK);
          this.model.animator.trigger('jump'); ctx.sfx('jump', p, 0.4);
          return;
        }
      }
      if (crossed || (Math.abs(sPrev) > 1e-3 && t > 0 && t < 1)) { const sg = sPrev >= 0 ? 1 : -1; nx = lx * sg; nz = lz * sg; }
      else if (d > 1e-4) { nx /= d; nz /= d; } else { nx = lx; nz = lz; }
      const vn = v.x * nx + v.z * nz;
      const hs = hLen(v);
      const along = Math.abs(v.x * r.dx + v.z * r.dz);
      // onto the rail from the side, or rolling onto one end of it heading in
      const into = v.x * r.dx + v.z * r.dz;
      if (this.grounded && above < 1.05 && hs > 6 && along > hs * 0.82 && (t > 0.03 || into > 0) && (t < 0.97 || into < 0) && this.railCd <= 0) {
        this.grounded = false;
        this.startGrind(r, t * r.len, ctx);
        p.y = ry;
        return;
      }
      p.x = cx + nx * R; p.z = cz + nz * R;
      if (vn < 0) {
        v.x -= nx * vn * 1.25; v.z -= nz * vn * 1.25;
        this.bonk(ctx, -vn * 1.2);
      }
    }
  }

  private bonk(ctx: SkateCtx, impact: number) {
    if (impact > 6 && this.wallBonk <= 0 && !this.foot) {
      this.wallBonk = 0.3;
      ctx.sfx('bonk', this.pos, Math.min(1, impact / 15));
    }
  }

  private leaveGround(ctx: SkateCtx, fromEdge: boolean) {
    if (!this.grounded) return;
    this.grounded = false;
    if (this.state !== 'stun') this.state = 'air';
    this.airTricks = [];
    this.vertAir = false;
    this.grab = this.style.grab;
    this.airTrickIds = []; this.airTrickPts = 0; this.posing = false;
    // vert launch off a quarter pipe lip: straight up, back into the ramp
    if (fromEdge && this.normal.y < 0.55 && this.vel.y > 2) {
      tmp.copy(this.pos).addScaledVector(this.normal, -0.3);
      const w = ctx.world;
      const at = this.pos.y + 0.5, surf = w.surfaceAt(tmp.x, tmp.z, at) ?? w.surfaceAt(this.pos.x - this.normal.x * 0.6, this.pos.z - this.normal.z * 0.6, at);
      if (surf?.vert && surf.climb) {
        const speed = this.vel.length();
        const ux = surf.climb.x, uz = surf.climb.y;
        const along = this.vel.x * ux + this.vel.z * uz;
        this.vel.x -= ux * (along + 0.9);
        this.vel.z -= uz * (along + 0.9);
        const hs = hLen(this.vel);
        this.vel.y = Math.sqrt(Math.max(4, speed * speed - hs * hs));
        this.vertAir = true;
        this.grab = Math.random() < 0.6 ? this.style.grab : (['indy', 'mute', 'japan', 'stalefish'] as AirPose[])[Math.floor(Math.random() * 4)];
        this.spinTarget += Math.PI;
        this.airTricks.push('VERT AIR');
      }
    }
  }

  private land(ctx: SkateCtx, impact: number) {
    this.grounded = true;
    const unspun = this.rotLeft;
    const air = this.airTime;
    const trickPts = this.airTrickPts;
    this.clearRot();
    if (this.state !== 'stun') this.state = 'skate';
    if (this.vertAir) this.facing = wrapAngle(this.facing + Math.PI);
    if (unspun > 1.0 && this.stun <= 0) {
      this.bail(ctx);
    } else if (this.stun <= 0) {
      if (air > 0.55 || this.airTricks.length) this.addTrick(ctx, this.airTricks.length ? this.airTricks.join(' + ') : air > 1.2 ? 'BIG AIR' : 'AIR', Math.round(air * STYLE.airPerSec + this.airTricks.length * 60 + trickPts));
    }
    this.vertAir = false;
    this.model.animator.trigger('land', Math.max(impact, air * 6));
    if (air > 1.0 && this.state !== 'stun') {
      // a big one lands with weight: a ring of dust, a punch and shake of the lens, and from the
      // biggest a beat where the world nearly stops
      const k = Math.min(1, (air - 1.0) / 1.4);
      ctx.sfx('bigLand', this.pos, 0.5 + k * 0.5);
      ctx.jolt?.(0.22 + k * 0.3, 0.015 + k * 0.035, air > 1.5 ? 0.045 + k * 0.04 : 0);
      if (air > 1.2 || this.combo.names.length >= 2) ctx.bigMoment?.(this.pos, k);
    } else if (impact > 3) ctx.sfx('land', this.pos, Math.min(1, impact / 12));
    this.lastLand = ctx.time;
  }

  bail(ctx: SkateCtx) {
    this.state = 'stun';
    this.stun = 0.9;
    this.vel.multiplyScalar(0.35);
    this.combo = { names: [], points: 0, timer: 0, active: false };
    this.model.animator.trigger('bail', Math.random());
    ctx.styleEvent('BAIL!', 0);
    ctx.sfx('bail', this.pos);
  }

  /** hit by something (a car): knocked flying */
  knock(ctx: SkateCtx, dir: THREE.Vector3, power: number) {
    this.rail = null; this.wall = null;
    this.state = 'stun';
    this.stun = 0.7 + power * 0.04;
    this.vel.addScaledVector(dir, power);
    this.vel.y = Math.max(this.vel.y, 4 + power * 0.2);
    if (this.grounded) { this.grounded = false; this.airTime = 0; }
    this.combo = { names: [], points: 0, timer: 0, active: false };
    this.model.animator.trigger('bail', Math.random());
    ctx.sfx('bail', this.pos);
  }

  private doTrick(ctx: SkateCtx) {
    if (this.rotLeft > Math.PI * 1.2) return;
    const st = this.style;
    const airLeft = this.airLeft(ctx);
    const last = this.airTrickIds[this.airTrickIds.length - 1];
    let t = chooseTrick(st, { airLeft, vert: this.vertAir, boosting: this.boosting, offRail: ctx.time - this.leftRailAt < 0.7, hasBall: false, already: this.airTrickIds }, this.recentTricks);
    if (last === 'spin' && this.rotLeft > 0.2 && airLeft > 0.4) t = trickById('spin');
    if (!t) return;
    const mir = st.mirror ? -1 : 1;
    const spinDir = this.spinTarget !== this.spin ? Math.sign(this.spinTarget - this.spin) : mir;
    this.spinTarget += spinDir * t.rot.spin * Math.PI * 2;
    this.flipTarget += t.rot.flip * Math.PI * 2;
    this.rollTarget += mir * t.rot.roll * Math.PI * 2;
    if (t.rot.flip || t.rot.roll || t.rot.spin > 1) this.rotRate = THREE.MathUtils.clamp(this.rotLeft / Math.max(0.3, airLeft * 0.8), 6, 18) * st.rotSpeed;
    else this.rotRate = 15 * st.rotSpeed;
    if (t.id !== 'spin' || !this.posing) this.grab = t.id === 'spin' ? this.grab : t.pose;
    this.posing = true;
    let name = t.name;
    if (t.id === 'spin') {
      const total = Math.round(Math.abs(this.spinTarget) / Math.PI) * 180 - (this.vertAir ? 180 : 0);
      const names = ['', '', '360', '540', '720', '900', '1080'];
      name = `${names[Math.min(6, Math.round(total / 180))] || total} SPIN`;
      this.airTricks = this.airTricks.filter((x) => !/SPIN$/.test(x));
    }
    this.airTricks.push(name);
    this.airTrickIds.push(t.id);
    this.airTrickPts += t.points;
    this.recentTricks.push(t.id);
    if (this.recentTricks.length > 4) this.recentTricks.shift();
    this.model.animator.trigger('trick');
    ctx.sfx('trick', this.pos);
  }

  private railAssist(dt: number, w: SkateCtx['world'], ctx: SkateCtx) {
    for (const r of w.rails) {
      if (r === this.lastRail && this.railCd > 0) continue;
      const t = r.closest(this.pos);
      if (t <= 0.001 || t >= 0.999) continue;
      r.pointAt(t, tmp);
      const hd = Math.hypot(this.pos.x - tmp.x, this.pos.z - tmp.z);
      const dy = this.pos.y - tmp.y;
      if (hd < PHYS.railCatchRadius && dy > -0.4 && dy < 0.75 && this.vel.y < 2.5) {
        this.startGrind(r, t * r.len, ctx);
        return;
      }
      if (hd < PHYS.railMagnet && dy > 0 && dy < 1.8 && this.vel.y < 1) {
        const k = 7 * dt;
        this.vel.x += (tmp.x - this.pos.x) * k * 2;
        this.vel.z += (tmp.z - this.pos.z) * k * 2;
      }
    }
  }

  private startGrind(r: Rail, s: number, ctx: SkateCtx) {
    this.state = 'grind';
    this.rail = r;
    this.railS = s;
    const along = this.vel.dot(r.dir);
    this.railSign = along >= 0 ? 1 : -1;
    if (Math.abs(along) < 0.5) {
      tmp.set(Math.sin(this.facing), 0, Math.cos(this.facing));
      this.railSign = tmp.dot(r.dir) >= 0 ? 1 : -1;
    }
    this.railSpeed = Math.max(PHYS.grindMinSpeed, Math.abs(along) * 1.05, hLen(this.vel) * 0.85);
    this.grounded = false;
    this.grindTime = 0;
    this.grindSide = Math.random() < 0.5 ? 1 : -1;
    this.grindStyle = this.rails.start();
    this.model.animator.trigger('grindOn');
    this.clearRot();
    if (this.airTricks.length) this.addTrick(ctx, this.airTricks.join(' + '), 60 * this.airTricks.length);
    this.airTricks = [];
    // the catch: a clank pitched by what it's on, a spray of sparks off the truck and a nudge of the lens
    ctx.sfx(`grindStart:${r.kind}`, this.pos);
    const hs = hLen(this.vel);
    for (let i = 0; i < 14; i++) {
      tmp2.set((Math.random() - 0.5) * 2.2 - this.vel.x * 0.06, 0.8 + Math.random() * 1.6, (Math.random() - 0.5) * 2.2 - this.vel.z * 0.06);
      ctx.sparks(this.pos, tmp2, 1);
    }
    ctx.jolt?.(0.1 + Math.min(0.12, hs * 0.008), 0.006, 0);
  }

  private updateGrind(dt: number, ctx: SkateCtx) {
    const r = this.rail!;
    const it = this.intent;
    const canControl = ctx.canAct();
    this.grindTime += dt;
    this.rails.tick(dt);
    if (canControl && it.trickPressed) {
      const sn = Math.sin(this.facing), cs = Math.cos(this.facing), q = this.rails.press(it.moveX * sn + it.moveZ * cs, it.moveX * cs - it.moveZ * sn);
      if (q) {
        if (q.style) { this.grindStyle = q.style; this.grindSide = -this.grindSide; }
        if (q.spin) { this.spinTarget += q.spin * Math.PI * 2; this.rotRate = 11; }
        this.model.animator.trigger('grindSwitch');
        ctx.sfx(q.spin ? 'trick' : 'bonk', this.pos);
        for (let i = 0; i < 8; i++) { tmp2.set((Math.random() - 0.5) * 2, 0.8 + Math.random() * 1.4, (Math.random() - 0.5) * 2); ctx.sparks(this.pos, tmp2, 1); }
        if (q.pts) this.addTrick(ctx, q.name, q.pts); else ctx.styleEvent(q.name, 0);
      }
    }
    const slope = r.dy * this.railSign;
    // a lift rail carries you up at its own speed; any other rail slows you going uphill
    if (r.lift && slope > 0) this.railSpeed = Math.max(this.railSpeed - PHYS.grindFriction * dt, r.lift);
    else this.railSpeed += -PHYS.grindAccelSlope * slope * dt - PHYS.grindFriction * dt;
    this.boosting = canControl && it.boost && !this.exhausted && this.boost > 0.02;
    if (this.boosting) this.railSpeed = Math.min(PHYS.boostSpeed + 2, this.railSpeed + 14 * dt);
    this.railSpeed = clamp(this.railSpeed, 2.5, 26);
    this.railS += this.railSpeed * this.railSign * dt;
    r.pointAt(clamp(this.railS / r.len, 0, 1), this.pos);
    this.vel.copy(r.dir).multiplyScalar(this.railSpeed * this.railSign);
    this.facing = Math.atan2(this.vel.x, this.vel.z);

    this.addContinuous(STYLE.grindPerSec * dt * (r.kind === 'wire' ? 1.5 : r.kind === 'coping' ? 1.2 : 1));
    if (Math.random() < 0.6) {
      tmp2.copy(this.vel).multiplyScalar(-0.15).add(UP);
      ctx.sparks(this.pos, tmp2, 1);
    }

    let off = this.railS < 0 || this.railS > r.len;
    if (off && !(canControl && this.jumpBuffer > 0)) {
      const endP = this.railS < 0 ? r.a : r.b;
      const next = ctx.world.railAt(endP, r);
      if (next) {
        const over = this.railS < 0 ? -this.railS : this.railS - r.len;
        this.rail = next.rail;
        this.railSign = next.atStart ? 1 : -1;
        this.railS = next.atStart ? over : next.rail.len - over;
        return;
      }
    }
    off = this.railS < 0 || this.railS > (this.rail?.len ?? 0);
    if ((canControl && this.jumpBuffer > 0) || off) {
      this.jumpBuffer = 0;
      this.rail = null;
      this.lastRail = r;
      this.clearRot();
      this.leftRailAt = ctx.time;
      this.railCd = 0.45;
      this.state = 'air';
      this.grounded = false;
      this.airTricks = [];
      if (!off) {
        this.vel.y = Math.max(this.vel.y, 0) + PHYS.jumpSpeed * 0.95 * (this.jumpScale?.('rail') ?? 1);
        this.vel.x += it.moveX * 4;
        this.vel.z += it.moveZ * 4;
        ctx.sfx('jump', this.pos);
      } else {
        this.vel.y = Math.max(this.vel.y, 0) + 3.2;
      }
      const name = r.kind === 'wire' ? 'WIRE GRIND' : r.name === 'coaster' ? (this.grindTime > 6 ? 'COASTER RIDE' : 'COASTER GRIND') : r.name === 'water slide' ? 'SLIDE RIDE' : r.name === 'log flume' ? 'FLUME RIDE' : r.name === 'train track' ? 'TRACK GRIND' : r.kind === 'coping' ? (r.name === 'roof edge' ? 'ROOF GRIND' : 'COPING GRIND') : this.grindTime > 1.4 ? 'LONG GRIND' : 'RAIL GRIND';
      this.addTrick(ctx, name, Math.round(this.grindTime * 40));
      ctx.sfx('grindEnd', this.pos);
      if (this.grindTime > 2) ctx.bigMoment?.(this.pos, Math.min(1, (this.grindTime - 1) / 4));
    }
  }

  // ---- wall ride (any facade, at any angle) ----------------------------------

  private tryWallRide(ctx: SkateCtx) {
    for (const w of ctx.world.walls) {
      const along = w.along(this.pos), across = w.across(this.pos);
      if (along < 0.4 || along > w.len - 0.4) continue;
      if (this.pos.y < w.base + 0.35 || this.pos.y > w.top - 0.4) continue;
      const gap = across;
      if (gap < -0.1 || gap > 0.95) continue;
      const vAlong = this.vel.x * w.dx + this.vel.z * w.dz;
      const vInto = -(this.vel.x * w.nx + this.vel.z * w.nz);
      if (Math.abs(vAlong) > 4.5 && vInto > -2) {
        this.state = 'wall';
        this.wall = w;
        this.wallTime = 0;
        // keep only the speed along the wall
        this.vel.x = w.dx * vAlong; this.vel.z = w.dz * vAlong;
        this.vel.y = Math.max(this.vel.y, 1.2);
        this.clearRot();
        this.model.animator.trigger('grindOn');
        ctx.sfx('grindStart', this.pos);
        return;
      }
    }
  }

  private updateWall(dt: number, ctx: SkateCtx) {
    const w = this.wall!;
    const it = this.intent;
    this.wallTime += dt;
    this.vel.y -= PHYS.gravity * 0.32 * dt;
    let vAlong = this.vel.x * w.dx + this.vel.z * w.dz;
    vAlong *= 1 - 0.15 * dt;
    if (it.boost && !this.exhausted && this.boost > 0.02) { vAlong += Math.sign(vAlong) * 6 * dt; this.boosting = true; } else this.boosting = false;
    this.vel.x = w.dx * vAlong; this.vel.z = w.dz * vAlong;
    const x0 = this.pos.x, y0 = this.pos.y, z0 = this.pos.z;
    this.pos.x += this.vel.x * dt; this.pos.y += this.vel.y * dt; this.pos.z += this.vel.z * dt;
    // pin to the face
    const across = w.across(this.pos);
    this.pos.x += w.nx * (0.38 - across); this.pos.z += w.nz * (0.38 - across);
    // no further than the wall round the corner, nor than the ceiling
    const solid = ctx.world.groundAt(this.pos.x, this.pos.z, this.pos.y) - this.pos.y > PHYS.stepHeight;
    if (solid) { this.pos.x = x0; this.pos.z = z0; this.vel.x *= -0.2; this.vel.z *= -0.2; }
    const ceil = ctx.world.ceilingAt(this.pos.x, this.pos.z, y0);
    if (this.pos.y + HEAD > ceil && this.pos.y > y0) { this.pos.y = Math.max(y0, Math.min(this.pos.y, ceil - HEAD)); this.vel.y = Math.min(0, this.vel.y); }
    this.facing = Math.atan2(this.vel.x, this.vel.z);
    this.addContinuous(STYLE.grindPerSec * 1.3 * dt);
    if (Math.random() < 0.5) { tmp2.set(0, 0.5, 0); ctx.sparks(this.pos, tmp2, 1); }
    const along = w.along(this.pos);
    // run off the end of this face onto a neighbour, or into the ground
    const end = solid || along < 0.2 || along > w.len - 0.2 || this.pos.y < w.base + 0.3 || this.pos.y > w.top + 0.5
      || ctx.world.groundAt(this.pos.x, this.pos.z, this.pos.y) > this.pos.y - 0.05;
    const jump = ctx.canAct() && this.jumpBuffer > 0;
    if (end || jump || this.wallTime > 2.4) {
      this.jumpBuffer = 0;
      this.state = 'air';
      this.wall = null;
      this.wallCd = 0.6;
      if (jump) {
        const push = 6.5 + Math.max(0, it.moveX * w.nx + it.moveZ * w.nz) * 3;
        this.vel.x += w.nx * push; this.vel.z += w.nz * push;
        this.vel.y = PHYS.jumpSpeed * 0.95 * (this.jumpScale?.('wall') ?? 1);
        this.model.animator.trigger('jump');
        ctx.sfx('jump', this.pos);
        this.addTrick(ctx, 'WALL KICK', 80 + Math.round(this.wallTime * 60));
      } else this.addTrick(ctx, 'WALL RIDE', Math.round(this.wallTime * 70));
    }
  }

  /**
   * Fire MAG traction: `secs` of grip on walls and steep slopes. On the ground it kicks off with a
   * little hop and a spin as the wheels light up.
   */
  ignite(ctx: SkateCtx, secs: number) {
    this.mag = secs;
    if (this.state === 'skate' && this.grounded) {
      this.vel.y = Math.max(this.vel.y, 0) + 4.8;
      this.leaveGround(ctx, false);
    }
    // a full turn, for show (it never counts as an unfinished spin)
    this.flourish = Math.PI * 2;
    this.model.animator.trigger('jump');
  }

  // ---- MAG climb: straight up (and across) a facade ----------------------------

  /** Under traction, a wall you run (or fly) into takes the wheels: grab it and go up. */
  private tryClimb(ctx: SkateCtx): boolean {
    if (this.climbCd > 0 || this.state === 'stun' || this.state === 'grind') return false;
    const p = this.pos, v = this.vel, it = this.intent;
    let best: WallSeg | null = null, bd = Infinity;
    const ladderOnly = this.mag <= 0 && !this.foot;
    // (on foot only what you walk into and keep on walking into)
    if (this.foot && (!ctx.canAct() || Math.hypot(it.moveX, it.moveZ) < 0.5)) return false;
    for (const w of ctx.world.walls) {
      if (ladderOnly && w.name !== 'ladder') continue;
      if (w.top - w.base < 2.5) continue;
      const along = w.along(p), across = w.across(p);
      if (along < 0.15 || along > w.len - 0.15 || across < -0.3 || across > 1.1) continue;
      if (p.y < w.base - 0.6 || p.y > w.top - 0.5) continue;
      const into = -(v.x * w.nx + v.z * w.nz), push = -(it.moveX * w.nx + it.moveZ * w.nz);
      if (this.foot ? push < 0.45 : into < 0.5 && push < 0.3) continue;
      // (nor one with the building next door hard up against it there)
      if (buried(ctx.world, p.x + w.nx * (0.38 - across), p.y, p.z + w.nz * (0.38 - across))) continue;
      if (Math.abs(across - 0.38) < bd) { bd = Math.abs(across - 0.38); best = w; }
    }
    if (this.foot) {
      best ??= ledge(ctx.world, p, it.moveX, it.moveZ);
      if (!best) return false;
      // (room for you between it and what's behind)
      const back = 0.38 - best.across(p);
      if (buried(ctx.world, p.x + best.nx * back, p.y, p.z + best.nz * back)) return false;
      if (this.grounded) {
        if (ctx.time - this.pressAt > 0.1) this.pressed = ctx.time;
        this.pressAt = ctx.time;
        if (ctx.time - this.pressed < 0.14) return false;
      } else this.climbFrom = Math.min(this.climbFrom, p.y);
      if (best.name !== 'ladder' && p.y >= this.climbFrom + CLIMB_MAX && !this.overEdge(ctx.world, best)) return false;
    }
    if (!best) return false;
    const w = best;
    this.lip = this.overEdge(ctx.world, w);
    const into = Math.max(0, -(v.x * w.nx + v.z * w.nz));
    this.climbAlong = v.x * w.dx + v.z * w.dz;
    this.climbUp = this.foot ? CLIMB * 0.6 : Math.max(v.y, into * 0.9, 4);
    if (this.foot) this.climbAlong = 0;
    this.state = 'climb';
    this.wall = w;
    this.grounded = false;
    this.wallTime = 0;
    this.clearRot();
    p.x += w.nx * (0.38 - w.across(p)); p.z += w.nz * (0.38 - w.across(p));
    p.y = Math.max(p.y, w.base + 0.05);
    this.facing = Math.atan2(-w.nx, -w.nz);
    this.model.animator.trigger('land', this.foot ? 1 : 4);
    ctx.sfx(w.name === 'ladder' ? 'grindStart' : this.foot ? 'step' : 'magGrab', p);
    return true;
  }

  private updateClimb(dt: number, ctx: SkateCtx) {
    let w = this.wall!;
    const it = this.intent, p = this.pos, world = ctx.world;
    const x0 = p.x, y0 = p.y, z0 = p.z, w0 = w;
    this.wallTime += dt;
    const canControl = ctx.canAct();
    // the stick in the wall's own terms: into the wall is up, across is along it
    const ladder = w.name === 'ladder';
    // on a ladder any push on the stick climbs (rung over rung); back away to climb down
    const into = canControl ? -(it.moveX * w.nx + it.moveZ * w.nz) : 0;
    const up = ladder ? (into < -0.3 ? into : canControl ? Math.min(1, Math.hypot(it.moveX, it.moveZ)) : 0) : into;
    const side = canControl && !ladder ? it.moveX * w.dx + it.moveZ * w.dz : 0;
    this.boosting = canControl && it.boost && !this.foot && !this.exhausted && this.boost > 0.02 && Math.hypot(up, side) > 0.2;
    const top = this.foot ? CLIMB : ladder ? (this.boosting ? 7 : 4.5) : this.boosting ? 16 : 10;
    // magnetic grip: with nothing on the stick you hold still where you are
    const grip = this.foot ? 14 : 3;
    this.climbUp = damp(this.climbUp, clamp(up, -1, 1) * top, Math.abs(up) > 0.1 ? grip : Math.max(6, grip), dt);
    this.climbAlong = damp(this.climbAlong, clamp(side, -1, 1) * top * 0.8, Math.abs(side) > 0.1 ? grip : Math.max(6, grip), dt);
    // five storeys, and your arms have had enough: along, or down, or off. (With a roof just there, they hold out)
    this.lip = this.overEdge(world, w);
    if (this.foot && !ladder && !this.lip && this.climbUp > 0 && p.y + this.climbUp * dt > this.climbFrom + CLIMB_MAX) {
      this.climbUp = 0;
      if (up > 0.3) { if (!this.armsSpent) { this.onSpent?.(); ctx.sfx('skid', p, 0.35); } this.armsSpent += dt; }
    } else if (up < 0.1 || p.y < this.climbFrom + CLIMB_MAX - 0.3) this.armsSpent = 0;
    this.pushing = Math.min(1, Math.hypot(up, side));
    p.y += this.climbUp * dt;
    let along = w.along(p) + this.climbAlong * dt;
    // round a corner onto the next face of the same building, or stop at an outside edge
    if (ladder) along = clamp(along, 0.2, w.len - 0.2);
    else if (along > w.len || along < 0) {
      const fwd = along > w.len;
      const ex = fwd ? w.bx : w.ax, ez = fwd ? w.bz : w.az;
      let next: WallSeg | null = null;
      for (const c of world.walls) {
        if (c === w || p.y < c.base - 0.3 || p.y > c.top) continue;
        const cx = fwd ? c.ax : c.bx, cz = fwd ? c.az : c.bz;
        if (Math.hypot(cx - ex, cz - ez) < 0.4) { next = c; break; }
      }
      if (next) {
        along = fwd ? along - w.len : next.len + along;
        w = this.wall = next;
        this.facing = Math.atan2(-w.nx, -w.nz);
      } else { along = clamp(along, 0, w.len); this.climbAlong = 0; }
    }
    p.x = w.ax + w.dx * along + w.nx * 0.38;
    p.z = w.az + w.dz * along + w.nz * 0.38;
    // the building next door stands against this one here: no further that way (its roof isn't the
    // street, and coming down onto it put you up there)
    if (buried(world, p.x, p.y, p.z) && !buried(world, x0, p.y, z0)) {
      p.x = x0; p.z = z0; this.climbAlong = 0;
      if (w !== w0) { w = this.wall = w0; this.facing = Math.atan2(-w.nx, -w.nz); }
    }
    // indoors the wall goes up to a ceiling, not over onto a roof: that's as far as your head goes
    const ceil = this.climbUp > 0 ? world.ceilingAt(p.x, p.z, y0) : Infinity;
    if (ceil < w.top + 0.5 && p.y > ceil - HEAD) { p.y = Math.max(Math.min(p.y, y0), ceil - HEAD); this.climbUp = 0; }
    this.vel.set(w.dx * this.climbAlong, this.climbUp, w.dz * this.climbAlong);
    this.addContinuous(STYLE.grindPerSec * 0.8 * dt * Math.min(1, Math.abs(this.climbUp) / 6 + Math.abs(this.climbAlong) / 6));
    // which way the body points up the wall, for the model
    tmp.set(w.dx * this.climbAlong, this.climbUp, w.dz * this.climbAlong);
    if (tmp.lengthSq() > 1) this.climbFwd.lerp(tmp.normalize(), Math.min(1, dt * 8)).normalize();

    const jump = canControl && this.jumpBuffer > 0;
    const out = (vx: number, vy: number, vz: number) => {
      this.state = 'air'; this.grounded = false;
      this.wall = null;
      this.wallCd = 0.5; this.climbCd = 0.45;
      this.vel.set(vx, vy, vz);
      this.climbFwd.set(0, 1, 0);
    };
    if (w.name === 'ledge' && letGo(world, p, w)) { out(0, Math.min(0, this.climbUp), 0); return; }
    // over the top: pop onto the roof
    if (p.y >= w.top - 0.05 && this.climbUp > 0) {
      p.y = w.top + (this.foot ? 0.06 : 0.2);
      if (this.foot) { out(-w.nx * 2.5, 2.3, -w.nz * 2.5); ctx.sfx('step', p); return; }
      out(-w.nx * 4.5 + w.dx * this.climbAlong * 0.5, Math.min(this.climbUp, 9) * 0.55 + 2, -w.nz * 4.5 + w.dz * this.climbAlong * 0.5);
      if (this.wallTime > 0.4) this.addTrick(ctx, ladder ? 'LADDER' : 'WALL CLIMB', ladder ? 40 : Math.round(60 + this.wallTime * 50));
      ctx.sfx('jump', p);
      return;
    }
    // back down to the street
    const g = world.groundAt(p.x, p.z, p.y + 0.3);
    if (this.climbUp < 0 && p.y <= g + 0.05 && g - p.y < BURIED) {
      p.y = g;
      this.state = 'skate'; this.grounded = true; this.wall = null; this.climbCd = 0.6;
      this.vel.set(w.nx * 1.5 + w.dx * this.climbAlong, 0, w.nz * 1.5 + w.dz * this.climbAlong);
      world.normalAt(p.x, p.z, this.normal, p.y);
      this.climbFwd.set(0, 1, 0);
      this.facing = Math.atan2(w.nx, w.nz);
      return;
    }
    // (inside something, and at the foot of the wall: off it)
    if (this.climbUp < 0 && p.y < w.base && g - p.y >= BURIED) { p.y = w.base; out(w.nx * 2.5, 0, w.nz * 2.5); return; }
    if (jump && this.foot) {
      this.jumpBuffer = 0;
      out(w.nx * 3 + it.moveX, HOP * 0.8, w.nz * 3 + it.moveZ);
      this.facing = Math.atan2(w.nx, w.nz);
      this.model.animator.trigger('jump'); ctx.sfx('jump', p, 0.5);
      return;
    }
    if (jump) {
      this.jumpBuffer = 0;
      out(w.nx * 7 + it.moveX * 2, PHYS.jumpSpeed * 0.8 * (this.jumpScale?.('wall') ?? 1), w.nz * 7 + it.moveZ * 2);
      this.facing = Math.atan2(w.nx, w.nz);
      this.model.animator.trigger('jump');
      ctx.sfx('jump', p);
      if (!ladder) this.addTrick(ctx, 'MAG KICK', 90 + Math.round(this.wallTime * 40));
      return;
    }
    // the charge ran out: the wheels let go
    if (this.mag <= 0 && !ladder && !this.foot) {
      out(w.nx * 2.5, Math.max(0, this.climbUp * 0.5), w.nz * 2.5);
      this.facing = Math.atan2(w.nx, w.nz);
    }
  }

  /** ROCKET JUMP: straight up `heightK` times as high as a jump, from the ground only (false: not now) */
  rocket(ctx: SkateCtx, heightK: number) {
    if (this.foot || this.swapT > 0 || !this.grounded || this.state !== 'skate' || this.stun > 0) return false;
    this.coyote = 0; this.jumpBuffer = 0;
    this.vel.y = Math.max(this.vel.y, 0) + PHYS.jumpSpeed * Math.sqrt(heightK);
    this.leaveGround(ctx, false);
    this.airTricks.push('ROCKET');
    this.model.animator.trigger('jump');
    return true;
  }

  /** spring pad: straight up, keeping (or giving) some forward speed */
  launch(ctx: SkateCtx, vy: number, minHoriz: number, dirX?: number, dirZ?: number, exact = false) {
    if (this.state === 'grind' || this.state === 'wall' || this.state === 'climb') return false;
    const hs = hLen(this.vel);
    if (dirX !== undefined && dirZ !== undefined) {
      const sp = exact ? minHoriz : Math.max(minHoriz, Math.min(hs, 9));
      this.vel.x = dirX * sp; this.vel.z = dirZ * sp;
    } else if (hs < minHoriz) {
      const fx = hs > 0.5 ? this.vel.x / hs : Math.sin(this.facing), fz = hs > 0.5 ? this.vel.z / hs : Math.cos(this.facing);
      this.vel.x = fx * minHoriz; this.vel.z = fz * minHoriz;
    }
    this.vel.y = vy;
    if (this.grounded) this.leaveGround(ctx, false);
    this.state = this.stun > 0 ? 'stun' : 'air';
    this.grounded = false;
    this.airTricks.push('LAUNCH');
    this.model.animator.trigger('jump');
    return true;
  }

  // ---- style ---------------------------------------------------------------

  addTrick(ctx: SkateCtx, name: string, pts: number) {
    if (this.foot) return;
    const c = this.combo;
    if (!c.active) { c.active = true; c.names = []; c.points = 0; }
    c.timer = 0;
    c.names.push(name);
    c.points += pts;
    ctx.styleEvent(name, Math.round(pts));
  }

  private addContinuous(pts: number) {
    if (this.foot) return;
    const c = this.combo;
    if (!c.active) { c.active = true; c.names = []; c.points = 0; }
    c.timer = 0;
    c.points += pts;
  }

  bankCombo(ctx: SkateCtx) {
    const c = this.combo;
    if (!c.active) return;
    const mult = 1 + Math.max(0, c.names.length - 1) * 0.5;
    const total = Math.round(c.points * mult);
    this.boost = Math.min(1, this.boost + total * STYLE.boostPerPoint * TUNE.boost);
    ctx.comboBanked(total, c.names.slice());
    c.active = false; c.names = []; c.points = 0; c.timer = 0;
  }

  // ---- visuals -------------------------------------------------------------
  private contactY = 0;

  private groundContact(dt: number, ctx: SkateCtx) {
    const m = this.model, w = ctx.world, P = this.pos;
    let target = 0;
    const down = this.state === 'stun' && this.grounded, on = this.state === 'skate' && this.grounded;
    if (on || down) {
      m.root.updateMatrixWorld(true);
      // (on hands and knees, or sat down, it's whatever's lowest that's on the ground)
      const c = clearance(m, w, P.x, P.y, P.z, !down);
      if (c < Infinity) target = THREE.MathUtils.clamp(-c, down || (this.ground.on && this.ground.on.kind !== 'dance') || m.animator.deep ? -0.5 : -0.06, down ? 0.6 : 0.32);
    }
    const k = target > this.contactY ? 30 : 12;
    this.contactY += (target - this.contactY) * Math.min(1, dt > 0 ? dt * k : 1);
    // off along the way they're stood, which on a ramp isn't up
    tmp.set(0, 1, 0).applyQuaternion(m.root.quaternion);
    m.root.position.addScaledVector(tmp, this.contactY);
    if (!on && !down) return;
    // and nothing's ever let into it, however quickly the ground's coming up
    m.root.updateMatrixWorld(true);
    const c = clearance(m, w, P.x, P.y, P.z, false);
    if (c < -0.01) { const up = Math.min(0.7, -c); m.root.position.addScaledVector(tmp, up); this.contactY = Math.min(0.6, this.contactY + up * 0.5); }
  }

  private actionSounds(dt: number, ctx: SkateCtx) {
    const hs = hLen(this.vel), ground = this.state === 'skate' && this.grounded;
    this.sndSkidCd -= dt; this.sndBoostCd -= dt;
    this.sndBoostT = this.boosting ? this.sndBoostT + dt : 0;
    this.sndBrakeT = this.braking ? this.sndBrakeT + dt : 0;
    if (this.sndBoostT > 0.12 && !this.sndBoost && this.sndBoostCd <= 0) { ctx.sfx('boost', this.pos); this.sndBoost = true; this.sndBoostCd = 1.5; }
    if (!this.boosting) this.sndBoost = false;
    if (this.sndBrakeT > 0.1 && !this.sndBrake && ground && hs > 6 && this.sndSkidCd <= 0) { ctx.sfx('skid', this.pos, Math.min(1, hs / 12)); this.sndBrake = true; this.sndSkidCd = 1.2; }
    if (!this.braking) this.sndBrake = false;
    const st = this.model.animator.strokes;
    if (this.foot && this.swapT <= 0) {
      // steps, and hands on the wall
      const was = Math.floor(this.stride / Math.PI), up = this.state === 'climb';
      if (ground || up) this.stride += dt * (up ? Math.hypot(this.climbUp, this.climbAlong) * 6.5 : hs * 3.9);
      if (Math.floor(this.stride / Math.PI) !== was) ctx.sfx('step', this.pos, up ? 0.5 : 0.8);
    } else if (st !== this.sndStrokes && ground && !this.boosting) ctx.sfx('stroke', this.pos, Math.min(1, 0.5 + hs / 20));
    this.sndStrokes = st;
  }

  syncVisual(dt: number, ctx: SkateCtx) {
    this.actionSounds(dt, ctx);
    const m = this.model;
    m.root.position.copy(this.pos);
    // the glider pops open above the head and banks into turns
    this.glideOpen = damp(this.glideOpen, this.gliding ? 1 : 0, this.gliding ? 14 : 20, dt);
    const gl = this.glider;
    gl.visible = this.glideOpen > 0.02;
    if (gl.visible) {
      const k = this.glideOpen;
      gl.scale.set(0.85 * k, 0.85 * (0.4 + 0.6 * k), 0.85 * (0.6 + 0.4 * k));
      gl.rotation.set(-0.12 + (this.gliding ? Math.max(-0.3, Math.min(0.3, this.vel.y * 0.05)) : 0), 0, -this.glideBank * 0.45);
    }
    const left = this.rotLeft;
    if (left > 0) {
      const k = Math.min(1, (this.rotRate * dt * (ctx.timeScale ?? 1)) / left);
      this.spin += (this.spinTarget - this.spin) * k;
      this.flip += (this.flipTarget - this.flip) * k;
      this.roll += (this.rollTarget - this.roll) * k;
    }
    if (this.state === 'climb' && this.wall && !this.foot) {
      // feet on the facade: body up is the wall's normal, forward is the way up (or across)
      const w = this.wall;
      tmp.set(w.nx, 0, w.nz);
      tmp2.copy(this.climbFwd).addScaledVector(tmp, -this.climbFwd.dot(tmp));
      if (tmp2.lengthSq() < 1e-4) tmp2.set(0, 1, 0);
      tmp2.normalize();
      climbM.makeBasis(tmp3.crossVectors(tmp, tmp2).normalize(), tmp, tmp2);
      climbQ.setFromRotationMatrix(climbM);
      m.root.quaternion.slerp(climbQ, Math.min(1, dt * 14));
    } else {
    this.flourish = Math.max(0, this.flourish - dt * 16);
    this.back = damp(this.back, this.ground.on?.kind === 'back' ? Math.PI * this.ground.side : 0, 9, dt);
    const way = this.facing + this.back;
    m.root.rotation.y = way + this.flourish;
    const n = this.state === 'skate' ? this.normal : UP;
    const tiltX = Math.atan2(n.z * Math.cos(way) + n.x * Math.sin(way), n.y);
    const tiltZ = Math.atan2(n.x * Math.cos(way) - n.z * Math.sin(way), n.y);
    m.root.rotation.order = 'YXZ';
    m.root.rotation.x = damp(m.root.rotation.x, tiltX, 14, dt);
    m.root.rotation.z = damp(m.root.rotation.z, -tiltZ, 14, dt);
    }

    const a = this.anim;
    const hs = hLen(this.vel);
    const yawRate = wrapAngle(this.facing - this.prevYaw) / Math.max(dt, 1e-4);
    this.prevYaw = this.facing;
    // climbing reads as skating (strides up the wall)
    const byHand = this.foot && this.state === 'climb';
    a.state = byHand ? 'air' : this.state === 'climb' ? 'skate' : this.state;
    a.speed = this.state === 'climb' ? Math.hypot(this.climbUp, this.climbAlong) : hs;
    a.walk = this.foot && this.state === 'skate' && this.swapT <= 0 ? this.stride : undefined;
    a.climb = byHand ? this.stride : undefined;
    a.paint = this.paint;
    a.swap = this.swapT > 0 && this.stun <= 0 ? 1 - this.swapT / SWAP : undefined;
    a.push = this.pushing;
    a.boost = this.boosting;
    a.tired = this.tired;
    a.brake = this.braking;
    // (turned round, the way you lean is the other side of you)
    a.lean = clamp(yawRate * hs * 0.035, -1, 1) * Math.cos(this.back);
    const g0 = this.ground.on;
    a.ground = g0 ? { id: g0.id, t: this.ground.t, side: this.ground.side } : null;
    if (g0 && a.state === 'air') a.state = 'skate';
    a.velY = this.vel.y;
    a.grounded = this.grounded;
    a.shootCharge = -1;
    a.hasBall = false;
    a.spinning = this.rotLeft > 0.3;
    a.vert = this.vertAir;
    a.guard = false;
    a.grab = this.grab;
    a.grindStyle = this.grindStyle;
    a.grindSide = this.grindSide;
    if (this.state === 'wall' && this.wall) {
      const wx = -this.wall.nx, wz = -this.wall.nz;
      a.grindSide = wx * Math.cos(this.facing) - wz * Math.sin(this.facing) > 0 ? 1 : -1;
    }
    a.spin = this.spin;
    a.flip = this.flip;
    a.roll = this.roll;
    a.posing = this.posing && !this.grounded;
    // a look round the way you're steering before the rest of you gets there
    { const it = this.intent, w = Math.hypot(it.moveX, it.moveZ), want = w > 0.25 && this.state !== 'stun' && !this.paint ? clamp(wrapAngle(Math.atan2(it.moveX, it.moveZ) - this.facing - this.back), -1.2, 1.2) * 0.8 : 0; a.lookYaw += (want - a.lookYaw) * Math.min(1, dt * 7); }
    a.high = this.grounded ? 0 : Math.max(0, this.pos.y - ctx.world.groundAt(this.pos.x, this.pos.z, this.pos.y + 0.2));
    this.booster.update(dt, this.boosting, this.boost, this.exhausted);
    if (this.booster.lit) m.animator.trigger('ignite');
    m.update(dt, a);
    const on = byHand && this.wall;
    if (on) {
      const h = this.hold, c = Math.cos(this.facing), s = Math.sin(this.facing), y = this.pos.y;
      h.top = on.name === 'ladder' ? 9 : on.top - y; h.foot = ctx.world.groundAt(this.pos.x, this.pos.z, y + 0.3) - y; h.across = this.vel.x * c - this.vel.z * s; h.up = this.climbUp; h.spent = this.armsSpent;
    } else this.armsSpent = 0;
    this.climber.update(dt, m, on ? this.hold : null);
    if (this.climber.slipped) ctx.sfx('step', this.pos, 0.7);
    this.groundContact(dt, ctx);

    const g = ctx.world.groundAt(this.pos.x, this.pos.z, this.pos.y + 0.2);
    const wy = ctx.world.waterAt(this.pos.x, this.pos.z);
    const sy = isNaN(wy) ? g : Math.max(g, wy);
    this.shadow.position.set(this.pos.x, sy + 0.03, this.pos.z);
    const hgt = Math.max(0, this.pos.y - sy);
    const sc = clamp(1 - hgt * 0.12, 0.35, 1), up = 1 - this.sunK * (1 - clamp(hgt * 0.7, 0, 0.8));
    this.shadow.scale.setScalar(sc * (0.5 + 0.5 * up));
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.6 * sc * (0.45 + 0.55 * up);
    const gn = ctx.world.normalAt(this.pos.x, this.pos.z, tmp, this.pos.y + 0.2);
    this.shadow.quaternion.setFromUnitVectors(UP, gn);
  }
}

/** a delta-wing hang glider in loud cel colours: sail, keel, cross bar and the A-frame you hang from */
function makeGlider(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'glider';
  const sail = new THREE.BufferGeometry();
  // nose, left tip, tail notch, right tip (the sail billows up a little in the middle)
  const v = [0, 0.35, 1.7, -3.3, 0, -0.9, 0, 0.2, -0.5, 3.3, 0, -0.9, -1.6, 0.32, 0.25, 1.6, 0.32, 0.25];
  sail.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  sail.setIndex([0, 4, 2, 4, 1, 2, 0, 2, 5, 5, 2, 3]);
  sail.computeVertexNormals();
  const col = (c: number) => toon(c, { bands: 3 });
  const top = new THREE.Mesh(sail, toon(0xff2e88, { bands: 3, side: THREE.DoubleSide }));
  const stripe = new THREE.Mesh(sail.clone().scale(0.55, 1.02, 0.55).translate(0, 0.02, 0.5), toon(0xffd400, { bands: 3, side: THREE.DoubleSide }));
  // an inked edge (a flat sail has no inside for the usual back-face outline)
  const ink = new THREE.LineSegments(new THREE.EdgesGeometry(sail, 1), new THREE.LineBasicMaterial({ color: 0x14082b }));
  g.add(top, stripe, ink);
  const tube = (a: THREE.Vector3, b: THREE.Vector3, r = 0.035) => {
    const d = b.clone().sub(a), m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 5), col(0x2a2440));
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    g.add(m);
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  tube(V(0, 0.3, 1.7), V(0, 0.18, -0.5)); // keel
  tube(V(-1.7, 0.25, 0.15), V(1.7, 0.25, 0.15)); // cross bar
  tube(V(0, 0.22, 0.2), V(-0.55, -1.05, 0.35)); tube(V(0, 0.22, 0.2), V(0.55, -1.05, 0.35)); // A-frame
  tube(V(-0.55, -1.05, 0.35), V(0.55, -1.05, 0.35), 0.045); // the bar in your hands
  g.position.set(0, 2.75, 0);
  g.scale.setScalar(0.85);
  return g;
}

