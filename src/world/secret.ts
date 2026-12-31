import * as THREE from 'three';
import type { MapData, Building } from '../geo/mapdata';
import { World, Oriented, Rail, qpProfile } from './collision';
import type { RoadIndex } from './props';
import { pointInRing, ringCentroid, bounds, type Pts } from '../geo/geom';
import { soup, type Soup } from '../render/soup';
import { spanned } from './garage';
import { quad, shellOf } from './mall';
import { Kit, boxIn, waysOut, roomPolys, passages, wallRide, hex, bench, LOOKS, type RoomPlan, type RoomCtx, type Room, type Own, type Other, type Street, type C3, type V2 } from './interiors';

// Rooms nobody tells you about: an indoor skate bowl, and a club with its own music. They're behind
// plain doors on the quiet side of plain buildings, a lamp over the door and an arrow sprayed beside
// it all there is to go by; or down through a hatch somebody's left open on the roof. They aren't on
// the map until you've been in (src/game/secrets.ts).

const DW = 1.3, DOOR_H = 2.7, HATCH = 1.15, RIM = 0.3;
/** how much of the wall either side of the street door goes with it */
const SIDE = 2.1;
/** the bowl's quarter pipes: how round, how high, and how wide the ledge behind the lip */
const R = 2.7, LIP = 2.2, LEDGE = 1.1;

export type SecretKind = 'bowl' | 'club';

/** a small dark dance floor of coloured squares, lit to the beat */
export interface DanceFloor { col: THREE.BufferAttribute; nu: number; nv: number }

// ---------------------------------------------------------------------------------------------
// planning
// ---------------------------------------------------------------------------------------------

export function planSecrets(md: MapData, world: World, roads: RoadIndex, other: Other, street: Street, tagsIn: Map<Building, string[]>, taken: Map<Building, unknown>, out: Map<Building, RoomPlan>, want: number) {
  const at = (b: Building) => { const [x, z] = ringCentroid(b.outer); return { x, z, d: Math.hypot(x, z) }; };
  const seed = (b: Building) => { const q = at(b); return ((((Math.floor(q.x * 3) * 73856093) ^ (Math.floor(q.z * 3) * 19349663)) >>> 0) % 997) / 997; };
  const list = md.buildings.filter((b) => b.area >= 230 && b.area <= 1700 && !b.part && !b.solid && !b.landmark && !b.name && !b.use && b.minHeight <= 0.5 && !b.arena && !b.holes.length && !taken.has(b) && !out.has(b) && !tagsIn.has(b)
    && (!b.roofShape || b.roofShape === 'flat') && !(b.height < 6.8) && !(b.height > 24) && !/^(house|detached|semidetached_house|bungalow|terrace|farm|church|cathedral|chapel|mosque|temple|synagogue|shrine|prison|garage|garages|parking|roof|hut|shed|greenhouse|school|hospital|civic|government)$/.test(b.kind));
  // somewhere you'd pass, but not on the doorstep; the lower the roof the better
  const like = (b: Building) => { const d = at(b).d; return -Math.abs(d - 230) / 60 - (isFinite(b.height) ? Math.max(0, b.height - 9) * 0.25 : 0) + seed(b) * 3 + Math.min(b.area, 700) / 350; };
  list.sort((a, b) => like(b) - like(a));
  const first: SecretKind = Math.abs(Math.round(md.proj.lat0 * 1e4) + Math.round(md.proj.lon0 * 1e4)) % 2 ? 'bowl' : 'club';
  // (one of each before another of either; a second go carries on where the first left off)
  const have = [...out.values()].filter((r) => r.kind === 'bowl' || r.kind === 'club').length, turn: SecretKind[] = want === 1 ? [first] : have ? [first, first === 'bowl' ? 'club' : 'bowl'] : ['bowl', 'club'];
  for (let i = have; i < want; i++) {
    const kind = turn[i % turn.length];
    let best: { s: number; p: RoomPlan } | null = null, good = 0;
    for (const b of list.slice(0, 160)) {
      if (good >= 8) break;
      if (out.has(b)) continue;
      const c = at(b);
      if ([...out.values()].some((r) => { const q = at(r.b); return Math.hypot(q.x - c.x, q.z - c.z) < (r.kind === 'bowl' || r.kind === 'club' ? 190 : 45); })) continue;
      const q = planSecret(b, kind, world, roads, other, street);
      if (!q || spanned(b, md, other)) continue;
      good++;
      const s = q.s + like(b) * 0.8;
      if (!best || s > best.s) best = { s, p: q.p };
    }
    if (best) out.set(best.p.b, best.p);
  }
}

