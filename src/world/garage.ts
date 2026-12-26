import * as THREE from 'three';
import type { MapData, Building } from '../geo/mapdata';
import { World, PolySurface, Oriented, Rail } from './collision';
import { pointInRing, ringCentroid, bounds, type Pts } from '../geo/geom';
import { mulberry32 } from '../core/math';
import { face } from './civic';
import { Kit, boxIn, waysOut, roomPolys, hallFloor, wallRide, hex, inside, LOOKS, type RoomPlan, type RoomCtx, type Room, type Floor, type Folk, type Own, type Other, type Street, type C3, type V2, type Stop } from './interiors';

// Parking garages you can skate up through. The street floor is a hall with ways in off the street;
// over it every floor covers the whole footprint and is open all round behind a waist-high parapet.
// Two ramps run side by side up the middle and take turns: one climbs from this floor to the next,
// the other from there to the one after, back the other way. So the way up is a spiral, a ramp and a
// U-turn a floor, and it comes out on the roof, which is where the roof lines (lines.ts) like to start.
//
//   side view    ___________/‾‾‾        from above   +--------------------------+
//               ‾‾‾\________    3                    |  bays      bays          |
//               ___________/‾‾‾ 2                    |  [ even ramps  ->      ] |
//               ‾‾‾\________    1                    |  [ <-       odd ramps  ] |
//               street _____/   0                    |  bays      bays   [lift] |

const SLAB = 0.35, PARAPET = 1.05, DOOR_H = 3.3, DW = 2.9, STOREY = 3.7;

export interface GaragePlan {
  /** a ramp's length and width */
  R: number; W: number;
  /** the lift and stairs, in the ramps' frame: a solid box all the way up, with a hut on the roof */
  lift: { u: number; v: number; hu: number; hv: number };
  /** a gap left in a parapet upstairs with a kicker behind it, out over the street */
  jump?: { edge: number; s: number; x: number; z: number; nx: number; nz: number };
  /** which of the colour schemes */
  scheme: number;
  /** where the last ramp comes out on the roof, once that's known */
  exit?: { x: number; z: number };
  /** the hole in the roof over the last ramp */
  hole?: Pts;
}

/** paint schemes: the building's stripe, and a colour for each floor so you know where you left the car */
const SCHEMES: { stripe: string; floors: string[] }[] = [
  { stripe: '#ff8a2e', floors: ['#ff8a2e', '#22b8cf', '#ff4f8b', '#7ac24a', '#8a5ad8', '#ffc21a'] },
  { stripe: '#22a8b8', floors: ['#22a8b8', '#ffb52e', '#e8475a', '#5a7ae0', '#58b86a', '#d85ac0'] },
  { stripe: '#e8475a', floors: ['#e8475a', '#ffc83a', '#3aa88a', '#8a6ae0', '#ff8a4a', '#2f8bff'] },
];

// ---------------------------------------------------------------------------------------------
// planning
// ---------------------------------------------------------------------------------------------

/** (a car park mapped inside one of these is in its basement) */
const HOME = /^(hotel|apartments|residential|dormitory|hospital|house|retail|mall|office)$/;

/** `most`: how many there should be by now, out of plain blocks too if it comes to that; 0: a few of what the map has, or one if it has none */
export function planGarages(md: MapData, world: World, other: Other, street: Street, tagsIn: Map<Building, string[]>, taken: Map<Building, unknown>, out: Map<Building, RoomPlan>, built: number, most: number) {
  const fits = (b: Building) => b.area >= 600 && b.area < 14000 && !b.part && !b.solid && !b.landmark && b.minHeight <= 0.5 && b.kind !== 'roof' && !b.arena && !b.holes.length && !taken.has(b) && !out.has(b)
    && (!b.roofShape || b.roofShape === 'flat') && !(b.height < 6.4) && !(b.height > 46);
  const at = (b: Building) => { const [x, z] = ringCentroid(b.outer); return { x, z, d: Math.hypot(x, z) }; };
  // the middling ones first: three to six floors is a good climb, eleven is a commute
  const like = (b: Building) => -at(b).d / 40 - Math.abs((isFinite(b.height) ? b.height : 12) - 17) * 0.7 - (isFinite(b.height) ? 0 : 6);
  const real = md.buildings.filter((b) => fits(b) && (b.use === 'parking' || b.kind === 'parking' || (!b.name && !b.use && !HOME.test(b.kind) && (tagsIn.get(b) ?? []).includes('parking')))).sort((a, b) => like(b) - like(a)).slice(0, 24);
  // where there's none on the map, but cars and big plain blocks: one of those is a garage
  const cars = md.roads.reduce((n, r) => { if (r.car && r.width >= 6) for (let i = 2; i < r.pts.length; i += 2) n += Math.hypot(r.pts[i] - r.pts[i - 2], r.pts[i + 1] - r.pts[i - 1]); return n; }, 0) / (2 * md.half);
  const plain = cars > 4 && built > 1 ? md.buildings.filter((b) => fits(b) && !b.use && !b.name && !(tagsIn.get(b) ?? []).length && b.area < 5000 && !(b.height < 10) && !(b.height > 30)
    && /^(yes|commercial|retail|office|industrial|warehouse|building)?$/.test(b.kind)).sort((a, b) => like(b) - like(a)).slice(0, 16) : [];
  const want = most || (built > 4 ? (real.length > 7 ? 3 : 2) : 1);
  let made = [...out.values()].filter((p) => p.kind === 'garage').length;
  const go = (list: Building[], most: number) => {
    for (const gap of [230, 110, 45]) for (const b of list) {
      if (made >= most) return;
      if (out.has(b) || dead.has(b)) continue;
      const c = at(b);
      if ([...out.values()].some((r) => { const q = at(r.b); return Math.hypot(q.x - c.x, q.z - c.z) < (r.kind === 'garage' ? gap : Math.min(gap, 60)); })) continue;
      const p = spanned(b, md, other) ? null : planGarage(b, world, other, street, md.half);
      if (!p) { dead.add(b); continue; }
      p.garage!.scheme = made % SCHEMES.length;
      out.set(b, p); made++;
    }
  };
  const dead = new Set<Building>();
  go(real, want);
  if (most) go(plain, most); else if (!made) go(plain, 1);
}

/** something the map puts over it or through it: a tower standing on top, a footbridge or a railway through its floors */
export function spanned(b: Building, md: MapData, other: Other) {
  const q = bounds(b.outer), st = Math.max(2, Math.sqrt(b.area) / 24);
  let hit = 0, all = 0;
  for (let x = q.minX + st / 2; x < q.maxX; x += st) for (let z = q.minZ + st / 2; z < q.maxZ; z += st) if (pointInRing(x, z, b.outer)) { all++; if (other(x, z, b, Infinity)) hit++; }
  if (hit > all * 0.015) return true;
  for (const r of [...md.roads, ...md.railways]) {
    if (!r.bridge && !(r.layer > 0)) continue;
    for (let i = 2; i < r.pts.length; i += 2) {
      const L = Math.hypot(r.pts[i] - r.pts[i - 2], r.pts[i + 1] - r.pts[i - 1]), n = Math.ceil(L / 2);
      for (let k = 0; k <= n; k++) if (pointInRing(r.pts[i - 2] + ((r.pts[i] - r.pts[i - 2]) * k) / (n || 1), r.pts[i - 1] + ((r.pts[i + 1] - r.pts[i - 1]) * k) / (n || 1), b.outer)) return true;
    }
  }
  return false;
}

