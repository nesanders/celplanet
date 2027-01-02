import * as THREE from 'three';
import { clamp, hLen } from '../core/math';
import type { Frame } from '../core/input';
import type { AudioEngine } from '../audio/engine';
import { Particles, Puffs, Trail } from '../render/fx';
import { SEE_THROUGH } from '../render/toon';
import type { City } from '../world/city';
import { ChaseCamera } from './camera';
import { Skater, SkaterDef } from './skater';
import type { SkateCtx } from './types';
import { TrapCheck } from './trapcheck';
import { Carry } from './carry';
import { Scuff } from './scuff';
import { handheld } from '../core/device';

/** Things that live in the city and react to the skater (traffic, crowds). */
export interface Actor {
  update(dt: number, s: Session): void;
}

export interface SessionHooks {
  trick?(name: string, pts: number): void;
  combo?(names: string[], pts: number): void;
  splash?(): void;
}

/** the least time between two plays of one effect (seconds) */
const FX_GAP: Record<string, number> = {
  yelp: 2.5, cheer: 8, clap: 5, horn: 1.5, screech: 1, hit: 0.3, stroke: 0.12, skid: 0.4, coins: 0.3,
  trainHorn: 1.8, boatHorn: 3, shipHorn: 4, tramBell: 1.2, trainClack: 0.25, trainPass: 2,
  hitMetal: 0.12, hitPlastic: 0.12, hitWood: 0.12, hitPaper: 0.2, hitGlass: 0.2, spray: 0.3, clunk: 0.2, ring: 0.3,
  grindStart: 0.12, land: 0.1, bigLand: 0.3, jump: 0.08, trick: 0.1,
};
const SPARK = [new THREE.Color(0xfff2a0), new THREE.Color(0xffa040), new THREE.Color(0xffffff)];
const WATER = [new THREE.Color(0xbfefff), new THREE.Color(0xffffff), new THREE.Color(0x6fd0ff)];
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();

/** One skater loose in one square mile. No goals, no clock: skate, trick, bank combos. */
export class Session implements SkateCtx {
  readonly player: Skater;
  /** walled-in pockets too small for escape pads: jump throws you out */
  readonly trap = new TrapCheck();
  readonly camera: ChaseCamera;
  readonly particles = new Particles(700);
  readonly puffs = new Puffs(handheld() ? 130 : 220);
  /** what the wheels kick up, and the marks they leave */
  readonly scuff = new Scuff(this.puffs, handheld() ? 0.6 : 1);
  /** the light each thruster leaves hanging behind it */
  readonly trails: Trail[];
  readonly actors: Actor[] = [];
  /** what you're riding on */
  readonly carry = new Carry();
  readonly group = new THREE.Group();
  time = 0;
  timeScale = 1;
  /** told how long each of `actors` took, ms, and then the city itself (for the performance log) */
  clock: ((i: number, ms: number) => void) | null = null;
  paused = false;
  /** hold the skater still (spraying a piece): movement and jumps are ignored */
  lock = false;
  /** a shop counter is up: no tricks, paint or power-ups till it's closed */
  atCounter = false;
  /** this step's input, for actors that read buttons */
  frame: Frame | null = null;
  styleTotal = 0;
  /** how many are riding with you: a combo's worth a tenth more for each */
  mates = 0;
  bestCombo = 0;
  private respawnT = 0;
  /** a hit-pause: the world nearly stops for a beat on a big impact */
  private hitstop = 0;
  /** when each effect last played (so a crowd of the same sound doesn't pile up) */
  private lastFx = new Map<string, number>();
  /** who's watching: called on a big landing or a long grind (people turn and clap, crews wave) */
  readonly witnesses: ((at: THREE.Vector3, k: number) => void)[] = [];
  private splashes = 0;
  private lastSplash = -99;

