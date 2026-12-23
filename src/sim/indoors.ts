import { mulberry32 } from '../core/math';
import type { Room, World } from '../world/collision';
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

const STEP = 0.6, CLEAR = 0.42;

/** finds ways across a room's floor that keep clear of what stands on it */
function walker(room: Room, world: World) {
  const nx = Math.ceil((room.maxX - room.minX + 6) / STEP), nz = Math.ceil((room.maxZ - room.minZ + 6) / STEP), ox = room.minX - 3, oz = room.minZ - 3;
  const floor = (x: number, z: number, y: number) => world.groundAt(x, z, y + 0.5);
  const base = (x: number, z: number) => { let best = room.y0, bd = Infinity; for (const d of room.doors) { const q = (x - d.x) ** 2 + (z - d.z) ** 2; if (q < bd) { bd = q; best = d.y; } } return best; };
  const inside = (x: number, z: number) => world.roomAt(x, room.y0 + 1, z) === room || room.doors.some((d) => { const o = (x - d.x) * d.nx + (z - d.z) * d.nz; return o > -0.5 && o < 2.2 && Math.abs(-(x - d.x) * d.nz + (z - d.z) * d.nx) < d.w / 2; });
  /** the clear floor's height here, or NaN: a wall, a bench, a counter… */
  const clearAt = (x: number, z: number) => {
    if (!inside(x, z)) return NaN;
    const y = plain(x, z);
    for (const [a, b] of [[0, 0], [CLEAR, 0], [-CLEAR, 0], [0, CLEAR], [0, -CLEAR]]) if (!inside(x + a, z + b) || floor(x + a, z + b, y + 0.3) - y > 0.3) return NaN;
    return y;
  };
  // the floor with nothing on it
  const only = world.surfaces.query(room.minX, room.minZ, room.maxX, room.maxZ).filter((s) => s.name === 'interior floor');
  const plain = (x: number, z: number) => { for (const s of only) { const y = s.height(x, z); if (y > -1e6) return y; } return world.groundAt(x, z, base(x, z) + 0.5); };
  const cell = new Float32Array(nx * nz).fill(NaN);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) cell[j * nx + i] = clearAt(ox + (i + 0.5) * STEP, oz + (j + 0.5) * STEP);
  const at = (x: number, z: number) => { const i = Math.floor((x - ox) / STEP), j = Math.floor((z - oz) / STEP); return i < 0 || j < 0 || i >= nx || j >= nz ? -1 : j * nx + i; };
  /** the nearest clear square to a point */
  const near = (x: number, z: number) => {
    let best = -1, bd = 9;
    for (let c = 0; c < cell.length; c++) if (cell[c] === cell[c]) { const d = (ox + ((c % nx) + 0.5) * STEP - x) ** 2 + (oz + (Math.floor(c / nx) + 0.5) * STEP - z) ** 2; if (d < bd) { bd = d; best = c; } }
    return best;
  };
  const pt = (c: number) => [ox + ((c % nx) + 0.5) * STEP, oz + (Math.floor(c / nx) + 0.5) * STEP];
  const straight = (a: number[], b: number[]) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(l / 0.3);
    for (let i = 1; i < n; i++) { const c = at(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n); if (c < 0 || cell[c] !== cell[c]) return false; }
    return true;
  };
  /** corners from a to b (without a), or null when there's no way */
  const path = (ax: number, az: number, bx: number, bz: number): number[][] | null => {
    const s = near(ax, az), e = near(bx, bz);
    if (s < 0 || e < 0) return null;
    const from = new Int32Array(cell.length).fill(-1), q = [s]; from[s] = s;
    for (let h = 0; h < q.length && from[e] < 0; h++) {
      const c = q[h], i = c % nx, j = Math.floor(c / nx);
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = i + a, z = j + b, n = z * nx + x;
        if (x < 0 || z < 0 || x >= nx || z >= nz || from[n] >= 0 || cell[n] !== cell[n]) continue;
        from[n] = c; q.push(n);
      }
    }
    if (from[e] < 0) return null;
    const raw = [pt(e)]; for (let c = e; c !== s;) { c = from[c]; raw.push(pt(c)); }
    raw.reverse();
    const out: number[][] = [];
    for (let i = 0; i < raw.length - 1;) { let j = raw.length - 1; while (j > i + 1 && !straight(raw[i], raw[j])) j--; out.push(raw[j]); i = j; }
    return out;
  };
  return { path, clearAt, plain };
}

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

