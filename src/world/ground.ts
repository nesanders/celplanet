import { freeNow } from '../core/free';
import { addWet } from '../render/wet';
import { gradeBeaches } from './beach';
import { carveCliffs, edges, terraces } from './falls';
import * as THREE from 'three';
import { still } from '../render/squeeze';
import { hasField, zone } from '../geo/aero';
import type { MapData, Area, Road } from '../geo/mapdata';
import type { Terrain } from '../geo/elevation';
import { pointInRing, bounds, Pts, segDist, RingIndex } from '../geo/geom';
import { World } from './collision';
import { cutPits } from './pits';
import { toon } from '../render/toon';
import { addGroundDetail } from '../render/streetart';
import { mulberry32 } from '../core/math';
import { bbox, GroundInk, GroundPainter, letters, PAINT, sheet, type GroundMap, type InkOpts } from './groundart';
import type { FromInk, ToInk } from './groundworker';
export { PAINT };

// The ground: real terrain from the DEM, lakes and rivers cut into it, and one big painted map
// texture (land cover, roads with their markings, plazas, cast shadows) draped over it.

/**
 * Mark water on the terrain grid (OSM water areas, rivers and the sea from the DEM), level each
 * water body at its lowest shore, and carve its bed below that.
 */
/**
 * Canals and rivers aren't levelled as one body: a city's canal network spans ground that the
 * elevation data puts anywhere from 0 to 8 m, and one level at its lowest bank sank most canals
 * (and their bridges) 5-8 m below the street. A narrow body (nearly every cell within 60 m of a
 * bank) takes its level from the banks near each cell instead (the lowest within 40 m, less
 * 0.6 m), then is only ever lowered until neighbouring cells differ by at most 0.12 m, so it never
 * floods a bank and the steps between the flat water tiles stay invisible. Lakes and the sea stay
 * flat. Returns false (leaving the levels alone) for a body that isn't channel-like.
 */
function channelLevels(hf: Terrain['hf'], wet: Uint8Array, cells: number[], out: Float32Array, drop: number): boolean {
  const n = hf.n, inBody = new Set(cells);
  // distance (in cells) from the nearest bank, by a breadth-first walk in from the shore
  const dist = new Map<number, number>(), shore: number[] = [];
  let q: number[] = [];
  for (const c of cells) {
    const ci = c % n, cj = (c / n) | 0;
    let edge = false;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ii = ci + di, jj = cj + dj;
      if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
      const nk = jj * n + ii;
      if (!wet[nk]) { edge = true; shore.push(nk); }
    }
    if (edge) { dist.set(c, 0); q.push(c); }
  }
  for (let d = 1; q.length; d++) {
    const nq: number[] = [];
    for (const c of q) {
      const ci = c % n, cj = (c / n) | 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ii = ci + di, jj = cj + dj, nk = jj * n + ii;
        if (ii < 0 || jj < 0 || ii >= n || jj >= n || !inBody.has(nk) || dist.has(nk)) continue;
        dist.set(nk, d); nq.push(nk);
      }
    }
    q = nq;
  }
  const R = Math.ceil(60 / hf.step);
  let near = 0;
  for (const c of cells) if ((dist.get(c) ?? Infinity) <= R) near++;
  if (near < cells.length * 0.9 || cells.length < 4) return false;
  // the lowest bank near each cell (a coarse bucket grid of the shore samples keeps it quick)
  const r = Math.ceil(40 / hf.step), B = 8, nb = Math.ceil(n / B);
  const buckets = new Map<number, number[]>();
  for (const s of new Set(shore)) { const k = Math.floor((s % n) / B) + Math.floor(((s / n) | 0) / B) * nb; let l = buckets.get(k); if (!l) buckets.set(k, l = []); l.push(s); }
  const lv = new Map<number, number>();
  for (const c of cells) {
    const ci = c % n, cj = (c / n) | 0;
    let m = Infinity;
    for (let bj = Math.floor((cj - r) / B); bj <= Math.floor((cj + r) / B); bj++) for (let bi = Math.floor((ci - r) / B); bi <= Math.floor((ci + r) / B); bi++) {
      for (const s of buckets.get(bi + bj * nb) ?? []) {
        const si = s % n, sj = (s / n) | 0;
        if ((si - ci) * (si - ci) + (sj - cj) * (sj - cj) <= r * r && hf.data[s] < m) m = hf.data[s];
      }
    }
    lv.set(c, m - drop);
  }
  // only ever lowered: no step between neighbours over 0.12 m (cells with no bank in reach take
  // their level from the nearest that has one)
  for (let pass = 0, moved = true; pass < 400 && moved; pass++) {
    moved = false;
    const order = pass % 2 ? cells : [...cells].reverse();
    for (const c of order) {
      const ci = c % n, cj = (c / n) | 0;
      let v = lv.get(c)!;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nk = (cj + dj) * n + ci + di;
        const o = lv.get(nk);
        if (o !== undefined && o + 0.12 < v) v = o + 0.12;
      }
      if (v < lv.get(c)!) { lv.set(c, v); moved = true; }
    }
  }
  for (const c of cells) { const v = lv.get(c)!; if (!isFinite(v)) return false; }
  for (const c of cells) out[c] = lv.get(c)!;
  return true;
}

/** how far a city canal sits below its banks, and how far the wet cut reaches past the mapped edge */
export const QUAY_DROP = 1.3, QUAY_PAD = 2.2;

/** the samples within 8 m of a street */
function streetCells(md: MapData, hf: Terrain['hf']): Uint8Array {
  const n = hf.n, on = new Uint8Array(n * n);
  for (const r of md.roads) if (r.car && !r.bridge) for (let k = 0; k + 3 < r.pts.length; k += 2) {
    const dx = r.pts[k + 2] - r.pts[k], dz = r.pts[k + 3] - r.pts[k + 1], m = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 4));
    for (let e = 0; e <= m; e++) {
      const i = Math.round((r.pts[k] + (dx * e) / m - hf.x0) / hf.step), j = Math.round((r.pts[k + 1] + (dz * e) / m - hf.z0) / hf.step);
      for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) if (i + di >= 0 && j + dj >= 0 && i + di < n && j + dj < n) on[(j + dj) * n + i + di] = 1;
    }
  }
  return on;
}

/**
 * Rivers, canals and the sea cut into the terrain and levelled. A body with streets and buildings
 * along most of its banks is a city canal or river: it sits deeper (QUAY_DROP below the banks rather
 * than 0.6 m) and its cut reaches QUAY_PAD past the mapped edge, so the 4 m grid's sloping bank is
 * under water at the edge itself, where quays.ts stands a vertical quay wall. Returns which samples
 * belong to such bodies.
 */
