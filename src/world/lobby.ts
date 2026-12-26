import * as THREE from 'three';
import type { MapData, Building } from '../geo/mapdata';
import { World, PolySurface, Oriented, Rail, type Surface } from './collision';
import { pointInRing, ringCentroid, bounds, type Pts } from '../geo/geom';
import { clamp, mulberry32 } from '../core/math';
import { weld } from '../render/soup';
import { keepAlive } from '../render/dispose';
import type { Actor, Session } from '../game/session';
import { shellOf } from './mall';
import { Kit, boxIn, waysOut, roomPolys, passages, wallRide, inside, hex, bench, tub, lit, LOOKS, type RoomPlan, type RoomCtx, type Room, type Own, type Other, type Street, type Stop, type Palette, type C3, type V2 } from './interiors';

// Skyscraper lobbies: a few of the tallest buildings have a way in off the street, and in the lobby
// a lift that goes all the way up. The car is glass, and where the wall is straight enough it runs up
// just inside the facade, so the city drops away in front of you; you come out of a little lift house
// on the roof. Up the outside there's a dark glass strip with the car's light in it, which is how you
// tell these buildings from down the street.

/** half the car's width and depth, half the doorway's width and its height, and how thick the wall is it's in */
const HALF = 2.35, DOOR = 1.5, DOOR_H = 3, WALL = 0.45;
/** the lift house on the roof: how high, and how thick its walls are */
const HOUSE = 3.9, SKIN = 0.25;
/** the way in off the street */
const DW = 2.2, IN_H = 3.8;
/** a building this high is a skyscraper, for our purposes */
const TALL = 60;
/** roughly one storey */
const STOREY = 4;

/** the lift, in the lobby's own frame (u along the wall it's in, v towards it and on through) */
export interface LiftPlan { u: number; v0: number; v1: number; view: boolean; /** what's put on the roof: circles, for whatever comes later to keep out of */ items?: number[] }

// ---------------------------------------------------------------------------------------------
// planning
// ---------------------------------------------------------------------------------------------

/** how many a square gets: one if it has a skyscraper at all, four at the most */
const lobbiesFor = (towers: number) => (towers ? Math.min(4, Math.ceil(Math.sqrt(towers) / 2.4)) : 0);

/**
 * The tallest tower with room for one gets a lobby, and then a few more, drawn by lot with the odds
 * rising steeply with height. After every other room is chosen, so none of those move for it.
 */
export function* planLobbies(md: MapData, world: World, other: Other, street: Street, taken: Map<Building, unknown>, out: Map<Building, RoomPlan>): Generator<void> {
  const towers = md.buildings.filter((b) => b.height >= TALL && b.area >= 420 && b.minHeight <= 0.5 && !b.solid && !b.landmark && !b.arena && b.kind !== 'roof' && !b.use && (!b.roofShape || b.roofShape === 'flat')
    && !/^(church|cathedral|chapel|mosque|temple|shrine|tower|water_tower|chimney|silo|parking|garages|prison|hospital)$/.test(b.kind) && !/tower of|observator|telescope|chimney|cooling/i.test(b.name ?? '')
    && !taken.has(b) && !out.has(b));
  const want = lobbiesFor(towers.length), top = Math.max(0, ...towers.map((b) => b.height));
  if (!want) return;
  const seed = (b: Building) => { const [x, z] = ringCentroid(b.outer); return mulberry32((Math.floor(x * 3) * 73856093) ^ (Math.floor(z * 3) * 19349663))(); };
  // (the first of these is the tallest; the rest as the lots fall)
  const tallest = towers.slice().sort((a, b) => b.height - a.height), lots = towers.map((b) => ({ b, k: -Math.log(1 - seed(b)) / (b.height / top) ** 6 })).sort((a, b) => a.k - b.k).map((q) => q.b);
  const tried = new Set<Building>(), at: V2[] = [];
  const add = function* (list: Building[], n: number, gap: number, most: number) {
    for (const b of list) {
      if (at.length >= n || !most) return;
      const [x, z] = ringCentroid(b.outer);
      if (tried.has(b) || at.some(([u, w]) => Math.hypot(u - x, w - z) < gap)) continue;
      yield; most--;
      const p = planLobby(b, world, other, street, md);
      tried.add(b);
      if (p) { p.tint = at.length % TINTS.length; out.set(b, p); at.push([x, z]); }
    }
  };
  yield* add(tallest, 1, 0, 60);
  // (and not in what only counts as tall somewhere lower)
  const first = [...tried].find((b) => out.has(b));
  if (!first) return;
  for (let i = lots.length - 1; i >= 0; i--) if (lots[i].height < first.height * 0.4) lots.splice(i, 1);
  yield* add(lots, want, 220, 60); yield* add(lots, want, 110, 60);
}

function planLobby(b: Building, world: World, other: Other, street: Street, md: MapData): RoomPlan | null {
  const MU = 26, MV = 17, box = boxIn(b, other, MU + 6, MU + 6, 11);
  if (!box) return null;
  const lim = md.half - 6;
  let best: { s: number; p: RoomPlan } | null = null;
  // the lift goes in one of the four sides
  for (let side = 0; side < 4; side++) {
    // that side's own frame: v runs out through it
    const turn = [0, Math.PI / 2, Math.PI, -Math.PI / 2][side], ang = box.ang + turn, ca = Math.cos(ang), sa = Math.sin(ang);
    const [cu, cv] = [(box.u0 + box.u1) / 2, (box.v0 + box.v1) / 2], [bx, bz] = box.W(cu, cv), hu = (side % 2 ? box.v1 - box.v0 : box.u1 - box.u0) / 2, hv = (side % 2 ? box.u1 - box.u0 : box.v1 - box.v0) / 2;
    const W = (u: number, v: number): V2 => [bx + u * ca - v * sa, bz + u * sa + v * ca];
    for (const f of [0, 0.4, -0.4, 0.75, -0.75]) {
      const lu = f * (hu - HALF - 0.8);
      if (hu < HALF + 0.8) break;
      // out through the wall from here, if it's square to us, it runs up behind the glass; if not, up the inside
      const edge = facadeAt(b, W, lu, hv);
      for (const view of edge === null ? [false] : [true, false]) {
        const v1 = view ? edge! - 0.02 : hv, v0 = v1 - HALF * 2, wall = Math.min(hv, v0 - WALL);
        if (v0 - wall > 7) continue;
        // the lobby in front of it
        const dv = Math.min(MV, wall + hv), du = Math.min(MU, hu * 2);
        if (dv < 8 || du < 10.5) continue;
        const mu = clamp(lu, -hu + du / 2, hu - du / 2), mv = wall - dv / 2;
        // clear all the way up, and open roof to come out on
        const free = (u: number, v: number, m = 0) => { const [x, z] = W(u, v); return inside(b, x, z) && !other(x, z, b, Infinity) && Math.abs(x) < lim && Math.abs(z) < lim && m === 0; };
        let ok = true;
        for (const u of [-HALF - 0.35, 0, HALF + 0.35]) for (const v of [v0 - 0.4, (v0 + v1) / 2, v1 - (view ? 0.25 : -0.4)]) ok &&= free(lu + u, v);
        for (const o of [1.2, 2.6, 4.2, 6]) for (const u of [-1.3, 1.3]) ok &&= free(lu + u, v0 - o);
        for (let v = wall; v < v0; v += 1) for (const u of [-DOOR - 0.4, DOOR + 0.4]) ok &&= free(lu + u, v);
        if (!ok) continue;
        const [hx, hz] = W(mu, mv), found = waysOut(b, world, other, street, hx, hz, ang, du / 2, dv / 2, DW, 30, IN_H).filter((q) => q.side !== 2);
        for (let k = Math.min(3, found.length); k >= 1; k--) {
          const set = found.slice(0, k), y = set.reduce((t, q) => t + q.d.y, 0) / k;
          if (set.some((q) => Math.abs(q.d.y - y) > 0.12 + q.d.len * 0.11)) continue;
          const s = Math.min(k, 2) * 9 + set.reduce((t, q) => t + q.s, 0) / k + (view ? 14 + 22 * openView(W(lu, v1), [-sa, ca], b, other) : 0) + Math.min(du * dv, 330) / 30 - Math.abs(f) * 2 - (v0 - wall) * 0.6;
          if (!best || s > best.s) best = { s, p: { b, kind: 'lobby', look: 'lobby', name: b.name ?? '', doors: set.map((q) => q.d), hall: { cx: hx, cz: hz, ang, hl: du / 2, hw: dv / 2 }, hw: DW, floor: y, clear: 7.2, need: 30, lift: { u: lu - mu, v0: v0 - mv, v1: v1 - mv, view } } };
          break;
        }
      }
    }
  }
  return best?.p ?? null;
}

/** how far out the outside wall is, straight ahead of (u, v), where it's flat and square on for the width of the lift; null where it isn't */
function facadeAt(b: Building, W: (u: number, v: number) => V2, u: number, v: number): number | null {
  const O = b.outer, n = O.length / 2, [ox, oz] = W(u, v - 1), [px, pz] = W(u, v), dx = px - ox, dz = pz - oz;
  let near = Infinity, far = -Infinity;
  for (const l of [-HALF - 0.6, -HALF * 0.5, 0, HALF * 0.5, HALF + 0.6]) {
    const x = ox + dz * l, z = oz - dx * l; let t0 = Infinity;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ax = O[i * 2], az = O[i * 2 + 1], ex = O[j * 2] - ax, ez = O[j * 2 + 1] - az, den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((ax - x) * ez - (az - z) * ex) / den, s = ((ax - x) * dz - (az - z) * dx) / den;
      if (t > 0 && s >= 0 && s <= 1) t0 = Math.min(t0, t);
    }
    near = Math.min(near, t0); far = Math.max(far, t0);
  }
  return far - near < 0.35 && far < 12 ? v - 1 + near : null;
}

