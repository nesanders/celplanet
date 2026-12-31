import * as THREE from 'three';
import { DEFAULT_STYLE, type AirPose, type TrickStyle } from './tricks';
import type { GroundPose } from './groundtricks';
import { clamp, lerp } from '../core/math';

// ---------------------------------------------------------------------------
// Layered procedural animation.
//
// Every frame we build a target pose from layers (locomotion → state → action
// overlays → look/beat), then drive every joint channel toward it with damped
// springs. Springs give follow-through, overlap and settle for free, and one-shot
// events (land, pass, swipe…) kick the springs with impulses for snap and squash.
// ---------------------------------------------------------------------------

export const JOINTS = ['body', 'torso', 'head', 'armL', 'armR', 'foreL', 'foreR', 'handL', 'handR', 'legL', 'legR', 'shinL', 'shinR', 'footL', 'footR'] as const;
export type Joint = typeof JOINTS[number];

export type AnimEvent = 'jump' | 'land' | 'pass' | 'swipe' | 'catch' | 'release' | 'celebrate' | 'bail' | 'grindOn' | 'grindSwitch' | 'dunkSlam' | 'trick' | 'block' | 'wave' | 'ignite';

/** idle dances: each crew member has their own couple (see crew.ts) */
export type Dance = 'toprock' | 'runningman' | 'wave' | 'twostep' | 'hops' | 'cheer' | 'nod' | 'robot';
/** how long standing still before the dancing starts (s), and how long each dance lasts */
const DANCE_AFTER = 2.5, DANCE_LEN = 9;

export type GrindStyle = 'frontside' | 'soul' | 'royale' | 'makio' | 'unity' | 'fishbrain' | 'coffin' | 'superman' | 'handstand';
export type Grab = AirPose;

export interface AnimInput {
  state: 'skate' | 'air' | 'grind' | 'wall' | 'dunk' | 'hang' | 'stun';
  speed: number;
  push: number; // 0..1 how hard the skater is stroking
  boost: boolean;
  /** 0..1 winded after running out of boost */
  tired?: number;
  brake: boolean;
  lean: number; // -1..1
  velY: number;
  /** in the air: how far down the ground is */
  high?: number;
  grounded: boolean;
  shootCharge: number; // <0 when not shooting
  hasBall: boolean;
  spinning: boolean;
  vert: boolean;
  /** defensive stance (BALL button near an opposing carrier) */
  guard?: boolean;
  grab: Grab;
  grindStyle: GrindStyle;
  grindSide: number;
  dunkName: string;
  dunkU: number;
  hangT: number;
  lookYaw: number; // head target relative to facing
  spin: number;
  flip: number;
  /** barrel-roll rotation (z) */
  roll?: number;
  /** a chosen trick pose is being held */
  posing?: boolean;
  /** a trick on the ground: which, how long it's been going, and the side that leads */
  ground?: { id: GroundPose; t: number; side: 1 | -1 } | null;
  /** walking rather than skating: where in the stride (radians, a step every π) */
  walk?: number;
  /** climbing by hand: which hand's up (radians, a reach every π) */
  climb?: number;
  /** bent down over your boots, changing: how far through it, 0..1 */
  swap?: number;
  /** painting a piece: at which part of it, and where the can's pointing: across and up from the shoulder (about -1..1); on a roof it's down at your feet */
  paint?: { at: 'wait' | 'shake' | 'sketch' | 'fill' | 'outline' | 'sign' | 'done' | 'flop'; x: number; y: number; roof: boolean; /** the can's on */ on: boolean } | null;
}

const _ka = new THREE.Vector3(), _kb = new THREE.Vector3(), _kc = new THREE.Vector3(), _kd = new THREE.Vector3();

/** Global music clock so idles and celebrations groove on the beat. */
export const beatClock = { beats: 0 };

interface Spring { x: number; v: number; t: number; w: number; z: number; }
const spring = (w: number, z = 0.75): Spring => ({ x: 0, v: 0, t: 0, w, z });
function stepSpring(s: Spring, dt: number) {
  // semi-implicit damped spring; sub-stepped for stability at low frame rates
  const n = dt > 1 / 50 ? Math.ceil(dt / (1 / 60)) : 1;
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    const a = s.w * s.w * (s.t - s.x) - 2 * s.z * s.w * s.v;
    s.v += a * h;
    s.x += s.v * h;
  }
}

// spring stiffness per joint: heavy core is slower, extremities snappier, head lags a touch
const STIFF: Record<Joint, [number, number]> = {
  body: [16, 0.8], torso: [15, 0.72], head: [11, 0.6],
  armL: [19, 0.62], armR: [19, 0.62], foreL: [22, 0.62], foreR: [22, 0.62], handL: [24, 0.7], handR: [24, 0.7],
  legL: [24, 0.78], legR: [24, 0.78], shinL: [26, 0.78], shinR: [26, 0.78], footL: [30, 0.85], footR: [30, 0.85],
};

const smoothstep = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** 0→1→0 envelope over [0, len] with quick attack */
const bump = (t: number, len: number, attack = 0.25) => (t < 0 || t > len ? 0 : t < len * attack ? smoothstep(0, len * attack, t) : 1 - smoothstep(len * attack, len, t));

export class Animator {
  private rot = {} as Record<Joint, [Spring, Spring, Spring]>;
  private hip = [spring(16, 0.7), spring(18, 0.55), spring(16, 0.7)];
  private squash = spring(14, 0.45);
  private tgt = {} as Record<Joint, [number, number, number]>;
  private hipT = [0, 0, 0];
  private ev = new Map<AnimEvent, number>();
  private evData = new Map<AnimEvent, number>();
  private t = 0;
  private phase = 0; // stride phase
  private stroke = 0; // smoothed stroke amplitude
  /** count of push strokes so far (the skater plays a scuff for each new one) */
  strokes = 0;
  private strokeSign = 0;
  /** 0..1 riding the boost's thrusters: feet planted, no pushing */
  private jet = 0;
  dribblePhase = 0;
  ballHand: 'L' | 'R' = 'R';
  private dribbleCount = 0;
  private celebrateKind = 0;
  private idleSeed = Math.random() * 10;
  /** something big carried: on the right shoulder, hanging from the right hand, or held up overhead */
  carry: 'shoulder' | 'hand' | 'overhead' | null = null;
  /** this character's idle dances */
  dances: Dance[] = [];
  /** down low on purpose (a landing, a carve): the body can come down after the feet */
  deep = false;
  /** seconds standing still */
  private idleT = 0;
  /** set when the dribbled ball hit the floor this frame */
  dribbleContact = false;

  constructor(private joints: Record<Joint, THREE.Object3D>, private hipH: number) {
    for (const j of JOINTS) {
      const [w, z] = STIFF[j];
      this.rot[j] = [spring(w, z), spring(w, z), spring(w, z)];
      this.tgt[j] = [0, 0, 0];
    }
  }

  trigger(e: AnimEvent, data = 1) {
    this.ev.set(e, 0);
    this.evData.set(e, data);
    switch (e) {
      case 'land': {
        // drop the hips and squash the body, scaled by impact
        const k = clamp(data / 10, 0.15, 1.2);
        this.hip[1].v -= 2.6 * k;
        this.squash.v += 6 * k;
        this.kick('torso', 0, 3.5 * k);
        this.kick('armL', 2, 4 * k); this.kick('armR', 2, -4 * k);
        break;
      }
      case 'jump':
        this.hip[1].v += 1.6;
        this.squash.v -= 5;
        this.kick('armL', 0, -6); this.kick('armR', 0, -6);
        break;
      case 'dunkSlam':
        this.kick('torso', 0, 8);
        this.squash.v += 4;
        break;
      case 'bail':
        this.kick('torso', 0, -8);
        this.kick('body', 2, 6);
        break;
      case 'celebrate':
        this.celebrateKind = Math.floor(Math.random() * 3);
        break;
      case 'trick':
        this.kick('torso', 1, 4);
        break;
      case 'ignite':
        // the boots go first and the rest of you has to catch up
        this.kick('torso', 0, -9); this.kick('head', 0, -5);
        this.kick('armL', 0, -13); this.kick('armR', 0, -13); this.kick('armL', 2, 5); this.kick('armR', 2, -5);
        this.hip[1].v -= 1.6; this.hip[2].v -= 1.4;
        break;
      case 'block':
        this.hip[1].v += 1.2;
        this.squash.v -= 4;
        this.kick('armL', 0, -9); this.kick('armR', 0, -9);
        break;
    }
  }

  private kick(j: Joint, axis: number, v: number) { this.rot[j][axis].v += v; }
  private since(e: AnimEvent) { return this.ev.get(e) ?? 99; }
  /** seconds since an event fired (99 if never) */
  sinceEvent(e: AnimEvent) { return this.since(e); }

  private set(j: Joint, x: number, y: number, z: number) { const t = this.tgt[j]; t[0] = x; t[1] = y; t[2] = z; }
  private add(j: Joint, x: number, y: number, z: number) { const t = this.tgt[j]; t[0] += x; t[1] += y; t[2] += z; }
  /** blend joint target toward a pose with weight w */
  private mix(j: Joint, x: number, y: number, z: number, w: number) {
    if (w <= 0) return;
    const t = this.tgt[j];
    t[0] = lerp(t[0], x, w); t[1] = lerp(t[1], y, w); t[2] = lerp(t[2], z, w);
  }

  update(dt: number, a: AnimInput) {
    this.t += dt;
    for (const [k, v] of this.ev) this.ev.set(k, v + dt);
    this.dribbleContact = false; this.deep = !!a.paint;
    for (const j of JOINTS) this.set(j, 0, 0, 0);
    this.hipT[0] = 0; this.hipT[1] = 0; this.hipT[2] = 0;
    const idle = a.state === 'skate' && a.swap === undefined && !a.paint && a.speed < 0.9 && !a.hasBall && !a.guard;
    this.idleT = idle ? this.idleT + dt : 0;

    const speedK = clamp(a.speed / 11, 0, 1.4);
    const beat = beatClock.beats;
    const beatPh = beat - Math.floor(beat);

    // ---------------- lower body / locomotion
    const trick = a.state === 'skate' ? a.ground ?? null : null;
    this.free = null; this.heel[0] = this.heel[1] = 0;
    if (a.climb !== undefined) this.climbing(a.climb);
    else if (a.paint) this.painting(a.paint, beatPh);
    else if (a.swap !== undefined) this.changing(a.swap);
    else if (trick) this.onGround(dt, trick, beat, beatPh, a.lean);
    else if (a.state === 'skate') this.locomotion(dt, a, speedK, beat, beatPh);
    else if (a.state === 'air') this.air(a);
    else if (a.state === 'grind') this.grind(a);
    else if (a.state === 'wall') this.wallRide(a);
    else if (a.state === 'dunk' || a.state === 'hang') this.dunk(a);
    else this.stun(a);
    this.landing(a);

    if (a.tired && a.state === 'skate' && !trick) this.winded(a, a.tired);

    // ---------------- upper body actions
    this.actions(dt, a, speedK);
    if (this.carry) this.carrying(this.carry);

    // ---------------- head: look at the play, nod to the beat when cruising
    const torsoX = this.tgt.torso[0];
    this.add('head', -torsoX * 0.75, clamp(a.lookYaw, -1.1, 1.1) * 0.75, 0);
    this.add('torso', 0, clamp(a.lookYaw, -1, 1) * 0.15, 0);
    if (a.state === 'skate' && a.speed < 6) this.add('head', Math.pow(Math.sin(beatPh * Math.PI), 4) * 0.16, 0, 0);

    // feet: keep soles parallel to the floor in skate, follow the leg otherwise
    for (const [leg, shin, foot] of [['legL', 'shinL', 'footL'], ['legR', 'shinR', 'footR']] as const) {
      const lx = this.tgt[leg][0] + this.tgt[shin][0];
      if (a.state === 'skate' || a.state === 'grind' || a.state === 'wall') this.add(foot, -lx, 0, -this.tgt[leg][2] * 0.85);
      else this.add(foot, -lx * 0.5 + 0.25, 0, -this.tgt[leg][2] * 0.5);
      // (the leg that's in the air points its toe)
      if (this.free === leg) this.set(foot, 0.35, 0, 0);
      this.add(foot, this.heel[leg === 'legL' ? 0 : 1] * 0.7, 0, 0);
    }

    // ---------------- springs → joints
    for (const j of JOINTS) {
      const s = this.rot[j], t = this.tgt[j];
      for (let i = 0; i < 3; i++) { s[i].t = t[i]; stepSpring(s[i], dt); }
      const o = this.joints[j];
      if (j === 'body') o.rotation.set(s[0].x + a.flip, s[1].x + a.spin, s[2].x + (a.roll ?? 0));
      else o.rotation.set(s[0].x, s[1].x, s[2].x);
    }
    for (let i = 0; i < 3; i++) { this.hip[i].t = this.hipT[i]; stepSpring(this.hip[i], dt); }
    const body = this.joints.body;
    body.position.set(this.hip[0].x, this.hipH + this.hip[1].x, this.hip[2].x);
    this.squash.t = 0;
    stepSpring(this.squash, dt);
    const sq = clamp(this.squash.x, -0.35, 0.35) * 0.35;
    body.scale.set(1 + sq * 0.6, 1 - sq, 1 + sq * 0.6);
  }

