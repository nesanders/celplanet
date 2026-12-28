import { localeAt } from '../geo/locale';
import * as THREE from 'three';
import { nearOnly, type NearInstances } from '../render/nearinst';
import type { MapData, Railway, Road } from '../geo/mapdata';
import type { BuildingInfo } from './buildings';
import type { Elevation } from './bridges';
import { World, Oriented, Rail, qpProfile } from './collision';
import { Batcher } from './batcher';
import { toon } from '../render/toon';
import { graffitiPiece } from '../render/textures';
import { mulberry32 } from '../core/math';
import { pointInRing, bounds, offsetLine, ringCentroid } from '../geo/geom';
import { RoadIndex, openGround } from './props';
import { cylinderBetween } from './shapes';
import { PHYS } from '../config';
import { buildLines, type Lines } from './lines';

// The skate layer: real places get the street furniture a Jet Set crew would want. Stairs get
// handrails, sidewalks get guard rails, plazas and car parks become skate spots, long blank walls
// get quarter pipes, low roofs get bank ramps and spring pads, rooftops get kickers and wires
// strung across the street, and train tracks become pairs of very long rails.

export interface SpringPad {
  x: number; z: number; y: number; yaw: number; vy: number; r: number; /** height of the ground it stands on */ base: number; cd: number;
  /** exact horizontal launch speed (escape pads aim at a landing spot); otherwise at least 3 m/s */
  h?: number;
}

export interface SkateKit {
  group: THREE.Group;
  pads: SpringPad[];
  counts: Record<string, number>;
  /** good places to start: skate spots */
  spots: THREE.Vector3[];
  /** the train tracks as laid: x, z, y of the middle of each, down on the sleepers */
  tracks: { rw: Railway; P: number[] }[];
  /** linked runs over the roofs (lines.ts): their gaps are scored as you hit them */
  lines: Lines;
  /** draw the pads, once every builder that adds some is done */
  showPads(): void;
  update(dt: number, t: number): void;
}

type Prof = (u: number) => number;

/** surface strip + side caps + back face for a ramp profile in its local frame (u along the climb, v across) */
function rampGeo(prof: Prof, len: number, v0: number, v1: number, segs: number, back = true) {
  const pos: number[] = [], uv: number[] = [];
  const cap: number[] = [];
  for (let i = 0; i < segs; i++) {
    const ua = (i / segs) * len, ub = ((i + 1) / segs) * len;
    const ya = prof(ua), yb = prof(ub);
    // surface (two tris), normal up/back
    pos.push(ua, ya, v1, ub, yb, v1, ua, ya, v0, ub, yb, v1, ub, yb, v0, ua, ya, v0);
    uv.push(1, i / segs, 1, (i + 1) / segs, 0, i / segs, 1, (i + 1) / segs, 0, (i + 1) / segs, 0, i / segs);
    // caps (fill under the profile)
    cap.push(ua, 0, v0, ua, ya, v0, ub, yb, v0, ua, 0, v0, ub, yb, v0, ub, 0, v0);
    cap.push(ua, 0, v1, ub, yb, v1, ua, ya, v1, ua, 0, v1, ub, 0, v1, ub, yb, v1);
  }
  if (back) {
    const h = prof(len);
    cap.push(len, 0, v0, len, h, v0, len, h, v1, len, 0, v0, len, h, v1, len, 0, v1);
  }
  const s = new THREE.BufferGeometry();
  s.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  s.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  s.computeVertexNormals();
  const c = new THREE.BufferGeometry();
  c.setAttribute('position', new THREE.Float32BufferAttribute(cap, 3));
  c.computeVertexNormals();
  return { surface: s, caps: c };
}

/** what the ramps are painted: the panel, and the stripe across it */
const PANELS = [['#5a3ad0', '#7a5cf0'], ['#ff6a2a', '#ff8a3c'], ['#12a8a0', '#2cc8b8'], ['#e8306a', '#ff5a8a'], ['#2a6ae8', '#4a90ff'], ['#f2b81a', '#ffd34a']];

