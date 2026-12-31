import { stepped } from '../render/style';
import * as THREE from 'three';
import type { Building, MapData } from '../geo/mapdata';
import { Oriented, Rail, qpProfile, type World } from './collision';
import { Pit } from './pits';
import { bench, wallRide, type Kit, type C3, type Own, type Palette, type RoomPlan, type V2 } from './interiors';

// Eleven more kinds of room, each with a shape and a light of its own: an indoor skatepark, a bowling
// alley you can bowl in, a game centre, a sports hall with a game on, baths with the water let out,
// a food hall, a picture house, a winter garden, a hall of servers, a library and a warehouse. They're planned
// after everything else (interiors.ts), from what the map says a building is or by turns, and range
// from a dozen metres across to the best part of fifty.

const hex = (h: string): C3 => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };

export type NewLook = 'skate' | 'bowling' | 'games' | 'court' | 'baths' | 'food' | 'theatre' | 'garden' | 'servers' | 'library' | 'depot';
export const NEW_LOOKS: NewLook[] = ['skate', 'bowling', 'games', 'court', 'baths', 'food', 'theatre', 'garden', 'servers', 'library', 'depot'];
export const isNew = (l: string): l is NewLook => (NEW_LOOKS as string[]).includes(l);

/** how big each likes to be: the most and the least along and across, the building it needs, half its doorway, and its height */
export interface Fit { maxU: number; maxV: number; minU: number; minV: number; area: number; dw: number; clear: number; need: number }
export const FITS: Record<NewLook, Fit> = {
  skate: { maxU: 46, maxV: 24, minU: 23, minV: 13, area: 800, dw: 3, clear: 9.5, need: 7.4 },
  bowling: { maxU: 30, maxV: 17, minU: 19, minV: 9, area: 420, dw: 2.4, clear: 5.4, need: 5.6 },
  games: { maxU: 25, maxV: 15, minU: 12.5, minV: 8.4, area: 330, dw: 2.4, clear: 5, need: 5.4 },
  court: { maxU: 34, maxV: 22, minU: 23, minV: 13.6, area: 760, dw: 2.7, clear: 10, need: 7.6 },
  baths: { maxU: 36, maxV: 19, minU: 21, minV: 12.6, area: 700, dw: 2.7, clear: 9.5, need: 7 },
  food: { maxU: 32, maxV: 18, minU: 15, minV: 9.4, area: 450, dw: 2.6, clear: 7.4, need: 5.8 },
  theatre: { maxU: 32, maxV: 20, minU: 19, minV: 12, area: 600, dw: 2.6, clear: 9.5, need: 7 },
  garden: { maxU: 38, maxV: 24, minU: 14, minV: 10.5, area: 450, dw: 2.7, clear: 11, need: 7 },
  servers: { maxU: 32, maxV: 16, minU: 14, minV: 8.8, area: 380, dw: 2.4, clear: 5.2, need: 5.4 },
  library: { maxU: 34, maxV: 19, minU: 15, minV: 10.4, area: 480, dw: 2.6, clear: 10, need: 7 },
  depot: { maxU: 48, maxV: 27, minU: 21, minV: 12, area: 760, dw: 3, clear: 11, need: 7.2 },
};

/** the shell round it: what light there is, what's overhead, what's underfoot */
export interface Style { windows: 'tall' | 'high' | 'none'; roof: 'vault' | 'panels' | 'glass' | 'truss'; floor: 'tiles' | 'boards' | 'carpet' | 'plates' | 'paving'; balcony?: boolean }
export const STYLES: Record<NewLook, Style> = {
  depot: { windows: 'high', roof: 'truss', floor: 'plates' }, skate: { windows: 'high', roof: 'truss', floor: 'plates' }, bowling: { windows: 'none', roof: 'panels', floor: 'carpet' }, games: { windows: 'none', roof: 'panels', floor: 'carpet' },
  court: { windows: 'high', roof: 'truss', floor: 'boards' }, baths: { windows: 'high', roof: 'glass', floor: 'tiles' }, food: { windows: 'tall', roof: 'truss', floor: 'tiles', balcony: true },
  theatre: { windows: 'none', roof: 'vault', floor: 'carpet' }, garden: { windows: 'tall', roof: 'glass', floor: 'paving' }, servers: { windows: 'none', roof: 'panels', floor: 'plates' }, library: { windows: 'tall', roof: 'vault', floor: 'boards', balcony: true },
};
/** what it says over the door, on what colour */
export const SIGNS: Record<NewLook, [string, string]> = {
  depot: ['WAREHOUSE', '#d8601c'], skate: ['SKATE HALL', '#1f8a8a'], bowling: ['BOWLING', '#b8247a'], games: ['GAME CENTRE', '#4a2ad0'], court: ['SPORTS HALL', '#d8541c'], baths: ['BATHS', '#1a7ab8'],
  food: ['FOOD HALL', '#b8401f'], theatre: ['PICTURE HOUSE', '#8a1a34'], garden: ['WINTER GARDEN', '#1f7a4a'], servers: ['DATA CENTRE', '#143a78'], library: ['LIBRARY', '#5a3420'],
};

/** which of them a building is on the map, if it says */
export function mapped(b: Building, tags: string[]): NewLook | null {
  const t = tags.join(' ') + ' ' + b.kind + ' ' + (b.use ?? '') + ' ' + (b.inside ?? ''), n = (b.name ?? '').toLowerCase();
  if (/bowling/.test(t)) return 'bowling';
  if (/\blibrary\b/.test(t)) return 'library';
  if (/cinema|theatre/.test(t)) return 'theatre';
  if (/food_court|food_hall/.test(t)) return 'food';
  if (/amusement_arcade|adult_gaming/.test(t)) return 'games';
  if (/data_cent/.test(t)) return 'servers';
  if (/warehouse|distribution|logistics|storage_rental|wholesale/.test(t)) return 'depot';
  if (/swimming|public_bath|water_park/.test(t)) return 'baths';
  if (/sports_hall|sports_centre|fitness_centre|gymnasium/.test(t)) return /swim|pool|aquat|bath/.test(n) ? 'baths' : 'court';
  if (/conservatory|botanical/.test(t)) return 'garden';
  return null;
}

/**
 * A number of a building's own, the same whichever map it's on. (Its middle to the nearest ten
 * metres or so, which the edge of a map can't move as long as the building's whole.)
 */
export function ownDie(b: Building, md: MapData, x: number, z: number) {
  const q = Math.imul(Math.round(md.proj.lat(z) * 1e4), 73856093) ^ Math.imul(Math.round(md.proj.lon(x) * 1e4), 19349663) ^ Math.round(b.area / 40);
  return ((Math.imul(q ^ (q >>> 13), 0x5bd1e995) >>> 0) % 9973) / 9973;
}

// ---------------------------------------------------------------------------------------------
// the shell: floors and roofs
// ---------------------------------------------------------------------------------------------

/** a number from 0 to 1 for a place in a pattern */
const dice = (a: number, b: number, c = 0) => { let q = Math.imul(a * 374761393 + b * 668265263 + c * 1274126177, 1103515245); q = Math.imul(q ^ (q >>> 13), 1274126177); return ((q ^ (q >>> 16)) >>> 0) / 4294967296; };
const mix = (a: C3, b: C3, t: number): C3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** `hole`: where the floor's left open (an empty pool) */
export function layFloor(k: Kit, C: Palette, kind: Style['floor'], hl: number, hw: number, y: number, hole?: (u: number, v: number) => boolean) {
  const Q = (a: number, b: number, c: number, e: number, col: C3, g = 0.93, h = 0.01) => k.quad([k.W(a, c, y + h), k.W(b, c, y + h), k.W(b, e, y + h), k.W(a, e, y + h)], col, g);
  if (kind === 'boards') { // narrow strips of a few woods, end to end
    const nv = Math.round((2 * hw) / 0.62), w = (2 * hw) / nv;
    for (let j = 0; j < nv; j++) { const v = -hw + j * w; let u = -hl; for (let i = 0; u < hl - 0.01; i++) { const l = i ? 5.2 : 1.4 + dice(j, 7) * 3.6, e = Math.min(hl, u + l); Q(u, e, v, v + w, mix(C.floorA, C.floorB, dice(i, j)), 0.95); u = e; } }
    return;
  }
  if (kind === 'carpet') { // dark, with bright bits scattered over it
    Q(-hl, hl, -hw, hw, C.floorA, 0.95);
    const bits = [C.floorB, C.accent, C.trim, C.edge], st = 1.55;
    for (let u = -hl + 0.9, i = 0; u < hl - 0.7; u += st, i++) for (let v = -hw + 0.9, j = 0; v < hw - 0.7; v += st, j++) {
      const a = u + (dice(i, j) - 0.5) * 0.9, b = v + (dice(i, j, 1) - 0.5) * 0.9, t = dice(i, j, 2) * 3, c = bits[Math.floor(dice(i, j, 3) * 4)], co = Math.cos(t), si = Math.sin(t), P = (x: number, z: number) => k.W(a + x * co - z * si, b + x * si + z * co, y + 0.016);
      if ((i + j) % 3 === 0) k.quad([P(-0.2, -0.12), P(0.2, -0.12), P(0, 0.22), P(0, 0.22)], c, 0.85); else if ((i + j) % 3 === 1) k.quad([P(-0.34, -0.045), P(0.34, -0.045), P(0.34, 0.045), P(-0.34, 0.045)], c, 0.85); else k.quad([P(0, -0.15), P(0.15, 0), P(0, 0.15), P(-0.15, 0)], c, 0.85);
    }
    return;
  }
  const size = kind === 'plates' ? 1.9 : kind === 'paving' ? 1.35 : 1.5, nu = Math.round((2 * hl) / size), nv = Math.round((2 * hw) / size), a = (2 * hl) / nu, b = (2 * hw) / nv;
  if (!hole) Q(-hl, hl, -hw, hw, C.edge, 0.8, 0);
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const u = -hl + i * a, v = -hw + j * b, rim = i === 0 || j === 0 || i === nu - 1 || j === nv - 1;
    if (hole && [[u, v], [u + a, v], [u, v + b], [u + a, v + b]].some(([x, z]) => hole(x, z))) continue;
    const g = kind === 'paving' ? 0.02 + dice(i, j, 5) * 0.05 : kind === 'plates' ? 0.025 : 0.02, t = dice(i, j), col = kind === 'tiles' ? (rim ? C.edge : (i + j) % 2 ? C.floorB : C.floorA) : mix(C.floorA, C.floorB, kind === 'plates' ? ((i + j) % 2 ? 0.75 : 0.1) + t * 0.15 : t);
    Q(u + g, u + a - g, v + g, v + b - g, col, 0.95);
  }
}

/** what's overhead, from the tops of the walls at ys (a flat roof's are at the ceiling) */
export function layRoof(k: Kit, C: Palette, kind: Style['roof'], hl: number, hw: number, ys: number, ceil: number) {
  if (kind === 'glass') { // a glass barrel, iron ribs, and the sky in it
    const rise = ceil - ys, nb = Math.max(4, Math.round((2 * hl) / 2.6)), SEG = 12, arch = (w: number) => ys + rise * Math.sin(Math.PI * w), V = (w: number) => -hw + 2 * hw * w, sky = [C.ceil, mix(C.ceil, C.glow, 0.45), mix(C.ceil, C.trim, 0.65)];
    for (let i = 0; i < nb; i++) {
      const a = -hl + (2 * hl * i) / nb, b = -hl + (2 * hl * (i + 1)) / nb;
      for (let s = 0; s < SEG; s++) {
        const w0 = s / SEG, w1 = (s + 1) / SEG, m = 0.06, mw = 0.008, P = (u: number, w: number, d = 0) => k.W(u, V(w), arch(w) + d), t = Math.sin(i * 0.9 + s * 0.7) + Math.sin(i * 0.37 - s * 1.1);
        k.quad([P(a, w0, 0.03), P(b, w0, 0.03), P(b, w1, 0.03), P(a, w1, 0.03)], C.rib, 0.9);
        k.quad([P(a + m, w0 + mw), P(b - m, w0 + mw), P(b - m, w1 - mw), P(a + m, w1 - mw)], t > 1.05 ? sky[2] : t > 0.2 ? sky[1] : sky[0], 0.94 + 0.06 * Math.sin(Math.PI * w0));
        if (i % 3 === 0 && i) k.quad([P(a - 0.13, w0, -0.2), P(a + 0.13, w0, -0.2), P(a + 0.13, w1, -0.2), P(a - 0.13, w1, -0.2)], C.rib, 0.75);
      }
      if (i % 3 === 0 && i) k.box(a, 0, 0.05, hw, ys - 0.06, ys + 0.06, C.rib);
    }
    return;
  }
  k.quad([k.W(-hl, -hw, ceil), k.W(hl, -hw, ceil), k.W(hl, hw, ceil), k.W(-hl, hw, ceil)], C.ceil, 0.85);
  if (kind === 'truss') { // steel frames across, with strip lights hung between
    const n = Math.max(2, Math.round((2 * hl) / 5.4)), d = ceil - ys, nw = Math.max(4, Math.round(hw)), bar = (u: number, v0: number, y0: number, v1: number, y1: number, t: number) => { for (const g of [-0.07, 0.07]) k.quad([k.W(u + g, v0, y0 - t), k.W(u + g, v1, y1 - t), k.W(u + g, v1, y1 + t), k.W(u + g, v0, y0 + t)], C.rib, g > 0 ? 0.95 : 0.75); k.quad([k.W(u - 0.07, v0, y0 - t), k.W(u + 0.07, v0, y0 - t), k.W(u + 0.07, v1, y1 - t), k.W(u - 0.07, v1, y1 - t)], C.rib, 0.6); };
    for (let i = 1; i < n; i++) { const u = -hl + (2 * hl * i) / n; bar(u, -hw, ceil - 0.12, hw, ceil - 0.12, 0.09); bar(u, -hw, ceil - d, hw, ceil - d, 0.09); for (let j = 0; j < nw; j++) { const a = -hw + (2 * hw * j) / nw, b = a + (2 * hw) / nw, up = j % 2; bar(u, a, up ? ceil - 0.2 : ceil - d, b, up ? ceil - d : ceil - 0.2, 0.05); } }
    for (let i = 0; i < n; i++) { const u = -hl + (2 * hl * (i + 0.5)) / n; for (const f of hw > 8 ? [-0.6, 0, 0.6] : [-0.45, 0.45]) { const v = f * hw; k.box(u, v, 1.05, 0.2, ceil - d - 0.12, ceil - d + 0.04, C.trim); k.quad([k.W(u - 1, v - 0.16, ceil - d - 0.14), k.W(u + 1, v - 0.16, ceil - d - 0.14), k.W(u + 1, v + 0.16, ceil - d - 0.14), k.W(u - 1, v + 0.16, ceil - d - 0.14)], C.glow, 1); for (const g of [-0.8, 0.8]) k.box(u + g, v, 0.02, 0.02, ceil - d, ceil, C.rib); } }
    return;
  }
  // a low ceiling in squares, some of them lit
  const nu = Math.round((2 * hl) / 1.8), nv = Math.round((2 * hw) / 1.8);
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const a = -hl + (2 * hl * i) / nu, b = a + (2 * hl) / nu, c = -hw + (2 * hw * j) / nv, e = c + (2 * hw) / nv, on = i % 3 === 1 && j % 2 === 1, g = on ? 0.3 : 0.05;
    k.quad([k.W(a + g, c + g, ceil - 0.02), k.W(b - g, c + g, ceil - 0.02), k.W(b - g, e - g, ceil - 0.02), k.W(a + g, e - g, ceil - 0.02)], on ? C.glow : C.ceil, on ? 1 : 0.92 + ((i + j) % 2) * 0.08);
  }
}

// ---------------------------------------------------------------------------------------------
// what's in them
// ---------------------------------------------------------------------------------------------

/** one wall of the room: `at(s, o, y)` is s along it and o into the room; the stretches of it without a door */
export interface Wall { at: (s: number, o: number, y: number) => number[]; L: number; spans: V2[] }
export interface Fill {
  k: Kit; p: RoomPlan; own: Own; world: World; y: number; ys: number; ceil: number;
  /** the walls at -v, +v, -u and +u */
  walls: Wall[];
  /** the inner ends of its doorways, in the room's frame */
  doors: V2[];
  /** across, the floor that's left beside a balcony */
  lo: number; hi: number;
}

/** the room turned so that +u is towards one of its walls: half as long as `L`, half as wide as `W` */
interface Turn { k: Kit; L: number; W: number; side: number; doors: V2[]; wall: (g: 'front' | 'back' | 'left' | 'right') => Wall; free: (g: 'front' | 'back' | 'left' | 'right') => boolean; open: (u: number, v: number, r: number) => boolean }
const ANG = [-Math.PI / 2, Math.PI / 2, Math.PI, 0];
function turn(f: Fill, side: number): Turn {
  const { hl, hw } = f.p.hall!, a = ANG[side], c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a)), k = f.k.turned(a), long = side > 1;
  const doors = f.doors.map(([u, v]): V2 => [u * c + v * s, -u * s + v * c]);
  // (sides are numbered -v, +v, -u, +u)
  const ids = { front: side, back: side ^ 1, right: [3, 2, 0, 1][side], left: [2, 3, 1, 0][side] };
  const wall = (g: keyof typeof ids) => f.walls[ids[g]];
  return { k, L: long ? hl : hw, W: long ? hw : hl, side, doors, wall, free: (g) => wall(g).spans.length === 1, open: (u, v, r) => doors.every((d) => Math.hypot(u - d[0], v - d[1]) > r) };
}
/** which wall to put the main thing against: an end if there's one without a door in it */
const front = (f: Fill) => [3, 2, 1, 0].find((i) => f.walls[i].spans.length === 1) ?? 3;

const INK = hex('#1c1734'), WHITE = hex('#ffffff'), NEON = ['#ff3fa4', '#22e4ff', '#ffd23a', '#7dff5a', '#9a6aff', '#ff7a3a'].map(hex);

