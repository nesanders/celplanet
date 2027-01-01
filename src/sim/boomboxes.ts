import { COAL, INK_HEX } from '../render/style';
import { cast } from '../render/castshadow';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { roundBox as rb } from '../render/rbox';
import { mulberry32, wrapAngle, dampAngle } from '../core/math';
import type { World } from '../world/collision';
import type { Room } from '../world/interiors';
import type { Actor, Session } from '../game/session';
import type { Track } from '../audio/sequencer';
import type { AudioEngine } from '../audio/engine';
import { BoomDeck } from '../audio/boombox';
import { TAPE, REGION_TRACKS } from '../audio/tracks';
import { plant } from '../game/contact';
import { CharacterModel, type Look } from '../game/character';
import { beatClock, type AnimInput } from '../game/anim';
import { blobShadowMaterial } from '../render/fx';
import { toon, addOutline } from '../render/toon';
import { SKINS, HAIRS, EYES, faceFor } from './gangs';
import { GLOWS } from '../game/face';
import type { Streets, Seg, Place } from './streets';
import type { Crowd, Walk } from './crowd';

// People out with their music: somebody strutting along with a box on the shoulder, somebody
// standing on the corner holding one up in the air, somebody rolling by with a speaker on their
// back. Each has a tune of their own going, off the same tape as your Walkman but never the one
// you're on, and it comes up as you go by (one at a time: the nearest). They move to their own beat;
// stop beside one and they stop too, and you can hear the tune out.

type BoxShape = 'silver' | 'twotone' | 'retro' | 'tube' | 'stack';
interface Kind {
  id: string; skates: boolean;
  carry: 'shoulder' | 'hand' | 'overhead' | null; box: BoxShape;
  /** body and trim of the box, and its glow */
  col: number; trim: number; glow: number;
  look: Partial<Look>;
}
const CREAM = 0xfffbe8, STEEL = 0xc9d3e0;
export const KINDS: Kind[] = [
  { id: 'strutter', skates: false, carry: 'shoulder', box: 'silver', col: STEEL, trim: 0x2a2440, glow: 0x22e4ff,
    look: { jacket: 0xff3d2e, jacketAlt: 0xffd400, pants: 0x2a2f6b, skate: CREAM, wheel: 0xff3d2e, hairStyle: 'cap', outfit: 'track' } },
  { id: 'cruiser', skates: true, carry: 'shoulder', box: 'tube', col: 0xff8a1a, trim: 0x302a5c, glow: 0xffe14a,
    look: { jacket: 0x18c3a0, jacketAlt: 0xff8a1a, pants: 0x241a4a, skate: 0xff8a1a, wheel: 0xffe14a, hairStyle: 'mohawk', goggles: true } },
  { id: 'holder', skates: false, carry: 'overhead', box: 'retro', col: 0xe8364f, trim: CREAM, glow: 0xffe14a,
    look: { jacket: 0xb9a07a, jacketAlt: 0x7a5a3a, pants: 0x3a3f55, skate: CREAM, wheel: 0x7a5a3a, hairStyle: 'bob', shirt: 0xe8364f, dances: ['twostep', 'hops'] } },
  { id: 'backpack', skates: true, carry: null, box: 'stack', col: 0x3b2c8f, trim: 0xb4ff3a, glow: 0xb4ff3a,
    look: { jacket: 0xb4ff3a, jacketAlt: 0x3b2c8f, pants: 0x302a5c, skate: 0xb4ff3a, wheel: 0xff5ac8, hairStyle: 'buns', headphones: true } },
  { id: 'carrier', skates: false, carry: 'hand', box: 'twotone', col: 0x7fe0d0, trim: 0xff9ec9, glow: 0xff5ac8,
    look: { jacket: 0xff9ec9, jacketAlt: CREAM, pants: 0x4a6ab0, skate: 0x7fe0d0, wheel: 0xff5ac8, hairStyle: 'topknot' } },
];

// ---- the boxes ----------------------------------------------------------------

type Part = [geo: THREE.BufferGeometry, col: number, x?: number, y?: number, z?: number, rx?: number, ry?: number, rz?: number];
function merged(parts: Part[], colours: boolean) {
  const m = new THREE.Matrix4(), e = new THREE.Euler(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
  return mergeGeometries(parts.map(([geo, col, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0]) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.applyMatrix4(m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one));
    if (colours) {
      c.set(col);
      const n = g.getAttribute('position').count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    }
    return g;
  }), false)!;
}
const disc = (r: number, t: number, n = 14) => new THREE.CylinderGeometry(r, r, t, n).rotateX(Math.PI / 2);
const ring = (r: number, t: number) => new THREE.TorusGeometry(r, t, 5, 16);
/** a speaker cone, dished, its rim at z = 0 */
const cone = (r: number) => new THREE.ConeGeometry(r, r * 0.42, 14, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -r * 0.21);

