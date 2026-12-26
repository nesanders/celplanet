import * as THREE from 'three';
import type { MapData, Road, ClutterAsk } from '../geo/mapdata';
import type { Pts } from '../geo/geom';
import { World, Oriented, Rail } from './collision';
import type { BuildingInfo } from './buildings';
import type { Batcher } from './batcher';
import { RoadIndex, openGround } from './props';
import { toon } from '../render/toon';
import { mulberry32 } from '../core/math';
import { pointInRing, bounds } from '../geo/geom';
import { regionOf } from '../geo/region';

// Things parked in the street for a while: road works (a side street closed off, a trench behind
// orange barriers, a little digger, steel plates, cones), food trucks on squares and by parks,
// moving trucks in alleys and driveways with the ramp down and a sofa on the pavement, and the
// bike-share docks the map marks (amenity=bicycle_rental), a row of the city's matching bikes.
// Streets with works or a moving truck in them are closed to traffic (road.closed). Cones, sawhorses,
// boxes and café chairs go to the street clutter (md.extraClutter), so they still get knocked flying.

export interface StreetWorks { works: number; foodTrucks: number; movers: number; docks: number; where: { kind: string; x: number; z: number; ang: number }[] }

const TRUCK_COLS = ['#ff6fa8', '#2ec4b6', '#ffd23f', '#ff8c42', '#9be564', '#b48cff', '#e94f37', '#3a86ff'];
const DOCK_COLS: Record<string, string> = { na: '#2f7fd8', uk: '#e0302a', eu: '#ffd23f', nordic: '#f2f2f2', med: '#ff8c42', japan: '#e94f37', east_asia: '#ffb000', oceania: '#2ec4b6', latam: '#ff6a2a' };

/** a local frame: u along `ang`, v across it (to the left), y up from `y0` */
class Frame {
  co: number; si: number;
  private m = new THREE.Matrix4(); private q = new THREE.Matrix4();
  constructor(private B: Batcher, public cx: number, public y0: number, public cz: number, public ang: number) { this.co = Math.cos(ang); this.si = Math.sin(ang); }
  at(u: number, v: number): [number, number] { return [this.cx + u * this.co - v * this.si, this.cz + u * this.si + v * this.co]; }
  /** a box centred on (u, v), from y to y + h */
  box(u: number, v: number, y: number, lu: number, h: number, lv: number, mat: THREE.Material, outline = 0) {
    const [x, z] = this.at(u, v);
    this.B.box(lu, h, lv, x, this.y0 + y + h / 2, z, mat, outline, -this.ang);
  }
  /** a box tilted about its u axis (an awning flap) or v axis */
  tilted(u: number, v: number, y: number, lu: number, h: number, lv: number, rotU: number, rotV: number, mat: THREE.Material) {
    const [x, z] = this.at(u, v);
    this.m.makeRotationY(-this.ang).multiply(this.q.makeRotationX(rotU)).multiply(new THREE.Matrix4().makeRotationZ(rotV)).scale(new THREE.Vector3(lu, h, lv)).setPosition(x, this.y0 + y, z);
    this.B.add(new THREE.BoxGeometry(1, 1, 1), mat, this.m);
  }
  /** a cylinder: axis 'y' upright, 'v' across (a wheel), 'u' along (a pipe) */
  cyl(u: number, v: number, y: number, r: number, len: number, axis: 'y' | 'u' | 'v', mat: THREE.Material, seg = 10) {
    const [x, z] = this.at(u, v);
    const g = new THREE.CylinderGeometry(r, r, len, seg);
    this.m.makeRotationY(-this.ang);
    if (axis === 'v') this.m.multiply(this.q.makeRotationX(Math.PI / 2));
    else if (axis === 'u') this.m.multiply(this.q.makeRotationZ(Math.PI / 2));
    this.m.setPosition(x, this.y0 + y, z);
    this.B.add(g, mat, this.m);
  }
  /** a bar between two local points */
  strut(a: [number, number, number], b: [number, number, number], t: number, mat: THREE.Material) {
    const [ax, az] = this.at(a[0], a[1]), [bx, bz] = this.at(b[0], b[1]);
    const d = new THREE.Vector3(bx - ax, b[2] - a[2], bz - az), len = d.length();
    if (len < 0.01) return;
    const qq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.divideScalar(len));
    this.m.compose(new THREE.Vector3((ax + bx) / 2, this.y0 + (a[2] + b[2]) / 2, (az + bz) / 2), qq, new THREE.Vector3(t, len, t));
    this.B.add(new THREE.BoxGeometry(1, 1, 1), mat, this.m);
  }
  /** a solid you can stand on: prof(u, v) is the height above y0 */
  solid(world: World, u0: number, u1: number, v0: number, v1: number, prof: (u: number, v: number) => number, name: string) {
    world.add(new Oriented(this.cx, this.cz, this.ang, this.y0, u0, u1, v0, v1, prof, name));
  }
  rail(world: World, a: [number, number, number], b: [number, number, number], name: string, kind: 'rail' | 'coping' = 'rail') {
    const [ax, az] = this.at(a[0], a[1]), [bx, bz] = this.at(b[0], b[1]);
    world.addRail(new Rail(new THREE.Vector3(ax, this.y0 + a[2], az), new THREE.Vector3(bx, this.y0 + b[2], bz), name, kind));
  }
}

