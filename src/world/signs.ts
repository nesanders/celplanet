import * as THREE from 'three';
import type { MapData } from '../geo/mapdata';
import type { World } from './collision';
import type { BuildingInfo } from './buildings';
import { nearestWall } from './mapfeatures';
import { GRADIENT_3 } from '../render/toon';
import { localeAt, scriptFont, nonLatin } from '../geo/locale';
import { mulberry32 } from '../core/math';
import { brandColours } from '../geo/brands';
import { dropSourceAfterUpload } from '../render/dispose';
import type { BillboardRect } from './billboards';

// Real shop signs: named shops, cafes, bars and restaurants the map knows get their name on a
// board over the shop front of the nearest wall, lit at night.
//
// Dense cities map thousands of them, so they're cheap: each sign's lettering is a one-byte mask
// (outside / board / outline / letters), shelf-packed into shared 2048-wide atlases, and the
// board's colour comes from the vertex colour. About 15 KB of texture a sign, so a busy square
// can show a thousand or more. Chains reuse one mask (and keep one colour). When there are more
// shops than the cap, they're taken evenly across the square, not just the ones by the start.
//
// In Japan, Korea, Hong Kong, Taiwan and China the facades above the shop fronts are signs too:
// tall blade signs standing out from the wall, a floor's bars, karaoke rooms and clinics stacked up
// the building in vertical type. There each named shop where shops crowd also gets one of those (the ones whose
// board wouldn't fit on the shop front still get theirs), stacked up the wall where they crowd.

const ATLAS = 2048, ROW = 48, ROWS = ATLAS / ROW;
const MAX = 1500, BLADES = 1200;
/** blade signs go where shops crowd: at least this many named shops in the 60 m cell */
const BLADE_CROWD = 6;
const CELL = 60;
const FOOD = ['#ff5a3a', '#ffb000', '#ff2e88', '#e8403a', '#2a9a6a', '#ff8a2e'];
const SHOP = ['#1ee3ff', '#7a2cff', '#5cff6a', '#00b3ff', '#2a2a6a', '#ff6a00', '#f4f0ea', '#e8e04a'];
// mask levels
const OUT = 0, BOARD = 85, LINE = 170, TEXT = 255;

export interface Signs { group: THREE.Group; setNight(k: number): void; count: number; blades: number;
  /** where the signs hung out over the pavement are */
  hung: { x: number; z: number }[] }

/** a stable small hash, so a chain's colour is the same everywhere */
function hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }

