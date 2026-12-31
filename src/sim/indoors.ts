import { mulberry32 } from '../core/math';
import { pointInRing } from '../geo/geom';
import type { Room, World } from '../world/collision';
import type { Floor } from '../world/interiors';
import type { Gathering, Look, Role, Slot } from './gatherings';

// The people inside the rooms (interiors.ts). A room says where there's a seat, a counter, a shop
// window or a rail to lean on; this fills most of them, and sends streams of people walking
// through from door to door, round whatever's in the way, stopping to look at things. They're
// members of a gathering like any other (crowd.ts), so they dive, clap and pick themselves up the
// same way, and exist only while the room is near enough to be drawn.

/** somewhere in a room for someone to be: what they do there and which way they face */
export interface Anchor { role: Role; x: number; y: number; z: number; yaw: number; v?: number; look?: Look; carry?: Slot['carry']; p?: number }

/** a round walk: corners with the time you'd reach and leave each, for someone at 1 m/s-ish */
export interface Loop { x: number[]; y: number[]; z: number[]; t0: number[]; t1: number[]; face: (number | null)[]; total: number }

const STEP = 0.4;

/**
 * A room's floor as its people know it: how much space there is round every point, to the nearest
 * wall or thing standing on the floor. Everyone's rounds are planned on it, and so are the ways
 * back to their places; and it's what stops someone diving out of your way going through a bench.
 */
export class Nav {
  private nx: number; private nz: number; private ox: number; private oz: number;
  /** metres to the nearest wall or furniture */
  private solid: Float32Array;
  /** the same, with whoever's standing about counted too */
  private busy: Float32Array;
  private floors: ReturnType<World['surfaces']['query']>;