  /** take over from another in the middle of whatever it was doing */
  carryOn(o: Animator) {
    const same = (a: Spring, b: Spring) => { a.x = b.x; a.v = b.v; a.t = b.t; };
    for (const j of JOINTS) for (let i = 0; i < 3; i++) same(this.rot[j][i], o.rot[j][i]);
    for (let i = 0; i < 3; i++) same(this.hip[i], o.hip[i]);
    same(this.squash, o.squash);
    this.ev = new Map(o.ev); this.evData = new Map(o.evData); this.t = o.t; this.idleT = o.idleT;
  }

  /** currently dancing (for the HUD or tests) */
  get dancing(): Dance | null {
    if (!this.dances.length || this.idleT <= DANCE_AFTER) return null;
    return this.dances[Math.floor((this.idleT - DANCE_AFTER) / DANCE_LEN) % this.dances.length];
  }

  /** the leg off the ground in this pose, if there is one */
  private free: 'legL' | 'legR' | null = null;
  /** heels up on the toes (left, right) */
  private heel = [0, 0];

  /** stand on one leg, bent this much, with the wheels under you: the hips go where that puts them */
  private standOn(leg: 'L' | 'R', thigh: number, knee: number) {
    const T = -this.joints[`shin${leg}`].position.y, S = -this.joints[`foot${leg}`].position.y, low = thigh + knee, sg = leg === 'L' ? 1 : -1;
    this.set(`leg${leg}`, thigh, 0, -sg * 0.06); this.set(`shin${leg}`, knee, 0, 0);
    this.hipT[0] = sg * 0.05;
    this.hipT[1] = -(T * (1 - Math.cos(thigh)) + S * (1 - Math.cos(low)));
    this.hipT[2] = (T * Math.sin(thigh) + S * Math.sin(low)) * 0.8;
  }

  /** a trick with the wheels on the ground (the skater is turned round for the backwards ones) */
  private onGround(dt: number, g: NonNullable<AnimInput['ground']>, beat: number, ph: number, lean: number) {
    // (no pushing meanwhile: the stroke picks up again after)
    this.stroke += -this.stroke * Math.min(1, dt * 6); this.jet += -this.jet * Math.min(1, dt * 11);
    const A = g.side > 0 ? 'L' : 'R', B = g.side > 0 ? 'R' : 'L', q = g.side, wob = Math.sin(this.t * 2.7) * 0.07 + Math.sin(this.t * 4.3) * 0.04;
    /** arms and legs by side: A is the one that leads; out is away from the body */
    const limb = (j: 'arm' | 'leg', s: 'L' | 'R', x: number, y: number, out: number) => { const k = s === 'L' ? 1 : -1; this.set(`${j}${s}`, x, y * k, out * k); };
    const lift = (x: number, out: number, knee: number, y = 0) => { this.free = `leg${A}`; limb('leg', A, x, y, out); this.set(`shin${A}`, knee, 0, 0); };
    const over = () => { this.add('head', 0, q * 1.05, 0); this.add('torso', 0, q * 0.4, 0); };
    switch (g.id) {
      case 'onefoot':
        this.standOn(B, -0.25, 0.4); lift(-1.45, 0.08, 1.75);
        this.set('torso', 0.04, 0, wob);
        limb('arm', A, -0.15, 0, 1.45 + wob); limb('arm', B, -0.15, 0, 1.45 - wob); this.set('foreL', -0.15, 0, 0); this.set('foreR', -0.15, 0, 0);
        break;
      case 'spiral':
        // flat as a table: chest forward, the free leg straight out behind
        this.standOn(B, -0.12, 0.2); lift(1.5, 0.05, 0.12);
        this.set('torso', 1.12, 0, wob * 0.6);
        limb('arm', A, 0.1, 0, 1.45 + wob); limb('arm', B, 0.1, 0, 1.45 - wob);
        this.add('head', -0.25, 0, 0);
        break;
      case 'duck':
        // right down on one heel, the other leg straight out in front
        this.standOn(B, -2.0, 2.35); lift(-1.5, 0.02, 0.06);
        this.set('torso', 0.72, 0, wob * 0.5);
        limb('arm', A, -1.75, 0, 0.12 + wob); limb('arm', B, -1.1, 0, 0.8 - wob); this.set('foreL', -0.15, 0, 0); this.set('foreR', -0.15, 0, 0);
        break;
      case 'star':
        // a kick out to the side, leaning away from it, one hand to the sky
        this.standOn(B, -0.18, 0.3); lift(-0.12, 1.3, 0.05);
        this.set('torso', 0.05, 0, q * (0.38 + wob * 0.5));
        limb('arm', A, 0, 0, 1.25 + wob); limb('arm', B, 0, 0, 2.55 - wob); this.set('foreL', -0.05, 0, 0); this.set('foreR', -0.05, 0, 0);
        break;
      case 'backwards': {
        // in and out like a pair of scissors, looking back over a shoulder
        const u = 0.5 - 0.5 * Math.cos(g.t * 5.2), k = 0.42 + u * 0.4;
        for (const s of ['L', 'R'] as const) { limb('leg', s, -k * 0.9, 0.45 - u * 0.9, 0.02 + u * 0.62); this.set(`shin${s}`, k * 1.7, 0, 0); }
        this.hipT[1] = -0.05 - u * 0.14;
        this.set('torso', 0.34, 0, 0); over();
        limb('arm', A, 0.45, 0, 0.95 + wob); limb('arm', B, -0.75, 0, 0.7 - wob); this.set('foreL', -0.35, 0, 0); this.set('foreR', -0.35, 0, 0);
        break;
      }
      case 'moonwalk': {
        // one foot flat and sliding back, the other up on its toe; change on the beat
        const w = Math.sin(beat * Math.PI), slide = Math.sin(beat * Math.PI - 0.9), up = Math.max(0, w), dn = Math.max(0, -w);
        this.set('legL', -0.12 - slide * 0.42 - up * 0.4, 0, 0.04); this.set('shinL', 0.12 + up * 1.25, 0, 0); this.heel[0] = up;
        this.set('legR', -0.12 + slide * 0.42 - dn * 0.4, 0, -0.04); this.set('shinR', 0.12 + dn * 1.25, 0, 0); this.heel[1] = dn;
        this.hipT[1] = -0.05;
        this.set('torso', 0.14, slide * 0.12, 0);
        this.set('armL', 0.1 + slide * 0.4, 0, 0.16); this.set('armR', 0.1 - slide * 0.4, 0, -0.16); this.set('foreL', -0.35, 0, 0); this.set('foreR', -0.35, 0, 0);
        // hand to the brim
        limb('arm', A, -2.1, 0.4, 0.35); this.set(`fore${A}`, -1.75, 0, 0);
        this.add('head', 0.2 + Math.pow(Math.sin(ph * Math.PI), 3) * 0.15, 0, 0);
        break;
      }
      case 'backleg':
        // backwards with a leg out in front, where you've been
        this.standOn(B, -0.4, 0.65); lift(-1.05, 0.1, 0.1);
        this.set('torso', 0.12, 0, wob); over();
        limb('arm', A, -0.2, 0, 1.4 + wob); limb('arm', B, -0.2, 0, 1.4 - wob); this.set('foreL', -0.12, 0, 0); this.set('foreR', -0.12, 0, 0);
        break;
      default: this.dance(g.id, beat, ph);
    }
    this.add('body', 0, 0, -lean * 0.35);
  }

