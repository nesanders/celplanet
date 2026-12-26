import * as THREE from 'three';
import type { MapData, Building } from '../geo/mapdata';
import { World, PolySurface, Oriented, Rail } from './collision';
import type { SpringPad } from './skatekit';
import { pointInRing, ringCentroid, bounds, type Pts } from '../geo/geom';
import { mulberry32 } from '../core/math';
import { pour } from '../render/soup';
import { spanned } from './garage';
import { Kit, boxIn, waysOut, roomPolys, hallFloor, passages, wallRide, hex, bench, tub, LOOKS, type RoomPlan, type RoomCtx, type Room, type Floor, type Folk, type Own, type Other, type Street, type C3, type V2, type Stop } from './interiors';

// Shopping malls: two or three floors of shops round an open middle, under a glass roof. Escalators
// climb from the end of one floor to a bridge across the middle of the next, taking turns at either
// end; their handrails carry you up. A fountain in the middle throws you out through the glass, and
// from the roof you can drop back in the same way (src/game/glassroof.ts breaks it and mends it).
//
//   from the side        ____glass____            from above  +---------------------------+
//                 roof__/             \__roof                 |  shops                    |
//                  2 |____==          ___|                    |   +---------------+----+  |
//                  1 |___      ==____    |                    |   |  O   |bridge|=esc==|  |
//             street |_____________\\\___|                    |   +---------------+----+  |
//                                                             +---------------------------+

const SLAB = 0.4, DOOR_H = 4, DW = 3, GU = 4.6, BD = 3, HALF = 1.95;

/** a glass roof you can go through: a ridge along u over a hole 2A by 2B, its eaves at y */
export interface GlassRoof {
  cx: number; cz: number; ang: number; A: number; B: number; y: number; rise: number;
  mesh: THREE.InstancedMesh;
  /** each pane's middle in the roof's frame, and how it hangs there when it's whole */
  panes: { u: number; v: number; m: THREE.Matrix4 }[];
}
/** an escalator: where people step on and off at the bottom and the top, for each way */
export interface Ride { level: number; up: [V2, V2]; down: [V2, V2]; y0: number; y1: number }

// ---------------------------------------------------------------------------------------------
// planning
// ---------------------------------------------------------------------------------------------

const SHOPPING = /\b(mall|department_store|shopping_centre|shopping)\b/;

/** `real`: only what the map calls a mall; otherwise one out of a big plain block, where there's none */
export function planMalls(md: MapData, world: World, other: Other, street: Street, tagsIn: Map<Building, string[]>, taken: Map<Building, unknown>, out: Map<Building, RoomPlan>, built: number, want: number, real: boolean) {
  const at = (b: Building) => { const [x, z] = ringCentroid(b.outer); return { x, z, d: Math.hypot(x, z) }; };
  const fits = (b: Building) => b.area >= 900 && !b.part && !b.solid && !b.landmark && b.minHeight <= 0.5 && b.kind !== 'roof' && !b.arena && !b.holes.length && !taken.has(b) && !out.has(b)
    && (!b.roofShape || b.roofShape === 'flat') && !(b.height > 36);
  const tags = (b: Building) => `${(tagsIn.get(b) ?? []).join(' ')} ${b.kind} ${b.use ?? ''} ${b.inside ?? ''}`;
  let list = md.buildings.filter(fits);
  if (real) list = list.filter((b) => SHOPPING.test(tags(b)));
  else {
    if (built < 0.9) return;
    list = list.filter((b) => !b.use && !b.name && b.area < 9000 && /^(yes|commercial|retail|office|building)?$/.test(b.kind) && !(b.height < 8) && !(b.height > 30));
  }
  // near the middle, a good size, and not so tall that it's a long way up to the light
  const like = (b: Building) => -at(b).d / 40 + Math.min(b.area, 5000) / 500 - Math.abs((isFinite(b.height) ? b.height : 14) - 15) * 0.5 + (b.name ? 2 : 0);
  list = list.sort((a, b) => like(b) - like(a)).slice(0, real ? 24 : 40);
  const most = real && list.length <= 3 ? 1 : want;
  let made = [...out.values()].filter((p) => p.kind === 'mall').length;
  for (const gap of [200, 90]) for (const b of list) {
    if (made >= most) return;
    if (out.has(b)) continue;
    const c = at(b);
    if ([...out.values()].some((r) => { const q = at(r.b); return Math.hypot(q.x - c.x, q.z - c.z) < (r.kind === 'mall' ? 300 : gap); })) continue;
    const p = spanned(b, md, other) ? null : planMall(b, world, other, street);
    if (p) { p.tint = made; out.set(b, p); made++; }
  }
}

function planMall(b: Building, world: World, other: Other, street: Street): RoomPlan | null {
  const MU = 62, MV = 32, box = boxIn(b, other, MU, MV, 40);
  if (!box) return null;
  const { W, u0, u1, v0, v1 } = box, longU = u1 - u0 >= v1 - v0;
  const du = Math.min(u1 - u0, longU ? MU : MV), dv = Math.min(v1 - v0, longU ? MV : MU);
  if (Math.max(du, dv) < 28.6 || Math.min(du, dv) < 18) return null;
  const places = (a: number, e: number, d: number) => (e - a - d < 1.5 ? [(a + e) / 2] : [(a + e) / 2, a + d / 2, e - d / 2]);
  let pick: { s: number; p: RoomPlan } | null = null;
  for (const cu of places(u0, u1, du)) for (const cv of places(v0, v1, dv)) {
    const [cx, cz] = W(cu, cv), ang = box.ang + (longU ? 0 : Math.PI / 2), hl = (longU ? du : dv) / 2, hw = (longU ? dv : du) / 2;
    const found = waysOut(b, world, other, street, cx, cz, ang, hl, hw, DW, 38, DOOR_H);
    for (let k = Math.min(4, found.length); k >= 1; k--) {
      const set = found.slice(0, k), y = set.reduce((t, q) => t + q.d.y, 0) / k;
      if (set.some((q) => Math.abs(q.d.y - y) > 0.12 + q.d.len * 0.11)) continue;
      const s = set.reduce((t, q) => t + q.s * 0.4 + 14, 0);
      if (!pick || s > pick.s) pick = { s, p: { b, kind: 'mall', look: 'mall', name: b.name ?? '', doors: set.map((q) => q.d), hall: { cx, cz, ang, hl, hw }, hw: DW, floor: y, clear: 99, need: !isFinite(b.height) && hl - GU >= 15.4 ? 14.6 : 9.45 } };
      break;
    }
  }
  return pick?.p ?? null;
}

