import { stepped } from '../render/style';
import * as THREE from 'three';
import { still } from '../render/squeeze';
import type { MapData } from '../geo/mapdata';
import { Oriented, type World } from './collision';
import type { BuildingInfo } from './buildings';
import type { RoadIndex } from './props';
import { GRADIENT_3 } from '../render/toon';
import { localeAt, scriptFont } from '../geo/locale';
import { regionOf } from '../geo/region';
import { mulberry32 } from '../core/math';
import { pointInRing } from '../geo/geom';
import { PALETTES, FONT_BLOCK, FONT_MONO } from '../render/textures';
import { dropSourceAfterUpload } from '../render/dispose';

// Billboards and video screens on the upper floors of the facades that look out over a city's big
// open crossings and squares, where shops, theatres and hotels crowd: Times Square's bowtie, the
// Shibuya scramble, the far bank of Dotonbori. The map hardly ever says where they are, so they're
// placed by the shape of the place: every tall wall in a busy block is scored by how far it can see
// across open street or square (a ray against the buildings opposite), how commercial its
// surroundings are and whether a square or plaza is in front; the best walls are the cores and the
// walls round them fill in, up to forty (the middle of the square, the place you picked to skate,
// counts for more: it's usually the famous crossing), in the regions where facade advertising is a
// thing (not in most of Europe, where the rules keep facades clear). The ads are original: made-up
// brands and local words over bold cel art, sixteen designs in one atlas. A share are screens that
// change ad every few seconds and glow by day; the printed ones are floodlit at night.

const MAX = 40;
/** up to this many cores, this far apart (m): the rest fill in round them */
const CORES = 4, CORE_R = 200;
/** a facade has to see this far across open ground (m) */
const MIN_VIEW = 32;
/** and score this well (view in m, times how busy, times how tall) */
const MIN_SCORE = 55;
/** POIs within this radius make a place busy */
const BUSY_R = 120, BUSY_MIN = 28;
const NO_ADS = new Set(['eu', 'med', 'nordic']);
const CELLS_X = 4, CELLS_Y = 4, CELL_W = 512, CELL_H = 256, FRAME_CELL = 15, DESIGNS = 15;

export interface Billboards {
  group: THREE.Group;
  count: number;
  screens: number;
  /** where they are, so blade signs keep off them */
  rects: BillboardRect[];
  update(t: number): void;
  setNight(k: number): void;
}
export interface BillboardRect { x: number; z: number; ux: number; uz: number; w: number; y0: number; y1: number }

const BRANDS = ['FIZZ!', 'NOVA', 'ZIPPO-LA', 'KIRA KIRA', 'MEGA', 'SKYONE', 'VOLTAGE', 'ZOOMY', 'POPSTAR', 'HYPERWAVE', 'SODA SODA', 'GALAXIA', 'TURBO', 'LUMEN', 'BOUNCE'];
const TAGS = ['NEW!', 'TASTE THE NOISE', 'NOW SHOWING', 'GET LOUD', 'LIMITED', 'ALL NIGHT', 'BRAND NEW', 'ONLY TODAY', 'WORLD TOUR', 'TRY IT'];