/** stands something solid in the room, and lets you grind the long edges of it */
function stand(f: Fill, k: Kit, u: number, v: number, hu: number, hv: number, h: number, name: string, rails: '' | 'long' | 'all' = '', y = f.y, t = 0) {
  const [x, , z] = k.W(u, v, 0), co = Math.cos(t), si = Math.sin(t), P = (a: number, b: number) => new THREE.Vector3(...(k.W(u + a * co - b * si, v + a * si + b * co, y + h + 0.02) as C3));
  f.own(new Oriented(x, z, k.ang + t, y, -hu, hu, -hv, hv, () => h, name));
  const u1 = hu >= hv, ln = (a: V2, b: V2) => f.world.addRail(new Rail(P(...a), P(...b), name, 'coping'));
  if (rails) for (const g of [-1, 1]) { if (u1 || rails === 'all') ln([-hu, g * hv], [hu, g * hv]); if (!u1 || rails === 'all') ln([g * hu, -hv], [g * hu, hv]); }
}
const bar = (f: Fill, k: Kit, a: C3, b: C3, name: string, kind: 'rail' | 'coping' = 'rail') => f.world.addRail(new Rail(new THREE.Vector3(...(k.W(...a) as C3)), new THREE.Vector3(...(k.W(...b) as C3)), name, kind));
/** a flat patch on the floor */
const patch = (k: Kit, u0: number, u1: number, v0: number, v1: number, y: number, c: C3, g = 1) => k.quad([k.W(u0, v0, y), k.W(u1, v0, y), k.W(u1, v1, y), k.W(u0, v1, y)], c, g);
/** a strip along a wall */
const strip = (k: Kit, w: Wall, a: number, b: number, y0: number, y1: number, o: number, c: C3, g: number | number[] = 1) => { if (b - a > 0.02 && y1 > y0) k.quad([w.at(a, o, y0), w.at(b, o, y0), w.at(b, o, y1), w.at(a, o, y1)], c, g); };
/** a tube of neon round the walls, broken at the doors */
function neon(f: Fill, k: Kit, y: number, c: C3, skip: number[] = []) { f.walls.forEach((w, i) => { if (!skip.includes(i)) for (const [a, b] of w.spans) { strip(k, w, a + 0.35, b - 0.35, y - 0.09, y + 0.12, 0.235, mix(c, INK, 0.62)); strip(k, w, a + 0.35, b - 0.35, y, y + 0.06, 0.26, c); } }); }
/** a counter with somebody behind it: along v, facing -u */
function counter(f: Fill, k: Kit, u: number, v: number, half: number, body: C3, top: C3, line: C3, staff: number, turnU = -1) {
  const y = f.y; k.box(u, v, 0.34, half, y, y + 1, body); k.box(u, v, 0.42, half + 0.06, y + 1, y + 1.08, top); const e = u + turnU * 0.35;
  k.quad([k.W(e, v - half, y + 0.2), k.W(e, v + half, y + 0.2), k.W(e, v + half, y + 0.3), k.W(e, v - half, y + 0.3)], line);
  stand(f, k, u, v, 0.4, half, 1.08, 'counter', 'long');
  for (let i = 0; i < staff; i++) k.who('clerk', u - turnU * 0.8, v + ((i + 0.5) / staff - 0.5) * half * 1.7, y, turnU, 0, { v: i % 2, look: 'apron' });
}

/** what the room's got in it that keeps the walls from having boards on them, and what's drawn by itself */
export interface Filled { covered: number[]; screen?: { pos: number[]; uv: number[] } }

export function fillHall(f: Fill, C: Palette): Filled {
  switch (f.p.look as NewLook) {
    case 'skate': return skate(f, C);
    case 'bowling': return bowling(f, C);
    case 'games': return games(f, C);
    case 'court': return court(f, C);
    case 'baths': return baths(f, C);
    case 'food': return food(f, C);
    case 'theatre': return theatre(f, C);
    case 'garden': return garden(f, C);
    case 'servers': return servers(f, C);
    case 'depot': return depot(f, C);
    default: return library(f, C);
  }
}

// --- an indoor skatepark: a big quarter at the far end, another opposite if there's room, and a course between
function skate(f: Fill, C: Palette): Filled {
  const t = turn(f, front(f)), { k, L, W } = t, { y, ys } = f, PLY = hex('#e8b878'), PLY2 = hex('#d9a25e'), COPE = hex('#e8ecf6'), covered = [t.side];
  /** a quarter pipe from its foot at (u, v) up towards g, w either side */
  const quarter = (u: number, v: number, g: 1 | -1, w: number, H: number, R: number, deck: number) => {
    const q = qpProfile(R, H, deck), [x, , z] = k.W(u, v, 0), n = 9, A = Math.acos((R - H) / R);
    f.own(new Oriented(x, z, k.ang + (g > 0 ? 0 : Math.PI), y, 0, q.len, -w, w, (d) => q.f(d), 'quarter pipe', true));
    for (let i = 0; i < n; i++) { const a = R * Math.sin((A * i) / n), b = R * Math.sin((A * (i + 1)) / n), ya = y + q.f(a) + 0.012, yb = y + Math.min(H, q.f(Math.min(b, q.dmax))) + 0.012; k.quad([k.W(u + g * a, v - w, ya), k.W(u + g * a, v + w, ya), k.W(u + g * b, v + w, yb), k.W(u + g * b, v - w, yb)], i === n - 1 ? C.accent : i === n - 3 ? C.dado : i % 2 ? PLY : PLY2, 0.8 + 0.2 * Math.cos((A * i) / n)); for (const s of [-1, 1]) k.quad([k.W(u + g * a, v + s * w, y), k.W(u + g * b, v + s * w, y), k.W(u + g * b, v + s * w, yb), k.W(u + g * a, v + s * w, ya)], C.edge, 0.85); }
    const e = u + g * q.dmax; patch(k, Math.min(e, e + g * deck), Math.max(e, e + g * deck), v - w, v + w, y + H + 0.01, C.dado); k.box(e + (g * deck) / 2, v, deck / 2, w, y, y + H, C.edge); k.box(e, v, 0.06, w, y + H - 0.02, y + H + 0.08, COPE);
    bar(f, k, [e, v - w + 0.1, y + H + 0.05], [e, v + w - 0.1, y + H + 0.05], 'coping', 'coping'); return q;
  };
  const H = Math.min(2.5, ys - y - 3), q0 = qpProfile(H * 1.22, H, 1.4), uf = L - q0.len;
  quarter(uf, 0, 1, W, H, H * 1.22, 1.4);
  for (let v = -W + 1.6, i = 0; v < W - 1; v += 1.35, i++) if (dice(i, 3) < 0.62) k.who('diner', L - 1.4 + 0.12, v, y + H - 0.48, -1, 0, { v: i % 3, p: 0.8 }); else k.who('kibitz', L - 0.6, v, y + H, -1, 0, { p: 0.6 });
  // (a painted wall over it: big slanting bands)
  { const w = t.wall('front'), cs = [C.accent, hex('#ff5c8a'), hex('#22b8cf'), hex('#ffc83a'), C.dado], h0 = y + H + 0.9, h1 = Math.min(ys - 0.4, h0 + 2.6), n = Math.round(w.L / 1.3), s = w.L / n; for (let i = 0; i < n; i++) { const a = i * s, sl = s * 1.4, q = (m: number) => Math.min(w.L, m); k.quad([w.at(a, 0.03, h0), w.at(q(a + s), 0.03, h0), w.at(q(a + s + sl), 0.03, h1), w.at(q(a + sl), 0.03, h1)], cs[i % 5]); } }
  // the other end: right across if the wall's clear, or either side of the way in
  const b = t.wall('back'), H2 = 1.7, q2 = qpProfile(2.3, H2, 1.1), ub = -L + q2.len; let backed = false;
  for (const [a0, a1] of b.spans) if (a1 - a0 > 3.6) { const A = b.at(a0, 0, 0), B = b.at(a1, 0, 0), lv = (x: number[]) => -(x[0] - f.p.hall!.cx) * k.n + (x[2] - f.p.hall!.cz) * k.c, e = [lv(A), lv(B)].sort((x, z) => x - z), g = b.spans.length > 1 ? 0.7 : 0; if (e[0] > -W + 0.1) e[0] += g; if (e[1] < W - 0.1) e[1] -= g; quarter(ub, (e[0] + e[1]) / 2, -1, (e[1] - e[0]) / 2, H2, 2.3, 1.1); backed = true; for (let v = e[0] + 1, i = 0; v < e[1] - 0.6; v += 1.4, i++) k.who('diner', -L + 1.1 - 0.12, v, y + H2 - 0.48, 1, 0, { v: i % 3, p: 0.45 }); }
  if (backed) covered.push(t.side ^ 1);
  // the middle: a box to go up, along and over, with a rail down it and a ledge down its side
  const run = uf - (backed ? ub : -L), um = (uf + (backed ? ub : -L)) / 2, h = 0.95, bk = 2.6, top = Math.min(2.2, run * 0.09 + 0.8), hv = Math.min(2.6, W * 0.32);
  // (paint on the floor: rings, from the box outwards)
  for (let r = 0; r < 3; r++) for (let i = 0; i < 40; i++) { const R0 = W * 0.42 + r * 1.5, a = (i / 40) * 6.2832, b = ((i + 1) / 40) * 6.2832, P = (q: number, d: number): V2 => [um + Math.cos(q) * d * 1.5, Math.sin(q) * d], Q = [P(a, R0), P(b, R0), P(b, R0 + 0.8), P(a, R0 + 0.8)]; if (Q.every(([u, v]) => Math.abs(v) < W - 0.5 && u < uf && u > (backed ? ub : -L + 0.5))) k.quad(Q.map(([u, v]) => k.W(u, v, y + 0.016)), [C.accent, hex('#ffc83a'), hex('#22b8cf')][r]); }
  // and in a long hall, more either side of the box: a spine to go over, and a pair of ledges with a kicker
  if (run > 25) for (const g of [1, -1]) {
    const u = um + g * run * 0.315;
    if (g > 0) { const h2 = 1.35, r2 = 1.9, d2 = qpProfile(r2, h2, 0).dmax, w = Math.min(3.4, W * 0.4), v = [W * 0.32, -W * 0.32, 0].find((q) => [-d2, d2].every((d) => t.open(u + d, q - w, 4.5) && t.open(u + d, q + w, 4.5))); if (v !== undefined) { quarter(u - d2, v, 1, w, h2, r2, 0); quarter(u + d2, v, -1, w, h2, r2, 0); k.can(u, v, y + h2 + 1.9); } }
    else for (const s of [-1, 1]) { const v = s * W * 0.42; if (![-2.8, 0, 2.8].every((d) => t.open(u + d, v, 4.8))) continue; const h2 = s > 0 ? 0.5 : 0.36; k.box(u, v, 2.7, 0.42, y, y + h2 - 0.08, C.dado); k.box(u, v, 2.74, 0.46, y + h2 - 0.09, y + h2, C.accent); stand(f, k, u, v, 2.7, 0.42, h2, 'ledge', 'long'); if (s > 0) { const [x, , z] = k.W(u, 0, 0); f.own(new Oriented(x, z, k.ang, y, -1.7, 0.05, -1.1, 1.1, (q) => Math.max(0, 0.75 * Math.min(1, ((q + 1.7) / 1.7) ** 1.35)), 'kicker')); for (let i = 0; i < 5; i++) { const a = -1.7 + (1.7 * i) / 5, b = a + 0.34, H0 = (q: number) => y + 0.75 * ((q + 1.7) / 1.7) ** 1.35 + 0.012; k.quad([k.W(u + a, -1.1, H0(a)), k.W(u + a, 1.1, H0(a)), k.W(u + b, 1.1, H0(b)), k.W(u + b, -1.1, H0(b))], i === 3 ? hex('#ffc83a') : PLY); for (const e of [-1.1, 1.1]) k.quad([k.W(u + a, e, y), k.W(u + b, e, y), k.W(u + b, e, H0(b)), k.W(u + a, e, H0(a))], C.edge, 0.85); } k.quad([k.W(u, -1.1, y), k.W(u, 1.1, y), k.W(u, 1.1, y + 0.76), k.W(u, -1.1, y + 0.76)], C.edge, 0.7); } }
  }
  if (run > 13) {
    const [x, , z] = k.W(um, 0, 0), pf = (u: number) => h * Math.max(0, Math.min(1, (top + bk - Math.abs(u)) / bk));
    f.own(new Oriented(x, z, k.ang, y, -top - bk, top + bk, -hv, hv, pf, 'funbox'));
    for (const g of [-1, 1]) { k.quad([k.W(um + g * (top + bk), -hv, y + 0.02), k.W(um + g * (top + bk), hv, y + 0.02), k.W(um + g * top, hv, y + h), k.W(um + g * top, -hv, y + h)], g > 0 ? PLY : PLY2, 0.95); for (const s of [-1, 1]) k.quad([k.W(um + g * (top + bk), s * hv, y), k.W(um + g * top, s * hv, y), k.W(um + g * top, s * hv, y + h), k.W(um + g * top, s * hv, y + h)], C.edge, 0.85); }
    patch(k, um - top, um + top, -hv, hv, y + h, C.dado); for (const s of [-1, 1]) k.quad([k.W(um - top, s * hv, y), k.W(um + top, s * hv, y), k.W(um + top, s * hv, y + h), k.W(um - top, s * hv, y + h)], C.edge, 0.9);
    // the rail: along the top and down the far bank
    const ry = (u: number) => y + pf(u - um) + 0.5, us = [um - top - 0.2, um + top, um + top + bk + 0.3]; for (let i = 0; i < 2; i++) { bar(f, k, [us[i], 0.6, ry(us[i])], [us[i + 1], 0.6, ry(us[i + 1])], 'handrail'); for (const o of [-0.05, 0.05]) k.quad([k.W(us[i], 0.6 + o, ry(us[i]) - 0.05), k.W(us[i + 1], 0.6 + o, ry(us[i + 1]) - 0.05), k.W(us[i + 1], 0.6 + o, ry(us[i + 1]) + 0.05), k.W(us[i], 0.6 + o, ry(us[i]) + 0.05)], C.accent); k.quad([k.W(us[i], 0.55, ry(us[i]) + 0.05), k.W(us[i + 1], 0.55, ry(us[i + 1]) + 0.05), k.W(us[i + 1], 0.65, ry(us[i + 1]) + 0.05), k.W(us[i], 0.65, ry(us[i]) + 0.05)], C.accent); }
    for (const u of [us[0] + 0.2, um, us[1], us[2] - 0.2]) k.box(u, 0.6, 0.035, 0.035, y + pf(u - um), ry(u), C.rib);
    // (and a hubba: a wide ledge that comes down the bank with you)
    const hb = -hv + 0.3; for (const [a, c] of [[um - top, um + top], [um + top, um + top + bk]]) { bar(f, k, [a, hb + 0.3, y + pf(a - um) + 0.42], [c, hb + 0.3, y + pf(c - um) + 0.42], 'hubba', 'coping'); for (const [p0, p1, q, g] of [[hb - 0.3, hb + 0.3, 0.4, 1], [hb + 0.3, hb + 0.3, 0, 0.8], [hb - 0.3, hb - 0.3, 0, 0.8]]) k.quad(q ? [k.W(a, p0, y + pf(a - um) + 0.4), k.W(c, p0, y + pf(c - um) + 0.4), k.W(c, p1, y + pf(c - um) + 0.4), k.W(a, p1, y + pf(a - um) + 0.4)] : [k.W(a, p0, y + pf(a - um)), k.W(c, p0, y + pf(c - um)), k.W(c, p0, y + pf(c - um) + 0.4), k.W(a, p0, y + pf(a - um) + 0.4)], q ? COPE : C.accent, g); }
    { const [x2, , z2] = k.W(um, hb, 0); f.own(new Oriented(x2, z2, k.ang, y, -top, top + bk, -0.3, 0.3, (u) => pf(u) + 0.4, 'hubba')); }
    k.can(um, -0.6, y + h + 1.7);
  }
  // a manual pad and a flat bar down the sides, where nobody's coming in
  for (const g of [-1, 1]) { const v = g * (W - 2.3), u = um + g * 1.2; if (W - 2.3 - hv < 2.2 || ![-3, 0, 3].every((d) => t.open(u + d, v, 5))) continue;
    if (g > 0) { k.box(u, v, 2.6, 0.8, y, y + 0.32, PLY2); k.box(u, v, 2.64, 0.84, y + 0.3, y + 0.36, C.accent); stand(f, k, u, v, 2.6, 0.8, 0.36, 'pad', 'long'); }
    else { bar(f, k, [u - 2.6, v, y + 0.55], [u + 2.6, v, y + 0.55], 'flat bar'); k.box(u, v, 2.6, 0.05, y + 0.48, y + 0.56, C.dado); for (const d of [-2.2, 2.2]) k.box(u + d, v, 0.06, 0.3, y, y + 0.5, C.rib); } }
  for (const g of [-1, 1]) for (let i = 0; i < 5; i++) { const u = um + (i - 2) * run * 0.17, v = g * (W - 0.9); if (t.open(u, v, 3.6)) k.who('kibitz', u, v, y, 0, -g, { p: 0.55, carry: i % 3 === 1 ? 'cup' : 'none' }); k.sights.push(k.stop(u, g * (W - 1.5), 5, 0, -g)); }
  k.can(L - 0.7, 0, y + H + 1.2); k.can(um, W - 1.4, y + 1.7);
  return { covered };
}

