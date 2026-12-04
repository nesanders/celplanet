import * as THREE from 'three';
import type { MapData, Road } from '../geo/mapdata';
import { World, Oriented, Rail } from './collision';
import { Batcher } from './batcher';
import { toon } from '../render/toon';
import { mulberry32 } from '../core/math';
import { pointInRing, bounds, offsetLine } from '../geo/geom';
import { cylinderBetween } from './shapes';

// Street furniture and greenery: trees (mapped ones plus parks and street trees), lamps, walls,
// hedges and the water surface.

/** true if (x, z) is open ground (no building, deck or other surface on top of the terrain) */
export function openGround(world: World, x: number, z: number, clear = 0) {
  const t = world.terrainAt(x, z);
  if (!isNaN(world.waterAt(x, z))) return false;
  if (clear <= 0) return world.groundAt(x, z) - t < 0.05;
  for (const [dx, dz] of [[0, 0], [clear, 0], [-clear, 0], [0, clear], [0, -clear]]) if (world.groundAt(x + dx, z + dz) - t > 0.05) return false;
  return true;
}

/** distance from a point to the nearest road centreline edge (minus half its width), via a coarse grid */
export class RoadIndex {
  private grid = new Map<number, { r: Road; i: number }[]>();
  constructor(public roads: Road[], private cell = 20) {
    for (const r of roads) {
      const p = r.pts;
      for (let i = 0; i < p.length / 2 - 1; i++) {
        const x0 = Math.min(p[i * 2], p[i * 2 + 2]) - r.width, x1 = Math.max(p[i * 2], p[i * 2 + 2]) + r.width;
        const z0 = Math.min(p[i * 2 + 1], p[i * 2 + 3]) - r.width, z1 = Math.max(p[i * 2 + 1], p[i * 2 + 3]) + r.width;
        for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) for (let gz = Math.floor(z0 / cell); gz <= Math.floor(z1 / cell); gz++) {
          const k = gx * 100003 + gz;
          let l = this.grid.get(k);
          if (!l) this.grid.set(k, l = []);
          l.push({ r, i });
        }
      }
    }
  }
  /** the nearest road segment: its clearance, direction (atan2 dz, dx) and which side of it the point is (+1 left) */
  nearest(x: number, z: number, car = false): { d: number; ang: number; side: number; road: Road } | null {
    const l = this.grid.get(Math.floor(x / this.cell) * 100003 + Math.floor(z / this.cell));
    let best: { d: number; ang: number; side: number; road: Road } | null = null;
    if (!l) return best;
    for (const { r, i } of l) {
      if (car && !r.car) continue;
      const p = r.pts;
      const ax = p[i * 2], az = p[i * 2 + 1], bx = p[i * 2 + 2], bz = p[i * 2 + 3];
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t) - r.width / 2;
      if (!best || d < best.d) best = { d, ang: Math.atan2(dz, dx), side: Math.sign(dx * (z - az) - dz * (x - ax)) || 1, road: r };
    }
    return best;
  }
  /** clearance from the edge of the nearest road (negative = on it); `car` limits to drivable roads */
  clearance(x: number, z: number, car = false): number {
    const l = this.grid.get(Math.floor(x / this.cell) * 100003 + Math.floor(z / this.cell));
    let best = 99;
    if (!l) return best;
    for (const { r, i } of l) {
      if (car && !r.car) continue;
      const p = r.pts;
      const ax = p[i * 2], az = p[i * 2 + 1], bx = p[i * 2 + 2], bz = p[i * 2 + 3];
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t) - r.width / 2;
      if (d < best) best = d;
    }
    return best;
  }
}

export interface Props { group: THREE.Group; update(dt: number, t: number): void; setNight(k: number): void; trees: number }