function planGarage(b: Building, world: World, other: Other, street: Street, half: number): RoomPlan | null {
  const box = boxIn(b, other, 70, 50, 40);
  if (!box) return null;
  const { W, u0, u1, v0, v1 } = box, longU = u1 - u0 >= v1 - v0;
  const L = Math.min(longU ? u1 - u0 : v1 - v0, 70), D = Math.min(longU ? v1 - v0 : u1 - u0, 50);
  if (L < 26.5 || D < 13.2) return null;
  const [cx, cz] = W((u0 + u1) / 2, (v0 + v1) / 2), ang = box.ang + (longU ? 0 : Math.PI / 2), hl = L / 2, hw = D / 2;
  // the ramps: as gentle as there's room for with a turning circle at each end
  const R = Math.min(22, L - 12.4), RW = Math.min(4.8, Math.max(3.7, D * 0.24));
  let hiT = -Infinity, loT = Infinity;
  for (let i = 0; i < b.outer.length; i += 2) { const j = (i + 2) % b.outer.length; for (const t of [0, 0.25, 0.5, 0.75]) { const y = world.terrainAt(b.outer[i] + (b.outer[j] - b.outer[i]) * t, b.outer[i + 1] + (b.outer[j + 1] - b.outer[i + 1]) * t); hiT = Math.max(hiT, y); loT = Math.min(loT, y); } }
  const found = waysOut(b, world, other, street, cx, cz, ang, hl, hw, DW, 16, DOOR_H);
  // (as many ways in as are level with the same floor)
  let best: { y: number; set: typeof found } | null = null;
  for (const f of found) {
    const set = found.filter((q) => Math.abs(q.d.y - f.d.y) < 0.24 + (q.d.len + f.d.len) * 0.11), y = set.reduce((t, q) => t + q.d.y, 0) / set.length;
    const ok = set.filter((q) => Math.abs(q.d.y - y) <= 0.14 + q.d.len * 0.12);
    // (uphill, the street mustn't come up past the parapet of the floor above)
    if (hiT > y + STOREY + 0.5 || loT < y - 4.5 || !ok.length) continue;
    if (!best || ok.length > best.set.length) best = { y, set: ok };
  }
  if (!best) return null;
  const doors = best.set.slice(0, 3).map((q) => q.d);
  // the lift in the corner furthest from the doors
  const c = Math.cos(ang), s = Math.sin(ang), lift = { u: 0, v: 0, hu: 1.5, hv: Math.min(2.6, hw - RW - 1.2) };
  let bd = -1;
  for (const gu of [1, -1]) for (const gv of [1, -1]) {
    const u = gu * (hl - 1.9), v = gv * (hw - lift.hv - 0.35), x = cx + u * c - v * s, z = cz + u * s + v * c;
    const d = Math.min(...doors.map((q) => Math.hypot(x - (q.C[0] + q.D[0]) / 2, z - (q.C[1] + q.D[1]) / 2)));
    if (d > bd) { bd = d; lift.u = u; lift.v = v; }
  }
  const g: GaragePlan = { R, W: RW, lift, scheme: 0 };
  // somewhere to jump out: over a door, across open street
  for (const d of doors) {
    let clear = Math.abs(d.x + d.nx * 24) < half - 6 && Math.abs(d.z + d.nz * 24) < half - 6;
    for (let k = 1; k < 15 && clear; k += 1.5) for (const l of [-2.5, 2.5]) { const x = d.x + d.nx * k - d.nz * l, z = d.z + d.nz * k + d.nx * l; if (other(x, z, b, 40) || !isNaN(world.waterAt(x, z)) || Math.abs(world.terrainAt(x, z) - d.y) > 2.5) { clear = false; break; } }
    if (clear) { g.jump = { edge: d.edge, s: (d.s0 + d.s1) / 2, x: d.x, z: d.z, nx: d.nx, nz: d.nz }; break; }
  }
  return { b, kind: 'garage', look: 'garage', name: b.name ?? '', doors, hall: { cx, cz, ang, hl, hw }, hw: DW, floor: best.y, clear: STOREY, need: 7, garage: g };
}

// ---------------------------------------------------------------------------------------------
// building
// ---------------------------------------------------------------------------------------------

/** how many floors under the roof, and how high each is */
const storeys = (h: number) => { const n = Math.max(2, Math.min(12, Math.round(h / STOREY))); return { n, F: h / n }; };

/** how high the solid wall of the street floor goes: what's above it is open */
export const garageWall = (p: RoomPlan, top: number) => p.floor + storeys(top - p.floor).F + PARAPET;

/** which side of the middle ramp k is on, and which way it climbs */
const sideOf = (k: number) => (k % 2 ? 1 : -1);

export function garageHole(p: RoomPlan, top: number) {
  const { cx, cz, ang } = p.hall!, g = p.garage!, { n } = storeys(top - p.floor), k = n - 1, s = sideOf(k), c = Math.cos(ang), q = Math.sin(ang);
  const W = (u: number, v: number): V2 => [cx + u * c - v * q, cz + u * q + v * c];
  g.exit = (([x, z]) => ({ x, z }))(W(-s * (g.R / 2 + 2.6), s * g.W / 2));
  return (g.hole = holeRing(W, g, s));
}
const holeRing = (W: (u: number, v: number) => V2, g: GaragePlan, s: number): Pts => {
  const a = g.R / 2 - 0.03, v0 = s > 0 ? 0.03 : -g.W + 0.03, v1 = v0 + g.W - 0.06;
  return [...W(-a, v0), ...W(a, v0), ...W(a, v1), ...W(-a, v1)];
};

/** what stands on the roof over the ramps and the lift, [x, z, r] each, for whoever puts things there later */
export function garageItems(p: RoomPlan): number[] {
  const { cx, cz, ang } = p.hall!, g = p.garage!, c = Math.cos(ang), q = Math.sin(ang), out: number[] = [];
  const put = (u: number, v: number, r: number) => out.push(cx + u * c - v * q, cz + u * q + v * c, r);
  for (let u = -g.R / 2 + 1; u <= g.R / 2 - 1 + 0.01; u += (g.R - 2) / 6) put(u, 0, g.W * 0.98);
  put(g.lift.u, g.lift.v, Math.hypot(g.lift.hu, g.lift.hv));
  return out;
}