function planSecret(b: Building, kind: SecretKind, world: World, roads: RoadIndex, other: Other, street: Street): { s: number; p: RoomPlan } | null {
  const [MU, MV, LU, LV] = kind === 'bowl' ? [24, 15, 14, 10.4] : [20, 13, 12.5, 8.6], box = boxIn(b, other, MU, MV, 30);
  if (!box) return null;
  const { W, u0, u1, v0, v1 } = box, longU = u1 - u0 >= v1 - v0, du = Math.min(u1 - u0, longU ? MU : MV), dv = Math.min(v1 - v0, longU ? MV : MU);
  if (Math.max(du, dv) < LU || Math.min(du, dv) < LV) return null;
  const [cx, cz] = W((u0 + u1) / 2, (v0 + v1) / 2), ang = box.ang + (longU ? 0 : Math.PI / 2), hl = (longU ? du : dv) / 2, hw = (longU ? dv : du) / 2;
  let best: { s: number; p: RoomPlan } | null = null;
  // (the quietest side, not the nearest)
  for (const q of waysOut(b, world, other, street, cx, cz, ang, hl, hw, DW, 14, DOOR_H)) {
    const d = q.d, s = Math.min(16, roads.clearance(d.x + d.nx * 3, d.z + d.nz * 3, true)) * 0.7 + Math.min(12, roads.clearance(d.x, d.z)) * 0.2 - d.len * 0.25 + (du * dv) / 80;
    if (!best || s > best.s) best = { s, p: { b, kind, look: kind, name: '', doors: [d], hall: { cx, cz, ang, hl, hw }, hw: DW, floor: d.y, clear: kind === 'bowl' ? 7.4 : 5.4, need: kind === 'bowl' ? 7.3 : 6 } };
  }
  return best;
}

const ceiling = (p: RoomPlan, top: number) => Math.min(p.floor + p.clear, top - 0.45);
/** where the hatch is, in the room's frame: over the flat of the bowl, or the club's dance floor */
const hatchAt = (p: RoomPlan): V2 => (p.kind === 'bowl' ? [0, 0] : [djEnd(p) * p.hall!.hl * 0.12, 0]);
/** which side of the room its door's in: along u (1, -1) or along v */
function doorSide(p: RoomPlan) { const { ang } = p.hall!, d = p.doors[0], u = d.nx * Math.cos(ang) + d.nz * Math.sin(ang), v = -d.nx * Math.sin(ang) + d.nz * Math.cos(ang); return Math.abs(u) > Math.abs(v) ? { u: Math.sign(u), v: 0 } : { u: 0, v: Math.sign(v) }; }
/** the decks are at the end away from the door, whichever wall that's in */
const djEnd = (p: RoomPlan) => { const { cx, cz, ang } = p.hall!, d = p.doors[0], x = (d.C[0] + d.D[0]) / 2 - cx, z = (d.C[1] + d.D[1]) / 2 - cz; return x * Math.cos(ang) + z * Math.sin(ang) > 0 ? -1 : 1; };

export function secretHole(p: RoomPlan): Pts { const [u, v] = hatchAt(p); return quad(p, u - HATCH, u + HATCH, v - HATCH, v + HATCH); }
export function secretItems(p: RoomPlan): number[] { const [u, v] = hatchAt(p), q = quad(p, u, u, v, v); return [q[0], q[1], HATCH * 1.6 + 1.2]; }

// ---------------------------------------------------------------------------------------------
// building
// ---------------------------------------------------------------------------------------------

export interface SecretBuild { room: Room; near: Kit; far: Kit; roof: Kit; floor?: Soup; tiles?: [number, number]; beams?: Soup; ball?: { x: number; y: number; z: number; r: number } }