export function buildProps(md: MapData, world: World, roads: RoadIndex, groundRoads: Road[], B: Batcher, detail: number, treeOk: (x: number, z: number) => boolean = () => true): Props {
  const group = new THREE.Group();
  group.name = 'props';
  const rnd = mulberry32(2024);
  // ---- trees
  // [x, z, scale, needle-leaved, evergreen]
  const trees: [number, number, number, boolean, boolean][] = [];
  const tryTree = (x: number, z: number, s: number, needle = false, evergreen = needle) => {
    if (Math.abs(x) > md.half - 2 || Math.abs(z) > md.half - 2) return;
    if (!treeOk(x, z) || !openGround(world, x, z, 1.2)) return;
    if (roads.clearance(x, z) < 0.6) return;
    trees.push([x, z, s, needle, evergreen]);
  };
  // mapped trees, as mapped: conifers where leaf_type says so
  for (const p of md.pois) if (p.kind === 'tree') tryTree(p.x, p.z, 0.8 + rnd() * 0.5, p.leaf === 'needle', p.evergreen ?? p.leaf === 'needle');
  for (const a of md.areas) {
    if (a.kind !== 'park' && a.kind !== 'wood' && a.kind !== 'grass') continue;
    const needles = a.leaf === 'needle' ? 1 : a.leaf === 'mixed' ? 0.5 : 0;
    const b = bounds(a.outer);
    const area = (b.maxX - b.minX) * (b.maxZ - b.minZ);
    const per = a.kind === 'wood' ? 45 : a.kind === 'park' ? 160 : 500;
    const n = Math.min(a.kind === 'wood' ? 500 : 200, Math.floor((area / per) * detail));
    for (let i = 0; i < n; i++) {
      const x = b.minX + rnd() * (b.maxX - b.minX), z = b.minZ + rnd() * (b.maxZ - b.minZ);
      if (pointInRing(x, z, a.outer) && !a.holes.some((h) => pointInRing(x, z, h))) tryTree(x, z, 0.8 + rnd() * 0.7, rnd() < needles);
    }
  }
  // street trees along leafy streets
  for (const r of groundRoads) {
    if (!r.car || !/residential|tertiary|secondary|living_street|unclassified/.test(r.cls) || rnd() > 0.55 * detail) continue;
    for (const sgn of [1, -1]) {
      const line = offsetLine(r.pts, sgn * (r.width / 2 + 1.6));
      let acc = rnd() * 10;
      for (let i = 0; i < line.length / 2 - 1; i++) {
        const ax = line[i * 2], az = line[i * 2 + 1], bx = line[i * 2 + 2], bz = line[i * 2 + 3];
        const len = Math.hypot(bx - ax, bz - az);
        while (acc < len) { const t = acc / len; tryTree(ax + (bx - ax) * t, az + (bz - az) * t, 0.7 + rnd() * 0.3); acc += 11 + rnd() * 6; }
        acc -= len;
      }
    }
  }
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 2.6, 6);
  trunkGeo.translate(0, 1.3, 0);
  const crownParts: THREE.BufferGeometry[] = [];
  for (const [x, y, z, s] of [[0, 3.6, 0, 1.6], [0.7, 3.1, 0.3, 1.1], [-0.6, 3.2, -0.4, 1.15], [0.1, 4.5, 0.1, 1.05]]) {
    const g = new THREE.IcosahedronGeometry(s, 0);
    g.translate(x, y, z);
    crownParts.push(g);
  }
  const crownGeo = (() => {
    // merge by hand (all share position/normal)
    const pos: number[] = [];
    for (const g of crownParts) { const ng = g.index ? g.toNonIndexed() : g; pos.push(...(ng.getAttribute('position').array as Float32Array)); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  })();
  // conifers: three stacked cones
  const pineGeo = (() => {
    const parts = [[1.7, 2.6, 2.6], [1.35, 2.2, 3.9], [0.95, 1.9, 5.0]].map(([r, h, y]) => { const g = new THREE.ConeGeometry(r, h, 7); g.translate(0, y, 0); return g.toNonIndexed(); });
    const pos: number[] = [];
    for (const g of parts) pos.push(...(g.getAttribute('position').array as Float32Array));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  })();
  const nBroad = trees.filter((t) => !t[3]).length, nPine = trees.length - nBroad;
  const trunks = new THREE.InstancedMesh(trunkGeo, toon(0x7a4a3a), trees.length);
  const crowns = new THREE.InstancedMesh(crownGeo, toon(0xffffff, { bands: 3, rim: 0.25, rimColor: 0xeaffc0 }), Math.max(1, nBroad));
  const pines = new THREE.InstancedMesh(pineGeo, toon(0xffffff, { bands: 3, rim: 0.2, rimColor: 0xd8ffe0 }), Math.max(1, nPine));
  crowns.count = nBroad; pines.count = nPine;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
  const greens = ['#5fbf5a', '#4fae58', '#7fd060', '#3f9a50', '#8ccf5a', '#f08ab0'];
  const pineGreens = ['#2f7a52', '#3a8a5a', '#276a4a', '#41936a'];
  // autumn, in the temperate belts: deciduous trees turn (Sept to Nov up north, Mar to May down south)
  const lat = md.proj.lat0, month = new Date().getMonth();
  const autumn = Math.abs(lat) > 33 && Math.abs(lat) < 62 && (lat > 0 ? month >= 8 && month <= 10 : month >= 2 && month <= 4);
  const fall = ['#f0a63a', '#e8763a', '#d84a3a', '#f2c84a', '#c8843a', '#8cb84a'];
  let bi = 0, pi = 0;
  trees.forEach(([x, z, s, needle, evergreen], i) => {
    const y = world.terrainAt(x, z);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28);
    m.compose(ps.set(x, y, z), q, sc.set(s, s * (0.9 + rnd() * 0.3), s));
    trunks.setMatrixAt(i, m);
    if (needle) {
      pines.setMatrixAt(pi, m);
      pines.setColorAt(pi++, new THREE.Color(pineGreens[Math.floor(rnd() * pineGreens.length)]));
    } else {
      crowns.setMatrixAt(bi, m);
      // the odd cherry tree in spring pink; in autumn the deciduous ones go gold and red
      crowns.setColorAt(bi++, new THREE.Color(autumn && !evergreen ? fall[Math.floor(rnd() * fall.length)] : greens[rnd() < 0.06 ? 5 : Math.floor(rnd() * 5)]));
    }
    world.add(new Oriented(x, z, 0, y, -0.28 * s, 0.28 * s, -0.28 * s, 0.28 * s, () => 2.4 * s, 'tree'));
  });
  for (const im of [trunks, crowns, pines]) { if (!im.count) continue; im.computeBoundingSphere(); group.add(im); }

  // ---- street lamps: mapped ones, plus a lamp every ~32 m along bigger streets
  const lamps: [number, number, number][] = [];
  for (const p of md.pois) if (p.kind === 'lamp' && openGround(world, p.x, p.z) && roads.clearance(p.x, p.z, true) > 0.3) lamps.push([p.x, p.z, 0]);
  // a lamp already mapped near this spot? (a coarse 20 m grid of them)
  const lampCell = new Set(lamps.map(([x, z]) => `${Math.round(x / 20)},${Math.round(z / 20)}`));
  const mappedNear = (x: number, z: number) => { const i = Math.round(x / 20), j = Math.round(z / 20); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (lampCell.has(`${i + a},${j + b}`)) return true; return false; };
  // streets the map says are lit get lamps along them (where it hasn't mapped the lamps themselves);
  // when nothing says either way, bigger streets get them; streets tagged lit=no stay dark
  const anyLit = groundRoads.some((r) => r.lit !== undefined);
  for (const r of groundRoads) {
    if (lamps.length > 2500) break;
    const want = r.lit ?? (!anyLit && lamps.length < 40 && r.car && /primary|secondary|tertiary|trunk/.test(r.cls));
    if (!want) continue;
    const gap = r.car ? 30 : 24;
    const line = offsetLine(r.pts, (r.width / 2 + 0.6) * (rnd() < 0.5 ? 1 : -1));
    let acc = rnd() * 20;
    for (let i = 0; i < line.length / 2 - 1; i++) {
      const ax = line[i * 2], az = line[i * 2 + 1], bx = line[i * 2 + 2], bz = line[i * 2 + 3];
      const len = Math.hypot(bx - ax, bz - az);
      while (acc < len) {
        const t = acc / len, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        // face the road
        if (openGround(world, x, z) && Math.abs(x) < md.half - 1 && Math.abs(z) < md.half - 1 && !mappedNear(x, z)) lamps.push([x, z, Math.atan2(-(bz - az), bx - ax)]);
        acc += gap;
      }
      acc -= len;
    }
  }
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.11, 6, 5); poleGeo.translate(0, 3, 0);
  const headGeo = new THREE.BoxGeometry(0.9, 0.22, 0.4); headGeo.translate(0.35, 6, 0);
  const poles = new THREE.InstancedMesh(poleGeo, toon(0x4a4070), lamps.length);
  const headMat = toon(0xfff3c4, { emissive: 0xffe08a, emissiveIntensity: 0 });
  const heads = new THREE.InstancedMesh(headGeo, headMat, lamps.length);
  lamps.forEach(([x, z, yaw], i) => {
    const y = world.terrainAt(x, z);
    m.compose(ps.set(x, y, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), sc.set(1, 1, 1));
    poles.setMatrixAt(i, m); heads.setMatrixAt(i, m);
    world.add(new Oriented(x, z, 0, y, -0.14, 0.14, -0.14, 0.14, () => 6, 'lamp'));
  });
  for (const im of [poles, heads]) { im.computeBoundingSphere(); group.add(im); }
  // pools of warm light on the pavement under each lamp, faded in at night
  const poolTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d')!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,220,150,1)'); gr.addColorStop(0.45, 'rgba(255,205,130,0.55)'); gr.addColorStop(1, 'rgba(255,200,120,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const poolGeo = new THREE.PlaneGeometry(9, 9); poolGeo.rotateX(-Math.PI / 2);
  const pools = new THREE.InstancedMesh(poolGeo, poolMat, Math.max(1, lamps.length));
  pools.count = lamps.length;
  lamps.forEach(([x, z, yaw], i) => {
    // centred under the lamp head, which hangs 0.35 m out over the street
    const hx = x + Math.cos(yaw) * 0.6, hz = z - Math.sin(yaw) * 0.6;
    m.compose(ps.set(hx, world.terrainAt(hx, hz) + 0.06, hz), q.identity(), sc.set(1, 1, 1));
    pools.setMatrixAt(i, m);
  });
  pools.visible = false; pools.renderOrder = 2;
  if (lamps.length) { pools.computeBoundingSphere(); group.add(pools); }

  // ---- walls (ledges you can grind), hedges and fences
  const wallMat = toon(0xe6dccd, { bands: 3 });
  const capMat = toon(0xb8acc8);
  const hedgeMat = toon(0x4fa556, { bands: 3 });
  const fenceMat = toon(0x9a8fb8);
  for (const bar of md.barriers) {
    const p = bar.pts;
    const kind = bar.kind;
    const h = kind === 'wall' ? 0.9 + rnd() * 0.5 : kind === 'retaining_wall' ? 0.7 : kind === 'hedge' ? 1.1 : 1.4;
    const th = kind === 'hedge' ? 0.8 : kind === 'fence' ? 0.06 : 0.35;
    let prev: THREE.Vector3 | null = null;
    for (let i = 0; i < p.length / 2 - 1; i++) {
      const ax = p[i * 2], az = p[i * 2 + 1], bx = p[i * 2 + 2], bz = p[i * 2 + 3];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.2) continue;
      const ang = Math.atan2(bz - az, bx - ax);
      const ya = world.terrainAt(ax, az), yb = world.terrainAt(bx, bz);
      const y0 = Math.min(ya, yb);
      // skip barriers that run across a road (gates, bollards mapped as lines)
      if (roads.clearance((ax + bx) / 2, (az + bz) / 2, true) < 0 && kind !== 'fence') continue;
      const mat = kind === 'hedge' ? hedgeMat : kind === 'fence' ? fenceMat : wallMat;
      const top = Math.max(ya, yb) + h;
      const g = new THREE.BoxGeometry(len, top - y0 + 0.3, th);
      g.applyMatrix4(new THREE.Matrix4().makeRotationY(-ang).setPosition((ax + bx) / 2, (top + y0 - 0.3) / 2, (az + bz) / 2));
      B.add(g, mat);
      if (kind === 'fence') continue;
      world.add(new Oriented(ax, az, ang, y0, 0, len, -th / 2, th / 2, () => top - y0, kind));
      if (kind === 'wall' || kind === 'retaining_wall') {
        const a = new THREE.Vector3(ax, top + 0.04, az), b = new THREE.Vector3(bx, top + 0.04, bz);
        B.add(new THREE.BoxGeometry(len, 0.08, th + 0.1).applyMatrix4(new THREE.Matrix4().makeRotationY(-ang).setPosition((ax + bx) / 2, top + 0.02, (az + bz) / 2)), capMat);
        world.addRail(new Rail(prev && prev.distanceTo(a) < 0.3 ? prev : a, b, 'ledge', 'coping'));
        prev = b;
      }
    }
  }

  // ---- water surface: a plane per wet grid sample, slightly oversized so it meets the banks
  const hf = world.terrain;
  const wpos: number[] = [];
  for (let j = 0; j < hf.n; j++) for (let i = 0; i < hf.n; i++) {
    const y = world.waterY[j * hf.n + i];
    if (isNaN(y)) continue;
    const x = hf.x0 + i * hf.step, z = hf.z0 + j * hf.step, s = hf.step * 0.75;
    const x0 = Math.max(-md.half, x - s), x1 = Math.min(md.half, x + s), z0 = Math.max(-md.half, z - s), z1 = Math.min(md.half, z + s);
    if (x1 <= x0 || z1 <= z0) continue;
    wpos.push(x0, y, z0, x0, y, z1, x1, y, z0, x1, y, z0, x0, y, z1, x1, y, z1);
  }
  let waterTex: THREE.CanvasTexture | null = null;
  if (wpos.length) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#3c8fe6'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#8fd6ff'; g.lineWidth = 3; g.lineCap = 'round';
    for (let i = 0; i < 14; i++) { const x = rnd() * 128, y = rnd() * 128, l = 10 + rnd() * 18; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + l / 2, y - 4, x + l, y); g.stroke(); }
    waterTex = new THREE.CanvasTexture(c);
    waterTex.colorSpace = THREE.SRGBColorSpace;
    waterTex.wrapS = waterTex.wrapT = THREE.RepeatWrapping;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3));
    const uv: number[] = [];
    for (let k = 0; k < wpos.length; k += 3) uv.push(wpos[k] / 14, wpos[k + 2] / 14);
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    const wm = new THREE.MeshToonMaterial({ color: 0xffffff, map: waterTex, transparent: true, opacity: 0.88 });
    const mesh = new THREE.Mesh(geo, wm);
    mesh.renderOrder = 1;
    mesh.name = 'water';
    group.add(mesh);
  }
  void cylinderBetween;
  return {
    group, trees: trees.length,
    update(dt) { if (waterTex) { waterTex.offset.x += dt * 0.02; waterTex.offset.y += dt * 0.012; } },
    setNight(k) { headMat.emissiveIntensity = k * 1.6; poolMat.opacity = k * 0.7; pools.visible = k > 0.02; },
  };
}