export function* buildSigns(md: MapData, world: World, infos: BuildingInfo[], seed: number, boards: BillboardRect[] = []): Generator<void, Signs> {
  const group = new THREE.Group();
  group.name = 'signs';
  const rnd = mulberry32(seed ^ 0x5165);
  const loc = localeAt(md.proj.lat0, md.proj.lon0);
  const latin = '"Bungee", sans-serif', other = loc.script ? scriptFont(loc, latin) : latin;

  // buildings by 50 m cell, so each sign only looks at walls nearby
  const BC = 50, bn = Math.ceil((md.half * 2) / BC) + 1;
  const bcell = (v: number) => Math.max(0, Math.min(bn - 1, Math.floor((v + md.half) / BC)));
  const bgrid: number[][] = Array.from({ length: bn * bn }, () => []);
  infos.forEach((info, i) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    const r = info.b.outer;
    for (let k = 0; k < r.length; k += 2) { x0 = Math.min(x0, r[k]); x1 = Math.max(x1, r[k]); z0 = Math.min(z0, r[k + 1]); z1 = Math.max(z1, r[k + 1]); }
    for (let a = bcell(x0); a <= bcell(x1); a++) for (let b = bcell(z0); b <= bcell(z1); b++) bgrid[a + b * bn].push(i);
  });
  const near = (x: number, z: number) => {
    const out = new Set<number>(), ci = bcell(x), cj = bcell(z);
    for (let a = Math.max(0, ci - 1); a <= Math.min(bn - 1, ci + 1); a++) for (let b = Math.max(0, cj - 1); b <= Math.min(bn - 1, cj + 1); b++) for (const i of bgrid[a + b * bn]) out.add(i);
    return out;
  };

  // shops shuffled within 60 m cells, then taken a cell at a time round the whole square
  const shops = md.pois.filter((p) => (p.kind === 'shop' || p.kind === 'food') && p.name && p.name.length <= 28);
  const cells = new Map<number, typeof shops>();
  for (const p of shops) {
    const k = Math.floor((p.x + md.half) / CELL) + Math.floor((p.z + md.half) / CELL) * 1000;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k)!.push(p);
  }
  const cellOf = (p: { x: number; z: number }) => Math.floor((p.x + md.half) / CELL) + Math.floor((p.z + md.half) / CELL) * 1000;
  const lists = [...cells.values()];
  for (const l of lists) for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
  for (let i = lists.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [lists[i], lists[j]] = [lists[j], lists[i]]; }
  const order: typeof shops = [];
  for (let round = 0; order.length < shops.length; round++) for (const l of lists) if (round < l.length) order.push(l[round]);

  // shelf-packed mask atlases
  type Atlas = { g: CanvasRenderingContext2D; canvas: HTMLCanvasElement; x: number; row: number; pos: number[]; uv: number[]; col: number[] };
  const atlases: Atlas[] = [];
  const newAtlas = () => {
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS; canvas.height = ATLAS;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#000'; g.fillRect(0, 0, ATLAS, ATLAS);
    const a: Atlas = { g, canvas, x: 0, row: 0, pos: [], uv: [], col: [] };
    atlases.push(a);
    return a;
  };
  /** where each name's mask went: atlas, pixel rect */
  const slots = new Map<string, { a: number; x: number; y: number; w: number }>();
  const slotFor = (name: string, pw: number, vertical = false) => {
    const key = `${name}|${pw}${vertical ? '|v' : ''}`;
    const have = slots.get(key);
    if (have) return have;
    let A = atlases[atlases.length - 1] ?? newAtlas();
    if (A.x + pw > ATLAS) { A.x = 0; A.row++; }
    if (A.row >= ROWS) { A = newAtlas(); }
    const slot = { a: atlases.indexOf(A), x: A.x, y: A.row * ROW, w: pw };
    A.x += pw;
    paintMask(A.g, slot.x, slot.y, pw, name, nonLatin(name) ? other : latin, vertical);
    slots.set(key, slot);
    return slot;
  };

  type Placed = { x: number; z: number; nx: number; nz: number; w: number };
  const placed: Placed[] = [];
  const pgrid = new Map<number, Placed[]>();
  const pkey = (x: number, z: number) => Math.floor((x + md.half) / 10) + Math.floor((z + md.half) / 10) * 1000;
  const col = new THREE.Color();
  const colourOf = (kind: string, brand: string | undefined, name: string) => {
    const h = hash(name), pal = kind === 'food' ? FOOD : SHOP, bc = brandColours(brand, name);
    return col.set(bc ? bc[0] : pal[h % pal.length]).convertSRGBToLinear();
  };

  // blade signs (CJK cities): standing out from the wall above the shop fronts, stacked upwards
  const blades = loc.script === 'cjk';
  let nBlades = 0;
  type Blade = { x: number; z: number; y0: number; y1: number };
  const bladeGrid = new Map<number, Blade[]>();
  const BW = 0.85, BOUT = 0.12;
  const blade = (kind: string, brand: string | undefined, name: string, wall: NonNullable<ReturnType<typeof nearestWall>>) => {
    const chars = [...name], cjk = nonLatin(name);
    const bh = Math.min(5, Math.max(1.8, cjk ? 0.6 * chars.length + 0.5 : 0.36 * chars.length + 0.7));
    const floor = wall.tw + 4.4, ceil = wall.tw + wall.room - 0.6;
    if (ceil - floor < bh) return;
    // by the shop, at a free spot along the wall: beside or above the blades already there
    const half = wall.len / 2 - 0.8;
    const tries = [0, 1.9, -1.9, 3.8, -3.8];
    for (const off of tries) {
      const along = Math.max(-half, Math.min(half, off + (rnd() - 0.5) * 0.6));
      const x = wall.mx + wall.ux * along, z = wall.mz + wall.uz * along;
      let y0 = floor;
      const k0 = pkey(x, z);
      const near: Blade[] = [];
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const q of bladeGrid.get(k0 + a + b * 1000) ?? []) if (Math.hypot(q.x - x, q.z - z) < 1.5) near.push(q);
      // climb over the ones in the way
      near.sort((a, b) => a.y0 - b.y0);
      for (const q of near) if (y0 + bh > q.y0 - 0.35 && y0 < q.y1 + 0.35) y0 = q.y1 + 0.35;
      if (y0 + bh > ceil) continue;
      // not through a billboard on the same wall
      if (boards.some((r) => Math.abs((x - r.x) * r.ux + (z - r.z) * r.uz) < r.w / 2 + 1.1 && Math.abs((x - r.x) * r.uz - (z - r.z) * r.ux) < 1.5 && y0 < r.y1 + 0.3 && y0 + bh > r.y0 - 0.3)) continue;
      const bl = { x, z, y0, y1: y0 + bh };
      if (!bladeGrid.has(k0)) bladeGrid.set(k0, []);
      bladeGrid.get(k0)!.push(bl);
      nBlades++;
      const pw = Math.min(ATLAS, Math.round((ROW * (bh / BW)) / 8) * 8);
      const s = slotFor(name, pw, true);
      const A = atlases[s.a];
      const c = colourOf(kind, brand, name);
      const u0 = s.x / ATLAS, u1 = (s.x + s.w) / ATLAS, vt = s.y / ATLAS, vb = (s.y + ROW) / ATLAS;
      // two faces, one each side; each reads with the top of the type up and the slot's top row on its right
      for (const side of [1, -1]) {
        const ox = wall.ux * side * 0.03, oz = wall.uz * side * 0.03;
        // the viewer's right on this face (looking along -side * u)
        const rx = wall.uz * side, rz = -wall.ux * side;
        const outRight = rx * wall.nx + rz * wall.nz > 0;
        const pIn = [x + wall.nx * BOUT + ox, z + wall.nz * BOUT + oz], pOut = [x + wall.nx * (BOUT + BW) + ox, z + wall.nz * (BOUT + BW) + oz];
        const L = outRight ? pIn : pOut, R = outRight ? pOut : pIn;
        const q = [[L[0], y0, L[1]], [R[0], y0, R[1]], [R[0], y0 + bh, R[1]], [L[0], y0 + bh, L[1]]];
        const quv = [[u1, vb], [u1, vt], [u0, vt], [u0, vb]];
        for (const i of [0, 1, 2, 0, 2, 3]) { A.pos.push(...q[i]); A.uv.push(...quv[i]); A.col.push(c.r, c.g, c.b); }
      }
      return;
    }
  };

  for (const p of order) {
    yield;
    if (placed.length >= MAX) break;
    const name = p.name!;
    const H = 0.8;
    const wantW = Math.min(6.5, Math.max(2.2, 0.9 + [...name].length * (nonLatin(name) ? 0.62 : 0.36)));
    const wall = nearestWall(world, infos, p.x, p.z, 12, 4.6, wantW / 2, near(p.x, p.z));
    if (!wall) continue;
    const w = Math.min(wantW, wall.len * 0.85);
    if (w < 1.6) { if (blades && nBlades < BLADES && cells.get(cellOf(p))!.length >= BLADE_CROWD) blade(p.kind, p.brand, name, wall); continue; }
    // not on top of another board on the same wall
    let clash = !!world.doorwayAt(wall.mx, wall.mz, wall.nx, wall.nz, w);
    for (let a = -1; a <= 1 && !clash; a++) for (let b = -1; b <= 1 && !clash; b++) {
      for (const q of pgrid.get(pkey(wall.mx + a * 10, wall.mz + b * 10)) ?? []) {
        if (q.nx * wall.nx + q.nz * wall.nz > 0.7 && Math.hypot(q.x - wall.mx, q.z - wall.mz) < (q.w + w) / 2 + 0.3) { clash = true; break; }
      }
    }
    if (blades && nBlades < BLADES && cells.get(cellOf(p))!.length >= BLADE_CROWD) blade(p.kind, p.brand, name, wall);
    if (clash) continue;
    const pl = { x: wall.mx, z: wall.mz, nx: wall.nx, nz: wall.nz, w };
    placed.push(pl);
    const k = pkey(wall.mx, wall.mz);
    if (!pgrid.has(k)) pgrid.set(k, []);
    pgrid.get(k)!.push(pl);

    // the mask, as wide as the board's shape needs (snapped, so a chain's boards share one)
    const pw = Math.min(ATLAS, Math.round((ROW * (w / H)) / 8) * 8);
    const s = slotFor(name, pw);
    const A = atlases[s.a];
    // a chain we know wears its own colour; anything else a stable one from its name
    colourOf(p.kind, p.brand, name);
    const y = wall.tw + 3.45;
    const ux = wall.nz, uz = -wall.nx; // left to right, seen from outside
    const cx = wall.mx + wall.nx * 0.14, cz = wall.mz + wall.nz * 0.14;
    const P = (a: number, b: number) => [cx + ux * a * w / 2, y + b * H / 2, cz + uz * a * w / 2];
    // texture rows run top-down (no flip): the top of the board is the slot's first row
    const u0 = s.x / ATLAS, u1 = (s.x + s.w) / ATLAS, vt = s.y / ATLAS, vb = (s.y + ROW) / ATLAS;
    const q = [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)], quv = [[u0, vb], [u1, vb], [u1, vt], [u0, vt]];
    for (const i of [0, 1, 2, 0, 2, 3]) { A.pos.push(...q[i]); A.uv.push(...quv[i]); A.col.push(col.r, col.g, col.b); }
  }

  const mats: THREE.MeshToonMaterial[] = [];
  for (const A of atlases) {
    yield;
    // keep only the rows used (the last atlas is usually part-full); uploaded as one byte a pixel
    const used = Math.min(ATLAS, (A.row + 1) * ROW);
    let src = A.canvas;
    if (used < ATLAS) {
      src = document.createElement('canvas');
      src.width = ATLAS; src.height = used;
      src.getContext('2d')!.drawImage(A.canvas, 0, 0);
      A.canvas.width = A.canvas.height = 1;
    }
    const tex = new THREE.CanvasTexture(src);
    tex.format = THREE.RedFormat;
    tex.internalFormat = 'R8';
    tex.flipY = false;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 8;
    tex.unpackAlignment = 1;
    tex.needsUpdate = true;
    dropSourceAfterUpload(tex);
    // rescale v to the cropped height
    for (let i = 1; i < A.uv.length; i += 2) A.uv[i] *= ATLAS / used;
    const m = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: GRADIENT_3, map: tex, vertexColors: true, emissive: 0xffffff, emissiveIntensity: 0.05, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <map_fragment>', `
          // board colour from the vertex; the mask picks board, outline or letters
          float sm = texture2D(map, vMapUv).r;
          if (sm < 0.17) discard;
          vec3 bg = vColor.rgb;
          float lum = dot(bg, vec3(0.3, 0.59, 0.11));
          vec3 ink = lum > 0.45 ? bg * 0.35 : vec3(0.01, 0.005, 0.03);
          vec3 txt = lum > 0.45 ? vec3(0.01, 0.005, 0.03) : vec3(1.0);
          vec3 sc = sm < 0.667 ? mix(bg, ink, clamp((sm - 0.333) / 0.334, 0.0, 1.0)) : mix(ink, txt, clamp((sm - 0.667) / 0.333, 0.0, 1.0));
          diffuseColor.rgb *= sc;`)
        .replace('#include <color_fragment>', '')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= diffuseColor.rgb;');
    };
    mats.push(m);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(A.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(A.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(A.col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    group.add(new THREE.Mesh(g, m));
  }
  return { group, hung: [...bladeGrid.values()].flat(), count: placed.length, blades: nBlades, setNight(k) { for (const m of mats) m.emissiveIntensity = 0.05 + k * 0.85; } };
}

/** the sign's lettering as mask levels: board, an ink outline and drop shadow, the letters */
function paintMask(g: CanvasRenderingContext2D, x: number, y: number, w: number, name: string, font: string, vertical = false) {
  const h = ROW, lv = (v: number) => `rgb(${v},${v},${v})`;
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = lv(OUT); g.fillRect(x, y, w, h);
  g.beginPath();
  g.roundRect(x + 2, y + 2, w - 4, h - 4, 7);
  g.fillStyle = lv(BOARD); g.fill();
  g.lineWidth = 3; g.strokeStyle = lv(LINE); g.stroke();
  if (vertical && nonLatin(name)) {
    // the slot is turned a quarter clockwise on the sign: draw each character a quarter back, so
    // they stand upright one under another
    const chars = [...name], step = (w - 14) / chars.length;
    const size = Math.max(14, Math.min(32, Math.floor(step * 0.92)));
    g.font = `${size}px ${font}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    chars.forEach((ch, i) => {
      const cx = x + 7 + (i + 0.5) * step, cy = y + h / 2;
      g.save(); g.translate(cx, cy); g.rotate(-Math.PI / 2);
      g.fillStyle = lv(LINE); g.fillText(ch, 2, 2);
      g.fillStyle = lv(TEXT); g.fillText(ch, 0, 0);
      g.restore();
    });
    g.restore();
    return;
  }
  const text = nonLatin(name) ? name : name.toUpperCase();
  let size = 28;
  g.font = `${size}px ${font}`;
  const maxW = w - 18;
  const tw = g.measureText(text).width;
  if (tw > maxW) { size = Math.max(16, Math.floor(size * maxW / tw)); g.font = `${size}px ${font}`; }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const cx = x + w / 2, cy = y + h / 2 + 2;
  g.fillStyle = lv(LINE); g.fillText(text, cx + 2, cy + 2, maxW);
  g.fillStyle = lv(TEXT); g.fillText(text, cx, cy, maxW);
  g.restore();
}