  /** `level`: one floor of a garage, which knows for itself what stands on it */
  constructor(private room: Room, private world: World, private level?: Floor) {
    this.ox = room.minX - 3.6; this.oz = room.minZ - 3.6;
    this.nx = Math.ceil((room.maxX - room.minX + 7.2) / STEP); this.nz = Math.ceil((room.maxZ - room.minZ + 7.2) / STEP);
    const all = world.surfaces.query(room.minX - 3, room.minZ - 3, room.maxX + 3, room.maxZ + 3);
    this.floors = all.filter((s) => s.name === 'interior floor');
    // what stands on the floor, off its own shapes (a balcony is a roof as far as the floor's concerned)
    const things = all.filter((s) => !s.deck && !s.soft && s.name !== 'interior floor' && s.name !== 'roof');
    const { nx, nz } = this, INF = 1e6, f = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = this.ox + (i + 0.5) * STEP, z = this.oz + (j + 0.5) * STEP;
      let open = this.inside(x, z);
      if (open && !level?.ring) { const y = this.floor(x, z); for (const s of things) if (x > s.minX && x < s.maxX && z > s.minZ && z < s.maxZ) { const h = s.height(x, z); if (h > y + 0.12 && h < room.y1) { open = false; break; } } }
      f[j * nx + i] = open ? INF : 0;
    }
    // (and what a garage's floor says is on it, a thing at a time)
    for (const b of level?.blocks ?? []) {
      const c = Math.cos(b.ang), s = Math.sin(b.ang), ex = Math.abs(c) * b.hu + Math.abs(s) * b.hv, ez = Math.abs(s) * b.hu + Math.abs(c) * b.hv;
      for (let j = Math.max(0, Math.floor((b.z - ez - this.oz) / STEP)); j < Math.min(nz, Math.ceil((b.z + ez - this.oz) / STEP)); j++) for (let i = Math.max(0, Math.floor((b.x - ex - this.ox) / STEP)); i < Math.min(nx, Math.ceil((b.x + ex - this.ox) / STEP)); i++) {
        const dx = this.ox + (i + 0.5) * STEP - b.x, dz = this.oz + (j + 0.5) * STEP - b.z;
        if (Math.abs(dx * c + dz * s) < b.hu && Math.abs(-dx * s + dz * c) < b.hv) f[j * nx + i] = 0;
      }
    }
    // exact distances, a row at a time and then a column at a time
    const n = Math.max(nx, nz), g = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), zz = new Float64Array(n + 1);
    const line = (len: number, at: (k: number) => number) => {
      for (let q = 0; q < len; q++) g[q] = f[at(q)];
      let k = 0; v[0] = 0; zz[0] = -Infinity; zz[1] = Infinity;
      for (let q = 1; q < len; q++) {
        let s = (g[q] + q * q - g[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]);
        while (s <= zz[k]) { k--; s = (g[q] + q * q - g[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]); }
        v[++k] = q; zz[k] = s; zz[k + 1] = Infinity;
      }
      for (let q = 0, m = 0; q < len; q++) { while (zz[m + 1] < q) m++; d[q] = (q - v[m]) ** 2 + g[v[m]]; }
      for (let q = 0; q < len; q++) f[at(q)] = d[q];
    };
    for (let j = 0; j < nz; j++) line(nx, (k) => j * nx + k);
    for (let i = 0; i < nx; i++) line(nz, (k) => k * nx + i);
    // (from the thing's edge, not from the middle of the square it's in)
    for (let c = 0; c < f.length; c++) f[c] = f[c] ? Math.max(0.01, Math.sqrt(f[c]) * STEP - STEP * 0.55) : 0;
    this.solid = f; this.busy = f.slice();
  }

  private inside(x: number, z: number) {
    if (this.level?.ring) return pointInRing(x, z, this.level.ring);
    if (this.room.keepOut?.some((p) => pointInRing(x, z, p))) return false;
    if (this.room.polys.some((p) => pointInRing(x, z, p))) return true;
    return this.room.doors.some((d) => { const o = (x - d.x) * d.nx + (z - d.z) * d.nz; return o > -0.8 && o < 3 && Math.abs(-(x - d.x) * d.nz + (z - d.z) * d.nx) < d.w / 2; });
  }
  /** the bare floor */
  floor(x: number, z: number) {
    if (this.level?.ring) return this.level.y;
    for (const s of this.floors) { const y = s.height(x, z); if (y > -1e6) return y; }
    let y = this.room.y0, bd = Infinity;
    for (const d of this.room.doors) { const q = (x - d.x) ** 2 + (z - d.z) ** 2; if (q < bd) { bd = q; y = d.y; } }
    const g = this.world.groundAt(x, z, y + 0.5);
    return g > y + 1 ? y : g; // (the top of the wall beside a doorway isn't its floor)
  }
  private sample(f: Float32Array, x: number, z: number) {
    const u = (x - this.ox) / STEP - 0.5, v = (z - this.oz) / STEP - 0.5, i = Math.floor(u), j = Math.floor(v);
    if (i < 0 || j < 0 || i >= this.nx - 1 || j >= this.nz - 1) return 0;
    const a = u - i, b = v - j, c = j * this.nx + i;
    return (f[c] * (1 - a) + f[c + 1] * a) * (1 - b) + (f[c + this.nx] * (1 - a) + f[c + this.nx + 1] * a) * b;
  }
  /** how much space there is round a point: to furniture and walls, or to people standing about as well */
  space(x: number, z: number, people = false) { return this.sample(people ? this.busy : this.solid, x, z); }
  /** whether a point's on this map at all (past the doorstep it's the street's business) */
  covers(x: number, z: number) { return this.inside(x, z); }
  /** somebody (or something) r across the middle stands here from now on */
  stand(x: number, z: number, r = 0.28) {
    const R = Math.ceil(2 / STEP), ci = Math.floor((x - this.ox) / STEP), cj = Math.floor((z - this.oz) / STEP);
    for (let j = Math.max(0, cj - R); j <= Math.min(this.nz - 1, cj + R); j++) for (let i = Math.max(0, ci - R); i <= Math.min(this.nx - 1, ci + R); i++) {
      const d = Math.max(0, Math.hypot(this.ox + (i + 0.5) * STEP - x, this.oz + (j + 0.5) * STEP - z) - r), c = j * this.nx + i;
      if (d < this.busy[c]) this.busy[c] = d;
    }
  }
  private near(f: Float32Array, x: number, z: number, r: number, most: number) {
    const R = Math.ceil(most / STEP), ci = Math.floor((x - this.ox) / STEP), cj = Math.floor((z - this.oz) / STEP);
    let best = -1, bd = Infinity;
    for (let j = Math.max(0, cj - R); j <= Math.min(this.nz - 1, cj + R); j++) for (let i = Math.max(0, ci - R); i <= Math.min(this.nx - 1, ci + R); i++) {
      const c = j * this.nx + i; if (f[c] < r) continue;
      const d = (this.ox + (i + 0.5) * STEP - x) ** 2 + (this.oz + (j + 0.5) * STEP - z) ** 2;
      if (d < bd) { bd = d; best = c; }
    }
    return bd <= most * most ? best : -1;
  }
  /** nothing within r all the way along a line */
  private open(f: Float32Array, ax: number, az: number, bx: number, bz: number, r: number) {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.2));
    for (let i = 0; i <= n; i++) if (this.sample(f, ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n) < r) return false;
    return true;
  }
  /** corners of a way from a to b keeping r clear of everything (null: there isn't one); the last is b, or as near as it gets */
  way(ax: number, az: number, bx: number, bz: number, r: number, people = false): [number, number][] | null {
    const f = people ? this.busy : this.solid, { nx, nz } = this;
    if (this.open(f, ax, az, bx, bz, r)) return [[bx, bz]];
    const s = this.near(f, ax, az, r, 3), e = this.near(f, bx, bz, r, 3);
    if (s < 0 || e < 0) return null;
    // (from the far end back, so following it from here is just stepping down)
    const from = new Int32Array(nx * nz).fill(-1), q = [e]; from[e] = e;
    for (let h = 0; h < q.length && from[s] < 0; h++) {
      const c = q[h], i = c % nx, j = (c - i) / nx;
      for (const [a, b] of DIRS) {
        const x = i + a, z = j + b, k = z * nx + x;
        if (x < 0 || z < 0 || x >= nx || z >= nz || from[k] >= 0 || f[k] < r) continue;
        from[k] = c; q.push(k);
      }
    }
    if (from[s] < 0) return null;
    const P = (c: number): [number, number] => [this.ox + ((c % nx) + 0.5) * STEP, this.oz + (Math.floor(c / nx) + 0.5) * STEP];
    const raw = [P(s)]; for (let c = s; c !== e;) { c = from[c]; raw.push(P(c)); }
    if (this.sample(f, bx, bz) >= r) raw.push([bx, bz]);
    const out: [number, number][] = [raw[0]];
    for (let i = 0; i < raw.length - 1;) { let j = raw.length - 1; while (j > i + 1 && !this.open(f, raw[i][0], raw[i][1], raw[j][0], raw[j][1], r * 0.94)) j--; out.push(raw[j]); i = j; }
    // (the first corner's only there for whoever starts somewhere tight)
    if (out.length > 1 && this.open(f, ax, az, out[1][0], out[1][1], r * 0.94)) out.shift();
    // (getting to where the way starts mustn't mean cutting a corner)
    const here = this.sample(f, ax, az);
    if (here < r && !this.open(f, ax, az, out[0][0], out[0][1], Math.min(0.25, here * 0.9))) return null;
    return out;
  }
}
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

