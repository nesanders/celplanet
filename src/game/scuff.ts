import * as THREE from 'three';
import type { Session } from './session';
import { CHIP, Chips, Tracks, kickNight, type Puffs } from '../render/kick';
import { ROOMS } from '../render/rooms';
import { WET, standing } from '../render/wet';

// Wheels on the ground: what they throw up and what they leave behind. What's underfoot is read off the
// picture the ground's painted from (World.paint), so grass throws grass, a beach throws sand and a red
// clay court throws red dust, without anybody having to say which is which.

type Ground = 'hard' | 'grass' | 'sand' | 'snow' | 'gravel' | 'floor';
/** how much each gives up: dust, bits, whether wheels sink in, and how fast you've to be going for it to fly just from rolling */
const GIVE: Record<Ground, { dust: number; bits: number; soft: boolean; roll: number; chip: number }> = {
  hard: { dust: 0.45, bits: 0.25, soft: false, roll: 99, chip: CHIP.pebble }, floor: { dust: 0.3, bits: 0, soft: false, roll: 99, chip: CHIP.pebble },
  grass: { dust: 0.6, bits: 0.9, soft: true, roll: 3, chip: CHIP.blade }, sand: { dust: 1.25, bits: 0.8, soft: true, roll: 2, chip: CHIP.clod },
  snow: { dust: 1.25, bits: 0.9, soft: true, roll: 2, chip: CHIP.clod }, gravel: { dust: 1, bits: 1, soft: true, roll: 2.5, chip: CHIP.pebble },
};
const PALE = new THREE.Color(0xe4dcf0), EARTH = new THREE.Color(0xd2b483), RUBBER = new THREE.Color(0x241a44), WATER = new THREE.Color(0xa8eaff), SPRAY = new THREE.Color(0xd8f6ff), DAMP = new THREE.Color(0x4a4478), FLOOR = new THREE.Color(0xd8d0e6);
const foot = [new THREE.Vector3(), new THREE.Vector3()], _v = new THREE.Vector3(), _c = new THREE.Color();

export class Scuff {
  readonly chips: Chips;
  readonly tracks = new Tracks();
  /** what's underfoot, its dust's colour and its bits' */
  private on: Ground = 'hard'; private dust = new THREE.Color(); private bit = new THREE.Color(); private raw = new THREE.Color();
  private wet = 0; private pool = false;
  /** wheels still wet from a puddle: seconds */
  private drip = 0;
  private due = 0; private dueBits = 0; private strokes = 0; private was = { ground: true, stun: false };
  /** `thrift`: 1, or less where every little helps (phones) */
  constructor(private puffs: Puffs, private thrift = 1) { this.chips = new Chips(thrift < 1 ? 140 : 260); }

  /** what's at (x, z) underfoot at y */
  private read(s: Session, x: number, y: number, z: number) {
    const w = s.world, c = this.raw; this.wet = WET.uWet.value.x; this.pool = false;
    const top = w.surfaceAt(x, z, y + 0.15);
    if ((top && !/quay|walkway/.test(top.name ?? '')) || !w.tint(x, z, c)) { this.on = 'floor'; this.dust.copy(FLOOR); this.bit.copy(FLOOR); if (top && w.rooms.length && w.roomAt(x, y + 1, z)) this.wet = 0; return; }
    // (by its colour, as it's painted: green's grass, no blue in it's sand or straw, blue-white is snow)
    const r = Math.sqrt(c.r), g = Math.sqrt(c.g), b = Math.sqrt(c.b), mx = Math.max(r, g, b, 0.01), rough = w.roughAt(x, z);
    this.on = b > r * 1.04 && r > 0.72 ? 'snow' : g > r * 1.06 && g > b * 1.2 ? 'grass' : b < mx * 0.72 ? (g > r * 0.93 ? 'grass' : 'sand') : rough === 4 ? 'gravel' : 'hard';
    this.pool = this.on === 'hard' && standing(x, z);
    if (this.on === 'grass') { this.dust.copy(c).lerp(EARTH, 0.7).multiplyScalar(1.12); this.bit.copy(c).multiplyScalar(Math.random() < 0.5 ? 1.5 : 0.72); }
    else if (this.on === 'hard') { this.dust.copy(c).lerp(PALE, 0.72); this.bit.copy(c).multiplyScalar(0.8); }
    else { this.dust.copy(c).lerp(PALE, 0.22); this.bit.copy(c).multiplyScalar(0.86); }
    // (damp ground doesn't make dust)
  }