/** a boom box, its middle at the origin, its front to +z (a tube's to +x); `cones` push out along z on the beat */
function makeBox(k: Kind): { group: THREE.Group; cones: THREE.Object3D } {
  const body: Part[] = [], cones: Part[] = [], glow: Part[] = [];
  /** a speaker at (x, y) on a face at z */
  const speaker = (x: number, y: number, z: number, r: number, face = COAL, dome = k.trim) => {
    body.push([disc(r * 1.12, 0.012), face, x, y, z], [ring(r, r * 0.13), STEEL, x, y, z + 0.008]);
    cones.push([new THREE.CylinderGeometry(r * 0.32, r * 0.88, 0.035, 14).rotateX(Math.PI / 2), 0x3a3352, x, y, z + 0.018], [new THREE.SphereGeometry(r * 0.32, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), dome, x, y, z + 0.03]);
  };
  const handle = (w: number, y: number, h: number, col: number) => {
    for (const s of [-1, 1]) body.push([rb(0.026, h, 0.03, 0.01), col, s * w / 2, y + h / 2, 0]);
    body.push([rb(w + 0.026, 0.034, 0.04, 0.014), col, 0, y + h, 0]);
  };
  /** a row of level lights */
  const lights = (x: number, y: number, z: number, n: number, w: number) => { for (let i = 0; i < n; i++) glow.push([new THREE.BoxGeometry(w * 0.7, 0.016 + 0.018 * Math.abs(Math.sin(i * 1.9 + 1)), 0.008), 0, x + (i - (n - 1) / 2) * w, y, z]); };
  const antenna = (x: number, y: number, tilt: number) => body.push([new THREE.CylinderGeometry(0.005, 0.007, 0.3, 5), STEEL, x + Math.sin(-tilt) * 0.15, y + Math.cos(tilt) * 0.15, -0.04, 0, 0, tilt], [new THREE.SphereGeometry(0.012, 6, 4), k.glow, x + Math.sin(-tilt) * 0.3, y + Math.cos(tilt) * 0.3, -0.04]);
  if (k.box === 'silver') {
    body.push([rb(0.64, 0.33, 0.15, 0.03), k.col], [rb(0.6, 0.06, 0.156, 0.01), k.trim, 0, 0.115, 0.002], [rb(0.15, 0.11, 0.02, 0.012), k.trim, 0, -0.055, 0.076], [rb(0.11, 0.055, 0.02, 0.008), 0x8fd8ea, 0, -0.045, 0.082]);
    for (let i = 0; i < 5; i++) body.push([rb(0.022, 0.018, 0.02, 0.005), i === 0 ? 0xff3d2e : CREAM, -0.056 + i * 0.028, 0.035, 0.078]);
    speaker(-0.2, -0.04, 0.076, 0.098); speaker(0.2, -0.04, 0.076, 0.098);
    lights(0, 0.116, 0.084, 12, 0.036);
    handle(0.46, 0.15, 0.07, k.trim); antenna(0.27, 0.16, -0.5);
  } else if (k.box === 'twotone') {
    body.push([rb(0.74, 0.21, 0.19, 0.04), k.col, 0, -0.085, 0], [rb(0.74, 0.17, 0.18, 0.04), k.trim, 0, 0.09, 0], [rb(0.2, 0.13, 0.02, 0.02), CREAM, 0, -0.08, 0.097], [rb(0.14, 0.06, 0.02, 0.01), COAL, 0, -0.075, 0.103]);
    for (const s of [-1, 1]) { speaker(s * 0.235, -0.06, 0.097, 0.115, CREAM, k.trim); speaker(s * 0.235, 0.115, 0.091, 0.036, CREAM, k.col); body.push([disc(0.024, 0.03, 10), k.col, s * 0.05, 0.05, 0.095]); }
    lights(0, 0.12, 0.093, 8, 0.03);
    handle(0.4, 0.165, 0.1, CREAM); antenna(-0.3, 0.17, 0.35);
  } else if (k.box === 'retro') {
    body.push([rb(0.62, 0.3, 0.16, 0.06), k.col], [rb(0.6, 0.02, 0.166, 0.006), k.trim, 0, 0.06, 0], [rb(0.18, 0.08, 0.02, 0.02), k.trim, 0, -0.04, 0.08], [rb(0.13, 0.04, 0.02, 0.008), COAL, 0, -0.04, 0.086]);
    speaker(-0.19, -0.03, 0.081, 0.09, k.trim, 0xffe14a); speaker(0.19, -0.03, 0.081, 0.09, k.trim, 0xffe14a);
    lights(0, 0.098, 0.08, 9, 0.042);
    handle(0.42, 0.13, 0.055, k.trim); antenna(0.24, 0.14, -0.7);
  } else if (k.box === 'stack') {
    body.push([rb(0.42, 0.62, 0.2, 0.04), k.col], [rb(0.44, 0.05, 0.21, 0.02), k.trim, 0, 0.29, 0], [rb(0.44, 0.05, 0.21, 0.02), k.trim, 0, -0.29, 0]);
    speaker(0, -0.12, 0.102, 0.14, COAL, k.trim); speaker(-0.095, 0.13, 0.102, 0.068, COAL, 0xff5ac8); speaker(0.095, 0.13, 0.102, 0.068, COAL, 0xff5ac8);
    lights(0, 0.235, 0.104, 8, 0.04);
    for (const s of [-1, 1]) body.push([rb(0.05, 0.4, 0.04, 0.015), k.trim, s * 0.13, 0.05, -0.12]);
  }
  const group = new THREE.Group();
  let conesAt: THREE.Object3D = group;
  if (k.box === 'tube') {
    // (drawn with its front to +z like the others, then laid along x)
    body.push([new THREE.CylinderGeometry(0.14, 0.14, 0.62, 16, 1).rotateX(Math.PI / 2), k.col], [ring(0.142, 0.022), k.trim, 0, 0, 0.3], [ring(0.142, 0.022), k.trim, 0, 0, -0.3], [disc(0.13, 0.02, 16), COAL, 0, 0, -0.31],
      [rb(0.06, 0.05, 0.4, 0.02), k.trim, 0.13, 0.03, 0], [rb(0.05, 0.045, 0.3, 0.015), k.trim, 0, 0.18, 0]);
    for (const z of [-0.13, 0.13]) body.push([rb(0.04, 0.05, 0.03, 0.01), k.trim, 0, 0.15, z]);
    speaker(0, 0, 0.312, 0.112, COAL, k.glow);
    for (const z of [-0.2, 0.2]) glow.push([ring(0.142, 0.01), 0, 0, 0, z]);
    conesAt = new THREE.Group(); conesAt.rotation.y = Math.PI / 2; group.add(conesAt);
  }
  const shell = new THREE.Mesh(merged(body, true), toon(0xffffff, { vertexColors: true }));
  addOutline(shell, 0.016, INK_HEX, false);
  const beat = new THREE.Mesh(merged(cones, true), toon(0xffffff, { vertexColors: true }));
  const lit = new THREE.Mesh(merged(glow, false), toon(k.glow, { emissive: k.glow, emissiveIntensity: 0.9 }));
  // (the cones move about the face they sit in)
  const face = k.box === 'tube' ? 0.312 : k.box === 'stack' ? 0.102 : k.box === 'twotone' ? 0.094 : 0.078;
  beat.geometry.translate(0, 0, -face); beat.position.z = face;
  conesAt.add(shell, beat, lit);
  for (const [geo] of [...body, ...cones, ...glow]) geo.dispose();
  group.traverse((o) => { o.frustumCulled = false; });
  return { group, cones: beat };
}