/** where someone t seconds into a round walk is, and which way they're looking if they've stopped */
export function onLoop(lp: Loop, t: number, side: number, out: { x: number; y: number; z: number; yaw: number }) {
  const n = lp.x.length;
  t = ((t % lp.total) + lp.total) % lp.total;
  let i = 0; while (i < n - 1 && t >= lp.t0[i + 1]) i++;
  const j = (i + 1) % n, end = j ? lp.t0[j] : lp.total, dx = lp.x[j] - lp.x[i], dz = lp.z[j] - lp.z[i], l = Math.hypot(dx, dz) || 1;
  const f = t <= lp.t1[i] ? 0 : Math.min(1, (t - lp.t1[i]) / Math.max(0.01, end - lp.t1[i]));
  // (a step to one side of the line, eased round the corners)
  const h = (i + n - 1) % n, px = lp.x[i] - lp.x[h], pz = lp.z[i] - lp.z[h], pl = Math.hypot(px, pz) || 1;
  const w = Math.min(1, f * l / 1.2), ax = -dz / l, az = dx / l, bx = -pz / pl, bz = px / pl;
  out.x = lp.x[i] + dx * f + (bx + (ax - bx) * w) * side; out.z = lp.z[i] + dz * f + (bz + (az - bz) * w) * side;
  out.y = lp.y[i] + (lp.y[j] - lp.y[i]) * f;
  out.yaw = f === 0 && lp.face[i] !== null ? lp.face[i]! : Math.atan2(dx, dz);
}