/** the floors that go in under a roof at `top`, and where the open middle, the bridges and the escalators are */
function layout(p: RoomPlan, top: number) {
  const { hl, hw } = p.hall!, H = top - p.floor, B = Math.min(9, Math.max(4.6, hw - 4.6)), A = hl - GU;
  const n = A >= 15.4 && H >= 14.1 ? 3 : 2, F = Math.max(4.6, Math.min(5.2, (H - 4.8) / (n - 1))), run = F * 2.05;
  const side = (k: number) => (k % 2 ? -1 : 1), Y = (lv: number) => p.floor + lv * F;
  /** the bridge on floor lv, from u0 to u1 */
  const bridge = (lv: number): V2 => { const a = side(lv - 1) * (A - run), b = side(lv - 1) * (A - run - BD); return [Math.min(a, b), Math.max(a, b)]; };
  return { n, F, A, B, run, side, Y, bridge, ceil: Math.min(top - 0.45, Y(n - 1) + 5), jet: n > 2 ? 0 : (-A + (A - run - BD)) / 2 };
}

export const quad = (p: RoomPlan, u0: number, u1: number, v0: number, v1: number): Pts => {
  const { cx, cz, ang } = p.hall!, c = Math.cos(ang), s = Math.sin(ang), W = (u: number, v: number): V2 => [cx + u * c - v * s, cz + u * s + v * c];
  return [...W(u0, v0), ...W(u1, v0), ...W(u1, v1), ...W(u0, v1)];
};
/** the hole in the roof, under the glass */
export function mallHole(p: RoomPlan, top: number): Pts { const { A, B } = layout(p, top); return quad(p, -A, A, -B, B); }
/** the glass and its kerb, as [x, z, r] each, for whoever puts things on the roof later */
export function mallItems(p: RoomPlan, top: number): number[] {
  const { A, B } = layout(p, top), { cx, cz, ang } = p.hall!, c = Math.cos(ang), s = Math.sin(ang), out: number[] = [];
  const m = Math.max(1, Math.ceil(A / B)); for (let i = 0; i < m; i++) { const u = -A + (2 * A * (i + 0.5)) / m; out.push(cx + u * c, cz + u * s, Math.hypot(A / m, B) + 0.4); }
  return out;
}

// ---------------------------------------------------------------------------------------------
// building
// ---------------------------------------------------------------------------------------------

/** a building with a room in it and a hole over that: the roof, the slab under it (the sides of the hole are solid), the floor, and the doorways kept clear */
export function shellOf(p: RoomPlan, { world, top }: RoomCtx, own: Own, polys: Pts[], hole: Pts, ceil: number) {
  const bb = bounds(polys.flat()), box = { minX: bb.minX, maxX: bb.maxX, minZ: bb.minZ, maxZ: bb.maxZ };
  own(new PolySurface(p.b.outer, [...p.b.holes, ...polys], top, 'roof'));
  { const s = own(new PolySurface(polys[0], [hole], top, 'roof', true, top - ceil)) as PolySurface & { from?: number }; s.from = ceil - 0.1; }
  p.doors.forEach((d, i) => own(new PolySurface(polys[i + 1], [], top, 'roof', true, top - d.top)));
  const inPolys = (x: number, z: number) => polys.some((q) => pointInRing(x, z, q));
  own({ ...box, name: 'interior floor', height: (x, z) => (inPolys(x, z) ? hallFloor(p, x, z) : -Infinity) });
  own({ ...box, name: 'interior', soft: true, height: (x, z) => (inPolys(x, z) ? hallFloor(p, x, z) + 3 : -Infinity) });
  for (const d of p.doors) {
    const o = new Oriented(d.x + d.nx * 2.2, d.z + d.nz * 2.2, Math.atan2(d.nz, d.nx), d.y, -2.2, 2.2, -p.hw - 0.4, p.hw + 0.4, () => 2, 'doorway');
    (o as { soft?: boolean }).soft = true; own(o);
    const L = d.s1 - d.s0; world.addFacade(d.x, d.z, (d.B[0] - d.A[0]) / L, (d.B[1] - d.A[1]) / L, d.nx, d.nz, L + 1.6, 1.6, d.y, d.top + 2, 'doorway');
  }
}

/** a colour for the edge of the floors, the banners and the escalators */
const TINTS = [['#ff5c8a', '#22b8cf', '#ffc83a'], ['#2ec4a6', '#ff8a3c', '#8a5ad8']];

