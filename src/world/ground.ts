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
import { paintCover, COVER_COLS, type LandCover } from './landcover';

// The ground: real terrain from the DEM, lakes and rivers cut into it, and one big painted map
// texture (land cover, roads with their markings, plazas, cast shadows) draped over it.

export const PAINT = {
  grass: '#8fd16a', grassDark: '#6dbb55', park: '#7fd35f', wood: '#3f9a52', sand: '#f2dc9a', paving: '#d9d0c2', pavingDark: '#c6bcae',
  asphalt: '#5b607c', asphaltLight: '#656a86', sidewalk: '#ece3d2', curb: '#fffaf0', marking: '#fffbe8', yellow: '#ffd34d',
  parking: '#5a5f7a', plaza: '#efe3cc', pitch: '#5fc45a', school: '#ead7a8', industrial: '#b9b3b8', railway: '#9a8f88',
  water: '#2b7fd6', farmland: '#c9d97a', footway: '#f4e6c8', cycle: '#e0897a', steps: '#f7f0e0', shadow: 'rgba(40,20,90,0.30)',
};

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

/** Paints a square window of the ground (x0..x0+span, z0..z0+span) into a size x size canvas. */
export class GroundPainter {
  readonly c: HTMLCanvasElement;
  readonly g: CanvasRenderingContext2D;
  readonly k: number;
  constructor(public x0: number, public z0: number, public span: number, public size: number, canvas?: HTMLCanvasElement) {
    this.c = canvas ?? document.createElement('canvas');
    this.c.width = this.c.height = size;
    this.g = this.c.getContext('2d')!;
    this.k = size / span;
  }
  px(x: number) { return (x - this.x0) * this.k; }
  pz(z: number) { return (z - this.z0) * this.k; }
  /** does a box (grown by m metres) touch the window? */
  sees(b: { minX: number; maxX: number; minZ: number; maxZ: number }, m = 0) {
    return b.maxX + m >= this.x0 && b.minX - m <= this.x0 + this.span && b.maxZ + m >= this.z0 && b.minZ - m <= this.z0 + this.span;
  }
  ring(r: Pts) {
    const g = this.g;
    g.moveTo(this.px(r[0]), this.pz(r[1]));
    for (let i = 2; i < r.length; i += 2) g.lineTo(this.px(r[i]), this.pz(r[i + 1]));
    g.closePath();
  }
  poly(a: { outer: Pts; holes: Pts[] }, fill: string | CanvasPattern) {
    const g = this.g;
    g.beginPath();
    this.ring(a.outer);
    for (const h of a.holes) this.ring(h);
    g.fillStyle = fill;
    g.fill('evenodd');
  }
  line(p: Pts, width: number, color: string | CanvasPattern, dash?: number[], cap: CanvasLineCap = 'round') {
    const g = this.g;
    g.beginPath();
    g.moveTo(this.px(p[0]), this.pz(p[1]));
    for (let i = 2; i < p.length; i += 2) g.lineTo(this.px(p[i]), this.pz(p[i + 1]));
    g.lineWidth = Math.max(1, width * this.k);
    g.strokeStyle = color;
    g.lineCap = cap; g.lineJoin = 'round';
    g.setLineDash(dash ? dash.map((d) => d * this.k) : []);
    g.stroke();
    g.setLineDash([]);
  }
}