const roadLen = (r: Road) => { let l = 0; for (let i = 0; i + 3 < r.pts.length; i += 2) l += Math.hypot(r.pts[i + 2] - r.pts[i], r.pts[i + 3] - r.pts[i + 1]); return l; };
/** the point and heading `s` metres along a road */
function along(r: Road, s: number): { x: number; z: number; ang: number } {
  const p = r.pts;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
    if (s <= l || i + 4 >= p.length) { const t = l > 0 ? Math.min(1, s / l) : 0; return { x: p[i] + (p[i + 2] - p[i]) * t, z: p[i + 1] + (p[i + 3] - p[i + 1]) * t, ang: Math.atan2(p[i + 3] - p[i + 1], p[i + 2] - p[i]) }; }
    s -= l;
  }
  return { x: p[0], z: p[1], ang: 0 };
}
/** how straight a road is over [s0, s1]: the heading change, radians */
function bend(r: Road, s0: number, s1: number) { let a = along(r, s0).ang, m = 0; for (let s = s0; s <= s1; s += 2) { const b = along(r, s).ang; let d = Math.abs(b - a); if (d > Math.PI) d = 2 * Math.PI - d; m = Math.max(m, d); } return m; }

export function buildStreetWorks(md: MapData, world: World, infos: BuildingInfo[], roads: RoadIndex, B: Batcher, seed: number): StreetWorks {
  const rnd = mulberry32(seed ^ 0x5eedf00d);
  const region = regionOf({ lat: md.proj.lat0, lon: md.proj.lon0 });
  // (from scratch each build: the map data may be built into a city more than once)
  for (const r of md.roads) r.closed = false;
  const asks: ClutterAsk[] = md.extraClutter = [];
  const res: StreetWorks = { works: 0, foodTrucks: 0, movers: 0, docks: 0, where: [] };
  const M = (c: string) => toon(c);
  const dark = M('#2e2f3a'), glass = M('#3c4a7a'), tyre = M('#26262e'), white = M('#f4f4f6'), grey = M('#a8adbc'), steel = M('#8a8f9c');
  const orange = M('#ff7a1a'), red = M('#e0302a'), yellow = M('#ffc21a'), dirt = M('#7a5a3e'), wood = M('#b8865a');

  // how built-up a spot is: the densest building within 60 m
  const CELL = 60, grid = new Map<number, number>();
  for (const i of infos) { const k = Math.floor(i.cx / CELL) * 7919 + Math.floor(i.cz / CELL); grid.set(k, Math.max(grid.get(k) ?? 0, i.density)); }
  const urban = (x: number, z: number) => { let m = 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) m = Math.max(m, grid.get((Math.floor(x / CELL) + a) * 7919 + Math.floor(z / CELL) + b) ?? 0); return m; };
  const inside = (x: number, z: number) => Math.abs(x) < md.half - 20 && Math.abs(z) < md.half - 20;
  const used: { x: number; z: number; r: number }[] = [];
  const free = (x: number, z: number, r: number) => used.every((p) => Math.hypot(p.x - x, p.z - z) > p.r + r);
  /** a footprint (u, v half-sizes) clear of buildings and water */
  const clearRect = (f: Frame, hu: number, hv: number, road = true) => {
    for (let u = -hu; u <= hu + 0.01; u += hu / 2) for (let v = -hv; v <= hv + 0.01; v += hv) {
      const [x, z] = f.at(u, v);
      if (!openGround(world, x, z) || !inside(x, z)) return false;
      if (!road && roads.clearance(x, z, true) < 0.3) return false;
    }
    return true;
  };

  // ---- road works ---------------------------------------------------------------------------
  const sideStreets = md.roads.filter((r) => r.car && !r.bridge && !r.closed && /^(residential|unclassified|living_street)$/.test(r.cls) && r.width >= 6 && r.pts.length >= 4);
  for (let i = sideStreets.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [sideStreets[i], sideStreets[j]] = [sideStreets[j], sideStreets[i]]; }
  const WORKS = 3;
  for (const r of sideStreets) {
    if (res.works >= WORKS) break;
    const L = roadLen(r);
    if (L < 45 || L > 260) continue;
    const mid = along(r, L / 2);
    if (!inside(mid.x, mid.z) || urban(mid.x, mid.z) < 0.3 || !free(mid.x, mid.z, 120)) continue;
    const site = Math.min(18, L * 0.35);
    if (bend(r, L / 2 - site / 2 - 2, L / 2 + site / 2 + 2) > 0.25) continue;
    r.closed = true;
    used.push({ x: mid.x, z: mid.z, r: L / 2 });
    res.works++;
    res.where.push({ kind: 'works', x: mid.x, z: mid.z, ang: mid.ang });
    const hw = r.width / 2;
    const y0 = world.groundAt(mid.x, mid.z, world.terrainAt(mid.x, mid.z) + 0.5);
    const f = new Frame(B, mid.x, y0, mid.z, mid.ang);
    // the trench down one side, behind barriers
    const side = rnd() < 0.5 ? 1 : -1, tw = Math.min(2.2, hw - 0.6), tv = side * (hw - tw / 2 - 0.4), hl = site / 2;
    f.box(0, tv, 0.01, site, 0.03, tw, dirt);
    f.box(0, tv, 0.02, site - 0.6, 0.03, tw - 0.6, dark);
    // orange-and-white barrier boards on feet round it: the long tops are rails
    const bv0 = tv - tw / 2 - 0.25, bv1 = tv + tw / 2 + 0.25;
    for (const bv of [bv0, bv1]) {
      for (let u = -hl; u <= hl + 0.01; u += 2) { f.box(u, bv, 0, 0.08, 1.0, 0.08, grey); f.box(u, bv, 0, 0.5, 0.06, 0.5, dark); }
      for (const y of [0.55, 0.9]) f.box(0, bv, y, site, 0.16, 0.04, y > 0.6 ? orange : white);
      f.rail(world, [-hl, bv, 1.0], [hl, bv, 1.0], 'barrier');
    }
    for (const u of [-hl, hl]) for (const y of [0.55, 0.9]) f.box(u, tv, y, 0.04, 0.16, bv1 - bv0, y > 0.6 ? orange : white);
    // a heap of spoil, steel plates over part of the trench, pipes, and a small digger
    const heap = new THREE.ConeGeometry(1.6, 1.3, 7);
    { const [x, z] = f.at(hl * 0.55, tv); B.add(heap, dirt, new THREE.Matrix4().setPosition(x, y0 + 0.65, z)); }
    for (let k = 0; k < 2; k++) f.box(-hl + 1.6 + k * 2.6, tv, 0.04, 2.4, 0.05, tw + 0.2, steel);
    f.solid(world, -hl + 0.4, -hl + 5.6, tv - tw / 2 - 0.1, tv + tw / 2 + 0.1, () => 0.09, 'steel plate');
    for (let k = 0; k < 3; k++) f.cyl(-hl * 0.2 + k * 0.05, -side * (0.3 + k * 0.42) + tv - side * (tw / 2 + 1), 0.2 + (k === 2 ? 0.36 : 0), 0.2, 4, 'u', k % 2 ? orange : M('#4a8a5e'));
    // the digger: tracks, a turret with a cab, a two-part arm reaching into the trench
    const du = -hl * 0.55, dv = tv - side * (tw / 2 + 2.0);
    if (Math.abs(dv) < hw + 0.5) {
      for (const s of [-0.55, 0.55]) f.box(du, dv + s, 0, 2.2, 0.5, 0.4, tyre);
      f.box(du, dv, 0.5, 1.9, 0.6, 1.5, yellow, 0.02);
      f.box(du - 0.2, dv - 0.3, 1.1, 0.9, 1.1, 0.8, glass);
      f.box(du - 0.2, dv - 0.3, 2.2, 1.0, 0.08, 0.9, yellow);
      f.strut([du + 0.6, dv, 1.0], [du + 2.0, tv, 2.4], 0.22, yellow);
      f.strut([du + 2.0, tv, 2.4], [du + 2.6, tv, 0.4], 0.18, yellow);
      f.box(du + 2.6, tv, 0.05, 0.6, 0.45, 0.7, dark);
      f.solid(world, du - 1.1, du + 1.1, dv - 0.8, dv + 0.8, () => 2.2, 'digger');
    }
    // cones along the works, and a closed road at each end of the street
    for (let u = -hl; u <= hl; u += 3) asks.push({ id: 'cone', ...xz(f.at(u, bv0 - side * 0.5 * Math.sign(tv))), ang: rnd() * 6.28, onRoad: true });
    for (const s of [4, L - 4]) {
      const e = along(r, s), ey = world.groundAt(e.x, e.z, world.terrainAt(e.x, e.z) + 0.5);
      const g = new Frame(B, e.x, ey, e.z, e.ang);
      const bw = Math.max(1.5, hw - 0.4);
      for (const v of [-bw, 0, bw]) { g.box(0, v, 0, 0.1, 1.1, 0.1, grey); g.box(0, v, 0, 0.5, 0.06, 0.5, dark); }
      for (const y of [0.6, 0.95]) g.box(0, 0, y, 0.04, 0.16, bw * 2, y > 0.7 ? red : white);
      g.rail(world, [0, -bw, 1.03], [0, bw, 1.03], 'barrier');
      // a no-entry sign on the barrier
      g.cyl(0.05, 0, 1.7, 0.42, 0.04, 'u', red, 16);
      g.box(0.08, 0, 1.62, 0.02, 0.16, 0.56, white);
      g.box(0, 0, 1.03, 0.06, 0.25, 0.06, grey);
      asks.push({ id: 'sawhorse', ...xz(g.at(s < 10 ? 2.5 : -2.5, bw * 0.5)), ang: e.ang + Math.PI / 2, onRoad: true });
    }
  }

  // ---- moving trucks: in alleys and driveways by flats and houses ----------------------------
  const lanes = md.roads.filter((r) => r.car && !r.bridge && !r.closed && r.cls === 'service' && r.pts.length >= 4);
  for (let i = lanes.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [lanes[i], lanes[j]] = [lanes[j], lanes[i]]; }
  for (const r of lanes) {
    if (res.movers >= 4) break;
    const L = roadLen(r);
    if (L < 22) continue;
    const s = L * (0.35 + rnd() * 0.3), p = along(r, s);
    if (!inside(p.x, p.z) || urban(p.x, p.z) < 0.25 || !free(p.x, p.z, 150) || bend(r, s - 7, s + 5) > 0.2) continue;
    const y0 = world.groundAt(p.x, p.z, world.terrainAt(p.x, p.z) + 0.5);
    const f = new Frame(B, p.x, y0, p.z, p.ang);
    if (!clearRect(f, 3.8, 1.2) || !clearRect(new Frame(B, ...xzOf(f.at(-5.2, 0)), p.ang), 1.3, 0.8)) continue;
    r.closed = true;
    used.push({ x: p.x, z: p.z, r: 10 });
    res.movers++;
    res.where.push({ kind: 'mover', x: p.x, z: p.z, ang: p.ang });
    const body = M(rnd() < 0.6 ? '#f6f6f2' : rnd() < 0.5 ? '#ffb020' : '#e8e2d0'), stripe = M(['#ff6a2a', '#2f7fd8', '#e0302a', '#3aa05a'][Math.floor(rnd() * 4)]);
    // cab at +u, box behind, doors open at the back
    f.box(2.6, 0, 0.5, 2.0, 2.0, 2.2, body, 0.02);
    f.box(3.25, 0, 1.45, 0.72, 0.85, 2.05, glass);
    f.box(-1.1, 0, 0.9, 5.2, 2.7, 2.4, body, 0.02);
    for (const v of [-1.205, 1.205]) f.box(-1.1, v, 1.4, 5.2, 0.35, 0.02, stripe);
    f.box(-3.72, 0, 1.0, 0.04, 2.5, 2.2, dark);
    for (const v of [-1.22, 1.22]) f.box(-3.95, v * 1.03, 0.95, 0.06, 2.6, 0.05, body);
    f.box(0.8, 0, 0.15, 7.2, 0.4, 2.0, dark);
    for (const u of [2.7, -0.5, -2.6]) for (const v of [-1.0, 1.0]) f.cyl(u, v, 0.45, 0.45, 0.35, 'v', tyre, 12);
    f.solid(world, -3.7, 3.6, -1.2, 1.2, (u) => (u > 1.5 ? 2.5 : 3.6), 'moving truck');
    f.rail(world, [-3.7, 1.2, 3.6], [1.5, 1.2, 3.6], 'moving truck', 'coping');
    f.rail(world, [-3.7, -1.2, 3.6], [1.5, -1.2, 3.6], 'moving truck', 'coping');
    // the ramp down from the box: a kicker
    f.tilted(-5.0, 0, 0.47, 2.75, 0.06, 1.3, 0, Math.atan2(0.95, 2.6), steel);
    f.solid(world, -6.3, -3.7, -0.65, 0.65, (u) => Math.max(0.02, (u + 6.3) / 2.6 * 0.95), 'ramp');
    // a sofa and boxes on the pavement beside it
    const sv = (rnd() < 0.5 ? 1 : -1) * 2.6, sofa = M(['#8a5a9a', '#3a6a8a', '#a85a3a', '#5a8a5a'][Math.floor(rnd() * 4)]);
    const sf = new Frame(B, ...xzOf(f.at(-4.5, sv)), f.ang + (rnd() - 0.5) * 0.4);
    sf.y0 = world.groundAt(sf.cx, sf.cz, world.terrainAt(sf.cx, sf.cz) + 0.5);
    if (openGround(world, sf.cx, sf.cz)) {
      sf.box(0, 0, 0, 2.0, 0.45, 0.85, sofa, 0.02);
      sf.box(0, -0.35, 0.45, 2.0, 0.45, 0.18, sofa);
      for (const u of [-0.92, 0.92]) sf.box(u, 0, 0.45, 0.18, 0.22, 0.85, sofa);
      sf.solid(world, -1, 1, -0.43, 0.43, () => 0.45, 'sofa');
      sf.rail(world, [-1, -0.35, 0.9], [1, -0.35, 0.9], 'sofa', 'coping');
    }
    for (let k = 0; k < 5; k++) asks.push({ id: k < 3 ? 'box' : k === 3 ? 'plant' : 'chair', ...xz(f.at(-6 + rnd() * 4.5, sv + (rnd() - 0.5) * 2.2)), ang: rnd() * 6.28 });
  }

  // ---- food trucks: on squares, by parks and on pedestrian streets ---------------------------
  const spots: { x: number; z: number; ang: number }[] = [];
  for (const a of md.areas) {
    if (a.kind !== 'plaza' && a.kind !== 'park' && a.kind !== 'parking') continue;
    const bb = bounds(a.outer), area = (bb.maxX - bb.minX) * (bb.maxZ - bb.minZ);
    if (area < 600) continue;
    for (let t = 0; t < 4; t++) {
      // in a plaza or car park anywhere; by a park, on its edge
      const x = bb.minX + rnd() * (bb.maxX - bb.minX), z = bb.minZ + rnd() * (bb.maxZ - bb.minZ);
      if (!pointInRing(x, z, a.outer) || a.holes.some((h: Pts) => pointInRing(x, z, h))) continue;
      const n = roads.nearest(x, z);
      spots.push({ x, z, ang: n ? n.ang : rnd() * 6.28 });
      break;
    }
  }
  for (const r of md.roads) if (r.cls === 'pedestrian' && r.width >= 7 && rnd() < 0.3) { const p = along(r, roadLen(r) * (0.2 + rnd() * 0.6)); spots.push(p); }
  for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [spots[i], spots[j]] = [spots[j], spots[i]]; }
  const MAXTRUCKS = 8;
  // (not on the tracks: a railway yard or a tramline through a square)
  const nearRail = (x: number, z: number) => md.areas.some((a) => a.kind === 'railway' && pointInRing(x, z, a.outer))
    || md.railways.some((r) => { for (let i = 0; i + 3 < r.pts.length; i += 2) { const ax = r.pts[i], az = r.pts[i + 1], dx = r.pts[i + 2] - ax, dz = r.pts[i + 3] - az, l2 = dx * dx + dz * dz; const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0; if (Math.hypot(x - ax - dx * t, z - az - dz * t) < 9) return true; } return false; });
  for (const sp of spots) {
    if (res.foodTrucks >= MAXTRUCKS) break;
    if (nearRail(sp.x, sp.z)) continue;
    if (!inside(sp.x, sp.z) || urban(sp.x, sp.z) < 0.15 || !free(sp.x, sp.z, 60)) continue;
    // one, or a little row of them
    const n = rnd() < 0.4 ? 2 + Math.floor(rnd() * 2) : 1;
    let made = 0;
    for (let k = 0; k < n && res.foodTrucks < MAXTRUCKS; k++) {
      const off = (k - (n - 1) / 2) * 8;
      const cx = sp.x + Math.cos(sp.ang) * off, cz = sp.z + Math.sin(sp.ang) * off;
      const f = new Frame(B, cx, 0, cz, sp.ang + (rnd() - 0.5) * 0.15);
      if (!clearRect(f, 3.4, 1.3, false) || !clearRect(f, 2, 3.4, false)) continue;
      let g0 = -Infinity; for (const [u, v] of [[-3, -1], [3, -1], [-3, 1], [3, 1]]) { const [x, z] = f.at(u, v); g0 = Math.max(g0, world.terrainAt(x, z)); }
      f.y0 = g0;
      const col = M(TRUCK_COLS[Math.floor(rnd() * TRUCK_COLS.length)]), trim = M(TRUCK_COLS[Math.floor(rnd() * TRUCK_COLS.length)]);
      // a step van: body, cab, hatch on the +v side with its flap propped up, a counter, wheels
      f.box(-0.4, 0, 0.5, 5.0, 2.5, 2.3, col, 0.02);
      f.box(2.6, 0, 0.5, 1.4, 2.0, 2.2, col, 0.02);
      f.box(3.28, 0, 1.45, 0.06, 0.8, 1.9, glass);
      f.box(-0.6, 1.16, 1.4, 3.0, 0.95, 0.03, dark);
      f.box(-0.6, 1.4, 1.3, 3.0, 0.06, 0.5, white);
      f.tilted(-0.6, 1.44, 2.58, 3.2, 0.05, 0.95, -0.95, 0, trim);
      f.box(-0.4, 0, 3.0, 5.0, 0.25, 2.32, trim);
      f.box(-1.6, 0, 3.25, 1.0, 0.35, 0.8, grey);
      f.box(-0.4, 1.16, 0.6, 5.0, 0.3, 0.03, trim);
      for (const u of [2.2, -2.2]) for (const v of [-1.05, 1.05]) f.cyl(u, v, 0.42, 0.42, 0.3, 'v', tyre, 12);
      f.solid(world, -2.9, 3.3, -1.15, 1.15, (u) => (u > 1.9 ? 2.5 : 3.25), 'food truck');
      f.rail(world, [-2.9, 1.15, 3.25], [1.9, 1.15, 3.25], 'food truck', 'coping');
      f.rail(world, [-2.9, -1.15, 3.25], [1.9, -1.15, 3.25], 'food truck', 'coping');
      // a menu board and a few tables in front
      asks.push({ id: 'aframe', ...xz(f.at(1.6, 2.2)), ang: sp.ang });
      for (let t = 0; t < 2; t++) {
        const [x, z] = f.at(-2.5 + t * 3, 4.2);
        asks.push({ id: 'table', x, z, ang: rnd() * 6.28 });
        for (const sgn of [1, -1]) asks.push({ id: 'chair', ...xz(f.at(-2.5 + t * 3 + sgn * 0.8, 4.2)), ang: sp.ang + (sgn > 0 ? Math.PI / 2 : -Math.PI / 2) });
      }
      asks.push({ id: 'trashcan', ...xz(f.at(3.6, 2.2)), ang: 0 });
      made++;
      res.foodTrucks++;
      res.where.push({ kind: 'food', x: cx, z: cz, ang: f.ang });
    }
    if (made) used.push({ x: sp.x, z: sp.z, r: 20 });
  }

  // ---- bike-share docks, where the map has them ----------------------------------------------
  const bikeCol = M(DOCK_COLS[region.id] ?? '#7ad84a');
  for (const p of md.pois) {
    if (p.sub !== 'bicycle_rental' || res.docks >= 16 || !inside(p.x, p.z)) continue;
    const n = roads.nearest(p.x, p.z);
    const ang = n ? n.ang : 0;
    const bikes = 5 + Math.floor(rnd() * 7), len = bikes * 0.75 + 1;
    // on the spot, or nudged along/away from the street until it fits
    let f: Frame | null = null;
    for (const [du, dv] of [[0, 0], [0, 1.5], [0, -1.5], [2, 0], [-2, 0], [0, 3], [0, -3]]) {
      const c = new Frame(B, p.x + Math.cos(ang) * du - Math.sin(ang) * dv, 0, p.z + Math.sin(ang) * du + Math.cos(ang) * dv, ang);
      if (clearRect(c, len / 2, 1.0, false)) { f = c; break; }
    }
    if (!f) continue;
    f.y0 = world.terrainAt(f.cx, f.cz);
    res.docks++;
    res.where.push({ kind: 'dock', x: f.cx, z: f.cz, ang: f.ang });
    // the base rail, a docking post per bike, a kiosk totem at the end
    f.box(0, -0.6, 0, len, 0.08, 0.35, grey);
    f.box(len / 2 + 0.2, -0.6, 0, 0.45, 1.8, 0.35, bikeCol, 0.02);
    f.box(len / 2 + 0.2, -0.42, 0.9, 0.4, 0.6, 0.02, glass);
    for (let k = 0; k < bikes; k++) {
      const u = -len / 2 + 0.6 + k * 0.75;
      f.box(u, -0.6, 0.08, 0.12, 0.7, 0.16, grey);
      if (rnd() < 0.15) continue; // an empty dock
      // the bike, across the dock: two wheels, a frame, bars, a basket at the front
      for (const v of [-0.15, 0.85]) {
        const [x, z] = f.at(u, v);
        const wheel = new THREE.TorusGeometry(0.31, 0.035, 4, 12);
        B.add(wheel, tyre, new THREE.Matrix4().makeRotationY(-ang - Math.PI / 2).setPosition(x, f.y0 + 0.33, z));
      }
      f.strut([u, -0.15, 0.33], [u, 0.35, 0.7], 0.05, bikeCol);
      f.strut([u, 0.35, 0.7], [u, 0.85, 0.33], 0.05, bikeCol);
      f.strut([u, 0.35, 0.7], [u, 0.6, 0.75], 0.05, bikeCol);
      f.strut([u, -0.15, 0.33], [u, -0.1, 0.95], 0.04, bikeCol);
      f.box(u, -0.1, 0.95, 0.5, 0.04, 0.04, dark);
      f.box(u, -0.28, 0.72, 0.3, 0.2, 0.22, bikeCol);
      f.box(u, 0.62, 0.77, 0.1, 0.05, 0.22, dark);
    }
    f.rail(world, [-len / 2, -0.1, 0.97], [len / 2 - 0.2, -0.1, 0.97], 'bike dock');
    f.solid(world, -len / 2, len / 2 - 0.1, -0.7, 1.15, () => 0.9, 'bikes'); f.solid(world, len / 2 - 0.05, len / 2 + 0.45, -0.8, -0.4, () => 1.2, 'dock kiosk');
    used.push({ x: f.cx, z: f.cz, r: len / 2 + 1 });
  }
  return res;
}

const xz = (p: [number, number]) => ({ x: p[0], z: p[1] });
const xzOf = (p: [number, number]): [number, number, number] => [p[0], 0, p[1]];