export function buildMall(p: RoomPlan, ctx: RoomCtx, own: Own): { room: Room; near: Kit; glass: Kit; far: Kit; roof: Kit } {
  const { world, top } = ctx, { cx, cz, ang, hl, hw } = p.hall!, { n, F, A, B, run, side, Y, bridge, ceil, jet } = layout(p, top);
  const k = new Kit(cx, cz, ang), glass = new Kit(cx, cz, ang), far = new Kit(cx, cz, ang), roof = new Kit(cx, cz, ang);
  const C = LOOKS.mall, tint = TINTS[(p.tint ?? 0) % TINTS.length].map(hex), polys = roomPolys(p), all = polys.flat(), bb = bounds(all), box = { minX: bb.minX, maxX: bb.maxX, minZ: bb.minZ, maxZ: bb.maxZ };
  const P2 = (u: number, v: number): V2 => { const [x, , z] = k.W(u, v, 0); return [x, z]; }, V3 = (u: number, v: number, y: number) => new THREE.Vector3(...(k.W(u, v, y) as C3));
  const loc = (x: number, z: number): V2 => [(x - cx) * k.c + (z - cz) * k.n, -(x - cx) * k.n + (z - cz) * k.c], rnd = mulberry32(((cx * 73856093) ^ (cz * 19349663)) >>> 0);
  for (const d of p.doors) d.top = Math.min(d.top, Y(1) - SLAB - 0.1);

  // ---- what's solid
  shellOf(p, ctx, own, polys, quad(p, -A, A, -B, B), ceil);
  /** something on floor lv: solid down to it, and not there for the floors below */
  const upOn = (lv: number, thick = SLAB): Own => (s) => { if (lv) { s.deck = true; s.from = Y(lv) - 1.2; s.under = thick; } return own(s); };
  for (let lv = 1; lv < n; lv++) { const [b0, b1] = bridge(lv); own(new PolySurface(polys[0], [quad(p, -A, b0, -B, B), quad(p, b1, A, -B, B)], Y(lv), 'mall floor', true, SLAB)); }
  // nobody else's things go on the glass
  { const o = new Oriented(cx, cz, ang, top, -A - 1.4, A + 1.4, -B - 3.4, B + 3.4, () => 2, 'glass roof'); (o as { soft?: boolean }).soft = true; own(o); }

  // ---- floors, their undersides with lights in, and the edge round the middle
  const tiles = (u0: number, u1: number, v0: number, v1: number, y: number) => {
    const nu = Math.max(1, Math.round((u1 - u0) / 2.3)), nv = Math.max(1, Math.round((v1 - v0) / 2.3));
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = u0 + ((u1 - u0) * i) / nu, b = u0 + ((u1 - u0) * (i + 1)) / nu, c = v0 + ((v1 - v0) * j) / nv, e = v0 + ((v1 - v0) * (j + 1)) / nv; k.quad([k.W(a, c, y), k.W(b, c, y), k.W(b, e, y), k.W(a, e, y)], (i + j) % 2 ? C.floorB : C.floorA, 0.96); }
  };
  const under = (u0: number, u1: number, v0: number, v1: number, y: number) => {
    k.quad([k.W(u0, v0, y), k.W(u1, v0, y), k.W(u1, v1, y), k.W(u0, v1, y)], C.ceil, 0.9);
    const nu = Math.max(1, Math.round((u1 - u0) / 3.4)), nv = Math.max(1, Math.round((v1 - v0) / 3.4));
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const u = u0 + ((u1 - u0) * (i + 0.5)) / nu, v = v0 + ((v1 - v0) * (j + 0.5)) / nv, r = 0.34; k.quad([k.W(u - r, v - r, y - 0.015), k.W(u + r, v - r, y - 0.015), k.W(u + r, v + r, y - 0.015), k.W(u - r, v + r, y - 0.015)], C.glow, 1); }
  };
  tiles(-hl, hl, -hw, hw, Y(0) + 0.01);
  const ringOf = (f: (u0: number, u1: number, v0: number, v1: number) => void) => { f(-hl, hl, -hw, -B); f(-hl, hl, B, hw); f(-hl, -A, -B, B); f(A, hl, -B, B); };
  for (let lv = 1; lv < n; lv++) { const y = Y(lv), [b0, b1] = bridge(lv); ringOf((a, b, c, d) => { tiles(a, b, c, d, y + 0.01); under(a, b, c, d, y - SLAB); }); tiles(b0, b1, -B, B, y + 0.01); under(b0, b1, -B, B, y - SLAB); }
  ringOf((a, b, c, d) => under(a, b, c, d, ceil));

  // ---- the balustrades: glass, with a rail along the top to grind
  const floors: Floor[] = [], rail = (a: THREE.Vector3, b: THREE.Vector3, name: string) => { const r = world.addRail(new Rail(a, b, name, 'coping')); return r; };
  const edge = (lv: number, au: number, av: number, bu: number, bv: number, iu: number, iv: number, open: V2 | null = null) => {
    // from a to b along the edge of floor lv, (iu, iv) back onto the floor; `open`: a gap in it, from .. to in metres along
    const L = Math.hypot(bu - au, bv - av), tu = (bu - au) / L, tv = (bv - av) / L, y = Y(lv), c = tint[(lv - 1) % tint.length];
    const Q = (s: number, o: number, yy: number) => k.W(au + tu * s + iu * o, av + tv * s + iv * o, yy);
    k.quad([Q(0, 0, y - SLAB), Q(L, 0, y - SLAB), Q(L, 0, y + 0.01), Q(0, 0, y + 0.01)], c, 0.95); k.quad([Q(0, -0.012, y - 0.29), Q(L, -0.012, y - 0.29), Q(L, -0.012, y - 0.2), Q(0, -0.012, y - 0.2)], C.glow, 1);
    for (const [s0, s1] of open ? [[0, open[0]], [open[1], L]] : [[0, L]]) {
      if (s1 - s0 < 0.4) continue;
      const m = (s0 + s1) / 2, h = (s1 - s0) / 2, o = 0.09, [x, z] = P2(au + tu * m + iu * o, av + tv * m + iv * o);
      upOn(lv, SLAB + 0.95)(new Oriented(x, z, ang + Math.atan2(tv, tu), y, -h, h, -0.07, 0.07, () => 0.95, 'balustrade'));
      glass.quad([Q(s0, o, y + 0.08), Q(s1, o, y + 0.08), Q(s1, o, y + 0.88), Q(s0, o, y + 0.88)], hex('#bfeaf6'), 1);
      k.box(au + tu * m + iu * o, av + tv * m + iv * o, h, 0.05, y + 0.88, y + 0.97, C.trim, Math.atan2(tv, tu)); k.box(au + tu * m + iu * o, av + tv * m + iv * o, h, 0.05, y, y + 0.08, C.rib, Math.atan2(tv, tu));
      const c2 = Math.max(1, Math.round((s1 - s0) / 2.4)); for (let i = 0; i <= c2; i++) { const s = Math.max(s0 + 0.04, Math.min(s1 - 0.04, s0 + ((s1 - s0) * i) / c2)); k.box(au + tu * s + iu * o, av + tv * s + iv * o, 0.035, 0.035, y, y + 0.9, C.rib); }
      if (s1 - s0 > 1.6) rail(new THREE.Vector3(...(Q(s0 + 0.1, o, y + 0.99) as C3)), new THREE.Vector3(...(Q(s1 - 0.1, o, y + 0.99) as C3)), 'balustrade');
    }
  };
  for (let lv = 1; lv < n; lv++) {
    const [b0, b1] = bridge(lv), s = side(lv - 1), on = lv < n - 1 ? side(lv) : 0, mid: V2 = [B - HALF, B + HALF];
    for (const g of [-1, 1]) for (const [a, b] of [[-A, b0], [b1, A]]) edge(lv, a, g * B, b, g * B, 0, g);
    // (the ends are open where the next escalator starts, the bridge where the last one arrives)
    for (const g of [-1, 1]) edge(lv, g * A, -B, g * A, B, g, 0, g === on ? mid : null);
    edge(lv, b1, -B, b1, B, -1, 0, s > 0 ? mid : null); edge(lv, b0, -B, b0, B, 1, 0, s < 0 ? mid : null);
  }

  // ---- escalators: one of each pair up and one down, side by side
  const steps: { pos: number[]; uv: number[] } = { pos: [], uv: [] }, rides: Ride[] = [];
  for (let lv = 0; lv + 1 < n; lv++) {
    const s = side(lv), y0 = Y(lv), y1 = Y(lv + 1), a = s * A, b = s * (A - run), c = tint[lv % tint.length], h = (u: number) => F * Math.max(0, Math.min(1, (A - s * u) / run));
    const o = new Oriented(cx, cz, ang, y0, Math.min(a, b) - 0.02, Math.max(a, b) + 0.02, -HALF, HALF, h, 'escalator'); if (lv) { o.deck = true; o.under = SLAB; } own(o);
    // (the way up is on the right as you come to it)
    const g = -s; // v's sign of the one going up
    const dir: V2 = [-s * k.c, -s * k.n];
    for (const [w, up] of [[g, 1], [-g, -1]]) {
      world.belts.push({ on: o, v0: Math.min(0.06 * w, HALF * w), v1: Math.max(0.06 * w, HALF * w), dx: dir[0] * up, dz: dir[1] * up, speed: 1.5 });
      const v0 = w * 0.16, v1 = w * (HALF - 0.12), T = Math.hypot(run, F) / 0.8, Q: [number[], number, number][] = [[k.W(a, v0, y0 + 0.03), 0, 0], [k.W(a, v1, y0 + 0.03), 1, 0], [k.W(b, v1, y1 + 0.03), 1, T], [k.W(b, v0, y1 + 0.03), 0, T]];
      // (a texture running along it: the steps go by, up the one side and down the other)
      for (const i of [0, 1, 2, 0, 2, 3]) { steps.pos.push(...Q[i][0]); steps.uv.push(Q[i][1] * 0.5 + (up > 0 ? 0 : 0.5), up > 0 ? Q[i][2] : -Q[i][2]); }
    }
    for (const v of [-HALF, 0, HALF]) {
      const t = v ? 0.12 : 0.16, q = (u: number, w: number, y: number) => k.W(u, v + w, y);
      for (const e of [-t, t]) k.quad([q(a, e, y0), q(b, e, y1 - (v && lv ? SLAB : 0)), q(b, e, y1 + 0.3), q(a, e, y0 + 0.3)], c, v ? 0.85 : 0.95);
      k.quad([q(a, -t, y0 + 0.3), q(b, -t, y1 + 0.3), q(b, t, y1 + 0.3), q(a, t, y0 + 0.3)], C.trim, 1);
      glass.quad([q(a, 0, y0 + 0.3), q(b, 0, y1 + 0.3), q(b, 0, y1 + 0.86), q(a, 0, y0 + 0.86)], hex('#bfeaf6'), 1);
      for (const [e, f] of [[-0.06, 0.06]]) { k.quad([q(a, e, y0 + 0.95), q(b, e, y1 + 0.95), q(b, f, y1 + 0.95), q(a, f, y0 + 0.95)], hex('#2a2838'), 1.3); for (const w of [e, f]) k.quad([q(a, w, y0 + 0.86), q(b, w, y1 + 0.86), q(b, w, y1 + 0.95), q(a, w, y0 + 0.95)], hex('#2a2838'), 1); }
      for (const [u, y] of [[a, y0], [b, y1]]) k.box(u, v, 0.05, 0.06, y, y + 0.95, C.rib);
      const r = rail(V3(a, v, y0 + 0.97), V3(b, v, y1 + 0.97), 'escalator'); if (v * g >= 0) r.lift = 7.5; // (these ones run upward: a grind goes with them)
    }
    // the sides, down to the floor under the first; the underneath of the ones above
    if (!lv) for (const v of [-HALF, HALF]) k.quad([k.W(a, v, y0), k.W(b, v, y0), k.W(b, v, y1), k.W(a, v, y0 + 0.02)], C.wall, 0.8);
    if (!lv) k.quad([k.W(b, -HALF, y0), k.W(b, HALF, y0), k.W(b, HALF, y1), k.W(b, -HALF, y1)], C.wall, 0.7);
    else k.quad([k.W(a, -HALF, y0 - 0.01), k.W(a, HALF, y0 - 0.01), k.W(b, HALF, y1 - SLAB), k.W(b, -HALF, y1 - SLAB)], c, 0.7);
    const st = (w: number): [V2, V2] => [P2(a + s * 1, w * HALF * 0.52), P2(b - s * 1, w * HALF * 0.52)];
    rides.push({ level: lv, up: st(g), down: st(-g), y0, y1 });
  }

  // ---- shops along every wall of every floor, and a wall over them
  const blank: { a: V2; t: V2; n: V2; L: number; lv: number; end: boolean }[] = [];
  let off = 0;
  for (let lv = 0; lv < n; lv++) {
    const y = Y(lv), h = lv < n - 1 ? Y(lv + 1) - SLAB : ceil, st = 4.2;
    for (const [u0, v0, u1, v1, nu, nv] of [[-hl, -hw, hl, -hw, 0, 1], [hl, -hw, hl, hw, -1, 0], [hl, hw, -hl, hw, 0, -1], [-hl, hw, -hl, -hw, 1, 0]]) {
      const L = Math.hypot(u1 - u0, v1 - v0), a = P2(u0, v0), b = P2(u1, v1), t: V2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], I = P2(u0 + nu, v0 + nv), nn: V2 = [I[0] - a[0], I[1] - a[1]];
      const put = (s0: number, s1: number, h0: number, h1: number, o: number, c: C3, sh: number | number[]) => { if (s1 - s0 < 0.02 || h1 - h0 < 0.02) return; const q = (s: number, yy: number) => [a[0] + t[0] * s + nn[0] * o, yy, a[1] + t[1] * s + nn[1] * o]; k.quad([q(s0, h0), q(s1, h0), q(s1, h1), q(s0, h1)], c, sh); };
      const gaps = lv ? [] : p.doors.map((d) => [d.C, d.D].map(([x, z]) => ({ s: (x - a[0]) * t[0] + (z - a[1]) * t[1], o: Math.abs((x - a[0]) * nn[0] + (z - a[1]) * nn[1]), top: d.top }))).filter((q) => q.every((e) => e.o < 0.4)).map((q) => ({ s0: Math.min(q[0].s, q[1].s), s1: Math.max(q[0].s, q[1].s), top: q[0].top })).sort((x, z) => x.s0 - z.s0);
      let s = 0;
      for (const q of [...gaps, { s0: L, s1: L, top: h }]) {
        const w = q.s0 - s;
        if (w > 2.6) {
          const m = [a[0] + t[0] * s, a[1] + t[1] * s], e = [a[0] + t[0] * q.s0, a[1] + t[1] * q.s0];
          ctx.shops(m[0], m[1], e[0], e[1], nn[0], nn[1], y, (off = (off + 30) % 72));
          put(s, q.s0, y + st, h, 0.01, C.wall, 0.95); put(s, q.s0, y + st - 0.03, Math.min(h, y + st + 0.16), 0.07, C.trim, 1); put(s, q.s0, y, y + 0.14, 0.05, C.edge, 0.9);
          const c = Math.max(1, Math.round(w / 6)); for (let i = 0; i <= c; i++) { const x = Math.max(s + 0.2, Math.min(q.s0 - 0.2, s + (w * i) / c)); put(x - 0.2, x + 0.2, y, h, 0.12, C.trim, [0.8, 0.8, 0.98, 0.98]); }
          if (w > 3) wallRide(world, m[0], m[1], e[0], e[1], nn[0], nn[1], y, Math.min(h - 1.7, y + 3.2));
          blank.push({ a: m as V2, t, n: nn, L: w, lv, end: !!nu });
        } else put(s, q.s0, y, h, 0, C.wall, 0.9);
        put(q.s0, q.s1, q.top, h, 0, C.wall, 0.95);
        if (q.s1 > q.s0) { put(q.s0 - 0.3, q.s0, y, q.top + 0.3, 0.14, tint[0], 1); put(q.s1, q.s1 + 0.3, y, q.top + 0.3, 0.14, tint[0], 1); put(q.s0 - 0.3, q.s1 + 0.3, q.top, q.top + 0.3, 0.14, tint[0], 1); }
        s = q.s1;
      }
    }
  }
  passages(k, p, C, Y(0));

  // ---- the open middle above the top floor: a shaft up to the glass
  for (const [u0, v0, u1, v1] of [[-A, -B, A, -B], [-A, B, A, B], [-A, -B, -A, B], [A, -B, A, B]]) {
    k.quad([k.W(u0, v0, ceil), k.W(u1, v1, ceil), k.W(u1, v1, top + 0.45), k.W(u0, v0, top + 0.45)], C.wall, [0.88, 0.88, 1, 1]);
    const L = Math.hypot(u1 - u0, v1 - v0), iu = u0 === u1 ? -Math.sign(u0) * 0.03 : 0, iv = v0 === v1 ? -Math.sign(v0) * 0.03 : 0, m = Math.max(1, Math.round(L / 3.4));
    for (let y = ceil + 0.9; y + 1.9 < top; y += 3.2) for (let i = 0; i < m; i++) { const f = (i + 0.5) / m, w = 1.05 / L, q = (g: number, yy: number) => k.W(u0 + (u1 - u0) * g + iu, v0 + (v1 - v0) * g + iv, yy); k.quad([q(f - w, y), q(f + w, y), q(f + w, y + 1.7), q(f - w, y + 1.7)], (i * 7 + Math.round(y)) % 3 ? C.glow : hex('#8fd0ee'), [0.8, 0.8, 1, 1]); }
    // banners hung down from the ceiling at the sides
    if (v0 === v1) for (let i = 0, c = Math.max(2, Math.floor(A / 4)); i < c; i++) { const u = -A + (2 * A * (i + 0.5)) / c, d = tint[i % tint.length], v = v0 * 0.97, y = ceil; k.quad([k.W(u - 0.5, v, y - 2.2), k.W(u + 0.5, v, y - 2.2), k.W(u + 0.5, v, y), k.W(u - 0.5, v, y)], d, [0.85, 0.85, 1, 1]); k.quad([k.W(u - 0.5, v, y - 2.2), k.W(u + 0.5, v, y - 2.2), k.W(u, v, y - 2.7), k.W(u, v, y - 2.7)], d, 0.85); }
  }
  // the glass: a kerb round it to grind, a ridge of panes on ribs
  const y0 = top + 0.45, rise = Math.max(0.8, Math.min(2.2, B * 0.3)), gy = (v: number) => y0 + rise * (1 - Math.abs(v) / B);
  for (const [u, v, hu, hv] of [[0, -B - 0.2, A + 0.4, 0.2], [0, B + 0.2, A + 0.4, 0.2], [-A - 0.2, 0, 0.2, B], [A + 0.2, 0, 0.2, B]]) {
    roof.box(u, v, hu, hv, top, y0, hex('#e8e4ec')); const [x, z] = P2(u, v), o = new Oriented(x, z, ang, top, -hu, hu, -hv, hv, () => 0.45, 'glass kerb', false, true); o.from = top - 1.2; o.under = 0.45 + top - ceil; own(o);
    const l = hu > hv; rail(V3(u - (l ? hu : 0), v - (l ? 0 : hv), y0 + 0.02), V3(u + (l ? hu : 0), v + (l ? 0 : hv), y0 + 0.02), 'glass kerb');
  }
  roof.box(0, 0, A, 0.07, y0 + rise - 0.06, y0 + rise + 0.06, hex('#e8e4ec'));
  const nu = Math.max(4, Math.round((2 * A) / 2.6)), nv = Math.max(1, Math.round(Math.hypot(B, rise) / 3)), panes: GlassRoof['panes'] = [];
  for (let i = 0; i <= nu; i++) for (const g of [-1, 1]) { const u = -A + (2 * A * i) / nu, q = (e: number, v: number, d: number) => k.W(u + e, v, gy(v) + d); for (const d of [0.05, -0.05]) roof.quad([q(-0.05, 0, d), q(0.05, 0, d), q(0.05, g * B, d), q(-0.05, g * B, d)], hex('#e8e4ec'), 0.9); }
  for (const g of [-1, 1]) roof.quad([k.W(g * A, -B, y0), k.W(g * A, B, y0), k.W(g * A, 0, y0 + rise), k.W(g * A, 0, y0 + rise)], hex('#bfe6f4'), 0.95);
  const slope = Math.atan2(rise, B), M = new THREE.Matrix4(), spin = new THREE.Matrix4().makeRotationY(-ang);
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) for (const g of [-1, 1]) {
    const u = -A + (2 * A * (i + 0.5)) / nu, v = (g * B * (j + 0.5)) / nv, [x, y, z] = k.W(u, v, gy(v));
    const m = new THREE.Matrix4().makeTranslation(x, y, z).multiply(spin).multiply(M.makeRotationX(g * slope)).multiply(new THREE.Matrix4().makeScale((2 * A) / nu - 0.08, 1, Math.hypot(B, rise) / nv - 0.06));
    panes.push({ u, v, m });
  }
  const pane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mesh = new THREE.InstancedMesh(pane, new THREE.MeshBasicMaterial({ color: 0xa8e2f6, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide }), panes.length);
  panes.forEach((q, i) => mesh.setMatrixAt(i, q.m)); mesh.computeBoundingSphere(); mesh.name = 'glass roof'; mesh.renderOrder = 2;
  // from a long way off there's only a glow behind it
  far.quad([k.W(-A, -B, top + 0.1), k.W(A, -B, top + 0.1), k.W(A, B, top + 0.1), k.W(-A, B, top + 0.1)], hex('#d8c8b0'), [0.75, 0.9, 0.75, 0.9]);
  for (const d of p.doors) far.quad([[d.C[0], d.y - 0.3, d.C[1]], [d.D[0], d.y - 0.3, d.D[1]], [d.D[0], d.top, d.D[1]], [d.C[0], d.top, d.C[1]]], hex('#c8b8a0'), 0.9);

  // ---- the fountain in the middle: it goes off under you, and out you go through the glass
  const pads: SpringPad[] = [];
  { const y = Y(0), H = top - y, vy = Math.sqrt(2 * 18 * (H + rise + 1.6)), T = vy / 18 + Math.sqrt((2 * (rise + 1.6)) / 18);
    // to whichever side there's more roof on
    let best = { d: 1, s: -1 }; for (const g of [1, -1]) { let r = 0; while (r < 12 && [-2, 0, 2].every((e) => { const [x, z] = P2(jet + e, g * (B + r + 1)); return pointInRing(x, z, p.b.outer); })) r += 0.5; if (r > best.s) best = { d: g, s: r }; }
    const [x, z] = P2(jet, 0), to = B + Math.max(1.4, Math.min(2.6, best.s * 0.6));
    pads.push({ x, z, y: y + 0.22, yaw: k.yaw(0, best.d), vy, r: 1.25, base: y, cd: 0, h: to / T });
    const water = hex('#7fd8f0'), foam = hex('#f2fcff');
    // rings of light round it, and jets of water standing round those
    for (const [r0, r1, c] of [[1.5, 1.85, C.edge], [1.85, 2.9, water], [2.9, 3.2, C.edge]] as [number, number, C3][]) for (let i = 0; i < 20; i++) { const t0 = (i / 20) * 6.2832, t1 = ((i + 1) / 20) * 6.2832, q = (r: number, t: number) => k.W(jet + Math.cos(t) * r, Math.sin(t) * r, y + 0.03); k.quad([q(r0, t0), q(r1, t0), q(r1, t1), q(r0, t1)], c, i % 2 && c === water ? 0.94 : 1); }
    for (let i = 0; i < 8; i++) { const t = ((i + 0.5) / 8) * 6.2832, u = jet + Math.cos(t) * 2.4, v = Math.sin(t) * 2.4; k.drum(u, v, 0.05, 0.13, y, y + 1.1, water, 5, false); k.drum(u, v, 0.2, 0.05, y + 1.05, y + 1.35, foam, 5); }
  }

  // ---- what stands about, and who's there
  const doorAt = p.doors.map((d) => loc((d.C[0] + d.D[0]) / 2, (d.C[1] + d.D[1]) / 2)), esc0 = side(0);
  const free0 = (u: number, v: number, r: number) => doorAt.every((q) => Math.hypot(u - q[0], v - q[1]) > r + 2.4) && Math.hypot(u - jet, v) > r + 3.6 && !(Math.abs(v) < HALF + r + 0.9 && u * esc0 > A - run - 1.6 - r);
  for (let lv = 0; lv < n; lv++) {
    const folk: Folk = { anchors: [], loops: [], rings: [] }, blocks: Floor['blocks'] = [], y = Y(lv), sights: Stop[] = [], K = new Kit(cx, cz, ang), O = upOn(lv);
    const block = (u: number, v: number, hu: number, hv: number, turn = 0) => { const [x, z] = P2(u, v); blocks.push({ x, z, ang: ang + turn, hu, hv }); };
    const [b0, b1] = lv ? bridge(lv) : [0, 0];
    if (lv) for (const [a, b] of [[-A, b0], [b1, A]]) block((a + b) / 2, 0, (b - a) / 2 + 0.14, B + 0.14);
    if (!lv) {
      // benches and tubs in the open, stalls on the way through
      const row = Math.min(B - 1.2, hw - 5);
      for (let u = -hl + 4, i = 0; u <= hl - 4; u += 4.6, i++) for (const g of [-1, 1]) {
        const v = g * row; if (!free0(u, v, 1.4)) continue;
        if ((i + (g > 0 ? 1 : 0)) % 3 === 0) stall(K, O, world, u, v, y, C, tint[i % tint.length], g); else if ((i + (g > 0 ? 1 : 0)) % 3 === 1) bench(K, O, world, u, v, 1.7, 0.34, y, C.bench, C.rib, 0); else tub(K, O, u, v, y, C);
      }
    } else {
      // tubs in the corners, tables on the bridge's side of the top floor
      for (const gu of [-1, 1]) for (const gv of [-1, 1]) { const u = gu * (hl - 1.3), v = gv * (hw - 1.3); tub(K, O, u, v, y, C); block(u, v, 0.8, 0.8); }
      if (lv === n - 1) for (const g of [-1, 1]) for (let u = -A + 2.4; u < A - 2; u += 4.8) { const v = g * (B + (hw - B) * 0.36); if (hw - B < 5 && Math.round(u) % 2) continue; table(K, O, world, u, v, y, C, tint[1]); block(u, v, 0.95, 0.5); }
    }
    // at the shop windows
    for (const [u0, v0, du, dv, L, nu, nv] of [[-hl, -hw, 1, 0, 2 * hl, 0, 1], [-hl, hw, 1, 0, 2 * hl, 0, -1], [-hl, -hw, 0, 1, 2 * hw, 1, 0], [hl, -hw, 0, 1, 2 * hw, -1, 0]]) for (let s = 3.4, i = 0; s < L - 3; s += 3.1, i++) {
      const u = u0 + du * s + nu * 1.1, v = v0 + dv * s + nv * 1.1; if (!lv && doorAt.some((q) => Math.hypot(q[0] - u, q[1] - v) < 5)) continue;
      if (rnd() < 0.55) K.who('browser', u, v, y, -nu, -nv, { p: 0.85 }); else if (rnd() < 0.5) { K.who('kibitz', u + nu * 0.5, v + nv * 0.5, y, du, dv, { p: 0.7, carry: 'bags' }); K.who('kibitz', u + nu * 0.5 + du * 1.05, v + nv * 0.5 + dv * 1.05, y, -du, -dv, { p: 0.8, look: rnd() < 0.3 ? 'kid' : undefined }); }
      if (i % 3 === 1) sights.push(K.stop(u + nu * 0.9, v + nv * 0.9, 4, -nu, -nv));
    }
    // looking down over the balustrade
    if (lv) for (const g of [-1, 1]) for (let u = -A + 1.6; u < A - 1.4; u += 2.3) if ((u < b0 - 0.8 || u > b1 + 0.8) && rnd() < 0.6) K.who('leaner', u, g * (B + 0.52), y, 0, -g, { p: 0.6, v: Math.floor(rnd() * 3) });
    if (!lv) for (let i = 0; i < 7; i++) { const t = i * 0.9 + 0.4; K.who('gazer', jet + Math.cos(t) * 3.9, Math.sin(t) * 3.9, y, -Math.cos(t), -Math.sin(t), { p: 0.6, carry: i % 3 ? 'none' : 'camera', look: i % 4 === 2 ? 'kid' : undefined }); }
    // round and round the floor, both ways, and in and out at the doors
    const cu = hl - 2.1, cv = (B + hw) / 2 + 0.3, corners: V2[] = [[cu, cv], [-cu, cv], [-cu, -cv], [cu, -cv]];
    for (const g of [1, -1]) {
      const c = g > 0 ? corners : corners.slice().reverse(), loop: Stop[] = [];
      c.forEach((q, i) => { loop.push(K.stop(q[0] - Math.sign(q[0]) * g * 0.3, q[1])); const m = sights[(i * 5 + (g > 0 ? 1 : 3)) % Math.max(1, sights.length)], e = c[(i + 1) % 4]; if (m) { const [mu, mv] = loc(m.x, m.z); if (Math.abs(mu) <= cu + 1 && Math.abs((q[1] + e[1]) / 2 - mv) < Math.max(3, Math.abs(q[1] - e[1]) / 2) && Math.abs((q[0] + e[0]) / 2 - mu) < Math.max(3, Math.abs(q[0] - e[0]) / 2)) loop.push(m); } });
      K.folk.loops.push(loop);
    }
    if (!lv && p.doors.length) for (let i = 0; i < 2; i++) { const st: Stop[] = []; p.doors.forEach((_, j) => { const d = p.doors[(i + j) % p.doors.length]; for (const s of [1, -1]) st.push({ x: d.x + d.nx * 1.4 - d.nz * 0.9 * s, z: d.z + d.nz * 1.4 + d.nx * 0.9 * s }); const m = sights[(i * 4 + j * 3) % Math.max(1, sights.length)]; if (m) st.push(m); }); K.folk.loops.push(st); }
    folk.anchors.push(...K.folk.anchors); folk.loops.push(...K.folk.loops);
    pour(k.s, K.s);
    floors.push({ y, ring: lv ? polys[0] : null, blocks, folk });
    // a can hung over the bridge, and others in the corners
    if (lv) k.can((b0 + b1) / 2, 0, y + 1.7); k.can(-esc0 * (hl - 2.4), (lv % 2 ? 1 : -1) * (hw - 2.6), y + 0.9);
  }

  // ---- hoardings to paint: the big one at the end of the top floor, and a few tags on the way
  const hang = (q: (typeof blank)[number], s: number, w: number, big: boolean) => k.board(q.a[0] + q.t[0] * s, q.a[1] + q.t[1] * s, q.n[0], q.n[1], w, w / 2, Y(q.lv) + (big ? 0.6 : 0.95) + w / 4, 0.16, big, Y(q.lv), C.trim, tint[q.lv % tint.length]);
  const ends = blank.filter((q) => q.end && q.lv === n - 1 && q.L > 8); if (ends.length) hang(ends[0], ends[0].L / 2, Math.min(ends[0].L - 4, 6.6), true);
  let tags = 0; for (let lv = 0; lv < n; lv++) { const q = blank.filter((b) => b.lv === lv && !b.end && b.L > 9)[lv % 2]; if (q && tags < 3) { hang(q, q.L * (lv % 2 ? 0.3 : 0.68), 3.1, false); tags++; } }

  const sky: GlassRoof = { cx, cz, ang, A, B, y: y0, rise, mesh, panes };
  const room: Room = {
    ...box, polys, kind: 'mall', name: p.name, look: 'mall', group: new THREE.Group(), folk: { anchors: [], loops: [], rings: [] }, floors, boards: k.boards, cans: k.cans, sky, rides, pads, steps,
    doors: p.doors.map((d) => ({ x: d.x, z: d.z, nx: d.nx, nz: d.nz, y: d.y, w: d.s1 - d.s0, top: d.top })), y0: Math.min(p.floor, ...p.doors.map((d) => d.y)), y1: top - 0.05,
  };
  return { room, near: k, glass, far, roof };
}