export function buildSecret(p: RoomPlan, ctx: RoomCtx, own: Own): SecretBuild {
  const { world, top } = ctx, { cx, cz, ang, hl, hw } = p.hall!, k = new Kit(cx, cz, ang), far = new Kit(cx, cz, ang), roof = new Kit(cx, cz, ang), C = LOOKS[p.look], y = p.floor, ceil = ceiling(p, top), polys = roomPolys(p), bb = bounds(polys.flat());
  const box = { minX: bb.minX, maxX: bb.maxX, minZ: bb.minZ, maxZ: bb.maxZ }, d = p.doors[0], [hu, hv] = hatchAt(p);
  d.top = Math.min(d.top, ceil - 0.4);
  shellOf(p, ctx, own, polys, secretHole(p), ceil);
  { const L = d.s1 - d.s0; world.addFacade(d.x, d.z, (d.B[0] - d.A[0]) / L, (d.B[1] - d.A[1]) / L, d.nx, d.nz, L + SIDE * 2, 1.6, d.y, d.top + 1.6, 'doorway'); } // (nobody's sign over the arrow)

  // the hatch: a kerb round it, its lid thrown back, and a shaft down to the ceiling
  for (const [u, v, a, b] of [[hu, hv - HATCH - 0.1, HATCH + 0.2, 0.1], [hu, hv + HATCH + 0.1, HATCH + 0.2, 0.1], [hu - HATCH - 0.1, hv, 0.1, HATCH], [hu + HATCH + 0.1, hv, 0.1, HATCH]]) roof.box(u, v, a, b, top, top + RIM, C.accent);
  { const e = hv + HATCH + 0.2; for (const o of [0, 0.08]) roof.quad([roof.W(hu - HATCH, e + o, top + RIM), roof.W(hu + HATCH, e + o, top + RIM), roof.W(hu + HATCH, e + 0.75 + o, top + RIM + 2.1), roof.W(hu - HATCH, e + 0.75 + o, top + RIM + 2.1)], o ? hex('#6a6480') : hex('#8a84a0'), 1); }
  // (nothing else gets put on it)
  { const [x, , z] = k.W(hu, hv, 0), o = new Oriented(x, z, ang, top, -HATCH - 1.2, HATCH + 1.2, -HATCH - 1.2, HATCH + 1.6, () => 2, 'hatch'); (o as { soft?: boolean }).soft = true; own(o); }
  const sh = (u0: number, v0: number, u1: number, v1: number) => k.quad([k.W(u0, v0, ceil), k.W(u1, v1, ceil), k.W(u1, v1, top + RIM), k.W(u0, v0, top + RIM)], C.trim, [0.6, 0.6, 0.95, 0.95]);
  sh(hu - HATCH, hv - HATCH, hu + HATCH, hv - HATCH); sh(hu - HATCH, hv + HATCH, hu + HATCH, hv + HATCH); sh(hu - HATCH, hv - HATCH, hu - HATCH, hv + HATCH); sh(hu + HATCH, hv - HATCH, hu + HATCH, hv + HATCH);
  // the ceiling, round it
  for (const [a, b, c, e] of [[-hl, hl, -hw, hv - HATCH], [-hl, hl, hv + HATCH, hw], [-hl, hu - HATCH, hv - HATCH, hv + HATCH], [hu + HATCH, hl, hv - HATCH, hv + HATCH]]) k.quad([k.W(a, c, ceil), k.W(b, c, ceil), k.W(b, e, ceil), k.W(a, e, ceil)], C.ceil, 0.9);
  for (let u = -hl + 1.5; u < hl; u += 3) k.box(u, 0, 0.12, hw, ceil - 0.28, ceil - 0.02, C.rib); // (joists)

  // the floor and four walls, with a gap at the door
  const nu = Math.round(hl), nv = Math.round(hw);
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = -hl + (2 * hl * i) / nu, b = a + (2 * hl) / nu, c = -hw + (2 * hw * j) / nv, e = c + (2 * hw) / nv; k.quad([k.W(a, c, y + 0.01), k.W(b, c, y + 0.01), k.W(b, e, y + 0.01), k.W(a, e, y + 0.01)], (i + j) % 2 ? C.floorB : C.floorA, 0.95); }
  const loc = (x: number, z: number): V2 => [(x - cx) * k.c + (z - cz) * k.n, -(x - cx) * k.n + (z - cz) * k.c], S = doorSide(p), dm = loc((d.C[0] + d.D[0]) / 2, (d.C[1] + d.D[1]) / 2);
  const walls = [[-hl, -hw, hl, -hw, 0, 1], [hl, -hw, hl, hw, -1, 0], [hl, hw, -hl, hw, 0, -1], [-hl, hw, -hl, -hw, 1, 0]].map(([u0, v0, u1, v1, iu, iv]) => {
    const L = Math.hypot(u1 - u0, v1 - v0), tu = (u1 - u0) / L, tv = (v1 - v0) / L, isDoor = iu ? S.u === -iu : S.v === -iv, m = (dm[0] - u0) * tu + (dm[1] - v0) * tv;
    const P = (s: number, o: number, yy: number) => k.W(u0 + tu * s + iu * o, v0 + tv * s + iv * o, yy);
    const spans: V2[] = isDoor ? [[0, m - DW], [m + DW, L]] : [[0, L]];
    const strip = (a: number, b: number, h0: number, h1: number, o: number, c: C3, g: number | number[] = 1) => { if (b - a > 0.02) k.quad([P(a, o, h0), P(b, o, h0), P(b, o, h1), P(a, o, h1)], c, g); };
    for (const [a, b] of spans) { strip(a, b, y, y + 1.1, 0, C.dado, [0.75, 0.75, 0.95, 0.95]); strip(a, b, y + 1.1, ceil, 0, C.wall, [0.85, 0.85, 1, 1]); strip(a, b, y + 1.1, y + 1.2, 0.04, C.trim); const q = P(a, 0, 0), e = P(b, 0, 0), i = P(a, 1, 0); wallRide(world, q[0], q[2], e[0], e[2], i[0] - q[0], i[2] - q[2], y, ceil); }
    if (isDoor) { strip(m - DW, m + DW, d.top, ceil, 0, C.wall, 0.95); for (const g of [-1, 1]) strip(m + g * DW - (g < 0 ? 0.2 : 0), m + g * DW + (g < 0 ? 0 : 0.2), y, d.top + 0.2, 0.08, C.accent); strip(m - DW, m + DW, d.top, d.top + 0.2, 0.08, C.accent); }
    return { L, m, isDoor, P, spans, strip, iu, iv, tu, tv, u0, v0 };
  });
  passages(k, p, C, y);
  const hang = (w: (typeof walls)[number], s: number, wide: number, big: boolean, base: number) => { const q = w.P(s, 0, 0), i = w.P(s, 1, 0); k.board(q[0], q[2], i[0] - q[0], i[2] - q[2], wide, wide / 2, base + wide / 4 + (big ? 0.5 : 0.95), 0.12, big, base, C.trim, C.accent); };

  const more = p.kind === 'bowl' ? bowl() : club();

  far.quad([[d.C[0], d.y - 0.3, d.C[1]], [d.D[0], d.y - 0.3, d.D[1]], [d.D[0], d.top, d.D[1]], [d.C[0], d.top, d.C[1]]], hex('#241c38'), 1);
  far.quad([k.W(hu - HATCH, hv - HATCH, top + 0.06), k.W(hu + HATCH, hv - HATCH, top + 0.06), k.W(hu + HATCH, hv + HATCH, top + 0.06), k.W(hu - HATCH, hv + HATCH, top + 0.06)], C.glow, 0.6);
  const room: Room = {
    ...box, polys, kind: p.kind, name: p.kind === 'bowl' ? 'THE BOWL' : 'THE CLUB', look: p.look, group: new THREE.Group(), folk: k.folk, boards: k.boards, cans: k.cans, secret: p.kind as SecretKind, found: false,
    doors: [{ x: d.x, z: d.z, nx: d.nx, nz: d.nz, y: d.y, w: d.s1 - d.s0, top: d.top, side: SIDE }], y0: Math.min(y, d.y), y1: ceil, hatch: { x: k.W(hu, hv, 0)[0], z: k.W(hu, hv, 0)[2], y: top }, music: more.music,
  };
  return { room, near: k, far, roof, ...more.extra };

  // --- a wooden bowl: quarter pipes round three sides, meeting in the corners; the door's in the fourth
  function bowl(): { music?: Room['music']; extra: Partial<SecretBuild> } {
    const q = qpProfile(R, LIP, LEDGE), N = 9, wood = [hex('#f0c890'), hex('#e4b478')], edge = hex('#ff5c8a'), pipes = walls.filter((w) => !w.isDoor);
    /** how far a pipe's lip is from each end of its wall: all the way at the door's side, a pipe's width at a corner */
    const ends = (w: (typeof walls)[number]) => { const i = walls.indexOf(w); return [walls[(i + 3) % 4].isDoor ? 0 : 1, walls[(i + 1) % 4].isDoor ? 0 : 1]; };
    for (const w of pipes) {
      const [e0, e1] = ends(w), [x, , z] = w.P(w.L / 2, q.len, 0), out = Math.atan2(-(w.iu * k.n + w.iv * k.c), -(w.iu * k.c - w.iv * k.n));
      own(new Oriented(x, z, out, y, 0, q.len, -w.L / 2, w.L / 2, (u) => q.f(u), 'qp', true));
      const at = (u: number) => q.len - u, hOf = (u: number) => y + Math.min(LIP, q.f(Math.max(0, u)));
      for (let i = 0; i < N; i++) { // (round in even steps of the arc)
        const A = Math.acos((R - LIP) / R), u0 = Math.sin((A * i) / N) * R, u1 = Math.sin((A * (i + 1)) / N) * R, a = at(u0), b = at(u1), L = w.L;
        k.quad([w.P(a * e0, a, hOf(u0) + 0.012), w.P(L - a * e1, a, hOf(u0) + 0.012), w.P(L - b * e1, b, hOf(u1) + 0.012), w.P(b * e0, b, hOf(u1) + 0.012)], i === N - 1 ? edge : i === N - 3 ? hex('#22b8cf') : wood[i % 2], 0.8 + 0.2 * Math.cos((A * i) / N));
      }
      k.quad([w.P(LEDGE * e0, LEDGE, y + LIP), w.P(w.L - LEDGE * e1, LEDGE, y + LIP), w.P(w.L, 0, y + LIP), w.P(0, 0, y + LIP)], C.dado, 1);
      const a = w.P(LEDGE * e0 + 0.05, LEDGE, y + LIP + 0.05), b = w.P(w.L - LEDGE * e1 - 0.05, LEDGE, y + LIP + 0.05);
      world.addRail(new Rail(new THREE.Vector3(...(a as C3)), new THREE.Vector3(...(b as C3)), 'coping', 'coping'));
      const cu = (w.u0 + w.tu * (LEDGE * e0 + w.L - LEDGE * e1) / 2) + w.iu * LEDGE, cv = (w.v0 + w.tv * (LEDGE * e0 + w.L - LEDGE * e1) / 2) + w.iv * LEDGE;
      k.box(cu, cv, (w.L - LEDGE * (e0 + e1)) / 2, 0.06, y + LIP - 0.02, y + LIP + 0.08, hex('#e8ecf6'), Math.atan2(w.tv, w.tu));
      // where a pipe stops at the door's wall there's nothing to see behind it; people along the ledge, legs over the lip
      for (let s = LEDGE * e0 + 1.4, i = 0; s < w.L - LEDGE * e1 - 1; s += 1.25, i++) if ((i * 5 + walls.indexOf(w)) % 7 < 4) k.who('diner', w.u0 + w.tu * s + w.iu * (LEDGE - 0.12), w.v0 + w.tv * s + w.iv * (LEDGE - 0.12), y + LIP - 0.48, w.iu, w.iv, { v: i % 3, p: 0.75 });
      // a painted wall: chevrons running round it, and a stripe under them
      { const cols = [hex('#ff5c8a'), hex('#ffc83a'), hex('#22b8cf'), hex('#fff6e0')], h0 = y + LIP + 1, h1 = Math.min(ceil - 1.4, h0 + 2.3), m = (h0 + h1) / 2, n = Math.round(w.L / 1.5), S0 = w.L / n; w.strip(0, w.L, h0 - 0.4, h0 - 0.18, 0.02, cols[3]);
        for (let i = 0; i < n; i++) { const a = i * S0, t = S0 * 0.52, q = S0 * 0.4, L = Math.min(a + q + t, w.L), M = Math.min(a + t, w.L); k.quad([w.P(a, 0.02, h0), w.P(M, 0.02, h0), w.P(L, 0.02, m), w.P(Math.min(a + q, w.L), 0.02, m)], cols[(i + pipes.indexOf(w)) % 3]); k.quad([w.P(Math.min(a + q, w.L), 0.02, m), w.P(L, 0.02, m), w.P(M, 0.02, h1), w.P(a, 0.02, h1)], cols[(i + pipes.indexOf(w)) % 3], 0.9); } }
      // lamps strung along the wall
      for (let s = 1.2; s < w.L - 0.8; s += 2.2) { w.strip(s - 0.22, s + 0.22, ceil - 1.05, ceil - 0.75, 0.1, C.glow); }
    }
    // the flat: a low box to grind if there's room for one beside the way in
    const flat = { u: hl - q.len, v: hw - q.len };
    if (Math.min(flat.u, flat.v) > 2 && Math.max(flat.u, flat.v) > 4.4) {
      const lu = flat.u > flat.v, a = lu ? 1.5 : 0.45, b = lu ? 0.45 : 1.5, pu = lu ? -flat.u * 0.55 : 0, pv = lu ? 0 : -flat.v * 0.55;
      k.box(pu, pv, a, b, y, y + 0.36, wood[1]); k.box(pu, pv, a + 0.03, b + 0.03, y + 0.34, y + 0.4, edge);
      const [x, , z] = k.W(pu, pv, 0); own(new Oriented(x, z, ang, y, -a, a, -b, b, () => 0.4, 'box'));
      for (const g of [-1, 1]) { const A = lu ? k.W(pu - a, pv + g * b, y + 0.42) : k.W(pu + g * a, pv - b, y + 0.42), B = lu ? k.W(pu + a, pv + g * b, y + 0.42) : k.W(pu + g * a, pv + b, y + 0.42); world.addRail(new Rail(new THREE.Vector3(...(A as C3)), new THREE.Vector3(...(B as C3)), 'box', 'coping')); }
    }
    // the door's wall: the big board on the longer side of the door, a tag on the other, and people leaning about
    const w = walls.find((q) => q.isDoor)!, [l, r] = [w.m - DW, w.L - w.m - DW], sideL = l >= r, long = Math.max(l, r), clear = q.len * 0.6;
    const wide = Math.min(6.4, long - clear - 0.8), s = sideL ? l - 0.6 - wide / 2 : w.m + DW + 0.6 + wide / 2;
    if (wide > 1.8) { hang(w, s, wide, wide > 3.8, y); for (let i = 0; i < 3; i++) k.who('kibitz', ...inward(w, s + (i - 1) * 1.1, 2.4 + (i % 2) * 0.5), y, w.iu, w.iv, { p: 0.75, carry: i === 1 ? 'cup' : 'none' }); }
    // and a tag up on the ledge, for whoever can get there
    const back = pipes.find((e) => e.iu === -w.iu && e.iv === -w.iv)!; hang(back, back.L / 2, 2.6, false, y + LIP);
    k.can(0, 0, y + 1.6); { const [u, v] = inward(back, back.L / 2, LEDGE + 0.3); k.can(u, v, y + LIP + 1.9); }
    return { extra: {} };
  }
  function inward(w: (typeof walls)[number], s: number, o: number): V2 { return [w.u0 + w.tu * s + w.iu * o, w.v0 + w.tv * s + w.iv * o]; }

  // --- a club: a floor of lights, somebody at the decks, a bar down one side
  function club(): { music?: Room['music']; extra: Partial<SecretBuild> } {
    const e = djEnd(p), neon = [hex('#ff3fa4'), hex('#22e4ff'), hex('#b4ff3a'), hex('#ffb52e')], ink = hex('#17102c'), solid = (u: number, v: number, a: number, b: number, h: number, name: string) => { const [x, , z] = k.W(u, v, 0); own(new Oriented(x, z, ang, y, -a, a, -b, b, () => h, name)); };
    const rail = (u0: number, v0: number, u1: number, v1: number, h: number, name: string) => world.addRail(new Rail(new THREE.Vector3(...(k.W(u0, v0, y + h) as C3)), new THREE.Vector3(...(k.W(u1, v1, y + h) as C3)), name, 'coping'));
    // the stage across the end, the decks on it, a wall of speakers either side
    const D = 2.4, su = e * (hl - D / 2), H = 0.55, half = hw, wing = Math.min(hw - 0.2, 3.9); // (wall to wall: no slot down the side of it to get wedged in)
    k.box(su, 0, D / 2, half, y, y + H, ink); k.box(su - e * 0.02, 0, D / 2, half + 0.02, y + H - 0.1, y + H, neon[0]); solid(su, 0, D / 2, half, H, 'stage'); rail(e * (hl - D), 0.7 - half, e * (hl - D), half - 0.7, H + 0.03, 'stage');
    k.box(su - e * 0.55, 0, 0.4, 1.35, y + H, y + H + 1, ink); k.box(su - e * 0.55, 0, 0.44, 1.4, y + H + 1, y + H + 1.06, hex('#c9ccdc')); solid(su - e * 0.55, 0, 0.4, 1.35, H + 1.05, 'decks');
    for (const g of [-1, 1]) { k.drum(su - e * 0.55, g * 0.75, 0.3, 0.3, y + H + 1.06, y + H + 1.12, hex('#3a3352'), 12); { const [x, , z] = k.W(su - e * 0.55, g * 0.75, 0); k.spins.push({ kind: 'record', x, y: y + H + 1.12, z, w: 3.5 }); } }
    for (let i = 0; i < 5; i++) { const v = -1 + i * 0.5, u = su - e * 0.96; k.quad([k.W(u, v - 0.2, y + H + 0.15), k.W(u, v + 0.2, y + H + 0.15), k.W(u, v + 0.2, y + H + 0.4 + (i % 3) * 0.2), k.W(u, v - 0.2, y + H + 0.4 + (i % 3) * 0.2)], neon[i % 4]); }
    k.who('clerk', su + e * 0.35, 0, y + H, -e, 0, { v: 2 });
    for (const g of [-1, 1]) { const v = g * (wing - 0.65), u = su - e * 0.3, f = u - e * 0.52; k.box(u, v, 0.5, 0.62, y + H, y + H + 2.3, ink); solid(u, v, 0.5, 0.62, H + 2.3, 'speakers'); for (const [q, r] of [[0.5, 0.42], [1.35, 0.36], [1.98, 0.2]]) { k.disc(f, v, y + H + q, r, hex('#4a4266'), true); k.disc(f - e * 0.02, v, y + H + q, r * 0.45, neon[g > 0 ? 0 : 1], true); } }
    // neon behind the decks: rings one inside the other
    for (let i = 0; i < 3; i++) { const r = Math.min(1.7, (ceil - y - H - 1.2) / 2) - i * 0.36, yy = y + H + 1.1 + Math.min(1.7, (ceil - y - H - 1.2) / 2); k.disc(e * (hl - 0.06 - i * 0.04), 0, yy, r, neon[i], true, 24); k.disc(e * (hl - 0.08 - i * 0.04), 0, yy, r - 0.1, hex('#24163f'), true, 24); }
    // the floor of lights
    const fu = Math.min(4, (2 * hl - D - 2.6) / 2), fv = Math.min(3.5, hw - 1.9), fm = e * (hl - D - 0.7 - fu), nu = Math.round(fu * 1.25), nv = Math.round(fv * 1.25), T = soup();
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = fm - fu + (2 * fu * i) / nu, b = a + (2 * fu) / nu, c = -fv + (2 * fv * j) / nv, d = c + (2 * fv) / nv, o = 0.04; const Q = [k.W(a + o, c + o, y + 0.035), k.W(b - o, c + o, y + 0.035), k.W(b - o, d - o, y + 0.035), k.W(a + o, d - o, y + 0.035)]; for (const q of [0, 1, 2, 0, 2, 3]) { T.pos.push(Q[q][0], Q[q][1], Q[q][2]); T.nor.push(0, 1, 0); T.uv.push(0, 0); T.col.push(1, 1, 1); } }
    k.quad([k.W(fm - fu - 0.12, -fv - 0.12, y + 0.022), k.W(fm + fu + 0.12, -fv - 0.12, y + 0.022), k.W(fm + fu + 0.12, fv + 0.12, y + 0.022), k.W(fm - fu - 0.12, fv + 0.12, y + 0.022)], ink);
    for (let u = fm - fu + 0.7, i = 0; u < fm + fu - 0.3; u += 1.25, i++) for (let v = -fv + 0.6 + (i % 2) * 0.55, j = 0; v < fv - 0.3; v += 1.2, j++) k.who('dancer', u, v, y, e, ((i + j) % 3) - 1, { p: 0.72 });
    // the ball, and beams down from the ceiling
    const by = ceil - 1.1, ball = k.W(fm, 0, by); k.box(fm, 0, 0.02, 0.02, by, ceil, C.rib);
    const beams = soup();
    [[-0.7, -0.6], [0.7, -0.6], [-0.7, 0.6], [0.7, 0.6]].forEach(([a, b], i) => { const t = [fm + a * fu, b * fv, ceil - 0.35], f = [fm + a * fu * 0.2, -b * fv * 0.9, y + 0.06], c = neon[i], n = 8; k.box(t[0], t[1], 0.16, 0.16, ceil - 0.45, ceil - 0.05, ink);
      for (let j = 0; j < n; j++) { const t0 = (j / n) * 6.2832, t1 = ((j + 1) / n) * 6.2832, P = (q: number[], r: number, t: number) => k.W(q[0] + Math.cos(t) * r, q[1] + Math.sin(t) * r, q[2]), Q = [P(t, 0.1, t0), P(t, 0.1, t1), P(f, 1, t1), P(f, 1, t0)]; for (const q of [0, 1, 2, 0, 2, 3]) { const g = q < 2 ? 0.14 : 0.02; beams.pos.push(Q[q][0], Q[q][1], Q[q][2]); beams.nor.push(0, 1, 0); beams.uv.push(0, 0); beams.col.push(c[0] * g, c[1] * g, c[2] * g); } } });
    // the bar, down whichever long side the door isn't in
    const g = S.v > 0 ? -1 : 1, bu0 = -e * (hl - 1.6), len = Math.min(5.4, 2 * hl - D - 3), bm = bu0 + (e * len) / 2, bv = g * (hw - 1.7);
    if (hw > 4) {
      k.box(bm, bv, len / 2, 0.32, y, y + 1.02, ink); k.box(bm, bv, len / 2 + 0.06, 0.4, y + 1.02, y + 1.1, C.bench); k.quad([k.W(bm - len / 2, bv - g * 0.33, y + 0.2), k.W(bm + len / 2, bv - g * 0.33, y + 0.2), k.W(bm + len / 2, bv - g * 0.33, y + 0.3), k.W(bm - len / 2, bv - g * 0.33, y + 0.3)], neon[1]);
      solid(bm, bv, len / 2, 0.36, 1.1, 'bar'); rail(bm - len / 2, bv - g * 0.38, bm + len / 2, bv - g * 0.38, 1.12, 'bar');
      for (const h of [1.3, 1.85]) { k.box(bm, g * (hw - 0.16), len / 2, 0.16, y + h, y + h + 0.05, C.bench); for (let i = 0; i < len * 3.4; i++) { const u = bm - len / 2 + 0.2 + i * 0.29; if (u < bm + len / 2 - 0.1) k.box(u, g * (hw - 0.18), 0.045, 0.045, y + h + 0.05, y + h + 0.26 + (i % 3) * 0.05, neon[(i * 3 + (h > 1.5 ? 1 : 0)) % 4]); } }
      for (const o of [-0.25, 0.28]) k.who('clerk', bm + o * len, bv + g * 0.72, y, 0, -g, { v: o > 0 ? 0 : 1 });
      for (let i = 0, u = bm - len / 2 + 0.6; u < bm + len / 2 - 0.3; u += 0.95, i++) k.who('queuer', u, bv - g * 0.78, y, 0, g, { p: 0.6, carry: i % 2 ? 'cup' : 'none' });
    }
    // seats along the other side, and the regulars
    const ov = -g * (hw - 0.62); for (const u of [bm - 1.2, bm + 1.6]) if (Math.abs(ov - dm[1]) > 1.2 || Math.abs(u - dm[0]) > 3.4) bench(k, own, world, u, ov, 1.1, 0.3, y, neon[0], C.rib, 0);
    for (let i = 0; i < 4; i++) k.who('kibitz', bu0 + e * (1 + (i >> 1) * 1.6), (i % 2 ? 0.5 : -0.5) * g + (i >> 1) * 0.5, y, 0, i % 2 ? -g : g, { p: 0.7, carry: 'cup' });
    // lines of neon round the walls
    for (const w of walls) for (const [a, b] of w.spans) { w.strip(a, b, y + 2.5, y + 2.56, 0.05, neon[0]); w.strip(a, b, y + 2.75, y + 2.79, 0.05, neon[1]); const n = Math.floor((b - a) / 1.9); for (let i = 0; i < n; i++) { const m = a + ((b - a) * (i + 0.5)) / n; w.strip(m - 0.35, m + 0.35, y + 0.05, y + 2.45, 0.02, neon[(i + walls.indexOf(w)) % 3], [0.75, 0.75, 0.12, 0.12]); } } // (lamps at the foot of the wall)
    const end = walls.find((w) => w.iu === e)!, sd = walls.find((w) => w.iv === g)!; // (the end the decks aren't at, and the side they're not serving on)
    if (!end.isDoor) hang(end, end.L / 2, Math.min(5.2, end.L - 3), end.L > 7.4, y); else if (sd.L > 9) { const s = sd.isDoor && Math.abs(sd.m - sd.L * 0.3) < 4 ? sd.L * 0.72 : sd.L * 0.3; hang(sd, s, 2.8, false, y); }
    k.can(fm, 0, y + 1.7); k.can(su + e * 0.2, hw > 5 ? wing + 0.6 : (1.4 + wing - 1.27) / 2, y + H + 1.1); // (on the stage, beside the decks)
    const at = k.W(su, 0, y + 1.5);
    return { music: { x: at[0], y: at[1], z: at[2] }, extra: { floor: T, tiles: [nu, nv], beams, ball: { x: ball[0], y: ball[1], z: ball[2], r: 0.42 } } };
  }
}