export function buildGarage(p: RoomPlan, ctx: RoomCtx, own: Own): { room: Room; near: Kit; far: Kit } {
  const { world, top } = ctx, g = p.garage!, { cx, cz, ang, hl, hw } = p.hall!, { R, W, lift } = g, { n, F } = storeys(top - p.floor);
  const k = new Kit(cx, cz, ang), far = new Kit(cx, cz, ang), P2 = (u: number, v: number): V2 => { const [x, , z] = k.W(u, v, 0); return [x, z]; };
  const C = LOOKS.garage, S = SCHEMES[g.scheme], tone = (lv: number) => hex(S.floors[lv % S.floors.length]), stripe = hex(S.stripe);
  const ring = p.b.outer, m = ring.length / 2, polys = roomPolys(p), bb = bounds(ring), box = { minX: bb.minX, maxX: bb.maxX, minZ: bb.minZ, maxZ: bb.maxZ };
  const Y = (lv: number) => p.floor + lv * F, rnd = mulberry32(((cx * 73856093) ^ (cz * 19349663)) >>> 0);
  for (const d of p.doors) d.top = Math.min(d.top, Y(1) - SLAB - 0.2);

  // ---- what's solid
  // the street floor's walls: solid from its box out to the street
  own(new PolySurface(ring, polys, Y(1), 'garage wall'));
  p.doors.forEach((d, i) => own(new PolySurface(polys[i + 1], [], Y(1), 'garage deck', true, Y(1) - d.top)));
  own({ ...box, name: 'interior floor', height: (x, z) => (polys.some((q) => pointInRing(x, z, q)) ? hallFloor(p, x, z) : -Infinity) });
  own({ ...box, name: 'interior', soft: true, height: (x, z) => (polys.some((q) => pointInRing(x, z, q)) ? hallFloor(p, x, z) + 3 : -Infinity) });
  for (const d of p.doors) {
    const o = new Oriented(d.x + d.nx * 2.2, d.z + d.nz * 2.2, Math.atan2(d.nz, d.nx), d.y, -2.2, 2.2, -p.hw - 0.4, p.hw + 0.4, () => 2, 'doorway');
    (o as { soft?: boolean }).soft = true; own(o);
    const L = d.s1 - d.s0; world.addFacade(d.x, d.z, (d.B[0] - d.A[0]) / L, (d.B[1] - d.A[1]) / L, d.nx, d.nz, L + 1.6, 1.6, d.y, d.top + 2, 'doorway');
  }
  /** something standing on floor lv: solid down to it, and not there for the floors below */
  const stands = (lv: number, u: number, v: number, turn: number, u0: number, u1: number, v0: number, v1: number, prof: (u: number, v: number) => number, name: string, thick = SLAB) => {
    const [x, z] = P2(u, v), o = new Oriented(x, z, ang + turn, Y(lv), u0, u1, v0, v1, prof, name, false, true);
    o.from = Y(lv) - 1.2; o.under = thick; return own(o);
  };
  const post = (u: number, v: number, hu: number, hv: number, h: number, name: string) => { const [x, z] = P2(u, v); own(new Oriented(x, z, ang, p.floor, -hu, hu, -hv, hv, () => h, name)); };
  for (let lv = 1; lv <= n; lv++) own(new PolySurface(ring, [holeRing(P2, g, sideOf(lv - 1))], Y(lv), lv === n ? 'roof' : 'garage deck', true, SLAB));
  for (let lv = 0; lv < n; lv++) { const s = sideOf(lv); stands(lv, 0, 0, 0, -R / 2 - 0.02, R / 2 + 0.02, s > 0 ? 0 : -W, s > 0 ? W : 0, (u) => F * Math.max(0, Math.min(1, (u * -s + R / 2) / R)), 'ramp'); }
  // nobody else's things go over the ramps on the roof
  { const o = new Oriented(cx, cz, ang, top, -R / 2 - 2.6, R / 2 + 2.6, -W - 1, W + 1, () => 2, 'garage ramps'); (o as { soft?: boolean }).soft = true; own(o); }
  post(lift.u, lift.v, lift.hu, lift.hv, top - p.floor + 2.7, 'lift');

  // ---- floors, ceilings, the hole's edges
  const flat = (R0: Pts, holes: Pts[], y: number, c: C3, shade: number) => {
    const V = (q: Pts) => { const a: THREE.Vector2[] = []; for (let i = 0; i < q.length; i += 2) a.push(new THREE.Vector2(q[i], q[i + 1])); return a; };
    const ct = V(R0), hs = holes.map(V), all = ct.concat(...hs);
    for (const t of THREE.ShapeUtils.triangulateShape(ct, hs)) { const [a, b2, c2] = t.map((i) => [all[i].x, y, all[i].y]); k.quad([a, b2, c2, c2], c, shade); }
  };
  for (const [i, q] of polys.entries()) if (!i) flat(q, [], Y(0) + 0.01, C.floorA, 0.95);
  for (let lv = 1; lv <= n; lv++) {
    const h = holeRing(P2, g, sideOf(lv - 1));
    if (lv < n) flat(ring, [h], Y(lv) + 0.01, C.floorA, 0.98);
    if (lv > 1) flat(ring, [h], Y(lv) - SLAB, C.ceil, 0.9); else flat(polys[0], [h], Y(1) - SLAB, C.ceil, 0.9);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4, a = [h[i * 2], h[i * 2 + 1]], b = [h[j * 2], h[j * 2 + 1]]; k.quad([[a[0], Y(lv) - SLAB, a[1]], [b[0], Y(lv) - SLAB, b[1]], [b[0], Y(lv) + 0.01, b[1]], [a[0], Y(lv) + 0.01, a[1]]], tone(lv), 0.95); }
  }

  // ---- ramps, and the rails along them
  const V3 = (u: number, v: number, y: number) => new THREE.Vector3(...(k.W(u, v, y) as C3));
  const rail = (a: THREE.Vector3, b: THREE.Vector3) => {
    world.addRail(new Rail(a, b, 'garage rail', 'coping'));
    const d = b.clone().sub(a), l = d.length(), t = 0.05, sx = (-d.z / Math.hypot(d.x, d.z)) * t, sz = (d.x / Math.hypot(d.x, d.z)) * t, q = (e: THREE.Vector3, o: number, y: number) => [e.x + sx * o, e.y + y, e.z + sz * o];
    k.quad([q(a, -1, 0), q(b, -1, 0), q(b, 1, 0), q(a, 1, 0)], C.accent, 1); for (const o of [-1, 1]) k.quad([q(a, o, -0.1), q(b, o, -0.1), q(b, o, 0), q(a, o, 0)], C.accent, 0.8);
    return l;
  };
  const legs = (u0: number, v0: number, u1: number, v1: number, y: (t: number) => number) => { const l = Math.hypot(u1 - u0, v1 - v0), c = Math.max(1, Math.round(l / 2.6)); for (let i = 0; i <= c; i++) { const t = i / c, y0 = y(t); k.box(u0 + (u1 - u0) * t, v0 + (v1 - v0) * t, 0.035, 0.035, y0, y0 + 0.82, C.rib); } };
  const arrow = (u: number, v: number, du: number, dv: number, y: (u: number) => number, c: C3, z = 1) => {
    // a chevron on the floor, pointing along (du, dv)
    const Q = (a: number, b: number) => { const uu = u + (du * a - dv * b) * z, vv = v + (dv * a + du * b) * z; return k.W(uu, vv, y(uu)); };
    for (const o of [-1, 1]) k.quad([Q(0.6, 0), Q(0.05, 0), Q(-0.65, o * 0.7), Q(-0.1, o * 0.7)], c, 1);
  };
  for (let lv = 0; lv < n; lv++) {
    const s = sideOf(lv), dir = -s, y0 = Y(lv), at = (u: number) => y0 + F * Math.max(0, Math.min(1, (u * dir + R / 2) / R)), vo = s * W, a = -dir * R / 2, b = dir * R / 2, c = tone(lv + 1);
    k.quad([k.W(a, 0, y0 + 0.02), k.W(b, 0, Y(lv + 1) + 0.01), k.W(b, vo, Y(lv + 1) + 0.01), k.W(a, vo, y0 + 0.02)], C.floorB, 0.96);
    // the wedge under it, banded in the colour of the floor it goes to
    for (const v of [0, vo]) { k.quad([k.W(a, v, y0), k.W(b, v, y0), k.W(b, v, Y(lv + 1)), k.W(a, v, y0 + 0.02)], C.wall, v ? 0.86 : 0.76); k.quad([k.W(a, v + (v ? s : -s) * 0.012, y0 - 0.02), k.W(b, v + (v ? s : -s) * 0.012, Y(lv + 1) - 0.36), k.W(b, v + (v ? s : -s) * 0.012, Y(lv + 1)), k.W(a, v + (v ? s : -s) * 0.012, y0 + 0.02)], c, 0.95); }
    for (const t of [0.2, 0.5, 0.8]) arrow(a + (b - a) * t, vo / 2, dir, 0, (u) => at(u) + 0.045, C.accent, 1.25);
    for (const e of [0.16, W - 0.16]) k.quad([k.W(a, s * e - 0.06, y0 + 0.04), k.W(b, s * e - 0.06, Y(lv + 1) + 0.03), k.W(b, s * e + 0.06, Y(lv + 1) + 0.03), k.W(a, s * e + 0.06, y0 + 0.04)], C.trim, 1);
    // handrails up both edges of the ramp, and round the hole it comes up through
    // (just inside the ramp, so there's the hole over your head and not the edge of the floor)
    const eo = vo - s * 0.16, ho = vo + s * 0.1, ha = a - dir * 0.1;
    for (const v of [s * 0.16, eo]) { rail(V3(a, v, y0 + 0.9), V3(b, v, Y(lv + 1) + 0.9)); legs(a, v, b, v, (t) => y0 + F * t); }
    rail(V3(ha, ho, Y(lv + 1) + 0.9), V3(b, ho, Y(lv + 1) + 0.9)); legs(ha, ho, b, ho, () => Y(lv + 1));
    rail(V3(ha, 0, Y(lv + 1) + 0.9), V3(ha, ho, Y(lv + 1) + 0.9)); legs(ha, 0, ha, ho, () => Y(lv + 1));
    if (lv === n - 1) { rail(V3(ha, -s * 0.1, top + 0.9), V3(b, -s * 0.1, top + 0.9)); legs(ha, -s * 0.1, b, -s * 0.1, () => top); }
    // the U-turn at the top: round to the next ramp
    if (lv + 1 < n) { const e = b + dir * 2.7; arrow(e, vo * 0.35, 0, -s, () => Y(lv + 1) + 0.03, C.accent, 1.1); arrow(e, -vo * 0.35, 0, -s, () => Y(lv + 1) + 0.03, C.accent, 1.1); }
    // and the floor's number, to read on the way off the ramp
    digit(k, lv + 2, b + dir * 5, vo * 0.5 - s * 0.2, dir, Y(lv + 1) + 0.03, c);
  }

  // ---- the outside, and the parapets
  const shell = ctx.shell, con: C3 = [0.62 + ctx.wall[0] * 0.26, 0.61 + ctx.wall[1] * 0.26, 0.6 + ctx.wall[2] * 0.26], jumpAt = n > 2 ? 2 : 1;
  const edges: { ax: number; az: number; dx: number; dz: number; L: number; nx: number; nz: number }[] = [];
  for (let e = 0; e < m; e++) {
    const f = (e + 1) % m, ax = ring[e * 2], az = ring[e * 2 + 1], L = Math.hypot(ring[f * 2] - ax, ring[f * 2 + 1] - az);
    const dx = (ring[f * 2] - ax) / (L || 1), dz = (ring[f * 2 + 1] - az) / (L || 1);
    let nx = -dz, nz = dx; if (inside(p.b, ax + dx * L / 2 + nx * 0.05, az + dz * L / 2 + nz * 0.05)) { nx = -nx; nz = -nz; }
    edges.push({ ax, az, dx, dz, L, nx, nz });
    if (L < 0.05) continue;
    const at = (s: number, o: number, y: number) => [ax + dx * s + nx * o, y, az + dz * s + nz * o];
    const out = (s0: number, s1: number, y0: number, y1: number, c: C3, o = 0) => { if (s1 - s0 > 0.01 && y1 - y0 > 0.01) face(shell, [at(s0, o, y0), at(s1, o, y0), at(s1, o, y1), at(s0, o, y1)], [nx, 0, nz], c); };
    // the street floor: solid, with its doorways
    let s = 0; const dk: C3 = [con[0] * 0.86, con[1] * 0.86, con[2] * 0.88];
    for (const d of p.doors.filter((q) => q.edge === e).sort((a, b) => a.s0 - b.s0)) { out(s, d.s0, ctx.bottom, Y(1) - SLAB, dk); out(d.s0, d.s1, d.top, Y(1) - SLAB, dk); if (ctx.bottom < d.y) out(d.s0, d.s1, ctx.bottom, d.y, dk); s = d.s1; }
    out(s, L, ctx.bottom, Y(1) - SLAB, dk);
    const [mx, mz] = [ax + dx * L / 2, az + dz * L / 2];
    for (let lv = 1; lv <= n; lv++) {
      const y0 = Y(lv) - SLAB, y1 = lv < n ? Y(lv) + PARAPET : top, gap = g.jump && g.jump.edge === e && lv === jumpAt ? [g.jump.s - 2.6, g.jump.s + 2.6] : null;
      out(0, L, y0, Y(lv), con);
      for (const [a, b] of gap ? [[0, gap[0]], [gap[1], L]] : [[0, L]]) {
        if (lv === n || b - a < 0.1) continue;
        out(a, b, Y(lv), y1, con); out(a, b, y1 - 0.42, y1 - 0.2, stripe, 0.012);
        face(shell, [at(a, 0, y1), at(b, 0, y1), at(b, -0.2, y1), at(a, -0.2, y1)], [0, 1, 0], [con[0] * 1.05, con[1] * 1.05, con[2] * 1.05]);
        k.quad([at(a, -0.2, Y(lv)), at(b, -0.2, Y(lv)), at(b, -0.2, y1), at(a, -0.2, y1)], C.wall, [0.72, 0.72, 0.92, 0.92]); k.quad([at(a, -0.21, y1 - 0.36), at(b, -0.21, y1 - 0.36), at(b, -0.21, y1 - 0.18), at(a, -0.21, y1 - 0.18)], tone(lv), 0.95);
        if (b - a < 0.6) continue;
        const u = (a + b) / 2, [qx, , qz] = at(u, -0.1, 0), w = new Oriented(qx, qz, Math.atan2(dz, dx), Y(lv), -(b - a) / 2, (b - a) / 2, -0.12, 0.12, () => PARAPET, 'parapet', false, true);
        w.from = Y(lv) - 1.2; w.under = PARAPET + SLAB; own(w);
        if (b - a > 2) world.addRail(new Rail(new THREE.Vector3(...(at(a + 0.2, -0.1, y1 + 0.03) as C3)), new THREE.Vector3(...(at(b - 0.2, -0.1, y1 + 0.03) as C3)), 'parapet', 'coping'));
      }
      if (lv > 1) { // the dark of the floor below, seen from a long way off: its back wall, and its lamps
        const o = -1.3, z0 = Y(lv - 1) + PARAPET - 0.1, z1 = Y(lv) - SLAB + 0.02;
        far.quad([at(0, o, z0), at(L, o, z0), at(L, o, z1), at(0, o, z1)], hex('#8f8a9c'), [0.62, 0.62, 0.92, 0.92]); if (L > 6) far.quad([at(1, o + 0.03, z1 - 0.4), at(L - 1, o + 0.03, z1 - 0.4), at(L - 1, o + 0.03, z1 - 0.26), at(1, o + 0.03, z1 - 0.26)], C.glow, 0.95);
      }
    }
    for (const d of p.doors) if (d.edge === e) far.quad([at(d.s0, -0.8, d.y - 0.5), at(d.s1, -0.8, d.y - 0.5), at(d.s1, -0.8, d.top), at(d.s0, -0.8, d.top)], hex('#6a6680'), [0.6, 0.6, 0.9, 0.9]);
    // piers up the open floors
    const c = Math.max(1, Math.round(L / 8));
    if (L > 2) for (let i = 0; i <= c; i++) { const u = Math.max(0.22, Math.min(L - 0.22, (L * i) / c)); if (g.jump && g.jump.edge === e && Math.abs(u - g.jump.s) < 3) continue; const x = mx + dx * (u - L / 2) - nx * 0.21, z = mz + dz * (u - L / 2) - nz * 0.21, r = 0.2; const q = (a: number, b: number, y: number) => [x + dx * a + nx * b, y, z + dz * a + nz * b]; for (const [a0, b0, a1, b1, ux, uz] of [[-r, r, r, r, nx, nz], [-r, -r, r, -r, -nx, -nz], [-r, -r, -r, r, -dx, -dz], [r, -r, r, r, dx, dz]]) face(shell, [q(a0, b0, Y(1)), q(a1, b1, Y(1)), q(a1, b1, top - SLAB), q(a0, b0, top - SLAB)], [ux, 0, uz], [con[0] * 0.92, con[1] * 0.92, con[2] * 0.92]); }
  }

  // ---- the street floor's walls, and its passages out
  const H1 = Y(1) - SLAB, blank: { a: V2; b: V2; n: V2; L: number }[] = [];
  for (const [u0, v0, u1, v1, nu, nv] of [[-hl, -hw, hl, -hw, 0, 1], [hl, -hw, hl, hw, -1, 0], [hl, hw, -hl, hw, 0, -1], [-hl, hw, -hl, -hw, 1, 0]]) {
    const L = Math.hypot(u1 - u0, v1 - v0), a = P2(u0, v0), b = P2(u1, v1), tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L, I = P2(u0 + nu, v0 + nv), nn: V2 = [I[0] - a[0], I[1] - a[1]];
    const put = (s0: number, s1: number, y0: number, y1: number, o: number, c: C3, sh: number | number[]) => { if (s1 - s0 < 0.02) return; const q = (s: number, y: number) => [a[0] + tx * s + nn[0] * o, y, a[1] + tz * s + nn[1] * o]; k.quad([q(s0, y0), q(s1, y0), q(s1, y1), q(s0, y1)], c, sh); };
    const gaps = p.doors.map((d) => [d.C, d.D].map(([x, z]) => ({ s: (x - a[0]) * tx + (z - a[1]) * tz, o: Math.abs((x - a[0]) * nn[0] + (z - a[1]) * nn[1]), top: d.top }))).filter((q) => q.every((e) => e.o < 0.4)).map((q) => ({ s0: Math.min(q[0].s, q[1].s), s1: Math.max(q[0].s, q[1].s), top: q[0].top })).sort((x, y) => x.s0 - y.s0);
    let s = 0;
    for (const q of [...gaps, { s0: L, s1: L, top: H1 }]) {
      put(s, q.s0, Y(0), H1, 0, C.wall, [0.74, 0.74, 0.94, 0.94]); put(s, q.s0, Y(0) + 0.9, Y(0) + 1.25, 0.012, tone(0), 0.95); put(q.s0, q.s1, q.top, H1, 0, C.wall, 0.86);
      if (q.s0 - s > 3) { if (H1 - Y(0) > 3.2) wallRide(world, a[0] + tx * s, a[1] + tz * s, a[0] + tx * q.s0, a[1] + tz * q.s0, nn[0], nn[1], Y(0), H1 - 2.05); /* (a head's height under the ceiling) */ blank.push({ a: [a[0] + tx * s, a[1] + tz * s], b: [a[0] + tx * q.s0, a[1] + tz * q.s0], n: nn, L: q.s0 - s }); }
      s = q.s1;
    }
  }
  for (const d of p.doors) {
    const q = (a: V2, y: number) => [a[0], y, a[1]];
    k.quad([q(d.A, d.y + 0.01), q(d.B, d.y + 0.01), q(d.C, Y(0) + 0.01), q(d.D, Y(0) + 0.01)], C.floorB, 0.9); k.quad([q(d.A, d.top), q(d.B, d.top), q(d.C, d.top), q(d.D, d.top)], C.ceil, 0.8);
    for (const [a, b] of [[d.A, d.D], [d.B, d.C]] as const) { k.quad([q(a, d.y), q(b, Y(0)), q(b, d.top), q(a, d.top)], C.wall, 0.82); k.quad([q(a, d.y), q(b, Y(0)), q(b, Y(0) + 0.4), q(a, d.y + 0.4)], C.accent, 0.85); }
    // the frame outside, striped like a height bar
    const L = d.s1 - d.s0, ex = (d.B[0] - d.A[0]) / L, ez = (d.B[1] - d.A[1]) / L, O = (s: number, o: number, y: number) => [d.A[0] + ex * s + d.nx * o, y, d.A[1] + ez * s + d.nz * o];
    for (let i = 0; i < 10; i++) { const s0 = (L * i) / 10, s1 = (L * (i + 1)) / 10; k.quad([O(s0, 0.12, d.top - 0.02), O(s1, 0.12, d.top - 0.02), O(s1, 0.12, d.top + 0.26), O(s0, 0.12, d.top + 0.26)], i % 2 ? hex('#1c1828') : C.accent, 1); }
    for (const s of [-0.18, L]) k.quad([O(s, 0.1, d.y - 0.4), O(s + 0.18, 0.1, d.y - 0.4), O(s + 0.18, 0.1, d.top + 0.26), O(s, 0.1, d.top + 0.26)], C.accent, 0.95);
  }
  blades(far, k, p, Y, n, edges);

  // ---- the lift: a painted core with the floor's number on it, doors facing the ramps
  { const c0 = C.wall, g2 = Math.sign(lift.u);
    k.box(lift.u, lift.v, lift.hu, lift.hv, p.floor, top + 2.7, c0); k.box(lift.u, lift.v, lift.hu + 0.14, lift.hv + 0.14, top + 2.6, top + 2.78, stripe);
    for (let lv = 0; lv <= n; lv++) {
      const y = Y(lv); if (lv < n) k.box(lift.u, lift.v, lift.hu + 0.015, lift.hv + 0.015, y + 2.2, y + 2.55, tone(lv));
      const u = lift.u - g2 * 0.4, s = -Math.sign(lift.v), v = lift.v + s * (lift.hv + 0.03), q = (a: number, o: number, yy: number) => k.W(u + a, v + s * o, yy);
      k.quad([q(-0.62, 0, y), q(0.62, 0, y), q(0.62, 0, y + 2.1), q(-0.62, 0, y + 2.1)], hex('#8f9bb0'), [0.8, 0.8, 1, 1]); k.quad([q(-0.025, 0.01, y), q(0.025, 0.01, y), q(0.025, 0.01, y + 2.1), q(-0.025, 0.01, y + 2.1)], C.rib, 0.7);
    } }

  // ---- bays, the cars in them, and columns between
  const floors: Floor[] = [], mid = { u: R / 2 + 0.2, v: W + 0.2 };
  // the rows of bays down the middle of a wide one, between the bays round the edge and the ramps
  const lines: { v: number; two: boolean }[] = [], sees = (x: number, z: number): V2 => { const dx = x - cx, dz = z - cz; return [dx * k.c + dz * k.n, -dx * k.n + dz * k.c]; };
  let U1 = 0, V1 = 0; for (let e = 0; e < m; e++) { const [u, v] = sees(ring[e * 2], ring[e * 2 + 1]); U1 = Math.max(U1, Math.abs(u)); V1 = Math.max(V1, Math.abs(v)); }
  for (let v = W + 5, end = V1 - 10.6; v + 4.9 <= end;) { const two = v + 9.8 <= end; for (const g2 of [-1, 1]) lines.push({ v: g2 * (two ? v + 4.9 : v), two }); v += (two ? 9.8 : 4.9) + 5.4; }
  const posts = new Map<string, V2>();
  // (as far across as the floor goes on both sides, at each place along)
  const beams: [number, (lv: number) => number][] = [];
  for (let u = -U1 + 4, st = (2 * U1 - 8) / Math.max(1, Math.round((2 * U1 - 8) / 6.4)); u <= U1 - 3.9; u += st) {
    let w = 0; while (w < V1 && [1, -1].every((g2) => { const [x, z] = P2(u, g2 * (w + 0.5)); return pointInRing(x, z, ring); })) w += 0.5;
    beams.push([u, (lv) => (lv ? w - 0.2 : Math.abs(u) < hl ? Math.min(w, hw) : 0)]);
  }
  for (let lv = 0; lv <= n; lv++) {
    const folk: Folk = { anchors: [], loops: [], rings: [] }, blocks: Floor['blocks'] = [], y = Y(lv), R0: Pts = lv ? ring : polys[0];
    const block = (u: number, v: number, turn: number, hu: number, hv: number) => { const [x, z] = P2(u, v); blocks.push({ x, z, ang: ang + turn, hu, hv }); };
    block(0, 0, 0, mid.u, mid.v); block(lift.u, lift.v, 0, lift.hu, lift.hv);
    // (nothing so tall there's no room for you on top of it)
    // (under a low ceiling there may be no car you could still get over: that floor stands empty)
    const types = lv === n ? CARS : CARS.filter((q) => q.H + 1.5 <= F - SLAB + 0.08);
    const lane = lv === jumpAt && g.jump ? g.jump : null, placed: { u: number; v: number; e: number; car: boolean; a: number }[] = [];
    const len = R0.length / 2, fullness = lv === 0 ? 0.62 : lv === n ? 0.24 : 0.58 - 0.2 * (lv / n);
    const rows: { au: number; av: number; tu: number; tv: number; nu: number; nv: number; L: number; du: number; mid: boolean }[] = [];
    for (let e = 0; e < len; e++) {
      const f = (e + 1) % len, [au, av] = sees(R0[e * 2], R0[e * 2 + 1]), [bu, bv] = sees(R0[f * 2], R0[f * 2 + 1]), L = Math.hypot(bu - au, bv - av);
      if (L < 6) continue;
      const tu = (bu - au) / L, tv = (bv - av) / L; let nu = -tv, nv = tu;
      { const [x, z] = P2((au + bu) / 2 + nu * 0.3, (av + bv) / 2 + nv * 0.3); if (!pointInRing(x, z, R0)) { nu = -nu; nv = -nv; } }
      rows.push({ au, av, tu, tv, nu, nv, L, du: lv ? 2.95 : 2.7, mid: false });
    }
    for (const l of lines) for (const nv of l.two ? [1, -1] : [Math.sign(l.v)]) rows.push({ au: -U1 + 7, av: l.v, tu: 1, tv: 0, nu: 0, nv, L: 2 * U1 - 14, du: 2.5, mid: true });
    for (const [e, { au, av, tu, tv, nu, nv, L, du, mid: inner }] of rows.entries()) {
      const cnt = Math.floor((L - 0.8) / 2.6), s0 = (L - cnt * 2.6) / 2, turn = Math.atan2(nv, nu);
      let run = 0;
      for (let i = 0; i < cnt; i++) {
        const s = s0 + (i + 0.5) * 2.6, u = au + tu * s + nu * du, v = av + tv * s + nv * du, q = (a: number, b: number): V2 => [u + nu * a + tu * b, v + nv * a + tv * b];
        // the bay's corners: on the floor, off the ramps' aisle and their turning circles, clear of the lift
        const ok = [[-2.4, -1.2], [2.4, -1.2], [2.4, 1.2], [-2.4, 1.2], [2.4, 0]].every(([a, b]) => {
          const [x, z] = q(a, b), [wx, wz] = P2(x, z);
          return pointInRing(wx, wz, R0) && !(Math.abs(x) < R / 2 + 0.5 && Math.abs(z) < W + 3.1) && !(Math.abs(x) < R / 2 + 5.6 && Math.abs(z) < W + 0.8) && !(Math.abs(x - lift.u) < lift.hu + 1.5 && Math.abs(z - lift.v) < lift.hv + 1.5);
        }) && placed.every((o) => o.e === e || Math.hypot(o.u - u, o.v - v) > (inner && !rows[o.e].mid ? 8.6 : 4.1)) && (lv > 0 || p.doors.every((d) => { const [x, z] = sees((d.C[0] + d.D[0]) / 2, (d.C[1] + d.D[1]) / 2); return Math.hypot(x - u, z - v) > 5.9; }))
          && (!lane || (() => { const [wx, wz] = P2(u, v), o = -((wx - lane.x) * lane.nx + (wz - lane.z) * lane.nz), l = Math.abs(-(wx - lane.x) * lane.nz + (wz - lane.z) * lane.nx); return o > 20 || l > 4.6; })());
        if (!ok) { run = 0; continue; }
        const Q = (a: number, b: number, yy: number) => { const [x, z] = q(a, b); return k.W(x, z, yy); }, fl = y + (lv === n ? 0.03 : 0.025);
        for (const b of [-1.3, 1.3]) if (b > 0 || !run) k.quad([Q(-2.4, b - 0.05, fl), Q(2.4, b - 0.05, fl), Q(2.4, b + 0.05, fl), Q(-2.4, b + 0.05, fl)], C.trim, 1);
        // pillars down the middle rows, between one bay and the next
        if (inner && nv > 0 !== (av < 0 && !lines.some((l) => l.v === av && l.two)) && i % 3 === 1) { const [pu, pv] = q(-2.5, -1.3); posts.set(`${pu.toFixed(1)},${pv.toFixed(1)}`, [pu, pv]); }
        run++;
        const car = rnd() < fullness && types.length > 0; placed.push({ u, v, e, car, a: turn });
        if (car) {
          const type = types[Math.floor(rnd() * types.length)], nose = rnd() < 0.7 ? Math.PI : 0, a = turn + nose, o = (rnd() - 0.5) * 0.3, [cu, cv] = q(-0.1 + o, (rnd() - 0.5) * 0.2);
          parked(k, cu, cv, a, y + 0.02, type, hex(PAINTS[Math.floor(rnd() * PAINTS.length)]));
          const [c0, c1] = type.cab;
          stands(lv, cu, cv, a, -type.L / 2, type.L / 2, -type.W / 2, type.W / 2, (w) => (w > c0 && w < c1 ? type.H : type.hood), 'parked car', type.H + SLAB);
          block(cu, cv, a, type.L / 2, type.W / 2);
          // somebody getting their shopping in, or stood talking by it
          if (rnd() < 0.3 && lv < n) { const g2 = rnd() < 0.5 ? 1 : -1, [x, z] = q(3.1, g2 * 0.5); who(folk, k, 'kibitz', x, z, y, -nu, -nv, { p: 0.75 }); if (rnd() < 0.6) { const [x2, z2] = q(3.3, -g2 * 0.7); who(folk, k, 'kibitz', x2, z2, y, tu * g2, tv * g2, { p: 0.8 }); } }
        } else if (rnd() < 0.12) { // a low kerb left across an empty bay, a good height to slide
          k.box(u, v, 1.1, 0.22, y, y + 0.34, C.accent, turn + Math.PI / 2); k.box(u, v, 0.35, 0.225, y + 0.02, y + 0.35, hex('#1c1828'), turn + Math.PI / 2);
          stands(lv, u, v, turn + Math.PI / 2, -1.1, 1.1, -0.22, 0.22, () => 0.34, 'kerb', 0.34 + SLAB); block(u, v, turn + Math.PI / 2, 1.1, 0.22);
          world.addRail(new Rail(V3(u + tu * 1.1, v + tv * 1.1, y + 0.36), V3(u - tu * 1.1, v - tv * 1.1, y + 0.36), 'kerb', 'coping'));
        }
      }
    }
    // lamps down the aisles, and the light they throw on the floor
    if (lv < n) for (const g2 of [-1, 1]) {
      const v = g2 * (W + Math.min(2.2, (hw - W) / 2));
      for (let u = -hl + 3; u <= hl - 3; u += 5.4) { if (Math.abs(u - lift.u) < lift.hu + 1.4 && Math.abs(v - lift.v) < lift.hv + 0.5) continue; k.box(u, v, 1.15, 0.12, Y(lv + 1) - SLAB - 0.12, Y(lv + 1) - SLAB - 0.02, C.glow); const q = (a: number, b: number) => k.W(u + a, v + b, y + 0.016); k.quad([q(-1.9, -0.95), q(1.9, -0.95), q(1.9, 0.95), q(-1.9, 0.95)], C.floorB, 1.04); const h = (a: number, b: number) => k.W(u + a, v + b, Y(lv + 1) - SLAB - 0.008); k.quad([h(-2.1, -0.9), h(2.1, -0.9), h(2.1, 0.9), h(-2.1, 0.9)], C.floorB, 0.95); }
    }
    // daylight coming in over the parapets, and beams across the ceiling
    if (lv && lv < n) for (const E of edges) if (E.L > 5) { const t = Math.min(3.4, E.L * 0.3), q = (s: number, o: number) => [E.ax + E.dx * s - E.nx * o, y + 0.014, E.az + E.dz * s - E.nz * o]; k.quad([q(0.3, 0.22), q(E.L - 0.3, 0.22), q(E.L - t, t), q(t, t)], C.floorB, [1.13, 1.13, 0.94, 0.94]); }
    if (lv < n) for (const [u, half] of beams) for (const g2 of [-1, 1]) {
      const v0 = g2 * (Math.abs(u) < R / 2 + 0.6 ? W + 0.6 : 0), v1 = g2 * half(lv), y1 = Y(lv + 1) - SLAB, y0 = y1 - 0.24, q = (a: number, v: number, h: number) => k.W(u + a, v, h);
      if (Math.abs(v1 - v0) < 1) continue;
      k.quad([q(-0.18, v0, y0), q(0.18, v0, y0), q(0.18, v1, y0), q(-0.18, v1, y0)], C.ceil, 0.8); for (const a of [-0.18, 0.18]) k.quad([q(a, v0, y0), q(a, v1, y0), q(a, v1, y1), q(a, v0, y1)], C.ceil, 0.72);
    }
    // people: waiting for the lift, watching the street over the parapet, and going to and from their cars
    const su = -Math.sign(lift.v), lu = lift.u - Math.sign(lift.u) * 0.4, lfv = lift.v + su * lift.hv, stop = (u: number, v: number, wait = 0, du = 0, dv = 0): Stop => k.stop(u, v, wait, du, dv);
    if (lv < n) { who(folk, k, 'queuer', lu - 0.5, lfv + su * 1.2, y, 0, -su, { p: 0.6, carry: 'bags' }); who(folk, k, 'queuer', lu + 0.6, lfv + su * 1.5, y, 0, -su, { p: 0.45 }); }
    if (lv && lv < n) for (const E of edges) if (E.L > 9 && rnd() < 0.55) {
      const s = E.L * (0.2 + rnd() * 0.6), x = E.ax + E.dx * s - E.nx * 0.55, z = E.az + E.dz * s - E.nz * 0.55, [u, v] = sees(x, z);
      if (blocks.every((b) => Math.hypot(b.x - x, b.z - z) > 2.9) && !(lane && Math.hypot(x - lane.x, z - lane.z) < 5)) { const [du, dv] = [E.nx * k.c + E.nz * k.n, -E.nx * k.n + E.nz * k.c]; who(folk, k, 'leaner', u, v, y, du, dv, { p: 0.7, v: Math.floor(rnd() * 3) }); }
    }
    const cars = placed.filter((q) => q.car), park = (q: (typeof placed)[number], t: number) => stop(q.u + Math.cos(q.a) * 3.3, q.v + Math.sin(q.a) * 3.3, t, -Math.cos(q.a), -Math.sin(q.a));
    if (lv < n && cars.length > 1) for (let i = 0; i < (lv ? 1 : 2); i++) {
      const a = cars[Math.floor(rnd() * cars.length)], b = cars[Math.floor(rnd() * cars.length)], stops: Stop[] = [stop(lu + (i ? 1 : -0.8), lfv + su * 1.6, 3, 0, -su), park(a, 4)];
      if (a !== b) stops.push(park(b, 3));
      if (!lv) { const d = p.doors[i % p.doors.length]; for (const s of [1, -1]) stops.push({ x: d.x + d.nx * 1.4 - d.nz * 0.9 * s, z: d.z + d.nz * 1.4 + d.nx * 0.9 * s }); }
      folk.loops.push(stops);
    }
    // (a narrow one's lift has no room to wait by: round the ramps instead, by way of a door or a car)
    if (lv < n && hw - W < 7.5) {
      const q = [1, 1, -1, 1, -1, -1, 1, -1], round: Stop[] = [0, 2, 4, 6].map((i) => stop(q[i] * (R / 2 + 2.7), q[i + 1] * (W + 1.5)));
      if (!lv) { const d = p.doors[0]; round.push({ x: d.x + d.nx * 1.4, z: d.z + d.nz * 1.4 }); } else if (cars.length) round.push(park(cars[0], 4));
      folk.loops.push(round);
    }
    // the roof is where the b-boys go: open sky and a flat floor
    if (lv === n) for (const g2 of [1, -1]) for (const [u, v] of [[g2 * (hl - 4.4), 0], [g2 * hl * 0.6, W + (hw - W) * 0.5], [g2 * hl * 0.6, -W - (hw - W) * 0.5]]) folk.rings.push(stop(u, v));
    floors.push({ y, ring: lv ? ring : null, blocks, folk, roof: lv === n });
    // a can to find on every other floor
    if (lv % 2 === 1 && lv < n) {
      const u = -lift.u, v = -Math.sign(lift.v) * (W + Math.min(2.2, (hw - W) / 2)), [x, z] = P2(u, v);
      // (over whatever's parked there, if something is)
      const on = blocks.some((b) => { const c = Math.cos(b.ang), s = Math.sin(b.ang), dx = x - b.x, dz = z - b.z; return Math.abs(dx * c + dz * s) < b.hu + 0.3 && Math.abs(-dx * s + dz * c) < b.hv + 0.3; });
      k.can(u, v, y + (on ? 2.3 : 0.9));
    }
  }
  // columns by the corners of the ramps and down the middle rows, all the way up
  for (const u of [-R / 2 - 0.35, R / 2 + 0.35]) for (const v of [-W - 0.3, W + 0.3]) posts.set(`${u},${v}`, [u, v]);
  for (const [u, v] of posts.values()) { post(u, v, 0.24, 0.24, top - p.floor - SLAB, 'column'); k.box(u, v, 0.24, 0.24, p.floor, top - SLAB, C.wall); for (let lv = 0; lv < n; lv++) { k.box(u, v, 0.25, 0.25, Y(lv) + 0.9, Y(lv) + 1.35, tone(lv)); floors[lv].blocks.push({ x: P2(u, v)[0], z: P2(u, v)[1], ang, hu: 0.24, hv: 0.24 }); } }

  // ---- the way out over the street: a kicker behind the gap in the parapet
  if (g.jump) {
    const j = g.jump, y = Y(jumpAt), a = Math.atan2(j.nz, j.nx) - ang, [u, v] = sees(j.x - j.nx * 0.15, j.z - j.nz * 0.15), KL = 3.6, KH = 1;
    stands(jumpAt, u, v, a, -KL, 0, -1.7, 1.7, (w) => KH * Math.max(0, (w + KL) / KL) ** 1.3, 'kicker', KH + SLAB);
    const co = Math.cos(a), si = Math.sin(a), q = (w: number, b: number, h: number) => k.W(u + w * co - b * si, v + w * si + b * co, y + h), hh = (w: number) => KH * ((w + KL) / KL) ** 1.3;
    for (let i = 0; i < 6; i++) { const w0 = -KL + (KL * i) / 6, w1 = -KL + (KL * (i + 1)) / 6; k.quad([q(w0, -1.7, hh(w0) + 0.02), q(w1, -1.7, hh(w1) + 0.02), q(w1, 1.7, hh(w1) + 0.02), q(w0, 1.7, hh(w0) + 0.02)], i % 2 ? stripe : C.trim, 1); for (const b of [-1.7, 1.7]) k.quad([q(w0, b, 0), q(w1, b, 0), q(w1, b, hh(w1) + 0.02), q(w0, b, hh(w0) + 0.02)], C.bench, 0.8); }
    k.quad([q(0, -1.7, 0), q(0, 1.7, 0), q(0, 1.7, KH), q(0, -1.7, KH)], C.bench, 0.7);
    for (const w of [-6, -8.4, -10.8]) { const [wx, , wz] = q(w, 0, 0), [uu, vv] = sees(wx, wz); if (pointInRing(wx, wz, ring) && !(Math.abs(uu) < mid.u && Math.abs(vv) < mid.v)) arrow(uu, vv, co, si, () => y + 0.035, stripe, 1.3); }
    floors[jumpAt].blocks.push({ x: j.x - j.nx * 3.4, z: j.z - j.nz * 3.4, ang: Math.atan2(j.nz, j.nx), hu: 3.4, hv: 2.4 });
  }

  // ---- boards to paint: the big one at the top of the climb, on the lift, and tags on the way
  const face2 = -Math.sign(lift.u), bn = P2(lift.u + face2, lift.v), l0 = P2(lift.u, lift.v), nn: V2 = [bn[0] - l0[0], bn[1] - l0[1]];
  const onLift = (lv: number, big: boolean) => { const w = Math.min(big ? 6.4 : 3.2, lift.hv * 2 - 0.7, (F - SLAB - 1.4) * 2), [x, z] = P2(lift.u + face2 * (lift.hu + 0.02), lift.v); k.board(x, z, nn[0], nn[1], w, w / 2, Y(lv) + 0.75 + w / 4, 0.12, big, Y(lv), C.trim, stripe); };
  onLift(n - 1, true);
  const w0 = blank.filter((q) => q.L > 5).sort((a, b) => b.L - a.L), wd = Math.min(4, (H1 - Y(0) - 1.3) * 2);
  // (between the bays there's no getting at a wall: only where it's clear)
  let tags = 0;
  for (const q of w0) for (const t of [0.5, 0.25, 0.75, 0.1, 0.9]) {
    if (tags >= 2) break;
    const x = q.a[0] + (q.b[0] - q.a[0]) * t, z = q.a[1] + (q.b[1] - q.a[1]) * t, sx = x + q.n[0] * 2, sz = z + q.n[1] * 2;
    if (q.L * Math.min(t, 1 - t) < wd / 2 + 0.6 || floors[0].blocks.some((b) => { const dx = sx - b.x, dz = sz - b.z, co = Math.cos(b.ang), si = Math.sin(b.ang); return Math.abs(dx * co + dz * si) < b.hu + wd / 2 && Math.abs(-dx * si + dz * co) < b.hv + wd / 2; }) || k.boards.some((b) => Math.hypot(b.x - x, b.z - z) < 7)) continue;
    k.board(x, z, q.n[0], q.n[1], wd * 0.8, wd * 0.4, Y(0) + 0.85 + wd * 0.2, 0.1, false, Y(0), C.trim, stripe); tags++;
  }
  for (let lv = n > 3 ? 2 : 1; lv < n - 1 && tags < 3; lv += 2) { onLift(lv, false); tags++; }

  const group = new THREE.Group();
  const room: Room = {
    ...box, polys: [ring], kind: 'garage', name: p.name, look: 'garage', group, folk: { anchors: [], loops: [], rings: [] }, floors, boards: k.boards, cans: k.cans,
    doors: p.doors.map((d) => ({ x: d.x, z: d.z, nx: d.nx, nz: d.nz, y: d.y, w: d.s1 - d.s0, top: d.top })), y0: Math.min(p.floor, ...p.doors.map((d) => d.y)), y1: top - SLAB,
  };
  return { room, near: k, far };
}