  /** `n` (may be a fraction) puffs and bits thrown from `p` along (vx, vy, vz), spreading */
  private throwUp(s: Session, p: THREE.Vector3, vx: number, vy: number, vz: number, n: number, size: number, spread = 1) {
    const G = GIVE[this.on], y = p.y, R = () => Math.random() - 0.5;
    if (this.wet > 0.35 && this.on !== 'snow') {
      // wet through: it's water that flies
      const k = n * (this.pool ? 5 : 2.2) * this.thrift;
      for (let i = Math.floor(k + Math.random()); i > 0; i--) this.chips.add(CHIP.drop, p.x + R() * 0.15, y + 0.05, p.z + R() * 0.15, vx * 0.8 + R() * 2.2 * spread, vy * 1.2 + Math.random() * 1.8, vz * 0.8 + R() * 2.2 * spread, (this.pool ? 0.11 : 0.07) + Math.random() * 0.09, 0.9, y, WATER);
      // (a sheet of it, going through standing water)
      if (this.pool) for (let i = Math.floor(n * 1.1 * this.thrift + Math.random()); i > 0; i--) this.puffs.puff(p.x + R() * 0.2, y + 0.04, p.z + R() * 0.2, vx * 1.1 + R() * 1.6 * spread, vy * 0.9 + 0.5, vz * 1.1 + R() * 1.6 * spread, 0.26 + Math.random() * 0.26, 0.26 + Math.random() * 0.16, SPRAY);
      if (this.on === 'hard' || this.on === 'floor') return;
      n *= 0.4;
    }
    for (let i = Math.floor(n * G.dust * this.thrift + Math.random()); i > 0; i--) this.puffs.puff(p.x + R() * 0.18, y + 0.06 + Math.random() * 0.05, p.z + R() * 0.18, vx + R() * spread, vy * (0.4 + Math.random() * 0.6), vz + R() * spread, size * (0.65 + Math.random() * 0.6), 0.4 + Math.random() * 0.35, this.dust);
    for (let i = Math.floor(n * G.bits * 1.5 * this.thrift + Math.random()); i > 0; i--) this.chips.add(G.chip, p.x + R() * 0.15, y + 0.05, p.z + R() * 0.15, vx * 1.3 + R() * 2 * spread, vy * 1.6 + 0.8 + Math.random() * 1.6, vz * 1.3 + R() * 2 * spread, (G.chip === CHIP.blade ? 0.2 : 0.09) * (0.7 + Math.random() * 0.6), 1.5, y, this.bit);
  }

  /** down on the ground: 0..1 how hard, and 'bail' for all of you at once */
  land(s: Session, at: THREE.Vector3, k: number) {
    this.read(s, at.x, at.y, at.z);
    if (this.pool) this.puffs.ring(_v.copy(at), Math.round((6 + k * 8) * this.thrift), 2 + k * 3, 0.45 + k * 0.4, 0.34, SPRAY);
    const G = GIVE[this.on], v = s.player.vel, soft = this.wet > 0.35 && this.on !== 'snow', n = Math.round((5 + k * 11) * Math.min(1.3, 0.55 + G.dust * 0.6) * this.thrift);
    if (!soft) this.puffs.ring(_v.copy(at), n, 1.5 + k * 3.6, 0.42 + k * 0.5, 0.45 + k * 0.4, this.dust);
    for (let i = 0; i < 6 + k * 12; i++) {
      const a = (i / (6 + k * 12)) * 6.28; _v.set(at.x + Math.cos(a) * 0.2, at.y, at.z + Math.sin(a) * 0.2);
      if (soft) for (let j = this.pool ? 3 : 1; j > 0; j--) this.chips.add(CHIP.drop, _v.x, _v.y + 0.05, _v.z, Math.cos(a) * (1.6 + k * 2) + v.x * 0.2, 2 + k * 3 + Math.random(), Math.sin(a) * (1.6 + k * 2) + v.z * 0.2, 0.08 + Math.random() * 0.08, 1.1, at.y, WATER);
      else if (Math.random() < G.bits) this.chips.add(G.chip, _v.x, _v.y + 0.05, _v.z, Math.cos(a) * (1.4 + k * 2.4) + v.x * 0.25, 1.6 + k * 2.6 + Math.random(), Math.sin(a) * (1.4 + k * 2.4) + v.z * 0.25, (G.chip === CHIP.blade ? 0.19 : 0.1) * (0.7 + Math.random() * 0.6), 1.6, at.y, this.bit);
    }
  }