/** paving (2), cobbles (3) and gravel (4) as world-anchored fills */
function surfacePatterns(g: CanvasRenderingContext2D, P: GroundPainter, k: number): Record<2 | 3 | 4, CanvasPattern> {
  const at = (p: CanvasPattern, metres: number, px: number) => { p.setTransform(new DOMMatrix().translate(P.px(0), P.pz(0)).scale((metres * k) / px)); return p; };
  // slabs: 0.6 m squares in a warm grey
  const slabs = pattern((c, s) => {
    c.fillStyle = '#d9cfc0'; c.fillRect(0, 0, s, s);
    c.strokeStyle = 'rgba(90,70,60,0.35)'; c.lineWidth = 1.5;
    for (let i = 0; i <= s; i += s / 2) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, s); c.moveTo(0, i); c.lineTo(s, i); c.stroke(); }
  }, 32, g);
  // setts: rows of small stones, every other row offset, dark joints
  const setts = pattern((c, s) => {
    c.fillStyle = '#6a6472'; c.fillRect(0, 0, s, s);
    const rows = 6, w = s / 5;
    for (let r = 0; r < rows; r++) for (let i = -1; i < 6; i++) {
      const x = i * w + (r % 2 ? w / 2 : 0), y = (r * s) / rows;
      c.fillStyle = ['#a49cab', '#968ea0', '#b0a8b4', '#8c8496'][(r * 7 + i * 3 + 8) % 4];
      c.beginPath(); c.roundRect(x + 1, y + 1, w - 2, s / rows - 2, 2.5); c.fill();
    }
  }, 48, g);
  // gravel: flat tan with a scatter of pebbles
  const gravel = pattern((c, s) => {
    c.fillStyle = '#cdb48c'; c.fillRect(0, 0, s, s);
    let h = 7;
    const next = (m: number) => (h = (h * 16807) % 2147483647) % m;
    for (let i = 0; i < 9; i++) { const x = 4 + next(s - 8), y = 4 + next(s - 8), q = 1.6 + next(10) / 6; c.fillStyle = i % 3 ? '#ab9068' : '#e6d4ae'; c.beginPath(); c.ellipse(x, y, q * 1.3, q, next(6), 0, 7); c.fill(); }
  }, 48, g);
  return { 2: at(slabs, 1.2, 32), 3: at(setts, 0.9, 48), 4: at(gravel, 2.2, 48) };
}

function pattern(draw: (g: CanvasRenderingContext2D, s: number) => void, s: number, g0: CanvasRenderingContext2D) {
  const c = document.createElement('canvas');
  c.width = c.height = s;
  draw(c.getContext('2d')!, s);
  return g0.createPattern(c, 'repeat')!;
}

export interface PaintOpts { /** paint the buildings' shadows on the ground (there's no real sunlight, sunlight.ts) */ cast?: boolean; sunDir: THREE.Vector3; roofOf: (i: number) => number; size: number; cover?: LandCover }

const boxCache = new WeakMap<object, { minX: number; maxX: number; minZ: number; maxZ: number }>();
/** downtown cells: 25 m, paved where buildings cover this share of the ground round them */
const URBAN_CELL = 25, URBAN_COVER = 0.3, URBAN_PACKED = 0.5;
const bbox = (o: object, p: Pts) => { let b = boxCache.get(o); if (!b) boxCache.set(o, b = bounds(p)); return b; };

/**
 * Everything painted on the ground, for any window of it: the whole square once at load (the far
 * texture), and small high-resolution tiles around the skater as they go (see NearGround).
 * Painting is a generator so tiles can be spread over several frames.
 */
export class GroundArt {
  private car: Road[];
  private foot: Road[];
  private coverC: HTMLCanvasElement | null = null;
  /** centres of the 25 m cells that are downtown (see urban()) */
  private urbanC: Float32Array | null = null;
  constructor(private md: MapData, roadsOnGround: Road[], private opts: PaintOpts) {
    this.car = roadsOnGround.filter((r) => r.car).sort((a, b) => a.width - b.width);
    this.foot = roadsOnGround.filter((r) => !r.car && !r.airside);
  }