function who(f: Folk, k: Kit, role: Folk['anchors'][number]['role'], u: number, v: number, y: number, du: number, dv: number, o: Partial<Folk['anchors'][number]> = {}) { const [x, , z] = k.W(u, v, 0); f.anchors.push({ role, x, y, z, yaw: k.yaw(du, dv), ...o }); }

// ---- the small stuff ------------------------------------------------------------------------

/** a floor's number painted on it, top away from someone heading `dir` along u: strokes like a stencil */
const SEG = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
function digit(k: Kit, num: number, u: number, v: number, dir: number, y: number, c: C3) {
  const s = String(num - 1), H = 1.15, B = 0.62, T = 0.2;
  [...s].forEach((ch, i) => {
    const ox = (i - (s.length - 1) / 2) * 1.7, put = (x0: number, x1: number, y0: number, y1: number) => { const Q = (a: number, b: number) => k.W(u + dir * b, v + dir * (a + ox), y); k.quad([Q(x0, y0), Q(x1, y0), Q(x1, y1), Q(x0, y1)], c, 1); };
    for (const g of SEG[+ch]) switch (g) {
      case 'a': put(-B, B, H - T, H); break; case 'd': put(-B, B, -H, -H + T); break; case 'g': put(-B, B, -T / 2, T / 2); break;
      case 'b': put(B - T, B, 0, H); break; case 'c': put(B - T, B, -H, 0); break; case 'f': put(-B, -B + T, 0, H); break; case 'e': put(-B, -B + T, -H, 0); break;
    }
  });
}