  /**
   * One beat-locked dance pose. Axes as everywhere here: leg x < 0 lifts the thigh forward, shin x
   * bends the knee; arm x < 0 raises the arm forward, arm z opens it out to the side (+ for the
   * left, - for the right); fore x < 0 bends the elbow; torso/body y turns, z leans sideways.
   */
  private dance(d: Dance, beat: number, ph: number) {
    const pi = Math.PI;
    const s = Math.sin(beat * pi); // swaps side every beat
    const b = Math.pow(Math.sin(ph * pi), 2); // bounce within the beat
    const L = Math.max(0, s), R = Math.max(0, -s);
    for (const j of JOINTS) if (j !== 'head') this.set(j, 0, 0, 0);
    switch (d) {
      case 'toprock': {
        // b-boy top rock: cross-steps in front, arms opening and closing, shoulders leading
        this.hipT[1] = -0.08 - b * 0.06;
        this.set('legL', -0.3 - L * 0.5, 0, 0.12 - L * 0.32); this.set('shinL', 0.4 + L * 0.5, 0, 0);
        this.set('legR', -0.3 - R * 0.5, 0, -0.12 + R * 0.32); this.set('shinR', 0.4 + R * 0.5, 0, 0);
        this.set('torso', 0.28, s * 0.4, 0);
        this.set('armL', -0.7, 0, 0.5 + s * 0.55); this.set('foreL', -1.3, 0, 0);
        this.set('armR', -0.7, 0, -0.5 + s * 0.55); this.set('foreR', -1.3, 0, 0);
        this.add('head', 0.1, -s * 0.25, 0);
        break;
      }
      case 'runningman': {
        // one knee up while the other foot slides back, arms pumping
        this.hipT[1] = -0.04 - b * 0.08;
        this.set('legL', -1.15 * L + 0.35 * R, 0, 0.05); this.set('shinL', 0.25 + 1.4 * L, 0, 0);
        this.set('legR', -1.15 * R + 0.35 * L, 0, -0.05); this.set('shinR', 0.25 + 1.4 * R, 0, 0);
        this.set('torso', 0.15, 0, 0);
        this.set('armL', 0.6 * L - 0.9 * R, 0, 0.18); this.set('foreL', -1.5, 0, 0);
        this.set('armR', 0.6 * R - 0.9 * L, 0, -0.18); this.set('foreR', -1.5, 0, 0);
        break;
      }
      case 'wave': {
        // arms out wide, a ripple running from one hand across the shoulders to the other
        const w = beat * pi * 0.5;
        this.hipT[1] = -0.1 + Math.sin(w * 2) * 0.03;
        this.set('legL', -0.3, 0, 0.12); this.set('legR', -0.3, 0, -0.12);
        this.set('shinL', 0.5, 0, 0); this.set('shinR', 0.5, 0, 0);
        this.set('armL', 0, 0, 1.4 + Math.sin(w) * 0.4); this.set('foreL', Math.sin(w - 0.5) * 0.6, 0, 0); this.set('handL', Math.sin(w - 0.9) * 0.6, 0, 0);
        this.set('armR', 0, 0, -1.4 + Math.sin(w - 1.8) * 0.4); this.set('foreR', Math.sin(w - 2.3) * 0.6, 0, 0); this.set('handR', Math.sin(w - 2.7) * 0.6, 0, 0);
        this.set('torso', 0.05, 0, Math.sin(w - 0.9) * 0.18);
        this.add('head', 0, 0, Math.sin(w - 1.1) * 0.22);
        break;
      }
      case 'twostep': {
        // side to side, weight shifting, finger snaps on the off-beat
        const side = Math.sin(beat * pi * 0.5);
        this.hipT[0] = side * 0.1; this.hipT[1] = -0.08 - b * 0.05;
        this.set('legL', -0.25, 0, 0.12 + Math.max(0, -side) * 0.25); this.set('shinL', 0.4 + Math.max(0, -side) * 0.35, 0, 0);
        this.set('legR', -0.25, 0, -0.12 - Math.max(0, side) * 0.25); this.set('shinR', 0.4 + Math.max(0, side) * 0.35, 0, 0);
        this.set('torso', 0.1, side * 0.25, -side * 0.08);
        const snap = Math.pow(Math.max(0, Math.sin((ph + 0.5) * pi * 2)), 6);
        this.set('armL', -0.45, 0, 0.3); this.set('foreL', -1.5 - snap * 0.3, 0, 0); this.set('handL', snap * 0.6, 0, 0);
        this.set('armR', -0.45, 0, -0.3); this.set('foreR', -1.5 - snap * 0.3, 0, 0); this.set('handR', snap * 0.6, 0, 0);
        this.add('head', b * 0.18, side * 0.2, 0);
        break;
      }
      case 'hops': {
        // bouncing on the spot, arms up in a V, knees tucking at the top
        const up = Math.sin(ph * pi);
        this.hipT[1] = -0.12 + up * 0.22;
        this.set('legL', -0.3 - up * 0.4, 0, 0.1); this.set('legR', -0.3 - up * 0.4, 0, -0.1);
        this.set('shinL', 0.6 + up * 0.7, 0, 0); this.set('shinR', 0.6 + up * 0.7, 0, 0);
        this.set('armL', 0, 0, 2.5 + Math.sin(beat * pi * 2) * 0.25); this.set('armR', 0, 0, -2.5 - Math.sin(beat * pi * 2) * 0.25);
        this.set('foreL', -0.2, 0, 0); this.set('foreR', -0.2, 0, 0);
        this.add('head', -0.15, 0, s * 0.2);
        break;
      }
      case 'cheer': {
        // alternating punches to the sky with a kick to match
        this.hipT[1] = -0.06 - b * 0.06;
        this.set('armL', -2.9 * L, 0, 0.25 + R * 0.4); this.set('foreL', -1.6 * (1 - L), 0, 0);
        this.set('armR', -2.9 * R, 0, -0.25 - L * 0.4); this.set('foreR', -1.6 * (1 - R), 0, 0);
        this.set('legL', -0.25 - R * 0.6, 0, 0.1); this.set('shinL', 0.4 + R * 0.3, 0, 0);
        this.set('legR', -0.25 - L * 0.6, 0, -0.1); this.set('shinR', 0.4 + L * 0.3, 0, 0);
        this.set('torso', 0.05, s * 0.2, -s * 0.08);
        this.add('head', -0.2, 0, 0);
        break;
      }
      case 'nod': {
        // too cool to dance: hands in pockets, weight on one hip, a deep head nod on every beat
        this.hipT[0] = 0.05; this.hipT[1] = -0.05;
        this.set('legL', -0.15, 0.2, 0.08); this.set('shinL', 0.2, 0, 0);
        this.set('legR', -0.45, -0.3, -0.18); this.set('shinR', 0.7, 0, 0);
        this.set('torso', -0.1, 0.15, 0.05);
        // hands in pockets, shoulders rolling with the nod
        const sh = Math.pow(Math.sin(ph * pi), 3);
        this.set('armL', 0.18 - sh * 0.06, 0, 0.14); this.set('foreL', -0.35, 0, 0); this.set('handL', 0.3, 0, 0);
        this.set('armR', 0.18 - sh * 0.06, 0, -0.14); this.set('foreR', -0.35, 0, 0); this.set('handR', 0.3, 0, 0);
        this.add('head', Math.pow(Math.sin(ph * pi), 3) * 0.35 - 0.05, 0.15, 0);
        break;
      }
      case 'robot': {
        // a new stiff pose snapped on every beat
        const poses: [number, number, number, number, number, number, number, number][] = [
          // armLx, armLz, foreL, armRx, armRz, foreR, torsoY, headY
          [0, 1.5, -1.57, 0, -0.2, 0, 0.45, -0.55],
          [-1.5, 0.1, 0, -1.5, -0.1, 0, 0, 0],
          [0, 0.2, 0, 0, -1.5, -1.57, -0.45, 0.55],
          [0, 0.25, -1.57, 0, -0.25, -1.57, 0, 0],
        ];
        const p = poses[Math.floor(beat) & 3], hit = Math.max(0, 1 - ph * 6);
        this.hipT[1] = -0.06 - hit * 0.05;
        this.set('armL', p[0], 0, p[1]); this.set('foreL', p[2], 0, 0);
        this.set('armR', p[3], 0, p[4]); this.set('foreR', p[5], 0, 0);
        this.set('torso', 0.02, p[6], 0);
        this.set('legL', -0.2, 0, 0.12); this.set('legR', -0.2, 0, -0.12);
        this.set('shinL', 0.3, 0, 0); this.set('shinR', 0.3, 0, 0);
        this.add('head', 0, p[7], 0);
        break;
      }
    }
  }

  // -------------------------------------------------------------------------
  /** a walk with a bit of a strut: heel out in front, knee through, shoulders against the hips */
  private walking(ph: number) {
    const s = Math.sin(ph), c = Math.cos(ph);
    this.set('legL', -0.06 - s * 0.46, 0.1, 0.04); this.set('legR', -0.06 + s * 0.46, -0.1, -0.04);
    // the knee folds while the leg swings through
    this.set('shinL', 0.14 + Math.max(0, c) * 0.8, 0, 0); this.set('shinR', 0.14 + Math.max(0, -c) * 0.8, 0, 0);
    this.hipT[0] = -c * 0.03; this.hipT[1] = -0.02 - s * s * 0.055;
    this.set('body', 0, -s * 0.1, c * 0.03);
    this.set('torso', 0.05, s * 0.24, -c * 0.05);
    this.set('armL', 0.05 + s * 0.6, 0, 0.16); this.set('armR', 0.05 - s * 0.6, 0, -0.16);
    this.set('foreL', -0.45 + Math.min(0, s) * 0.4, 0, 0); this.set('foreR', -0.45 - Math.max(0, s) * 0.4, 0, 0);
  }

  /** flat to the wall, hand over hand, the knee on the other side coming up after it */
  private climbing(ph: number) {
    const s = Math.sin(ph), l = (1 + s) / 2, r = 1 - l;
    this.set('body', 0.05, 0, s * 0.07); this.set('torso', -0.06, 0, -s * 0.12); this.set('head', -0.28, 0, 0);
    this.set('armL', -2.05 - l * 0.85, 0, 0.12 + r * 0.22); this.set('armR', -2.05 - r * 0.85, 0, -0.12 - l * 0.22);
    this.set('foreL', -0.25 - r * 1.05, 0, 0); this.set('foreR', -0.25 - l * 1.05, 0, 0);
    this.set('legL', -0.35 - r * 1.15, 0.35, 0.18); this.set('legR', -0.35 - l * 1.15, -0.35, -0.18);
    this.set('shinL', 0.6 + r * 1.2, 0, 0); this.set('shinR', 0.6 + l * 1.2, 0, 0);
    this.hipT[2] = 0.06;
  }

  /** down on your haunches with a hand to each boot, a tug at them, and up again */
  private changing(u: number) {
    const k = clamp(Math.min(u / 0.24, (1 - u) / 0.24), 0, 1), e = k * k * (3 - 2 * k), tug = Math.sin(u * 42) * 0.09 * e;
    this.hipT[1] = -0.5 * e; this.hipT[2] = -0.12 * e;
    this.set('legL', -1.95 * e, 0.25 * e, 0.22 * e); this.set('legR', -1.95 * e, -0.25 * e, -0.22 * e);
    this.set('shinL', 2.15 * e, 0, 0); this.set('shinR', 2.15 * e, 0, 0);
    this.set('body', 0.18 * e, 0, 0); this.set('torso', 0.72 * e, 0, tug * 0.5); this.set('head', 0.2 * e, 0, 0);
    this.set('armL', -0.85 * e + tug, 0, 0.1); this.set('armR', -0.85 * e - tug, 0, -0.1);
    this.set('foreL', -0.25 * e, 0, 0); this.set('foreR', -0.25 * e, 0, 0);
  }