// ---- the people -----------------------------------------------------------------

/** something with a tune going: a boom box, or a room with music of its own */
export interface Source { on: boolean; x: number; y: number; z: number; track: Track; tape: number; d: number }
export interface Boomer extends Source {
  kind: Kind; model: CharacterModel; box: THREE.Group; cones: THREE.Object3D; shadow: THREE.Mesh; anim: AnimInput;
  on: boolean; visible: boolean;
  x: number; y: number; z: number; yaw: number; gy: number;
  /** what's left of a jump from one stretch to the next, worked off over the following steps */
  ex: number; ez: number;
  v: number; dodge: number;
  /** on skates: the street and where along it; on foot: the pavement, likewise */
  seg: Seg | null; walk: Walk | null; dir: 1 | -1; s: number;
  /** the tune, and how far into it (beats) */
  track: Track; tape: number;
  /** a pause to groove: seconds left, and until the next */
  rest: number; nextRest: number;
  waveCd: number; met: boolean;
  /** metres from you */
  d: number;
}

/** earshot (m): a tune starts inside the first and stops outside the second */
const HEAR = 44, LOSE = 54;
/** how far off someone is let go of, and the ring round you they turn up in next */
const FAR = 230, RING: [number, number] = [105, 185];
const APART = 85;
const bars = (t: Track) => t.song.reduce((n, s) => n + s.bars, 0) + t.song.slice(t.loopTo).reduce((n, s) => n + s.bars, 0);