/** how much there is to see from halfway up: 1 with nothing in the way, 0 with a wall across the street */
function openView([x, z]: V2, [dx, dz]: V2, b: Building, other: Other) {
  let open = 0, n = 0;
  for (const a of [-0.7, -0.35, 0, 0.35, 0.7]) {
    const c = Math.cos(a), s = Math.sin(a), ex = dx * c - dz * s, ez = dx * s + dz * c; n++;
    let d = 2; while (d < 90 && !other(x + ex * d, z + ez * d, b, Infinity)) d += 4;
    if (d <= 2 && a === 0) return -2;
    open += Math.min(1, d / 90);
  }
  return open / n;
}

// ---------------------------------------------------------------------------------------------
// shapes
// ---------------------------------------------------------------------------------------------

const quadOf = (p: RoomPlan, u0: number, u1: number, v0: number, v1: number): Pts => {
  const { cx, cz, ang } = p.hall!, c = Math.cos(ang), s = Math.sin(ang), W = (u: number, v: number) => [cx + u * c - v * s, cz + u * s + v * c];
  return [...W(u0, v0), ...W(u1, v0), ...W(u1, v1), ...W(u0, v1)];
};
/** the doorway to the lift, through the wall, and the shaft */
export const liftPolys = (p: RoomPlan): Pts[] => { const l = p.lift!; return [quadOf(p, l.u - DOOR, l.u + DOOR, p.hall!.hw - 0.05, l.v0 + 0.05), quadOf(p, l.u - HALF, l.u + HALF, l.v0, l.v1)]; };
/** the hole in the roof as it's drawn (short of the edge, where there's one) */
export const lobbyHole = (p: RoomPlan): Pts => { const l = p.lift!; return quadOf(p, l.u - HALF, l.u + HALF, l.v0, l.v1 - (l.view ? 0.14 : 0)); };
/** what's on the roof: circles nothing else is put in */
export function lobbyItems(p: RoomPlan): number[] {
  const l = p.lift!, a = quadOf(p, l.u, l.u, (l.v0 + l.v1) / 2, l.v0 - 3.5), pad = helipad(p);
  return [a[0], a[1], HALF * 1.45 + 0.6, a[4], a[5], 2, ...(pad ? [pad[0], pad[1], pad[2]] : []), ...(l.items ?? [])];
}

/** room on the roof for a helipad: its middle and how far across, the biggest circle clear of the lift house and the edges */
function helipad(p: RoomPlan): [number, number, number] | null {
  const q = bounds(p.b.outer), l = p.lift!, h = quadOf(p, l.u, l.u, l.v0, l.v0 - 3), rings = [p.b.outer, ...p.b.holes];
  let best: [number, number, number] | null = null;
  const st = Math.max(1.5, Math.sqrt((q.maxX - q.minX) * (q.maxZ - q.minZ)) / 24);
  for (let x = q.minX + st; x < q.maxX; x += st) for (let z = q.minZ + st; z < q.maxZ; z += st) {
    if (!inside(p.b, x, z)) continue;
    let r = Math.min(8, Math.hypot(x - h[0], z - h[1]) - 4, Math.hypot(x - h[4], z - h[5]) - 3.5);
    for (const R of rings) for (let i = 0, n = R.length; i < n && r > 4; i += 2) {
      const ax = R[i], az = R[i + 1], ex = R[(i + 2) % n] - ax, ez = R[(i + 3) % n] - az, t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1), 0, 1);
      r = Math.min(r, Math.hypot(ax + ex * t - x, az + ez * t - z) - 1.6);
    }
    if (r > 4.2 && (!best || r > best[2] + 0.3)) best = [x, z, r];
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// building
// ---------------------------------------------------------------------------------------------

/** each lobby its own colouring: ice, brass, coral */
const TINTS: Partial<Record<keyof Palette, string>>[] = [
  {},
  { floorA: '#f3e6c8', floorB: '#dcc390', edge: '#1f4a4a', dado: '#1f5a5a', wall: '#ecd3a0', ceil: '#1f6660', rib: '#c8963a', accent: '#ffb52e', glow: '#fff2c0', bench: '#1f6a62' },
  { floorA: '#f6dfe2', floorB: '#e0b4c0', edge: '#4a2450', dado: '#6a3468', wall: '#f2b3b4', ceil: '#6a3070', rib: '#a85a88', accent: '#ff5c8a', glow: '#ffe8f0', bench: '#c23f6e' },
  { floorA: '#e6efd2', floorB: '#b9d2a2', edge: '#24443a', dado: '#2f6a50', wall: '#bcdcae', ceil: '#2a5c48', rib: '#5a8a6a', accent: '#7ae04a', glow: '#f0ffd8', bench: '#8a5a38' },
];
export const paletteOf = (p: RoomPlan): Palette => ({ ...LOOKS.lobby, ...Object.fromEntries(Object.entries(TINTS[p.tint ?? 0]).map(([k, v]) => [k, hex(v)])) });

/** a lift as it's built: where it is, how far it goes, and what moves */
export interface Lift {
  /** the shaft's middle, and its frame (v out through the back, away from both doors) */
  x: number; z: number; ang: number;
  y0: number; y1: number;
  /** the doorstep in the lobby and on the roof */
  foot: V2; out: V2;
  y: number; vy: number; goal: number; vmax: number;
  /** how far open the doors are at the bottom and at the top, 0 to 1 */
  open: [number, number];
  /** how long you've been in it, and whether it'll take you when it's ready (it's one ride a visit) */
  t: number; armed: boolean; ride: boolean;
  floor: Oriented; gates: [Oriented, Oriented];
  car: THREE.Group; leaves: THREE.Mesh[]; shaft: THREE.Object3D; lamp: THREE.Mesh | null; dial: { g: CanvasRenderingContext2D; tex: THREE.CanvasTexture; said: string };
  room: Room;
}

export interface LobbyBuild { room: Room; near: Kit; far: Kit; roof: Kit; glow: Kit; strip: Kit; lift: Lift; signs: THREE.Mesh[]; pane: Kit; shaft: Kit }

