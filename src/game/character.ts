import type { Dance } from './anim';
import * as THREE from 'three';
import { wearFlair, hairTop, FLAIR_BY_ID } from './flair';
import { toon, addOutline } from '../render/toon';
import { COLORS } from '../config';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Animator, AnimInput } from './anim';

// Stylised skater: chunky shoes/skates, big hands, oversized head gear. Built from
// primitives in a joint hierarchy so it can be animated procedurally.

export interface Look {
  skin: number; hair: number; jacket: number; jacketAlt: number; pants: number; skate: number; wheel: number;
  hairStyle: 'spikes' | 'afro' | 'cap' | 'buns' | 'mohawk' | 'topknot' | 'ponytail' | 'bob' | 'beanie' | 'twintails' | 'buzz';
  headphones: boolean; goggles: boolean; number: number;
  /** idle dances, in the order they come round when the skater stands still (see Animator) */
  dances?: Dance[];
  eyes?: number; brow?: number; mouth?: 'grin' | 'smirk' | 'flat'; shirt?: number;
  /** optional extras */
  headband?: number; scarf?: number; foxMask?: boolean; aviator?: boolean;
  /** crew uniform cut: changes the silhouette, not just the colours */
  outfit?: Outfit;
  /** overall size (1 = standard) and torso bulk */
  build?: number; bulk?: number;
  /** sneakers instead of skates */
  onFoot?: boolean;
  /** costume flair worn on top (ids from flair.ts, one per slot) */
  flair?: string[];
}

export type Outfit = 'bboy' | 'drysuit' | 'happi' | 'shopkeep' | 'flight' | 'track';

interface Dangle {
  g: THREE.Group; at: [number, number, number];
  /** response to motion, to gravity, spring stiffness / damping, limits, wind flutter */
  drag: number; grav: number; stiff: number; damp: number; maxX: [number, number]; maxZ: number; flutter: number;
  st?: { prev: THREE.Vector3; vel: THREE.Vector3; x: number; vx: number; z: number; vz: number; init: boolean; t: number };
}
const _w = new THREE.Vector3(), _v = new THREE.Vector3(), _a = new THREE.Vector3(), _down = new THREE.Vector3(), _q = new THREE.Quaternion();
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

const rbox = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2, h / 2, d / 2));
const capsule = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 2, 6);
const GLOVE = 0xfffbe8;
const DARK = 0x1c1240;

export type Expr = 'open' | 'blink' | 'effort' | 'joy' | 'ouch';

