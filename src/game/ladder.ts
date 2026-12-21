import * as THREE from 'three';
import type { Actor, Session } from './session';
import type { City } from '../world/city';
import type { DensityMap } from '../sim/density';
import { WallSeg } from '../world/collision';
import { clamp, mulberry32 } from '../core/math';
import { openGround } from '../world/props';
import { toon } from '../render/toon';

// Ladders: lying about where the buildings are (none out in the sticks, ten or so in a dense
// downtown). Pick one up and carry it as long as you like, one at a time; stand facing a wall two
// or three storeys high and put it up, then skate into it and climb onto the roof. A ladder left
// standing goes after five minutes and turns up again somewhere else in the square.

/** how long a ladder stays up */
export const LADDER_SECS = 300;
/** the tallest wall it reaches (three storeys and a bit) */
const MAX_H = 11.5;
const MIN_H = 2.4;

const GOLD = new THREE.Color(0xf2b632), WHITE = new THREE.Color(0xffffff), ORANGE = new THREE.Color(0xff8a3d);
const tmp = new THREE.Vector3();

interface Pickup { pos: THREE.Vector3; obj: THREE.Group; beam: THREE.Mesh }
interface Placed { seg: WallSeg; obj: THREE.Group; left: number }

/** a ladder `h` tall, standing at the origin in its own x-y plane (rails at x = ±0.4) */
function ladderMesh(h: number, rail: THREE.Material, rung: THREE.Material) {
  const g = new THREE.Group();
  const rg = new THREE.BoxGeometry(0.08, h, 0.08).translate(0, h / 2, 0);
  for (const sx of [-0.4, 0.4]) g.add(new THREE.Mesh(rg, rail).translateX(sx));
  const n = Math.max(2, Math.floor((h - 0.2) / 0.32));
  const rgeo = new THREE.CylinderGeometry(0.035, 0.035, 0.8, 6).rotateZ(Math.PI / 2);
  const rungs = new THREE.InstancedMesh(rgeo, rung, n);
  const m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) rungs.setMatrixAt(i, m.makeTranslation(0, 0.25 + i * 0.32, 0));
  g.add(rungs);
  return g;
}

export class LadderPower implements Actor {
  readonly group = new THREE.Group();
  pickups: Pickup[] = [];
  placed: Placed[] = [];
  /** a ladder over the shoulder */
  held = false;
  /**
   * power-up trade-ins: ladders in the pocket (the pack you traded for) instead of lying about.
   * Null: the ladders lie about the square, picked up one at a time
   */
  stock: number | null = null;
  /** trade-ins: whether they're equipped (unequipped, you don't carry them) */
  equipped = true;
  keyLabel = 'G';
  private time = 0;
  private spots: THREE.Vector3[] = [];
  private rand: () => number;
  private rail = toon(0xc9ced8, { bands: 3, rim: 0.4, rimColor: 0xffffff });
  private rung = toon(0xf2b632, { bands: 3, rim: 0.4, rimColor: 0xfff0c0 });
  private beamMat: THREE.MeshBasicMaterial;
  private carried: THREE.Group;
  private cool = 0;

  /** `scatter`: ladders lie about the square (off when they're traded for instead) */
  constructor(private city: City, dens: DensityMap, seed: number, _hudRoot: HTMLElement, private announce: (text: string, color: string, sub?: string) => void, scatter = true) {
    this.rand = mulberry32(seed ^ 0x1add3);
    if (!scatter) this.stock = 0;
    // as many as the place is built up: 0 out in the fields, ~10 downtown
    const count = !scatter || city.buildings.infos.length < 15 ? 0 : Math.round(clamp(Math.round(dens.urban * 2.5), 0, 10) * dens.richness);
    if (count) this.findSpots(dens, count * 6);
    this.beamMat = new THREE.MeshBasicMaterial({ color: 0xffd36a, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide });
    for (let i = 0; i < count; i++) {
      const p = this.freeSpot();
      if (p) this.addPickup(p);
    }
    this.carried = ladderMesh(1.7, this.rail, this.rung);
    this.carried.scale.setScalar(0.62);
    this.carried.position.set(0.05, 0.55, -0.24);
    this.carried.rotation.set(0.12, 0, 0.5);
    this.carried.visible = false;
  }