export function* carveWater(world: World, md: MapData, terrain: Terrain): Generator<void, Uint8Array> {
  const hf = terrain.hf, n = hf.n;
  // 1 = mapped water (areas, wide waterways), 2 = the sea; pad = within QUAY_PAD outside a mapped edge
  const wet = new Uint8Array(n * n), pad = new Uint8Array(n * n);
  const waterAreas = md.areas.filter((a) => a.kind === 'water');
  const boxes = waterAreas.map((a) => bounds(a.outer));
  // (an outline at a time, a row of the grid at a time: only the few edges at that height matter)
  for (const [k, a] of waterAreas.entries()) {
    const b = boxes[k], outer = new RingIndex(a.outer), holes = a.holes.map((h) => new RingIndex(h));
    const i0 = Math.max(0, Math.floor((b.minX - hf.x0) / hf.step)), i1 = Math.min(n - 1, Math.ceil((b.maxX - hf.x0) / hf.step));
    const j0 = Math.max(0, Math.floor((b.minZ - hf.z0) / hf.step)), j1 = Math.min(n - 1, Math.ceil((b.maxZ - hf.z0) / hf.step));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = hf.x0 + i * hf.step, z = hf.z0 + j * hf.step;
      if (wet[j * n + i] || x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
      if (outer.has(x, z) && !holes.some((h) => h.has(x, z))) wet[j * n + i] = 1;
    }
    yield;
  }
  const band = (p: Pts, r: number, set: Uint8Array, closed = false) => {
    const m = p.length / 2;
    for (let s = 0; s < (closed ? m : m - 1); s++) {
      const ax = p[s * 2], az = p[s * 2 + 1], bx = p[((s + 1) % m) * 2], bz = p[((s + 1) % m) * 2 + 1];
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - r - hf.x0) / hf.step)), i1 = Math.min(n - 1, Math.ceil((Math.max(ax, bx) + r - hf.x0) / hf.step));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - r - hf.z0) / hf.step)), j1 = Math.min(n - 1, Math.ceil((Math.max(az, bz) + r - hf.z0) / hf.step));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        if (segDist(hf.x0 + i * hf.step, hf.z0 + j * hf.step, ax, az, bx, bz)[0] <= r) set[j * n + i] = 1;
      }
    }
  };
  for (const wl of md.waterlines) {
    if (wl.width < 5) continue;
    band(wl.pts, wl.width / 2, wet);
    band(wl.pts, wl.width / 2 + QUAY_PAD, pad);
  }
  for (const a of waterAreas) { for (const ring of [a.outer, ...a.holes]) band(ring, QUAY_PAD, pad, true); yield; }
  // what's built up: within 20 m of a building or a street
  const built = new Uint8Array(n * n);
  {
    const R = 5;
    const mark = (x: number, z: number) => {
      const i = Math.round((x - hf.x0) / hf.step), j = Math.round((z - hf.z0) / hf.step);
      for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
        const ii = i + di, jj = j + dj;
        if (ii >= 0 && jj >= 0 && ii < n && jj < n) built[jj * n + ii] = 1;
      }
    };
    const along = (p: Pts, closed: boolean) => {
      const m = p.length / 2;
      for (let s = 0; s < (closed ? m : m - 1); s++) {
        const ax = p[s * 2], az = p[s * 2 + 1], bx = p[((s + 1) % m) * 2], bz = p[((s + 1) % m) * 2 + 1];
        const k = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 8));
        for (let t = 0; t <= k; t++) mark(ax + (bx - ax) * t / k, az + (bz - az) * t / k);
      }
    };
    let tick = 0;
    for (const b of md.buildings) { along(b.outer, true); if (++tick % 200 === 0) yield; }
    for (const r of md.roads) if (!r.bridge && r.cls !== 'path' && r.cls !== 'track') { along(r.pts, false); if (++tick % 100 === 0) yield; }
  }
  // the sea: deep negative DEM heights, or the far side of the mapped coastline, with no streets
  // or buildings nearby
  {
    const landGrid = new Uint8Array(n * n);
    const mark = (x: number, z: number) => {
      const i = Math.round((x - hf.x0) / hf.step), j = Math.round((z - hf.z0) / hf.step);
      for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) {
        const ii = i + di, jj = j + dj;
        if (ii >= 0 && jj >= 0 && ii < n && jj < n) landGrid[jj * n + ii] = 1;
      }
    };
    for (const b of md.buildings) if (!b.traced) for (let k = 0; k < b.outer.length; k += 2) mark(b.outer[k], b.outer[k + 1]);
    for (const r of md.roads) if (!r.bridge) for (let k = 0; k < r.pts.length; k += 2) mark(r.pts[k], r.pts[k + 1]);
    // (what was only traced from the air may be a ship: it holds off the DEM, not the coastline)
    const mappedLand = landGrid.slice();
    for (const b of md.buildings) if (b.traced) for (let k = 0; k < b.outer.length; k += 2) mark(b.outer[k], b.outer[k + 1]);
    // (nor is a park, a golf course or a field the sea, however low the heights put it)
    if (terrain.ok && terrain.raw.data.some((v) => v < -2)) for (const a of md.areas) {
      if (!/^(park|grass|farmland|wood|scrub|pitch|industrial|school|parking|snow)$/.test(a.kind)) continue; const b = bbox(a, a.outer);
      for (let j = Math.max(0, Math.ceil((b.minZ - hf.z0) / hf.step)); j <= Math.min(n - 1, (b.maxZ - hf.z0) / hf.step); j++) for (let i = Math.max(0, Math.ceil((b.minX - hf.x0) / hf.step)); i <= Math.min(n - 1, (b.maxX - hf.x0) / hf.step); i++) if (terrain.raw.data[j * n + i] < -2 && pointInRing(hf.x0 + i * hf.step, hf.z0 + j * hf.step, a.outer)) landGrid[j * n + i] = 1;
    }
    if (terrain.ok) for (let k = 0; k < n * n; k++) if (terrain.raw.data[k] < -2 && !landGrid[k] && !wet[k]) wet[k] = 2;
    // the DEM isn't always right near the shore (off Copacabana it reads 20 m of dry land a long way
    // out to sea), but the coastline is: it runs with the land on its left
    if (md.coast?.length) {
      for (const k of seaFromCoast(md.coast, hf, mappedLand)) if (!wet[k]) wet[k] = 2;
      const at = (v: number, o: number) => Math.max(0, Math.min(n - 1, Math.round((v - o) / hf.step)));
      md.buildings = md.buildings.filter((b) => {
        if (!b.traced) return true;
        let sea = 0;
        for (let k = 0; k < b.outer.length; k += 2) if (wet[at(b.outer[k + 1], hf.z0) * n + at(b.outer[k], hf.x0)] === 2) sea++;
        return sea < b.outer.length / 4;
      });
    }
  }
  yield;
  // (airfields are dry, whatever the heights or an old outline say)
  if (hasField(md.aero)) { const on = zone(md.aero, md.half, 4, 14, 6), by = zone(md.aero, md.half, 4, 70, 40); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (wet[j * n + i] && (on(hf.x0 + i * hf.step, hf.z0 + j * hf.step) || (wet[j * n + i] === 2 && !md.coast?.length && by(hf.x0 + i * hf.step, hf.z0 + j * hf.step)))) wet[j * n + i] = 0; }
  world.sea = wet.map((w) => (w === 2 ? 1 : 0));
  const urban = new Uint8Array(n * n);
  // connected bodies, each levelled at its lowest dry neighbour
  const comp = new Int32Array(n * n).fill(-1);
  const stack: number[] = [];
  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let id = 0, streets: Uint8Array | null = null;
  for (let k = 0; k < n * n; k++) {
    if (!wet[k] || comp[k] >= 0) continue;
    const cells: number[] = [];
    let inner = Infinity, mapped = 0;
    stack.push(k); comp[k] = id;
    while (stack.length) {
      const c = stack.pop()!;
      cells.push(c);
      if (wet[c] === 1) mapped++;
      const ci = c % n, cj = (c / n) | 0;
      for (const [di, dj] of N4) {
        const ii = ci + di, jj = cj + dj;
        if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
        const nk = jj * n + ii;
        if (wet[nk] && comp[nk] < 0) { comp[nk] = id; stack.push(nk); }
      }
    }
    const shoreOf = () => {
      const s = new Set<number>();
      for (const c of cells) {
        const ci = c % n, cj = (c / n) | 0;
        for (const [di, dj] of N4) {
          const ii = ci + di, jj = cj + dj;
          if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
          const nk = jj * n + ii;
          if (!wet[nk]) s.add(nk);
        }
      }
      return s;
    };
    let shoreCells = shoreOf();
    let builtN = 0;
    for (const s of shoreCells) if (built[s]) builtN++;
    // a city's canal or river: mostly mapped water, banks mostly built up, bigger than a fountain
    const city = mapped > cells.length * 0.5 && cells.length >= 30 && shoreCells.size > 0 && builtN >= shoreCells.size * 0.5;
    if (city) {
      // the cut reaches past the mapped edge, so the wall there stands in water
      const q = [...cells];
      while (q.length) {
        const c = q.pop()!;
        const ci = c % n, cj = (c / n) | 0;
        for (const [di, dj] of N4) {
          const ii = ci + di, jj = cj + dj;
          if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
          const nk = jj * n + ii;
          if (!wet[nk] && pad[nk] && comp[nk] < 0) { wet[nk] = 1; comp[nk] = id; cells.push(nk); q.push(nk); }
        }
      }
      shoreCells = shoreOf();
      for (const c of cells) urban[c] = 1;
    }
    let shore = Infinity;
    for (const s of shoreCells) shore = Math.min(shore, hf.data[s]);
    for (const c of cells) inner = Math.min(inner, hf.data[c]);
    const drop = city ? QUAY_DROP : 0.6;
    const level = (shore < Infinity ? shore : inner) - drop;
    // (waterfalls in it: a level for each stretch between them, and cliffs for the water to come down)
    const cut = terraces(hf, comp, id, cells, wet, city, md.fallMarks ?? [], md.waterlines, world.waterY);
    if (cut) {
      carveCliffs(hf, wet, cells, world.waterY, cut, streets ??= streetCells(md, hf));
      world.falls.push(...edges(hf, cells, world.waterY, cut, world.brink ??= new Uint8Array(n * n), md.fallMarks ?? []));
    } else if (!(shore < Infinity) || !channelLevels(hf, wet, cells, world.waterY, drop)) for (const c of cells) world.waterY[c] = level;
    for (const c of cells) hf.data[c] = world.waterY[c] - 2.2;
    id++;
  }
  // (what's painted beside falling water: steep bits touching the water are rock, not water)
  md.cliffInk = undefined;
  if (world.brink) {
    const ink: number[] = [], w = world.waterY, d = hf.data;
    for (let j = 1; j < n - 2; j++) for (let i = 1; i < n - 2; i++) {
      const k = j * n + i, a = d[k], b = d[k + 1], c = d[k + n], e = d[k + n + 1];
      if (Math.max(a, b, c, e) - Math.min(a, b, c, e) < 5) continue;
      let near = false; for (let q = -3; q <= 4 && !near; q++) for (let p = -3; p <= 4; p++) if (!isNaN(w[k + q * n + p] ?? NaN)) { near = true; break; }
      if (near) ink.push(hf.x0 + i * hf.step, hf.z0 + j * hf.step);
    }
    if (ink.length) md.cliffInk = ink;
  }
  gradeBeaches(md, world, urban);
  return urban;
}