/** a stall on wheels: a counter to grind under a striped roof */
function stall(k: Kit, own: Own, world: World, u: number, v: number, y: number, C: typeof LOOKS.mall, c: C3, g: number) {
  k.box(u, v, 1.25, 0.6, y + 0.12, y + 0.95, c); k.box(u, v, 1.35, 0.7, y + 0.95, y + 1.03, C.trim);
  for (const a of [-0.8, 0.8]) for (const b of [-0.62, 0.62]) k.box(u + a, v + b, 0.2, 0.04, y, y + 0.36, C.rib);
  for (const a of [-1.25, 1.25]) k.box(u + a, v, 0.05, 0.05, y + 1, y + 2.7, C.rib);
  for (let i = 0; i < 6; i++) { const a = u - 1.5 + i * 0.5, q = i % 2 ? C.trim : c; for (const e of [-1, 1]) k.quad([k.W(a, v, y + 3.05), k.W(a + 0.5, v, y + 3.05), k.W(a + 0.5, v + e * 0.95, y + 2.62), k.W(a, v + e * 0.95, y + 2.62)], q, e > 0 ? 1 : 0.88); }
  for (let i = 0; i < 4; i++) k.box(u - 0.9 + i * 0.6, v, 0.2, 0.3, y + 1.03, y + 1.28, [hex('#ff8ac0'), hex('#ffd23a'), hex('#8fd0ff'), hex('#7ac24a')][i]);
  const [x, , z] = k.W(u, v, 0); own(new Oriented(x, z, k.ang, y, -1.3, 1.3, -0.65, 0.65, (a, b) => (Math.abs(a) > 1.17 && Math.abs(b) < 0.08 ? 2.7 : Math.abs(a) < 1.1 && Math.abs(b) < 0.3 ? 1.28 : 1.05), 'stall'));
  for (const e of [-1, 1]) world.addRail(new Rail(new THREE.Vector3(...(k.W(u - 1.3, v + e * 0.65, y + 1.07) as C3)), new THREE.Vector3(...(k.W(u + 1.3, v + e * 0.65, y + 1.07) as C3)), 'stall', 'coping'));
  k.who('vendor', u, v + g * 1.1, y, 0, -g, { v: 0, look: 'apron' }); k.who('browser', u - 0.5, v - g * 1.2, y, 0, g, { p: 0.9 }); k.who('queuer', u + 0.7, v - g * 1.3, y, 0, g, { p: 0.6, carry: 'bags' });
}

/** a table with a stool at each end, somebody on most of them */
function table(k: Kit, own: Own, world: World, u: number, v: number, y: number, C: typeof LOOKS.mall, c: C3) {
  k.box(u, v, 0.42, 0.42, y + 0.68, y + 0.75, C.trim); k.box(u, v, 0.06, 0.06, y, y + 0.68, C.rib);
  for (const g of [-1, 1]) { k.box(u + g * 0.75, v, 0.2, 0.2, y + 0.38, y + 0.46, c); k.box(u + g * 0.75, v, 0.04, 0.04, y, y + 0.38, C.rib); k.who('diner', u + g * 0.72, v, y, -g, 0, { v: g > 0 ? 0 : 1, p: 0.75 }); }
  const [x, , z] = k.W(u, v, 0); own(new Oriented(x, z, k.ang, y, -0.95, 0.95, -0.42, 0.42, (a) => (Math.abs(a) < 0.45 ? 0.75 : 0.46), 'table'));
}
