import * as THREE from 'three';
import { uploadUsed } from '../render/instdirty';
import { toon } from '../render/toon';
import { View } from '../render/view';
import { clamp, damp, mulberry32, wrapAngle } from '../core/math';
import type { MapData } from '../geo/mapdata';
import type { Surface, World } from '../world/collision';
import type { Actor, Session } from '../game/session';
import { makeBoat, type BoatKind, type BoatStock } from './boatkit';

// Boats on the water, of the sort that belongs there: rowing boats, swans and dinghies on a park's
// lake; tour boats, taxis and barges on a river; yachts, ferries, trawlers and the odd container ship
// at sea; gondolas in Venice, longtails in Bangkok, junks and dhows where they sail. Nobody plans
// their way: each feels ahead for clear water, keeps to the right, keeps off banks, piers and other
// boats, goes under a bridge only if it fits, and where the water ends turns round (or, with no room
// to turn, backs out the way it came). Their decks and roofs can be ridden.

/** the chart: depth of clear water (m to the nearest thing that isn't) and height under bridges, by CELL metres */
const CELL = 2;
/** where in a cell it's felt for (a quay's edge is narrower than a cell) */
const TOUCH = [[0, 0], [0.75, 0], [-0.75, 0], [0, 0.75], [0, -0.75]];

class Chart {
  readonly n: number;
  /** metres to the nearest bank, pier or edge (0: not water), and what a boat has over it */
  readonly room: Float32Array; readonly air: Float32Array;
  readonly body: Int32Array;
  bodies: { cells: Int32Array; most: number; sea: number }[] = [];
  constructor(private world: World) {
    const half = world.half, n = this.n = Math.ceil((half * 2) / CELL), N = n * n;
    const room = this.room = new Float32Array(N), air = this.air = new Float32Array(N).fill(99);
    this.body = new Int32Array(N).fill(-1);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = -half + (i + 0.5) * CELL, z = -half + (j + 0.5) * CELL, y = world.waterAt(x, z), k = j * n + i;
      // (nor out along the very rim of the world)
      if (isNaN(y) || Math.max(Math.abs(x), Math.abs(z)) > half - 5 || world.terrainAt(x, z) > y - 0.3) continue;
      // (nor anywhere near the edge of a waterfall, or under it)
      if (world.brink) { const t = world.terrain, a = Math.round((x - t.x0) / t.step), b = Math.round((z - t.z0) / t.step); if (world.brink[b * t.n + a]) continue; }
      // (nothing built within reach: open water)
      if (world.surfaces.at(x, z).length) { if (TOUCH.some(([p, q]) => world.groundAt(x + p, z + q, y + 0.4) > y + 0.1)) continue; air[k] = Math.min(99, world.ceilingAt(x, z, y + 0.4) - y); }
      room[k] = 1e3;
    }
    // how far to the nearest thing that isn't water: there and back over the grid
    const at = (i: number, j: number) => (i < 0 || j < 0 || i >= n || j >= n ? 0 : room[j * n + i]), D = CELL * Math.SQRT2;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * n + i; if (room[k]) room[k] = Math.min(room[k], at(i - 1, j) + CELL, at(i, j - 1) + CELL, at(i - 1, j - 1) + D, at(i + 1, j - 1) + D); }
    for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) { const k = j * n + i; if (room[k]) room[k] = Math.min(room[k], at(i + 1, j) + CELL, at(i, j + 1) + CELL, at(i + 1, j + 1) + D, at(i - 1, j + 1) + D); }
    // separate waters
    const stack: number[] = [], t = world.terrain;
    for (let k0 = 0; k0 < N; k0++) {
      if (this.body[k0] >= 0 || room[k0] < 2) continue;
      const cells: number[] = [], id = this.bodies.length; let most = 0, sea = 0;
      stack.push(k0); this.body[k0] = id;
      while (stack.length) {
        const k = stack.pop()!, i = k % n, j = (k / n) | 0;
        cells.push(k); most = Math.max(most, room[k]);
        if (world.sea) { const a = Math.round((-half + (i + 0.5) * CELL - t.x0) / t.step), b = Math.round((-half + (j + 0.5) * CELL - t.z0) / t.step); if (world.sea[b * t.n + a]) sea++; }
        for (const m of [i ? k - 1 : -1, i < n - 1 ? k + 1 : -1, k - n, k + n]) if (m >= 0 && m < N && this.body[m] < 0 && room[m] >= 2) { this.body[m] = id; stack.push(m); }
      }
      this.bodies.push({ cells: Int32Array.from(cells), most, sea: sea / cells.length });
    }
  }
  cell(x: number, z: number) { const h = this.world.half, i = Math.floor((x + h) / CELL), j = Math.floor((z + h) / CELL); return i < 0 || j < 0 || i >= this.n || j >= this.n ? -1 : j * this.n + i; }
  pos(k: number): [number, number] { return [-this.world.half + ((k % this.n) + 0.5) * CELL, -this.world.half + (((k / this.n) | 0) + 0.5) * CELL]; }
}

