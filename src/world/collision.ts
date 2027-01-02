import type { Beach } from './beach';
import type { Fall } from './falls';
import * as THREE from 'three';
import { clamp } from '../core/math';
import { pointInRing, Pts, bounds } from '../geo/geom';
import type { Heightfield } from '../geo/elevation';
import type { Hole, Pit } from './pits';
import type { Room } from './interiors';

export interface Sink extends Hole { y(x: number, z: number): number }
export type { Room } from './interiors';

// The city is a height field, as in Tokyo Sky Riot: the ground at (x, z) is the highest surface
// covering that point, and vertical jumps in it are walls. A square mile holds thousands of
// surfaces, so they live in a uniform grid and only the cell under a point is searched.
// Decks (bridges, raised walkways) only count when you're on or above them, so you can skate under.

export interface Surface {
  height(x: number, z: number): number; // -Infinity when not covering the point
  minX: number; maxX: number; minZ: number; maxZ: number;
  /** vert ramps launch skaters straight up at the lip */
  vert?: boolean;
  /** world-space climb direction for vert ramps */
  climb?: THREE.Vector2;
  /** only solid for things at or above (top - DECK_REACH) */
  deck?: boolean;
  /** a deck that's solid right down to a floor of its own (a ramp, a parked car or a parapet upstairs in
   * a garage) counts for feet from this height up, however tall it is, and not for the floors below */
  from?: number;
  /** a deck's thickness: from (top - under) up it's solid to a head coming from below */
  under?: number;
  /** fills the space for placing things (no lamp, can or crowd inside), but anything moving through
   * at a known height (the skater, the camera) passes through it: the inside of a wood */
  soft?: boolean;
  /** soft to everything but this: courts are open to 'games', graveyards to 'trees' */
  open?: 'games' | 'trees';
  name?: string;
  /** takes away what's drawn of it (a tree or a lamp post a ramp's been built over) */
  gone?: () => void;
  /** where it is, if it moves: whoever stands on it goes with it (carry.ts) */
  pose?: Pose;
}

/** where a moving thing is and which way it's turned (as three.js turns things: +z towards +x);
 * `spin`: it goes round and round, so the view stays put */
export interface Pose { x: number; y: number; z: number; yaw: number; spin?: boolean }

/** how far below a deck's top you can be and still stand on it (ramps up to bridges) */
export const DECK_REACH = 1.25;

/** Flat-topped prism over a polygon (building roofs, platforms). */
export class PolySurface implements Surface {
  minX: number; maxX: number; minZ: number; maxZ: number;
  constructor(public outer: Pts, public holes: Pts[], public top: number, public name = 'roof', public deck = false, public under?: number) {
    const b = bounds(outer);
    this.minX = b.minX; this.maxX = b.maxX; this.minZ = b.minZ; this.maxZ = b.maxZ;
  }
  height(x: number, z: number) {
    if (x < this.minX || x > this.maxX || z < this.minZ || z > this.maxZ) return -Infinity;
    if (!pointInRing(x, z, this.outer)) return -Infinity;
    for (const h of this.holes) if (pointInRing(x, z, h)) return -Infinity;
    return this.top;
  }
}

/**
 * Room for the numbers of the thousands of boxes and walls there are to bump into, all in a row. Kept in
 * the things themselves each number's a little thing of its own to the browser, which goes through all of
 * them every time it clears up: 1.6 million, in Athens, and a phone stumbled over it for half a second.
 */
class Row { a = new Float64Array(4096); n = 0; }
let row = new Row();
const roomFor = (n: number) => { if (row.n + n > row.a.length) row = new Row(); const at = row.n; row.n += n; return at; };

/**
 * A surface defined in its own frame: u along `angle` (the climb direction for ramps), v across.
 * `prof(u, v)` returns the height above `base`, or -Infinity off the surface.
 */
