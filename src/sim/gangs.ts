import * as THREE from 'three';
import { mulberry32, wrapAngle, dampAngle } from '../core/math';
import type { MapData, Road, RoadClass } from '../geo/mapdata';
import type { World } from '../world/collision';
import type { Elevation } from '../world/bridges';
import type { Actor, Session } from '../game/session';
import type { DensityMap } from './density';
import { CharacterModel, type Look, type Outfit } from '../game/character';
import type { AnimInput } from '../game/anim';
import { blobShadowMaterial } from '../render/fx';

// Other skaters: crews that cruise the streets in a loose line, the leader picking the way at each
// junction and the rest riding in its wake. How many depends on the place: nobody out on the bare
// hills or in a square with hardly a street, a lone pair in a quiet neighbourhood, and a few rival
// crews in a big city's centre. They're friendly: ride past one and you wave at each other.

export interface Crew {
  name: string; motto: string; css: string;
  main: number; accent: number; dark: number; skate: number;
  outfit: Outfit; hair: Look['hairStyle'][];
}

const W = 0xfffbe8, INK = 0x14082b;
/** original crews, one look each (colours and cut shared, faces and hair their own) */
export const CREWS: Crew[] = [
  { name: 'NEON NOMADS', motto: 'never the same street twice', css: '#22e4ff', main: 0x22e4ff, accent: 0xff2e88, dark: 0x1a1446, skate: W, outfit: 'track', hair: ['spikes', 'cap', 'buzz'] },
  { name: 'SODA RIOT', motto: 'fizz, pop, gone', css: '#ff5ac8', main: 0xff5ac8, accent: 0xfff36a, dark: 0x3a1250, skate: 0xfff36a, outfit: 'bboy', hair: ['twintails', 'buns', 'afro'] },
  { name: 'NIGHT BUS', motto: 'last ride home is the best ride', css: '#8c7bff', main: 0x3b2c8f, accent: 0x8c7bff, dark: 0x120c2a, skate: INK, outfit: 'flight', hair: ['beanie', 'mohawk', 'bob'] },
  { name: 'MANGO SQUAD', motto: 'sunny side, every side', css: '#ffb21e', main: 0xffb21e, accent: 0x18c3a0, dark: 0x2a2440, skate: 0x18c3a0, outfit: 'happi', hair: ['topknot', 'ponytail', 'cap'] },
  { name: 'CONCRETE KITES', motto: 'flat ground is a runway', css: '#b4ff3a', main: 0x1d2b3a, accent: 0xb4ff3a, dark: 0x0e1622, skate: 0xb4ff3a, outfit: 'drysuit', hair: ['buzz', 'spikes', 'ponytail'] },
  { name: 'PAPER TIGERS', motto: 'all roar, all style', css: '#ff6a3d', main: 0xff6a3d, accent: 0x14082b, dark: 0x3a1c12, skate: W, outfit: 'shopkeep', hair: ['afro', 'beanie', 'bob'] },
  { name: 'BUBBLEGUM BANDITS', motto: 'stick together', css: '#ff9ec9', main: 0xffd6e8, accent: 0xff3d8b, dark: 0x4a1a3a, skate: 0xff3d8b, outfit: 'bboy', hair: ['buns', 'twintails', 'mohawk'] },
  { name: 'STATIC HEADS', motto: 'tuned in, dropped out', css: '#e8ff4a', main: 0x2b2b2b, accent: 0xe8ff4a, dark: 0x111111, skate: 0xe8ff4a, outfit: 'track', hair: ['mohawk', 'spikes', 'cap'] },
];

const SKINS = [0xffdcc0, 0xf0c098, 0xd9a273, 0xb37a4f, 0x8a5636, 0x5e3a22];
const HAIRS = [0x14082b, 0x3a2414, 0x7a4a22, 0xf2d27a, 0xff3d8b, 0x22e4ff, 0xb4ff3a, 0xfff1d6, 0xc8331c];
const EYES = [0x3a2414, 0x22e4ff, 0x5a3a1a, 0x2b6b3a, 0x7a2cff];

/** roads a skater would cruise (no motorways, no steps, nothing too rough) */
const RIDE: Partial<Record<RoadClass, number>> = {
  pedestrian: 2.2, living_street: 2, footway: 1.4, cycleway: 1.6, residential: 1.5, unclassified: 1.1, tertiary: 1, secondary: 0.8, primary: 0.6, service: 0.4,
};

interface Seg {
  road: Road;
  /** x, z pairs, the points' heights and their cumulative length */
  p: number[]; y: number[]; cum: number[]; len: number;
  a: number; b: number;
  /** how far to the right of the line to ride (beside the kerb on a street, middle of a path) */
  off: number;
  /** how much the streets round here draw a crowd */
  busy: number;
}