  /** at the wall with a can: a stance and a way of moving for each part of it, all of it on the beat */
  private painting(p: NonNullable<AnimInput['paint']>, ph: number) {
    const bob = Math.sin(ph * Math.PI), t = this.t, /* (from here on, over 0 is to the left of the body) */ x = -clamp(p.x, -1.2, 1.2), y = clamp(p.y, -1, 1), down = p.roof ? 1 : 0;
    // feet apart, knees loose, down a little on every beat; the lower the paint the deeper the crouch
    const deep = 0.1 + 0.07 * bob + (p.roof ? 0.12 : Math.max(0, -y) * 0.3) + (p.at === 'sketch' ? 0.06 : 0);
    const legs = (k: number, wide: number, lean = 0) => { const a = Math.acos(clamp(1 - k, 0.2, 1)); this.hipT[1] = -k * 0.85; this.set('legL', -a, 0.15, wide + lean); this.set('legR', -a, -0.15, -wide + lean); this.set('shinL', a * 2, 0, 0); this.set('shinR', a * 2, 0, 0); };
    /** the can arm out at the paint: up and down it, across it */
    const aim = (stretch = 0) => { this.set('armR', lerp(-1.62 - y * 0.62, -0.85 - y * 0.25, down), 0, 0.1 + x * 0.55); this.set('foreR', -0.42 + stretch, 0, 0); this.set('handR', 0.15, 0, x * 0.3); };
    if (p.at === 'shake') {
      // the can going by your ear, the other hand on your hip, all of you in it
      legs(0.1 + 0.05 * bob, 0.17); const s = Math.sin(t * 36) * (p.on ? 1 : 0.35);
      this.set('torso', 0.05, 0.22, 0.1 + s * 0.02); this.set('armR', -1.15 + s * 0.16, 0, -0.42); this.set('foreR', -1.75 - s * 0.34, 0, 0); this.set('handR', s * 0.35, 0, 0);
      this.set('armL', 0.35, 0, 0.75); this.set('foreL', -1.45, 0, 0); this.set('head', 0.05, -0.35, -0.12 + s * 0.03);
    } else if (p.at === 'sketch') {
      // quick and loose from the shoulder, up on the toes for the high ones, your weight going with the line
      legs(deep, 0.24, -x * 0.12); aim(0.2); this.hipT[0] = x * 0.09;
      this.set('torso', 0.12 + down * 0.45, x * 0.3, -x * 0.12); this.set('armL', 0.35, 0, 0.55 - x * 0.3); this.set('foreL', -0.6, 0, 0);
      if (y > 0.3 && !p.roof) this.heel[0] = this.heel[1] = (y - 0.3) * 0.9;
    } else if (p.at === 'fill') {
      // long sweeps from the hips, side to side, the free arm out for balance
      const sway = p.on ? x : Math.sin(t * 2) * 0.2;
      legs(deep + 0.08, 0.34, -sway * 0.2); aim(0.34); this.hipT[0] = sway * 0.16;
      this.set('torso', 0.1 + down * 0.5, sway * 0.45, -sway * 0.24); this.set('armL', -0.15, 0, 1.15 + sway * 0.35); this.set('foreL', -0.35, 0, 0); this.set('head', 0, 0, -sway * 0.12);
    } else if (p.at === 'outline') {
      // in close, a hand on the wall, nothing moving but the wrist
      legs(deep + 0.05, 0.2); aim(-0.45); this.set('handR', 0.2 + Math.sin(t * 9) * 0.1, 0, x * 0.4);
      this.set('torso', 0.3 + down * 0.35, -0.12, 0.05); this.set('head', 0.05, 0, -0.16);
      if (p.roof) { this.set('armL', -0.7, 0, 0.2); this.set('foreL', -0.5, 0, 0); } else { this.set('armL', -1.45, 0, 0.42); this.set('foreL', -0.5, 0, 0); this.set('handL', -0.75, 0, 0); }
    } else if (p.at === 'sign') {
      // wound up, then the whole arm goes across
      const w = p.on ? 1 : -1; legs(0.14, 0.3, -w * 0.12); this.hipT[0] = -w * 0.1;
      this.set('torso', 0.08 + down * 0.4, -w * 0.5, w * 0.14); this.set('armR', lerp(-1.7, -0.95, down), 0, p.on ? -0.7 : 0.75); this.set('foreR', p.on ? -0.1 : -1.1, 0, 0); this.set('armL', 0.3, 0, 0.8 + w * 0.25); this.set('foreL', -0.6, 0, 0);
    } else if (p.at === 'done') {
      // a step back, arms folded, a nod at it
      legs(0.03 + 0.03 * bob, 0.16, 0.05); this.set('torso', -0.09, 0.12, 0.03); this.set('armL', -0.75, 0.2, -0.42); this.set('armR', -0.75, -0.2, 0.42); this.set('foreL', -1.5, 0.75, 0); this.set('foreR', -1.5, -0.75, 0); this.set('head', 0.02 + bob * 0.16, 0.08, -0.08);
    } else if (p.at === 'flop') {
      // a hand to the forehead
      legs(0.05, 0.12); this.set('torso', 0.32, 0, 0); this.set('armR', -1.6, 0, -0.35); this.set('foreR', -2.05, 0.4, 0); this.set('armL', 0.1, 0, 0.12); this.set('foreL', -0.2, 0, 0); this.set('head', 0.42, Math.sin(t * 7) * 0.18, 0);
    } else {
      legs(0.05 + 0.05 * bob, 0.18); this.set('torso', 0.06, 0, Math.sin(t * 1.6) * 0.04); this.set('armR', -0.5, 0, -0.2); this.set('foreR', -1.1, 0, 0); this.set('armL', 0.1, 0, 0.3); this.set('foreL', -0.4, 0, 0); this.set('head', -0.12, 0.1, 0);
    }
  }
  /** a jolt through the can arm and the shoulders: a note landed, or it went wrong */
  jab(hard = 1, x = 0) { this.kick('armR', 0, -5 * hard); this.kick('foreR', 0, 5 * hard); this.kick('torso', 1, -x * 4); this.kick('torso', 0, 1.5 * hard); this.squash.v += 1.6 * hard; }

  /** the arms are taken up by what's being carried, whatever the legs do */
  private carrying(how: 'shoulder' | 'hand' | 'overhead') {
    const t = this.tgt;
    if (how === 'shoulder') {
      // upper arm out in front, forearm straight up, the hand round the front corner; back kept straight
      this.set('armR', -1.5 - t.torso[0] * 0.3, 0.05, -0.12); this.set('foreR', -1.5, 0, 0); this.set('handR', 0.2, 0, 0);
      t.torso[0] *= 0.45; t.torso[2] *= 0.5;
      this.add('head', 0, 0, -0.1);
    } else if (how === 'hand') {
      // a straight arm held clear of the leg, leaning away from the weight
      const sw = clamp(t.armR[0], -0.6, 0.6) * 0.15;
      t.torso[0] *= 0.5; t.torso[2] += 0.07;
      this.set('armR', sw - t.torso[0], 0, -0.3); this.set('foreR', -0.06, 0, 0); this.set('handR', 0.06 - sw, 0, 0.23);
    } else {
      t.torso[0] *= 0.3;
      this.set('armL', -2.95, 0, 0.1); this.set('armR', -2.95, 0, -0.1);
      this.set('foreL', -0.12, 0, 0); this.set('foreR', -0.12, 0, 0); this.set('handL', 0, 0, 0); this.set('handR', 0, 0, 0);
    }
  }

  private locomotion(dt: number, a: AnimInput, speedK: number, beat: number, beatPh: number) {
    if (a.walk !== undefined && a.speed > 0.25) { this.walking(a.walk); return; }
    if (a.guard) {
      // defensive stance: hips low, feet wide, chest up, arms out and active, a little shuffle
      const sh = Math.sin(this.t * 9) * clamp(a.speed / 4, 0, 1);
      this.hipT[1] = -0.4 + Math.abs(sh) * 0.03;
      this.hipT[0] = sh * 0.04;
      this.set('legL', -0.7, 0.2, 0.5 + sh * 0.08); this.set('legR', -0.7, -0.2, -0.5 + sh * 0.08);
      this.set('shinL', 1.3, 0, 0); this.set('shinR', 1.3, 0, 0);
      this.set('torso', 0.38, 0, -sh * 0.05);
      const wave = Math.sin(this.t * 3.1 + this.idleSeed) * 0.25;
      this.set('armL', -0.9 + wave, 0, 1.15); this.set('armR', -0.9 - wave, 0, -1.15);
      this.set('foreL', -0.45, 0, 0); this.set('foreR', -0.45, 0, 0);
      this.set('handL', -0.3, 0, 0); this.set('handR', -0.3, 0, 0);
      this.add('head', -0.2, 0, 0);
      return;
    }
    const stroking = a.push * clamp(a.speed / 3, 0, 1);
    this.stroke += (stroking - this.stroke) * Math.min(1, dt * 5);
    // on the thrusters the legs stop pushing altogether: the boots are doing the work
    this.jet += ((a.boost && a.speed > 0.9 && !a.hasBall ? 1 : 0) - this.jet) * Math.min(1, dt * 11);
    const J = this.jet, A = this.stroke * (1 - J);
    const freq = 0.62 + a.speed * 0.045;
    this.phase += dt * freq * Math.PI * 2 * Math.max(0.35, this.stroke);
    const s = Math.sin(this.phase);
    if (Math.sign(s) !== this.strokeSign) { this.strokeSign = Math.sign(s); if (this.stroke > 0.35 && a.speed > 2) this.strokes++; }
    // shaped push curves: fast extension, slower recovery
    const pL = Math.pow(Math.max(0, s), 1.4), pR = Math.pow(Math.max(0, -s), 1.4);
    // the leg that's just pushed comes in again folded up behind, before it's set down
    const turnOf = (off: number) => { const q = ((this.phase - off) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2); return q > Math.PI && q < Math.PI * 1.7 ? Math.sin((q - Math.PI) / 0.7) : 0; };
    const rL = turnOf(0), rR = turnOf(Math.PI);
    const crouch = 0.26 + speedK * 0.24;
    const bend = 0.54 + crouch * 1.1;

    if (a.speed < 0.9 && !a.hasBall) {
      // ---- idle: groove to the beat with a weight shift every two beats
      const b = Math.pow(Math.sin(beatPh * Math.PI), 2);
      const side = Math.sin(beat * Math.PI) ;
      this.hipT[0] = side * 0.07; this.set('body', 0, 0, -side * 0.035);
      this.hipT[1] = -0.06 - b * 0.05;
      this.set('legL', -0.25 - b * 0.12, 0.25, 0.1 + Math.max(0, side) * 0.05);
      this.set('legR', -0.25 - b * 0.12, -0.25, -0.1 - Math.max(0, -side) * 0.05);
      this.set('shinL', 0.45 + b * 0.25, 0, 0);
      this.set('shinR', 0.45 + b * 0.25, 0, 0);
      this.set('torso', 0.12 + b * 0.06, Math.sin(beat * Math.PI * 0.5 + this.idleSeed) * 0.12, -side * 0.05);
      this.set('armL', 0.1 + b * 0.1, 0, 0.22 + b * 0.08);
      this.set('armR', 0.1 + b * 0.1, 0, -0.22 - b * 0.08);
      this.set('foreL', -0.55 - b * 0.2, 0, 0);
      this.set('foreR', -0.55 - b * 0.2, 0, 0);
      // breathing, and every so often a glance around or a neck roll
      const t = this.t + this.idleSeed;
      const breath = Math.sin(t * 1.7);
      this.add('torso', breath * 0.025, 0, 0);
      this.add('armL', 0, 0, breath * 0.03); this.add('armR', 0, 0, -breath * 0.03);
      const glance = Math.sin(t * 0.37) * Math.sin(t * 0.23 + 1.3);
      this.add('head', 0, smoothstep(0.25, 0.6, Math.abs(glance)) * Math.sign(glance) * 0.75, 0);
      const roll = smoothstep(0.82, 0.97, Math.sin(t * 0.19 + 2));
      if (roll > 0) this.add('head', Math.sin(t * 3) * 0.2 * roll, 0, Math.cos(t * 3) * 0.25 * roll);
      // stood still a while: break into a dance (the springs carry the pose across)
      if (this.dances.length && this.idleT > DANCE_AFTER && !(a.tired && a.tired > 0.2)) {
        const k = Math.floor((this.idleT - DANCE_AFTER) / DANCE_LEN) % this.dances.length;
        this.dance(this.dances[k], beat, beatPh);
      }
      return;
    }

    if (a.brake && a.speed > 2) {
      // ---- power slide: hips swing sideways, deep crouch, arms out for balance
      this.set('body', 0, -1.15, 0.15);
      this.set('torso', 0.45, 0.85, 0.1);
      this.set('legL', -0.9, 0.3, 0.55);
      this.set('legR', 0.1, -0.4, -0.25);
      this.set('shinL', 1.0, 0, 0);
      this.set('shinR', 1.5, 0, 0);
      this.set('armL', -0.6, 0, 1.2);
      this.set('armR', -0.3, 0, -1.0);
      this.set('foreL', -0.3, 0, 0); this.set('foreR', -0.5, 0, 0);
      this.hipT[1] = -0.3;
      // the wheels chattering up through you, harder the faster you were going
      const j = smoothstep(2, 11, a.speed), z = Math.sin(this.t * 67) * j, z2 = Math.sin(this.t * 53 + 1) * j;
      this.hipT[1] += z * 0.012; this.add('torso', z2 * 0.03, 0, z * 0.03 + j * 0.12); this.add('armL', z * 0.08, 0, j * 0.25); this.add('armR', z2 * 0.08, 0, 0); this.add('head', z2 * 0.03, 0.35, 0);
      return;
    }

    // ---- stroke: push leg extends out and back, glide leg bends under the body
    // coasting: one foot ahead of the other, changing over every few seconds, weaving a little; lower the faster
    const lazy = 1 - A, slow = this.t * 0.9 + this.idleSeed, ahead = Math.tanh(Math.sin(slow * 0.7) * 3), weave = Math.sin(slow * 1.9) * lazy, tuck = lazy * smoothstep(0.7, 1.25, speedK);
    const glideBias = lazy * 0.2 * ahead;
    this.set('legL', -bend * 0.55 + (pL * 0.98 + rL * 0.3) * A - glideBias - tuck * 0.2, pL * 0.5 * A, 0.05 + pL * 0.66 * A);
    this.set('legR', -bend * 0.55 + (pR * 0.98 + rR * 0.3) * A + glideBias - tuck * 0.2, -pR * 0.5 * A, -0.05 - pR * 0.66 * A);
    this.set('shinL', bend * (1 - 0.88 * pL * A + 0.28 * pR * A) + rL * 0.85 * A + Math.max(0, glideBias) * 0.5 + tuck * 0.35, 0, 0);
    this.set('shinR', bend * (1 - 0.88 * pR * A + 0.28 * pL * A) + rR * 0.85 * A + Math.max(0, -glideBias) * 0.5 + tuck * 0.35, 0, 0);
    // the weight's over the leg that's gliding, all of it
    this.hipT[0] = (pR - pL) * 0.12 * A + weave * 0.035;
    this.hipT[1] = -crouch * 0.26 - Math.abs(s) * 0.05 * A - tuck * 0.06;
    this.set('torso', 0.24 + speedK * 0.34 + crouch * 0.25 + Math.abs(s) * 0.07 * A + tuck * 0.16, (pL - pR) * 0.4 * A + weave * 0.1, (pR - pL) * 0.1 * A - weave * 0.05);
    this.add('body', 0, (pL - pR) * 0.08 * A, (pL - pR) * 0.07 * A - weave * 0.03);

    // arms swing across the body opposite the pushing leg
    const k = 0.3 + 0.7 * A;
    this.set('armL', 0.15 + (pL * 1.2 - pR * 1.35) * k + weave * 0.12 + tuck * 0.35, -pR * 0.6 * k, 0.2 + pL * 0.28 * k + lazy * 0.14);
    this.set('armR', 0.15 + (pR * 1.2 - pL * 1.35) * k - weave * 0.12 + tuck * 0.35, pL * 0.6 * k, -0.2 - pR * 0.28 * k - lazy * 0.14);
    this.set('foreL', -0.4 - pR * 0.95 * k - lazy * 0.15, 0, 0);
    this.set('foreR', -0.4 - pL * 0.95 * k - lazy * 0.15, 0, 0);
    if (J > 0.01) this.thrust(a, J);

    // lean into turns and look where you're going; inside leg bends more
    this.add('body', 0, 0, -a.lean * 0.5);
    this.add('head', 0, a.lean * 0.35, a.lean * 0.12);
    // the head rides out the stroke a little (stays steadier than the shoulders)
    this.add('head', -Math.abs(s) * 0.05 * A, -(pL - pR) * 0.2 * A, 0);
    if (a.lean > 0) this.add('shinL', a.lean * 0.4, 0, 0); else this.add('shinR', -a.lean * 0.4, 0, 0);
    this.add('torso', 0, 0, -a.lean * 0.15);
    // a hard one's carved: down on the inside leg, the outside one straight, shoulders level, a hand out to the ground
    const c = smoothstep(0.35, 0.85, Math.abs(a.lean)) * smoothstep(3, 6, a.speed) * (1 - J * 0.6);
    if (c > 0.01) {
      this.deep = true;
      const q = Math.sign(a.lean), I = q > 0 ? 'L' : 'R', O = q > 0 ? 'R' : 'L';
      this.mix(`leg${I}`, -1.05, 0, q * 0.02, c); this.mix(`shin${I}`, 1.5, 0, 0, c);
      this.mix(`leg${O}`, -0.12, 0, -q * 0.52, c); this.mix(`shin${O}`, 0.16, 0, 0, c);
      this.hipT[1] = lerp(this.hipT[1], -0.26, c); this.add('body', 0, 0, -q * 0.1 * c);
      this.add('torso', 0.12 * c, q * 0.3 * c, q * 0.34 * c); this.add('head', 0, q * 0.2 * c, q * 0.1 * c);
      this.mix(`arm${I}`, -0.1, 0, q * 0.95, c); this.mix(`fore${I}`, -0.1, 0, 0, c); this.mix(`arm${O}`, 0.35, 0, -q * 1.35, c); this.mix(`fore${O}`, -0.35, 0, 0, c);
    }
  }