/** how much of a street wall there is either side of a door, up to `most` */
function besideDoor(p: RoomPlan, most: number): V2 {
  const d = p.doors[0], L = d.s1 - d.s0, ex = (d.B[0] - d.A[0]) / L, ez = (d.B[1] - d.A[1]) / L, r = p.b.outer, n = r.length / 2;
  let a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, q = [i, j].map((k) => { const x = r[k * 2] - d.A[0], z = r[k * 2 + 1] - d.A[1]; return { s: x * ex + z * ez, o: Math.abs(-x * ez + z * ex) }; });
    if (q[0].o > 0.12 || q[1].o > 0.12) continue; // (not in line with it)
    const lo = Math.min(q[0].s, q[1].s), hi = Math.max(q[0].s, q[1].s);
    if (lo < 0.2 && hi > L - 0.2) { a = Math.max(a, -lo); b = Math.max(b, hi - L); }
  }
  return [Math.min(most, a), Math.min(most, b)];
}

/** the door from outside: a plain steel frame in a stretch of plain wall, a lamp over it, and an arrow somebody's sprayed on the wall beside it */
export function backDoor(k: Kit, p: RoomPlan) {
  const d = p.doors[0], L = d.s1 - d.s0, ex = (d.B[0] - d.A[0]) / L, ez = (d.B[1] - d.A[1]) / L, C = LOOKS[p.look], steel = hex('#4a4660');
  const wx = -ez, wz = ex, g = wx * d.nx + wz * d.nz > 0 ? 1 : -1, nx = wx * g, nz = wz * g, [ra, rb] = besideDoor(p, SIDE), flip = ra < 1.85 && rb > ra;
  // (the other way about where there's only wall for the arrow on the other side)
  const P = (s: number, o: number, y: number) => { const t = flip ? L - s : s; return [d.A[0] + ex * t + nx * o, y, d.A[1] + ez * t + nz * o]; }, left = flip ? rb : ra, right = flip ? ra : rb;
  const bar = (a: number, b: number, y0: number, y1: number, o: number, c: C3, m = 1) => { k.quad([P(a, o, y0), P(b, o, y0), P(b, o, y1), P(a, o, y1)], c, m); for (const s of [a, b]) k.quad([P(s, 0, y0), P(s, o, y0), P(s, o, y1), P(s, 0, y1)], c, m * 0.7); k.quad([P(a, 0, y1), P(b, 0, y1), P(b, o, y1), P(a, o, y1)], c, m); k.quad([P(a, 0, y0), P(b, 0, y0), P(b, o, y0), P(a, o, y0)], c, m * 0.6); };
  // the wall round it, whatever the building has there: bricked up and painted over, a coping along the top
  { const top = d.top + 1.35, y0 = d.y - 0.6, wall = hex('#5d5676'), course = hex('#524b69'), o = 0.05, flat = (a: number, b: number, h0: number, h1: number, c: C3, z = o) => { if (b - a > 0.05 && h1 - h0 > 0.05) k.quad([P(a, z, h0), P(b, z, h0), P(b, z, h1), P(a, z, h1)], c, 1); };
    flat(-left, 0, y0, d.top, wall); flat(L, L + right, y0, d.top, wall); flat(-left, L + right, d.top, top, wall);
    for (let y = d.y + 0.35, i = 0; y < top - 0.2; y += 0.55, i++) for (let s = -left + 0.15 + (i % 2) * 0.6; s < L + right - 0.75; s += 1.7) if ((i * 7 + Math.round(s * 3)) % 3 && (y > d.top + 0.1 || s + 0.6 < 0 || s > L)) flat(s, s + 0.6, y, y + 0.2, course, o + 0.01);
    if (left + right > 0.3) bar(-left, L + right, top - 0.1, top, 0.14, steel, 0.9); }
  bar(-0.16, 0, d.y - 0.4, d.top + 0.16, 0.12, steel, 0.8); bar(L, L + 0.16, d.y - 0.4, d.top + 0.16, 0.12, steel, 0.8); bar(-0.16, L + 0.16, d.top, d.top + 0.18, 0.14, steel, 0.9);
  // (the door itself, folded back against the wall)
  if (right > 1.5) { bar(L + 0.2, L + 1.5, d.y + 0.05, d.top - 0.05, 0.1, hex('#8a84a0'), 0.8); bar(L + 1.2, L + 1.3, d.y + 1.05, d.y + 1.25, 0.16, C.glow, 0.9); }
  // the lamp
  bar(L / 2 - 0.05, L / 2 + 0.05, d.top + 0.5, d.top + 0.58, 0.5, steel, 0.8); bar(L / 2 - 0.24, L / 2 + 0.24, d.top + 0.42, d.top + 0.54, 0.62, steel, 0.7); bar(L / 2 - 0.16, L / 2 + 0.16, d.top + 0.3, d.top + 0.42, 0.56, C.accent, 1.2);
  // the arrow: a tail and two barbs, a bit wobbly
  const a = (s0: number, y0: number, s1: number, y1: number, w: number) => { const l = Math.hypot(s1 - s0, y1 - y0), px = (-(y1 - y0) / l) * w, py = ((s1 - s0) / l) * w; k.quad([P(s0 - px, 0.075, y0 - py), P(s1 - px, 0.075, y1 - py), P(s1 + px, 0.075, y1 + py), P(s0 + px, 0.075, y0 + py)], C.accent); };
  if (left > 1.85) { a(-1.75, d.y + 1.62, -0.55, d.y + 1.5, 0.07); a(-0.5, d.y + 1.5, -0.88, d.y + 1.8, 0.065); a(-0.5, d.y + 1.5, -0.92, d.y + 1.22, 0.065); }
  // (or over the door, pointing down at it, where the wall stops short)
  else { const m = L / 2 + 0.75, y = d.top; a(m, y + 1.1, m, y + 0.45, 0.06); a(m, y + 0.4, m - 0.25, y + 0.68, 0.055); a(m, y + 0.4, m + 0.25, y + 0.68, 0.055); }
}