  /**
   * Downtown: where buildings cover a good share of the ground round about, what's between them
   * and the street is paved (Wabash Avenue, Nathan Road, the Dotonbori promenade), not lawn. Lawns
   * and parks the map draws are painted on top as before; leafy streets of houses stay green.
   */
  urban(): Float32Array {
    if (this.urbanC) return this.urbanC;
    const { md } = this, half = md.half, C = URBAN_CELL, G = Math.ceil((half * 2) / C);
    // blocks, and everything (a medina, Lagos Island, a hutong: small buildings packed so tight
    // there's no room left for a garden)
    const cov = new Float32Array(G * G), all = new Float32Array(G * G);
    const ci = (v: number) => Math.max(0, Math.min(G - 1, Math.floor((v + half) / C)));
    for (const b of md.buildings) {
      if (b.part) continue;
      // only blocks count: rows of houses keep their back gardens
      const block = !(/^(house|detached|semidetached_house|terrace|bungalow|garage|garages|shed|hut|cabin|static_caravan)$/.test(b.kind) || (b.height < 11 && b.area < 400));
      // spread over the cells the footprint's box spans, so a big block counts where it stands
      const bb = bbox(b, b.outer), i0 = ci(bb.minX), i1 = ci(bb.maxX), j0 = ci(bb.minZ), j1 = ci(bb.maxZ);
      const share = b.area / ((i1 - i0 + 1) * (j1 - j0 + 1) * C * C);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { all[j * G + i] += share; if (block) cov[j * G + i] += share; }
    }
    const out: number[] = [];
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      // coverage over the 75 m round the cell, the cell itself counting double
      let s = cov[j * G + i], sa = all[j * G + i], w = 1;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= G || jj >= G) continue;
        s += cov[jj * G + ii]; sa += all[jj * G + ii]; w++;
      }
      if (s / w >= URBAN_COVER || sa / w >= URBAN_PACKED) out.push(-half + (i + 0.5) * C, -half + (j + 0.5) * C);
    }
    return (this.urbanC = new Float32Array(out));
  }

  /** the whole square at the configured size */
  paintAll(): THREE.CanvasTexture {
    const h = this.md.half;
    const P = new GroundPainter(-h, -h, h * 2, this.opts.size);
    for (const _ of this.paint(P)) { /* all at once */ }
    return this.texOf(P);
  }

  /** the same, a step at a time with a breather in between (so the loading screen keeps moving) */
  async paintAllAsync(breathe: () => Promise<unknown>): Promise<THREE.CanvasTexture> {
    const h = this.md.half;
    const P = new GroundPainter(-h, -h, h * 2, this.opts.size);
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

  *paint(P: GroundPainter): Generator<void> {
    const { md, opts, car, foot } = this;
    const g = P.g, k = P.k, half = md.half;
    const full = P.span >= half * 2 - 1;
    // base: the land cover (grass, or snow, rock, sand… by altitude, slope and climate)
    if (opts.cover && !opts.cover.plain) {
      if (full || !this.coverC) { const it = paintCover(g, P.size, half, opts.cover); let r = it.next(); while (!r.done) { if (full) yield; r = it.next(); } this.coverC = r.value; }
      else {
        const N = this.coverC.width, s = N / (half * 2);
        g.imageSmoothingEnabled = true;
        g.drawImage(this.coverC, (P.x0 + half) * s, (P.z0 + half) * s, P.span * s, P.span * s, 0, 0, P.size, P.size);
      }
    } else {
      g.fillStyle = PAINT.grass;
      g.fillRect(0, 0, P.size, P.size);
      // speckle so big lawns aren't flat (seeded by window, a few per 100 m2)
      const rnd = mulberry32(Math.round(P.x0 * 7 + P.z0 * 131) ^ 0x5eed);
      const n = Math.min(40000, (P.span * P.span) / 72);
      g.globalAlpha = 0.35;
      for (let i = 0; i < n; i++) {
        g.fillStyle = rnd() < 0.5 ? PAINT.grassDark : '#a5dc7c';
        g.fillRect(rnd() * P.size, rnd() * P.size, (0.8 + rnd() * 5) * k, (0.8 + rnd() * 5) * k);
      }
      g.globalAlpha = 1;
    }
    yield;
    // downtown the ground between the buildings is paved
    const paving = md.snow ? '#e3eaf9' : PAINT.paving; g.fillStyle = paving;
    const urb = this.urban(), ur = URBAN_CELL * 0.75;
    for (let i = 0; i < urb.length; i += 2) {
      const x = urb[i], z = urb[i + 1];
      if (x < P.x0 - ur || x > P.x0 + P.span + ur || z < P.z0 - ur || z > P.z0 + P.span + ur) continue;
      g.beginPath(); g.arc(P.px(x), P.pz(z), ur * k, 0, Math.PI * 2); g.fill();
    }
    // paving around every building, as if the plots were paved
    let tick = 0;
    for (const b of md.buildings) {
      if (!P.sees(bbox(b, b.outer), 5)) continue;
      if (full && ++tick % 100 === 0) yield;
      g.beginPath();
      P.ring(b.outer);
      // big buildings sit in paved plots; houses get a narrow path round them and keep their lawns
      g.lineWidth = (b.area < 500 && /^(house|detached|semidetached_house|bungalow|terrace|residential|yes|garage|shed)$/.test(b.kind) ? 2.4 : 9) * k;
      g.strokeStyle = paving; g.lineJoin = 'round';
      g.stroke(); g.fill();
    }
    // plaza slabs: a 1 m grid, anchored to the world so every window agrees
    const tiles = pattern((c, s) => {
      c.fillStyle = PAINT.plaza; c.fillRect(0, 0, s, s);
      c.strokeStyle = 'rgba(120,100,80,0.25)'; c.lineWidth = 1;
      for (let i = 0; i <= s; i += s / 4) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, s); c.moveTo(0, i); c.lineTo(s, i); c.stroke(); }
    }, 32, g);
    tiles.setTransform(new DOMMatrix().translate(P.px(0), P.pz(0)).scale((4 * k) / 32));
    // what the surface tags say: setts and cobbles, paving slabs, gravel (anchored to the world too)
    const surf = surfacePatterns(g, P, k);
    const order: Area['kind'][] = ['farmland', 'industrial', 'school', 'railway', 'grass', 'scrub', 'wetland', 'park', 'wood', 'sand', 'rock', 'snow', 'pitch', 'parking', 'plaza', 'water'];
    // wild grass and scrub dry out with the climate, parks partly (pitches are watered)
    const arid = opts.cover?.clim.arid ?? 0;
    const dry = (wet: string, parched: string, k = 1) => '#' + new THREE.Color(wet).lerp(new THREE.Color(parched), k * Math.min(1, Math.max(0, (arid - 0.15) / 0.45))).getHexString();
    const fill: Record<Area['kind'], string | CanvasPattern> = {
      farmland: PAINT.farmland, industrial: PAINT.industrial, school: PAINT.school, railway: PAINT.railway, grass: dry('#9bd877', '#d2c47c'), park: dry(PAINT.park, '#bcbc72', 0.75), wood: md.snow ? '#dce7f8' : PAINT.wood,
      sand: PAINT.sand, pitch: PAINT.pitch, parking: PAINT.parking, plaza: tiles, water: PAINT.water,
      rock: COVER_COLS[1][0], snow: COVER_COLS[0][0], scrub: dry('#8fae5a', '#b4ac72'), wetland: '#6fae86',
    };
    for (const kind of order) {
      if (full) yield;
      md.areas.forEach((a, ai) => {
        if (a.kind !== kind) return;
        const b = bbox(a, a.outer);
        if (!P.sees(b, 4)) return;
        P.poly(a, kind === 'plaza' && a.surface && a.surface >= 2 ? surf[a.surface as 2 | 3 | 4] : fill[kind]);
        if (kind === 'pitch') { g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = Math.max(1, 0.2 * k); g.beginPath(); P.ring(a.outer); g.stroke(); }
        // dabs are seeded per area, so the far map and the near tiles put them in the same places
        const rnd = mulberry32(ai * 2654435761 + 17);
        if (kind === 'scrub' || kind === 'wetland' || kind === 'rock') {
          // low bushes, reed pools or boulders as little painted dabs
          const n = Math.min(600, ((b.maxX - b.minX) * (b.maxZ - b.minZ)) / 30);
          const tones = kind === 'scrub' ? ['#6d9448', '#a3bf68'] : kind === 'wetland' ? ['#4f9cc4', '#8cc47a'] : [COVER_COLS[1][1], COVER_COLS[1][2]];
          for (let i = 0; i < n; i++) {
            const x = b.minX + rnd() * (b.maxX - b.minX), z = b.minZ + rnd() * (b.maxZ - b.minZ);
            const t = rnd(), rx = (1 + rnd() * 2) * k, rz = (0.7 + rnd() * 1.4) * k, ro = rnd() * 3;
            if (!pointInRing(x, z, a.outer)) continue;
            g.fillStyle = tones[t < 0.55 ? 0 : 1];
            g.beginPath(); g.ellipse(P.px(x), P.pz(z), rx, rz, ro, 0, Math.PI * 2); g.fill();
          }
        }
        if (kind === 'wood') {
          // painted canopy blobs
          const n = Math.min(400, ((b.maxX - b.minX) * (b.maxZ - b.minZ)) / 40);
          for (let i = 0; i < n; i++) {
            const x = b.minX + rnd() * (b.maxX - b.minX), z = b.minZ + rnd() * (b.maxZ - b.minZ);
            const t = rnd(), r = (2 + rnd() * 3) * k;
            if (!pointInRing(x, z, a.outer)) continue;
            g.fillStyle = t < 0.5 ? '#2f8044' : '#4fae5e';
            g.beginPath(); g.arc(P.px(x), P.pz(z), r, 0, Math.PI * 2); g.fill();
          }
        }
      });
    }
    // the cliffs beside a waterfall are rock, whatever the map says is at the foot of them
    const rock = md.cliffInk;
    if (rock) for (let i = 0; i < rock.length; i += 2) {
      const x = rock[i], z = rock[i + 1]; if (x < P.x0 - 5 || x > P.x0 + P.span + 5 || z < P.z0 - 5 || z > P.z0 + P.span + 5) continue;
      g.fillStyle = COVER_COLS[1][((x * 0.25) ^ (z * 0.5)) & 1]; g.fillRect(P.px(x - 0.5), P.pz(z - 0.5), 5 * k, 5 * k);
    }
    // playgrounds: soft ground, and a patch under each swing and slide
    for (const a of md.playPaint?.grounds ?? []) if (P.sees(bbox(a, a.outer), 2)) { P.poly(a, a.fill); g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = Math.max(1, 0.24 * k); g.beginPath(); P.ring(a.outer); g.stroke(); }
    for (const q of md.playPaint?.pads ?? []) {
      const R = Math.hypot(q.hu, q.hv);
      if (q.x < P.x0 - R || q.x > P.x0 + P.span + R || q.z < P.z0 - R || q.z > P.z0 + P.span + R) continue;
      g.save(); g.translate(P.px(q.x), P.pz(q.z)); g.rotate(q.ang);
      g.fillStyle = q.fill; g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = Math.max(0.6, 0.12 * k);
      g.beginPath(); g.roundRect(-q.hu * k, -q.hv * k, q.hu * 2 * k, q.hv * 2 * k, Math.min(q.hu, q.hv) * 0.8 * k); g.fill(); g.stroke();
      g.restore();
    }
    // courts, skateparks, pools: marked out as each was laid out
    for (const q of md.venueInk ?? []) {
      if (q.t === 'rows') {
        const r = Math.hypot(q.hu, q.hv); if (!P.sees({ minX: q.x - r, maxX: q.x + r, minZ: q.z - r, maxZ: q.z + r })) continue;
        // (each cut to the outline by hand: a canvas clip that shape and size is far slower)
        const co = Math.cos(q.ang), si = Math.sin(q.ang), C = q.clip, m = C.length, cuts: number[] = [];
        for (let n = Math.floor(q.hv / q.gap), i = -n; i <= n; i++) {
          const v = i * q.gap; cuts.length = 0;
          let xj = C[m - 2] - q.x, zj = C[m - 1] - q.z, dj = -xj * si + zj * co - v;
          for (let e = 0; e < m; e += 2) {
            const xi = C[e] - q.x, zi = C[e + 1] - q.z, d = -xi * si + zi * co - v;
            if (d > 0 !== dj > 0) { const t = d / (d - dj), x = xi + (xj - xi) * t, z = zi + (zj - zi) * t; cuts.push(x * co + z * si); }
            xj = xi; zj = zi; dj = d;
          }
          cuts.sort((a, b) => a - b);
          for (let e = 0; e + 1 < cuts.length; e += 2) {
            const u0 = Math.max(-q.hu, cuts[e]), u1 = Math.min(q.hu, cuts[e + 1]); if (u1 - u0 < 0.05) continue;
            const ax = q.x + u0 * co - v * si, az = q.z + u0 * si + v * co, bx = q.x + u1 * co - v * si, bz = q.z + u1 * si + v * co;
            if (P.sees({ minX: Math.min(ax, bx), maxX: Math.max(ax, bx), minZ: Math.min(az, bz), maxZ: Math.max(az, bz) }, 1)) P.line([ax, az, bx, bz], q.w, q.col, undefined, 'butt');
          }
        }
        continue;
      }
      if (q.t === 'text') {
        const r = q.h * (0.6 + q.str.length * 0.5); if (!P.sees({ minX: q.x - r, maxX: q.x + r, minZ: q.z - r, maxZ: q.z + r })) continue;
        g.save(); g.translate(P.px(q.x), P.pz(q.z)); g.rotate(q.ang + Math.PI / 2); g.scale((q.h * k * 0.72) / 72, (q.h * k) / 72);
        g.fillStyle = q.col; g.font = '100px "Rubik Mono One", "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText(q.str, 0, 36); g.restore(); continue;
      }
      const pts = q.t === 'poly' ? q.outer : q.pts;
      if (!P.sees(bbox(q, pts), 3)) continue;
      if (q.clip) { g.save(); g.beginPath(); P.ring(q.clip); g.clip(); }
      if (q.t === 'poly') P.poly({ outer: q.outer, holes: q.holes ?? [] }, q.fill);
      else if (q.closed) { g.strokeStyle = q.col; g.lineWidth = Math.max(0.7, q.w * k); g.lineJoin = 'round'; g.beginPath(); P.ring(q.pts); g.stroke(); } else P.line(q.pts, q.w, q.col, q.dash, q.round ? 'round' : 'butt');
      if (q.clip) g.restore();
    }
    for (const wl of md.waterlines) if (P.sees(bbox(wl, wl.pts), wl.width)) P.line(wl.pts, wl.width, PAINT.water);
    yield;

    // roads: sidewalks under everything, then asphalt, then markings
    const seen = (r: Road, m: number) => P.sees(bbox(r, r.pts), m);
    const carV = car.filter((r) => seen(r, r.width + 7)), footV = foot.filter((r) => seen(r, r.width + 1));
    for (const r of carV) if (r.sidewalk) P.line(r.pts, r.width + 6.2, PAINT.sidewalk);
    for (const r of carV) if (r.sidewalk) P.line(r.pts, r.width + 0.7, PAINT.curb);
    for (const r of footV) {
      const col = md.snow && !/steps|pedestrian/.test(r.cls) ? '#cfdaf0' : r.cls === 'cycleway' ? PAINT.cycle : r.cls === 'steps' ? PAINT.steps : r.cls === 'pedestrian' ? PAINT.plaza : r.cls === 'track' ? PAINT.sand : PAINT.footway;
      P.line(r.pts, r.width, col);
      if (r.cls === 'steps') P.line(r.pts, r.width * 0.9, 'rgba(120,100,80,0.45)', [0.12, 0.28], 'butt');
    }
    for (const r of carV) P.line(r.pts, r.width, r.cls === 'service' ? PAINT.asphaltLight : PAINT.asphalt);
    for (const r of [...footV, ...carV]) if (r.surface && r.surface >= 2 && !(r.surface === 2 && r.car)) P.line(r.pts, r.width * 0.96, surf[r.surface as 2 | 3 | 4]);
    for (const r of carV) {
      if (r.width < 5.5 || r.cls === 'service' || (r.surface ?? 0) >= 3) continue;
      const big = r.cls === 'motorway' || r.cls === 'trunk' || r.cls === 'primary';
      if (r.oneway === 0) P.line(r.pts, 0.18, big ? PAINT.yellow : PAINT.marking, big ? undefined : [3, 3], 'butt');
      else P.line(r.pts, 0.15, PAINT.marking, [3, 4], 'butt');
    }
    // zebra crossings at crossing nodes, across the nearest road
    for (const poi of md.pois) {
      if (poi.kind !== 'crossing') continue;
      if (poi.x < P.x0 - 10 || poi.x > P.x0 + P.span + 10 || poi.z < P.z0 - 10 || poi.z > P.z0 + P.span + 10) continue;
      let best: Road | null = null, bd = 6, ang = 0;
      for (const r of carV) {
        const p = r.pts, rb = bbox(r, p);
        if (poi.x < rb.minX - 6 || poi.x > rb.maxX + 6 || poi.z < rb.minZ - 6 || poi.z > rb.maxZ + 6) continue;
        for (let i = 0; i < p.length / 2 - 1; i++) {
          const [d] = segDist(poi.x, poi.z, p[i * 2], p[i * 2 + 1], p[i * 2 + 2], p[i * 2 + 3]);
          if (d < bd) { bd = d; best = r; ang = Math.atan2(p[i * 2 + 3] - p[i * 2 + 1], p[i * 2 + 2] - p[i * 2]); }
        }
      }
      if (!best) continue;
      g.save();
      g.translate(P.px(poi.x), P.pz(poi.z));
      g.rotate(ang);
      g.fillStyle = PAINT.marking;
      const w = best.width;
      for (let s = -w / 2 + 0.3; s < w / 2 - 0.3; s += 1.0) g.fillRect(-1.6 * k, s * k, 3.2 * k, 0.5 * k);
      g.restore();
    }
    // parking stalls
    for (const a of md.areas) if (a.kind === 'parking' && P.sees(bbox(a, a.outer))) { g.save(); g.beginPath(); P.ring(a.outer); g.clip(); const b = bbox(a, a.outer); g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = Math.max(1, 0.12 * k); for (let x = b.minX; x < b.maxX; x += 2.6) { g.beginPath(); g.moveTo(P.px(x), P.pz(b.minZ)); g.lineTo(P.px(x), P.pz(b.maxZ)); g.stroke(); } g.restore(); }
    yield;

    // cel cast shadows from the buildings, swept away from the sun
    if (opts.cast !== false) {
    const sd = opts.sunDir;
    const sl = Math.max(0.25, sd.y);
    const ox = (-sd.x / sl), oz = (-sd.z / sl);
    const reach = 90 * Math.max(Math.abs(ox), Math.abs(oz));
    g.fillStyle = PAINT.shadow;
    g.globalCompositeOperation = 'source-over';
    const sh = document.createElement('canvas');
    sh.width = sh.height = P.size;
    const s2 = sh.getContext('2d')!;
    s2.fillStyle = '#000';
    for (const [i, b] of md.buildings.entries()) {
      if (!P.sees(bbox(b, b.outer), reach)) continue;
      if (full && ++tick % 100 === 0) yield;
      const h = Math.min(opts.roofOf(i), 90);
      const dx = ox * h, dz = oz * h;
      const r = b.outer, n = r.length / 2;
      s2.beginPath();
      for (let e = 0; e < n; e++) {
        const f = (e + 1) % n;
        s2.moveTo(P.px(r[e * 2]), P.pz(r[e * 2 + 1]));
        s2.lineTo(P.px(r[f * 2]), P.pz(r[f * 2 + 1]));
        s2.lineTo(P.px(r[f * 2] + dx), P.pz(r[f * 2 + 1] + dz));
        s2.lineTo(P.px(r[e * 2] + dx), P.pz(r[e * 2 + 1] + dz));
        s2.closePath();
      }
      s2.fill('nonzero');
      s2.beginPath();
      for (let e = 0; e < n; e++) { const X = P.px(r[e * 2] + dx), Z = P.pz(r[e * 2 + 1] + dz); if (e) s2.lineTo(X, Z); else s2.moveTo(X, Z); }
      s2.closePath(); s2.fill();
    }
    g.globalAlpha = 0.28;
    g.drawImage(sh, 0, 0);
    g.globalAlpha = 1;
    sh.width = sh.height = 1;
    }
    // a dark contact line hugging each footprint
    g.strokeStyle = 'rgba(30,15,70,0.45)';
    g.lineWidth = Math.max(1, 0.5 * k);
    for (const b of md.buildings) { if (!P.sees(bbox(b, b.outer), 1)) continue; if (full && ++tick % 200 === 0) yield; g.beginPath(); P.ring(b.outer); g.stroke(); }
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
  private tileCanvas = document.createElement('canvas');
  /** a piece of the tile on its way to the GPU, and the tile at half size, a quarter... */
  private strip = document.createElement('canvas');
  private halves: HTMLCanvasElement[] = [];
  /** how many times a tile halves evenly; and all nine at that size */
  private even: number;
  private small = document.createElement('canvas');
  private dot = document.createElement('canvas');
  private job: { si: number; sj: number; ti: number; tj: number; it: Generator<void>; P: GroundPainter } | null = null;
  private ready = false;
  /** part way through painting a tile */
  get busy() { return !!this.job; }
  constructor(private art: GroundArt, quality: boolean) {
    this.T = 120;
    // (a whole number of dots to a paving slab, or its joints beat against them)
    this.S = quality ? 1200 : 600;
    this.even = quality ? 4 : 3;
    this.small.width = this.small.height = (this.S >> this.even) * 3;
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
        const c = (this.halves[l] ??= document.createElement('canvas')); if (c.width !== s || c.height !== s) c.width = c.height = s;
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

  /** paint the whole window now (loading) */
  fill(renderer: THREE.WebGLRenderer, x: number, z: number) {
    for (let i = 0; i < 9 * 60; i++) {
      this.update(renderer, x, z);
      if (!this.job && this.missing(x, z) === 0) break;
    }
  }
  /** fill, giving the loading screen a frame every ~25 ms */
  async fillAsync(renderer: THREE.WebGLRenderer, x: number, z: number, breathe: () => Promise<unknown>) {
    let t0 = performance.now();
    for (let i = 0; i < 9 * 60; i++) {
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

  dispose() { this.atlas.dispose(); for (const c of [this.tileCanvas, this.strip, this.small, ...this.halves]) if (c) c.width = c.height = 1; }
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
export function dioramaEdge(world: World, fence = true): THREE.Group {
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
  if (!fence) return grp;
  // the edge of the world: a faint glowing fence line so the boundary reads before you hit it
  const lineMat = new THREE.MeshBasicMaterial({ color: 0x9ef3ff, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false, fog: true });
  for (const [ax, az, bx, bz] of sides) {
    const seg = 80, pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= seg; i++) {
      const t = i / seg, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      const top = Math.max(hf.at(x, z), world.waterAt(x, z) || -Infinity);
      pos.push(x, top, z, x, top + 3, z);
      if (i < seg) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    const m = new THREE.Mesh(geo, lineMat);
    m.renderOrder = 2;
    grp.add(m);
  }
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