interface Rider {
  model: CharacterModel; shadow: THREE.Mesh;
  anim: AnimInput;
  /** how far behind the leader's wheels, and which side of its line */
  back: number; side: number;
  x: number; y: number; z: number; yaw: number;
  /** sideways nudge to let you through */
  dodge: number;
  hop: number; gy: number; pushT: number; pushPh: number;
  waveCd: number; near: boolean;
  visible: boolean;
}

interface Gang {
  crew: Crew; riders: Rider[];
  seg: Seg; dir: 1 | -1; s: number; v: number; vt: number;
  /** the leader's trail, newest last: x, y, z, yaw every TRAIL metres */
  trail: number[];
  met: boolean;
}

const TRAIL = 0.4, TRAIL_MAX = 240;
const _v = new THREE.Vector3();

export class Gangs implements Actor {
  readonly group = new THREE.Group();
  private segs: Seg[] = [];
  private at = new Map<number, Seg[]>();
  readonly gangs: Gang[] = [];
  private rnd: () => number;
  /** how many riders are drawn at once (the nearest), and how far they can be */
  maxVisible = 8; viewDist = 110;

  constructor(md: MapData, private world: World, el: Elevation, dens: DensityMap, seed: number, spawn: { x: number; z: number }, quality = 1,
    private onMeet?: (c: Crew) => void) {
    this.rnd = mulberry32(seed);
    this.build(md, el, dens);
    const total = this.segs.reduce((n, s) => n + s.len, 0);
    const u = dens.urban;
    // a bare square or a hamlet: nobody; quiet streets: a pair; a city: a few crews
    let gangs = 0, size: [number, number] = [1, 2];
    if (total < 400 || u < 0.08) gangs = 0;
    else if (u < 0.7) { gangs = 1; size = [1, 2]; }
    else if (u < 1.2) { gangs = 2; size = [2, 3]; }
    else { gangs = u > 2 ? 4 : 3; size = [3, 4]; }
    if (quality < 1) gangs = Math.min(gangs, 2);
    const crews = CREWS.slice();
    for (let i = crews.length - 1; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [crews[i], crews[j]] = [crews[j], crews[i]]; }
    this.pending = { gangs, size, crews, spawn };
  }
  private pending: { gangs: number; size: [number, number]; crews: Crew[]; spawn: { x: number; z: number } } | null = null;

  /** the crews themselves (their riders take a while to build: a frame for the loading screen between crews) */
  async populate(breathe?: () => Promise<unknown>) {
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    for (let g = 0; g < p.gangs; g++) {
      const seg = this.pickSeg(p.spawn);
      if (!seg) break;
      const n = p.size[0] + Math.floor(this.rnd() * (p.size[1] - p.size[0] + 1));
      this.gangs.push(this.makeGang(p.crews[g % p.crews.length], n, seg));
      if (breathe) await breathe();
    }
  }

  get count() { return this.gangs.reduce((n, g) => n + g.riders.length, 0); }

  /** everyone's whereabouts, for the street map */
  dots() {
    const out: { x: number; z: number; col: string }[] = [];
    for (const g of this.gangs) for (const r of g.riders) out.push({ x: r.x, z: r.z, col: g.crew.css });
    return out;
  }

  // ---- the street network ------------------------------------------------------

  private build(md: MapData, el: Elevation, dens: DensityMap) {
    const roads = md.roads.filter((r) => RIDE[r.cls] !== undefined && r.pts.length >= 4 && (r.surface ?? 0) <= 2);
    const use = new Map<number, number>();
    for (const r of roads) for (const n of r.nodes) if (n) use.set(n, (use.get(n) ?? 0) + 1);
    for (const r of roads) {
      const ys = el.roadY.get(r);
      const N = r.pts.length / 2;
      const cuts = [0];
      for (let i = 1; i < N - 1; i++) if (r.nodes[i] && (use.get(r.nodes[i]) ?? 0) >= 2) cuts.push(i);
      cuts.push(N - 1);
      const off = r.car ? Math.max(0.6, r.width / 2 - 1.3) : Math.min(0.7, r.width / 4);
      for (let c = 0; c < cuts.length - 1; c++) {
        const p: number[] = [], y: number[] = [], cum: number[] = [];
        for (let i = cuts[c]; i <= cuts[c + 1]; i++) {
          const x = r.pts[i * 2], z = r.pts[i * 2 + 1];
          if (p.length) cum.push(cum[cum.length - 1] + Math.hypot(x - p[p.length - 2], z - p[p.length - 1])); else cum.push(0);
          p.push(x, z); y.push(ys ? ys[i] : this.world.terrainAt(x, z));
        }
        const len = cum[cum.length - 1];
        if (len < 3) continue;
        const mx = (p[0] + p[p.length - 2]) / 2, mz = (p[1] + p[p.length - 1]) / 2, k = dens.idx(mx, mz);
        const seg: Seg = { road: r, p, y, cum, len, a: r.nodes[cuts[c]], b: r.nodes[cuts[c + 1]], off, busy: 0.3 + Math.min(3, dens.far[k] + dens.poi[k] * 0.15) * (RIDE[r.cls] ?? 1) };
        this.segs.push(seg);
        for (const n of [seg.a, seg.b]) if (n) { let l = this.at.get(n); if (!l) this.at.set(n, l = []); l.push(seg); }
      }
    }
  }