export class Oriented implements Surface {
  private readonly o = roomFor(14); private readonly d = row.a;
  get minX() { return this.d[this.o]; } set minX(x: number) { this.d[this.o] = x; }
  get maxX() { return this.d[this.o + 1]; } set maxX(x: number) { this.d[this.o + 1] = x; }
  get minZ() { return this.d[this.o + 2]; } set minZ(x: number) { this.d[this.o + 2] = x; }
  get maxZ() { return this.d[this.o + 3]; } set maxZ(x: number) { this.d[this.o + 3] = x; }
  get cx() { return this.d[this.o + 4]; } set cx(x: number) { this.d[this.o + 4] = x; }
  get cz() { return this.d[this.o + 5]; } set cz(x: number) { this.d[this.o + 5] = x; }
  get c() { return this.d[this.o + 6]; } set c(x: number) { this.d[this.o + 6] = x; }
  get s() { return this.d[this.o + 7]; } set s(x: number) { this.d[this.o + 7] = x; }
  get base() { return this.d[this.o + 8]; } set base(x: number) { this.d[this.o + 8] = x; }
  get u0() { return this.d[this.o + 9]; } set u0(x: number) { this.d[this.o + 9] = x; }
  get u1() { return this.d[this.o + 10]; } set u1(x: number) { this.d[this.o + 10] = x; }
  get v0() { return this.d[this.o + 11]; } set v0(x: number) { this.d[this.o + 11] = x; }
  get v1() { return this.d[this.o + 12]; } set v1(x: number) { this.d[this.o + 12] = x; }
  get angle() { return this.d[this.o + 13]; } set angle(x: number) { this.d[this.o + 13] = x; }
  climb?: THREE.Vector2;
  under?: number;
  gone?: () => void;
  pose?: Pose;
  from?: number;
  constructor(
    cx: number, cz: number, angle: number, base: number, u0: number, u1: number, v0: number, v1: number,
    public prof: (u: number, v: number) => number, public name = 'ramp', public vert = false, public deck = false,
  ) {
    this.cx = cx; this.cz = cz; this.angle = angle; this.base = base; this.u0 = u0; this.u1 = u1; this.v0 = v0; this.v1 = v1;
    this.minX = this.minZ = Infinity; this.maxX = this.maxZ = -Infinity;
    this.c = Math.cos(angle); this.s = Math.sin(angle);
    for (const [u, v] of [[u0, v0], [u1, v0], [u0, v1], [u1, v1]]) {
      const [x, z] = this.toWorld(u, v);
      this.minX = Math.min(this.minX, x); this.maxX = Math.max(this.maxX, x);
      this.minZ = Math.min(this.minZ, z); this.maxZ = Math.max(this.maxZ, z);
    }
    if (vert) this.climb = new THREE.Vector2(this.c, this.s);
  }
  toWorld(u: number, v: number): [number, number] { return [this.cx + u * this.c - v * this.s, this.cz + u * this.s + v * this.c]; }
  local(x: number, z: number): [number, number] {
    const dx = x - this.cx, dz = z - this.cz;
    return [dx * this.c + dz * this.s, -dx * this.s + dz * this.c];
  }
  height(x: number, z: number) {
    // (asked thousands of times a frame: straight from the row. minX, maxX, minZ, maxZ, cx, cz, c, s, base, u0, u1, v0, v1)
    const d = this.d, o = this.o;
    if (x < d[o] || x > d[o + 1] || z < d[o + 2] || z > d[o + 3]) return -Infinity;
    const dx = x - d[o + 4], dz = z - d[o + 5], c = d[o + 6], s = d[o + 7];
    const u = dx * c + dz * s, v = -dx * s + dz * c;
    if (u < d[o + 9] || u > d[o + 10] || v < d[o + 11] || v > d[o + 12]) return -Infinity;
    const h = this.prof(u, v);
    return h === -Infinity ? h : d[o + 8] + h;
  }
}

/** quarter-pipe profile: circle of radius R up to height H, then a flat deck */
export function qpProfile(R: number, H: number, deck: number) {
  const dmax = Math.sqrt(R * R - (R - H) * (R - H));
  return { dmax, len: dmax + deck, f: (u: number) => (u < 0 ? -Infinity : u <= dmax ? R - Math.sqrt(Math.max(0, R * R - u * u)) : u <= dmax + deck ? H : -Infinity) };
}

export class Rail {
  private readonly o = roomFor(10); private readonly d = row.a;
  /** a lift rail: grinding uphill on it holds at least this speed (a line's way up to the roofs) */
  lift?: number;
  constructor(a: THREE.Vector3, b: THREE.Vector3, public name = 'rail', public kind: 'rail' | 'coping' | 'wire' = 'rail') {
    const { d, o } = this, x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, l = Math.sqrt(x * x + y * y + z * z), k = 1 / (l || 1);
    d[o] = a.x; d[o + 1] = a.y; d[o + 2] = a.z; d[o + 3] = b.x; d[o + 4] = b.y; d[o + 5] = b.z; d[o + 6] = x * k; d[o + 7] = y * k; d[o + 8] = z * k; d[o + 9] = l;
  }
  get ax() { return this.d[this.o]; } get ay() { return this.d[this.o + 1]; } get az() { return this.d[this.o + 2]; }
  get bx() { return this.d[this.o + 3]; } get by() { return this.d[this.o + 4]; } get bz() { return this.d[this.o + 5]; }
  get dx() { return this.d[this.o + 6]; } get dy() { return this.d[this.o + 7]; } get dz() { return this.d[this.o + 8]; }
  get len() { return this.d[this.o + 9]; }
  /** its ends, and which way it runs, each made afresh: a rail stays where it's laid, and what's asked every frame asks for the numbers */
  get a() { return new THREE.Vector3(this.ax, this.ay, this.az); } get b() { return new THREE.Vector3(this.bx, this.by, this.bz); } get dir() { return new THREE.Vector3(this.dx, this.dy, this.dz); }
  /** how far along it (0 to 1) it comes nearest to p */
  closest(p: THREE.Vector3) {
    const ux = this.bx - this.ax, uy = this.by - this.ay, uz = this.bz - this.az, l = ux * ux + uy * uy + uz * uz;
    return l ? clamp(((p.x - this.ax) * ux + (p.y - this.ay) * uy + (p.z - this.az) * uz) / l, 0, 1) : 0;
  }
  pointAt(t: number, out: THREE.Vector3) { const k = t * this.len; return out.set(this.ax + this.dx * k, this.ay + this.dy * k, this.az + this.dz * k); }
}