/** a big blue P standing out from the wall by the way in, seen from both ways along the street */
function blades(far: Kit, near: Kit, p: RoomPlan, Y: (lv: number) => number, n: number, edges: { ax: number; az: number; dx: number; dz: number; L: number; nx: number; nz: number }[]) {
  const d = p.doors[0], E = edges[d.edge], s = d.s0 > 4 ? d.s0 - 2.2 : Math.min(E.L - 0.6, d.s1 + 2.2), y0 = Y(1) + 0.4, y1 = y0 + 3.2 + (n > 2 ? 0.4 : 0), blue = hex('#1f4fc0'), white = hex('#ffffff');
  const Q = (o: number, t: number, y: number) => [E.ax + E.dx * (s + t) + E.nx * o, y, E.az + E.dz * (s + t) + E.nz * o], H = y1 - y0;
  for (const k of [far, near]) for (const g of [-1, 1]) {
    const t = g * 0.12, put = (o0: number, o1: number, h0: number, h1: number, c: C3, e = 0) => k.quad([Q(o0, t + g * e, y0 + h0 * H), Q(o1, t + g * e, y0 + h0 * H), Q(o1, t + g * e, y0 + h1 * H), Q(o0, t + g * e, y0 + h1 * H)], c, 1);
    put(0.3, 2.7, 0, 1, blue); put(0.4, 2.6, 0.03, 0.05, white, 0.01); put(0.4, 2.6, 0.95, 0.97, white, 0.01);
    // (its stem on the left, whichever side you read it from)
    const flip = (E.dx * E.nz - E.dz * E.nx) * g > 0, X = (o: number) => (flip ? 3 - o : o), bar = (a: number, b: number, h0: number, h1: number) => put(Math.min(X(a), X(b)), Math.max(X(a), X(b)), h0, h1, white, 0.012);
    bar(0.85, 1.25, 0.14, 0.86); bar(1.25, 1.95, 0.75, 0.86); bar(1.25, 1.95, 0.44, 0.55); bar(1.8, 2.18, 0.48, 0.82);
    k.quad([Q(2.7, -0.12, y0), Q(2.7, 0.12, y0), Q(2.7, 0.12, y1), Q(2.7, -0.12, y1)], blue, 0.8);
  }
}

