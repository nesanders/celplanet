import * as THREE from 'three';
import type { Actor, Session } from '../game/session';
import type { Graffiti, Spot } from '../game/graffiti';
import type { AnimInput } from '../game/anim';
import { plant } from '../game/contact';
import { CharacterModel } from '../game/character';
import { mulberry32, dampAngle } from '../core/math';
import { quads, type Placed, type StreetPaint } from '../world/streetpaint';
import type { Writer } from '../render/writers';
import { keepAlive } from '../render/dispose';
import { cast } from '../render/castshadow';
import { blobShadowMaterial } from '../render/fx';
import { crewLook, EYES, HAIRS, SKINS } from './gangs';

// The writers themselves, now and then: somebody at a wall with a can, the paint going on as you
// watch, and gone on their skates if you roll up too close (dropping the can: it's yours if you want
// it). They answer you too. Paint a wall, and after a while one of them has put something up next to
// it: a rival's name, or a crew's hello. Beside it, on bare wall, and never on top: what you've
// painted stays the way you left it.

const STRIPS = 12, LAG = 0.045, SPEED = 7.5;
interface Job { p: Placed[]; stand: THREE.Vector3; by: Writer; reply?: Spot; t: number; mesh: THREE.Mesh | null }

export class Painters implements Actor {
  readonly group = new THREE.Group();
  /** the wall being worked on, and by whom */
  job: Job | null = null;
  private model: CharacterModel | null = null; private shadow!: THREE.Mesh; private anim!: AnimInput; private who: Writer | null = null;
  private at = new THREE.Vector3(); private yaw = 0; private run = 0; private dir = new THREE.Vector2(); private v = 0;
  private next = 12; private queue: { s: Spot; at: number }[] = []; private answered = new Set<Spot>(); private time = 0; private spared = new Set<number>();
  private can: { m: THREE.Mesh; p: THREE.Vector3; left: number } | null = null; private left: THREE.Mesh[] = [];
  private hissed = 0; private rnd: () => number;

  constructor(private street: StreetPaint, private graffiti: Graffiti, private seed: number) {
    this.group.name = 'painters'; this.rnd = mulberry32(seed ^ 0x9e11);
    // (what you'd painted before has had its answers already)
    const done: Placed[] = [];
    for (const s of graffiti.spots) if (s.tagged) { const a = this.answer(s); if (a) done.push(...a.p); this.answered.add(s); }
    if (done.length) this.keep(this.mesh(done));
    for (const q of street.spare) if (this.wardrobe.size < 6 && q.cell.by && !this.wardrobe.has(q.cell.by)) this.dress(q.cell.by);
  }

  /** you've painted a wall: somebody will have seen it */
  seen(s: Spot) { if (!this.answered.has(s)) this.queue.push({ s, at: this.time + 14 + this.rnd() * 22 }); }

  /** what goes up beside a spot of yours, if anything: always the same for the same spot */
  private answer(s: Spot): { p: Placed[]; by: Writer } | null {
    if (s.kind === 'roof' || s.room) return null;
    const r = mulberry32(this.seed ^ Math.round(s.c.x * 8) * 73856093 ^ Math.round(s.c.z * 8) * 19349663), F = this.street, k = r(); if (k > 0.72) return null;
    const by = F.writerAt(s.c.x, s.c.z, r), cell = k < 0.24 ? F.cellsOf('tag', by)[0] : k < 0.48 ? F.cellsOf('throw', by)[0] : F.cellsOf('figure', by)[0]; if (!cell) return null;
    const w = k < 0.24 ? 1.6 : k < 0.48 ? 2.3 : 1.35, h = w / cell.aspect, W = F.world, foot = W.terrainAt(s.stand.x, s.stand.z), high = s.stand.y - foot > 1.5;
    if (high) return null;
    const segs = W.wallGrid.query(s.c.x - 30, s.c.z - 30, s.c.x + 30, s.c.z + 30).filter((q) => q.nx * s.n.x + q.nz * s.n.z > 0.98 && Math.abs(q.across(s.c)) < 0.5);
    for (const e of r() < 0.5 ? [1, -1] : [-1, 1]) for (const gap of [0.75, 1.6]) {
      const c = s.c.clone().addScaledVector(s.u, e * (s.w / 2 + gap + w / 2)), sx = c.x + s.n.x * 1.1, sz = c.z + s.n.z * 1.1, g = W.terrainAt(sx, sz); c.y = g + 1.35 + (k < 0.24 ? 0 : 0.1);
      if (!segs.some((q) => { const a = q.along(c); return a > w / 2 + 0.15 && a < q.len - w / 2 - 0.15 && q.top > c.y + h / 2; })) continue;
      if (Math.abs(g - foot) > 0.7 || W.groundAt(sx, sz, g + 1) - g > 0.5 || !F.bare(c, s.n, w, h, 0.1)) continue;
      return { by, p: [{ c: c.addScaledVector(s.n, 0.02), n: s.n, u: s.u, w, h, cell, glow: r() < 0.15 }] };
    }
    return null;
  }