export function buildBillboards(md: MapData, world: World, infos: BuildingInfo[], roads: RoadIndex, seed: number): Billboards {
  const group = new THREE.Group();
  group.name = 'billboards';
  const empty: Billboards = { group, count: 0, screens: 0, rects: [], update() {}, setNight() {} };
  const region = regionOf({ lat: md.proj.lat0, lon: md.proj.lon0 });
  if (NO_ADS.has(region.id)) return empty;
  const rnd = mulberry32(seed ^ 0xb111b0);
  const half = md.half;

  // how busy each 40 m cell is: named shops, places to eat and drink, theatres, cinemas, hotels
  const BC = 40, G = Math.ceil((half * 2) / BC) + 1, busyCell = new Float32Array(G * G);
  const gi = (v: number) => Math.max(0, Math.min(G - 1, Math.floor((v + half) / BC)));
  for (const p of md.pois) {
    const w = p.kind === 'shop' || p.kind === 'food' ? (p.name ? 1 : 0.4)
      : p.kind === 'tourism' ? 1 : p.kind === 'amenity' && /^(theatre|cinema|nightclub|bar|pub|casino|arts_centre)$/.test(p.sub ?? '') ? 2 : 0;
    if (w) busyCell[gi(p.x) + gi(p.z) * G] += w;
  }
  const R = Math.ceil(BUSY_R / BC);
  const busyAt = (x: number, z: number) => {
    let s = 0;
    const i0 = gi(x), j0 = gi(z);
    for (let j = Math.max(0, j0 - R); j <= Math.min(G - 1, j0 + R); j++) for (let i = Math.max(0, i0 - R); i <= Math.min(G - 1, i0 + R); i++) s += busyCell[i + j * G];
    return s;
  };

  // parks and woods across the street don't count as a crowd to sell to
  const green = md.areas.filter((a) => a.kind === 'park' || a.kind === 'wood' || a.kind === 'grass');
  // (bounding boxes first: thousands of probes against hundreds of rings)
  const boxed = (l: typeof green) => l.map((a) => { let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; const r = a.outer; for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); } return { a, x0, z0, x1, z1 }; });
  const hits = (l: ReturnType<typeof boxed>, x: number, z: number) => l.some((b) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && pointInRing(x, z, b.a.outer));
  const greenB = boxed(green);
  const inGreen = (x: number, z: number) => hits(greenB, x, z);
  // a square or a pedestrian plaza in front (Times Square, Hachiko Square) is where the crowd stands
  const plazas = md.areas.filter((a) => a.kind === 'plaza');
  const plazaB = boxed(plazas);
  const inPlaza = (x: number, z: number) => hits(plazaB, x, z);

  type Cand = { x: number; z: number; nx: number; nz: number; ux: number; uz: number; len: number; tw: number; room: number; bi: number; score: number; view: number };
  const cands: Cand[] = [];
  infos.forEach((info, bi) => {
    const b = info.b;
    if (b.landmark || b.solid || b.minHeight > 1 || info.height < 10) return;
    const ring = b.outer, n = ring.length / 2;
    for (let e = 0; e < n; e++) {
      const f = (e + 1) % n, ax = ring[e * 2], az = ring[e * 2 + 1], bx = ring[f * 2], bz = ring[f * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 9) continue;
      const ux0 = (bx - ax) / len, uz0 = (bz - az) / len;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const out = pointInRing(mx - uz0 * 0.05, mz + ux0 * 0.05, ring) ? -1 : 1;
      const nx = -uz0 * out, nz = ux0 * out;
      const busy = busyAt(mx, mz);
      if (busy < BUSY_MIN) continue;
      const tw = world.terrainAt(mx + nx * 0.5, mz + nz * 0.5), room = info.top - tw;
      if (room < 10) continue;
      // across a canal or a square a shorter view will do
      const fx = mx + nx * 10, fz = mz + nz * 10, opens = !isNaN(world.waterAt(fx, fz)) || inPlaza(fx, fz), minView = opens ? 24 : MIN_VIEW;
      // how far the wall sees: three rays across it, the shortest counts
      let view = Infinity, greenHits = 0, wetHits = 0, plazaHits = 0, steps = 0;
      for (const s of [-0.3, 0, 0.3]) {
        let d = 3;
        const sx = mx + ux0 * len * s, sz = mz + uz0 * len * s;
        for (; d < 150; d += 4) {
          const x = sx + nx * d, z = sz + nz * d;
          if (Math.abs(x) > half || Math.abs(z) > half) break;
          if (world.insideBuilding(x, tw + 3, z)) break;
          steps++;
          if (inGreen(x, z)) greenHits++;
          if (!isNaN(world.waterAt(x, z))) wetHits++;
          if (d < 60 && inPlaza(x, z)) plazaHits++;
        }
        view = Math.min(view, d);
        if (view < minView) break;
      }
      // (a canal is fine; a river or the sea is a view, not a crowd)
      if (view < minView || greenHits > steps * 0.4 || wetHits * 4 > 3 * 45) continue;
      // facing a street, a square or a canal, not a back yard
      if (roads.clearance(fx, fz) > 6 && !opens) continue;
      cands.push({ x: mx, z: mz, nx, nz, ux: ux0 * out, uz: uz0 * out, len, tw, room, bi, view, score: Math.min(view, 150) * Math.min(1.5, busy / 60) * (0.8 + 0.2 * Math.min(1, room / 60)) * (plazaHits >= 2 || opens ? 1.7 : 1) * (1 + 1.5 * Math.exp(-(mx * mx + mz * mz) / (250 * 250))) });
    }
  });
  cands.sort((a, b) => b.score - a.score);

  // ---- the ad art: 15 designs and a frame cell in one 2048 x 1024 atlas
  const loc = localeAt(md.proj.lat0, md.proj.lon0);
  const local = loc.script ? scriptFont(loc, FONT_BLOCK) : FONT_BLOCK;
  const atlas = document.createElement('canvas');
  atlas.width = CELLS_X * CELL_W; atlas.height = CELLS_Y * CELL_H;
  const g = atlas.getContext('2d')!;
  const words = loc.signs.length && loc.script ? loc.signs : [];
  for (let k = 0; k < DESIGNS; k++) paintAd(g, (k % CELLS_X) * CELL_W, Math.floor(k / CELLS_X) * CELL_H, k, seed, BRANDS[k % BRANDS.length], words.length && k % 2 ? words[k % words.length] : null, local);
  g.fillStyle = '#16121f';
  g.fillRect((FRAME_CELL % CELLS_X) * CELL_W, Math.floor(FRAME_CELL / CELLS_X) * CELL_H, CELL_W, CELL_H);

  // ---- placing them
  type Geo = { pos: number[]; uv: number[]; cell: number[] };
  const geos: [Geo, Geo] = [{ pos: [], uv: [], cell: [] }, { pos: [], uv: [], cell: [] }];
  const rects: BillboardRect[] = [];
  const perBuilding = new Map<number, number>();
  let screens = 0;
  const quad = (G: Geo, p: number[][], uv: number[][], cell: number) => {
    for (const i of [0, 1, 2, 0, 2, 3]) { G.pos.push(...p[i]); G.uv.push(...uv[i]); G.cell.push(cell); }
  };
  // billboards crowd together: the best walls a good way apart are the cores, and the walls round
  // each core that qualify at all fill in after them
  // (a core is judged by all the walls round it, not its best one: a canal lined with signs beats a
  // single tower on a wide avenue)
  const pool = cands.filter((c) => c.score >= MIN_SCORE * 0.45);
  const strength = new Map<Cand, number>();
  for (const c of pool) {
    if (c.score < MIN_SCORE) continue;
    let s = 0;
    for (const q of pool) if (Math.abs(q.x - c.x) < 100 && Math.abs(q.z - c.z) < 100 && Math.hypot(q.x - c.x, q.z - c.z) < 100) s += q.score;
    strength.set(c, s);
  }
  const cores: Cand[] = [];
  for (const c of [...strength.keys()].sort((a, b) => strength.get(b)! - strength.get(a)!)) {
    if (cores.length >= CORES) break;
    if (cores.every((q) => Math.hypot(q.x - c.x, q.z - c.z) > CORE_R)) cores.push(c);
  }
  const order = [...cores, ...pool.filter((c) => !cores.includes(c) && cores.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < CORE_R))];
  for (const c of order) {
    if (rects.length >= MAX) break;
    if ((perBuilding.get(c.bi) ?? 0) >= 2) continue;
    if (rects.some((r) => Math.hypot(r.x - c.x, r.z - c.z) < 14)) continue;
    // big: most of the wall's width, a third of its height; a tall wall gets a second one above
    // (kept off the balconies, bays, fins and canopies already on the wall: narrower, to one side
    // or higher up if it has to, else not on this wall at all)
    const lx = c.nz, lz = -c.nx;
    const W0 = Math.min(c.len * 0.88, 28);
    const fits = (sx: number, w: number, y0: number, y1: number) =>
      !world.facadeClash(c.x + lx * sx, c.z + lz * sx, lx, lz, c.nx, c.nz, w, 0.6, y0, y1, 0.3);
    let placedHere = 0;
    let ylow = c.tw + Math.min(8, Math.max(4.6, c.room * 0.2));
    for (let level = 0; level < 2 && rects.length < MAX; level++) {
      let pick: { sx: number; w: number; h: number; y0: number } | null = null;
      for (const k of [1, 0.7, 0.5]) {
        const w = W0 * k, h = Math.min(w * 0.55, c.room * (c.room < 24 ? 0.45 : 0.33));
        if (w < 7 || h < 3.5) break;
        const slack = (c.len * 0.94 - w) / 2;
        for (const sx of slack > 1 ? [0, -slack, slack] : [0]) {
          for (let y0 = ylow; y0 + h <= c.tw + c.room - 1.5 && !pick; y0 += 1.5) if (fits(sx, w, y0, y0 + h)) pick = { sx, w, h, y0 };
          if (pick) break;
        }
        if (pick) break;
      }
      if (!pick) break;
      const { sx, w, h, y0 } = pick, y1 = y0 + h;
      const cx = c.x + lx * sx, cz = c.z + lz * sx;
      rects.push({ x: cx, z: cz, ux: c.ux, uz: c.uz, w, y0, y1 });
      world.addFacade(cx, cz, lx, lz, c.nx, c.nz, w, 0.6, y0 - 0.1, y1 + 0.1, 'billboard');
      placedHere++;
      // (solid: under it from the street, on top of it from the roof, never through it)
      { const b = new Oriented(cx + c.nx * 0.2, cz + c.nz * 0.2, Math.atan2(lz, lx), y0, -w / 2, w / 2, -0.18, 0.18, () => h, 'billboard', false, true); b.from = y0 - 0.5; b.under = h; world.add(b); }
      const screen = rnd() < 0.45;
      if (screen) screens++;
      const G = geos[screen ? 1 : 0], design = Math.floor(rnd() * DESIGNS);
      // left to right as seen from outside (the normal turned a quarter)
      const off = 0.35, depth = 0.3;
      const P = (a: number, y: number, o: number) => [cx + lx * a * w / 2 + c.nx * o, y, cz + lz * a * w / 2 + c.nz * o];
      quad(G, [P(-1, y0, off), P(1, y0, off), P(1, y1, off), P(-1, y1, off)], [[0, 1], [1, 1], [1, 0], [0, 0]], design);
      // the frame's sides, top and bottom, in the dark cell
      const f = [[0, 0], [1, 0], [1, 1], [0, 1]];
      quad(geos[0], [P(1, y0, off), P(1, y0, off - depth), P(1, y1, off - depth), P(1, y1, off)], f, FRAME_CELL);
      quad(geos[0], [P(-1, y0, off - depth), P(-1, y0, off), P(-1, y1, off), P(-1, y1, off - depth)], f, FRAME_CELL);
      quad(geos[0], [P(-1, y1, off), P(1, y1, off), P(1, y1, off - depth), P(-1, y1, off - depth)], f, FRAME_CELL);
      quad(geos[0], [P(-1, y0, off - depth), P(1, y0, off - depth), P(1, y0, off), P(-1, y0, off)], f, FRAME_CELL);
      if (c.room < 40) break;
      ylow = y1 + Math.max(3, h * 0.35);
    }
    if (placedHere) perBuilding.set(c.bi, (perBuilding.get(c.bi) ?? 0) + 1);
  }
  if (!rects.length) return empty;

  const tex = still(new THREE.CanvasTexture(atlas));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  dropSourceAfterUpload(tex);
  const uTime = { value: 0 };
  const mats = [false, true].map((screen) => {
    const m = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: GRADIENT_3, map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: screen ? 0.55 : 0, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = uTime;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          attribute float aCell;
          uniform float uTime;`)
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          {
            // ${screen ? 'a screen moves on to the next ad every few seconds' : 'a printed ad'}
            float cell = aCell;
            ${screen ? `if (aCell < ${FRAME_CELL}.0) cell = mod(aCell + floor(uTime / 5.0 + aCell * 0.37), ${DESIGNS}.0);` : ''}
            vec2 cuv = (vec2(mod(cell, ${CELLS_X}.0), floor(cell / ${CELLS_X}.0)) + vec2(0.01) + uv * 0.98) / vec2(${CELLS_X}.0, ${CELLS_Y}.0);
            vMapUv = vec2(cuv.x, 1.0 - cuv.y);
            vEmissiveMapUv = vMapUv;
          }`);
    };
    return m;
  });
  const meshes = geos.map((G, i) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(G.pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(G.uv, 2));
    geo.setAttribute('aCell', new THREE.Float32BufferAttribute(G.cell, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mats[i]);
    mesh.visible = G.pos.length > 0;
    group.add(mesh);
    return mesh;
  });
  void meshes;
  return {
    group, count: rects.length, screens, rects,
    update(t) { uTime.value = t; },
    setNight(k) { mats[0].emissiveIntensity = k * 0.6; mats[1].emissiveIntensity = 0.55 + k * 0.5; },
  };
}

