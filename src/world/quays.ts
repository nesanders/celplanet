import * as THREE from 'three';
import type { MapData } from '../geo/mapdata';
import { bounds, segDist, RingIndex, type Pts } from '../geo/geom';
import { World, Oriented, Rail, WallSeg } from './collision';
import { toon } from '../render/toon';

/**
 * Quay walls along city canals and rivers (the bodies carveWater sank QUAY_DROP below their
 * banks). The wall stands on the mapped edge of the water: a vertical face from below the surface
 * up to the street, a stone coping along its top that you can grind, and a strip of "ground" from
 * the edge back to where the terrain reaches street height, which hides the 4 m grid's slope down
 * into the cut (drawn with the terrain's own material, so it reads as the pavement it carries on).
 */
export interface Quays {
  group: THREE.Group;
  /** the strips over the bank's slope, for terrainMeshes to draw in the ground's material */
  caps: THREE.BufferGeometry | null;
  count: number;
}

const PIECE = 5;

export function* buildQuays(world: World, md: MapData, urban: Uint8Array): Generator<void, Quays> {
  const hf = world.terrain, n = hf.n;
  const group = new THREE.Group();
  group.name = 'quays';
  const areas = md.areas.filter((a) => a.kind === 'water');
  const boxes = areas.map((a) => bounds(a.outer)), rings = areas.map((a) => ({ outer: new RingIndex(a.outer), holes: a.holes.map((h) => new RingIndex(h)) }));
  const lines = md.waterlines.filter((w) => w.width >= 5);
  const lboxes = lines.map((w) => { const b = bounds(w.pts); const r = w.width / 2; return { minX: b.minX - r, maxX: b.maxX + r, minZ: b.minZ - r, maxZ: b.maxZ + r }; });
  const isWater = (x: number, z: number) => {
    for (let k = 0; k < areas.length; k++) {
      const b = boxes[k];
      if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
      const a = rings[k];
      if (a.outer.has(x, z) && !a.holes.some((h) => h.has(x, z))) return true;
    }
    for (let k = 0; k < lines.length; k++) {
      const b = lboxes[k];
      if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
      const p = lines[k].pts, r = lines[k].width / 2;
      for (let s = 0; s < p.length / 2 - 1; s++) if (segDist(x, z, p[s * 2], p[s * 2 + 1], p[s * 2 + 2], p[s * 2 + 3])[0] <= r) return true;
    }
    return false;
  };
  const cell = (x: number, z: number) => {
    const i = Math.round((x - hf.x0) / hf.step), j = Math.round((z - hf.z0) / hf.step);
    return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i;
  };
  // bridges: no wall or cap under a deck (it'd fight the deck where it meets the bank)
  const bridgeSegs: number[] = [];
  for (const r of md.roads) if (r.bridge) for (let s = 0; s < r.pts.length / 2 - 1; s++) bridgeSegs.push(r.pts[s * 2], r.pts[s * 2 + 1], r.pts[s * 2 + 2], r.pts[s * 2 + 3], r.width / 2 + 1.5);
  // (looked up by the square of ground they're over)
  const over = new Map<number, number[]>(), sq = (v: number) => Math.floor(v / 32), at = (i: number, j: number) => i * 4096 + j;
  for (let k = 0; k < bridgeSegs.length; k += 5) {
    const [ax, az, bx, bz, r] = bridgeSegs.slice(k, k + 5);
    for (let i = sq(Math.min(ax, bx) - r); i <= sq(Math.max(ax, bx) + r); i++) for (let j = sq(Math.min(az, bz) - r); j <= sq(Math.max(az, bz) + r); j++) {
      const l = over.get(at(i, j)); if (l) l.push(k); else over.set(at(i, j), [k]);
    }
  }
  const underBridge = (x: number, z: number) => {
    const near = over.get(at(sq(x), sq(z)));
    if (near) for (const k of near) {
      const ax = bridgeSegs[k], az = bridgeSegs[k + 1], bx = bridgeSegs[k + 2], bz = bridgeSegs[k + 3], r = bridgeSegs[k + 4];
      if (x < Math.min(ax, bx) - r || x > Math.max(ax, bx) + r || z < Math.min(az, bz) - r || z > Math.max(az, bz) + r) continue;
      if (segDist(x, z, ax, az, bx, bz)[0] <= r) return true;
    }
    return false;
  };

  // the edges: water outlines, and both banks of the wide waterways
  const edges: { p: Pts; closed: boolean }[] = [];
  for (const a of areas) for (const ring of [a.outer, ...a.holes]) edges.push({ p: ring, closed: true });
  for (const w of lines) {
    const p = w.pts, r = w.width / 2, m = p.length / 2;
    if (m < 2) continue;
    for (const side of [1, -1]) {
      const o: number[] = [];
      for (let i = 0; i < m; i++) {
        const a = Math.max(0, i - 1), b = Math.min(m - 1, i + 1);
        let dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1];
        const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        o.push(p[i * 2] - dz * r * side, p[i * 2 + 1] + dx * r * side);
      }
      edges.push({ p: o, closed: false });
    }
  }

  interface V { x: number; z: number; nx: number; nz: number; top: number; wy: number; w: number }
  const wallPos: number[] = [], wallUv: number[] = [], copePos: number[] = [], capPos: number[] = [];
  // two triangles a-b-c, a-c-d, wound to face along `f`
  const quad = (out: number[], a: number[], b: number[], c: number[], d: number[], f: number[]) => {
    // the face normal of a-b-c is (b - a) x (c - a)
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * f[0] + ny * f[1] + nz * f[2] >= 0) out.push(...a, ...b, ...c, ...a, ...c, ...d);
    else out.push(...a, ...c, ...b, ...a, ...d, ...c);
  };
  let count = 0;
  const half = world.half - 2;
  let tick = 0;
  for (const e of edges) {
    yield;
    const p = e.p, m0 = p.length / 2;
    // resampled into pieces of up to PIECE metres
    const pts: number[] = [];
    const segs = e.closed ? m0 : m0 - 1;
    for (let s = 0; s < segs; s++) {
      const ax = p[s * 2], az = p[s * 2 + 1], bx = p[((s + 1) % m0) * 2], bz = p[((s + 1) % m0) * 2 + 1];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      const k = Math.ceil(L / PIECE);
      for (let t = 0; t < k; t++) {
        const x0 = ax + (bx - ax) * t / k, z0 = az + (bz - az) * t / k, x1 = ax + (bx - ax) * (t + 1) / k, z1 = az + (bz - az) * (t + 1) / k;
        // short pieces by a bridge, so the wall runs right up to it: a whole piece left out at
        // each side of the deck bit a notch of water into the street
        const fine = [0, 0.25, 0.5, 0.75, 1].some((f) => underBridge(x0 + (x1 - x0) * f, z0 + (z1 - z0) * f)) ? Math.ceil(L / k / 0.8) : 1;
        for (let q = 0; q < fine; q++) pts.push(x0 + (x1 - x0) * q / fine, z0 + (z1 - z0) * q / fine);
      }
    }
    if (!e.closed && m0 >= 1) pts.push(p[(m0 - 1) * 2], p[(m0 - 1) * 2 + 1]);
    else if (pts.length) pts.push(pts[0], pts[1]);
    const m = pts.length / 2;
    if (m < 2) continue;
    // each vertex: which side is land, the street height there and the water's
    const vs: (V | null)[] = [];
    for (let i = 0; i < m; i++) {
      if (++tick % 128 === 0) yield;
      const x = pts[i * 2], z = pts[i * 2 + 1];
      if (Math.abs(x) > half || Math.abs(z) > half) { vs.push(null); continue; }
      const a = Math.max(0, i - 1), b = Math.min(m - 1, i + 1);
      let dx = pts[b * 2] - pts[a * 2], dz = pts[b * 2 + 1] - pts[a * 2 + 1];
      const l = Math.hypot(dx, dz);
      if (l < 0.01) { vs.push(null); continue; }
      dx /= l; dz /= l;
      let nx = -dz, nz = dx;
      const wa = isWater(x + nx * 1.2, z + nz * 1.2), wb = isWater(x - nx * 1.2, z - nz * 1.2);
      if (wa === wb) { vs.push(null); continue; }
      if (wa) { nx = -nx; nz = -nz; }
      const wc = cell(x - nx * 2.5, z - nz * 2.5);
      if (wc < 0 || !urban[wc] || isNaN(world.waterY[wc])) { vs.push(null); continue; }
      const wy = world.waterY[wc];
      if (underBridge(x, z)) { vs.push(null); continue; }
      // back from the edge until the ground stops climbing and isn't in the cut any more
      let t = 0.5, top = hf.at(x + nx * t, z + nz * t);
      for (; t < 7; t += 0.5) {
        const h2 = hf.at(x + nx * (t + 0.5), z + nz * (t + 0.5));
        const k = cell(x + nx * t, z + nz * t);
        if (h2 > top + 0.04 || (k >= 0 && !isNaN(world.waterY[k]))) { top = Math.max(top, h2); continue; }
        break;
      }
      if (top - wy < 0.5 || world.insideBuilding(x + nx * 0.6, top + 1, z + nz * 0.6)) { vs.push(null); continue; }
      vs.push({ x, z, nx, nz, top: top + 0.03, wy, w: t });
    }
    let prev: THREE.Vector3 | null = null;
    for (let i = 0; i < m - 1; i++) {
      if (++tick % 128 === 0) yield;
      const a = vs[i], b = vs[i + 1];
      if (!a || !b || Math.abs(a.top - b.top) > 1.2) { prev = null; continue; }
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      if (L < 0.05) continue;
      count++;
      const base = Math.min(a.wy, b.wy) - 0.8;
      // wall face, toward the water
      const out = [-a.nx, 0, -a.nz], up = [0, 1, 0];
      const nBefore = wallPos.length;
      quad(wallPos, [a.x, base, a.z], [a.x, a.top, a.z], [b.x, b.top, b.z], [b.x, base, b.z], out);
      // uvs from the positions themselves (whichever way the triangles were wound)
      for (let k = nBefore; k < wallPos.length; k += 3) {
        const along = Math.hypot(wallPos[k] - a.x, wallPos[k + 2] - a.z);
        wallUv.push((i * PIECE + along) / 3, wallPos[k + 1]);
      }
      // coping: a lip just proud of the face and a band along the top
      const lip = 0.14, band = 0.45, ch = 0.12;
      const ao = [a.x - a.nx * lip, a.z - a.nz * lip], bo = [b.x - b.nx * lip, b.z - b.nz * lip];
      const ai = [a.x + a.nx * band, a.z + a.nz * band], bi = [b.x + b.nx * band, b.z + b.nz * band];
      quad(copePos, [ao[0], a.top + ch, ao[1]], [ai[0], a.top + ch, ai[1]], [bi[0], b.top + ch, bi[1]], [bo[0], b.top + ch, bo[1]], up);
      quad(copePos, [ao[0], a.top - 0.2, ao[1]], [ao[0], a.top + ch, ao[1]], [bo[0], b.top + ch, bo[1]], [bo[0], b.top - 0.2, bo[1]], out);
      quad(copePos, [ai[0], a.top + ch, ai[1]], [ai[0], a.top - 0.05, ai[1]], [bi[0], b.top - 0.05, bi[1]], [bi[0], b.top + ch, bi[1]], [a.nx, 0, a.nz]);
      // the strip over the slope
      const aw = [a.x + a.nx * a.w, a.z + a.nz * a.w], bw = [b.x + b.nx * b.w, b.z + b.nz * b.w];
      quad(capPos, [a.x, a.top, a.z], [aw[0], a.top, aw[1]], [bw[0], b.top, bw[1]], [b.x, b.top, b.z], up);
      // collision: the strip and coping to stand on, the face to wall-ride, the coping to grind
      const ang = Math.atan2(b.z - a.z, b.x - a.x), c = Math.cos(ang), s = Math.sin(ang);
      // v runs along (-s, c): the land side is +v when that agrees with the normal
      const sg = (-s * a.nx + c * a.nz) > 0 ? 1 : -1, W = Math.max(a.w, b.w);
      const v0 = sg > 0 ? -lip : -W, v1 = sg > 0 ? W : lip;
      const t0 = Math.min(a.top, b.top);
      world.add(new Oriented(a.x, a.z, ang, t0, 0, L, v0, v1, (u, v) => {
        const h = a.top + (b.top - a.top) * (u / L) - t0;
        return Math.abs(v) <= band || (v * sg) < 0 ? h + ch : h;
      }, 'quay'));
      world.addWall(new WallSeg(a.x, a.z, b.x, b.z, base, Math.min(a.top, b.top) + ch, sg > 0 ? -1 : 1, 'quay wall'));
      const ra = new THREE.Vector3(a.x + a.nx * 0.1, a.top + ch, a.z + a.nz * 0.1), rb = new THREE.Vector3(b.x + b.nx * 0.1, b.top + ch, b.z + b.nz * 0.1);
      if (world.railHitsWall(ra, rb)) { prev = null; continue; }
      world.addRail(new Rail(prev && prev.distanceTo(ra) < 0.4 ? prev : ra, rb, 'quay edge', 'coping'));
      prev = rb;
    }
  }

  const mesh = (pos: number[], mat: THREE.Material, uv?: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    const me = new THREE.Mesh(g, mat);
    group.add(me);
    return me;
  };
  if (wallPos.length) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#9a8f84'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = 'rgba(60,50,45,0.35)';
    for (let r = 0; r < 4; r++) { g.fillRect(0, r * 16, 64, 2); for (let k = 0; k < 2; k++) g.fillRect(((r % 2) * 16 + k * 32) % 64, r * 16, 2, 16); }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    mesh(wallPos, toon(0xffffff, { map: tex, bands: 3 }), wallUv);
    mesh(copePos, toon(0xd8d2c6, { bands: 3 }));
  }
  let caps: THREE.BufferGeometry | null = null;
  if (capPos.length) {
    caps = new THREE.BufferGeometry();
    caps.setAttribute('position', new THREE.Float32BufferAttribute(capPos, 3));
    const uv: number[] = [];
    const H = world.half;
    for (let k = 0; k < capPos.length; k += 3) uv.push((capPos[k] + H) / (H * 2), 1 - (capPos[k + 2] + H) / (H * 2));
    caps.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    caps.computeVertexNormals();
  }
  return { group, caps, count };
}
