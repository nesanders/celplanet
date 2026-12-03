import * as THREE from 'three';
import type { MapData, Building } from '../geo/mapdata';
import { World, PolySurface, WallSeg, Rail } from './collision';
import { pointInRing, ringCentroid } from '../geo/geom';
import { toon, GRADIENT_3 } from '../render/toon';
import { mulberry32 } from '../core/math';

// Buildings: real footprints extruded to their mapped height (or a height guessed from the
// building type and how dense the neighbourhood is), with cel facades, flat roofs you can skate,
// grindable roof edges and wall-rideable walls.

export type Facade = 'glass' | 'flats' | 'house' | 'shed';

export interface BuildingInfo {
  b: Building;
  base: number; top: number; height: number;
  cx: number; cz: number;
  facade: Facade;
  /** 0..1 how built-up the neighbourhood is */
  density: number;
}

const TINTS = ['#fbf3e6', '#efe1cf', '#dfe6f6', '#f6dbe2', '#d8efe5', '#fff2cc', '#d6d4ec', '#f1d6b8', '#c9dcf6', '#e9f0d0', '#f7e3f0'];
const GLASS_TINTS = ['#9fd8ff', '#c8ccdc', '#e6c7a0', '#c9b4ff', '#a8f0d8', '#8fb0ff', '#ffc4d8', '#7a9cff'];
const ROOF_TINTS = ['#b9b3cf', '#a8a3c4', '#c9bfd3', '#9fb0c8', '#c3b49c'];