  get count() { return this.pickups.length + this.placed.length + (this.stock ?? (this.held ? 1 : 0)); }

  dispose() {
    this.carried.removeFromParent();
    for (const l of this.placed) this.city.world.removeWall(l.seg);
    this.placed.length = 0;
  }

  // ---- where they lie: on the ground beside buildings, nearer the denser blocks -----------

  private findSpots(dens: DensityMap, want: number) {
    const { world, roads, spawn } = this.city;
    const r = this.rand;
    const cand: { p: THREE.Vector3; w: number }[] = [];
    for (let i = 0; i < 1500 && cand.length < want * 4; i++) {
      const x = (r() - 0.5) * (world.half * 2 - 30), z = (r() - 0.5) * (world.half * 2 - 30);
      const d = roads.clearance(x, z);
      if (d < 1.2 || d > 14 || !openGround(world, x, z, 1.2)) continue;
      if (Math.hypot(x - spawn.x, z - spawn.z) < 25) continue;
      const far = dens.far[dens.idx(x, z)];
      if (far < 0.3) continue;
      cand.push({ p: new THREE.Vector3(x, world.terrainAt(x, z) + 0.5, z), w: far * r() });
    }
    cand.sort((a, b) => b.w - a.w);
    for (const c of cand) {
      if (this.spots.length >= want) break;
      if (this.spots.every((s) => s.distanceTo(c.p) > 45)) this.spots.push(c.p);
    }
  }

  /** a spot no ladder is at (or near) now */
  private freeSpot(): THREE.Vector3 | null {
    const busy = (p: THREE.Vector3) => this.pickups.some((q) => q.pos.distanceTo(p) < 40);
    const free = this.spots.filter((p) => !busy(p));
    const pool = free.length ? free : this.spots;
    return pool.length ? pool[Math.floor(this.rand() * pool.length)] : null;
  }

