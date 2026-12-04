import * as THREE from 'three';
import type { MapData, Building } from '../geo/mapdata';
import { World, PolySurface, WallSeg, Rail, Oriented } from './collision';
import { pointInRing, ringCentroid, bounds } from '../geo/geom';
import { toon, GRADIENT_3 } from '../render/toon';
import { mulberry32 } from '../core/math';
import { localeAt } from '../geo/locale';
import { addRooms, ROOMS } from '../render/rooms';
import { facadeTextures, storefrontTextures, roofTexture, shingleTexture, tinTexture, STORE, type Facade } from '../render/streetart';
import { regionAt, pickWeighted, type Region, type HouseStyle } from '../geo/region';

// Buildings: real footprints extruded to their mapped height (or a height guessed from the
// building type and how dense the neighbourhood is), with cel facades, flat roofs you can skate,
// grindable roof edges and wall-rideable walls.

export type { Facade };

export interface BuildingInfo {
  b: Building;
  base: number; top: number; height: number;
  cx: number; cz: number;
  facade: Facade;
  /** 0..1 how built-up the neighbourhood is */
  density: number;
  /** a house with a pitched roof: `top` is the eaves, `ridge` the top of the roof */
  pitched?: boolean;
  ridge?: number;
}

// sunny, saturated pastels: the street-level palette of the genre
const TINTS = ['#fff1c9', '#ffd9b0', '#c9e8ff', '#ffcfe0', '#cdf3d2', '#e2d4ff', '#fff6e0', '#ffc9a8', '#bff0e8', '#f6f0b8', '#d6e0ff', '#ffb8b8', '#ffe08a'];
const GLASS_TINTS = ['#9fd8ff', '#c8ccdc', '#e6c7a0', '#c9b4ff', '#a8f0d8', '#8fb0ff', '#ffc4d8', '#7a9cff'];
const ROOF_TINTS = ['#b9b3cf', '#a8a3c4', '#c9bfd3', '#9fb0c8', '#c3b49c'];
// brick carries its own colour in the texture; the tint only shifts it a little
// travertine, marble, limestone, sandstone
const STONE_TINTS = ['#fbf8f0', '#f4eee0', '#efe6d2', '#fffdf8', '#ece4d6', '#f6ecda'];
const BRICK_TINTS = ['#ffffff', '#fff4ec', '#f4ecec', '#ffeedd', '#ece6f0'];

/** The minimum-area rectangle around a ring, with u along its longer side. */
function obb(ring: number[]) {
  const n = ring.length / 2;
  let best = { cx: 0, cz: 0, ang: 0, hl: 0, hw: 0, area: Infinity };
  for (let e = 0; e < n; e++) {
    const f = (e + 1) % n;
    const dx = ring[f * 2] - ring[e * 2], dz = ring[f * 2 + 1] - ring[e * 2 + 1], l = Math.hypot(dx, dz);
    if (l < 0.5) continue;
    const c = dx / l, s = dz / l;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let k = 0; k < n; k++) {
      const x = ring[k * 2], z = ring[k * 2 + 1];
      const u = x * c + z * s, v = -x * s + z * c;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (area >= best.area) continue;
    const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
    let ang = Math.atan2(s, c), hl = (u1 - u0) / 2, hw = (v1 - v0) / 2;
    if (hw > hl) { ang += Math.PI / 2; [hl, hw] = [hw, hl]; }
    best = { cx: um * c - vm * s, cz: um * s + vm * c, ang, hl, hw, area };
  }
  return best;
}

interface Acc { pos: number[]; nor: number[]; uv: number[]; col: number[] }
const acc = (): Acc => ({ pos: [], nor: [], uv: [], col: [] });

export interface BuildingSet {
  infos: BuildingInfo[];
  group: THREE.Group;
  materials: THREE.MeshToonMaterial[];
  setNight(k: number): void;
}