export function buildLobby(p: RoomPlan, ctx: RoomCtx, own: Own): LobbyBuild {
  const { world, top } = ctx, { cx, cz, ang, hl, hw } = p.hall!, L = p.lift!, C = paletteOf(p), y = p.floor, ceil = Math.min(y + p.clear, top - 0.9), polys = roomPolys(p), bb = bounds(polys.flat());
  const k = new Kit(cx, cz, ang), far = new Kit(cx, cz, ang), roof = new Kit(cx, cz, ang), glow = new Kit(cx, cz, ang), strip = new Kit(cx, cz, ang), pane = new Kit(cx, cz, ang), sh = new Kit(cx, cz, ang), rnd = mulberry32(((cx * 73856093) ^ (cz * 19349663)) >>> 0);
  const box = { minX: bb.minX, maxX: bb.maxX, minZ: bb.minZ, maxZ: bb.maxZ }, vm = (L.v0 + L.v1) / 2, lu = L.u, ink = hex('#241c44'), steel = hex('#cdd3ea'), dark = hex('#4a4878');
  for (const d of p.doors) d.top = Math.min(d.top, ceil - 0.6);
  const V3 = (u: number, v: number, yy: number) => new THREE.Vector3(...(k.W(u, v, yy) as C3));
  const block = (u: number, v: number, a: number, b: number, base: number, h: number, name: string) => { const [x, , z] = k.W(u, v, 0); return new Oriented(x, z, ang, base, -a, a, -b, b, () => h, name); };

  // ---- what's solid
  shellOf(p, ctx, own, polys, [], ceil);
  // the doorway to the lift has a lintel, and the wall over it is solid from the shaft's side too
  { const s = own(new PolySurface(polys[polys.length - 2], [], top, 'roof', true, top - y - DOOR_H)) as PolySurface & { from?: number }; s.from = y + DOOR_H - 0.3; }
  // the glass, from the lobby floor to over the roof, where there's only the street behind it
  if (L.view) own(block(lu, L.v1 - 0.12, HALF, 0.12, y, top + HOUSE - y, 'lift glass'));
  else own(block(lu, L.v1 + SKIN / 2, HALF + SKIN, SKIN / 2, top, HOUSE, 'lift house'));
  for (const g of [-1, 1]) {
    own(block(lu + g * (HALF + SKIN / 2), vm, SKIN / 2, HALF + (L.view ? 0 : SKIN), top, HOUSE, 'lift house'));
    own(block(lu + g * (DOOR + HALF + SKIN) / 2, L.v0 - SKIN / 2, (HALF + SKIN - DOOR) / 2, SKIN / 2, top, HOUSE, 'lift house'));
  }
  { const s = own(block(lu, vm - SKIN / 2, HALF + SKIN, HALF + SKIN / 2, top, HOUSE + 0.3, 'lift house')); s.deck = true; s.under = 0.35; }
  { const s = own(block(lu, L.v0 - SKIN / 2, DOOR, SKIN / 2, top, HOUSE + 0.3, 'lift house')); s.deck = true; s.under = HOUSE + 0.3 - DOOR_H; }
  // (nothing else gets built on it, or in front of it)
  { const s = own(block(lu, vm - 3, HALF + 1, HALF + 3.6, top, 2, 'lift house')) as Surface; s.soft = true; }
  { const s = own(block(lu, L.v0 - 6, 1.7, 3.6, top, 2, 'lift house')) as Surface; s.soft = true; }

  // ---- the floor: a dark border, big slabs, and a glowing line from every door to the lift
  const nu = Math.max(4, Math.round(hl / 1.1)), nv = Math.max(3, Math.round(hw / 1.1)), F = (u0: number, u1: number, v0: number, v1: number, o: number, c: C3, g: number | number[] = 1) => k.quad([k.W(u0, v0, y + o), k.W(u1, v0, y + o), k.W(u1, v1, y + o), k.W(u0, v1, y + o)], c, g);
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = -hl + (2 * hl * i) / nu, b = a + (2 * hl) / nu, c = -hw + (2 * hw * j) / nv, e = c + (2 * hw) / nv, rim = !i || !j || i === nu - 1 || j === nv - 1; F(a, b, c, e, 0.01, rim ? C.edge : (i + j) % 2 ? C.floorB : C.floorA, rim ? 1 : 0.94 + 0.06 * ((i * 7 + j * 3) % 3) / 2); }
  // (a strip in from the walls, so the dark's a border and not a surround)
  for (const [a, b, c, e] of [[-hl + (2 * hl) / nu - 0.09, hl - (2 * hl) / nu + 0.09, -1, 0], [-hl + (2 * hl) / nu - 0.09, hl - (2 * hl) / nu + 0.09, 1, 0], [-1, 0, -hw + (2 * hw) / nv, hw - (2 * hw) / nv], [1, 0, -hw + (2 * hw) / nv, hw - (2 * hw) / nv]] as const) {
    if (!e) { const v = c * (hw - (2 * hw) / nv + 0.045); F(a, b, v - 0.045, v + 0.045, 0.016, C.accent); } else { const u = a * (hl - (2 * hl) / nu + 0.045); F(u - 0.045, u + 0.045, c, e, 0.016, C.accent); }
  }
  const loc = (x: number, z: number): V2 => [(x - cx) * k.c + (z - cz) * k.n, -(x - cx) * k.n + (z - cz) * k.c];
  const ways = p.doors.map((d) => { const m = loc((d.C[0] + d.D[0]) / 2, (d.C[1] + d.D[1]) / 2), nu = d.nx * k.c + d.nz * k.n, nv = -d.nx * k.n + d.nz * k.c; return { d, u: m[0], v: m[1], side: Math.abs(nu) > Math.abs(nv) ? (nu > 0 ? 0 : 1) : 3 }; });
  const turnV = Math.min(hw - 3.2, 1.5);
  for (const w of ways) {
    const path: V2[] = w.side === 3 ? [[w.u, w.v], [w.u, turnV], [lu, turnV], [lu, hw - 0.4]] : [[w.u, w.v], [lu, w.v], [lu, hw - 0.4]];
    for (let i = 1; i < path.length; i++) { const [a, b] = path[i - 1], [c, d] = path[i]; if (Math.hypot(c - a, d - b) < 0.1) continue; const e = 0.11; F(Math.min(a, c) - e, Math.max(a, c) + e, Math.min(b, d) - e, Math.max(b, d) + e, 0.022, C.glow); F(Math.min(a, c) - e * 0.45, Math.max(a, c) + e * 0.45, Math.min(b, d) - e * 0.45, Math.max(b, d) + e * 0.45, 0.026, C.accent); }
  }
  // chevrons in front of the lift, pointing in
  for (let i = 0; i < 3; i++) { const v = hw - 2.6 + i * 0.62; for (const g of [-1, 1]) k.quad([k.W(lu, v + 0.62, y + 0.03), k.W(lu, v + 0.28, y + 0.03), k.W(lu + g * 1.1, v - 0.28, y + 0.03), k.W(lu + g * 1.1, v + 0.06, y + 0.03)], C.accent); }

  // ---- the walls: a dark skirting, tall fins with light between them, a cove at the top
  const open = (u: number, v: number, r: number) => ways.every((w) => (w.side === 3 ? Math.abs(u - w.u) > DW + r || v > w.v + 6 : Math.abs(v - w.v) > DW + r || Math.abs(u - w.u) > 6)) && (Math.abs(u - lu) > 1.9 + r || v < hw - 6.5) && Math.abs(u) < hl - r && Math.abs(v) < hw - r;
  const walls = [[-hl, -hw, hl, -hw, 0, 1, 3], [hl, -hw, hl, hw, -1, 0, 0], [hl, hw, -hl, hw, 0, -1, 2], [-hl, hw, -hl, -hw, 1, 0, 1]].map(([u0, v0, u1, v1, iu, iv, side]) => {
    const len = Math.hypot(u1 - u0, v1 - v0), tu = (u1 - u0) / len, tv = (v1 - v0) / len, P = (s: number, o: number, yy: number) => k.W(u0 + tu * s + iu * o, v0 + tv * s + iv * o, yy);
    const gaps = side === 2 ? [{ a: hl - lu - DOOR, b: hl - lu + DOOR, top: y + DOOR_H }] : ways.filter((w) => w.side === side).map((w) => { const m = (w.u - u0) * tu + (w.v - v0) * tv; return { a: m - DW, b: m + DW, top: w.d.top }; });
    const strip = (a: number, b: number, h0: number, h1: number, o: number, c: C3, g: number | number[] = 1) => { if (b - a > 0.02 && h1 - h0 > 0.01) k.quad([P(a, o, h0), P(b, o, h0), P(b, o, h1), P(a, o, h1)], c, g); };
    const spans: V2[] = []; let s = 0; for (const g of gaps) { spans.push([s, g.a]); s = g.b; } spans.push([s, len]);
    for (const [a, b] of spans) if (b - a > 0.05) {
      strip(a, b, y, y + 0.9, 0, C.dado, [0.8, 0.8, 1, 1]); strip(a, b, y + 0.9, y + 1, 0.05, C.accent); strip(a, b, y + 1, ceil, 0, C.wall, [0.86, 0.86, 1, 1]);
      const q = P(a, 0, 0), e = P(b, 0, 0), i = P(a, 1, 0); wallRide(world, q[0], q[2], e[0], e[2], i[0] - q[0], i[2] - q[2], y, ceil);
    }
    for (const g of gaps) { strip(g.a, g.b, g.top, ceil, 0, C.wall, 0.96); if (side !== 2) { for (const [e, o] of [[g.a - 0.18, 0], [g.b, 0]]) strip(e, e + 0.18, y, g.top + 0.18, 0.08 + o, C.accent); strip(g.a, g.b, g.top, g.top + 0.18, 0.08, C.accent); } }
    strip(0, len, ceil - 0.55, ceil - 0.4, 0.06, C.glow); strip(0, len, ceil - 0.4, ceil, 0.12, C.trim);
    return { u0, v0, tu, tv, iu, iv, side, len, P, strip, gaps, spans };
  });
  const fins = (w: (typeof walls)[number], a: number, b: number) => { const n = Math.floor((b - a) / 1.5); for (let i = 0; i <= n; i++) { const s = a + 0.2 + ((b - a - 0.4) * i) / Math.max(1, n); w.strip(s - 0.09, s + 0.09, y + 1, ceil - 0.55, 0.16, C.rib, [0.7, 0.7, 1, 1]); for (const g of [-0.09, 0.09]) k.quad([w.P(s + g, 0, y + 1), w.P(s + g, 0.16, y + 1), w.P(s + g, 0.16, ceil - 0.55), w.P(s + g, 0, ceil - 0.55)], C.rib, 0.6); } };
  passages(k, p, C, y);
  // the ceiling, and rings of light let into it
  k.quad([k.W(-hl, -hw, ceil), k.W(hl, -hw, ceil), k.W(hl, hw, ceil), k.W(-hl, hw, ceil)], C.ceil, 0.92);
  const ring = (u: number, v: number, r0: number, r1: number, yy: number, c: C3, n = 28, g = 1) => { for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832, P = (r: number, t: number) => k.W(u + Math.cos(t) * r, v + Math.sin(t) * r, yy); k.quad([P(r0, a), P(r0, b), P(r1, b), P(r1, a)], c, g); } };
  { const r = Math.min(hw - 1, hl - 1, 5.4); for (let i = 0; i < 3; i++) { const q = r - i * 1.25; if (q > 0.8) { ring(0, 0, q - 0.34, q, ceil - 0.03, C.glow); ring(0, 0, q - 0.5, q - 0.34, ceil - 0.02, C.rib); ring(0, 0, q, q + 0.12, ceil - 0.02, C.rib); } } }
  // a mobile hung in the middle: rings inside rings, tilted
  { const my = ceil - 2, tilt = (r: number, a: number, w: number, c: C3) => { const n = 26; for (let i = 0; i < n; i++) { const P = (t: number, o: number) => k.W(Math.cos(t) * r, Math.sin(t) * r * Math.cos(a), my + Math.sin(t) * r * Math.sin(a) + o); const t0 = (i / n) * 6.2832, t1 = ((i + 1) / n) * 6.2832; k.quad([P(t0, -w), P(t1, -w), P(t1, w), P(t0, w)], c, 0.8 + 0.2 * Math.sin(t0)); } };
    tilt(1.25, 0.35, 0.09, C.accent); tilt(0.95, -0.7, 0.07, C.trim); tilt(0.65, 1.1, 0.06, C.rib); k.drum(0, 0, 0.05, 0.26, my - 0.26, my, C.glow, 10, false); k.drum(0, 0, 0.26, 0.05, my, my + 0.26, C.glow, 10, false); k.box(0, 0, 0.02, 0.02, my + 0.3, ceil, C.rib); }

  // ---- the lift wall: ours in the middle of its bank, the ordinary ones shut either side
  const lw = walls[2], at = (u: number) => hl - u, others: number[] = [];
  for (const g of [-1, 1]) for (let i = 1; i < 4; i++) { const u = lu + g * (DOOR + 0.3 + i * 2.7 - 1.05); if (Math.abs(u) < hl - 1.25) others.push(u); }
  const signs: THREE.Mesh[] = [];
  { const a = at(lu) - DOOR, b = at(lu) + DOOR, t = y + DOOR_H;
    for (const s of [a - 0.3, b]) lw.strip(s, s + 0.3, y, t + 0.3, 0.12, C.accent); lw.strip(a, b, t, t + 0.3, 0.12, C.accent);
    for (const [s, o] of [[a, 1], [b, -1]]) k.quad([lw.P(s, 0.12, y), lw.P(s, 0.12, t), lw.P(s, -WALL, t), lw.P(s, -WALL, y)], C.trim, 0.8 + 0.05 * o);
    k.quad([lw.P(a, 0.12, t), lw.P(b, 0.12, t), lw.P(b, -WALL, t), lw.P(a, -WALL, t)], C.glow, 0.95);
    // the rest of the way through to it, where the wall's a thick one
    if (L.v0 - hw > WALL + 0.05) { for (const g of [-1, 1]) k.quad([k.W(lu + g * DOOR, hw + WALL, y), k.W(lu + g * DOOR, L.v0, y), k.W(lu + g * DOOR, L.v0, t), k.W(lu + g * DOOR, hw + WALL, t)], C.wall, 0.85); k.quad([k.W(lu - DOOR, hw + WALL, t), k.W(lu + DOOR, hw + WALL, t), k.W(lu + DOOR, L.v0, t), k.W(lu - DOOR, L.v0, t)], C.ceil, 0.8); }
    // (a line of light along over all of them)
    lw.strip(0, a - 0.3, y + 3.62, y + 3.7, 0.05, C.glow); lw.strip(b + 0.3, lw.len, y + 3.62, y + 3.7, 0.05, C.glow);
    F(lu - DOOR, lu + DOOR, hw - 0.02, L.v0 + 0.02, 0.012, C.floorA, 0.9);
    // an arrow over it as high as the wall allows, and what it says
    const y0 = t + 0.42, s = at(lu); lw.strip(s - 1.75, s + 1.75, y0, y0 + 0.86, 0.1, ink);
    signs.push(board(['#241c44', css(C.accent), '#ffffff'], 'ROOF ▲', [lw.P(s - 1.7, 0.13, y0 + 0.04), lw.P(s + 1.7, 0.13, y0 + 0.04), lw.P(s + 1.7, 0.13, y0 + 0.82), lw.P(s - 1.7, 0.13, y0 + 0.82)], [-k.n * -1, k.c * -1]));
    for (let i = 0, h = y0 + 1.15; h < ceil - 1.1 && i < 4; i++, h += 0.5) for (const g of [-1, 1]) k.quad([lw.P(s, 0.05, h + 0.5), lw.P(s, 0.05, h + 0.26), lw.P(s + g * 0.7, 0.05, h - 0.02), lw.P(s + g * 0.7, 0.05, h + 0.22)], C.accent, 1 - i * 0.12);
  }
  others.forEach((u, i) => {
    const s = at(u), t = y + 2.6; lw.strip(s - 1.05, s + 1.05, y, t + 0.12, 0.05, C.trim); for (const g of [0, 1]) lw.strip(s - 0.92 + g * 0.93, s - 0.01 + g * 0.93, y + 0.03, t, 0.09, steel, [0.8, 0.8, 1, 1]); lw.strip(s - 0.015, s + 0.015, y, t, 0.1, ink);
    // its dial: a half ring and a hand
    const n = 10, my = t + 0.3; for (let j = 0; j < n; j++) { const P = (r: number, q: number) => lw.P(s + Math.cos(q) * r, 0.06, my + Math.sin(q) * r), a = (j / n) * Math.PI, b = ((j + 1) / n) * Math.PI; k.quad([P(0.32, a), P(0.32, b), P(0.42, b), P(0.42, a)], C.rib); }
    { const q = 0.5 + ((i * 1.7) % 2.1), P = (r: number, o: number) => lw.P(s + Math.cos(q) * r - Math.sin(q) * o, 0.07, my + Math.sin(q) * r + Math.cos(q) * o); k.quad([P(0, -0.03), P(0.36, -0.01), P(0.36, 0.01), P(0, 0.03)], C.accent); }
    for (const o of [-0.45, 0.45]) if (rnd() < 0.75) k.who('kibitz', u + o, hw - 1.3 - rnd() * 0.5, y, 0, 1, { p: 0.85, carry: rnd() < 0.5 ? 'case' : 'phone' });
  });
  // rails to queue between: something to grind on the way in
  if (hw > 5) for (const g of [-1, 1]) { const u = lu + g * 1.95, v0 = hw - 3.6, v1 = hw - 0.9, a = Math.max(0, (hl - Math.abs(u)) - 0.6); if (a <= 0) continue; for (const v of [v0, (v0 + v1) / 2, v1]) k.box(u, v, 0.05, 0.05, y, y + 0.86, dark); k.box(u, (v0 + v1) / 2, 0.06, (v1 - v0) / 2 + 0.06, y + 0.84, y + 0.94, C.accent); own(block(u, (v0 + v1) / 2, 0.08, (v1 - v0) / 2, y, 0.92, 'rail')); world.addRail(new Rail(V3(u, v0, y + 0.96), V3(u, v1, y + 0.96), 'rail', 'coping')); }

  // ---- the desk, on whichever side is free, with the building's emblem lit up behind it
  const blank = [walls[1], walls[3], walls[0]].map((w) => ({ w, span: w.spans.slice().sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0] })).sort((a, b) => b.span[1] - b.span[0] - (a.span[1] - a.span[0]));
  const on = (w: (typeof walls)[number], s: number, o: number): V2 => [w.u0 + w.tu * s + w.iu * o, w.v0 + w.tv * s + w.iv * o];
  const { w: dw, span: ds } = blank[0], dm = (ds[0] + ds[1]) / 2, dl = Math.min(3, (ds[1] - ds[0]) / 2 - 1);
  if (dl > 1.1) {
    const [u, v] = on(dw, dm, 2.3), alongU = Math.abs(dw.tu) > 0.5, a = alongU ? dl : 0.45, b = alongU ? 0.45 : dl;
    k.box(u, v, a, b, y, y + 1.02, C.dado); k.box(u, v, a + 0.08, b + 0.08, y + 1.02, y + 1.1, C.trim); own(block(u, v, a + 0.05, b + 0.05, y, 1.1, 'desk'));
    for (const g of [-1, 1]) { const [e, f] = on(dw, dm - dl, 2.3 + g * 0.53), [m, n] = on(dw, dm + dl, 2.3 + g * 0.53); world.addRail(new Rail(V3(e, f, y + 1.13), V3(m, n, y + 1.13), 'desk', 'coping')); }
    { const P = (s: number, h: number) => dw.P(s, 2.3 + 0.47, h); k.quad([P(dm - dl, y + 0.3), P(dm + dl, y + 0.3), P(dm + dl, y + 0.42), P(dm - dl, y + 0.42)], C.accent); k.quad([P(dm - dl, y + 0.62), P(dm + dl, y + 0.62), P(dm + dl, y + 0.68), P(dm - dl, y + 0.68)], C.glow); }
    for (const o of [-0.5, 0.5]) { const [e, f] = on(dw, dm + o * dl, 1.45); k.who('clerk', e, f, y, dw.iu, dw.iv, { v: o > 0 ? 1 : 0 }); const [m, n] = on(dw, dm + o * dl, 2.15); k.box(m, n, 0.24, 0.24, y + 1.1, y + 1.42, ink); }
    for (const [o, d] of [[-0.45, 3.5], [0.5, 3.5], [0.42, 4.4]]) { const [e, f] = on(dw, dm + o * dl, d); k.who('queuer', e, f, y, -dw.iu, -dw.iv, { p: 0.7, carry: o > 0 ? 'case' : 'bags' }); }
    // the emblem: a tower in rings, on a panel
    const h = (y + ceil) / 2 + 0.35, r = Math.min(1.5, (ceil - y) / 4.2), pw = Math.min(dl + 0.6, 3.2);
    dw.strip(dm - pw, dm + pw, y + 1.25, ceil - 0.75, 0.1, C.edge, [0.85, 0.85, 1.1, 1.1]);
    const disc = (R: number, o: number, c: C3) => { const n = 26; for (let i = 0; i < n; i++) { const t0 = (i / n) * 6.2832, t1 = ((i + 1) / n) * 6.2832, P = (t: number) => dw.P(dm + Math.cos(t) * R, o, h + Math.sin(t) * R); k.quad([dw.P(dm, o, h), P(t0), P(t1), dw.P(dm, o, h)], c); } };
    disc(r, 0.12, C.glow); disc(r * 0.88, 0.13, C.edge); disc(r * 0.8, 0.14, C.accent);
    for (const [s, w, a2] of [[-0.42, 0.17, 0.15], [0, 0.19, 0.62], [0.42, 0.17, -0.1]]) dw.strip(dm + (s - w) * r, dm + (s + w) * r, h - 0.56 * r, h + a2 * r, 0.16, C.trim); dw.strip(dm - 0.03 * r, dm + 0.03 * r, h + 0.6 * r, h + 0.76 * r, 0.16, C.trim);
  }
  // every other stretch of wall gets fins, and one a board to paint on
  let boards = 0;
  for (const w of [walls[0], walls[1], walls[3]]) for (const [a, b] of w.spans) {
    if (b - a < 0.8 || (w === dw && a === ds[0])) { if (w === dw && dl > 1.1) { const pw = Math.min(dl + 0.6, 3.2); fins(w, a, dm - pw - 0.1); fins(w, dm + pw + 0.1, b); } continue; }
    const wide = Math.min(6, b - a - 1), m = (a + b) / 2;
    if (wide > 2.4 && boards < 3) { const big = wide > 3.8 && !boards, ww = big ? wide : Math.min(wide, 3), q = w.P(m, 0, 0), i = w.P(m, 1, 0); k.board(q[0], q[2], i[0] - q[0], i[2] - q[2], ww, ww / 2, y + 1.3 + ww / 4, 0.12, big, y, C.trim, C.accent); fins(w, a, m - ww / 2 - 0.4); fins(w, m + ww / 2 + 0.4, b); boards++; } else fins(w, a, b);
  }
  { const s = at(lu); fins(lw, 0.1, Math.min(s - DOOR - 0.5, ...others.map((u) => at(u) - 1.2))); fins(lw, Math.max(s + DOOR + 0.5, ...others.map((u) => at(u) + 1.2)), lw.len - 0.1); }

  // ---- somewhere to sit: a rug, two benches face to face, a low table; as many as there's room for
  const deskAt = on(dw, dm, 2.4), seats: V2[] = [], tubs: V2[] = [];
  for (const [fu, fv] of [[-0.55, -0.3], [0.55, -0.3], [0, -0.45], [-0.55, 0.3], [0.55, 0.3], [0, 0.1]] as V2[]) {
    const u = fu * hl, v = fv * hw; if (seats.length >= 3) break;
    if (!open(u, v, 2) || Math.hypot(u - deskAt[0], v - deskAt[1]) < (dl > 1.1 ? 5.4 : 0) || seats.some(([a, b]) => Math.hypot(a - u, b - v) < 5.2)) continue;
    // (off the glowing line)
    if (ways.some((w) => (w.side === 3 ? (Math.abs(v - turnV) < 1.9 && u > Math.min(w.u, lu) - 2 && u < Math.max(w.u, lu) + 2) || (Math.abs(u - w.u) < 2.2 && v < turnV) : Math.abs(v - w.v) < 1.9 && u > Math.min(w.u, lu) - 2 && u < Math.max(w.u, lu) + 2) || (Math.abs(u - lu) < 2.4 && v > (w.side === 3 ? turnV : w.v)))) continue;
    seats.push([u, v]); ring(u, v, 0, 2.05, y + 0.02, C.accent, 28, 0.85); ring(u, v, 0, 1.8, y + 0.026, C.dado, 28);
    for (const g of [-1, 1]) bench(k, own, world, u, v + g * 1.25, 1.15, 0.34, y, C.bench, ink, 0);
    k.drum(u, v, 0.25, 0.5, y, y + 0.36, C.trim, 14); own(block(u, v, 0.4, 0.4, y, 0.38, 'table'));
  }
  for (const [u, v] of [[-hl + 0.95, -hw + 0.95], [hl - 0.95, -hw + 0.95], [-hl + 0.95, hw - 0.95], [hl - 0.95, hw - 0.95]] as V2[]) if (open(u, v, 0.75) && others.every((o) => Math.abs(o - u) > 1.9 || v < 0) && Math.hypot(u - deskAt[0], v - deskAt[1]) > 3.2) { tub(k, own, u, v, y, C); tubs.push([u, v]); }
  // people: in at the doors and to the lifts, or through to another street, by way of the desk
  const wait: Stop[] = others.slice(0, 4).map((u) => k.stop(u, hw - 1.5, 5 + rnd() * 5, 0, 1)), desk: Stop | null = dl > 1.1 ? (() => { const [e, f] = on(dw, dm, 4.6); return k.stop(e, f, 3, -dw.iu, -dw.iv); })() : null;
  ways.forEach((w, i) => { const o: Stop = { x: w.d.x + w.d.nx * 1.4, z: w.d.z + w.d.nz * 1.4 }, a = wait[i % Math.max(1, wait.length)] ?? desk; if (a) k.folk.loops.push([o, a]); if (i === 0 && desk && wait.length > 1) k.folk.loops.push([o, desk, wait[wait.length - 1]]); const n = ways[(i + 1) % ways.length]; if (n !== w && i === 0) k.folk.loops.push([o, { x: n.d.x + n.d.nx * 1.4, z: n.d.z + n.d.nz * 1.4 }]); });
  k.can(lu + (lu > 0 ? -1 : 1) * Math.min(4.2, hl), hw - 5 > -hw + 1 ? hw - 5 : 0, y + 1.7);

  // ---- the shaft: a band at every storey, its number either side, and two lines of light the whole way
  const H = top - y, floors = Math.max(2, Math.round(H / STOREY)), dy = H / floors, back = L.v1 - (L.view ? 0.24 : 0), deep = hex('#2c2856'), nums: number[] = [], nuv: number[] = [];
  /** the ground outside: below that there's nothing to see */
  let low = y + 0.4; if (L.view) for (const o of [0.5, 2, 4]) for (const u of [-HALF, 0, HALF]) { const [x, , z] = k.W(lu + u, L.v1 + o, 0); low = Math.max(low, world.terrainAt(x, z) + 0.5); }
  const face = (a: V2, b: V2, h0: number, h1: number, c: C3, g: number | number[] = 1) => sh.quad([sh.W(a[0], a[1], h0), sh.W(b[0], b[1], h0), sh.W(b[0], b[1], h1), sh.W(a[0], a[1], h1)], c, g);
  const e = HALF - 0.02, fr = L.v0 + 0.02;
  for (let i = 0; i < floors; i++) {
    const h0 = y + i * dy, h1 = h0 + dy, hue = i % 10 === 0 ? C.accent : C.rib;
    for (const g of [-1, 1]) {
      face([lu + g * e, fr], [lu + g * e, back], h0, h1, deep, i % 2 ? 1 : 1.18);
      face([lu + g * (e - 0.03), fr], [lu + g * (e - 0.03), back], h1 - 0.34, h1 - 0.12, hue, 0.9);
      face([lu + g * (e - 0.04), vm - 0.08], [lu + g * (e - 0.04), vm + 0.08], h0, h1 - 0.34, C.glow, 0.95);
      // (the number, towards the back where you're looking)
      const s = String(i + 1), wd = 0.62, v = vm + 1.15; for (let q = 0; q < s.length; q++) { const o = (q - (s.length - 1) / 2) * wd * 0.92, d = +s[q], a = v + (o - wd / 2) * g, b = v + (o + wd / 2) * g, Q = [sh.W(lu + g * (e - 0.05), a, h0 + 1.3), sh.W(lu + g * (e - 0.05), b, h0 + 1.3), sh.W(lu + g * (e - 0.05), b, h0 + 2.4), sh.W(lu + g * (e - 0.05), a, h0 + 2.4)], T = [[d / 10, 0], [(d + 1) / 10, 0], [(d + 1) / 10, 1], [d / 10, 1]] as V2[]; for (const j of [0, 1, 2, 0, 2, 3]) { nums.push(...Q[j]); nuv.push(...T[j]); } }
    }
    // the front: a wall, but for the doorways top and bottom
    if (i) face([lu - e, fr], [lu + e, fr], h0, h1, deep, i % 2 ? 0.86 : 1); if (i) face([lu - e, fr + 0.03], [lu + e, fr + 0.03], h1 - 0.34, h1 - 0.12, hue, 0.8);
    if (!L.view) { face([lu - e, back - 0.02], [lu + e, back - 0.02], h0, h1, deep, i % 2 ? 1 : 1.18); face([lu - e, back - 0.05], [lu + e, back - 0.05], h1 - 0.34, h1 - 0.12, hue, 0.9); }
    else if (h1 > low) { sh.box(lu, back - 0.04, e, 0.03, h1 - 0.13, h1 - 0.07, C.trim); }
  }
  for (const [h0, h1, o] of [[y, y + dy, y], [top, top + HOUSE, top]]) { for (const g of [-1, 1]) face([lu + g * DOOR, fr], [lu + g * e, fr], h0, h1, deep); face([lu - DOOR, fr], [lu + DOOR, fr], o + DOOR_H, h1, deep); }
  for (const g of [-1, 1]) face([lu + g * e, fr], [lu + g * e, back], top, top + HOUSE, C.wall, 0.9);
  sh.quad([sh.W(lu - e, fr, top + HOUSE - 0.04), sh.W(lu + e, fr, top + HOUSE - 0.04), sh.W(lu + e, back, top + HOUSE - 0.04), sh.W(lu - e, back, top + HOUSE - 0.04)], C.ceil, 0.8);
  F(lu - e, lu + e, fr, back, 0.005, ink);
  if (L.view) {
    face([lu - e, back], [lu + e, back], y, low, deep, 0.9);
    for (const g of [-1, 0, 1]) sh.box(lu + g * (e - 0.05), back - 0.02, g ? 0.07 : 0.035, 0.05, low, top + HOUSE, C.trim);
    pane.quad([pane.W(lu - e, back + 0.05, low), pane.W(lu + e, back + 0.05, low), pane.W(lu + e, back + 0.05, top + HOUSE), pane.W(lu - e, back + 0.05, top + HOUSE)], hex('#8adcff'));
  }

  // ---- the lift house, and what else there is on the roof
  const R = (u: number, v: number, a: number, b: number, h0: number, h1: number, c: C3) => roof.box(u, v, a, b, top + h0, top + h1, c);
  for (const g of [-1, 1]) { R(lu + g * (HALF + SKIN / 2), vm - (L.view ? 0.05 : 0), SKIN / 2, HALF + (L.view ? -0.05 : SKIN), 0, HOUSE, C.wall); R(lu + g * (DOOR + HALF + SKIN) / 2, L.v0 - SKIN / 2, (HALF + SKIN - DOOR) / 2, SKIN / 2, 0, HOUSE, C.wall); }
  R(lu, L.v0 - SKIN / 2, DOOR, SKIN / 2, DOOR_H, HOUSE, C.wall); if (!L.view) R(lu, L.v1 + SKIN / 2, HALF, SKIN / 2, 0, HOUSE, C.wall);
  R(lu, vm - 0.2, HALF + SKIN + 0.15, HALF + SKIN + 0.05, HOUSE, HOUSE + 0.3, C.dado);
  for (const g of [-1, 1]) { glow.box(lu + g * (DOOR + 0.09), L.v0 - SKIN - 0.05, 0.09, 0.06, top, top + DOOR_H + 0.18, C.accent); } glow.box(lu, L.v0 - SKIN - 0.05, DOOR, 0.06, top + DOOR_H, top + DOOR_H + 0.18, C.accent);
  signs.push(board(['#241c44', css(C.accent), '#ffffff'], 'LOBBY ▼', [k.W(lu + 1.15, L.v0 - SKIN - 0.03, top + DOOR_H + 0.2), k.W(lu - 1.15, L.v0 - SKIN - 0.03, top + DOOR_H + 0.2), k.W(lu - 1.15, L.v0 - SKIN - 0.03, top + HOUSE - 0.04), k.W(lu + 1.15, L.v0 - SKIN - 0.03, top + HOUSE - 0.04)], [k.n, -k.c]));
  // a light on a mast, to find it by from the street
  R(lu + HALF - 0.3, L.v0 + 0.4, 0.06, 0.06, HOUSE, HOUSE + 2.6, dark); glow.drum(lu + HALF - 0.3, L.v0 + 0.4, 0.06, 0.24, top + HOUSE + 2.5, top + HOUSE + 2.75, C.accent, 10, false); glow.drum(lu + HALF - 0.3, L.v0 + 0.4, 0.24, 0.06, top + HOUSE + 2.75, top + HOUSE + 3, C.accent, 10, false);
  // a mat at the door
  roof.quad([roof.W(lu - DOOR, L.v0 - SKIN - 2.2, top + 0.03), roof.W(lu + DOOR, L.v0 - SKIN - 2.2, top + 0.03), roof.W(lu + DOOR, L.v0 - SKIN, top + 0.03), roof.W(lu - DOOR, L.v0 - SKIN, top + 0.03)], C.accent, 0.9);
  const pad = helipad(p);
  if (pad) {
    const [hx, hz, r] = pad, [u, v] = loc(hx, hz), disc = (r0: number, r1: number, o: number, c: C3) => { const n = 32; for (let i = 0; i < n; i++) { const P = (q: number, t: number) => k.W(u + Math.cos(t) * q, v + Math.sin(t) * q, top + o), a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832; glow.quad([P(r0, a), P(r0, b), P(r1, b), P(r1, a)], c); } };
    disc(0, r, 0.025, hex('#4a5690')); disc(r - 0.55, r - 0.2, 0.035, hex('#ffd84a'));
    const s = r * 0.4, bar = (a: number, b: number, c: number, d: number) => glow.quad([roof.W(u + a, v + b, top + 0.04), roof.W(u + c, v + b, top + 0.04), roof.W(u + c, v + d, top + 0.04), roof.W(u + a, v + d, top + 0.04)], hex('#ffffff'));
    bar(-s, -s * 1.25, -s * 0.55, s * 1.25); bar(s * 0.55, -s * 1.25, s, s * 1.25); bar(-s * 0.55, -s * 0.22, s * 0.55, s * 0.22);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.2832 + 0.39; glow.box(u + Math.cos(a) * (r + 0.1), v + Math.sin(a) * (r + 0.1), 0.12, 0.12, top, top + 0.09, C.glow); }
  }

  // things to skate, with room to get at each: ledges with a hedge in them, humming boxes, and a ramp out over the edge
  {
    const area = p.b.area, bbx = bounds(p.b.outer), had: [number, number, number][] = [], O = p.b.outer, m = O.length / 2, items = (p.lift!.items = [] as number[]);
    const clear = (x: number, z: number, r: number) => {
      if (!inside(p.b, x, z)) return false; const [u, v] = loc(x, z);
      if (Math.abs(u - lu) < HALF + 1.5 + r && v > L.v0 - 9 - r) return false; if (pad && Math.hypot(x - pad[0], z - pad[1]) < pad[2] + r + 0.8) return false;
      if (had.some(([a, b, q]) => Math.hypot(a - x, b - z) < q + r + 2.4)) return false;
      for (const ring of [O, ...p.b.holes]) for (let i = 0, n = ring.length; i < n; i += 2) { const ax = ring[i], az = ring[i + 1], ex = ring[(i + 2) % n] - ax, ez = ring[(i + 3) % n] - az, t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1), 0, 1); if (Math.hypot(ax + ex * t - x, az + ez * t - z) < r + 0.9) return false; }
      return true;
    };
    const keep = (x: number, z: number, r: number) => { had.push([x, z, r]); items.push(x, z, r); };
    // the ramp: square to the longest side with somewhere to run up from
    const sides = Array.from({ length: m }, (_, i) => { const j = (i + 1) % m, ex = O[j * 2] - O[i * 2], ez = O[j * 2 + 1] - O[i * 2 + 1], l = Math.hypot(ex, ez) || 1; let nx = -ez / l, nz = ex / l; const x = O[i * 2] + ex / 2, z = O[i * 2 + 1] + ez / 2; if (pointInRing(x + nx * 0.2, z + nz * 0.2, O)) { nx = -nx; nz = -nz; } return { x, z, nx, nz, l }; }).filter((s) => s.l > 5).sort((a, b) => b.l - a.l);
    for (const s of sides) {
      const x = s.x - s.nx * 2.9, z = s.z - s.nz * 2.9; if (!clear(x, z, 1.7) || ![5, 8, 11].every((d) => inside(p.b, s.x - s.nx * d, s.z - s.nz * d))) continue;
      const len = 3, H = 1.15, a = Math.atan2(s.nz, s.nx), f = (u: number) => H * ((u + len / 2) / len) ** 1.7, q = new Kit(x, z, a), n = 7, W = 1.6;
      world.add(new Oriented(x, z, a, top, -len / 2, len / 2, -W, W, (u) => f(u), 'kicker'));
      for (let i = 0; i < n; i++) { const u0 = -len / 2 + (len * i) / n, u1 = u0 + len / n; q.quad([q.W(u0, -W, top + f(u0) + 0.02), q.W(u1, -W, top + f(u1) + 0.02), q.W(u1, W, top + f(u1) + 0.02), q.W(u0, W, top + f(u0) + 0.02)], i % 2 ? hex('#f4ecd8') : C.accent); for (const g of [-1, 1]) q.quad([q.W(u0, g * W, top), q.W(u1, g * W, top), q.W(u1, g * W, top + f(u1) + 0.02), q.W(u0, g * W, top + f(u0) + 0.02)], dark); }
      q.quad([q.W(len / 2, -W, top), q.W(len / 2, W, top), q.W(len / 2, W, top + H + 0.02), q.W(len / 2, -W, top + H + 0.02)], dark);
      roof.take(q); keep(x, z, 1.9); keep(x - s.nx * 4, z - s.nz * 4, 1.8); break;
    }
    const want = clamp(Math.round(area / 130), 2, 9);
    for (let t = 0, made = 0; t < 120 && made < want; t++) {
      const x = bbx.minX + rnd() * (bbx.maxX - bbx.minX), z = bbx.minZ + rnd() * (bbx.maxZ - bbx.minZ), vent = made % 3 === 2, r = vent ? 1.3 : 2.1;
      if (!clear(x, z, r)) continue;
      const [u, v] = loc(x, z), turn = rnd() < 0.5 ? 0 : Math.PI / 2, a = vent ? 1.1 : turn ? 0.55 : 2, b = vent ? 0.8 : turn ? 2 : 0.55, h = vent ? 1.15 : 0.5;
      world.add(block(u, v, a, b, top, h, vent ? 'vent' : 'ledge'));
      if (vent) { R(u, v, a, b, 0, h, steel); R(u, v, a + 0.06, b + 0.06, h - 0.1, h, C.accent); roof.drum(u, v, 0.5, 0.5, top + h, top + h + 0.08, dark, 12); for (let i = 0; i < 4; i++) for (const g of [-1, 1]) R(u, v + g * (b + 0.01), a * 0.8, 0.02, 0.2 + i * 0.18, 0.28 + i * 0.18, dark); }
      else { R(u, v, a, b, 0, h, C.trim); R(u, v, a + 0.04, b + 0.04, h - 0.09, h, C.accent); R(u, v, a - 0.2, b - 0.2, h, h + 0.02, hex('#5a4030')); for (let i = -2; i <= 2; i++) roof.drum(u + (turn ? 0 : i * 0.72), v + (turn ? i * 0.72 : 0), 0.24, 0.1, top + h, top + h + 0.34 + (i & 1) * 0.1, hex(i & 1 ? '#3f9a5a' : '#58b86a'), 7); }
      if (!vent) for (const g of [-1, 1]) world.addRail(new Rail(V3(u - (turn ? g * a : a), v - (turn ? b : g * b), top + h + 0.03), V3(u + (turn ? -g * a : a), v + (turn ? b : -g * b), top + h + 0.03), 'ledge', 'coping'));
      keep(x, z, r); made++;
    }
  }

  // ---- up the outside: a strip of dark glass, and the light of the car in it
  if (L.view) {
    const o = L.v1 + 0.08, w = HALF - 0.1, g0 = low - 0.2, S = (a: number, b: number, h0: number, h1: number, d: number, c: C3) => strip.quad([k.W(lu + a, o + d, h0), k.W(lu + b, o + d, h0), k.W(lu + b, o + d, h1), k.W(lu + a, o + d, h1)], c); // (seen from outside only: from the car there's just the city)
    S(-w, w, g0, top + HOUSE, 0, hex('#3a4fa8')); for (const g of [-1, 1]) S(g * w - 0.13, g * w + 0.13, g0, top + HOUSE + 0.02, 0.05, C.trim); S(-0.05, 0.05, g0, top + HOUSE, 0.03, hex('#7f9ae8'));
    for (let i = Math.ceil((g0 - y) / dy); i <= floors; i++) S(-w, w, y + i * dy - 0.09, y + i * dy + 0.09, 0.04, i % 5 ? hex('#6f88dc') : C.accent);
    // (nobody's balcony, billboard or lift goes up in front of it)
    const [x, , z] = k.W(lu, L.v1, 0); world.addFacade(x, z, k.c, k.n, -k.n, k.c, HALF * 2 + 0.6, 1.6, g0, top + HOUSE, 'lift glass');
  }

  far.s.pos.length || p.doors.forEach((d) => far.quad([[d.C[0], d.y - 0.3, d.C[1]], [d.D[0], d.y - 0.3, d.D[1]], [d.D[0], d.top, d.D[1]], [d.C[0], d.top, d.C[1]]], C.wall, 0.95));
  const room: Room = {
    ...box, polys, kind: 'lobby', name: p.name, look: 'lobby', group: new THREE.Group(), folk: k.folk, boards: k.boards, cans: k.cans,
    doors: p.doors.map((d) => ({ x: d.x, z: d.z, nx: d.nx, nz: d.nz, y: d.y, w: d.s1 - d.s0, top: d.top })), y0: Math.min(y, ...p.doors.map((d) => d.y)), y1: ceil,
  };

  // ---- what moves
  const [sx, , sz] = k.W(lu, vm, 0), gate = (base: number) => { const g = block(lu, L.v0 - 0.1, DOOR + 0.05, 0.24, base, DOOR_H, 'lift door'); g.deck = true; g.from = base - 1.2; return g; };
  const floor = block(lu, (L.v0 + back) / 2, HALF, (back - L.v0) / 2, y, 0, 'lift'); floor.deck = true; floor.from = -Infinity;
  const dial = document.createElement('canvas'); dial.width = 128; dial.height = 64;
  const tex = new THREE.CanvasTexture(dial); tex.colorSpace = THREE.SRGBColorSpace;
  const f = k.W(lu, L.v0 - 1.6, 0), r = k.W(lu, L.v0 - SKIN - 2, 0);
  const lift: Lift = {
    x: sx, z: sz, ang, y0: y, y1: top, foot: [f[0], f[2]], out: [r[0], r[2]], y, vy: 0, goal: y, vmax: clamp((top - y) / 6, 6, 60), open: [0, 0], t: 0, armed: true, ride: false,
    floor, gates: [gate(y), gate(top)], car: carOf(C, (back - L.v0) / 2, tex), leaves: [], shaft: new THREE.Group(), lamp: null, dial: { g: dial.getContext('2d')!, tex, said: '' }, room,
  };
  // (the car's own frame: the middle of its floor)
  const mid = k.W(lu, (L.v0 + back) / 2, 0); lift.car.position.set(mid[0], y, mid[2]); lift.car.rotation.y = -ang;
  const leaf = leafOf(C);
  for (const base of [y, top]) for (const g of [-1, 1]) { const m = new THREE.Mesh(leaf, lit()), [x, , z] = k.W(lu + (g * DOOR) / 2, L.v0 - 0.12, 0); m.position.set(x, base, z); m.rotation.y = -ang; m.userData.at = [lu + (g * DOOR) / 2, g]; lift.leaves.push(m); }
  { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(nums, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(nuv, 2)); g.computeBoundingSphere(); lift.shaft.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: digits(), transparent: true, side: THREE.DoubleSide, depthWrite: false }))); }
  if (L.view) { const m = new Kit(0, 0, 0); m.box(0, 0, HALF - 0.45, 0.03, 0.25, 2.9, C.glow); m.box(0, 0.02, HALF - 0.45, 0.03, 0.1, 0.25, C.accent); const [x, , z] = k.W(lu, L.v1 + 0.13, 0); lift.lamp = new THREE.Mesh(weld([m.s])!, stripMat()); lift.lamp.position.set(x, y, z); lift.lamp.rotation.y = -ang; }
  return { room, near: k, far, roof, glow, strip, lift, signs, pane, shaft: sh };
}