type Water = 'sea' | 'river' | 'lake' | 'canal';
/** how common each is on each: sea, river, lake, canal */
const WHERE: Partial<Record<BoatKind, [number, number, number, number]>> = {
  row: [0, 0.6, 4, 0.8], swan: [0, 0, 3.4, 0], canoe: [0.2, 0.8, 1.8, 0.6], kayak: [0.8, 1.2, 1.6, 1], dinghy: [2, 0.6, 3, 0], yacht: [3.2, 0.7, 1, 0], speed: [2, 1, 1, 0], jetski: [1.4, 0.2, 0.4, 0],
  fishing: [2.4, 0.4, 0.3, 0], taxi: [1, 2.4, 0, 0.6], tour: [0, 2.6, 0.3, 6], barge: [0.5, 2.8, 0, 0], tug: [1, 1, 0, 0], ferry: [1.6, 1.2, 0.4, 0], ship: [1.5, 0.5, 0, 0], steamer: [0, 0.25, 0.3, 0], motoryacht: [1, 0.4, 0.2, 0],
};
/** too noisy, or too much boat, for a pond in a park */
const POWER = new Set<BoatKind>(['speed', 'jetski', 'fishing', 'taxi', 'ferry', 'motoryacht', 'steamer', 'yacht', 'tour']);

interface Boat {
  st: BoatStock; x: number; y: number; z: number; yaw: number;
  v: number; vmax: number; rate: number; want: number;
  /** it's another boat in the way, not the bank */
  queue: boolean; how: 'go' | 'turn' | 'back'; aim: number; stuck: number; ghost: number; think: number;
  /** the way it came, for backing out of a dead end: x, z, yaw */
  trail: number[]; trailD: number;
  ph: number; lean: number; colour: THREE.Color; top: Top; horn: number; near: boolean; wander: number; slot: number;
}

/** what there is to stand on */
class Top implements Surface {
  minX = 0; maxX = 0; minZ = 0; maxZ = 0; name = 'boat';
  constructor(readonly pose: Boat) {}
  set() { const b = this.pose, r = b.st.len / 2 + 1; this.minX = b.x - r; this.maxX = b.x + r; this.minZ = b.z - r; this.maxZ = b.z + r; }
  height(x: number, z: number) {
    if (x < this.minX || x > this.maxX || z < this.minZ || z > this.maxZ) return -Infinity;
    const b = this.pose, s = b.st, dx = x - b.x, dz = z - b.z, n = Math.sin(b.yaw), c = Math.cos(b.yaw), w = dx * n + dz * c, u = dx * c - dz * n, t = w / s.len + 0.5;
    let h = -Infinity;
    // (the deck, and its sides standing up round it)
    if (t >= 0 && t <= 1) { const W = s.wide(t), a = Math.abs(u); if (a <= W + 0.06) h = s.deck(t) + (a > W * 0.9 - 0.02 || w < 0.12 - s.len / 2 ? s.lip : 0); }
    for (const k of s.blocks) if (u > k.x0 && u < k.x1 && w > k.z0 && w < k.z1) h = Math.max(h, k.h0 + ((k.h1 - k.h0) * (w - k.z0)) / (k.z1 - k.z0));
    return h === -Infinity ? h : b.y + h;
  }
}