  constructor(public city: City, def: SkaterDef, aspect: number, public audio: AudioEngine | null, public hooks: SessionHooks = {}) {
    this.camera = new ChaseCamera(aspect);
    this.player = new Skater(def);
    this.group.add(this.player.model.root, this.player.shadow, this.particles.points, this.puffs.points, this.scuff.chips.points, this.scuff.tracks.mesh);
    this.trails = [0, 1].map(() => new Trail(this.player.booster.color, 20, 0.07));
    this.group.add(...this.trails.map((t) => t.mesh), this.player.booster.rings);
    const sp = city.spawn;
    this.player.spawn(sp, this.clearView(sp, Math.atan2(-sp.x, -sp.z)));
    this.camera.snapBehind(this.player);
    // a coaster train thundering by: the rush of it, wheels clattering, hands-up riders
    if (city.parks.trains) city.parks.trains.onPass = (at, speed) => this.sfx('train', at, Math.min(1, speed / 18));
    this.landMap(); // (now, and not at the first splash)
  }

  get world() { return this.city.world; }

  canAct() { return !this.paused && !this.atCounter && this.respawnT <= 0; }

  styleEvent(text: string, points: number) { this.hooks.trick?.(text, points); }

  comboBanked(points: number, names: string[]) {
    if (this.mates && points > 0 && names.length > 1) { points = Math.round(points * (1 + this.mates * 0.1)); names = [...names, `CREW +${this.mates * 10}%`]; }
    this.styleTotal += points;
    this.bestCombo = Math.max(this.bestCombo, points);
    this.hooks.combo?.(names, points);
    if (points > 0) this.audio?.fx('ding', 0.32, 1 + Math.min(1, names.length * 0.12));
    if (names.length >= 3) this.bigMoment(this.player.pos, Math.min(1, names.length / 6));
  }

  /** a jolt to the camera: a punch of the lens, a shake, and optionally a hit-pause (seconds) */
  jolt(punch: number, shake = 0, pause = 0) {
    if (punch > 0) this.camera.punch(punch);
    if (shake > 0) this.camera.shake(shake, 0.12 + shake * 4);
    if (pause > 0) this.hitstop = Math.max(this.hitstop, pause);
  }

  /** something worth seeing just happened here; k 0..1 is how big */
  bigMoment(at: THREE.Vector3, k: number) { for (const w of this.witnesses) w(at, k); }

  sparks(pos: THREE.Vector3, dir: THREE.Vector3, n: number) {
    for (let i = 0; i < n; i++) this.particles.emit(pos, dir.clone().multiplyScalar(3), 1.5, SPARK[(Math.random() * 3) | 0], 0.35, 14);
  }