/** Hand-drawn anime-ish face decal, one canvas per expression. */
function faceTexture(L: Look, expr: Expr = 'open'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 96;
  const x = c.getContext('2d')!;
  const iris = '#' + new THREE.Color(L.eyes ?? 0x3a2a8a).getHexString();
  const ink = '#14082b';
  const brow = expr === 'effort' ? 0.75 : expr === 'ouch' ? -0.55 : expr === 'joy' ? -0.2 : (L.brow ?? 0.25);
  x.strokeStyle = ink; x.lineCap = 'round'; x.lineJoin = 'round';
  for (const s of [-1, 1]) {
    const ex = 64 + s * 27, ey = 46;
    if (expr === 'blink') {
      // closed: a soft downward lash curve
      x.lineWidth = 5;
      x.beginPath(); x.ellipse(ex, ey + 2, 14, 6, 0, 0.1 * Math.PI, 0.9 * Math.PI); x.stroke();
    } else if (expr === 'joy') {
      // ^ ^ happy eyes
      x.lineWidth = 6;
      x.beginPath(); x.moveTo(ex - 13, ey + 5); x.quadraticCurveTo(ex, ey - 14, ex + 13, ey + 5); x.stroke();
    } else if (expr === 'ouch') {
      // > < squeezed shut
      x.lineWidth = 6;
      x.beginPath(); x.moveTo(ex - s * 12, ey - 9); x.lineTo(ex + s * 8, ey); x.lineTo(ex - s * 12, ey + 9); x.stroke();
    } else {
      const lid = expr === 'effort' ? 7 : 0; // narrowed eyes
      x.save();
      x.beginPath(); x.rect(ex - 20, ey - 20 + lid, 40, 44); x.clip();
      x.fillStyle = '#ffffff';
      x.beginPath(); x.ellipse(ex, ey, 15, 17, 0, 0, Math.PI * 2); x.fill();
      x.fillStyle = iris;
      x.beginPath(); x.ellipse(ex + s * -2, ey + 2, 9, 12, 0, 0, Math.PI * 2); x.fill();
      x.fillStyle = ink;
      x.beginPath(); x.ellipse(ex + s * -2, ey + 3, 4.5, 6.5, 0, 0, Math.PI * 2); x.fill();
      x.fillStyle = '#ffffff';
      x.beginPath(); x.arc(ex + s * -5, ey - 4 + lid * 0.6, 3.2, 0, Math.PI * 2); x.fill();
      x.restore();
      x.lineWidth = 5;
      if (lid) { x.beginPath(); x.moveTo(ex - 15, ey - 17 + lid + 2); x.lineTo(ex + 15, ey - 17 + lid + 2); x.stroke(); }
      else { x.beginPath(); x.ellipse(ex, ey, 15, 17, 0, Math.PI * 1.05, Math.PI * 1.95); x.stroke(); }
      x.lineWidth = 2.5;
      x.beginPath(); x.ellipse(ex, ey, 15, 17, 0, 0, Math.PI); x.stroke();
    }
    // brows
    x.lineWidth = 6;
    x.beginPath();
    x.moveTo(ex - 14, ey - 24 + s * brow * 14 * -1);
    x.lineTo(ex + 14, ey - 24 - s * brow * 14 * -1);
    x.stroke();
  }
  // mouth
  x.lineWidth = 4;
  x.beginPath();
  const mouth = expr === 'open' || expr === 'blink' ? (L.mouth ?? 'grin') : expr;
  if (mouth === 'joy') {
    x.fillStyle = ink;
    x.moveTo(50, 70); x.quadraticCurveTo(64, 92, 78, 70); x.closePath(); x.fill();
    x.fillStyle = '#ff6a7a'; x.beginPath(); x.ellipse(64, 80, 6, 3.5, 0, 0, Math.PI * 2); x.fill();
  } else if (mouth === 'effort') {
    // gritted teeth
    x.fillStyle = '#ffffff'; x.fillRect(52, 72, 24, 9); x.strokeRect(52, 72, 24, 9);
    x.beginPath(); x.moveTo(52, 76.5); x.lineTo(76, 76.5); x.stroke();
  } else if (mouth === 'ouch') {
    x.fillStyle = ink; x.ellipse(64, 78, 6, 7, 0, 0, Math.PI * 2); x.fill();
  } else if (mouth === 'grin') { x.arc(64, 74, 11, 0.15 * Math.PI, 0.85 * Math.PI); x.stroke(); }
  else if (mouth === 'smirk') { x.moveTo(54, 82); x.quadraticCurveTo(66, 86, 76, 76); x.stroke(); }
  else { x.moveTo(56, 82); x.lineTo(72, 82); x.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class CharacterModel {
  root = new THREE.Group(); // at feet, yaw = facing
  body = new THREE.Group(); // spin / lean pivot at hips
  torso = new THREE.Group();
  head = new THREE.Group();
  armL = new THREE.Group(); armR = new THREE.Group();
  foreL = new THREE.Group(); foreR = new THREE.Group();
  handL = new THREE.Group(); handR = new THREE.Group();
  legL = new THREE.Group(); legR = new THREE.Group();
  shinL = new THREE.Group(); shinR = new THREE.Group();
  footL = new THREE.Group(); footR = new THREE.Group();
  private hipH = 0.95;
  animator!: Animator;

  // ---- face: expressions + blinking ---------------------------------------------------
  face!: THREE.Mesh;
  private faces = new Map<Expr, THREE.CanvasTexture>();
  private expr: Expr = 'open';
  private blinkIn = 1 + Math.random() * 3;
  private blinkT = -1;
  private faceTex(e: Expr) {
    let t = this.faces.get(e);
    if (!t) { t = faceTexture(this.look, e); this.faces.set(e, t); (this.root.userData.disposables ??= []).push(t); }
    return t;
  }
  private updateFace(dt: number, a: AnimInput) {
    const an = this.animator;
    let e: Expr = 'open';
    if (a.state === 'stun' || an.sinceEvent('bail') < 0.9) e = 'ouch';
    else if (an.sinceEvent('celebrate') < 1.6) e = 'joy';
    else if (a.shootCharge >= 0 || a.state === 'dunk' || a.state === 'hang' || an.sinceEvent('block') < 0.6 || an.sinceEvent('swipe') < 0.35 || (a.boost && a.speed > 8)) e = 'effort';
    // blink every few seconds (sometimes twice), not while squeezed shut or grinning
    this.blinkIn -= dt;
    if (this.blinkIn <= 0) { this.blinkT = 0.13; this.blinkIn = Math.random() < 0.2 ? 0.22 : 2.2 + Math.random() * 3.5; }
    if (this.blinkT > 0) { this.blinkT -= dt; if (e === 'open' || e === 'effort') e = 'blink'; }
    if (e !== this.expr) {
      this.expr = e;
      (this.face.material as THREE.MeshBasicMaterial).map = this.faceTex(e);
    }
  }

  // ---- secondary motion: hair, ribbons, tails and flaps swing on springs ----------------
  private dangles: Dangle[] = [];
  /**
   * A pivot that hangs off `parent` at `at`; parts added to it (positions given in the parent's
   * space, like any other part) swing with the character's motion and gravity.
   */
  private dangle(parent: THREE.Object3D, at: [number, number, number], o: Partial<Omit<Dangle, 'g'>> = {}) {
    const g = new THREE.Group();
    g.position.set(...at);
    parent.add(g);
    const d: Dangle = { g, at, drag: 1, grav: 0.6, stiff: 9, damp: 0.32, maxX: [-0.5, 1.3], maxZ: 0.9, flutter: 0, ...o };
    this.dangles.push(d);
    return d;
  }
  /** add a part to a dangle, positioned in its parent joint's space */
  private dp(d: Dangle, geo: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    return this.p(d.g, geo, color, x - d.at[0], y - d.at[1], z - d.at[2], rx, ry, rz);
  }

  private updateDangles(dt: number) {
    if (dt <= 0) return;
    for (const d of this.dangles) {
      const st = (d.st ??= { prev: new THREE.Vector3(), vel: new THREE.Vector3(), x: 0, vx: 0, z: 0, vz: 0, init: false, t: Math.random() * 10 });
      const parent = d.g.parent!;
      d.g.getWorldPosition(_w);
      if (!st.init) { st.prev.copy(_w); st.vel.set(0, 0, 0); st.init = true; }
      _v.subVectors(_w, st.prev).divideScalar(dt);
      if (_v.lengthSq() > 40 * 40) _v.set(0, 0, 0); // teleport (spawn/inbound): don't fling
      _a.subVectors(_v, st.vel).divideScalar(dt).clampLength(0, 120);
      st.prev.copy(_w); st.vel.copy(_v);
      parent.getWorldQuaternion(_q).invert();
      _v.applyQuaternion(_q); _a.applyQuaternion(_q);
      _down.set(0, -1, 0).applyQuaternion(_q);
      // gravity: hang toward the world's down; drag: stream away from the motion; inertia: lag acceleration
      const gx = Math.atan2(-_down.z, -_down.y), gz = Math.atan2(_down.x, -_down.y);
      let tx = d.grav * gx + d.drag * (_v.z * 0.036 + _a.z * 0.004 - _v.y * 0.02);
      let tz = d.grav * gz - d.drag * (_v.x * 0.036 + _a.x * 0.004);
      st.t += dt;
      if (d.flutter) { const sp = Math.min(1, _v.length() / 10); tx += Math.sin(st.t * 23) * 0.06 * sp * d.flutter; tz += Math.sin(st.t * 17 + 1) * 0.12 * sp * d.flutter; }
      tx = clamp(tx, d.maxX[0], d.maxX[1]); tz = clamp(tz, -d.maxZ, d.maxZ);
      // under-damped springs so things bounce a little when they settle
      const w = d.stiff, z = d.damp;
      st.vx += (w * w * (tx - st.x) - 2 * z * w * st.vx) * dt; st.x += st.vx * dt;
      st.vz += (w * w * (tz - st.z) - 2 * z * w * st.vz) * dt; st.z += st.vz * dt;
      d.g.rotation.set(st.x, 0, st.z);
    }
  }

  /** add a rigid part to a joint (merged later) */
  private p(j: THREE.Object3D, geo: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, glow = false) {
    const m = new THREE.Mesh(geo, glow ? toon(color, { emissive: color, emissiveIntensity: 0.9 }) : toon(color));
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    if (glow) m.userData.glow = true;
    j.add(m);
    return m;
  }

  constructor(public look: Look) {
    const L = look;
    const P = this.p.bind(this);
    this.root.add(this.body);
    this.body.position.y = this.hipH;

    // (without the frame and wheels under the boot the hips sit that much lower)
    if (L.onFoot) this.body.position.y = this.hipH = 0.865;

    // --- hips
    P(this.body, rbox(0.36, 0.2, 0.24, 0.07), L.pants);
    P(this.body, rbox(0.37, 0.05, 0.25, 0.02), DARK, 0, 0.08, 0);
    P(this.body, rbox(0.07, 0.06, 0.03, 0.01), 0xd8f6ff, 0, 0.08, 0.125);

    // --- torso: tapered jacket, open front, hood ring, shoulder pads
    this.torso.position.y = 0.08;
    this.body.add(this.torso);
    const chest = new THREE.CylinderGeometry(0.27, 0.19, 0.5, 8);
    chest.scale(1, 1, 0.64);
    P(this.torso, chest, L.jacket, 0, 0.3, 0);
    P(this.torso, new THREE.CylinderGeometry(0.205, 0.215, 0.1, 8).scale(1, 1, 0.68), L.jacketAlt, 0, 0.07, 0);
    P(this.torso, rbox(0.12, 0.36, 0.03, 0.012), L.shirt ?? 0xffffff, 0, 0.32, 0.122, -0.15);
    P(this.torso, rbox(0.4, 0.07, 0.3, 0.03), L.jacketAlt, 0, 0.36, 0, 0);
    for (const sx of [-1, 1]) P(this.torso, new THREE.SphereGeometry(0.105, 6, 4), L.jacket, sx * 0.25, 0.5, 0);
    P(this.torso, new THREE.TorusGeometry(0.13, 0.058, 4, 10), L.jacketAlt, 0, 0.58, -0.03, Math.PI / 2 + 0.25);
    if (L.scarf !== undefined) {
      P(this.torso, new THREE.TorusGeometry(0.135, 0.062, 5, 12), L.scarf, 0, 0.6, -0.01, Math.PI / 2 + 0.2);
      const sc = this.dangle(this.torso, [0.06, 0.57, -0.13], { drag: 1.3, grav: 0.7, stiff: 8, flutter: 1 });
      this.dp(sc, rbox(0.1, 0.32, 0.04, 0.02), L.scarf, 0.08, 0.42, -0.17, 0.25, 0, 0.12);
    }
    const num = numberPlate(L.number, L.jacketAlt);
    num.position.set(0, 0.32, -0.165);
    num.rotation.y = Math.PI;
    this.torso.add(num);

    // --- head
    this.head.position.y = 0.6;
    this.torso.add(this.head);
    P(this.head, new THREE.CylinderGeometry(0.07, 0.08, 0.12, 8), L.skin, 0, 0.06, 0);
    P(this.head, rbox(0.3, 0.33, 0.29, 0.1), L.skin, 0, 0.25, 0);
    for (const sx of [-1, 1]) P(this.head, new THREE.SphereGeometry(0.045, 6, 5), L.skin, sx * 0.15, 0.24, 0);
    const face = this.face = new THREE.Mesh(new THREE.PlaneGeometry(0.27, 0.2), new THREE.MeshBasicMaterial({ map: this.faceTex('open'), transparent: true, alphaTest: 0.2 }));
    face.position.set(0, 0.24, 0.1465);
    this.head.add(face);
    if (L.goggles) {
      P(this.head, new THREE.TorusGeometry(0.16, 0.018, 4, 10), DARK, 0, 0.36, 0, Math.PI / 2 - 0.15);
      for (const sx of [-1, 1]) {
        P(this.head, new THREE.CylinderGeometry(0.058, 0.058, 0.05, 8), DARK, sx * 0.068, 0.37, 0.125, Math.PI / 2 - 0.5);
        P(this.head, new THREE.CylinderGeometry(0.045, 0.045, 0.052, 8), 0x1ee3ff, sx * 0.068, 0.37, 0.13, Math.PI / 2 - 0.5, 0, 0, true);
      }
    }
    if (L.headphones) {
      for (const sx of [-1, 1]) {
        P(this.head, new THREE.CylinderGeometry(0.088, 0.088, 0.07, 8), L.jacketAlt, sx * 0.17, 0.24, 0, 0, 0, Math.PI / 2);
        P(this.head, new THREE.CylinderGeometry(0.05, 0.05, 0.072, 8), DARK, sx * 0.172, 0.24, 0, 0, 0, Math.PI / 2);
      }
      P(this.head, new THREE.TorusGeometry(0.19, 0.022, 4, 10, Math.PI), DARK, 0, 0.25, 0);
    }
    this.addHair(L);
    if (L.headband !== undefined) {
      P(this.head, new THREE.TorusGeometry(0.163, 0.024, 4, 14), L.headband, 0, 0.34, 0, Math.PI / 2 - 0.08);
      const hb = this.dangle(this.head, [0, 0.34, -0.16], { drag: 1.5, grav: 0.8, stiff: 10, flutter: 1.4 });
      this.dp(hb, rbox(0.04, 0.16, 0.02, 0.01), L.headband, 0.03, 0.27, -0.18, 0.3, 0, 0.35);
      this.dp(hb, rbox(0.04, 0.14, 0.02, 0.01), L.headband, -0.03, 0.27, -0.18, 0.3, 0, -0.35);
    }
    if (L.aviator) {
      P(this.head, new THREE.TorusGeometry(0.168, 0.02, 4, 12), 0x6a4a2a, 0, 0.38, 0, Math.PI / 2 - 0.25);
      for (const sx of [-1, 1]) {
        P(this.head, new THREE.CylinderGeometry(0.06, 0.06, 0.05, 10), 0xc8a060, sx * 0.07, 0.4, 0.13, Math.PI / 2 - 0.9);
        P(this.head, new THREE.CylinderGeometry(0.047, 0.047, 0.052, 10), 0xffc070, sx * 0.07, 0.4, 0.135, Math.PI / 2 - 0.9, 0, 0, true);
      }
    }
    if (L.foxMask) {
      // festival fox mask pushed to the side of the head
      const fx = 0.155, fy = 0.31, fz = 0.06;
      P(this.head, rbox(0.05, 0.17, 0.15, 0.03), 0xfffbf2, fx, fy, fz, 0, 0, -0.25);
      P(this.head, new THREE.ConeGeometry(0.035, 0.09, 4), 0xfffbf2, fx + 0.01, fy + 0.11, fz - 0.04, 0, 0, -0.35);
      P(this.head, new THREE.ConeGeometry(0.035, 0.09, 4), 0xfffbf2, fx + 0.01, fy + 0.11, fz + 0.06, 0, 0, -0.35);
      P(this.head, rbox(0.012, 0.03, 0.09, 0.005), 0xe02a2a, fx + 0.03, fy + 0.04, fz + 0.01, 0, 0, -0.25);
      P(this.head, rbox(0.012, 0.06, 0.02, 0.005), 0xe02a2a, fx + 0.03, fy - 0.03, fz - 0.03, 0, 0, -0.25);
      P(this.head, rbox(0.012, 0.06, 0.02, 0.005), 0xe02a2a, fx + 0.03, fy - 0.03, fz + 0.05, 0, 0, -0.25);
    }

    // --- arms
    for (const [arm, fore, hand, s] of [[this.armL, this.foreL, this.handL, 1], [this.armR, this.foreR, this.handR, -1]] as const) {
      arm.position.set(s * 0.29, 0.5, 0);
      this.torso.add(arm);
      P(arm, capsule(0.068, 0.2), L.jacket, 0, -0.15, 0);
      fore.position.y = -0.3;
      arm.add(fore);
      P(fore, capsule(0.05, 0.17), L.skin, 0, -0.13, 0);
      P(fore, new THREE.TorusGeometry(0.06, 0.026, 4, 10), L.jacketAlt, 0, -0.02, 0, Math.PI / 2);
      P(fore, new THREE.CylinderGeometry(0.058, 0.058, 0.06, 8), L.wheel, 0, -0.23, 0);
      hand.position.y = -0.3;
      fore.add(hand);
      P(hand, rbox(0.12, 0.14, 0.1, 0.045), GLOVE, 0, 0, 0.01);
      P(hand, rbox(0.04, 0.07, 0.05, 0.02), GLOVE, s * 0.06, 0.02, 0.04, 0, 0, s * 0.4);
    }

    // --- legs: baggy pants, knee pads, chunky skate boots with glowing wheels
    for (const [leg, shin, foot, s] of [[this.legL, this.shinL, this.footL, 1], [this.legR, this.shinR, this.footR, -1]] as const) {
      leg.position.set(s * 0.11, -0.06, 0);
      this.body.add(leg);
      P(leg, capsule(0.092, 0.26), L.pants, 0, -0.2, 0);
      shin.position.y = -0.42;
      leg.add(shin);
      P(shin, new THREE.SphereGeometry(0.075, 6, 4).scale(1, 0.9, 0.7), L.jacketAlt, 0, 0.0, 0.06);
      P(shin, new THREE.CylinderGeometry(0.088, 0.13, 0.3, 9), L.pants, 0, -0.13, 0);
      P(shin, new THREE.TorusGeometry(0.12, 0.03, 4, 10), L.pants, 0, -0.27, 0, Math.PI / 2);
      foot.position.y = -0.3;
      shin.add(foot);
      P(foot, rbox(0.17, 0.2, 0.3, 0.06), L.skate, 0, -0.04, 0.03);
      P(foot, rbox(0.176, 0.1, 0.12, 0.045), L.wheel, 0, -0.09, 0.13);
      P(foot, rbox(0.18, 0.045, 0.2, 0.02), DARK, 0, 0.05, 0.0);
      P(foot, rbox(0.06, 0.1, 0.06, 0.02), L.jacketAlt, 0, 0.02, 0.15, 0.4);
      P(foot, rbox(0.16, 0.035, 0.32, 0.015), DARK, 0, -0.145, 0.03);
      if (L.onFoot) continue;
      P(foot, new THREE.BoxGeometry(0.035, 0.06, 0.36), 0xd8f6ff, 0, -0.185, 0.03);
      const wheel = new THREE.CylinderGeometry(0.048, 0.048, 0.045, 8);
      wheel.rotateZ(Math.PI / 2);
      for (let i = 0; i < 4; i++) P(foot, wheel, L.wheel, 0, -0.2, -0.105 + i * 0.1, 0, 0, 0, true);
    }
    if (L.outfit) this.addOutfit(L);
    if (L.flair?.length) {
      wearFlair({
        look: L, head: this.head, torso: this.torso, body: this.body, armL: this.armL, armR: this.armR, foreL: this.foreL, foreR: this.foreR,
        shinL: this.shinL, shinR: this.shinR, footL: this.footL, footR: this.footR, top: hairTop(L),
        P: (j, geo, color, x, y, z, rx, ry, rz, glow) => this.p(j, geo, color, x, y, z, rx, ry, rz, glow),
        swing: (parent, at, o) => { const d = this.dangle(parent, at, o); return (geo, color, x, y, z, rx, ry, rz) => { this.dp(d, geo, color, x, y, z, rx, ry, rz); }; },
      }, L.flair);
    }
    this.optimize();
    this.root.scale.setScalar(L.build ?? 1);
    this.torso.scale.x = L.bulk ?? 1;
    this.root.traverse((o) => { o.frustumCulled = false; });
    this.animator = new Animator({
      body: this.body, torso: this.torso, head: this.head, armL: this.armL, armR: this.armR, foreL: this.foreL, foreR: this.foreR,
      handL: this.handL, handR: this.handR, legL: this.legL, legR: this.legR, shinL: this.shinL, shinR: this.shinR, footL: this.footL, footR: this.footR,
    }, this.hipH);
    if (L.dances) this.animator.dances = L.dances;
  }

  /**
   * Merge every rigid part attached to the same joint into one vertex-coloured mesh with a
   * single outline (glowing parts get their own emissive batch). Keeps draw calls low.
   */
  private optimize() {
    const mat = toon(0xffffff, { rim: 0.45, rimColor: 0xfff2d0, vertexColors: true, volume: true });
    const joints: THREE.Object3D[] = [];
    this.root.traverse((o) => { if (o instanceof THREE.Group) joints.push(o); });
    const bake = (m: THREE.Mesh, withColor: boolean) => {
      m.updateMatrix();
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
      g.applyMatrix4(m.matrix);
      if (withColor) {
        const c = (m.material as THREE.MeshToonMaterial).color;
        const n = g.getAttribute('position').count;
        const col = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      }
      return g;
    };
    for (const j of joints) {
      const parts = j.children.filter((c): c is THREE.Mesh => c instanceof THREE.Mesh && c.material instanceof THREE.MeshToonMaterial && !c.material.map);
      if (parts.length === 0) continue;
      const plain = parts.filter((m) => !m.userData.glow);
      const glow = parts.filter((m) => m.userData.glow);
      if (plain.length) {
        const merged = mergeGeometries(plain.map((m) => bake(m, true)), false);
        if (merged) {
          const mesh = new THREE.Mesh(merged, mat);
          addOutline(mesh, 0.018, COLORS.ink, false); // skaters never dissolve
          j.add(mesh);
        }
      }
      if (glow.length) {
        const merged = mergeGeometries(glow.map((m) => bake(m, false)), false);
        if (merged) j.add(new THREE.Mesh(merged, glow[0].material));
      }
      for (const m of parts) j.remove(m);
    }
  }

  /** Crew uniforms. Each one adds a distinct silhouette piece or two. */
  private addOutfit(L: Look) {
    const P = this.p.bind(this);
    const T = this.torso, B = this.body;
    const A = L.jacketAlt, J = L.jacket;
    // flair on the back takes the place of whatever the uniform carries there
    const backFree = !L.flair?.some((id) => FLAIR_BY_ID.get(id)?.slot === 'back');
    switch (L.outfit) {
      case 'bboy': // oversized hoodie with the hood down, gold rope chain, boombox on the back
        P(T, new THREE.SphereGeometry(0.17, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.6), A, 0, 0.5, -0.17, -1.1);
        P(T, new THREE.TorusGeometry(0.12, 0.016, 4, 14), 0xffc84a, 0, 0.47, 0.06, Math.PI / 2 - 0.6);
        P(T, rbox(0.07, 0.07, 0.02, 0.01), 0xffc84a, 0, 0.36, 0.15, -0.2);
        if (backFree) P(T, rbox(0.36, 0.2, 0.12, 0.03), DARK, 0, 0.3, -0.24);
        for (const sx of [-1, 1]) {
          if (backFree) P(T, new THREE.CylinderGeometry(0.06, 0.06, 0.02, 10), J, sx * 0.1, 0.3, -0.31, Math.PI / 2, 0, 0, true);
          P(T, rbox(0.17, 0.27, 0.3, 0.08), J, sx * 0.1, 0.24, 0.0);
        }
        if (backFree) P(T, rbox(0.2, 0.02, 0.02, 0.01), 0xd8f6ff, 0, 0.42, -0.24);
        break;
      case 'drysuit': // sleek storm-drain suit: dorsal fin, side fins, a glowing visor
        P(T, new THREE.ConeGeometry(0.16, 0.5, 4).scale(0.22, 1, 1), A, 0, 0.42, -0.24, -0.55);
        P(B, new THREE.ConeGeometry(0.1, 0.3, 4).scale(0.22, 1, 1), A, 0, -0.02, -0.18, -2.3);
        for (const fore of [this.foreL, this.foreR]) P(fore, new THREE.ConeGeometry(0.06, 0.2, 3).scale(0.25, 1, 1), A, 0, -0.08, -0.07, -0.6);
        P(this.head, rbox(0.3, 0.05, 0.05, 0.02), 0x1ee3ff, 0, 0.27, 0.15, 0, 0, 0, true);
        P(this.head, rbox(0.33, 0.07, 0.3, 0.03), DARK, 0, 0.27, 0.0);
        for (const leg of [this.shinL, this.shinR]) P(leg, rbox(0.05, 0.22, 0.04, 0.015), A, 0, -0.12, 0.11);
        break;
      case 'happi': // festival happi coat with long flaps, obi sash and a fox tail
        P(T, rbox(0.42, 0.1, 0.27, 0.03), DARK, 0, 0.1, 0);
        for (const sx of [-1, 1]) P(T, rbox(0.2, 0.36, 0.06, 0.02), J, sx * 0.1, -0.15, 0.12, 0.08);
        { const fl = this.dangle(T, [0, 0.04, -0.15], { drag: 1.1, grav: 0.6, stiff: 9, maxX: [-0.1, 1.0], maxZ: 0.3 });
          this.dp(fl, rbox(0.4, 0.34, 0.06, 0.02), J, 0, -0.12, -0.14, -0.1); }
        for (const arm of [this.armL, this.armR]) P(arm, new THREE.CylinderGeometry(0.09, 0.15, 0.22, 7), J, 0, -0.26, 0);
        // bushy tail sweeping up and back from the hips, white tip
        { // the tail curls up on its own, so it only leans with the motion and wags a little
          // rooted below the coat hem and sweeping back and up, so it never passes through the coat
          const tl = this.dangle(B, [0, -0.1, -0.2], { drag: 0.7, grav: 0.15, stiff: 7, damp: 0.25, maxX: [-0.3, 0.45], maxZ: 0.6, flutter: 0.6 });
          this.dp(tl, new THREE.SphereGeometry(0.1, 8, 6).scale(1, 2.5, 1), 0xff9a2e, 0, -0.02, -0.42, -1.15);
          this.dp(tl, new THREE.SphereGeometry(0.075, 8, 6).scale(1, 1.6, 1), 0xfffbf2, 0, 0.12, -0.67, -1.15);
        }
        break;
      case 'shopkeep': // shopkeeper's apron, rolled sleeves, a delivery crate on the back
        P(T, rbox(0.3, 0.44, 0.03, 0.02), A, 0, 0.18, 0.14, -0.05);
        { const ap = this.dangle(B, [0, 0, 0.14], { drag: 0.8, grav: 0.6, stiff: 10, maxX: [-0.7, 0.05], maxZ: 0.25 });
          this.dp(ap, rbox(0.32, 0.36, 0.03, 0.02), A, 0, -0.18, 0.14, 0.05); }
        P(T, rbox(0.06, 0.06, 0.02, 0.01), J, 0, 0.3, 0.16);
        for (const fore of [this.foreL, this.foreR]) P(fore, new THREE.TorusGeometry(0.06, 0.03, 4, 10), J, 0, -0.06, 0, Math.PI / 2);
        if (backFree) {
          P(T, new THREE.BoxGeometry(0.32, 0.28, 0.2), 0xc8843a, 0, 0.3, -0.27);
          P(T, new THREE.BoxGeometry(0.34, 0.04, 0.22), 0x8a5a2a, 0, 0.45, -0.27);
          P(T, new THREE.BoxGeometry(0.2, 0.08, 0.02), J, 0, 0.3, -0.38);
        }
        break;
      case 'flight': // flight jacket with a fleece collar and a folding kite on the back
        P(T, new THREE.TorusGeometry(0.15, 0.06, 4, 12), 0xfff2d8, 0, 0.57, 0, Math.PI / 2 + 0.2);
        // two diamond kites folded on the back like wings
        if (backFree) for (const sx of [-1, 1]) {
          // kites ride the wind: stiff, but they flutter at speed
          const kt = this.dangle(T, [sx * 0.08, 0.48, -0.25], { drag: 0.35, grav: 0, stiff: 14, maxX: [-0.2, 0.45], maxZ: 0.2, flutter: 2.2 });
          this.dp(kt, new THREE.OctahedronGeometry(0.2, 0).scale(1.15, 1.7, 0.12), sx > 0 ? A : J, sx * 0.24, 0.38, -0.24, 0, sx * 0.25, sx * -0.5);
          this.dp(kt, rbox(0.02, 0.5, 0.02, 0.008), DARK, sx * 0.24, 0.38, -0.27, 0, 0, sx * -0.5);
        }
        if (backFree) P(T, new THREE.CylinderGeometry(0.012, 0.012, 0.7, 4), DARK, 0, 0.36, -0.22);
        break;
      case 'track': // school track suit: side stripes, rising-sun badge, knee socks
        for (const arm of [this.armL, this.armR]) P(arm, rbox(0.03, 0.28, 0.03, 0.01), 0xffffff, arm === this.armL ? 0.065 : -0.065, -0.15, 0);
        for (const leg of [this.legL, this.legR]) P(leg, rbox(0.03, 0.4, 0.03, 0.01), 0xffffff, leg === this.legL ? 0.09 : -0.09, -0.2, 0);
        P(T, new THREE.CylinderGeometry(0.11, 0.11, 0.02, 14), 0xffc94a, 0, 0.36, -0.17, Math.PI / 2);
        for (let i = 0; i < 6; i++) P(T, rbox(0.022, 0.1, 0.01, 0.005), 0xff6a2a, Math.cos(i * Math.PI / 3) * 0.15, 0.36 + Math.sin(i * Math.PI / 3) * 0.15, -0.17, Math.PI / 2, 0, i * Math.PI / 3 - Math.PI / 2);
        for (const shin of [this.shinL, this.shinR]) P(shin, new THREE.CylinderGeometry(0.1, 0.12, 0.16, 9), 0xffffff, 0, -0.17, 0);
        P(T, rbox(0.42, 0.08, 0.06, 0.02), A, 0, 0.6, 0.06, 0.3);
        break;
    }
  }

  private addHair(L: Look) {
    const H = L.hair;
    const P = (geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => this.p(this.head, geo, H, x, y, z, rx, ry, rz);
    const cap = () => P(new THREE.SphereGeometry(0.168, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, 0.31, -0.01);
    switch (L.hairStyle) {
      case 'spikes': {
        cap();
        // swept-back anime spikes
        const spikes: [number, number, number, number, number][] = [
          [0, 0.47, 0.06, -0.5, 0], [0.09, 0.45, 0.03, -0.7, -0.5], [-0.09, 0.45, 0.03, -0.7, 0.5],
          [0, 0.44, -0.08, -1.3, 0], [0.12, 0.4, -0.08, -1.3, -0.7], [-0.12, 0.4, -0.08, -1.3, 0.7],
          [0.06, 0.33, -0.16, -1.9, -0.3], [-0.06, 0.33, -0.16, -1.9, 0.3], [0.16, 0.36, 0.06, -0.3, -1.2], [-0.16, 0.36, 0.06, -0.3, 1.2],
        ];
        for (const [x, y, z, rx, rz] of spikes) P(new THREE.ConeGeometry(0.075, 0.34, 5), x, y, z, rx, 0, rz);
        P(rbox(0.26, 0.06, 0.06, 0.02), 0, 0.37, 0.13, 0.3); // fringe
        break;
      }
      case 'afro':
        P(new THREE.IcosahedronGeometry(0.27, 0), 0, 0.42, -0.04);
        P(new THREE.IcosahedronGeometry(0.12, 0), 0.17, 0.3, -0.03);
        P(new THREE.IcosahedronGeometry(0.12, 0), -0.17, 0.3, -0.03);
        break;
      case 'cap': {
        cap();
        const capColor = L.jacketAlt;
        this.p(this.head, new THREE.SphereGeometry(0.172, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.5), capColor, 0, 0.34, 0);
        this.p(this.head, rbox(0.24, 0.025, 0.17, 0.01), capColor, 0, 0.35, -0.22, 0.15); // backwards brim
        this.p(this.head, rbox(0.06, 0.04, 0.02, 0.01), 0xffffff, 0, 0.42, 0.16);
        P(new THREE.ConeGeometry(0.05, 0.16, 4), 0.14, 0.24, -0.1, 0.4, 0, -0.5);
        P(new THREE.ConeGeometry(0.05, 0.16, 4), -0.14, 0.24, -0.1, 0.4, 0, 0.5);
        break;
      }
      case 'buns':
        cap();
        P(new THREE.SphereGeometry(0.095, 6, 4), 0.15, 0.47, -0.04);
        P(new THREE.SphereGeometry(0.095, 6, 4), -0.15, 0.47, -0.04);
        P(rbox(0.28, 0.08, 0.06, 0.03), 0, 0.37, 0.13, 0.2);
        P(rbox(0.05, 0.2, 0.05, 0.02), 0.15, 0.2, 0.12, 0, 0, 0.1);
        P(rbox(0.05, 0.2, 0.05, 0.02), -0.15, 0.2, 0.12, 0, 0, -0.1);
        break;
      case 'mohawk':
        for (let i = 0; i < 6; i++) P(new THREE.ConeGeometry(0.06, 0.32 - Math.abs(i - 2) * 0.035, 4), 0, 0.46 - i * 0.02, 0.12 - i * 0.065, -0.4 - i * 0.22);
        break;
      case 'topknot':
        cap();
        P(new THREE.SphereGeometry(0.085, 7, 5), 0, 0.49, -0.07);
        this.p(this.head, new THREE.CylinderGeometry(0.05, 0.06, 0.04, 8), L.jacketAlt, 0, 0.44, -0.06);
        P(rbox(0.27, 0.05, 0.05, 0.02), 0, 0.38, 0.13, 0.2);
        break;
      case 'ponytail':
        cap();
        P(rbox(0.28, 0.07, 0.06, 0.03), 0, 0.37, 0.13, 0.25);
        this.p(this.head, new THREE.TorusGeometry(0.04, 0.015, 4, 8), L.jacketAlt, 0, 0.36, -0.18);
        { const pt = this.dangle(this.head, [0, 0.36, -0.19], { drag: 1.2, grav: 0.75, stiff: 8 });
          this.dp(pt, capsule(0.06, 0.26), H, 0, 0.2, -0.24, 0.45); }
        break;
      case 'bob':
        P(new THREE.SphereGeometry(0.192, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.66), 0, 0.29, -0.015);
        P(rbox(0.29, 0.08, 0.07, 0.03), 0, 0.36, 0.135, 0.15);
        break;
      case 'beanie': {
        cap();
        const b = L.jacketAlt;
        this.p(this.head, new THREE.SphereGeometry(0.178, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.52), b, 0, 0.33, -0.01);
        this.p(this.head, new THREE.CylinderGeometry(0.18, 0.18, 0.07, 10), b, 0, 0.35, -0.01);
        this.p(this.head, new THREE.SphereGeometry(0.06, 6, 4), L.jacket, 0, 0.53, -0.02);
        break;
      }
      case 'twintails':
        cap();
        P(rbox(0.28, 0.08, 0.06, 0.03), 0, 0.37, 0.13, 0.2);
        for (const sx of [-1, 1]) {
          P(new THREE.SphereGeometry(0.05, 6, 4), sx * 0.17, 0.4, -0.06);
          const tw = this.dangle(this.head, [sx * 0.19, 0.38, -0.07], { drag: 1.2, grav: 0.75, stiff: 8.5 });
          this.dp(tw, capsule(0.055, 0.24), H, sx * 0.24, 0.24, -0.08, 0, 0, sx * 0.35);
        }
        break;
      case 'buzz':
        P(new THREE.SphereGeometry(0.163, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.5), 0, 0.3, -0.01);
        break;
    }
  }

  /** Procedural animation (see anim.ts). */
  update(dt: number, input: AnimInput) {
    this.animator.update(dt, input);
    this.updateDangles(dt);
    this.updateFace(dt, input);
  }

  /** World position of the right hand (for ball attachment). */
  handWorld(out: THREE.Vector3, which: 'L' | 'R' = 'R') {
    (which === 'R' ? this.handR : this.handL).getWorldPosition(out);
    return out;
  }
}

function numberPlate(n: number, color: number): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.font = '96px "Bungee", Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#14082b';
  ctx.strokeText(String(n), 64, 70);
  ctx.fillStyle = '#' + new THREE.Color(color).getHexString();
  ctx.fillText(String(n), 64, 70);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
  return m;
}
