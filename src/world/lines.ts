import { mulberry32 } from '../core/math';
import * as THREE from 'three';
import type { MapData } from '../geo/mapdata';
import type { BuildingInfo } from './buildings';
import { World, Oriented, Rail } from './collision';
import type { Batcher } from './batcher';
import type { RoadIndex } from './props';
import { openGround } from './props';
import { pointInRing } from '../geo/geom';
import { cylinderBetween } from './shapes';
import { toon } from '../render/toon';
import { PHYS } from '../config';

// Lines: the level design of street skating games, made from whatever the map has. Tony Hawk's
// parks are strings of gaps you can link without touching the ground; Jet Set Radio and Bomb Rush
// Cyberfunk run them up the buildings: a rail or a ramp off the street onto a roof, roof to roof
// over the alleys, a wire across the avenue, and a long rail back down to the street at speed.
//
// A line here is a walk over flat roofs that keeps heading roughly one way. Each hop between two
// roofs is bridged by what the gap needs, measured against the skater's own physics:
//   - close enough to ollie at cruising speed: nothing but a painted takeoff and an edge to grind;
//   - further, or up onto a higher roof: a launch pad aimed exactly at the next roof;
//   - wide streets: a wire, or a lift rail where the next roof is higher (it carries you up);
// then a way up from the street at the start (a bank ramp onto a low roof, a lift rail up a tall
// one, or a launch pad) and a long rail back down at the end, with a kicker where it lands.
// Chevrons painted along the way show where it goes. Every hop is a named gap (gaps.ts scores
// them); hitting most of a line's gaps in one combo scores the line.

export type GapKind = 'hop' | 'launch' | 'wire' | 'lift' | 'entry' | 'exit';
export interface LineGap { name: string; kind: GapKind; pts: number; line: number; from: string; to: string }
export interface LineRoof { ring: number[]; top: number; x0: number; z0: number; x1: number; z1: number }
export interface SkateLine {
  name: string; colour: string; gaps: LineGap[]; start: THREE.Vector3; roofs: number[];
  /** where it goes, for the map: x, z pairs from the start to the way down */
  path: number[];
}
export interface Lines {
  lines: SkateLine[];
  roofs: LineRoof[];
  /** rail -> key (`L<n>`) for the rails that belong to lines */
  railKey: Map<Rail, string>;
  /** `${from}>${to}` -> the gap */
  gaps: Map<string, LineGap>;
}

export interface LineTools {
  md: MapData; world: World; infos: BuildingInfo[]; roads: RoadIndex; B: Batcher; rnd: () => number; detail: number;
  freeOf(x: number, z: number, r: number): boolean;
  claim(x: number, z: number, r: number): void;
  clearRect(cx: number, cz: number, ang: number, u0: number, u1: number, v0: number, v1: number, roadGap?: number): boolean;
  addKicker(cx: number, cz: number, ang: number, width: number, H: number, len: number, art: THREE.Material, base?: number): void;
  addPad(px: number, pz: number, py: number, yaw: number, vy: number, h?: number): void;
  place(geo: THREE.BufferGeometry, mat: THREE.Material, cx: number, cz: number, ang: number, base: number, outline?: number): void;
  ramp(prof: (u: number) => number, len: number, v0: number, v1: number): { surface: THREE.BufferGeometry; caps: THREE.BufferGeometry };
  art: THREE.Material[]; rampBody: THREE.Material; postMat: THREE.Material;
  count(k: string): void;
}

const G = PHYS.gravity;
const RUN = PHYS.maxSpeed * PHYS.cruise; // an ordinary push on a roof
const STOCK = ['SKYLINE', 'ROOFTOP', 'HIGH ROAD', 'CHIMNEY', 'AERIAL', 'GUTTER', 'ANTENNA', 'SATELLITE', 'PIGEON', 'CLOTHESLINE', 'SKYLIGHT', 'WATER TANK', 'FIRE ESCAPE', 'NEON', 'HELIPAD', 'STRATO'];
const COLOURS = ['#22e4ff', '#ff2e88', '#ffd400', '#5cff6a', '#9a5cff', '#ff8a2e'];