const _m = new THREE.Matrix4(), _w = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
/** turning, either way: how hard to try */
const TRY = [0, -0.35, 0.35, -0.7, 0.7, -1, 1];

export class Boats implements Actor {
  readonly group = new THREE.Group();
  readonly list: Boat[] = [];
  /** the waters found, and what kind (for tests) */
  readonly waters: { kind: Water; ha: number; most: number; boats: number }[] = [];
  private chart: Chart | null = null;
  private stocks = new Map<BoatKind, { st: BoatStock; meshes: THREE.InstancedMesh[]; body: THREE.InstancedMesh; glass: THREE.InstancedMesh | null; work: THREE.InstancedMesh | null; used: number }>();
  private glass = toon(0x33406e, { detail: false, rim: 0.5, emissive: 0xffd98a, emissiveIntensity: 0 }).clone();
  private wake: THREE.InstancedMesh | null = null;
  private view = new View();
  private rnd: () => number;
  private t = 0; private frame = 0;

  constructor(md: MapData, private world: World, where: { region: string; country: string | null; lat: number; lon: number }, seed: number) {
    this.group.name = 'boats';
    this.rnd = mulberry32(seed);
    let any = false; for (const y of world.waterY) if (!isNaN(y)) { any = true; break; }
    if (!any) return;
    const ch = this.chart = new Chart(world), made = new Map<BoatKind, BoatStock>();
    const get = (k: BoatKind) => { let s = made.get(k); if (!s) made.set(k, s = makeBoat(k)); return s; };
    // how far a mapped river or canal runs through each: one that only flows in at the side doesn't make a lake a river
    const runs = new Map<number, { river: number; canal: number }>();
    for (const w of md.waterlines) if (w.kind !== 'stream') for (let i = 0; i + 3 < w.pts.length; i += 2) {
      const [ax, az, bx, bz] = w.pts.slice(i, i + 4), len = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.round(len / 6));
      for (let q = 0; q < m; q++) { const t = (q + 0.5) / m, k = ch.cell(ax + (bx - ax) * t, az + (bz - az) * t), b = k < 0 ? -1 : ch.body[k]; if (b < 0) continue; let e = runs.get(b); if (!e) runs.set(b, e = { river: 0, canal: 0 }); e[w.kind] += len / m; }
    }
    const waters = ch.bodies.map((b, id) => ({ b, id, ha: (b.cells.length * CELL * CELL) / 1e4 })).filter((w) => w.ha > 0.06 && w.b.most > 2.6).sort((p, q) => q.ha - p.ha);
    const venice = Math.hypot(where.lat - 45.44, (where.lon - 12.33) * 0.7) < 0.08;
    for (const { b, id, ha } of waters) {
      if (this.list.length >= 24) break;
      // (a bay is often mapped as one great area of water, with the coast drawn round it)
      const run = runs.get(id), line = run && run.river + run.canal > Math.sqrt(ha * 1e4) * 0.7 ? (run.canal > run.river ? 'canal' : 'river') : null, kind: Water = b.sea > 0.3 || (!line && ha > 40 && md.coast?.length) ? 'sea' : line && (b.most < 13 || line === 'canal') && b.most < 22 ? 'canal' : line ? 'river' : 'lake', col = { sea: 0, river: 1, lake: 2, canal: 3 }[kind];
      // what's likely here
      const odds: [BoatKind, number][] = (Object.keys(WHERE) as BoatKind[]).map((k) => [k, WHERE[k]![col]]);
      const put = (k: BoatKind, w: number, over = 1) => { if (over !== 1) for (const o of odds) o[1] *= over; odds.push([k, w]); };
      if (ha < (kind === 'lake' ? 12 : kind === 'canal' ? 0 : 4)) for (const o of odds) if (POWER.has(o[0])) o[1] = 0;
      if (kind === 'lake' && ha > 60) for (const o of odds) if (o[0] === 'swan') o[1] *= 0.2;
      if (kind !== 'lake') {
        if (venice) { put('gondola', 16, 0.5); for (const o of odds) if (/^(barge|ferry|steamer|ship|tug|motoryacht)$/.test(o[0])) o[1] *= 0.1; else if (o[0] === 'taxi') o[1] *= 2; }
        if (where.region === 'se_asia') put('longtail', kind === 'sea' ? 3 : 7, 0.6);
        if (/^(HK|MO|CN|TW|VN)$/.test(where.country ?? '')) put('junk', kind === 'sea' ? 4 : 2.5, 0.8);
        if (where.region === 'mena' || /^(IN|PK|KE|TZ|SO|MZ|OM)$/.test(where.country ?? '')) put('dhow', kind === 'canal' ? 0 : 5, 0.8);
        if (where.country === 'US' && kind === 'river') for (const o of odds) if (o[0] === 'steamer') o[1] *= 7;
      }
      const n = clamp(Math.round(kind === 'canal' ? 1.5 + ha * 1.6 : 0.4 + 1.35 * Math.sqrt(ha)), 1, kind === 'canal' ? 12 : 15) + (venice && ha > 5 ? 6 : 0);
      let put1 = 0, tries = 0;
      while (put1 < n && this.list.length < 24 && tries++ < n * 5) {
        let sum = 0; for (const o of odds) sum += o[1];
        if (sum <= 0) break;
        let r = this.rnd() * sum, pick = odds[0]; for (const o of odds) if ((r -= o[1]) <= 0) { pick = o; break; }
        // (it must be able to turn round somewhere)
        const st = get(pick[0]), bt = b.most > st.len / 2 + 1.2 ? this.launch(st, b.cells) : null;
        if (!bt) { pick[1] = 0; continue; } // (too big for this water)
        // (variety: another of the same is less likely, and one container ship is plenty)
        pick[1] *= pick[0] === 'ship' || pick[0] === 'steamer' ? 0 : pick[0] === 'gondola' || pick[0] === 'longtail' ? 0.9 : 0.5;
        this.list.push(bt); put1++;
      }
      if (put1) this.waters.push({ kind, ha, most: b.most, boats: put1 });
    }
    const mat = toon(0xffffff, { vertexColors: true, detail: false, paintMask: true, rim: 0.3, bands: 3 });
    for (const b of this.list) { const e = this.stocks.get(b.st.kind); if (e) e.used++; else this.stocks.set(b.st.kind, { st: b.st, meshes: [], body: null!, glass: null, work: null, used: 1 }); }
    for (const [k, e] of this.stocks) {
      const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => { const i = new THREE.InstancedMesh(g, m, e.used * (g === e.st.work?.geo ? 2 : 1)); i.name = `boat ${k}`; i.frustumCulled = false; i.count = 0; i.visible = false; this.group.add(i); e.meshes.push(i); return i; };
      e.body = mesh(e.st.body, mat); e.body.setColorAt(0, new THREE.Color(0xffffff));
      if (e.st.glass) e.glass = mesh(e.st.glass, this.glass);
      if (e.st.work) { e.work = mesh(e.st.work.geo, mat); e.work.setColorAt(0, new THREE.Color(0xffffff)); for (let i = 0; i < e.used * 2; i++) e.work.setColorAt(i, new THREE.Color(0xffffff)); }
    }
    // (made for the weighing up, and nothing came of it)
    for (const [k, s] of made) if (!this.stocks.has(k)) { s.body.dispose(); s.glass?.dispose(); s.work?.geo.dispose(); }
    if (this.list.length) {
      this.wake = new THREE.InstancedMesh(wakeShape(), new THREE.MeshBasicMaterial({ color: 0xd4f4ff, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), this.list.length);
      this.wake.name = 'wakes'; this.wake.frustumCulled = false; this.wake.renderOrder = 2; this.wake.count = 0; this.wake.visible = false; this.group.add(this.wake);
    }
  }

