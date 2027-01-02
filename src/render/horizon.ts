import { pointInRing, segDist, type Pts } from '../geo/geom';

// What can't be seen from here. Round whoever's looking there's a skyline: for each way you could face, how
// high up you'd have to look to see over what's nearer. Anything further off that doesn't come up above it
// needn't be drawn, and down in the streets that's most of a city. It goes by the ground's own shape and by
// the plain solid buildings (not ones with a way through them or a room inside, nor what stands on legs).
// Everything's taken at its least favourable, and with a margin for how far the camera can go before it's
// looked at again: what's in doubt is drawn.

/** ways to face; and the distances it's built up at, each this much further than the last */
const WAYS = 180, STEP = (Math.PI * 2) / WAYS, FIRST = 7, GROW = 1.16, RINGS = 37;
/** how far the camera may have gone since (along, and up or down), metres; the ground as it's drawn may be this much lower than it is */
const ROOM = 2.2, RISE = 1, LOW = 0.9;
/** buildings further than this hide little that nearer ones don't */
const REACH = 320;
/** the lowest the ground goes in squares this big, near and far */
const FINE = 6, COARSE = 30;

const AT = new Float32Array(RINGS).map((_, j) => FIRST * GROW ** j), LOG = Math.log(GROW);
const SIN = new Float32Array(WAYS).map((_, i) => Math.sin(i * STEP)), COS = new Float32Array(WAYS).map((_, i) => Math.cos(i * STEP));

/** a solid block: its outline, and how high it goes */
export interface Block { ring: Pts; top: number }

export class Skyline {
  /** goes up each time it's looked round afresh */
  turn = 0;
  private bx: Float32Array; private bz: Float32Array; private br: Float32Array;
  /** at each distance, each way: how steeply up (or down) what's nearer comes */
  private lines = new Float32Array(WAYS * RINGS); private line = new Float32Array(WAYS);
  private head = new Int32Array(RINGS); private next: Int32Array; private a0: Float32Array; private a1: Float32Array; private tan: Float32Array;
  private fine: Float32Array; private coarse: Float32Array; private nf: number; private nc: number;
  private ex = Infinity; private ey = 0; private ez = 0; private sx = Infinity; private sz = 0; private open = true;