const NOTES = 5;
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1);

/** somebody carrying their box */
export function withBox(kind: Kind, look: Look) {
  const model = new CharacterModel(look);
  model.animator.carry = kind.carry;
  const { group: box, cones } = makeBox(kind);
  if (kind.carry === 'shoulder') { box.position.set(-0.36, kind.box === 'tube' ? 0.72 : 0.755, 0.02); box.rotation.y = -Math.PI / 2; model.torso.add(box); }
  else if (kind.carry === 'hand') { box.position.set(-0.03, -0.3, 0); box.rotation.y = -Math.PI / 2; model.handR.add(box); }
  else if (kind.carry === 'overhead') { box.position.set(0, 1.3, 0.1); model.torso.add(box); }
  else { box.position.set(0, 0.34, -0.31); box.rotation.y = Math.PI; model.torso.add(box); }
  return { model, box, cones };
}

export class Boomboxes implements Actor {
  readonly group = new THREE.Group();
  readonly list: Boomer[] = [];
  /** the one you're hearing */
  playing: Source | null = null;
  /** the clubs: rooms with somebody at the decks */
  private clubs: (Source & { room: Room })[];
  /** how loud it is (0..1) */
  near = 0;
  /** the tune on your own tape, if it's going: nobody plays that one */
  mine: () => string | null = () => null;
  /** keep it down (while you're spraying to your own beat) */
  hush: () => boolean = () => false;
  maxVisible = 3; viewDist = 95;
  private deck: BoomDeck | null;
  private rnd: () => number;
  /** (faces have dice of their own, so who's where stays as it was) */
  private faces: () => number;
  private notes: THREE.InstancedMesh;
  private p: Place = { x: 0, y: 0, z: 0, yaw: 0 };
  private favourites: string[];
  private moveCd = 0;

