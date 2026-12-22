import * as THREE from 'three';
import type { MapData } from '../geo/mapdata';
import { ringCentroid, pointInRing } from '../geo/geom';
import type { World, Updraft } from './collision';
import type { BuildingInfo } from './buildings';
import type { RoadIndex } from './props';
import type { Paint } from './paint';
import type { SpringPad } from './skatekit';
import { clamp, mulberry32 } from '../core/math';

// Updrafts: warm air rising off street vents, sunny squares and chimneys, drawn as ribbons swirling
// up. The glider climbs in one (skater.ts), so a flight can go from the pavement to a roof and on to
// the next. A vent at the foot puffs you up high enough to open it.

/** how fast the glider climbs in the middle of one (m/s) */
const CLIMB = 8;
const STRIPE = [0xff8a2e, 0xfffbe0], IRON = 0x3a2a4a;

export interface Updrafts {
  list: Updraft[];
  mesh: THREE.Mesh | null;
  update(dt: number): void;
}

/** `near`: roofs worth flying to, that updrafts should stand by */
export function buildUpdrafts(md: MapData, world: World, infos: BuildingInfo[], near: BuildingInfo[], roads: RoadIndex, pads: SpringPad[], P: Paint, detail: number, seed: number): Updrafts {
  const rnd = mulberry32(seed ^ 0x9d2af7), list: Updraft[] = [], half = md.half;
  const C = 80, grid = new Map<number, BuildingInfo[]>();
  for (const i of infos) { const k = Math.floor(i.cx / C) * 100003 + Math.floor(i.cz / C); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(i); }
  /** the roofs round a place: the highest within r */
  const above = (x: number, z: number, r: number) => {
    let t = -Infinity;
    for (let gx = Math.floor((x - r) / C); gx <= Math.floor((x + r) / C); gx++) for (let gz = Math.floor((z - r) / C); gz <= Math.floor((z + r) / C); gz++) for (const i of grid.get(gx * 100003 + gz) ?? []) if (Math.hypot(i.cx - x, i.cz - z) < r) t = Math.max(t, i.top);
    return t;
  };
  const apart = (x: number, z: number, d: number) => list.every((u) => Math.hypot(u.x - x, u.z - z) > d);
  /** room to circle: nothing taller than a kiosk within r, no wire across */
  const room = (x: number, z: number, r: number) => {
    const g = world.terrainAt(x, z);
    if (Math.abs(x) > half - r - 6 || Math.abs(z) > half - r - 6 || !isNaN(world.waterAt(x, z)) || world.groundAt(x, z) - g > 0.06) return false;
    for (const q of [0.35, 0.7, 1]) for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; if (world.groundAt(x + Math.cos(a) * r * q, z + Math.sin(a) * r * q) - g > (q < 0.5 ? 0.6 : 4.5)) return false; }
    for (const w of world.railGrid.query(x - r, z - r, x + r, z + r)) {
      if (Math.max(w.a.y, w.b.y) < g + 3.5) continue;
      const ex = w.b.x - w.a.x, ez = w.b.z - w.a.z, l2 = ex * ex + ez * ez, t = l2 ? clamp(((x - w.a.x) * ex + (z - w.a.z) * ez) / l2, 0, 1) : 0;
      if (Math.hypot(x - w.a.x - ex * t, z - w.a.z - ez * t) < r) return false;
    }
    return !pads.some((p) => Math.hypot(p.x - x, p.z - z) < 4);
  };
  const vent = (x: number, z: number, r: number) => {
    const g = world.terrainAt(x, z), t = above(x, z, 90);
    // to a little over the roofs around it, so you can glide down onto any of them
    list.push({ x, z, r, y0: g - 1, y1: clamp(t + 14, g + 34, g + 175), climb: CLIMB });
    // an iron grating in the ground, a striped kerb round it
    const n = 20, ring = (r0: number, r1: number, y: number, hex: (k: number) => number) => {
      for (let k = 0; k < n; k++) {
        const V = (a: number, q: number) => { const px = x + Math.cos(a) * q, pz = z + Math.sin(a) * q; return new THREE.Vector3(px, Math.max(world.terrainAt(px, pz), g - 0.3) + y, pz); }, a = (k / n) * Math.PI * 2, b = ((k + 1) / n) * Math.PI * 2;
        P.quad(V(b, r0), V(b, r1), V(a, r1), V(a, r0), hex(k));
      }
    };
    ring(0, 1.7, 0.07, () => IRON); ring(1.7, 2.1, 0.08, (k) => STRIPE[k % 2]);
    for (let k = -3; k <= 3; k++) { const w = Math.sqrt(1.55 * 1.55 - (k * 0.42) ** 2); P.box(w * 2, 0.05, 0.13, x, g + 0.1, z + k * 0.42, 0x9a90b0); }
    // a puff to get airborne (jump then opens the glider); it keeps the way you were going
    pads.push({ x, z, y: g + 0.1, yaw: 0, vy: 12.5, r: 1.9, base: g, cd: 0 });
  };

  // chimneys and cooling towers: over the top of them, for a glider that comes by
  for (const s of md.structures) {
    if (!(s.kind === 'chimney' || (s.kind === 'tower' && s.sub === 'cooling')) || list.length >= 5 || !apart(s.x, s.z, 90) || Math.abs(s.x) > half - 20 || Math.abs(s.z) > half - 20) continue;
    const g = world.terrainAt(s.x, s.z), top = world.groundAt(s.x, s.z);
    if (top - g < 15) continue;
    list.push({ x: s.x, z: s.z, r: 10, y0: top + 1, y1: top + 45, climb: CLIMB });
  }
  const cand: { x: number; z: number; s: number }[] = [];
  const add = (x: number, z: number, s: number) => {
    // by the roofs worth reaching first
    let d = 120; for (const i of near) d = Math.min(d, Math.hypot(i.cx - x, i.cz - z));
    cand.push({ x, z, s: s + (120 - d) / 60 + rnd() * 0.8 });
  };
  for (const a of md.areas) {
    if (a.kind !== 'plaza' && a.kind !== 'parking' && a.kind !== 'park' && a.kind !== 'school' && a.kind !== 'grass') continue;
    const [x, z] = ringCentroid(a.outer);
    if (pointInRing(x, z, a.outer)) add(x, z, a.kind === 'plaza' ? 1.1 : a.kind === 'parking' ? 0.8 : 0.4);
  }
  // wide streets and their corners, where the steam comes up
  for (const r of md.roads) {
    if (r.cls === 'steps') continue;
    const n = r.pts.length / 2;
    for (const k of [0, n >> 1]) { const x = r.pts[k * 2], z = r.pts[k * 2 + 1]; if (Math.abs(x) < half && Math.abs(z) < half) add(x, z, r.car ? 0.3 : 0.6); }
  }
  // (open country has its thermals too)
  if (cand.length < 40) for (let k = 0; k < 40; k++) add((rnd() - 0.5) * (md.half * 2 - 60), (rnd() - 0.5) * (md.half * 2 - 60), 0);
  cand.sort((p, q) => q.s - p.s);
  const want = Math.round(18 * detail);
  for (const [r, d] of [[11, 170], [8.5, 150]]) for (const c of cand) {
    if (list.length >= want) break;
    if (apart(c.x, c.z, d) && room(c.x, c.z, r)) vent(c.x, c.z, r);
  }
  world.updrafts = list;
  if (!list.length) return { list, mesh: null, update() {} };

  // ---- the ribbons: three to a column, all in one mesh, the dashes on them running upward
  const pos: number[] = [], rib: number[] = [], idx: number[] = [];
  for (const u of list) for (let k = 0; k < 3; k++) {
    const H = u.y1 - u.y0, pitch = 26, turns = H / pitch, n = Math.ceil(turns * 14), ph = (k / 3) * Math.PI * 2 + u.x, jit = rnd() * 20;
    let along = jit, px = 0, pz = 0, py = 0;
    for (let i = 0; i <= n; i++) {
      const f = i / n, a = ph + f * turns * Math.PI * 2, q = u.r * (0.42 + 0.34 * f) * (0.55 + 0.45 * Math.min(1, f * 6)), x = u.x + Math.cos(a) * q, z = u.z + Math.sin(a) * q, y = u.y0 + H * f;
      if (i) along += Math.hypot(x - px, y - py, z - pz);
      px = x; py = y; pz = z;
      const b = pos.length / 3;
      for (const s of [-1, 1]) { pos.push(x, y + s * 0.95, z); rib.push(along, s, f); }
      if (i) idx.push(b - 2, b - 1, b, b - 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aRib', new THREE.Float32BufferAttribute(rib, 3));
  g.setIndex(idx); g.computeBoundingSphere();
  const time = { value: 0 }, mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uRibT = time;
    s.vertexShader = 'attribute vec3 aRib;\nvarying vec3 vRib;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRib = aRib;');
    s.fragmentShader = 'varying vec3 vRib;\nuniform float uRibT;\n' + s.fragmentShader.replace('#include <map_fragment>', `
      float f = fract(vRib.x / 24.0 - uRibT * 0.42);
      // each dash a brush stroke: thin tail, fat body, quick point
      float w = smoothstep(0.0, 0.5, f) * smoothstep(0.82, 0.62, f);
      if (abs(vRib.y) > w) discard;
      diffuseColor.rgb = mix(mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.68, 0.2), smoothstep(0.0, 0.3, vRib.z)), vec3(1.0, 0.98, 0.86), abs(vRib.y) < w * 0.45 ? 0.85 : 0.0);
      diffuseColor.a = 0.82 * smoothstep(1.0, 0.8, vRib.z);`);
  };
  mat.customProgramCacheKey = () => 'updraft';
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'updrafts'; mesh.renderOrder = 3;
  return { list, mesh, update(dt) { time.value = (time.value + dt) % 1000; } };
}