  setNight(k: number) { (this.glass as THREE.MeshToonMaterial).emissiveIntensity = k * 0.95; if (this.wake) (this.wake.material as THREE.MeshBasicMaterial).color.setHex(0xd4f4ff).multiplyScalar(1 - 0.55 * k); }

  /** somewhere to put one, afloat, with a way ahead of it */
  private launch(st: BoatStock, cells: Int32Array): Boat | null {
    const ch = this.chart!, R = Math.min(st.len / 2 + 1, 8 + st.len * 0.25);
    for (let i = 0; i < 140; i++) {
      const k = cells[Math.floor(this.rnd() * cells.length)];
      if (ch.room[k] < R) continue;
      const [x, z] = ch.pos(k), a0 = this.rnd() * 6.283;
      if (this.list.some((o) => Math.hypot(o.x - x, o.z - z) < (o.st.len + st.len) / 2 + 12)) continue;
      let best = 0, yaw = 0; for (let j = 0; j < 12; j++) { const a = a0 + (j / 12) * 6.283; if (!this.fits(st, x, z, a)) continue; const d = this.ray(st, x, z, a, 90); if (d > best + 8) { best = d; yaw = a; } }
      if (best < st.len * 1.6 + 6) continue;
      const slot = this.list.length, b: Boat = {
        st, x, z, y: this.world.waterAt(x, z), yaw, v: st.v * 0.6, vmax: st.v * (0.85 + this.rnd() * 0.3), rate: 0, want: 0, how: 'go', queue: false, aim: 0, stuck: 0, ghost: 0, think: this.rnd() * 0.3, trail: [], trailD: 0, ph: this.rnd() * 10, lean: 0,
        colour: new THREE.Color(st.liveries[Math.floor(this.rnd() * st.liveries.length)]), top: null!, horn: 5 + this.rnd() * 20, near: false, wander: 0, slot,
      };
      b.top = new Top(b);
      return b;
    }
    return null;
  }