  /**
   * Carried by the thrusters: one foot planted ahead of the other, low and still, the arms swept
   * back as a pair of rudders, everything buzzing a little with the engines.
   */
  private thrust(a: AnimInput, k: number) {
    const buzz = Math.sin(this.t * 71) * 0.022, sway = Math.sin(this.t * 3.1 + this.idleSeed) * 0.05, L = a.lean;
    this.mix('legL', -1.0, 0.1, 0.13, k); this.mix('shinL', 1.15, 0, 0, k);
    this.mix('legR', -0.2, -0.12, -0.13, k); this.mix('shinR', 1.35, 0, 0, k);
    this.hipT[0] = lerp(this.hipT[0], 0, k); this.hipT[1] = lerp(this.hipT[1], -0.19 + buzz * 0.2, k);
    this.mix('torso', 0.62 + buzz, 0.16, sway * 0.5, k);
    this.mix('armL', 0.95 + buzz, 0, 0.5 + sway + L * 0.45, k); this.mix('armR', 0.95 - buzz, 0, -0.5 + sway + L * 0.45, k);
    this.mix('foreL', -0.18, 0, 0, k); this.mix('foreR', -0.18, 0, 0, k);
    this.mix('handL', 0.35, 0, 0, k); this.mix('handR', 0.35, 0, 0, k);
    this.add('body', 0, 0, -L * 0.22 * k);
    this.add('head', 0, -0.12 * k, 0);
  }

  /** out of breath: stooped, head hanging, arms slack, shoulders heaving; stopped, hands on knees */
  private winded(a: AnimInput, k: number) {
    const still = smoothstep(2.5, 0.6, a.speed);
    const pant = Math.sin(this.t * 9 + this.idleSeed), slow = Math.sin(this.t * 2.2);
    const heave = pant * (0.05 + 0.04 * still);
    this.mix('torso', 0.55 + still * 0.45 + heave, 0, 0, k);
    this.mix('head', 0.45 + slow * 0.08, slow * 0.1 * still, 0, k);
    // arms dangle and sway with the stride; hands rest on the knees when stopped
    this.mix('armL', 0.1 + still * 0.9, 0, 0.15, k * 0.9);
    this.mix('armR', 0.1 + still * 0.9, 0, -0.15, k * 0.9);
    this.mix('foreL', -0.2 - still * 0.5, 0, 0, k * 0.9);
    this.mix('foreR', -0.2 - still * 0.5, 0, 0, k * 0.9);
    this.mix('legL', -0.5 - still * 0.25, 0.1, 0.1, k * still);
    this.mix('legR', -0.5 - still * 0.25, -0.1, -0.1, k * still);
    this.mix('shinL', 0.8 + still * 0.3, 0, 0, k * still);
    this.mix('shinR', 0.8 + still * 0.3, 0, 0, k * still);
    this.hipT[1] += -0.05 * k * still;
  }

  private air(a: AnimInput) {
    const rising = smoothstep(0, 4, a.velY);
    const tuck = (1 - rising) * smoothstep(-7, -1, a.velY) + (a.spinning || a.vert ? 0.6 : 0);
    const land = smoothstep(-3, -9, a.velY); // reach for the ground when falling fast
    const T = clamp(tuck - land * 0.6, 0, 1);
    this.hipT[1] = -0.05;
    this.set('legL', -0.3 - T * 1.0, 0.1, 0.1);
    this.set('legR', -0.15 - T * 0.85, -0.1, -0.1);
    this.set('shinL', 0.5 + T * 0.75, 0, 0);
    this.set('shinR', 0.35 + T * 0.8, 0, 0);
    this.set('torso', 0.15 + T * 0.35, 0, 0);
    // arms: up and out on the rise, balance on the way down
    this.set('armL', -0.7 * rising - 0.3, 0, 0.7 + rising * 0.4);
    this.set('armR', -0.7 * rising - 0.3, 0, -0.7 - rising * 0.4);
    this.set('foreL', -0.3, 0, 0); this.set('foreR', -0.3, 0, 0);
    // off the ground: everything thrown upwards, right down to the toes
    const j = this.since('jump'), up = j < 0.34 ? (1 - smoothstep(0.12, 0.34, j)) * smoothstep(0, 3, a.velY) : 0;
    if (up > 0) {
      this.mix('legL', 0.12, 0, 0.05, up); this.mix('legR', 0.28, 0, -0.05, up); this.mix('shinL', 0.05, 0, 0, up); this.mix('shinR', 0.3, 0, 0, up);
      this.mix('torso', -0.12, 0, 0, up); this.mix('armL', -2.35, 0, 0.45, up); this.mix('armR', -2.0, 0, -0.6, up); this.mix('head', -0.2, 0, 0, up);
    }
    // a long way down: arms going round, legs running on nothing; then feet out for it, eyes on the ground
    const high = a.high ?? 0, drop = smoothstep(-6.5, -10.5, a.velY), flail = drop * smoothstep(2.5, 5, high) * (a.posing || a.spinning ? 0 : 1), brace = drop * (1 - smoothstep(1.8, 4, high));
    if (flail > 0.01) {
      const w = this.t * 11.5, r = this.t * 9;
      this.mix('armL', Math.sin(w) * 1.1 - 1.5, 0, 0.95 + Math.cos(w) * 0.5, flail); this.mix('armR', Math.sin(w + 2.4) * 1.1 - 1.5, 0, -0.95 - Math.cos(w + 2.4) * 0.5, flail);
      this.mix('legL', -0.55 + Math.sin(r) * 0.65, 0, 0.16, flail); this.mix('legR', -0.55 - Math.sin(r) * 0.65, 0, -0.16, flail); this.mix('shinL', 0.85 + Math.cos(r) * 0.55, 0, 0, flail); this.mix('shinR', 0.85 - Math.cos(r) * 0.55, 0, 0, flail);
      this.mix('torso', -0.05, Math.sin(w * 0.5) * 0.2, Math.sin(r * 0.5) * 0.12, flail); this.mix('head', 0.35, 0, 0, flail);
    }
    if (brace > 0.01) {
      this.mix('legL', -0.62, 0, 0.16, brace); this.mix('legR', -0.42, 0, -0.16, brace); this.mix('shinL', 0.55, 0, 0, brace); this.mix('shinR', 0.6, 0, 0, brace);
      this.mix('torso', 0.38, 0, 0, brace); this.mix('armL', -0.75, 0, 1.25, brace); this.mix('armR', -0.75, 0, -1.25, brace); this.mix('head', 0.25, 0, 0, brace);
    }

    const showPose = a.posing || ((a.spinning || a.vert) && !a.hasBall);
    if (showPose) {
      // a chosen trick holds firmly until it's time to reach for the landing
      const g = a.posing ? clamp(0.95 - land * 0.8, 0, 1) : T;
      this.airPose(a.grab, g);
    }
  }

  /** trick style of this skater (set by the Skater) */
  style: TrickStyle = DEFAULT_STYLE;

  /** Blend toward a pose joint target, mirrored for goofy-footed skaters. */
  private mixP(j: Joint, x: number, y: number, z: number, w: number) {
    if (this.style.mirror) {
      const sw: Partial<Record<Joint, Joint>> = { armL: 'armR', armR: 'armL', foreL: 'foreR', foreR: 'foreL', handL: 'handR', handR: 'handL', legL: 'legR', legR: 'legL', shinL: 'shinR', shinR: 'shinL', footL: 'footR', footR: 'footL' };
      this.mix(sw[j] ?? j, x, -y, -z, w);
    } else this.mix(j, x, y, z, w);
  }

