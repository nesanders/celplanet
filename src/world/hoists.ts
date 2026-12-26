import * as THREE from 'three';
import type { MapData } from '../geo/mapdata';
import { pointInRing } from '../geo/geom';
import { World, Oriented, DECK_REACH } from './collision';
import type { BuildingInfo } from './buildings';
import { openGround, type RoadIndex } from './props';
import { Paint } from './paint';
import { roofOpen, roofClear } from './highroute';
import type { Actor, Session } from '../game/session';
import { clamp, mulberry32 } from '../core/math';

// Moving lifts: window-cleaning platforms that run up and down the front of tall buildings on two
// ropes, and hoists beside the tower cranes. Skate on at the pavement, ride to the roof, or jump off
// on the way. A platform comes to whichever end you're waiting at, and runs up and down by itself
// when nobody is near.

/** half the platform's length along the wall, and how far it stands out from it (m) */
const HU = 2.6, OUT = 2.5, IN = 0.03;
const GREEN = 0x5cff6a, YELLOW = 0xffc21a, DARK = 0x3a2a6a, STEEL = 0xe8ecff;

/** a tower crane, for the hoist up its mast */
export interface CraneMast { x: number; z: number; yaw: number; base: number; deck: number; half: number }

export interface Hoist {
  /** the middle of the platform, its run along the wall and out from it */
  x: number; z: number; ang: number;
  y0: number; y1: number;
  /** the roof it goes to (none: a crane's jib) */
  roof: BuildingInfo | null;
  /** the middle of its foot, a step out from it, for the map and for placing things */
  y: number; vy: number; goal: number; wait: number; vmax: number;
  rider: boolean;
  surf: Oriented;
}

export class Hoists implements Actor {
  readonly group = new THREE.Group();
  readonly list: Hoist[] = [];
  /** the platforms, and the lamps on them */
  movers: THREE.InstancedMesh[] = [];
  private m4 = new THREE.Matrix4();
  /** the first ride of the visit */
  onRide: () => void = () => {};
  private told = false;

  constructor(private md: MapData, private world: World, infos: BuildingInfo[], groups: BuildingInfo[][], cranes: CraneMast[], private roads: RoadIndex, private P: Paint, private L: Paint, private avoid: { x: number; z: number }[], detail: number, seed: number) {
    this.group.name = 'hoists';
    const rnd = mulberry32(seed ^ 0x401f7), want = Math.round(16 * detail);
    for (const c of cranes) if (this.list.length < want) this.atCrane(c);
    const hi = (i: BuildingInfo) => i.top - world.terrainAt(i.cx, i.cz);
    const ok = (i: BuildingInfo) => !i.lobby && !i.pitched && !i.crowned && i.b.minHeight <= 1 && i.b.area >= 150 && !i.b.solid && !i.b.landmark && hi(i) >= 14 && hi(i) <= 175;
    // each chain of the high route gets one, a long chain two; then the tallest fronts about the square
    for (const g of groups) {
      let n = 0;
      for (const i of g) { if (this.list.length >= want || n >= (g.length > 5 ? 2 : 1)) break; if (ok(i) && this.atWall(i, 45)) n++; }
    }
    const rest = infos.filter(ok).map((i) => ({ i, s: Math.min(hi(i), 90) / 70 + rnd() * 1.5 })).sort((p, q) => q.s - p.s).slice(0, 500);
    for (const { i } of rest) { if (this.list.length >= want) break; this.atWall(i, 150); }
    if (this.list.length) this.build();
  }

  private far(x: number, z: number, d: number) { return this.list.every((h) => Math.hypot(h.x - x, h.z - z) > d); }