/** A vertical face you can wall-ride: segment a->b, outward normal n, from `base` up to `top`. */
export class WallSeg {
  private readonly o = roomFor(11); private readonly d = row.a;
  get ax() { return this.d[this.o]; } set ax(x: number) { this.d[this.o] = x; }
  get az() { return this.d[this.o + 1]; } set az(x: number) { this.d[this.o + 1] = x; }
  get dx() { return this.d[this.o + 2]; } set dx(x: number) { this.d[this.o + 2] = x; }
  get dz() { return this.d[this.o + 3]; } set dz(x: number) { this.d[this.o + 3] = x; }
  get nx() { return this.d[this.o + 4]; } set nx(x: number) { this.d[this.o + 4] = x; }
  get nz() { return this.d[this.o + 5]; } set nz(x: number) { this.d[this.o + 5] = x; }
  get len() { return this.d[this.o + 6]; } set len(x: number) { this.d[this.o + 6] = x; }
  get base() { return this.d[this.o + 7]; } set base(x: number) { this.d[this.o + 7] = x; }
  get top() { return this.d[this.o + 8]; } set top(x: number) { this.d[this.o + 8] = x; }
  get bx() { return this.d[this.o + 9]; } set bx(x: number) { this.d[this.o + 9] = x; }
  get bz() { return this.d[this.o + 10]; } set bz(x: number) { this.d[this.o + 10] = x; }
  constructor(ax: number, az: number, bx: number, bz: number, base: number, top: number, outward: 1 | -1, public name = 'wall') {
    this.ax = ax; this.az = az; this.bx = bx; this.bz = bz; this.base = base; this.top = top;
    this.len = Math.hypot(bx - ax, bz - az);
    this.dx = (bx - ax) / this.len; this.dz = (bz - az) / this.len;
    // right-hand normal (-dz, dx) times the outward sign
    this.nx = -this.dz * outward; this.nz = this.dx * outward;
  }
  along(p: THREE.Vector3) { return (p.x - this.ax) * this.dx + (p.z - this.az) * this.dz; }
  across(p: THREE.Vector3) { return (p.x - this.ax) * this.nx + (p.z - this.az) * this.nz; }
}

const NOTHING: never[] = [];
/** Uniform bucket grid over the square. */
export class Grid<T> {
  readonly n: number;
  /** (most are empty, and those all share the one list: never put anything in a cell but with `add`) */
  readonly cells: T[][];
  constructor(public x0: number, public size: number, public cell: number) {
    this.n = Math.ceil(size / cell);
    this.cells = new Array<T[]>(this.n * this.n).fill(NOTHING);
  }
  private ci(v: number) { return clamp(Math.floor((v - this.x0) / this.cell), 0, this.n - 1); }
  add(item: T, minX: number, minZ: number, maxX: number, maxZ: number) {
    const i0 = this.ci(minX), i1 = this.ci(maxX), j0 = this.ci(minZ), j1 = this.ci(maxZ);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * this.n + i, c = this.cells[k]; if (c === NOTHING) this.cells[k] = [item]; else c.push(item); }
  }
  remove(item: T, minX: number, minZ: number, maxX: number, maxZ: number) {
    const i0 = this.ci(minX), i1 = this.ci(maxX), j0 = this.ci(minZ), j1 = this.ci(maxZ);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = this.cells[j * this.n + i], k = c.indexOf(item);
      if (k >= 0) c.splice(k, 1);
    }
  }
  at(x: number, z: number): T[] { return this.cells[this.ci(z) * this.n + this.ci(x)]; }
  /** unique items in cells overlapping the rectangle */
  query(minX: number, minZ: number, maxX: number, maxZ: number, out: T[] = [], seen = new Set<T>()): T[] {
    const i0 = this.ci(minX), i1 = this.ci(maxX), j0 = this.ci(minZ), j1 = this.ci(maxZ);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      for (const it of this.cells[j * this.n + i]) if (!seen.has(it)) { seen.add(it); out.push(it); }
    }
    return out;
  }
}

/** something standing out from a building's wall (a balcony stack, a bay, a billboard, a banner):
 * a footprint centred at (x, z) running along (ux, uz) for hu either side and out from the wall
 * for hv either side of the centre, from y0 to y1 */
export interface FacadePiece { x: number; z: number; ux: number; uz: number; hu: number; hv: number; y0: number; y1: number; what: string }

/** a column of rising air: the glider climbs in it, up to y1 */
export interface Updraft { x: number; z: number; r: number; y0: number; y1: number; climb: number }

/** a way out of the square: where it meets the edge and which way that faces, half how wide it is, its floor, how long it is and how high */
export interface Gate { x: number; z: number; nx: number; nz: number; hw: number; y: number; len: number; high: number; side: 'NORTH' | 'EAST' | 'SOUTH' | 'WEST'; name: string; /** the one you came in by */ entry: boolean }

