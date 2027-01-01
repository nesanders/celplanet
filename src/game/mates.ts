import * as THREE from 'three';
import { CharacterModel, type Look } from './character';
import type { AnimInput, Dance } from './anim';
import type { Spot } from './graffiti';
import type { Session } from './session';
import { plant } from './contact';
import { dampAngle, mulberry32, wrapAngle } from '../core/math';
import { blobShadowMaterial } from '../render/fx';
import { cast } from '../render/castshadow';
import { disposeTree } from '../render/dispose';
import type { VoiceName } from '../audio/babble';
import type { World } from '../world/collision';

// Whoever's riding with you. They don't find their own way: you leave a trail of everywhere you've been
// and everything you did there, and they ride it, so they grind what you grind and climb what you climb.
// In the open they're alongside, where you can see them; for a rail, a jump or a wall they fall into line. Where a trail can't be followed (a lift, a boat, the glider, a dip in the river)
// they drop out of it, and skate in again from behind you once you're back on your feet.

/** a moment of yours: where, which way up, doing what, how far along and how fast */
interface Step { p: THREE.Vector3; q: THREE.Quaternion; yaw: number; a: AnimInput; d: number; v: number; rest: boolean }
export interface Rides { id: string; name: string; look: Look; col: string; voice: VoiceName; who: number }
export interface Mate extends Rides {
  model: CharacterModel; shadow: THREE.Mesh; anim: AnimInput;
  /** for the voices and the traffic */
  x: number; y: number; z: number; yaw: number;
  /** how far along the trail, and how fast */
  s: number; v: number;
  side: number; lat: number;
  /** where they really are from where they ought to be: made up as they go */
  off: THREE.Vector3; shove: THREE.Vector2;
  can: THREE.Mesh; was: AnimInput['state']; stuck: number; seen: boolean; strokes?: number;
}

export const WITH_YOU = 3;
/** how far behind you each is, in the open and in a line; and how far to the side in the open */
const STEP = 0.25, NEAR = [0.9, 1.6, 2.6], LINE = [1.9, 3.5, 5.1], ABREAST = [-1.9, 1.9, -3.1], KEEP = 70, DANCES: Dance[] = ['toprock', 'runningman', 'wave', 'twostep', 'hops', 'cheer', 'nod', 'robot'];
const _p = new THREE.Vector3(), _v = new THREE.Vector3(), _q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
export const still = (): AnimInput => ({
  state: 'skate', speed: 0, push: 0, boost: false, brake: false, lean: 0, velY: 0, grounded: true, shootCharge: -1, hasBall: false, spinning: false, vert: false, grab: 'mute', grindStyle: 'frontside', grindSide: 1,
  dunkName: '', dunkU: 1, hangT: 0, lookYaw: 0, spin: 0, flip: 0,
});

