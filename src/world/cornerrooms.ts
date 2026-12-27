// Rooms at a building's corners. A window's room is a box behind its own wall (render/rooms.ts), so
// two walls that meet would each have a room of their own there, and going round the corner it would
// turn into another. So a corner gets a box of its own, placed by the corner and not by either wall,
// and what's near the corner on both walls (and on whatever cuts the corner off) looks into that.

import type { Soup } from '../render/soup';

/** a wall, left to right as seen from outside: its ends on the map, and its place along the ring there (texture metres) */
export interface Side { x0: number; z0: number; x1: number; z1: number; u0: number; u1: number; /** which edge of the ring */ e: number; /** how near its ends a doorway comes, metres */ free0: number; free1: number; /** another building stands against it at that end */ shut0?: boolean; shut1?: boolean }

/** the part of a wall from place u0 to u1 that looks into a corner's room */
export interface Glazing {
  u0: number; u1: number;
  /** the texture's moved along by this much here (a corner shop has the one front on both streets) */
  shift: number;
  /** where in the room its two ends are, metres along the room's two axes */
  a0: number; b0: number; a1: number; b1: number;
  room: CornerRoom;
}
export interface CornerRoom {
  /** the headings of its axes: from the corner back along the wall to its left, and along the one to its right */
  h1: number; h2: number;
  /** how far it goes along each, metres */
  w: number; d: number;
  /** the texture's place at the corner, on either wall; and on a third, where the room takes in a narrow building's whole end (600 and up, or none: no windows to be seen from inside) */
  ua: number; ub: number; uc: number;
}

export interface CornerPlan {
  /** a window's bay, metres */
  bay: number;
  /** the least of each wall that's the corner's, and how big its room is, metres */
  least: number; size: number;
  /** a building no wider than this has the one room across its end */
  end: number;
  /** shop fronts: the one front goes round */
  oneFront?: boolean;
}

const DEG = Math.PI / 180;
/** a wall shorter than this between two others only cuts the corner off */
const SHORT = 2.6;

interface Corner { i: number; j: number; x: number; z: number; turn: number; da: number; db: number }