export class World {
  updrafts: Updraft[] = [];
  /** strips of floor that carry you along (escalators): the part of `on` between v0 and v1, which way, and how fast */
  belts: { on: Oriented; v0: number; v1: number; dx: number; dz: number; speed: number }[] = [];
  /** the updraft round a point, if any */
  updraftAt(x: number, y: number, z: number): Updraft | null {
    for (const u of this.updrafts) { const dx = x - u.x, dz = z - u.z; if (y > u.y0 && y < u.y1 + 3 && dx * dx + dz * dz < u.r * u.r) return u; }
    return null;
  }
  /** what stands out from the walls, so later pieces keep off earlier ones */
  readonly facade: Grid<FacadePiece>;
  /** record a piece on a wall: from the wall point (wx, wz) along (ux, uz), w wide, standing out
   * `out` along the outward normal (nx, nz) */
  addFacade(wx: number, wz: number, ux: number, uz: number, nx: number, nz: number, w: number, out: number, y0: number, y1: number, what: string) {
    const p: FacadePiece = { x: wx + nx * out / 2, z: wz + nz * out / 2, ux, uz, hu: w / 2, hv: Math.max(0.05, out / 2), y0, y1, what };
    const r = Math.hypot(p.hu, p.hv);
    this.facade.add(p, p.x - r, p.z - r, p.x + r, p.z + r);
  }
  /** the first piece already on the walls that a new one (as addFacade) would touch, with `pad` m to spare */
  facadeClash(wx: number, wz: number, ux: number, uz: number, nx: number, nz: number, w: number, out: number, y0: number, y1: number, pad = 0.4): FacadePiece | null {
    const x = wx + nx * out / 2, z = wz + nz * out / 2, hu = w / 2 + pad, hv = Math.max(0.05, out / 2) + pad, r = Math.hypot(hu, hv);
    for (const q of this.facade.query(x - r, z - r, x + r, z + r)) {
      if (q.y1 <= y0 - pad || q.y0 >= y1 + pad) continue;
      // two rectangles in plan: apart if any of their four axes separates them
      const dx = q.x - x, dz = q.z - z;
      const axes = [[ux, uz], [-uz, ux], [q.ux, q.uz], [-q.uz, q.ux]];
      let apart = false;
      for (const [ax, az] of axes) {
        const ra = hu * Math.abs(ux * ax + uz * az) + hv * Math.abs(-uz * ax + ux * az);
        const rb = q.hu * Math.abs(q.ux * ax + q.uz * az) + q.hv * Math.abs(-q.uz * ax + q.ux * az);
        if (Math.abs(dx * ax + dz * az) > ra + rb) { apart = true; break; }
      }
      if (!apart) return q;
    }
    return null;
  }
  /** rooms cut into buildings, to skate into (interiors.ts) */
  rooms: Room[] = [];
  /** the room a point is in, or within `pad` of */
  roomAt(x: number, y: number, z: number, pad = 0): Room | null {
    for (const r of this.rooms) if (x > r.minX - pad && x < r.maxX + pad && z > r.minZ - pad && z < r.maxZ + pad && y > r.y0 - 2 && y < r.y1 && (pad > 0 || r.polys.some((p) => pointInRing(x, z, p)))) return r;
    return null;
  }
  /** the doorway into a room that something w wide on a wall facing (nx, nz) would hang across, from y0 up to y1 */
  doorwayAt(x: number, z: number, nx: number, nz: number, w: number, y0 = -Infinity, y1 = Infinity) {
    for (const r of this.rooms) for (const d of r.doors) {
      const dx = x - d.x, dz = z - d.z;
      if (Math.abs(dx * nx + dz * nz) < 1 && Math.abs(-dx * nz + dz * nx) < (w + d.w) / 2 + 0.75 + (d.side ?? 0) && y0 < d.top + 1.8 && y1 > d.y) return d;
    }
    return null;
  }
  /** does this line cross the way in to a room, up to `far` metres out from its doorway? */
  acrossDoorway(ax: number, az: number, bx: number, bz: number, far = 9) {
    for (const r of this.rooms) for (const d of r.doors) {
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.5);
      for (let i = 0; i <= n; i++) {
        const x = ax + ((bx - ax) * i) / n - d.x, z = az + ((bz - az) * i) / n - d.z, o = x * d.nx + z * d.nz;
        if (o > -1 && o < far && Math.abs(-x * d.nz + z * d.nx) < d.w / 2 + 0.6) return true;
      }
    }
    return false;
  }
  readonly surfaces: Grid<Surface>;
  readonly railGrid: Grid<Rail>;
  readonly wallGrid: Grid<WallSeg>;
  /** ways out through the edge: each a stretch of level road past it (gateways.ts) */
  gates: Gate[] = [];
  /** the one a place outside the square is in, if it is; `pad`: or as near as that to its sides */
  gateAt(x: number, z: number, pad = 0): Gate | null {
    for (let i = 0; i < this.gates.length; i++) {
      const g = this.gates[i], dx = x - g.x, dz = z - g.z, d = dx * g.nx + dz * g.nz;
      if (d >= -pad && d <= g.len + pad && Math.abs(dx * g.nz - dz * g.nx) <= g.hw + pad) return g;
    }
    return null;
  }
  /** is there any ground there at all? */
  within(x: number, z: number) { return (Math.abs(x) <= this.half && Math.abs(z) <= this.half) || !!this.gateAt(x, z); }
  /** rails and walls near the focus point (what the skater checks each step) */
  rails: Rail[] = [];
  walls: WallSeg[] = [];
  /** moving surfaces (car roofs), rebuilt each frame */
  dynamic: Surface[] = [];
  allRails: Rail[] = [];
  /** water: surface height per terrain grid sample (NaN = dry) */
  waterY: Float32Array;
  /** the waterfalls, and which of those samples are close to the edge of one (falls.ts) */
  falls: Fall[] = []; brink: Uint8Array | null = null;
  /** which of those samples are the sea (1) */
  sea: Uint8Array | null = null;
  /** the lie of the beaches (beach.ts) */
  beach?: Beach;
  /** what the ground is made of, per 2 m cell (surfaces.ts); null until built */
  rough: Uint8Array | null = null;
  /** what colour the ground's painted, a 2 m square at a time, five or six bits to a colour (what's kicked up is this colour) */
  paint: Uint16Array | null = null;
  /** the surface class at a point on the ground (0 = unknown) */
  /** the ground's colour at a point, in linear light; false where it isn't known */
  tint(x: number, z: number, out: THREE.Color): boolean {
    const g = this.paint, n = Math.ceil(this.half), i = Math.floor((x + this.half) / 2), j = Math.floor((z + this.half) / 2);
    if (!g || i < 0 || j < 0 || i >= n || j >= n) return false;
    const v = g[j * n + i]; out.setRGB((v >> 11) / 31, ((v >> 5) & 63) / 63, (v & 31) / 31, THREE.SRGBColorSpace); return true;
  }
  roughAt(x: number, z: number): number {
    const g = this.rough;
    if (!g) return 0;
    const n = Math.ceil(this.half);
    const i = Math.floor((x + this.half) / 2), j = Math.floor((z + this.half) / 2);
    return i < 0 || j < 0 || i >= n || j >= n ? 0 : g[j * n + i];
  }

  constructor(public half: number, public terrain: Heightfield) {
    const size = half * 2 + 2;
    this.surfaces = new Grid<Surface>(-half - 1, size, 12);
    this.facade = new Grid<FacadePiece>(-half - 1, size, 24);
    this.railGrid = new Grid<Rail>(-half - 1, size, 24);
    this.wallGrid = new Grid<WallSeg>(-half - 1, size, 24);
    this.waterY = new Float32Array(terrain.n * terrain.n).fill(NaN);
  }

  get minX() { return -this.half; } get maxX() { return this.half; }
  get minZ() { return -this.half; } get maxZ() { return this.half; }

  add<T extends Surface>(s: T): T { this.surfaces.add(s, s.minX, s.minZ, s.maxX, s.maxZ); return s; }
  addRail(r: Rail) {
    this.railGrid.add(r, Math.min(r.ax, r.bx), Math.min(r.az, r.bz), Math.max(r.ax, r.bx), Math.max(r.az, r.bz));
    this.allRails.push(r);
    return r;
  }
  removeRail(r: Rail) {
    this.railGrid.remove(r, Math.min(r.ax, r.bx), Math.min(r.az, r.bz), Math.max(r.ax, r.bx), Math.max(r.az, r.bz));
    const k = this.allRails.indexOf(r);
    if (k >= 0) this.allRails.splice(k, 1);
  }

  /** open a way through a roof's edge: its grind rail stops short of the point (x, y, z) by r either side */
  openEdge(x: number, y: number, z: number, r: number) {
    for (const e of this.railGrid.query(x - r, z - r, x + r, z + r)) {
      if ((e.name !== 'roof edge' && e.name !== 'gutter') || Math.abs(e.ay - y) > 1.5) continue;
      const t = (x - e.ax) * e.dx + (z - e.az) * e.dz, off = Math.abs((x - e.ax) * e.dz - (z - e.az) * e.dx);
      if (off >= r || t < -r || t > e.len + r) continue;
      const h = Math.sqrt(r * r - off * off);
      if (t + h <= 0 || t - h >= e.len) continue;
      this.removeRail(e);
      if (t - h > 1) this.addRail(new Rail(e.a.clone(), e.pointAt((t - h) / e.len, new THREE.Vector3()), e.name, e.kind));
      if (e.len - t - h > 1) this.addRail(new Rail(e.pointAt((t + h) / e.len, new THREE.Vector3()), e.b.clone(), e.name, e.kind));
    }
  }

  /** where the straight a-b passes through a wall at that wall's height: fractions along it, sorted */
  wallCuts(a: THREE.Vector3, b: THREE.Vector3): number[] {
    const ws = this.wallGrid.query(Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z));
    const out: number[] = [], d1x = b.x - a.x, d1z = b.z - a.z;
    for (const w of ws) {
      const d2x = w.bx - w.ax, d2z = w.bz - w.az, den = d1x * d2z - d1z * d2x;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((w.ax - a.x) * d2z - (w.az - a.z) * d2x) / den, u = ((w.ax - a.x) * d1z - (w.az - a.z) * d1x) / den;
      if (t < 0 || t > 1 || u < -0.01 || u > 1.01) continue;
      const y = a.y + (b.y - a.y) * t;
      if (y > w.base + 0.05 && y < w.top - 0.1) out.push(t);
    }
    return out.sort((p, q) => p - q);
  }

  /** a point inside a building: under one of its roofs, well below it */
  insideBuilding(x: number, y: number, z: number) {
    for (const s of this.surfaces.at(x, z)) {
      if (!(s instanceof PolySurface) || s.deck) continue;
      if (s.height(x, z) > y + 1.5) return true;
    }
    return false;
  }

  /** a rail from a to b would run through a building (or any other wall), or sit inside one */
  railHitsWall(a: THREE.Vector3, b: THREE.Vector3) {
    if (this.wallCuts(a, b).length > 0) return true;
    for (const t of [0.5, 0.15, 0.85]) {
      if (this.insideBuilding(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t)) return true;
    }
    return false;
  }

  /**
   * Buildings' own grind edges (roof edges, gutters, ridges) have no mesh of their own, so they can
   * be cut after the fact: where one runs on into a taller neighbour, trim it at the wall and drop
   * the part inside.
   */
  *trimEdgesAtWalls(names = ['roof edge', 'gutter', 'roof ridge']) {
    let cut = 0;
    for (const r of this.allRails.slice()) {
      if (!names.includes(r.name)) continue;
      yield;
      // wholly inside a taller part of the building: nothing to reach
      const c = r.a.clone().lerp(r.b, 0.5);
      if (this.insideBuilding(c.x, c.y, c.z)) { this.removeRail(r); cut++; continue; }
      const ts = this.wallCuts(r.a, r.b).filter((t) => t > 1e-3 && t < 1 - 1e-3);
      if (!ts.length) continue;
      this.removeRail(r); cut++;
      const len = r.a.distanceTo(r.b), m = 0.3 / len, ks = [0, ...ts, 1];
      for (let i = 0; i + 1 < ks.length; i++) {
        const t0 = ks[i] + (i > 0 ? m : 0), t1 = ks[i + 1] - (i + 1 < ks.length - 1 ? m : 0);
        if ((t1 - t0) * len < 1) continue;
        const pa = new THREE.Vector3().lerpVectors(r.a, r.b, t0), pb = new THREE.Vector3().lerpVectors(r.a, r.b, t1);
        const mid = pa.clone().lerp(pb, 0.5);
        if (this.groundAt(mid.x, mid.z) > mid.y + 0.3) continue; // inside the taller building
        this.addRail(new Rail(pa, pb, r.name, r.kind));
      }
    }
    return cut;
  }

  /** add a rail, but only as far as nothing taller stands across it */
  addClearRail(r: Rail) {
    const m = Math.max(2, Math.ceil(r.len / 0.45)), at = (i: number) => r.a.clone().lerp(r.b, i / m); let from = -1;
    for (let i = 0; i <= m + 1; i++) {
      const p = i <= m ? at(i) : null; let free = !!p;
      if (p) for (const s of this.surfaces.at(p.x, p.z)) { if (s.soft) continue; const h = s.height(p.x, p.z); if (h > p.y + 0.4 && (!s.deck || h - (s.under ?? 0) < p.y + 1.6)) { free = false; break; } }
      if (free && from < 0) from = i;
      if (free || from < 0) continue;
      const n = i - 1 - from;
      if (n === m) this.addRail(r); else if ((n / m) * r.len > 1.8) { const q = new Rail(at(from), at(i - 1), r.name, r.kind); if (r.lift) q.lift = r.lift; this.addRail(q); }
      from = -1;
    }
  }

  addWall(w: WallSeg) { this.wallGrid.add(w, Math.min(w.ax, w.bx), Math.min(w.az, w.bz), Math.max(w.ax, w.bx), Math.max(w.az, w.bz)); if (w.name === 'ladder') this.ladders++; return w; }
  removeWall(w: WallSeg) { this.wallGrid.remove(w, Math.min(w.ax, w.bx), Math.min(w.az, w.bz), Math.max(w.ax, w.bx), Math.max(w.az, w.bz)); if (w.name === 'ladder') this.ladders--; }
  /** ladders standing anywhere: walls you can climb without MAG */
  ladders = 0;

  /** gather the rails and walls around a point (call once per frame, before the skater steps) */
  focus(x: number, z: number, r = 40) {
    this.rails.length = 0; this.walls.length = 0;
    this.railGrid.query(x - r, z - r, x + r, z + r, this.rails);
    this.wallGrid.query(x - r, z - r, x + r, z + r, this.walls);
  }

  /** A rail whose end touches point p (for chained grinds), other than `not`. */
  railAt(p: THREE.Vector3, not: Rail | null, eps = 0.35): { rail: Rail; atStart: boolean } | null {
    for (const r of this.railGrid.at(p.x, p.z)) {
      if (r === not) continue;
      if (r.a.distanceTo(p) < eps) return { rail: r, atStart: true };
      if (r.b.distanceTo(p) < eps) return { rail: r, atStart: false };
    }
    return null;
  }

  /** holes in the ground: bowls, pools, diggings (pits.ts) */
  readonly pits: Pit[] = [];
  private pitGrid: Grid<Pit> | null = null;
  addPit(p: Pit) { this.pits.push(p); (this.pitGrid ??= new Grid<Pit>(-this.half - 1, this.half * 2 + 2, 24)).add(p, p.minX - 1, p.minZ - 1, p.maxX + 1, p.maxZ + 1); return p; }
  /**
   * Where the ground is kept down under the floor of a room: its samples are 4 m apart, so one out in
   * the street can hold it up a good way inside. `y` is as high as it may come at a point.
   */
  readonly sinks: Sink[] = [];
  private sinkGrid: Grid<Sink> | null = null;
  addSink(s: Sink) { this.sinks.push(s); (this.sinkGrid ??= new Grid<Sink>(-this.half - 1, this.half * 2 + 2, 24)).add(s, s.minX, s.minZ, s.maxX, s.maxZ); }
  /** the pit a point is in, or within `m` of the lip of */
  pitAt(x: number, z: number, m = 0): Pit | null {
    if (this.pitGrid) for (const p of this.pitGrid.at(x, z)) if (p.aim(x, z, m)) return p;
    return null;
  }
  /** who's looking for room at the moment (see Surface.open) */
  asking: '' | 'games' | 'trees' = '';
  /** rolling over the lip of a pit, going in */
  dropsIn(x: number, z: number, v: THREE.Vector3): boolean {
    const p = this.pitGrid && this.pitAt(x, z);
    return !!p && v.x * p.climb.x + v.z * p.climb.y < 0;
  }
  terrainAt(x: number, z: number) {
    let y = this.terrain.at(x, z);
    if (this.sinkGrid) for (const s of this.sinkGrid.at(x, z)) if (x > s.minX && x < s.maxX && z > s.minZ && z < s.maxZ && pointInRing(x, z, s.outer)) y = Math.min(y, s.y(x, z));
    if (this.pitGrid) for (const p of this.pitGrid.at(x, z)) { const d = p.depth(x, z); if (d > 0) return y - d; }
    return y;
  }

  /** water surface height at (x, z), or NaN */
  waterAt(x: number, z: number) {
    if (this.pitGrid) { const p = this.pitAt(x, z); if (p) return p.water; }
    const t = this.terrain;
    const i = Math.round((x - t.x0) / t.step), j = Math.round((z - t.z0) / t.step);
    if (i < 0 || j < 0 || i >= t.n || j >= t.n) return NaN;
    return this.waterY[j * t.n + i];
  }

  /**
   * The water's surface as drawn over (x, z), NaN where there's none. waterAt goes by the nearest
   * grid sample, but each sample's sheet of water reaches 0.75 of a step out, over the foot of the
   * bank sloping down between a dry sample and a wet one: this counts that too.
   */
  floodAt(x: number, z: number): number {
    const t = this.terrain, u = (x - t.x0) / t.step, v = (z - t.z0) / t.step, i0 = Math.floor(u), j0 = Math.floor(v);
    const here = this.waterAt(x, z); let top = here;
    for (let j = j0; j <= j0 + 1; j++) for (let i = i0; i <= i0 + 1; i++) {
      if (i < 0 || j < 0 || i >= t.n || j >= t.n || Math.abs(u - i) > 0.75 || Math.abs(v - j) > 0.75) continue;
      const y = this.waterY[j * t.n + i];
      // (at the foot of a waterfall the water overhead isn't what you're standing in)
      if (this.brink && !isNaN(y) && !isNaN(top) && Math.abs(y - top) > 0.8) { if (isNaN(here)) top = Math.min(top, y); continue; }
      if (!isNaN(y) && !(top >= y)) top = y;
    }
    return !isNaN(top) && this.terrainAt(x, z) < top ? top : NaN;
  }
  /** standing at height y here would be standing in water (a bridge or a quay above it is dry) */
  inWater(x: number, z: number, y: number) { return y < this.floodAt(x, z) - 0.1; }

  /**
   * Ground height under (x, z) for something whose feet are at `y` (decks above y + reach are
   * ignored, so you can pass under bridges). Outside the square the ground is a tall wall.
   */
  groundAt(x: number, z: number, y = Infinity): number {
    const hw = this.half;
    if (x < -hw || x > hw || z < -hw || z > hw) { const g = this.gates.length ? this.gateAt(x, z) : null; return g ? g.y : this.terrain.at(x, z) + 80; }
    let h = this.terrainAt(x, z);
    const cell = this.surfaces.at(x, z);
    for (let i = 0; i < cell.length; i++) {
      const s = cell[i];
      if (s.soft && (y !== Infinity || (s.open && s.open === this.asking))) continue;
      const v = s.height(x, z);
      if (v > h && (!s.deck || y >= (s.from ?? v - DECK_REACH))) h = v;
    }
    const dyn = this.dynamic;
    for (let i = 0; i < dyn.length; i++) {
      const v = dyn[i].height(x, z);
      if (v > h && (!dyn[i].deck || y >= (dyn[i].from ?? v - DECK_REACH))) h = v;
    }
    return h;
  }

  /**
   * The underside of the lowest deck overhead for something whose feet are at `y` (a canopy, a
   * bridge, a raised part): decks are passed under, not through, so a head coming up stops here.
   */
  ceilingAt(x: number, z: number, y: number): number {
    let c = Infinity;
    if (x < -this.half || x > this.half || z < -this.half || z > this.half) { const g = this.gates.length ? this.gateAt(x, z) : null; return g ? g.y + g.high : c; }
    const cell = this.surfaces.at(x, z);
    for (let i = 0; i < cell.length; i++) {
      const s = cell[i];
      if (!s.deck || s.soft) continue;
      const v = s.height(x, z);
      if (v === -Infinity || y >= (s.from ?? v - DECK_REACH)) continue;
      const u = v - (s.under ?? 0.3);
      if (u < c) c = u;
    }
    return c;
  }

  /** the topmost surface at a point (null = terrain) */
  surfaceAt(x: number, z: number, y = Infinity): Surface | null {
    // (a pit counts to just past its lip, as a ramp does to the back of its deck)
    let best: Surface | null = this.pitGrid && this.pitAt(x, z, 0.6);
    let h = this.terrainAt(x, z) + 0.0001;
    for (const s of this.surfaces.at(x, z)) {
      if (s.soft && (y !== Infinity || (s.open && s.open === this.asking))) continue;
      const v = s.height(x, z);
      if (v >= h && (!s.deck || y >= (s.from ?? v - DECK_REACH))) { h = v; best = s; }
    }
    for (const s of this.dynamic) {
      const v = s.height(x, z);
      if (v >= h && (!s.deck || y >= (s.from ?? v - DECK_REACH))) { h = v; best = s; }
    }
    return best;
  }

  /** Surface normal using one-sided differences that avoid stepping across walls. */
  normalAt(x: number, z: number, out: THREE.Vector3, y = Infinity): THREE.Vector3 {
    const e = 0.04;
    // (hard under a pit's lip, go by the wall just below: the flat beyond isn't what you're on)
    if (this.pitGrid) { const p = this.pitAt(x, z); if (p && p.edge < 0.06) { x -= p.climb.x * 0.07; z -= p.climb.y * 0.07; } }
    const h0 = this.groundAt(x, z, y);
    const hxp = this.groundAt(x + e, z, y) - h0;
    const hxm = h0 - this.groundAt(x - e, z, y);
    const hzp = this.groundAt(x, z + e, y) - h0;
    const hzm = h0 - this.groundAt(x, z - e, y);
    const gx = Math.abs(hxp) < Math.abs(hxm) ? hxp : hxm;
    const gz = Math.abs(hzp) < Math.abs(hzm) ? hzp : hzm;
    const sx = clamp(gx / e, -6, 6), sz = clamp(gz / e, -6, 6);
    return out.set(-sx, 1, -sz).normalize();
  }

  /**
   * Direction (x, z) pointing out of the wall the point (x, z) is pushing into, found by probing
   * the ground around it. Used to slide along facades at any angle.
   */
  wallNormal(x: number, z: number, y: number, out: THREE.Vector2, r = 0.5, step = 0.5): boolean {
    let sx = 0, sz = 0, n = 0;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
      if (this.groundAt(x + dx * r, z + dz * r, y) - y > step) { sx -= dx; sz -= dz; n++; }
    }
    if (!n || Math.hypot(sx, sz) < 1e-3) return false;
    out.set(sx, sz).normalize();
    return true;
  }
}