function guessLevels(b: Building, density: number, r: () => number) {
  const k = b.kind;
  if (/^(garage|garages|shed|carport|hut|kiosk|cabin|toilets|service|transformer_tower|bunker)$/.test(k)) return 1;
  if (/^(house|detached|semidetached_house|bungalow|farm|static_caravan)$/.test(k)) return 2;
  if (k === 'terrace') return 3;
  if (/^(industrial|warehouse|manufacture|hangar|barn|greenhouse|farm_auxiliary)$/.test(k)) return 2;
  if (/^(church|cathedral|mosque|temple|chapel)$/.test(k)) return 4;
  if (k === 'school' || k === 'kindergarten') return 3;
  if (b.area < 60) return 1 + Math.round(r() * 1.5 + density * 2);
  const base = /^(apartments|residential|dormitory|hotel)$/.test(k) ? 4 : /^(commercial|office|retail)$/.test(k) ? 4 : 2;
  return Math.max(1, Math.round(base * (0.5 + density) + r() * (2 + density * 10) * Math.min(1, b.area / 400)));
}

/** greedy colouring of the footprint-neighbour graph into 8 steps (0..7), smallest free step first */
function layerSteps(bs: MapData['buildings']): Uint8Array {
  const n = bs.length, steps = new Uint8Array(n);
  const bb = bs.map((b) => { const r = bounds(b.outer); return [r.minX - 0.5, r.maxX + 0.5, r.minZ - 0.5, r.maxZ + 0.5]; });
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => bb[a][0] - bb[b][0]);
  const nb: number[][] = Array.from({ length: n }, () => []);
  for (let oi = 0; oi < n; oi++) {
    const a = order[oi], A = bb[a];
    for (let oj = oi + 1; oj < n; oj++) {
      const b = order[oj], B = bb[b];
      if (B[0] > A[1]) break;
      if (B[3] < A[2] || B[2] > A[3]) continue;
      nb[a].push(b); nb[b].push(a);
    }
  }
  // most-connected first, so the crowded clusters get distinct steps
  const byDeg = Array.from({ length: n }, (_, i) => i).sort((a, b) => nb[b].length - nb[a].length);
  const done = new Uint8Array(n);
  for (const i of byDeg) {
    let used = 0;
    for (const j of nb[i]) if (done[j]) used |= 1 << steps[j];
    let c = 0;
    while (c < 8 && used & (1 << c)) c++;
    steps[i] = c < 8 ? c : i % 8;
    done[i] = 1;
  }
  return steps;
}