// --- a bowling alley: lanes to the far wall, ledges between them, ten pins on each, and somewhere to sit
function bowling(f: Fill, C: Palette): Filled {
  const t = turn(f, front(f)), { k, L, W } = t, { y } = f, len = Math.min(17, Math.max(8.5, L * 1.22)), uF = L - 1.1 - len, wood = hex('#f0c27a'), wood2 = hex('#e4b066');
  // (a door in one of the sides, down among the lanes, gets a way through beside it)
  let v0 = -W + 0.4, v1 = W - 0.4; for (const [u, v] of t.doors) if (u > uF - 2.4) { if (v < -W + 1) v0 = -W + 2.6; if (v > W - 1) v1 = W - 2.6; }
  const n = Math.max(2, Math.min(10, Math.floor((v1 - v0) / 1.95))), w = (v1 - v0) / n, lane = Math.min(0.68, w / 2 - 0.26);
  const loose = f.k.loose;
  for (let i = 0; i < n; i++) {
    const v = v0 + (i + 0.5) * w;
    for (let j = 0; j < 6; j++) patch(k, uF, L - 0.5, v - lane + (j * lane) / 3, v - lane + ((j + 1) * lane) / 3, y + 0.03, j % 2 ? wood : wood2, 1);
    for (const g of [-1, 1]) patch(k, uF, L - 0.5, v + g * (lane + 0.13) - 0.12, v + g * (lane + 0.13) + 0.12, y + 0.02, INK, 1);
    patch(k, uF - 0.09, uF, v - lane, v + lane, y + 0.035, hex('#d8323c'));
    for (let a = -2; a <= 2; a++) { const u = uF + 3 + (2 - Math.abs(a)) * 0.32, q = v + a * lane * 0.34; k.quad([k.W(u, q - 0.05, y + 0.036), k.W(u, q + 0.05, y + 0.036), k.W(u + 0.3, q, y + 0.036), k.W(u + 0.3, q, y + 0.036)], hex('#a8323c')); }
    // the pins, for the player to do something about
    const pin: V2[] = []; for (let r = 0; r < 4; r++) for (let j = 0; j <= r; j++) pin.push([L - 1.95 + r * 0.27, v + (j - r / 2) * 0.31]);
    pin.forEach(([u, q]) => { const [x, , z] = k.W(u, q, 0); loose.push({ id: 'pin', x, y: y + 0.03, z, ang: k.ang, rack: k.racks.n }); }); k.racks.n++;
    { const [x, , z] = k.W(uF + 0.55, v, 0); loose.push({ id: 'bowlball', x, y: y + 0.03, z, ang: k.ang + i, tint: ['#e0302a', '#2f6fd8', '#8a3ad0', '#1fa86a', '#ff8a2a', '#22c4c4'][i % 6] }); }
    // a light running down either side of it
    for (const g of [-1, 1]) for (let u = uF + 0.4, j = 0; u < L - 2.4; u += 0.9, j++) patch(k.on((j + i) % 2), u, u + 0.42, v + g * (lane + 0.13) - 0.03, v + g * (lane + 0.13) + 0.03, y + 0.034, NEON[i % 3]);
    // the machine over the pins, and the score above that
    const m = L - 0.52, P = (a: number, h: number) => k.W(m, v + a, y + h); k.quad([P(-w / 2, 1.35), P(w / 2, 1.35), P(w / 2, 2.55), P(-w / 2, 2.55)], [hex('#5a2ad0'), hex('#d0246e'), hex('#1f7ad0')][i % 3], [0.75, 0.75, 1.05, 1.05]);
    const cs = [NEON[2], NEON[1], NEON[0]]; k.disc(m - 0.02, v, y + 1.95, 0.42, cs[i % 3], true, 14); k.disc(m - 0.04, v, y + 1.95, 0.27, INK, true, 14); k.quad([k.W(m - 0.06, v - 0.09, y + 1.75), k.W(m - 0.06, v + 0.09, y + 1.75), k.W(m - 0.06, v + 0.05, y + 2.18), k.W(m - 0.06, v - 0.05, y + 2.18)], WHITE);
    k.quad([k.W(L - 0.1, v - w / 2, y + 0.03), k.W(L - 0.1, v + w / 2, y + 0.03), k.W(L - 0.1, v + w / 2, y + 1.4), k.W(L - 0.1, v - w / 2, y + 1.4)], INK);
    const su = uF + 1.3, sy = Math.min(f.ceil - 0.95, y + 3.7); if (sy - y > 2.7) { k.box(su, v, 0.05, w * 0.42, sy, sy + 0.75, INK); for (const g of [-0.3, 0.3]) k.box(su, v + g, 0.015, 0.015, sy + 0.75, f.ceil, C.rib); for (let r = 0; r < 3; r++) for (let q = 0; q < 5; q++) if (dice(i, r, q) < 0.8) { const a = v - w * 0.36 + q * w * 0.145; k.quad([k.W(su - 0.06, a, sy + 0.12 + r * 0.2), k.W(su - 0.06, a + w * 0.1, sy + 0.12 + r * 0.2), k.W(su - 0.06, a + w * 0.1, sy + 0.24 + r * 0.2), k.W(su - 0.06, a, sy + 0.24 + r * 0.2)], r === 2 ? NEON[1] : dice(q, i, r) < 0.3 ? NEON[2] : WHITE); } }
  }
  k.box(L - 0.5, (v0 + v1) / 2, 0.06, (v1 - v0) / 2, y + 1.28, y + 1.38, C.trim); k.box(L - 0.5, (v0 + v1) / 2, 0.06, (v1 - v0) / 2, y + 2.52, y + 2.62, C.trim);
  // the ledges between: every other one runs the length of the lanes
  for (let i = 0; i <= n; i++) { const v = v0 + i * w, long = i % 2 === 1 || n < 3; if (i === 0 || i === n) continue; const a = long ? uF + 0.2 : uF + len * 0.4, b = L - 2.6, hv = Math.max(0.1, w / 2 - lane - 0.27); k.box((a + b) / 2, v, (b - a) / 2, hv, y, y + 0.3, C.dado); k.box((a + b) / 2, v, (b - a) / 2 + 0.03, hv + 0.03, y + 0.28, y + 0.34, C.accent); stand(f, k, (a + b) / 2, v, (b - a) / 2, hv, 0.34, 'lane ledge', 'long'); }
  k.keepOut.push([[uF + 0.1, v0], [L - 0.3, v0], [L - 0.3, v1], [uF + 0.1, v1]].flatMap(([a, b]) => { const q = k.W(a, b, 0); return [q[0], q[2]]; }));
  // behind the line: sofas in horseshoes, whoever's up next, and the counter with the shoes
  const back = uF + L, su = uF - Math.min(2.5, back * 0.42);
  for (let i = 0; i + 1 < n + 1; i += 2) { const v = v0 + (i + 1) * w; if (v > v1 - 1 || !t.open(su, v, 3.7) || back < 3.4) continue; k.box(su, v, 0.34, 1.15, y, y + 0.42, NEON[(i >> 1) % 3 === 1 ? 4 : 0]); k.box(su - 0.3, v, 0.1, 1.2, y + 0.3, y + 0.85, C.dado); stand(f, k, su, v, 0.36, 1.15, 0.45, 'sofa', 'long'); for (const g of [-0.72, 0, 0.72]) k.who('diner', su + 0.06, v + g, y - 0.03, 1, 0, { v: g ? 0 : 2, p: 0.7, carry: g > 0 ? 'cup' : 'none' }); }
  for (let i = 0; i < n; i++) { const v = v0 + (i + 0.5) * w; if (i % 2 === 0) k.who('vendor', uF - 0.6, v, y, 1, 0, { v: 1, p: 0.75, look: 'sport' }); else k.who('clap', uF - 0.8, v, y, 1, 0, { p: 0.6 }); }
  const bw = t.wall('back'), cs = Math.min(3.2, W * 0.45); if (t.free('back') && back > 5.6) {
    counter(f, k, -L + 1.75, 0, cs, C.dado, C.trim, NEON[1], 2, 1);
    for (let r = 0; r < 4; r++) for (let q = 0; q < Math.floor(cs * 2.6); q++) { const a = bw.L / 2 - cs + 0.35 + q * 0.75, h = y + 1.25 + r * 0.42; strip(k, bw, a - 0.3, a + 0.3, h, h + 0.3, 0.05, INK); for (const g of [-0.12, 0.12]) strip(k, bw, a + g - 0.09, a + g + 0.09, h + 0.04, h + 0.18, 0.08, NEON[Math.floor(dice(r, q) * 6)]); }
    for (let i = 0; i < 3; i++) k.who('queuer', -L + 2.75, (i - 1) * 1.3, y, -1, 0, { p: 0.7 });
  }
  neon(f, k, y + 3.05, NEON[0], [t.side]); neon(f, k, y + 3.35, NEON[1], [t.side]);
  for (let i = 0; i < 4; i++) k.sights.push(k.stop(uF - 1.3, v0 + ((v1 - v0) * (i + 0.5)) / 4, 5, 1, 0));
  k.can(uF + len * 0.55, v0 + w / 2, y + 0.9); k.can(-L + 3.4, W - 1.6, y + 1.7);
  return { covered: [t.side] };
}

// --- a game centre: machines back to back in rows, screens flashing, and prizes to win
function games(f: Fill, C: Palette): Filled {
  const t = turn(f, front(f)), { k, L, W } = t, { y } = f, cab = 0.78;
  /** one machine at (u, v), its front towards g along v */
  const machine = (u: number, v: number, g: number, i: number) => {
    const c = NEON[i % 6], d = NEON[(i + 2) % 6], h = 1.95, F = (a: number, o: number, yy: number) => k.W(u + a, v + g * o, y + yy);
    k.box(u, v, cab / 2 - 0.03, 0.4, y, y + h, mix(c, INK, 0.35)); for (const s of [-1, 1]) k.quad([F(s * cab * 0.47, -0.4, 0.3), F(s * cab * 0.47, 0.41, 0.3), F(s * cab * 0.47, 0.41, 0.8), F(s * cab * 0.47, -0.4, 1.7)], c, 0.95);
    k.quad([F(-0.33, 0.42, 1.68), F(0.33, 0.42, 1.68), F(0.33, 0.5, 1.92), F(-0.33, 0.5, 1.92)], d); // the name over it
    k.quad([F(-0.32, 0.41, 0.98), F(0.32, 0.41, 0.98), F(0.32, 0.72, 0.86), F(-0.32, 0.72, 0.86)], INK); k.quad([F(-0.32, 0.72, 0.6), F(0.32, 0.72, 0.6), F(0.32, 0.72, 0.86), F(-0.32, 0.72, 0.86)], c, 0.7); k.quad([F(-0.32, 0.41, 0.55), F(0.32, 0.41, 0.55), F(0.32, 0.72, 0.6), F(-0.32, 0.72, 0.6)], c, 0.5);
    for (const [a, e] of [[-0.18, NEON[0]], [0.04, NEON[2]], [0.16, NEON[1]]] as [number, C3][]) k.quad([F(a - 0.04, 0.5, 0.96), F(a + 0.04, 0.5, 0.96), F(a + 0.04, 0.6, 0.925), F(a - 0.04, 0.6, 0.925)], e);
    k.quad([F(-0.31, 0.415, 1.02), F(0.31, 0.415, 1.02), F(0.31, 0.415, 1.6), F(-0.31, 0.415, 1.6)], INK);
    // two pictures by turns: a few blocks of light, a horizon, a ship
    for (const s of [0, 1]) { const q = k.on(s), G = (a: number, b: number, e: number, z: number, col: C3, o = 0.43) => q.quad([F(a, o, b), F(e, o, b), F(e, o, z), F(a, o, z)], col); const kind = (i * 7 + 3) % 4;
      if (kind === 0) { G(-0.28, 1.05, 0.28, 1.3, mix(c, WHITE, 0.2)); G(-0.28, 1.3, 0.28, 1.57, d); G(-0.1 + s * 0.12, 1.24, 0.02 + s * 0.12, 1.4, WHITE, 0.436); }
      else if (kind === 1) for (let r = 0; r < 4; r++) for (let j = 0; j < 4; j++) { if (dice(r + s * 4, j, i) < 0.55) G(-0.26 + j * 0.135, 1.06 + r * 0.13, -0.15 + j * 0.135, 1.165 + r * 0.13, NEON[(r + j + i) % 6]); }
      else if (kind === 2) { G(-0.28, 1.05, 0.28, 1.57, mix(d, INK, 0.4)); for (let r = 0; r < 3; r++) for (let j = 0; j < 4; j++) G(-0.24 + j * 0.12 + s * 0.05, 1.34 + r * 0.075, -0.17 + j * 0.12 + s * 0.05, 1.39 + r * 0.075, NEON[r]); G(-0.05 - s * 0.1, 1.08, 0.05 - s * 0.1, 1.14, WHITE, 0.436); }
      else { G(-0.28, 1.05, 0.28, 1.57, s ? c : d); G(-0.16, 1.2, 0.16, 1.42, s ? WHITE : NEON[2], 0.436); } }
  };
  // rows down the room, each two machines deep, with a lane to get by between them
  const lanes = Math.max(1, Math.floor((2 * W - 5.4) / 3.7)), gap = (2 * W - 5.4) / lanes, u0 = -L + 2.6, u1 = L - 4.4; let id = Math.floor(dice(Math.round(L * 10), Math.round(W * 10)) * 6);
  for (let r = 0; r < lanes; r++) {
    const v = -W + 2.7 + (r + 0.5) * gap; let from = NaN;
    const row = (a: number, b: number) => { const m = Math.floor((b - a) / cab); if (m < 2) return; const s = (a + b) / 2 - (m * cab) / 2; for (let i = 0; i < m; i++) for (const g of [-1, 1]) { const u = s + (i + 0.5) * cab; machine(u, v + g * 0.41, g, id++); if (dice(id, 5) < 0.62) k.who('vendor', u, v + g * 1.45, y, 0, -g, { v: 1, p: 0.9, look: dice(id, 9) < 0.35 ? 'kid' : undefined }); else if (dice(id, 6) < 0.3) k.who('kibitz', u + 0.2, v + g * 1.75, y, 0, -g, { p: 0.5 }); } stand(f, k, (a + b) / 2, v, (m * cab) / 2, 0.82, 1.95, 'machines', 'long'); patch(k, s, s + m * cab, v - 0.8, v + 0.8, y + 1.96, INK); };
    // (in lengths of six or so, so you're never far from a way through)
    for (let u = u0; u <= u1 + 0.01; u += 0.4) { const ok = t.open(u, v, 4) && t.open(u, v - 1.4, 3.4) && t.open(u, v + 1.4, 3.4) && u < u1 - 0.2; if (ok && isNaN(from)) from = u; if (!isNaN(from) && (!ok || u - from > 6.2)) { row(from, u); from = ok ? u + 1.9 : NaN; } }
  }
  // against the sides: more of them, one deep
  for (const g of [-1, 1]) { const w = t.wall(g < 0 ? 'left' : 'right'); for (let u = u0 + 0.6, i = 0; u < u1; u += cab, i++) { if (i % 9 > 6 || !t.open(u, g * W, 4.2) || (w.spans.length === 1 && Math.abs(u) < 3.4)) continue; machine(u, g * (W - 0.44), -g, id++); stand(f, k, u, g * (W - 0.42), cab / 2, 0.42, 1.95, 'machines'); if (dice(id, 5) < 0.4) k.who('vendor', u, g * (W - 1.45), y, 0, g, { v: 1, p: 0.85 }); } }
  // the far end: prizes on shelves behind a counter, and a machine that never quite picks one up
  const cw = Math.min(W * 0.55, 3.4); counter(f, k, L - 1.9, 0, cw, C.dado, C.trim, NEON[0], 2);
  for (let r = 0; r < 3; r++) { const h = y + 1.2 + r * 0.72; k.box(L - 0.25, 0, 0.22, cw, h, h + 0.05, C.trim); for (let v = -cw + 0.35, i = 0; v < cw - 0.2; v += 0.62, i++) { const c = NEON[Math.floor(dice(r, i, 2) * 6)]; k.drum(L - 0.28, v, 0.12, 0.19, h + 0.05, h + 0.24, c, 6); k.drum(L - 0.28, v, 0.16, 0.05, h + 0.24, h + 0.46, mix(c, WHITE, 0.3), 6); } }
  for (let i = 0; i < 3; i++) k.who('queuer', L - 2.95, (i - 1) * 1.2, y, 1, 0, { p: 0.75, look: i === 1 ? 'kid' : undefined });
  for (const g of [-1, 1]) if (W - cw > 2.2 && t.open(L - 1.4, g * (W - 1), 3)) { const u = L - 0.95, v = g * (W - 0.95); k.box(u, v, 0.62, 0.62, y, y + 0.85, NEON[g > 0 ? 4 : 0]); k.box(u, v, 0.66, 0.66, y + 2.1, y + 2.35, NEON[2]); for (const a of [-0.58, 0.58]) for (const b of [-0.58, 0.58]) k.box(u + a, v + b, 0.035, 0.035, y + 0.85, y + 2.1, C.trim); for (let i = 0; i < 9; i++) k.drum(u - 0.36 + (i % 3) * 0.36, v - 0.36 + Math.floor(i / 3) * 0.36, 0.17, 0.08, y + 0.85, y + 1.12 + dice(i, 3) * 0.12, NEON[(i * 5) % 6], 6); k.box(u, v, 0.02, 0.02, y + 1.6, y + 2.1, C.rib); k.box(u, v, 0.12, 0.04, y + 1.5, y + 1.6, C.rib); stand(f, k, u, v, 0.64, 0.64, 2.35, 'claw machine'); }
  // a table to slide a puck about on, in whatever floor's left by the way in
  { const u = -L + 3.6, v = 0; if (t.open(u, v, 4.4) && lanes < 2) { k.box(u, v, 1.1, 0.6, y, y + 0.78, NEON[4]); k.box(u, v, 1.0, 0.5, y + 0.78, y + 0.8, WHITE); stand(f, k, u, v, 1.1, 0.6, 0.82, 'air hockey', 'long'); for (const g of [-1, 1]) k.who('vendor', u + g * 1.75, v, y, -g, 0, { v: 1, p: 0.8 }); } }
  // zigzags of light along the walls
  f.walls.forEach((w, wi) => { for (const [a, b] of w.spans) { const n = Math.max(1, Math.round((b - a) / 1.3)), s = (b - a) / n, h = y + 2.95; for (let i = 0; i < n; i++) for (const [o, c] of [[0, NEON[(wi + 1) % 3]], [0.42, NEON[(wi + 3) % 5]]] as [number, C3][]) { const A = a + i * s, up = i % 2 ? 0.55 : 0, dn = i % 2 ? 0 : 0.55; k.quad([w.at(A, 0.04, h + up + o), w.at(A + s, 0.04, h + dn + o), w.at(A + s, 0.04, h + dn + o + 0.07), w.at(A, 0.04, h + up + o + 0.07)], c); } } });
  for (let i = 0; i < 5; i++) k.sights.push(k.stop(-L + 2 + (i * (2 * L - 6)) / 4, (i % 2 ? 1 : -1) * (W - 2.2), 5, 0, i % 2 ? 1 : -1));
  k.can(L - 3.6, W - 2.2, y + 1.7); k.can(-L + 1.6, -W + 1.8, y + 1.7);
  return { covered: [t.side] };
}

