import * as THREE from 'three';
import { nearOnly, type NearInstances } from '../render/nearinst';
import type { MapData, Road } from '../geo/mapdata';
import { World, Oriented, Rail, Grid, type Surface } from './collision';
import { Batcher } from './batcher';
import { toon } from '../render/toon';
import { mulberry32 } from '../core/math';
import { pointInRing, bounds, offsetLine } from '../geo/geom';
import { cylinderBetween } from './shapes';

// Street furniture and greenery: trees (mapped ones plus parks and street trees), lamps, walls,
// hedges and the water surface.

/** true if (x, z) is open ground (no building, deck or other surface on top of the terrain) */
export function openGround(world: World, x: number, z: number, clear = 0) {
  const t = world.terrainAt(x, z);
  if (!isNaN(world.waterAt(x, z))) return false;
  if (clear <= 0) return world.groundAt(x, z) - t < 0.05;
  // (each against the terrain under it: on a hillside the ground a metre uphill is higher anyway)
  for (const [dx, dz] of [[0, 0], [clear, 0], [-clear, 0], [0, clear], [0, -clear]]) if (world.groundAt(x + dx, z + dz) - (dx || dz ? world.terrainAt(x + dx, z + dz) : t) > 0.05) return false;
  return true;
}

/** distance from a point to the nearest road centreline edge (minus half its width), via a coarse grid */
export class RoadIndex {
  private grid = new Map<number, { r: Road; i: number }[]>();
  constructor(public roads: Road[], private cell = 20) {
    for (const r of roads) {
      const p = r.pts;
      for (let i = 0; i < p.length / 2 - 1; i++) {
        const x0 = Math.min(p[i * 2], p[i * 2 + 2]) - r.width, x1 = Math.max(p[i * 2], p[i * 2 + 2]) + r.width;
        const z0 = Math.min(p[i * 2 + 1], p[i * 2 + 3]) - r.width, z1 = Math.max(p[i * 2 + 1], p[i * 2 + 3]) + r.width;
        for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) for (let gz = Math.floor(z0 / cell); gz <= Math.floor(z1 / cell); gz++) {
          const k = gx * 100003 + gz;
          let l = this.grid.get(k);
          if (!l) this.grid.set(k, l = []);
          l.push({ r, i });
        }
      }
    }
  }
  /** the nearest road segment: its clearance, direction (atan2 dz, dx) and which side of it the point is (+1 left) */
  nearest(x: number, z: number, car = false): { d: number; ang: number; side: number; road: Road } | null {
    const l = this.grid.get(Math.floor(x / this.cell) * 100003 + Math.floor(z / this.cell));
    let best: { d: number; ang: number; side: number; road: Road } | null = null;
    if (!l) return best;
    for (const { r, i } of l) {
      if (car && !r.car) continue;
      const p = r.pts;
      const ax = p[i * 2], az = p[i * 2 + 1], bx = p[i * 2 + 2], bz = p[i * 2 + 3];
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t) - r.width / 2;
      if (!best || d < best.d) best = { d, ang: Math.atan2(dz, dx), side: Math.sign(dx * (z - az) - dz * (x - ax)) || 1, road: r };
    }
    return best;
  }
  /** clearance from the edge of the nearest road (negative = on it); `car` limits to drivable roads */
  clearance(x: number, z: number, car = false): number {
    const l = this.grid.get(Math.floor(x / this.cell) * 100003 + Math.floor(z / this.cell));
    let best = 99;
    if (!l) return best;
    for (const { r, i } of l) {
      if (car && !r.car) continue;
      const p = r.pts;
      const ax = p[i * 2], az = p[i * 2 + 1], bx = p[i * 2 + 2], bz = p[i * 2 + 3];
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t) - r.width / 2;
      if (d < best) best = d;
    }
    return best;
  }
}

/** merge non-indexed geometries' positions into one, with fresh normals */
const mergeTris = (gs: THREE.BufferGeometry[], up = false) => {
  const pos: number[] = [];
  for (const g of gs) pos.push(...(g.getAttribute('position').array as Float32Array));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // thin blades and stalks: light them like the ground they grow from, not as solids
  if (up) { const n = new Float32Array(pos.length); for (let i = 1; i < n.length; i += 3) n[i] = 1; g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); }
  else g.computeVertexNormals();
  return g;
};
const polyArea = (r: number[]) => { let a = 0; for (let i = 0, n = r.length / 2; i < n; i++) { const j = (i + 1) % n; a += r[i * 2] * r[j * 2 + 1] - r[j * 2] * r[i * 2 + 1]; } return Math.abs(a) / 2; };

/**
 * The inside of a wood: solid from the ground to the canopy, on a 2.5 m grid of cells (paths, water
 * and anything built are left open). `depth` counts cells in from the nearest open one.
 */
export class Thicket implements Surface {
  readonly cell = 2.5;
  minX: number; maxX: number; minZ: number; maxZ: number;
  name = 'woods';
  /** solid for placing things, open to the skater */
  soft = true;
  private nx: number; private nz: number;
  private top: Float32Array;
  private depth: Uint8Array;
  cells = 0;
  constructor(outer: number[], holes: number[][], world: World, ok: (x: number, z: number) => boolean) {
    const b = bounds(outer), c = this.cell;
    this.minX = b.minX; this.minZ = b.minZ;
    this.nx = Math.max(1, Math.ceil((b.maxX - b.minX) / c)); this.nz = Math.max(1, Math.ceil((b.maxZ - b.minZ) / c));
    this.maxX = this.minX + this.nx * c; this.maxZ = this.minZ + this.nz * c;
    const N = this.nx * this.nz;
    this.top = new Float32Array(N).fill(-Infinity);
    this.depth = new Uint8Array(N);
    for (let j = 0; j < this.nz; j++) for (let i = 0; i < this.nx; i++) {
      const x = this.minX + (i + 0.5) * c, z = this.minZ + (j + 0.5) * c;
      if (!pointInRing(x, z, outer) || holes.some((h) => pointInRing(x, z, h)) || !ok(x, z)) continue;
      this.top[j * this.nx + i] = world.terrainAt(x, z) + 9;
      this.cells++;
    }
    // depth: steps in from the nearest open cell (a breadth-first sweep)
    const q: number[] = [];
    for (let k = 0; k < N; k++) {
      if (this.top[k] === -Infinity) continue;
      const i = k % this.nx, j = (k / this.nx) | 0;
      const edge = i === 0 || j === 0 || i === this.nx - 1 || j === this.nz - 1 || [k - 1, k + 1, k - this.nx, k + this.nx].some((o) => this.top[o] === -Infinity);
      if (edge) { this.depth[k] = 1; q.push(k); }
    }
    for (let h = 0; h < q.length; h++) {
      const k = q[h], i = k % this.nx, d = this.depth[k];
      for (const o of [i > 0 ? k - 1 : -1, i < this.nx - 1 ? k + 1 : -1, k - this.nx, k + this.nx]) {
        if (o < 0 || o >= N || this.top[o] === -Infinity || this.depth[o]) continue;
        this.depth[o] = Math.min(255, d + 1); q.push(o);
      }
    }
  }
  height(x: number, z: number) {
    const i = Math.floor((x - this.minX) / this.cell), j = Math.floor((z - this.minZ) / this.cell);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -Infinity;
    return this.top[j * this.nx + i];
  }
  each(f: (x: number, z: number, depth: number) => void) {
    for (let j = 0; j < this.nz; j++) for (let i = 0; i < this.nx; i++) {
      const k = j * this.nx + i;
      if (this.top[k] !== -Infinity) f(this.minX + (i + 0.5) * this.cell, this.minZ + (j + 0.5) * this.cell, this.depth[k]);
    }
  }
}