  /** is there water for all of it here, and air over it? How much to spare (m), or -1 */
  private margin(st: BoatStock, x: number, z: number, yaw: number): number {
    const ch = this.chart!, n = Math.max(1, Math.ceil(st.len / 9)), s = Math.sin(yaw), c = Math.cos(yaw), need = st.wid / 2 + 0.9;
    let least = 1e3;
    for (let i = -n; i <= n; i++) {
      const d = (i / n) * (st.len / 2 - Math.min(0.6, st.wid * 0.3)), k = ch.cell(x + s * d, z + c * d);
      // (finer towards the ends, which are pointed)
      if (k < 0) return -1;
      const spare = ch.room[k] - (Math.abs(i) === n ? need * 0.75 : need);
      if (spare < 0 || ch.air[k] < st.air) return -1;
      least = Math.min(least, spare);
    }
    return least;
  }
  private fits(st: BoatStock, x: number, z: number, yaw: number) { return this.margin(st, x, z, yaw) >= 0; }
  /** how far it could go straight that way */
  private ray(st: BoatStock, x: number, z: number, yaw: number, far: number) { const s = Math.sin(yaw), c = Math.cos(yaw); let d = 0; while (d < far && this.fits(st, x + s * (d + 3), z + c * (d + 3), yaw)) d += 3; return d; }

  /** would it be into another boat, there? */
  private meets(b: Boat, x: number, z: number, yaw: number, when: number) {
    if (b.ghost > 0) return false;
    const s = Math.sin(yaw), c = Math.cos(yaw), h = b.st.len / 2;
    for (const o of this.list) {
      if (o === b || Math.abs(o.x - x) > 90 || Math.abs(o.z - z) > 90) continue;
      const os = Math.sin(o.yaw), oc = Math.cos(o.yaw), ox = o.x + os * o.v * when, oz = o.z + oc * o.v * when, r = (o.st.wid + b.st.wid) / 2 + Math.min(3, 0.6 + (o.st.len + b.st.len) * 0.04), oh = o.st.len / 2;
      for (const k of [1, 0, -1]) {
        const dx = x + s * h * k - ox, dz = z + c * h * k - oz, along = clamp(dx * os + dz * oc, -oh, oh);
        if (Math.hypot(dx - os * along, dz - oc * along) < r) return true;
      }
    }
    return false;
  }