// --- a sports hall: a court with a game on, a hoop at each end, and benches up one side
function court(f: Fill, C: Palette): Filled {
  // (along the room whichever way the doors are)
  const { y, ys, ceil } = f, t = turn(f, 3), { k, L, W } = t, side = t.free('right') ? 1 : t.free('left') ? -1 : 0, tiers = side ? Math.min(4, Math.floor((W - 5.2) / 0.95)) : 0, D = 0.85, seats = [C.accent, C.dado, hex('#ffc83a'), hex('#22b8cf')], covered: number[] = [];
  // the stand: steps to sit on, ride up and grind along
  if (side && tiers) {
    covered.push(side > 0 ? 1 : 0); const hl = L - 1.4;
    for (let i = 0; i < tiers; i++) { const v = side * (W - (tiers - i - 0.5) * D), h = 0.42 * (i + 1), c = seats[i % 4]; k.box(0, v, hl, D / 2, y, y + h - 0.02, mix(c, INK, 0.3)); for (let u = -hl + 0.5, j = 0; u < hl - 0.2; u += 1, j++) { k.box(u, v + side * 0.1, 0.42, 0.24, y + h - 0.02, y + h + 0.03, (j + i) % 7 === 0 ? WHITE : c); if (dice(i, j, 4) < 0.6) k.who('diner', u, v + side * 0.04, y + h - 0.47, 0, -side, { v: j % 5 === 0 ? 0 : 2, p: 0.7 }); } stand(f, k, 0, v, hl, D / 2, h, 'stand'); bar(f, k, [-hl, v - side * D * 0.5, y + h + 0.03], [hl, v - side * D * 0.5, y + h + 0.03], 'stand', 'coping'); }
  }
  // the court: painted ends, white lines
  const vm = (-side * tiers * D) / 2, hu = Math.min(L - 1.7, 14), hv = Math.min(7.5, W - (tiers * D) / 2 - 1.35), Y = y + 0.018, w = 0.045, line = (u0: number, u1: number, v0: number, v1: number) => patch(k, Math.min(u0, u1), Math.max(u0, u1), vm + Math.min(v0, v1), vm + Math.max(v0, v1), Y + 0.006, WHITE);
  patch(k, -hu - 0.6, hu + 0.6, vm - hv - 0.6, vm + hv + 0.6, Y - 0.004, C.dado); patch(k, -hu, hu, vm - hv, vm + hv, Y, C.floorA);
  for (const g of [-1, 1]) { patch(k, g > 0 ? hu - 4.6 : -hu, g > 0 ? hu : -hu + 4.6, vm - 1.9, vm + 1.9, Y + 0.003, C.accent); line(g * hu, g * hu - g * 4.6, -1.9 - w, -1.9 + w); line(g * hu, g * hu - g * 4.6, 1.9 - w, 1.9 + w); line(g * (hu - 4.6) - w, g * (hu - 4.6) + w, -1.9, 1.9); line(-hu, hu, g * hv - w, g * hv + w); line(g * hu - w, g * hu + w, -hv, hv);
    const arc = (cu: number, r: number, a0: number, a1: number, n: number) => { for (let i = 0; i < n; i++) { const a = a0 + ((a1 - a0) * i) / n, b = a0 + ((a1 - a0) * (i + 1)) / n, P = (q: number, z: number) => k.W(cu + Math.cos(q) * z, vm + Math.sin(q) * z, Y + 0.006); k.quad([P(a, r - w), P(b, r - w), P(b, r + w), P(a, r + w)], WHITE); } };
    const r3 = Math.min(hv - 0.5, 6.2), m = g > 0 ? Math.PI : 0; arc(g * (hu - 1.2), r3, m - 1.5, m + 1.5, 16); if (g > 0) { arc(0, 1.7, 0, 6.2832, 20); line(-w, w, -hv, hv); }
    // the hoop: on an arm off the end wall
    const bu = g * (hu - 0.75), by = y + 3.05, R = 0.27; k.box((bu + g * L) / 2 + g * 0.05, vm, Math.abs(L - Math.abs(bu)) / 2, 0.07, by + 0.45, by + 0.6, C.rib); k.box(bu + g * 0.05, vm, 0.04, 0.95, by - 0.15, by + 1.05, WHITE); k.box(bu, vm, 0.03, 0.3, by + 0.1, by + 0.55, C.accent); k.box(bu - 0.005 * g, vm, 0.03, 0.24, by + 0.16, by + 0.49, WHITE);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.2832, b = ((i + 1) / 10) * 6.2832, c = bu - g * (R + 0.14), P = (q: number, r: number, h: number) => k.W(c + Math.cos(q) * r, vm + Math.sin(q) * r, h); k.quad([P(a, R, by - 0.02), P(b, R, by - 0.02), P(b, R + 0.05, by + 0.03), P(a, R + 0.05, by + 0.03)], hex('#ff6a1a')); if (i % 2) k.quad([P(a, R, by), P(a + 0.12, R, by), P(b + 0.12, R * 0.6, by - 0.42), P(b, R * 0.6, by - 0.42)], WHITE, 0.9); }
    // the score over it, going up
    const w0 = t.wall(g > 0 ? 'front' : 'back'), sy = Math.min(ys - 1.5, by + 1.7); if (sy > by + 1.1) { const m0 = w0.L / 2; strip(k, w0, m0 - 1.7, m0 + 1.7, sy, sy + 1.1, 0.12, INK); strip(k, w0, m0 - 1.75, m0 + 1.75, sy + 1.1, sy + 1.2, 0.14, C.accent); for (let q = 0; q < 4; q++) { const s = m0 - 1.35 + q * 0.62 + (q > 1 ? 0.35 : 0), on = [0x77, 0x5b, 0x6d, 0x7d][(q + (g > 0 ? 0 : 1)) % 4]; SEG7.forEach(([a, b, c, d], i) => { if (on & (1 << i)) strip(k, w0, s + a * 0.36, s + c * 0.36, sy + 0.2 + b * 0.7, sy + 0.2 + d * 0.7, 0.14, q > 1 ? NEON[1] : NEON[2]); }); } for (const z of [0, 1]) for (const h of [0.35, 0.65]) strip(k.on(z), w0, m0 - 0.05, m0 + 0.05, sy + h, sy + h + 0.1, 0.15, z ? WHITE : NEON[5]); }
  }
  k.folk.game = { x: k.W(0, vm, 0)[0], z: k.W(0, vm, 0)[2], hu: hu * 0.62, hv: hv * 0.6, yaw: k.yaw(1, 0), hoops: [1, -1].map((g) => k.W(g * (hu - 0.75 - 0.41), vm, y + 3.05) as C3) };
  k.keepOut.push([[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]].flatMap(([a, b]) => { const q = k.W(a, vm + b, 0); return [q[0], q[2]]; }));
  // racks of spare balls, a bench for the subs, and banners in the roof
  const s0 = side || 1; for (const g of [-1, 1]) { const u = g * Math.min(hu * 0.45, 5), v = vm - s0 * (hv + 1.0); if (Math.abs(v) < W - 0.5 && t.open(u, v, 4.4)) { bench(k, f.own, f.world, u, v, 1.5, 0.28, y, C.accent, C.rib, 0); k.who('speaker', u + g * 2.1, v + s0 * 0.2, y - 0.44, 0, s0, { p: 0.8 }); } }
  for (let i = 0; i < 4; i++) { const u = (i % 2 ? 1 : -1) * (hu - 1.2 - i * 0.4), v = vm - s0 * (hv - 0.4 - (i >> 1) * 0.5), [x, , z] = k.W(u, v, 0); k.loose.push({ id: 'basketball', x, y: y + 0.02, z, ang: i }); }
  for (let i = 0, n = Math.max(3, Math.round(L / 3)); i < n; i++) { const u = -L + (2 * L * (i + 0.5)) / n, c = seats[i % 4], h = Math.max(ys - 0.2, ceil - 2.4), P = (a: number, yy: number) => k.W(u + a, -s0 * (W - 0.34), yy); k.quad([P(-0.55, h - 1.5), P(0.55, h - 1.5), P(0.55, h), P(-0.55, h)], c); k.quad([P(-0.55, h - 1.5), P(0, h - 1.5), P(-0.55, h - 1.9), P(-0.55, h - 1.9)], c); k.quad([P(0.55, h - 1.5), P(0, h - 1.5), P(0.55, h - 1.9), P(0.55, h - 1.9)], c); }
  for (let i = 0; i < 5; i++) k.sights.push(k.stop((i - 2) * L * 0.36, vm - s0 * (hv + 0.75), 6, 0, s0));
  k.can(0, vm, y + 3.6); k.can(hu - 1, vm + hv - 0.8, y + 0.9);
  return { covered };
}
/** a figure eight's bars, as (left, bottom, right, top) */
const SEG7: [number, number, number, number][] = [[0, 0.9, 1, 1], [0, 0.5, 0.18, 1], [0.82, 0.5, 1, 1], [0, 0.45, 1, 0.55], [0, 0, 0.18, 0.5], [0.82, 0, 1, 0.5], [0, 0, 1, 0.1]];

// --- baths with the water let out: a tiled hole in the floor that gets deeper, and everybody round it
/** where the pool goes: well clear of the doors and of the street */
export function digPool(p: RoomPlan): Pit | null {
  const { cx, cz, ang, hl, hw } = p.hall!, c = Math.cos(ang), s = Math.sin(ang), W = (u: number, v: number): V2 => [cx + u * c - v * s, cz + u * s + v * c];
  const hu = Math.min(hl - 3.1, 13), hv = Math.min(hw - 2.9, 6.2), R = Math.min(2.6, hv * 0.7); if (hu < 5.5 || hv < 2.8) return null;
  const o: number[] = []; for (const [a, b, q] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= 5; i++) { const t = (q + i / 5) * (Math.PI / 2); o.push(...W(a * (hu - R) + Math.cos(t) * R, b * (hv - R) + Math.sin(t) * R)); }
  const pit = new Pit(() => p.floor, o, (x, z) => { const u = ((x - cx) * c + (z - cz) * s) / hu; return 1.25 + 0.65 * smooth((u + 0.35) / 0.9); }, 1.25, 0, 'bowl');
  // (as a ramp is a ramp to the back of its deck, a pool's a pool to just past its lip)
  pit.minX -= 0.8; pit.minZ -= 0.8; pit.maxX += 0.8; pit.maxZ += 0.8; return pit;
}
const smooth = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
function baths(f: Fill, C: Palette): Filled {
  const { k, y } = f, { hl, hw } = f.p.hall!, pit = f.p.pool, t = turn(f, 3); if (!pit) return { covered: [] };
  const hu = Math.min(hl - 3.1, 13), hv = Math.min(hw - 2.9, 6.2), tile = [hex('#f2fbfa'), hex('#cfeaee')], side = [hex('#8fd8e4'), hex('#74c6d8')], LINE = hex('#1f4f9a'), S = k.s;
  const loc = (x: number, z: number): V2 => [(x - k.cx) * k.c + (z - k.cz) * k.n, -(x - k.cx) * k.n + (z - k.cz) * k.c];
  // the hole itself: tiles, darker as it gets deeper, lanes down the bottom, and a band of navy under the lip
  pit.mesh(0.75, (P, N, band) => { const mx = (P[0].x + P[1].x + P[2].x) / 3, mz = (P[0].z + P[1].z + P[2].z) / 3, [u, v] = loc(mx, mz), d = y - (P[0].y + P[1].y + P[2].y) / 3; const up = (N[0].y + N[1].y + N[2].y) / 3, odd = (Math.floor(u / 0.75) + Math.floor(v / 0.75)) & 1; let c = up < 0.93 ? side[odd] : mix(tile[odd], side[1], Math.max(0, Math.min(0.55, (d - 1.2) / 1.1))); if (band === 0) c = Math.floor((u + v) / 0.75) & 1 ? LINE : WHITE; P.forEach((q, i) => { S.pos.push(q.x, q.y + 0.004, q.z); S.nor.push(0, 1, 0); S.uv.push(0, 0); const g = 0.5 + 0.5 * N[i].y; S.col.push(c[0] * g, c[1] * g, c[2] * g); }); });
  const D = (u: number, v: number) => { const [x, , z] = k.W(u, v, 0); return pit.height(x, z); }, lanes = Math.max(1, Math.floor((2 * hv - 2.4) / 1.9));
  for (let i = 0; i < lanes; i++) { const v = (i - (lanes - 1) / 2) * 1.9; for (let u = -hu + 2.4; u < hu - 2.7; u += 0.6) k.quad([k.W(u, v - 0.1, D(u, v - 0.1) + 0.03), k.W(u + 0.6, v - 0.1, D(u + 0.6, v - 0.1) + 0.03), k.W(u + 0.6, v + 0.1, D(u + 0.6, v + 0.1) + 0.03), k.W(u, v + 0.1, D(u, v + 0.1) + 0.03)], LINE); }
  // a drain at the deep end, what's left of the water round it, and what somebody's painted since
  const lay = (u: number, v: number, a: number, b: number, c: C3, h: number, t = 0, n = 14) => { for (let i = 0; i < n; i++) { const P = (q: number) => { const x = Math.cos(q) * a, z = Math.sin(q) * b, uu = u + x * Math.cos(t) - z * Math.sin(t), vv = v + x * Math.sin(t) + z * Math.cos(t); return k.W(uu, vv, D(uu, vv) + h); }, q0 = (i / n) * 6.2832, q1 = ((i + 1) / n) * 6.2832; k.quad([k.W(u, v, D(u, v) + h), P(q0), P(q1), k.W(u, v, D(u, v) + h)], c); } };
  { const du = hu * 0.52, cs = [hex('#ff5c8a'), hex('#ffc83a'), C.accent, hex('#8a5ae0')]; lay(du + 0.3, 0.2, 1.7, 1.1, hex('#5cc8ea'), 0.035, 0.4); lay(du - 1.9, -1, 0.7, 0.45, hex('#5cc8ea'), 0.035, 1); lay(du, 0, 0.34, 0.34, INK, 0.045); lay(du, 0, 0.24, 0.24, hex('#8a94b8'), 0.055, 0, 8);
    for (let i = 0; i < 7; i++) lay(-hu * 0.38 + (dice(i, 1) - 0.5) * 3.4, (dice(i, 2) - 0.5) * (hv - 1.5), 0.35 + dice(i, 3) * 0.7, 0.25 + dice(i, 4) * 0.5, cs[i % 4], 0.036 + i * 0.004, dice(i, 5) * 3); }
  // the floor between the last whole tiles and the lip, and the coping round it to grind
  const O = pit.outer, n = O.length / 2, out = pit.inset(-0.42), wide = pit.inset(-2.3);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, q = (r: ArrayLike<number>, a: number, h: number) => [r[a * 2], y + h, r[a * 2 + 1]]; k.quad([q(O, i, 0.05), q(O, j, 0.05), q(out, j, 0.05), q(out, i, 0.05)], C.trim); k.quad([q(O, i, 0.05), q(O, j, 0.05), q(O, j, -0.12), q(O, i, -0.12)], C.trim, 0.85); k.quad([q(out, i, 0.05), q(out, j, 0.05), q(out, j, 0), q(out, i, 0)], C.trim, 0.7); k.quad([q(out, i, 0.006), q(out, j, 0.006), q(wide, j, 0.004), q(wide, i, 0.004)], C.floorB, 0.95); if (Math.hypot(O[i * 2] - O[j * 2], O[i * 2 + 1] - O[j * 2 + 1]) > 0.4) f.world.addRail(new Rail(new THREE.Vector3(O[i * 2], y + 0.07, O[i * 2 + 1]), new THREE.Vector3(O[j * 2], y + 0.07, O[j * 2 + 1]), 'pool coping', 'coping')); }
  // a board over the deep end, ladders, a tall chair with somebody up it, and the lanes' numbered blocks at the other
  const du = hu + 0.9; if (t.open(du, 0, 3.4)) { k.box(du + 0.2, 0, 0.45, 0.4, y, y + 0.75, C.dado); k.box(du - 0.9, 0, 1.5, 0.27, y + 0.78, y + 0.86, WHITE); k.box(du - 2.2, 0, 0.18, 0.28, y + 0.77, y + 0.875, C.accent); stand(f, k, du + 0.2, 0, 0.45, 0.4, 0.8, 'diving board'); const [x, , z] = k.W(du - 0.9, 0, 0), o = f.own(new Oriented(x, z, k.ang, y, -1.5, 1.5, -0.27, 0.27, () => 0.86, 'diving board', false, true)); o.under = 0.1; bar(f, k, [du + 0.6, 0.27, y + 0.88], [du - 2.4, 0.27, y + 0.88], 'diving board', 'coping'); }
  for (let i = 0; i < lanes; i++) { const v = (i - (lanes - 1) / 2) * 1.9, u = -hu - 0.75; if (!t.open(u, v, 3.2)) continue; k.box(u, v, 0.3, 0.3, y, y + 0.55, WHITE); k.box(u, v, 0.32, 0.32, y + 0.52, y + 0.58, C.accent); stand(f, k, u, v, 0.3, 0.3, 0.58, 'block'); }
  for (const [u, g] of [[hu * 0.6, 1], [-hu * 0.6, -1]]) for (const a of [-0.25, 0.25]) { const v = g * hv; for (const [h0, h1, q] of [[0.05, 0.85, 0.35], [-0.7, 0.85, -0.1]]) k.box(u + a, v + g * q, 0.03, 0.03, y + h0, y + h1, C.rib); k.box(u + a, v + g * 0.12, 0.03, 0.26, y + 0.82, y + 0.88, C.rib); }
  for (const g of [-1, 1]) { const u = -g * hu * 0.12, v = g * (hv + 0.95); if (!t.open(u, v, 3.6)) continue; if (g > 0) { for (const a of [-0.32, 0.32]) for (const b of [-0.3, 0.3]) k.box(u + a, v + b, 0.04, 0.04, y, y + 1.5, WHITE); k.box(u, v, 0.4, 0.36, y + 1.5, y + 1.58, C.accent); k.box(u, v + 0.34, 0.4, 0.04, y + 1.5, y + 2.2, C.accent); stand(f, k, u, v, 0.4, 0.38, 1.55, 'high chair'); k.who('diner', u, v - 0.05, y + 1.1, 0, -g, { v: 2, look: 'swim' }); } }
  // people who came to swim, and are making the best of it
  for (const g of [-1, 1]) { const v = g * (hw - 0.95); for (let u = -hl + 2, i = 0; u < hl - 1.6; u += 2.3, i++) { if (!t.open(u, v, 3.7) || Math.abs(v) - hv < 1.7) continue; const c = [C.accent, hex('#ffc83a'), hex('#ff7aa8')][i % 3]; k.box(u, v, 0.8, 0.32, y + 0.2, y + 0.28, WHITE); for (let q = 0; q < 4; q++) patch(k, u - 0.78 + q * 0.4, u - 0.58 + q * 0.4, v - 0.31, v + 0.31, y + 0.285, c); for (const a of [-0.6, 0.6]) k.box(u + a, v, 0.04, 0.28, y, y + 0.2, C.rib); stand(f, k, u, v, 0.8, 0.32, 0.29, 'lounger'); if (dice(i, g + 2, 8) < 0.6) k.who('lounger', u, v, y + 0.28, 1, 0, { v: i % 2 ? 0 : 1, look: 'swim', p: 0.85 }); }
    for (let u = -hu + 1.6, i = 0; u < hu - 1; u += 1.7, i++) if (dice(i, g + 5) < 0.62) k.who('diner', u, g * (hv + 0.02), y + 0.05 - 0.46, 0, -g, { v: i % 3, look: 'swim', p: 0.9 }); }
  // (and a few down in it, where the water ought to be)
  const wading = Array.from({ length: 4 }, (_, i) => { const a = (dice(i, 21) - 0.6) * hu, b = (dice(i, 22) - 0.5) * hv, [x, , z] = k.W(a, b, 0); return { x, z, y: pit.height(x, z), role: 'gazer' as const, yaw: dice(i, 23) * 6.28, v: 1, look: 'swim' as const }; });
  k.folk.anchors.push(...wading);
  for (let i = 0; i < 4; i++) k.who(i % 2 ? 'kibitz' : 'swimmer', -hu - 1.7, (i - 1.5) * 1.3, y, 1, 0, { p: 0.55, look: 'swim' });
  { const [x, , z] = k.W(hu * 0.35, hv * 0.2, 0); k.loose.push({ id: 'ball', x, y: pit.height(x, z) + 0.02, z, ang: 0, tint: '#ff9ad0' }); const [a, , b] = k.W(-hu * 0.4, -hv * 0.25, 0); k.loose.push({ id: 'ball', x: a, y: pit.height(a, b) + 0.02, z: b, ang: 0, tint: '#ffd23f' }); }
  // a stripe of waves round the walls
  f.walls.forEach((w) => { for (const [a, b] of w.spans) { const m = Math.max(2, Math.round((b - a) / 0.9)), s = (b - a) / m, h = y + 1.9; for (let i = 0; i < m; i++) for (const [o, c] of [[0, C.accent], [0.4, C.dado]] as [number, C3][]) { const A = a + i * s; k.quad([w.at(A, 0.03, h + o), w.at(A + s / 2, 0.03, h + o + 0.22), w.at(A + s / 2, 0.03, h + o + 0.36), w.at(A, 0.03, h + o + 0.14)], c); k.quad([w.at(A + s / 2, 0.03, h + o + 0.22), w.at(A + s, 0.03, h + o), w.at(A + s, 0.03, h + o + 0.14), w.at(A + s / 2, 0.03, h + o + 0.36)], c); } } });
  k.keepOut.push(O);
  for (let i = 0; i < 6; i++) k.sights.push(k.stop(((i % 3) - 1) * hu * 0.7, (i < 3 ? -1 : 1) * (hv + 1.2), 5, 0, i < 3 ? 1 : -1));
  k.can(hu * 0.45, 0, y + 0.2); k.can(-hu * 0.5, hw - 1.5, y + 1.7);
  return { covered: [] };
}