const css = (c: C3) => '#' + new THREE.Color(c[0], c[1], c[2]).getHexString();

/** the car: glass to the back and sides, its lamp, a rail to lean on, and the number of the floor over the door */
function carOf(C: Palette, hv: number, dial: THREE.Texture): THREE.Group {
  const k = new Kit(0, 0, 0), g = new THREE.Group(), w = HALF - 0.1, d = hv - 0.06, top = 3.15, ink = hex('#2c2856');
  k.box(0, 0, w, d, -0.18, 0.02, ink); k.quad([k.W(-w + 0.18, -d + 0.18, 0.03), k.W(w - 0.18, -d + 0.18, 0.03), k.W(w - 0.18, d - 0.18, 0.03), k.W(-w + 0.18, d - 0.18, 0.03)], C.floorA);
  for (let i = 0; i < 24; i++) { const a = (i / 24) * 6.2832, b = ((i + 1) / 24) * 6.2832, P = (r: number, t: number) => k.W(Math.cos(t) * r, Math.sin(t) * r, 0.04); k.quad([P(0.95, a), P(0.95, b), P(1.2, b), P(1.2, a)], C.accent); }
  k.quad([k.W(-w, -d, top), k.W(w, -d, top), k.W(w, d, top), k.W(-w, d, top)], C.rib, 0.9); k.quad([k.W(-w + 0.6, -d + 0.6, top - 0.02), k.W(w - 0.6, -d + 0.6, top - 0.02), k.W(w - 0.6, d - 0.6, top - 0.02), k.W(-w + 0.6, d - 0.6, top - 0.02)], C.glow);
  for (const a of [-1, 1]) { for (const b of [-1, 1]) k.box(a * (w - 0.06), b * (d - 0.06), 0.06, 0.06, 0, top, C.trim); k.box(a * (w - 0.1), 0, 0.045, d - 0.1, 0.95, 1.04, C.accent); }
  k.box(0, d - 0.1, w - 0.1, 0.045, 0.95, 1.04, C.accent);
  // (over the door, and again at the back over the view)
  for (const [v, s] of [[-d + 0.12, 1], [d - 0.12, -1]]) { k.box(0, v, 0.8, 0.06, 2.62, 3.12, ink); const q = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.46), new THREE.MeshBasicMaterial({ map: dial })); q.position.set(0, 2.87, v + s * 0.07); if (s < 0) q.rotation.y = Math.PI; g.add(q); }
  // the buttons, by the door
  k.box(w - 0.12, -d + 0.55, 0.04, 0.2, 1.05, 1.95, C.trim); for (let i = 0; i < 8; i++) k.box(w - 0.17, -d + 0.46 + (i % 2) * 0.18, 0.02, 0.05, 1.15 + (i >> 1) * 0.19, 1.25 + (i >> 1) * 0.19, i === 7 ? C.accent : C.glow);
  g.add(new THREE.Mesh(weld([k.s])!, lit()));
  return g;
}