/** Facade tile: 4 bays x 4 storeys (12 m x 12.8 m) with a matching lit-window map for the night. */
function facadeTextures(kind: Facade, seed: number): { map: THREE.CanvasTexture; lit: THREE.CanvasTexture } {
  const S = 256, B = 64;
  const c = document.createElement('canvas'), e = document.createElement('canvas');
  c.width = c.height = e.width = e.height = S;
  const g = c.getContext('2d')!, h = e.getContext('2d')!;
  const r = mulberry32(seed);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
  h.fillStyle = '#000000'; h.fillRect(0, 0, S, S);
  const litCol = () => (r() < 0.12 ? '#ff9ad8' : r() < 0.15 ? '#9af3ff' : '#ffd98a');
  for (let fy = 0; fy < 4; fy++) for (let bx = 0; bx < 4; bx++) {
    const x = bx * B, y = fy * B;
    const lit = r() < 0.42;
    if (kind === 'glass') {
      g.fillStyle = '#7d8cb4'; g.fillRect(x + 2, y + 4, B - 4, B - 10);
      g.fillStyle = '#b4c4ea'; g.beginPath(); g.moveTo(x + 6, y + B - 8); g.lineTo(x + 22, y + 6); g.lineTo(x + 30, y + 6); g.lineTo(x + 14, y + B - 8); g.fill();
      g.fillStyle = '#c8d4f0'; g.fillRect(x, y + B - 6, B, 6);
      if (lit) { h.fillStyle = litCol(); h.fillRect(x + 2, y + 4, B - 4, B - 10); }
    } else if (kind === 'flats') {
      g.fillStyle = '#3d4a7a'; g.fillRect(x + 12, y + 12, B - 24, B - 26);
      g.fillStyle = '#7f97d8'; g.fillRect(x + 14, y + 14, 8, B - 30);
      g.fillStyle = 'rgba(40,30,80,0.25)'; g.fillRect(x, y + B - 12, B, 4);
      g.fillStyle = '#e8e0f4'; g.fillRect(x + 6, y + B - 10, B - 12, 8); // balcony slab
      if (lit) { h.fillStyle = litCol(); h.fillRect(x + 12, y + 12, B - 24, B - 26); }
    } else if (kind === 'house') {
      if ((bx + fy) % 2 === 0) {
        g.fillStyle = '#41507e'; g.fillRect(x + 18, y + 16, B - 36, B - 30);
        g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.strokeRect(x + 18, y + 16, B - 36, B - 30);
        g.beginPath(); g.moveTo(x + B / 2, y + 16); g.lineTo(x + B / 2, y + B - 14); g.stroke();
        if (lit) { h.fillStyle = litCol(); h.fillRect(x + 18, y + 16, B - 36, B - 30); }
      }
      g.fillStyle = 'rgba(60,40,90,0.15)'; g.fillRect(x, y, B, 3);
    } else {
      g.fillStyle = 'rgba(60,50,90,0.18)';
      for (let k = 0; k < B; k += 6) g.fillRect(x + k, y, 2, B);
      if (fy === 3 || r() < 0.2) { g.fillStyle = '#3d4a7a'; g.fillRect(x + 8, y + 8, B - 16, 12); if (lit) { h.fillStyle = litCol(); h.fillRect(x + 8, y + 8, B - 16, 12); } }
    }
  }
  const mk = (cv: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  };
  return { map: mk(c), lit: mk(e) };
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

export function buildBuildings(md: MapData, world: World, chunks = 8): BuildingSet {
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
  const kinds: Facade[] = ['glass', 'flats', 'house', 'shed'];
  const tex = kinds.map((k, i) => facadeTextures(k, 31 + i));
  const wallMats = kinds.map((_, i) => {
    const m = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: GRADIENT_3, map: tex[i].map, vertexColors: true, emissive: 0xffffff, emissiveMap: tex[i].lit, emissiveIntensity: 0 });
    return m;
  });
  const roofMat = toon(0xffffff, { vertexColors: true, bands: 3, detail: true });
  const C = chunks, cs = (half * 2) / C;
  const walls: Acc[][] = Array.from({ length: C * C }, () => kinds.map(() => acc()));
  const roofs: Acc[] = Array.from({ length: C * C }, () => acc());
  const infos: BuildingInfo[] = [];
  const col = new THREE.Color();

  for (const b of md.buildings) {
    const [cx, cz] = ringCentroid(b.outer);
    const density = dens[cell(cx, cz)];
    let base = Infinity, hi = -Infinity;
    for (let k = 0; k < b.outer.length; k += 2) { const t = world.terrainAt(b.outer[k], b.outer[k + 1]); base = Math.min(base, t); hi = Math.max(hi, t); }
    let height = b.height;
    if (!isFinite(height)) height = guessLevels(b, density, rnd) * 3.2 + 0.6 + rnd() * 0.8;
    // on a slope the roof sits above the uphill side, not the lowest corner
    height = Math.max(height, hi - base + 2.6);
    const top = base + height;
    const facade: Facade = /^(garage|garages|shed|industrial|warehouse|manufacture|hangar|barn|carport|service)$/.test(b.kind) ? 'shed'
      : height > 24 && (/^(commercial|office|retail|hotel|yes)$/.test(b.kind)) ? 'glass'
        : /^(house|detached|semidetached_house|bungalow|terrace|farm|cabin|church|chapel)$/.test(b.kind) || height < 8 ? 'house' : 'flats';
    const info: BuildingInfo = { b, base, top, height, cx, cz, facade, density };
    infos.push(info);
    const raised = b.minHeight > 2.5 && b.minHeight < height - 1;
    const bottom = raised ? base + b.minHeight : base - 1.5;
    world.add(new PolySurface(b.outer, b.holes, top, 'roof', raised));

    const ci = Math.min(C - 1, Math.max(0, Math.floor((cx + half) / cs))) + Math.min(C - 1, Math.max(0, Math.floor((cz + half) / cs))) * C;
    const wa = walls[ci][kinds.indexOf(facade)];
    const hex = b.colour && /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(b.colour) ? (b.colour.startsWith('#') ? b.colour : '#' + b.colour) : null;
    const named = b.colour && /^[a-z]+$/i.test(b.colour) && b.colour.toLowerCase() in THREE.Color.NAMES ? b.colour.toLowerCase() : null;
    const pal = facade === 'glass' ? GLASS_TINTS : TINTS;
    col.set(hex ?? named ?? pal[Math.floor(rnd() * pal.length)]);
    if (b.colour) col.lerp(new THREE.Color(0xffffff), 0.35); // mapped colours, softened toward the cel palette
    const wr = col.r, wg = col.g, wb = col.b;
    for (const ring of [b.outer, ...b.holes]) {
      const n = ring.length / 2;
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
        const u0 = u / 12, u1 = (u + len) / 12;
        const v0 = (bottom - base) / 12.8, v1 = (top - base) / 12.8;
        const P = [[ax, bottom, az, u0, v0], [bx, bottom, bz, u1, v0], [bx, top, bz, u1, v1], [ax, top, az, u0, v1]];
        const tri = out > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        for (const t of tri) { const q = P[t]; wa.pos.push(q[0], q[1], q[2]); wa.nor.push(nx, 0, nz); wa.uv.push(q[3], q[4]); wa.col.push(wr, wg, wb); }
        u += len;
        if (ring === b.outer && len >= 3.5 && height >= 3) world.addWall(new WallSeg(ax, az, bx, bz, base, top, out, 'wall'));
      }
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
      for (const q of ord) { ra.pos.push(q.x, top, q.y); ra.nor.push(0, 1, 0); ra.uv.push(q.x / 8, q.y / 8); ra.col.push(col.r, col.g, col.b); }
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
  }
  return {
    infos, group, materials: wallMats,
    setNight(k: number) { for (const m of wallMats) m.emissiveIntensity = k * 0.6; },
  };
}