/** its own dice, from the crowd's */
export const crowdSeed = (seed: number) => seed ^ 0x1b873593;

export function* planIndoors(rooms: Room[], world: World, seed: number, full: number): Generator<void, Gathering[]> {
  const out: Gathering[] = [];
  for (const [ri, room] of rooms.entries()) for (const [fi, level] of (room.floors ?? [undefined]).entries()) {
    yield;
    const r = mulberry32(seed ^ (0x51ab7 + ri * 7919 + fi * 104729)), nav = new Nav(room, world, level), folk = level?.folk ?? room.folk;
    // (it's busiest at street level)
    const fill = room.kind === 'mall' ? full * (full < 1 ? 0.65 : 0.8) : level?.ring ? full * 0.6 : full;
    const cx = (room.minX + room.maxX) / 2, cz = (room.minZ + room.maxZ) / 2;
    const g: Gathering = { kind: 'indoor', x: cx, z: cz, y: level?.y ?? room.y0, r: Math.hypot(room.maxX - room.minX, room.maxZ - room.minZ) / 2, slots: [], room, nav, life: true, roof: level?.roof };
    // whoever has a place: most seats, every counter, some of the rest
    for (const a of folk.anchors) {
      if (r() > (a.p ?? 1) * (a.p === undefined ? 1 : fill)) continue;
      const fixed = a.y < room.y0 - 0.6 || a.role === 'diner' || a.role === 'clerk' || a.role === 'leaner', j = fixed ? 0 : 0.18;
      const x = a.x + (r() - 0.5) * j, z = a.z + (r() - 0.5) * j, yaw = a.yaw + (r() - 0.5) * (a.role === 'clerk' ? 0 : 0.35);
      if (!fixed && nav.space(x, z) < 0.24) continue;
      // someone browsing drifts along what they're looking at: as far as there's room to
      let reach: number | undefined;
      if (a.role === 'browser') { reach = 0; while (reach < 1.8 && [1, -1].every((g) => nav.space(x + Math.cos(yaw) * (reach! + 0.2) * g, z - Math.sin(yaw) * (reach! + 0.2) * g, true) > 0.3)) reach += 0.2; }
      g.slots.push({ role: a.role, x, y: a.y, z, yaw, v: a.v, look: a.look, carry: a.carry, reach });
      if (a.role !== 'leaner') for (let o = -(reach ?? 0); o <= (reach ?? 0) + 0.01; o += 0.4) nav.stand(x + Math.cos(yaw) * o, z - Math.sin(yaw) * o);
    }
    // b-boys who've found somewhere dry with a good floor
    const c = folk.rings.find((c) => nav.space(c.x, c.z, true) > 3.9);
    if (c) {
      const y = nav.floor(c.x, c.z), cy: Gathering = { kind: 'cypher', x: c.x, z: c.z, y, r: 3.6, slots: [], room, nav, roof: level?.roof };
      for (let i = 0; i < 3; i++) cy.slots.push({ role: 'bboy', x: c.x, z: c.z, y, yaw: 0 });
      for (let i = 0, n = Math.round(6 + 5 * fill); i < n; i++) { const a = (i / n) * 6.2832 + r() * 0.2, d = 3.1 + r() * 0.5; cy.slots.push({ role: 'clap', x: c.x + Math.sin(a) * d, z: c.z + Math.cos(a) * d, y, yaw: a + Math.PI }); }
      nav.stand(c.x, c.z, 3.9);
      out.push(cy);
    }
    // a game going on in the middle, with everyone else keeping off the court
    const G = folk.game;
    if (G) {
      const y = nav.floor(G.x, G.z), gm: Gathering = { kind: 'pickup', x: G.x, z: G.z, y, r: Math.hypot(G.hu, G.hv) + 1, slots: [], room, ball: 'basket', hoops: G.hoops }, ux = Math.sin(G.yaw), uz = Math.cos(G.yaw), n = full < 1 ? 6 : 8;
      for (let i = 0; i < n; i++) { const u = ((i >> 1) / (n / 2 - 1) - 0.5) * 2 * G.hu, v = (i % 2 ? 1 : -1) * G.hv * (0.45 + r() * 0.4); gm.slots.push({ role: 'baller', x: G.x + ux * u + uz * v, z: G.z + uz * u - ux * v, y, yaw: r() * 6.28, look: 'sport' }); }
      out.push(gm);
    }
    // streams of people: from one way in to another by way of a few things to look at, and round again
    for (let li = 0; li < folk.loops.length; li++) {
      const stops = folk.loops[li], lp: Loop = { x: [], y: [], z: [], t0: [], t1: [], face: [], total: 0 }, speed = 0.95 + r() * 0.35;
      let t = 0, ok = true, longest = 0;
      const push = (x: number, z: number, wait: number, face: number | null) => {
        const n = lp.x.length;
        if (n) t += Math.hypot(x - lp.x[n - 1], z - lp.z[n - 1]) / speed;
        lp.x.push(x); lp.z.push(z); lp.y.push(nav.floor(x, z)); lp.t0.push(t); t += wait; lp.t1.push(t); lp.face.push(face); longest = Math.max(longest, wait);
      };
      let slack = 1;
      for (let i = 0, ax = stops[0].x, az = stops[0].z; i < stops.length && ok; i++) {
        const b = stops[(i + 1) % stops.length];
        // as wide a berth as there's room for
        let way: [number, number][] | null = null, r0 = 1;
        for (r0 of [1, 0.75, 0.55, 0.4]) if ((way = nav.way(ax, az, b.x, b.z, r0, true))) break;
        if (!way) { ok = false; break; }
        slack = Math.min(slack, r0 * 0.94); [ax, az] = way[way.length - 1];
        way.forEach((q, k) => push(q[0], q[1], k === way.length - 1 && b.wait ? b.wait * (0.7 + r() * 0.6) : 0, b.face ?? null));
      }
      if (!ok || lp.x.length < 3) continue;
      // (the next lot stop somewhere else)
      for (let i = 0; i < lp.x.length; i++) if (lp.t1[i] > lp.t0[i]) nav.stand(lp.x[i], lp.z[i], 0.4);
      const n = lp.x.length, wide = Math.max(0, slack - 0.3);
      lp.total = t + Math.hypot(lp.x[0] - lp.x[n - 1], lp.z[0] - lp.z[n - 1]) / speed;
      // evenly spaced (further apart than the longest stop, so nobody walks into whoever's stopped), some in pairs
      const count = Math.max(2, Math.floor((lp.total / (longest + (room.look === 'garage' ? 4.6 : 2.6))) * fill)), gap = lp.total / count;
      for (let i = 0; i < count; i++) {
        const off = i * gap + r() * Math.min(1.5, gap * 0.2), pair = r() < 0.3, side = pair ? Math.min(0.38, wide) : (r() - 0.5) * 2 * Math.min(0.35, wide), k = r();
        const kid = pair && r() < 0.35;
        const carry = room.look === 'garage' ? (k < 0.4 ? 'bags' : k < 0.6 ? 'phone' : k < 0.7 ? 'cup' : 'none') : room.kind === 'arcade' || room.look === 'market' || room.look === 'mall' ? (k < 0.5 ? 'bags' : k < 0.62 ? 'cup' : 'none') : room.look === 'station' ? (k < 0.4 ? 'case' : k < 0.55 ? 'phone' : k < 0.65 ? 'cup' : 'none')
          : room.look === 'lobby' ? (k < 0.4 ? 'case' : k < 0.62 ? 'phone' : k < 0.8 ? 'cup' : 'none')
          : room.look === 'library' ? (k < 0.4 ? 'parcel' : k < 0.5 ? 'phone' : 'none') : room.look === 'food' || room.look === 'theatre' ? (k < 0.35 ? 'cup' : k < 0.5 ? 'bags' : 'none') : room.look === 'garden' ? (k < 0.3 ? 'camera' : k < 0.4 ? 'cup' : 'none') : room.look === 'servers' || room.look === 'games' || room.look === 'bowling' ? (k < 0.3 ? 'phone' : k < 0.45 ? 'cup' : 'none') : room.look === 'skate' || room.look === 'court' || room.look === 'baths' ? (k < 0.2 ? 'cup' : 'none')
          : room.look === 'gallery' ? (k < 0.35 ? 'camera' : k < 0.5 ? 'phone' : 'none') : k < 0.55 ? 'parcel' : 'none';
        const look: Look | undefined = (room.look === 'warehouse' && room.kind === 'hall' || room.look === 'depot') ? 'apron' : room.look === 'baths' ? 'swim' : (room.look === 'court' || room.look === 'skate') && r() < 0.6 ? 'sport' : undefined;
        g.slots.push({ role: 'passer', x: lp.x[0], y: lp.y[0], z: lp.z[0], yaw: 0, loop: lp, s: off, lat: side, carry, look });
        if (pair) g.slots.push({ role: 'passer', x: lp.x[0], y: lp.y[0], z: lp.z[0], yaw: 0, loop: lp, s: off + (side < 0.3 ? 0.75 : 0.15), lat: -side, look: kid ? 'kid' : look });
      }
    }
    // up the escalator, across, and down the one beside it
    for (const e of room.rides ?? []) if (room.floors![e.level] === level) {
      const lp: Loop = { x: [], y: [], z: [], t0: [], t1: [], face: [], total: 0 }; let t = 0;
      const ends = [e.up[0], e.up[1], e.down[1], e.down[0]], ys = [e.y0, e.y1, e.y1, e.y0];
      // (a step on, the slope itself, and a step off)
      const pts: [number, number, number][] = []; for (const [i, j] of [[0, 1], [2, 3]]) { const a = ends[i], b = ends[j], L = Math.hypot(b[0] - a[0], b[1] - a[1]), P = (d: number): [number, number] => [a[0] + ((b[0] - a[0]) * d) / L, a[1] + ((b[1] - a[1]) * d) / L]; pts.push([...a, ys[i]], [...P(1), ys[i]], [...P(L - 1), ys[j]], [...b, ys[j]]); }
      pts.forEach((q, i) => { if (i) t += Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1], q[2] - pts[i - 1][2]) / 1.15; lp.x.push(q[0]); lp.z.push(q[1]); lp.y.push(q[2]); lp.t0.push(t); lp.t1.push(t); lp.face.push(null); });
      lp.total = t + Math.hypot(pts[0][0] - pts[7][0], pts[0][1] - pts[7][1]) / 1.15;
      for (const q of pts) nav.stand(q[0], q[1], 0.6);
      const count = Math.max(3, Math.round((lp.total / 2.6) * fill)), gap = lp.total / count;
      for (let i = 0; i < count; i++) if (r() < 0.8) g.slots.push({ role: 'passer', x: lp.x[0], y: lp.y[0], z: lp.z[0], yaw: 0, loop: lp, s: i * gap + r() * 0.8, lat: (r() - 0.5) * 0.3, carry: r() < 0.55 ? 'bags' : 'none', look: r() < 0.12 ? 'kid' : undefined });
    }
    if (g.slots.length) out.push(g);
  }
  return out;
}
