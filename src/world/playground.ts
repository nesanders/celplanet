import * as THREE from 'three';
import type { MapData } from '../geo/mapdata';
import type { GearKind } from '../geo/playgrounds';
import { bounds, minRect, pointInRing, ringArea, ringCentroid } from '../geo/geom';
import { World, Rail, Oriented, type Pose, type Surface } from './collision';
import type { RoadIndex } from './props';
import type { SpringPad } from './skatekit';
import { Paint } from './paint';
import { toon } from '../render/toon';
import { clamp, damp, mulberry32 } from '../core/math';

// Playground equipment, in every playground on the map: the swings and slides that are mapped where
// they're mapped, and a set to suit the size of the place where they aren't. It's all skateable:
// slides are ramps up onto the tower, the bars over the swings and the monkey bars are rails, a
// climbing net's ropes go up to the mast, and a trampoline does what it says.

const PAL = [0xff4f6a, 0x2fb4ee, 0xffc628, 0x8a5ae8, 0x3ac87a, 0xff8a34, 0xff7ac0, 0x24c8bc];
const CREAM = 0xfff6e0, INKY = 0x4a3a78, WOOD = 0xe0a868, ROPE = 0xd8503c, STEEL = 0xe8e4f4, SAND = 0xf4dc9c;
const TAU = Math.PI * 2;

/** how much room each needs: half its length (along `ang`) and half its width, moving parts included */
const ROOM: Record<GearKind, [number, number]> = {
  tower: [4, 1.6], slide: [2.7, 0.8], swing: [2, 2], basket: [1.8, 2.1], dome: [2.1, 2.1], net: [2.9, 2.9], seesaw: [1.9, 0.6], spring: [0.8, 0.6], roundabout: [1.5, 1.5],
  sand: [2.1, 2.1], zip: [9, 1.4], house: [1.1, 1], beam: [2.6, 1], bars: [1.9, 0.8], trampoline: [1.4, 1.4],
};
/** what goes in first, when the map only has the ground; a small one gets the start of the list */
const SET: GearKind[][] = [
  ['tower', 'swing', 'spring', 'seesaw', 'sand', 'roundabout', 'dome', 'spring', 'bars', 'trampoline', 'house', 'net', 'basket', 'beam', 'swing', 'slide'],
  ['swing', 'slide', 'spring', 'roundabout', 'dome', 'tower', 'sand', 'spring', 'net', 'beam', 'seesaw', 'trampoline', 'house', 'basket', 'bars', 'swing'],
  ['tower', 'basket', 'sand', 'spring', 'trampoline', 'net', 'house', 'seesaw', 'beam', 'spring', 'swing', 'roundabout', 'bars', 'trampoline', 'slide', 'dome'],
  ['net', 'swing', 'house', 'spring', 'sand', 'slide', 'trampoline', 'bars', 'roundabout', 'tower', 'spring', 'seesaw', 'beam', 'basket', 'dome', 'trampoline'],
];
/** soft ground: rubber in a few colours, sand, bark */
const SOFT: [ground: string, pad: string][] = [['#f0a070', '#63b7e6'], ['#74bfe0', '#ffd05a'], ['#f2dca0', '#f09468'], ['#d8aa78', '#f2dca0'], ['#7ccfa8', '#ff9a78'], ['#c8a4ea', '#ffd98a']];

export interface PlacedGear { kind: GearKind; x: number; z: number; ang: number; hu: number; hv: number; base: number; seed: number; big: boolean; tint: number }
/** what the ground's painter needs: the soft ground, and a patch under each piece */
export interface PlayPaint {
  grounds: { outer: number[]; holes: number[][]; fill: string }[];
  pads: { x: number; z: number; ang: number; hu: number; hv: number; fill: string }[];
}