  /** feel ahead: which way to turn, and how fast it dares go */
  private steer(b: Boat) {
    const st = b.st, reach = clamp(st.len * 1.6 + b.v * 5, 14, 90), R = Math.max(4, st.len * 1.15), step = Math.max(1.5, reach / 14), ch = this.chart!;
    // open water: an easy wander; otherwise straight on
    b.wander = clamp(b.wander + (this.rnd() - 0.5) * 0.35, -0.35, 0.35);
    const k0 = ch.cell(b.x, b.z), open = k0 >= 0 && ch.room[k0] > st.len + 20;
    let best = -1e9, turn = 0, ahead = 0; b.queue = false;
    for (const q of TRY) {
      let x = b.x, z = b.z, a = b.yaw, d = 0, spare = 1e3, boat = false;
      while (d < reach) {
        // (the turn eases off: nobody goes round and round)
        a += (d < reach * 0.6 ? q : 0) * (step / R); x += Math.sin(a) * step; z += Math.cos(a) * step;
        const m = this.margin(st, x, z, a);
        if (m < 0) break;
        if (this.meets(b, x, z, a, d / Math.max(1, b.v))) { boat = true; break; }
        spare = Math.min(spare, m); d += step;
      }
      const s = d / reach * 10 + Math.min(1, spare / (st.wid + 2)) * 2 - Math.abs(q) * 0.7 - Math.abs(q - (open ? b.wander : 0)) * 0.9 - (q > 0 ? 0.25 : 0) - (boat && q > 0 ? 0.8 : 0) - Math.abs(q - b.want) * 0.35;
      if (s > best) { best = s; turn = q; ahead = d; b.queue = boat; }
    }
    b.want = turn;
    return ahead / reach;
  }

