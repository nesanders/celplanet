import type { Aero, Runway } from '../geo/aero';
import { clipLine, segDist, type Pts } from '../geo/geom';

// The way about an airfield on the ground: taxiways, stands' lead-in lines and the runways
// themselves joined into one network, and the shortest way through it that a plane can turn along.

interface Edge { a: number; b: number; len: number; runway: number }
const NEAR = 28;

export class Taxi {
  readonly x: number[] = []; readonly z: number[] = [];
  readonly edges: Edge[] = [];
  private from: number[][] = [];
  /** nodes along each runway (its place in the list), in order from its a end */
  readonly along = new Map<number, number[]>();
  private ids = new Map<string, number>();

  constructor(aero: Aero, half: number) {
    const lim = half - 6, ways: { n: number[]; runway: number }[] = [];
    const way = (pts: Pts, runway = -1) => { const n: number[] = []; for (let i = 0; i < pts.length; i += 2) { const k = this.node(pts[i], pts[i + 1]); if (n[n.length - 1] !== k) n.push(k); } if (n.length > 1) ways.push({ n, runway }); return n; };
    for (const t of aero.taxiways) for (const p of clipLine(t.pts, lim)) way(p.pts);
    for (const s of aero.stands) if (!s.point) way(s.pts);
    const taxi = this.x.length;
    aero.runways.forEach((r, i) => {
      if (!r.here) return;
      const c = clipLine([r.ax, r.az, r.bx, r.bz], lim)[0]?.pts; if (!c || c.length < 4) return;
      const L = Math.hypot(r.bx - r.ax, r.bz - r.az), ux = (r.bx - r.ax) / L, uz = (r.bz - r.az) / L, at = (k: number) => (this.x[k] - r.ax) * ux + (this.z[k] - r.az) * uz;
      const s0 = (c[0] - r.ax) * ux + (c[1] - r.az) * uz, s1 = (c[c.length - 2] - r.ax) * ux + (c[c.length - 1] - r.az) * uz, on: number[] = [this.node(c[0], c[1]), this.node(c[c.length - 2], c[c.length - 1])];
      // (taxiways meet it on its centre line)
      for (let k = 0; k < taxi; k++) { const s = at(k); if (s > s0 && s < s1 && Math.abs(-(this.x[k] - r.ax) * uz + (this.z[k] - r.az) * ux) < 4) on.push(k); }
      const n = [...new Set(on)].sort((p, q) => at(p) - at(q)); ways.push({ n, runway: i }); this.along.set(i, n);
    });
    // loose ends reach for whatever they stop just short of
    const uses = new Int32Array(this.x.length); for (const w of ways) for (const k of w.n) uses[k]++;
    for (const w of ways) for (const e of [0, w.n.length - 1]) {
      const k = w.n[e]; if (uses[k] > 1 || w.runway >= 0) continue;
      let best = NEAR, at: { w: { n: number[] }; i: number; t: number } | null = null;
      for (const o of ways) { if (o === w) continue; for (let i = 0; i + 1 < o.n.length; i++) { const [d, t] = segDist(this.x[k], this.z[k], this.x[o.n[i]], this.z[o.n[i]], this.x[o.n[i + 1]], this.z[o.n[i + 1]]); if (d < best) { best = d; at = { w: o, i, t }; } } }
      if (!at) continue;
      const p = at.w.n[at.i], q = at.w.n[at.i + 1], j = at.t < 0.02 ? p : at.t > 0.98 ? q : this.node(this.x[p] + (this.x[q] - this.x[p]) * at.t, this.z[p] + (this.z[q] - this.z[p]) * at.t);
      if (j !== p && j !== q) at.w.n.splice(at.i + 1, 0, j);
      if (j !== k) { if (e) w.n.push(j); else w.n.unshift(j); }
    }
    this.from = this.x.map(() => []);
    for (const w of ways) for (let i = 0; i + 1 < w.n.length; i++) for (const [a, b] of [[w.n[i], w.n[i + 1]], [w.n[i + 1], w.n[i]]]) {
      const len = Math.hypot(this.x[a] - this.x[b], this.z[a] - this.z[b]); if (len < 0.01) continue;
      this.from[a].push(this.edges.length); this.edges.push({ a, b, len, runway: w.runway });
    }
    this.outs(lim);
  }
  private outs(lim: number) {
    for (const e of this.edges) {
      if (e.runway >= 0 || (Math.abs(this.x[e.b]) < lim - 0.5 && Math.abs(this.z[e.b]) < lim - 0.5) || this.exits.some((q) => q.k === e.b)) continue;
      const ux = (this.x[e.b] - this.x[e.a]) / e.len, uz = (this.z[e.b] - this.z[e.a]) / e.len, out = Math.abs(this.x[e.b]) >= lim - 0.5 ? ux * Math.sign(this.x[e.b]) : uz * Math.sign(this.z[e.b]); if (out > 0.5) this.exits.push({ k: e.b, ux, uz });
    }
  }
  private node(x: number, z: number) { const k = `${Math.round(x * 2)},${Math.round(z * 2)}`; let i = this.ids.get(k); if (i === undefined) { i = this.x.length; this.ids.set(k, i); this.x.push(x); this.z.push(z); } return i; }
  nearest(x: number, z: number, far = 6): number { let best = far, at = -1; for (let i = 0; i < this.x.length; i++) { const d = Math.hypot(this.x[i] - x, this.z[i] - z); if (d < best) { best = d; at = i; } } return at; }