/** decide what stands where, before the ground is painted */
export function planPlay(md: MapData, world: World, roads: RoadIndex, seed: number): PlacedGear[] {
  const out: PlacedGear[] = [], paint: PlayPaint = { grounds: [], pads: [] };
  md.playPaint = paint;
  let left = 420;
  md.playgrounds.forEach((pg, i) => {
    if (left <= 0) return;
    const rnd = mulberry32(seed + i * 7919), A = Math.abs(ringArea(pg.outer)), b = bounds(pg.outer), box = minRect(pg.outer), mine: PlacedGear[] = [];
    const inside = (x: number, z: number) => pointInRing(x, z, pg.outer) && !pg.holes.some((h) => pointInRing(x, z, h));
    /** level, open, dry ground clear of walks, for the whole footprint; null if not */
    const stands = (x: number, z: number, ang: number, hu: number, hv: number, mapped: boolean): number | null => {
      const c = Math.cos(ang), s = Math.sin(ang);
      let lo = Infinity, hi = -Infinity;
      for (const u of [-1, -0.33, 0.33, 1]) for (const v of [-1, 0, 1]) {
        const px = x + u * hu * c - v * hv * s, pz = z + u * hu * s + v * hv * c;
        if (Math.abs(px) > md.half - 6 || Math.abs(pz) > md.half - 6 || (!mapped && !inside(px, pz))) return null;
        const t = world.terrainAt(px, pz);
        if (!isNaN(world.waterAt(px, pz)) || world.groundAt(px, pz) - t > 0.05 || roads.clearance(px, pz) < 0.4) return null;
        lo = Math.min(lo, t); hi = Math.max(hi, t);
      }
      return hi - lo > 1 ? null : hi - (hi - lo) * 0.3;
    };
    const free = (x: number, z: number, ang: number, hu: number, hv: number) => out.every((o) => {
      const d = Math.hypot(o.x - x, o.z - z);
      if (d > Math.hypot(hu, hv) + Math.hypot(o.hu, o.hv) + 1.2) return true;
      // (two turned boxes, a step apart: clear along one of their sides)
      for (const [q, cu, cv, du, dv] of [[ang, hu, hv, o.hu, o.hv], [o.ang, o.hu, o.hv, hu, hv]]) {
        const other = q === ang ? o.ang : ang, c = Math.cos(q), s = Math.sin(q), rx = o.x - x, rz = o.z - z, k = Math.abs(Math.cos(other - q)), m = Math.abs(Math.sin(other - q));
        if (Math.abs(rx * c + rz * s) > cu + du * k + dv * m + 1.1 || Math.abs(-rx * s + rz * c) > cv + du * m + dv * k + 1.1) return true;
      }
      return false;
    });
    const put = (kind: GearKind, x: number, z: number, ang: number, big: boolean, hu: number, hv: number, mapped: boolean) => {
      const base = stands(x, z, ang, hu, hv, mapped);
      if (base === null || !free(x, z, ang, hu, hv)) return false;
      const g: PlacedGear = { kind, x, z, ang, hu, hv, base, big, seed: Math.floor(rnd() * 1e6), tint: Math.floor(rnd() * 8) };
      mine.push(g); out.push(g); left--;
      return true;
    };
    const size = (kind: GearKind, big: boolean): [number, number] => (kind === 'tower' && big ? [4, 3.4] : kind === 'swing' && big ? [3.6, 2] : ROOM[kind]);

    // what's mapped, where it's mapped (or a step aside, where two were put on one spot)
    for (const g of pg.gear) {
      const big = (g.hl ?? 0) > 3.4 && g.kind !== 'slide';
      let [hu, hv] = size(g.kind, big);
      if (g.kind === 'zip') hu = clamp(g.hl ?? 9, 6, 20);
      if (g.kind === 'sand' && g.hl) { hu = clamp(g.hl, 1.2, 6); hv = clamp(g.hw!, 1.2, 6); }
      if (Math.abs(g.x) > md.half - 8 || Math.abs(g.z) > md.half - 8) continue;
      let done = false;
      for (const turn of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4]) { for (let k = 0; k < 17 && !done; k++) { const d = k ? (k < 9 ? 1.4 : 3) : 0, a = (k / 8) * TAU; done = put(g.kind, g.x + Math.cos(a) * d, g.z + Math.sin(a) * d, (g.ang ?? box.ang) + turn, big, hu, hv, true); } if (done) break; }
    }
    // and the rest of a set, if that's not what was mapped
    const want = clamp(Math.round(2 + A / 75), 2, 15);
    if (pg.gear.length < 3) {
      const [cx, cz] = ringCentroid(pg.outer), list = SET[Math.floor(rnd() * SET.length)].slice();
      if (A > 900 && box.hl > 13) list.splice(5, 0, 'zip');
      const tries = Math.min(150, 40 + A / 20);
      for (const kind of list) {
        if (mine.length >= want || left <= 0) break;
        if (pg.gear.some((g) => g.kind === kind) && kind !== 'spring') continue;
        for (const big of A > 260 ? [true, false] : [false]) {
          const [hu, hv] = size(kind, big);
          // together near the middle, not strewn over the whole of a large one
          let best = Infinity, at: [number, number, number] | null = null;
          for (let k = 0; k < tries; k++) {
            const near = mine.length && k % 3 ? mine[Math.floor(rnd() * mine.length)] : null, a = rnd() * TAU, d = 3 + rnd() * 7;
            const x = near ? near.x + Math.cos(a) * d : b.minX + rnd() * (b.maxX - b.minX), z = near ? near.z + Math.sin(a) * d : b.minZ + rnd() * (b.maxZ - b.minZ);
            const ang = box.ang + Math.floor(rnd() * 4) * (Math.PI / 2) + (rnd() - 0.5) * 0.24;
            const score = mine.length ? mine.reduce((s, m) => s + Math.hypot(m.x - x, m.z - z), 0) / mine.length : Math.hypot(x - cx, z - cz);
            if (score >= best || !inside(x, z) || !free(x, z, ang, hu, hv) || stands(x, z, ang, hu, hv, false) === null) continue;
            best = score; at = [x, z, ang];
          }
          if (at && put(kind, at[0], at[1], at[2], big, hu, hv, false)) break;
          if (kind !== 'tower' && kind !== 'swing') break;
        }
      }
    }
    if (!mine.length) return;
    const [ground, pad] = SOFT[Math.floor(rnd() * SOFT.length)];
    // (a big one is a lawn with patches of soft ground, a small one is soft all over)
    const all = A < 1100 && !(pg.guess && !pg.gear.length && mine.length < 2);
    if (all) paint.grounds.push({ outer: pg.outer, holes: pg.holes, fill: ground });
    for (const m of mine) paint.pads.push({ x: m.x, z: m.z, ang: m.ang, hu: m.hu + 0.7, hv: m.hv + 0.7, fill: m.kind === 'sand' ? '#f2dca0' : all ? pad : ground });
  });
  return out;
}

interface Mover { floor?: Pose; tilt?: { q: number }; a?: number; speed?: number; kind: 'seat' | 'basket' | 'plank' | 'disc' | 'trolley'; x: number; y: number; z: number; ang: number; ph: number; w: number; len: number; slot: number; kids: number[] }
export interface Play {
  group: THREE.Group; big: THREE.Group; small: THREE.Group; movers: THREE.Object3D[]; pads: SpringPad[]; counts: Record<string, number>;
  sites: PlacedGear[];
  update(dt: number, who: THREE.Vector3 | null): void;
  setNight(k: number): void;
}

/** how far off the swings still swing */
const LIVE = 95;