  private mesh(l: Placed[]) { const m = new THREE.Mesh(quads(l), this.street.mat); m.name = 'fresh paint'; m.userData.noSun = true; this.group.add(m); return m; }
  private keep(m: THREE.Mesh) { this.left.push(m); if (this.left.length > 14) { const o = this.left.splice(1, 1)[0]; o.removeFromParent(); o.geometry.dispose(); } }

  /** the paint as far as it's got: a few passes, each a little behind the one above */
  private show(j: Job) {
    const k = Math.min(1, j.t), l: Placed[] = [];
    for (const p of j.p) for (let i = 0; i < STRIPS; i++) {
      const f = Math.max(0, Math.min(1, k * (1 + LAG * (STRIPS + 3)) - (i + (i % 3)) * LAG)); if (f <= 0) continue;
      const { u0, u1, v0, v1 } = p.cell, a = i / STRIPS, b = (i + 1) / STRIPS;
      l.push({ ...p, w: p.w * f, h: p.h / STRIPS, c: p.c.clone().addScaledVector(p.u, (-p.w * (1 - f)) / 2).setY(p.c.y + p.h * (0.5 - (a + b) / 2)), cell: { ...p.cell, u1: u0 + (u1 - u0) * f, v1: v1 - (v1 - v0) * a, v0: v1 - (v1 - v0) * b } });
    }
    if (j.mesh) { j.mesh.geometry.dispose(); j.mesh.geometry = quads(l); } else if (l.length) j.mesh = this.mesh(l);
  }

