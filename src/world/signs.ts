import * as THREE from 'three';
import type { MapData } from '../geo/mapdata';
import type { World } from './collision';
import type { BuildingInfo } from './buildings';
import { nearestWall } from './mapfeatures';
import { GRADIENT_3 } from '../render/toon';
import { localeAt, scriptFont, nonLatin } from '../geo/locale';
import { mulberry32 } from '../core/math';

// Real shop signs: every named shop, cafe, bar and restaurant the map knows gets its name on a
// board over the shop front of the nearest wall, lit at night. They share a few texture atlases.

const SLOT_W = 512, SLOT_H = 96, ROWS = 10, COLS = 2; // 20 signs to a 1024 x 960 atlas
const PER = ROWS * COLS;
const MAX = 120;
const FOOD = ['#ff5a3a', '#ffb000', '#ff2e88', '#e8403a', '#2a9a6a'];
const SHOP = ['#1ee3ff', '#7a2cff', '#5cff6a', '#00b3ff', '#2a2a6a', '#ff6a00', '#f4f0ea'];
const ink = '#1a1030';

export interface Signs { group: THREE.Group; setNight(k: number): void; count: number }

export function buildSigns(md: MapData, world: World, infos: BuildingInfo[], seed: number): Signs {
  const group = new THREE.Group();
  group.name = 'signs';
  const rnd = mulberry32(seed ^ 0x5165);
  const loc = localeAt(md.proj.lat0, md.proj.lon0);
  const named = md.pois.filter((p) => (p.kind === 'shop' || p.kind === 'food') && p.name && p.name.length <= 28)
    .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  type Placed = { x: number; z: number; nx: number; nz: number; w: number };
  const placed: Placed[] = [];
  const atlases: { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D; pos: number[]; uv: number[]; nor: number[] }[] = [];
  const mats: THREE.MeshToonMaterial[] = [];
  let n = 0;
  for (const p of named) {
    if (n >= MAX) break;
    const name = p.name!;
    const H = 0.8;
    const wantW = Math.min(6.5, Math.max(2.2, 0.9 + [...name].length * (nonLatin(name) ? 0.62 : 0.36)));
    const wall = nearestWall(world, infos, p.x, p.z, 12, 4.6, wantW / 2);
    if (!wall) continue;
    const w = Math.min(wantW, wall.len * 0.85);
    if (w < 1.6) continue;
    if (placed.some((q) => q.nx * wall.nx + q.nz * wall.nz > 0.7 && Math.hypot(q.x - wall.mx, q.z - wall.mz) < (q.w + w) / 2 + 0.3)) continue;
    placed.push({ x: wall.mx, z: wall.mz, nx: wall.nx, nz: wall.nz, w });
    // paint it into the next atlas slot, as wide as the board's shape needs
    const ai = Math.floor(n / PER), si = n % PER;
    if (!atlases[ai]) {
      const canvas = document.createElement('canvas');
      canvas.width = SLOT_W * COLS; canvas.height = SLOT_H * ROWS;
      atlases[ai] = { canvas, g: canvas.getContext('2d')!, pos: [], uv: [], nor: [] };
    }
    const A = atlases[ai];
    const sx = (si % COLS) * SLOT_W, sy = Math.floor(si / COLS) * SLOT_H;
    const pw = Math.min(SLOT_W, Math.round(SLOT_H * (w / H)));
    paintSign(A.g, sx, sy, pw, name, p.kind === 'food', rnd, loc.script ? scriptFont(loc, '"Bungee", sans-serif') : '"Bungee", sans-serif');
    // the board: a quad just off the wall, over the shop front
    const y = wall.tw + 3.45;
    const ux = wall.nz, uz = -wall.nx; // left to right, seen from outside
    const cx = wall.mx + wall.nx * 0.14, cz = wall.mz + wall.nz * 0.14;
    const P = (a: number, b: number) => [cx + ux * a * w / 2, y + b * H / 2, cz + uz * a * w / 2];
    const u0 = sx / (SLOT_W * COLS), u1 = (sx + pw) / (SLOT_W * COLS);
    const v1 = 1 - sy / (SLOT_H * ROWS), v0 = 1 - (sy + SLOT_H) / (SLOT_H * ROWS);
    const q = [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)], quv = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    for (const k of [0, 1, 2, 0, 2, 3]) { A.pos.push(...q[k]); A.uv.push(...quv[k]); A.nor.push(wall.nx, 0, wall.nz); }
    n++;
  }
  for (const A of atlases) {
    const tex = new THREE.CanvasTexture(A.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const m = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: GRADIENT_3, map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.05, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    mats.push(m);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(A.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(A.uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(A.nor, 3));
    g.computeBoundingSphere();
    group.add(new THREE.Mesh(g, m));
  }
  return { group, count: n, setNight(k) { for (const m of mats) m.emissiveIntensity = 0.05 + k * 0.85; } };
}

function paintSign(g: CanvasRenderingContext2D, x: number, y: number, w: number, name: string, food: boolean, rnd: () => number, font: string) {
  const pal = food ? FOOD : SHOP;
  const bg = pal[Math.floor(rnd() * pal.length)];
  const c = new THREE.Color(bg);
  const light = c.r * 0.3 + c.g * 0.59 + c.b * 0.11 > 0.6;
  const h = SLOT_H, pad = 6, r = 14;
  g.save();
  g.beginPath();
  g.roundRect(x + pad / 2, y + pad / 2, w - pad, h - pad, r);
  g.fillStyle = bg; g.fill();
  g.lineWidth = 6; g.strokeStyle = ink; g.stroke();
  // an inner pinstripe
  g.beginPath(); g.roundRect(x + pad + 5, y + pad + 5, w - pad * 2 - 10, h - pad * 2 - 10, r - 6);
  g.lineWidth = 2; g.strokeStyle = light ? 'rgba(26,16,48,0.35)' : 'rgba(255,255,255,0.45)'; g.stroke();
  const text = nonLatin(name) ? name : name.toUpperCase();
  let size = 54;
  g.font = `${size}px ${nonLatin(name) ? font : '"Bungee", sans-serif'}`;
  const maxW = w - 40;
  const tw = g.measureText(text).width;
  if (tw > maxW) { size = Math.max(18, Math.floor(size * maxW / tw)); g.font = `${size}px ${nonLatin(name) ? font : '"Bungee", sans-serif'}`; }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const cx = x + w / 2, cy = y + h / 2 + 3;
  g.fillStyle = light ? 'rgba(255,255,255,0.6)' : ink;
  g.fillText(text, cx + 3, cy + 3, maxW);
  g.fillStyle = light ? ink : '#ffffff';
  g.fillText(text, cx, cy, maxW);
  g.restore();
}