/**
 * Grid cells on the sea side of the coastline: a band either side of the line says which side is
 * which, then the sea floods out from its side of the band (the land side stops it), keeping off
 * anything built on.
 */
function seaFromCoast(coast: Pts[], hf: Terrain['hf'], landGrid: Uint8Array): number[] {
  const n = hf.n, step = hf.step, R = step * 4;
  // 1 = sea side, 2 = land side, by the nearest stretch of coast
  const side = new Uint8Array(n * n), best = new Float32Array(n * n).fill(Infinity);
  for (const p of coast) {
    for (let s = 0; s < p.length / 2 - 1; s++) {
      const ax = p[s * 2], az = p[s * 2 + 1], bx = p[s * 2 + 2], bz = p[s * 2 + 3];
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - R - hf.x0) / step)), i1 = Math.min(n - 1, Math.ceil((Math.max(ax, bx) + R - hf.x0) / step));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - R - hf.z0) / step)), j1 = Math.min(n - 1, Math.ceil((Math.max(az, bz) + R - hf.z0) / step));
      if (i0 > i1 || j0 > j1) continue;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = hf.x0 + i * step, z = hf.z0 + j * step;
        const d = segDist(x, z, ax, az, bx, bz)[0];
        const k = j * n + i;
        if (d > R || d >= best[k]) continue;
        best[k] = d;
        // z runs south, so the map's left-hand side is a negative cross product here
        side[k] = (bx - ax) * (z - az) - (bz - az) * (x - ax) > 0 ? 1 : 2;
      }
    }
  }
  const out: number[] = [], seen = new Uint8Array(n * n), stack: number[] = [];
  for (let k = 0; k < n * n; k++) if (side[k] === 1 && !landGrid[k]) { seen[k] = 1; stack.push(k); }
  while (stack.length) {
    const c = stack.pop()!;
    out.push(c);
    const ci = c % n, cj = (c / n) | 0;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ii = ci + di, jj = cj + dj;
      if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
      const nk = jj * n + ii;
      if (seen[nk] || side[nk] === 2 || landGrid[nk]) continue;
      seen[nk] = 1; stack.push(nk);
    }
  }
  // a coastline that stops inside the square lets the flood round its end and over the land: if
  // it's taken most of the square, something's off, so trust only the band beside the line. (With
  // no loose ends there's nothing to leak through: a small island really is mostly sea)
  if (out.length > n * n * 0.7 && looseEnds(coast, -hf.x0)) return out.filter((k) => side[k] === 1);
  return out;
}