/** one leaf of a door, half the doorway wide */
function leafOf(C: Palette) {
  const k = new Kit(0, 0, 0), w = DOOR / 2 - 0.01, steel = hex('#d8def2');
  k.box(0, 0, w, 0.05, 0.02, DOOR_H - 0.02, steel); for (const v of [-0.056, 0.056]) { k.quad([k.W(-w + 0.12, v, 0.25), k.W(w - 0.12, v, 0.25), k.W(w - 0.12, v, DOOR_H - 0.3), k.W(-w + 0.12, v, DOOR_H - 0.3)], hex('#aeb8dc'), [0.9, 0.9, 1.1, 1.1]); k.quad([k.W(-w, v * 1.05, 1.35), k.W(w, v * 1.05, 1.35), k.W(w, v * 1.05, 1.5), k.W(-w, v * 1.05, 1.5)], C.accent); }
  return weld([k.s])!;
}

let outside: THREE.MeshBasicMaterial | null = null;
/** for what's on the outside of the glass: there from the street, and not from the lift */
export const stripMat = () => (outside ??= keepAlive(new THREE.MeshBasicMaterial({ vertexColors: true })));

let digitTex: THREE.CanvasTexture | null = null;
function digits() {
  if (digitTex) return digitTex;
  const c = document.createElement('canvas'); c.width = 640; c.height = 112; const g = c.getContext('2d')!;
  g.font = '700 84px "Bungee", "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffffff';
  for (let i = 0; i < 10; i++) { const w = g.measureText(String(i)).width; g.save(); g.translate(32 + i * 64, 60); g.scale(Math.min(1, 58 / w), 1); g.fillText(String(i), 0, 0); g.restore(); }
  digitTex = keepAlive(new THREE.CanvasTexture(c)); digitTex.colorSpace = THREE.SRGBColorSpace; digitTex.anisotropy = 4;
  return digitTex;
}

