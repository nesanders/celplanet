import * as THREE from 'three';
import type { CraneMast } from './hoists';
import type { MapData, StatueTags, Structure } from '../geo/mapdata';
import { World, Oriented, Rail } from './collision';
import type { Batcher } from './batcher';
import { mappedColour, type BuildingInfo } from './buildings';
import { buildFigure, figureFor, statueColour } from './statues';
import type { SpringPad } from './skatekit';
import type { RoadIndex } from './props';
import { openGround } from './props';
import { toon } from '../render/toon';
import { clamp, mulberry32 } from '../core/math';
import { pointInRing, ringCentroid, ringArea } from '../geo/geom';
import { cylinderBetween } from './shapes';

// Things the map knows about that stand out from the street: tall structures (tower cranes with
// a jib you can skate, water tanks, chimneys, lighthouses, lattice masts, windmills) and public
// art (statues on plinths you can grind, abstract sculptures, and murals painted on real walls).

export interface Mural { x: number; z: number; nx: number; nz: number; w: number }
/** something that got built: what it is, where its foot is, how tall and how wide (from the middle) */
export interface Work { what: string; x: number; y: number; z: number; h: number; r: number; name?: string; /** the way its front looks, if it has one */ yaw?: number }

export interface Features {
  group: THREE.Group;
  /** every structure, statue, monument and mural there is */
  works: Work[];
  update(dt: number, t: number): void;
  setNight(k: number): void;
  /** what turns (beams, rotors) */
  movers: THREE.Object3D[];
  murals: Mural[];
  /** tower cranes, for the hoists up their masts */
  cranes: CraneMast[];
  counts: Record<string, number>;
}

const TAU = Math.PI * 2;
const G = 18; // the skater's gravity, for pads that reach a deck

/** a solid round column (or ring-shaped wall when `inner` is set) */
function column(x: number, z: number, base: number, r: number, h: number, name: string) {
  return new Oriented(x, z, 0, base, -r, r, -r, r, (u, v) => (u * u + v * v <= r * r ? h : -Infinity), name);
}
/** a round walkable platform you can pass under */
function disc(x: number, z: number, top: number, r: number, name: string, inner = 0) {
  return new Oriented(x, z, 0, top, -r, r, -r, r, (u, v) => { const d = u * u + v * v; return d <= r * r && d >= inner * inner ? 0 : -Infinity; }, name, false, true);
}

