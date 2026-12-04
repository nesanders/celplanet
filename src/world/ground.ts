import * as THREE from 'three';
import type { MapData, Area, Road } from '../geo/mapdata';
import type { Terrain } from '../geo/elevation';
import { pointInRing, bounds, Pts, segDist } from '../geo/geom';
import { World } from './collision';
import { toon } from '../render/toon';
import { addGroundDetail } from '../render/streetart';
import { mulberry32 } from '../core/math';
import { paintCover, COVER_COLS, type LandCover } from './landcover';

// The ground: real terrain from the DEM, lakes and rivers cut into it, and one big painted map
// texture (land cover, roads with their markings, plazas, cast shadows) draped over it.

export const PAINT = {
  grass: '#8fd16a', grassDark: '#6dbb55', park: '#7fd35f', wood: '#3f9a52', sand: '#f2dc9a', paving: '#d9d0c2', pavingDark: '#c6bcae',
  asphalt: '#454a63', asphaltLight: '#565b78', sidewalk: '#ece3d2', curb: '#fffaf0', marking: '#fffbe8', yellow: '#ffd34d',
  parking: '#5a5f7a', plaza: '#efe3cc', pitch: '#5fc45a', school: '#ead7a8', industrial: '#b9b3b8', railway: '#9a8f88',
  water: '#2b7fd6', farmland: '#c9d97a', footway: '#f4e6c8', cycle: '#e0897a', steps: '#f7f0e0', shadow: 'rgba(40,20,90,0.30)',
};

/**
 * Mark water on the terrain grid (OSM water areas, rivers and the sea from the DEM), level each
 * water body at its lowest shore, and carve its bed below that.
 */
export function carveWater(world: World, md: MapData, terrain: Terrain) {
  const hf = terrain.hf, n = hf.n;
  const wet = new Uint8Array(n * n);
  const waterAreas = md.areas.filter((a) => a.kind === 'water');
  const boxes = waterAreas.map((a) => bounds(a.outer));
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = hf.x0 + i * hf.step, z = hf.z0 + j * hf.step;
    for (let k = 0; k < waterAreas.length; k++) {
      const b = boxes[k];
      if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
      const a = waterAreas[k];
      if (pointInRing(x, z, a.outer) && !a.holes.some((h) => pointInRing(x, z, h))) { wet[j * n + i] = 1; break; }
    }
  }
  for (const wl of md.waterlines) {
    if (wl.width < 5) continue;
    const p = wl.pts, r = wl.width / 2;
    for (let s = 0; s < p.length / 2 - 1; s++) {
      const ax = p[s * 2], az = p[s * 2 + 1], bx = p[s * 2 + 2], bz = p[s * 2 + 3];
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - r - hf.x0) / hf.step)), i1 = Math.min(n - 1, Math.ceil((Math.max(ax, bx) + r - hf.x0) / hf.step));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - r - hf.z0) / hf.step)), j1 = Math.min(n - 1, Math.ceil((Math.max(az, bz) + r - hf.z0) / hf.step));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        if (segDist(hf.x0 + i * hf.step, hf.z0 + j * hf.step, ax, az, bx, bz)[0] <= r) wet[j * n + i] = 1;
      }
    }
  }
  // the sea: deep negative DEM heights with no streets or buildings nearby
  if (terrain.ok) {
    const landGrid = new Uint8Array(n * n);
    const mark = (x: number, z: number) => {
      const i = Math.round((x - hf.x0) / hf.step), j = Math.round((z - hf.z0) / hf.step);
      for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) {
        const ii = i + di, jj = j + dj;
        if (ii >= 0 && jj >= 0 && ii < n && jj < n) landGrid[jj * n + ii] = 1;
      }
    };
    for (const b of md.buildings) for (let k = 0; k < b.outer.length; k += 2) mark(b.outer[k], b.outer[k + 1]);
    for (const r of md.roads) if (!r.bridge) for (let k = 0; k < r.pts.length; k += 2) mark(r.pts[k], r.pts[k + 1]);
    for (let k = 0; k < n * n; k++) if (terrain.raw.data[k] < -2 && !landGrid[k]) wet[k] = 1;
  }
  // connected bodies, each levelled at its lowest dry neighbour
  const comp = new Int32Array(n * n).fill(-1);
  const stack: number[] = [];
  let id = 0;
  for (let k = 0; k < n * n; k++) {
    if (!wet[k] || comp[k] >= 0) continue;
    const cells: number[] = [];
    let shore = Infinity, inner = Infinity;
    stack.push(k); comp[k] = id;
    while (stack.length) {
      const c = stack.pop()!;
      cells.push(c);
      inner = Math.min(inner, hf.data[c]);
      const ci = c % n, cj = (c / n) | 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ii = ci + di, jj = cj + dj;
        if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
        const nk = jj * n + ii;
        if (wet[nk]) { if (comp[nk] < 0) { comp[nk] = id; stack.push(nk); } }
        else shore = Math.min(shore, hf.data[nk]);
      }
    }
    const level = (shore < Infinity ? shore : inner) - 0.6;
    for (const c of cells) { world.waterY[c] = level; hf.data[c] = level - 2.2; }
    id++;
  }
}

