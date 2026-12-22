import { uploadUsed } from '../render/instdirty';
import * as THREE from 'three';
import { View } from '../render/view';
import { mulberry32 } from '../core/math';
import type { MapData, Road, RoadClass } from '../geo/mapdata';
import { drivesOnLeft } from '../geo/project';
import { regionAt, type Region } from '../geo/region';
import { offsetLine } from '../geo/geom';
import type { Elevation } from '../world/bridges';
import type { Surface, World } from '../world/collision';
import type { Actor, Session } from '../game/session';
import type { DensityMap } from './density';
import { vehicleMaterials, vehicleTypes, VehicleType } from './meshes';
import { Signals, type SignalStop } from './signals';

// Cars follow the real road network: every drivable OSM way becomes one lane per direction (two on
// big roads), on the correct side for the country, joined at shared OSM nodes into a graph. Cars
// keep their distance, take turns at junctions, slow for corners, and — the important part — slam
// on the brakes with a screech when a skater cuts in front of them. Only cars near the player are
// simulated; ones that fall behind are recycled ahead, at the density the neighbourhood suggests.

const SPEED: Partial<Record<RoadClass, number>> = {
  motorway: 24, trunk: 18, primary: 14, secondary: 12.5, tertiary: 11, unclassified: 9, residential: 8, living_street: 5, service: 5,
};
/** cars per metre of lane, before the neighbourhood factor */
const RHO: Partial<Record<RoadClass, number>> = {
  motorway: 1 / 28, trunk: 1 / 32, primary: 1 / 38, secondary: 1 / 50, tertiary: 1 / 65, unclassified: 1 / 120, residential: 1 / 140, living_street: 1 / 260, service: 1 / 400,
};

interface Lane {
  id: number;
  road: Road;
  /** xyz triples */
  p: Float32Array;
  /** cumulative length at each point */
  cum: Float32Array;
  len: number;
  speed: number;
  rho: number;
  startNode: number; endNode: number;
  next: Lane[];
  cars: Car[];
  mx: number; mz: number;
  /** on a bridge deck (heights from the deck), else on the terrain */
  deck: boolean;
  /** sideways offset from the road's centreline */
  off: number;
  /** traffic lights at the end of the lane */
  stop: SignalStop | null;
}

class CarTop implements Surface {
  minX = 0; maxX = 0; minZ = 0; maxZ = 0;
  deck = true;
  name = 'car roof';
  x = 0; z = 0; y = 0; c = 1; s = 0;
  constructor(public car: Car) {}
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

class Car {
  lane!: Lane;
  s = 0;
  seg = 0;
  v = 0;
  temper = 1;
  next: Lane | null = null;
  claim = 0;
  wait = 0;
  braking = 0;
  screeched = false;
  hornCd = 0;
  stopT = 0;
  closeCd = 0;
  active = false;
  // pose
  x = 0; y = 0; z = 0; yaw = 0; pitch = 0;
  vx = 0; vy = 0; vz = 0; vyaw = 0;
  top: CarTop;
  colour = new THREE.Color();
  constructor(public type: VehicleType, public slot: number) { this.top = new CarTop(this); }
}

const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpP = new THREE.Vector3(), tmpS = new THREE.Vector3(1, 1, 1);
const UPV = new THREE.Vector3(0, 1, 0), XAX = new THREE.Vector3(1, 0, 0), tmpQ2 = new THREE.Quaternion();
const tmpV = new THREE.Vector3();

export class Traffic implements Actor {
  /** seeded from the location, so everyone gets the same street life */
  private rnd: () => number;
  readonly group = new THREE.Group();
  lanes: Lane[] = [];
  cars: Car[] = [];
  private meshes: { paint: THREE.InstancedMesh; fixed: THREE.InstancedMesh; type: VehicleType; used: number }[] = [];
  private claims = new Map<number, Car>();
  private junction = new Set<number>();
  private target = 0;
  private recount = 0;
  private riding: Car | null = null;
  radius = 240;
  readonly left: boolean;
  signals!: Signals;