/** a lit board with words on it: its corners from the bottom left */
function board([bg, line, ink]: string[], text: string, P: number[][], _n: V2) {
  const c = document.createElement('canvas'); c.width = 384; c.height = 88; const g = c.getContext('2d')!;
  g.fillStyle = bg; g.fillRect(0, 0, 384, 88); g.strokeStyle = line; g.lineWidth = 6; g.strokeRect(5, 5, 374, 78);
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 50px "Bungee", "Arial Black", sans-serif'; g.fillText(text, 192, 48);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const geo = new THREE.BufferGeometry(), T = [[0, 0], [1, 0], [1, 1], [0, 1]], pos: number[] = [], uv: number[] = [];
  for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...P[i]); uv.push(...T[i]); }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.computeBoundingSphere();
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
}

// ---------------------------------------------------------------------------------------------
// running them
// ---------------------------------------------------------------------------------------------

/** runs after the traffic, which starts the list of moving surfaces afresh each frame */
export class Lifts implements Actor {
  /** the one you're in, if any */
  aboard: Lift | null = null;
  constructor(private world: World, readonly list: Lift[]) { for (const l of list) this.pose(l, true); }

  /** where a point is in a lift's shaft: across it, and in from the door */
  private inside(l: Lift, x: number, z: number) { return l.floor.height(x, z) !== -Infinity; }