  update(dt: number, s: Session) {
    const P = s.player, M = P.model, A = M.animator, now = s.time;
    kickNight(ROOMS.uRoomNight.value);
    const down = P.grounded && (P.state === 'skate' || P.state === 'stun'), hs = Math.hypot(P.vel.x, P.vel.z), dx = hs > 0.2 ? P.vel.x / hs : Math.sin(P.facing), dz = hs > 0.2 ? P.vel.z / hs : Math.cos(P.facing);
    const stroke = A.strokes !== this.strokes; this.strokes = A.strokes;
    if (down && !P.foot && hs > 0.6) {
      this.read(s, P.pos.x, P.pos.y, P.pos.z);
      const G = GIVE[this.on];
      M.footL.localToWorld(foot[0].set(0, -0.2, -0.08)); M.footR.localToWorld(foot[1].set(0, -0.2, -0.08));
      for (const f of foot) f.y = P.pos.y + Math.max(0, Math.min(0.5, f.y - P.pos.y)) * 0.25;
      const lean = P.anim.lean, carve = Math.max(0, Math.abs(lean) - 0.3) / 0.7 * Math.min(1, hs / 7), out = Math.sign(lean) || 1, brake = P.braking && hs > 2, stun = P.state === 'stun';
      // (+x of the skater is their left: leaning left throws it out to the right)
      const ox = -Math.cos(P.facing) * out, oz = Math.sin(P.facing) * out;
      if (stroke && !brake) { const k = Math.sin(now * 9) > 0 ? 0 : 1; this.throwUp(s, foot[k], -dx * 1.6, 0.8, -dz * 1.6, 2.4, 0.3 + (G.soft ? 0.12 : 0)); }
      // by the second: rolling on what's loose, leaning hard over, dragging a skate, sliding on the seat of your trousers, the jets
      let rate = 0, vx = -dx * hs * 0.12, vy = 0.7, vz = -dz * hs * 0.12, size = 0.3, k = Math.random() < 0.5 ? 0 : 1;
      if (hs > G.roll) { rate += Math.min(1, (hs - G.roll) / 6) * 34; size = 0.34 + Math.min(0.34, hs * 0.03); vy += hs * 0.05; }
      if (this.wet > 0.35 && hs > 3) { rate += Math.min(1, hs / 10) * 12; if (this.pool) { rate += 26; vy += 1; } }
      if (carve > 0.05) { rate += carve * 46; vx += ox * hs * 0.24 * carve; vz += oz * hs * 0.24 * carve; vy += carve * 0.7; size += carve * 0.16; k = out > 0 ? 1 : 0; }
      if (brake) { rate += 30 + hs * 5; vx = dx * hs * 0.28 + ox * 0.8; vz = dz * hs * 0.28 + oz * 0.8; vy += 0.5; size += 0.2; }
      if (stun) { rate += hs * 7; size += 0.12; }
      if (P.boosting) { rate += 16; vx -= dx * 3; vz -= dz * 3; size += 0.1; }
      this.due += rate * dt; const n = Math.min(4, Math.floor(this.due)); this.due -= Math.floor(this.due);
      for (let i = 0; i < n; i++) this.throwUp(s, foot[brake || carve > 0.05 ? k : i & 1], vx, vy, vz, 1, size);
      // what's left behind
      if (this.pool) this.drip = 1.6; else this.drip = Math.max(0, this.drip - dt * Math.min(1, hs / 4));
      const mark = this.on === 'floor' ? null : G.soft ? _c.copy(this.raw).multiplyScalar(this.on === 'snow' ? 0.62 : 0.5) : brake || carve > 0.55 ? RUBBER : this.drip > 0 && !this.pool ? DAMP : null;
      for (const f of [0, 1]) this.tracks.mark(f, foot[f].x, P.pos.y, foot[f].z, dx, dz, G.soft ? 0.11 : mark === RUBBER ? 0.075 : 0.06, mark && (this.on === 'hard' && brake && f === 1 ? null : mark), now);
    } else { this.due = 0; for (const f of [0, 1]) this.tracks.mark(f, 0, 0, 0, 1, 0, 0, null, now); }
    // off the ground: a kick of it left behind
    if (this.was.ground && !P.grounded && P.vel.y > 2.5 && P.state === 'air') { this.read(s, P.pos.x, P.pos.y - 0.1, P.pos.z); _v.copy(P.pos); for (let i = 0; i < 4; i++) this.throwUp(s, _v, -dx * 1.4 + (Math.random() - 0.5) * 2, 0.7, -dz * 1.4 + (Math.random() - 0.5) * 2, 1.4, 0.34); }
    this.was.ground = P.grounded;
    this.chips.update(dt); this.tracks.update(now);
  }

  /** somebody else's skates (the crews'), near enough to see: a scuff to each push */
  other(s: Session, p: { x: number; y: number; z: number }, yaw: number, v: number) {
    this.read(s, p.x, p.y, p.z); _v.set(p.x, p.y, p.z); this.throwUp(s, _v, -Math.sin(yaw) * v * 0.15, 0.7, -Math.cos(yaw) * v * 0.15, GIVE[this.on].soft ? 2 : 1.4, 0.3);
  }
}
