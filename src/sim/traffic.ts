import { cast } from '../render/castshadow';
import { uploadUsed } from '../render/instdirty';
import * as THREE from 'three';
import type { RidingPaint } from '../world/streetpaint';
import { View } from '../render/view';
import { mulberry32 } from '../core/math';
import type { MapData, Road } from '../geo/mapdata';
import { drivesOnLeft } from '../geo/project';
import { regionAt, type Region } from '../geo/region';
import type { Elevation } from '../world/bridges';
import type { Surface, World } from '../world/collision';
import type { Actor, Session } from '../game/session';
import type { DensityMap } from './density';
import { vehicleMaterials, vehicleTypes, VehicleType } from './meshes';
import { Signals } from './signals';
import type { TrainSpot } from './trains';
import { type Net, buildNet, crossings, shapeTurn, SPEED, type Junction, type Lane as NetLane, type Path as NetPath, type Turn as NetTurn } from './lanes';

// Cars on the streets laid out in lanes.ts. Each knows the next few stretches of its way, and drives
// by what it can see along them: the car in front (however many corners off), the bend coming up,
// the lights, who else is going through the junction and who goes first, whether there's room on
// the far side, people in the road, and — the important part — a skater cutting across, for
// whom it stands on the brakes with a screech. Only cars near the player are simulated; ones that
// fall behind are recycled ahead, at the density the neighbourhood suggests.

type Lane = NetLane<Car>;
type Path = NetPath<Car>;
type Turn = NetTurn<Car>;

/** following (the intelligent driver model): pull away, slow down (m/s²), time and room kept to the one ahead */
const PULL = 2.4, EASE = 2.6, HEADWAY = 1.15, ROOM = 2;
/** as hard as it gets, for a skater */
const SLAM = 13;

class CarTop implements Surface {
  minX = 0; maxX = 0; minZ = 0; maxZ = 0;
  deck = true;
  name = 'car roof';
  x = 0; z = 0; y = 0; c = 1; s = 0;
  constructor(public car: Car) {}
  get pose() { return this.car; }
  set(x: number, y: number, z: number, yaw: number) {
    const t = this.car.type;
    this.x = x; this.y = y; this.z = z; this.c = Math.cos(yaw); this.s = Math.sin(yaw);
    const r = t.len / 2 + 0.1;
    this.minX = x - r; this.maxX = x + r; this.minZ = z - r; this.maxZ = z + r;
  }
  height(x: number, z: number) {
    if (x < this.minX || x > this.maxX || z < this.minZ || z > this.maxZ) return -Infinity;
    const t = this.car.type, dx = x - this.x, dz = z - this.z;
    const u = dx * this.s + dz * this.c, v = dx * this.c - dz * this.s;
    if (Math.abs(u) > t.len / 2 || Math.abs(v) > t.wid / 2) return -Infinity;
    return this.y + (u >= t.cab[0] && u <= t.cab[1] ? t.roof : t.hood);
  }
}

/** where a car's nose or tail is */
interface Spot { x: number; y: number; z: number; hx: number; hz: number }

class Car {
  path!: Path;
  s = 0;
  /** where it's going: turns and lanes by turns */
  route: Path[] = [];
  /** where its back end still is */
  prev: Path | null = null;
  v = 0; acc = 0;
  temper = 1;
  /** sideways of its line, how fast it's moving over, and where it wants to be */
  off = 0; offV = 0; aim = 0; aimT = 0;
  /** the turn it's been let into, when it got to the junction, how long it's stood there */
  via: Turn | null = null;
  since = 0; wait = 0;
  laneCd = 0;
  /** -1 left, 1 right */
  blink = 0; blinkT = 0;
  brake = false;
  braking = 0;
  screeched = false;
  hornCd = 0;
  stopT = 0;
  closeCd = 0;
  /** stood behind the skater */
  heldT = 0;
  /** somebody in the road ahead: how far, how fast they're going the same way; and how long it's waited for them */
  folk = Infinity; folkV = 0; folkT = 0;
  /** likewise a train across the road, or going down it */
  rail = Infinity; railV = 0;
  active = false;
  // pose
  x = 0; y = 0; z = 0; yaw = 0; pitch = 0;
  /** on its springs: nose up or down, over to one side, and how fast each is going */
  nose = 0; noseV = 0; roll = 0; rollV = 0; wasYaw = NaN;
  top: CarTop;
  colour = new THREE.Color();
  constructor(public type: VehicleType, public slot: number) { this.top = new CarTop(this); }
  // (as drawn: the same thing)
  get vx() { return this.x; }
  get vy() { return this.y; }
  get vz() { return this.z; }
  get vyaw() { return this.yaw; }
}

const tmpM = new THREE.Matrix4(), tmpM2 = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpP = new THREE.Vector3(), tmpS = new THREE.Vector3(1, 1, 1);
const UPV = new THREE.Vector3(0, 1, 0), XAX = new THREE.Vector3(1, 0, 0), tmpQ2 = new THREE.Quaternion();
const tmpV = new THREE.Vector3();
const BRAKE = new THREE.Color(0xff1a30), AMBER = new THREE.Color(0xffa51a);
/** wide enough for a bus */
const roomy = (L: Lane) => L.wid >= 2.7 && /^(motorway|trunk|primary|secondary|tertiary)$/.test(L.road.cls);
const spotA: Spot = { x: 0, y: 0, z: 0, hx: 0, hz: 1 }, spotB: Spot = { x: 0, y: 0, z: 0, hx: 0, hz: 1 };

const way: Spot[] = Array.from({ length: 48 }, () => ({ x: 0, y: 0, z: 0, hx: 0, hz: 1 }));

/** somebody on foot or on skates who isn't the player */
export interface Folk { x: number; y: number; z: number; /** which way and how fast */ yaw: number; v: number }
/** (how far the one in front is and its speed: handed back here rather than in a fresh pair for every car, every frame) */
const AHEAD = new Float64Array(2);