// --- a food hall: kitchens down the sides, long tables, lanterns
function food(f: Fill, C: Palette): Filled {
  const { k, y, ys, ceil, lo, hi } = f, { hl, hw } = f.p.hall!, t = turn(f, 3), mid = (lo + hi) / 2, dish = ['#ff7a4a', '#7ac24a', '#ffd23a', '#e8475a', '#f4a8c0', '#8a5a3a'].map(hex);
  // kitchens along the ends and any side without a balcony, wherever there's no door
  const bays: { u: number; v: number; du: number; dv: number }[] = [];
  for (const g of [-1, 1]) { const v = g > 0 ? hi : lo; if (Math.abs(v) < hw - 0.1) continue; for (let u = -hl + 3.1; u < hl - 3; u += 4.3) if (t.open(u, v, 5.4)) bays.push({ u, v, du: 0, dv: -g }); }
  for (const g of [-1, 1]) for (let v = lo + 2.7; v < hi - 2.5; v += 4.3) if (t.open(g * hl, v, 5.4) && hl > 8.5) bays.push({ u: g * hl, v, du: -g, dv: 0 });
  // (each wall keeps a stretch clear to paint on)
  const most = Math.max(2, Math.round(hl * 0.34)); bays.sort((a, b) => dice(Math.round(a.u * 3), Math.round(a.v * 3)) - dice(Math.round(b.u * 3), Math.round(b.v * 3)));
  bays.slice(0, most).forEach((b, i) => {
    const c = dish[i % dish.length], d = dish[(i + 2) % dish.length], P = (s: number, o: number, h: number) => k.W(b.u + b.du * o - b.dv * s, b.v + b.dv * o + b.du * s, y + h), hw0 = 1.85, box = (s: number, o: number, hs: number, ho: number, h0: number, h1: number, col: C3) => k.box(b.u + b.du * o - b.dv * s, b.v + b.dv * o + b.du * s, b.du ? ho : hs, b.du ? hs : ho, y + h0, y + h1, col);
    k.quad([P(-hw0, 0.05, 0), P(hw0, 0.05, 0), P(hw0, 0.05, 2.9), P(-hw0, 0.05, 2.9)], mix(c, INK, 0.55)); box(0, 1.9, hw0, 0.33, 0, 1, c); box(0, 1.9, hw0 + 0.06, 0.42, 1, 1.08, C.trim); for (let q = 0; q < 8; q++) { const s = -hw0 + (q * 2 * hw0) / 8; k.quad([P(s, 2.24, 0.15), P(s + hw0 / 8, 2.24, 0.15), P(s + hw0 / 8, 2.24, 0.85), P(s, 2.24, 0.85)], C.trim); }
    // pots and plates, a steaming back shelf, the menu, and a striped hood over the lot
    for (let q = 0; q < 5; q++) { const s = -1.4 + q * 0.7; k.drum(b.u + b.du * 1.9 - b.dv * s, b.v + b.dv * 1.9 + b.du * s, 0.14, 0.2, y + 1.08, y + 1.2, WHITE, 7, false); k.drum(b.u + b.du * 1.9 - b.dv * s, b.v + b.dv * 1.9 + b.du * s, 0.17, 0.1, y + 1.17, y + 1.27, dish[(q + i) % 6], 7); }
    box(0, 0.3, hw0 - 0.2, 0.24, 0.85, 0.92, C.rib); for (let q = 0; q < 3; q++) k.drum(b.u + b.du * 0.32 - b.dv * (q - 1) * 1.05, b.v + b.dv * 0.32 + b.du * (q - 1) * 1.05, 0.2, 0.2, y + 0.92, y + (q === 2 ? 1.03 : 1.3), hex('#c9ccdc'), 8);
    k.drum(b.u + b.du * 0.32 - b.dv * 1.05, b.v + b.dv * 0.32 + b.du * 1.05, 0.17, 0.17, y + 1.03, y + 1.035, dish[(i + 3) % 6], 8); // (the one in front of whoever's cooking is low enough to get a ladle in)
    for (let q = 0; q < 3; q++) { const s = -1.2 + q * 1.2; k.quad([P(s - 0.5, 0.09, 1.75), P(s + 0.5, 0.09, 1.75), P(s + 0.5, 0.09, 2.45), P(s - 0.5, 0.09, 2.45)], C.glow); k.quad([P(s - 0.42, 0.11, 2.08), P(s + 0.42, 0.11, 2.08), P(s + 0.42, 0.11, 2.4), P(s - 0.42, 0.11, 2.4)], dish[(q + i * 2) % 6]); for (const h of [1.84, 1.96]) k.quad([P(s - 0.4, 0.11, h), P(s + 0.2 + dice(q, i) * 0.2, 0.11, h), P(s + 0.2 + dice(q, i) * 0.2, 0.11, h + 0.05), P(s - 0.4, 0.11, h + 0.05)], INK); }
    for (let q = 0; q < 8; q++) { const s0 = -hw0 - 0.1 + (q * (2 * hw0 + 0.2)) / 8, s1 = s0 + (2 * hw0 + 0.2) / 8, col = q % 2 ? C.trim : d; k.quad([P(s0, 0.02, 3.35), P(s1, 0.02, 3.35), P(s1, 2.35, 2.75), P(s0, 2.35, 2.75)], col); k.quad([P(s0, 2.35, 2.75), P(s1, 2.35, 2.75), P(s1, 2.35, 2.5), P(s0, 2.35, 2.5)], col, 0.9); }
    const [x, , z] = P(0, 1.9, 0), long = b.du ? Math.PI / 2 : 0; f.own(new Oriented(x, z, k.ang + long, y, -hw0, hw0, -0.4, 0.4, () => 1.08, 'counter')); { const A = P(-hw0, 2.3, 1.1), B = P(hw0, 2.3, 1.1); f.world.addRail(new Rail(new THREE.Vector3(...(A as C3)), new THREE.Vector3(...(B as C3)), 'counter', 'coping')); }
    const who = (role: 'vendor' | 'queuer', s: number, o: number, g: number, more: object) => k.who(role, b.u + b.du * o - b.dv * s, b.v + b.dv * o + b.du * s, y, b.du * g, b.dv * g, more);
    who('vendor', -0.8, 1.15, 1, { v: i % 2, look: 'apron' }); who('vendor', 0.9, 1.05, i % 2 ? 1 : -1, { v: 1, look: 'apron', p: 0.8 }); for (let q = 0; q < 4; q++) who('queuer', -0.7 + (q % 2) * 0.35, 2.95 + q * 0.8, -1, { p: 0.8 - q * 0.15, carry: q % 2 ? 'phone' : 'none' }); { const s = k.W(b.u + b.du * 3 - b.dv * 1.1, b.v + b.dv * 3 + b.du * 1.1, 0); k.sights.push({ x: s[0], z: s[2], wait: 4, face: k.yaw(-b.du, -b.dv) }); }
  });
  // tables down the middle, end to end, with benches either side; a few little ones near the doors
  const half = (hi - lo) / 2, rows = half > 6.4 ? [-1.9, 1.9] : [0], lamps = ['#ff7a4a', '#ffd23a', '#7dd87a', '#f4a8c0'].map(hex);
  for (const r of rows) for (let u = -hl + 6.2; u < hl - 6; u += 5.4) { const v = mid + r; if (![-2, 0, 2].every((d) => t.open(u + d, v, 4.6))) continue; k.box(u, v, 2.1, 0.42, y + 0.7, y + 0.78, C.bench); for (const g of [-1.6, 1.6]) k.box(u + g, v, 0.07, 0.34, y, y + 0.7, C.rib); stand(f, k, u, v, 2.1, 0.42, 0.78, 'table', 'long'); for (let q = 0; q < 6; q++) { const a = u - 1.7 + q * 0.68, b = v + (q % 2 ? 0.2 : -0.2); k.drum(a, b, 0.1, 0.15, y + 0.78, y + 0.83, WHITE, 7); k.drum(a, b, 0.12, 0.06, y + 0.82, y + 0.89, dish[(q * 5 + 1) % 6], 6); }
    for (const g of [-1, 1]) { k.box(u, v + g * 0.78, 2, 0.16, y + 0.4, y + 0.46, lamps[(Math.round(u) + 40) % 4]); for (const a of [-1.5, 1.5]) k.box(u + a, v + g * 0.78, 0.05, 0.12, y, y + 0.4, C.rib); stand(f, k, u, v + g * 0.78, 2, 0.16, 0.46, 'bench'); for (let q = 0; q < 4; q++) k.who('diner', u - 1.45 + q * 0.97, v + g * 0.8, y, 0, -g, { v: (q + (g > 0 ? 1 : 0)) % 3, p: 0.72 }); } }
  for (const g of [-1, 1]) { const u = g * (hl - 3.4), v = mid + g * half * 0.2; if (t.open(u, v, 3.3) && bays.slice(0, most).every((b) => Math.hypot(b.u - u, b.v - v) > 4.2)) for (const [id, a, b, q] of [['table', 0, 0, 0], ['chair', 0.62, 0, Math.PI / 2], ['chair', -0.62, 0, -Math.PI / 2]] as [string, number, number, number][]) { const [x, , z] = k.W(u + a, v + b, 0); k.loose.push({ id, x, y: y + 0.02, z, ang: k.ang + q, tint: id === 'chair' ? '#ffb52e' : '#f2f0ea' }); } }
  // lanterns on wires across
  const n = Math.max(2, Math.round(hl / 2.4)), ly = Math.min(ys - 0.4, ceil - 1.6, y + 4.6); for (let i = 0; i < n; i++) { const u = -hl + (2 * hl * (i + 0.5)) / n, m = Math.max(3, Math.round((hi - lo) / 2.2)); for (let j = 0; j < m; j++) { const v = lo + ((hi - lo) * (j + 0.5)) / m, sag = ly - Math.sin((Math.PI * (j + 0.5)) / m) * 0.55, c = lamps[(i + j) % 4]; k.drum(u, v, 0.1, 0.24, sag - 0.42, sag - 0.24, c, 8, false); k.drum(u, v, 0.24, 0.1, sag - 0.24, sag - 0.04, mix(c, WHITE, 0.25), 8); k.drum(u, v, 0.02, 0.1, sag - 0.44, sag - 0.42, C.glow, 6); const v2 = v + (hi - lo) / m, s2 = ly - Math.sin((Math.PI * Math.min(m, j + 1.5)) / m) * 0.55; if (j < m - 1) k.quad([k.W(u, v, sag - 0.03), k.W(u, v2, s2 - 0.03), k.W(u, v2, s2), k.W(u, v, sag)], C.rib); } }
  k.can(0, mid, y + 1.9); k.can(hl - 1.8, lo + 1.6, y + 1.7);
  return { covered: [] };
}