/** one ad: a bold field, a product or a face, the brand big, a line of small print */
function paintAd(g: CanvasRenderingContext2D, x: number, y: number, k: number, seed: number, brand: string, localWord: string | null, localFont: string) {
  const r = mulberry32(seed * 31 + k * 977);
  const pal = PALETTES[(k * 5 + Math.floor(r() * 3)) % PALETTES.length];
  const W = CELL_W, H = CELL_H;
  g.save();
  g.beginPath(); g.rect(x, y, W, H); g.clip();
  const grad = g.createLinearGradient(x, y, x + W, y + H);
  stepped(grad, pal[0], pal[2], 5);
  g.fillStyle = grad; g.fillRect(x, y, W, H);
  const kind = k % 5;
  // stripes or rays behind
  g.globalAlpha = 0.25; g.fillStyle = pal[1];
  if (kind % 2) for (let i = -4; i < 12; i++) { g.beginPath(); g.moveTo(x + i * 60, y); g.lineTo(x + i * 60 + 30, y); g.lineTo(x + i * 60 - 70, y + H); g.lineTo(x + i * 60 - 100, y + H); g.fill(); }
  else { g.save(); g.translate(x + W * 0.25, y + H * 0.5); for (let i = 0; i < 12; i++) { g.rotate(Math.PI / 6); g.beginPath(); g.moveTo(0, 0); g.lineTo(W, -40); g.lineTo(W, 40); g.fill(); } g.restore(); }
  g.globalAlpha = 1;
  // the hero: a can, a bottle, a phone, a sneaker or a face
  const hx = x + (kind === 4 ? W * 0.78 : W * 0.2), hy = y + H * 0.55;
  g.lineWidth = 6; g.strokeStyle = '#16121f'; g.fillStyle = pal[3];
  g.beginPath();
  if (kind === 0) g.roundRect(hx - 36, hy - 80, 72, 160, 18);
  else if (kind === 1) { g.moveTo(hx - 26, hy + 85); g.lineTo(hx - 30, hy - 10); g.lineTo(hx - 12, hy - 50); g.lineTo(hx - 10, hy - 95); g.lineTo(hx + 10, hy - 95); g.lineTo(hx + 12, hy - 50); g.lineTo(hx + 30, hy - 10); g.lineTo(hx + 26, hy + 85); g.closePath(); }
  else if (kind === 2) g.roundRect(hx - 42, hy - 90, 84, 176, 14);
  else if (kind === 3) { g.moveTo(hx - 80, hy + 40); g.quadraticCurveTo(hx - 70, hy - 20, hx - 20, hy - 30); g.lineTo(hx + 10, hy - 60); g.quadraticCurveTo(hx + 60, hy - 40, hx + 85, hy + 20); g.lineTo(hx + 85, hy + 45); g.closePath(); }
  else g.arc(hx, hy - 10, 80, 0, Math.PI * 2);
  g.fill(); g.stroke();
  if (kind === 2) { g.fillStyle = pal[1]; g.fillRect(hx - 32, hy - 76, 64, 140); }
  if (kind === 4) {
    // a cartoon face: eyes, a grin, sparkles
    g.fillStyle = '#16121f';
    g.beginPath(); g.ellipse(hx - 26, hy - 24, 9, 14, 0, 0, Math.PI * 2); g.ellipse(hx + 26, hy - 24, 9, 14, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(hx, hy + 10, 34, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
    g.fillStyle = '#ffffff';
    for (let i = 0; i < 5; i++) { const sx = x + W * 0.55 + r() * W * 0.1, sy = y + 30 + r() * H * 0.8; g.beginPath(); g.moveTo(sx, sy - 12); g.lineTo(sx + 4, sy); g.lineTo(sx, sy + 12); g.lineTo(sx - 4, sy); g.fill(); }
  } else {
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillRect(hx - 18, hy - 60, 10, 110);
  }
  // the words
  const tx = kind === 4 ? x + W * 0.36 : x + W * 0.64;
  const big = localWord ?? brand;
  let size = 92;
  g.font = `${size}px ${localWord ? localFont : FONT_BLOCK}`;
  const mw = g.measureText(big).width, room = W * 0.58;
  if (mw > room) { size = Math.floor(size * room / mw); g.font = `${size}px ${localWord ? localFont : FONT_BLOCK}`; }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 10; g.lineJoin = 'round'; g.strokeStyle = '#16121f';
  g.strokeText(big, tx, y + H * 0.45);
  g.fillStyle = pal[3]; g.fillText(big, tx, y + H * 0.45);
  g.font = `26px ${FONT_MONO}`;
  g.lineWidth = 6; g.strokeText(TAGS[k % TAGS.length], tx, y + H * 0.78);
  g.fillStyle = '#ffffff'; g.fillText(TAGS[k % TAGS.length], tx, y + H * 0.78);
  // a hard ink border
  g.lineWidth = 10; g.strokeStyle = '#16121f'; g.strokeRect(x + 5, y + 5, W - 10, H - 10);
  g.restore();
}