export class Traffic implements Actor {
  /** seeded from the location, so everyone gets the same street life */
  private rnd: () => number;
  readonly group = new THREE.Group();
  lanes: Lane[] = [];
  junctions: Junction<Car>[] = [];
  cars: Car[] = [];
  private meshes: { paint: THREE.InstancedMesh; fixed: THREE.InstancedMesh; type: VehicleType; used: number }[] = [];
  private lamps: THREE.InstancedMesh;
  private target = 0;
  private recount = 0;
  private now = 0;
  private frame = 0;
  /** lanes about the player that see traffic, and how much */
  private near: Lane[] = []; private nearW: number[] = []; private nearTot = 0;
  /** who else is about on the ground (they have cars stop for them) */
  folk: ((x: number, z: number, r: number, out: Folk[]) => void) | null = null;
  private about: Folk[] = [];
  /** the trains near the player, and the track just ahead of them */
  trains: (() => readonly TrainSpot[]) | null = null;
  radius = 240;
  readonly left: boolean;
  signals!: Signals;
  /** what had to be done to the map's streets (for tests) */
  net: { turns: number; mended: number; moved: number; doubled: number; holes: [number, number][] };

  static leftIn(md: MapData) { return drivesOnLeft({ lat: md.proj.lat0, lon: md.proj.lon0 }); }
  /** the streets as lanes to drive on, for the constructor (made a street at a time) */
  static net(md: MapData, world: World, el: Elevation) { return buildNet<Car>(md, world, el, Traffic.leftIn(md)); }