  constructor(private world: World, private streets: Streets, private crowd: Crowd, audio: AudioEngine | null, region: string, private count: number, seed: number,
    private onMeet?: (b: Boomer) => void) {
    this.rnd = mulberry32(seed);
    this.faces = mulberry32(seed ^ 0x51ab3c);
    this.deck = audio ? new BoomDeck(audio) : null;
    this.favourites = REGION_TRACKS[region] ?? [];
    this.clubs = [];
    for (const room of world.rooms) if (room.music) this.clubs.push({ room, on: true, ...room.music, track: this.pickTrack(null), tape: 0, d: 1e9 });
    this.notes = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.42, 0.42), new THREE.MeshBasicMaterial({ map: noteTexture(), transparent: true, alphaTest: 0.35, side: THREE.DoubleSide }), NOTES * 3);
    this.notes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.notes.setColorAt(0, new THREE.Color(1, 1, 1));
    this.notes.count = 0; this.notes.frustumCulled = false; this.notes.name = 'notes';
    this.group.add(this.notes);
  }

  /** how many a square gets: nobody in the wilds, one in a town, three in a big city */
  static howMany(urban: number, streets: number, quality: number) {
    if (streets < 400 || urban < 0.08) return 0;
    const n = urban < 0.7 ? 1 : urban < 1.2 ? 2 : 3;
    return quality < 1 ? Math.min(2, n) : n;
  }

  async populate(at: { x: number; z: number }, breathe?: () => Promise<unknown>) {
    const order = KINDS.slice();
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    // (somebody on skates and somebody on foot, however few there are)
    if (this.count > 1 && order[0].skates === order[1].skates) { const j = order.findIndex((k) => k.skates !== order[0].skates); [order[1], order[j]] = [order[j], order[1]]; }
    for (let i = 0; i < this.count; i++) {
      const b = this.make(order[i % order.length], i >= order.length);
      this.list.push(b);
      // the first one close by, so there's music round the corner from the start
      this.put(b, at.x, at.z, i ? 60 : 28, i ? 230 : 90);
      if (breathe) await breathe();
    }
  }

  dots() { return this.list.filter((b) => b.on).map((b) => ({ x: b.x, z: b.z })); }
  /** where the tune you're hearing has got to, for dancing along */
  get beats() { return this.playing?.tape ?? 0; }

  private any<T>(a: readonly T[]) { return a[Math.floor(this.rnd() * a.length)]; }

  private make(kind: Kind, again: boolean): Boomer {
    // a second one of a kind has the colours the other way about
    const swap = again ? { jacket: kind.look.jacketAlt, jacketAlt: kind.look.jacket } : {};
    const look: Look = {
      skin: this.any(SKINS), hair: this.any(HAIRS), jacket: 0xffffff, jacketAlt: 0, pants: 0, skate: 0, wheel: 0, hairStyle: 'buzz', headphones: false, goggles: false,
      number: Math.floor(this.rnd() * 99), eyes: this.any(EYES), brow: this.rnd() * 0.4 - 0.1, mouth: this.any(['grin', 'smirk'] as const),
      build: 0.95 + this.rnd() * 0.12, onFoot: !kind.skates, dances: ['nod'], ...faceFor(this.faces, GLOWS[Math.floor(this.faces() * GLOWS.length)], 0.1, 0.4), ...kind.look, ...swap as Partial<Look>,
    };
    const { model, box, cones } = withBox(kind, look);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 1.35).rotateX(-Math.PI / 2), blobShadowMaterial(0.5));
    shadow.renderOrder = 1; cast.follow(shadow);
    model.root.visible = shadow.visible = false;
    this.group.add(model.root, shadow);
    return {
      kind, model, box, cones, shadow, on: false, visible: false, x: 0, y: 0, z: 0, yaw: 0, gy: 0, ex: 0, ez: 0, v: 0, dodge: 0, seg: null, walk: null, dir: 1, s: 0,
      track: this.pickTrack(null), tape: 0, rest: 0, nextRest: 12 + this.rnd() * 20, waveCd: 0, met: false, d: 1e9,
      anim: {
        state: 'skate', speed: 0, push: 0, boost: false, brake: false, lean: 0, velY: 0, grounded: true, shootCharge: -1, hasBall: false,
        spinning: false, vert: false, grab: 'mute', grindStyle: 'frontside', grindSide: 1, dunkName: '', dunkU: 1, hangT: 0, lookYaw: 0, spin: 0, flip: 0,
      } as AnimInput,
    };
  }

  /** a tune nobody else is on (you included), the region's favourites the likelier */
  private pickTrack(not: Track | null): Track {
    const taken = new Set<string | null>([this.mine(), not?.id ?? null, ...this.list.map((b) => b.track.id), ...this.clubs.map((b) => b.track.id)]);
    const free = TAPE.filter((t) => !taken.has(t.id));
    const w = free.map((t) => (this.favourites.includes(t.id) ? 3 : 1));
    let r = this.rnd() * w.reduce((n, k) => n + k, 0);
    for (let i = 0; i < free.length; i++) { r -= w[i]; if (r <= 0) return free[i]; }
    return free[0] ?? TAPE[0];
  }

  /** put someone down on a street or a pavement, between `a` and `z` metres from (px, pz) */
  private put(b: Boomer, px: number, pz: number, a: number, z: number): boolean {
    const fits = (x: number, zz: number) => { const d = Math.hypot(x - px, zz - pz); return d > a && d < z && !this.list.some((o) => o !== b && o.on && Math.hypot(o.x - x, o.z - zz) < APART); };
    b.seg = null; b.walk = null; b.on = false;
    b.dir = this.rnd() < 0.5 ? 1 : -1;
    for (let t = 0; t < 12; t++) {
      if (b.kind.skates) {
        const seg = this.streets.pick(this.rnd, (x, zz) => { const d = Math.hypot(x - px, zz - pz); return d > a * 0.6 && d < z + 40 ? 1 : 0; });
        if (!seg) return false;
        b.s = this.rnd() * seg.len; this.streets.pos(seg, b.dir, b.s, this.p); b.seg = seg;
      } else {
        const near = this.crowd.walks.filter((w) => Math.hypot(w.mx - px, w.mz - pz) < z + w.len / 2);
        let r = this.rnd() * near.reduce((n, w) => n + w.len * w.rho, 0), walk: Walk | null = null;
        for (const w of near) { r -= w.len * w.rho; if (r <= 0) { walk = w; break; } }
        if (!walk) return false;
        b.s = this.rnd() * walk.len; b.walk = walk; this.along(b, this.p);
      }
      if (!fits(this.p.x, this.p.z)) continue;
      const y = this.ground(this.p);
      b.x = this.p.x; b.z = this.p.z; b.y = b.gy = y; b.yaw = this.p.yaw; b.ex = b.ez = 0; b.v = 0; b.dodge = 0; b.on = true; b.met = false;
      b.track = this.pickTrack(b.track); b.tape = Math.floor(this.rnd() * bars(b.track) * 0.6) * 4;
      return true;
    }
    b.seg = null; b.walk = null;
    return false;
  }

  /** the ground under a place, if it's anywhere near the line's own height (not the road under a bridge) */
  private ground(p: Place) { const g = this.world.groundAt(p.x, p.z, p.y + 1.2); return Math.abs(g - p.y) < 2.5 ? g : p.y; }

  private pt = { x: 0, y: 0, z: 0, dx: 0, dz: 1 };
  private along(b: Boomer, out: Place) {
    if (b.seg) { this.streets.pos(b.seg, b.dir, b.s, out); return; }
    this.crowd.at(b.walk!, b.s, this.pt);
    out.x = this.pt.x; out.y = this.pt.y; out.z = this.pt.z; out.yaw = Math.atan2(this.pt.dx * b.dir, this.pt.dz * b.dir);
  }

  /** on by d metres, round the corner if need be */
  private advance(b: Boomer, d: number, out: Place) {
    if (b.seg) {
      b.s += d;
      if (b.s > b.seg.len) { const over = b.s - b.seg.len; [b.seg, b.dir] = this.streets.next(this.rnd, { seg: b.seg, dir: b.dir }); b.s = Math.min(over, b.seg.len); this.joined(b, out); return; }
    } else if (b.walk) {
      b.s += d * b.dir;
      if (b.s < 0 || b.s > b.walk.len) { const n = this.crowd.onward(b.walk, b.s > b.walk.len ? 1 : 0, this.rnd); if (n) { b.walk = n.walk; b.s = n.s; b.dir = n.dir; } else { b.dir = b.dir === 1 ? -1 : 1; b.s = Math.max(0, Math.min(b.walk.len, b.s)); } this.joined(b, out); return; }
    }
    this.along(b, out);
    // (a sharp bend swings the line they keep beside the road across too)
    if (Math.hypot(out.x - this.p0.x, out.z - this.p0.z) > d * 1.6 + 0.04) this.joined(b, out);
  }
  /** the next stretch starts a little to one side of where the last one ended: carry the gap, and close it as they go */
  private joined(b: Boomer, out: Place) { const x = this.p0.x, z = this.p0.z; this.along(b, out); b.ex += x - out.x; b.ez += z - out.z; }
  private p0 = { x: 0, z: 0 };

  // ---- each frame ---------------------------------------------------------------

  update(dt: number, s: Session) {
    const pl = s.player, pp = pl.pos, still = pl.vel.lengthSq() < 1.2;
    this.moveCd -= dt;
    const seen: Boomer[] = [];
    for (const b of this.list) {
      b.d = b.on ? Math.hypot(b.x - pp.x, (b.y - pp.y) * 1.4, b.z - pp.z) : 1e9;
      if ((!b.on || b.d > FAR) && this.moveCd <= 0) {
        // left behind: they turn up again further on (ahead of you if you're going somewhere)
        this.moveCd = 2.5;
        const sp = Math.hypot(pl.vel.x, pl.vel.z), k = sp > 3 ? 35 / sp : 0;
        this.put(b, pp.x + pl.vel.x * k, pp.z + pl.vel.z * k, RING[0], RING[1]);
        b.d = b.on ? Math.hypot(b.x - pp.x, b.y - pp.y, b.z - pp.z) : 1e9;
      }
      if (!b.on) continue;
      this.move(b, dt, pp, still);
      seen.push(b);
      // hello: a wave (on foot too), and the first time, what's playing
      b.waveCd -= dt;
      if (b.d < 8 && b.waveCd <= 0) {
        b.waveCd = 24;
        if (b.kind.carry !== 'overhead') b.model.animator.trigger('wave', -1);
        if (pl.anim.state === 'skate') pl.model.animator.trigger('wave', -((b.x - pp.x) * Math.cos(pl.facing) - (b.z - pp.z) * Math.sin(pl.facing)) > 0 ? 1 : -1);
      }
      if (b === this.playing && b.d < 17 && !b.met && this.near > 0.4) { b.met = true; this.onMeet?.(b); }
    }
    this.listen(dt, s);
    seen.sort((a, b) => a.d - b.d);
    let n = 0;
    for (const b of this.list) {
      const vis = b.on && b.d < this.viewDist && seen.indexOf(b) < this.maxVisible;
      if (vis !== b.visible) { b.visible = vis; b.model.root.visible = b.shadow.visible = vis; }
      if (!vis) continue;
      b.model.root.position.set(b.x, b.y, b.z);
      b.model.root.rotation.y = b.yaw;
      // they move to their own tune, not yours
      const was = beatClock.beats;
      beatClock.beats = b.tape;
      b.model.update(dt, b.anim);
      if (b.d < 45) plant(b.model, this.world, b.x, b.y, b.z, dt);
      beatClock.beats = was;
      const ph = b.tape - Math.floor(b.tape), kick = Math.exp(-ph * 7);
      b.cones.scale.z = 1 + kick * 0.45;
      b.box.scale.setScalar(1 + kick * 0.025);
      b.shadow.position.set(b.x, b.gy + 0.03, b.z);
      n = this.float(b, n, s.camera.cam);
    }
    this.notes.count = n;
    if (n) { this.notes.instanceMatrix.needsUpdate = true; this.notes.instanceColor!.needsUpdate = true; }
  }

  private move(b: Boomer, dt: number, pp: THREE.Vector3, still: boolean) {
    const p = this.p, a = b.anim;
    this.along(b, p);
    this.p0.x = p.x; this.p0.z = p.z;
    // now and then a stop to feel it; and a longer one while you're standing there listening
    b.nextRest -= dt; b.rest -= dt;
    const listening = b.d < 7 && still;
    if (listening && b.rest < 0.6) b.rest = 0.6;
    else if (b.nextRest <= 0) { b.nextRest = 18 + this.rnd() * 26; b.rest = 5 + this.rnd() * 5; }
    const holding = b.kind.carry === 'overhead';
    // on foot, a step to the beat (every other beat of the really fast ones)
    const pace = b.track.bpm / 60 * (b.track.bpm > 140 ? 0.5 : 1);
    const want = b.rest > 0 || holding ? 0 : b.kind.skates ? 4.6 : pace * 0.76 * (b.kind.look.build ?? 1);
    b.v += (want - b.v) * Math.min(1, dt * (b.kind.skates ? 0.9 : 5));
    if (b.v > 0.02) this.advance(b, b.v * dt, p);
    const fade = Math.exp(-dt * Math.max(0.4, b.v) * 0.7);
    b.ex *= fade; b.ez *= fade;
    // to one side to let you by
    const rx = -Math.cos(p.yaw), rz = Math.sin(p.yaw), x0 = p.x + b.ex, z0 = p.z + b.ez;
    const dx = x0 + rx * b.dodge - pp.x, dz = z0 + rz * b.dodge - pp.z, dp = Math.hypot(dx, dz);
    const give = dp < 1.7 && !still ? Math.sign(dx * rx + dz * rz || 1) * (1.7 - dp) * 1.4 : 0;
    b.dodge += (give - b.dodge) * Math.min(1, dt * 4);
    const nx = x0 + rx * b.dodge, nz = z0 + rz * b.dodge;
    const mx = nx - b.x, mz = nz - b.z, went = Math.hypot(mx, mz);
    b.x = nx; b.z = nz;
    // facing the way they go; stopped, they turn to you if you're near (the one on the corner always does)
    const yaw = b.v < 0.3 && b.d < (holding ? 26 : 9) ? Math.atan2(pp.x - b.x, pp.z - b.z) : went > dt * 0.4 && Math.abs(b.ex) + Math.abs(b.ez) > 0.3 ? Math.atan2(mx, mz) : p.yaw;
    const before = b.yaw;
    b.yaw = dampAngle(b.yaw, yaw, b.kind.skates ? 5 : 6, dt);
    p.x = nx; p.z = nz;
    const g = this.ground(p);
    b.gy = Math.abs(g - b.gy) > 1.5 ? g : b.gy + (g - b.gy) * Math.min(1, dt * 14);
    b.y = b.gy;
    const turn = dt > 0 ? wrapAngle(b.yaw - before) / dt : 0;
    a.speed = b.v; a.lean = b.kind.skates ? Math.max(-1, Math.min(1, -turn * 0.3)) : 0;
    a.push += ((b.kind.skates && b.v > 1 && Math.sin(b.tape * Math.PI / 8) > -0.2 ? 0.55 : 0) - a.push) * Math.min(1, dt * 3);
    a.walk = b.kind.skates ? undefined : b.tape * Math.PI * (b.track.bpm > 140 ? 0.5 : 1);
  }

  private sources: Source[] = [];
  /** whose music you hear, and how loud */
  private listen(dt: number, s: Session) {
    const mine = this.mine();
    // (a club's music fills the room; outside, it comes muffled through the door and the hatch)
    const pp = s.player.pos;
    for (const c of this.clubs) { const r = c.room, d = r.doors[0]; c.d = this.world.roomAt(pp.x, pp.y + 0.5, pp.z) === r ? 0 : 17 + Math.min(Math.hypot(pp.x - d.x, pp.y - d.y, pp.z - d.z), Math.hypot(pp.x - r.hatch!.x, pp.y - r.hatch!.y, pp.z - r.hatch!.z)) * 1.3; }
    const all = this.sources;
    all.length = 0;
    for (const b of this.list) all.push(b);
    for (const b of this.clubs) all.push(b);
    for (const b of all) if (b !== this.playing) b.tape += dt * b.track.bpm / 60;
    // the nearest; the one that's on keeps it unless another is a good deal nearer
    let best: Source | null = null;
    for (const b of all) if (b.on && b.d < HEAR && (!best || b.d < best.d)) best = b;
    const cur = this.playing;
    const keep = cur && cur.on && cur.d < LOSE && (!best || best === cur || best.d > cur.d * 0.65);
    const target = keep && cur && !this.hush() ? THREE.MathUtils.clamp(1 - (cur.d - 4) / (HEAR - 4), 0, 1) : 0;
    this.near += (target - this.near) * Math.min(1, dt * 5);
    const deck = this.deck;
    if (cur) {
      // (with the sound off its clock stands still, and they carry on by ours)
      if (deck?.running && deck.seq.playing) cur.tape = Math.max(cur.tape - 0.5, deck.beats); else cur.tape += dt * cur.track.bpm / 60;
      const on = cur.track;
      // the tape runs on to the next tune at the end, or if you've just put the same one on
      if (cur.tape / 4 >= bars(on) || on.id === mine) { cur.track = this.pickTrack(on); cur.tape = 0; deck?.tuneIn(cur.track, 0); }
      if (!keep && this.near < 0.03) { deck?.tuneOut(); this.playing = null; this.near = 0; return; }
      if (deck) {
        const e = s.camera.cam.matrixWorld.elements;
        _v.set(cur.x, cur.y + 1.5, cur.z).sub(s.camera.cam.position);
        const l = Math.max(3, _v.length());
        deck.mix(this.near, (_v.x * e[0] + _v.y * e[1] + _v.z * e[2]) / l);
      }
    } else if (best) {
      if (best.track.id === mine) { best.track = this.pickTrack(best.track); best.tape = 0; }
      this.playing = best;
      best.tape = Math.floor(best.tape / 4) * 4;
      deck?.tuneIn(best.track, best.tape);
    }
  }

  /** notes drifting up off a box, a new one on the beat */
  private float(b: Boomer, n: number, cam: THREE.Camera) {
    if (b.d > 60) return n;
    b.box.getWorldPosition(_w);
    const c = _c.set(b.kind.glow);
    for (let i = 0; i < NOTES && n < this.notes.instanceMatrix.count; i++) {
      const u = (b.tape / NOTES + i / NOTES) % 1, turn = Math.floor(b.tape / NOTES + i / NOTES), side = ((i * 2 + turn) % 3) - 1;
      _v.set(_w.x + Math.sin(u * 5 + i * 2.1) * 0.22 + side * 0.4 * u, _w.y + 0.3 + u * 1.7, _w.z + Math.cos(u * 4 + i * 1.7) * 0.22);
      _q.setFromAxisAngle(_z, Math.sin(u * 7 + i) * 0.35).premultiply(cam.quaternion);
      this.notes.setMatrixAt(n, _m.compose(_v, _q, _s.setScalar(Math.min(1, u * 6) * Math.min(1, (1 - u) * 3))));
      this.notes.setColorAt(n++, c);
    }
    return n;
  }

  /** the deck stops with the square */
  dispose() { this.deck?.dispose(); this.deck = null; this.playing = null; }
}
const _c = new THREE.Color();

/** a pair of quavers in ink with a coloured middle (tinted per box) */
function noteTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.lineCap = g.lineJoin = 'round';
  for (const [col, w] of [['#14082b', 9], ['#ffffff', 0]] as const) {
    g.fillStyle = g.strokeStyle = col;
    for (const x of [18, 44]) {
      g.beginPath(); g.ellipse(x - 2, 48 - (x > 30 ? 5 : 0), 8, 6, -0.4, 0, 7); g.fill(); if (w) { g.lineWidth = w; g.stroke(); }
      g.beginPath(); g.moveTo(x + 5, 47 - (x > 30 ? 5 : 0)); g.lineTo(x + 5, 16 - (x > 30 ? 5 : 0)); g.lineWidth = 4 + w; g.stroke();
    }
    g.beginPath(); g.moveTo(23, 18); g.lineTo(49, 13); g.lineWidth = 8 + w; g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