  /** everybody who paints round here, dressed: making one takes long enough to be felt, so it's done as the square loads */
  private wardrobe = new Map<Writer, CharacterModel>();
  private dress(w: Writer) {
    if (this.who === w && this.model) return;
    if (this.model) this.model.root.visible = false;
    const had = this.wardrobe.get(w);
    if (had) { this.model = had; this.who = w; return; }
    // (the one that's been about the longest makes room)
    if (this.wardrobe.size >= 8) { const [o, m] = this.wardrobe.entries().next().value!; this.wardrobe.delete(o); m.root.removeFromParent(); m.root.traverse((q) => (q as THREE.Mesh).geometry?.dispose()); }
    const r = mulberry32(w.hand.seed), pick = <T>(l: readonly T[]) => l[Math.floor(r() * l.length)];
    this.model = new CharacterModel({ ...crewLook(w.crew), skin: pick(SKINS), hair: pick(HAIRS), hairStyle: pick(w.crew.hair), eyes: pick(EYES), goggles: r() < 0.3, headphones: r() < 0.4, scarf: r() < 0.6 ? w.crew.accent : undefined, build: 0.92 + r() * 0.14, number: +w.number });
    const c = new THREE.Mesh(CAN, new THREE.MeshToonMaterial({ color: w.colours[0] })); c.position.set(0, -0.06, 0.06); this.model.handR.add(c);
    this.model.root.visible = false; this.group.add(this.model.root); this.who = w; this.wardrobe.set(w, this.model);
    if (!this.shadow) { this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3).rotateX(-Math.PI / 2), blobShadowMaterial(0.5)); this.shadow.renderOrder = 1; this.shadow.visible = false; cast.follow(this.shadow); this.group.add(this.shadow); }
    this.anim = { state: 'skate', speed: 0, push: 0, boost: false, brake: false, lean: 0, velY: 0, grounded: true, shootCharge: -1, hasBall: false, spinning: false, vert: false, grab: 'mute', grindStyle: 'frontside', grindSide: 1, dunkName: '', dunkU: 1, hangT: 0, lookYaw: 0, spin: 0, flip: 0 };
  }

  private start(p: Placed[], by: Writer, reply?: Spot) {
    this.dress(by); const q = p[0], W = this.street.world, x = q.c.x + q.n.x * 0.95, z = q.c.z + q.n.z * 0.95;
    this.job = { p, by, reply, t: 0, mesh: null, stand: new THREE.Vector3(x, W.groundAt(x, z, q.c.y), z) };
    this.at.copy(this.job.stand).addScaledVector(q.u, -q.w * 0.4); this.yaw = Math.atan2(-q.n.x, -q.n.z); this.run = 0; this.v = 0;
  }

  update(dt: number, ses: Session) {
    this.time += dt; const P = ses.player.pos, W = this.street.world;
    // an answer that's due goes up the moment you're somewhere else, if nobody's free to be seen doing it
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i], d = Math.hypot(q.s.c.x - P.x, q.s.c.z - P.z); if (this.time < q.at || d < 16) continue;
      const a = this.answer(q.s); if (a && d < 80 && (this.job || this.run)) continue;
      this.queue.splice(i, 1); this.answered.add(q.s); if (!a) continue;
      if (d < 80) this.start(a.p, a.by, q.s); else this.keep(this.mesh(a.p));
    }
    // else somebody's found a wall, a street or so away
    if (!this.job && !this.run && (this.next -= dt) <= 0) {
      this.next = 6; const l = this.street.spare; let best = -1, bd = 70;
      for (let i = 0; i < l.length; i++) { const d = Math.hypot(l[i].c.x - P.x, l[i].c.z - P.z); if (d > 22 && d < bd && Math.abs(l[i].c.y - P.y) < 8 && !this.spared.has(i)) { bd = d; best = i; } }
      if (best >= 0 && l[best].cell.by) { this.spared.add(best); this.start([l[best]], l[best].cell.by!); }
    }
    this.pickUp(dt, ses);
    if (!this.job && !this.run) { if (this.model?.root.visible) this.model.root.visible = this.shadow.visible = false; return; }
    const M = this.model!, a = this.anim, d = Math.hypot(this.at.x - P.x, this.at.z - P.z); let arm = 0;
    if (this.job) {
      const j = this.job, q = j.p[0], was = j.t; j.t += dt / (7 + q.w * 1.6);
      // along the wall as the paint goes on
      const s = (Math.min(1, j.t) - 0.5) * q.w * 0.75; this.at.set(j.stand.x + q.u.x * s, j.stand.y, j.stand.z + q.u.z * s); this.yaw = Math.atan2(-q.n.x, -q.n.z); arm = 1; a.speed = 0; a.push = 0;
      if (d < 90 && (Math.floor(was * 60) !== Math.floor(j.t * 60) || j.t >= 1)) this.show(j);
      if (d < 45) this.spray(ses, q, d, dt);
      if (d > 130) { j.t = 1; this.show(j); }
      const caught = d < 7.5 && Math.abs(P.y - this.at.y) < 4;
      if (caught || j.t >= 1) {
        if (!j.mesh) this.show(j); if (j.mesh) this.keep(j.mesh);
        // off along the wall, away from whoever it is
        const k = (this.at.x - P.x) * q.u.x + (this.at.z - P.z) * q.u.z >= 0 ? 1 : -1; this.dir.set(q.u.x * k * 0.85 + q.n.x * 0.5, q.u.z * k * 0.85 + q.n.z * 0.5).normalize(); this.run = caught ? 0.01 : 0.02;
        if (caught) { this.drop(j.by); M.animator.trigger('jump'); }
        this.job = null; this.next = 35 + this.rnd() * 45;
      }
    } else {
      // away: round whatever's in front, and out of sight before stopping
      this.run += dt; this.v = Math.min(SPEED, this.v + dt * 9);
      const ok = (ang: number) => { const c = Math.cos(ang), s = Math.sin(ang), x = this.dir.x * c - this.dir.y * s, z = this.dir.x * s + this.dir.y * c; for (const k of [1.2, 2.6]) { const px = this.at.x + x * k, pz = this.at.z + z * k; if (Math.abs(W.groundAt(px, pz, this.at.y + 1.5) - this.at.y) > 0.8 || Math.abs(px) > W.half - 4 || Math.abs(pz) > W.half - 4 || W.inWater(px, pz, this.at.y)) return false; } return true; };
      const turn = [0, 0.35, -0.35, 0.8, -0.8, 1.5, -1.5, 2.4, -2.4, 3.1].find(ok);
      if (turn) { const c = Math.cos(turn), s = Math.sin(turn); this.dir.set(this.dir.x * c - this.dir.y * s, this.dir.x * s + this.dir.y * c); }
      if (turn === undefined) this.v = 0; this.at.x += this.dir.x * this.v * dt; this.at.z += this.dir.y * this.v * dt; const g = W.groundAt(this.at.x, this.at.z, this.at.y + 1.5); this.at.y += (g - this.at.y) * Math.min(1, dt * 14);
      this.yaw = dampAngle(this.yaw, Math.atan2(this.dir.x, this.dir.y), 9, dt); a.speed = this.v; a.push = 0.8;
      if ((this.run > 5 && d > 45) || this.run > 14) { this.run = 0; M.root.visible = this.shadow.visible = false; return; }
    }
    const seen = d < 90; M.root.visible = this.shadow.visible = seen; if (!seen) return;
    M.root.position.copy(this.at); M.root.rotation.y = this.yaw; M.update(dt, a); if (d < 45) plant(M, W, this.at.x, this.at.y, this.at.z, dt); this.shadow.position.set(this.at.x, this.at.y + 0.03, this.at.z);
    // the arm that's painting: up at the wall, going round and about
    if (arm) { const t = this.time * 3.1; M.armR.rotation.set(-1.75 + Math.sin(t) * 0.32, 0, 0.12 + Math.sin(t * 0.53) * 0.3); M.foreR.rotation.set(-0.35 + Math.cos(t * 1.3) * 0.18, 0, 0); }
  }

  private from = new THREE.Vector3(); private to = new THREE.Vector3(); private col = new THREE.Color();
  private spray(ses: Session, q: Placed, d: number, dt: number) {
    this.model!.handWorld(this.from); this.col.set(this.job!.by.colours[Math.floor(this.rnd() * 3)]);
    if (this.rnd() < dt * 26) { this.to.copy(q.c).addScaledVector(q.u, (Math.min(1, this.job!.t) - 0.5) * q.w).sub(this.from); this.to.y += (this.rnd() - 0.5) * q.h * 0.6; ses.particles.emit(this.from, this.to.multiplyScalar(2.6), 0.6, this.col, 0.36, 0); }
    if (this.time > this.hissed && d < 22) { this.hissed = this.time + 0.5 + this.rnd() * 0.9; this.graffiti.hiss(ses, 0.32 * (1 - d / 22), 0.3); }
  }

  private drop(w: Writer) {
    if (this.can) { this.can.m.removeFromParent(); (this.can.m.material as THREE.Material).dispose(); }
    const m = new THREE.Mesh(CAN, new THREE.MeshToonMaterial({ color: w.colours[0] })); m.scale.setScalar(2.4); // (lying along whatever it's fallen on)
    const W = this.street.world, p = this.at.clone(), n = W.normalAt(p.x, p.z, new THREE.Vector3(), p.y + 0.4); p.y = W.groundAt(p.x, p.z, p.y + 0.4) + 0.09 / n.y; m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0).addScaledVector(n, -n.x).normalize()); m.position.copy(p); this.group.add(m); this.can = { m, p, left: 25 };
  }
  private pickUp(dt: number, ses: Session) {
    const c = this.can; if (!c) return; c.left -= dt; const P = ses.player.pos, got = Math.hypot(P.x - c.p.x, P.z - c.p.z) < 1.7 && Math.abs(P.y - c.p.y) < 1.8 && this.graffiti.found();
    if (got) { ses.styleEvent('DROPPED CAN', 0); ses.audio?.fx('rattle', 0.7, 1); }
    if (got || c.left <= 0) { c.m.removeFromParent(); (c.m.material as THREE.Material).dispose(); this.can = null; }
  }
}
const CAN = keepAlive(new THREE.CylinderGeometry(0.035, 0.035, 0.17, 8));