  update(dt: number, ses: Session) {
    if (!this.list.length) return;
    this.t += dt; this.frame++;
    const P = ses.player, dyn = this.world.dynamic, ch = this.chart!;
    for (const b of this.list) {
      const st = b.st, L = st.len;
      b.think -= dt; b.ghost -= dt;
      const k0 = ch.cell(b.x, b.z), room = k0 < 0 ? 0 : ch.room[k0], spin = Math.min(0.5, 2.2 / L + 0.03);
      let v = b.v, rate = 0;
      if (b.how === 'go') {
        if (b.think <= 0) {
          b.think = 0.25 + (b.slot % 5) * 0.02;
          const f = this.steer(b);
          // (gently in narrow places)
          b.aim = Math.min(b.vmax, 1.8 + room * 0.22) * clamp(f * 1.25 - 0.1, 0, 1) * (1 - 0.35 * Math.abs(b.want));
          if (f < 0.3 && !b.queue && b.v < Math.max(0.8, b.vmax * 0.35)) {
            // nowhere to go: turn round where it is, or back out to where it can
            if (room > L / 2 + 0.8) this.about(b); else if (b.trail.length > 6) b.how = 'back'; else this.about(b);
          }
        }
        v += clamp(b.aim - v, -Math.max(0.5, b.vmax * 0.35) * dt, Math.max(0.25, b.vmax * 0.16) * dt);
        rate = (b.want * Math.max(v, 0.5)) / Math.max(4, L * 1.15);
      } else if (b.how === 'turn') {
        v = damp(v, 0, 1.2, dt);
        const e = wrapAngle(b.aim - b.yaw); rate = clamp(e * 0.8, -spin, spin);
        if (Math.abs(e) < 0.08) { b.how = 'go'; b.want = 0; b.aim = 0; b.think = 0; }
      } else {
        // astern, along the way it came
        v = damp(v, -Math.min(1.2, b.vmax * 0.6), 1, dt);
        const n = b.trail.length;
        if (n < 3 || (room > L / 2 + 0.8 && b.trailD > L)) { b.how = 'go'; this.about(b); v = 0; } else {
          const tx = b.trail[n - 3], tz = b.trail[n - 2], d = Math.hypot(tx - b.x, tz - b.z), go = Math.min(d, -v * dt);
          if (d < 0.05 || go >= d) { b.x = tx; b.z = tz; b.trail.length = n - 3; } else { b.x += ((tx - b.x) / d) * go; b.z += ((tz - b.z) / d) * go; }
          rate = clamp(wrapAngle(b.trail.length ? b.trail[b.trail.length - 1] - b.yaw : 0) * 2, -0.6, 0.6);
          b.trailD += go;
        }
      }
      b.rate = damp(b.rate, rate, L > 20 ? 1.2 : 2.5, dt);
      b.yaw = wrapAngle(b.yaw + b.rate * dt);
      if (b.how !== 'back') {
        const nx = b.x + Math.sin(b.yaw) * v * dt, nz = b.z + Math.cos(b.yaw) * v * dt;
        if (v === 0 || this.fits(st, nx, nz, b.yaw) || (b.how === 'turn' && v < 0.4)) { b.x = nx; b.z = nz; b.stuck = Math.max(0, b.stuck - dt * 0.5); } else { v *= 0.8; b.stuck += dt; }
        // (up against another in a narrow place too long: they squeeze by)
        if (b.how === 'go' && b.v < 0.25) b.stuck += dt;
        if (b.stuck > 4) { b.stuck = 0; if (b.queue) b.ghost = 14; else if (room > L / 2 + 0.8 || b.trail.length < 9) this.about(b); else b.how = 'back'; }
        const n = b.trail.length;
        if (!n || Math.hypot(b.trail[n - 3] - b.x, b.trail[n - 2] - b.z) > 1) { b.trail.push(b.x, b.z, b.yaw); if (b.trail.length > 480) b.trail.splice(0, 120); }
        b.trailD = 0;
      }
      b.v = v;
      const wy = this.world.waterAt(b.x, b.z);
      if (!isNaN(wy)) b.y = Math.abs(b.y - wy) > 3 ? wy : damp(b.y, wy + Math.sin(this.t * 0.9 + b.ph) * Math.min(0.06, st.roll), 3, dt);
      b.lean = damp(b.lean, st.heel ? st.heel * clamp(v / b.vmax, 0, 1) * (Math.sin(b.yaw + 0.8) > 0 ? 1 : -1) : -b.rate * Math.min(1, v * 0.12) * 0.5, 0.8, dt);
      const d = Math.hypot(b.x - P.pos.x, b.z - P.pos.z);
      if (d < L / 2 + 30) { b.top.set(); dyn.push(b.top); }
      this.noise(b, d - L / 2, ses, dt);
    }
    this.draw(ses);
  }

  /** turn to face the longest way out */
  private about(b: Boat) {
    let best = -1, aim = b.yaw + 3.14;
    for (let i = 0; i < 16; i++) { const a = b.yaw + 0.5 + (i / 16) * 5.3, d = this.ray(b.st, b.x, b.z, a, 80) - Math.abs(wrapAngle(a - b.yaw - Math.PI)) * 4; if (d > best) { best = d; aim = a; } }
    b.how = 'turn'; b.aim = aim; b.want = 0; b.trail.length = 0;
  }

  private noise(b: Boat, d: number, ses: Session, dt: number) {
    b.horn -= dt;
    const near = d < 14;
    _p.set(b.x, b.y + 1, b.z);
    if (near && !b.near && b.v > 6) ses.sfx('trainPass', _p, 0.7);
    b.near = near;
    if (b.horn <= 0 && d < 60 && b.st.len > 12 && b.v > 0.5) { b.horn = 45 + this.rnd() * 50; ses.sfx(b.st.len > 25 ? 'shipHorn' : 'boatHorn', _p, 0.7); }
  }