/** does any stretch of coast stop inside the square, with no other carrying on from there? */
function looseEnds(coast: Pts[], half: number) {
  const ends = coast.filter((p) => p.length >= 4).flatMap((p) => [[p[0], p[1]], [p[p.length - 2], p[p.length - 1]]]);
  return ends.some(([x, z], i) => Math.abs(x) < half && Math.abs(z) < half && !ends.some(([X, Z], k) => k !== i && Math.hypot(X - x, Z - z) < 1));
}

export interface PaintOpts extends InkOpts { size: number }
/** the whole square's ground, for the far texture */
export class GroundArt extends GroundInk {
  constructor(md: MapData, roadsOnGround: Road[], private size: PaintOpts) { super(md, roadsOnGround, size); }

  /** the whole square at the configured size */
  paintAll(): THREE.CanvasTexture {
    const h = this.md.half;
    const P = new GroundPainter(-h, -h, h * 2, this.size.size);
    for (const _ of this.paint(P)) { /* all at once */ }
    return this.texOf(P);
  }

  /** the same, a step at a time with a breather in between (so the loading screen keeps moving) */
  async paintAllAsync(breathe: () => Promise<unknown>): Promise<THREE.CanvasTexture> {
    const h = this.md.half;
    const P = new GroundPainter(-h, -h, h * 2, this.size.size);
    for (const _ of this.paint(P)) await breathe();
    this.swatch(P.c);
    return this.texOf(P);
  }

  /** the whole square's paint, small: see World.paint */
  small: Uint16Array | null = null;
  private swatch(from: HTMLCanvasElement) {
    const n = Math.ceil(this.md.half), c = document.createElement('canvas'); c.width = c.height = n;
    const g = c.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingEnabled = true; g.drawImage(from, 0, 0, n, n);
    const a = g.getImageData(0, 0, n, n).data, out = (this.small = new Uint16Array(n * n));
    for (let i = 0, k = 0; i < out.length; i++, k += 4) out[i] = ((a[k] >> 3) << 11) | ((a[k + 1] >> 2) << 5) | (a[k + 2] >> 3);
    c.width = c.height = 0;
  }

  private texOf(P: GroundPainter) {
    const t = still(new THREE.CanvasTexture(P.c));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
  }
}

/** for callers that only want the far texture */
export function paintGround(md: MapData, roadsOnGround: Road[], opts: PaintOpts): THREE.CanvasTexture {
  return new GroundArt(md, roadsOnGround, opts).paintAll();
}

/** the last few of the near ground's smaller copies, made all nine tiles at once */
const SMALLEST = 3;

/**
 * Sharp ground near the skater: a 3 x 3 ring of tiles (about 10 cm a pixel) painted from the same
 * map as the far texture, kept in one toroidal atlas (tile (i, j) lives in slot (i mod 3, j mod 3)),
 * repainted a step at a time as the skater moves, and blended over the far texture by the terrain
 * shader where it's valid.
 */
export class NearGround {
  readonly T: number;
  readonly S: number;
  readonly atlas: THREE.DataTexture;
  readonly uniforms = {
    uNear: { value: null as THREE.Texture | null },
    uNearC: { value: new THREE.Vector2(1e6, 1e6) },
    uNearT: { value: 120 },
    uNearTiles: { value: Array.from({ length: 9 }, () => new THREE.Vector2(1e5, 1e5)) },
  };
  private tileCanvas = sheet();
  /** a piece of the tile on its way to the GPU, and the tile at half size, a quarter... */
  private strip = sheet();
  private halves: HTMLCanvasElement[] = [];
  /** how many times a tile halves evenly; and all nine at that size */
  private even: number;
  private small = sheet();
  private dot = sheet();
  private job: { si: number; sj: number; ti: number; tj: number; it: Generator<void>; P: GroundPainter } | null = null;
  private ready = false;
  /** part way through painting a tile */
  get busy() { return !!this.job || !!this.sent; }
  /** who paints them, if this browser can have it done off to one side; what's been asked for; and one that's come, on its way to the GPU */
  private worker: Worker | null = null; private sent: { ti: number; tj: number } | null = null; private asked = 0;
  private come: { ti: number; tj: number; px: Uint8Array; l: number; y: number; at: number }[] = [];
  constructor(private art: GroundArt, quality: boolean) {
    this.T = 120;
    // (a whole number of dots to a paving slab, or its joints beat against them)
    this.S = quality ? 1200 : 600;
    this.even = quality ? 4 : 3;
    this.small.width = this.small.height = (this.S >> this.even) * 3;
    this.hire();
    const W = this.S * 3;
    this.atlas = new THREE.DataTexture(null, W, W, THREE.RGBAFormat);
    // (starts blank: the GPU only sets the space aside, there's nothing to send)
    this.atlas.source.dataReady = false;
    this.atlas.colorSpace = THREE.SRGBColorSpace;
    this.atlas.wrapS = this.atlas.wrapT = THREE.RepeatWrapping;
    this.atlas.magFilter = THREE.LinearFilter;
    this.atlas.minFilter = THREE.LinearMipmapLinearFilter;
    this.atlas.generateMipmaps = true;
    this.atlas.anisotropy = quality ? 8 : 2;
    this.atlas.needsUpdate = true;
    this.uniforms.uNear.value = this.atlas;
    this.uniforms.uNearT.value = this.T;
    this.dot.width = this.dot.height = 1;
  }