  update(dt: number, s: Session) {
    const p = s.player, dyn = this.world.dynamic;
    this.aboard = null;
    for (const l of this.list) {
      const d = Math.hypot(p.pos.x - l.x, p.pos.z - l.z);
      if (d > 90) { if (l.lamp?.visible) this.idle(l, dt); continue; }
      const aboard = this.inside(l, p.pos.x, p.pos.z) && p.pos.y > l.y - 1.6 && p.pos.y < l.y + 3.4;
      const near = (at: V2, y: number, r: number) => Math.hypot(p.pos.x - at[0], p.pos.z - at[1]) < r && Math.abs(p.pos.y - y) < 4;
      const down = near(l.foot, l.y0, 8), up = near(l.out, l.y1, 14), end = l.y === l.y0 ? 0 : l.y === l.y1 ? 1 : -1;
      const step = l.gates.some((g) => g.height(p.pos.x, p.pos.z) !== -Infinity) && end >= 0;
      if (aboard) {
        this.aboard = l;
        l.t += dt;
        // in, and clear of the doors: up we go (and it's there and stays there; stand about long enough and it goes back)
        if (l.armed && l.t > 0.7 && !step && end >= 0) { l.armed = false; l.t = 0; l.goal = end ? l.y0 : l.y1; }
        else if (!l.armed && end >= 0 && l.goal === l.y && l.t > 9) l.armed = true;
      } else {
        l.t = 0; l.armed = true;
        // it comes to whichever end you're at (from just out of sight, if it was a long way off)
        const call = down ? l.y0 : up ? l.y1 : null;
        if (call !== null && l.goal !== call) { l.goal = call; if (Math.abs(l.y - call) > 26) { l.y = call + Math.sign(l.y - call) * 26; l.vy = 0; } }
      }
      // the doors open when it's there and there's somebody to open for
      const leaving = l.goal !== l.y;
      for (const i of [0, 1]) { const want = end === i && ((!leaving && (aboard || (i ? up : down))) || step) ? 1 : 0; l.open[i] = clamp(l.open[i] + (want ? dt : -dt) / 0.45, 0, 1); }
      // and it goes when they're shut
      if (leaving && l.open[0] === 0 && l.open[1] === 0 && !step) {
        const left = l.goal - l.y, acc = l.vmax / 1.4, v = Math.min(l.vmax, Math.abs(l.vy) + acc * dt, Math.sqrt(2 * acc * Math.abs(left)) + 0.3);
        l.vy = Math.sign(left) * v;
        const by = Math.abs(left) <= v * dt ? left : l.vy * dt;
        if (by === left) { l.y = l.goal; l.vy = 0; l.t = 0; if (aboard || d < 25) s.sfx('ring', p.pos); } else l.y += by;
        if (aboard) { p.pos.y += by; if (p.grounded) p.pos.y = l.y; s.camera.ride(by); }
      }
      // (with the doors shut you're in it, not in its walls: a body's width off each)
      if (aboard && l.open[0] === 0 && l.open[1] === 0) this.hold(l, p.pos, p.vel);
      // (its roof's as solid as its floor)
      if (aboard && p.pos.y > l.y + 1.1) { p.pos.y = l.y + 1.1; p.vel.y = Math.min(0, p.vel.y); }
      l.floor.base = l.y;
      dyn.push(l.floor);
      for (const i of [0, 1]) if (l.open[i] < 0.6) dyn.push(l.gates[i]);
      this.pose(l, false, aboard || d < 60);
    }
    s.camera.lift = this.aboard ? this.keep : null;
  }