/** how far an ollie at speed v carries before coming down dh lower (dh < 0: higher) */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * ex + (pz - az) * ez) / l2)) : 0;
  return Math.hypot(px - ax - ex * t, pz - az - ez * t);
}

function reach(v: number, dh: number) {
  const vy = PHYS.jumpSpeed, d = vy * vy + 2 * G * dh;
  return d < 0 ? 0 : (v * (vy + Math.sqrt(d))) / G;
}

export function* buildLines(T: LineTools): Generator<void, Lines> {
  const { world, infos, roads, B } = T;
  let rnd = T.rnd;
  const out: Lines = { lines: [], roofs: [], railKey: new Map(), gaps: new Map() };
  // flat roofs a skater can use
  const cands = infos.filter((i) => !i.pitched && !i.crowned && i.b.minHeight <= 1 && i.height >= 3 && i.height <= 45 && i.b.area >= 90);
  if (cands.length < 3) return out;
  const C = 40, grid = new Map<number, BuildingInfo[]>();
  const key = (x: number, z: number) => Math.floor(x / C) * 100003 + Math.floor(z / C);
  for (const i of cands) { const k = key(i.cx, i.cz); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(i); }
  const near = (x: number, z: number, r: number) => {
    const res: BuildingInfo[] = [];
    for (let gx = Math.floor((x - r) / C); gx <= Math.floor((x + r) / C); gx++) for (let gz = Math.floor((z - r) / C); gz <= Math.floor((z + r) / C); gz++) for (const i of grid.get(gx * 100003 + gz) ?? []) res.push(i);
    return res;
  };
  const inside = (i: BuildingInfo, x: number, z: number) => pointInRing(x, z, i.b.outer);
  /** from inside roof i, the last point on it heading (dx, dz) */
  const edgeOf = (i: BuildingInfo, x: number, z: number, dx: number, dz: number) => {
    let ex = x, ez = z;
    for (let s = 0.5; s < 90; s += 0.5) { const px = x + dx * s, pz = z + dz * s; if (!inside(i, px, pz)) break; ex = px; ez = pz; }
    return { x: ex, z: ez };
  };
  const clutterFree = (i: BuildingInfo, x: number, z: number, r: number) => {
    const it = i.roofItems ?? [];
    for (let k = 0; k < it.length; k += 3) if (Math.hypot(it[k] - x, it[k + 1] - z) < it[k + 2] + r) return false;
    return true;
  };

  interface Hop { to: BuildingInfo; dx: number; dz: number; ex: number; ez: number; lx: number; lz: number; gap: number; dh: number; depth: number }
  /** the hop from roof a (starting at x, z) toward roof b, or null when something's in the way */
  const hop = (a: BuildingInfo, x: number, z: number, b: BuildingInfo): Hop | null => {
    let dx = b.cx - x, dz = b.cz - z;
    const L = Math.hypot(dx, dz); if (L < 4) return null;
    dx /= L; dz /= L;
    const e = edgeOf(a, x, z, dx, dz);
    // (not across the hole its ramps come up through)
    if (a.garage) for (let s = 0, n = Math.hypot(e.x - x, e.z - z); s < n; s += 1) if (!clutterFree(a, x + dx * s, z + dz * s, 0.5)) return null;
    let lx = NaN, lz = NaN, gap = 0;
    for (let s = 0.5; s < 50; s += 0.5) {
      const px = e.x + dx * s, pz = e.z + dz * s;
      if (inside(b, px, pz)) { lx = px; lz = pz; gap = s; break; }
      // anything standing higher than the lower roof in between blocks it
      if (world.groundAt(px, pz) > Math.min(a.top, b.top) - 0.3 && !inside(a, px, pz)) return null;
    }
    if (isNaN(lx) || gap < 2.5) return null;
    const far = edgeOf(b, lx, lz, dx, dz);
    return { to: b, dx, dz, ex: e.x, ez: e.z, lx, lz, gap, dh: b.top - a.top, depth: Math.hypot(far.x - lx, far.z - lz) };
  };

  // ---- materials: chevrons painted in each line's colour, lift rails glowing green
  const chevron = (col: string) => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 64;
    const g = c.getContext('2d')!;
    g.lineJoin = 'miter'; g.lineCap = 'butt';
    for (const [w, s] of [[18, '#14082b'], [10, col]] as [number, string][]) {
      g.strokeStyle = s; g.lineWidth = w;
      g.beginPath(); g.moveTo(12, 50); g.lineTo(32, 18); g.lineTo(52, 50); g.stroke();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const m = toon(0xffffff, { map: t, emissive: 0x333333 });
    m.alphaTest = 0.5; m.transparent = false;
    return m;
  };
  const chevMats = COLOURS.map(chevron);
  const liftMat = toon(0x5cff6a, { emissive: 0x5cff6a, emissiveIntensity: 0.55, rim: 0.4 });
  const downMat = toon(0xff2e88, { rim: 0.35 });
  const arrowGeo = new THREE.ConeGeometry(0.16, 0.42, 4);
  /** chevrons every 5 m from p to q (on whatever is underneath, just above it) */
  const paint = (mat: THREE.Material, x0: number, z0: number, x1: number, z1: number, yRef: number) => {
    const L = Math.hypot(x1 - x0, z1 - z0); if (L < 2) return;
    const yaw = Math.atan2(x1 - x0, z1 - z0);
    for (let s = 1.5; s < L - 0.5; s += 5) {
      const x = x0 + ((x1 - x0) * s) / L, z = z0 + ((z1 - z0) * s) / L, y = world.groundAt(x, z, yRef + 1);
      const g = new THREE.PlaneGeometry(1.9, 1.9).rotateX(-Math.PI / 2).rotateY(yaw + Math.PI);
      B.add(g, mat, new THREE.Matrix4().makeTranslation(x, y + 0.04, z), 0);
    }
  };
  let railN = 0;
  /** a line rail: an elevated straight piece on pylons, named for the gap scoring */
  const lineRail = (a: THREE.Vector3, b: THREE.Vector3, name: string, lift: number, mat: THREE.Material) => {
    const r = new Rail(a, b, name, 'rail');
    if (lift) r.lift = lift;
    world.addRail(r);
    B.add(cylinderBetween(a, b, 0.09, 8), mat, undefined, 0.03);
    const L = a.distanceTo(b);
    for (let s = 2; s < L - 1; s += 7) {
      const p = new THREE.Vector3().lerpVectors(a, b, s / L), g = world.groundAt(p.x, p.z, p.y - 0.3);
      if (p.y - g > 1.2) world.add(new Oriented(p.x, p.z, 0, g, -0.08, 0.08, -0.08, 0.08, () => p.y - g - 0.3, 'pylon'));
      if (p.y - g > 0.4) B.add(cylinderBetween(new THREE.Vector3(p.x, g, p.z), new THREE.Vector3(p.x, p.y - 0.08, p.z), 0.06, 5), T.postMat, undefined, 0.015);
      if (lift) {
        // glowing arrows up the rail
        const q = new THREE.Vector3().lerpVectors(a, b, Math.min(1, (s + 2.5) / L));
        const m = new THREE.Matrix4().compose(q.clone().add(new THREE.Vector3(0, 0.25, 0)), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), r.dir), new THREE.Vector3(1, 1, 1));
        B.add(arrowGeo.clone(), liftMat, m, 0.01);
      }
    }
    for (let s = 0; s < L; s += 4) { const p = new THREE.Vector3().lerpVectors(a, b, s / L); if (p.y - world.terrainAt(p.x, p.z) < 4.5) T.claim(p.x, p.z, 1.2); }
    const k = `L${railN++}`;
    out.railKey.set(r, k);
    return k;
  };
  /** a rail's footprint is clear: nothing built up into it, and low parts off the carriageway */
  let whyClear = '', blockAt = 0;
  const railClear = (a: THREE.Vector3, b: THREE.Vector3, skipNear: (x: number, z: number) => boolean) => {
    if (world.railHitsWall(a, b)) { const c = world.wallCuts(a, b); whyClear = 'wall'; blockAt = c.length ? Math.max(0, c[0] * a.distanceTo(b) - 1) : 0; return false; }
    const L = a.distanceTo(b);
    for (let s = 0; s <= L; s += 1) {
      const p = new THREE.Vector3().lerpVectors(a, b, s / L);
      if (Math.abs(p.x) > T.md.half - 4 || Math.abs(p.z) > T.md.half - 4) { whyClear = 'edge'; return false; }
      if (skipNear(p.x, p.z)) continue;
      const gr = world.groundAt(p.x, p.z); if (gr > p.y - 1.6 && gr > world.terrainAt(p.x, p.z) + 0.25) { whyClear = 'solid'; blockAt = s; return false; }
      if (!isNaN(world.waterAt(p.x, p.z))) { whyClear = 'water'; return false; }
      if (p.y - world.terrainAt(p.x, p.z) < 4.5 && roads.clearance(p.x, p.z, true) < 0.3) { whyClear = 'road'; return false; }
      if (p.y - world.terrainAt(p.x, p.z) < 4.5) {
        if (!T.freeOf(p.x, p.z, 1)) { whyClear = 'busy'; return false; }
        // map stair and bridge rails don't claim space: look for them directly
        world.focus(p.x, p.z, 1.5);
        for (const r of world.rails) if (segDist(p.x, p.z, r.a.x, r.a.z, r.b.x, r.b.z) < 1.3 && Math.abs(r.a.y - p.y) < 3) { whyClear = 'rails'; return false; }
      }
    }
    return true;
  };

  const roofIdx = new Map<BuildingInfo, number>();
  const roofKey = (i: BuildingInfo) => {
    let k = roofIdx.get(i);
    if (k === undefined) {
      k = out.roofs.length; roofIdx.set(i, k);
      const r = i.b.outer; let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (let j = 0; j < r.length; j += 2) { x0 = Math.min(x0, r[j]); x1 = Math.max(x1, r[j]); z0 = Math.min(z0, r[j + 1]); z1 = Math.max(z1, r[j + 1]); }
      out.roofs.push({ ring: r, top: i.top, x0, z0, x1, z1 });
    }
    return `R${k}`;
  };
  const roadName = (x: number, z: number) => {
    const n = roads.nearest(x, z);
    return n && n.d < 10 && n.road.name ? n.road.name.toUpperCase() : '';
  };
  const short = (s: string) => s.replace(/\b(STREET|ROAD|AVENUE|BOULEVARD|LANE)\b/g, (w) => ({ STREET: 'ST', ROAD: 'RD', AVENUE: 'AVE', BOULEVARD: 'BLVD', LANE: 'LN' })[w] ?? w).slice(0, 22);

  const used = new Set<BuildingInfo>(), names = new Set<string>();
  const want = Math.max(3, Math.round(16 * T.detail));
  const starts = cands.filter((i) => i.height <= 26).sort(() => rnd() - 0.5);
  // a garage is the best way up there is: a line starts on the roof of each one that has somewhere to go
  // (after the rest and with dice of their own, so the others come out as they would have)
  const decks = cands.filter((i) => i.garage), usual = Math.min(starts.length, 400);
  for (let attempt = 0; attempt < usual + decks.length; attempt++) {
    yield;
    const extra = attempt >= usual;
    if (!extra && out.lines.length >= want) { attempt = usual - 1; continue; }
    if (attempt === usual) rnd = mulberry32(0x6a7a9e ^ infos.length);
    const s0 = extra ? decks[attempt - usual] : starts[attempt];
    if (used.has(s0)) continue;
    // ---- walk the roofs
    const path: { roof: BuildingInfo; hop: Hop | null }[] = [{ roof: s0, hop: null }];
    let cx = s0.garage?.out.x ?? s0.cx, cz = s0.garage?.out.z ?? s0.cz, dir: [number, number] | null = null;
    const taken = new Set<BuildingInfo>([s0]);
    while (path.length < 7) {
      const cur = path[path.length - 1].roof;
      let best: Hop | null = null, bs = -Infinity;
      for (const o of near(cur.cx, cur.cz, 70)) {
        if (taken.has(o) || used.has(o) || Math.abs(o.top - cur.top) > 14) continue;
        const d0x = o.cx - cx, d0z = o.cz - cz, L0 = Math.hypot(d0x, d0z);
        if (L0 < 6 || L0 > 75) continue;
        // keep heading one way: a line, not a tour
        if (dir && (d0x * dir[0] + d0z * dir[1]) / L0 < 0.55) continue;
        const h = hop(cur, cx, cz, o);
        if (!h || h.gap > 42 || h.depth < 5) continue;
        const ollie = h.gap + 2 < reach(RUN, -h.dh) && h.dh < 1.2;
        const score = (ollie ? 3 : 1.5) - h.gap / 30 + (dir ? (d0x * dir[0] + d0z * dir[1]) / L0 : 0) + rnd() * 1.2;
        if (score > bs) { bs = score; best = h; }
      }
      if (!best) break;
      path.push({ roof: best.to, hop: best });
      taken.add(best.to);
      dir = [best.dx, best.dz];
      cx = best.lx; cz = best.lz;
    }
    if (path.length < 3) continue;

    // ---- the line: build its pieces
    const li = out.lines.length, col = COLOURS[li % COLOURS.length], chev = chevMats[li % chevMats.length];
    const d0 = path[1].hop!;
    // named for the first street it crosses, else a building on it, else a stock name; never twice
    const cand: string[] = [];
    for (let k = 1; k < path.length; k++) { const h = path[k].hop!; const n = roadName(h.ex + (h.dx * h.gap) / 2, h.ez + (h.dz * h.gap) / 2); if (n) cand.push(short(n)); }
    for (const p of path) if (p.roof.b.name) cand.push(p.roof.b.name.toUpperCase().slice(0, 20));
    cand.push(...STOCK);
    const lineName = cand.find((n) => !names.has(n)) ?? `${STOCK[li % STOCK.length]} ${li}`;
    const line: SkateLine = { name: `${lineName} LINE`, colour: col, gaps: [], start: new THREE.Vector3(), roofs: [], path: [] };
    const addGap = (from: string, to: string, kind: GapKind, name: string, pts: number) => {
      const g: LineGap = { name, kind, pts, line: li, from, to };
      line.gaps.push(g);
      out.gaps.set(`${from}>${to}`, g);
      if (kind !== 'entry' && kind !== 'exit') out.gaps.set(`${to}>${from}`, g); // ridden backwards too
    };

    // the way up: arrive on the first roof heading the way the line goes
    const ent = edgeOf(s0, s0.cx, s0.cz, -d0.dx, -d0.dz);
    const gIn = world.terrainAt(ent.x + -d0.dx * 3, ent.z + -d0.dz * 3);
    const H = s0.top - gIn;
    const ang = Math.atan2(d0.dz, d0.dx); // ramps climb along (cos, sin)
    let entryOk = false, entryKey = 'street', inX = ent.x, inZ = ent.z;
    if (s0.garage) { // in off the street and up the ramps
      const g = s0.garage, y = world.terrainAt(g.x + g.nx * 12, g.z + g.nz * 12);
      line.start.set(g.x + g.nx * 12, y, g.z + g.nz * 12); paint(chev, line.start.x, line.start.z, g.x + g.nx * 1.5, g.z + g.nz * 1.5, y);
      inX = g.out.x; inZ = g.out.z; entryOk = true; T.count('garage lines');
    }
    if (!entryOk && H >= 2 && H <= 5.2) {
      // a bank ramp straight onto the roof
      const L = H * 2.6, W = 4, bx = ent.x - d0.dx * (L + 0.05), bz = ent.z - d0.dz * (L + 0.05);
      if (T.freeOf(ent.x - d0.dx * L / 2, ent.z - d0.dz * L / 2, L / 2 + 0.5) && T.clearRect(bx, bz, ang, 0, L - 0.1, -W / 2, W / 2)) {
        const base = world.terrainAt(bx, bz), top = s0.top - base - 0.02;
        const prof = (u: number) => top * Math.max(0, Math.min(1, u / L));
        world.add(new Oriented(bx, bz, ang, base, 0, L + 0.05, -W / 2, W / 2, prof, 'bank'));
        const { surface, caps } = T.ramp(prof, L, -W / 2, W / 2);
        T.place(surface, T.art[Math.floor(rnd() * T.art.length)], bx, bz, ang, base, 0);
        T.place(caps, T.rampBody, bx, bz, ang, base);
        T.claim(ent.x - d0.dx * L / 2, ent.z - d0.dz * L / 2, L / 2 + 1);
        paint(chev, bx - d0.dx * 12, bz - d0.dz * 12, bx, bz, base);
        line.start.set(bx - d0.dx * 12, base, bz - d0.dz * 12);
        entryOk = true; T.count('line ramps');
      }
    }
    if (!entryOk && H > 2 && H <= 26) {
      // a lift rail from the pavement up onto the roof
      const slope = 0.42, run = (H - 0.5) / slope;
      const a = new THREE.Vector3(ent.x - d0.dx * run, gIn + 0.6, ent.z - d0.dz * run);
      const b = new THREE.Vector3(ent.x + d0.dx * 0.9, s0.top + 0.55, ent.z + d0.dz * 0.9);
      a.y = world.terrainAt(a.x, a.z) + 0.6;
      if (b.y - a.y > 1 && openGround(world, a.x - d0.dx * 3, a.z - d0.dz * 3, 1) && railClear(a, b, (x, z) => inside(s0, x, z))) {
        entryKey = lineRail(a, b, `${lineName} LIFT`, 11.5, liftMat);
        paint(chev, a.x - d0.dx * 14, a.z - d0.dz * 14, a.x, a.z, a.y - 1);
        line.start.set(a.x - d0.dx * 14, a.y - 1, a.z - d0.dz * 14);
        entryOk = true; T.count('lift rails');
        addGap(entryKey, roofKey(s0), 'entry', `${lineName} UPLINK`, 200);
      }
    }
    if (!entryOk && H > 2) {
      // a launch pad aimed onto the roof
      const px = ent.x - d0.dx * 4, pz = ent.z - d0.dz * 4, py = world.terrainAt(px, pz);
      const lx = ent.x + d0.dx * 3, lz = ent.z + d0.dz * 3;
      if (inside(s0, lx, lz) && T.freeOf(px, pz, 2) && openGround(world, px, pz, 1.3) && roads.clearance(px, pz, true) > 0.5) {
        launchTo(px, pz, py, lx, lz, s0.top);
        paint(chev, px - d0.dx * 12, pz - d0.dz * 12, px, pz, py);
        line.start.set(px - d0.dx * 12, py, pz - d0.dz * 12);
        entryOk = true;
        addGap('street', roofKey(s0), 'entry', `${lineName} UPLINK`, 180);
      }
    }
    if (!entryOk) continue;
    names.add(lineName);
    line.path.push(line.start.x, line.start.z, inX, inZ);
    for (const p of path) used.add(p.roof);
    out.lines.push(line);
    T.count('lines');

    // across the roofs
    for (let k = 1; k < path.length; k++) {
      const h = path[k].hop!, a = path[k - 1].roof, b = h.to;
      const ka = roofKey(a), kb = roofKey(b);
      line.roofs.push(roofIdx.get(a)!);
      // chevrons from where you came onto this roof to where you leave it
      paint(chev, inX, inZ, h.ex - h.dx * 1.5, h.ez - h.dz * 1.5, a.top);
      inX = h.lx; inZ = h.lz;
      line.path.push(h.ex, h.ez, h.lx, h.lz);
      const over = roadName(h.ex + h.dx * h.gap / 2, h.ez + h.dz * h.gap / 2);
      const named = b.b.name ? b.b.name.toUpperCase().slice(0, 20) : over ? short(over) : '';
      const ollie = h.gap + 2 < reach(RUN, -h.dh) && h.dh < 1.2;
      if (ollie) {
        // a painted lip and an edge to grind on the way over
        const vx = -h.dz, vz = h.dx;
        const e1 = new THREE.Vector3(h.ex - vx * 2, a.top + 0.32, h.ez - vz * 2), e2 = new THREE.Vector3(h.ex + vx * 2, a.top + 0.32, h.ez + vz * 2);
        if (inside(a, e1.x - h.dx * 0.3, e1.z - h.dz * 0.3) && inside(a, e2.x - h.dx * 0.3, e2.z - h.dz * 0.3) && !world.railHitsWall(e1, e2)) {
          world.addRail(new Rail(e1, e2, 'roof edge', 'coping'));
          B.add(cylinderBetween(e1, e2, 0.07, 8), downMat, undefined, 0.02);
        }
        addGap(ka, kb, 'hop', named ? `${named} GAP` : h.dh < -2 ? 'DROP GAP' : 'ROOF HOP', Math.round(120 + h.gap * 12 + Math.max(0, -h.dh) * 8));
        continue;
      }
      // wide gaps over a street: sometimes a wire (or a lift rail up to a higher roof)
      if (h.gap > 12 && h.dh > -6 && rnd() < 0.5) {
        const a3 = new THREE.Vector3(h.ex - h.dx * 0.8, a.top + 0.7, h.ez - h.dz * 0.8);
        const b3 = new THREE.Vector3(h.lx + h.dx * 0.9, b.top + 0.55, h.lz + h.dz * 0.9);
        if (railClear(a3, b3, (x, z) => inside(a, x, z) || inside(b, x, z))) {
          const rising = b3.y - a3.y > 1.5;
          const kr = lineRail(a3, b3, rising ? `${lineName} LIFT` : 'wire', rising ? 11 : 0, rising ? liftMat : downMat);
          addGap(ka, kr, rising ? 'lift' : 'wire', rising ? 'SKY LIFT' : over ? `${short(over)} WIRE` : 'WIRE WALK', Math.round(150 + h.gap * 6));
          addGap(kr, kb, rising ? 'lift' : 'wire', named ? `${named} TRANSFER` : 'RAIL TRANSFER', Math.round(150 + h.gap * 6));
          T.count(rising ? 'lift rails' : 'line wires');
          continue;
        }
      }
      // a launch pad a few metres from the edge, aimed at a spot well onto the next roof
      const land = Math.min(h.depth * 0.5, 4), vx = -h.dz, vz = h.dx;
      let padOk = false;
      for (const [back, side] of [[3.2, 0], [2.2, 0], [4.5, 0], [3.2, 1.8], [3.2, -1.8], [5.5, 0], [2.2, 2.5], [2.2, -2.5]]) {
        const px = h.ex - h.dx * back + vx * side, pz = h.ez - h.dz * back + vz * side;
        if (!inside(a, px, pz) || !inside(b, h.lx + h.dx * land + vx * side, h.lz + h.dz * land + vz * side) || !clutterFree(a, px, pz, 1.6) || !T.freeOf(px, pz, 1.6)) continue;
        launchTo(px, pz, a.top, h.lx + h.dx * land + vx * side, h.lz + h.dz * land + vz * side, b.top);
        padOk = true; break;
      }
      if (padOk) addGap(ka, kb, 'launch', named ? `${named} GAP` : h.dh > 1 ? 'STEP UP' : h.dh < -3 ? 'SKY DIVE' : 'SKY GAP', Math.round(160 + h.gap * 10 + Math.max(0, h.dh) * 15));
    }
    // chevrons over the last roof, toward the way down
    const last = path[path.length - 1].roof, dl = path[path.length - 1].hop!;
    line.roofs.push(roofIdx.get(last)!);
    // the way down: a long rail off the far side (straight on, or turned off to a side)
    const kl = roofKey(last);
    for (const turn of [0, 0.5, -0.5, 1.0, -1.0, 1.5, -1.5, 2.0, -2.0, 2.6, -2.6, Math.PI]) {
      const c = Math.cos(turn), s = Math.sin(turn), dx = dl.dx * c - dl.dz * s, dz = dl.dx * s + dl.dz * c;
      const e = edgeOf(last, dl.lx, dl.lz, dx, dz);
      const drop = last.top - world.terrainAt(e.x + dx * 6, e.z + dz * 6);
      if (drop < 2.5) break; // a low roof: just roll off
      const run = Math.min(60, drop / 0.5);
      const a = new THREE.Vector3(e.x - dx * 1.2, last.top + 0.6, e.z - dz * 1.2);
      const bx = e.x + dx * run, bz = e.z + dz * run;
      let b = new THREE.Vector3(bx, world.terrainAt(bx, bz) + 0.9, bz), onRoof = false;
      if ((a.y - b.y) / run > 0.7) continue;
      if (!railClear(a, b, (x, z) => inside(last, x, z))) {
        // a lower building in the way: stop the rail over it and drop onto its roof
        if ((whyClear !== 'solid' && whyClear !== 'wall') || blockAt < 10) { continue; }
        const L = a.distanceTo(b), hit = new THREE.Vector3().lerpVectors(a, b, (blockAt + 1.5) / L);
        const top = world.groundAt(hit.x, hit.z);
        const b2 = new THREE.Vector3().lerpVectors(a, b, (blockAt - 0.3) / L);
        if (top > b2.y - 0.6 || a.y - top < 2.5 || !railClear(a, b2, (x, z) => inside(last, x, z))) continue;
        b = b2; onRoof = true;
      }
      paint(chev, inX, inZ, a.x - dx * 1.5, a.z - dz * 1.5, last.top);
      const kr = lineRail(a, b, `${lineName} DOWNHILL`, 0, downMat);
      line.path.push(a.x, a.z, b.x, b.z);
      addGap(kl, kr, 'exit', `${lineName} DROP-OUT`, Math.round(150 + drop * 10));
      if (onRoof) { T.count('line rails down'); break; }
      // and a kicker where it lands, to carry the speed on
      const kx = b.x + dx * 10, kz = b.z + dz * 10, ka = Math.atan2(dz, dx);
      if (T.freeOf(kx + dx * 1.2, kz + dz * 1.2, 2.2) && T.clearRect(kx, kz, ka, -1, 2.6, -1.4, 1.4, 0.3)) {
        T.addKicker(kx, kz, ka, 2.6, 1.0, 2.5, T.art[Math.floor(rnd() * T.art.length)]);
        T.claim(kx + dx * 1.2, kz + dz * 1.2, 2.2);
      }
      T.count('line rails down');
      break;
    }
  }
  return out;

  /** a launch pad at (px, pz, py) aimed exactly at (lx, lz) on a roof whose top is ly */
  function launchTo(px: number, pz: number, py: number, lx: number, lz: number, ly: number) {
    const L = Math.hypot(lx - px, lz - pz);
    let top = Math.max(py, ly);
    for (let s = 0; s <= L; s += 1) top = Math.max(top, world.groundAt(px + ((lx - px) * s) / L, pz + ((lz - pz) * s) / L));
    const apex = top + 2.4;
    const vy = Math.sqrt(2 * G * (apex - py));
    const t = vy / G + Math.sqrt((2 * (apex - ly)) / G);
    T.addPad(px, pz, py, Math.atan2(lx - px, lz - pz), vy, L / t);
    T.claim(px, pz, 2);
    T.count('line pads');
  }
}