export function buildPlay(placed: PlacedGear[], world: World): Play {
  const group = new THREE.Group(), big = new THREE.Group(), small = new THREE.Group();
  group.name = 'playgrounds'; big.name = 'playgrounds far'; small.name = 'playgrounds near';
  group.add(big, small);
  const pads: SpringPad[] = [], counts: Record<string, number> = {}, movers: Mover[] = [];
  const mat = toon(0xffffff, { vertexColors: true });
  // big shapes seen across the park, and small ones worth drawing up close
  const P = new Paint(200), D = new Paint(130);
  const kids: { x: number; y: number; z: number; look: number }[] = [];

  for (const g of placed) {
    const rnd = mulberry32(g.seed), c = Math.cos(g.ang), s = Math.sin(g.ang), y0 = g.base;
    const a = PAL[g.tint], b = PAL[(g.tint + 3) % 8], e = PAL[(g.tint + 5) % 8];
    const p = (u: number, h: number, v: number) => new THREE.Vector3(g.x + u * c - v * s, y0 + h, g.z + u * s + v * c);
    const box = (q: Paint, u: number, h: number, v: number, w: number, t: number, d: number, hex: number) => { const o = p(u, h, v); q.box(w, t, d, o.x, o.y, o.z, hex, -g.ang); };
    const geo = (q: Paint, f: THREE.BufferGeometry, hex: number, u: number, h: number, v: number, sx = 1, sy = 1, sz = 1) => { const o = p(u, h, v); q.geo(f, hex, new THREE.Matrix4().makeRotationY(-g.ang).scale(new THREE.Vector3(sx, sy, sz)).setPosition(o)); };
    const post = (u: number, v: number, h: number, r: number, hex: number, q = P) => q.bar(p(u, -0.6, v), p(u, h, v), r, hex, 6);
    const surf = (u0: number, u1: number, v0: number, v1: number, prof: (u: number, v: number) => number, name: string) => world.add(new Oriented(g.x, g.z, g.ang, y0, u0, u1, v0, v1, prof, name));
    const stub = (u: number, v: number, r: number, h: number, name = 'play post') => { const o = p(u, 0, v); world.add(new Oriented(o.x, o.z, g.ang, y0, -r, r, -r, r, () => h, name)); };
    const rail = (A: THREE.Vector3, B: THREE.Vector3, name: string, kind: 'rail' | 'coping' | 'wire' = 'rail', lift?: number) => { if (!world.railHitsWall(A, B)) { const r = world.addRail(new Rail(A, B, name, kind)); if (lift) r.lift = lift; } };
    /** both faces of a panel */
    const sheet = (q: Paint, A: THREE.Vector3, B: THREE.Vector3, C: THREE.Vector3, E: THREE.Vector3, hex: number, back = hex) => { q.quad(A, B, C, E, hex); q.quad(E, C, B, A, back); };
    /** a slide from (u0, h) down to (u1, 0.3) and a little flat to stop on, `v` to one side */
    const chute = (u0: number, u1: number, h: number, v: number, hex: number) => {
      const W = 0.42, cut = [[u0, h], [u0 + (u1 - u0) * 0.12, h - 0.06], [u1 - 0.6, 0.42], [u1, 0.3]];
      for (let k = 0; k < 3; k++) {
        const [ua, ha] = cut[k], [ub, hb] = cut[k + 1];
        sheet(P, p(ua, ha, v - W), p(ua, ha, v + W), p(ub, hb, v + W), p(ub, hb, v - W), hex);
        for (const q of [-1, 1]) sheet(P, p(ua, ha - 0.04, v + q * W), p(ua, ha + 0.24, v + q * W), p(ub, hb + 0.2, v + q * W), p(ub, hb - 0.04, v + q * W), hex);
      }
      for (const q of [-1, 1]) D.bar(p(u1 - 0.25, -0.4, v + q * 0.3), p(u1 - 0.25, 0.34, v + q * 0.3), 0.05, STEEL, 4);
      surf(u0, u1, v - W, v + W, (u) => (u < cut[1][0] ? h - 0.03 : u > u1 - 0.6 ? 0.36 : h - 0.06 + (0.42 - h + 0.06) * ((u - cut[1][0]) / (u1 - 0.6 - cut[1][0]))), 'slide');
      for (const q of [-1, 1]) rail(p(u0 + 0.1, h + 0.26, v + q * W), p(u1 - 0.6, 0.64, v + q * W), 'slide edge');
    };
    /** a square deck on four posts, with a roof */
    const deck = (u: number, v: number, h: number, w: number, roof: number, hex: number) => {
      box(P, u, h - 0.08, v, w * 2, 0.16, w * 2, WOOD);
      for (const i of [-1, 1]) for (const j of [-1, 1]) { post(u + i * w * 0.94, v + j * w * 0.94, h + 1.75, 0.075, hex); stub(u + i * w * 0.94, v + j * w * 0.94, 0.09, h + 1.7); }
      const top = p(u, h + 1.7 + w * 1.15, v), R = w * 1.28, q = [p(u - R, h + 1.66, v - R), p(u + R, h + 1.66, v - R), p(u + R, h + 1.66, v + R), p(u - R, h + 1.66, v + R)];
      for (let k = 0; k < 4; k++) P.tri(q[(k + 1) % 4], q[k], top, k % 2 ? roof : CREAM);
      P.quad(q[0], q[1], q[2], q[3], INKY);
      geo(D, new THREE.OctahedronGeometry(0.16), 0xffd23a, u, h + 1.76 + w * 1.15, v);
      surf(u - w, u + w, v - w, v + w, () => h, 'play tower');
    };
    /** a panel filling one side of a deck, a round window in it */
    const guard = (ua: number, va: number, ub: number, vb: number, h: number, hex: number) => {
      sheet(P, p(ua, h + 0.05, va), p(ub, h + 0.05, vb), p(ub, h + 0.72, vb), p(ua, h + 0.72, va), hex);
      { const q = p((ua + ub) / 2, 0, (va + vb) / 2), l = Math.hypot(ub - ua, vb - va) / 2; world.add(new Oriented(q.x, q.z, g.ang + Math.atan2(vb - va, ub - ua), y0, -l, l, -0.07, 0.07, () => h + 0.72, 'play tower')); }
      const m = p((ua + ub) / 2, h + 0.39, (va + vb) / 2), n = new THREE.Vector3(-(vb - va), 0, ub - ua).normalize(), N = new THREE.Vector3(n.x * c - n.z * s, 0, n.x * s + n.z * c);
      const f = new THREE.CylinderGeometry(0.2, 0.2, 0.1, 8).applyMatrix4(new THREE.Matrix4().makeRotationX(Math.PI / 2));
      D.geo(f, INKY, new THREE.Matrix4().lookAt(N, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)).setPosition(m));
    };
    const ride = (m: Omit<Mover, 'ph' | 'slot' | 'kids' | 'x' | 'y' | 'z' | 'ang'> & { u: number; h: number; v: number }, seats: number, busy: number) => {
      const o = p(m.u, m.h, m.v), k: number[] = [];
      for (let i = 0; i < seats; i++) if (rnd() < busy) { k.push(i); kids.push({ x: o.x, y: 0, z: o.z, look: Math.floor(rnd() * LOOKS.length) }); }
      movers.push({ kind: m.kind, w: m.w, len: m.len, x: o.x, y: o.y, z: o.z, ang: g.ang, ph: rnd() * TAU, slot: 0, kids: k });
    };

    switch (g.kind) {
      case 'tower': {
        const h = 1.6, v0 = g.big ? -1.9 : 0, w = 0.85, u0 = -0.9;
        deck(u0, v0, h, w, a, b);
        chute(u0 + w, 3.7, h, v0, e);
        // a climbing slope up the other side: footholds on a plank wall
        const f = u0 - w;
        sheet(P, p(f, h, v0 - 0.7), p(f, h, v0 + 0.7), p(-3.8, -0.15, v0 + 0.7), p(-3.8, -0.15, v0 - 0.7), WOOD, INKY);
        for (let k = 0; k < 9; k++) { const t = 0.12 + (k / 9) * 0.8; geo(D, new THREE.IcosahedronGeometry(0.085, 0), PAL[(g.tint + k) % 8], f + (-3.8 - f) * (1 - t), h * t + 0.02, v0 + [-0.42, 0.1, 0.45][k % 3]); }
        surf(-3.8, f, v0 - 0.7, v0 + 0.7, (u) => h * ((u + 3.8) / (f + 3.8)), 'climbing slope');
        guard(u0 - w, v0 - w * 0.95, u0 + w, v0 - w * 0.95, h, a);
        // the den underneath, a counter and a round door
        sheet(P, p(u0 - w, 0, v0 - w * 0.95), p(u0 + w, 0, v0 - w * 0.95), p(u0 + w, h - 0.16, v0 - w * 0.95), p(u0 - w, h - 0.16, v0 - w * 0.95), CREAM);
        if (g.big) {
          // a bridge across to a taller one, with a pole down and a drum to play
          const v1 = 2.1, h1 = 2.3;
          deck(u0, v1, h1, w, e, b);
          guard(u0 + w, v1 - w, u0 + w, v1 + w, h1, a); guard(u0 - w, v1 + w * 0.95, u0 + w, v1 + w * 0.95, h1, b);
          const A = v0 + w, B = v1 - w, n = 6;
          for (let k = 0; k < n; k++) { const t = (k + 0.5) / n, sag = Math.sin(t * Math.PI) * 0.16; box(D, u0, h + (h1 - h) * t - sag, A + (B - A) * t, 1.1, 0.08, (B - A) / n - 0.05, k % 2 ? WOOD : b); }
          for (const q of [-0.6, 0.6]) { P.bar(p(u0 + q, h + 0.75, A), p(u0 + q, h1 + 0.75, B), 0.045, ROPE, 4); rail(p(u0 + q, h + 0.8, A), p(u0 + q, h1 + 0.8, B), 'rope bridge'); }
          surf(u0 - 0.55, u0 + 0.55, A, B, (_u, v) => { const t = (v - A) / (B - A); return h + (h1 - h) * t - Math.sin(t * Math.PI) * 0.16; }, 'rope bridge');
          P.bar(p(u0 - w - 0.55, -0.4, v1), p(u0 - w - 0.55, h1 + 1.5, v1), 0.05, STEEL, 6); P.bar(p(u0 - w - 0.55, h1 + 1.5, v1), p(u0 - w, h1 + 1.5, v1), 0.05, STEEL, 4);
          stub(u0 - w - 0.55, v1, 0.07, h1 + 1.4);
          chute(u0 + w, 3.7, h1 - 0.02, v1, a);
        }
        break;
      }
      case 'slide': {
        const h = 1.7;
        box(P, -1.75, h - 0.06, 0, 0.7, 0.12, 0.84, a);
        for (const q of [-0.38, 0.38]) { P.bar(p(-2.6, -0.4, q), p(-2.05, h, q), 0.05, b, 5); P.bar(p(-1.45, -0.4, q), p(-1.45, h, q), 0.05, b, 5); P.bar(p(-2.05, h, q), p(-2.05, h + 0.75, q), 0.04, b, 4); P.bar(p(-2.05, h + 0.75, q), p(-1.4, h + 0.3, q), 0.04, b, 4); }
        for (let k = 1; k < 6; k++) { const t = k / 6; D.bar(p(-2.6 + 0.55 * t, h * t, -0.38), p(-2.6 + 0.55 * t, h * t, 0.38), 0.04, STEEL, 4); }
        surf(-2.5, -1.4, -0.42, 0.42, (u) => (u > -2.1 ? h : Math.max(0, h * ((u + 2.6) / 0.55))), 'slide');
        chute(-1.4, 2.6, h, 0, a);
        break;
      }
      case 'swing': case 'basket': {
        const L = g.hu - 0.3, H = g.kind === 'basket' ? 2.7 : 2.4, n = g.kind === 'basket' ? 1 : g.big ? 4 : 2;
        for (const q of [-1, 1]) for (const r of [-1, 1]) { P.bar(p(q * (L + 0.12), -0.4, r * 0.95), p(q * L, H, 0), 0.07, a, 6); }
        const end = (u: number) => surf(u - 0.09, u + 0.09, -0.92, 0.92, (_, v) => H * (1 - Math.abs(v) / 0.95), 'swing frame'); end(-L - 0.06); end(L + 0.06);
        if (g.big && n > 2) { for (const r of [-1, 1]) P.bar(p(0, -0.4, r * 0.95), p(0, H, 0), 0.07, a, 6); end(0); }
        P.bar(p(-L - 0.15, H, 0), p(L + 0.15, H, 0), 0.08, b, 6);
        rail(p(-L - 0.15, H + 0.09, 0), p(L + 0.15, H + 0.09, 0), 'swing bar');
        for (let k = 0; k < n; k++) ride({ kind: g.kind === 'basket' ? 'basket' : 'seat', u: ((k + 0.5) / n - 0.5) * 2 * (L - 0.1), h: H - 0.06, v: 0, w: 0.45 + rnd() * 0.35, len: H - 0.06 - 0.5 }, g.kind === 'basket' ? 2 : 1, 0.62);
        break;
      }
      case 'dome': {
        const R = 1.85, H = 1.75, ring = (k: number, el: number, m: number, off = 0) => { const q = ((k + off) / m) * TAU; return p(Math.cos(q) * R * Math.cos(el), Math.sin(el) * H, Math.sin(q) * R * Math.cos(el)); };
        const E0 = -0.12, E1 = 0.5, E2 = 1.02;
        for (let k = 0; k < 8; k++) {
          P.bar(ring(k, E0, 8), ring(k, E1, 8, 0.5), 0.045, a, 3); P.bar(ring(k + 1, E0, 8), ring(k, E1, 8, 0.5), 0.045, a, 3);
          P.bar(ring(k, E1, 8, 0.5), ring(k + 1, E1, 8, 0.5), 0.045, b, 3); P.bar(ring(k, E2, 8), ring(k + 1, E2, 8), 0.045, e, 3);
          P.bar(ring(k, E1, 8, 0.5), ring(k, E2, 8), 0.045, a, 3); P.bar(ring(k, E1, 8, 0.5), ring(k + 1, E2, 8), 0.045, a, 3);
          P.bar(ring(k, E2, 8), p(0, H, 0), 0.045, b, 3);
        }
        surf(-R, R, -R, R, (u, v) => { const d = (u * u + v * v) / (R * R); return d >= 1 ? -Infinity : H * Math.sqrt(1 - d); }, 'climbing dome');
        break;
      }
      case 'net': {
        const H = 4.6, R = 2.7;
        P.bar(p(0, -0.5, 0), p(0, H + 0.3, 0), 0.11, a, 8); geo(D, new THREE.IcosahedronGeometry(0.24, 1), 0xffd23a, 0, H + 0.4, 0);
        const at = (k: number, t: number) => { const q = (k / 8) * TAU + Math.PI / 8; return p(Math.cos(q) * R * (1 - t), H * t, Math.sin(q) * R * (1 - t)); };
        for (let k = 0; k < 8; k++) {
          P.bar(at(k, 0), at(k, 0.98), k % 2 ? 0.03 : 0.05, k % 2 ? ROPE : b, 3);
          for (let i = 1; i < 6; i++) D.bar(at(k, i * 0.15), at(k + 1, i * 0.15), 0.028, i % 2 ? ROPE : e, 3);
        }
        stub(0, 0, 0.14, H - 0.4, 'net mast');
        // two of the stays carry you up to the top
        for (const k of [0, 4]) { const A = at(k, 0.05), B = at(k, 0.9); rail(A, B, 'climbing rope', 'wire', 7); }
        break;
      }
      case 'seesaw': {
        P.bar(p(0, -0.3, -0.22), p(0, 0.62, 0), 0.07, b, 5); P.bar(p(0, -0.3, 0.22), p(0, 0.62, 0), 0.07, b, 5); P.bar(p(0, 0.6, -0.26), p(0, 0.6, 0.26), 0.08, INKY, 6);
        for (const q of [-1.55, 1.55]) { const o = p(q, 0.08, 0); D.geo(new THREE.TorusGeometry(0.17, 0.07, 4, 8), INKY, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(o)); }
        const tilt = { q: 0 };
        surf(-1.7, 1.7, -0.2, 0.2, (u) => 0.71 + u * Math.sin(tilt.q), 'seesaw');
        ride({ kind: 'plank', u: 0, h: 0.66, v: 0, w: 1.1 + rnd() * 0.4, len: 1.7 }, 2, 0.7);
        movers[movers.length - 1].tilt = tilt;
        break;
      }
      case 'spring': {
        for (let k = 0; k < 4; k++) { const f = new THREE.TorusGeometry(0.15 - k * 0.012, 0.035, 3, 8).applyMatrix4(new THREE.Matrix4().makeRotationX(Math.PI / 2 + 0.16)); geo(D, f, INKY, 0, 0.06 + k * 0.1, 0); }
        const kind = Math.floor(rnd() * 4), ball = (r: number, hex: number, u: number, h: number, v: number, sx = 1, sy = 1, sz = 1) => geo(D, new THREE.IcosahedronGeometry(r, 1), hex, u, h, v, sx, sy, sz);
        if (kind === 0) { ball(0.3, 0xffd23a, 0, 0.68, 0, 1.5, 0.8, 0.8); ball(0.2, 0xffd23a, 0.4, 1.02, 0); geo(D, new THREE.ConeGeometry(0.09, 0.22, 4).rotateZ(-Math.PI / 2), 0xff8a34, 0.66, 1, 0); geo(D, new THREE.ConeGeometry(0.13, 0.3, 4).rotateZ(0.9), 0xffd23a, -0.48, 0.86, 0); }
        else if (kind === 1) { ball(0.28, a, 0, 0.7, 0, 1.6, 0.85, 0.75); ball(0.17, a, 0.44, 1.1, 0, 1.4, 1, 0.8); D.bar(p(0.3, 0.8, 0), p(0.42, 1.12, 0), 0.11, a, 5); box(D, 0.2, 1.06, 0, 0.3, 0.3, 0.07, CREAM); box(D, -0.5, 0.78, 0, 0.12, 0.4, 0.07, CREAM); }
        else if (kind === 2) { geo(D, new THREE.CylinderGeometry(0.24, 0.24, 0.85, 8).rotateZ(Math.PI / 2), STEEL, -0.02, 0.7, 0); geo(D, new THREE.ConeGeometry(0.24, 0.42, 8).rotateZ(-Math.PI / 2), a, 0.6, 0.7, 0); for (const q of [-1, 1]) box(D, -0.36, 0.7, q * 0.3, 0.32, 0.06, 0.26, a); box(D, -0.36, 0.98, 0, 0.3, 0.3, 0.06, a); }
        else { ball(0.3, b, 0, 0.72, 0, 1.45, 1, 0.6); geo(D, new THREE.ConeGeometry(0.26, 0.4, 4).rotateZ(-Math.PI / 2 + Math.PI), b, -0.52, 0.76, 0, 1, 1, 0.35); ball(0.07, CREAM, 0.3, 0.84, 0.13); ball(0.07, CREAM, 0.3, 0.84, -0.13); }
        D.bar(p(0.22, 0.98, -0.26), p(0.22, 0.98, 0.26), 0.035, INKY, 4); D.bar(p(0.1, 0.5, -0.3), p(0.1, 0.5, 0.3), 0.035, INKY, 4);
        surf(-0.45, 0.45, -0.24, 0.24, () => 0.85, 'spring rider');
        break;
      }
      case 'roundabout': {
        geo(P, new THREE.CylinderGeometry(0.3, 0.4, 0.4, 8), INKY, 0, 0, 0);
        const floor = surf(-1.3, 1.3, -1.3, 1.3, (u, v) => (u * u + v * v < 1.69 ? 0.35 : -Infinity), 'roundabout').pose = { x: g.x, y: y0, z: g.z, yaw: 0, spin: true };
        ride({ kind: 'disc', u: 0, h: 0.3, v: 0, w: (rnd() < 0.5 ? -1 : 1) * (0.7 + rnd() * 0.7), len: 0.85 }, 3, 0.55);
        movers[movers.length - 1].floor = floor;
        break;
      }
      case 'sand': {
        const U = g.hu - 0.15, V = g.hv - 0.15;
        for (const q of [-1, 1]) { box(P, q * U, 0.05, 0, 0.26, 0.5, V * 2 + 0.26, a); box(P, 0, 0.05, q * V, U * 2, 0.5, 0.26, b); }
        P.quad(p(-U, 0.1, V), p(U, 0.1, V), p(U, 0.1, -V), p(-U, 0.1, -V), SAND);
        // a castle, a bucket and a spade
        const cu = (rnd() - 0.5) * U * 0.7, cv = (rnd() - 0.5) * V * 0.7;
        geo(D, new THREE.CylinderGeometry(0.42, 0.55, 0.3, 8), 0xe8c47c, cu, 0.22, cv);
        for (const [i, j, r] of [[0, 0, 0.2], [0.34, 0.1, 0.13], [-0.28, 0.24, 0.13], [-0.1, -0.34, 0.13]]) { geo(D, new THREE.CylinderGeometry(r * 0.85, r, 0.34, 6), 0xf0d08a, cu + i, 0.46, cv + j); geo(D, new THREE.ConeGeometry(r * 1.05, 0.2, 6), 0xe8c47c, cu + i, 0.72, cv + j); }
        D.bar(p(cu, 0.75, cv), p(cu, 1.1, cv), 0.015, INKY, 3); D.tri(p(cu, 1.1, cv), p(cu + 0.24, 1.02, cv), p(cu, 0.94, cv), 0xff4f6a); D.tri(p(cu, 0.94, cv), p(cu + 0.24, 1.02, cv), p(cu, 1.1, cv), 0xff4f6a);
        geo(D, new THREE.CylinderGeometry(0.15, 0.11, 0.24, 7), e, -cu + 0.3, 0.22, -cv - 0.4);
        surf(-U - 0.13, U + 0.13, -V - 0.13, V + 0.13, (u, v) => (Math.abs(u) > U - 0.13 || Math.abs(v) > V - 0.13 ? 0.3 : 0.1), 'sandpit');
        const q = [p(-U, 0.33, -V), p(U, 0.33, -V), p(U, 0.33, V), p(-U, 0.33, V)];
        for (let k = 0; k < 4; k++) rail(q[k], q[(k + 1) % 4], 'sandpit edge', 'coping');
        break;
      }
      case 'zip': {
        const L = g.hu - 0.7, top = 3.2, low = 2.55;
        for (const [q, h] of [[-L, top], [L, low]] as const) {
          for (const r of [-1, 1]) { P.bar(p(q, -0.4, r * 1), p(q, h + 0.12, r * 0.08), 0.09, a, 6); stub(q, r * 0.8, 0.12, 1.3); }
          P.bar(p(q, -0.4, 0), p(q, h * 0.55, 0), 0.02, a, 3);
        }
        P.bar(p(-L, top, 0), p(L, low, 0), 0.035, INKY, 4);
        rail(p(-L + 0.2, top + 0.04, 0), p(L - 0.2, low + 0.04, 0), 'zip wire', 'wire');
        // the mound you start from
        box(P, -L + 1, 0.35, 0, 1.2, 0.9, 1.1, WOOD); surf(-L + 0.4, -L + 1.6, -0.55, 0.55, () => 0.8, 'zip start');
        ride({ kind: 'trolley', u: 0, h: 0, v: 0, w: 5, len: L }, 1, 0.75);
        break;
      }
      case 'house': {
        box(P, 0, 0.55, 0, 1.6, 1.3, 1.4, a);
        const r = [p(-0.95, 1.12, -0.88), p(0.95, 1.12, -0.88), p(0.95, 1.12, 0.88), p(-0.95, 1.12, 0.88)], R = [p(-0.95, 1.95, 0), p(0.95, 1.95, 0)];
        sheet(P, r[1], r[0], R[0], R[1], b); sheet(P, r[3], r[2], R[1], R[0], b);
        for (const [i, q] of [[0, -0.8], [1, 0.8]]) { const x = [p(q, 1.18, -0.7), p(q, 1.18, 0.7), p(q, 1.86, 0)]; P.tri(x[0], x[1], x[2], i ? CREAM : CREAM); P.tri(x[1], x[0], x[2], CREAM); }
        box(D, 0.805, 0.5, 0, 0.02, 0.95, 0.5, INKY); for (const q of [-1, 1]) { box(D, 0, 0.72, q * 0.705, 0.5, 0.42, 0.02, INKY); box(D, 0, 0.47, q * 0.74, 0.62, 0.09, 0.14, e); }
        surf(-0.95, 0.95, -0.88, 0.88, (_u, v) => 1.95 - (Math.abs(v) / 0.88) * 0.8, 'playhouse');
        rail(p(-0.95, 2, 0), p(0.95, 2, 0), 'playhouse ridge', 'coping');
        break;
      }
      case 'beam': {
        const q = [[-2.4, -0.5], [-0.8, 0.5], [0.8, -0.5], [2.4, 0.5]];
        for (let k = 0; k < 3; k++) { const A = p(q[k][0], 0.42, q[k][1]), B = p(q[k + 1][0], 0.42, q[k + 1][1]); P.bar(A, B, 0.11, [a, b, e][k], 4); rail(A.clone().setY(A.y + 0.1), B.clone().setY(B.y + 0.1), 'balance beam'); }
        for (const [u, v] of q) { post(u, v, 0.5, 0.1, WOOD); }
        break;
      }
      case 'bars': {
        const H = 2.2, L = 1.6;
        for (const i of [-1, 1]) for (const j of [-1, 1]) { post(i * L, j * 0.45, H, 0.06, a); stub(i * L, j * 0.45, 0.09, H - 0.2); }
        for (const j of [-0.45, 0.45]) { P.bar(p(-L, H, j), p(L, H, j), 0.06, b, 5); rail(p(-L, H + 0.07, j), p(L, H + 0.07, j), 'monkey bars'); }
        for (let k = 0; k < 8; k++) { const u = -L + 0.2 + (k / 7) * (L * 2 - 0.4); D.bar(p(u, H, -0.45), p(u, H, 0.45), 0.035, STEEL, 4); }
        for (let k = 1; k < 5; k++) D.bar(p(-L, k * 0.42, -0.45), p(-L, k * 0.42, 0.45), 0.035, STEEL, 4);
        break;
      }
      case 'trampoline': {
        geo(P, new THREE.CylinderGeometry(1.3, 1.36, 0.7, 16), a, 0, -0.25, 0); geo(P, new THREE.CylinderGeometry(1.02, 1.02, 0.02, 16), INKY, 0, 0.115, 0);
        for (let k = 0; k < 12; k++) { const q = (k / 12) * TAU; geo(D, new THREE.BoxGeometry(0.12, 0.02, 0.05).rotateY(-q), CREAM, Math.cos(q) * 1.1, 0.125, Math.sin(q) * 1.1); }
        surf(-1.3, 1.3, -1.3, 1.3, (u, v) => (u * u + v * v < 1.69 ? 0.12 : -Infinity), 'trampoline');
        pads.push({ x: g.x, z: g.z, y: y0 + 0.12, yaw: g.ang, vy: 11.5, r: 1.05, base: y0, cd: 0 });
        break;
      }
    }
    counts[NAMES[g.kind]] = (counts[NAMES[g.kind]] ?? 0) + 1;
    // nothing else is put on it (people, lamps, cans); you can pass through where it isn't solid
    const ground = new Oriented(g.x, g.z, g.ang, y0, -g.hu, g.hu, -g.hv, g.hv, () => 1, 'playground');
    (ground as Surface).soft = true; world.add(ground);
  }

  for (const m of P.build(mat)) big.add(m);
  for (const m of D.build(mat, true)) small.add(m);

  // ---- what moves: one instanced mesh per part, and one per look of kid ----
  const parts = new Map<Mover['kind'], THREE.InstancedMesh>(), live: THREE.InstancedMesh[] = [];
  const inst = (paint: (p: Paint) => void, n: number, name: string) => {
    const q = new Paint(); paint(q);
    const one = q.build(mat)[0], m = new THREE.InstancedMesh(one.geometry, mat, Math.max(1, n));
    m.frustumCulled = false; m.name = name; m.visible = false;
    group.add(m); live.push(m);
    return m;
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const n = (k: Mover['kind']) => movers.filter((m) => m.kind === k).length;
  // (each hangs or turns about its own origin; x runs along the frame's bar, z the way it swings)
  if (n('seat')) parts.set('seat', inst((q) => { for (const x of [-0.24, 0.24]) q.bar(V(x, 0, 0), V(x, -1.84, 0), 0.02, STEEL, 3); q.box(0.54, 0.06, 0.24, 0, -1.84, 0, INKY); }, n('seat'), 'swing seats'));
  if (n('basket')) parts.set('basket', inst((q) => { for (const x of [-1, 1]) for (const z of [-1, 1]) q.bar(V(x * 0.35, 0, 0), V(x * 0.42, -2.05, z * 0.42), 0.02, STEEL, 3); q.geo(new THREE.TorusGeometry(0.6, 0.07, 5, 12).rotateX(Math.PI / 2), 0xff4f6a, new THREE.Matrix4().setPosition(0, -2.05, 0)); q.geo(new THREE.CylinderGeometry(0.58, 0.45, 0.1, 10), INKY, new THREE.Matrix4().setPosition(0, -2.12, 0)); }, n('basket'), 'basket swings'));
  if (n('plank')) parts.set('plank', inst((q) => { q.box(3.5, 0.08, 0.26, 0, 0, 0, 0xffc628); for (const x of [-1, 1]) { q.box(0.42, 0.06, 0.34, x * 1.45, 0.06, 0, 0xff4f6a); q.bar(V(x * 1.08, 0, 0), V(x * 1.08, 0.36, 0), 0.03, INKY, 4); q.bar(V(x * 1.08, 0.36, -0.16), V(x * 1.08, 0.36, 0.16), 0.03, INKY, 4); } }, n('plank'), 'seesaws'));
  if (n('disc')) parts.set('disc', inst((q) => {
    for (let k = 0; k < 12; k++) { const A = (k / 12) * TAU, B = ((k + 1) / 12) * TAU, r = 1.3, hex = [0x2fb4ee, CREAM, 0xff8a34][k % 3]; q.tri(V(0, 0.05, 0), V(Math.cos(B) * r, 0.05, Math.sin(B) * r), V(Math.cos(A) * r, 0.05, Math.sin(A) * r), hex); q.quad(V(Math.cos(A) * r, 0.05, Math.sin(A) * r), V(Math.cos(B) * r, 0.05, Math.sin(B) * r), V(Math.cos(B) * r, -0.08, Math.sin(B) * r), V(Math.cos(A) * r, -0.08, Math.sin(A) * r), INKY); }
    q.bar(V(0, 0, 0), V(0, 0.8, 0), 0.07, 0xffc628, 6);
    for (let k = 0; k < 4; k++) { const A = (k / 4) * TAU, C = Math.cos(A), S = Math.sin(A); q.bar(V(C * 1.15, 0.05, S * 1.15), V(C * 1.15, 0.72, S * 1.15), 0.035, 0xffc628, 4); q.bar(V(C * 1.15, 0.72, S * 1.15), V(0, 0.76, 0), 0.035, 0xffc628, 4); }
  }, n('disc'), 'roundabouts'));
  if (n('trolley')) parts.set('trolley', inst((q) => { q.box(0.3, 0.12, 0.12, 0, -0.06, 0, INKY); q.bar(V(0, -0.1, 0), V(0, -1.9, 0), 0.022, INKY, 3); q.geo(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 8), 0xff4f6a, new THREE.Matrix4().setPosition(0, -1.92, 0)); }, n('trolley'), 'zip wire seats'));
  const looks = kids.length ? LOOKS.map((l) => inst((q) => kid(q, l), kids.length, 'playing kids')) : [];

  const M = new THREE.Matrix4(), T = new THREE.Matrix4(), K = new THREE.Matrix4();
  let t = 0, out = true;
  let kidOf = 0;
  for (const m of movers) { m.slot = kidOf; kidOf += m.kids.length; }
  return {
    group, big, small, movers: live, pads, counts, sites: placed,
    update(dt, who) {
      if (!movers.length) return;
      t += dt;
      const used = new Map<Mover['kind'], number>(), seen = LOOKS.map(() => 0);
      if (who) for (const m of movers) {
        if ((m.x - who.x) ** 2 + (m.z - who.z) ** 2 > LIVE * LIVE) continue;
        const mesh = parts.get(m.kind)!, i = used.get(m.kind) ?? 0, there = out && m.kids.length > 0;
        used.set(m.kind, i + 1);
        const seat = (x: number, y: number, z: number, yaw: number) => {
          const k = kids[m.slot + seat.n++], l = k.look;
          looks[l].setMatrixAt(seen[l]++, K.makeRotationY(yaw).setPosition(x, y, z).premultiply(M));
        };
        seat.n = 0;
        // (empty swings stir in the wind)
        const go = there ? 1 : 0.09;
        M.makeRotationY(-m.ang).setPosition(m.x, m.y, m.z);
        if (m.kind === 'seat') {
          const a = Math.sin(t * Math.sqrt(9.8 / 1.84) * 0.86 + m.ph) * m.w * go;
          M.multiply(T.makeRotationX(a)); mesh.setMatrixAt(i, M);
          if (there) seat(0, -1.8, 0, 0);
        } else if (m.kind === 'basket') {
          M.multiply(T.makeRotationX(Math.sin(t * 1.9 + m.ph) * m.w * 0.7 * go)); mesh.setMatrixAt(i, M);
          if (there) m.kids.forEach((_, k) => seat((k - (m.kids.length - 1) / 2) * 0.5, -2.05, 0, k ? Math.PI : 0));
        } else if (m.kind === 'plank') {
          // up, a moment, down with a bump
          const q = m.kids.length > 1 && out ? clamp(Math.sin(t * m.w * 1.6 + m.ph) * 1.5, -1, 1) : there ? (m.kids[0] ? -1 : 1) : 1;
          // (with nobody on the other end it goes down under you)
          const c = Math.cos(m.ang), s = Math.sin(m.ang), u = (who.x - m.x) * c + (who.z - m.z) * s, v = (who.z - m.z) * c - (who.x - m.x) * s;
          const me = !there && Math.abs(u) < 1.75 && Math.abs(v) < 0.35 && who.y > m.y - 0.7 && who.y < m.y + 0.8 && Math.abs(u) > 0.15;
          m.tilt!.q = there ? q * 0.29 : damp(m.tilt!.q, me ? -Math.sign(u) * 0.29 : m.tilt!.q < 0 ? -0.29 : 0.29, 5, dt);
          M.multiply(T.makeRotationZ(m.tilt!.q)); mesh.setMatrixAt(i, M);
          if (there) for (const k of m.kids) seat(k ? 1.45 : -1.45, 0.1, 0, k ? -Math.PI / 2 : Math.PI / 2);
        } else if (m.kind === 'disc') {
          // (kids push it round; empty it barely turns, till you step on)
          const me = Math.hypot(who.x - m.x, who.z - m.z) < 1.3 && Math.abs(who.y - m.y) < 0.6;
          const w = m.speed = damp(m.speed ?? 0, m.w * (there ? 1.4 : me ? 1.1 : 0.12), 1.2, dt); m.a = (m.a ?? m.ph) + w * dt; m.floor!.yaw = m.a;
          M.multiply(T.makeRotationY(m.a)); mesh.setMatrixAt(i, M);
          if (there) for (const k of m.kids) { const a = (k / 3) * TAU + 0.5; seat(Math.cos(a) * m.len, 0.06, Math.sin(a) * m.len, Math.atan2(-Math.cos(a), -Math.sin(a))); }
        } else {
          // down the wire, a bounce at the end, and walked back up
          const L = m.len - 1.2, cyc = 11, q = (t + m.ph * 2) % cyc, f = there ? (q < 3.4 ? (q / 3.4) ** 1.4 : q < 5 ? 1 - Math.sin(((q - 3.4) / 1.6) * Math.PI) * 0.12 : Math.max(0, 1 - (q - 5) / 5)) : 0.04, u = -L + 2 * L * f;
          const y = 3.2 + (2.55 - 3.2) * ((u + m.len) / (2 * m.len)), sway = q < 3.4 && there ? Math.min(0.35, q * 0.2) : Math.sin(t * 2) * 0.05;
          M.multiply(T.makeTranslation(u, y, 0)).multiply(T.makeRotationZ(-sway)); mesh.setMatrixAt(i, M);
          if (there && q < 5.4) seat(0.02, -1.86, 0, Math.PI / 2);
        }
      }
      for (const [k, m] of parts) { m.count = used.get(k) ?? 0; m.visible = m.count > 0; if (m.visible) m.instanceMatrix.needsUpdate = true; }
      looks.forEach((m, k) => { m.count = seen[k]; m.visible = seen[k] > 0; if (m.visible) m.instanceMatrix.needsUpdate = true; });
    },
    setNight(k) { out = k < 0.5; },
  };
}