  constructor(private md: MapData, private world: World, _el: Elevation, private dens: DensityMap, public max = 90, seed = 1, region: Region = regionAt(md.proj.lat0, md.proj.lon0), built: Net<Car>) {
    this.rnd = mulberry32(seed);
    this.left = Traffic.leftIn(md);
    this.group.name = 'traffic';
    const { lanes, junctions, ...net } = built;
    this.lanes = lanes; this.junctions = junctions; this.net = net;
    this.buildSignals(seed);
    const types = vehicleTypes();
    const mats = vehicleMaterials();
    // fleet mix from the region (kei cars in Japan, tuk-tuks in Delhi, pickups in Texas), with
    // more taxis the busier the streets
    const urban = Math.min(1, dens.urban / 2);
    const busRoads = this.lanes.some((l) => /^(primary|secondary|trunk)$/.test(l.road.cls));
    const shareOf = (id: string) => {
      const f = region.fleet[id] ?? 0;
      return id === 'taxi' || id === 'cab' ? f * (0.6 + urban * 0.8) : id === 'bus' && !busRoads ? 0 : f;
    };
    const total = types.reduce((s, t) => s + shareOf(t.id), 0) || 1;
    // local colours: the region's paint for ordinary cars, its taxi and bus liveries
    const paletteOf = (t: VehicleType) => t.id === 'taxi' || t.id === 'cab' ? region.taxiPaint : t.id === 'bus' ? region.busPaint
      : t.id === 'van' && region.vanPaint ? region.vanPaint
      : t.id === 'tuktuk' || t.id === 'scooter' ? t.palette : t.id === 'hatch' || t.id === 'kei' ? [...region.carPaint, ...t.palette.slice(0, 3)] : region.carPaint;
    let slot = 0;
    for (const t of types) {
      const share = shareOf(t.id) / total;
      if (share <= 0) continue;
      const n = Math.max(1, Math.round(max * share));
      const paint = new THREE.InstancedMesh(t.paint, mats.paint, n), fixed = new THREE.InstancedMesh(t.fixed, mats.fixed, n);
      paint.count = fixed.count = 0;
      paint.frustumCulled = fixed.frustumCulled = false;
      const m = { paint, fixed, type: t, used: 0 };
      this.meshes.push(m);
      this.group.add(paint, fixed);
      for (let i = 0; i < n; i++) {
        const c = new Car(t, i);
        const pal = paletteOf(t);
        c.colour.setHex(pal[Math.floor(this.rnd() * pal.length)]);
        paint.setColorAt(i, c.colour);
        this.cars.push(c);
      }
      slot++;
    }
    for (const m of this.meshes) if (m.paint.instanceColor) m.paint.instanceColor.needsUpdate = true;
    // brake lights and indicators, only as many as are lit
    this.lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.36, 0.17, 0.05), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), this.cars.length * 4);
    this.lamps.count = 0; this.lamps.frustumCulled = false;
    this.lamps.setColorAt(0, BRAKE);
    this.group.add(this.lamps);
  }

  // ---- traffic lights ------------------------------------------------------------

  private buildSignals(seed: number) {
    // junctions here count arms: a way passing through a node brings two, one ending there brings one
    const arms = new Map<number, number>();
    const drivable = this.md.roads.filter((r) => r.car && SPEED[r.cls] !== undefined && r.pts.length >= 4);
    for (const r of drivable) r.nodes.forEach((n, i) => { if (n) arms.set(n, (arms.get(n) ?? 0) + (i === 0 || i === r.nodes.length - 1 ? 1 : 2)); });
    const pos = new Map<number, [number, number]>(), roadsAt = new Map<number, Road[]>();
    for (const r of drivable) {
      r.nodes.forEach((n, i) => {
        if (!n || (arms.get(n) ?? 0) < 3) return;
        pos.set(n, [r.pts[i * 2], r.pts[i * 2 + 1]]);
        let l = roadsAt.get(n); if (!l) roadsAt.set(n, l = []); if (!l.includes(r)) l.push(r);
      });
    }
    this.signals = new Signals(this.md, pos, roadsAt, seed ^ 0x7a3c11);
    this.group.add(this.signals.group);
    const lit = this.junctions.map((j) => (j.arms > 2 ? this.signals.guard(j.nodes) : null)), of = new Map(this.junctions.map((j, i) => [j, lit[i]]));
    // (a short way between two halves of one big crossing has no lights of its own: whoever's in clears it)
    const inside = new Set<Lane>();
    for (const j of this.junctions) { const c = of.get(j); if (c) for (const l of j.into) for (const t of l.turns) if (t.to.len < 32 && t.to.into && t.to.into !== j && of.get(t.to.into) === c) inside.add(t.to); }
    for (const L of this.lanes) {
      const c = L.into && of.get(L.into);
      if (!c || inside.has(L)) continue;
      const n = L.p.length, hx = L.p[n - 3] - L.p[n - 6], hz = L.p[n - 1] - L.p[n - 4], hl = Math.hypot(hx, hz) || 1;
      L.stop = this.signals.stopFor(c, hx / hl, hz / hl);
    }
    // heads only for lanes on the ground (no lights on flyovers)
    this.signals.buildHeads(this.world, this.lanes.filter((L) => L.stop && !L.deck).map((L) => ({ road: L.road, endNode: L.into!.id, p: L.p, off: L.off, stop: L.stop, left: this.left })));
  }

  // ---- finding the way -------------------------------------------------------------

  /** a point on a car's way, `d` ahead of its middle (or behind) */
  private along(c: Car, d: number, out: Spot, off = c.off) {
    let P = c.path, s = c.s + d;
    if (s < 0 && c.prev) { P = c.prev; s = Math.max(0, s + P.len); }
    for (let i = 0; s > P.len && i < c.route.length; i++) { s -= P.len; P = c.route[i]; }
    const { p, cum } = P, n = cum.length;
    let i = 0;
    if (n > 8) { let lo = 0, hi = n - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (cum[m] <= s) lo = m; else hi = m - 1; } i = lo; } else while (i < n - 2 && cum[i + 1] < s) i++;
    const l = cum[i + 1] - cum[i] || 1, t = (s - cum[i]) / l, j = i * 3;
    const hx = (p[j + 3] - p[j]) / l, hz = (p[j + 5] - p[j + 2]) / l;
    // (past the end of what it knows, straight on)
    out.x = p[j] + hx * t * l - hz * off; out.z = p[j + 2] + hz * t * l + hx * off;
    out.hx = hx; out.hz = hz;
    out.y = P.deck ? p[j + 1] + (p[j + 4] - p[j + 1]) * Math.min(1, Math.max(0, t)) : NaN;
    return out;
  }

  private pose(c: Car) {
    // its axles are on the line, the rest of it goes where they take it
    const r = c.type.len * 0.3, f = this.along(c, r, spotA), b = this.along(c, -r, spotB);
    const fy = f.y === f.y ? f.y : this.world.terrainAt(f.x, f.z), by = b.y === b.y ? b.y : this.world.terrainAt(b.x, b.z);
    const dx = f.x - b.x, dz = f.z - b.z, d = Math.hypot(dx, dz);
    c.x = (f.x + b.x) / 2; c.z = (f.z + b.z) / 2;
    c.y = f.y === f.y || b.y === b.y ? (fy + by) / 2 : Math.max((fy + by) / 2, this.world.terrainAt(c.x, c.z));
    if (d > 0.05) { c.yaw = Math.atan2(dx, dz) - Math.atan2(c.offV, Math.max(c.v, 2.5)); c.pitch = Math.atan2(fy - by, d); }
  }

  private pickTurn(L: Lane, type: VehicleType): Turn | null {
    if (!L.turns.length) return null;
    // mostly straight on and along the bigger streets, never up a dead end if there's a choice; nothing long up an alley
    let tot = 0;
    const w = L.turns.map((t) => {
      const a = Math.abs(t.angle), o = t.to;
      const k = (a < 0.5 ? 3 : 1) * (o.road.cls === L.road.cls ? 1.5 : o.rank > L.rank ? 1.2 : 1) * (o.road.cls === 'service' ? 0.3 : 1) * (o.good ? 1 : 0.001) * (type.len > 8 && !roomy(o) ? 0.002 : 1) * (t.main ? 1.4 : 1);
      tot += k; return k;
    });
    let r = this.rnd() * tot;
    for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return L.turns[i]; }
    return L.turns[0];
  }

  /** know the way far enough ahead */
  private plan(c: Car) {
    let d = c.path.len - c.s;
    for (const p of c.route) d += p.len;
    let last = c.route.length ? c.route[c.route.length - 1] : c.path;
    if (last.isTurn) { last = (last as Turn).to; c.route.push(last); d += last.len; }
    while ((d < 75 || c.route.length < 2) && c.route.length < 10) {
      let t = this.pickTurn(last as Lane, c.type);
      if (!t) break;
      shapeTurn(t, this.world);
      // (something standing in that one: another, if there is)
      for (let k = 0; k < 3 && t.blocked && (last as Lane).turns.length > 1; k++) shapeTurn(t = this.pickTurn(last as Lane, c.type)!, this.world);
      c.route.push(t, t.to);
      last = t.to; d += t.len + t.to.len;
    }
  }

  // ---- spawning ----------------------------------------------------------------

  private place(c: Car, L: Lane, s: number) {
    if (c.active) this.remove(c);
    c.path = L; c.s = s; c.prev = null; c.route.length = 0; c.active = true;
    c.temper = 0.85 + this.rnd() * 0.25;
    c.off = c.offV = c.aim = c.aimT = c.wait = c.since = c.braking = c.stopT = c.heldT = c.folkT = c.acc = c.blinkT = 0; c.folk = c.rail = Infinity;
    c.screeched = c.brake = false; c.via = null; c.laneCd = 3 + this.rnd() * 6;
    L.cars.push(c); L.cars.sort((a, b) => a.s - b.s);
    this.plan(c);
    // (no faster than it can stop behind whoever's in front)
    c.v = 0;
    this.leader(c);
    c.v = Math.min(L.speed * (0.6 + this.rnd() * 0.3), this.allowed(c, L.speed), Math.sqrt(2 * EASE * Math.max(0, AHEAD[0] - ROOM * 2)));
    this.pose(c);
  }

  private remove(c: Car) {
    const i = c.path.cars.indexOf(c);
    if (i >= 0) c.path.cars.splice(i, 1);
    this.leave(c);
    c.active = false;
  }

  private leave(c: Car) {
    if (!c.via) return;
    const u = c.via.j.users, i = u.indexOf(c);
    if (i >= 0) u.splice(i, 1);
    c.via = null;
  }

  /** the lanes in range and how many cars they'd have between them */
  private survey(px: number, pz: number) {
    this.near.length = this.nearW.length = 0; this.nearTot = 0;
    let n = 0;
    for (const L of this.lanes) {
      if (!L.good || L.len < 8) continue;
      const d = Math.hypot(L.mx - px, L.mz - pz);
      if (d > this.radius + L.len / 2) continue;
      const k = L.len * L.rho * this.dens.cars(L.mx, L.mz);
      this.near.push(L); this.nearW.push(k); this.nearTot += k;
      if (d < this.radius) n += k;
    }
    return Math.min(this.max, Math.round(n));
  }

  /** a lane point within range of the player, weighted by expected traffic, clear of other cars */
  private spawnSpot(c: Car, px: number, pz: number, minD: number, maxD: number, fx: number, fz: number): [Lane, number] | null {
    for (let tries = 0; tries < 14 && this.nearTot > 0; tries++) {
      let r = this.rnd() * this.nearTot, L = this.near[0];
      for (let i = 0; i < this.near.length; i++) { r -= this.nearW[i]; if (r <= 0) { L = this.near[i]; break; } }
      if (c.type.len > 8 && !roomy(L)) continue;
      const s = 3 + this.rnd() * Math.max(0, L.len - 6);
      let i = 0; while (i < L.cum.length - 2 && L.cum[i + 1] < s) i++;
      const u = (s - L.cum[i]) / (L.cum[i + 1] - L.cum[i] || 1), x = L.p[i * 3] + (L.p[i * 3 + 3] - L.p[i * 3]) * u, z = L.p[i * 3 + 2] + (L.p[i * 3 + 5] - L.p[i * 3 + 2]) * u;
      const d = Math.hypot(x - px, z - pz);
      if (d < minD || d > maxD) continue;
      // out of sight: not right in front of the camera
      if (minD > 0 && (x - px) * fx + (z - pz) * fz > 0 && d < maxD * 0.7 && tries < 10) continue;
      if (this.cars.some((o) => o.active && (o.x - x) ** 2 + (o.z - z) ** 2 < (7 + (o.type.len + c.type.len) / 2) ** 2)) continue;
      return [L, s];
    }
    return null;
  }

  // ---- driving -----------------------------------------------------------------

  /** the most the road allows here, with the bends ahead in mind */
  private allowed(c: Car, top: number) {
    const L = c.path, cum = L.cum;
    let i = 0; while (i < cum.length - 2 && cum[i + 1] < c.s) i++;
    let v = Math.min(top, Math.sqrt(L.lim[i + 1] ** 2 + 2 * EASE * Math.max(0, cum[i + 1] - c.s)));
    if (L.isTurn) v = Math.min(v, Math.max(L.lim[i], L.lim[i + 1]));
    let d = L.len - c.s;
    const look = (c.v * c.v) / (2 * EASE) + 12;
    for (const P of c.route) { if (d > look) break; v = Math.min(v, Math.sqrt(P.lim[0] ** 2 + 2 * EASE * d)); d += P.len; }
    return v;
  }

  /** what to do about something `gap` ahead going at `u` */
  private follow(v: number, gap: number, u: number, top: number) {
    const want = ROOM + Math.max(0, v * HEADWAY + (v * (v - u)) / (2 * Math.sqrt(PULL * EASE))), g = Math.max(0.15, gap);
    return PULL * (1 - (v / Math.max(top, 0.5)) ** 4 - (want / g) ** 2);
  }

  /** one that may be in front, `g` ahead (middle to middle) */
  private see(c: Car, g: number, o: Car) { g -= (c.type.len + o.type.len) / 2; if (g < AHEAD[0]) { AHEAD[0] = g; AHEAD[1] = o.v; } }
  /** those turning off the other way out of the same lane are in front till they've gone */
  private fork(c: Car, t: Turn, before: number) {
    if (t.from.turns.length < 2) return;
    for (const q of t.from.turns) if (q !== t && q.cars.length) {
      const z = crossings(t, this.world).get(q), zo = q.conf?.get(t) ?? crossings(q, this.world).get(t);
      if (z) for (const o of q.cars) { const at = before + o.s; if (at > (before ? 0 : c.s) + 0.01 && o.s - o.type.len / 2 < (zo?.[1] ?? 0) * 0.8 && (before || o.s > c.s)) this.see(c, before ? at : o.s - c.s, o); }
    }
  }
  /** the one in front along the way it's going, into AHEAD: bumper to bumper, and its speed */
  private leader(c: Car) {
    const L = c.path; AHEAD[0] = Infinity; AHEAD[1] = 0;
    const i = L.cars.indexOf(c);
    if (i >= 0 && i < L.cars.length - 1) { const o = L.cars[i + 1]; this.see(c, o.s - c.s, o); }
    if (L.isTurn) this.fork(c, L as Turn, 0);
    let d = L.len - c.s;
    if (i < 0 || i === L.cars.length - 1) for (const P of c.route) {
      if (d > 80) break;
      if (P.isTurn) this.fork(c, P as Turn, d);
      const o = P.cars[0];
      if (o) { this.see(c, d + o.s, o); break; }
      if (AHEAD[0] < d) break;
      d += P.len;
    }
    // and those coming into the same lane from somewhere else, once they're nearer to it
    const t = c.via;
    if (t && c.path !== t.to) {
      const mine = c.path === t ? t.len - c.s : c.path.len - c.s + t.len;
      for (const o of t.j.users) {
        const q = o.via!;
        if (o === c || q === t || q.to !== t.to || q.from === t.from || o.path === q.to) continue;
        const his = o.path === q ? q.len - o.s : o.path.len - o.s + q.len;
        if (his < mine - 0.01 && (o.path === q || c.path !== t)) this.see(c, mine - his, o);
      }
    }
  }

  /** may it go through (all the lights and manners there are), `front` metres short of the line */
  private mayGo(c: Car, L: Lane, t: Turn, front: number): boolean {
    const j = t.j;
    if (L.stop) {
      const st = this.signals.light(L.stop.ctrl, L.stop.phase), need = (c.v * c.v) / (2 * Math.max(0.3, front));
      if (st === 'r' ? need < 7 : st === 'a' && need < 3.5) return false;
    }
    if (j.arms > 2) {
      const conf = crossings(t, this.world);
      // whoever's in there already
      for (const u of j.users) {
        if (u === c) continue;
        const q = u.via!;
        if (q.from === L || !conf.has(q)) continue;
        const z = crossings(q, this.world).get(t);
        if (!z) continue;
        const at = u.path === q ? u.s : u.path === q.to ? q.len + u.s : -1;
        if (at >= 0 && at - u.type.len / 2 > z[1] + 0.3) continue;
        // (going the same way and well into it: just follow)
        if (q.to === t.to && at > q.len * 0.6 && u.v > 1) continue;
        if (c.wait > 25 && u.stopT > 12) continue;
        return false;
      }
      // whoever goes first (with a limit to politeness)
      if (c.wait < 7) {
        const mine = this.claim(L, t);
        for (const M of j.into) {
          const o = M.cars.length ? M.cars[M.cars.length - 1] : null;
          if (M === L || !o || !o.route.length || o.via) continue;
          const q = o.route[0] as Turn, z = q.isTurn ? conf.get(q) : undefined;
          if (!z || (M.stop && this.signals.light(M.stop.ctrl, M.stop.phase) !== 'g')) continue;
          const d = M.len - o.s, his = this.claim(M, q);
          if (his === mine) { if (o.since && c.since && (o.since < c.since || (o.since === c.since && o.slot < c.slot)) && d < 9 && o.wait < 7) return false; continue; }
          if (his < mine || (o.v < 0.4 && o.wait > 2)) continue;
          // room to get across before he's here?
          const clear = (front + z[1] + c.type.len) / Math.max(3.5, (c.v + 7) / 2);
          if (d / Math.max(o.v, 2.5) < clear + 0.8) return false;
        }
      }
    }
    // no stopping in the middle: somewhere to go on the other side
    if (c.wait < 20 && j.arms > 2) {
      const o = t.to.cars[0];
      let room = o ? o.s - o.type.len / 2 + Math.min(12, o.v * 1.5) : Infinity;
      if (room < Infinity) for (const u of j.users) if (u !== c && u.via!.to === t.to && u.path !== t.to) room -= u.type.len + ROOM;
      if (room < c.type.len + 1) return false;
    }
    return true;
  }

  /** how good a claim a turn has to go first */
  private claim(L: Lane, t: Turn) {
    const cross = this.left ? t.angle > 0.6 : t.angle < -0.6;
    // under a green light only turning across the others counts; elsewhere the bigger road, and those staying on it
    return (L.stop ? 0 : L.rank * 2 + (t.main ? 1 : 0)) - (cross ? 0.5 : 0) - (t.uturn ? 1 : 0);
  }

  /** how far along its way somebody at (x, z) would be met, within `half` of it (Infinity: not in the way) */
  private meet(c: Car, x: number, z: number, reach: number, half: number) {
    const from = c.type.len * 0.3;
    for (let d = from; d < reach; d += 1.8) {
      const q = this.along(c, d, spotA, c.off + (c.aim - c.off) * Math.min(1, d / 5)), rx = x - q.x, rz = z - q.z, a = rx * q.hx + rz * q.hz;
      if (a > -1 && a <= 1.8 && Math.abs(rx * q.hz - rz * q.hx) < half) return d + a;
    }
    return Infinity;
  }

  /** move over a lane if it's quicker there */
  private overtake(c: Car, L: Lane, gap: number, u: number) {
    if (c.laneCd > 0 || c.via || c.s < 10 || L.len - c.s < 35 || Math.abs(c.off) > 0.3 || c.v < 1.5) return;
    if (!(gap < 28 && u < L.speed * c.temper * 0.72)) return;
    for (const N of [L.left, L.right]) {
      if (!N || !N.good) continue;
      const s = (c.s / L.len) * N.len;
      if (!N.cars.every((o) => { const d = o.s - s, r = (o.type.len + c.type.len) / 2; return d > 0 ? d - r > Math.max(7, gap + 6) || (d - r > 9 && o.v > u + 2) : -d - r > 5 + Math.max(0, o.v - c.v) * 2.5; })) continue;
      L.cars.splice(L.cars.indexOf(c), 1);
      c.blink = N === L.left ? -1 : 1; c.blinkT = 2.6;
      c.path = N; c.s = s; c.prev = null; c.route.length = 0; c.off += L.off - N.off; c.laneCd = 7 + this.rnd() * 8;
      N.cars.push(c); N.cars.sort((a, b) => a.s - b.s);
      this.plan(c);
      return;
    }
    c.laneCd = 1 + this.rnd();
  }

  /** a way round somebody stood in the road: how far to move over, or null */
  private around(c: Car, L: Lane, x: number, z: number) {
    const lat = (x - c.x) * -Math.cos(c.yaw) + (z - c.z) * Math.sin(c.yaw) + c.off, w = c.type.wid / 2 + 1.35;
    for (const aim of [lat - w, lat + w].sort((a, b) => Math.abs(a) - Math.abs(b))) {
      if (Math.abs(L.off + aim) > L.half - c.type.wid / 2 + 0.3) continue;
      // out into the other side only when nobody's coming, nor into a lane somebody's in
      const N = aim < 0 ? L.left : L.right, over = Math.abs(aim) > L.wid * 0.35, wrong = over && !N && (this.left ? aim > 0 : aim < 0) ? L.against : null;
      if (over && [N, wrong].some((M) => M?.cars.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < (M === wrong ? 32 : 13)))) continue;
      return aim;
    }
    return null;
  }

  update(dt: number, ses: Session) {
    const P = ses.player, px = P.pos.x, pz = P.pos.z;
    this.now += dt; this.frame++;
    this.signals.update(dt);
    const camF = ses.camera.basis();
    this.recount -= dt;
    if (this.recount <= 0) { this.recount = 2; this.target = this.survey(px, pz); }
    this.ready();
    // keep the right number of cars around the player
    let active = 0;
    for (const c of this.cars) if (c.active) active++;
    const first = active === 0;
    if (first) this.target = this.survey(px, pz);
    for (const c of this.cars) {
      if (active >= this.target) break;
      if (c.active) continue;
      const spot = this.spawnSpot(c, px, pz, first ? 15 : 90, this.radius, camF.fx, camF.fz);
      if (!spot) { if (c.type.len > 8) continue; break; }
      this.place(c, spot[0], spot[1]);
      active++;
    }
    if (active > this.target + 4) {
      // thin out: drop far cars that are out of view
      for (const c of this.cars) if (c.active && Math.hypot(c.x - px, c.z - pz) > this.radius * 0.8 && active > this.target) { this.remove(c); active--; }
    }
    // people within reach of a car near enough to be seen stopping for them
    if (this.folk && this.frame % 5 === 0) { this.about.length = 0; this.folk(px, pz, 90, this.about); }

    const rails = this.trains?.() ?? [];

    const dyn = this.world.dynamic;
    dyn.length = 0;

    const U = this.U; U.px = px; U.pz = pz; U.fx = camF.fx; U.fz = camF.fz; this.rails = rails;
    for (let i = 0; i < this.cars.length; i++) if (this.cars[i].active) this.drive(this.cars[i], dt, ses);

    this.draw(ses);
  }

  private U = { px: 0.5, pz: 0.5, fx: 0.5, fz: 0.5 };
  /** which turns get in each other's way, worked out for the junctions round here a turn at a time, so it isn't all to do as the first car gets to one */
  private readied = 0;
  private ready() {
    for (let k = 0; k < 12 && this.near.length; k++) {
      const L = this.near[this.readied = (this.readied + 1) % this.near.length];
      for (const t of L.turns) if (!t.conf) { crossings(t, this.world); return; }
    }
  }
  private rails: ReturnType<NonNullable<Traffic['trains']>> = [];
  /** a moment of one car's driving */
  private drive(c: Car, dt: number, ses: Session) {
    const P = ses.player, U = this.U, px = U.px, pz = U.pz, rails = this.rails, dyn = this.world.dynamic;
    const dist = Math.hypot(c.x - px, c.z - pz);
    if (dist > this.radius + 40) { this.recycle(c, px, pz, U.fx, U.fz); return; }
    c.hornCd -= dt; c.closeCd -= dt; c.laneCd -= dt; c.blinkT -= dt;
    const L = c.path, lane = L.isTurn ? null : (L as Lane), half = c.type.len / 2, remain = L.len - c.s;
    const top = (lane ?? (L as Turn).to).speed * c.temper * this.dens.cars(c.x, c.z) ** 0.15;
    let vt = this.allowed(c, top);
    if (Math.abs(c.aim) > 0.1) vt = Math.min(vt, 3.5);
    let a = c.v > vt ? -Math.min(4.5, 1 + (c.v - vt) * 2.2) : PULL * (1 - (c.v / Math.max(vt, 0.5)) ** 4);
    // the car ahead
    this.leader(c); const gap = AHEAD[0], u = AHEAD[1];
    if (gap < 90) a = Math.min(a, this.follow(c.v, gap, u, vt));
    if (lane && (lane.left || lane.right)) this.overtake(c, lane, gap, u);
    // the junction: let in, or wait at the line
    if (c.path === L && lane && lane.into) {
      const t = (c.route[0] as Turn | undefined) ?? null, front = remain - half;
      if (remain < 14 && !c.since) c.since = this.now;
      if (t && c.via === t && lane.stop && front > 0.5) {
        // (changed while it was still on its way)
        const st = this.signals.light(lane.stop.ctrl, lane.stop.phase);
        if (st !== 'g' && (c.v * c.v) / (2 * front) < 3) this.leave(c);
      }
      if (c.via !== t || !t) {
        if (front < (c.v * c.v) / (2 * EASE) + c.v * 0.5 + 5) {
          if (t && this.mayGo(c, lane, t, front)) { this.leave(c); c.via = t; t.j.users.push(c); c.wait = 0; }
          else {
            a = Math.min(a, this.follow(c.v, front + ROOM - 0.3, 0, vt));
            if (c.v < 0.5 && front < 8) c.wait += dt;
          }
        }
      }
    }
    // a train: stop short of the track if one's coming, follow one that runs down the street
    if (rails.length || c.rail < Infinity) {
      if ((this.frame + c.slot) % 5 === 0) {
        c.rail = Infinity;
        const reach = (c.v * c.v) / (2 * 3) + half + 9, from = -half * 0.6;
        let n = -1;
        for (const f of rails) {
          if (Math.abs(f.x - c.x) > reach + 3 || Math.abs(f.z - c.z) > reach + 3 || Math.abs(f.y - c.y) > 2.2) continue;
          if (n < 0) for (n = 0; from + n * 1.8 < reach && n < way.length; n++) this.along(c, from + n * 1.8, way[n]);
          for (let i = 0; i < n; i++) {
            const q = way[i], rx = f.x - q.x, rz = f.z - q.z, a = rx * q.hx + rz * q.hz, same = f.hx * q.hx + f.hz * q.hz, d = from + i * 1.8 + a;
            // (the track ahead of it only matters to those crossing; one passing the other way has its own side)
            const lat = rz * q.hx - rx * q.hz;
            // (a tram coming the other way that takes up some of this side: over to the kerb)
            if (lane && f.body && same < -0.8 && a > -1 && a <= 1.8) {
              const by = c.type.wid / 2 + 1.45 - Math.abs(lat + c.off);
              if (by > 0) { const aim = -Math.sign(lat + c.off) * by, most = Math.max(0, lane.half - c.type.wid / 2 + 0.2 - Math.abs(lane.off)); if (Math.sign(aim) === Math.sign(lane.off) || !lane.off) { c.aim = Math.sign(aim) * Math.min(Math.abs(aim), most); c.aimT = 1.5; } }
            }
            if (a < -1 || a > 1.8 || (!f.body && Math.abs(same) > 0.8) || Math.abs(rx * q.hz - rz * q.hx) > c.type.wid / 2 + (same < -0.8 ? 0.4 : 1.35)) continue;
            // already on the track: off it, then
            const g = d - (Math.abs(same) > 0.8 ? 0 : 1.6);
            if (g < half - (f.body ? 1.5 : 0.2)) continue;
            if (g < c.rail) { c.rail = g; c.railV = Math.max(0, f.v * same); }
            break;
          }
        }
      } else c.rail -= Math.max(0, c.v - c.railV) * dt;
      if (c.rail < Infinity) a = Math.min(a, Math.max(-9, this.follow(c.v, c.rail - half - 0.2, c.railV, vt)));
    }
    // somebody on foot, or skating
    if (this.about.length || c.folk < Infinity) {
      if ((this.frame + c.slot) % 5 === 0) {
        c.folk = Infinity;
        // its way for as far as matters, and who's standing on it
        const from = c.type.len * 0.3, reach = (c.v * c.v) / (2 * 3) + half + 5, wide = c.type.wid / 2 + 0.4;
        let n = 0;
        for (let d = from; d < reach && n < way.length; d += 1.8) this.along(c, d, way[n++]);
        for (const f of this.about) {
          if (Math.abs(f.x - c.x) > reach + 2 || Math.abs(f.z - c.z) > reach + 2 || Math.abs(f.y - c.y) > 2) continue;
          for (let i = 0; i < n; i++) {
            const q = way[i], rx = f.x - q.x, rz = f.z - q.z, a = rx * q.hx + rz * q.hz;
            if (a < -1 || a > 1.8 || Math.abs(rx * q.hz - rz * q.hx) > wide) continue;
            const d = from + i * 1.8 + a;
            if (d < c.folk) { c.folk = d; c.folkV = Math.max(0, f.v * (Math.sin(f.yaw) * q.hx + Math.cos(f.yaw) * q.hz)); }
            break;
          }
        }
      } else c.folk -= Math.max(0, c.v - c.folkV) * dt;
      // (somebody who isn't going to move gets driven round in the end)
      if (c.folk < Infinity && c.folkT < 6) { a = Math.min(a, Math.max(-7, this.follow(c.v, c.folk - half - 0.3, c.folkV, vt))); if (c.v < 0.5) c.folkT += dt; }
      else if (c.folk === Infinity) c.folkT = Math.max(0, c.folkT - dt * 0.7);
    }
    // the skater
    let hazard = false;
    if (dist < 48) {
      const hx = Math.sin(c.yaw), hz = Math.cos(c.yaw);
      const rx = px - c.x, rz = pz - c.z;
      const along = rx * hx + rz * hz, lat = Math.abs(rx * hz - rz * hx);
      const dy = P.pos.y - c.y;
      if (ses.carry.on !== c && dy > -1.6 && dy < c.type.roof - 0.2 && along > 0) {
        const reach = (c.v * c.v) / (2 * 3.5) + half + 10, wide = c.type.wid / 2 + 1;
        // also where the skater is heading: cutting across the bonnet counts
        const m = Math.min(this.meet(c, px, pz, reach, wide), this.meet(c, px + P.vel.x * 0.6, pz + P.vel.z * 0.6, reach, wide));
        if (m < Infinity) {
          const pv = Math.max(0, P.vel.x * hx + P.vel.z * hz), g = m - half - 0.4, need = c.v > pv ? (c.v - pv) ** 2 / (2 * Math.max(0.3, g - 1.2)) : 0;
          if (need > 4) { hazard = true; a = -Math.min(SLAM, Math.max(8, need * 1.2)); }
          else a = Math.min(a, this.follow(c.v, pv < 1 && !c.aim && L.len > 25 ? g - 3 : g, pv, vt)); // (room left to pull out round somebody stood there)
          // (seen in good time: into the next lane)
          if (lane && c.path === lane && !hazard && pv < 6 && along < 45 && gap > g) this.overtake(c, lane, g, pv);
          // (it's for the first in the queue to do something about it)
          if (c.v < 3 && pv < 3 && gap > g) {
            c.heldT += dt;
            if (c.hornCd <= 0 && m < 10 && (c.heldT > 0.4 || hazard)) { ses.sfx('horn', tmpP.set(c.x, c.y + 1, c.z)); c.hornCd = 2.5 + this.rnd() * 2; }
            // stood there? round them, then
            if (c.heldT > 2.2 && pv < 1 && lane && !c.aim) { const w = this.around(c, lane, px, pz); if (w !== null) { c.aim = w; c.aimT = 2; c.blink = w < 0 ? -1 : 1; c.blinkT = 2; } }
          }
          if (c.aim && pv < 1.5) { c.aimT = 2; if (g > 0.7) a = Math.max(a, c.v < 1.3 ? 1.5 : -1); }
        } else c.heldT = Math.max(0, c.heldT - dt);
        if (c.aim && along < 12) c.aimT = Math.max(c.aimT, 1.2);
      } else c.heldT = 0;
      // contact
      if (ses.carry.on !== c && dy > -0.5 && dy < c.type.roof - 0.35 && Math.abs(along) < c.type.len / 2 + 0.35 && lat < c.type.wid / 2 + 0.35 && P.state !== 'grind' && P.state !== 'wall') {
        if (c.v > 2.5 && along > 0 && P.stun <= 0) {
          tmpV.set(hx, 0, hz).multiplyScalar(0.8).add(tmpV.clone().set(Math.sign(rx * hz - rz * hx) * hz, 0, -Math.sign(rx * hz - rz * hx) * hx)).normalize();
          P.knock(ses, tmpV, c.v * 0.7 + 5);
          ses.sfx('hit', P.pos);
          ses.camera.shake(0.35, 0.3);
          c.v *= 0.3; c.braking = 1.5;
        } else if (P.state !== 'stun') {
          // stopped or slow car: solid. Push out along the shallowest side
          const penA = c.type.len / 2 + 0.35 - Math.abs(along), penL = c.type.wid / 2 + 0.35 - lat;
          if (penA < penL) { const sgn = Math.sign(along) || 1; P.pos.x += hx * penA * sgn; P.pos.z += hz * penA * sgn; const vn = P.vel.x * hx * sgn + P.vel.z * hz * sgn; if (vn < 0) { P.vel.x -= hx * sgn * vn; P.vel.z -= hz * sgn * vn; } }
          else { const sgn = Math.sign(rx * hz - rz * hx) || 1; const nx = hz * sgn, nz = -hx * sgn; P.pos.x += nx * penL; P.pos.z += nz * penL; const vn = P.vel.x * nx + P.vel.z * nz; if (vn < 0) { P.vel.x -= nx * vn; P.vel.z -= nz * vn; } }
        }
      }
      if (hazard) {
        if (c.braking <= 0 && c.v > 5) {
          if (!c.screeched) ses.sfx('screech', tmpP.set(c.x, c.y, c.z), Math.min(1, c.v / 14));
          c.screeched = true;
        }
        c.braking = 0.8;
      }
    } else c.heldT = 0;
    if (c.braking > 0) {
      c.braking -= dt;
      if (c.v > 3 && this.rnd() < 0.5) {
        // tyre smoke off the rear wheels
        const hx = Math.sin(c.yaw), hz = Math.cos(c.yaw);
        ses.puffs.ring(tmpP.set(c.x - hx * c.type.len * 0.35, c.y, c.z - hz * c.type.len * 0.35), 2, 1, 0.5, 0.6);
      }
      if (c.braking <= 0) {
        // a near miss: the car stopped short of the skater
        if (c.screeched && c.closeCd <= 0 && dist < 7 && P.state !== 'stun') { P.addTrick(ses, 'CLOSE CALL', 120); c.closeCd = 6; }
        c.screeched = false;
      }
    }
    // pull away and slow down without lurching (unless it's an emergency)
    if (!hazard) { a = Math.max(-8, a); a = a < c.acc ? Math.max(a, c.acc - 14 * dt) : Math.min(a, c.acc + 7 * dt); }
    c.acc = a;
    c.v = Math.max(0, c.v + a * dt);
    if (c.v < 0.06 && a <= 0.05) c.v = 0;
    if (c.v === 0) c.acc = Math.max(c.acc, -1);
    // squats as it pulls away, dives as it brakes (and rocks back when it's stopped), leans out of a corner; the tall ones more
    {
      const h = Math.min(dt, 0.033), tall = Math.min(1.7, Math.max(0.8, c.type.roof / 1.6)); let dy = c.yaw - c.wasYaw; dy = dy === dy ? Math.atan2(Math.sin(dy), Math.cos(dy)) / Math.max(dt, 1e-3) : 0; c.wasYaw = c.yaw;
      const n = Math.max(-0.055, Math.min(0.035, (c.v > 0.05 ? a : 0) * 0.0095)) * tall, r = Math.max(-0.042, Math.min(0.042, c.v * dy * 0.0065)) * tall;
      c.noseV += ((n - c.nose) * 90 - c.noseV * 7) * h; c.nose += c.noseV * h; c.rollV += ((r - c.roll) * 80 - c.rollV * 7) * h; c.roll += c.rollV * h;
    }
    c.brake = c.v < 0.3 || a < -0.9;
    c.stopT = c.v < 0.3 ? c.stopT + dt : 0;
    // over to where it wants to be, only as fast as it's rolling
    if (c.aim) { c.aimT -= dt; if (c.aimT <= 0 || !lane) { c.aim = 0; } }
    if (c.off !== c.aim || c.offV) {
      const d = c.aim - c.off, cap = Math.min(1.7, c.v * (c.aim ? 0.6 : 0.3)), want = Math.max(-cap, Math.min(cap, d * 1.3));
      c.offV += Math.max(-4 * dt, Math.min(4 * dt, want - c.offV));
      if (Math.abs(c.offV) > cap) c.offV = Math.sign(c.offV) * cap;
      c.off += c.offV * dt;
      if (Math.abs(d) < 0.02 && Math.abs(c.offV) < 0.05) { c.off = c.aim; c.offV = 0; }
    }
    c.s += c.v * dt;
    let gone = false;
    while (c.s >= c.path.len) {
      const n = c.route.shift();
      if (!n) { gone = true; break; }
      const i = c.path.cars.indexOf(c); if (i >= 0) c.path.cars.splice(i, 1);
      c.s -= c.path.len; c.prev = c.path; c.path = n;
      n.cars.push(c); n.cars.sort((p, q) => p.s - q.s);
      if (n.isTurn) {
        const t = n as Turn;
        if (c.via !== t) { this.leave(c); c.via = t; t.j.users.push(c); }
        c.blink = Math.abs(t.angle) > 0.5 ? Math.sign(t.angle) : 0; c.blinkT = c.blink ? 1.5 : 0;
        c.since = 0; c.wait = 0;
      }
      this.plan(c);
    }
    // off the edge of the map; or at the end of a street there's no way out of, once nobody's looking
    if (gone) { this.recycle(c, px, pz, U.fx, U.fz); return; }
    if (lane && !c.route.length && lane.into && c.stopT > 2 && (dist > 90 || !this.view.sees(c.x, c.y + 1, c.z, 3))) { this.recycle(c, px, pz, U.fx, U.fz); return; }
    // (and one that's been stuck an age, whatever over)
    if (c.stopT > 70 && dist > 60 && !this.view.sees(c.x, c.y + 1, c.z, 3)) { this.recycle(c, px, pz, U.fx, U.fz); return; }
    if (c.via && c.path === c.via.to && c.s > half + 0.5) this.leave(c);
    if (c.blinkT <= 0) { const t = c.route[0]; c.blink = !c.path.isTurn && t?.isTurn && c.path.len - c.s < 32 && Math.abs((t as Turn).angle) > 0.5 ? Math.sign((t as Turn).angle) : 0; }
    this.pose(c);
    if (dist < 35) {
      c.top.set(c.x, c.y, c.z, c.yaw);
      dyn.push(c.top);
    }
  }

  private recycle(c: Car, px: number, pz: number, fx: number, fz: number) {
    const spot = this.spawnSpot(c, px, pz, 110, this.radius, fx, fz);
    if (spot) this.place(c, spot[0], spot[1]);
    else this.remove(c);
  }

  /** what's been painted on the vans (world/streetpaint.ts) */
  paint: RidingPaint | null = null;
  private view = new View();
  private draw(ses: Session) {
    for (const m of this.meshes) m.used = 0;
    this.paint?.begin();
    cast.begin('cars');
    let lit = 0;
    const flash = this.now % 0.8 < 0.45;
    const view = this.view.look(ses.camera.cam);
    const eye = ses.camera.cam.position;
    for (const c of this.cars) {
      if (!c.active || !view.sees(c.vx, c.vy + 1, c.vz, c.type.len * 0.5 + 1.5)) continue;
      const m = this.meshes.find((mm) => mm.type === c.type)!;
      tmpQ.setFromAxisAngle(UPV, c.vyaw);
      tmpQ2.setFromAxisAngle(XAX, -c.pitch);
      tmpQ.multiply(tmpQ2);
      tmpP.set(c.vx, c.vy, c.vz);
      tmpM.compose(tmpP, tmpQ, tmpS);
      // on its springs: the top of it goes over, the wheels stay where they are on the road
      if (Math.abs(c.nose) + Math.abs(c.roll) > 1e-4) tmpM.multiply(tmpM2.makeShear(0, 0, -c.roll * 1.3, -c.nose * 1.3, 0, 0));
      const i = m.used++;
      m.paint.setMatrixAt(i, tmpM);
      m.fixed.setMatrixAt(i, tmpM);
      m.paint.setColorAt(i, c.colour);
      if (c.type.id === 'van') this.paint?.put(tmpM, c, 'van', c.type.wid);
      cast.car('cars', tmpM, c.type.len, c.type.wid, c.type.roof, c.type.cab[0], c.type.cab[1]);
      if (Math.abs(c.x - eye.x) > 95 || Math.abs(c.z - eye.z) > 95) continue;
      const [tx, ty] = c.type.tail, z = c.type.len / 2 + 0.03;
      const lamp = (x: number, zz: number, col: THREE.Color) => { this.lamps.setMatrixAt(lit, tmpM2.makeTranslation(x, ty, zz).premultiply(tmpM)); this.lamps.setColorAt(lit++, col); };
      // (from behind a car its left is at +x)
      const side = flash ? -c.blink : 0;
      if (c.brake || side) for (const s of [-1, 1]) if (side === s) { lamp(s * tx, -z, AMBER); lamp(s * tx, z, AMBER); } else if (c.brake) lamp(s * tx, -z, BRAKE);
    }
    this.lamps.count = lit;
    this.paint?.end();
    uploadUsed(this.lamps);
    for (const m of this.meshes) {
      m.paint.count = m.fixed.count = m.used;
      uploadUsed(m.paint);
      uploadUsed(m.fixed);
    }
  }

  get activeCount() { return this.cars.filter((c) => c.active).length; }
}