  constructor(private blocks: Block[], private half: number, private ground: (x: number, z: number) => number) {
    const n = blocks.length;
    this.bx = new Float32Array(n); this.bz = new Float32Array(n); this.br = new Float32Array(n); this.next = new Int32Array(n); this.a0 = new Float32Array(n); this.a1 = new Float32Array(n); this.tan = new Float32Array(n);
    blocks.forEach(({ ring }, i) => {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let k = 0; k < ring.length; k += 2) { x0 = Math.min(x0, ring[k]); x1 = Math.max(x1, ring[k]); z0 = Math.min(z0, ring[k + 1]); z1 = Math.max(z1, ring[k + 1]); }
      const x = (this.bx[i] = (x0 + x1) / 2), z = (this.bz[i] = (z0 + z1) / 2); let r = 0; for (let k = 0; k < ring.length; k += 2) r = Math.max(r, Math.hypot(ring[k] - x, ring[k + 1] - z)); this.br[i] = r;
    });
    const low = (size: number, by: number) => {
      const m = Math.ceil((half * 2) / size), out = new Float32Array(m * m).fill(Infinity), k = Math.round(size / by);
      for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { let l = Infinity; for (let b = 0; b <= k; b++) for (let a = 0; a <= k; a++) { const h = ground(Math.min(half, i * size - half + a * by), Math.min(half, j * size - half + b * by)); if (h < l) l = h; } out[j * m + i] = l; }
      return [out, m] as const;
    };
    [this.fine, this.nf] = low(FINE, 2); [this.coarse, this.nc] = low(COARSE, 3);
  }

  /** does what it last worked out still hold for somebody looking from here? */
  holds(x: number, y: number, z: number) { return !this.open && Math.abs(y - this.ey) <= RISE && (x - this.ex) ** 2 + (z - this.ez) ** 2 <= ROOM * ROOM; }

  /** is anything of this in sight? Its middle and how far it reaches from that, on the map, and its highest point. (Only to be asked while it `holds`) */
  hides(x: number, z: number, r: number, top: number): boolean {
    const dx = x - this.ex, dz = z - this.ez, d = Math.sqrt(dx * dx + dz * dz), R = r + ROOM; if (d - R < FIRST) return false;
    const at = Math.min(RINGS - 1, Math.floor(Math.log((d - R) / FIRST) / LOG)) * WAYS, mid = Math.atan2(dx, dz), half = Math.asin(R / d), h = top - this.ey + RISE, t = h > 0 ? h / (d - R) : h / (d + R), L = this.lines;
    for (let k = Math.floor((mid - half) / STEP), e = Math.floor((mid + half) / STEP); k <= e; k++) if (L[at + ((k % WAYS) + WAYS) % WAYS] <= t) return false;
    return true;
  }

  /** look round from (x, y, z), if it's somewhere new. (px, pz): the skater, who can be seen through a wall that's in the way, and so can what's behind them */
  look(x: number, y: number, z: number, px: number, pz: number) {
    if (Math.abs(y - this.ey) <= RISE * 0.6 && (x - this.ex) ** 2 + (z - this.ez) ** 2 <= (ROOM * 0.6) ** 2 && (px - this.sx) ** 2 + (pz - this.sz) ** 2 < 1) return;
    this.ex = x; this.ey = y; this.ez = z; this.sx = px; this.sz = pz; this.turn++;
    // (down a hole, or off the edge: no telling)
    this.open = Math.abs(x) > this.half || Math.abs(z) > this.half || y < this.ground(x, z) + 0.1;
    if (this.open) return;
    const { blocks, bx, bz, br, head, next, a0, a1, tan, line, lines, half } = this;
    head.fill(-1); line.fill(-Infinity);
    const up = y + RISE;
    // the buildings round about: which ways each of them covers from side to side, and how far up
    for (let i = 0; i < blocks.length; i++) {
      const dx = bx[i] - x, dz = bz[i] - z, d2 = dx * dx + dz * dz, R = br[i]; if (d2 > (REACH + R) * (REACH + R)) continue;
      const d = Math.sqrt(d2), B = blocks[i], P = B.ring;
      if (d < R + 14 && this.through(P, x, z, px, pz)) continue;
      let lo = Infinity, hi = -Infinity, far = 0;
      for (let k = 0; k < P.length; k += 2) {
        const vx = P[k] - x, vz = P[k + 1] - z, dv = Math.sqrt(vx * vx + vz * vz), a = Math.atan2(dz * vx - dx * vz, dx * vx + dz * vz), slip = dv > ROOM ? Math.asin(ROOM / dv) : Math.PI;
        if (a + slip < lo) lo = a + slip; if (a - slip > hi) hi = a - slip; if (dv > far) far = dv;
      }
      if (hi - lo < STEP) continue;
      const mid = Math.atan2(dx, dz), h = B.top - up, j = Math.max(0, Math.ceil(Math.log((far + ROOM) / FIRST) / LOG)); if (j >= RINGS) continue;
      a0[i] = mid + lo; a1[i] = mid + hi; tan[i] = h > 0 ? h / (far + ROOM) : h / Math.max(0.5, d - R - ROOM);
      next[i] = head[j]; head[j] = i;
    }
    // and outwards, a distance at a time
    for (let j = 0; j < RINGS; j++) {
      const D = AT[j], near = D < 170, size = near ? FINE : COARSE, m = near ? this.nf : this.nc, G = near ? this.fine : this.coarse;
      for (let k = 0, was = NaN; k <= WAYS; k++) {
        const q = k % WAYS, gi = Math.floor((x + SIN[q] * D + half) / size), gj = Math.floor((z + COS[q] * D + half) / size), g = gi < 0 || gj < 0 || gi >= m || gj >= m ? -Infinity : G[gj * m + gi];
        if (k) { const h = Math.min(was, g) - LOW - up, t = h > 0 ? h / (D + ROOM) : h / Math.max(1, D - ROOM); if (t > line[k - 1]) line[k - 1] = t; }
        was = g;
      }
      for (let i = head[j]; i >= 0; i = next[i]) {
        const t = tan[i]; for (let k = Math.ceil(a0[i] / STEP), e = Math.floor(a1[i] / STEP); k < e; k++) { const q = ((k % WAYS) + WAYS) % WAYS; if (t > line[q]) line[q] = t; }
      }
      lines.set(line, j * WAYS);
    }
  }

  /** is this one you're up against, or in, or that's between the camera and the skater? */
  private through(P: Pts, x: number, z: number, px: number, pz: number) {
    for (let t = 0; t <= 1; t += 0.2) {
      const qx = x + (px - x) * t, qz = z + (pz - z) * t; if (pointInRing(qx, qz, P)) return true;
      for (let k = 0, n = P.length; k < n; k += 2) { const e = (k + 2) % n; if (segDist(qx, qz, P[k], P[k + 1], P[e], P[e + 1])[0] < (t ? 2.4 : 3.8)) return true; }
    }
    return false;
  }
}

/** the one for where you are, if there is one */
export const SKY: { line: Skyline | null } = { line: null };