  /** one up the front of a building: open pavement at its foot, a bare wall, open roof at its top */
  private atWall(info: BuildingInfo, apart: number): boolean {
    const { world, roads } = this, ring = info.b.outer, n = ring.length / 2, lim = this.md.half - 8;
    let best: { x: number; z: number; ux: number; uz: number; nx: number; nz: number; g: number } | null = null, bs = -Infinity;
    for (let e = 0; e < n; e++) {
      const f = (e + 1) % n, ax = ring[e * 2], az = ring[e * 2 + 1], ex = ring[f * 2] - ax, ez = ring[f * 2 + 1] - az, len = Math.hypot(ex, ez);
      if (len < HU * 2 + 1.5) continue;
      const ux = ex / len, uz = ez / len, side = pointInRing(ax + ex / 2 - uz * 0.05, az + ez / 2 + ux * 0.05, ring) ? -1 : 1, nx = -uz * side, nz = ux * side;
      for (const t of [0.5, 0.28, 0.72]) {
        const s = clamp(len * t, HU + 0.6, len - HU - 0.6), wx = ax + ux * s, wz = az + uz * s;
        if (Math.abs(wx) > lim || Math.abs(wz) > lim || !this.far(wx, wz, apart)) continue;
        // (nor through a sign hung out over the pavement)
        if (this.avoid.some((q) => Math.hypot(q.x - wx, q.z - wz) < HU + 1.2)) continue;
        const at = (u: number, o: number): [number, number] => [wx + ux * u + nx * o, wz + uz * u + nz * o];
        let lo = Infinity, g = -Infinity, clear = true;
        for (const o of [0.4, 1.5, 2.6, 3.8, 5.5]) {
          for (const u of [-HU, 0, HU]) {
            const [x, z] = at(u, o);
            if (!openGround(world, x, z) || (o < 3 && roads.clearance(x, z, true) < 0.15)) { clear = false; break; }
            if (o < 3) { const y = world.terrainAt(x, z); lo = Math.min(lo, y); g = Math.max(g, y); }
          }
          if (!clear) break;
        }
        if (!clear || g - lo > 0.7) continue;
        // roll off onto open roof
        if (![1.5, 4, 6].every((o) => { const [x, z] = at(0, -o); return roofOpen(world, info, x, z) && roofClear(info, x, z, 1.4); })) continue;
        if (world.facadeClash(wx, wz, ux, uz, nx, nz, HU * 2, OUT, g, info.top + 0.5, 0.15) || this.wired(...at(0, OUT / 2), g)) continue;
        const d = roads.clearance(...at(0, 3), true), sc = -Math.min(d, 20) / 10 + len / 60;
        if (sc > bs) { bs = sc; best = { x: wx, z: wz, ux, uz, nx, nz, g }; }
      }
    }
    if (!best) return false;
    const { x, z, ux, uz, nx, nz, g } = best, y0 = g + 0.16, y1 = info.top;
    world.addFacade(x, z, ux, uz, nx, nz, HU * 2 + 0.4, OUT, y0, y1 + 3, 'hoist');
    this.add(x, z, ux, uz, nx, nz, y0, y1, info);
    world.openEdge(x, y1, z, HU + 0.4);
    // the beams over the edge of the roof, and the ropes down to the street
    const P = this.P, V = (u: number, o: number, y: number) => new THREE.Vector3(x + ux * u + nx * o, y, z + uz * u + nz * o), mid = OUT / 2;
    for (const u of [-HU + 0.25, HU - 0.25]) {
      P.bar(V(u, -1.8, y1), V(u, -0.7, y1 + 3.5), 0.1, DARK, 5); P.bar(V(u, -0.4, y1), V(u, -0.7, y1 + 3.5), 0.1, DARK, 5);
      P.bar(V(u, -1.5, y1 + 3.4), V(u, mid + 0.3, y1 + 3.6), 0.12, YELLOW, 5);
      P.box(0.7, 0.5, 0.7, V(u, -1.8, 0).x, y1 + 0.25, V(u, -1.8, 0).z, YELLOW);
      P.bar(V(u, mid, y0 + 0.1), V(u, mid, y1 + 3.55), 0.03, DARK, 3);
      // (solid, with its counterweight)
      const leg = V(u, -1.25, 0); world.add(new Oriented(leg.x, leg.z, Math.atan2(uz, ux), y1, -0.2, 0.2, -0.9, 0.9, () => 3.4, 'hoist frame'));
    }
    // green arrows up the wall between the ropes
    for (let y = g + 5; y < y1 - 2; y += y < g + 16 ? 4 : 14) this.arrow(V, y, 0.07);
    return true;
  }

  private arrow(V: (u: number, o: number, y: number) => THREE.Vector3, y: number, o: number) {
    for (const s of [-1, 1]) for (const [d, w, hex] of [[0, 0.62, DARK], [0.02, 0.36, GREEN]] as const) {
      const m = (0.62 - w) / 2, a = V(0, o + d, y + 1.0 + m), b = V(0, o + d, y + 1.0 + m + w), p = V(s * (1.05 - m), o + d, y + m), q = V(s * (1.05 - m), o + d, y + m + w);
      const T = hex === GREEN ? this.L : this.P;
      T.quad(a, b, q, p, hex); T.quad(a, p, q, b, hex);
    }
  }