/** what looks into which corner's room, for each edge of the ring that has any of it (sides in order, left to right, all the way round) */
export function cornerRooms(S: Side[], plan: CornerPlan): Map<number, Glazing[]> {
  const out = new Map<number, Glazing[]>(), n = S.length;
  if (n < 3) return out;
  const len = S.map((s) => Math.hypot(s.x1 - s.x0, s.z1 - s.z0)), dx = S.map((s, i) => (s.x1 - s.x0) / len[i]), dz = S.map((s, i) => (s.z1 - s.z0) / len[i]);
  // how far round it turns from side i to the next (to the building's own side is more than nothing)
  const turn = S.map((_, i) => { const j = (i + 1) % n; return Math.atan2(dx[j] * dz[i] - dz[j] * dx[i], dx[i] * dx[j] + dz[i] * dz[j]); });
  // ---- the corners: from one proper wall to the next, over whatever bits of wall round it off
  const corners: Corner[] = [];
  for (let i = 0; i < n; i++) {
    if (len[i] < SHORT || S[i].shut1) continue;
    let j = i, t = 0, run = 0, ok = true;
    for (let k = 0; k < Math.min(n - 1, 14); k++) {
      if (turn[j] < -6 * DEG) { ok = false; break; }
      t += turn[j]; j = (j + 1) % n;
      if (len[j] >= SHORT) break;
      if (S[j].free0 < len[j]) { ok = false; break; }
      run += len[j];
    }
    if (!ok || j === i || len[j] < SHORT || S[j].shut0 || run > 9 || t < 38 * DEG || t > 150 * DEG) continue;
    // where the two walls would meet
    const a = S[i], b = S[j], det = dx[i] * dz[j] - dz[i] * dx[j], s = ((b.x0 - a.x1) * dz[j] - (b.z0 - a.z1) * dx[j]) / det;
    const x = a.x1 + dx[i] * s, z = a.z1 + dz[i] * s, db = Math.hypot(b.x0 - x, b.z0 - z);
    if (s < -0.05 || s > 8 || db > 8) continue;
    corners.push({ i, j, x, z, turn: t, da: Math.max(0, s), db });
  }
  if (!corners.length) return out;
  // ---- a narrow building's end is one room, with windows on three sides
  const at = new Map(corners.map((c) => [c.i, c])), ends = new Map<Corner, Corner>(), taken = new Set<Corner>();
  const square = (c: Corner) => Math.abs(c.turn - Math.PI / 2) < 16 * DEG;
  for (const c of [...corners].sort((p, q) => len[p.j] - len[q.j])) {
    const e = at.get(c.j);
    if (!e || e === c || taken.has(c) || taken.has(e) || e.j === c.i || len[c.j] > plan.end || !square(c) || !square(e)) continue;
    if (S[c.j].free0 < len[c.j]) continue;
    ends.set(c, e); taken.add(c); taken.add(e);
  }
  // ---- how much of each wall is whose: up to between two windows
  const left = new Map<number, number>(), right = new Map<number, number>(), whole = new Set<number>();
  for (const c of ends.keys()) whole.add(c.j);
  const { bay, least } = plan;
  for (const c of corners) {
    if (!whole.has(c.i)) right.set(c.i, Math.max(S[c.i].u0, Math.floor((S[c.i].u1 - least) / bay + 1e-4) * bay));
    if (!whole.has(c.j)) left.set(c.j, Math.min(S[c.j].u1, Math.ceil((S[c.j].u0 + least) / bay - 1e-4) * bay));
  }
  for (const [i, r] of right) {
    const l = left.get(i), s = S[i];
    if (l !== undefined && l > r) {
      const mid = (s.u0 + s.u1) / 2, k = Math.round(mid / bay) * bay, m = k > s.u0 + 1 && k < s.u1 - 1 ? k : mid;
      left.set(i, m); right.set(i, m);
    }
    // (not where there's a way in)
    if (s.u1 - right.get(i)! > s.free1) right.set(i, s.u1 - s.free1);
  }
  for (const [j, l] of left) if (l - S[j].u0 > S[j].free0) left.set(j, S[j].u0 + S[j].free0);

  for (const c of corners) {
    const end = ends.get(c);
    if (taken.has(c) && !end) continue;
    const A = S[c.i], B = S[c.j], C = end && S[end.j];
    // (a blunt corner's box leans over: longer, to be as deep)
    const lean = Math.min(1.5, 1 / Math.sin(c.turn)), e1x = -dx[c.i], e1z = -dz[c.i], e2x = dx[c.j], e2z = dz[c.j], det = e1x * e2z - e1z * e2x;
    const eA = A.u1 - right.get(c.i)! + c.da, eB = end ? 0 : left.get(c.j)! - B.u0 + c.db, eC = C ? left.get(end!.j)! - C.u0 + end!.db : 0;
    const fit = (e: number, l: number) => Math.min(25, Math.max(e, Math.min(plan.size * lean, l - 0.2)));
    const room: CornerRoom = {
      h1: Math.atan2(e1z, e1x), h2: Math.atan2(e2z, e2x),
      w: fit(Math.max(eA, eC), C ? Math.min(len[c.i] + c.da, len[end!.j] + end!.db) : len[c.i] + c.da),
      d: end ? Math.min(25, c.db + len[c.j] + end.da) : fit(eB, len[c.j] + c.db),
      ua: A.u1 + c.da, ub: B.u0 - c.db, uc: C ? C.u0 - end!.db : NaN,
    };
    // the shop front that goes round: the one the left wall ends in
    const front = plan.oneFront ? Math.floor((A.u1 - 0.01) / bay) : 0;
    const look = (i: number, from: number, to: number) => {
      const s = S[i], l = s.u1 - s.u0;
      const place = (u: number) => {
        const f = (u - s.u0) / l, x = s.x0 + (s.x1 - s.x0) * f - c.x, z = s.z0 + (s.z1 - s.z0) * f - c.z;
        return [Math.min(room.w, Math.max(0, (x * e2z - z * e2x) / det)), Math.min(room.d, Math.max(0, (e1x * z - e1z * x) / det))];
      };
      for (let u = from; u < to - 1e-3; ) {
        // (a front at a time)
        const k = Math.floor(u / bay + 1e-4), v = plan.oneFront ? Math.min(to, (k + 1) * bay) : to, [a0, b0] = place(u), [a1, b1] = place(v);
        if (v - u > 0.004) { let g = out.get(s.e); if (!g) out.set(s.e, (g = [])); g.push({ u0: u, u1: v, shift: plan.oneFront ? (front - k) * bay : 0, a0, b0, a1, b1, room }); }
        u = v;
      }
    };
    look(c.i, right.get(c.i)!, A.u1);
    for (let k = (c.i + 1) % n; k !== c.j; k = (k + 1) % n) look(k, S[k].u0, S[k].u1);
    look(c.j, B.u0, end ? B.u1 : left.get(c.j)!);
    if (end) {
      for (let k = (end.i + 1) % n; k !== end.j; k = (k + 1) % n) look(k, S[k].u0, S[k].u1);
      look(end.j, C!.u0, left.get(end.j)!);
    }
  }
  for (const g of out.values()) g.sort((p, q) => p.u0 - q.u0);
  return out;
}