export function* buildSkateKit(md: MapData, world: World, infos: BuildingInfo[], el: Elevation, roads: RoadIndex, B: Batcher, detail: number): Generator<void, SkateKit> {
  const group = new THREE.Group();
  group.name = 'skatekit';
  const rnd = mulberry32(md.buildings.length * 7 + md.roads.length);
  const counts: Record<string, number> = {};
  const count = (k: string) => { counts[k] = (counts[k] ?? 0) + 1; };
  const spots: THREE.Vector3[] = [];
  const pads: SpringPad[] = [];

  // ---- materials
  // a couple of the kit's pieces carry a local word, when the locale has graffiti words of its own
  const local = localeAt(md.proj.lat0, md.proj.lon0).tags.slice(0, 2);
  const words = [...new Set(['CEL', 'PLANET', 'SKATE', ...local, 'FUNK', 'GO!', 'RIOT', 'WILD', ...md.label.toUpperCase().split(/[\s-]+/).filter((w) => /^[A-Z0-9!]{2,9}$/.test(w))])];
  const artMats = Array.from({ length: 6 }, (_, i) => {
    // (a flat panel, a broad stripe of another colour across it, and the piece on that)
    const c = document.createElement('canvas'), g = c.getContext('2d')!, [base, band] = PANELS[i];
    c.width = 512; c.height = 256; g.fillStyle = base; g.fillRect(0, 0, 512, 256);
    g.fillStyle = band; g.beginPath(); g.moveTo(90 + i * 20, 0); g.lineTo(270 + i * 20, 0); g.lineTo(190 + i * 20, 256); g.lineTo(10 + i * 20, 256); g.fill();
    g.drawImage(graffitiPiece(words[i % words.length], 900 + i * 13, 512, 256, i % 2 ? 'block' : 'tag'), 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return toon(0xffffff, { map: t, bands: 3 });
  });
  const rampBody = toon(0x7a5ad8, { bands: 3 });
  const capMat = toon(0x4a3a8a);
  const steel = toon(0xe8ecff);
  const railMat = toon(0xffd400);
  const railMat2 = toon(0xff2e88);
  const postMat = toon(0x3a2a6a);
  const boxMat = toon(0xf2eadf, { bands: 3 });
  const wireMat = toon(0x1ee3ff, { emissive: 0x1ee3ff, emissiveIntensity: 0.4 });

  // ---- placement bookkeeping
  const used: [number, number, number][] = [];
  const freeOf = (x: number, z: number, r: number) => used.every(([ux, uz, ur]) => Math.hypot(ux - x, uz - z) > ur + r);
  const claim = (x: number, z: number, r: number) => used.push([x, z, r]);
  const inSquare = (x: number, z: number, m = 4) => Math.abs(x) < md.half - m && Math.abs(z) < md.half - m;
  /** footprint of a ramp in its local frame is all open ground, off the roads */
  const clearRect = (cx: number, cz: number, ang: number, u0: number, u1: number, v0: number, v1: number, roadGap = 0.5) => {
    const c = Math.cos(ang), s = Math.sin(ang);
    for (let u = u0; u <= u1 + 1e-6; u += Math.max(0.8, (u1 - u0) / 5)) for (let v = v0; v <= v1 + 1e-6; v += Math.max(0.8, (v1 - v0) / 4)) {
      const x = cx + u * c - v * s, z = cz + u * s + v * c;
      if (!inSquare(x, z) || !openGround(world, x, z) || roads.clearance(x, z, true) < roadGap) return false;
    }
    return true;
  };
  const place = (geo: THREE.BufferGeometry, mat: THREE.Material, cx: number, cz: number, ang: number, base: number, outline = 0.03) =>
    B.add(geo, mat, new THREE.Matrix4().makeRotationY(-ang).setPosition(cx, base, cz), outline);

  const addRail = (a: THREE.Vector3, b: THREE.Vector3, name: string, mat = railMat, posts = true, kind: Rail['kind'] = 'rail') => {
    if (world.railHitsWall(a, b)) return; // never through a building
    world.addRail(new Rail(a, b, name, kind));
    B.add(cylinderBetween(a, b, 0.06, 8), mat, undefined, 0.02);
    if (!posts) return;
    const len = a.distanceTo(b), n = Math.max(1, Math.ceil(len / 3));
    for (let i = 0; i <= n; i++) {
      const p = new THREE.Vector3().lerpVectors(a, b, 0.03 + (i / n) * 0.94);
      const g = world.terrainAt(p.x, p.z);
      if (p.y - g < 0.15 || p.y - g > 3) continue;
      if (p.y - g > 1.2) world.add(new Oriented(p.x, p.z, 0, g, -0.07, 0.07, -0.07, 0.07, () => p.y - g - 0.3, 'rail post'));
      B.add(cylinderBetween(new THREE.Vector3(p.x, g, p.z), new THREE.Vector3(p.x, p.y - 0.04, p.z), 0.04, 5), postMat, undefined, 0.015);
    }
  };

  const addQP = (cx: number, cz: number, ang: number, width: number, H: number, R: number, deck: number, art: THREE.Material) => {
    const base = world.terrainAt(cx, cz);
    const q = qpProfile(R, H, deck);
    world.add(new Oriented(cx, cz, ang, base, 0, q.len, -width / 2, width / 2, (u) => q.f(u), 'qp', true));
    const { surface, caps } = rampGeo(q.f, q.dmax, -width / 2, width / 2, 18, false);
    place(surface, art, cx, cz, ang, base, 0);
    place(caps, rampBody, cx, cz, ang, base);
    if (deck > 0.05) place(new THREE.BoxGeometry(deck, H, width).translate(q.dmax + deck / 2, H / 2, 0), capMat, cx, cz, ang, base);
    const c = Math.cos(ang), s = Math.sin(ang);
    const lip = (v: number) => new THREE.Vector3(cx + q.dmax * c - v * s, base + H + 0.05, cz + q.dmax * s + v * c);
    const a = lip(-width / 2 + 0.4), b = lip(width / 2 - 0.4);
    world.addRail(new Rail(a, b, 'coping', 'coping'));
    B.add(cylinderBetween(a, b, 0.07, 8), steel, undefined, 0.02);
    count('quarter pipes');
  };
  const addKicker = (cx: number, cz: number, ang: number, width: number, H: number, len: number, art: THREE.Material, base = world.terrainAt(cx, cz)) => {
    const f = (u: number) => H * Math.pow(Math.max(0, u) / len, 1.6);
    world.add(new Oriented(cx, cz, ang, base, 0, len, -width / 2, width / 2, f, 'kicker'));
    const { surface, caps } = rampGeo(f, len, -width / 2, width / 2, 10);
    place(surface, art, cx, cz, ang, base, 0);
    place(caps, rampBody, cx, cz, ang, base);
    const c = Math.cos(ang), s = Math.sin(ang);
    B.add(cylinderBetween(new THREE.Vector3(cx + len * c + width / 2 * s, base + H, cz + len * s - width / 2 * c), new THREE.Vector3(cx + len * c - width / 2 * s, base + H, cz + len * s + width / 2 * c), 0.05), steel);
    count('kickers');
  };
  const addFunbox = (cx: number, cz: number, ang: number, hx: number, hz: number, sl: number, H: number) => {
    const base = world.terrainAt(cx, cz);
    const f = (u: number, v: number) => {
      const e = Math.max(Math.abs(u) - hx, Math.abs(v) - hz);
      return e <= 0 ? H : e < sl ? H * (1 - e / sl) : -Infinity;
    };
    world.add(new Oriented(cx, cz, ang, base, -hx - sl, hx + sl, -hz - sl, hz + sl, f, 'funbox'));
    const g = new THREE.BoxGeometry((hx + sl) * 2, H, (hz + sl) * 2);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setXYZ(i, Math.sign(p.getX(i)) * hx, H / 2, Math.sign(p.getZ(i)) * hz);
    g.computeVertexNormals();
    g.translate(0, H / 2, 0);
    place(g, rampBody, cx, cz, ang, base);
    place(new THREE.BoxGeometry(hx * 2, 0.02, hz * 2).translate(0, H + 0.01, 0), artMats[Math.floor(rnd() * artMats.length)], cx, cz, ang, base, 0);
    const c = Math.cos(ang), s = Math.sin(ang);
    const w = (u: number, v: number, y: number) => new THREE.Vector3(cx + u * c - v * s, base + y, cz + u * s + v * c);
    addRail(w(-hx + 0.2, 0, H + 0.2), w(hx - 0.2, 0, H + 0.2), 'funbox rail', railMat2, false);
    count('funboxes');
  };
  const padMats = [toon(0xff2e88, { emissive: 0xff2e88, emissiveIntensity: 0.35 }), toon(0xffd400, { emissive: 0xffd400, emissiveIntensity: 0.8 }), toon(0xffffff, { emissive: 0xffffff, emissiveIntensity: 0.6 }), toon(0x5cff6a, { emissive: 0x5cff6a, emissiveIntensity: 0.45 })];
  // one geometry for every pad (there can be hundreds of escape pads in a courtyard-dense city)
  const padGeo = { plate: new THREE.CylinderGeometry(1.1, 1.25, 0.25, 16), ring: new THREE.TorusGeometry(0.85, 0.08, 6, 20), arrow: new THREE.ConeGeometry(0.35, 0.6, 4) };
  const addPad = (px: number, pz: number, py: number, yaw: number, vy: number, h?: number) => {
     world.add(new Oriented(px, pz, 0, py, -1.1, 1.1, -1.1, 1.1, () => 0.22, 'pad'));
    pads.push({ x: px, z: pz, y: py + 0.22, yaw, vy, r: 1.25, base: py, cd: 0, h });
  };
  const addLedge = (cx: number, cz: number, ang: number, len: number, H = 0.5, wd = 0.7) => {
    const base = world.terrainAt(cx, cz);
    world.add(new Oriented(cx, cz, ang, base, -len / 2, len / 2, -wd / 2, wd / 2, () => H, 'ledge'));
    place(new THREE.BoxGeometry(len, H, wd).translate(0, H / 2, 0), boxMat, cx, cz, ang, base);
    const c = Math.cos(ang), s = Math.sin(ang);
    for (const v of [-wd / 2 + 0.05, wd / 2 - 0.05]) {
      const a = new THREE.Vector3(cx - len / 2 * c - v * s, base + H + 0.03, cz - len / 2 * s + v * c);
      const b = new THREE.Vector3(cx + len / 2 * c - v * s, base + H + 0.03, cz + len / 2 * s + v * c);
      world.addRail(new Rail(a, b, 'ledge', 'coping'));
    }
    B.add(cylinderBetween(new THREE.Vector3(cx - len / 2 * c, base + H, cz - len / 2 * s), new THREE.Vector3(cx + len / 2 * c, base + H, cz + len / 2 * s), 0.04), steel);
    count('ledges');
  };

  // ---- 1. handrails on every flight of steps (decks already have theirs)
  for (const r of md.roads) {
    yield;
    if (r.cls !== 'steps' || el.decks.has(r)) continue;
    const p = r.pts;
    for (const sgn of [1, -1]) {
      const line = offsetLine(p, sgn * (r.width / 2 - 0.15));
      for (let i = 0; i < line.length / 2 - 1; i++) {
        const a = new THREE.Vector3(line[i * 2], 0, line[i * 2 + 1]), b = new THREE.Vector3(line[i * 2 + 2], 0, line[i * 2 + 3]);
        if (a.distanceTo(b) < 1 || !inSquare(a.x, a.z, 1) || !inSquare(b.x, b.z, 1)) continue;
        a.y = world.terrainAt(a.x, a.z) + 0.85; b.y = world.terrainAt(b.x, b.z) + 0.85;
        addRail(a, b, 'stair rail', railMat, true);
      }
    }
    count('stair handrails');
  }

  // ---- 2. guard rails along sidewalks, on straight stretches
  for (const r of md.roads) {
    yield;
    if (!r.car || !r.sidewalk || el.decks.has(r) || r.width < 6) continue;
    const p = r.pts;
    for (let i = 0; i < p.length / 2 - 1; i++) {
      const ax = p[i * 2], az = p[i * 2 + 1], bx = p[i * 2 + 2], bz = p[i * 2 + 3];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 22 || rnd() > 0.35 * detail) continue;
      const dx = (bx - ax) / len, dz = (bz - az) / len;
      const sgn = rnd() < 0.5 ? 1 : -1;
      const off = (r.width / 2 + 0.45) * sgn;
      const L = Math.min(len - 10, 8 + rnd() * 14);
      const t0 = 5 + rnd() * (len - 10 - L);
      const a = new THREE.Vector3(ax + dx * t0 - dz * off, 0, az + dz * t0 + dx * off);
      const b = new THREE.Vector3(ax + dx * (t0 + L) - dz * off, 0, az + dz * (t0 + L) + dx * off);
      if (!inSquare(a.x, a.z) || !inSquare(b.x, b.z) || !openGround(world, a.x, a.z) || !openGround(world, b.x, b.z)) continue;
      if (!freeOf((a.x + b.x) / 2, (a.z + b.z) / 2, L / 2)) continue;
      a.y = world.terrainAt(a.x, a.z) + 0.8; b.y = world.terrainAt(b.x, b.z) + 0.8;
      claim((a.x + b.x) / 2, (a.z + b.z) / 2, L / 2);
      if (world.acrossDoorway(a.x, a.z, b.x, b.z)) continue; // (its place stays taken: nothing else goes there either)
      addRail(a, b, 'guard rail', railMat, true);
      count('guard rails');
    }
  }

  // ---- 3. skate spots in plazas, car parks, pedestrian streets and parks
  const openAreas = md.areas.filter((a) => a.kind === 'plaza' || a.kind === 'parking' || a.kind === 'park' || a.kind === 'school' || a.kind === 'pitch')
    .map((a) => ({ a, b: bounds(a.outer) }))
    .filter(({ b }) => (b.maxX - b.minX) * (b.maxZ - b.minZ) > 500)
    .sort((x, y) => (x.a.kind === 'plaza' ? -1 : 0) - (y.a.kind === 'plaza' ? -1 : 0));
  const spotAt = (x: number, z: number, ang: number) => {
    // a little cluster: funbox in the middle, kickers and a flat rail around it
    const R = 9;
    if (!freeOf(x, z, R) || !clearRect(x, z, ang, -R, R, -R * 0.7, R * 0.7, 1)) return false;
    claim(x, z, R);
    const c = Math.cos(ang), s = Math.sin(ang);
    const at = (u: number, v: number) => [x + u * c - v * s, z + u * s + v * c] as const;
    const kind = rnd();
    if (kind < 0.45) {
      addFunbox(x, z, ang, 2.2, 1.2, 1.6, 0.9);
      const [kx, kz] = at(-8, 0); addKicker(kx, kz, ang, 2.6, 1.1, 2.6, artMats[0]);
      const [jx, jz] = at(8, 0); addKicker(jx, jz, ang + Math.PI, 2.6, 1.1, 2.6, artMats[1]);
    } else if (kind < 0.75) {
      const [lx, lz] = at(0, -3); addLedge(lx, lz, ang, 7);
      const [mx, mz] = at(0, 3);
      const g = world.terrainAt(mx, mz);
      addRail(new THREE.Vector3(mx - 4.5 * c, g + 0.65, mz - 4.5 * s), new THREE.Vector3(mx + 4.5 * c, g + 0.65, mz + 4.5 * s), 'flat rail', railMat2);
      count('flat rails');
      const [kx, kz] = at(-9, 3); addKicker(kx, kz, ang, 2.2, 0.8, 2.2, artMats[2]);
    } else {
      // mini bowl: two quarter pipes facing each other
      const [ax, az] = at(-7, 0); addQP(ax, az, ang + Math.PI, 7, 1.8, 2.4, 1.2, artMats[3]);
      const [bx, bz] = at(7, 0); addQP(bx, bz, ang, 7, 1.8, 2.4, 1.2, artMats[4]);
      const [lx, lz] = at(0, 0); addLedge(lx, lz, ang + Math.PI / 2, 4, 0.45);
    }
    spots.push(new THREE.Vector3(x, world.terrainAt(x, z), z));
    count('skate spots');
    return true;
  };
  let budget = Math.round(26 * detail);
  for (const { a, b } of openAreas) {
    yield;
    if (budget <= 0) break;
    for (let tries = 0; tries < 10; tries++) {
      const x = b.minX + rnd() * (b.maxX - b.minX), z = b.minZ + rnd() * (b.maxZ - b.minZ);
      if (!pointInRing(x, z, a.outer)) continue;
      if (spotAt(x, z, rnd() * Math.PI)) { budget--; break; }
    }
  }
  // pedestrian streets: ledges and rails down the middle
  for (const r of md.roads) {
    yield;
    if (r.cls !== 'pedestrian' || el.decks.has(r) || r.width < 5) continue;
    const p = r.pts;
    for (let i = 0; i < p.length / 2 - 1; i++) {
      const ax = p[i * 2], az = p[i * 2 + 1], bx = p[i * 2 + 2], bz = p[i * 2 + 3];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 16 || rnd() > 0.5) continue;
      const ang = Math.atan2(bz - az, bx - ax);
      const t = 0.3 + rnd() * 0.4, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      if (!freeOf(x, z, 5) || !openGround(world, x, z, 1)) continue;
      claim(x, z, 5);
      if (rnd() < 0.5) addLedge(x, z, ang, Math.min(10, len * 0.4), 0.5, 0.8);
      else { const g = world.terrainAt(x, z); addRail(new THREE.Vector3(x - Math.cos(ang) * 5, g + 0.7, z - Math.sin(ang) * 5), new THREE.Vector3(x + Math.cos(ang) * 5, g + 0.7, z + Math.sin(ang) * 5), 'flat rail', railMat2); count('flat rails'); }
    }
  }

  // ---- 3b. lines: chains of roofs linked by gaps, with a way up from the street and a rail back down
  const lines = yield* buildLines({
    md, world, infos, roads, B, rnd, detail, freeOf, claim, clearRect, addKicker, addPad, place,
    ramp: (prof, len, v0, v1) => rampGeo(prof, len, v0, v1, 4), art: artMats, rampBody, postMat, count,
  });

  // ---- 4. buildings: quarter pipes on long blank walls, bank ramps and spring pads up to roofs
  const wallBudget = { qp: Math.round(30 * detail), bank: Math.round(30 * detail), pad: Math.round(40 * detail) };
  // (not raised parts or canopies: there's open air under their walls)
  const order = infos.filter((i) => i.b.minHeight <= 1).sort(() => rnd() - 0.5);
  for (const info of order) {
    yield;
    const ring = info.b.outer, n = ring.length / 2;
    for (let e = 0; e < n; e++) {
      const f = (e + 1) % n;
      const ax = ring[e * 2], az = ring[e * 2 + 1], bx = ring[f * 2], bz = ring[f * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 9) continue;
      const dx = (bx - ax) / len, dz = (bz - az) / len;
      // outward normal
      let nx = -dz, nz = dx;
      if (pointInRing((ax + bx) / 2 + nx * 0.3, (az + bz) / 2 + nz * 0.3, ring)) { nx = -nx; nz = -nz; }
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const into = Math.atan2(-nz, -nx); // climb direction: toward the wall
      const h = info.height;
      const roll = rnd();
      if (h >= 2.6 && h <= 5.2 && wallBudget.bank > 0 && roll < 0.35) {
        // bank ramp straight up onto the roof
        const H = info.top - world.terrainAt(mx + nx * 2, mz + nz * 2) - 0.02;
        const L = H * 2.6, W = Math.min(len - 2, 4);
        const cx = mx + nx * (L + 0.02), cz = mz + nz * (L + 0.02);
        if (H < 2 || !freeOf(mx + nx * L / 2, mz + nz * L / 2, L / 2 + 1) || !clearRect(cx, cz, into, 0, L - 0.1, -W / 2, W / 2)) continue;
        const base = world.terrainAt(cx, cz);
        const prof = (u: number) => (H * Math.max(0, Math.min(1, u / L)));
        world.add(new Oriented(cx, cz, into, base, 0, L + 0.05, -W / 2, W / 2, prof, 'bank'));
        const { surface, caps } = rampGeo(prof, L, -W / 2, W / 2, 4);
        place(surface, artMats[Math.floor(rnd() * 6)], cx, cz, into, base, 0);
        place(caps, rampBody, cx, cz, into, base);
        claim(mx + nx * L / 2, mz + nz * L / 2, L / 2 + 1);
        wallBudget.bank--; count('roof ramps');
        break;
      }
      if (h > 5.2 && h < 32 && wallBudget.pad > 0 && roll < 0.55) {
        // spring pad: launches you high enough to land on the roof
        const d = 3.2;
        const px = mx + nx * d, pz = mz + nz * d;
        if (!freeOf(px, pz, 2.5) || !clearRect(px, pz, into, -1.2, 1.2, -1.2, 1.2, 1)) continue;
        const py = world.terrainAt(px, pz);
        const rise = info.top - py + 2.2;
        const vy = Math.sqrt(2 * 18 * rise);
        addPad(px, pz, py, into, vy);
        claim(px, pz, 2.5);
        wallBudget.pad--; count('spring pads');
        break;
      }
      if (len >= 14 && h >= 6 && wallBudget.qp > 0 && roll > 0.75) {
        // quarter pipe hugging a long wall: ride up and air out along the facade
        const H = 2.4, R = 3, deck = 0.6;
        const q = qpProfile(R, H, deck);
        const W = Math.min(len - 3, 12);
        const cx = mx + nx * (q.len + 0.02), cz = mz + nz * (q.len + 0.02);
        if (!freeOf(mx + nx * 3, mz + nz * 3, W / 2 + 1) || !clearRect(cx, cz, into, -6, q.len - 0.1, -W / 2, W / 2, 1)) continue;
        addQP(cx, cz, into, W, H, R, deck, artMats[Math.floor(rnd() * 6)]);
        claim(mx + nx * 3, mz + nz * 3, W / 2 + 1);
        wallBudget.qp--;
        break;
      }
    }
  }

  // ---- 5. rooftops: kickers pointing at a neighbouring roof, and wires strung across the street
  const roofTops = infos.filter((i) => i.height > 4 && i.b.area > 250 && !i.pitched && !i.crowned);
  let roofK = Math.round(40 * detail);
  for (const info of roofTops.sort(() => rnd() - 0.5)) {
    yield;
    if (roofK <= 0) break;
    // nearest other roof of similar height within 8-20 m
    let best: BuildingInfo | null = null, bd = 22;
    for (const o of infos) {
      if (o === info || Math.abs(o.top - info.top) > 3.5 || o.top > info.top + 1) continue;
      const d = Math.hypot(o.cx - info.cx, o.cz - info.cz);
      if (d < bd && d > 6) { bd = d; best = o; }
    }
    if (!best) continue;
    const ang = Math.atan2(best.cz - info.cz, best.cx - info.cx);
    // kicker on this roof, a few metres in from the edge facing the other roof
    let ex = info.cx, ez = info.cz;
    for (let s = 0; s < 60; s += 0.5) {
      const x = info.cx + Math.cos(ang) * s, z = info.cz + Math.sin(ang) * s;
      if (!pointInRing(x, z, info.b.outer)) break;
      ex = x; ez = z;
    }
    const kx = ex - Math.cos(ang) * 5.5, kz = ez - Math.sin(ang) * 5.5;
    const c = Math.cos(ang), s = Math.sin(ang);
    let ok = true;
    for (const [u, v] of [[0, -1.3], [0, 1.3], [2.5, -1.3], [2.5, 1.3], [-6, 0]]) if (!pointInRing(kx + u * c - v * s, kz + u * s + v * c, info.b.outer)) ok = false;
    // clear of the rooftop clutter (stair boxes, tanks, planters)
    const it = info.roofItems ?? [];
    for (let k = 0; ok && k < it.length; k += 3) if (Math.hypot(it[k] - kx, it[k + 1] - kz) < it[k + 2] + 4) ok = false;
    if (!ok || !freeOf(kx, kz, 3)) continue;
    addKicker(kx, kz, ang, 2.6, 1.0, 2.5, artMats[Math.floor(rnd() * 6)], info.top);
    claim(kx, kz, 3);
    roofK--; counts['roof kickers'] = (counts['roof kickers'] ?? 0) + 1; counts.kickers--;
  }
  // wires: rooftop to rooftop across a street
  let wires = Math.round(45 * detail);
  const tall = infos.filter((i) => i.height >= 7 && i.height <= 45 && !i.pitched);
  for (const info of tall.sort(() => rnd() - 0.5)) {
    yield;
    if (wires <= 0) break;
    let best: BuildingInfo | null = null, bd = 48;
    for (const o of tall) {
      if (o === info || Math.abs(o.top - info.top) > 7) continue;
      const d = Math.hypot(o.cx - info.cx, o.cz - info.cz);
      if (d < 16 || d > bd) continue;
      // must cross a road
      const mx = (o.cx + info.cx) / 2, mz = (o.cz + info.cz) / 2;
      if (roads.clearance(mx, mz, true) > 1) continue;
      bd = d; best = o;
    }
    if (!best) continue;
    const ang = Math.atan2(best.cz - info.cz, best.cx - info.cx);
    const edge = (b: BuildingInfo, dir: number) => {
      let ex = b.cx, ez = b.cz;
      for (let s = 0; s < 80; s += 0.5) {
        const x = b.cx + Math.cos(dir) * s, z = b.cz + Math.sin(dir) * s;
        if (!pointInRing(x, z, b.b.outer)) break;
        ex = x; ez = z;
      }
      return new THREE.Vector3(ex - Math.cos(dir) * 1.2, b.top + 0.9, ez - Math.sin(dir) * 1.2);
    };
    const a = edge(info, ang), b = edge(best, ang + Math.PI);
    if (a.distanceTo(b) < 10 || !freeOf((a.x + b.x) / 2, (a.z + b.z) / 2, 1)) continue;
    // a gentle sag in three straight pieces
    const sag = Math.min(2.5, a.distanceTo(b) * 0.05);
    const p1 = new THREE.Vector3().lerpVectors(a, b, 1 / 3), p2 = new THREE.Vector3().lerpVectors(a, b, 2 / 3);
    p1.y -= sag; p2.y -= sag;
    if (world.railHitsWall(a, p1) || world.railHitsWall(p1, p2) || world.railHitsWall(p2, b)) continue;
    let prev = a;
    for (const q of [p1, p2, b]) { world.addRail(new Rail(prev, q, 'wire', 'wire')); B.add(cylinderBetween(prev, q, 0.045, 5), wireMat); prev = q; }
    // poles at each end
    for (const e of [a, b]) {
      B.add(cylinderBetween(new THREE.Vector3(e.x, e.y - 0.95, e.z), new THREE.Vector3(e.x, e.y + 0.3, e.z), 0.07, 5), postMat);
      world.add(new Oriented(e.x, e.z, 0, e.y - 0.95, -0.12, 0.12, -0.12, 0.12, () => 1.25, 'pole'));
    }
    claim((a.x + b.x) / 2, (a.z + b.z) / 2, 1);
    wires--; count('rooftop wires');
  }

  // ---- 6. train tracks: rails you can ride for blocks
  const ballast = toon(0x8a7f88, { bands: 3 });
  const sleeper = toon(0x5a4438);
  const tracks: SkateKit['tracks'] = [];
  for (const rw of md.railways) {
    yield;
    const ys = el.railY.get(rw)!;
    const p = rw.pts, n = p.length / 2;
    // the map only gives the track's height at its vertices: split a stretch wherever the ground
    // between them rises above it (or, at ground level, falls away under it), so the track lies on
    // the ground instead of cutting through a rise
    const P: number[] = []; // x, z, y
    // the ground under the track: its highest point under either rail as well as the middle
    const tg = (x: number, z: number) => Math.max(world.terrainAt(x, z), world.terrainAt(x + 0.75, z), world.terrainAt(x - 0.75, z), world.terrainAt(x, z + 0.75), world.terrainAt(x, z - 0.75));
    const split = (ax: number, az: number, ay: number, bx: number, bz: number, by: number, d: number) => {
      if (d > 6 || Math.hypot(bx - ax, bz - az) < 2.5) return;
      const elev = rw.bridge && (ay + by) / 2 - world.terrainAt((ax + bx) / 2, (az + bz) / 2) > 1.2;
      let bad = false;
      for (const t of [0.25, 0.5, 0.75]) {
        const dev = tg(ax + (bx - ax) * t, az + (bz - az) * t) - (ay + (by - ay) * t);
        if (dev > 0.02 || (!elev && dev < -0.2)) { bad = true; break; }
      }
      if (!bad) return;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, g = tg(mx, mz);
      const my = elev ? Math.max((ay + by) / 2, g) : g;
      split(ax, az, ay, mx, mz, my, d + 1);
      P.push(mx, mz, my);
      split(mx, mz, my, bx, bz, by, d + 1);
    };
    for (let i = 0; i < n; i++) {
      const x = p[i * 2], z = p[i * 2 + 1], y = Math.max(ys[i], tg(x, z));
      if (i > 0) split(P[P.length - 3], P[P.length - 2], P[P.length - 1], x, z, y, 0);
      P.push(x, z, y);
    }
    tracks.push({ rw, P });
    const m = P.length / 3;
    // each steel rail is its own grind line, offset either side of the centre line (mitred at bends)
    const side: [number, number][] = [];
    for (let i = 0; i < m; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(m - 1, i + 1);
      const d0x = P[i * 3] - P[i0 * 3], d0z = P[i * 3 + 1] - P[i0 * 3 + 1], d1x = P[i1 * 3] - P[i * 3], d1z = P[i1 * 3 + 1] - P[i * 3 + 1];
      const l0 = Math.hypot(d0x, d0z) || 1, l1 = Math.hypot(d1x, d1z) || 1;
      let tx = (i > 0 ? d0x / l0 : 0) + (i < m - 1 ? d1x / l1 : 0), tz = (i > 0 ? d0z / l0 : 0) + (i < m - 1 ? d1z / l1 : 0);
      const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      const ux = i < m - 1 ? d1x / l1 : d0x / l0, uz = i < m - 1 ? d1z / l1 : d0z / l0;
      const k = 1 / Math.max(0.5, tx * ux + tz * uz);
      side.push([-tz * k, tx * k]);
    }
    const GAUGE = 0.72;
    const prev: (THREE.Vector3 | null)[] = [null, null];
    let pierAt = 12, sleeperAt = 0.7, run = 0;
    for (let i = 0; i < m - 1; i++) {
      const ax = P[i * 3], az = P[i * 3 + 1], ya = P[i * 3 + 2], bx = P[i * 3 + 3], bz = P[i * 3 + 4], yb = P[i * 3 + 5];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.2) continue;
      const ang = Math.atan2(bz - az, bx - ax);
      const s0 = run; run += len;
      // into a building (a station the map draws the tracks through): the track stops at its wall
      if (world.railHitsWall(new THREE.Vector3(ax, ya + 0.3, az), new THREE.Vector3(bx, yb + 0.3, bz))) { prev[0] = prev[1] = null; continue; }
      const elevated = rw.bridge && Math.max(ya - world.terrainAt(ax, az), yb - world.terrainAt(bx, bz)) > 1.2;
      const dy = yb - ya;
      if (elevated) {
        world.add(new Oriented(ax, az, ang, ya, -0.3, len + 0.3, -3, 3, (u) => dy * Math.max(0, Math.min(1, u / len)), 'rail bridge', false, true));
        const g = new THREE.BoxGeometry(len + 0.6, 1.4, 6);
        g.translate((len) / 2, -0.7, 0);
        const mm = new THREE.Matrix4().makeRotationY(-ang).multiply(new THREE.Matrix4().makeRotationZ(Math.atan2(dy, len)));
        mm.setPosition(ax, ya, az);
        B.add(g, toon(0xc8bedc, { bands: 3 }), mm, 0.03);
        // piers every 24 m along the viaduct
        for (; pierAt < run; pierAt += 24) {
          const t = (pierAt - s0) / len, px = ax + (bx - ax) * t, pz = az + (bz - az) * t, py = ya + dy * t - 1.4, g0 = world.terrainAt(px, pz);
          if (py - g0 < 2) continue;
          B.add(new THREE.BoxGeometry(1.6, py - g0, 1.6), toon(0xb8aed0), new THREE.Matrix4().makeRotationY(-ang).setPosition(px, (py + g0) / 2, pz));
          world.add(new Oriented(px, pz, ang, g0, -0.8, 0.8, -0.8, 0.8, () => py - g0, 'pier'));
        }
      } else {
        pierAt = run + 12;
        // ballast bed + sleepers (visual only, the painted map has the gravel)
        const g = new THREE.BoxGeometry(len, 0.18, 3.0);
        g.translate(len / 2, 0.05, 0);
        const mm = new THREE.Matrix4().makeRotationY(-ang).multiply(new THREE.Matrix4().makeRotationZ(Math.atan2(dy, len))).setPosition(ax, ya, az);
        B.add(g, ballast, mm);
        for (; sleeperAt < run; sleeperAt += 2.8) {
          const t = (sleeperAt - s0) / len;
          B.add(new THREE.BoxGeometry(0.3, 0.12, 2.5), sleeper, new THREE.Matrix4().makeRotationY(-ang).setPosition(ax + (bx - ax) * t, ya + dy * t + 0.16, az + (bz - az) * t));
        }
      }
      const inside = Math.abs(ax) < md.half && Math.abs(az) < md.half && Math.abs(bx) < md.half && Math.abs(bz) < md.half;
      for (let k = 0; k < 2; k++) {
        const off = k ? GAUGE : -GAUGE, [sa, ta] = side[i], [sb, tb] = side[i + 1];
        const A = new THREE.Vector3(ax + sa * off, ya + 0.22, az + ta * off), Bv = new THREE.Vector3(bx + sb * off, yb + 0.22, bz + tb * off);
        B.add(cylinderBetween(A, Bv, 0.06, 4), steel);
        const a = prev[k] ?? new THREE.Vector3(A.x, ya + 0.28, A.z);
        const b = new THREE.Vector3(Bv.x, yb + 0.28, Bv.z);
        if (inside) world.addRail(new Rail(a, b, 'train track', 'coping'));
        prev[k] = b;
      }
    }
    count('train tracks');
  }

  // ---- 7. ways out: stadium bowls, courtyards and other pits walled in higher than a jump get
  // escape pads (green) that throw you over the wall onto somewhere you can skate off from
  yield* escapePits(world, md.half, pads, addPad, count);

  // starting spots: skate spots first, else the middle of the biggest open plaza or the square's centre
  if (!spots.length) {
    for (const a of md.areas) if (a.kind === 'plaza' || a.kind === 'park') { const [x, z] = ringCentroid(a.outer); if (openGround(world, x, z)) spots.push(new THREE.Vector3(x, world.terrainAt(x, z), z)); }
  }
  void sleeper;

  // the pads: a mesh per part for all of them (each its own mesh came to half the frame's draw calls)
  const at = new THREE.Matrix4(), turn = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), UPW = new THREE.Vector3(0, 1, 0);
  const padMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, of: SpringPad[], y: number) => {
    if (!of.length) return null;
    const m = new THREE.InstancedMesh(geo, mat, of.length);
    m.name = 'pads';
    of.forEach((p, i) => m.setMatrixAt(i, at.makeTranslation(p.x, p.base + y, p.z)));
    m.computeBoundingSphere();
    group.add(m);
    return nearOnly(m, 320);
  };
  let arrows: NearInstances | null = null;
  let spin = 0;
  return {
    group, pads, counts, spots, lines, tracks,
    showPads() {
      padGeo.ring.rotateX(Math.PI / 2);
      padMesh(padGeo.plate, padMats[0], pads.filter((p) => p.h === undefined), 0.12);
      padMesh(padGeo.plate, padMats[3], pads.filter((p) => p.h !== undefined), 0.12);
      padMesh(padGeo.ring, padMats[1], pads, 0.28);
      arrows = padMesh(padGeo.arrow, padMats[2], pads, 1.2);
    },
    update(dt, t) {
      spin = (spin + dt * 2) % (Math.PI * 2);
      turn.setFromAxisAngle(UPW, spin);
      pads.forEach((p, i) => {
        p.cd -= dt;
        if (arrows && arrows.slot[i] >= 0) arrows.setMatrix(i, at.compose(pos.set(p.x, p.base + 1.2 + Math.sin(t * 4 + p.x) * 0.2, p.z), turn, one));
      });
    },
  };
}