  /** beside a crane's mast, up to its jib */
  private atCrane(c: CraneMast) {
    const { world } = this, cs = Math.cos(c.yaw), sn = Math.sin(c.yaw), top = c.deck;
    // (the cab hangs on the other side)
    const nx = sn, nz = -cs, x = c.x + nx * c.half, z = c.z + nz * c.half;
    let g = -Infinity, lo = Infinity;
    for (const o of [0.6, 1.6, 2.6, 4]) for (const u of [-HU, 0, HU]) {
      const px = x + cs * u + nx * o, pz = z + sn * u + nz * o, t = world.terrainAt(px, pz);
      if (world.groundAt(px, pz, t + 1) - t > 0.05 || !isNaN(world.waterAt(px, pz)) || Math.abs(px) > this.md.half - 6 || Math.abs(pz) > this.md.half - 6) return;
      // (nothing over it but the jib itself)
      if (world.groundAt(px, pz) > t + 0.05 && world.surfaceAt(px, pz)?.name !== 'crane jib') return;
      if (o < 3) { g = Math.max(g, t); lo = Math.min(lo, t); }
    }
    if (g - lo > 0.8) return;
    this.add(x, z, cs, sn, nx, nz, g + 0.16, top, null);
    const P = this.P, V = (u: number, o: number, y: number) => new THREE.Vector3(x + cs * u + nx * o, y, z + sn * u + nz * o);
    for (const u of [-0.7, 0.7]) P.bar(V(u, 0.08, g), V(u, 0.08, top - 0.2), 0.09, GREEN, 4);
    for (let y = g + 3; y < top - 1; y += 3) P.bar(V(-0.7, 0.08, y), V(0.7, 0.08, y), 0.05, DARK, 4);
    for (const u of [-HU + 0.25, HU - 0.25]) P.bar(V(u, OUT / 2, g + 0.1), V(u, OUT / 2, top + 3.55), 0.03, DARK, 3);
    P.bar(V(-HU, OUT / 2, top + 3.55), V(HU, OUT / 2, top + 3.55), 0.1, YELLOW, 5); P.bar(V(0, OUT / 2, top + 3.55), V(0, -0.3, top + 2.4), 0.09, YELLOW, 5);
  }

  /** a wire, rail or cable passes through the shaft */
  private wired(x: number, z: number, g: number) {
    for (const r of this.world.railGrid.query(x - 4, z - 4, x + 4, z + 4)) {
      if (/roof edge|gutter|ridge/.test(r.name)) continue;
      const ex = r.b.x - r.a.x, ez = r.b.z - r.a.z, l2 = ex * ex + ez * ez, t = l2 ? clamp(((x - r.a.x) * ex + (z - r.a.z) * ez) / l2, 0, 1) : 0;
      if (Math.hypot(x - r.a.x - ex * t, z - r.a.z - ez * t) < 3.2 && Math.max(r.a.y, r.b.y) > g - 0.5) return true;
    }
    return false;
  }

  private add(x: number, z: number, ux: number, uz: number, nx: number, nz: number, y0: number, y1: number, roof: BuildingInfo | null) {
    const ang = Math.atan2(uz, ux), flip = -uz * nx + ux * nz; // the frame's v axis runs out from the wall or into it
    // (its floor, and the frame at either end that the ropes hold it by)
    const mid = (flip > 0 ? 1 : -1) * OUT / 2, lo = flip > 0 ? IN : -OUT, hi = flip > 0 ? OUT : -IN;
    const surf = new Oriented(x, z, ang, y0, -HU, HU, lo, hi, (u, v) => (Math.abs(Math.abs(u) - HU + 0.25) < 0.12 && Math.abs(v - mid) < OUT / 2 - 0.1 ? 2.5 : 0), 'hoist', false, true);
    // (they don't all start together)
    const k = this.list.length;
    this.list.push({ x: x + nx * OUT / 2, z: z + nz * OUT / 2, ang: flip > 0 ? ang : ang + Math.PI, y0, y1, roof, y: k % 2 ? y1 : y0, vy: 0, goal: k % 2 ? y1 : y0, wait: 1 + (k * 1.7) % 5, vmax: clamp((y1 - y0) / 9, 4, 9), rider: false, surf });
    surf.base = k % 2 ? y1 : y0;
    const P = this.P;
    // a striped landing on the pavement
    const V = (u: number, o: number) => new THREE.Vector3(x + ux * u + nx * o, y0 - 0.1, z + uz * u + nz * o);
    for (let i = 0; i < 9; i++) { const a = -HU + (i * HU * 2) / 9, b = a + (HU * 2) / 9, hex = i % 2 ? DARK : GREEN; P.quad(V(a, OUT), V(a, OUT + 0.7), V(b, OUT + 0.7), V(b, OUT), hex); P.quad(V(a, OUT), V(b, OUT), V(b, OUT + 0.7), V(a, OUT + 0.7), hex); }
  }