  private pickSeg(spawn: { x: number; z: number }) {
    let tot = 0;
    const w = this.segs.map((s) => {
      const d = Math.hypot(s.p[0] - spawn.x, s.p[1] - spawn.z);
      const k = d < 50 ? 0 : s.len * s.busy;
      tot += k; return k;
    });
    let r = this.rnd() * tot;
    for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0 && w[i] > 0) return this.segs[i]; }
    return null;
  }

  private makeGang(crew: Crew, n: number, seg: Seg): Gang {
    const g: Gang = { crew, riders: [], seg, dir: this.rnd() < 0.5 ? 1 : -1, s: seg.len * 0.5, v: 0, vt: 6 + this.rnd() * 2.5, trail: [], met: false };
    for (let i = 0; i < n; i++) {
      const look: Look = {
        skin: SKINS[Math.floor(this.rnd() * SKINS.length)], hair: HAIRS[Math.floor(this.rnd() * HAIRS.length)],
        jacket: i % 2 ? crew.accent : crew.main, jacketAlt: i % 2 ? crew.main : crew.accent, pants: crew.dark, skate: crew.skate, wheel: crew.accent,
        hairStyle: crew.hair[i % crew.hair.length], headphones: this.rnd() < 0.5, goggles: this.rnd() < 0.15, number: Math.floor(this.rnd() * 99),
        eyes: EYES[Math.floor(this.rnd() * EYES.length)], brow: this.rnd() * 0.5 - 0.1, mouth: (['grin', 'smirk', 'flat'] as const)[Math.floor(this.rnd() * 3)],
        outfit: crew.outfit, build: 0.92 + this.rnd() * 0.14, bulk: 0.9 + this.rnd() * 0.25,
        scarf: this.rnd() < 0.25 ? crew.accent : undefined,
      };
      const model = new CharacterModel(look);
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3).rotateX(-Math.PI / 2), blobShadowMaterial(0.5));
      shadow.renderOrder = 1;
      model.root.visible = shadow.visible = false;
      this.group.add(model.root, shadow);
      g.riders.push({
        model, shadow, back: i === 0 ? 0 : i * 3.4 + this.rnd() * 1.2, side: i === 0 ? 0 : (i % 2 ? 1 : -1) * (0.7 + this.rnd() * 0.5),
        x: 0, y: 0, z: 0, yaw: 0, dodge: 0, gy: 0, hop: -1, pushT: 0, pushPh: this.rnd() * 6, waveCd: 0, near: false, visible: false,
        anim: {
          state: 'skate', speed: 0, push: 0, boost: false, brake: false, lean: 0, velY: 0, grounded: true, shootCharge: -1, hasBall: false,
          spinning: false, vert: false, grab: 'mute', grindStyle: 'frontside', grindSide: 1, dunkName: '', dunkU: 1, hangT: 0, lookYaw: 0, spin: 0, flip: 0,
        } as AnimInput,
      });
    }
    // lay down a trail behind the leader so the crew starts out strung along the street
    const back = Math.max(...g.riders.map((r) => r.back)) + 2;
    for (let d = 0; d < back; d += TRAIL) this.advance(g, TRAIL);
    return g;
  }

  /** where along a segment, riding in direction dir, s metres from where we came in */
  private pos(seg: Seg, dir: 1 | -1, s: number, out: { x: number; y: number; z: number; yaw: number }) {
    const t = dir === 1 ? s : seg.len - s;
    const c = seg.cum;
    let i = 0;
    while (i < c.length - 2 && c[i + 1] < t) i++;
    const u = Math.min(1, Math.max(0, (t - c[i]) / Math.max(1e-6, c[i + 1] - c[i])));
    const ax = seg.p[i * 2], az = seg.p[i * 2 + 1], bx = seg.p[i * 2 + 2], bz = seg.p[i * 2 + 3];
    let dx = (bx - ax) * dir, dz = (bz - az) * dir;
    const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    // keep to the right: (dx, dz) turned a quarter to the right is (-dz, dx)
    out.x = ax + (bx - ax) * u - dz * seg.off;
    out.z = az + (bz - az) * u + dx * seg.off;
    out.y = seg.y[i] + (seg.y[i + 1] - seg.y[i]) * u;
    out.yaw = Math.atan2(dx, dz);
  }

  private nextSeg(g: Gang): [Seg, 1 | -1] {
    const node = g.dir === 1 ? g.seg.b : g.seg.a;
    const here = { x: 0, y: 0, z: 0, yaw: 0 };
    this.pos(g.seg, g.dir, g.seg.len - 0.01, here);
    const opts = (node ? this.at.get(node) ?? [] : []).filter((s) => s !== g.seg);
    if (!opts.length) return [g.seg, (-g.dir) as 1 | -1];
    let tot = 0;
    const o = { x: 0, y: 0, z: 0, yaw: 0 };
    const w = opts.map((s) => {
      const d: 1 | -1 = s.a === node ? 1 : -1;
      this.pos(s, d, 0.01, o);
      const turn = Math.abs(wrapAngle(o.yaw - here.yaw));
      const k = s.busy * (turn < 0.5 ? 2.5 : turn < 1.9 ? 1 : 0.25);
      tot += k; return k;
    });
    let r = this.rnd() * tot;
    for (let i = 0; i < opts.length; i++) { r -= w[i]; if (r <= 0) return [opts[i], opts[i].a === node ? 1 : -1]; }
    return [opts[0], opts[0].a === node ? 1 : -1];
  }

  private _p = { x: 0, y: 0, z: 0, yaw: 0 };
  /** move a crew's leader on by d metres, dropping trail points as it goes */
  private advance(g: Gang, d: number, keep = true) {
    g.s += d;
    while (g.s > g.seg.len) {
      g.s -= g.seg.len;
      const [s, dir] = this.nextSeg(g);
      g.seg = s; g.dir = dir;
    }
    const p = this._p;
    this.pos(g.seg, g.dir, g.s, p);
    const t = g.trail, n = t.length;
    if (!n || Math.hypot(p.x - t[n - 4], p.z - t[n - 2]) >= TRAIL) {
      t.push(p.x, p.y, p.z, p.yaw);
      if (keep && t.length > TRAIL_MAX * 4) t.splice(0, t.length - TRAIL_MAX * 4);
    }
  }

  // ---- each frame -------------------------------------------------------------

  /** you pulled something off near a crew: the ones in sight wave you on */
  witness(at: THREE.Vector3, k: number) {
    const R = 22 + k * 14;
    for (const g of this.gangs) for (const r of g.riders) {
      if (!r.visible || r.waveCd > 14) continue;
      const dx = at.x - r.x, dz = at.z - r.z;
      if (dx * dx + dz * dz > R * R || Math.abs(at.y - r.y) > 12) continue;
      const right = -(dx * Math.cos(r.yaw) - dz * Math.sin(r.yaw)) > 0;
      r.model.animator.trigger('wave', right ? 1 : -1);
      r.waveCd = 16;
    }
  }

  update(dt: number, s: Session) {
    const pl = s.player, pp = pl.pos;
    // which riders get drawn: the nearest few
    const all: [number, Rider][] = [];
    for (const g of this.gangs) {
      // the leader eases off for sharp corners and when you're right in its way
      const look = this._p;
      this.pos(g.seg, g.dir, Math.min(g.seg.len, g.s + 6), look);
      let vt = g.vt;
      if (g.seg.len - g.s < 8) vt *= 0.75;
      if (Math.hypot(pp.x - look.x, pp.z - look.z) < 3) vt *= 0.4;
      g.v += (vt - g.v) * Math.min(1, dt * (vt > g.v ? 0.8 : 2.5));
      this.advance(g, g.v * dt);
      const t = g.trail, n = t.length / 4;
      for (const r of g.riders) {
        // follow the trail back r.back metres from its head
        const k = Math.max(0, n - 1 - r.back / TRAIL), i = Math.floor(k), f = k - i, j = Math.min(n - 1, i + 1);
        const x = t[i * 4] + (t[j * 4] - t[i * 4]) * f, y = t[i * 4 + 1] + (t[j * 4 + 1] - t[i * 4 + 1]) * f, z = t[i * 4 + 2] + (t[j * 4 + 2] - t[i * 4 + 2]) * f;
        const yaw = t[i * 4 + 3];
        // ride your own line beside the leader's, and swerve round the player
        const rx = -Math.cos(yaw), rz = Math.sin(yaw);
        let nx = x + rx * (r.side + r.dodge), nz = z + rz * (r.side + r.dodge);
        const dpx = nx - pp.x, dpz = nz - pp.z, dp = Math.hypot(dpx, dpz);
        const want = dp < 2.4 ? Math.sign(dpx * rx + dpz * rz || 1) * (2.4 - dp) * 1.5 : 0;
        r.dodge += (want - r.dodge) * Math.min(1, dt * 4);
        nx = x + rx * (r.side + r.dodge); nz = z + rz * (r.side + r.dodge);
        const moved = Math.hypot(nx - r.x, nz - r.z);
        const speed = dt > 0 && moved < 5 ? moved / dt : g.v;
        const turnRate = dt > 0 ? wrapAngle(yaw - r.yaw) / dt : 0;
        r.x = nx; r.z = nz;
        r.yaw = moved > 5 ? yaw : dampAngle(r.yaw, yaw, 8, dt);
        // ground: whatever's under this rider's own wheels (they ride beside the leader's line, and the
        // street slopes across as well as along; the line's height is only known at the mapped nodes),
        // unless that's far off the line's height: under a bridge deck, or the deck over a road below
        const gy = this.world.groundAt(nx, nz, y + 1.2);
        const target = Math.abs(gy - y) < 2.5 ? gy : y;
        // eased, so a kerb is a quick step rather than a jump cut (a big change, or a new rider, snaps)
        const ground = !r.visible || Math.abs(target - r.gy) > 1.5 ? target : r.gy + (target - r.gy) * Math.min(1, dt * 14);
        if (r.hop < 0 && this.rnd() < dt * 0.04 && speed > 4) { r.hop = 0; if (r.visible) r.model.animator.trigger('jump'); }
        let air = 0;
        if (r.hop >= 0) {
          r.hop += dt;
          const T = 0.62;
          air = Math.max(0, 4 * 0.55 * (r.hop / T) * (1 - r.hop / T));
          if (r.hop >= T) { r.hop = -1; air = 0; if (r.visible) r.model.animator.trigger('land'); }
        }
        r.gy = ground; r.y = ground + air;
        // pushing comes in bouts: a few strides, then a glide
        r.pushT += dt;
        const stroke = g.v < g.vt * 0.92 || Math.sin(r.pushT * 0.5 + r.pushPh) > 0.35;
        const a = r.anim;
        a.state = r.hop >= 0 ? 'air' : 'skate'; a.grounded = r.hop < 0;
        a.speed = speed; a.push += ((stroke ? 0.75 : 0) - a.push) * Math.min(1, dt * 3);
        a.lean = Math.max(-1, Math.min(1, -turnRate * 0.35));
        a.velY = r.hop >= 0 ? (0.62 / 2 - r.hop) * 3.5 : 0;
        r.waveCd -= dt;
        const d = Math.hypot(r.x - pp.x, r.z - pp.z);
        all.push([d, r]);
        // passing by: a wave from them, and one back from you
        if (d < 7 && !r.near && r.waveCd <= 0 && Math.abs(pp.y - r.y) < 3) {
          r.near = true; r.waveCd = 20;
          // the arm on the side the other one is on
          _v.set(pp.x - r.x, 0, pp.z - r.z);
          const right = -(_v.x * Math.cos(r.yaw) - _v.z * Math.sin(r.yaw)) > 0;
          r.model.animator.trigger('wave', right ? 1 : -1);
          if (pl.anim.state === 'skate' && s.time - this.lastWave > 2.5) {
            this.lastWave = s.time;
            const pr = -((r.x - pp.x) * Math.cos(pl.facing) - (r.z - pp.z) * Math.sin(pl.facing)) > 0;
            pl.model.animator.trigger('wave', pr ? 1 : -1);
          }
          if (!g.met) { g.met = true; this.onMeet?.(g.crew); }
        } else if (d > 10) r.near = false;
      }
    }
    all.sort((a, b) => a[0] - b[0]);
    all.forEach(([d, r], i) => {
      const vis = i < this.maxVisible && d < this.viewDist;
      if (vis !== r.visible) { r.visible = vis; r.model.root.visible = r.shadow.visible = vis; }
      if (!vis) return;
      r.model.root.position.set(r.x, r.y, r.z);
      r.model.root.rotation.y = r.yaw;
      r.model.update(dt, r.anim);
      r.shadow.position.set(r.x, r.gy + 0.03, r.z);
    });
  }
  private lastWave = -1e9;
}