  private airPose(p: AirPose, g: number) {
    const st = this.style, tight = st.tight;
    const M = (j: Joint, x: number, y: number, z: number) => this.mixP(j, x, y, z, g);
    // shins scale with how tightly this skater tucks
    const shins = (l: number, r: number) => { M('shinL', l * tight, 0, 0); M('shinR', r * tight, 0, 0); };
    switch (p) {
      case 'mute': // fold over, right hand reaches across to the left skate
        M('torso', 1.0, 0.25, 0); M('legL', -1.45, 0.15, 0.15); M('legR', -1.35, -0.1, -0.12); shins(1.25, 1.2);
        M('armR', -0.95, 0.3, 0.35); M('foreR', -0.25, 0, 0); M('armL', -1.6, 0, 1.1); M('foreL', -0.2, 0, 0);
        break;
      case 'indy': // right hand grabs the outside of the right skate; left arm styles out
        M('torso', 0.95, -0.2, -0.15); M('legL', -1.4, 0.1, 0.2); M('legR', -1.3, -0.2, -0.3); shins(1.2, 1.15);
        M('armR', -1.0, 0, 0.05); M('foreR', -0.2, 0, 0); M('armL', -2.5, 0, 0.8); M('foreL', -0.15, 0, 0);
        break;
      case 'tail': // legs kicked back, reach behind
        M('legL', 0.35, 0.1, 0.15); M('legR', 0.25, -0.1, -0.15); shins(2.0, 2.1);
        M('armR', 1.0, 0, -0.4); M('foreR', -0.4, 0, 0); M('armL', -1.8, 0, 1.1); M('torso', -0.15, 0, 0);
        break;
      case 'superman': // stretched out flat, arms forward
        M('legL', 0.45, 0, 0.12); M('legR', 0.45, 0, -0.12); shins(0.2, 0.2);
        M('armL', -2.9, 0, 0.3); M('armR', -2.9, 0, -0.3); M('foreL', 0, 0, 0); M('foreR', 0, 0, 0); M('torso', 0.9, 0, 0);
        break;
      case 'japan': // knees tucked up behind, hand reaching back to the skate, other arm high
        M('torso', 0.6, 0.3, 0); M('legL', -0.9, 0.1, 0.2); M('legR', -0.6, -0.1, -0.15); shins(2.1, 2.0);
        M('armR', 0.55, 0.3, 0.45); M('foreR', -0.5, 0, 0); M('armL', -2.7, 0, 0.9); M('foreL', -0.1, 0, 0); M('head', -0.3, 0.3, 0);
        break;
      case 'stalefish': // back hand round behind the legs to the heel
        M('torso', 0.55, -0.35, 0); M('legL', -1.15, 0, 0.15); M('legR', -1.25, 0, -0.1); shins(1.6, 1.7);
        M('armR', 0.9, 0, -0.15); M('foreR', -0.35, 0, 0); M('armL', -1.5, 0, 1.25); M('foreL', -0.3, 0, 0);
        break;
      case 'rocket': // legs straight out in front, both hands to the skates
        M('legL', -1.65, 0, 0.08); M('legR', -1.65, 0, -0.08); shins(0.1, 0.1); M('torso', 0.95, 0, 0);
        M('armL', -1.35, 0, 0.12); M('armR', -1.35, 0, -0.12); M('foreL', -0.05, 0, 0); M('foreR', -0.05, 0, 0);
        break;
      case 'christ': // body straight, arms wide, chin up
        M('legL', -0.05, 0, 0.04); M('legR', -0.05, 0, -0.04); shins(0.12, 0.12); M('torso', -0.25, 0, 0);
        M('armL', -0.05, 0, 1.55); M('armR', -0.05, 0, -1.55); M('foreL', 0, 0, 0); M('foreR', 0, 0, 0); M('head', -0.35, 0, 0);
        break;
      case 'spread': // legs wide, arms up and out
        M('legL', -0.35, 0, 0.85); M('legR', -0.35, 0, -0.85); shins(0.25, 0.25); M('torso', -0.1, 0, 0);
        M('armL', -2.3, 0, 0.95); M('armR', -2.3, 0, -0.95); M('foreL', -0.1, 0, 0); M('foreR', -0.1, 0, 0);
        break;
      case 'daffy': // one leg forward, one back, arms opposite
        M('legL', -1.35, 0, 0.1); M('legR', 0.75, 0, -0.1); shins(0.1, 0.35); M('torso', 0.1, 0, 0);
        M('armL', 0.7, 0, 0.6); M('armR', -1.3, 0, -0.55); M('foreL', -0.2, 0, 0); M('foreR', -0.3, 0, 0);
        break;
      case 'toetouch': // straddle up in front, reach for the toes
        M('legL', -1.45, 0, 0.8); M('legR', -1.45, 0, -0.8); shins(0.05, 0.05); M('torso', 0.75, 0, 0);
        M('armL', -1.5, 0, 0.75); M('armR', -1.5, 0, -0.75); M('foreL', 0, 0, 0); M('foreR', 0, 0, 0);
        break;
      case 'kick': // flying kick: lead leg straight out, back leg tucked, guard up
        M('legR', -1.75, 0, -0.05); M('legL', -0.85, 0, 0.15); shins(1.8, 0.05); M('torso', -0.15, -0.3, 0);
        M('armR', 0.55, 0, -0.35); M('foreR', -1.4, 0, 0); M('armL', -1.4, 0, 0.35); M('foreL', -1.6, 0, 0); M('head', 0, -0.3, 0);
        break;
      case 'heelclick': // knees bend to one side, heels together, arms up
        M('body', 0, 0, 0.35); M('legL', -0.25, 0, -0.25); M('legR', -0.25, 0, -0.5); shins(1.3, 1.3);
        M('armL', -2.8, 0, 0.45); M('armR', -2.8, 0, -0.45); M('foreL', -0.3, 0, 0); M('foreR', -0.3, 0, 0);
        break;
      case 'tuck': // knees to the chest, arms hugging the shins (flips)
        M('legL', -1.75, 0, 0.1); M('legR', -1.75, 0, -0.1); shins(2.2, 2.2); M('torso', 0.9, 0, 0);
        M('armL', -1.05, 0, 0.3); M('armR', -1.05, 0, -0.3); M('foreL', -1.3, 0, 0); M('foreR', -1.3, 0, 0); M('head', 0.3, 0, 0);
        break;
      case 'layout': // straight, arched, arms overhead (layout flips)
        M('legL', 0.1, 0, 0.03); M('legR', 0.1, 0, -0.03); shins(0.05, 0.05); M('torso', -0.3, 0, 0);
        M('armL', -3.0, 0, 0.15); M('armR', -3.0, 0, -0.15); M('foreL', 0, 0, 0); M('foreR', 0, 0, 0);
        break;
      case 'ballRound': { // around the world: the ball hand sweeps round the waist, the other takes it behind
        const ph = this.t * 9;
        M('armR', -0.5, Math.sin(ph) * 1.4, -0.75 + Math.cos(ph) * 0.3); M('foreR', -1.2, 0, 0);
        M('armL', -0.4, -Math.sin(ph) * 0.8, 0.7); M('foreL', -1.1, 0, 0);
        M('torso', 0.2, Math.sin(ph) * 0.3, 0); M('legL', -0.9, 0, 0.15); M('legR', -0.5, 0, -0.15); shins(1.2, 1.0);
        break;
      }
      case 'ballHigh': // sky hook: ball up high one-handed, other arm out, legs scissored
        M('armR', -3.05, 0, -0.15); M('foreR', -0.15, 0, 0); M('handR', -0.4, 0, 0);
        M('armL', -0.4, 0, 1.15); M('foreL', -0.3, 0, 0); M('torso', -0.2, 0.25, 0);
        M('legL', -1.1, 0, 0.1); M('legR', 0.3, 0, -0.1); shins(0.9, 0.6);
        break;
    }
    // loose skaters let the arms flow; stiff ones hold the shape
    if (st.flair > 0) {
      const f = st.flair * g * 0.22;
      this.add('armL', Math.sin(this.t * 6.3) * f, 0, Math.sin(this.t * 4.1) * f);
      this.add('armR', Math.sin(this.t * 5.7 + 1) * f, 0, -Math.sin(this.t * 4.7 + 2) * f);
    }
  }

  private grind(a: AnimInput) {
    // balance: always at it a little, and every few seconds a wobble that nearly has you off
    const near = Math.pow(Math.max(0, Math.sin(this.t * 0.83 + this.idleSeed)), 10), big = 1 + near * 2.2;
    const w = Math.sin(this.t * (7.3 + near)) * 0.18 * big, w2 = Math.sin(this.t * 4.1 + 1) * 0.1 * big;
    const side = a.grindSide;
    switch (a.grindStyle) {
      case 'frontside':
        this.set('body', 0, side * Math.PI / 2, 0);
        this.set('legL', -0.62 - w2, 0, 0.44); this.set('legR', -0.62 + w2, 0, -0.44);
        this.set('shinL', 1.25 + w2, 0, 0); this.set('shinR', 1.25 - w2, 0, 0);
        this.set('torso', 0.52, -side * 0.6, w2 * 0.9);
        // (the arm you're leading with low, the other one high)
        this.set('armL', -0.35 + w, 0, 1.25 - side * 0.35 + w); this.set('armR', -0.35 - w, 0, -1.25 - side * 0.35 + w);
        this.hipT[1] = -0.3;
        break;
      case 'soul':
        this.set('body', 0, side * 0.75, 0);
        this.set('legL', -1.05, 0.1, 0.12); this.set('legR', 0.12, -0.7, -0.3);
        this.set('shinL', 0.95 + w2, 0, 0); this.set('shinR', 1.75, 0, 0);
        this.set('torso', 0.48, -side * 0.55, w2 * 1.1);
        this.set('armL', -1.5 + w, 0, 0.75); this.set('armR', 0.55 - w, 0, -1.15 + w);
        this.hipT[1] = -0.38;
        break;
      case 'royale':
        this.set('body', 0, side * 0.45, 0);
        this.set('legL', -1.25, 0, 0.12); this.set('legR', 0.55, 0, -0.1);
        this.set('shinL', 2.05, 0, 0); this.set('shinR', 1.55, 0, 0);
        this.set('torso', 0.75, -side * 0.3, w2);
        this.set('armL', -1.6 + w, 0, 1.0); this.set('armR', 0.4 - w, 0, -1.1);
        this.hipT[1] = -0.42;
        break;
      // one foot down, sat on the heel, the other leg out along the rail and held
      case 'makio':
        this.set('body', 0, side * 0.35, 0);
        this.set('legL', -1.75, 0, 0.1); this.set('shinL', 2.35, 0, 0);
        this.set('legR', -1.55, 0, -0.12); this.set('shinR', 0.1, 0, 0);
        this.set('torso', 0.7, 0, w2); this.set('armR', -1.55, 0, -0.1); this.set('armL', -0.9 + w, 0, 1.5);
        this.hipT[1] = -0.55;
        break;
      // the same, turned side on, the free leg tucked up behind and grabbed
      case 'fishbrain':
        this.set('body', 0, side * 1.45, 0);
        this.set('legL', -1.35, 0, 0.2); this.set('shinL', 2.1, 0, 0);
        this.set('legR', 0.75, 0, -0.55); this.set('shinR', 2.0, 0, 0);
        this.set('torso', 0.5, -side * 0.7, -0.35 + w2); this.set('armR', 0.9, 0, -0.35); this.set('armL', -0.5 + w, 0, 1.9);
        this.hipT[1] = -0.45;
        break;
      // sat low between crossed legs
      case 'unity':
        this.set('body', 0, side * 1.2, 0);
        this.set('legL', -1.3, 0, -0.35); this.set('legR', -1.05, 0, 0.35);
        this.set('shinL', 1.75, 0, 0); this.set('shinR', 1.95, 0, 0);
        this.set('torso', 0.5, -side * 0.5, w2); this.set('armL', -0.7 + w, 0, 1.55); this.set('armR', -0.7 - w, 0, -1.55);
        this.hipT[1] = -0.48;
        break;
      // on your back along it, feet first, arms folded
      case 'coffin':
        this.set('body', -1.22, 0, w * 0.4);
        this.set('legL', -0.32, 0, 0.06); this.set('legR', -0.32, 0, -0.06); this.set('shinL', 0.12, 0, 0); this.set('shinR', 0.12, 0, 0);
        this.set('torso', 0.2, 0, w2); this.set('armL', -0.75, 0.5, -0.25); this.set('armR', -0.75, -0.5, 0.25);
        this.hipT[1] = -0.7;
        break;
      // flat out on your front, arms ahead
      case 'superman':
        this.set('body', 1.42, 0, w * 0.5);
        this.set('legL', 0.12, 0, 0.12); this.set('legR', 0.12, 0, -0.12); this.set('shinL', 0.25 + w * 0.5, 0, 0); this.set('shinR', 0.25 - w * 0.5, 0, 0);
        this.set('torso', -0.22, 0, w2); this.set('armL', -2.9, 0, 0.16); this.set('armR', -2.9, 0, -0.16);
        this.hipT[1] = -0.66;
        break;
      // on your hands
      case 'handstand':
        this.set('body', Math.PI, 0, w * 0.5);
        this.set('legL', -0.25 + w, 0, 0.3); this.set('legR', 0.45 - w, 0, -0.2); this.set('shinL', 0.35, 0, 0); this.set('shinR', 0.8, 0, 0);
        this.set('torso', -0.08, 0, w2 * 0.6); this.set('armL', -3.0, 0, 0.14); this.set('armR', -3.0, 0, -0.14);
        this.hipT[1] = 0.3;
        break;
    }
    const low = a.grindStyle === 'coffin', long = a.grindStyle === 'superman' || a.grindStyle === 'handstand';
    this.set('foreL', low ? -1.7 : long ? -0.05 : -0.25, 0, 0); this.set('foreR', low ? -1.7 : long ? -0.05 : -0.25, 0, 0);
    // a hop from one to the next
    const hop = this.since('grindSwitch');
    if (hop < 0.32) this.hipT[1] += Math.sin((hop / 0.32) * Math.PI) * 0.42;
    // settle onto the rail
    const on = this.since('grindOn');
    if (on < 0.3) { const k = 1 - on / 0.3; this.hipT[1] -= k * 0.2; if (!low && !long) { this.add('armL', 0, 0, k * 0.7); this.add('armR', 0, 0, -k * 0.7); this.add('torso', k * 0.25, 0, 0); } }
    // the joints in it, underfoot
    this.hipT[1] += Math.sin(this.t * 41) * 0.006 * clamp(a.speed / 8, 0, 1.4); if (near > 0.2 && !low && !long) this.add('body', 0, 0, w2 * 0.6);
  }