  /** keep a body off the walls of the car it's in */
  private hold(l: Lift, q: THREE.Vector3, vel: THREE.Vector3) {
    const c = Math.cos(l.ang), n = Math.sin(l.ang), dx = q.x - l.floor.cx, dz = q.z - l.floor.cz, m = 0.42;
    const u0 = dx * c + dz * n, v0 = -dx * n + dz * c, u = clamp(u0, l.floor.u0 + m, l.floor.u1 - m), v = clamp(v0, l.floor.v0 + m, l.floor.v1 - m);
    if (u === u0 && v === v0) return;
    q.x = l.floor.cx + u * c - v * n; q.z = l.floor.cz + u * n + v * c;
    // (and whatever was pushing into them stops)
    let a = vel.x * c + vel.z * n, b = -vel.x * n + vel.z * c;
    if (u !== u0 && a * (u0 - u) > 0) a = 0;
    if (v !== v0 && b * (v0 - v) > 0) b = 0;
    vel.x = a * c - b * n; vel.z = a * n + b * c;
  }

  /** a lens stays in the car: under its roof, off its walls, and off the doors once they've shut */
  private keep = (q: THREE.Vector3) => {
    const l = this.aboard; if (!l) return;
    const c = Math.cos(l.ang), n = Math.sin(l.ang), dx = q.x - l.floor.cx, dz = q.z - l.floor.cz, m = 0.3, shut = l.open[0] === 0 && l.open[1] === 0;
    let u = dx * c + dz * n, v = -dx * n + dz * c;
    if (shut || v > l.floor.v0) u = clamp(u, l.floor.u0 + m, l.floor.u1 - m);
    v = Math.min(v, l.floor.v1 - m); if (shut) v = Math.max(v, l.floor.v0 + m);
    q.set(l.floor.cx + u * c - v * n, clamp(q.y, l.y + 0.3, l.y + 2.3), l.floor.cz + u * n + v * c);
  };

  /** with nobody about, one now and then goes up or down for somebody else: only its light shows */
  private idle(l: Lift, dt: number) {
    if (l.y === l.goal) { l.t += dt; if (l.t > 14) { l.t = 0; l.goal = l.y === l.y0 ? l.y1 : l.y0; } return; }
    const left = l.goal - l.y, v = l.vmax * 0.35 * dt; l.y = Math.abs(left) <= v ? l.goal : l.y + Math.sign(left) * v;
    l.open[0] = l.open[1] = 0; l.floor.base = l.y; this.pose(l, false, false);
  }

  private pose(l: Lift, all: boolean, close = true) {
    const set = (m: THREE.Object3D) => { m.updateMatrix(); m.matrixWorld.copy(m.matrix); }; // (nothing here moves by itself: see freezeStatic)
    if (l.lamp) { l.lamp.position.y = l.y; set(l.lamp); }
    if (!close && !all) return;
    l.car.position.y = l.y; l.car.updateMatrix(); l.car.updateMatrixWorld(true);
    const c = Math.cos(l.ang), n = Math.sin(l.ang);
    l.leaves.forEach((m, i) => { const [, g] = m.userData.at as [number, number], o = l.open[i >> 1], q = o * o * (3 - 2 * o) * (DOOR - 0.06) * g; const b = (m.userData.home ??= [m.position.x, m.position.z]) as V2; m.position.x = b[0] + c * q; m.position.z = b[1] + n * q; set(m); });
    const k = Math.min(Math.max(2, Math.round((l.y1 - l.y0) / STOREY)), Math.floor(((l.y - l.y0) / (l.y1 - l.y0)) * Math.round((l.y1 - l.y0) / STOREY)) + 1), said = l.y === l.y1 ? 'ROOF' : l.y === l.y0 ? 'LOBBY' : `${l.vy < 0 ? '▼' : '▲'}${k}`;
    if (said !== l.dial.said) { const { g, tex } = l.dial; l.dial.said = said; g.fillStyle = '#1a1438'; g.fillRect(0, 0, 128, 64); g.fillStyle = '#7af0ff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${said.length > 4 ? 30 : 38}px "Bungee", "Arial Black", sans-serif`; g.fillText(said, 64, 35); tex.needsUpdate = true; }
  }
}

/** show a shaft when you're in it, or can see in at either end */
export function showLift(l: Lift, eye: THREE.Vector3) {
  const d = Math.hypot(eye.x - l.x, eye.z - l.z), v = l.shaft.visible = (d < HALF * 1.6 && eye.y < l.y1 + HOUSE + 2) || l.room.group.visible || (d < 45 && eye.y > l.y1 - 3 && eye.y < l.y1 + 40);
  l.car.visible = v; for (const m of l.leaves) m.visible = v;
}