/** Paints the whole square as one texture: x, z in [-half, half] -> pixels. */
export class GroundPainter {
  readonly c: HTMLCanvasElement;
  readonly g: CanvasRenderingContext2D;
  readonly k: number;
  constructor(public half: number, public size: number) {
    this.c = document.createElement('canvas');
    this.c.width = this.c.height = size;
    this.g = this.c.getContext('2d')!;
    this.k = size / (half * 2);
  }
  px(x: number) { return (x + this.half) * this.k; }
  pz(z: number) { return (z + this.half) * this.k; }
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
  line(p: Pts, width: number, color: string, dash?: number[], cap: CanvasLineCap = 'round') {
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

function pattern(draw: (g: CanvasRenderingContext2D, s: number) => void, s: number, g0: CanvasRenderingContext2D) {
  const c = document.createElement('canvas');
  c.width = c.height = s;
  draw(c.getContext('2d')!, s);
  return g0.createPattern(c, 'repeat')!;
}

export interface PaintOpts { sunDir: THREE.Vector3; roofOf: (i: number) => number; size: number; cover?: LandCover }

export function paintGround(md: MapData, roadsOnGround: Road[], opts: PaintOpts): THREE.CanvasTexture {
  const P = new GroundPainter(md.half, opts.size);
  const g = P.g, k = P.k;
  const rnd = mulberry32(7);
  // base: the land cover (grass, or snow, rock, sand… by altitude, slope and climate), then paving
  if (opts.cover && !opts.cover.plain) paintCover(g, opts.size, md.half, opts.cover);
  else {
    g.fillStyle = PAINT.grass;
    g.fillRect(0, 0, opts.size, opts.size);
    // speckle so big lawns aren't flat
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = rnd() < 0.5 ? PAINT.grassDark : '#a5dc7c';
      g.globalAlpha = 0.35;
      g.fillRect(rnd() * opts.size, rnd() * opts.size, 2 + rnd() * 5 * k, 2 + rnd() * 5 * k);
    }
    g.globalAlpha = 1;
  }
  // paving around every building, as if the plots were paved
  g.fillStyle = PAINT.paving;
  for (const b of md.buildings) {
    g.beginPath();
    P.ring(b.outer);
    // big buildings sit in paved plots; houses get a narrow path round them and keep their lawns
    g.lineWidth = (b.area < 500 && /^(house|detached|semidetached_house|bungalow|terrace|residential|yes|garage|shed)$/.test(b.kind) ? 2.4 : 9) * k;
    g.strokeStyle = PAINT.paving; g.lineJoin = 'round';
    g.stroke(); g.fill();
  }
  const tiles = pattern((c, s) => {
    c.fillStyle = PAINT.plaza; c.fillRect(0, 0, s, s);
    c.strokeStyle = 'rgba(120,100,80,0.25)'; c.lineWidth = 1;
    for (let i = 0; i <= s; i += s / 4) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, s); c.moveTo(0, i); c.lineTo(s, i); c.stroke(); }
  }, 32, g);
  const order: Area['kind'][] = ['farmland', 'industrial', 'school', 'railway', 'grass', 'scrub', 'wetland', 'park', 'wood', 'sand', 'rock', 'snow', 'pitch', 'parking', 'plaza', 'water'];
  const fill: Record<Area['kind'], string | CanvasPattern> = {
    farmland: PAINT.farmland, industrial: PAINT.industrial, school: PAINT.school, railway: PAINT.railway, grass: '#9bd877', park: PAINT.park, wood: PAINT.wood,
    sand: PAINT.sand, pitch: PAINT.pitch, parking: PAINT.parking, plaza: tiles, water: PAINT.water,
    rock: COVER_COLS[1][0], snow: COVER_COLS[0][0], scrub: '#8fae5a', wetland: '#6fae86',
  };
  for (const kind of order) for (const a of md.areas) if (a.kind === kind) {
    P.poly(a, fill[kind]);
    if (kind === 'pitch') { g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = Math.max(1, 0.2 * k); g.beginPath(); P.ring(a.outer); g.stroke(); }
    if (kind === 'scrub' || kind === 'wetland' || kind === 'rock') {
      // low bushes, reed pools or boulders as little painted dabs
      const b = bounds(a.outer);
      const n = Math.min(600, ((b.maxX - b.minX) * (b.maxZ - b.minZ)) / 30);
      const tones = kind === 'scrub' ? ['#6d9448', '#a3bf68'] : kind === 'wetland' ? ['#4f9cc4', '#8cc47a'] : [COVER_COLS[1][1], COVER_COLS[1][2]];
      for (let i = 0; i < n; i++) {
        const x = b.minX + rnd() * (b.maxX - b.minX), z = b.minZ + rnd() * (b.maxZ - b.minZ);
        if (!pointInRing(x, z, a.outer)) continue;
        g.fillStyle = tones[rnd() < 0.55 ? 0 : 1];
        g.beginPath(); g.ellipse(P.px(x), P.pz(z), (1 + rnd() * 2) * k, (0.7 + rnd() * 1.4) * k, rnd() * 3, 0, Math.PI * 2); g.fill();
      }
    }
    if (kind === 'wood') {
      // painted canopy blobs
      const b = bounds(a.outer);
      const n = Math.min(400, ((b.maxX - b.minX) * (b.maxZ - b.minZ)) / 40);
      for (let i = 0; i < n; i++) {
        const x = b.minX + rnd() * (b.maxX - b.minX), z = b.minZ + rnd() * (b.maxZ - b.minZ);
        if (!pointInRing(x, z, a.outer)) continue;
        g.fillStyle = rnd() < 0.5 ? '#2f8044' : '#4fae5e';
        g.beginPath(); g.arc(P.px(x), P.pz(z), (2 + rnd() * 3) * k, 0, Math.PI * 2); g.fill();
      }
    }
  }
  for (const wl of md.waterlines) P.line(wl.pts, wl.width, PAINT.water);

  // roads: sidewalks under everything, then asphalt, then markings
  const car = roadsOnGround.filter((r) => r.car).sort((a, b) => a.width - b.width);
  const foot = roadsOnGround.filter((r) => !r.car);
  for (const r of car) if (r.sidewalk) P.line(r.pts, r.width + 6.2, PAINT.sidewalk);
  for (const r of car) if (r.sidewalk) P.line(r.pts, r.width + 0.7, PAINT.curb);
  for (const r of foot) {
    const col = r.cls === 'cycleway' ? PAINT.cycle : r.cls === 'steps' ? PAINT.steps : r.cls === 'pedestrian' ? PAINT.plaza : r.cls === 'track' ? PAINT.sand : PAINT.footway;
    P.line(r.pts, r.width, col);
    if (r.cls === 'steps') P.line(r.pts, r.width * 0.9, 'rgba(120,100,80,0.45)', [0.12, 0.28], 'butt');
  }
  for (const r of car) P.line(r.pts, r.width, r.cls === 'service' ? PAINT.asphaltLight : PAINT.asphalt);
  for (const r of car) {
    if (r.width < 5.5 || r.cls === 'service') continue;
    const big = r.cls === 'motorway' || r.cls === 'trunk' || r.cls === 'primary';
    if (r.oneway === 0) P.line(r.pts, 0.18, big ? PAINT.yellow : PAINT.marking, big ? undefined : [3, 3], 'butt');
    else P.line(r.pts, 0.15, PAINT.marking, [3, 4], 'butt');
    // edge lines: draw the road a touch narrower in asphalt over a marking-coloured band
  }
  // zebra crossings at crossing nodes, across the nearest road
  for (const poi of md.pois) {
    if (poi.kind !== 'crossing' && poi.kind !== 'signals') continue;
    let best: Road | null = null, bd = 6, ang = 0;
    for (const r of car) {
      const p = r.pts;
      for (let i = 0; i < p.length / 2 - 1; i++) {
        const [d] = segDist(poi.x, poi.z, p[i * 2], p[i * 2 + 1], p[i * 2 + 2], p[i * 2 + 3]);
        if (d < bd) { bd = d; best = r; ang = Math.atan2(p[i * 2 + 3] - p[i * 2 + 1], p[i * 2 + 2] - p[i * 2]); }
      }
    }
    if (!best || poi.kind === 'signals') continue;
    g.save();
    g.translate(P.px(poi.x), P.pz(poi.z));
    g.rotate(ang);
    g.fillStyle = PAINT.marking;
    const w = best.width;
    for (let s = -w / 2 + 0.3; s < w / 2 - 0.3; s += 1.0) g.fillRect(-1.6 * k, s * k, 3.2 * k, 0.5 * k);
    g.restore();
  }
  // parking stalls
  for (const a of md.areas) if (a.kind === 'parking') { g.save(); g.beginPath(); P.ring(a.outer); g.clip(); const b = bounds(a.outer); g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = Math.max(1, 0.12 * k); for (let x = b.minX; x < b.maxX; x += 2.6) { g.beginPath(); g.moveTo(P.px(x), P.pz(b.minZ)); g.lineTo(P.px(x), P.pz(b.maxZ)); g.stroke(); } g.restore(); }

  // cel cast shadows from the buildings, swept away from the sun
  const sd = opts.sunDir;
  const sl = Math.max(0.25, sd.y);
  const ox = (-sd.x / sl), oz = (-sd.z / sl);
  g.fillStyle = PAINT.shadow;
  g.globalCompositeOperation = 'source-over';
  const sh = document.createElement('canvas');
  sh.width = sh.height = opts.size;
  const s2 = sh.getContext('2d')!;
  s2.fillStyle = '#000';
  md.buildings.forEach((b, i) => {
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
  });
  g.globalAlpha = 0.28;
  g.drawImage(sh, 0, 0);
  g.globalAlpha = 1;
  // a dark contact line hugging each footprint
  g.strokeStyle = 'rgba(30,15,70,0.45)';
  g.lineWidth = Math.max(1, 0.5 * k);
  for (const b of md.buildings) { g.beginPath(); P.ring(b.outer); g.stroke(); }

  const t = new THREE.CanvasTexture(P.c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** The terrain as chunked grid meshes carrying the painted map. */
export function terrainMeshes(world: World, tex: THREE.Texture, chunks = 8): THREE.Group {
  const hf = world.terrain, half = world.half;
  const grp = new THREE.Group();
  grp.name = 'terrain';
  const mat = toon(0xffffff, { map: tex, bands: 3 });
  addGroundDetail(mat);
  const per = Math.ceil((hf.n - 1) / chunks);
  for (let cj = 0; cj < chunks; cj++) for (let ci = 0; ci < chunks; ci++) {
    const i0 = ci * per, j0 = cj * per;
    const i1 = Math.min(hf.n - 1, i0 + per), j1 = Math.min(hf.n - 1, j0 + per);
    if (i1 <= i0 || j1 <= j0) continue;
    const w = i1 - i0 + 1, h = j1 - j0 + 1;
    const pos = new Float32Array(w * h * 3), uv = new Float32Array(w * h * 2);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const gi = i0 + i, gj = j0 + j;
      const x = Math.min(half, hf.x0 + gi * hf.step), z = Math.min(half, hf.z0 + gj * hf.step);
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
    geo.computeBoundingSphere();
    grp.add(new THREE.Mesh(geo, mat));
  }
  return grp;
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
