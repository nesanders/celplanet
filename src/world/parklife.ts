import * as THREE from 'three';
import type { MapData, Road } from '../geo/mapdata';
import { pointInRing, ringArea } from '../geo/geom';
import { World, Rail, Oriented } from './collision';
import { openGround, type RoadIndex } from './props';
import { Paint } from './paint';
import { planCoasters, buildTracks, Trains, type Track } from './coasters';
import { buildRides, type Rides } from './rides';
import type { SpringPad } from './skatekit';
import { toon, FLOOD } from '../render/toon';
import { mulberry32 } from '../core/math';

// Everything that makes an amusement park one: coasters, rides, and round them the gates with the
// park's name, stalls, balloons, strings of flags, queue rails, and coloured bulbs after dark.
// A square without any of it on the map comes back empty at once.

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const PAL = [0xff4f6a, 0x2fb4ee, 0xffc628, 0x8a5ae8, 0x3ac87a, 0xff8a34, 0xff7ac0, 0x24c8bc];
const CREAM = 0xfff6e0, WOOD = 0xb87a4a;

export interface Parks {
  group: THREE.Group;
  /** seen from afar (tracks, wheels), and small things only worth drawing up close */
  big: THREE.Group; small: THREE.Group;
  tracks: Track[]; trains: Trains | null; rides: Rides | null;
  movers: THREE.Object3D[];
  counts: Record<string, number>;
  update(dt: number, t: number, who: THREE.Vector3 | null, far: number): void;
  setNight(k: number): void;
}