/**
 * Find ground you can fall into but not climb out of, and put launch pads there. A grid over the
 * square is flood-filled backwards from its edges: a cell can get out if it can step, jump or drop
 * onto a neighbour that can. Whatever is left over (walled courtyards, stadium pitches) is a pit.
 */
function* escapePits(world: World, half: number, pads: SpringPad[], addPad: (x: number, z: number, y: number, yaw: number, vy: number, h?: number) => void, count: (k: string) => void): Generator<void, void> {
  const C = 2.5, N = Math.floor((half * 2) / C), g = PHYS.gravity;
  const climb = (PHYS.jumpSpeed * PHYS.jumpSpeed) / (2 * g) - 0.25; // what a jump gets you up onto
  const X = (i: number) => -half + (i + 0.5) * C;
  const H = new Float32Array(N * N), wet = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    if (!i && j % 16 === 15) yield;
    const x = X(i), z = X(j), k = j * N + i;
    H[k] = world.groundAt(x, z);
    wet[k] = isNaN(world.waterAt(x, z)) ? 0 : 1;
  }
  const out = new Uint8Array(N * N), q = new Int32Array(N * N);
  let qh = 0, qt = 0;
  const seed = (k: number) => { if (!out[k]) { out[k] = 1; q[qt++] = k; } };
  for (let i = 0; i < N; i++) { seed(i); seed((N - 1) * N + i); seed(i * N); seed(i * N + N - 1); }
  // existing launch pads already lead out
  for (const p of pads) seed(Math.min(N - 1, Math.max(0, Math.floor((p.z + half) / C))) * N + Math.min(N - 1, Math.max(0, Math.floor((p.x + half) / C))));
  const nb = [1, -1, N, -N];
  while (qh < qt) {
    const a = q[qh++], ai = a % N;
    for (const d of nb) {
      const b = a + d;
      if (b < 0 || b >= N * N || (d === 1 && ai === N - 1) || (d === -1 && ai === 0) || out[b]) continue;
      // from b you can reach a if a is no higher than a jump above b (water carries you anywhere)
      if (H[a] - H[b] <= climb || wet[b]) { out[b] = 1; q[qt++] = b; }
    }
  }
  // group what's left into pits
  const comp = new Int32Array(N * N).fill(-1);
  const pits: number[][] = [];
  for (let k = 0; k < N * N; k++) {
    if (out[k] || comp[k] >= 0) continue;
    const cells: number[] = [k];
    comp[k] = pits.length;
    for (let h = 0; h < cells.length; h++) {
      const a = cells[h], ai = a % N;
      for (const d of nb) {
        const b = a + d;
        if (b < 0 || b >= N * N || (d === 1 && ai === N - 1) || (d === -1 && ai === 0) || out[b] || comp[b] >= 0) continue;
        comp[b] = pits.length; cells.push(b);
      }
    }
    pits.push(cells);
  }
  let budget = 400;
  pits.sort((a, b) => b.length - a.length);
  for (const cells of pits) {
    yield;
    const area = cells.length * C * C;
    if (area < 12 || budget <= 0) continue;
    const want = Math.min(4, 1 + Math.floor(area / 5000));
    // candidates: the pit floor (lowest cells), well clear of walls; spread them out
    const floorH = Math.min(...cells.map((k) => H[k]));
    const inPit = new Set(cells);
    const low = cells.filter((k) => H[k] - floorH < 1 && !wet[k]);
    // well clear of the walls where the pit has room for it
    const clear = low.filter((k) => [1, -1, N, -N].every((d) => inPit.has(k + d)));
    const cand = clear.length ? clear : low;
    const placed: [number, number][] = [];
    for (let tries = 0; tries < cand.length && placed.length < want; tries++) {
      const k = cand[Math.floor(((tries * 0.618034) % 1) * cand.length)];
      const px = X(k % N), pz = X(Math.floor(k / N));
      if (placed.some(([x, z]) => Math.hypot(x - px, z - pz) < 30)) continue;
      // flat enough for a pad (a courtyard floor is often a little uneven: the pad sits on the highest point)
      let py = world.groundAt(px, pz), lo = py, hi = py;
      for (const [dx, dz] of [[1.3, 0], [-1.3, 0], [0, 1.3], [0, -1.3]]) { const y = world.groundAt(px + dx, pz + dz); lo = Math.min(lo, y); hi = Math.max(hi, y); }
      if (hi - lo > 0.5) continue;
      py = hi;
      // the shortest way out: march rays until they reach a cell that can get out
      let best: { yaw: number; d: number; land: number; top: number } | null = null;
      for (let r = 0; r < 16; r++) {
        const yaw = (r / 16) * Math.PI * 2, sx = Math.sin(yaw), sz = Math.cos(yaw);
        let top = py;
        for (let d = 1; d < 90; d += 1) {
          const x = px + sx * d, z = pz + sz * d;
          if (Math.abs(x) > half - 1 || Math.abs(z) > half - 1) break;
          const ci = Math.floor((x + half) / C), cj = Math.floor((z + half) / C);
          const y = world.groundAt(x, z);
          top = Math.max(top, y);
          if (out[cj * N + ci] && !wet[cj * N + ci]) {
            // land a little past the edge, on ground that's at least as high as where we touched down
            const ld = d + 2, land = world.groundAt(px + sx * ld, pz + sz * ld);
            if (!best || d < best.d) best = { yaw, d: ld, land, top: Math.max(top, land) };
            break;
          }
        }
      }
      if (!best) continue;
      const apex = best.top - py + 2.5;
      const vy = Math.sqrt(2 * g * apex);
      const fall = Math.max(0.1, best.top + 2.5 - best.land);
      const t = vy / g + Math.sqrt((2 * fall) / g);
      const h = Math.min(16, best.d / t);
      addPad(px, pz, py, best.yaw, vy, h);
      placed.push([px, pz]);
      count('escape pads');
      if (--budget <= 0) break;
    }
  }
}