  private addPickup(pos: THREE.Vector3) {
    const o = new THREE.Group();
    const l = ladderMesh(2.2, this.rail, this.rung);
    // lying on its side, propped up a little so it reads from the street
    l.rotation.set(-Math.PI / 2 + 0.25, 0, 0);
    l.position.set(0, -0.35, -1.1);
    o.add(l);
    o.position.copy(pos);
    o.rotation.y = this.rand() * Math.PI * 2;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 10, 10, 1, true).translate(0, 5, 0), this.beamMat);
    beam.position.copy(pos);
    this.group.add(o, beam);
    this.pickups.push({ pos: pos.clone(), obj: o, beam });
  }

  // ---- every frame -------------------------------------------------------------

  update(dt: number, ses: Session) {
    this.time += dt;
    const P = ses.player, f = ses.frame;
    if (!this.carried.parent) P.model.root.add(this.carried);
    this.cool = Math.max(0, this.cool - dt);

    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      const d = Math.hypot(P.pos.x - p.pos.x, P.pos.z - p.pos.z);
      p.obj.visible = d < 240;
      p.beam.visible = d < 90;
      if (!p.obj.visible) continue;
      p.obj.position.y = p.pos.y + Math.sin(this.time * 2.2 + p.pos.x) * 0.06;
      if (this.held || d > 1.9 || Math.abs(P.pos.y + 0.5 - p.pos.y) > 1.6) continue;
      // grab it
      this.group.remove(p.obj, p.beam);
      p.beam.geometry.dispose();
      this.pickups.splice(i, 1);
      this.held = true;
      this.announce('LADDER', '#f2b632', this.keyLabel);
      ses.audio?.fx('clank', 0.45, 1.2);
      ses.audio?.fx('ding', 0.4, 1.2);
      ses.particles.burst(p.pos, 22, [GOLD, WHITE, ORANGE], 5, 0.8, 4);
    }

    // placed ladders: time runs out (not while someone's on it), then it turns up somewhere else
    for (let i = this.placed.length - 1; i >= 0; i--) {
      const l = this.placed[i];
      if (P.wall === l.seg) continue;
      l.left -= dt;
      // it flickers for the last few seconds
      l.obj.visible = l.left > 5 || Math.sin(this.time * 18) > -0.3;
      if (l.left > 0) continue;
      this.city.world.removeWall(l.seg);
      this.group.remove(l.obj);
      this.placed.splice(i, 1);
      ses.puffs.ring(tmp.set(l.seg.ax, l.seg.base, l.seg.az), 6, 2, 0.5, 0.5);
      // a traded-for ladder comes back to the pocket; one found lying about turns up somewhere else
      if (this.stock !== null) { this.stock++; this.announce('LADDER BACK', '#f2b632', `${this.stock} in the pack`); continue; }
      const s = this.freeSpot();
      if (s) this.addPickup(s);
    }

    if (this.stock !== null) this.held = this.stock > 0 && this.equipped;
    if (f?.pressed.ladder && this.held && this.cool <= 0 && ses.canAct() && !ses.lock) this.put(ses);
    this.carried.visible = this.held && P.state !== 'climb';
  }

  /** lean it on the wall in front of you, if there is one it reaches the top of */
  private put(ses: Session) {
    this.cool = 0.4;
    const P = ses.player, world = this.city.world, p = P.pos;
    const fx = Math.sin(P.facing), fz = Math.cos(P.facing);
    let best: WallSeg | null = null, bestAcross = Infinity, bestG = 0, tooTall = false;
    for (const w of world.wallGrid.query(p.x - 4, p.z - 4, p.x + 4, p.z + 4)) {
      if (w.name !== 'wall') continue;
      const along = w.along(p), across = w.across(p);
      if (along < 0.55 || along > w.len - 0.55 || across < -0.2 || across > 3.2) continue;
      if (-(fx * w.nx + fz * w.nz) < 0.35) continue;
      const fx0 = w.ax + w.dx * along + w.nx * 0.45, fz0 = w.az + w.dz * along + w.nz * 0.45;
      const g = world.groundAt(fx0, fz0, p.y + 0.6);
      if (Math.abs(g - p.y) > 1.6 || w.top <= g + 0.5) continue;
      if (w.top - g > MAX_H) { tooTall = true; continue; }
      if (w.top - g < MIN_H) continue;
      // something to step onto at the top
      const rx = w.ax + w.dx * along - w.nx * 0.8, rz = w.az + w.dz * along - w.nz * 0.8;
      if (Math.abs(world.groundAt(rx, rz, w.top + 1) - w.top) > 1.2) continue;
      if (across < bestAcross) { bestAcross = across; best = w; bestG = g; }
    }
    if (!best) {
      if (tooTall) this.announce('TOO TALL', '#f2b632');
      else this.announce('NO WALL', '#f2b632');
      ses.audio?.fx('blipLo', 0.3, 0.8);
      return;
    }
    const w = best, along = w.along(p);
    const cx = w.ax + w.dx * along, cz = w.az + w.dz * along;
    // same direction as the wall, so the same outward normal
    const outward: 1 | -1 = -w.dz * w.nx + w.dx * w.nz > 0 ? 1 : -1;
    const seg = new WallSeg(cx - w.dx * 0.45, cz - w.dz * 0.45, cx + w.dx * 0.45, cz + w.dz * 0.45, bestG, w.top, outward, 'ladder');
    world.addWall(seg);
    const h = w.top - bestG + 0.9;
    const obj = ladderMesh(h, this.rail, this.rung);
    obj.position.set(cx + w.nx * 0.16, bestG, cz + w.nz * 0.16);
    obj.rotation.y = Math.atan2(w.nx, w.nz);
    this.group.add(obj);
    this.placed.push({ seg, obj, left: LADDER_SECS });
    if (this.stock !== null) { this.stock--; this.held = this.stock > 0 && this.equipped; } else this.held = false;
    ses.audio?.fx('clank', 0.55, 0.9);
    ses.audio?.fx('swish', 0.35, 0.8);
    ses.particles.burst(tmp.set(cx + w.nx * 0.3, bestG + 0.2, cz + w.nz * 0.3), 14, [GOLD, WHITE], 3, 0.5, 5);
    this.announce('LADDER UP', '#f2b632', '');
  }
}