  private wallRide(a: AnimInput) {
    // wheels on the board, body leaning out, wall-side hand trailing along it
    const side = a.grindSide;
    const w = Math.sin(this.t * 6) * 0.08, st = Math.sin(this.t * 7.5);
    this.set('body', 0, 0, side * 0.95 + w * 0.4);
    this.set('torso', 0.45, 0, -side * 0.35 + w);
    // (scooting along it, a foot at a time)
    this.set('legL', -0.5 - st * 0.32, 0, 0.18); this.set('legR', -0.35 + st * 0.32, 0, -0.18);
    this.set('shinL', 1.05 + st * 0.35, 0, 0); this.set('shinR', 1.0 - st * 0.35, 0, 0);
    if (side > 0) { this.set('armL', -0.3, 0, 0.5); this.set('armR', -1.2, 0, -1.3 + w); }
    else { this.set('armR', -0.3, 0, -0.5); this.set('armL', -1.2, 0, 1.3 + w); }
    this.set('foreL', -0.3, 0, 0); this.set('foreR', -0.3, 0, 0);
    this.hipT[1] = -0.15;
  }

  private dunk(a: AnimInput) {
    const u = a.dunkU;
    if (a.state === 'hang') {
      const sw = Math.sin(a.hangT * 10) * Math.exp(-a.hangT * 3);
      this.set('armL', -3.0, 0, 0.25); this.set('armR', -3.0, 0, -0.25);
      this.set('foreL', -0.25, 0, 0); this.set('foreR', -0.25, 0, 0);
      this.set('legL', -0.2 + sw * 0.7, 0, 0.12); this.set('legR', -0.35 + sw * 0.7, 0, -0.12);
      this.set('shinL', 0.6 + sw * 0.3, 0, 0); this.set('shinR', 0.8, 0, 0);
      this.set('torso', -0.15 + sw * 0.25, 0, 0);
      this.hipT[1] = -0.1;
      return;
    }
    // flight: knees up, then legs swing through on the slam
    const slam = smoothstep(0.8, 1, u);
    this.set('legL', -0.9 + slam * 0.6, 0, 0.15); this.set('legR', -0.4 + slam * 0.2, 0, -0.15);
    this.set('shinL', 1.6 - slam * 0.8, 0, 0); this.set('shinR', 1.3, 0, 0);
    this.set('torso', 0.1 + slam * 0.4, 0, 0);
    switch (a.dunkName) {
      case 'WINDMILL': {
        const ang = 1.0 - smoothstep(0.1, 0.95, u) * Math.PI * 2.1; // full circle with the ball
        this.set('armR', ang, 0, -0.25); this.set('foreR', -0.15, 0, 0);
        this.set('armL', -1.5, 0, 0.9); this.set('foreL', -0.4, 0, 0);
        break;
      }
      case 'TOMAHAWK': {
        const cock = smoothstep(0, 0.6, u) * (1 - slam);
        this.set('armR', lerp(-1.5, -3.2, cock) + slam * 1.2, 0, -0.2); this.set('foreR', lerp(-0.6, -2.0, cock) * (1 - slam), 0, 0);
        this.set('armL', -1.0, 0, 0.7); this.set('foreL', -0.4, 0, 0);
        this.add('torso', -0.35 * cock, 0, 0);
        break;
      }
      case 'POWER DUNK': {
        const up = smoothstep(0, 0.5, u);
        this.set('armL', -1.3 - up * 1.6 + slam * 0.7, 0.2, 0.15); this.set('armR', -1.3 - up * 1.6 + slam * 0.7, -0.2, -0.15);
        this.set('foreL', -1.4 * (1 - up) - 0.3, 0, 0); this.set('foreR', -1.4 * (1 - up) - 0.3, 0, 0);
        break;
      }
      default: { // one-hand reach (rail jams, sky slams, 360s)
        this.set('armR', -3.1 + slam * 0.9, 0, -0.15); this.set('foreR', -0.15, 0, 0);
        this.set('armL', -0.8, 0, 1.2); this.set('foreL', -0.3, 0, 0);
      }
    }
  }

  /** came off: tripped forward with the arms going, down on hands and knees or flat on the seat, and up again */
  private stun(a: AnimInput) {
    const u = this.since('bail'), t = this.t, w = t * 15;
    const trip = 1 - smoothstep(0.16, 0.34, u), up = smoothstep(0.62, 0.92, u), down = Math.max(0, 1 - trip - up);
    if (!a.grounded || u > 1.6) {
      // knocked through the air: limbs everywhere
      this.set('body', Math.sin(t * 5) * 0.5 - 0.3, 0, Math.sin(t * 6.1) * 0.4); this.set('torso', -0.25 + Math.sin(t * 8) * 0.25, Math.sin(t * 7) * 0.4, 0);
      this.set('armL', Math.sin(w) * 1.5 - 1.2, 0, 1.1 + Math.cos(w) * 0.5); this.set('armR', Math.sin(w + 2) * 1.5 - 1.2, 0, -1.1 - Math.cos(w + 2) * 0.5); this.set('foreL', -0.4, 0, 0); this.set('foreR', -0.6, 0, 0);
      this.set('legL', Math.sin(t * 11) * 0.8 - 0.4, 0, 0.35); this.set('legR', -Math.sin(t * 11) * 0.8 - 0.4, 0, -0.35); this.set('shinL', 0.9, 0, 0); this.set('shinR', 0.6, 0, 0); this.hipT[1] = -0.05; return;
    }
    // over it goes: one foot caught behind
    this.set('body', 0.42 * trip, 0, Math.sin(t * 13) * 0.14 * trip); this.set('torso', 0.55 * trip + 0.12, 0, 0); this.set('head', -0.5 * trip, 0, 0);
    this.set('armL', Math.sin(w) * 1.5 - 1.4, 0, 0.9 + Math.cos(w) * 0.4); this.set('armR', Math.sin(w + 2.2) * 1.5 - 1.4, 0, -0.9 - Math.cos(w + 2.2) * 0.4); this.set('foreL', -0.4, 0, 0); this.set('foreR', -0.4, 0, 0);
    this.set('legL', -0.75, 0, 0.12); this.set('shinL', 0.9, 0, 0); this.set('legR', 0.75, 0, -0.14); this.set('shinR', 0.7, 0, 0); this.hipT[1] = -0.14 * trip;
    const shake = Math.exp(-Math.max(0, u - 0.3) * 7) * Math.sin(t * 40) * 0.05;
    if ((this.evData.get('bail') ?? 0) < 0.5) {
      // hands and knees, sliding
      this.mix('body', 0.28, 0, shake, down); this.mix('legL', -0.42, 0, 0.16, down); this.mix('legR', -0.12, 0, -0.16, down); this.mix('shinL', 1.75, 0, 0, down); this.mix('shinR', 1.6, 0, 0, down);
      this.mix('torso', 1.08 + shake, 0, 0, down); this.mix('footL', 1.05, 0, 0, down); this.mix('footR', 1.05, 0, 0, down); this.mix('armL', -1.35, 0, 0.3, down); this.mix('armR', -1.35, 0, -0.3, down); this.mix('foreL', -0.12, 0, 0, down); this.mix('foreR', -0.12, 0, 0, down); this.mix('head', -0.35, 0, shake * 3, down);
      this.hipT[1] = lerp(this.hipT[1], -0.5, down);
    } else {
      // on your backside, feet in the air
      this.mix('body', -0.42 + shake, 0, 0.06, down); this.mix('legL', -1.35 + shake, 0, 0.3, down); this.mix('legR', -1.6 - shake, 0, -0.26, down); this.mix('shinL', 0.35, 0, 0, down); this.mix('shinR', 0.75, 0, 0, down);
      this.mix('torso', 0.12, 0, 0, down); this.mix('armL', 0.72, 0, 0.28, down); this.mix('armR', 0.72, 0, -0.28, down); this.mix('foreL', -0.1, 0, 0, down); this.mix('foreR', -0.1, 0, 0, down); this.mix('head', 0.3, 0, shake * 3, down);
      this.hipT[1] = lerp(this.hipT[1], -0.72, down);
    }
    // a hand on the knee, and up, with a shake of the head
    this.mix('body', 0, 0, 0, up); this.mix('legL', -0.95, 0, 0.1, up); this.mix('shinL', 1.15, 0, 0, up); this.mix('legR', -0.25, 0, -0.1, up); this.mix('shinR', 0.85, 0, 0, up);
    this.mix('torso', 0.6, 0, 0, up); this.mix('armL', -0.9, 0, 0, up); this.mix('foreL', -0.4, 0, 0, up); this.mix('armR', 0.2, 0, -0.35, up); this.mix('head', 0.1, Math.sin(t * 17) * 0.35, 0, up); this.hipT[1] = lerp(this.hipT[1], -0.24, up);
  }

  /** a landing taken in the legs: hardly a nod off a kerb, right down with a hand to the ground off a roof */
  private landing(a: AnimInput) {
    const u = this.since('land'); if (u > 1 || a.state !== 'skate' || a.brake) return;
    const w = clamp(((this.evData.get('land') ?? 0) - 2) / 13, 0, 1), hold = 0.06 + w * 0.16, out = 0.2 + w * 0.42, k = (u < 0.06 ? u / 0.06 : u < hold ? 1 : 1 - smoothstep(hold, hold + out, u)) * (0.3 + 0.7 * w);
    if (k <= 0.005) return;
    this.deep = true;
    this.mix('legL', -1.0 - w * 0.62, 0.12, 0.14 + w * 0.12, k); this.mix('legR', -0.85 - w * 0.55, -0.12, -0.14 - w * 0.12, k); this.mix('shinL', 1.55 + w * 0.7, 0, 0, k); this.mix('shinR', 1.6 + w * 0.7, 0, 0, k);
    this.mix('torso', 0.62 + w * 0.38, 0, 0, k); this.hipT[1] -= (0.1 + w * 0.3) * k;
    const hand = smoothstep(0.72, 0.95, w);
    this.mix('armL', lerp(-0.5, 0.75, hand), 0, lerp(0.95, 0.75, hand), k); this.mix('foreL', -0.35, 0, 0, k);
    this.mix('armR', lerp(-0.5, -0.95, hand), 0, lerp(-0.95, -0.12, hand), k); this.mix('foreR', lerp(-0.35, -0.05, hand), 0, 0, k); if (hand > 0) { this.mix('torso', 1.12, 0.35, 0, k * hand); this.mix('head', -0.35, 0, 0, k * hand); }
  }