const NAMES: Record<GearKind, string> = {
  tower: 'play towers', slide: 'slides', swing: 'swings', basket: 'basket swings', dome: 'climbing domes', net: 'climbing nets', seesaw: 'seesaws', spring: 'spring riders', roundabout: 'roundabouts',
  sand: 'sandpits', zip: 'zip wires', house: 'playhouses', beam: 'balance beams', bars: 'monkey bars', trampoline: 'trampolines',
};

interface Look { skin: number; hair: number; top: number; legs: number; tail?: boolean }
const LOOKS: Look[] = [
  { skin: 0xf0b890, hair: 0x6a3a2a, top: 0xff4f6a, legs: 0x2f5fd0 }, { skin: 0x8a5a3c, hair: 0x2a1c2c, top: 0xffc628, legs: 0x24c8bc, tail: true },
  { skin: 0xd89868, hair: 0x3a2432, top: 0x3ac87a, legs: 0x8a5ae8 }, { skin: 0x5a3a2c, hair: 0x1c1626, top: 0xff8a34, legs: 0xfff6e0, tail: true },
];
/** a child sitting down, feet out in front (towards +z), hands up on the ropes */
function kid(q: Paint, l: Look) {
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  q.geo(new THREE.CylinderGeometry(0.12, 0.17, 0.42, 7), l.top, new THREE.Matrix4().setPosition(0, 0.22, 0));
  q.geo(new THREE.IcosahedronGeometry(0.17, 1), l.skin, new THREE.Matrix4().setPosition(0, 0.6, 0.01));
  q.geo(new THREE.SphereGeometry(0.19, 8, 5, 0, TAU, 0, 1.65).rotateX(-0.45), l.hair, new THREE.Matrix4().setPosition(0, 0.63, -0.015));
  if (l.tail) q.geo(new THREE.ConeGeometry(0.075, 0.28, 5).rotateX(2.5), l.hair, new THREE.Matrix4().setPosition(0, 0.58, -0.24));
  for (const x of [-1, 1]) {
    q.bar(V(x * 0.085, 0.08, 0), V(x * 0.095, 0.08, 0.32), 0.07, l.legs, 5); q.bar(V(x * 0.095, 0.1, 0.32), V(x * 0.1, -0.2, 0.42), 0.055, l.skin, 5);
    q.box(0.1, 0.09, 0.19, x * 0.1, -0.23, 0.47, CREAM);
    q.bar(V(x * 0.13, 0.38, 0), V(x * 0.25, 0.3, 0.06), 0.045, l.top, 4); q.bar(V(x * 0.25, 0.28, 0.06), V(x * 0.24, 0.62, 0.05), 0.04, l.skin, 4);
  }
}