export function buildFeatures(md: MapData, world: World, infos: BuildingInfo[], roads: RoadIndex, B: Batcher, pads: SpringPad[], seed: number): Features {
  const group = new THREE.Group();
  const rnd = mulberry32(seed ^ 0x51c0);
  const counts: Record<string, number> = {};
  const count = (k: string) => { counts[k] = (counts[k] ?? 0) + 1; };
  const murals: Mural[] = [], cranes: CraneMast[] = [];
  const spinners: { obj: THREE.Object3D; speed: number }[] = [];
  const lamps: THREE.MeshToonMaterial[] = [];

  const mats = {
    craneY: toon(0xffc21a, { bands: 3 }),
    craneR: toon(0xff5a3a, { bands: 3 }),
    white: toon(0xf4f0ea, { bands: 3 }),
    grey: toon(0x8a86a0, { bands: 3 }),
    steel: toon(0xb8c0d8, { bands: 3 }),
    red: toon(0xe8403a, { bands: 3 }),
    brick: toon(0xb8624a, { bands: 3 }),
    concrete: toon(0xd8d2c8, { bands: 3 }),
    wood: toon(0x9a6a48, { bands: 3 }),
    tank: toon(0x7a5a4a, { bands: 3 }),
    bronze: toon(0x6fa088, { bands: 3, rim: 0.35, rimColor: 0xd8fff0 }),
    stone: toon(0xe2dccf, { bands: 3, rim: 0.3, rimColor: 0xffffff }),
    plinth: toon(0xcfc6d8, { bands: 3 }),
    granite: toon(0xbdb4aa, { bands: 3, rim: 0.25, rimColor: 0xfff4e0 }),
    graniteDark: toon(0x6e6670, { bands: 2 }),
    sail: toon(0xfff4dc, { bands: 3 }),
    glow: toon(0xfff3c4, { emissive: 0xffe08a, emissiveIntensity: 0.2 }),
    beacon: toon(0xff3040, { emissive: 0xff2030, emissiveIntensity: 0.6 }),
  };
  lamps.push(mats.glow, mats.beacon);
  const art = [0xff2e88, 0x22e4ff, 0xffd400, 0x5cff6a, 0x9a5cff, 0xff8a2e].map((c) => toon(c, { bands: 3 }));

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, m?: THREE.Matrix4, outline = 0.03) => B.add(geo, mat, m, outline);
  const at = (x: number, y: number, z: number, yaw = 0) => new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
  const bar = (a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material, outline = 0) => add(cylinderBetween(a, b, r, 5), mat, undefined, outline);
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const inside = (x: number, z: number, m = 0) => Math.abs(x) < md.half - m && Math.abs(z) < md.half - m;

  /** a spring pad straight up under a deck at height `top` */
  const pad = (px: number, pz: number, top: number, yaw: number, aim?: { x: number; z: number; r: number }) => {
    const py = world.terrainAt(px, pz);
    world.add(new Oriented(px, pz, 0, py, -1.1, 1.1, -1.1, 1.1, () => 0.22, 'pad'));
    const vy = Math.sqrt(2 * G * (top - py + 2.4));
    let h = 0;
    if (aim) {
      // lob toward a ring-shaped gallery: land on it just after the top of the jump
      yaw = Math.atan2(aim.x - px, aim.z - pz);
      h = Math.max(0, Math.hypot(aim.x - px, aim.z - pz) - aim.r) / (vy / G * 1.25);
    }
    pads.push({ x: px, z: pz, y: py + 0.22, yaw, vy, r: 1.25, base: py, cd: 0, h });
    count('structure pads');
  };
  /** spots round a structure at distance d */
  const around = (x: number, z: number, d: number): [number, number][] => Array.from({ length: 8 }, (_, k) => [x + Math.cos(k * TAU / 8) * d, z + Math.sin(k * TAU / 8) * d]);
  /** first open spot for a pad, from a list of candidates */
  const padAt = (cands: [number, number][], top: number, yaw: number, aim?: { x: number; z: number; r: number }) => {
    for (const [px, pz] of cands) {
      // open at street level (the deck overhead doesn't count)
      const t = world.terrainAt(px, pz);
      const clear = [[0, 0], [1.1, 0], [-1.1, 0], [0, 1.1], [0, -1.1]].every(([dx, dz]) => world.groundAt(px + dx, pz + dz, t + 0.5) - world.terrainAt(px + dx, pz + dz) < 0.05 && isNaN(world.waterAt(px + dx, pz + dz)));
      if (!inside(px, pz, 6) || !clear || roads.clearance(px, pz) < 0.5) continue;
      if (top - world.terrainAt(px, pz) > 75) return false;
      pad(px, pz, top, yaw, aim);
      return true;
    }
    return false;
  };

  // ?features=demo: one of each, on open ground round the middle, for a look
  const demo = typeof location !== 'undefined' && new URLSearchParams(location.search).get('features') === 'demo';
  const demoArt: { x: number; z: number; art: string }[] = [];
  if (demo) {
    const kinds: [string, string | undefined, number][] = [['crane', undefined, 45], ['water_tower', undefined, 30], ['chimney', undefined, 60], ['lighthouse', undefined, 28], ['tower', 'communication', 90], ['tower', 'television', 120], ['mast', undefined, 60], ['windmill', undefined, 18], ['tower', 'cooling', 80]];
    let k = 0;
    for (let r = 40; r < 700 && k < kinds.length; r += 9) for (let a = 0; a < 24 && k < kinds.length; a++) {
      const x = Math.cos(a / 24 * TAU + r) * r, z = Math.sin(a / 24 * TAU + r) * r;
      const room = kinds[k][0] === 'tower' && kinds[k][1] === 'cooling' ? 30 : 9;
      if (!openGround(world, x, z, room) || roads.clearance(x, z) < 4 || md.structures.some((s) => Math.hypot(s.x - x, s.z - z) < 60)) continue;
      md.structures.push({ x, z, kind: kinds[k][0], sub: kinds[k][1], height: kinds[k][2], radius: 0 });
      k++;
    }
    for (const art of ['statue', 'bust', 'sculpture', 'sculpture', 'sculpture', 'sculpture']) for (let tries = 0; tries < 200; tries++) {
      const x = (rnd() - 0.5) * 160, z = (rnd() - 0.5) * 160;
      if (openGround(world, x, z, 2) && roads.clearance(x, z) > 2) { demoArt.push({ x, z, art }); break; }
    }
  }

  // ---- tall structures ----------------------------------------------------------------------
  const works: Work[] = [];
  const budget: Record<string, number> = { crane: 12, water_tower: 30, chimney: 20, lighthouse: 6, tower: 10, mast: 12, windmill: 10, antenna: 40 };
  const taken: [number, number][] = [];
  for (const s of md.structures) {
    if (!inside(s.x, s.z, 2) || (budget[s.kind] ?? 0) <= 0) continue;
    if (taken.some(([x, z]) => Math.hypot(x - s.x, z - s.z) < 8)) continue;
    const terr = world.terrainAt(s.x, s.z);
    const wet = !isNaN(world.waterAt(s.x, s.z));
    const base = wet ? terr : world.groundAt(s.x, s.z);
    const onRoof = base - terr > 2.5;
    if (s.sub === 'bell_tower' || s.sub === 'minaret') continue; // part of their church or mosque
    // masts and towers on a roof: mapped heights count from the street, so what pokes above the roof is the rest
    if ((s.kind === 'tower' || s.kind === 'mast') && s.sub !== 'cooling') {
      const above = onRoof ? s.height - (base - terr) : s.height;
      if (onRoof || above < 15) { if (above > 2 && budget.antenna-- > 0) { antenna(s, base, clamp(above, 3, 12)); taken.push([s.x, s.z]); count('rooftop antennas'); } continue; }
    }
    let made = true;
    switch (s.kind) {
      case 'crane': crane(s, base); break;
      case 'water_tower': waterTower(s, base, onRoof); break;
      case 'chimney': chimney(s, base); break;
      case 'lighthouse': lighthouse(s, base); break;
      case 'tower': if (s.sub === 'cooling') coolingTower(s, base); else if (s.sub === 'observation' || s.sub === 'television') needle(s, base); else lattice(s, base); break;
      case 'mast': mast(s, base); break;
      case 'windmill': windmill(s, base); break;
      default: made = false;
    }
    if (!made) continue;
    budget[s.kind]--;
    taken.push([s.x, s.z]);
    works.push({ what: s.kind === 'tower' && s.sub === 'cooling' ? 'cooling' : s.kind === 'tower' && (s.sub === 'observation' || s.sub === 'television') ? 'needle' : s.kind, x: s.x, y: base, z: s.z, h: s.height, r: Math.max(2, s.radius || 0), name: s.name });
    count(s.kind === 'tower' && s.sub ? `${s.sub} tower` : s.kind.replace('_', ' '));
  }

  function crane(s: Structure, base: number) {
    // tower crane: lattice mast, a jib you can skate out along, pendant wires to grind down
    if (s.sub && /mobile|portal|gantry|floating|travel_lift/.test(s.sub)) { gantry(s, base); return; }
    const H = clamp(s.height, 18, 80), w = 1.9, hw = w / 2;
    const yaw = rnd() * TAU, c = Math.cos(yaw), sn = Math.sin(yaw);
    const P = (u: number, v: number, y: number) => V(s.x + u * c - v * sn, base + y, s.z + u * sn + v * c);
    const corners: [number, number][] = [[-hw, -hw], [hw, -hw], [hw, hw], [-hw, hw]];
    for (const [u, v] of corners) bar(P(u, v, 0), P(u, v, H), 0.1, mats.craneY, 0.02);
    const step = 2.4;
    for (let y = 0; y < H - 0.1; y += step) {
      const y1 = Math.min(H, y + step);
      for (let k = 0; k < 4; k++) {
        const [u0, v0] = corners[k], [u1, v1] = corners[(k + 1) % 4];
        bar(P(u0, v0, y), P(u1, v1, y1), 0.05, mats.craneY);
        if (Math.round(y / step) % 2 === 0) bar(P(u0, v0, y), P(u1, v1, y), 0.05, mats.craneY);
      }
    }
    world.add(new Oriented(s.x, s.z, yaw, base, -hw, hw, -hw, hw, () => H, 'crane mast'));
    // slewing ring, cab and apex
    const top = base + H;
    add(new THREE.CylinderGeometry(1.3, 1.3, 0.6, 12), mats.grey, at(s.x, top + 0.3, s.z));
    add(new THREE.BoxGeometry(2.0, 2.2, 1.8), mats.white, at(s.x + c * 1.2 - sn * 1.6, top - 0.6, s.z + sn * 1.2 + c * 1.6, -yaw));
    add(new THREE.BoxGeometry(0.3, 0.9, 1.4), mats.glow, at(s.x + c * 2.2 - sn * 1.6, top - 0.3, s.z + sn * 2.2 + c * 1.6, -yaw), 0);
    const L = clamp(H * 0.95, 24, 60), CJ = L * 0.3, deckY = 0.85, jw = 1.25;
    const apex = P(0, 0, H + 7.5);
    for (const [u, v] of corners) bar(P(u * 0.7, v * 0.7, deckY), apex, 0.09, mats.craneY, 0.02);
    // the jib: walkway plate, two chords, a top chord and zig-zag webbing
    const jibLen = L + CJ, mid = (L - CJ) / 2;
    add(new THREE.BoxGeometry(jibLen, 0.16, jw * 2), mats.grey, at(s.x + c * mid, top + deckY - 0.08, s.z + sn * mid, -yaw));
    world.add(new Oriented(s.x, s.z, yaw, top + deckY, -CJ, L, -jw, jw, () => 0, 'crane jib', false, true));
    for (const v of [-jw, jw]) {
      const a = P(-CJ, v, H + deckY + 0.5), b = P(L, v, H + deckY + 0.5);
      world.addRail(new Rail(a, b, 'crane jib', 'rail'));
      bar(a, b, 0.07, mats.craneR, 0.02);
    }
    const topY = (u: number) => H + deckY + (u < 0 ? 1.8 : 1.8 - (u / L) * 1.3);
    bar(P(-CJ, 0, topY(-CJ)), P(L, 0, topY(L)), 0.07, mats.craneY, 0.02);
    for (let u = -CJ; u < L - 0.1; u += 2.5) {
      for (const v of [-jw, jw]) bar(P(u, v, H + deckY), P(u + 1.25, 0, topY(u + 1.25)), 0.04, mats.craneY);
      for (const v of [-jw, jw]) bar(P(u + 1.25, 0, topY(u + 1.25)), P(u + 2.5, v, H + deckY), 0.04, mats.craneY);
    }
    // pendant wires from the apex: steep, but grindable
    for (const u of [L * 0.72, -CJ]) {
      const a = apex.clone(), b = P(u, 0, topY(u) + 0.05);
      world.addRail(new Rail(a, b, 'pendant wire', 'wire'));
      bar(a, b, 0.035, mats.grey);
    }
    cranes.push({ x: s.x, z: s.z, yaw, base, deck: top + deckY, half: jw });
    // counterweights, trolley, hook
    add(new THREE.BoxGeometry(2.4, 2.4, jw * 2 - 0.2), mats.concrete, at(s.x - c * (CJ - 1.6), top + deckY - 1.4, s.z - sn * (CJ - 1.6), -yaw));
    const tu = L * (0.35 + rnd() * 0.4), hookY = clamp(H * (0.25 + rnd() * 0.4), 4, H - 4);
    const tr = P(tu, 0, H + deckY - 0.3);
    add(new THREE.BoxGeometry(1.4, 0.5, 1.6), mats.grey, at(tr.x, tr.y, tr.z, -yaw));
    bar(tr, P(tu, 0, hookY + 0.6), 0.03, mats.grey);
    add(new THREE.BoxGeometry(0.7, 1.0, 0.5), mats.craneR, at(tr.x, base + hookY, tr.z, -yaw));
    add(new THREE.SphereGeometry(0.25, 8, 6), mats.beacon, at(apex.x, apex.y + 0.3, apex.z), 0);
    // a pad under the jib to get you up there
    const cands: [number, number][] = [];
    for (let u = 5; u < L - 3; u += 3) cands.push([s.x + c * u, s.z + sn * u]);
    for (let u = -4; u > -CJ + 2; u -= 2) cands.push([s.x + c * u, s.z + sn * u]);
    padAt(cands, top + deckY, Math.atan2(c, sn));
  }

  function gantry(s: Structure, base: number) {
    // portal / mobile crane: four legs, a beam on top you can grind
    const H = clamp(s.height, 10, 40), span = 9 + rnd() * 6, d = 5, yaw = rnd() * TAU, c = Math.cos(yaw), sn = Math.sin(yaw);
    const P = (u: number, v: number, y: number) => V(s.x + u * c - v * sn, base + y, s.z + u * sn + v * c);
    for (const u of [-span / 2, span / 2]) for (const v of [-d / 2, d / 2]) {
      bar(P(u, v, 0), P(u, v, H), 0.35, mats.craneY, 0.02);
      world.add(new Oriented(P(u, v, 0).x, P(u, v, 0).z, yaw, base, -0.4, 0.4, -0.4, 0.4, () => H, 'crane leg'));
    }
    for (const v of [-d / 2, d / 2]) {
      add(new THREE.BoxGeometry(span + 2, 1, 0.9), mats.craneY, at(P(0, v, 0).x, base + H + 0.5, P(0, v, 0).z, -yaw));
      const a = P(-span / 2 - 1, v, H + 1.05), b = P(span / 2 + 1, v, H + 1.05);
      world.addRail(new Rail(a, b, 'gantry beam', 'coping'));
    }
    add(new THREE.BoxGeometry(2.6, 2, d), mats.white, at(s.x, base + H - 0.6, s.z, -yaw));
  }

  function waterTower(s: Structure, base: number, onRoof: boolean) {
    // NYC style wooden tank on a roof, else a steel tank on legs
    if (onRoof) {
      const r = 2.2 + rnd() * 0.8, legs = 3.2, th = 4 + rnd();
      for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; bar(V(s.x + Math.cos(a) * r * 0.8, base, s.z + Math.sin(a) * r * 0.8), V(s.x + Math.cos(a) * r * 0.8, base + legs, s.z + Math.sin(a) * r * 0.8), 0.12, mats.grey); }
      add(new THREE.CylinderGeometry(r, r * 1.05, th, 14), mats.wood, at(s.x, base + legs + th / 2, s.z));
      add(new THREE.ConeGeometry(r * 1.08, 1.6, 14), mats.tank, at(s.x, base + legs + th + 0.8, s.z));
      for (const y of [0.25, 0.5, 0.75]) add(new THREE.TorusGeometry(r * 1.02, 0.05, 4, 16).rotateX(Math.PI / 2), mats.grey, at(s.x, base + legs + th * y, s.z), 0);
      world.add(column(s.x, s.z, base + legs, r, th, 'water tank'));
      return;
    }
    const H = clamp(s.height, 12, 60), r = clamp(s.radius || H * 0.22, 4, 12), th = r * 0.9;
    const legH = H - th;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU;
      bar(V(s.x + Math.cos(a) * r * 1.1, base, s.z + Math.sin(a) * r * 1.1), V(s.x + Math.cos(a) * r * 0.8, base + legH, s.z + Math.sin(a) * r * 0.8), 0.3, mats.steel, 0.02);
      world.add(column(s.x + Math.cos(a) * r * 1.05, s.z + Math.sin(a) * r * 1.05, base, 0.4, legH * 0.5, 'water tower leg'));
    }
    bar(V(s.x, base, s.z), V(s.x, base + legH, s.z), 0.8, mats.steel);
    // the tank: a fat lens, its rim a gallery with a railing you can grind all the way round
    const lens = new THREE.SphereGeometry(r, 18, 10); lens.scale(1, 0.55, 1);
    add(lens, mats.white, at(s.x, base + legH + th * 0.5, s.z));
    add(new THREE.CylinderGeometry(r * 1.25, r * 1.25, 0.2, 20), mats.grey, at(s.x, base + legH + th * 0.5, s.z));
    world.add(disc(s.x, s.z, base + legH + th * 0.5 + 0.1, r * 1.25, 'water tower gallery', r * 0.98));
    world.add(column(s.x, s.z, base + legH, r * 0.98, th, 'water tank'));
    ringRail(s.x, s.z, base + legH + th * 0.5 + 1.05, r * 1.23, 'water tower rail', 16);
    padAt(around(s.x, s.z, r * 1.25 + 2), base + legH + th * 0.5 + 0.1, 0, { x: s.x, z: s.z, r: r * 1.12 });
  }

  /** a ring of grind rails with posts */
  function ringRail(x: number, z: number, y: number, r: number, name: string, n = 14) {
    let prev = V(x + r, y, z);
    for (let k = 1; k <= n; k++) {
      const a = (k / n) * TAU, p = V(x + Math.cos(a) * r, y, z + Math.sin(a) * r);
      world.addRail(new Rail(prev, p, name, 'rail'));
      bar(prev, p, 0.05, mats.grey);
      bar(V(p.x, y - 0.95, p.z), p, 0.03, mats.grey);
      prev = p;
    }
  }

  function chimney(s: Structure, base: number) {
    const H = clamp(s.height, 15, 200), r0 = clamp(s.radius || H * 0.045, 1.2, 6), r1 = r0 * 0.6;
    add(new THREE.CylinderGeometry(r1, r0, H, 14, 1), mats.brick, at(s.x, base + H / 2, s.z));
    for (const y of [0.92, 0.97]) add(new THREE.CylinderGeometry(r1 * 1.12, r1 * 1.12, H * 0.012, 14), mats.concrete, at(s.x, base + H * y, s.z));
    // red and white bands near the top of the tall ones, for the planes
    if (H > 60) for (const y of [0.84, 0.88]) add(new THREE.CylinderGeometry(r1 * 1.06, r1 * 1.08, H * 0.02, 14), mats.red, at(s.x, base + H * y, s.z));
    add(new THREE.SphereGeometry(0.22, 6, 5), mats.beacon, at(s.x + r1, base + H + 0.2, s.z), 0);
    world.add(column(s.x, s.z, base, r0, H, 'chimney'));
  }

  function lighthouse(s: Structure, base: number) {
    const H = clamp(s.height, 10, 60), r0 = clamp(H * 0.14, 2.2, 6), r1 = r0 * 0.7, n = 6;
    for (let k = 0; k < n; k++) {
      const y0 = (k / n) * H * 0.82, y1 = ((k + 1) / n) * H * 0.82;
      const ra = r0 + (r1 - r0) * (k / n), rb = r0 + (r1 - r0) * ((k + 1) / n);
      add(new THREE.CylinderGeometry(rb, ra, y1 - y0, 16), k % 2 ? mats.white : mats.red, at(s.x, base + (y0 + y1) / 2, s.z));
    }
    const gy = base + H * 0.82;
    add(new THREE.CylinderGeometry(r1 * 1.55, r1 * 1.55, 0.25, 18), mats.grey, at(s.x, gy, s.z));
    world.add(disc(s.x, s.z, gy + 0.12, r1 * 1.55, 'lighthouse gallery', r1 * 0.9));
    ringRail(s.x, s.z, gy + 1.1, r1 * 1.5, 'lighthouse rail', 14);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(r1 * 0.7, r1 * 0.7, H * 0.1, 12), mats.glow);
    lamp.position.set(s.x, gy + H * 0.05 + 0.1, s.z);
    group.add(lamp);
    add(new THREE.ConeGeometry(r1 * 0.85, H * 0.08, 12), mats.red, at(s.x, gy + H * 0.14, s.z));
    world.add(column(s.x, s.z, base, r0, H * 0.82, 'lighthouse'));
    // a sweeping beam at night
    const beam = new THREE.Mesh(new THREE.ConeGeometry(4, 60, 10, 1, true).rotateZ(Math.PI / 2).translate(30, 0, 0), new THREE.MeshBasicMaterial({ color: 0xfff0b0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.copy(lamp.position);
    beam.userData.beam = true;
    group.add(beam);
    spinners.push({ obj: beam, speed: 0.9 });
    padAt(around(s.x, s.z, r0 + 2), gy + 0.12, 0, { x: s.x, z: s.z, r: r1 * 1.25 });
  }

  function coolingTower(s: Structure, base: number) {
    const H = clamp(s.height, 40, 200), R = clamp(s.radius || H * 0.4, 15, 60);
    const pts: THREE.Vector2[] = [];
    for (let k = 0; k <= 12; k++) {
      const t = k / 12, y = t * H;
      const r = R * (0.62 + 0.38 * Math.pow((t - 0.72) / 0.72, 2)) * (t > 0.72 ? 1 : 1);
      pts.push(new THREE.Vector2(r, y));
    }
    const geo = new THREE.LatheGeometry(pts, 32);
    add(geo, mats.concrete, at(s.x, base, s.z));
    // inside wall too, so it's not paper thin from above
    const inner = new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p.x - 0.4, p.y)), 32);
    inner.scale(-1, 1, 1);
    add(inner, mats.grey, at(s.x, base, s.z), 0);
    const rTop = pts[12].x;
    // the lip: a ring of coping, if you ever get up there
    let prev = V(s.x + rTop - 0.2, base + H, s.z);
    for (let k = 1; k <= 32; k++) {
      const a = (k / 32) * TAU, p = V(s.x + Math.cos(a) * (rTop - 0.2), base + H, s.z + Math.sin(a) * (rTop - 0.2));
      world.addRail(new Rail(prev, p, 'cooling tower lip', 'coping'));
      prev = p;
    }
    // collision: the shell as a ring wall, open in the middle
    const rb = pts[0].x;
    world.add(new Oriented(s.x, s.z, 0, base, -rb, rb, -rb, rb, (u, v) => { const d = Math.hypot(u, v); const t = clamp(1 - (rb - d) / (rb * 0.4), 0, 1); return d <= rb && d >= rb - 1.5 ? H * t : -Infinity; }, 'cooling tower'));
  }

  function needle(s: Structure, base: number) {
    // TV / observation tower: a concrete shaft with a pod and an open deck
    const H = clamp(s.height, 30, 600), r = clamp(H * 0.025, 2.5, 9), podY = base + H * 0.72, podR = r * 3;
    add(new THREE.CylinderGeometry(r * 0.75, r * 1.25, H * 0.9, 14), mats.concrete, at(s.x, base + H * 0.45, s.z));
    add(new THREE.CylinderGeometry(podR, podR * 0.7, H * 0.05, 20), mats.white, at(s.x, podY, s.z));
    add(new THREE.CylinderGeometry(podR * 1.02, podR * 1.02, H * 0.015, 20), mats.glow, at(s.x, podY + H * 0.01, s.z), 0);
    add(new THREE.CylinderGeometry(podR * 0.7, podR, H * 0.03, 20), mats.white, at(s.x, podY + H * 0.04, s.z));
    world.add(disc(s.x, s.z, podY + H * 0.055, podR * 0.7, 'observation deck'));
    ringRail(s.x, s.z, podY + H * 0.055 + 1, podR * 0.68, 'observation rail', 18);
    bar(V(s.x, base + H * 0.9, s.z), V(s.x, base + H, s.z), r * 0.25, mats.red);
    add(new THREE.SphereGeometry(0.5, 6, 5), mats.beacon, at(s.x, base + H + 0.4, s.z), 0);
    world.add(column(s.x, s.z, base, r * 1.25, H * 0.9, s.name ?? 'tower'));
  }

  function lattice(s: Structure, base: number) {
    // a four-legged steel lattice tower, tapering
    const H = clamp(s.height, 20, 400), w0 = clamp(H * 0.09, 3, 18), w1 = 1.2;
    const half = (y: number) => (w0 + (w1 - w0) * (y / H)) / 2;
    const cs: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const P = (k: number, y: number) => V(s.x + cs[k % 4][0] * half(y), base + y, s.z + cs[k % 4][1] * half(y));
    for (let k = 0; k < 4; k++) bar(P(k, 0), P(k, H), 0.12 + w0 * 0.01, k % 2 ? mats.red : mats.white, 0.02);
    const n = Math.max(6, Math.round(H / 6));
    for (let i = 0; i < n; i++) {
      const y0 = (i / n) * H, y1 = ((i + 1) / n) * H;
      for (let k = 0; k < 4; k++) { bar(P(k, y0), P(k + 1, y1), 0.06, mats.steel); bar(P(k + 1, y0), P(k, y1), 0.06, mats.steel); }
    }
    add(new THREE.SphereGeometry(0.4, 6, 5), mats.beacon, at(s.x, base + H + 0.3, s.z), 0);
    for (let k = 0; k < 4; k++) { const p = P(k, 0); world.add(column(p.x, p.z, base, 0.4, H * 0.5, 'tower leg')); }
  }

  function antenna(s: Structure, base: number, H: number) {
    bar(V(s.x, base, s.z), V(s.x, base + H, s.z), 0.12, mats.steel, 0.02);
    for (let y = H * 0.4; y < H; y += H * 0.25) for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU + y;
      add(new THREE.BoxGeometry(0.25, 1.1, 0.12), mats.white, at(s.x + Math.cos(a) * 0.3, base + y, s.z + Math.sin(a) * 0.3, -a), 0);
    }
    add(new THREE.SphereGeometry(0.15, 6, 5), mats.beacon, at(s.x, base + H + 0.1, s.z), 0);
    world.add(column(s.x, s.z, base, 0.25, H, 'antenna'));
  }

  function mast(s: Structure, base: number) {
    // a slim guyed mast: the guy wires are long steep grinds down to the ground
    const H = clamp(s.height, 15, 300), r = clamp(H * 0.006, 0.25, 1);
    bar(V(s.x, base, s.z), V(s.x, base + H, s.z), r, mats.red, 0.02);
    for (let y = H / 7; y < H; y += H / 7) add(new THREE.CylinderGeometry(r * 1.4, r * 1.4, H / 14, 8), mats.white, at(s.x, base + y + H / 28, s.z));
    add(new THREE.SphereGeometry(0.4, 6, 5), mats.beacon, at(s.x, base + H + 0.3, s.z), 0);
    world.add(column(s.x, s.z, base, Math.max(0.5, r), H, 'mast'));
    const yaw = rnd() * TAU;
    for (let k = 0; k < 3; k++) {
      const a = yaw + (k / 3) * TAU, d = Math.min(H * 0.45, 60);
      const ax = s.x + Math.cos(a) * d, az = s.z + Math.sin(a) * d;
      if (!inside(ax, az, 1) || !openGround(world, ax, az)) continue;
      const top = V(s.x, base + Math.min(H * 0.6, 40), s.z), foot = V(ax, world.terrainAt(ax, az) + 0.3, az);
      bar(top, foot, 0.03, mats.grey);
      world.addRail(new Rail(foot, top, 'guy wire', 'wire'));
      add(new THREE.BoxGeometry(0.8, 0.5, 0.8), mats.concrete, at(ax, foot.y - 0.05, az), 0.02);
    }
  }

  function windmill(s: Structure, base: number) {
    const H = clamp(s.height, 8, 40), r0 = clamp(s.radius || H * 0.28, 3, 9), r1 = r0 * 0.6;
    add(new THREE.CylinderGeometry(r1, r0, H, 8), mats.wood, at(s.x, base + H / 2, s.z));
    add(new THREE.ConeGeometry(r1 * 1.15, H * 0.22, 8), mats.tank, at(s.x, base + H + H * 0.1, s.z));
    // the stage: an octagonal gallery halfway up, as on Dutch smock mills
    const gy = base + H * 0.35;
    add(new THREE.CylinderGeometry(r0 * 1.35, r0 * 1.35, 0.25, 8), mats.wood, at(s.x, gy, s.z));
    world.add(disc(s.x, s.z, gy + 0.12, r0 * 1.35, 'windmill stage'));
    ringRail(s.x, s.z, gy + 1.05, r0 * 1.3, 'windmill rail', 8);
    world.add(column(s.x, s.z, base, r0 * 0.95, H, 'windmill'));
    // sails, turning
    const yaw = rnd() * TAU;
    const hub = new THREE.Group();
    hub.position.set(s.x + Math.cos(yaw) * (r1 + 0.6), base + H * 0.95, s.z + Math.sin(yaw) * (r1 + 0.6));
    hub.rotation.y = -yaw + Math.PI / 2;
    const rotor = new THREE.Group();
    const L = H * 0.75;
    for (let k = 0; k < 4; k++) {
      const arm = new THREE.Group();
      arm.rotation.z = (k / 4) * TAU;
      const spar = new THREE.Mesh(new THREE.BoxGeometry(0.25, L, 0.25).translate(0, L / 2, 0), mats.wood);
      const sail = new THREE.Mesh(new THREE.BoxGeometry(L * 0.16, L * 0.8, 0.06).translate(L * 0.1, L * 0.55, 0), mats.sail);
      arm.add(spar, sail);
      rotor.add(arm);
    }
    hub.add(rotor);
    group.add(hub);
    spinners.push({ obj: rotor, speed: 0.6 });
    padAt(around(s.x, s.z, r0 + 2), gy + 0.12, 0, { x: s.x, z: s.z, r: r0 * 1.15 });
  }

  // ---- public art ---------------------------------------------------------------------------
  type ArtSpot = { x: number; z: number; art: string; name?: string; h?: number; w?: number; fig?: StatueTags };
  const pieces: ArtSpot[] = md.pois.filter((p) => p.sub === 'artwork').map((p) => ({ x: p.x, z: p.z, art: p.art ?? 'sculpture', name: p.name, h: p.h, w: p.w, fig: p.fig }));
  // (the biggest first: they matter most, and there's a limit)
  pieces.sort((a, b) => Math.max(b.h ?? 0, 12) - Math.max(a.h ?? 0, 12));
  pieces.unshift(...demoArt);
  for (const l of md.artLines) {
    const closed = l.pts.length >= 8 && Math.hypot(l.pts[0] - l.pts[l.pts.length - 2], l.pts[1] - l.pts[l.pts.length - 1]) < 0.1;
    if (/mural|graffiti|painting/.test(l.art)) {
      // a mural drawn along its wall: use the middle of the line
      const n = l.pts.length / 2, k = Math.floor(n / 2) - (n % 2 ? 0 : 1);
      const x = (l.pts[k * 2] + l.pts[Math.min(n - 1, k + 1) * 2]) / 2, z = (l.pts[k * 2 + 1] + l.pts[Math.min(n - 1, k + 1) * 2 + 1]) / 2;
      pieces.push({ x, z, art: 'mural', name: l.name });
    } else if (closed) {
      const ring = l.pts.slice(0, -2), [x, z] = ringCentroid(ring);
      pieces.push({ x, z, art: l.art, name: l.name, w: Math.sqrt(Math.abs(ringArea(ring))) });
    }
  }
  const cast = new Map<number, THREE.Material>();
  const castIn = (hex: number) => { let m = cast.get(hex); if (!m) cast.set(hex, (m = toon(hex, { bands: 3, rim: 0.3, rimColor: 0xffffff }))); return m; };
  const say = (p: ArtSpot) => p.fig?.words.length ? p.fig.words : [p.name];
  const STATUE = /statue|bust|sculpture|stone|installation|artwork|relief/;
  let statues = 0, sculpts = 0, carvings = 0;
  const muralTex: THREE.CanvasTexture[] = [];
  let monuments = 0;
  const placed: { x: number; z: number }[] = [];
  // (a figure's real height and the way it faces, once it's been stood up)
  let stood: { top: number; yaw: number } | null = null;
  const made = (what: string, p: ArtSpot, h: number, r: number) => {
    const y = world.terrainAt(p.x, p.z);
    works.push({ what, x: p.x, y, z: p.z, h: stood ? stood.top - y : h, r, name: p.name, yaw: stood?.yaw }); stood = null;
  };
  // sculptures on cliffs (see carving), found first so their neighbours join them
  const slope = (x: number, z: number) => Math.hypot(world.terrainAt(x + 20, z) - world.terrainAt(x - 20, z), world.terrainAt(x, z + 20) - world.terrainAt(x, z - 20)) / 40;
  const cliffs = pieces.filter((p) => STATUE.test(p.art) && inside(p.x, p.z, 3) && slope(p.x, p.z) >= 0.75);
  for (const p of pieces) {
    if (!inside(p.x, p.z, 3)) continue;
    if (/mural|graffiti|painting/.test(p.art)) { if (murals.length < 40) mural(p); continue; }
    if (/^(obelisk|monument|cross|column)$/.test(p.art)) {
      // the same monument mapped as a footprint and a point, or twice over: once is enough
      if (monuments >= 40 || placed.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < Math.max(4, (p.w ?? 0) * 0.7))) continue;
      const big = p.art === 'obelisk' && (p.h ?? 0) > 25;
      if (!openGround(world, p.x, p.z, big ? 0.5 : 1.2) || (!big && roads.clearance(p.x, p.z) < 1)) continue;
      placed.push(p);
      monuments++;
      if (p.art === 'obelisk') obelisk(p); else if (p.art === 'column') victoryColumn(p); else if (p.art === 'cross') cross(p); else stele(p);
      made(p.art, p, clamp(p.h ?? 9, 3, 180), Math.max(1.5, (p.w ?? 0) / 2));
      continue;
    }
    if (!STATUE.test(p.art) || statues + sculpts >= 70) continue;
    // a sculpture mapped on a cliff is carved into it (Mount Rushmore, Stone Mountain, Crazy Horse)
    if (carvings < 8 && carving(p)) { carvings++; made('carving', p, 18, 12); continue; }
    // a statue mapped with a big footprint is a monument on a tall pedestal (the map's outline is the
    // authority on where it stands, so the road check doesn't apply)
    if (p.fig?.min && p.fig.min > 0.5) { raisedStatue(p); statues++; made('statue', p, p.h ?? 8, Math.max(2, (p.w ?? 0) / 2)); continue; }
    const grand = /statue/.test(p.art) && ((p.w ?? 0) >= 6 || (p.h ?? 0) > 7);
    if (!openGround(world, p.x, p.z, 1.6) || (!grand && roads.clearance(p.x, p.z) < 1)) continue;
    if (grand) { grandStatue(p); statues++; made('statue', p, p.h ?? 9, Math.max(2, (p.w ?? 0) / 2)); continue; }
    if (/statue|bust/.test(p.art) || (p.art === 'artwork' && rnd() < 0.5)) { statue(p, /bust/.test(p.art)); statues++; made(/bust/.test(p.art) ? 'bust' : 'statue', p, /bust/.test(p.art) ? 2 : 3.4, 1.2); } else { sculpture(p); sculpts++; made('sculpture', p, 3.4, 1.8); }
  }
  counts.statues = statues; counts.sculptures = sculpts; counts.carvings = carvings; counts.monuments = monuments;

  /** a tapering four-sided shaft and its pyramidion, on a stepped base you can grind */
  function obelisk(p: ArtSpot) {
    const h = clamp(p.h ?? 9 + rnd() * 8, 3, 180);
    const w = clamp(p.w ? p.w * 0.95 : h / 10, 0.6, h / 6);
    const yaw = rnd() * TAU;
    const baseH = Math.min(3, 0.4 + h * 0.03), bw = w * 1.7 + 0.6;
    const top = plinth(p.x, p.z, yaw, bw, bw, baseH);
    const shaft = h - baseH, cap = w * 0.9;
    const m = at(p.x, top, p.z, -yaw + Math.PI / 4);
    const r0 = w / Math.SQRT2, r1 = r0 * 0.68;
    add(new THREE.CylinderGeometry(r1, r0, shaft - cap, 4, 1).translate(0, (shaft - cap) / 2, 0), mats.stone, m);
    add(new THREE.ConeGeometry(r1, cap, 4).translate(0, shaft - cap / 2, 0), mats.bronze, m);
    world.add(column(p.x, p.z, top, w * 0.5, shaft, p.name ?? 'obelisk'));
  }

  /** a memorial stone: a slab on a low step */
  function stele(p: ArtSpot) {
    const yaw = rnd() * TAU, h = clamp(p.h ?? 2.2 + rnd() * 1.5, 1, 12);
    const top = plinth(p.x, p.z, yaw, 2.4, 1.6, 0.4);
    const sw = Math.min(1.8, 0.8 + h * 0.2);
    add(new THREE.BoxGeometry(sw, h, 0.45).translate(0, h / 2, 0), mats.stone, at(p.x, top, p.z, -yaw));
    add(new THREE.BoxGeometry(sw + 0.16, 0.18, 0.6).translate(0, h + 0.09, 0), mats.stone, at(p.x, top, p.z, -yaw));
    world.add(new Oriented(p.x, p.z, yaw, top, -sw / 2, sw / 2, -0.25, 0.25, () => h + 0.18, p.name ?? 'memorial'));
  }

  /** a stone cross on a stepped base */
  function cross(p: ArtSpot) {
    const yaw = rnd() * TAU, h = clamp(p.h ?? 3.5, 1.5, 15);
    const top = plinth(p.x, p.z, yaw, 1.8, 1.8, 0.5);
    const m = at(p.x, top, p.z, -yaw), t = 0.16 + h * 0.03;
    add(new THREE.BoxGeometry(t, h, t).translate(0, h / 2, 0), mats.stone, m);
    add(new THREE.BoxGeometry(h * 0.45, t, t).translate(0, h * 0.72, 0), mats.stone, m);
    world.add(column(p.x, p.z, top, t, h, p.name ?? 'cross'));
  }

  /** a column with a figure on top */
  function victoryColumn(p: ArtSpot) {
    const yaw = rnd() * TAU, h = clamp(p.h ?? 12 + rnd() * 10, 5, 60), r = 0.35 + h * 0.025;
    const top = plinth(p.x, p.z, yaw, r * 4 + 0.8, r * 4 + 0.8, Math.min(2.5, 0.6 + h * 0.04));
    const m = at(p.x, top, p.z, -yaw), shaft = h * 0.88;
    add(new THREE.CylinderGeometry(r * 0.88, r, shaft, 12).translate(0, shaft / 2, 0), mats.stone, m);
    add(new THREE.BoxGeometry(r * 2.6, r * 0.5, r * 2.6).translate(0, shaft + r * 0.25, 0), mats.stone, m);
    figure({ ...p, fig: undefined }, top + shaft + r * 0.5, rnd() * TAU, h - shaft - r * 0.5);
    world.add(column(p.x, p.z, top, r, shaft, p.name ?? 'column'));
  }

  function plinth(x: number, z: number, yaw: number, w: number, d: number, h: number) {
    const base = world.terrainAt(x, z);
    add(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), mats.plinth, at(x, base, z, -yaw));
    add(new THREE.BoxGeometry(w + 0.2, 0.12, d + 0.2).translate(0, h - 0.06, 0), mats.stone, at(x, base, z, -yaw));
    world.add(new Oriented(x, z, yaw, base, -w / 2 - 0.1, w / 2 + 0.1, -d / 2 - 0.1, d / 2 + 0.1, () => h, 'plinth'));
    // all four top edges are coping
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const P = (u: number, v: number) => V(x + u * c - v * s, base + h + 0.02, z + u * s + v * c);
    const cs: [number, number][] = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
    for (let k = 0; k < 4; k++) { const a = P(...cs[k]), b = P(...cs[(k + 1) % 4]); if (!world.railHitsWall(a, b)) world.addRail(new Rail(a, b, 'plinth', 'coping')); }
    return base + h;
  }

  /** which way a statue looks: as mapped, else toward the nearest way past it */
  function looks(p: ArtSpot) {
    // (a bearing runs clockwise from north; a figure's face points along (sin a, cos a), south being +z)
    if (p.fig?.dir !== undefined) return Math.PI - p.fig.dir;
    for (let r = 0; r <= 60; r += 10) for (let i = 0; i < (r ? 8 : 1); i++) {
      const a = (i * TAU) / 8, x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r, q = roads.nearest(x, z);
      if (q && q.d < 12) return r ? a : (q.side > 0 ? Math.PI : 0) - q.ang;
    }
    return rnd() * TAU;
  }

  /** a figure H metres tall (raised arms and all) with its feet at y, facing `face` */
  function figure(p: ArtSpot, y: number, face: number, H: number, kind = figureFor(say(p), /bust/.test(p.art))) {
    const k = rnd(), parts = buildFigure(kind, H > 15 ? 18 : H > 5 ? 12 : 8, k);
    const box = new THREE.Box3(), one = new THREE.Box3();
    for (const q of parts) { q.g.computeBoundingBox(); box.union(one.copy(q.g.boundingBox!)); }
    const s = H / box.max.y, m = at(p.x, y, p.z, face), tint = mappedColour(p.fig?.colour);
    const hex = tint ? tint.getHex() : statueColour(p.fig?.material, kind, k * 7 % 1), deep = new THREE.Color(hex).multiplyScalar(0.76).getHex();
    const main = castIn(hex), shade = castIn(deep), ink = clamp(H * 0.007, 0.015, 0.22);
    for (const q of parts) add(q.g.scale(s, s, s), q.slot === 'main' ? main : q.slot === 'glow' ? mats.glow : shade, m, ink);
    stood = { top: y + H, yaw: face };
    const name = p.name ?? 'statue', person = /^(torch|arms|veiled|sword|angel|person|bust|seated)$/.test(kind);
    if (person) world.add(column(p.x, p.z, y, (kind === 'bust' ? 0.24 : kind === 'seated' ? 0.42 : 0.27) * s, (kind === 'bust' ? 0.78 : kind === 'seated' ? 1.45 : 1.74) * s, name));
    else if (kind === 'buddha') world.add(column(p.x, p.z, y, 0.58 * s, 0.6 * s, name)), world.add(column(p.x, p.z, y, 0.26 * s, H, name));
    else { const w = Math.min(box.max.x, 0.5) * 0.8 * s; world.add(new Oriented(p.x, p.z, -face, y, -w, w, box.min.z * 0.9 * s, box.max.z * 0.85 * s, () => H * 0.72, name)); }
    // big outstretched arms are there to be ground
    if (kind === 'arms' && s > 2) {
      const c = Math.cos(face), n = Math.sin(face), P = (u: number) => V(p.x + u * s * c, y + 1.51 * s, p.z - u * s * n);
      world.addRail(new Rail(P(-0.95), P(0.95), name, 'coping'));
    }
    return kind;
  }

  /** a tall pedestal from the ground up to where the map says the feet are */
  function pedestal(p: ArtSpot, yaw: number, W: number, top: number) {
    const y0 = world.terrainAt(p.x, p.z), ph = top - y0, m = at(p.x, y0, p.z, -yaw);
    add(new THREE.CylinderGeometry(W * 0.5, W * 0.62, ph, 4, 1).rotateY(Math.PI / 4).scale(1.414, 1, 1.414).translate(0, ph / 2, 0), mats.plinth, m);
    const cap = clamp(ph * 0.06, 0.3, 2), foot = clamp(ph * 0.1, 0.4, 3);
    add(new THREE.BoxGeometry(W * 1.14, cap, W * 1.14).translate(0, ph - cap / 2, 0), mats.stone, m);
    add(new THREE.BoxGeometry(W * 1.4, foot, W * 1.4).translate(0, foot / 2, 0), mats.stone, m);
    world.add(new Oriented(p.x, p.z, yaw, y0, -W * 0.7, W * 0.7, -W * 0.7, W * 0.7, () => foot, 'pedestal'));
    world.add(new Oriented(p.x, p.z, yaw, y0, -W * 0.57, W * 0.57, -W * 0.57, W * 0.57, () => ph, 'pedestal'));
  }

  /** a statue whose feet are up in the air: on whatever stands under it, or a pedestal of its own */
  function raisedStatue(p: ArtSpot) {
    const min = p.fig!.min!, want = world.terrainAt(p.x, p.z) + min, face = looks(p);
    const H = clamp(p.h && p.h > min + 0.5 ? p.h - min : clamp((p.w ?? 1) * 2.4, 2, 40), 0.8, 200);
    const under = world.groundAt(p.x, p.z, want + 4);
    let feet = under;
    if (under < want - 6) { pedestal(p, -face, clamp(p.w ?? H * 0.35, H * 0.25, H * 0.6), want); feet = want; }
    figure(p, feet, face, H);
  }

  /**
   * A monument statue (Place de la République's Marianne, a general on his column base): a wide
   * step all round you can grind, a tall pedestal, and the figure on top, sized to the footprint
   * the map draws (or to its height tag).
   */
  function grandStatue(p: ArtSpot) {
    const face = looks(p), h = p.h && p.h > 4 ? p.h : 0, W = clamp(h > 20 ? Math.max((p.w ?? 0) * 0.8, h * (figureFor(say(p)) === 'buddha' ? 0.8 : 0.3)) : (p.w ?? 6) * 0.8, 4, 60);
    const low = clamp(h * 0.04, 1.1, 3), step = plinth(p.x, p.z, -face, W, W, low);
    // a colossus is mostly statue; a general on a square is half pedestal
    const ph = h ? (h - low) * (h > 20 ? 0.16 : 0.42) : clamp(W * 0.9, 3, 16), H = h ? h - low - ph : clamp(W * 0.62, 3.2, 10);
    // (a seated Buddha's lotus is nearly as wide as it's tall)
    const pw = clamp(Math.max(W * 0.42, H * (figureFor(say(p)) === 'buddha' ? 0.9 : 0.36)), 2, W * 0.95);
    const m0 = at(p.x, step, p.z, face);
    add(new THREE.BoxGeometry(pw, ph, pw).translate(0, ph / 2, 0), mats.plinth, m0);
    add(new THREE.BoxGeometry(pw + 0.5, 0.5, pw + 0.5).translate(0, ph - 0.25, 0), mats.stone, m0);
    add(new THREE.BoxGeometry(pw + 0.4, 0.6, pw + 0.4).translate(0, 0.3, 0), mats.stone, m0);
    world.add(new Oriented(p.x, p.z, -face, step, -pw / 2 - 0.25, pw / 2 + 0.25, -pw / 2 - 0.25, pw / 2 + 0.25, () => ph, 'pedestal'));
    figure(p, step + ph, face, H);
  }

  function statue(p: ArtSpot, bust: boolean) {
    const face = looks(p), kind = figureFor(say(p), bust), wide = /^(rider|sphinx|lion|bull|horse|elephant|bear|dog)$/.test(kind);
    const total = p.h && p.h > 0.8 ? p.h : 0;
    const h = total ? clamp(total * 0.35, 0.3, 1.8) : bust ? 1.3 : 1.1 + rnd() * 0.6, w = bust ? 1 : 2.4 + rnd() * 1.2;
    const H = total ? total - h : bust ? 1.1 : kind === 'rider' ? 3.6 : wide ? 2.1 : 2.3 + rnd() * 0.7;
    const top = plinth(p.x, p.z, -face, w, wide ? Math.max(w, H * (kind === 'sphinx' ? 2 : 1.05)) : w, h);
    figure(p, top, face, H, kind);
  }

  /**
   * A colossal head carved out of a mountainside, facing down the slope. Only where the ground
   * there is a cliff (rises over 30 m across 40 m); returns false elsewhere.
   */
  function carving(p: ArtSpot): boolean {
    const t = (x: number, z: number) => world.terrainAt(x, z);
    const gx = (t(p.x + 20, p.z) - t(p.x - 20, p.z)) / 40, gz = (t(p.x, p.z + 20) - t(p.x, p.z - 20)) / 40;
    const g = Math.hypot(gx, gz);
    // a neighbour of a carving is part of the same rock face even where the grid has smoothed it
    const near = cliffs.some((q) => q !== p && Math.hypot(q.x - p.x, q.z - p.z) < 45);
    if (g < (near ? 0.3 : 0.75)) return false;
    const fx = -gx / g, fz = -gz / g; // downhill: the way the face looks
    const H = clamp(p.h ?? 17, 8, 30), y0 = t(p.x, p.z);
    // set back into the rock so the slope swallows the back of the head
    const cx = p.x - fx * H * 0.15, cz = p.z - fz * H * 0.15;
    const m = at(cx, y0, cz, Math.atan2(fx, fz));
    const r = H / 2, k = Math.floor(rnd() * 4);
    const GR = mats.granite, D = mats.graniteDark;
    const parts: [THREE.BufferGeometry, THREE.Material][] = [
      [new THREE.SphereGeometry(r * 0.78, 14, 10).scale(0.9, 1.25, 0.95).translate(0, r * 1.05, -r * 0.1), GR], // the head
      [new THREE.BoxGeometry(r * 1.2, r * 0.22, r * 0.4).translate(0, r * 1.38, r * 0.55), GR], // brow
      [new THREE.ConeGeometry(r * 0.16, r * 0.5, 4).rotateX(-1.25).translate(0, r * 1.12, r * 0.78), GR], // nose
      [new THREE.SphereGeometry(r * 0.1, 8, 6).scale(1.3, 0.8, 0.5).translate(-r * 0.25, r * 1.26, r * 0.66), D], // eyes
      [new THREE.SphereGeometry(r * 0.1, 8, 6).scale(1.3, 0.8, 0.5).translate(r * 0.25, r * 1.26, r * 0.66), D],
      [new THREE.BoxGeometry(r * 0.5, r * 0.06, r * 0.1).translate(0, r * 0.78, r * 0.72), D], // mouth
      [new THREE.SphereGeometry(r * 0.45, 10, 8).scale(1, 0.85, 0.9).translate(0, r * 0.55, r * 0.35), GR], // jaw and chin
      [new THREE.SphereGeometry(r * 0.18, 8, 6).scale(0.5, 1.2, 0.9).translate(-r * 0.7, r * 1.1, 0), GR], // ears
      [new THREE.SphereGeometry(r * 0.18, 8, 6).scale(0.5, 1.2, 0.9).translate(r * 0.7, r * 1.1, 0), GR],
      [new THREE.CylinderGeometry(r * 0.55, r * 0.9, r * 0.7, 12).translate(0, r * 0.1, -r * 0.15), GR], // neck into the rock
    ];
    if (k === 0) parts.push([new THREE.SphereGeometry(r * 0.5, 10, 8).scale(1.1, 0.75, 0.8).translate(0, r * 0.5, r * 0.4), GR]); // a beard
    if (k === 1) parts.push([new THREE.BoxGeometry(r * 0.7, r * 0.12, r * 0.15).translate(0, r * 0.88, r * 0.74), GR]); // a moustache
    if (k === 2) parts.push([new THREE.SphereGeometry(r * 0.8, 12, 8, 0, TAU, 0, 1.2).scale(1, 0.7, 1).translate(0, r * 1.55, -r * 0.15), GR]); // swept-back hair
    for (const [geo, mat] of parts) add(geo, mat, m, 0.06);
    world.add(column(cx, cz, y0, r * 0.75, H * 1.15, p.name ?? 'carving'));
    return true;
  }

  function sculpture(p: ArtSpot) {
    const yaw = rnd() * TAU, kind = Math.floor(rnd() * 4), mat = art[Math.floor(rnd() * art.length)];
    const top = plinth(p.x, p.z, yaw, 2.2, 2.2, 0.45);
    const m = at(p.x, top, p.z, -yaw);
    if (kind === 0) { add(new THREE.TorusGeometry(1.1, 0.28, 10, 24).translate(0, 1.4, 0), mat, m); world.add(new Oriented(p.x, p.z, yaw, top, -1.4, 1.4, -0.3, 0.3, (u) => 1.4 + Math.sqrt(Math.max(0, 1.96 - u * u)), p.name ?? 'sculpture')); }
    else if (kind === 1) {
      for (let k = 0; k < 4; k++) add(new THREE.BoxGeometry(0.5, 0.9, 0.5).rotateY(k * 0.5).rotateZ(0.2 * (k % 2 ? 1 : -1)).translate(0, 0.45 + k * 0.85, 0), k % 2 ? mat : mats.stone, m);
      world.add(column(p.x, p.z, top, 0.45, 3.4, p.name ?? 'sculpture'));
    } else if (kind === 2) {
      add(new THREE.IcosahedronGeometry(1.1, 0).translate(0, 1.1, 0), mat, m);
      world.add(column(p.x, p.z, top, 1, 2.2, p.name ?? 'sculpture'));
    } else {
      // a big steel arc you can grind over
      const a = V(p.x - Math.cos(yaw) * 0.9, top + 0.05, p.z - Math.sin(yaw) * 0.9);
      let prev = a;
      for (let k = 1; k <= 8; k++) {
        const t = k / 8, ang = t * Math.PI;
        const q = V(p.x - Math.cos(yaw) * Math.cos(ang) * 0.9, top + 0.05 + Math.sin(ang) * 2.2, p.z - Math.sin(yaw) * Math.cos(ang) * 0.9);
        bar(prev, q, 0.12, mat, 0.02);
        world.addRail(new Rail(prev, q, p.name ?? 'sculpture', 'rail'));
        prev = q;
      }
    }
  }

  function mural(p: ArtSpot) {
    const best = nearestWall(world, infos, p.x, p.z, 15, 2.6, 7);
    if (!best) return;
    const w = Math.min(best.len * 0.9, 14), h = Math.min(w * 0.55, best.room - 0.8, 9);
    if (murals.some((m) => Math.hypot(m.x - best!.mx, m.z - best!.mz) < 4)) return;
    if (muralTex.length < 8) muralTex.push(muralTexture(seed + muralTex.length * 977));
    const tex = muralTex[murals.length % muralTex.length];
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), toon(0xffffff, { map: tex, bands: 3 }));
    (mesh.material as THREE.Material).polygonOffset = true;
    (mesh.material as THREE.Material).polygonOffsetFactor = -2;
    mesh.position.set(best.mx + best.nx * 0.05, best.tw + 0.4 + h / 2, best.mz + best.nz * 0.05);
    mesh.lookAt(mesh.position.x + best.nx, mesh.position.y, mesh.position.z + best.nz);
    group.add(mesh);
    works.push({ what: 'mural', x: mesh.position.x + best.nx * 0.5, y: best.tw + 0.4, z: mesh.position.z + best.nz * 0.5, h, r: w / 2, name: p.name, yaw: Math.atan2(best.nx, best.nz) });
    murals.push({ x: best.mx, z: best.mz, nx: best.nx, nz: best.nz, w });
    count('murals');
  }

  return {
    movers: spinners.map((s) => s.obj),
    group, works, murals, cranes, counts,
    update(dt) { for (const s of spinners) if (!s.obj.userData.beam || s.obj.visible) s.obj.rotation[s.obj.userData.beam ? 'y' : 'z'] += dt * s.speed; },
    setNight(k) {
      mats.glow.emissiveIntensity = 0.2 + k * 1.6;
      mats.beacon.emissiveIntensity = 0.6 + k * 1.4;
      for (const s of spinners) if (s.obj.userData.beam) { ((s.obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = k * 0.22; s.obj.visible = k > 0.05; }
    },
  };
}

export interface WallSpot { d: number; mx: number; mz: number; nx: number; nz: number; len: number; tw: number; room: number; ux: number; uz: number; bi: number; t: number }
/**
 * The nearest stretch of real building wall to (x, z) that faces open ground, with the point on
 * it centred on (x, z) as far as `half` either way allows.
 */
export function nearestWall(world: World, infos: BuildingInfo[], x: number, z: number, maxD: number, minRoom: number, half: number, cand?: Iterable<number>): WallSpot | null {
  let best: WallSpot | null = null;
  for (const bi of cand ?? infos.keys()) {
    const info = infos[bi];
    // (no shop signs or murals on a landmark: the gift shop inside doesn't put its name on the Capitol)
    if (info.b.landmark || Math.abs(info.cx - x) > 80 || Math.abs(info.cz - z) > 80) continue;
    const ring = info.b.outer, n = ring.length / 2;
    for (let e = 0; e < n; e++) {
      const f = (e + 1) % n, ax = ring[e * 2], az = ring[e * 2 + 1], bx = ring[f * 2], bz = ring[f * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 3.5) continue;
      const dx = (bx - ax) / len, dz = (bz - az) / len;
      const t = clamp((x - ax) * dx + (z - az) * dz, 1.5, len - 1.5);
      const qx = ax + dx * t, qz = az + dz * t, d = Math.hypot(x - qx, z - qz);
      if (d > maxD || (best && d >= best.d)) continue;
      const out = pointInRing(qx - dz * 0.05, qz + dx * 0.05, ring) ? -1 : 1;
      const nx = -dz * out, nz = dx * out;
      if (!openGround(world, qx + nx * 1.5, qz + nz * 1.5)) continue;
      const tw = world.terrainAt(qx + nx * 0.3, qz + nz * 0.3);
      const room = info.top - tw;
      if (room < minRoom || info.b.minHeight > 1) continue;
      const h = Math.min(len * 0.45, half);
      const tc = clamp(t, h, len - h);
      best = { d, mx: ax + dx * tc, mz: az + dz * tc, nx, nz, len, tw, room, ux: dx * out, uz: dz * out, bi, t: tc };
    }
  }
  return best;
}

/** a bright community mural: bands of colour, a big face or a sun, waves and dots */
function muralTexture(seed: number) {
  const r = mulberry32(seed);
  const c = document.createElement('canvas'); c.width = 512; c.height = 288;
  const g = c.getContext('2d')!;
  const pal = [['#ff5a8a', '#ffd23a', '#22c4e8', '#5a3aa8', '#fff4e0'], ['#2a9a6a', '#f2c84a', '#e8603a', '#1a3a6a', '#f8e8d0'], ['#ff2e88', '#22e4ff', '#b4ff3a', '#2a1a4a', '#ffffff'], ['#e84a3a', '#f8b82a', '#3a7ae8', '#f8f0e0', '#2a2a3a']][Math.floor(r() * 4)];
  const P = () => pal[Math.floor(r() * pal.length)];
  const grad = g.createLinearGradient(0, 0, 0, 288);
  grad.addColorStop(0, pal[0]); grad.addColorStop(1, pal[2]);
  g.fillStyle = grad; g.fillRect(0, 0, 512, 288);
  // rolling bands
  for (let k = 0; k < 4; k++) {
    g.fillStyle = P(); g.beginPath(); g.moveTo(0, 288);
    const y0 = 150 + k * 35 + r() * 20;
    for (let x = 0; x <= 512; x += 16) g.lineTo(x, y0 + Math.sin(x / (40 + r() * 30) + k) * 18);
    g.lineTo(512, 288); g.fill();
  }
  const kind = Math.floor(r() * 3);
  const cx = 140 + r() * 230, cy = 120;
  if (kind === 0) {
    // a big face in profile-ish
    g.fillStyle = P(); g.beginPath(); g.ellipse(cx, cy, 70, 90, 0, 0, TAU); g.fill();
    g.fillStyle = pal[3]; g.beginPath(); g.ellipse(cx - 25, cy - 15, 9, 13, 0, 0, TAU); g.ellipse(cx + 25, cy - 15, 9, 13, 0, 0, TAU); g.fill();
    g.strokeStyle = pal[3]; g.lineWidth = 7; g.beginPath(); g.arc(cx, cy + 20, 30, 0.2, Math.PI - 0.2); g.stroke();
    g.fillStyle = P(); for (let k = 0; k < 9; k++) { g.beginPath(); g.arc(cx - 80 + k * 20, cy - 85 - (k % 2) * 12, 18, 0, TAU); g.fill(); }
  } else if (kind === 1) {
    // a sun with rays
    g.fillStyle = P();
    for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a - 0.08) * 150, cy + Math.sin(a - 0.08) * 150); g.lineTo(cx + Math.cos(a + 0.08) * 150, cy + Math.sin(a + 0.08) * 150); g.fill(); }
    g.fillStyle = pal[4]; g.beginPath(); g.arc(cx, cy, 60, 0, TAU); g.fill();
  } else {
    // birds and flowers
    for (let k = 0; k < 7; k++) {
      const x = 40 + r() * 430, y = 30 + r() * 150, s = 14 + r() * 26;
      g.fillStyle = P();
      for (let j = 0; j < 6; j++) { const a = (j / 6) * TAU; g.beginPath(); g.arc(x + Math.cos(a) * s, y + Math.sin(a) * s, s * 0.7, 0, TAU); g.fill(); }
      g.fillStyle = pal[4]; g.beginPath(); g.arc(x, y, s * 0.6, 0, TAU); g.fill();
    }
    g.strokeStyle = pal[3]; g.lineWidth = 5;
    for (let k = 0; k < 5; k++) { const x = r() * 512, y = 20 + r() * 80; g.beginPath(); g.arc(x - 14, y, 14, Math.PI * 1.1, Math.PI * 1.9); g.arc(x + 14, y, 14, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); }
  }
  // dots and an ink border
  g.fillStyle = 'rgba(255,255,255,0.5)';
  for (let k = 0; k < 60; k++) { g.beginPath(); g.arc(r() * 512, r() * 288, 2 + r() * 4, 0, TAU); g.fill(); }
  g.strokeStyle = '#1a1030'; g.lineWidth = 8; g.strokeRect(4, 4, 504, 280);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