export function buildParks(md: MapData, world: World, roads: RoadIndex, pads: SpringPad[], seed: number): Parks {
  const group = new THREE.Group(), big = new THREE.Group(), small = new THREE.Group(), lights = new THREE.Group();
  group.name = 'parks'; big.name = 'parks far'; small.name = 'parks near'; lights.name = 'park bulbs';
  const none: Parks = { group, big, small, tracks: [], trains: null, rides: null, movers: [], counts: {}, update() {}, setNight() {} };
  if (!md.parks.length && !md.coasters.length && !md.rides.length && !md.slides.length) return none;
  const counts: Record<string, number> = {};
  const count = (k: string, n = 1) => { counts[k] = (counts[k] ?? 0) + n; };
  const mat = toon(0xffffff, { vertexColors: true, thin: true }), glow = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1.7, 1.6, 1.5) });
  // (marked for the line pass like the rest: a line round every bulb would put most of them out)
  glow.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.a = 0.5;'); };
  glow.customProgramCacheKey = () => 'bulb';
  const pools: [number, number, number][] = [];
  // (a cell a few buildings wide: what's behind you isn't drawn)
  const P = new Paint(200), D = new Paint(130), L = new Paint(260), rnd = mulberry32(seed ^ 0x9a2c);

  const tracks = planCoasters(md, world, roads, seed);
  const ground = buildTracks(tracks, world, roads, P, D, L, pads);
  if (tracks.length) { counts.coasters = tracks.filter((t) => t.hid.includes(0)).length; counts['coaster rails'] = ground; }
  const trains = new Trains(tracks, mat);
  if (trains.mesh) group.add(trains.mesh);
  const rides = buildRides(md, world, roads, P, D, L, mat, seed);
  group.add(rides.group);
  Object.assign(counts, rides.counts);

  const signs = dress();
  for (const m of P.build(mat)) big.add(m);
  for (const m of D.build(mat, true)) small.add(m);
  for (const m of L.build(glow)) lights.add(m);
  for (const s of signs) big.add(s);
  if (pools.length) lights.add(lightPools());
  lights.visible = false;
  group.add(big, small, lights);
  counts['park triangles'] = P.tris + D.tris + L.tris;
  return {
    group, big, small, tracks, trains, rides, counts,
    movers: [...rides.movers, ...(trains.mesh ? [trains.mesh] : [])],
    update(dt, t, who, far) { trains.update(dt, who, far); rides.update(dt, t, who, far); },
    setNight(k) { lights.visible = k > 0.35; FLOOD.value = k * 0.42; },
  };

  function dress(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    const inPark = (x: number, z: number) => md.parks.find((p) => pointInRing(x, z, p.outer) && !p.holes.some((h) => pointInRing(x, z, h)));
    /** nothing overhead or underfoot for r metres */
    const free = (x: number, z: number, r: number) => {
      if (Math.abs(x) > md.half - 8 || Math.abs(z) > md.half - 8) return false;
      const t = world.terrainAt(x, z);
      for (let k = 0; k < 9; k++) {
        const a = (k / 8) * Math.PI * 2, d = k === 8 ? 0 : r, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, g = world.terrainAt(px, pz);
        if (Math.abs(g - t) > 0.5 || !isNaN(world.waterAt(px, pz)) || world.groundAt(px, pz, g + 9) - g > 0.06) return false;
      }
      return true;
    };
    const taken: [number, number, number][] = rides.sites.map((s) => [s.x, s.z, s.r + 2]);
    const clash = (x: number, z: number, r: number) => taken.some(([a, b, q]) => (a - x) ** 2 + (b - z) ** 2 < (q + r) ** 2);

    // ---- gates: where a walk crosses into the park ----
    const walks = md.roads.filter((r) => !r.car && !r.bridge && r.pts.length >= 4);
    for (const park of md.parks) {
      if (Math.abs(ringArea(park.outer)) < 9000) continue;
      const cross: { x: number; z: number; dx: number; dz: number; road: Road; score: number }[] = [];
      for (const r of walks) for (let k = 0; k + 3 < r.pts.length; k += 2) {
        const ax = r.pts[k], az = r.pts[k + 1], bx = r.pts[k + 2], bz = r.pts[k + 3];
        const a = pointInRing(ax, az, park.outer), b = pointInRing(bx, bz, park.outer);
        if (a === b) continue;
        let lo = 0, hi = 1;
        for (let e = 0; e < 14; e++) { const m = (lo + hi) / 2; if (pointInRing(ax + (bx - ax) * m, az + (bz - az) * m, park.outer) === a) lo = m; else hi = m; }
        const l = Math.hypot(bx - ax, bz - az) || 1, s = a ? -1 : 1; // pointing in
        // the widest walk, and the one most others join: the front gate
        let busy = 0; const x = ax + (bx - ax) * lo, z = az + (bz - az) * lo;
        for (const q of walks) if (Math.hypot(q.pts[0] - x, q.pts[1] - z) < 50 || Math.hypot(q.pts[q.pts.length - 2] - x, q.pts[q.pts.length - 1] - z) < 50) busy++;
        cross.push({ x, z, dx: (bx - ax) / l * s, dz: (bz - az) / l * s, road: r, score: r.width * 3 + Math.min(busy, 12) });
      }
      cross.sort((a, b) => b.score - a.score);
      const made: { x: number; z: number }[] = [];
      for (const c of cross) {
        if (made.length >= 3) break;
        if (made.some((m) => Math.hypot(m.x - c.x, m.z - c.z) < 140)) continue;
        // a few steps in or out until both towers have room
        const half = Math.max(3.4, Math.min(8, c.road.width / 2 + 1.8)), nx = -c.dz, nz = c.dx;
        for (const e of [0, 4, -4, 8, -8, 13, -13]) {
          const x = c.x + c.dx * e, z = c.z + c.dz * e;
          if (![-1, 1].every((s) => free(x + nx * s * half, z + nz * s * half, 1.5) && roads.clearance(x + nx * s * half, z + nz * s * half, true) > 1.6)) continue;
          gate(x, z, c.dx, c.dz, half, park.name, PAL[(made.length * 3 + (seed & 3)) % 8], PAL[(made.length * 3 + 2 + (seed & 3)) % 8], out);
          made.push({ x, z }); pools.push([x, z, 11]); taken.push([x, z, half + 3]);
          break;
        }
      }
    }

    // ---- along the walks: stalls, balloon sellers, strings of flags ----
    let stalls = 0, bunches = 0, strings = 0;
    for (const r of walks) {
      let d = 6 + rnd() * 18;
      for (let k = 0; k + 3 < r.pts.length; k += 2) {
        const ax = r.pts[k], az = r.pts[k + 1], dx = r.pts[k + 2] - ax, dz = r.pts[k + 3] - az, l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
        for (; d < l; d += 15 + rnd() * 10) {
          const x = ax + ux * d, z = az + uz * d;
          if (!inPark(x, z)) continue;
          const q = rnd(), side = rnd() < 0.5 ? -1 : 1, off = r.width / 2;
          const near = (o: number): [number, number] => [x - uz * side * o, z + ux * side * o];
          if (q < 0.34 && stalls < 70) {
            const [sx, sz] = near(off + 1.7);
            if (free(sx, sz, 1.9) && !clash(sx, sz, 5) && roads.clearance(sx, sz) > 0.9) { stall(sx, sz, Math.atan2(uz * side, -ux * side) + Math.PI / 2, stalls++); taken.push([sx, sz, 3]); pools.push([sx, sz, 5]); }
          } else if (q < 0.56 && bunches < 50) {
            const [sx, sz] = near(off + 0.8);
            if (free(sx, sz, 0.8) && !clash(sx, sz, 3)) { balloons(sx, sz); bunches++; taken.push([sx, sz, 1.5]); }
          } else if (strings < 90) {
            // post to post over the walk, and on to the next pair
            const o = off + 0.7, a = V(x - uz * o, 0, z + ux * o), b = V(x + uz * o, 0, z - ux * o);
            if (o < 9 && [a, b].every((p) => free(p.x, p.z, 0.5) && !clash(p.x, p.z, 1) && roads.clearance(p.x, p.z) > 0.25)) {
              for (const p of [a, b]) { p.y = world.terrainAt(p.x, p.z) + 4.6; post(p); taken.push([p.x, p.z, 0.6]); }
              flags(a, b); strings++; pools.push([x, z, 7]);
            }
          }
        }
        d -= l;
      }
    }
    for (const s of rides.sites) pools.push([s.x, s.z, s.r + 7]);
    // ---- queues: zigzag rails beside the rides and stations ----
    let queues = 0;
    const doors = rides.sites.map((s) => ({ x: s.x, z: s.z, r: s.r }));
    for (const t of tracks) { const k = t.station.indexOf(1); if (k >= 0) doors.push({ x: t.pos[k].x, z: t.pos[k].z, r: 5 }); }
    for (const s of doors) for (let e = 0; e < 8 && queues < 40; e++) {
      const a = (e / 8) * Math.PI * 2 + 0.3, x = s.x + Math.cos(a) * (s.r + 5.5), z = s.z + Math.sin(a) * (s.r + 5.5);
      if (!free(x, z, 4.2) || roads.clearance(x, z) < 3.2 || clash(x, z, 3)) continue;
      const c = Math.cos(a), q = Math.sin(a), at = (u: number, v: number) => { const px = x + c * v - q * u, pz = z + q * v + c * u; return V(px, world.terrainAt(px, pz) + 0.85, pz); };
      for (let row = -1; row <= 1; row++) {
        const A = at(-3.2 + (row === 0 ? 1.4 : 0), row * 1.7), B = at(3.2 - (row === 0 ? 0 : 1.4), row * 1.7);
        D.bar(A, B, 0.055, 0xffd04a, 4);
        for (const f of [0, 0.5, 1]) { const p = A.clone().lerp(B, f); D.bar(V(p.x, p.y - 0.9, p.z), p, 0.045, 0xe8e4f4, 4); }
        world.addRail(new Rail(A, B, 'queue rail', 'rail'));
      }
      taken.push([x, z, 4]); queues++; break;
    }
    if (stalls) count('stalls', stalls);
    if (bunches) count('balloons', bunches);
    if (strings) count('flag strings', strings);
    if (queues) count('queues', queues);
    return out;
  }

  /** warm light on the ground under the strings, stalls and gates */
  function lightPools() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d')!, q = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    q.addColorStop(0, 'rgba(255,214,150,0.85)'); q.addColorStop(0.55, 'rgba(255,190,130,0.5)'); q.addColorStop(0.6, 'rgba(255,160,140,0.22)'); q.addColorStop(1, 'rgba(255,140,150,0)');
    g.fillStyle = q; g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), pools.length);
    const M = new THREE.Matrix4(), n = V(0, 1, 0), up = V(0, 1, 0), Q = new THREE.Quaternion();
    pools.forEach(([x, z, r], i) => mesh.setMatrixAt(i, M.compose(V(x, world.terrainAt(x, z) + 0.07, z), Q.setFromUnitVectors(up, world.normalAt(x, z, n, world.terrainAt(x, z) + 0.3)), V(r, 1, r))));
    mesh.name = 'park light pools';
    mesh.computeBoundingSphere();
    return mesh;
  }

  function post(p: THREE.Vector3) {
    const g = p.y - 4.6;
    D.bar(V(p.x, g - 0.2, p.z), V(p.x, p.y + 0.15, p.z), 0.07, CREAM, 5);
    D.geo(new THREE.OctahedronGeometry(0.17), 0xffd04a, new THREE.Matrix4().setPosition(p.x, p.y + 0.3, p.z));
    world.add(new Oriented(p.x, p.z, 0, g, -0.1, 0.1, -0.1, 0.1, () => 3, 'post'));
  }

  function flags(a: THREE.Vector3, b: THREE.Vector3) {
    const l = a.distanceTo(b), n = Math.max(4, Math.round(l / 0.75)), sag = Math.min(0.9, l * 0.07), ux = (b.x - a.x) / l, uz = (b.z - a.z) / l;
    const at = (f: number) => { const p = a.clone().lerp(b, f); p.y -= sag * 4 * f * (1 - f); return p; };
    for (let k = 0; k < n; k++) {
      const p = at(k / n), q = at((k + 1) / n), m = at((k + 0.5) / n);
      D.bar(p, q, 0.02, CREAM, 3);
      const e = 0.27, A = V(m.x - ux * e, m.y, m.z - uz * e), B = V(m.x + ux * e, m.y, m.z + uz * e), C = V(m.x, m.y - 0.6, m.z), hex = PAL[k % 8];
      D.tri(A, B, C, hex); D.tri(B, A, C, hex);
      if (k % 2) L.geo(new THREE.OctahedronGeometry(0.17), [0xffe08a, 0xff8ab8, 0x8ae4ff][k % 3], new THREE.Matrix4().setPosition(q.x, q.y - 0.05, q.z));
    }
    // (tight enough to grind)
    const m = at(0.5); world.addRail(new Rail(a.clone(), m, 'bunting', 'wire')); world.addRail(new Rail(m.clone(), b.clone(), 'bunting', 'wire'));
  }

  /** a cart: two wheels, a counter, an awning and whatever it sells, large, on top */
  function stall(x: number, z: number, yaw: number, k: number) {
    const g = world.terrainAt(x, z), M = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, g, z), hex = PAL[(k * 3 + 1) % 8], alt = CREAM;
    const box = (w: number, h: number, d: number, px: number, py: number, pz: number, c: number) => D.geo(new THREE.BoxGeometry(w, h, d).translate(px, py, pz), c, M);
    const T = (px: number, py: number, pz: number) => V(px, py, pz).applyMatrix4(M);
    box(2.4, 0.85, 1.2, 0, 0.72, 0, hex); box(2.6, 0.1, 1.4, 0, 1.18, 0, alt); box(2.42, 0.22, 1.22, 0, 0.62, 0, alt);
    for (const s of [-1, 1]) { D.geo(new THREE.CylinderGeometry(0.42, 0.42, 0.1, 10).rotateX(Math.PI / 2).translate(-0.6, 0.42, s * 0.66), WOOD, M); box(0.1, 0.35, 0.1, 0.9, 0.17, s * 0.5, WOOD); }
    for (const a of [-1.15, 1.15]) for (const b of [-0.55, 0.55]) box(0.07, 1.4, 0.07, a, 1.9, b, alt);
    const n = 6;
    for (let e = 0; e < n; e++) {
      const u0 = -1.4 + (e / n) * 2.8, u1 = u0 + 2.8 / n, c = e % 2 ? alt : hex;
      for (const s of [-1, 1]) {
        const A = T(u0, 2.95, 0), B = T(u1, 2.95, 0), C = T(u1, 2.5, s * 1.0), E = T(u0, 2.5, s * 1.0), F = T(u0, 2.28, s * 1.0), G = T(u1, 2.28, s * 1.0);
        D.quad(A, B, C, E, c); D.quad(E, C, B, A, c); D.quad(E, C, G, F, c); D.quad(F, G, C, E, c);
      }
    }
    const what = k % 4;
    if (what === 0) { box(0.7, 0.9, 0.7, 0, 3.4, 0, 0xff4f5a); box(0.72, 0.9, 0.2, 0, 3.4, 0, alt); for (let e = 0; e < 7; e++) D.geo(new THREE.IcosahedronGeometry(0.22, 0).translate(Math.cos(e * 2.4) * 0.27, 3.95 + (e % 3) * 0.1, Math.sin(e * 2.4) * 0.27), 0xfff0b0, M); }
    else if (what === 1) { D.geo(new THREE.ConeGeometry(0.42, 1.1, 8).rotateX(Math.PI).translate(0, 3.5, 0), 0xe0a050, M); D.geo(new THREE.SphereGeometry(0.46, 8, 6).translate(0, 4.15, 0), 0xffb0d0, M); D.geo(new THREE.SphereGeometry(0.36, 8, 6).translate(0, 4.7, 0), CREAM, M); }
    else if (what === 2) { D.geo(new THREE.CylinderGeometry(0.4, 0.3, 1.1, 8).translate(0, 3.5, 0), 0x35b8e8, M); D.geo(new THREE.CylinderGeometry(0.44, 0.44, 0.1, 8).translate(0, 4.08, 0), alt, M); D.geo(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 5).rotateZ(-0.25).translate(0.15, 4.4, 0), 0xff4f5a, M); }
    else { D.geo(new THREE.TorusGeometry(0.45, 0.19, 6, 12).translate(0, 3.65, 0), 0xffa0c8, M); }
    for (let e = 0; e < 5; e++) { const p = T(-1.2 + e * 0.6, 2.22, 1.0); L.geo(new THREE.OctahedronGeometry(0.17), [0xffe08a, 0xff8ab8, 0x8ae4ff][e % 3], new THREE.Matrix4().setPosition(p)); }
    world.add(new Oriented(x, z, -yaw, g, -1.3, 1.3, -0.7, 0.7, () => 1.23, 'stall'));
    world.addRail(new Rail(T(-1.3, 1.25, 0.7), T(1.3, 1.25, 0.7), 'stall counter', 'coping'));
    // (the awning holds you if you come down on it; the posts under it stop you)
    for (const a of [-1.15, 1.15]) for (const b of [-0.55, 0.55]) { const q = T(a, 0, b); world.add(new Oriented(q.x, q.z, -yaw, g, -0.08, 0.08, -0.08, 0.08, () => 2.6, 'stall')); }
    const top = new Oriented(x, z, -yaw, g, -1.4, 1.4, -1, 1, (_, v) => 2.95 - 0.45 * Math.abs(v), 'awning', false, true); top.from = g + 2; world.add(top);
  }

  function balloons(x: number, z: number) {
    const g = world.terrainAt(x, z), n = 7 + Math.floor(rnd() * 4), tie = V(x, g + 1.5, z);
    D.geo(new THREE.CylinderGeometry(0.3, 0.38, 0.5, 8), 0x8a5ae8, new THREE.Matrix4().setPosition(x, g + 0.25, z)); D.bar(V(x, g, z), tie, 0.04, CREAM, 4);
    for (let k = 0; k < n; k++) {
      const a = k * 2.4, d = 0.32 * Math.sqrt(k + 0.4), p = V(x + Math.cos(a) * d, g + 3.4 + (k % 4) * 0.36, z + Math.sin(a) * d);
      D.geo(new THREE.SphereGeometry(0.33, 7, 6).scale(1, 1.2, 1), PAL[k % 8], new THREE.Matrix4().setPosition(p)); D.bar(tie, V(p.x, p.y - 0.36, p.z), 0.012, CREAM, 3);
    }
    world.add(new Oriented(x, z, 0, g, -0.35, 0.35, -0.35, 0.35, (u, v) => (Math.abs(u) < 0.1 && Math.abs(v) < 0.1 ? 1.5 : 0.5), 'balloon stand'));
  }

  /** two towers with pointed caps and an arch between, the park's name on it */
  function gate(x: number, z: number, dx: number, dz: number, half: number, name: string | undefined, c0: number, c1: number, out: THREE.Object3D[]) {
    const nx = -dz, nz = dx, yaw = Math.atan2(-nz, nx), g = Math.max(world.terrainAt(x, z), world.terrainAt(x + nx * half, z + nz * half), world.terrainAt(x - nx * half, z - nz * half)), H = 6.4;
    for (const s of [-1, 1]) {
      const px = x + nx * s * half, pz = z + nz * s * half, b = world.terrainAt(px, pz);
      P.box(2, 0.7, 2, px, b + 0.3, pz, 0xd8cce8, yaw); P.geo(new THREE.CylinderGeometry(0.8, 0.9, H + 1, 10), CREAM, new THREE.Matrix4().setPosition(px, b + (H + 1) / 2, pz));
      for (const y of [1.6, 3.2, 4.8]) P.geo(new THREE.CylinderGeometry(0.88, 0.92, 0.4, 10), c0, new THREE.Matrix4().setPosition(px, b + y, pz));
      P.geo(new THREE.CylinderGeometry(1.15, 0.9, 0.5, 10), c1, new THREE.Matrix4().setPosition(px, b + H + 1.2, pz)); P.geo(new THREE.ConeGeometry(1.35, 2.6, 10), c0, new THREE.Matrix4().setPosition(px, b + H + 2.7, pz)); P.geo(new THREE.SphereGeometry(0.24, 8, 6), 0xffd04a, new THREE.Matrix4().setPosition(px, b + H + 4.1, pz));
      P.bar(V(px, b + H + 4.1, pz), V(px, b + H + 5.6, pz), 0.05, CREAM, 4);
      const f = V(px, b + H + 5.5, pz), q = V(px, b + H + 4.8, pz), e = V(px + dx * 1.3 + nx * 0.2, b + H + 5.15, pz + dz * 1.3 + nz * 0.2); P.tri(f, q, e, c1); P.tri(q, f, e, c1);
      world.add(new Oriented(px, pz, -yaw, b, -0.95, 0.95, -0.95, 0.95, () => H + 1.4, 'park gate'));
      for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; L.geo(new THREE.OctahedronGeometry(0.22), 0xffe08a, new THREE.Matrix4().setPosition(px + Math.cos(a) * 1.2, b + H + 1.2, pz + Math.sin(a) * 1.2)); }
    }
    // the arch: a board curving up between them
    const n = 10, w = half - 0.7, y0 = g + H - 1.3, at = (f: number, top: number) => { const u = f * 2 - 1; return { u: u * w, y: y0 + (1 - u * u) * half * 0.22 + top }; };
    for (let k = 0; k < n; k++) for (const s of [-1, 1]) {
      const a = at(k / n, 0), b = at((k + 1) / n, 0), q = (p: { u: number; y: number }, up: number) => V(x + nx * p.u + dx * s * 0.25, p.y + up, z + nz * p.u + dz * s * 0.25);
      const A = q(a, 0), B = q(b, 0), C = q(b, 1.7), E = q(a, 1.7);
      if (s < 0) { P.quad(E, C, B, A, c1); P.quad(q(a, 1.7), V(E.x + dx * 0.5, E.y, E.z + dz * 0.5), V(C.x + dx * 0.5, C.y, C.z + dz * 0.5), q(b, 1.7), c0); P.quad(B, V(B.x + dx * 0.5, B.y, B.z + dz * 0.5), V(A.x + dx * 0.5, A.y, A.z + dz * 0.5), A, c0); } else P.quad(A, B, C, E, c1);
      if (s > 0) L.geo(new THREE.OctahedronGeometry(0.22), [0xffe08a, 0xff8ab8, 0x8ae4ff][k % 3], new THREE.Matrix4().setPosition((E.x + C.x) / 2 - dx * 0.25, (E.y + C.y) / 2 + 0.15, (E.z + C.z) / 2 - dz * 0.25));
    }
    for (let k = 0; k < n; k++) { const a = at(k / n, 1.75), b = at((k + 1) / n, 1.75); world.addRail(new Rail(V(x + nx * a.u, a.y, z + nz * a.u), V(x + nx * b.u, b.y, z + nz * b.u), 'park gate', 'coping')); }
    count('park gates');
    const text = (name ?? 'FUN PARK').toUpperCase();
    const c = document.createElement('canvas'); c.width = 1024; c.height = 256;
    const G = c.getContext('2d')!, hexs = (h: number) => '#' + h.toString(16).padStart(6, '0');
    G.fillStyle = hexs(c1); G.fillRect(0, 0, 1024, 256);
    G.textAlign = 'center'; G.textBaseline = 'alphabetic'; G.lineJoin = 'round';
    // a long name goes on two lines, broken at the space nearest its middle
    const cut = text.length > 13 ? [...text].reduce((b, ch, k) => (ch === ' ' && Math.abs(k - text.length / 2) < Math.abs(b - text.length / 2) ? k : b), -99) : -99;
    const rows = cut > 0 ? [text.slice(0, cut), text.slice(cut + 1)] : [text];
    let px = rows.length > 1 ? 124 : 190; const face = '"Bungee", "Impact", sans-serif';
    do { G.font = `900 ${px}px ${face}`; px -= 5; } while (Math.max(...rows.map((r) => G.measureText(r).width)) > 940 && px > 36);
    G.strokeStyle = '#2a1650'; G.lineWidth = px * 0.2; G.fillStyle = '#ffffff';
    rows.forEach((r, k) => { const y = 128 + px * 0.36 + (k - (rows.length - 1) / 2) * px * 1.04; G.strokeText(r, 512, y); G.fillText(r, 512, y); });
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const m = toon(0xffffff, { map: tex, detail: false });
    for (const s of [-1, 1]) {
      // laid along the curve of the board, readable from outside and in
      const seg = 10, pg = new THREE.PlaneGeometry(w * 1.86, 1.6, seg, 1), pos = pg.getAttribute('position');
      for (let i = 0; i < pos.count; i++) { const u = pos.getX(i) / w; pos.setY(i, pos.getY(i) + (1 - u * u) * half * 0.22); }
      const mesh = new THREE.Mesh(pg, m);
      mesh.position.set(x + dx * s * 0.29, y0 + 0.85, z + dz * s * 0.29);
      mesh.rotation.y = Math.atan2(dx * s, dz * s);
      out.push(mesh);
    }
  }
}