// --- a picture house: rows of seats, a stage, and a film going
function theatre(f: Fill, C: Palette): Filled {
  const t = turn(f, front(f)), { k, L, W } = t, { y, ys, ceil } = f, D = Math.min(4, L * 0.34), H = 0.95, us = L - D, gold = hex('#ffc83a'), SW = W - 0.2;
  // the stage: boards, a gilt edge, and a ramp up the middle of the front of it
  k.box(us + D / 2, 0, D / 2, W, y, y + H - 0.05, C.dado); k.box(us + D / 2 - 0.03, 0, D / 2 + 0.03, W, y + H - 0.1, y + H, gold); for (let j = 0, n = Math.round(W * 2); j < n; j++) patch(k, us + 0.1, L, -W + (2 * W * j) / n, -W + (2 * W * (j + 1)) / n, y + H + 0.004, j % 2 ? hex('#c98a4a') : hex('#b87a3e'));
  stand(f, k, us + D / 2, 0, D / 2, SW, H, 'stage'); bar(f, k, [us, -SW, y + H + 0.03], [us, -1.6, y + H + 0.03], 'stage', 'coping'); bar(f, k, [us, 1.6, y + H + 0.03], [us, SW, y + H + 0.03], 'stage', 'coping');
  { const [x, , z] = k.W(us, 0, 0), r = 2.6; f.own(new Oriented(x, z, k.ang, y, -r, 0.05, -1.5, 1.5, (u) => Math.max(0, H * Math.min(1, (u + r) / r)), 'ramp')); k.quad([k.W(us - r, -1.5, y + 0.02), k.W(us - r, 1.5, y + 0.02), k.W(us, 1.5, y + H), k.W(us, -1.5, y + H)], hex('#d89a54')); for (const g of [-1.5, 1.5]) k.quad([k.W(us - r, g, y), k.W(us, g, y), k.W(us, g, y + H), k.W(us, g, y + H)], C.dado, 0.8); for (let i = 0; i < 6; i++) for (const g of [-1.42, 1.42]) { const u = us - r + (r * (i + 0.5)) / 6, h = y + (H * (i + 0.5)) / 6 + 0.03; k.on(i % 2).quad([k.W(u - 0.07, g - 0.07, h), k.W(u + 0.07, g - 0.07, h + 0.04), k.W(u + 0.07, g + 0.07, h + 0.04), k.W(u - 0.07, g + 0.07, h)], C.glow); } }
  for (let v = -SW + 0.5, i = 0; v < SW; v += 0.62, i++) if (Math.abs(v) > 1.7) { const P = (a: number, h: number) => k.W(us - 0.035, v + a, y + h); k.on(i % 2).quad([P(-0.08, H - 0.34), P(0.08, H - 0.34), P(0.08, H - 0.18), P(-0.08, H - 0.18)], C.glow); k.quad([P(-0.13, H - 0.39), P(0.13, H - 0.39), P(0.13, H - 0.13), P(-0.13, H - 0.13)].map((q) => [q[0] + k.c * 0.02, q[1], q[2] + k.n * 0.02]), gold, 0.7); }
  // the screen, with curtains drawn back either side of it and a frill along the top
  const sw = Math.min(W * 0.74, (ys - y - H - 1.3) * 1.15), sh = sw / 1.15, sy = y + H + 0.65, X = L - 0.55, pos: number[] = [], uv: number[] = [];
  { const P = (a: number, h: number) => k.W(X, a, h), q = [[P(-sw, sy), 0, 0], [P(sw, sy), 1, 0], [P(sw, sy + sh), 1, 1], [P(-sw, sy + sh), 0, 1]] as [number[], number, number][]; for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...q[i][0]); uv.push(q[i][1], q[i][2]); } k.box(X + 0.12, 0, 0.06, sw + 0.16, sy - 0.16, sy + sh + 0.16, INK); }
  const red = C.accent, dark = mix(red, INK, 0.45), top = Math.min(ys + 0.3, sy + sh + 1.3), fold = (v0: number, v1: number, h0: number, h1: number, u: number) => { const n = Math.max(2, Math.round(Math.abs(v1 - v0) / 0.26)); for (let i = 0; i < n; i++) { const a = v0 + ((v1 - v0) * i) / n, b = v0 + ((v1 - v0) * (i + 1)) / n, o = i % 2 ? 0 : 0.14; k.quad([k.W(u - o, a, h0), k.W(u - 0.14 + o, b, h0), k.W(u - 0.14 + o, b, h1), k.W(u - o, a, h1)], i % 2 ? red : dark, [0.8, 0.8, 1, 1]); } };
  fold(-W, -sw + 0.1, y + H, top, X - 0.12); fold(sw - 0.1, W, y + H, top, X - 0.12); fold(-W, W, sy + sh - 0.15, top, X - 0.32); k.box(X - 0.36, 0, 0.05, W, sy + sh - 0.24, sy + sh - 0.14, gold);
  // an arch of bulbs round the front of the stage
  { const n = 26, R = (a: number): V2 => [Math.cos(a) * (W - 0.32), y + H + 0.2 + Math.sin(a) * (Math.min(ys + (ceil - ys) * 0.5, top + 0.6) - y - H - 0.4)]; for (let i = 0; i < n; i++) { const a = (Math.PI * i) / n, b = (Math.PI * (i + 1)) / n, m = (a + b) / 2, [v0, h0] = R(a), [v1, h1] = R(b), [vm, hm] = R(m), P = (v: number, h: number, o = 0) => k.W(us + 0.9 - o, v, h); k.quad([P(v0, h0), P(v1, h1), P(v1 * 1.09, h1 + Math.sin(b) * 0.42), P(v0 * 1.09, h0 + Math.sin(a) * 0.42)], gold, 0.95); k.on(i % 2).quad([P(vm - 0.1, hm + 0.06, 0.03), P(vm + 0.1, hm + 0.06, 0.03), P(vm + 0.1, hm + 0.26, 0.03), P(vm - 0.1, hm + 0.26, 0.03)], C.glow); } }
  // the seats: rows with an aisle down the middle, wide enough to skate, their backs a rail
  const aisle = 1.7, gap = 1.75; let n = 0;
  for (let u = us - 4.3; u > -L + 2.4; u -= gap) for (const g of [-1, 1]) {
    let a = aisle, b = W - 1.75; while (b > a && !t.open(u, g * b, 3.9)) b -= 0.6; if (b - a < 1.4 || !t.open(u, g * a, 3.4)) continue;
    const m = Math.floor((b - a) / 0.66), v0 = a + (b - a - m * 0.66) / 2; n++;
    for (let i = 0; i < m; i++) { const v = g * (v0 + (i + 0.5) * 0.66); k.box(u, v, 0.25, 0.28, y + 0.12, y + 0.46, red); k.box(u - 0.27, v, 0.07, 0.29, y + 0.12, y + 0.98, mix(red, INK, 0.18)); if (dice(n, i, 3) < 0.6) k.who('diner', u - 0.02, v, y, 1, 0, { v: dice(i, n) < 0.25 ? 1 : 2, p: 0.75 }); } for (const e of [v0 - 0.06, v0 + m * 0.66 + 0.06]) k.box(u - 0.1, g * e, 0.3, 0.05, y, y + 0.7, gold);
    const c = g * (v0 + (m * 0.66) / 2), hv = (m * 0.66) / 2 + 0.06; stand(f, k, u, c, 0.27, hv, 0.48, 'seats'); stand(f, k, u - 0.27, c, 0.09, hv, 0.98, 'seats'); bar(f, k, [u - 0.27, c - hv, y + 1], [u - 0.27, c + hv, y + 1], 'seat backs', 'coping');
  }
  // lamps like shells along the sides, stars overhead, and somebody with a torch
  for (const s of ['left', 'right'] as const) { const w = t.wall(s); for (let q = 1.6; q < w.L - 1.2; q += 2.7) if (w.spans.some(([a, b]) => q > a + 0.5 && q < b - 0.5)) for (let i = 0; i < 6; i++) { const a = (Math.PI * i) / 6, b = (Math.PI * (i + 1)) / 6, h = y + 3.1; k.quad([w.at(q, 0.09, h), w.at(q + Math.cos(a) * 0.42, 0.09, h + Math.sin(a) * 0.6), w.at(q + Math.cos(b) * 0.42, 0.09, h + Math.sin(b) * 0.6), w.at(q, 0.09, h)], i % 2 ? C.glow : gold); } }
  k.who('clerk', -L + 1.2, 0.9, y, 1, 0, { v: 1, p: 0.9 }); for (const g of [-1, 1]) for (let i = 0; i < 3; i++) k.who('gazer', -L + 1.6 + i * 0.4, g * (2 + i * 1.1), y, 1, 0, { p: 0.55, carry: i % 2 ? 'cup' : 'none' });
  for (let i = 0; i < 4; i++) k.sights.push(k.stop(us - 3.4 - (i >> 1) * 2.4, (i % 2 ? 0.7 : -0.7), 4, 1, 0));
  k.can(us + D * 0.35, -W + 1.4, y + H + 1.1); k.can(-L + 1.5, W - 1.4, y + 1.7);
  return { covered: [t.side], screen: { pos, uv } };
}

// --- a winter garden: palms under glass, beds with edges to grind, and a class going on
function garden(f: Fill, C: Palette): Filled {
  const { k, y, ys } = f, { hl, hw } = f.p.hall!, t = turn(f, 3), leaf = ['#3f9a5a', '#58b86a', '#2f8060', '#86cc5a'].map(hex), soil = hex('#5a4030'), bloom = ['#ff7aa8', '#ffd23a', '#ff7a4a', '#c08aff', '#ffffff'].map(hex);
  const palm = (u: number, v: number, h: number, i: number) => { const lean = (dice(i, 1) - 0.5) * 0.7, l2 = (dice(i, 2) - 0.5) * 0.7, n = 5; for (let j = 0; j < n; j++) { const a = j / n, b = (j + 1) / n, r = 0.17 - 0.07 * a, C0 = (q: number, s: number) => { const x = u + lean * q * q, z = v + l2 * q * q; return (an: number) => k.W(x + Math.cos(an) * s, z + Math.sin(an) * s, y + 0.4 + (h - 0.4) * q); }, p0 = C0(a, r), p1 = C0(b, r - 0.014); for (let q = 0; q < 6; q++) { const t0 = (q / 6) * 6.2832, t1 = ((q + 1) / 6) * 6.2832; k.quad([p0(t0), p0(t1), p1(t1), p1(t0)], j % 2 ? hex('#a8784a') : hex('#96683e'), 0.75 + 0.25 * Math.cos(t0)); } } for (let q = 0; q < 9; q++) { const a = (q / 9) * 6.2832 + i, R = 1.55 + dice(i, q) * 0.5, x = u + lean, z = v + l2, co = Math.cos(a), si = Math.sin(a), P = (d: number, s: number, dy: number) => k.W(x + co * d - si * s, z + si * d + co * s, y + h + dy); k.quad([P(0, 0, 0), P(R * 0.45, -0.27, 0.34), P(R * 0.5, 0, 0.42), P(R * 0.45, 0.27, 0.34)], leaf[(q + i) % 4], [0.8, 0.95, 1.05, 0.95]); k.quad([P(R * 0.45, -0.27, 0.34), P(R, 0, -0.42), P(R, 0, -0.42), P(R * 0.45, 0.27, 0.34)], leaf[(q + i) % 4], [0.95, 0.75, 0.75, 0.95]); } };
  const bush = (u: number, v: number, r: number, i: number, y0 = 0.42) => { const c = leaf[i % 4]; k.drum(u, v, r * 0.72, r, y + y0, y + y0 + r * 0.55, c, 7, false); k.drum(u, v, r, r * 0.35, y + y0 + r * 0.55, y + y0 + r * 1.25, mix(c, WHITE, 0.1), 7); for (let q = 0; q < (i % 3 ? 7 : 3); q++) { const a = q * 0.9 + i, d = 0.35 + (q % 3) * 0.24, x = u + Math.cos(a) * r * d, z = v + Math.sin(a) * r * d, h = y + y0 + r * (1.32 - d * 0.62), w = 0.12; k.quad([k.W(x - w, z, h), k.W(x, z - w, h + 0.03), k.W(x + w, z, h), k.W(x, z + w, h + 0.03)], bloom[(i + (q >> 2)) % 5]); k.quad([k.W(x - 0.04, z - 0.04, h + 0.05), k.W(x + 0.04, z - 0.04, h + 0.05), k.W(x + 0.04, z + 0.04, h + 0.05), k.W(x - 0.04, z + 0.04, h + 0.05)], hex('#ffd23a')); } };
  const bed = (u: number, v: number, a: number, b: number) => { k.box(u, v, a, b, y, y + 0.44, C.trim); patch(k, u - a + 0.18, u + a - 0.18, v - b + 0.18, v + b - 0.18, y + 0.446, soil); stand(f, k, u, v, a, b, 0.44, 'planter', 'all'); };
  // the middle: a long island, or a round one in a small room, with the tall ones in it
  const tall = Math.min(ys - y - 0.6, 6.4), iu = Math.max(1.5, hl * 0.42), iv = Math.max(1.05, Math.min(2.2, hw - 5.6)); let id = 1;
  { const cut = hl > 13 ? 1 : 0, segs = cut ? [[-iu, -1.5], [1.5, iu]] : [[-Math.min(iu, 3.4), Math.min(iu, 3.4)]]; for (const [a, b] of segs) { const m = (a + b) / 2, h = (b - a) / 2; if (![a, m, b].every((q) => t.open(q, 0, 4))) continue; bed(m, 0, h, iv); const n = Math.max(1, Math.round(h * 0.75)); for (let i = 0; i < n; i++) palm(m - h + (2 * h * (i + 0.5)) / n, (i % 2 ? 0.35 : -0.35) * iv, tall * (0.72 + dice(id, 4) * 0.28), id++); for (let u = a + 0.55, i = 0; u < b - 0.4; u += 0.85, i++) bush(u, (i % 2 ? 1 : -1) * (iv - 0.6), 0.36 + dice(i, id) * 0.16, i + id); for (const g of [-1, 1]) for (let u = a + 0.7, i = 0; u < b - 0.5; u += 1.25, i++) if (dice(i, g + 3, id) < 0.42) k.who('diner', u, g * (iv + 0.05), y - 0.02, 0, g, { v: i % 3, p: 0.65 }); }
    // where the island's cut through: a round basin with a jet that comes and goes
    if (cut) { k.drum(0, 0, 0.95, 1.05, y, y + 0.4, C.trim, 14, false); k.drum(0, 0, 0.94, 0.94, y + 0.3, y + 0.31, hex('#7fdcea'), 14); stand(f, k, 0, 0, 0.8, 0.8, 0.42, 'fountain', 'all'); for (const s of [0, 1]) { const q = k.on(s); for (let i = 0; i < 6; i++) { const a = i * 1.047 + s * 0.5; const P = (d: number, h: number, w: number) => k.W(Math.cos(a) * d - Math.sin(a) * w, Math.sin(a) * d + Math.cos(a) * w, y + h); q.quad([P(0.05, 0.4, -0.03), P(0.05, 0.4, 0.03), P(0.3, 1.25 + s * 0.12, 0.05), P(0.3, 1.25 + s * 0.12, -0.05)], hex('#dff8ff')); q.quad([P(0.3, 1.25 + s * 0.12, -0.05), P(0.3, 1.25 + s * 0.12, 0.05), P(0.72, 0.34, 0.03), P(0.72, 0.34, -0.03)], hex('#bfeefa')); } } } }
  // beds along the walls, leaving gaps for the doors and one stretch to paint
  for (const g of [-1, 1]) for (let u = -hl + 2.6, i = 0; u < hl - 2.2; u += 4.6, i++) { if (![-1.6, 0, 1.6].every((d) => t.open(u + d, g * hw, 4.3)) || (g > 0 ? i % 3 === 1 : i % 4 === 2)) continue; bed(u, g * (hw - 0.75), 1.75, 0.6); for (let q = 0; q < 4; q++) bush(u - 1.25 + q * 0.83, g * (hw - 0.7), 0.42 + dice(q, i) * 0.16, q + i * 3 + (g > 0 ? 1 : 0)); if (i % 2 === 0) palm(u, g * (hw - 0.8), tall * 0.62, id++); k.who('gazer', u + 0.5, g * (hw - 2.05), y, 0, g, { p: 0.55, carry: i % 2 ? 'camera' : 'none' }); k.sights.push(k.stop(u - 0.6, g * (hw - 2.2), 5, 0, g)); }
  // a class on mats at one end if there's a clear stretch, and benches at the other
  const e = [1, -1].find((g) => t.free(g > 0 ? 'front' : 'back') && [-1.5, 1.5].every((v) => t.open(g * (hl - 2.4), v, 4))) ?? 0;
  if (e && hl > 9) { const mats = [C.accent, hex('#ff7aa8'), hex('#ffc83a'), hex('#8ad4ff')]; for (let i = 0; i < 6; i++) { const u = e * (hl - 1.7 - (i % 2) * 1.75), v = (Math.floor(i / 2) - 1) * 2.05; k.box(u, v, 0.8, 0.31, y + 0.005, y + 0.03, mats[i % 4]); k.who('yogi', u, v, y + 0.03, e, 0, { p: 0.95, look: 'sport' }); } }
  for (const g of [-1, 1]) { if (g === e) continue; const u = g * (hl - 2.6); if (t.open(u, 0, 4.4)) bench(k, f.own, f.world, u, 0, 1.6, 0.32, y, C.bench, C.rib, Math.PI / 2); }
  // baskets hanging from the ribs
  for (let i = 0, n = Math.round(hl / 1.7); i < n; i++) { const u = -hl + (2 * hl * (i + 0.5)) / n, v = (i % 2 ? 1 : -1) * hw * 0.55, h = ys - 0.9 - (i % 3) * 0.25; k.box(u, v, 0.012, 0.012, h + 0.3, ys + 0.6, C.rib); k.drum(u, v, 0.14, 0.32, h - 0.2, h + 0.08, hex('#c8743c'), 8, false); k.drum(u, v, 0.4, 0.2, h + 0.05, h + 0.34, leaf[i % 4], 7); for (let q = 0; q < 5; q++) { const a = q * 1.257, x = u + Math.cos(a) * 0.36, z = v + Math.sin(a) * 0.36; k.quad([k.W(x - 0.05, z, h + 0.1), k.W(x + 0.05, z, h + 0.1), k.W(x + 0.02, z, h - 0.55 - dice(i, q) * 0.4), k.W(x, z, h - 0.55 - dice(i, q) * 0.4)], leaf[(i + q) % 4], [1, 1, 0.8, 0.8]); } }
  k.can(iu * 0.5, iv + 1.2, y + 1.7); k.can(0, 0, y + 2.3);
  return { covered: [] };
}