  // -------------------------------------------------------------------------
  private actions(dt: number, a: AnimInput, speedK: number) {
    // a wave to a passing skater: one arm up, the hand swinging side to side (data: 1 right hand, -1 left)
    const wv = this.since('wave');
    if (wv < 1.8) {
      const w = smoothstep(0, 0.18, wv) * (1 - smoothstep(1.4, 1.8, wv)), osc = Math.sin(wv * 12.5) * 0.42;
      if ((this.evData.get('wave') ?? 1) > 0) {
        this.mix('armR', -0.35, 0, -2.5 + osc * 0.25, w); this.mix('foreR', -0.45, 0, osc, w); this.mix('handR', 0, 0, osc * 0.6, w);
      } else {
        this.mix('armL', -0.35, 0, 2.5 - osc * 0.25, w); this.mix('foreL', -0.45, 0, -osc, w); this.mix('handL', 0, 0, -osc * 0.6, w);
      }
    }
    // dribble: the ball hand pumps in time with the bounce, occasional crossover
    const dribbling = a.hasBall && a.state === 'skate' && a.shootCharge < 0 && a.speed >= 0;
    if (dribbling) {
      const rate = (2.1 + a.speed * 0.09) * Math.PI * 2;
      const before = this.dribblePhase;
      this.dribblePhase += rate * dt;
      const crossed = Math.floor((before - Math.PI) / (Math.PI * 2)) !== Math.floor((this.dribblePhase - Math.PI) / (Math.PI * 2));
      if (crossed) {
        this.dribbleContact = true;
        if (++this.dribbleCount % (a.speed < 7 ? 3 : 6) === 0 && Math.random() < 0.6) this.ballHand = this.ballHand === 'R' ? 'L' : 'R';
      }
      const pump = Math.cos(this.dribblePhase);
      const [arm, fore, hand, sgn] = this.ballHand === 'R' ? ['armR', 'foreR', 'handR', -1] as const : ['armL', 'foreL', 'handL', 1] as const;
      this.mix(arm, -0.5 + pump * 0.18, sgn * -0.15, sgn * 0.3, 0.9);
      this.mix(fore, -0.55 - pump * 0.35, 0, 0, 0.9);
      this.mix(hand, 0.3 + pump * 0.4, 0, 0, 1);
      this.add('torso', 0.08, 0, 0);
    }

    // jump shot: gather → set → release → follow-through (holds the gooseneck)
    const rel = this.since('release');
    if (a.shootCharge >= 0) {
      const c = a.shootCharge;
      const gather = 1 - smoothstep(0.15, 0.45, c);
      const set = smoothstep(0.15, 0.5, c);
      this.mix('armL', lerp(-1.0, -2.5, set), lerp(0.35, 0.5, set), 0.15, 1);
      this.mix('armR', lerp(-1.0, -2.75, set), lerp(-0.35, -0.1, set), -0.15, 1);
      this.mix('foreL', lerp(-1.5, -1.3, set), 0, 0, 1);
      this.mix('foreR', lerp(-1.5, -1.9, set), 0, 0, 1);
      this.mix('handR', -0.6 * set, 0, 0, 1);
      if (a.grounded || gather > 0.2) { this.add('shinL', gather * 0.6, 0, 0); this.add('shinR', gather * 0.6, 0, 0); this.hipT[1] -= gather * 0.12; }
      this.mix('legL', -0.15, 0, 0.06, 0.6); this.mix('legR', -0.1, 0, -0.06, 0.6);
      this.mix('torso', 0.05, 0, 0, 0.8);
    } else if (rel < 0.6) {
      const w = 1 - smoothstep(0.35, 0.6, rel);
      this.mix('armR', -2.95, -0.05, -0.1, w); this.mix('foreR', -0.1, 0, 0, w); this.mix('handR', 1.1 * smoothstep(0, 0.08, rel), 0, 0, w);
      this.mix('armL', -2.3, 0.45, 0.35, w); this.mix('foreL', -0.9, 0, 0, w);
    }

    // chest pass
    const ps = this.since('pass');
    if (ps < 0.4) {
      const ext = smoothstep(0, 0.12, ps);
      const w = bump(ps, 0.4, 0.15);
      this.mix('armL', -1.45, 0.3, 0.1, w); this.mix('armR', -1.45, -0.3, -0.1, w);
      this.mix('foreL', lerp(-1.6, -0.05, ext), 0, 0, w); this.mix('foreR', lerp(-1.6, -0.05, ext), 0, 0, w);
      this.mix('handL', -0.6 * ext, 0, 0, w); this.mix('handR', -0.6 * ext, 0, 0, w);
      this.add('torso', 0.15 * w, 0, 0);
    }
    // steal swipe
    const sw = this.since('swipe');
    if (sw < 0.38) {
      const w = bump(sw, 0.38, 0.2);
      const sweep = smoothstep(0, 0.25, sw);
      this.mix('armR', -1.35, lerp(-0.9, 0.9, sweep), -0.4, w); this.mix('foreR', -0.2, 0, 0, w);
      this.add('torso', 0.25 * w, lerp(-0.5, 0.5, sweep) * w, 0);
      this.hipT[1] -= 0.1 * w;
    }
    // block: both hands straight up, then a downward swat
    const bl = this.since('block');
    if (bl < 0.7) {
      const w = bump(bl, 0.7, 0.08);
      const swat = smoothstep(0.32, 0.5, bl);
      this.mix('armL', lerp(-3.0, -2.2, swat), 0.1, 0.25, w); this.mix('armR', lerp(-3.05, -2.0, swat), -0.1, -0.2, w);
      this.mix('foreL', -0.1, 0, 0, w); this.mix('foreR', lerp(-0.05, -0.5, swat), 0, 0, w);
      this.mix('handL', -0.3, 0, 0, w); this.mix('handR', lerp(-0.3, 0.8, swat), 0, 0, w);
      this.mix('legL', 0.1, 0, 0.12, w * 0.6); this.mix('legR', 0.1, 0, -0.12, w * 0.6);
      this.add('torso', -0.15 * w, 0, 0); this.add('head', -0.25 * w, 0, 0);
    }
    // catch
    const ca = this.since('catch');
    if (ca < 0.3) {
      const w = bump(ca, 0.3, 0.1);
      this.mix('armL', -1.25, 0.25, 0.2, w); this.mix('armR', -1.25, -0.25, -0.2, w);
      this.mix('foreL', -0.6, 0, 0, w); this.mix('foreR', -0.6, 0, 0, w);
    }
    // air trick flourish (arms whip in for the spin)
    const tr = this.since('trick');
    if (tr < 0.35 && !a.hasBall && a.state === 'air') {
      const w = bump(tr, 0.35, 0.2) * 0.7;
      this.mix('armL', -0.2, 0.5, 0.2, w); this.mix('armR', -0.2, -0.5, -0.2, w);
      this.mix('foreL', -1.8, 0, 0, w); this.mix('foreR', -1.8, 0, 0, w);
    }
    // celebration (upper body only, layered over skating)
    const ce = this.since('celebrate');
    if (ce < 1.6 && !a.hasBall && a.state !== 'dunk' && a.state !== 'hang') {
      const w = bump(ce, 1.6, 0.12);
      const pumpT = Math.sin(ce * 18);
      if (this.celebrateKind === 0) { // fist pumps
        this.mix('armR', -2.6, 0, -0.3, w); this.mix('foreR', -1.5 + pumpT * 0.5, 0, 0, w);
        this.mix('armL', 0.2, 0, 0.5, w * 0.6); this.mix('foreL', -1.6, 0, 0, w * 0.6);
      } else if (this.celebrateKind === 1) { // point to the sky
        this.mix('armR', -3.05, 0, -0.2, w); this.mix('foreR', 0, 0, 0, w); this.mix('handR', -0.3, 0, 0, w);
        this.mix('armL', 0.3, 0, 0.7, w); this.mix('foreL', -2.0, 0, 0, w);
        this.add('torso', -0.25 * w, 0, 0); this.add('head', -0.4 * w, 0, 0);
      } else { // airplane
        this.mix('armL', -0.1, 0, 1.45, w); this.mix('armR', -0.1, 0, -1.45, w);
        this.mix('foreL', -0.1, 0, 0, w); this.mix('foreR', -0.1, 0, 0, w);
        this.add('body', 0, 0, Math.sin(ce * 5) * 0.25 * w);
      }
    }
    // hold the ball in front when not dribbling/shooting (grinding, flying, stunned)
    if (a.hasBall && a.shootCharge < 0 && (a.state === 'grind' || a.state === 'air') && !(a.posing && (a.grab === 'ballRound' || a.grab === 'ballHigh'))) {
      this.mix('armR', -0.7, -0.4, -0.35, 0.8); this.mix('foreR', -1.2, 0, 0, 0.8);
    }
    void speedK;
  }

  /** Where the ball sits when held, given the current pose. Returns world position. */
  /**
   * Tucked air poses and two-hand holds can fold the hands into the chest; keep the ball outside
   * a capsule around the torso (hips to neck), nudged out the front.
   */
  private keepOutOfBody(out: THREE.Vector3, forward: THREE.Vector3) {
    const j = this.joints;
    const a = _ka, b = _kb;
    j.body.getWorldPosition(a);
    b.set(0, 0.55, 0); j.torso.localToWorld(b);
    const ab = _kc.subVectors(b, a);
    const t = THREE.MathUtils.clamp(_kd.subVectors(out, a).dot(ab) / Math.max(1e-6, ab.lengthSq()), 0, 1);
    const c = a.addScaledVector(ab, t); // closest point on the spine
    const off = _kd.subVectors(out, c);
    const minD = 0.2 * j.body.parent!.scale.x + 0.16; // body half-width + ball radius
    const d = off.length();
    if (d >= minD) return out;
    // prefer pushing out the front of the body
    if (d < 1e-4 || off.dot(forward) < 0) off.addScaledVector(forward, 0.5).normalize(); else off.divideScalar(d);
    return out.copy(c).addScaledVector(off, minD);
  }

  ballPos(out: THREE.Vector3, groundY: number, mode: 'dribble' | 'hand' | 'two', forward: THREE.Vector3) {
    const j = this.joints;
    if (mode !== 'dribble') this.ballHand = 'R';
    const hL = new THREE.Vector3(), hR = new THREE.Vector3();
    j.handL.getWorldPosition(hL);
    j.handR.getWorldPosition(hR);
    if (mode === 'two') {
      out.copy(hL).add(hR).multiplyScalar(0.5).addScaledVector(forward, 0.12);
      out.y += 0.06;
      return this.keepOutOfBody(out, forward);
    }
    const h = this.ballHand === 'L' ? hL : hR;
    if (mode === 'hand') { out.copy(h).addScaledVector(forward, 0.1); return this.keepOutOfBody(out, forward); }
    // dribble: bounce between hand and floor, slightly ahead of the skater
    const u = 0.5 + 0.5 * Math.cos(this.dribblePhase); // 1 at the hand, 0 on the floor
    const top = h.y - 0.13;
    const floor = groundY + 0.16;
    out.copy(h).addScaledVector(forward, 0.18);
    out.y = floor + (top - floor) * Math.pow(u, 0.7);
    return out;
  }
}