interface CarType { L: number; W: number; H: number; hood: number; cab: [number, number]; ws: number; rw: number }
const CARS: CarType[] = [
  { L: 4.4, W: 1.8, H: 1.44, hood: 0.92, cab: [-1.5, 1.0], ws: 0.75, rw: 0.6 }, { L: 3.7, W: 1.68, H: 1.54, hood: 0.92, cab: [-1.75, 0.9], ws: 0.6, rw: 0.25 },
  { L: 4.6, W: 1.88, H: 1.78, hood: 1.08, cab: [-2.15, 0.95], ws: 0.55, rw: 0.2 }, { L: 4.7, W: 1.9, H: 2.0, hood: 1.12, cab: [-2.25, 1.55], ws: 0.4, rw: 0.08 },
];
const PAINTS = ['#f6f6f2', '#c9ccd6', '#2a2838', '#ff3b4e', '#2f8bff', '#8fd0ff', '#ffd24a', '#3cd38a', '#a75cff', '#ff8a3c', '#ff7ac0', '#f6f6f2'];

/** a car standing still: the street's cars with fewer corners, since there can be a hundred of these */
function parked(k: Kit, u: number, v: number, a: number, y: number, t: CarType, c: C3) {
  const co = Math.cos(a), si = Math.sin(a), P = (l: number, w: number, h: number) => k.W(u + l * co - w * si, v + l * si + w * co, y + h);
  const ink = hex('#1c1828'), glass = hex('#2b3a6e'), hub = hex('#e8e6f2'), h0 = 0.26, L = t.L / 2, W = t.W / 2;
  // its shadow, the body with a slope to the bonnet and boot, and the cabin
  k.quad([P(-L - 0.1, -W - 0.1, 0.006), P(L + 0.1, -W - 0.1, 0.006), P(L + 0.1, W + 0.1, 0.006), P(-L - 0.1, W + 0.1, 0.006)], hex('#8a8698'), 0.8);
  const nose = t.hood - 0.16;
  for (const g of [-1, 1]) {
    k.quad([P(-L, g * W, h0), P(L, g * W, h0), P(L, g * W, nose), P(-L, g * W, nose)], c, 0.8); k.quad([P(-L, g * W, nose), P(L, g * W, nose), P(L - 0.25, g * (W - 0.05), t.hood), P(-L + 0.15, g * (W - 0.05), t.hood)], c, 0.92);
    k.quad([P(t.cab[0], g * (W - 0.1), t.hood), P(t.cab[1], g * (W - 0.1), t.hood), P(t.cab[1] - t.ws, g * (W - 0.22), t.H - 0.08), P(t.cab[0] + t.rw, g * (W - 0.22), t.H - 0.08)], glass, 1);
    const m = (t.cab[0] + t.rw + t.cab[1] - t.ws) / 2; k.quad([P(m - 0.05, g * (W - 0.08), t.hood), P(m + 0.05, g * (W - 0.08), t.hood), P(m + 0.05, g * (W - 0.2), t.H - 0.06), P(m - 0.05, g * (W - 0.2), t.H - 0.06)], c, 0.9);
    for (const l of [-L + 0.78, L - 0.78]) for (const [r, cc, o] of [[0.35, ink, 0.02], [0.17, hub, 0.03]] as [number, C3, number][]) for (let i = 0; i < 8; i += 2) { const q = (j: number) => P(l + Math.cos(j * 0.7854) * r, g * (W + o), 0.35 + Math.sin(j * 0.7854) * r); k.quad([P(l, g * (W + o), 0.35), q(i), q(i + 1), q(i + 2)], cc, 1); }
  }
  k.quad([P(L, -W, h0), P(L, W, h0), P(L, W, nose), P(L, -W, nose)], c, 0.86); k.quad([P(-L, -W, h0), P(-L, W, h0), P(-L, W, nose), P(-L, -W, nose)], c, 0.72);
  k.quad([P(L, -W, nose), P(L, W, nose), P(L - 0.25, W - 0.05, t.hood), P(L - 0.25, -W + 0.05, t.hood)], c, 0.95); k.quad([P(-L, -W, nose), P(-L, W, nose), P(-L + 0.15, W - 0.05, t.hood), P(-L + 0.15, -W + 0.05, t.hood)], c, 0.8);
  k.quad([P(-L + 0.15, -W + 0.05, t.hood), P(L - 0.25, -W + 0.05, t.hood), P(L - 0.25, W - 0.05, t.hood), P(-L + 0.15, W - 0.05, t.hood)], c, 1);
  k.quad([P(t.cab[1], -W + 0.1, t.hood), P(t.cab[1], W - 0.1, t.hood), P(t.cab[1] - t.ws, W - 0.22, t.H - 0.08), P(t.cab[1] - t.ws, -W + 0.22, t.H - 0.08)], hex('#8fb4ff'), 0.8);
  k.quad([P(t.cab[0], -W + 0.1, t.hood), P(t.cab[0], W - 0.1, t.hood), P(t.cab[0] + t.rw, W - 0.22, t.H - 0.08), P(t.cab[0] + t.rw, -W + 0.22, t.H - 0.08)], glass, 0.9);
  k.quad([P(t.cab[0] + t.rw - 0.05, -W + 0.18, t.H), P(t.cab[1] - t.ws + 0.05, -W + 0.18, t.H), P(t.cab[1] - t.ws + 0.05, W - 0.18, t.H), P(t.cab[0] + t.rw - 0.05, W - 0.18, t.H)], c, 1);
  for (const g of [-1, 1]) k.quad([P(t.cab[0] + t.rw - 0.05, g * (W - 0.18), t.H), P(t.cab[1] - t.ws + 0.05, g * (W - 0.18), t.H), P(t.cab[1] - t.ws + 0.05, g * (W - 0.18), t.H - 0.1), P(t.cab[0] + t.rw - 0.05, g * (W - 0.18), t.H - 0.1)], c, 0.85);
  for (const g of [-1, 1]) { const q = (l: number, w0: number, w1: number, cc: C3) => k.quad([P(l, g * w0, nose - 0.2), P(l, g * w1, nose - 0.2), P(l, g * w1, nose - 0.03), P(l, g * w0, nose - 0.03)], cc, 1); q(L + 0.01, W - 0.5, W - 0.08, hex('#fff4c2')); q(-L - 0.01, W - 0.4, W - 0.08, hex('#ff2f4f')); }
  for (const l of [L + 0.012, -L - 0.012]) k.quad([P(l, -0.26, h0 + 0.12), P(l, 0.26, h0 + 0.12), P(l, 0.26, h0 + 0.24), P(l, -0.26, h0 + 0.24)], hex('#fffbe8'), 1);
}