export function planIndoors(rooms: Room[], world: World, seed: number, fill: number): Gathering[] {
  const out: Gathering[] = [];
  for (const [ri, room] of rooms.entries()) {
    const r = mulberry32(seed ^ (0x51ab7 + ri * 7919)), W = walker(room, world), folk = room.folk;
    const cx = (room.minX + room.maxX) / 2, cz = (room.minZ + room.maxZ) / 2;
    const g: Gathering = { kind: 'indoor', x: cx, z: cz, y: room.y0, r: Math.hypot(room.maxX - room.minX, room.maxZ - room.minZ) / 2, slots: [], room, life: true };
    // whoever has a place: most seats, every counter, some of the rest
    for (const a of folk.anchors) {
      if (r() > (a.p ?? 1) * (a.p === undefined ? 1 : fill)) continue;
      const solid = a.role === 'diner' || a.role === 'clerk' || a.role === 'leaner';
      if (!solid && !(W.clearAt(a.x, a.z) === W.clearAt(a.x, a.z))) continue;
      const j = solid ? 0 : 0.18;
      g.slots.push({ role: a.role, x: a.x + (r() - 0.5) * j, y: a.y, z: a.z + (r() - 0.5) * j, yaw: a.yaw + (r() - 0.5) * (a.role === 'clerk' ? 0 : 0.35), v: a.v, look: a.look, carry: a.carry });
    }
    // streams of people: from one way in to another by way of a few things to look at, and round again
    for (let li = 0; li < folk.loops.length; li++) {
      const stops = folk.loops[li], lp: Loop = { x: [], y: [], z: [], t0: [], t1: [], face: [], total: 0 }, speed = 0.95 + r() * 0.35;
      let t = 0, ok = true, longest = 0;
      const push = (x: number, z: number, wait: number, face: number | null) => {
        const n = lp.x.length;
        if (n) t += Math.hypot(x - lp.x[n - 1], z - lp.z[n - 1]) / speed;
        lp.x.push(x); lp.z.push(z); lp.y.push(W.plain(x, z)); lp.t0.push(t); t += wait; lp.t1.push(t); lp.face.push(face); longest = Math.max(longest, wait);
      };
      for (let i = 0; i < stops.length && ok; i++) {
        const a = stops[i], b = stops[(i + 1) % stops.length], way = W.path(a.x, a.z, b.x, b.z);
        if (!way) { ok = false; break; }
        way.forEach((q, k) => push(q[0], q[1], k === way.length - 1 && b.wait ? b.wait * (0.7 + r() * 0.6) : 0, b.face ?? null));
      }
      if (!ok || lp.x.length < 3) continue;
      const n = lp.x.length;
      lp.total = t + Math.hypot(lp.x[0] - lp.x[n - 1], lp.z[0] - lp.z[n - 1]) / speed;
      // evenly spaced (further apart than the longest stop, so nobody walks into whoever's stopped), some in pairs
      const count = Math.max(2, Math.floor((lp.total / (longest + 2.6)) * fill)), gap = lp.total / count;
      for (let i = 0; i < count; i++) {
        const off = i * gap + r() * Math.min(1.5, gap * 0.2), pair = r() < 0.3, side = pair ? 0.38 : (r() - 0.5) * 0.7, k = r();
        const kid = pair && r() < 0.35;
        const carry = room.kind === 'arcade' || room.look === 'market' ? (k < 0.5 ? 'bags' : k < 0.62 ? 'cup' : 'none') : room.look === 'station' ? (k < 0.4 ? 'case' : k < 0.55 ? 'phone' : k < 0.65 ? 'cup' : 'none')
          : room.look === 'gallery' ? (k < 0.35 ? 'camera' : k < 0.5 ? 'phone' : 'none') : k < 0.55 ? 'parcel' : 'none';
        const look: Look | undefined = room.look === 'warehouse' && room.kind === 'hall' ? 'apron' : undefined;
        g.slots.push({ role: 'passer', x: lp.x[0], y: lp.y[0], z: lp.z[0], yaw: 0, loop: lp, s: off, lat: side, carry, look });
        if (pair) g.slots.push({ role: 'passer', x: lp.x[0], y: lp.y[0], z: lp.z[0], yaw: 0, loop: lp, s: off + 0.15, lat: -side, look: kid ? 'kid' : look });
      }
    }
    if (g.slots.length) out.push(g);
    // b-boys who've found somewhere dry with a good floor
    for (const c of folk.rings) {
      const y = W.clearAt(c.x, c.z); if (y !== y) continue;
      let open = true; for (let i = 0; i < 12 && open; i++) { const a = (i / 12) * 6.2832, q = W.clearAt(c.x + Math.sin(a) * 3.5, c.z + Math.cos(a) * 3.5); open = q === q; }
      if (!open) continue;
      const cy: Gathering = { kind: 'cypher', x: c.x, z: c.z, y, r: 3.6, slots: [], room };
      for (let i = 0; i < 3; i++) cy.slots.push({ role: 'bboy', x: c.x, z: c.z, y, yaw: 0 });
      for (let i = 0, n = Math.round(6 + 5 * fill); i < n; i++) { const a = (i / n) * 6.2832 + r() * 0.2, d = 3.1 + r() * 0.5; cy.slots.push({ role: 'clap', x: c.x + Math.sin(a) * d, z: c.z + Math.cos(a) * d, y, yaw: a + Math.PI }); }
      out.push(cy);
      break;
    }
  }
  return out;
}