  /**
   * Somewhere about `d` metres from (x, z) that's dry, flat, street level and well clear of water:
   * the best of a ring of candidates, scored by how much dry ground surrounds each one.
   */
  private dryLand(x: number, z: number, d: number) {
    const w = this.world, n = new THREE.Vector3();
    const dry = (px: number, pz: number) => Math.abs(px) < w.half - 3 && Math.abs(pz) < w.half - 3 && isNaN(w.floodAt(px, pz));
    let best = { x, z }, bestScore = -1;
    for (const r of [d, d * 1.5, d * 2.2]) {
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (!dry(px, pz)) continue;
        const t = w.terrainAt(px, pz);
        if (w.groundAt(px, pz, Infinity) - t > 0.6) continue; // inside or on top of a building
        if (w.normalAt(px, pz, n, t + 0.6).y < 0.94) continue; // too steep
        let score = 0;
        for (const rr of [4, 10, 20]) for (let k = 0; k < 8; k++) { const b = (k / 8) * Math.PI * 2; if (dry(px + Math.cos(b) * rr, pz + Math.sin(b) * rr)) score++; }
        if (score > bestScore) { bestScore = score; best = { x: px, z: pz }; }
      }
      if (bestScore >= 20) break;
    }
    return best;
  }

  /**
   * Somewhere to stand by `p` (a spot from before the square was rebuilt with more on it): the same
   * place if it's still clear at that height, or the nearest that is; failing that, on top of
   * whatever is there now.
   */
  /** which way to look first: as asked, or the nearest to it with no tree (or wall) between the camera and the skater */
  private clearView(p: THREE.Vector3, yaw: number) {
    const w = this.world, trees = w.surfaces.query(p.x - 11, p.z - 11, p.x + 11, p.z + 11).filter((s) => s.name === 'tree').map((s) => [(s.minX + s.maxX) / 2 - p.x, (s.minZ + s.maxZ) / 2 - p.z]);
    /** how much room there is along the camera's line to the skater, up to 3 m (a crown is a couple of metres across) */
    const room = (a: number) => {
      const dx = -Math.sin(a), dz = -Math.cos(a);
      let r = 3;
      for (const [x, z] of trees) { const t = Math.max(0, Math.min(6, x * dx + z * dz)); r = Math.min(r, Math.hypot(x - dx * t, z - dz * t)); }
      for (let d = 1; d <= 6; d++) if (w.groundAt(p.x + dx * d, p.z + dz * d) > p.y + 1.6 + d * 0.3) return 0;
      return r;
    };
    let best = yaw, most = -1;
    for (let k = 0; k <= 8; k++) for (const s of k ? [1, -1] : [1]) {
      const a = yaw + (s * k * Math.PI) / 8, r = room(a);
      if (r > most + 0.2) { most = r; best = a; }
      if (r >= 3) return best;
    }
    return best;
  }

  standNear(p: THREE.Vector3) {
    const w = this.world, n = new THREE.Vector3(), lim = w.half - 3;
    const at = (x: number, z: number, near: boolean) => {
      if (Math.abs(x) > lim || Math.abs(z) > lim) return null;
      const y = w.groundAt(x, z, p.y + 0.5);
      if (near && Math.abs(y - p.y) > 1.5) return null;
      if (w.inWater(x, z, y) || w.insideBuilding(x, y, z) || w.normalAt(x, z, n, y).y < 0.8) return null;
      // (room to stand: not in a wall, or a gap between two)
      for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; if (w.groundAt(x + Math.cos(a) * 0.7, z + Math.sin(a) * 0.7, y + 0.5) > y + 0.8) return null; }
      return new THREE.Vector3(x, y, z);
    };
    for (const near of [true, false]) for (let r = 0; r <= 40; r += 2) for (let k = 0; k < (r ? 16 : 1); k++) {
      const a = (k / 16) * Math.PI * 2, s = at(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, near);
      if (s) return s;
    }
    return this.city.spawn.clone();
  }

  splash(at: THREE.Vector3) {
    if (this.respawnT > 0) return;
    this.respawnT = 1.1;
    // falling in again soon after a respawn means the safe spot is a trap (a slope into a river):
    // each repeat sends the next respawn twice as far onto dry, flat land
    this.splashes = this.time - this.lastSplash < 20 ? this.splashes + 1 : 1;
    this.lastSplash = this.time;
    this.particles.burst(at, 40, WATER, 6, 1.1, 12);
    this.audio?.fx('whoosh', 0.7, 0.5);
    this.audio?.fx('thump', 0.6, 0.5);
    this.hooks.splash?.();
    this.fell.copy(at);
    this.player.dunk();
  }

  /** where the last splash was */
  private readonly fell = new THREE.Vector3();
  /** dry land by terrain sample: 1 = a real shore (a good stretch of ground, with streets if any has), 0 = water or an islet */
  private mainland: Uint8Array | null = null;
  private landMap() {
    if (this.mainland) return this.mainland;
    const w = this.world, t = w.terrain, n = t.n, comp = new Int32Array(n * n).fill(-1), sizes: number[] = [];
    const dry = (k: number) => isNaN(w.waterY[k]);
    for (let k0 = 0; k0 < n * n; k0++) {
      if (comp[k0] >= 0 || !dry(k0)) continue;
      const q = [k0]; comp[k0] = sizes.length;
      for (let a = 0; a < q.length; a++) {
        const k = q[a], i = k % n;
        for (const m of [i > 0 ? k - 1 : -1, i < n - 1 ? k + 1 : -1, k - n, k + n]) if (m >= 0 && m < n * n && comp[m] < 0 && dry(m)) { comp[m] = sizes.length; q.push(m); }
      }
      sizes.push(q.length);
    }
    const streets = new Set<number>();
    for (const r of this.city.md.roads) if (r.car && !r.bridge) for (let k = 0; k < r.pts.length; k += 2) {
      const i = Math.round((r.pts[k] - t.x0) / t.step), j = Math.round((r.pts[k + 1] - t.z0) / t.step);
      if (i >= 0 && j >= 0 && i < n && j < n && comp[j * n + i] >= 0) streets.add(comp[j * n + i]);
    }
    const big = sizes.map((s) => s >= 250), any = big.some((b, c) => b && streets.has(c));
    return this.mainland = Uint8Array.from(comp, (c) => (c >= 0 && big[c] && (!any || streets.has(c)) ? 1 : 0));
  }
  private onMainland(x: number, z: number) {
    const t = this.world.terrain, i = Math.round((x - t.x0) / t.step), j = Math.round((z - t.z0) / t.step);
    return i >= 0 && j >= 0 && i < t.n && j < t.n && this.landMap()[j * t.n + i] === 1;
  }

  /** the nearest open, level street-height ground to (x, z) that isn't an islet */
  private shore(x: number, z: number) {
    const w = this.world, t = w.terrain, n = t.n, land = this.landMap(), nrm = new THREE.Vector3();
    let best: { x: number; z: number; d: number } | null = null;
    // (ring by ring out from there, so the first few that will do are the nearest)
    const ci = Math.round((x - t.x0) / t.step), cj = Math.round((z - t.z0) / t.step), far = Math.max(ci, cj, n - ci, n - cj);
    for (let r = 0; r <= far && (r - 1) * t.step < (best?.d ?? Infinity); r++) for (let j = Math.max(1, cj - r); j <= Math.min(n - 2, cj + r); j++) for (let i = ci - r; i <= ci + r; i += j === cj - r || j === cj + r ? 1 : Math.max(1, 2 * r)) {
      const k = j * n + i;
      if (i < 1 || i > n - 2 || !land[k]) continue;
      const px = t.x0 + i * t.step, pz = t.z0 + j * t.step, d = Math.hypot(px - x, pz - z);
      if (d >= (best?.d ?? Infinity) || Math.abs(px) > w.half - 6 || Math.abs(pz) > w.half - 6) continue;
      if (!(land[k - 1] && land[k + 1] && land[k - n] && land[k + n] && land[k - n - 1] && land[k - n + 1] && land[k + n - 1] && land[k + n + 1])) continue;
      const g = w.terrainAt(px, pz);
      if (Math.abs(w.groundAt(px, pz) - g) > 0.4 || w.normalAt(px, pz, nrm, g + 0.4).y < 0.94 || this.player.openings(w, px, pz, g, 2.5) < 13) continue;
      best = { x: px, z: pz, d };
    }
    return best;
  }

  /** out of the water: back to where you last stood, or up the nearest shore if you came down far from there */
  private fishOut() {
    const p = this.player, safe = p.safe, at = this.fell;
    const home = Math.hypot(at.x - safe.x, at.z - safe.z), islet = !this.onMainland(safe.x, safe.z) && !isFinite(this.world.floodAt(safe.x, safe.z));
    p.vel.set(0, 0, 0);
    // the spot remembered is water itself (whatever you stood on has gone): the nearest shore
    const w = this.world, gone = w.inWater(safe.x, safe.z, w.groundAt(safe.x, safe.z, safe.y + 0.5));
    if (gone && !this.shore(at.x, at.z)) safe.copy(this.city.spawn);
    if (this.splashes > 1 && home < 60 && !islet && !gone) {
      const d = Math.min(160, 6 * 2 ** (this.splashes - 2));
      const spot = this.dryLand(safe.x, safe.z, d);
      p.placeNear(this, spot.x, spot.z, this.world.terrainAt(spot.x, spot.z) + 0.6);
      safe.copy(p.pos);
    } else {
      const s = home > 25 || islet || gone ? this.shore(at.x, at.z) : null;
      if (s && (islet || gone || s.d + 25 < home)) {
        p.placeNear(this, s.x, s.z, this.world.terrainAt(s.x, s.z) + 0.6);
        p.facing = Math.atan2(s.x - at.x, s.z - at.z); // the water behind you
        safe.copy(p.pos);
      } else p.placeNear(this, safe.x, safe.z, safe.y + 1);
    }
    p.state = 'skate';
    p.stun = 0;
    this.camera.snapBehind(p);
  }

  /** something's happened to you that you'd feel (the gamepad shakes) */
  onFeel: ((name: string, vol: number) => void) | null = null;
  sfx(name: string, pos?: THREE.Vector3, vol = 1) {
    if (pos && (name === 'land' || name === 'bail' || name === 'bigLand')) this.scuff.land(this, pos, name === 'bigLand' ? 0.55 + vol * 0.45 : name === 'bail' ? 0.45 : vol * 0.5);
    if (pos && this.onFeel && pos.distanceTo(this.player.pos) < 1.2) this.onFeel(name, vol);
    const a = this.audio;
    if (!a || !a.ready) return;
    // the same sound again so soon would stack into a racket: street sounds most of all
    const now = this.time, gap = FX_GAP[name.split(':')[0]] ?? 0.05, last = this.lastFx.get(name) ?? -99;
    if (now - last < gap) return;
    this.lastFx.set(name, now);
    let v = vol, pan = 0;
    if (pos) {
      const cam = this.camera.cam;
      const d = cam.position.distanceTo(pos);
      v *= clamp(1.25 - d / 45, 0.08, 1.1);
      tmp.copy(pos).applyMatrix4(cam.matrixWorldInverse);
      pan = clamp(tmp.x / 12, -0.8, 0.8);
    }
    switch (name) {
      case 'train': a.fx('whoosh', 0.7 * v, 0.55, pan); a.fx('sfxRattle', 0.5 * v, 0.6, pan); a.fx('ahh', 0.35 * v, 1.25, pan); break;
      case 'jump': a.fx('sfxPop', 0.6 * v, 1, pan); a.fx('thump', 0.15 * v, 1.4, pan); break;
      case 'land': a.fx('sfxWheels', 0.75 * v, 1.1 - vol * 0.2, pan); a.fx('land', 0.3 * v, 1, pan); break;
      case 'step': a.fx('thump', 0.2 * v, 1.9, pan); break;
      case 'unclip': a.fx('tick', 0.35 * v, 1.3, pan); a.fx('sfxPop', 0.25 * v, 1.5, pan); break;
      case 'clip': a.fx('clank', 0.22 * v, 1.7, pan); a.fx('tick', 0.3 * v, 0.9, pan); break;
      case 'bonk': a.fx('clank', 0.35 * v, 0.7, pan); a.fx('thump', 0.5 * v, 0.8, pan); break;
      case 'bail': a.fx('sfxSwat', 0.6 * v, 0.6, pan); a.fx('land', 0.8 * v, 0.8, pan); break;
      case 'trick': a.fx('whoosh', 0.45 * v, 1.2, pan); break;
      // a grind catches with a clank pitched by what it's on: wires ring high, ledges and coping thud
      case 'grindStart:wire': a.fx('clank', 0.38 * v, 1.9, pan); a.fx('tick', 0.2 * v, 1.6, pan); break;
      case 'grindStart:coping': a.fx('clank', 0.4 * v, 0.95, pan); a.fx('thump', 0.3 * v, 1.2, pan); break;
      case 'grindStart:rail': case 'grindStart': a.fx('clank', 0.42 * v, 1.35, pan); a.fx('thump', 0.16 * v, 1.6, pan); break;
      case 'bigLand': a.fx('land', 0.55 * v, 0.85, pan); a.fx('thump', 0.45 * v, 0.7, pan); a.fx('sfxWheels', 0.5 * v, 0.95, pan); break;
      case 'grindEnd': a.fx('tick', 0.3 * v, 1, pan); break;
      case 'boost': a.fx('sfxJet', 0.45 * v, 1, pan); break;
      case 'skid': a.fx('sfxSqueak', 0.35 * v, 1, pan); break;
      case 'stroke': a.fx('sfxStroke', 0.22 * v, 1, pan); break;
      case 'pad': a.fx('thump', 0.7 * v, 1.8, pan); a.fx('whoosh', 0.6 * v, 1.3, pan); break;
      case 'magGrab': a.fx('clank', 0.4 * v, 1.9, pan); a.fx('blipHi', 0.25 * v, 0.7, pan); break;
      // street life
      case 'screech': a.fx('sfxScreech', 0.3 * v, 1, pan); a.fx('sfxSqueak', 0.15 * v, 0.55, pan); break;
      case 'horn': a.fx('sfxHorn', 0.12 * v, 1, pan); break;
      case 'trainHorn': a.fx('sfxHorn', 0.42 * v, 0.62, pan); a.fx('sfxHorn', 0.3 * v, 0.78, pan); break;
      case 'boatHorn': a.fx('sfxHorn', 0.26 * v, 0.5, pan); a.fx('sfxHorn', 0.2 * v, 0.63, pan); break;
      case 'shipHorn': a.fx('sfxHorn', 0.42 * v, 0.27, pan); a.fx('sfxHorn', 0.34 * v, 0.34, pan); break;
      case 'tramBell': for (const t of [0, 0.16, 0.32]) a.play('ding', a.ctx.currentTime + t, { gain: 0.34 * v, rate: 1.15, channel: 'sfx' }); break;
      case 'trainClack': a.fx('clank', 0.13 * v, 0.42, pan); a.fx('thump', 0.3 * v, 0.7, pan); a.play('thump', a.ctx.currentTime + 0.13, { gain: 0.24 * v, rate: 0.78, channel: 'sfx' }); break;
      case 'trainPass': a.fx('whoosh', 0.7 * v, 0.5, pan); a.fx('sfxRattle', 0.4 * v, 0.5, pan); break;
      case 'hit': a.fx('thump', 0.75 * v, 0.6, pan); a.fx('clank', 0.4 * v, 0.8, pan); break;
      // street clutter
      case 'hitMetal': a.fx('clank', 0.4 * v, 0.9 + Math.random() * 0.5, pan); a.fx('thump', 0.25 * v, 1.3, pan); break;
      case 'hitPlastic': a.fx('bounce', 0.5 * v, 0.9 + Math.random() * 0.4, pan); a.fx('tick', 0.15 * v, 0.6, pan); break;
      case 'hitWood': a.fx('thump', 0.45 * v, 1.5 + Math.random() * 0.4, pan); a.fx('tick', 0.2 * v, 0.45, pan); break;
      case 'hitPaper': a.fx('swish', 0.35 * v, 1.4 + Math.random() * 0.4, pan); break;
      case 'secret': [1, 1.26, 1.5, 2, 2.52].forEach((r, i) => a.play('ding', a.ctx.currentTime + i * 0.1, { gain: 0.34, rate: r * 1.4, channel: 'sfx' })); a.fx('ahh', 0.4 * v, 1.3); break;
      case 'shatter': for (const [r, g] of [[2.1, 0.3], [2.7, 0.24], [3.3, 0.2]]) a.fx('ding', g * v, r + Math.random() * 0.3, pan); a.fx('sfxRattle', 0.55 * v, 1.9, pan); a.fx('tick', 0.5 * v, 1.2, pan); break;
      case 'hitGlass': a.fx('ding', 0.3 * v, 2.2 + Math.random() * 0.6, pan); a.fx('tick', 0.3 * v, 1.4, pan); break;
      case 'spray': a.fx('whoosh', 0.7 * v, 0.6, pan); a.fx('sfxHiss', 0.22 * v, 1, pan); break;
      case 'clunk': a.fx('thump', 0.6 * v, 1.1, pan); a.fx('clank', 0.3 * v, 0.6, pan); break;
      case 'coins': for (let i = 0; i < 3; i++) a.fx('ding', 0.18 * v, 2.6 + i * 0.3, pan); break;
      case 'ring': a.fx('blipHi', 0.3 * v, 1.5, pan); a.fx('blipHi', 0.3 * v, 1.25, pan); break;
      // the crowd: applause, no voices (voices on every dive and cheer got old fast)
      case 'cheer': a.fx('sfxApplause', 0.32 * v, 1, pan); break;
      case 'clap': a.fx('sfxApplause', 0.18 * v, 1.08, pan); break;
      case 'yelp': a.fx('swish', 0.22 * v, 1.1 + Math.random() * 0.2, pan); break;
      default: a.fx(name, 0.5 * v, 1, pan);
    }
  }

  /**
   * The wheels on the ground: a rolling hum that follows the speed, and the surface under them
   * (a hiss on fresh asphalt, a buzz on paving, a rattle on cobbles that shakes the camera too, a
   * crunch on gravel). What they throw up is scuff.ts's.
   */
  private wheels(dt: number) {
    const p = this.player, a = this.audio;
    const on = p.grounded && p.state === 'skate' && !p.foot;
    const hs = on ? Math.hypot(p.vel.x, p.vel.z) : 0;
    const k = p.rough;
    if (a?.ready) {
      const g = on && hs > 0.6 ? Math.min(1, hs / 12) * [0.1, 0.08, 0.14, 0.3, 0.22][k] : 0;
      a.loop('roll', g, [0.9, 1.1, 1.3, 0.55, 0.7][k] * (0.6 + hs / 25), [900, 1400, 2200, 3200, 1100][k]);
    }
    if (on && k === 3 && hs > 2) this.camera.shake(0.012 + hs * 0.0035, 0.06);
  }

  private jetT = 0;
  private ringsDue = 0;
  /** what the boost's thrusters throw about: rings of light as they catch, sparks behind, a puff of vapour as they cut out */
  private jets(dt: number) {
    const p = this.player, b = p.booster;
    if (!p.model.root.visible) return;
    this.jetT -= dt;
    if (b.lit) { this.ringsDue = 3; this.jetT = 0; }
    if (this.ringsDue > 0 && b.burn > 0.5 && this.jetT <= 0) { b.ring(p.vel); this.ringsDue--; this.jetT = 0.09; }
    if (b.cut) { this.ringsDue = 0; for (const i of [0, 1]) this.puffs.ring(b.heel(i, tmp), 2, 0.6, 0.28, 0.4); }
    if (b.burn > 0.4 && Math.random() < dt * 34) {
      b.heel(Math.random() < 0.5 ? 0 : 1, tmp);
      this.particles.emit(tmp, tmp2.copy(p.vel).multiplyScalar(0.35).setY(p.vel.y * 0.35 + 0.8), 2.2, b.color, 0.3, 2);
    }
  }

  /** feed one frame of input (null = nobody at the controls) */
  /** `halves`: how many steps the skater takes it in */
  update(dt: number, f: Frame | null, halves = 1) {
    if (this.paused) return;
    dt = Math.min(dt, 1 / 20);
    if (this.hitstop > 0) { this.hitstop -= dt; dt *= 0.06; } else dt *= this.timeScale;
    this.time += dt;
    const p = this.player, it = p.intent;
    const cam = this.camera;
    this.frame = f;
    if (f && !this.lock) {
      const b = cam.basis();
      it.moveX = b.fx * f.moveY + b.rx * f.moveX;
      it.moveZ = b.fz * f.moveY + b.rz * f.moveX;
      const m = Math.hypot(it.moveX, it.moveZ);
      if (m > 1) { it.moveX /= m; it.moveZ /= m; }
      it.jump = f.down.jump; it.jumpPressed = f.pressed.jump;
      it.boost = f.down.boost; it.trickPressed = f.pressed.trick; it.trick = f.down.trick;
      if (f.pressed.feet && !this.lock && this.canAct() && this.respawnT <= 0) p.toggleFoot(this);
      // (no power-ups on foot, nor any use for boost)
      if (p.foot || p.swapT > 0) f.pressed.power = f.pressed.ladder = f.pressed.rocket = f.pressed.boost = it.boost = false;
    } else { it.moveX = it.moveZ = 0; it.jump = it.jumpPressed = it.boost = it.trickPressed = it.trick = false; }

    this.world.focus(p.pos.x, p.pos.z, 26);
    for (let i = 0, h = dt / halves; i < halves; i++) {
      if (this.respawnT <= 0) this.trap.update(h, this); // before the skater's own jump takes the press
      if (this.respawnT > 0) p.pos.y = Math.max(p.pos.y - 1.5 * h, Math.min(p.pos.y, this.world.floodAt(p.pos.x, p.pos.z) - 1.1 || p.pos.y));
      else p.update(h, this);
      it.jumpPressed = it.trickPressed = false;
    }
    this.wheels(dt);

    // spring pads
    for (const pad of this.city.kit.pads) {
      if (pad.cd > 0) continue;
      const dx = p.pos.x - pad.x, dz = p.pos.z - pad.z;
      if (dx * dx + dz * dz > pad.r * pad.r || Math.abs(p.pos.y - pad.y) > 0.7) continue;
      // a pad throws you the way you were going (escape pads, which aim at a landing spot, keep their aim)
      const hs = Math.hypot(p.vel.x, p.vel.z), go = pad.h === undefined && hs > 1.5;
      const ax = go ? p.vel.x / hs : Math.sin(pad.yaw), az = go ? p.vel.z / hs : Math.cos(pad.yaw);
      if (p.launch(this, pad.vy, pad.h ?? 3, ax, az, pad.h !== undefined)) {
        pad.cd = 1;
        this.sfx('pad', p.pos);
        this.puffs.ring(p.pos, 10, 3, 0.8, 0.6);
        cam.punch(0.6);
      }
    }

    this.carry.begin(this, this.world);
    if (this.clock) {
      let t = performance.now(); const done = (i: number) => { const n = performance.now(); this.clock!(i, n - t); t = n; };
      this.actors.forEach((a, i) => { a.update(dt, this); done(i); });
      this.city.update(dt, this.time, p.pos); done(this.actors.length);
    } else {
      for (const a of this.actors) a.update(dt, this);
      this.city.update(dt, this.time, p.pos);
    }
    this.carry.end(dt, this, this.world);

    if (this.respawnT > 0) {
      this.respawnT -= dt;
      if (this.respawnT <= 0) this.fishOut();
    }

    p.syncVisual(dt, this);
    p.model.root.visible = this.respawnT <= 0.05 || this.respawnT > 0.9;
    this.jets(dt);
    cam.fovKick = p.boosting ? 1 : Math.max(0, cam.fovKick - dt * 2);
    cam.update(dt, p, this.world, f?.camX ?? 0, f?.camY ?? 0, f?.pressed.camReset ?? false);
    this.particles.update(dt);
    this.scuff.update(dt, this);
    this.puffs.update(dt);
    // the jets' light, hanging in the air a moment
    tmp.set(Math.cos(p.facing), 0, -Math.sin(p.facing));
    this.trails.forEach((t, i) => {
      t.intensity = Math.max(p.boosting ? 0 : t.intensity - dt * 3.5, Math.min(1, p.booster.burn));
      t.mesh.visible = t.intensity > 0.02;
      t.tint(p.booster.color);
      t.update(p.booster.heel(i, tmp2), tmp);
    });
    SEE_THROUGH.uSeeP.value.set(p.pos.x, p.pos.y + 1.0, p.pos.z).applyMatrix4(cam.cam.matrixWorldInverse);
    SEE_THROUGH.uSeeR.value = 1.35;
  }
}