  /** have somebody else paint them: everything they need is sent over, once */
  private hire() {
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || /[?&]inkworker=0/.test(location.search)) return;
    const { md, car, foot, opts, arid } = this.art, cover = this.art.coverC as HTMLCanvasElement | null;
    try {
      const w = new Worker(new URL('./groundworker.ts', import.meta.url), { type: 'module' });
      const ours = () => { if (this.worker !== w) return; w.terminate(); this.worker = null; this.sent = null; this.asked = 0; this.come = []; };
      w.onerror = ours; w.onmessageerror = ours;
      w.onmessage = (e: MessageEvent<FromInk>) => { const { ti, tj, px } = e.data; this.asked--; this.sent = null; this.come.push({ ti, tj, px, l: 0, y: 0, at: 0 }); };
      const map: GroundMap = { half: md.half, snow: md.snow, areas: md.areas.map(({ kind, outer, holes, surface }) => ({ kind, outer, holes, surface }) as GroundMap['areas'][number]), cliffInk: md.cliffInk, playPaint: md.playPaint, venueInk: md.venueInk, waterlines: md.waterlines.map(({ pts, width, kind }) => ({ pts, width, kind }) as GroundMap['waterlines'][number]), pois: md.pois.filter((p) => p.kind === 'crossing').map(({ x, z, kind }) => ({ x, z, kind }) as GroundMap['pois'][number]), buildings: md.buildings.map(({ outer, area, kind }) => ({ outer, area, kind, height: 0 })) };
      const road = (r: Road) => ({ pts: r.pts, width: r.width, cls: r.cls, sidewalk: r.sidewalk, surface: r.surface, oneway: r.oneway, car: r.car, airside: r.airside }) as Road;
      // (it hasn't the letters for what's written on the ground: those go as pictures)
      const words = (md.venueInk ?? []).flatMap((q, i) => { if (q.t !== 'text') return []; const w = Math.ceil(q.str.length * 92 + 40), h = 130, c = sheet(w, h), g = c.getContext('2d')!; g.translate(w / 2, 82); letters(g, q.str, q.col); return [{ i, w, h, px: g.getImageData(0, 0, w, h) }]; });
      const first: ToInk = { k: 'map', map, roads: [...car, ...foot].map(road), urban: this.art.urban(), arid, cover: cover && cover.width > 1 ? cover.getContext('2d')!.getImageData(0, 0, cover.width, cover.height) : null, words, cast: opts.cast !== false, sun: { x: opts.sunDir.x, y: opts.sunDir.y, z: opts.sunDir.z }, roofs: opts.cast !== false ? md.buildings.map((_, i) => opts.roofOf(i)) : null, S: this.S, T: this.T, even: this.even, tail: SMALLEST };
      w.postMessage(first, first.cover ? [first.cover.data.buffer] : []);
      this.worker = w;
    } catch { /* (then it's ours to do) */ }
  }
  private ask(ti: number, tj: number) { this.asked++; this.sent = { ti, tj }; this.worker!.postMessage({ k: 'tile', ti, tj, si: ((ti % 3) + 3) % 3, sj: ((tj % 3) + 3) % 3 } satisfies ToInk); }
  /** the tiles of the window round here that aren't in their places, nearest first */
  private wanting(ci: number, cj: number) {
    const l: [number, number, number][] = [];
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ti = ci + di, tj = cj + dj, have = this.uniforms.uNearTiles.value[(((tj % 3) + 3) % 3) * 3 + (((ti % 3) + 3) % 3)];
      if (have.x !== ti || have.y !== tj) l.push([ti, tj, Math.abs(di) + Math.abs(dj)]);
    }
    return l.sort((a, b) => a[2] - b[2]);
  }
  /** what's come goes to the GPU, so much at a time (`all`: the lot), and then the next is asked for */
  private take(renderer: THREE.WebGLRenderer, ci: number, cj: number, all = false) {
    const { S } = this; let left = all ? Infinity : S * S / (S > 600 ? 8 : 4);
    while (this.come.length && left > 0) {
      const q = this.come[0], si = ((q.ti % 3) + 3) % 3, sj = ((q.tj % 3) + 3) % 3, slot = this.uniforms.uNearTiles.value[sj * 3 + si];
      // (gone past it meanwhile)
      if (Math.abs(q.ti - ci) > 1 || Math.abs(q.tj - cj) > 1) { this.come.shift(); continue; }
      slot.set(1e5, 1e5);
      const gl = renderer.getContext() as WebGL2RenderingContext, last = this.even + SMALLEST;
      renderer.state.bindTexture(gl.TEXTURE_2D, (renderer.properties.get(this.atlas) as { __webglTexture: WebGLTexture }).__webglTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      while (q.l <= last && left > 0) {
        // (the last few sizes are of all nine together: a tile's too small by then to halve evenly)
        const whole = q.l > this.even, s = whole ? ((S >> this.even) * 3) >> (q.l - this.even) : S >> q.l, rows = Math.min(s - q.y, Math.max(1, Math.floor(left / s)));
        gl.texSubImage2D(gl.TEXTURE_2D, q.l, whole ? 0 : si * s, (whole ? 0 : sj * s) + q.y, s, rows, gl.RGBA, gl.UNSIGNED_BYTE, q.px, q.at);
        q.at += s * rows * 4; q.y += rows; left -= s * rows;
        if (q.y >= s) { q.y = 0; q.l++; }
      }
      renderer.state.unbindTexture();
      if (q.l > last) { slot.set(q.ti, q.tj); this.come.shift(); freeNow(q.px); }
    }
    if (!this.asked && !this.come.length) { const w = this.wanting(ci, cj)[0]; if (w) this.ask(w[0], w[1]); }
  }

  /** call each frame with the skater's position: paints at most one step of one tile */
  update(renderer: THREE.WebGLRenderer, x: number, z: number) {
    const T = this.T;
    if (!this.ready) {
      renderer.initTexture(this.atlas);
      // (from here on each tile brings its own smaller copies)
      this.atlas.generateMipmaps = false;
      const gl = renderer.getContext();
      renderer.state.bindTexture(gl.TEXTURE_2D, (renderer.properties.get(this.atlas) as { __webglTexture: WebGLTexture }).__webglTexture);
      gl.texParameteri(gl.TEXTURE_2D, (gl as WebGL2RenderingContext).TEXTURE_MAX_LEVEL, this.even + SMALLEST);
      this.ready = true;
    }
    const ci = Math.floor(x / T), cj = Math.floor(z / T);
    this.uniforms.uNearC.value.set((ci + 0.5) * T, (cj + 0.5) * T);
    if (this.worker && !this.job) { this.take(renderer, ci, cj); return; }
    if (!this.job) {
      // the nearest tile of the 3 x 3 window that isn't in its slot yet
      let best: [number, number] | null = null, bd = Infinity;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ti = ci + di, tj = cj + dj, si = ((ti % 3) + 3) % 3, sj = ((tj % 3) + 3) % 3;
        const have = this.uniforms.uNearTiles.value[sj * 3 + si];
        if (have.x === ti && have.y === tj) continue;
        const d = Math.abs(di) + Math.abs(dj);
        if (d < bd) { bd = d; best = [ti, tj]; }
      }
      if (!best) return;
      const [ti, tj] = best, si = ((ti % 3) + 3) % 3, sj = ((tj % 3) + 3) % 3;
      // the slot is about to be overwritten: stop the shader using it
      this.uniforms.uNearTiles.value[sj * 3 + si].set(1e5, 1e5);
      const P = new GroundPainter(ti * T, tj * T, T, this.S, this.tileCanvas);
      this.job = { si, sj, ti, tj, it: this.make(renderer, P, si, sj), P };
    }
    const job = this.job;
    if (!job.it.next().done) return;
    this.uniforms.uNearTiles.value[job.sj * 3 + job.si].set(job.ti, job.tj);
    this.job = null;
  }

  /** paint a tile, then send it to its slot a strip at a time, and its smaller copies after it: all at
   *  once it's five megabytes, and the whole atlas's copies to do again, in one frame */
  private *make(renderer: THREE.WebGLRenderer, P: GroundPainter, si: number, sj: number): Generator<void> {
    // (the browser puts drawing off till the canvas is looked at, and would then do the whole tile at once:
    // so have a look, at one dot, after every step)
    const dot = this.dot.getContext('2d')!;
    for (const _ of this.art.paint(P)) { dot.drawImage(this.tileCanvas, 0, 0, 1, 1, 0, 0, 1, 1); yield; }
    dot.drawImage(this.tileCanvas, 0, 0, 1, 1, 0, 0, 1, 1); yield;
    const { S, strip } = this, budget = S * S / (S > 600 ? 8 : 4);
    let from = this.tileCanvas, sent = 0;
    for (let l = 0; l <= this.even; l++) {
      const s = S >> l, rows = Math.min(s, budget / s);
      if (l) {
        const c = (this.halves[l] ??= sheet()); if (c.width !== s || c.height !== s) c.width = c.height = s;
        c.getContext('2d')!.drawImage(from, 0, 0, s, s); from = c;
      }
      for (let y = 0; y < s; y += rows) {
        if (sent && sent + s * rows > budget) { sent = 0; yield; }
        if (strip.width !== s || strip.height !== rows) { strip.width = s; strip.height = rows; }
        strip.getContext('2d')!.drawImage(from, 0, y, s, rows, 0, 0, s, rows);
        this.send(renderer, si * s, sj * s + y, l);
        sent += s * rows;
      }
    }
    // (75 dots across, a tile doesn't halve evenly again: the rest are of the whole atlas, and tiny)
    const s = S >> this.even, all = this.small;
    all.getContext('2d')!.drawImage(from, si * s, sj * s);
    for (let l = 1; l <= SMALLEST; l++) {
      strip.width = strip.height = all.width >> l;
      const g = strip.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(all, 0, 0, strip.width, strip.width);
      this.send(renderer, 0, 0, this.even + l);
    }
  }

  /** the strip, to a place in one of the atlas's sizes. (three.js's own copy asks the GPU for five settings
   *  first, to put back after: each time, everything stops till it has caught up and answered) */
  private send(renderer: THREE.WebGLRenderer, x: number, y: number, level: number) {
    const gl = renderer.getContext();
    renderer.state.bindTexture(gl.TEXTURE_2D, (renderer.properties.get(this.atlas) as { __webglTexture: WebGLTexture }).__webglTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texSubImage2D(gl.TEXTURE_2D, level, x, y, gl.RGBA, gl.UNSIGNED_BYTE, this.strip);
    renderer.state.unbindTexture();
  }

  /** the window round here will be wanted soon (the load's still going on): have them all started */
  ahead(x: number, z: number) { if (this.worker && !this.asked) for (const [ti, tj] of this.wanting(Math.floor(x / this.T), Math.floor(z / this.T))) this.ask(ti, tj); }
  /** paint the whole window now, giving the loading screen a frame every ~25 ms */
  async fillAsync(renderer: THREE.WebGLRenderer, x: number, z: number, breathe: () => Promise<unknown>) {
    let t0 = performance.now();
    this.update(renderer, x, z); this.ahead(x, z);
    for (let i = 0; i < 9 * 60; i++) {
      if (this.worker) { this.take(renderer, Math.floor(x / this.T), Math.floor(z / this.T), true); if (!this.missing(x, z)) break; await breathe(); continue; }
      this.update(renderer, x, z);
      if (!this.job && this.missing(x, z) === 0) break;
      if (performance.now() - t0 > 25) { await breathe(); t0 = performance.now(); }
    }
  }
  private missing(x: number, z: number) {
    const ci = Math.floor(x / this.T), cj = Math.floor(z / this.T);
    let n = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ti = ci + di, tj = cj + dj, h = this.uniforms.uNearTiles.value[(((tj % 3) + 3) % 3) * 3 + (((ti % 3) + 3) % 3)];
      if (h.x !== ti || h.y !== tj) n++;
    }
    return n;
  }

  dispose() { this.worker?.terminate(); this.worker = null; this.atlas.dispose(); for (const c of [this.tileCanvas, this.strip, this.small, ...this.halves]) if (c) c.width = c.height = 1; }
}