  constructor(private md: MapData, private world: World, el: Elevation, private dens: DensityMap, public max = 90, seed = 1, region: Region = regionAt(md.proj.lat0, md.proj.lon0)) {
    this.rnd = mulberry32(seed);
    this.left = drivesOnLeft({ lat: md.proj.lat0, lon: md.proj.lon0 });
    this.group.name = 'traffic';
    this.buildLanes(el);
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
  }

  // ---- network ---------------------------------------------------------------

  private buildLanes(el: Elevation) {
    const roads = this.md.roads.filter((r) => r.car && !r.closed && SPEED[r.cls] !== undefined && r.pts.length >= 4);
    // split ways wherever another drivable way shares a node, so the graph has real junctions
    const use = new Map<number, number>();
    for (const r of roads) for (const n of r.nodes) if (n) use.set(n, (use.get(n) ?? 0) + 1);
    for (const [n, c] of use) if (c >= 3) this.junction.add(n);
    const byStart = new Map<number, Lane[]>();
    let id = 0;
    const side = this.left ? -1 : 1;
    for (const r of roads) {
      const ys = el.roadY.get(r);
      const N = r.pts.length / 2;
      const cuts = [0];
      for (let i = 1; i < N - 1; i++) if (r.nodes[i] && (use.get(r.nodes[i]) ?? 0) >= 2) cuts.push(i);
      cuts.push(N - 1);
      const total = r.lanes > 0 ? r.lanes : r.oneway ? 1 : 2;
      const perDir = r.oneway ? Math.min(3, total) : Math.max(1, Math.min(2, Math.floor(total / 2)));
      const lw = r.width / (r.oneway ? perDir : perDir * 2);
      for (let c = 0; c < cuts.length - 1; c++) {
        const a = cuts[c], b = cuts[c + 1];
        const pts: number[] = [], y: number[] = [], nodes: number[] = [];
        for (let i = a; i <= b; i++) { pts.push(r.pts[i * 2], r.pts[i * 2 + 1]); y.push(ys ? ys[i] : this.world.terrainAt(r.pts[i * 2], r.pts[i * 2 + 1])); nodes.push(r.nodes[i]); }
        const dirs: (1 | -1)[] = r.oneway === 1 ? [1] : r.oneway === -1 ? [-1] : [1, -1];
        for (const d of dirs) {
          let P = pts, Y = y, Nn = nodes;
          if (d === -1) {
            P = []; for (let i = pts.length / 2 - 1; i >= 0; i--) P.push(pts[i * 2], pts[i * 2 + 1]);
            Y = y.slice().reverse(); Nn = nodes.slice().reverse();
          }
          for (let k = 0; k < perDir; k++) {
            const off = r.oneway ? (k + 0.5 - perDir / 2) * lw : side * (k + 0.5) * lw;
            const O = offsetLine(P, off);
            const n = O.length / 2;
            const p = new Float32Array(n * 3), cum = new Float32Array(n);
            for (let i = 0; i < n; i++) {
              p[i * 3] = O[i * 2]; p[i * 3 + 1] = Y[i]; p[i * 3 + 2] = O[i * 2 + 1];
              if (i) cum[i] = cum[i - 1] + Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 2] - p[i * 3 - 1]);
            }
            const len = cum[n - 1];
            if (len < 2) continue;
            const lane: Lane = {
              id: id++, road: r, p, cum, len, speed: SPEED[r.cls]!, rho: RHO[r.cls]!, startNode: Nn[0], endNode: Nn[Nn.length - 1], next: [], cars: [], deck: el.decks.has(r), off, stop: null,
              mx: (p[0] + p[(n - 1) * 3]) / 2, mz: (p[2] + p[(n - 1) * 3 + 2]) / 2,
            };
            this.lanes.push(lane);
            if (lane.startNode) { let l = byStart.get(lane.startNode); if (!l) byStart.set(lane.startNode, l = []); l.push(lane); }
          }
        }
      }
    }
    for (const L of this.lanes) {
      if (!L.endNode) continue;
      const opts = byStart.get(L.endNode) ?? [];
      // no U-turns unless it's a dead end
      const fwd = opts.filter((o) => o.road !== L.road || Math.hypot(o.p[3] - L.p[L.p.length - 6], o.p[5] - L.p[L.p.length - 4]) > 1.5);
      const notBack = fwd.filter((o) => !(o.road === L.road && Math.abs(this.turn(L, o)) > 2.6));
      L.next = notBack.length ? notBack : opts;
    }
  }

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
    for (const L of this.lanes) {
      if (!pos.has(L.endNode)) continue;
      const n = L.p.length / 3;
      let hx = L.p[(n - 1) * 3] - L.p[(n - 2) * 3], hz = L.p[(n - 1) * 3 + 2] - L.p[(n - 2) * 3 + 2];
      const hl = Math.hypot(hx, hz) || 1; hx /= hl; hz /= hl;
      // stop short of the widest street it crosses
      let cross = 6;
      for (const r of roadsAt.get(L.endNode) ?? []) if (r !== L.road) cross = Math.max(cross, r.width);
      L.stop = this.signals.stopFor(L.endNode, hx, hz, cross);
    }
    // heads only for lanes on the ground (no lights on flyovers)
    this.signals.buildHeads(this.world, this.lanes.filter((L) => L.stop && !L.deck).map((L) => ({ ...L, left: this.left })));
  }

  /** heading change from the end of a to the start of b (radians, signed) */
  private turn(a: Lane, b: Lane) {
    const n = a.p.length / 3;
    const ax = a.p[(n - 1) * 3] - a.p[(n - 2) * 3], az = a.p[(n - 1) * 3 + 2] - a.p[(n - 2) * 3 + 2];
    const bx = b.p[3] - b.p[0], bz = b.p[5] - b.p[2];
    let d = Math.atan2(bx, bz) - Math.atan2(ax, az);
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  private pose(c: Car) {
    const L = c.lane, p = L.p, cum = L.cum;
    let i = Math.min(c.seg, cum.length - 2);
    while (i < cum.length - 2 && cum[i + 1] < c.s) i++;
    while (i > 0 && cum[i] > c.s) i--;
    c.seg = i;
    const sl = cum[i + 1] - cum[i];
    const t = sl > 1e-4 ? Math.min(1, Math.max(0, (c.s - cum[i]) / sl)) : 0;
    c.x = p[i * 3] + (p[i * 3 + 3] - p[i * 3]) * t;
    c.y = p[i * 3 + 1] + (p[i * 3 + 4] - p[i * 3 + 1]) * t;
    c.z = p[i * 3 + 2] + (p[i * 3 + 5] - p[i * 3 + 2]) * t;
    c.yaw = Math.atan2(p[i * 3 + 3] - p[i * 3], p[i * 3 + 5] - p[i * 3 + 2]);
    if (!L.deck) {
      // follow the hills between map nodes, nose up or down with the slope
      const hx = Math.sin(c.yaw), hz = Math.cos(c.yaw), r = c.type.len * 0.4;
      const f = this.world.terrainAt(c.x + hx * r, c.z + hz * r), b = this.world.terrainAt(c.x - hx * r, c.z - hz * r);
      c.y = this.world.terrainAt(c.x, c.z);
      c.pitch = Math.atan2(f - b, r * 2);
    } else {
      const sl2 = Math.max(1e-3, sl);
      c.pitch = Math.atan2(p[i * 3 + 4] - p[i * 3 + 1], sl2);
    }
  }

  private pickNext(L: Lane): Lane | null {
    if (!L.next.length) return null;
    // prefer going straight-ish on the same class of road
    let tot = 0;
    const w = L.next.map((o) => { const a = Math.abs(this.turn(L, o)); const k = (a < 0.5 ? 3 : 1) * (o.road.cls === L.road.cls ? 1.5 : 1) * (o.road.cls === 'service' ? 0.3 : 1); tot += k; return k; });
    let r = this.rnd() * tot;
    for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return L.next[i]; }
    return L.next[0];
  }

  // ---- spawning ----------------------------------------------------------------

  private place(c: Car, L: Lane, s: number) {
    if (c.active) this.remove(c);
    c.lane = L; c.s = s; c.seg = 0; c.active = true;
    c.v = L.speed * (0.6 + this.rnd() * 0.3);
    c.temper = 0.85 + this.rnd() * 0.25;
    c.next = this.pickNext(L);
    c.claim = 0; c.wait = 0; c.braking = 0; c.screeched = false; c.stopT = 0;
    L.cars.push(c);
    this.pose(c);
    c.vx = c.x; c.vy = c.y; c.vz = c.z; c.vyaw = c.yaw;
  }

  private remove(c: Car) {
    const i = c.lane.cars.indexOf(c);
    if (i >= 0) c.lane.cars.splice(i, 1);
    if (c.claim && this.claims.get(c.claim) === c) this.claims.delete(c.claim);
    c.claim = 0;
    c.active = false;
  }

  /** a lane point within range of the player, weighted by expected traffic, clear of other cars */
  private spawnSpot(px: number, pz: number, minD: number, maxD: number, fx: number, fz: number): [Lane, number] | null {
    const cand: Lane[] = [], w: number[] = [];
    let tot = 0;
    for (const L of this.lanes) {
      const d = Math.hypot(L.mx - px, L.mz - pz);
      if (d > maxD + L.len / 2 || d < minD - L.len / 2) continue;
      const k = L.len * L.rho * this.dens.cars(L.mx, L.mz);
      cand.push(L); w.push(k); tot += k;
    }
    for (let tries = 0; tries < 12 && tot > 0; tries++) {
      let r = this.rnd() * tot, L = cand[0];
      for (let i = 0; i < cand.length; i++) { r -= w[i]; if (r <= 0) { L = cand[i]; break; } }
      const s = this.rnd() * L.len;
      const probe = { lane: L, s, seg: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, type: this.cars[0].type } as unknown as Car;
      this.pose(probe);
      const d = Math.hypot(probe.x - px, probe.z - pz);
      if (d < minD || d > maxD) continue;
      // prefer spawning out of sight: not right in front of the camera
      if (minD > 0 && (probe.x - px) * fx + (probe.z - pz) * fz > 0 && d < maxD * 0.7 && tries < 8) continue;
      if (L.cars.some((o) => Math.abs(o.s - s) < 12)) continue;
      return [L, s];
    }
    return null;
  }

  /** expected number of cars within the radius (recomputed every couple of seconds) */
  private expected(px: number, pz: number) {
    let n = 0;
    for (const L of this.lanes) {
      if (Math.hypot(L.mx - px, L.mz - pz) > this.radius) continue;
      n += L.len * L.rho * this.dens.cars(L.mx, L.mz);
    }
    return Math.min(this.max, Math.round(n));
  }

  // ---- simulation --------------------------------------------------------------

  update(dt: number, ses: Session) {
    const P = ses.player, px = P.pos.x, pz = P.pos.z;
    this.signals.update(dt);
    const camF = ses.camera.basis();
    this.recount -= dt;
    if (this.recount <= 0) { this.recount = 2; this.target = this.expected(px, pz); }
    // keep the right number of cars around the player
    let active = 0;
    for (const c of this.cars) if (c.active) active++;
    let first = active === 0;
    for (const c of this.cars) {
      if (active >= this.target) break;
      if (c.active) continue;
      const spot = this.spawnSpot(px, pz, first ? 15 : 90, this.radius, camF.fx, camF.fz);
      if (!spot) break;
      this.place(c, spot[0], spot[1]);
      active++;
    }
    first = false;
    if (active > this.target + 4) {
      // thin out: drop far cars that are out of view
      for (const c of this.cars) if (c.active && Math.hypot(c.x - px, c.z - pz) > this.radius * 0.8 && active > this.target) { this.remove(c); active--; }
    }

    for (const L of this.lanes) if (L.cars.length > 1) L.cars.sort((a, b) => a.s - b.s);
    const dyn = this.world.dynamic;
    dyn.length = 0;
    const ridingBefore = this.riding;
    let ridingDx = 0, ridingDz = 0, ridingDy = 0;

    for (const c of this.cars) {
      if (!c.active) continue;
      const L = c.lane;
      const dist = Math.hypot(c.x - px, c.z - pz);
      if (dist > this.radius + 40) { this.recycle(c, px, pz, camF.fx, camF.fz); continue; }
      c.hornCd -= dt; c.closeCd -= dt;
      let vt = L.speed * c.temper * this.dens.cars(c.x, c.z) ** 0.15;
      const remain = L.len - c.s;
      // corners
      if (c.next && remain < 25) {
        const a = Math.abs(this.turn(L, c.next));
        if (a > 0.35) vt = Math.min(vt, 4 + (L.speed - 4) * Math.max(0, 1 - a / 1.8) + remain * 0.25);
      }
      if (!c.next && remain < 30 && L.endNode && !L.next.length) vt = Math.min(vt, remain * 0.4);
      // the car ahead
      const idx = L.cars.indexOf(c);
      let gap = Infinity, leadV = 0;
      if (idx >= 0 && idx < L.cars.length - 1) { const o = L.cars[idx + 1]; gap = o.s - c.s - (o.type.len + c.type.len) / 2; leadV = o.v; }
      else if (c.next) {
        for (const o of c.next.cars) { const g = remain + o.s - (o.type.len + c.type.len) / 2; if (g < gap) { gap = g; leadV = o.v; } }
      }
      if (gap < Infinity) {
        const safe = 2.5 + c.v * 1.1;
        if (gap < safe) vt = Math.min(vt, Math.max(0, leadV - (safe - gap) * 0.8, (gap - 2.5) * 0.9));
      }
      // traffic lights: stop at the line on red, and on amber if there's room to
      if (L.stop && c.next) {
        const toLine = remain - L.stop.back - c.type.len / 2;
        if (toLine > -0.5 && toLine < 60) {
          const st = this.signals.light(L.stop.ctrl, L.stop.phase);
          if (st === 'r' || (st === 'a' && toLine > (c.v * c.v) / (2 * 5) + 0.5)) vt = Math.min(vt, toLine < 1 ? 0 : (toLine - 0.6) * 0.6);
        }
      }
      // junctions: one car through at a time (with a little patience limit); lights do that job where there are any
      if (c.next && this.junction.has(L.endNode) && remain < 12 && !L.stop) {
        const holder = this.claims.get(L.endNode);
        if (!holder || holder === c || !holder.active || c.wait > 5) {
          this.claims.set(L.endNode, c); c.claim = L.endNode;
        } else {
          vt = Math.min(vt, Math.max(0, (remain - 4) * 0.7));
          if (c.v < 0.5) c.wait += dt;
        }
      }
      // the skater
      let hazard = false;
      if (dist < 45) {
        const hx = Math.sin(c.yaw), hz = Math.cos(c.yaw);
        const rx = px - c.x, rz = pz - c.z;
        const along = rx * hx + rz * hz, lat = Math.abs(rx * hz - rz * hx);
        const dy = P.pos.y - c.y;
        const stop = (c.v * c.v) / (2 * 13) + c.type.len / 2 + 3;
        // also where the skater is heading: cutting across the bonnet counts
        const fx = rx + P.vel.x * 0.6, fz = rz + P.vel.z * 0.6;
        const along2 = fx * hx + fz * hz, lat2 = Math.abs(fx * hz - fz * hx);
        const inPath = (a: number, l: number) => a > 0 && a < stop + 4 && l < c.type.wid / 2 + 1.1;
        if (dy > -1.6 && dy < c.type.roof - 0.2 && (inPath(along, lat) || inPath(along2, lat2))) hazard = true;
        // contact
        if (dy > -0.5 && dy < c.type.roof - 0.35 && Math.abs(along) < c.type.len / 2 + 0.35 && lat < c.type.wid / 2 + 0.35 && P.state !== 'grind' && P.state !== 'wall') {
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
          vt = 0;
          if (c.braking <= 0 && c.v > 5) {
            if (!c.screeched) ses.sfx('screech', tmpP.set(c.x, c.y, c.z), Math.min(1, c.v / 14));
            c.screeched = true;
          }
          c.braking = 0.8;
          if (c.v < 0.5 && c.hornCd <= 0 && along < 9) { ses.sfx('horn', tmpP.set(c.x, c.y + 1, c.z)); c.hornCd = 2.5 + this.rnd() * 2; }
        }
      }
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
      // accelerate / brake
      const dec = hazard ? 13 : 6;
      if (c.v < vt) c.v = Math.min(vt, c.v + 2.6 * dt);
      else c.v = Math.max(vt, c.v - dec * dt);
      c.stopT = c.v < 0.3 ? c.stopT + dt : 0;
      const ox = c.x, oy = c.y, oz = c.z;
      c.s += c.v * dt;
      if (c.s >= L.len) {
        if (!c.next) { this.recycle(c, px, pz, camF.fx, camF.fz); continue; }
        const over = c.s - L.len;
        const i2 = L.cars.indexOf(c); if (i2 >= 0) L.cars.splice(i2, 1);
        c.lane = c.next; c.s = over; c.seg = 0; c.lane.cars.push(c);
        c.next = this.pickNext(c.lane);
        c.wait = 0;
        if (c.claim && c.claim !== c.lane.startNode) { if (this.claims.get(c.claim) === c) this.claims.delete(c.claim); c.claim = 0; }
      }
      if (c.claim && c.lane.startNode === c.claim && c.s > 8) { if (this.claims.get(c.claim) === c) this.claims.delete(c.claim); c.claim = 0; }
      this.pose(c);
      // smooth the corner between lanes visually
      const k = 1 - Math.exp(-dt * 9);
      c.vx += (c.x - c.vx) * k; c.vy += (c.y - c.vy) * k; c.vz += (c.z - c.vz) * k;
      let dyaw = c.yaw - c.vyaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      c.vyaw += dyaw * (1 - Math.exp(-dt * 7));
      if (dist < 35) {
        c.top.set(c.vx, c.vy, c.vz, c.vyaw);
        dyn.push(c.top);
        if (c === ridingBefore) { ridingDx = c.x - ox; ridingDy = c.y - oy; ridingDz = c.z - oz; }
      }
    }

    // carried along on a car roof
    this.riding = null;
    if (P.grounded && P.state === 'skate') {
      const s = this.world.surfaceAt(P.pos.x, P.pos.z, P.pos.y + 0.1);
      if (s instanceof CarTop) {
        this.riding = s.car;
        if (s.car === ridingBefore) { P.pos.x += ridingDx; P.pos.y += ridingDy; P.pos.z += ridingDz; }
        else P.addTrick(ses, 'CAR SURF', 150);
      }
    }
    this.draw(ses);
  }

  private recycle(c: Car, px: number, pz: number, fx: number, fz: number) {
    const spot = this.spawnSpot(px, pz, 110, this.radius, fx, fz);
    if (spot) this.place(c, spot[0], spot[1]);
    else this.remove(c);
  }

  private view = new View();
  private draw(ses: Session) {
    for (const m of this.meshes) m.used = 0;
    const view = this.view.look(ses.camera.cam);
    for (const c of this.cars) {
      if (!c.active || !view.sees(c.vx, c.vy + 1, c.vz, c.type.len * 0.5 + 1.5)) continue;
      const m = this.meshes.find((mm) => mm.type === c.type)!;
      tmpQ.setFromAxisAngle(UPV, c.vyaw);
      tmpQ2.setFromAxisAngle(XAX, -c.pitch);
      tmpQ.multiply(tmpQ2);
      tmpP.set(c.vx, c.vy, c.vz);
      tmpM.compose(tmpP, tmpQ, tmpS);
      const i = m.used++;
      m.paint.setMatrixAt(i, tmpM);
      m.fixed.setMatrixAt(i, tmpM);
      m.paint.setColorAt(i, c.colour);
    }
    for (const m of this.meshes) {
      m.paint.count = m.fixed.count = m.used;
      uploadUsed(m.paint);
      uploadUsed(m.fixed);
    }
  }

  get activeCount() { return this.cars.filter((c) => c.active).length; }
}