export interface Props { group: THREE.Group; update(dt: number, t: number): void; setNight(k: number): void; trees: number;
  /** would leaves hide b from a? (they're not solid, but you can't see through them) */
  leaves(a: THREE.Vector3, b: THREE.Vector3): boolean;
  /** how many leafy trees, and tufts of long grass, there are within twenty-odd metres (as good as) */
  leafy(x: number, z: number): number; grassy(x: number, z: number): number }

/** the clumps a tree's head is made of: where, and how big */
const LOBES = [[0, 3.75, 0, 1.45], [0.95, 3.2, 0.3, 1.02], [-0.8, 3.3, -0.55, 1.08], [-0.25, 3.05, 0.95, 0.98], [0.35, 3.1, -0.95, 0.9], [0.15, 4.65, 0.1, 0.98]];
/** a round head of leaves, `n` fine: clumps piled on one another, dark underneath, that shade as one mass */
function canopy(n: number): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  const mid = new THREE.Vector3(0, 3.45, 0), p = new THREE.Vector3(), v = new THREE.Vector3(), o = new THREE.Vector3(), lobes = LOBES;
  for (const [x, y, z, s] of lobes) {
    // (three.js counts detail in splits of each edge: 0 is the plain icosahedron)
    const g = new THREE.IcosahedronGeometry(1, n - 1), P = g.getAttribute('position');
    o.set(x, y, z);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).normalize();
      // clumps of leaves: the same bump wherever faces meet
      const b = 1 + (n > 1 ? 0.075 * Math.sin(v.x * 7.3 + x * 9) * Math.sin(v.y * 6.1 + 1.7) * Math.sin(v.z * 6.7 + z * 5) + 0.03 * Math.sin(v.x * 13 + v.y * 11 + v.z * 17) : 0);
      p.copy(v).multiplyScalar(s * b); p.y *= 0.9; p.add(o);
      pos.push(p.x, p.y, p.z);
      // light rolls over the lobe, and over the whole head
      const f = v.clone().multiplyScalar(0.62).add(p.clone().sub(mid).normalize().multiplyScalar(0.55)).normalize();
      nor.push(f.x, f.y, f.z);
      const t = Math.max(0, Math.min(1, (p.y - 2.3) / 2.7)), k = 0.62 + 0.45 * t;
      col.push(k * (0.94 + 0.08 * t), k, k * (1.06 - 0.16 * t));
    }
  }
  return leafy(pos, nor, col);
}
/** the same from so far off that it's a dozen dots across: one skin drawn over all the clumps. (A wooded hill is thousands of trees) */
function canopyFar(): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], v = new THREE.Vector3(), P = new THREE.IcosahedronGeometry(1, 0).getAttribute('position');
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i).normalize();
    // as far out that way as any of them goes
    let far = 0; for (const [x, y, z, s] of LOBES) far = Math.max(far, x * v.x + (y - 3.6) * v.y + z * v.z + s * Math.hypot(v.x, v.y * 0.9, v.z));
    const y = 3.6 + v.y * far, t = Math.max(0, Math.min(1, (y - 2.3) / 2.7)), k = 0.62 + 0.45 * t;
    pos.push(v.x * far, y, v.z * far); nor.push(v.x, v.y, v.z);
    col.push(k * (0.94 + 0.08 * t), k, k * (1.06 - 0.16 * t));
  }
  return leafy(pos, nor, col);
}
/** a conifer: skirts of boughs, each dark where it tucks in under the next */
function conifer(sides: number, ragged: boolean, under = true): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  const tiers = ragged ? [[1.72, 1.2, 2.75], [1.45, 2.15, 3.55], [1.15, 3.1, 4.35], [0.84, 4.0, 5.15], [0.52, 4.85, 6.0]] : [[1.7, 1.3, 3.3], [1.25, 2.8, 4.6], [0.8, 4.2, 6.0]];
  tiers.forEach(([r, y0, y1], t) => {
    const m = ragged ? sides * 2 : sides, at = (i: number) => { const a = ((i % m) / m) * Math.PI * 2 + t * 0.7, out = ragged && i % 2 ? 0.74 : 1; return [Math.cos(a) * r * out, y0 + (out < 1 ? 0.22 : 0), Math.sin(a) * r * out, Math.cos(a), Math.sin(a)]; };
    for (let i = 0; i < m; i++) {
      const a = at(i), b = at(i + 1), e = r / (y1 - y0), l = Math.hypot(1, e);
      pos.push(b[0], b[1], b[2], a[0], a[1], a[2], 0, y1, 0);
      nor.push(b[3] / l, e / l, b[4] / l, a[3] / l, e / l, a[4] / l, (a[3] + b[3]) / 2 / l, e / l, (a[4] + b[4]) / 2 / l);
      for (const k of [1.08, 1.08, 0.6]) col.push(k * 0.98, k, k);
      // and the underneath
      if (!under) continue;
      pos.push(a[0], a[1], a[2], b[0], b[1], b[2], 0, y0 + 0.35, 0);
      for (let k = 0; k < 3; k++) { nor.push(0, -1, 0); col.push(0.5, 0.52, 0.6); }
    }
  });
  return leafy(pos, nor, col);
}
function leafy(pos: number[], nor: number[], col: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** the map's barrier=* values that stand up as something (anything else fence-like is a fence) */
const BARRIER_AS: Record<string, string> = {
  wall: 'wall', city_wall: 'wall', retaining_wall: 'retaining_wall', hedge: 'hedge', fence: 'fence', railing: 'fence', handrail: 'fence',
  guard_rail: 'guard_rail', jersey_barrier: 'jersey', block: 'jersey',
};

/** counts of things by where they are, on a coarse grid */
function about(l: readonly (readonly [number, number, ...unknown[]])[]) {
  const n = new Map<number, number>(), C = 16, at = (x: number, z: number) => Math.floor(x / C) * 4099 + Math.floor(z / C);
  for (const [x, z] of l) { const k = at(x, z); n.set(k, (n.get(k) ?? 0) + 1); }
  return (x: number, z: number) => { let c = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) c += n.get(at(x + i * C, z + j * C)) ?? 0; return c; };
}