  private draw(ses: Session) {
    const view = this.view.look(ses.camera.cam), eye = ses.camera.cam.position;
    let wakes = 0;
    for (const e of this.stocks.values()) e.used = 0;
    for (const b of this.list) {
      const st = b.st, e = this.stocks.get(st.kind)!;
      if (Math.hypot(b.x - eye.x, b.z - eye.z) > 260 + st.len * 25 || !view.sees(b.x, b.y + 2, b.z, st.len * 0.9 + 3)) continue;
      const i = e.used++, quick = clamp((Math.abs(b.v) - 5) / 6, 0, 1), roll = Math.sin(this.t * 0.75 + b.ph) * st.roll + b.lean;
      _q.setFromEuler(_e.set(Math.sin(this.t * 0.6 + b.ph * 2) * st.roll * 0.5 - quick * 0.07, b.yaw, roll));
      _m.compose(_p.set(b.x, b.y, b.z), _q, _s.set(1, 1, 1));
      e.body.setMatrixAt(i, _m); e.body.setColorAt(i, b.colour); e.glass?.setMatrixAt(i, _m);
      if (e.work && st.work) {
        const [x, y, z] = st.work.at, go = clamp(b.v / b.vmax, -1, 1), w = this.t * (st.work.how === 'wheel' ? 2.2 : 3.2) + b.ph;
        for (const s of [1, -1]) {
          if (st.work.how === 'wheel') _w.makeRotationX(w * go);
          else if (st.work.how === 'oars') _w.makeRotationFromEuler(_e.set(0, Math.sin(w) * 0.55 * s * go, (Math.cos(w) * 0.13 + 0.05) * s)).scale(_s.set(s, 1, 1));
          else _w.makeRotationFromEuler(_e.set(0, Math.cos(w * 0.8) * 0.45 * go, Math.sin(w * 0.8) * 0.42 * Math.abs(go)));
          e.work.setMatrixAt(i * 2 + (s > 0 ? 0 : 1), s > 0 || st.work.how === 'oars' ? _w.setPosition(x * s, y, z).premultiply(_m) : _w.makeScale(0, 0, 0));
        }
      }
      // the wake: a vee off the bow and churned water astern, as long as it's quick
      if (this.wake && b.v > 0.5) { const k = clamp(b.v / 5, 0.25, 1.6); _q.setFromAxisAngle(_p.set(0, 1, 0), b.yaw); this.wake.setMatrixAt(wakes++, _w.compose(_p.set(b.x + Math.sin(b.yaw) * st.len * 0.4, b.y + 0.06, b.z + Math.cos(b.yaw) * st.len * 0.4), _q, _s.set(st.wid * (0.8 + k * 0.35), 1, st.len * 0.9 + k * 9))); }
    }
    for (const e of this.stocks.values()) for (const m of e.meshes) { m.count = m === e.work ? e.used * 2 : e.used; m.visible = e.used > 0; uploadUsed(m); }
    if (this.wake) { this.wake.count = wakes; this.wake.visible = wakes > 0; uploadUsed(this.wake); }
  }
}

/** flat dashes of foam in a vee, a metre wide at the front and running back a metre: stretched to fit each boat */
function wakeShape() {
  const p: number[] = [], quad = (a: number[], b: number[], c: number[], d: number[]) => { for (const [x, z] of [a, c, b, a, d, c]) p.push(x, 0, z); };
  const n = 5;
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
    const a = i / n, b = (i + 0.72 - i * 0.07) / n, w = 0.09 * (1 - a * 0.75), xa = 0.42 + a * 0.75, xb = 0.42 + b * 0.75;
    const q = [[s * xa, -a], [s * (xa - w), -a - 0.02], [s * (xb - w * 0.6), -b], [s * xb, -b + 0.015]];
    if (s > 0) quad(q[0], q[1], q[2], q[3]); else quad(q[3], q[2], q[1], q[0]);
  }
  // and the churn behind it, in curls each smaller than the last
  for (let i = 0; i < 4; i++) {
    const a = 0.95 + i * 0.12, w = 0.36 - i * 0.07, h = 0.022 - i * 0.003;
    for (const e of [-1, 1]) { const q = [[0, -a], [e * w * 0.55, -a - 0.014], [e * w, -a - 0.05]]; for (let k = 0; k < 2; k++) quad(q[k], q[k + 1], [q[k + 1][0], q[k + 1][1] - h * (k ? 0.25 : 0.8)], [q[k][0], q[k][1] - h * (k ? 0.8 : 1)]); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
  return g;
}