  /** one platform, drawn once for each (its top at y = 0, u along the wall, v out from it) */
  private build() {
    const S = new Paint(), G = new Paint(), m = OUT / 2;
    S.box(HU * 2, 0.22, OUT - IN, 0, -0.11, 0, STEEL);
    S.box(HU * 2 - 0.5, 0.16, OUT - 0.7, 0, -0.3, 0, DARK);
    for (let i = 0; i < 10; i++) S.box((HU * 2) / 10, 0.24, 0.1, -HU + (HU * 2 * (i + 0.5)) / 10, -0.1, m + 0.03, i % 2 ? DARK : YELLOW);
    for (const u of [-HU + 0.25, HU - 0.25]) {
      for (const v of [-m + 0.2, m - 0.15]) S.bar(new THREE.Vector3(u, 0, v), new THREE.Vector3(u, 2.5, v * 0.5), 0.06, YELLOW, 5);
      S.bar(new THREE.Vector3(u, 2.5, -m * 0.55), new THREE.Vector3(u, 2.5, m * 0.55), 0.08, YELLOW, 5);
      G.box(0.4, 0.4, 0.4, u, 2.6, 0, GREEN);
    }
    // a bucket and a squeegee for the windows
    S.geo(new THREE.CylinderGeometry(0.2, 0.15, 0.34, 9), 0x2fb4ee, new THREE.Matrix4().setPosition(HU - 0.7, 0.17, m - 0.4));
    this.geo = [S, G].map((q) => q.build(null as unknown as THREE.Material)[0].geometry);
  }
  private geo: THREE.BufferGeometry[] = [];
  /** make the meshes, with the city's painted material */
  finish(mat: THREE.Material, glow: THREE.Material) {
    this.movers = this.geo.map((g, i) => {
      const m = new THREE.InstancedMesh(g, i ? glow : mat, this.list.length);
      m.name = 'hoists'; m.frustumCulled = false; this.group.add(m);
      return m;
    });
    this.pose();
  }
  private pose() {
    this.list.forEach((h, i) => { this.m4.makeRotationY(-h.ang).setPosition(h.x, h.y, h.z); for (const m of this.movers) m.setMatrixAt(i, this.m4); });
    for (const m of this.movers) m.instanceMatrix.needsUpdate = true;
  }

  /** runs after the traffic, which starts the list of moving surfaces afresh each frame */
  update(dt: number, s: Session) {
    if (!this.list.length) return;
    const p = s.player, dyn = this.world.dynamic;
    for (const h of this.list) {
      const dx = p.pos.x - h.x, dz = p.pos.z - h.z, d = Math.hypot(dx, dz);
      const over = d < 5 && h.surf.height(p.pos.x, p.pos.z) !== -Infinity;
      const rider = over && p.grounded && Math.abs(p.pos.y - h.y) < 0.4;
      const bottom = h.y - h.y0 < 0.02, top = h.y1 - h.y < 0.02;
      if (rider) {
        if (!h.rider) { h.wait = 0.6; if (bottom) h.goal = h.y1; else if (top) h.goal = h.y0; if (!this.told) { this.told = true; this.onRide(); } }
      } else {
        // a jump off a rising platform takes its speed along
        if (h.rider && !p.grounded && p.vel.y > 4 && h.vy > 0) p.vel.y += h.vy * 0.8;
        if (h.rider) h.wait = 1.2;
        // waiting for it: it comes, and stays while you're near
        if (d < 14 && p.grounded) { const end = Math.abs(p.pos.y - h.y0) < 4 ? h.y0 : Math.abs(p.pos.y - h.y1) < 4 ? h.y1 : h.goal; if (end !== h.goal) { h.goal = end; h.wait = 0; } else if (h.y === end) h.wait = Math.max(h.wait, 0.8); }
      }
      h.rider = rider;
      if (h.wait > 0) { h.wait -= dt; h.vy = 0; if (h.wait <= 0 && h.y === h.goal) h.goal = h.goal === h.y0 ? h.y1 : h.y0; } else {
        const left = h.goal - h.y, v = Math.min(h.vmax, Math.abs(h.vy) + 7 * dt, Math.sqrt(2 * 6 * Math.abs(left)) + 0.25);
        h.vy = Math.sign(left) * v;
        if (Math.abs(left) <= v * dt) { h.y = h.goal; h.vy = 0; h.wait = 3; if (rider) s.sfx('ring', p.pos); } else h.y += h.vy * dt;
      }
      h.surf.base = h.y; h.surf.from = h.y - DECK_REACH;
      // carried up or down with it; scooped up if it comes down where you stand
      if (rider || (over && p.grounded && h.y > p.pos.y && h.y - p.pos.y < 1.2)) p.pos.y = h.y;
      if (d < 70) dyn.push(h.surf);
    }
    this.pose();
  }
}