// --- a hall of servers: racks winking in the blue, trays of cable to ride, a wall with the world on it
function servers(f: Fill, C: Palette): Filled {
  const t = turn(f, front(f)), { k, L, W } = t, { y, ceil } = f, H = Math.min(2.25, ceil - y - 1.6), lights = [NEON[1], NEON[3], NEON[2], hex('#ff5c5c')], steel = hex('#2c3a80'), door = hex('#4a62b8');
  const n = Math.max(1, Math.floor((2 * W - 3.4) / 3.5)), gap = (2 * W - 3.4) / n, u0 = -L + 2.8, u1 = L - 4.8;
  for (let r = 0; r < n; r++) {
    const v = -W + 1.7 + (r + 0.5) * gap; let from = NaN;
    const row = (a: number, b: number) => {
      const m = Math.floor((b - a) / 0.8); if (m < 2) return; const s = (a + b) / 2 - m * 0.4, e = s + m * 0.8;
      k.box((s + e) / 2, v, (e - s) / 2, 0.55, y, y + H, steel); stand(f, k, (s + e) / 2, v, (e - s) / 2, 0.55, H, 'racks'); for (const g of [-1, 1]) { k.box((s + e) / 2, v + g * 0.56, (e - s) / 2, 0.015, y + H - 0.09, y + H - 0.03, NEON[1]); patch(k, s, e, v + g * 0.75 - 0.04, v + g * 0.75 + 0.04, y + 0.03, NEON[1]); }
      for (let i = 0; i < m; i++) for (const g of [-1, 1]) { const u = s + (i + 0.5) * 0.8, P = (a0: number, h: number, o = 0.565) => k.W(u + a0, v + g * o, y + h); k.quad([P(-0.36, 0.1), P(0.36, 0.1), P(0.36, H - 0.14), P(-0.36, H - 0.14)], door); for (let q = 0; q < 8; q++) { const h = 0.2 + q * ((H - 0.45) / 8); k.quad([P(-0.32, h, 0.572), P(0.32, h, 0.572), P(0.32, h + 0.13, 0.572), P(-0.32, h + 0.13, 0.572)], steel); const z = dice(q, i + r * 31, g + 1), x = -0.27 + Math.floor(z * 5) * 0.06; (z < 0.5 ? k.on(z < 0.25 ? 0 : 1) : k).quad([P(x, h + 0.04, 0.58), P(x + 0.05 + (z * 37 % 1) * 0.16, h + 0.04, 0.58), P(x + 0.05 + (z * 37 % 1) * 0.16, h + 0.09, 0.58), P(x, h + 0.09, 0.58)], lights[Math.floor((z * 97) % 1 * 4)]); } }
      // a tray of cables over the top of the row, coming down at the end to somewhere you can get on it
      const ty = y + H + 0.02; bar(f, k, [s, v, ty + 0.1], [e, v, ty + 0.1], 'cable tray'); k.box((s + e) / 2, v, (e - s) / 2, 0.16, ty, ty + 0.05, C.trim); for (let q = 0; q < 3; q++) k.box((s + e) / 2, v - 0.09 + q * 0.09, (e - s) / 2, 0.035, ty + 0.05, ty + 0.11, [NEON[5], NEON[1], NEON[2]][q]);
      const lu = s - 2.3; if (lu > -L + 0.6 && t.open(lu, v, 2.8)) { bar(f, k, [lu, v, y + 0.45], [s, v, ty + 0.1], 'cable tray'); for (let q = 0; q < 3; q++) { const o = v - 0.1 + q * 0.1; for (const [w0, h0] of [[-0.035, 0], [0.035, 0]]) k.quad([k.W(lu, o + w0, y + 0.38 + h0), k.W(s, o + w0, ty + 0.03), k.W(s, o + w0, ty + 0.11), k.W(lu, o + w0, y + 0.46)], [NEON[5], NEON[1], NEON[2]][q]); k.quad([k.W(lu, o - 0.035, y + 0.46), k.W(lu, o + 0.035, y + 0.46), k.W(s, o + 0.035, ty + 0.11), k.W(s, o - 0.035, ty + 0.11)], [NEON[5], NEON[1], NEON[2]][q]); } k.box(lu + 0.1, v, 0.05, 0.16, y, y + 0.42, C.trim); }
      for (let i = 0; i < m; i += 3) if (dice(i, r, 7) < 0.45) { const g = dice(r, i) < 0.5 ? -1 : 1; k.who(dice(i, r) < 0.5 ? 'vendor' : 'gazer', s + (i + 0.5) * 0.8, v + g * 1.35, y, 0, -g, { v: 1, p: 0.7, carry: 'none' }); }
    };
    for (let u = u0; u <= u1 + 0.01; u += 0.4) { const ok = t.open(u, v, 4) && t.open(u, v - 1.4, 3.3) && t.open(u, v + 1.4, 3.3) && u < u1 - 0.2; if (ok && isNaN(from)) from = u; if (!isNaN(from) && (!ok || u - from > 7.4)) { row(from, u); from = ok ? u + 2.4 : NaN; } }
  }
  // the wall of screens: a map of dots, and graphs that never settle
  const w = t.wall('front'), m = w.L / 2, sw = Math.min(m - 0.7, 4.6), s0 = y + 1.35, s1 = Math.min(ceil - 0.5, s0 + 2.1); strip(k, w, m - sw - 0.1, m + sw + 0.1, s0 - 0.1, s1 + 0.1, 0.05, C.rib); strip(k, w, m - sw, m + sw, s0, s1, 0.07, hex('#0c1434'));
  { const N = 34, M = 12, land = ['..................................', '....#####.....#...############....', '..########...###.#############....', '...######....################.....', '....####.....###..###########.....', '.....###.....######..##.##.#......', '......##....#######..#...#.##.....', '.......###..#######.......####....', '........####..#####........#......', '........###...####.......####.....', '........##.....##........####.....', '.........#........................']; for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) if (land[j][i] === '#') { const a = m - sw + 0.25 + ((2 * sw * 0.68 - 0.3) * i) / N, h = s1 - 0.14 - ((s1 - s0 - 0.24) * j) / M, d = dice(i, j, 6), q = 0.05; (d < 0.12 ? k.on(d < 0.06 ? 0 : 1) : k).quad([w.at(a, 0.09, h - q), w.at(a + q * 1.8, 0.09, h - q), w.at(a + q * 1.8, 0.09, h + q * 0.6), w.at(a, 0.09, h + q * 0.6)], d < 0.12 ? NEON[2] : NEON[1], d < 0.12 ? 1 : 0.75); }
    for (const z of [0, 1]) for (let i = 0; i < 9; i++) { const a = m + sw * 0.42 + i * sw * 0.06, h = 0.15 + dice(i, z, 9) * (s1 - s0 - 0.45); strip(k.on(z), w, a, a + sw * 0.045, s0 + 0.12, s0 + 0.12 + h, 0.09, h > 1.1 ? NEON[0] : NEON[3]); } }
  { const u = L - 2.5, hv = Math.min(sw, W - 2); k.box(u, 0, 0.42, hv, y + 0.68, y + 0.76, C.trim); k.box(u + 0.1, 0, 0.28, hv - 0.1, y, y + 0.68, C.dado); stand(f, k, u, 0, 0.42, hv, 0.78, 'desk', 'long'); for (let v = -hv + 0.9, i = 0; v < hv - 0.6; v += 1.5, i++) { k.box(u + 0.2, v, 0.03, 0.4, y + 0.86, y + 1.3, INK); k.quad([k.W(u + 0.165, v - 0.36, y + 0.9), k.W(u + 0.165, v + 0.36, y + 0.9), k.W(u + 0.165, v + 0.36, y + 1.26), k.W(u + 0.165, v - 0.36, y + 1.26)], i % 2 ? NEON[1] : NEON[4]); k.box(u - 0.85, v, 0.24, 0.24, y + 0.36, y + 0.45, NEON[4]); k.box(u - 0.85, v, 0.04, 0.04, y, y + 0.36, C.rib); k.who('diner', u - 0.85, v, y, 1, 0, { v: 1, p: 0.85 }); } }
  neon(f, k, y + 0.42, NEON[1], [t.side]); neon(f, k, ceil - 0.6, NEON[4], [t.side]);
  for (let i = 0; i < 4; i++) k.sights.push(k.stop(-L + 2 + (i * (2 * L - 7)) / 3, (i % 2 ? 1 : -1) * (W - 1.1), 5, 0, i % 2 ? -1 : 1));
  k.can(L - 3.9, -W + 1.2, y + 1.7); k.can(-L + 1.4, W - 1.2, y + 1.7);
  return { covered: [t.side] };
}

// --- a warehouse: racks nearly to the roof with aisles between, belts, docks, and robots under foot
function depot(f: Fill, C: Palette): Filled {
  const t = turn(f, front(f)), { k, L, W } = t, { y, ys } = f, POST = hex('#ff6a2a'), BEAM = hex('#2f7af0'), KRAFT = ['#e0a868', '#d0925a', '#eab878'].map(hex), GOODS = ['#ff4f8a', '#22b8e8', '#ffcc2a', '#3ac87a', '#8a5ae8'].map(hex), YELL = hex('#ffd21a'), DARKS = hex('#2a2450');
  const RH = Math.min(6.3, ys - y - 1.1), levels = Math.max(2, Math.floor(RH / 1.5)), LV = RH / levels, bay = 2.7, HV = 1.05;
  // aisles down the length of it, wide enough to get up some speed in
  const n = Math.max(1, Math.floor((2 * W - 3.2) / 5.1)), gap = (2 * W - 3.2) / n, u0 = -L + 3.4, u1 = L - 5.4, lane = Math.floor(n / 2), run = Math.min(9, RH * 1.55);
  /** boxes on a shelf: a row of them facing one way, some missing */
  const load = (u: number, v: number, g: number, h: number, id: number) => { let a = -bay / 2 + 0.14; for (let i = 0; a < bay / 2 - 0.3; i++) { const w = Math.min(bay / 2 - 0.12 - a, 0.55 + dice(i, id, 1) * 0.65), z = dice(i, id, 2); if (w > 0.25 && z > 0.13) { const b = LV * (0.42 + dice(i, id, 3) * 0.34), c = z > 0.62 ? GOODS[Math.floor(dice(i, id, 4) * 5)] : KRAFT[Math.floor(dice(i, id, 5) * 3)]; k.box(u + a + w / 2, v + g * 0.55, w / 2 - 0.03, 0.42, h, h + b, c); if (z < 0.62) { const o = v + g * 0.975; k.quad([k.W(u + a + w / 2 - 0.05, o, h), k.W(u + a + w / 2 + 0.05, o, h), k.W(u + a + w / 2 + 0.05, o, h + b), k.W(u + a + w / 2 - 0.05, o, h + b)], WHITE, 0.95); } } a += w + 0.05; } };
  let up = false;
  for (let r = 0; r < n; r++) {
    const v = -W + 1.6 + (r + 0.5) * gap; let from = NaN, first = true;
    const row = (a: number, b: number) => {
      let s0 = a; const belt = !up && r === lane && b - a > run + bay * 2 + 1 && t.open(a + 1, v, 4); if (belt) s0 = a + run;
      const m = Math.floor((b - s0) / bay); if (m < 1) return; const s = s0, e = s + m * bay, mid = (s + e) / 2;
      for (let i = 0; i <= m; i++) for (const o of [-1, 0, 1]) k.box(s + i * bay, v + o * (HV - 0.05), 0.06, 0.05, y, y + RH + (o ? 0.12 : 0), POST);
      for (let l = 0; l <= levels; l++) { const h = y + l * LV; if (l) for (const g of [-1, 1]) k.box(mid, v + g * (HV - 0.03), (e - s) / 2, 0.035, h - 0.13, h, BEAM); if (l) k.box(mid, v, (e - s) / 2, HV - 0.08, h - 0.05, h - 0.01, l === levels ? C.trim : C.dado); if (l < levels) for (let i = 0; i < m; i++) for (const g of [-1, 1]) load(s + (i + 0.5) * bay, v, g, h + 0.02, r * 97 + l * 13 + i * 5 + (g > 0 ? 3 : 0)); }
      // (you can't get in among the boxes: the racks are walls to ride, with a run along the top)
      stand(f, k, mid, v, (e - s) / 2, HV, RH, 'racking', 'long');
      for (const g of [-1, 1]) { const A = k.W(s, v + g * HV, 0), B = k.W(e, v + g * HV, 0), N = [k.W(0, g, 0), k.W(0, 0, 0)]; wallRide(f.world, A[0], A[2], B[0], B[2], N[0][0] - N[1][0], N[0][2] - N[1][2], y, y + RH); patch(k, s - 0.4, e + 0.4, v + g * (HV + 0.3) - 0.06, v + g * (HV + 0.3) + 0.06, y + 0.025, YELL); }
      for (const q of [s, e]) { const g = q === s ? -1 : 1; k.box(q + g * 0.2, v, 0.1, HV + 0.12, y, y + 0.45, YELL); for (let i = 0; i < 4; i++) k.box(q + g * 0.21, v - HV + 0.3 + i * 0.55, 0.1, 0.1, y + 0.02, y + 0.44, DARKS); }
      // the aisle's number, hung over its end
      if (first) { first = false; const h = y + RH + 0.2; k.box(s + 0.5, v, 0.05, 0.7, h, h + 0.7, GOODS[r % 5]); k.box(s + 0.44, v, 0.02, 0.1, h + 0.15, h + 0.55, WHITE); }
      if (belt) { // a belt from the floor to the top of the racks: it carries you up
        up = true; const a0 = s - run, [x, , z] = k.W(a0, v, 0), h = (u: number) => 0.35 + ((RH - 0.33) * u) / run, w = 0.72;
        const on = f.own(Object.assign(new Oriented(x, z, k.ang, y, 0, run, -w, w, h, 'conveyor', false, true), { under: 0.3 })); f.world.belts.push({ on, v0: -w, v1: w, dx: k.c, dz: k.n, speed: 3.4 });
        for (let i = 0; i < 18; i++) { const p = (run * i) / 18, q = (run * (i + 1)) / 18; k.quad([k.W(a0 + p, v - w, y + h(p)), k.W(a0 + p, v + w, y + h(p)), k.W(a0 + q, v + w, y + h(q)), k.W(a0 + q, v - w, y + h(q))], i % 2 ? DARKS : hex('#40386e'), 1); }
        for (const g of [-1, 1]) { const o = v + g * (w + 0.06), A: C3 = [a0, o, y + h(0) + 0.16], B: C3 = [s, o, y + h(run) + 0.16], R = new Rail(new THREE.Vector3(...(k.W(...A) as C3)), new THREE.Vector3(...(k.W(...B) as C3)), 'conveyor'); R.lift = 6; f.world.addRail(R); for (const [d0, d1, c] of [[0.18, 0, YELL], [0, -0.22, POST]] as [number, number, C3][]) k.quad([k.W(a0, o, y + h(0) + d1), k.W(s, o, y + h(run) + d1), k.W(s, o, y + h(run) + d0), k.W(a0, o, y + h(0) + d0)], c); for (let i = 1; i < 5; i++) { const p = (run * i) / 5; k.box(a0 + p, o, 0.06, 0.05, y, y + h(p) - 0.2, C.rib); } }
        for (let i = 1; i < 4; i++) { const p = run * (0.18 + i * 0.2); k.box(a0 + p, v + (i % 2 ? 0.2 : -0.22), 0.26, 0.26, y + h(p), y + h(p) + 0.42, KRAFT[i % 3]); }
      }
      for (let i = 1; i < m; i += 2) if (dice(i, r, 7) < 0.6) { const g = dice(r, i) < 0.5 ? -1 : 1; k.who(dice(i, r) < 0.5 ? 'vendor' : 'gazer', s + (i + 0.5) * bay, v + g * (HV + 0.75), y, 0, -g, { v: i % 2, p: 0.8, carry: 'parcel', look: 'apron' }); }
      k.can(e - 0.9, v, y + RH + 1.1);
    };
    for (let u = u0; u <= u1 + 0.01; u += 0.45) { const ok = t.open(u, v, 4.4) && t.open(u, v - 1.7, 3.6) && t.open(u, v + 1.7, 3.6) && u < u1 - 0.2; if (ok && isNaN(from)) from = u; if (!isNaN(from) && (!ok || u - from > 21)) { row(from, u); from = ok ? u + 3.4 : NaN; } }
  }
  // the packing line along the far wall: a belt at bench height, a lamp to every place
  { const u = L - 2.1, hv = W - 2.4; if (hv > 2) { k.box(u, 0, 0.5, hv, y + 0.62, y + 0.82, C.rib); k.box(u, 0, 0.44, hv - 0.05, y + 0.82, y + 0.85, DARKS); for (let v = -hv + 0.5; v < hv; v += 1.6) k.box(u, v, 0.42, 0.06, y, y + 0.62, POST); stand(f, k, u, 0, 0.5, hv, 0.86, 'packing line', 'long'); for (let v = -hv + 0.9, i = 0; v < hv - 0.5; v += 1.7, i++) { k.box(u, v, 0.28, 0.34, y + 0.85, y + 1.15 + dice(i, 8) * 0.25, i % 3 ? KRAFT[i % 3] : GOODS[i % 5]); if (i % 2 === 0) k.who('clerk', u + 0.95, v, y, -1, 0, { v: i % 3, look: 'apron' }); else if (dice(i, 9) < 0.7) k.who('vendor', u - 0.95, v, y, 1, 0, { v: 1, p: 0.8, carry: 'parcel', look: 'apron' }); } } }
  // roller doors with their numbers, on whatever wall is clear
  f.walls.forEach((w, i) => { if (i === t.side) return; for (const [a, b] of w.spans) for (let s = a + 2.4, q = 0; s < b - 1.9; s += 4.4, q++) { const D = 1.45, h = 3; strip(k, w, s - D - 0.14, s + D + 0.14, y, y + h + 0.14, 0.04, YELL); for (let z = 0; z < 7; z++) strip(k, w, s - D, s + D, y + 0.03 + (z * h) / 7, y + ((z + 1) * h) / 7 - 0.03, 0.06, z % 2 ? C.trim : C.dado); strip(k, w, s - 0.4, s + 0.4, y + 1.7, y + 2.4, 0.075, DARKS); for (let z = 0; z <= (q + i) % 3; z++) strip(k, w, s - 0.24 + z * 0.18, s - 0.14 + z * 0.18, y + 1.82, y + 2.28, 0.09, YELL); strip(k, w, s - 0.22, s + 0.22, y + h + 0.3, y + h + 0.44, 0.1, q % 2 ? NEON[3] : NEON[5]); } });
  // forklifts, and pallets to hop up on, wherever there's room by the way in
  let parked = 0; for (const [u, v, a] of [[-L + 1.9, -W + 2.6, 0.5], [-L + 2, W - 2.6, -0.4], [L - 4.4, -W + 1.7, 1.57], [L - 4.4, W - 1.7, 1.57], [-L + 1.9, 0, 0.2]] as C3[]) {
    if (parked > 3 || !t.open(u, v, 4.6)) continue; parked++; const co = Math.cos(a), si = Math.sin(a), B = (x: number, z: number, hu: number, hv: number, h0: number, h1: number, c: C3) => k.box(u + x * co - z * si, v + x * si + z * co, hu, hv, y + h0, y + h1, c, a);
    if (parked % 2) { B(-0.2, 0, 0.75, 0.48, 0.18, 0.85, POST); B(-0.75, 0, 0.25, 0.46, 0.85, 1.15, DARKS); for (const g of [-1, 1]) { B(0.62, g * 0.32, 0.05, 0.05, 0.1, 2.35, C.rib); B(1.15, g * 0.24, 0.5, 0.06, 0.1, 0.16, C.trim); B(-0.65, g * 0.42, 0.04, 0.04, 1, 2.05, DARKS); B(0.35, g * 0.42, 0.04, 0.04, 0.8, 2.05, DARKS); for (const x of [-0.7, 0.35]) B(x, g * 0.5, 0.22, 0.07, 0, 0.42, DARKS); } B(-0.15, 0, 0.62, 0.5, 2.05, 2.13, YELL); B(1.15, 0, 0.45, 0.45, 0.17, 0.95, KRAFT[0]); stand(f, k, u, v, 0.95, 0.52, 2.13, 'forklift', 'long', y, a); }
    else { B(0, 0, 0.62, 0.62, 0, 0.14, KRAFT[1]); B(0, 0, 0.56, 0.56, 0.14, 0.86, KRAFT[2]); B(0.1, 0.05, 0.4, 0.4, 0.86, 1.3, GOODS[parked % 5]); stand(f, k, u, v, 0.6, 0.6, 0.9, 'pallet', 'all', y, a); }
  }
  // little robots, each on its line with a light on
  for (let i = 0; i < 5; i++) { const u = -L + 4 + i * ((2 * L - 9) / 4), v = -W + 1.6 + (i % (n + 1)) * gap; if (!t.open(u, v, 4)) continue; k.drum(u, v, 0.42, 0.42, y + 0.05, y + 0.26, C.trim, 12); k.drum(u, v, 0.3, 0.3, y + 0.26, y + 0.3, NEON[i % 2 ? 1 : 3], 12); k.box(u, v, 0.27, 0.27, y + 0.3, y + 0.75, KRAFT[i % 3]); stand(f, k, u, v, 0.34, 0.34, 0.75, 'robot'); }
  for (let i = 0; i < 5; i++) k.sights.push(k.stop(-L + 2.2 + (i * (2 * L - 7.4)) / 4, (i % 2 ? 1 : -1) * (W - 1), 5, 0, i % 2 ? -1 : 1));
  k.can(-L + 1.3, W - 1.2, y + 1.7); k.can(L - 3.4, 0, y + 1.7);
  return { covered: [0, 1, 2, 3] };
}