  /**
   * The way from one node to another, as nodes. It never doubles back sharper than a plane can
   * turn; `dir`: the way it's facing to begin with (`strict`: and must set off); `last`: the way it must
   * be facing when it gets there; `keep`: off the runways as far as it can.
   */
  route(a: number, b: number, dir: [number, number] | null = null, keep = false, last: [number, number] | null = null, strict = false): number[] | null {
    if (a < 0 || b < 0) return null;
    const E = this.edges, cost = new Float64Array(E.length).fill(Infinity), prev = new Int32Array(E.length).fill(-1), done = new Uint8Array(E.length), heap: [number, number][] = [];
    const push = (c: number, e: number) => { heap.push([c, e]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const t = heap[0], l = heap.pop()!; if (heap.length) { heap[0] = l; let i = 0; for (;;) { let m = i; for (const c of [i * 2 + 1, i * 2 + 2]) if (c < heap.length && heap[c][0] < heap[m][0]) m = c; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return t; };
    const w = (e: Edge) => e.len * (e.runway >= 0 ? (keep ? 6 : 2.5) : 1), turn = (ux: number, uz: number, e: Edge) => (ux * (this.x[e.b] - this.x[e.a]) + uz * (this.z[e.b] - this.z[e.a])) / e.len;
    for (const i of this.from[a]) { const c = dir ? turn(dir[0], dir[1], E[i]) : 1; if (c < (strict ? 0.7 : -0.5)) continue; cost[i] = w(E[i]) + (1 - c) * 30; push(cost[i], i); }
    while (heap.length) {
      const [c, i] = pop(); if (done[i]) continue; done[i] = 1; const e = E[i];
      if (e.b === b && (!last || turn(last[0], last[1], e) > 0.7)) { const out = [b]; for (let k = i; k >= 0; k = prev[k]) out.push(E[k].a); return out.reverse(); }
      const ux = (this.x[e.b] - this.x[e.a]) / e.len, uz = (this.z[e.b] - this.z[e.a]) / e.len;
      for (const j of this.from[e.b]) { if (done[j]) continue; const k = turn(ux, uz, E[j]); if (k < -0.45) continue; const n = c + w(E[j]) + (1 - k) * 25; if (n < cost[j]) { cost[j] = n; prev[j] = i; push(n, j); } }
    }
    return null;
  }
  /** where taxiways go off the edge of the square, and the way out there */
  readonly exits: { k: number; ux: number; uz: number }[] = [];
  pts(n: number[]): Pts { return n.flatMap((k) => [this.x[k], this.z[k]]); }
}

/** which way a runway is in use: landing and taking off from its a end towards its b end (1), or back (-1) */
export interface Ops { r: Runway; i: number; way: 1 | -1; /** the end planes start from, and their heading */ x: number; z: number; ux: number; uz: number; len: number; /** landing threshold, from there */ set: number; /** how much of it is in the square: from, to (metres from the start) */ s0: number; s1: number }
/** can planes land and take off in what the square holds of it? */
export const runs = (o: Ops) => o.r.here && Math.min(o.len, o.s1) - Math.max(0, o.s0) > 700 && o.s0 < o.set + 400;
export function opsOf(aero: Aero, half: number, seed: number): Ops[] {
  const out: Ops[] = []; let main: Ops | null = null;
  const one = (r: Runway, i: number, way: 1 | -1): Ops => {
    const L = Math.hypot(r.bx - r.ax, r.bz - r.az), ux = ((r.bx - r.ax) / L) * way, uz = ((r.bz - r.az) / L) * way, x = way > 0 ? r.ax : r.bx, z = way > 0 ? r.az : r.bz;
    let s0 = Infinity, s1 = -Infinity; const c = clipLine([x, z, x + ux * L, z + uz * L], half)[0]?.pts; if (c) for (let k = 0; k < c.length; k += 2) { const s = (c[k] - x) * ux + (c[k + 1] - z) * uz; s0 = Math.min(s0, s); s1 = Math.max(s1, s); }
    return { r, i, way, x, z, ux, uz, len: L, set: way > 0 ? r.da : r.db, s0, s1 };
  };
  const good = (o: Ops) => {
    // here: the touchdown in the square, and room after it; in line with the square: coming in over it
    if (o.r.here) { const t = o.set + 280, k = (t > o.s0 + 60 && t < o.s1 - 200 ? 2 : 0) + (o.s1 > o.len - 50 ? 0.4 : 0); return k; }
    return -(o.x * o.ux + o.z * o.uz) < 0 ? 1.5 : 0;
  };
  const order = aero.runways.map((r, i) => ({ r, i })).sort((p, q) => Number(q.r.here) - Number(p.r.here) || Number(q.r.large) - Number(p.r.large) || Math.hypot(q.r.bx - q.r.ax, q.r.bz - q.r.az) - Math.hypot(p.r.bx - p.r.ax, p.r.bz - p.r.az));
  for (const { r, i } of order) {
    const f = one(r, i, 1), b = one(r, i, -1), gf = good(f) + (seed & 1 ? 0.2 : 0), gb = good(b);
    // (everybody goes the way the wind says; runways across it, whichever way is nearer that)
    let o: Ops; if (!main) o = main = gf >= gb ? f : b; else { const d: number = f.ux * main.ux + f.uz * main.uz; o = Math.abs(d) < 0.15 ? (gf >= gb ? f : b) : d > 0 ? f : b; }
    out.push(o);
  }
  return out;
}