/** no tree or lamp post comes up through a ramp: whatever's in the way of one goes */
export function clearRamps(w: World) {
  const seen = new Set<Surface>();
  for (const cell of w.surfaces.cells) for (const r of cell) if (r instanceof Oriented && (r.name === 'qp' || r.name === 'kicker' || r.name === 'funbox')) seen.add(r);
  for (const r of seen as Set<Oriented>) for (const s of w.surfaces.query(r.minX - 0.5, r.minZ - 0.5, r.maxX + 0.5, r.maxZ + 0.5)) {
    if (!s.gone || !(s instanceof Oriented)) continue;
    const [u, v] = r.local(s.cx, s.cz);
    if (u < r.u0 - 0.4 || u > r.u1 + 0.4 || v < r.v0 - 0.4 || v > r.v1 + 0.4 || s.base + 1 < r.base || s.base > r.base + 3) continue;
    s.gone(); w.surfaces.remove(s, s.minX, s.minZ, s.maxX, s.maxZ);
  }
}

/**
 * something big stands there: a building, a stage, a pool's edge. Benches, trees, ramps and the like don't count:
 * there are fewer of those on a phone, and what's placed by this has to be in the same place on both
 */
export function builtOn(w: World, x: number, z: number): boolean {
  const t = w.terrainAt(x, z);
  return w.surfaces.query(x, z, x, z).some((s) => !/^(qp|bank|funbox|kicker|ledge|pad|pole|tree)$/.test(s.name ?? '') && Math.min(s.maxX - s.minX, s.maxZ - s.minZ) > 2.6 && s.height(x, z) > t + 0.12);
}

export { bounds };