// --- a library: shelves of coloured spines, long tables with lamps, and a globe
function library(f: Fill, C: Palette): Filled {
  const { k, y, ys, ceil, lo, hi } = f, { hl, hw } = f.p.hall!, t = turn(f, 3), mid = (lo + hi) / 2, spine = ['#c2473a', '#2f6a5a', '#e0a83a', '#3a5aa0', '#7a4a8a', '#e8dcc0', '#c8743c', '#4a8a9a'].map(hex), wood = C.bench, H = 2.3;
  /** books along a shelf front: from a to b by way of P(s, h) */
  const books = (a: number, b: number, P: (s: number, h: number) => number[], h0: number, rows: number, id: number) => { for (let r = 0; r < rows; r++) { let s = a + 0.05; const h = h0 + r * 0.44; for (let i = 0; s < b - 0.12; i++) { const w = Math.min(b - 0.05 - s, 0.09 + dice(i, r, id) * 0.13), z = dice(i, r, id + 7); if (z > 0.09) { const q = 0.27 + z * 0.09; k.quad([P(s, h), P(s + w - 0.012, h), P(s + w - 0.012, h + q), P(s, h + q)], spine[Math.floor(dice(i >> (i % 3 ? 0 : 1), id, r) * 8)], [0.85, 0.85, 1.05, 1.05]); } s += w; } } };
  // cases standing out from the walls, with a bay to browse in between each pair
  const half = (hi - lo) / 2, deep = Math.max(1.3, Math.min(2.4, half - 3.1)); let id = 3;
  for (const g of [-1, 1]) { const edge = g > 0 ? hi : lo, wallFree = Math.abs(edge) > hw - 0.1; for (let u = -hl + 2.2, i = 0; u < hl - 1.8; u += 2.9, i++) {
    const v = edge - g * (deep / 2 + (wallFree ? 0.3 : 0.9)); if (!t.open(u, edge, 4.6) || !t.open(u, v - g * deep * 0.5, 4.2) || (wallFree && i % 5 === 2)) continue;
    k.box(u, v, 0.32, deep / 2, y, y + H, wood); k.box(u, v, 0.37, deep / 2 + 0.05, y + H, y + H + 0.08, C.trim); k.box(u, v, 0.35, deep / 2 + 0.03, y, y + 0.14, C.edge); for (const s of [-1, 1]) { k.quad([k.W(u + s * 0.325, v - deep / 2 + 0.06, y + 0.2), k.W(u + s * 0.325, v + deep / 2 - 0.06, y + 0.2), k.W(u + s * 0.325, v + deep / 2 - 0.06, y + H - 0.06), k.W(u + s * 0.325, v - deep / 2 + 0.06, y + H - 0.06)], C.edge, 0.7); books(-deep / 2 + 0.06, deep / 2 - 0.06, (q, h) => k.W(u + s * 0.335, v + q, y + h), 0.24, 5, id++); }
    { const e = v - g * (deep / 2 + 0.055); k.quad([k.W(u - 0.2, e, y + 1.35), k.W(u + 0.2, e, y + 1.35), k.W(u + 0.2, e, y + 1.7), k.W(u - 0.2, e, y + 1.7)], C.accent); }
    stand(f, k, u, v, 0.35, deep / 2, H + 0.08, 'bookcase', 'long'); if (u + 1.45 < hl - 1) { if (dice(i, g + 2) < 0.75) k.who('browser', u + 0.95, v, y, -1, 0, { p: 0.8, carry: 'none' }); if (dice(i, g + 4) < 0.45) k.who('gazer', u + 1.9, v - g * 0.4, y, 1, 0, { p: 0.6 }); }
  } }
  // reading tables down the middle, a green-shaded lamp to each pair
  const tb: number[] = []; for (let u = -hl + 5.2; u < hl - 5; u += 5) if ([-1.9, 0, 1.9].every((d) => t.open(u + d, mid, 4.4))) tb.push(u); const desk = tb.length > 1 ? Math.floor(tb.length / 2) : -1;
  tb.forEach((u, i) => {
    if (i === desk) { // the desk in the round, with somebody who knows where everything is, and a globe on a stand
      k.drum(u, mid, 1.45, 1.45, y, y + 0.98, wood, 14, false); k.drum(u, mid, 1.55, 1.55, y + 0.98, y + 1.06, C.trim, 14); stand(f, k, u, mid, 1.3, 1.3, 1.06, 'desk', 'all'); k.drum(u, mid, 0.1, 0.1, y + 1.06, y + 1.5, hex('#e8b830'), 8); for (let q = 0; q < 6; q++) { const a = -Math.PI / 2 + (Math.PI * q) / 6, b = a + Math.PI / 6; k.drum(u, mid, Math.cos(a) * 0.72, Math.cos(b) * 0.72, y + 2.2 + Math.sin(a) * 0.72, y + 2.2 + Math.sin(b) * 0.72, q === 2 || q === 3 ? hex('#4a9ad0') : q % 2 ? hex('#3f8ac8') : hex('#5aa6d8'), 14, false); }
      for (let q = 0; q < 7; q++) { const a = q * 0.9, h = [0.25, -0.1, 0.3, 0.05, -0.25, 0.2, -0.05][q], R = Math.sqrt(0.765 * 0.765 - h * h), d = 0.36 + dice(q, 1) * 0.16; k.quad([k.W(u + Math.cos(a - d) * R, mid + Math.sin(a - d) * R, y + 2.2 + h - 0.16), k.W(u + Math.cos(a + d) * R, mid + Math.sin(a + d) * R, y + 2.2 + h - 0.1), k.W(u + Math.cos(a + d * 0.6) * R, mid + Math.sin(a + d * 0.6) * R, y + 2.2 + h + 0.2), k.W(u + Math.cos(a - d) * R, mid + Math.sin(a - d) * R, y + 2.2 + h + 0.13)], hex('#7ac07a')); }
      for (const g of [-1, 1]) for (let q = 0; q < 2; q++) k.who('queuer', u + g * (2.05 + q * 0.8), mid + (q - 0.5) * 0.5, y, -g, 0, { p: 0.7, carry: q ? 'parcel' : 'none' }); k.sights.push(k.stop(u - 0.4, mid + 2.2, 5, 0, -1), k.stop(u + 0.4, mid - 2.2, 5, 0, 1)); return;
    }
    k.box(u, mid, 1.9, 0.55, y + 0.7, y + 0.78, wood); k.box(u, mid, 1.82, 0.47, y + 0.78, y + 0.785, C.dado); for (const a of [-1.6, 1.6]) k.box(u + a, mid, 0.09, 0.45, y, y + 0.7, C.edge); stand(f, k, u, mid, 1.9, 0.55, 0.79, 'reading table', 'long');
    for (const a of [-0.95, 0.95]) { k.box(u + a, mid, 0.02, 0.02, y + 0.78, y + 1.2, hex('#e8b830')); k.drum(u + a, mid, 0.26, 0.12, y + 1.18, y + 1.32, hex('#2f9a6a'), 8); patch(k, u + a - 0.4, u + a + 0.4, mid - 0.4, mid + 0.4, y + 0.79, C.glow); }
    for (const g of [-1, 1]) for (let q = 0; q < 4; q++) { const a = u - 1.42 + q * 0.95, v = mid + g * 0.92; k.box(a, v, 0.2, 0.19, y + 0.38, y + 0.44, C.accent); k.box(a, v + g * 0.19, 0.2, 0.025, y + 0.44, y + 0.88, wood); for (const b of [-0.16, 0.16]) k.box(a + b, v, 0.02, 0.17, y, y + 0.38, C.edge); stand(f, k, a, v, 0.2, 0.2, 0.46, 'chair'); if (dice(q, i, g + 2) < 0.72) { k.who('diner', a, v, y, 0, -g, { v: 1, p: 0.85 }); k.quad([k.W(a - 0.16, mid + g * 0.34, y + 0.8), k.W(a, mid + g * 0.34, y + 0.82), k.W(a, mid + g * 0.12, y + 0.82), k.W(a - 0.16, mid + g * 0.12, y + 0.8)], WHITE); k.quad([k.W(a, mid + g * 0.34, y + 0.82), k.W(a + 0.16, mid + g * 0.34, y + 0.8), k.W(a + 0.16, mid + g * 0.12, y + 0.8), k.W(a, mid + g * 0.12, y + 0.82)], WHITE, 0.9); } }
  });
  // more books behind the balcony's rail
  if (k.balcony >= 0) { const g = k.balcony ? 1 : -1, h = y + 3.4; for (let u = -hl + 9.6, i = 0; u < hl - 2; u += 2.2, i++) if (i % 4 !== 1 && ys - h > 2.2) { k.box(u, g * (hw - 0.24), 0.98, 0.2, h, h + 2, wood); books(u - 0.92, u + 0.92, (q, z) => k.W(q, g * (hw - 0.45), h + z), 0.12, 4, 40 + i); stand(f, k, u, g * (hw - 0.24), 0.98, 0.2, 2, 'bookcase', '', h); } }
  // rings of lamps over the tables
  for (let i = 0, n = Math.max(1, Math.round(hl / 5)); i < n; i++) { const u = -hl + (2 * hl * (i + 0.5)) / n, h = Math.min(ys - 0.6, y + 5.4), R = 0.95, N = 14; k.box(u, mid, 0.02, 0.02, h + 0.1, ceil - 0.2, hex('#e8b830')); for (let q = 0; q < N; q++) { const a = (q / N) * 6.2832, b = ((q + 1) / N) * 6.2832, P = (z: number, r: number, d: number) => k.W(u + Math.cos(z) * r, mid + Math.sin(z) * r, h + d); k.quad([P(a, R, -0.07), P(b, R, -0.07), P(b, R, 0.07), P(a, R, 0.07)], C.glow); k.quad([P(a, R + 0.02, 0.07), P(b, R + 0.02, 0.07), P(b, R - 0.12, 0.09), P(a, R - 0.12, 0.09)], hex('#e8b830')); if (q % 5 === 0) k.quad([P(a, R, 0.08), P(a + 0.03, R, 0.08), k.W(u, mid, h + 0.9), k.W(u, mid, h + 0.9)], hex('#e8b830')); } }
  k.can(hl - 1.3, mid, y + 1.7); k.can(-hl + 1.3, mid + 1, y + 1.7);
  return { covered: [] };
}

// ---------------------------------------------------------------------------------------------
// the film
// ---------------------------------------------------------------------------------------------

/** the one film they all show: somebody skating home across a city at sundown, from the leader to the end */
export class Film {
  readonly tex: THREE.CanvasTexture;
  private g: CanvasRenderingContext2D;
  private last = -1;
  constructor() { const c = document.createElement('canvas'); c.width = 184; c.height = 80; this.g = c.getContext('2d')!; this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.draw(0); }
  /** (a dozen frames a second is plenty: it's a film) */
  play(t: number) { const n = Math.floor(t * 12); if (n === this.last) return; this.last = n; this.draw((n / 12) % 46); this.tex.needsUpdate = true; }
  private draw(t: number) {
    const g = this.g, W = 184, H = 80, box = (c: string, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
    if (t < 3) { // three, two, one
      box('#e8e0cc', 0, 0, W, H); g.strokeStyle = '#3a3440'; g.lineWidth = 1.5; for (const r of [32, 27]) { g.beginPath(); g.arc(W / 2, H / 2, r, 0, 7); g.stroke(); } g.fillStyle = 'rgba(58,52,64,.3)'; g.beginPath(); g.moveTo(W / 2, H / 2); g.arc(W / 2, H / 2, 70, -1.57, -1.57 + (t % 1) * 6.28); g.fill(); g.fillStyle = '#3a3440'; g.font = '700 42px "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(3 - Math.floor(t)), W / 2, H / 2 + 2); return;
    }
    t -= 3; const s = Math.min(1, t / 36), sky = g.createLinearGradient(0, 0, 0, 62), mixc = (a: number[], b: number[]) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * s)).join()})`;
    stepped(sky, mixc([70, 160, 230], [40, 24, 90]), mixc([255, 226, 160], [255, 110, 110]), 6); g.fillStyle = sky; g.fillRect(0, 0, W, H);
    g.fillStyle = '#fff2b0'; g.beginPath(); g.arc(128, 14 + s * 44, 11, 0, 7); g.fill();
    for (const [v, base, c, n] of [[5, 58, mixc([140, 170, 220], [120, 60, 130]), 9], [13, 63, mixc([90, 110, 190], [70, 34, 100]), 7]] as [number, number, string, number][]) for (let i = 0; i < n + 2; i++) { const q = Math.floor((t * v) / (W / n)), x = i * (W / n) - ((t * v) % (W / n)), h = 14 + (((i + q) * 7919) % 23); box(c, x, base - h, W / n - 2, h + 12); if (v > 10) for (let k = 0; k < 4; k++) if (((i + q) * 31 + k * 17) % 5 < 2) box('#ffd86a', x + 4 + (k % 2) * 8, base - h + 5 + (k >> 1) * 7, 4, 3); }
    box(mixc([110, 90, 150], [44, 26, 74]), 0, 66, W, 14); for (let i = 0; i < 9; i++) box('#ffe9b0', i * 24 - ((t * 60) % 24), 72, 12, 1.6);
    // whoever it is: strides, and now and then a jump over something
    const c = (t % 6) - 4.2, up = c > 0 && c < 1 ? Math.sin(c * Math.PI) * 17 : 0, a = Math.sin(t * 7) * (up ? 0.15 : 0.6), x = 62, y = 64 - up; if (t % 6 > 3.2 && t % 6 < 6) box('#ff5c8a', 62 + 60 * (4.7 - (t % 6)) - 7, 58, 14, 8);
    g.strokeStyle = '#1c1030'; g.lineCap = 'round'; const ln = (w: number, ...p: number[]) => { g.lineWidth = w; g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.stroke(); };
    ln(4, x, y - 14, x + a * 8 + 2, y - 7, x + a * 13, y - 1); ln(4, x, y - 14, x - a * 8 + 3, y - 7, x - a * 13, y - 1); ln(6, x, y - 14, x + 4, y - 25); ln(3, x + 4, y - 23, x - a * 12 + 3, y - 16); ln(3, x + 4, y - 23, x + a * 12 + 5, y - 17); g.fillStyle = '#1c1030'; g.beginPath(); g.arc(x + 6, y - 30, 4, 0, 7); g.fill(); ln(2, x + 3, y - 28, x - 6 - a * 2, y - 27 + a * 2); for (const q of [-1, 1]) box('#ffd23a', x + q * a * 13 - 4, y - 0.5, 9, 1.6);
    if (t > 37) { const e = Math.min(1, (t - 37) / 2); g.fillStyle = `rgba(20,10,36,${e * 0.85})`; g.fillRect(0, 0, W, H); g.fillStyle = `rgba(255,240,208,${e})`; g.font = 'italic 700 24px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('The End', W / 2, H / 2); }
  }
}