/** Patch the terrain material to show the near tiles where they're valid (before the ground detail). */
export function addNearGround(m: THREE.Material, near: NearGround) {
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (shader, renderer) => {
    prev.call(m, shader, renderer);
    Object.assign(shader.uniforms, near.uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uNear; uniform vec2 uNearC; uniform float uNearT; uniform vec2 uNearTiles[9];')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec2 tile = floor(vWPos.xz / uNearT);
          vec2 slot = mod(tile, 3.0);
          vec2 have = uNearTiles[int(slot.y) * 3 + int(slot.x)];
          vec2 d = abs(vWPos.xz - uNearC);
          float inside = (1.0 - smoothstep(uNearT * 1.5 - 12.0, uNearT * 1.5 - 2.0, max(d.x, d.y))) * step(distance(have, tile), 0.5);
          // (left to the sampler to wrap: a fract() here jumps at the seam, which reads as very far away, and drew a dashed line)
          if (inside > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(uNear, vWPos.xz / (uNearT * 3.0)).rgb, inside);
        }`);
  };
  m.customProgramCacheKey = () => `${prevKey()}|near`;
  m.needsUpdate = true;
}

/**
 * A grid's triangles with its flat parts done in big blocks: a block whose every point is within
 * `tol` of it is a fan from the middle to each point round its rim, so whatever is next to it, block
 * or not, meets it corner for corner and no crack can open. `ix`: the grid's own triangles, less any
 * cut away (a cell that has lost some keeps the rest as they are).
 */
function blocks(pos: Float32Array, w: number, h: number, ix: ArrayLike<number>, tol: number): number[] {
  const cw = w - 1, ch = h - 1, left = new Uint8Array(cw * ch), out: number[] = [];
  const cellOf = (t: number) => {
    const a = ix[t], b = ix[t + 1], c = ix[t + 2], i = Math.min(a % w, b % w, c % w), j = Math.min(Math.floor(a / w), Math.floor(b / w), Math.floor(c / w));
    return j * cw + i;
  };
  for (let t = 0; t < ix.length; t += 3) left[cellOf(t)]++;
  const done = new Uint8Array(cw * ch), Y = (i: number, j: number) => pos[(j * w + i) * 3 + 1];
  const flat = (i0: number, j0: number, s: number) => {
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) if (left[(j0 + j) * cw + i0 + i] !== 2) return false;
    const m = s / 2, mid = Y(i0 + m, j0 + m);
    for (let j = 1; j < s; j++) for (let i = 1; i < s; i++) {
      const u = i - m, v = j - m, r = Math.max(Math.abs(u), Math.abs(v)) / m;
      if (r === 0) continue;
      // where the line from the middle through here meets the rim, between two of its points
      const x = i0 + m + u / r, z = j0 + m + v / r, fx = Math.floor(x + 1e-6), fz = Math.floor(z + 1e-6), k = Math.max(0, x - fx, z - fz);
      const a = Y(fx, fz), b = k < 1e-6 ? a : Math.abs(u) >= Math.abs(v) ? Y(fx, fz + 1) : Y(fx + 1, fz);
      if (Math.abs(mid + (a + (b - a) * k - mid) * r - Y(i0 + i, j0 + j)) > tol) return false;
    }
    return true;
  };
  const go = (i0: number, j0: number, s: number) => {
    if (i0 >= cw || j0 >= ch) return;
    if (i0 + s <= cw && j0 + s <= ch && flat(i0, j0, s)) {
      const m = (j0 + s / 2) * w + i0 + s / 2;
      let p = j0 * w + i0;
      for (const d of [w, 1, -w, -1]) for (let k = 0; k < s; k++) { out.push(m, p, p + d); p += d; }
      for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) done[(j0 + j) * cw + i0 + i] = 1;
      return;
    }
    if (s > 2) { const k = s / 2; go(i0, j0, k); go(i0 + k, j0, k); go(i0, j0 + k, k); go(i0 + k, j0 + k, k); }
  };
  for (let j = 0; j < ch; j += 16) for (let i = 0; i < cw; i += 16) go(i, j, 16);
  for (let t = 0; t < ix.length; t += 3) if (!done[cellOf(t)]) out.push(ix[t], ix[t + 1], ix[t + 2]);
  return out;
}

/** how far off the true ground the drawn one may be (metres), from how far off it's seen: never a pixel of a phone's screen, nor much more of a big one's */
const GROUND_TOL = [[0, 0.012], [90, 0.06], [170, 0.16], [330, 0.4], [520, 0.8]] as const;

/** The terrain as chunked grid meshes carrying the painted map; `at` says where it's seen from. */
export function* terrainMeshes(world: World, tex: THREE.Texture, near?: NearGround, chunks = 8, extra?: THREE.BufferGeometry | null): Generator<void, { group: THREE.Group; at(eye: THREE.Vector3): void }> {
  const hf = world.terrain, half = world.half, both: { m: THREE.Mesh; by: THREE.BufferGeometry[]; now: number }[] = [];
  const grp = new THREE.Group();
  grp.name = 'terrain';
  const mat = toon(0xffffff, { map: tex, bands: 3 });
  addGroundDetail(mat);
  if (near) addNearGround(mat, near);
  addWet(mat);
  const per = Math.ceil((hf.n - 1) / chunks), loose = { pos: [] as number[], nor: [] as number[], uv: [] as number[] };
  for (let cj = 0; cj < chunks; cj++) for (let ci = 0; ci < chunks; ci++) {
    const i0 = ci * per, j0 = cj * per;
    const i1 = Math.min(hf.n - 1, i0 + per), j1 = Math.min(hf.n - 1, j0 + per);
    if (i1 <= i0 || j1 <= j0) continue;
    const w = i1 - i0 + 1, h = j1 - j0 + 1;
    const pos = new Float32Array(w * h * 3), uv = new Float32Array(w * h * 2);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const gi = i0 + i, gj = j0 + j;
      // (the topography reaches past the square on every side)
      const x = Math.max(-half, Math.min(half, hf.x0 + gi * hf.step)), z = Math.max(-half, Math.min(half, hf.z0 + gj * hf.step));
      const o = j * w + i;
      pos[o * 3] = x; pos[o * 3 + 1] = hf.at(x, z); pos[o * 3 + 2] = z;
      uv[o * 2] = (x + half) / (half * 2); uv[o * 2 + 1] = 1 - (z + half) / (half * 2);
    }
    const idx: number[] = [];
    for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
      const a = j * w + i, b = a + 1, c = a + w, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    // (points past the square are all drawn in to its edge, and the slivers between them have no
    // normal: a big block whose middle is one of them came out white)
    const nor = geo.getAttribute('normal') as THREE.BufferAttribute;
    for (let k = 0; k < w * h; k++) {
      if (nor.getX(k) || nor.getY(k) || nor.getZ(k)) continue;
      const x = pos[k * 3], z = pos[k * 3 + 2], e = hf.step, gx = (hf.at(x - e, z) - hf.at(x + e, z)) / (2 * e), gz = (hf.at(x, z - e) - hf.at(x, z + e)) / (2 * e), l = Math.hypot(gx, 1, gz);
      nor.setXYZ(k, gx / l, 1 / l, gz / l);
    }
    geo.computeBoundingSphere();
    if (world.pits.length || world.sinks.length) cutPits(geo, [...world.pits, ...world.sinks], loose);
    const ix = geo.index!.array, small = (a: number[]) => new THREE.BufferAttribute(new Uint16Array(a), 1);
    // (the ground's own corners, whichever it is: the further off, the fewer of them are used)
    const by = GROUND_TOL.map(([, tol], i) => {
      const g = i ? new THREE.BufferGeometry() : geo;
      if (i) for (const k of ['position', 'uv', 'normal']) g.setAttribute(k, geo.getAttribute(k));
      g.setIndex(small(blocks(pos, w, h, ix, tol)));
      g.boundingSphere = geo.boundingSphere;
      return g;
    });
    const m = new THREE.Mesh(geo, mat);
    m.userData.disposables = by;
    both.push({ m, by, now: 0 });
    m.userData.spare = by.slice(1);
    grp.add(m);
    yield;
  }
  if (loose.pos.length) {
    const g = new THREE.BufferGeometry();
    for (const [k, n, v] of [['position', 3, loose.pos], ['normal', 3, loose.nor], ['uv', 2, loose.uv]] as const) g.setAttribute(k, new THREE.Float32BufferAttribute(v, n));
    grp.add(new THREE.Mesh(g, mat));
  }
  // pieces of ground that aren't on the grid (the strips along quay walls)
  if (extra) grp.add(new THREE.Mesh(extra, mat));
  return {
    group: grp,
    at(eye) {
      for (const q of both) {
        const s = q.by[0].boundingSphere!, d = s.center.distanceTo(eye) - s.radius;
        let k = GROUND_TOL.length - 1; while (k > 0 && d < GROUND_TOL[k][0] + (q.now >= k ? -10 : 10)) k--;
        if (q.now === k) continue;
        q.now = k; q.m.geometry = q.by[k]; q.m.userData.spare = q.by.filter((g) => g !== q.by[k]);
      }
    },
  };
}

/**
 * The square mile is cut out of the planet like a diorama: earthy strata down the sides and a
 * sea of cloud far below.
 */
export function dioramaEdge(world: World): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'edge';
  const hf = world.terrain, half = world.half;
  let minY = Infinity;
  for (const v of hf.data) minY = Math.min(minY, v);
  const bottom = minY - 28;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 256;
  const g = c.getContext('2d')!;
  const bands = ['#5a3a2a', '#7a4e34', '#9a6a44', '#6a4a3a', '#b07a4a', '#5a3a50', '#3a2440'];
  let y = 0, r = mulberry32(3);
  g.fillStyle = '#7fd35f'; g.fillRect(0, 0, 64, 10); y = 10;
  while (y < 256) { const h = 14 + r() * 40; g.fillStyle = bands[Math.floor(r() * bands.length)]; g.fillRect(0, y, 64, h); y += h; }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  const mat = toon(0xffffff, { map: tex, bands: 2, side: THREE.DoubleSide, detail: false });
  const sides: [number, number, number, number][] = [[-half, -half, half, -half], [half, -half, half, half], [half, half, -half, half], [-half, half, -half, -half]];
  for (const [ax, az, bx, bz] of sides) {
    const seg = 160;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let i = 0; i <= seg; i++) {
      const t = i / seg, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      const top = hf.at(x, z);
      const wy = world.waterAt(x, z);
      const yTop = isNaN(wy) ? top : Math.max(top, wy);
      pos.push(x, yTop, z, x, bottom, z);
      uv.push(t * 25, 1 - 0, t * 25, 0);
      if (i < seg) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    grp.add(new THREE.Mesh(geo, mat));
  }
  const base = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, half * 2), toon(0x3a2440, { detail: false }));
  base.rotation.x = Math.PI / 2;
  base.position.y = bottom;
  grp.add(base);
  return grp;
}

/** Cel cloud sea far beneath the floating square. */
export function cloudSea(y: number): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c9b8ff'; g.fillRect(0, 0, 256, 256);
  const r = mulberry32(11);
  for (let i = 0; i < 70; i++) {
    const x = r() * 256, z = r() * 256, s = 10 + r() * 30;
    for (const [dx, dz, col] of [[4, 6, '#a898e8'], [0, 0, '#ffffff']] as [number, number, string][]) {
      g.fillStyle = col;
      for (let k = 0; k < 4; k++) for (const ox of [-256, 0, 256]) for (const oz of [-256, 0, 256]) { g.beginPath(); g.arc(x + ox + dx + k * s * 0.6, z + oz + dz + (k % 2) * s * 0.3, s * (0.6 + 0.2 * (k % 2)), 0, Math.PI * 2); g.fill(); }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(14, 14);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshBasicMaterial({ map: t, fog: true }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  m.name = 'clouds';
  return m;
}

/**
 * Grade the ground under the streets. Elevation tiles are coarse and noisy (and some carry trees
 * and roofs), so a street laid straight on them rolls up and down every block, and one along a
 * riverbank dips into the cut made for the water. Each street's height profile is smoothed along
 * its length (water left out of it) and the ground under it, fading out a few metres either side,
 * is pulled to that: real streets are graded.
 */
export function* gradeRoads(world: World, md: MapData): Generator<void, void> {
  const hf = world.terrain, n = hf.n, st = hf.step;
  const sum = new Float32Array(n * n), wsum = new Float32Array(n * n), wmax = new Float32Array(n * n);
  // the ground's height from the dry samples only: beside a canal the plain blend takes in the bed,
  // and a street along the quay was graded down to the water with it
  const bankAt = (x: number, z: number) => {
    const u = (x - hf.x0) / st, v = (z - hf.z0) / st, i0 = Math.floor(u), j0 = Math.floor(v);
    let h = 0, w = 0, wet = false;
    for (let j = j0; j <= j0 + 1; j++) for (let i = i0; i <= i0 + 1; i++) {
      if (i < 0 || j < 0 || i >= n || j >= n) continue;
      if (!isNaN(world.waterY[j * n + i])) { wet = true; continue; }
      const k = (1 - Math.abs(u - i)) * (1 - Math.abs(v - j));
      h += hf.data[j * n + i] * k; w += k;
    }
    return wet && w > 0 ? h / w : hf.at(x, z);
  };
  const STEP = 2, R = 6; // sample spacing, and smoothing radius in samples (three box passes)
  for (const r of md.roads) {
    if (r.bridge || r.cls === 'steps') continue;
    yield;
    const p = r.pts, xs: number[] = [], zs: number[] = [];
    for (let i = 2; i < p.length; i += 2) {
      const L = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]), k = Math.max(1, Math.ceil(L / STEP));
      for (let j = i === 2 ? 0 : 1; j <= k; j++) { xs.push(p[i - 2] + ((p[i] - p[i - 2]) * j) / k); zs.push(p[i - 1] + ((p[i + 1] - p[i - 1]) * j) / k); }
    }
    const m = xs.length;
    if (m < 2) continue;
    let h = new Float32Array(m);
    let known = 0;
    for (let i = 0; i < m; i++) { h[i] = isNaN(world.waterAt(xs[i], zs[i])) ? bankAt(xs[i], zs[i]) : NaN; if (!isNaN(h[i])) known++; }
    if (known < m * 0.5) continue;
    // fill the wet stretches from the dry ground either side
    for (let i = 0; i < m; i++) {
      if (!isNaN(h[i])) continue;
      let a = i - 1; while (a >= 0 && isNaN(h[a])) a--;
      let b = i + 1; while (b < m && isNaN(h[b])) b++;
      const ha = a >= 0 ? h[a] : h[b], hb = b < m ? h[b] : ha;
      for (let k = i; k < b; k++) h[k] = a >= 0 && b < m ? ha + ((hb - ha) * (k - a)) / (b - a) : a >= 0 ? ha : hb;
      i = b - 1;
    }
    // smooth along the street, ends held
    for (let pass = 0; pass < 3; pass++) {
      const o = new Float32Array(m);
      for (let i = 0; i < m; i++) {
        let s = 0, c = 0;
        for (let k = -R; k <= R; k++) { s += h[Math.min(m - 1, Math.max(0, i + k))]; c++; }
        o[i] = s / c;
      }
      h = o;
    }
    const core = r.width / 2 + 1, edge = core + 6, far = edge * edge * 1.0001;
    for (let i = 0; i < m; i++) {
      const x = xs[i], z = zs[i];
      const i0 = Math.max(0, Math.floor((x - edge - hf.x0) / st)), i1 = Math.min(n - 1, Math.ceil((x + edge - hf.x0) / st));
      const j0 = Math.max(0, Math.floor((z - edge - hf.z0) / st)), j1 = Math.min(n - 1, Math.ceil((z + edge - hf.z0) / st));
      for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
        const dx = hf.x0 + ii * st - x, dz = hf.z0 + j * st - z;
        if (dx * dx + dz * dz > far) continue;
        const d = Math.hypot(dx, dz);
        if (d >= edge) continue;
        const t = d <= core ? 1 : 1 - (d - core) / (edge - core), w = t * t * (3 - 2 * t), k = j * n + ii;
        // the nearest street sets the height: weight by closeness as well
        const wc = w / (1 + d * 0.5);
        sum[k] += h[i] * wc; wsum[k] += wc;
        if (w > wmax[k]) wmax[k] = w;
      }
    }
  }
  for (let k = 0; k < n * n; k++) {
    if (!wsum[k]) continue;
    const target = sum[k] / wsum[k];
    // the water's cut stays as it is (a quay street mapped over a canal's edge would fill it in)
    if (!isNaN(world.waterY[k])) continue;
    hf.data[k] += (target - hf.data[k]) * wmax[k];
  }
}