export class Mates {
  readonly group = new THREE.Group();
  readonly list: Mate[] = [];
  private trail: Step[] = [];
  private steady = 0; private lost = true; private last = new THREE.Vector3(NaN, 0, 0);
  private canGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.19, 8);

  constructor(private world: World) { this.group.name = 'mates'; }

  add(r: Rides, from?: { x: number; y: number; z: number; yaw: number }, body?: { model: CharacterModel; shadow: THREE.Mesh }) {
    const d = mulberry32(r.who ^ 0x77);
    // (the one who's just joined comes as they are: it's a whole model to build)
    const model = body?.model ?? new CharacterModel(r.look), shadow = body?.shadow ?? new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3).rotateX(-Math.PI / 2), blobShadowMaterial(0.5));
    model.animator.dances = [DANCES[Math.floor(d() * DANCES.length)], DANCES[Math.floor(d() * DANCES.length)]];
    if (!body) { shadow.renderOrder = 1; cast.follow(shadow); }
    model.root.rotation.order = 'YXZ';
    const can = new THREE.Mesh(this.canGeo, new THREE.MeshToonMaterial({ color: r.col })); can.position.set(0, -0.07, 0.07); can.visible = false; model.handR.add(can);
    this.group.add(model.root, shadow);
    const m: Mate = { ...r, model, shadow, can, anim: still(), x: 0, y: 0, z: 0, yaw: 0, s: 0, v: 0, side: 0, lat: 0, off: new THREE.Vector3(), shove: new THREE.Vector2(), was: 'skate', stuck: 0, seen: false };
    this.list.push(m); this.line();
    const k = this.list.length - 1, h = this.head;
    if (from && h && !this.lost) {
      // from where they're standing
      m.s = Math.max(this.trail[0].d, h.d - LINE[k % 3]); const at = this.at(m.s);
      m.off.set(from.x - at.p.x, from.y - at.p.y, from.z - at.p.z); m.seen = true; m.yaw = from.yaw;
    } else {
      this.lost = true;
      // (nobody's been following, so there's no trail yet: they wait where they are till there is)
      if (from) { m.x = from.x; m.y = from.y; m.z = from.z; m.yaw = from.yaw; m.seen = true; }
    }
    this.show(m, m.seen);
    return m;
  }
  remove(id: string) {
    const i = this.list.findIndex((m) => m.id === id); if (i < 0) return;
    const [m] = this.list.splice(i, 1); m.model.root.removeFromParent(); m.shadow.removeFromParent(); disposeTree(m.model.root); disposeTree(m.shadow); this.line();
  }
  private line() { this.list.forEach((m, k) => { m.side = ABREAST[k % 3]; }); }
  private show(m: Mate, on: boolean) { m.seen = on; m.model.root.visible = m.shadow.visible = on; }
  private get head() { return this.trail[this.trail.length - 1]; }

  // ---- the trail ---------------------------------------------------------------------------------

  private at(d: number): { p: THREE.Vector3; q: THREE.Quaternion; yaw: number; a: AnimInput; v: number; rest: boolean; u: number; next: Step } {
    const t = this.trail; let lo = 0, hi = t.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (t[m].d <= d) lo = m; else hi = m - 1; }
    const a = t[lo], b = t[Math.min(t.length - 1, lo + 1)], u = b.d > a.d ? Math.min(1, Math.max(0, (d - a.d) / (b.d - a.d))) : 0;
    return { p: _p.lerpVectors(a.p, b.p, u), q: _q.slerpQuaternions(a.q, b.q, u), yaw: a.yaw + wrapAngle(b.yaw - a.yaw) * u, a: a.a, v: a.v, rest: a.rest && (b.rest || u < 0.5), u, next: b };
  }

  /** where you are now, if it's somewhere that can be followed */
  private mark(ses: Session) {
    const P = ses.player, root = P.model.root, can = !P.gliding && !ses.carry.on && !ses.camera.lift && root.visible && !ses.world.inWater(P.pos.x, P.pos.z, P.pos.y);
    const hop = Math.hypot(P.pos.x - this.last.x, P.pos.y - this.last.y, P.pos.z - this.last.z), fast = P.vel.length();
    if (!can || !(hop < Math.max(4, fast * 0.25))) { if (this.trail.length) this.lost = true; this.steady = 0; }
    this.last.copy(P.pos);
    if (this.lost || !can) return;
    const h = this.head, a = P.anim, d = h ? P.pos.distanceTo(h.p) : Infinity;
    if (h && d < STEP && (a.state === h.a.state || d < 0.02)) return;
    const rest = P.state === 'skate' && P.grounded;
    this.trail.push({ p: P.pos.clone(), q: root.quaternion.clone(), yaw: P.facing, a: { ...a }, d: h ? h.d + d : 0, v: fast, rest });
    if (this.trail.length > 40 && this.trail[20].d < this.head.d - KEEP) this.trail.splice(0, 20);
  }

  /** back on your feet after something they couldn't follow: they skate in from wherever's clear behind the camera */
  private arrive(ses: Session) {
    const w = this.world, P = ses.player, dir = ses.camera.cam.getWorldDirection(_v), back = Math.atan2(-dir.x, -dir.z), step = 0.5;
    let best: THREE.Vector3[] = [];
    for (const turn of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.4, -2.4, Math.PI]) {
      const a = back + turn, l: THREE.Vector3[] = []; let y = P.pos.y;
      for (let k = 1; k <= 26; k++) {
        const x = P.pos.x + Math.sin(a) * k * step, z = P.pos.z + Math.cos(a) * k * step, g = w.groundAt(x, z, y + 0.6);
        if (Math.abs(g - y) > 0.4 || w.inWater(x, z, g) || Math.abs(x) > w.half - 2 || Math.abs(z) > w.half - 2) break;
        y = g; l.push(new THREE.Vector3(x, y, z));
      }
      if (l.length > best.length * (turn ? 1.35 : 1)) best = l;
      if (best.length >= 18) break;
    }
    const pts = [P.pos.clone(), ...best].reverse(), yaw = pts.length > 1 ? Math.atan2(P.pos.x - pts[0].x, P.pos.z - pts[0].z) : P.facing, q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    let d = 0; this.trail = pts.map((p, i) => { if (i) d += p.distanceTo(pts[i - 1]); return { p, q, yaw, a: { ...still(), speed: 6, push: 0.7 }, d, v: 6, rest: true }; });
    this.lost = false;
    this.list.forEach((m, k) => {
      m.s = Math.max(0, Math.min(d - LINE[k % 3], (this.list.length - 1 - k) * 1.4)); m.v = 5;
      const at = this.at(m.s);
      // (still about: from where they are. Otherwise they've been round the corner all along)
      const far = Math.hypot(m.x - at.p.x, m.z - at.p.z);
      if (m.seen && Math.hypot(m.x - P.pos.x, m.z - P.pos.z) < 14 && Math.abs(m.y - P.pos.y) < 2.5) {
        // (beside you already: straight to their place, not round behind the camera first)
        m.s = Math.max(0, d - LINE[k % 3]); const by = this.at(m.s); m.off.set(m.x - by.p.x, m.y - by.p.y, m.z - by.p.z);
      } else if (m.seen && far < 22 && Math.abs(m.y - at.p.y) < 2.5) m.off.set(m.x - at.p.x, m.y - at.p.y, m.z - at.p.z);
      else { m.off.set(0, 0, 0); m.yaw = yaw; if (d < 5) ses.puffs.ring(at.p, 7, 1.8, 0.5, 0.4); }
      this.show(m, true);
    });
  }

  // ---- at a wall ---------------------------------------------------------------------------------

  /** where the nth of them stands to paint this with you: an end each, and one keeping a lookout */
  private place(s: Spot, k: number, out: THREE.Vector3): number | null {
    const w = this.world, e = k === 1 ? -1 : 1, roof = s.kind === 'roof', up = _v.crossVectors(s.n, s.u).normalize();
    for (const [u, n] of k < 2 ? [[s.w / 2 + 0.35, 1.05], [s.w / 2 - 0.3, 1.15], [s.w / 2 + 1.2, 1.6]] : [[s.w / 2 + 2.2, 2.6], [-s.w / 2 - 2.2, 2.6], [s.w / 2 + 1.4, 3.4]]) {
      out.copy(s.c).addScaledVector(s.u, u * e); if (roof) out.addScaledVector(up, k < 2 ? -s.h * 0.15 : -s.h / 2 - 1); else out.addScaledVector(s.n, n);
      const g = w.groundAt(out.x, out.z, s.stand.y + 0.7); if (Math.abs(g - s.stand.y) > 0.5) continue;
      out.y = g;
      return k >= 2 ? Math.atan2(s.n.x || -up.x, s.n.z || -up.z) : roof ? Math.atan2(s.c.x - out.x, s.c.z - out.z) : Math.atan2(-s.n.x, -s.n.z);
    }
    return null;
  }

  // ---- every frame -------------------------------------------------------------------------------

  /** `job`: the wall you're painting, and whether the paint's going on */
  update(dt: number, ses: Session, job: { s: Spot; on: boolean; over: boolean } | null) {
    if (!this.list.length) { this.trail.length = 0; this.lost = true; this.last.set(NaN, 0, 0); return; }
    const P = ses.player; this.mark(ses);
    if (this.lost) {
      this.steady = P.grounded && P.state === 'skate' && !P.gliding && !ses.carry.on && !ses.camera.lift && P.model.root.visible ? this.steady + dt : 0;
      if (this.steady > 0.45) this.arrive(ses);
    }
    const H = this.head, T = ses.time;
    this.list.forEach((m, k) => {
      if (!H) { if (m.seen) { Object.assign(m.anim, still()); m.model.root.position.set(m.x, m.y, m.z); m.model.root.rotation.set(0, m.yaw, 0); m.model.update(dt, m.anim); m.shadow.position.set(m.x, m.y + 0.03, m.z); } return; }
      const end = H.d + (this.lost ? 0 : Math.min(2, H.p.distanceTo(P.pos))), slot = job ? this.place(job.s, k, _slot) : null;
      // ---- along the trail: a few metres back, and never stopping anywhere but on their feet
      let c = this.at(m.s); const open = H.rest && P.grounded && P.state === 'skate' && c.rest, gap = (open ? NEAR : LINE)[k % 3], yours = open ? Math.hypot(P.vel.x, P.vel.z) : 0, want = end - (this.lost ? 0.6 + k * 1.1 : gap), fast = Math.max(9, P.vel.length() * 1.35 + 4);
      const vt = c.rest ? Math.min(fast, Math.max(0, yours + (want - m.s) * 2.6)) : Math.min(fast, Math.max(4, c.v, (want - m.s) * 1.6));
      m.v = c.rest ? m.v + (vt - m.v) * Math.min(1, dt * 7) : vt;
      const s0 = m.s; m.s = Math.max(this.trail[0].d, Math.min(end - 0.5, H.d, m.s + m.v * dt)); if (m.s < s0) m.s = Math.min(s0, H.d);
      c = this.at(m.s);
      const going = (m.s - s0) / Math.max(dt, 1e-4), idle = c.rest && going < 0.4;
      // ---- and to one side of it, where there's room
      const rx = -Math.cos(c.yaw), rz = Math.sin(c.yaw), fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
      const free = (o: number) => [0, 1.3, 2.8].every((e) => Math.abs(this.world.groundAt(c.p.x + rx * o + fx * e, c.p.z + rz * o + fz * e, c.p.y + 0.6) - c.p.y) < 0.4) && !this.list.some((q) => q !== m && Math.abs(q.lat - o) < 0.9 && Math.abs(q.s - m.s) < 1.3);
      const side = open || idle ? [m.side, m.side * 0.55, -m.side, 0].find((o) => !o || free(o)) ?? 0 : 0;
      m.lat += Math.max(-5 * dt, Math.min(5 * dt, (side - m.lat) * Math.min(1, dt * (c.rest ? 4 : 10))));
      _to.set(c.p.x + rx * m.lat, c.p.y, c.p.z + rz * m.lat);
      let yaw = c.yaw, a = c.a, paint: AnimInput['paint'] = null, rest = c.rest;
      if (slot !== null) { _to.copy(_slot); yaw = slot; rest = true; }
      // (changing from one to the other, they've the difference to skate)
      if ((slot !== null) !== !!m.stuck) { m.off.set(m.x - _to.x, m.y - _to.y, m.z - _to.z); m.stuck = slot !== null ? 1 : 0; }
      const L = m.off.length(), run = L > 0.25; if (L > 0) m.off.multiplyScalar(Math.max(0, L - (4 + L * 1.2) * dt) / L);
      // ---- out of your way
      const dx = _to.x + m.off.x - P.pos.x, dz = _to.z + m.off.z - P.pos.z, near = Math.hypot(dx, dz), room = 1.05;
      if (rest && near < room && Math.abs(_to.y - P.pos.y) < 1.4) { const j = (room - near) / Math.max(near, 0.05); m.shove.x += dx * j * Math.min(1, dt * 14); m.shove.y += dz * j * Math.min(1, dt * 14); }
      m.shove.multiplyScalar(Math.exp(-dt * 1.6)); if (m.shove.length() > 1.3) m.shove.setLength(1.3);
      let x = _to.x + m.off.x + (rest ? m.shove.x : 0), y = _to.y + m.off.y, z = _to.z + m.off.z + (rest ? m.shove.y : 0);
      if (rest) {
        let g = this.world.groundAt(x, z, y + 0.7);
        // (into something: back onto your line, which is known to be clear; or hurry up, if they're on their way to it)
        if (g - y > 0.75) {
          m.lat *= 0.5; m.shove.set(0, 0);
          if (m.off.length() > 1.6) m.off.multiplyScalar(Math.exp(-dt * 9)); else { if (slot === null) { m.off.set(0, 0, 0); x = c.p.x; y = c.p.y; z = c.p.z; } g = this.world.groundAt(x, z, y + 0.7); }
        }
        if (Math.abs(g - y) < 0.75) y = g;
      }
      const mvx = x - m.x, mvz = z - m.z, sp = dt > 0 ? Math.min(20, Math.hypot(mvx, mvz) / dt) : 0;
      if (run && sp > 1) yaw = Math.atan2(mvx, mvz); else if (idle && slot === null && near < 9) yaw = Math.atan2(P.pos.x - x, P.pos.z - z);
      const turn = wrapAngle(yaw - m.yaw); m.yaw = dampAngle(m.yaw, yaw, idle || run ? 7 : 16, dt); m.x = x; m.y = y; m.z = z;
      // ---- in the pose you were in there (less the boots: theirs stay on)
      const A = m.anim; Object.assign(A, a); A.walk = A.swap = undefined; A.ground = null; A.tired = 0; A.boost = false; A.shootCharge = -1;
      if (A.state === 'stun' || A.climb !== undefined && rest) { A.state = 'skate'; A.climb = undefined; }
      if (rest) { A.state = 'skate'; A.grounded = true; A.speed = sp; A.velY = 0; A.spinning = false; A.brake = false; A.push = sp > 1.5 && (run || m.v > c.v * 0.8) ? 0.65 : 0; A.lean = Math.max(-1, Math.min(1, -turn * 1.4)) * Math.min(1, sp / 5); A.spin = A.flip = A.roll = 0; }
      if (slot !== null && job && !run && k < 2) paint = { at: job.over ? 'done' : job.on ? 'fill' : 'wait', x: Math.sin(T * 2.1 + k * 2) * 0.5, y: Math.sin(T * 3.3 + k) * 0.5, roof: job.s.kind === 'roof', on: job.on && !job.over };
      A.paint = paint; m.can.visible = slot !== null && k < 2;
      if (paint?.on && Math.random() < dt * 9) { m.model.handWorld(_h); ses.particles.burst(_h, 2, [_col.set(m.col)], 1.4, 0.5, 5); }
      const N = m.model.animator; if (A.state !== m.was) { if (A.state === 'skate' && m.was !== 'grind') N.trigger('land', 4); else if (A.state === 'grind') N.trigger('grindOn'); else if (A.state === 'air') N.trigger('jump'); m.was = A.state; }
      // ---- drawn
      const d = Math.hypot(x - P.pos.x, z - P.pos.z), C = ses.camera.cam.position, lens = Math.hypot(x - C.x, y + 1 - C.y, z - C.z);
      // (never with their back filling the picture)
      const on = m.seen && d < 120 && lens > (m.model.root.visible ? 2.5 : 3); m.model.root.visible = m.shadow.visible = on; if (!on) return;
      m.model.root.position.set(x, y, z);
      if (rest) m.model.root.rotation.set(0, m.yaw, 0); else m.model.root.quaternion.copy(c.q);
      m.model.update(dt, A);
      if (rest && d < 45) plant(m.model, this.world, x, y, z, dt);
      if (N.strokes !== m.strokes) { m.strokes = N.strokes; if (d < 24 && rest && sp > 1) ses.scuff.other(ses, m, m.yaw, sp); }
      const g = rest ? y : this.world.groundAt(x, z, y + 0.3); m.shadow.position.set(x, g + 0.03, z); m.shadow.scale.setScalar(Math.max(0.35, 1 - (y - g) * 0.12));
    });
  }
  /** you pulled something off: they let you know */
  cheer(at: THREE.Vector3) { for (const m of this.list) if (m.seen && m.was === 'skate' && Math.hypot(m.x - at.x, m.z - at.z) < 22) m.model.animator.trigger('wave', Math.random() < 0.5 ? 1 : -1); }
  /** out of the picture for a moment: anyone nearer than `near` to somewhere a photo's taken from. Call what it gives back after */
  aside(eye: THREE.Vector3, near: number) { const l = this.list.filter((m) => m.model.root.visible && Math.hypot(m.x - eye.x, m.y + 1.2 - eye.y, m.z - eye.z) < near); for (const m of l) m.model.root.visible = m.shadow.visible = false; return () => { for (const m of l) m.model.root.visible = m.shadow.visible = true; }; }
  /** how many are near enough to count */
  get count() { return this.list.length; }
}
const _slot = new THREE.Vector3(), _to = new THREE.Vector3(), _h = new THREE.Vector3(), _col = new THREE.Color();