/** the numbers a vertex says it with (render/rooms.ts), eight to go in 16 bits each; `turn`: the texture's length in metres, after which it repeats */
export function cornerCode(g: Glazing, end: boolean, turn: number): number[] {
  const r = g.room, ang = (h: number) => Math.round(((h / (2 * Math.PI)) % 1 + 1) * 65536) % 65536, cm = (u: number) => (isNaN(u) ? 65535 : Math.round((((u % turn) + turn) % turn) * 100));
  return [
    Math.min(65535, Math.round((end ? g.a1 : g.a0) * 1000)), Math.min(65535, Math.round((end ? g.b1 : g.b0) * 1000)), ang(r.h1), ang(r.h2),
    Math.max(1, Math.round(r.w * 10)) * 256 + Math.max(1, Math.round(r.d * 10)), cm(r.ua), cm(r.ub), cm(r.uc),
  ];
}

/**
 * A wall panel, whole or in the parts that look into a corner's room and the rest between them.
 * `at`: the texture's place at its first end, metres; it goes on by `way` a metre. `turn`: how much
 * of it the corner's numbers go round in; `per`: how much is one of the uv.
 */
export function wallPanel(a: Soup, P: number[][], tri: number[], nx: number, nz: number, c: number[], len: number, doors: { s0: number; s1: number; top: number }[] | null, looks: Glazing[] | undefined, at: number, way: number, turn: number, per: number) {
  const quad = (Q: number[][], g?: Glazing, back = false) => {
    if (g) {
      const n = a.pos.length / 3, e0 = cornerCode(g, back, turn), e1 = cornerCode(g, !back, turn);
      tri.forEach((t, i) => { const k = t === 1 || t === 2 ? e1 : e0; a.cor.push(n + i, k[0], k[1]); a.cor.push(k[2], k[3], k[4]); a.cor.push(k[5], k[6], k[7]); });
    }
    for (const t of tri) { const q = Q[t]; a.pos.push(q[0], q[1], q[2]); a.nor.push(nx, 0, nz); a.uv.push(q[3], q[4]); a.col.push(c[0], c[1], c[2]); }
  };
  if (!looks?.length) { if (doors?.length) holed(a, P, tri, nx, nz, c, len, doors); else quad(P); return; }
  const part = (s0: number, s1: number, shift: number) => {
    const p = (lo: number, hi: number, s: number) => { const f = s <= 0 ? 0 : s >= len ? 1 : s / len, A = P[lo], B = P[hi]; return [f === 1 ? B[0] : A[0] + (B[0] - A[0]) * f, A[1], f === 1 ? B[2] : A[2] + (B[2] - A[2]) * f, A[3] + (B[3] - A[3]) * f + shift / per, A[4]]; };
    return [p(0, 1, s0), p(0, 1, s1), p(3, 2, s1), p(3, 2, s0)];
  };
  // (along the wall as the ring goes, which may be right to left)
  const L = looks.map((g) => (way > 0 ? { g, s0: g.u0 - at, s1: g.u1 - at } : { g, s0: at - g.u1, s1: at - g.u0 })).sort((p, q) => p.s0 - q.s0);
  let s = 0;
  const plain = (to: number) => {
    if (to - s < 0.004) return;
    const Q = part(s, to, 0), D = doors?.filter((d) => d.s1 > s && d.s0 < to).map((d) => ({ s0: d.s0 - s, s1: d.s1 - s, top: d.top }));
    if (D?.length) holed(a, Q, tri, nx, nz, c, to - s, D); else quad(Q);
  };
  for (const { g, s0, s1 } of L) { plain(s0); quad(part(Math.max(s, s0), s1, g.shift), g, way < 0); s = s1; }
  plain(len);
}

/** a wall panel (P: its corners with u and v, bottom left first) with doorways cut out of it, each from s0 to s1 along and up to `top` */
function holed(a: Soup, P: number[][], tri: number[], nx: number, nz: number, c: number[], len: number, doors: { s0: number; s1: number; top: number }[]) {
  const y0 = P[0][1], y1 = P[2][1];
  const put = (s0: number, s1: number, lo: number, hi: number) => {
    if (s1 - s0 < 0.005 || hi - lo < 0.005) return;
    const at = (s: number, y: number) => { const f = s / len, g = (y - y0) / (y1 - y0); return [P[0][0] + (P[1][0] - P[0][0]) * f, y, P[0][2] + (P[1][2] - P[0][2]) * f, P[0][3] + (P[1][3] - P[0][3]) * f, P[0][4] + (P[3][4] - P[0][4]) * g]; };
    const Q = [at(s0, lo), at(s1, lo), at(s1, hi), at(s0, hi)];
    for (const t of tri) { const q = Q[t]; a.pos.push(q[0], q[1], q[2]); a.nor.push(nx, 0, nz); a.uv.push(q[3], q[4]); a.col.push(c[0], c[1], c[2]); }
  };
  let s = 0;
  for (const d of doors) { put(s, d.s0, y0, y1); put(d.s0, d.s1, Math.max(y0, d.top), y1); s = d.s1; }
  put(s, len, y0, y1);
}