export function* buildProps(md: MapData, world: World, roads: RoadIndex, groundRoads: Road[], B: Batcher, detail: number, treeOk: (x: number, z: number) => boolean = () => true): Generator<void, Props> {
  const group = new THREE.Group();
  group.name = 'props';
  const rnd = mulberry32(2024);
  // ---- trees
  // [x, z, scale, needle-leaved, evergreen]
  const trees: [number, number, number, boolean, boolean][] = [];
  const tryTree = (x: number, z: number, s: number, needle = false, evergreen = needle) => {
    if (Math.abs(x) > md.half - 2 || Math.abs(z) > md.half - 2) return;
    if (!treeOk(x, z) || !openGround(world, x, z, 1.2)) return;
    if (roads.clearance(x, z) < 0.6) return;
    trees.push([x, z, s, needle, evergreen]);
  };
  // mapped trees, as mapped: conifers where leaf_type says so
  for (const p of md.pois) if (p.kind === 'tree') tryTree(p.x, p.z, 0.8 + rnd() * 0.5, p.leaf === 'needle', p.evergreen ?? p.leaf === 'needle');
  // gardens round the houses: shrubs and flowering bushes by the walls, a hedge along the front,
  // now and then a little tree in the yard
  const garden: [number, number, number, number][] = [], hedges: [number, number, number, number, number][] = [];
  {
    const GARDEN_MAX = Math.round(16000 * detail), HEDGE_MAX = Math.round(900 * detail);
    const HOUSE = /^(house|detached|semidetached_house|bungalow|terrace|residential|farm|cabin)$/;
    const houses = md.buildings.filter((b) => !b.part && b.minHeight <= 0.5 && (HOUSE.test(b.kind) ? b.area < 500 : b.kind === 'yes' && b.area > 35 && b.area < 220 && !(b.height >= 10)));
    // the budget shared fairly: a big suburb gets fewer shrubs a house, not gardens only at one end
    const each = Math.max(1, GARDEN_MAX / Math.max(1, houses.length));
    const hedgeP = Math.min(0.45, (HEDGE_MAX / Math.max(1, houses.length)) * 1.2);
    for (const b of houses) {
      if (garden.length >= GARDEN_MAX) break;
      const r = b.outer, n = r.length / 2;
      let A = 0;
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; A += r[i * 2] * r[j * 2 + 1] - r[j * 2] * r[i * 2 + 1]; }
      const sgn = A > 0 ? 1 : -1;
      // the house's own yard: points just out from its walls
      const tries = Math.round(Math.min(14, 4 + b.area / 25));
      let placed = 0;
      const stop = Math.min(GARDEN_MAX, garden.length + Math.max(2, Math.round(each * (0.8 + rnd() * 0.6))));
      for (let t = 0; t < tries && garden.length < stop; t++) {
        const e = Math.floor(rnd() * n), f = (e + 1) % n;
        const ax = r[e * 2], az = r[e * 2 + 1], bx = r[f * 2], bz = r[f * 2 + 1], len = Math.hypot(bx - ax, bz - az);
        if (len < 1.5) continue;
        // outward normal (the ring's winding says which side that is)
        const nx = ((bz - az) / len) * sgn, nz = (-(bx - ax) / len) * sgn;
        const u = 0.15 + rnd() * 0.7, out = 1.0 + rnd() * (rnd() < 0.6 ? 1.6 : 5);
        const x = ax + (bx - ax) * u + nx * out, z = az + (bz - az) * u + nz * out;
        if (Math.abs(x) > md.half - 2 || Math.abs(z) > md.half - 2) continue;
        if (roads.clearance(x, z) < 1.6 || !openGround(world, x, z, 0.5)) continue;
        if (out > 3.5 && rnd() < 0.18) { tryTree(x, z, 0.45 + rnd() * 0.3); continue; }
        // 0 shrub, 1 flowering
        const kind = rnd() < 0.35 ? 1 : 0, sz = 0.35 + rnd() * 0.5;
        garden.push([x, z, sz, kind]);
        placed++;
        // close to the wall: a short row of them along it (foundation planting)
        if (out < 2.6) for (const step of [0.95, -0.95, 1.9]) {
          const u2 = u + step / len;
          if (garden.length >= stop || u2 < 0.05 || u2 > 0.95 || rnd() < 0.35) continue;
          const x2 = ax + (bx - ax) * u2 + nx * out, z2 = az + (bz - az) * u2 + nz * out;
          if (roads.clearance(x2, z2) < 1.6 || !openGround(world, x2, z2, 0.5)) continue;
          garden.push([x2, z2, sz * (0.85 + rnd() * 0.3), kind]);
        }
      }
      // a hedge along the side nearest the street, set back a few metres
      if (placed && hedges.length < HEDGE_MAX && rnd() < hedgeP) {
        let best = -1, bd = Infinity, bnx = 0, bnz = 0;
        for (let e = 0; e < n; e++) {
          const f = (e + 1) % n, ax = r[e * 2], az = r[e * 2 + 1], bx = r[f * 2], bz = r[f * 2 + 1], len = Math.hypot(bx - ax, bz - az);
          if (len < 4) continue;
          const nx = ((bz - az) / len) * sgn, nz = (-(bx - ax) / len) * sgn;
          const d = roads.clearance((ax + bx) / 2 + nx * 3, (az + bz) / 2 + nz * 3);
          if (d < bd) { bd = d; best = e; bnx = nx; bnz = nz; }
        }
        if (best >= 0 && bd > 2.5 && bd < 12) {
          const f = (best + 1) % n, ax = r[best * 2], az = r[best * 2 + 1], bx = r[f * 2], bz = r[f * 2 + 1];
          const off = Math.min(bd - 1.4 + 3, 3 + rnd() * 2);
          const x0 = ax + bnx * off, z0 = az + bnz * off, x1 = bx + bnx * off, z1 = bz + bnz * off;
          // only where the whole run is clear lawn
          let ok = true;
          for (let k = 0; k <= 4 && ok; k++) { const x = x0 + ((x1 - x0) * k) / 4, z = z0 + ((z1 - z0) * k) / 4; ok = openGround(world, x, z, 0.4) && roads.clearance(x, z) > 1.2; }
          if (ok) hedges.push([x0, z0, x1, z1, 0.8 + rnd() * 0.5]);
        }
      }
    }
  }
  // real woods are thickets: tall trees packed close, undergrowth between. A Thicket marks the
  // inside as taken (nothing else gets placed there) but the skater can ride in among the trunks,
  // over rough ground, bumping off the trees themselves
  const dense: [number, number, number, boolean][] = [], bushes: [number, number, number][] = [];
  // (only the trees near the player are drawn, so the budget can be generous)
  const DENSE_MAX = Math.round(14000 * detail), BUSH_MAX = Math.round(6000 * detail);
  const woods: { th: Thicket; needles: number }[] = [];
  for (const a of md.areas) {
    yield;
    if (a.kind !== 'wood' || polyArea(a.outer) < 1500) continue;
    const th = new Thicket(a.outer, a.holes, world, (x, z) => roads.clearance(x, z) > 1.8 && isNaN(world.waterAt(x, z)) && treeOk(x, z) && world.groundAt(x, z) - world.terrainAt(x, z) < 0.05);
    if (!th.cells) continue;
    world.add(th);
    woods.push({ th, needles: a.leaf === 'needle' ? 1 : a.leaf === 'mixed' ? 0.5 : 0 });
  }
  // close together near the edges and paths (what you see from the ground), sparser deep inside.
  // The budget is shared across every wood, edges first: where there isn't enough for all, the
  // insides thin out (evenly, everywhere), never whole woods left bare
  const WANT = [0.6, 0.3, 0.12], cls = (d: number) => (d <= 3 ? 0 : d <= 6 ? 1 : 2);
  const expect = [0, 0, 0];
  let edgeCells = 0;
  for (const { th } of woods) th.each((_x, _z, d) => { expect[cls(d)] += WANT[cls(d)]; if (d <= 2) edgeCells++; });
  const share = [0, 0, 0];
  let left = DENSE_MAX;
  for (let c = 0; c < 3; c++) { share[c] = expect[c] > 0 ? Math.min(1, left / expect[c]) : 0; left = Math.max(0, left - expect[c] * share[c]); }
  const bushP = 0.55 * Math.min(1, BUSH_MAX / Math.max(1, edgeCells * 0.55));
  for (const { th, needles } of woods) {
    yield;
    th.each((x, z, depth) => {
      const c = cls(depth);
      if (dense.length < DENSE_MAX && rnd() < WANT[c] * share[c]) dense.push([x + (rnd() - 0.5) * th.cell, z + (rnd() - 0.5) * th.cell, 1.35 + rnd() * 0.9, rnd() < needles]);
      if (depth <= 2 && bushes.length < BUSH_MAX && rnd() < bushP) bushes.push([x + (rnd() - 0.5) * th.cell, z + (rnd() - 0.5) * th.cell, 0.7 + rnd() * 0.6]);
    });
  }
  for (const a of md.areas) {
    yield;
    if (a.kind !== 'park' && a.kind !== 'wood' && a.kind !== 'grass') continue;
    if (a.kind === 'wood' && polyArea(a.outer) >= 1500) continue;
    const needles = a.leaf === 'needle' ? 1 : a.leaf === 'mixed' ? 0.5 : 0;
    const b = bounds(a.outer);
    const area = (b.maxX - b.minX) * (b.maxZ - b.minZ);
    const per = a.kind === 'wood' ? 45 : a.kind === 'park' ? 160 : 500;
    const n = Math.min(a.kind === 'wood' ? 500 : 200, Math.floor((area / per) * detail));
    for (let i = 0; i < n; i++) {
      const x = b.minX + rnd() * (b.maxX - b.minX), z = b.minZ + rnd() * (b.maxZ - b.minZ);
      if (pointInRing(x, z, a.outer) && !a.holes.some((h) => pointInRing(x, z, h))) tryTree(x, z, 0.8 + rnd() * 0.7, rnd() < needles);
    }
  }
  // meadows and scrub get tufts of long grass; marshes get reeds (and swamps and mangroves trees)
  const tufts: [number, number, number, number][] = [], reeds: [number, number, number][] = [];
  const TUFT_MAX = Math.round(12000 * detail), REED_MAX = Math.round(5000 * detail);
  // shared out over every meadow and marsh alike (about 3.5 blades of grass or reeds to a clump)
  let wantT = 0, wantR = 0;
  for (const a of md.areas) {
    yield;
    if (a.kind === 'wetland') wantR += polyArea(a.outer) / 18 * detail * 3.5;
    else if ((a.kind === 'grass' && a.wild) || a.kind === 'scrub') wantT += polyArea(a.outer) / 14 * detail * 3.5;
  }
  const fT = Math.min(1, TUFT_MAX / Math.max(1, wantT)), fR = Math.min(1, REED_MAX / Math.max(1, wantR));
  for (const a of md.areas) {
    yield;
    const grassy = (a.kind === 'grass' && a.wild) || a.kind === 'scrub', wet = a.kind === 'wetland';
    if (!grassy && !wet) continue;
    const b = bounds(a.outer), area = polyArea(a.outer);
    const n = Math.floor(area / (wet ? 18 : 14) * detail * (wet ? fR : fT));
    const treed = wet && /swamp|mangrove/.test(a.wet ?? '');
    for (let i = 0; i < n; i++) {
      if ((wet ? reeds.length >= REED_MAX : tufts.length >= TUFT_MAX)) break;
      const x = b.minX + rnd() * (b.maxX - b.minX), z = b.minZ + rnd() * (b.maxZ - b.minZ);
      if (!pointInRing(x, z, a.outer) || a.holes.some((h) => pointInRing(x, z, h)) || roads.clearance(x, z) < 0.4 || !openGround(world, x, z)) continue;
      // in clumps, the way it grows
      const k = 2 + Math.floor(rnd() * 4);
      for (let c = 0; c < k; c++) {
        const cx = x + (rnd() - 0.5) * 2.4, cz = z + (rnd() - 0.5) * 2.4;
        if (c && (!pointInRing(cx, cz, a.outer) || roads.clearance(cx, cz) < 0.4)) continue;
        if (wet) reeds.push([cx, cz, 0.8 + rnd() * 0.7]);
        else tufts.push([cx, cz, 1.1 + rnd() * 0.8, a.kind === 'scrub' ? 1 : 0]);
      }
      if (wet && treed && rnd() < 0.05) tryTree(x, z, 0.8 + rnd() * 0.5);
    }
  }
  // street trees along leafy streets
  for (const r of groundRoads) {
    yield;
    if (!r.car || !/residential|tertiary|secondary|living_street|unclassified/.test(r.cls) || rnd() > 0.55 * detail) continue;
    for (const sgn of [1, -1]) {
      const line = offsetLine(r.pts, sgn * (r.width / 2 + 1.6));
      let acc = rnd() * 10;
      for (let i = 0; i < line.length / 2 - 1; i++) {
        const ax = line[i * 2], az = line[i * 2 + 1], bx = line[i * 2 + 2], bz = line[i * 2 + 3];
        const len = Math.hypot(bx - ax, bz - az);
        while (acc < len) { const t = acc / len; tryTree(ax + (bx - ax) * t, az + (bz - az) * t, 0.7 + rnd() * 0.3); acc += 11 + rnd() * 6; }
        acc -= len;
      }
    }
  }
  // (open at the ends: one's in the ground, the other in the leaves)
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 2.6, 6, 1, true), trunkFar = new THREE.CylinderGeometry(0.17, 0.25, 2.6, 3, 1, true);
  for (const g of [trunkGeo, trunkFar]) g.translate(0, 1.3, 0);
  yield;
  const crownNear = canopy(2), crownGeo = canopy(1);
  yield;
  const pineNear = conifer(9, true), pineGeo = conifer(6, false);
  const solid = trees.length;
  // (each can be taken out again, should a ramp be put where it is)
  const put: NearInstances[][] = [[], [], []], slot: number[] = [], none = new THREE.Matrix4().makeScale(0, 0, 0);
  const plant = (o: Oriented, i: number, needle: boolean) => { o.gone = () => { for (const n of put[0]) n.setMatrix(i, none); for (const n of put[needle ? 2 : 1]) n.setMatrix(slot[i], none); }; world.add(o); };
  for (const [x, z, sc, needle] of dense) {
    yield;
    trees.push([x, z, sc, needle, needle]);
    // just the trunk is solid (thin, so there's room to weave between them)
    const y = world.terrainAt(x, z), r = 0.15 * sc;
    plant(new Oriented(x, z, 0, y, -r, r, -r, r, () => 2.4 * sc, 'tree'), trees.length - 1, needle);
  }
  const nBroad = trees.filter((t) => !t[3]).length, nPine = trees.length - nBroad;
  const trunks = new THREE.InstancedMesh(trunkGeo, toon(0x7a4a3a, { wind: 'trunk' }), trees.length);
  const crowns = new THREE.InstancedMesh(crownGeo, toon(0xffffff, { bands: 3, vertexColors: true, detail: true, wind: 'tree' }), Math.max(1, nBroad));
  const pines = new THREE.InstancedMesh(pineGeo, toon(0xffffff, { bands: 3, vertexColors: true, detail: true, wind: 'tree' }), Math.max(1, nPine));
  crowns.count = nBroad; pines.count = nPine;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
  const greens = ['#5fbf5a', '#4fae58', '#7fd060', '#3f9a50', '#8ccf5a', '#f08ab0'];
  const pineGreens = ['#2f7a52', '#3a8a5a', '#276a4a', '#41936a'];
  // autumn, in the temperate belts: deciduous trees turn (Sept to Nov up north, Mar to May down south)
  const lat = md.proj.lat0, month = new Date().getMonth();
  const autumn = Math.abs(lat) > 33 && Math.abs(lat) < 62 && (lat > 0 ? month >= 8 && month <= 10 : month >= 2 && month <= 4);
  const fall = ['#f0a63a', '#e8763a', '#d84a3a', '#f2c84a', '#c8843a', '#8cb84a'];
  let bi = 0, pi = 0;
  yield;
  trees.forEach(([x, z, s, needle, evergreen], i) => {
    const y = world.terrainAt(x, z);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28);
    m.compose(ps.set(x, y, z), q, sc.set(s, s * (0.9 + rnd() * 0.3), s));
    trunks.setMatrixAt(i, m); slot[i] = needle ? pi : bi;
    if (needle) {
      pines.setMatrixAt(pi, m);
      pines.setColorAt(pi++, new THREE.Color(pineGreens[Math.floor(rnd() * pineGreens.length)]));
    } else {
      crowns.setMatrixAt(bi, m);
      // the odd cherry tree in spring pink; in autumn the deciduous ones go gold and red
      crowns.setColorAt(bi++, new THREE.Color(autumn && !evergreen ? fall[Math.floor(rnd() * fall.length)] : greens[rnd() < 0.06 ? 5 : Math.floor(rnd() * 5)]));
    }
    if (i < solid) plant(new Oriented(x, z, 0, y, -0.28 * s, 0.28 * s, -0.28 * s, 0.28 * s, () => 2.4 * s, 'tree'), i, needle);
  });
  // the shapely ones close by, plainer ones from there on, and the least there can be of each of those on the next hill
  const LEAFY = detail >= 1 ? 75 : 40, HILL = detail >= 1 ? 240 : 120;
  for (const [im, fine, plain] of [[trunks, null, trunkFar], [crowns, crownNear, canopyFar()], [pines, pineNear, conifer(4, false, false)]] as [THREE.InstancedMesh, THREE.BufferGeometry | null, THREE.BufferGeometry][]) {
    if (!im.count) continue;
    im.computeBoundingSphere(); group.add(im);
    const copy = (g: THREE.BufferGeometry) => {
      const c = new THREE.InstancedMesh(g, im.material, im.count);
      c.instanceMatrix.copy(im.instanceMatrix); if (im.instanceColor) c.instanceColor = im.instanceColor.clone() as THREE.InstancedBufferAttribute;
      // (the plain ones throw the shadows for them all)
      c.boundingSphere = im.boundingSphere!.clone(); c.userData.noSun = true; group.add(c);
      return c;
    };
    // (deep in a wood the nearest few hundred hide all the rest)
    const near = fine && nearOnly(copy(fine), LEAFY), mid = nearOnly(im, HILL, fine ? LEAFY : 0, near ?? undefined), far = nearOnly(copy(plain), 450, HILL, mid);
    if (near) { near.most = detail >= 1 ? 1000 : 200; near.next = mid; }
    mid.most = detail >= 1 ? 5000 : 900; mid.next = far;
    put[im === trunks ? 0 : im === crowns ? 1 : 2].push(...(near ? [near] : []), mid, far);
  }
  // long grass: three crossed blades; reeds: a bunch of tall stalks with dark heads
  if (tufts.length) {
    const blades: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 9; k++) { const h = 0.5 + (k % 4) * 0.14, a = k * 0.7; const g = new THREE.ConeGeometry(0.07, h, 3, 1, true); g.rotateZ(0.12 + (k % 3) * 0.12); g.rotateY(a); g.translate(0.22 * Math.cos(a), h / 2, 0.22 * Math.sin(a)); blades.push(g.toNonIndexed()); }
    const tg = mergeTris(blades, true);
    const tm = new THREE.InstancedMesh(tg, toon(0xffffff, { bands: 2, wind: 'grass' }), tufts.length);
    (tm.material as THREE.Material).side = THREE.DoubleSide;
    // drawn after the solids without writing depth, so the ink-edge pass doesn't scribble over every blade
    (tm.material as THREE.Material).depthWrite = false; tm.renderOrder = 2;
    const grassCols = ['#a8d468', '#bfe07a', '#94c85c', '#d4e48a', '#e0d890'], scrubCols = ['#7a9a50', '#8aa858', '#a0a860', '#6a8a48'];
    tufts.forEach(([x, z, s, scrub], i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28);
      m.compose(ps.set(x, world.terrainAt(x, z), z), q, sc.set(s, s * (0.8 + rnd() * 0.6), s));
      tm.setMatrixAt(i, m);
      const cols = scrub ? scrubCols : grassCols;
      tm.setColorAt(i, new THREE.Color(cols[Math.floor(rnd() * cols.length)]));
    });
    tm.computeBoundingSphere(); group.add(tm); nearOnly(tm, 70);
  }
  if (reeds.length) {
    const parts: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 5; k++) {
      const a = k * 1.26, r = 0.12 + (k % 2) * 0.1, h = 1.3 + (k % 3) * 0.3;
      const stalk = new THREE.CylinderGeometry(0.02, 0.03, h, 3, 1, true); stalk.translate(Math.cos(a) * r, h / 2, Math.sin(a) * r); parts.push(stalk.toNonIndexed());
      if (k % 2 === 0) { const head = new THREE.CylinderGeometry(0.05, 0.05, 0.28, 4); head.translate(Math.cos(a) * r, h - 0.1, Math.sin(a) * r); parts.push(head.toNonIndexed()); }
    }
    const rm = new THREE.InstancedMesh(mergeTris(parts, true), toon(0xffffff, { bands: 2, wind: 'grass' }), reeds.length);
    (rm.material as THREE.Material).side = THREE.DoubleSide;
    (rm.material as THREE.Material).depthWrite = false; rm.renderOrder = 2;
    const reedCols = ['#8aa858', '#a8b868', '#c0b870', '#7a9850'];
    reeds.forEach(([x, z, s], i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28);
      m.compose(ps.set(x, world.terrainAt(x, z) - 0.05, z), q, sc.set(s, s, s));
      rm.setMatrixAt(i, m);
      rm.setColorAt(i, new THREE.Color(reedCols[Math.floor(rnd() * reedCols.length)]));
    });
    rm.computeBoundingSphere(); group.add(rm); nearOnly(rm, 90);
  }
  // undergrowth along the woods' edges
  if (bushes.length) {
    const bg = new THREE.IcosahedronGeometry(1, 0); bg.translate(0, 0.55, 0);
    const bm = new THREE.InstancedMesh(bg, toon(0xffffff, { bands: 3}), bushes.length);
    const bushCols = ['#3f8a4a', '#4f9a52', '#357a44', '#5aa858'];
    bushes.forEach(([x, z, s], i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28);
      m.compose(ps.set(x, world.terrainAt(x, z), z), q, sc.set(s * (1 + rnd() * 0.5), s * 0.8, s));
      bm.setMatrixAt(i, m);
      bm.setColorAt(i, new THREE.Color(bushCols[Math.floor(rnd() * bushCols.length)]));
    });
    bm.computeBoundingSphere(); group.add(bm); nearOnly(bm, 160);
  }

  // the gardens' shrubs (round, leafy) and flowering bushes (in blossom colours)
  if (garden.length) {
    const sg = new THREE.IcosahedronGeometry(1, 1); sg.translate(0, 0.62, 0);
    const gm = new THREE.InstancedMesh(sg, toon(0xffffff, { bands: 3}), garden.length);
    const leaf = ['#3f8a4a', '#4f9a52', '#5aa858', '#6bb85a', '#2f7a46'], bloom = ['#f27aa8', '#f4f1ea', '#f2c84a', '#b88ae8', '#ef6a5a', '#f6a0c8'];
    garden.forEach(([x, z, s, kind], i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28);
      m.compose(ps.set(x, world.terrainAt(x, z) - 0.08, z), q, sc.set(s * (1 + rnd() * 0.4), s * (0.75 + rnd() * 0.35), s));
      gm.setMatrixAt(i, m);
      gm.setColorAt(i, new THREE.Color(leaf[Math.floor(rnd() * leaf.length)]));
    });
    gm.computeBoundingSphere(); group.add(gm); nearOnly(gm, 150);
    // blossom: little clusters dotted over the top of the flowering ones
    const flowering = garden.filter((g) => g[3] === 1);
    if (flowering.length) {
      const fg = new THREE.IcosahedronGeometry(1, 0);
      const fm = new THREE.InstancedMesh(fg, toon(0xffffff, { bands: 3}), flowering.length * 5);
      let n = 0;
      for (const [x, z, sz] of flowering) {
        const c = new THREE.Color(bloom[Math.floor(rnd() * bloom.length)]), y = world.terrainAt(x, z) - 0.08;
        for (let k = 0; k < 5; k++) {
          const a = rnd() * 6.28, el = 0.35 + rnd() * 0.9;
          const r = sz * 1.02;
          ps.set(x + Math.cos(a) * Math.cos(el) * r, y + 0.62 * sz + Math.sin(el) * r * 0.9, z + Math.sin(a) * Math.cos(el) * r);
          q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28);
          m.compose(ps, q, sc.setScalar(sz * (0.16 + rnd() * 0.08)));
          fm.setMatrixAt(n, m); fm.setColorAt(n, c); n++;
        }
      }
      fm.computeBoundingSphere(); group.add(fm); nearOnly(fm, 110);
    }
  }
  // hedges: trimmed shrubs packed shoulder to shoulder along the run, so the top is lumpy, not a beam
  if (hedges.length) {
    const pts: [number, number, number, number, number][] = [];
    for (const [x0, z0, x1, z1, h] of hedges) {
      const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.round(len / 0.6)), ang = Math.atan2(x1 - x0, z1 - z0);
      for (let i = 0; i <= n; i++) pts.push([x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n, h, ang, rnd()]);
    }
    const hg = new THREE.IcosahedronGeometry(1, 1); hg.translate(0, 0.62, 0);
    const hm = new THREE.InstancedMesh(hg, toon(0xffffff, { bands: 3}), pts.length);
    pts.forEach(([x, z, h, ang, k], i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang + k);
      m.compose(ps.set(x, world.terrainAt(x, z) - 0.1, z), q, sc.set(0.5, h * (0.78 + k * 0.08), 0.45));
      hm.setMatrixAt(i, m);
      hm.setColorAt(i, new THREE.Color(k < 0.5 ? '#3a8448' : '#418c4a'));
    });
    hm.computeBoundingSphere(); group.add(hm); nearOnly(hm, 160);
  }

  // ---- street lamps: mapped ones, plus a lamp every ~32 m along bigger streets
  const lamps: [number, number, number][] = [];
  for (const p of md.pois) if (p.kind === 'lamp' && openGround(world, p.x, p.z) && roads.clearance(p.x, p.z, true) > 0.3) lamps.push([p.x, p.z, 0]);
  // a lamp already mapped near this spot? (a coarse 20 m grid of them)
  const lampCell = new Set(lamps.map(([x, z]) => `${Math.round(x / 20)},${Math.round(z / 20)}`));
  const mappedNear = (x: number, z: number) => { const i = Math.round(x / 20), j = Math.round(z / 20); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (lampCell.has(`${i + a},${j + b}`)) return true; return false; };
  // streets the map says are lit get lamps along them (where it hasn't mapped the lamps themselves);
  // when nothing says either way, bigger streets get them; streets tagged lit=no stay dark
  const anyLit = groundRoads.some((r) => r.lit !== undefined);
  for (const r of groundRoads) {
    yield;
    if (lamps.length > 2500) break;
    const want = r.lit ?? (!anyLit && lamps.length < 40 && r.car && /primary|secondary|tertiary|trunk/.test(r.cls));
    if (!want) continue;
    const gap = r.car ? 30 : 24;
    const line = offsetLine(r.pts, (r.width / 2 + 0.6) * (rnd() < 0.5 ? 1 : -1));
    let acc = rnd() * 20;
    for (let i = 0; i < line.length / 2 - 1; i++) {
      const ax = line[i * 2], az = line[i * 2 + 1], bx = line[i * 2 + 2], bz = line[i * 2 + 3];
      const len = Math.hypot(bx - ax, bz - az);
      while (acc < len) {
        const t = acc / len, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        // face the road
        if (openGround(world, x, z) && Math.abs(x) < md.half - 1 && Math.abs(z) < md.half - 1 && !mappedNear(x, z)) lamps.push([x, z, Math.atan2(-(bz - az), bx - ax)]);
        acc += gap;
      }
      acc -= len;
    }
  }
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.11, 6, 5); poleGeo.translate(0, 3, 0);
  const headGeo = new THREE.BoxGeometry(0.9, 0.22, 0.4); headGeo.translate(0.35, 6, 0);
  const poles = new THREE.InstancedMesh(poleGeo, toon(0x4a4070), lamps.length);
  const headMat = toon(0xfff3c4, { emissive: 0xffe08a, emissiveIntensity: 0 });
  const heads = new THREE.InstancedMesh(headGeo, headMat, lamps.length);
  const lit: NearInstances[] = [];
  lamps.forEach(([x, z, yaw], i) => {
    const y = world.terrainAt(x, z);
    m.compose(ps.set(x, y, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), sc.set(1, 1, 1));
    poles.setMatrixAt(i, m); heads.setMatrixAt(i, m);
    const o = new Oriented(x, z, 0, y, -0.14, 0.14, -0.14, 0.14, () => 6, 'lamp'); o.gone = () => { for (const n of lit) n.setMatrix(i, none); }; world.add(o);
  });
  for (const im of [poles, heads]) { im.computeBoundingSphere(); group.add(im); lit.push(nearOnly(im, 220)); }
  // pools of warm light on the pavement under each lamp, faded in at night
  const poolTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d')!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    for (const [a, b, c] of [[0, 0.52, 0.8], [0.52, 0.93, 0.42], [0.95, 1, 0]]) { gr.addColorStop(a, `rgba(255,212,140,${c})`); gr.addColorStop(b, `rgba(255,212,140,${c})`); }
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const poolGeo = new THREE.PlaneGeometry(9, 9); poolGeo.rotateX(-Math.PI / 2);
  const pools = new THREE.InstancedMesh(poolGeo, poolMat, Math.max(1, lamps.length));
  pools.count = lamps.length;
  lamps.forEach(([x, z, yaw], i) => {
    // centred under the lamp head, which hangs 0.35 m out over the street
    const hx = x + Math.cos(yaw) * 0.6, hz = z - Math.sin(yaw) * 0.6;
    m.compose(ps.set(hx, world.terrainAt(hx, hz) + 0.06, hz), q.identity(), sc.set(1, 1, 1));
    pools.setMatrixAt(i, m);
  });
  pools.visible = false; pools.renderOrder = 2;
  if (lamps.length) { pools.computeBoundingSphere(); group.add(pools); lit.push(nearOnly(pools, 160)); }

  // ---- walls (ledges you can grind), hedges, fences and crash barriers
  const wallMat = toon(0xe6dccd, { bands: 3 });
  const capMat = toon(0xb8acc8);
  const hedgeMat = toon(0x4fa556, { bands: 3 });
  const fenceMat = toon(0x9a8fb8);
  // a long straight run over uneven ground goes in pieces, each as straight as the ground under it
  const over = (ax: number, az: number, bx: number, bz: number, out: number[], deep = 0) => {
    const ya = world.terrainAt(ax, az), yb = world.terrainAt(bx, bz); let bend = 0;
    for (const t of [0.25, 0.5, 0.75]) bend = Math.max(bend, Math.abs(world.terrainAt(ax + (bx - ax) * t, az + (bz - az) * t) - (ya + (yb - ya) * t)));
    if (deep > 7 || bend < 0.35 || Math.hypot(bx - ax, bz - az) < 3) { out.push(bx, bz); return; }
    const mx = (ax + bx) / 2, mz = (az + bz) / 2; over(ax, az, mx, mz, out, deep + 1); over(mx, mz, bx, bz, out, deep + 1);
  };
  const follow = (p: number[]) => { const out = [p[0], p[1]]; for (let i = 0; i + 3 < p.length; i += 2) over(p[i], p[i + 1], p[i + 2], p[i + 3], out); return out; };
  /** a box from one end to the other whose top and foot follow the slope between them */
  const slant = (len: number, tall: number, th: number, ang: number, x: number, y: number, z: number, rise: number) => {
    const g = new THREE.BoxGeometry(len, tall, th);
    if (Math.abs(rise) > 0.02) { const a = g.attributes.position; for (let k = 0; k < a.count; k++) a.setY(k, a.getY(k) + (a.getX(k) / len) * rise); }
    return g.applyMatrix4(new THREE.Matrix4().makeRotationY(-ang).setPosition(x, y, z));
  };
  for (const bar of md.barriers) {
    yield;
    const p = follow(bar.pts);
    // what the map's barrier=* lines become: kerbs, gates, ditches, chains and the like are no
    // obstacle at all (a kerb drawn as a 1.4 m wall blocked streets); crash barriers are low and solid
    if (bar.old) continue; // (venues/ruins.ts)
    const kind = BARRIER_AS[bar.kind] ?? (/fence|railing|wire|mesh|pale|chain_link|handrail/.test(bar.kind) ? 'fence' : null);
    if (!kind) continue;
    const h = kind === 'wall' ? 0.9 + rnd() * 0.5 : kind === 'retaining_wall' ? 0.7 : kind === 'hedge' ? 1.1 : kind === 'jersey' ? 0.85 : kind === 'guard_rail' ? 0.75 : 1.4;
    const th = kind === 'hedge' ? 0.8 : kind === 'fence' ? 0.06 : kind === 'jersey' ? 0.55 : kind === 'guard_rail' ? 0.12 : 0.35;
    let prev: THREE.Vector3 | null = null;
    for (let i = 0; i < p.length / 2 - 1; i++) {
      const ax = p[i * 2], az = p[i * 2 + 1], bx = p[i * 2 + 2], bz = p[i * 2 + 3];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.2) continue;
      const ang = Math.atan2(bz - az, bx - ax);
      const ya = world.terrainAt(ax, az), yb = world.terrainAt(bx, bz);
      const y0 = Math.min(ya, yb), rise = yb - ya;
      // skip barriers that run across a road (gates, bollards mapped as lines)
      // (fences too: one drawn across a carriageway is a gate or a mapping slip, and it stood there
      // as a see-through panel nothing collided with)
      if (roads.clearance((ax + bx) / 2, (az + bz) / 2, true) < 0) { prev = null; continue; }
      // (nor across the way into a room)
      if (world.acrossDoorway(ax, az, bx, bz, 6)) { prev = null; continue; }
      const mat = kind === 'hedge' ? hedgeMat : kind === 'fence' || kind === 'guard_rail' ? fenceMat : wallMat;
      const top = Math.max(ya, yb) + h;
      // a garden wall the map runs into a building stops at the building
      if (world.insideBuilding((ax + bx) / 2, (ya + yb) / 2 + 0.5, (az + bz) / 2)) { prev = null; continue; }
      if (world.railHitsWall(new THREE.Vector3(ax, ya + h, az), new THREE.Vector3(bx, yb + h, bz))) { prev = null; continue; }
      B.add(slant(len, h + 0.5, th, ang, (ax + bx) / 2, (ya + yb + h - 0.5) / 2, (az + bz) / 2, rise), mat);
      // solid, thin ones included (a sampled height field needs some thickness to find them)
      const ct = Math.max(th, 0.24) / 2;
      world.add(new Oriented(ax, az, ang, y0, 0, len, -ct, ct, Math.abs(rise) < 0.02 ? () => top - y0 : (u) => ya - y0 + (rise * u) / len + h, kind));
      if (kind === 'wall' || kind === 'retaining_wall' || kind === 'jersey' || kind === 'guard_rail') {
        const a = new THREE.Vector3(ax, ya + h + 0.04, az), b = new THREE.Vector3(bx, yb + h + 0.04, bz);
        B.add(slant(len, 0.08, th + 0.1, ang, (ax + bx) / 2, (ya + yb) / 2 + h + 0.02, (az + bz) / 2, rise), capMat);
        world.addClearRail(new Rail(prev && prev.distanceTo(a) < 0.3 ? prev : a, b, 'ledge', 'coping'));
        prev = b;
      }
    }
  }

  yield;
  // ---- water surface: a plane per wet grid sample, slightly oversized so it meets the banks
  const hf = world.terrain;
  const wpos: number[] = [];
  for (let j = 0; j < hf.n; j++) for (let i = 0; i < hf.n; i++) {
    const y = world.waterY[j * hf.n + i];
    if (isNaN(y)) continue;
    const x = hf.x0 + i * hf.step, z = hf.z0 + j * hf.step, s = hf.step * (world.beach?.near[j * hf.n + i] ? 1 : 0.75); // (right in under the sand of a beach)
    const x0 = Math.max(-md.half, x - s), x1 = Math.min(md.half, x + s), z0 = Math.max(-md.half, z - s), z1 = Math.min(md.half, z + s);
    if (x1 <= x0 || z1 <= z0) continue;
    if (world.brink) {
      // (a river with falls in it runs downhill: tilted from one sample to the next, and cut off square at the edge)
      const n = hf.n, L = (di: number, dj: number) => { const a = i + di, b = j + dj; return a < 0 || b < 0 || a >= n || b >= n ? NaN : world.waterY[b * n + a]; };
      const same = (v: number) => (isNaN(v) || Math.abs(v - y) > 0.75 ? y : v), over = (v: number) => y - v > 0.75;
      const gx = (same(L(1, 0)) - same(L(-1, 0))) / 2, gz = (same(L(0, 1)) - same(L(0, -1))) / 2, h = hf.step * 0.5;
      const X0 = over(L(-1, 0)) ? x - h : x0, X1 = over(L(1, 0)) ? x + h : x1, Z0 = over(L(0, -1)) ? z - h : z0, Z1 = over(L(0, 1)) ? z + h : z1;
      const c = (px: number, pz: number) => y + (gx * (px - x) + gz * (pz - z)) / hf.step;
      wpos.push(X0, c(X0, Z0), Z0, X0, c(X0, Z1), Z1, X1, c(X1, Z0), Z0, X1, c(X1, Z0), Z0, X0, c(X0, Z1), Z1, X1, c(X1, Z1), Z1);
      continue;
    }
    wpos.push(x0, y, z0, x0, y, z1, x1, y, z0, x1, y, z0, x0, y, z1, x1, y, z1);
  }
  let waterTex: THREE.CanvasTexture | null = null;
  if (wpos.length) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#3c8fe6'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#8fd6ff'; g.lineWidth = 3; g.lineCap = 'round';
    for (let i = 0; i < 14; i++) { const x = rnd() * 128, y = rnd() * 128, l = 10 + rnd() * 18; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + l / 2, y - 4, x + l, y); g.stroke(); }
    waterTex = new THREE.CanvasTexture(c);
    waterTex.colorSpace = THREE.SRGBColorSpace;
    waterTex.wrapS = waterTex.wrapT = THREE.RepeatWrapping;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3));
    const uv: number[] = [];
    for (let k = 0; k < wpos.length; k += 3) uv.push(wpos[k] / 14, wpos[k + 2] / 14);
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    const wm = new THREE.MeshToonMaterial({ color: 0xffffff, map: waterTex, transparent: true, opacity: 0.88 });
    const mesh = new THREE.Mesh(geo, wm);
    mesh.renderOrder = 1;
    mesh.name = 'water';
    group.add(mesh);
  }
  void cylinderBetween;
  let crownsAt: Grid<number> | null = null;
  const hit: number[] = [];
  return {
    group, trees: trees.length, leafy: about(trees.filter((t) => !t[3])), grassy: about(tufts),
    leaves(a, b) {
      if (!crownsAt) { crownsAt = new Grid<number>(-md.half, md.half * 2, 16); trees.forEach(([x, z, s], i) => crownsAt!.add(i, x - 2.2 * s, z - 2.2 * s, x + 2.2 * s, z + 2.2 * s)); }
      hit.length = 0; crownsAt.query(Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z), hit);
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, q = dx * dx + dy * dy + dz * dz || 1;
      for (const i of hit) {
        const [x, z, s] = trees[i], y = world.terrainAt(x, z) + 3.6 * s, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy + (z - a.z) * dz) / q));
        if (Math.hypot(a.x + dx * t - x, a.y + dy * t - y, a.z + dz * t - z) < 1.75 * s) return true;
      }
      return false;
    },
    update(dt) { if (waterTex) { waterTex.offset.x += dt * 0.02; waterTex.offset.y += dt * 0.012; } },
    setNight(k) { headMat.emissiveIntensity = k * 1.6; poolMat.opacity = k * 0.7; pools.visible = k > 0.02; },
  };
}