export function buildBuildings(md: MapData, world: World, chunks = 8, region: Region = regionAt(md.proj.lat0, md.proj.lon0)): BuildingSet {
  const half = md.half, rnd = mulberry32(99);
  // neighbourhood density: footprint coverage on a 50 m grid, smoothed
  const G = Math.ceil((half * 2) / 50), cov = new Float32Array(G * G);
  const cell = (x: number, z: number) => Math.min(G - 1, Math.max(0, Math.floor((x + half) / 50))) + Math.min(G - 1, Math.max(0, Math.floor((z + half) / 50))) * G;
  for (const b of md.buildings) { const [cx, cz] = ringCentroid(b.outer); cov[cell(cx, cz)] += b.area / 2500; }
  const dens = new Float32Array(G * G);
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    let s = 0, w = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= G || jj >= G) continue; s += cov[jj * G + ii]; w++; }
    dens[j * G + i] = Math.min(1, (s / w) * 1.6);
  }
  // houses come in the region's wall finishes, each its own texture
  const kinds: string[] = ['glass', 'flats', 'shed', 'stone', ...region.houseStyles.map(([st]) => 'house:' + st)];
  const tex = kinds.map((k, i) => k.startsWith('house:') ? facadeTextures('house', 31 + i, k.slice(6) as HouseStyle) : facadeTextures(k as Facade, 31 + i));
  const wallMats = kinds.map((_, i) => {
    const m = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: GRADIENT_3, map: tex[i].map, vertexColors: true, emissive: 0xffffff, emissiveMap: tex[i].lit, emissiveIntensity: 0 });
    // rooms behind the windows (towers get deeper office floors)
    addRooms(m, tex[i].glass, kinds[i] === 'glass' ? 5 : 3.6);
    return m;
  });
  const roofMat = toon(0xffffff, { vertexColors: true, bands: 3, detail: true, map: roofTexture(77) });
  // street level: shop fronts, shutters and tags under anything that isn't a house
  // the shop fronts speak the local language (a little)
  const store = storefrontTextures(53, localeAt(md.proj.lat0, md.proj.lon0));
  const storeMat = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: GRADIENT_3, map: store.map, emissive: 0xffffff, emissiveMap: store.lit, emissiveIntensity: 0 });
  const stores: Acc[] = Array.from({ length: chunks * chunks }, () => acc());
  const C = chunks, cs = (half * 2) / C;
  const walls: Acc[][] = Array.from({ length: C * C }, () => kinds.map(() => acc()));
  const roofs: Acc[] = Array.from({ length: C * C }, () => acc());
  const infos: BuildingInfo[] = [];
  const col = new THREE.Color();

  const tileMat = toon(0xffffff, { vertexColors: true, bands: 3, detail: false, map: shingleTexture(5) });
  const tinMat = toon(0xffffff, { vertexColors: true, bands: 3, detail: false, map: tinTexture(6) });
  const tiles: Acc[] = Array.from({ length: C * C }, () => acc());
  const tins: Acc[] = Array.from({ length: C * C }, () => acc());
  /** push a flat-shaded triangle, wound so its normal faces `up` (roughly) */
  const tri = (a: Acc, p: number[][], uvs: number[][], c: number[], up: number[]) => {
    const ux = p[1][0] - p[0][0], uy = p[1][1] - p[0][1], uz = p[1][2] - p[0][2];
    const vx = p[2][0] - p[0][0], vy = p[2][1] - p[0][1], vz = p[2][2] - p[0][2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    let ord = [0, 1, 2];
    if (nx * up[0] + ny * up[1] + nz * up[2] < 0) { ord = [0, 2, 1]; nx = -nx; ny = -ny; nz = -nz; }
    for (const i of ord) { a.pos.push(p[i][0], p[i][1], p[i][2]); a.nor.push(nx, ny, nz); a.uv.push(uvs[i][0], uvs[i][1]); a.col.push(c[0], c[1], c[2]); }
  };
  type Box = ReturnType<typeof obb>;
  /**
   * A gable or hip roof over the house's rectangle: overhanging tiled planes (and their dark
   * undersides), wall-coloured gable ends, sometimes a chimney. It's skateable: the slopes are a
   * surface, the ridge and the gutters are grind rails.
   */
  const pitchedRoof = (o: Box, eave: number, rise: number, ci: number, wall: number[], base: number, fill: number, wa: Acc, tin: boolean) => {
    const c = Math.cos(o.ang), s = Math.sin(o.ang);
    const W = (u: number, v: number, y: number) => [o.cx + u * c - v * s, y, o.cz + u * s + v * c];
    // gables only on true rectangles (an L-shape would leave a gable end hanging over its notch)
    const gable = fill > 0.88 && rnd() < (o.hl / o.hw > 1.25 ? region.gable : region.gable * 0.45);
    const { hl, hw } = o, ov = 0.45, slope = rise / hw;
    const ridgeH = hl - (gable ? 0 : hw); // half length of the ridge line
    const ridgeY = eave + rise, eY = eave - ov * slope;
    const tc = new THREE.Color(region.roofTints[Math.floor(rnd() * region.roofTints.length)]);
    const t = [tc.r, tc.g, tc.b], under = [tc.r * 0.45, tc.g * 0.45, tc.b * 0.5];
    const ta = (tin ? tins : tiles)[ci];
    const run = Math.hypot(hw + ov, rise + ov * slope);
    // the two long slopes (trapezoids for a hip, rectangles for a gable)
    for (const sv of [1, -1]) {
      const E0 = W(-hl - ov, sv * (hw + ov), eY), E1 = W(hl + ov, sv * (hw + ov), eY);
      const R0 = W(-(gable ? hl + ov : ridgeH), 0, ridgeY), R1 = W(gable ? hl + ov : ridgeH, 0, ridgeY);
      const uv = [[(-hl - ov) / 2, 0], [(hl + ov) / 2, 0], [(gable ? hl + ov : ridgeH) / 2, run / 2], [-(gable ? hl + ov : ridgeH) / 2, run / 2]];
      const up = [-s * sv * 0.5, 1, c * sv * 0.5];
      tri(ta, [E0, E1, R1], [uv[0], uv[1], uv[2]], t, up); tri(ta, [E0, R1, R0], [uv[0], uv[2], uv[3]], t, up);
      const d = 0.14, dn = [0, -1, 0];
      const lo = (p: number[]) => [p[0], p[1] - d, p[2]];
      tri(ta, [lo(E0), lo(E1), lo(R1)], uv.slice(0, 3), under, dn); tri(ta, [lo(E0), lo(R1), lo(R0)], [uv[0], uv[2], uv[3]], under, dn);
      // fascia board along the eave
      const F0 = W(-hl - ov, sv * (hw + ov), eY - d), F1 = W(hl + ov, sv * (hw + ov), eY - d);
      const out = [-s * sv, 0, c * sv];
      tri(ta, [E0, E1, F1], [[0, 0], [0, 0], [0, 0]], [0.95, 0.95, 0.98], out); tri(ta, [E0, F1, F0], [[0, 0], [0, 0], [0, 0]], [0.95, 0.95, 0.98], out);
    }
    for (const su of [1, -1]) {
      if (gable) {
        // gable end: a wall triangle up to the ridge, with the facade (an attic window) on it
        const A = W(su * hl, -hw, eave), B = W(su * hl, hw, eave), R = W(su * hl, 0, ridgeY);
        const tv = (y: number) => (y - base) / 12.8;
        tri(wa, [A, B, R], [[0, tv(eave)], [(2 * hw) / 12, tv(eave)], [hw / 12, tv(ridgeY)]], wall, [su * c, 0, su * s]);
        // the verge: tile edge over the gable
        const V0 = W(su * (hl + ov), -(hw + ov), eY), V1 = W(su * (hl + ov), hw + ov, eY), VR = W(su * (hl + ov), 0, ridgeY);
        const lo = (p: number[]) => [p[0], p[1] - 0.14, p[2]];
        tri(ta, [V0, VR, lo(VR)], [[0, 0], [0, 0], [0, 0]], [0.95, 0.95, 0.98], [su * c, 0, su * s]); tri(ta, [V0, lo(VR), lo(V0)], [[0, 0], [0, 0], [0, 0]], [0.95, 0.95, 0.98], [su * c, 0, su * s]);
        tri(ta, [V1, VR, lo(VR)], [[0, 0], [0, 0], [0, 0]], [0.95, 0.95, 0.98], [su * c, 0, su * s]); tri(ta, [V1, lo(VR), lo(V1)], [[0, 0], [0, 0], [0, 0]], [0.95, 0.95, 0.98], [su * c, 0, su * s]);
      } else {
        // hip end: a tiled triangle sloping up to the ridge end
        const E0 = W(su * (hl + ov), -(hw + ov), eY), E1 = W(su * (hl + ov), hw + ov, eY), R = W(su * ridgeH, 0, ridgeY);
        const up = [su * c * 0.5, 1, su * s * 0.5];
        tri(ta, [E0, E1, R], [[-(hw + ov) / 2, 0], [(hw + ov) / 2, 0], [0, run / 2]], t, up);
        const lo = (p: number[]) => [p[0], p[1] - 0.14, p[2]];
        tri(ta, [lo(E0), lo(E1), lo(R)], [[0, 0], [0, 0], [0, 0]], under, [0, -1, 0]);
      }
    }
    // ridge cap
    const r0 = W(-(gable ? hl + ov : ridgeH), 0, ridgeY + 0.06), r1 = W(gable ? hl + ov : ridgeH, 0, ridgeY + 0.06);
    const cap = [t[0] * 0.75, t[1] * 0.75, t[2] * 0.75];
    for (const sv of [1, -1]) {
      const q0 = W(-(gable ? hl + ov : ridgeH), sv * 0.18, ridgeY - 0.06), q1 = W(gable ? hl + ov : ridgeH, sv * 0.18, ridgeY - 0.06);
      tri(ta, [q0, q1, r1], [[0, 0], [0, 0], [0, 0]], cap, [0, 1, 0]); tri(ta, [q0, r1, r0], [[0, 0], [0, 0], [0, 0]], cap, [0, 1, 0]);
    }
    // a chimney on some
    if (rnd() < 0.4) {
      const cu = (rnd() < 0.5 ? -1 : 1) * Math.min(hl * 0.55, Math.max(0, ridgeH - 0.6)), cv = hw * (rnd() < 0.5 ? 0.35 : -0.35);
      const y0 = eave + rise * (1 - Math.abs(cv) / hw) - 0.4, y1 = ridgeY + 0.9, k = 0.38;
      const brick = [0.66, 0.3, 0.24];
      const P = (du: number, dv: number, y: number) => W(cu + du, cv + dv, y);
      const faces: [number[], number[], number[]][] = [
        [[k, -k], [k, k], [c, 0, s]], [[-k, k], [-k, -k], [-c, 0, -s]], [[k, k], [-k, k], [-s, 0, c]], [[-k, -k], [k, -k], [s, 0, -c]],
      ];
      for (const [p0, p1, n] of faces) {
        const a = P(p0[0], p0[1], y0), b2 = P(p1[0], p1[1], y0), a1 = P(p0[0], p0[1], y1), b1 = P(p1[0], p1[1], y1);
        tri(ta, [a, b2, b1], [[0, 0], [0, 0], [0, 0]], brick, n); tri(ta, [a, b1, a1], [[0, 0], [0, 0], [0, 0]], brick, n);
      }
      const T = [P(-k, -k, y1), P(k, -k, y1), P(k, k, y1), P(-k, k, y1)];
      tri(ta, [T[0], T[1], T[2]], [[0, 0], [0, 0], [0, 0]], [0.3, 0.2, 0.25], [0, 1, 0]); tri(ta, [T[0], T[2], T[3]], [[0, 0], [0, 0], [0, 0]], [0.3, 0.2, 0.25], [0, 1, 0]);
      world.add(new Oriented(o.cx + cu * c - cv * s, o.cz + cu * s + cv * c, o.ang, y0, -k, k, -k, k, () => y1 - y0, 'chimney'));
    }
    // collision: the slopes over the footprint (not the overhang, so pavements stay clear)
    world.add(new Oriented(o.cx, o.cz, o.ang, eave, -hl, hl, -hw, hw, (u, v) => {
      const h = gable ? rise * (1 - Math.abs(v) / hw) : rise * Math.min(1 - Math.abs(v) / hw, (hl - Math.abs(u)) / hw);
      return h;
    }, 'roof'));
    // the ridge and both gutters grind
    if (ridgeH > 1) world.addRail(new Rail(new THREE.Vector3(...W(-ridgeH, 0, ridgeY + 0.05)), new THREE.Vector3(...W(ridgeH, 0, ridgeY + 0.05)), 'roof ridge', 'coping'));
    for (const sv of [1, -1]) world.addRail(new Rail(new THREE.Vector3(...W(-hl + 0.3, sv * hw, eave + 0.06)), new THREE.Vector3(...W(hl - 0.3, sv * hw, eave + 0.06)), 'gutter', 'coping'));
  };

  // walls sit a few centimetres in from the footprint and flat roofs a touch up or down, by a
  // different step for every pair of neighbours (touching or overlapping footprints, as stacked
  // parts and duplicates in dense cities are), so no two of them ever draw on the same plane
  const shade = layerSteps(md.buildings);
  let bIdx = 0;
  for (const b of md.buildings) {
    const step = shade[bIdx++];
    const wallInset = 0.03 + step * 0.03;
    const [cx, cz] = ringCentroid(b.outer);
    const density = dens[cell(cx, cz)];
    let base = Infinity, hi = -Infinity;
    for (let k = 0; k < b.outer.length; k += 2) { const t = world.terrainAt(b.outer[k], b.outer[k + 1]); base = Math.min(base, t); hi = Math.max(hi, t); }
    let height = b.height;
    if (!isFinite(height)) height = guessLevels(b, density, rnd) * 3.2 + 0.6 + rnd() * 0.8;
    // on a slope the roof sits above the uphill side, not the lowest corner
    height = Math.max(height, hi - base + 2.6);
    let top = base + height;
    const facade: Facade = b.landmark ? 'stone' : /^(garage|garages|shed|industrial|warehouse|manufacture|hangar|barn|carport|service)$/.test(b.kind) ? 'shed'
      : height > 24 && (/^(commercial|office|retail|hotel|yes)$/.test(b.kind)) ? 'glass'
        : /^(house|detached|semidetached_house|bungalow|terrace|farm|cabin|church|chapel)$/.test(b.kind) || height < 8 ? 'house' : 'flats';
    const raised = b.minHeight > 2.5 && b.minHeight < height - 1;
    // ordinary houses get a pitched roof when their footprint is close to a rectangle
    const box = facade === 'house' && !raised && !b.holes.length && b.area > 18 && b.area < 500 && height < 14 && !/^(church|chapel|cathedral)$/.test(b.kind) ? obb(b.outer) : null;
    // some regions build houses flat-roofed (courtyard houses, concrete blocks you can sit on)
    const pitch = box && b.area / box.area > 0.7 && box.hw > 1.6 && rnd() >= region.flatHouses ? box : null;
    let rise = 0;
    const style = facade === 'house' ? pickWeighted(region.houseStyles, rnd()) : null;
    if (pitch) {
      const [p0, p1] = region.pitch;
      rise = Math.min(5.5, pitch.hw * (p0 + rnd() * (p1 - p0)));
      // a mapped height includes the roof; a guessed one is the walls
      if (isFinite(b.height)) { top = Math.max(base + 2.8, hi + 2.4, top - rise); height = top - base; }
    }
    const info: BuildingInfo = { b, base, top, height, cx, cz, facade, density, pitched: !!pitch, ridge: top + rise };
    infos.push(info);
    const bottom = raised ? base + b.minHeight : base - 1.5;
    world.add(new PolySurface(b.outer, b.holes, top, 'roof', raised));

    const ci = Math.min(C - 1, Math.max(0, Math.floor((cx + half) / cs))) + Math.min(C - 1, Math.max(0, Math.floor((cz + half) / cs))) * C;
    const wa = walls[ci][kinds.indexOf(style ? 'house:' + style : facade)];
    const hex = b.colour && /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(b.colour) ? (b.colour.startsWith('#') ? b.colour : '#' + b.colour) : null;
    const named = b.colour && /^[a-z]+$/i.test(b.colour) && b.colour.toLowerCase() in THREE.Color.NAMES ? b.colour.toLowerCase() : null;
    const pal = facade === 'glass' ? GLASS_TINTS : style === 'brick' ? BRICK_TINTS : facade === 'house' ? region.houseTints : facade === 'flats' ? region.flatTints : facade === 'stone' ? STONE_TINTS : TINTS;
    col.set(hex ?? named ?? pal[Math.floor(rnd() * pal.length)]);
    if (b.colour) col.lerp(new THREE.Color(0xffffff), 0.35); // mapped colours, softened toward the cel palette
    const wr = col.r, wg = col.g, wb = col.b;
    // shop fronts where the street is busy enough to have shops, on anything but houses
    const hasShops = facade !== 'house' && facade !== 'stone' && height > STORE.height + 2 && (facade === 'shed' || density > 0.2 || /^(commercial|retail)$/.test(b.kind)) && b.minHeight < 1;
    const shopOff = Math.floor(rnd() * STORE.bays) * STORE.bayW;
    for (const ring of [b.outer, ...b.holes]) {
      const n = ring.length / 2;
      const R = insetRing(ring, ring === b.outer ? wallInset : -wallInset);
      let u = 0;
      for (let e = 0; e < n; e++) {
        const f = (e + 1) % n;
        const ax = ring[e * 2], az = ring[e * 2 + 1], bx = ring[f * 2], bz = ring[f * 2 + 1];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.01) continue;
        const dx = (bx - ax) / len, dz = (bz - az) / len;
        // outward: the side of the edge that isn't the building
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        const inside = pointInRing(mx - dz * 0.05, mz + dx * 0.05, b.outer) && !b.holes.some((h) => pointInRing(mx - dz * 0.05, mz + dx * 0.05, h));
        const out: 1 | -1 = inside ? -1 : 1;
        const nx = -dz * out, nz = dx * out;
        // texture u must run left to right as seen from outside; edges wound the other way read
        // mirrored (backwards shop signs), so their u runs negative instead (both textures repeat in u)
        const fu = out > 0 ? 1 : -1;
        const u0 = (fu * u) / 12, u1 = (fu * (u + len)) / 12;
        const shopTop = base + STORE.height;
        const shop = hasShops && ring === b.outer && len >= 2.5;
        const lo = shop ? shopTop : bottom;
        const v0 = (lo - base) / 12.8, v1 = (top - base) / 12.8;
        const [ix, iz, jx, jz] = [R[e * 2], R[e * 2 + 1], R[f * 2], R[f * 2 + 1]];
        const P = [[ix, lo, iz, u0, v0], [jx, lo, jz, u1, v0], [jx, top, jz, u1, v1], [ix, top, iz, u0, v1]];
        const tri = out > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        for (const t of tri) { const q = P[t]; wa.pos.push(q[0], q[1], q[2]); wa.nor.push(nx, 0, nz); wa.uv.push(q[3], q[4]); wa.col.push(wr, wg, wb); }
        if (shop) {
          // a random starting bay per building, so neighbours don't repeat the same shops
          const s0 = (fu * (u + shopOff)) / STORE.bayW / STORE.bays, s1 = (fu * (u + shopOff + len)) / STORE.bayW / STORE.bays;
          const w0 = (bottom - base) / STORE.height;
          const Q = [[ix, bottom, iz, s0, w0], [jx, bottom, jz, s1, w0], [jx, shopTop, jz, s1, 1], [ix, shopTop, iz, s0, 1]];
          const sa = stores[ci];
          for (const t of tri) { const q = Q[t]; sa.pos.push(q[0], q[1], q[2]); sa.nor.push(nx, 0, nz); sa.uv.push(q[3], q[4]); sa.col.push(1, 1, 1); }
        }
        u += len;
        if (ring === b.outer && len >= 3.5 && height >= 3) world.addWall(new WallSeg(ax, az, bx, bz, base, top, out, 'wall'));
      }
    }
    if (pitch) {
      pitchedRoof(pitch, top, rise, ci, [wr, wg, wb], base, b.area / pitch.area, wa, pickWeighted(region.roofKinds, rnd()) === 'tin');
      continue;
    }
    // roof
    const contour = [] as THREE.Vector2[];
    for (let k = 0; k < b.outer.length; k += 2) contour.push(new THREE.Vector2(b.outer[k], b.outer[k + 1]));
    const holes = b.holes.map((h) => { const a: THREE.Vector2[] = []; for (let k = 0; k < h.length; k += 2) a.push(new THREE.Vector2(h[k], h[k + 1])); return a; });
    let tris: number[][] = [];
    try { tris = THREE.ShapeUtils.triangulateShape(contour, holes); } catch { tris = []; }
    const all = contour.concat(...holes);
    col.set(ROOF_TINTS[Math.floor(rnd() * ROOF_TINTS.length)]);
    const ra = roofs[ci];
    for (const t of tris) {
      const [a, bq, c] = [all[t[0]], all[t[1]], all[t[2]]];
      // up-facing winding
      const cross = (bq.x - a.x) * (c.y - a.y) - (bq.y - a.y) * (c.x - a.x);
      const ord = cross < 0 ? [a, bq, c] : [a, c, bq];
      for (const q of ord) { ra.pos.push(q.x, top + step * 0.02, q.y); ra.nor.push(0, 1, 0); ra.uv.push(q.x / 8, q.y / 8); ra.col.push(col.r, col.g, col.b); }
    }
    // raised parts get an underside
    if (raised) for (const t of tris) {
      const [a, bq, c] = [all[t[0]], all[t[1]], all[t[2]]];
      const cross = (bq.x - a.x) * (c.y - a.y) - (bq.y - a.y) * (c.x - a.x);
      const ord = cross < 0 ? [a, c, bq] : [a, bq, c];
      for (const q of ord) { ra.pos.push(q.x, bottom, q.y); ra.nor.push(0, -1, 0); ra.uv.push(0, 0); ra.col.push(col.r * 0.7, col.g * 0.7, col.b * 0.7); }
    }
    // a parapet lip around the roof edge (visual) and grindable coping just inside it
    const ring = b.outer, n = ring.length / 2;
    const inset: THREE.Vector3[] = [];
    for (let e = 0; e < n; e++) {
      const pv = (e + n - 1) % n, nx_ = (e + 1) % n;
      const x = ring[e * 2], z = ring[e * 2 + 1];
      let ux = 0, uz = 0;
      for (const [a0, b0] of [[pv, e], [e, nx_]]) {
        const dx = ring[b0 * 2] - ring[a0 * 2], dz = ring[b0 * 2 + 1] - ring[a0 * 2 + 1], l = Math.hypot(dx, dz) || 1;
        ux += -dz / l; uz += dx / l;
      }
      const l = Math.hypot(ux, uz) || 1;
      ux /= l; uz /= l;
      const d = 0.28;
      const ok = pointInRing(x + ux * d, z + uz * d, ring);
      inset.push(new THREE.Vector3(x + (ok ? ux : -ux) * d, top + 0.06, z + (ok ? uz : -uz) * d));
    }
    if (b.area > 12) for (let e = 0; e < n; e++) {
      const a = inset[e], c = inset[(e + 1) % n];
      if (a.distanceTo(c) > 1.2) world.addRail(new Rail(a, c, 'roof edge', 'coping'));
    }
    // lip geometry
    const lipH = 0.22;
    for (let e = 0; e < n; e++) {
      const a = inset[e], c = inset[(e + 1) % n];
      const ox = ring[e * 2], oz = ring[e * 2 + 1], px = ring[((e + 1) % n) * 2], pz = ring[((e + 1) % n) * 2 + 1];
      // top of the lip: quad between outer edge and inset edge
      const quad = [[ox, top + lipH, oz], [px, top + lipH, pz], [c.x, top + lipH, c.z], [a.x, top + lipH, a.z]];
      const cross = (px - ox) * (a.z - oz) - (pz - oz) * (a.x - ox);
      const ord = cross < 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      for (const t of ord) { const q = quad[t]; ra.pos.push(q[0], q[1], q[2]); ra.nor.push(0, 1, 0); ra.uv.push(0, 0); ra.col.push(wr * 0.92, wg * 0.92, wb * 0.92); }
      // outer face of the lip continues the wall
      const len = Math.hypot(px - ox, pz - oz);
      if (len < 0.01) continue;
      const dx = (px - ox) / len, dz = (pz - oz) / len;
      const inside = pointInRing((ox + px) / 2 - dz * 0.05, (oz + pz) / 2 + dx * 0.05, ring);
      const out = inside ? -1 : 1;
      const P = [[ox, top, oz], [px, top, pz], [px, top + lipH, pz], [ox, top + lipH, oz]];
      const tri = out > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      for (const t of tri) { const q = P[t]; ra.pos.push(q[0], q[1], q[2]); ra.nor.push(-dz * out, 0, dx * out); ra.uv.push(0, 0); ra.col.push(wr * 0.85, wg * 0.85, wb * 0.85); }
      const Q = [[a.x, top, a.z], [c.x, top, c.z], [c.x, top + lipH, c.z], [a.x, top + lipH, a.z]];
      const tri2 = out > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
      for (const t of tri2) { const q = Q[t]; ra.pos.push(q[0], q[1], q[2]); ra.nor.push(dz * out, 0, -dx * out); ra.uv.push(0, 0); ra.col.push(wr * 0.7, wg * 0.7, wb * 0.7); }
    }
  }

  const group = new THREE.Group();
  group.name = 'buildings';
  const mk = (a: Acc, mat: THREE.Material) => {
    if (!a.pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(a.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(a.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(a.col, 3));
    g.computeBoundingSphere();
    group.add(new THREE.Mesh(g, mat));
  };
  for (let i = 0; i < C * C; i++) {
    walls[i].forEach((a, k) => mk(a, wallMats[k]));
    mk(roofs[i], roofMat);
    mk(stores[i], storeMat);
    mk(tiles[i], tileMat);
    mk(tins[i], tinMat);
  }
  return {
    infos, group, materials: [...wallMats, storeMat],
    setNight(k: number) { ROOMS.uRoomNight.value = k; for (const m of wallMats) m.emissiveIntensity = k * 0.6; storeMat.emissiveIntensity = k * 0.9; },
  };
}

/**
 * A ring moved `d` metres toward its own inside (negative: outward), mitred at the corners.
 * Orientation-independent: the inside is found from the ring's signed area.
 */
function insetRing(r: number[], d: number): number[] {
  const n = r.length / 2;
  let A = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; A += r[i * 2] * r[j * 2 + 1] - r[j * 2] * r[i * 2 + 1]; }
  const s = A > 0 ? 1 : -1;
  // inward normal of edge i -> i+1 (left of travel for a positive-area ring)
  const nrm = (i: number) => {
    const j = (i + 1) % n, dx = r[j * 2] - r[i * 2], dz = r[j * 2 + 1] - r[i * 2 + 1], l = Math.hypot(dx, dz) || 1;
    return [(-dz / l) * s, (dx / l) * s];
  };
  const out = new Array<number>(r.length);
  for (let i = 0; i < n; i++) {
    const [ax, az] = nrm((i + n - 1) % n), [bx, bz] = nrm(i);
    let mx = ax + bx, mz = az + bz;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-3) { mx = bx; mz = bz; } else { mx /= ml; mz /= ml; }
    const k = d / Math.max(0.35, mx * bx + mz * bz);
    out[i * 2] = r[i * 2] + mx * k; out[i * 2 + 1] = r[i * 2 + 1] + mz * k;
  }
  return out;
}
