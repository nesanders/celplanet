import type { Actor, Session } from './session';
import type { MapData } from '../geo/mapdata';
import type { Proj } from '../geo/project';
import type { World } from '../world/collision';

// GAME mode's street map starts out as a pencil sketch, and gets its colour (and its markers) where
// you've been: a circle round you as you go, a wider one from up high. The square is sixteen blocks;
// one with nearly all of its streets seen pays, and so does the last. What's been seen is kept with
// the rest of your progress, as a grid of cells by where on Earth they are, so a square that
// overlaps one you've skated starts with the part they share.

/** cells along a side (about 16 m each), and blocks */
const N = 100, B = 4;
/** how far you see from street level, how much further for each metre up, and at the very most */
const NEAR = 60, UP = 1.6, FAR = 180;
/** this much of a block's streets and it's done; one with fewer street cells than this isn't asked for */
const DONE = 0.9, LEAST = 10;
export const BLOCK_POINTS = 2, ALL_POINTS = 10;

/** a square's centre, and which of its cells have been seen (a bit each, base 64) */
export interface Patch { lat: number; lon: number; b: string }

const pack = (a: Uint8Array) => {
  let s = '';
  for (let i = 0; i < a.length; i += 8) { let v = 0; for (let k = 0; k < 8; k++) if (a[i + k]) v |= 1 << k; s += String.fromCharCode(v); }
  return btoa(s);
};
const unpack = (b: string) => {
  const out = new Uint8Array(N * N);
  try { const s = atob(b); for (let i = 0; i < out.length; i++) out[i] = (s.charCodeAt(i >> 3) >> (i & 7)) & 1; } catch { /* (not a map) */ }
  return out;
};

export class Uncover implements Actor {
  /** 1 where it's been seen, row by row from the north west */
  readonly cells = new Uint8Array(N * N);
  readonly n = N;
  /** a circle just seen, for the maps to rub out */
  onSee: ((x: number, z: number, r: number) => void) | null = null;
  private half: number;
  private step: number;
  private last = { x: 1e9, z: 1e9, r: 0 };
  /** the cells with a street or a path in them, and by block how many there are, and how many are seen */
  private street = new Uint8Array(N * N);
  private want = new Uint16Array(B * B);
  private got = new Uint16Array(B * B);
  private packed: string | null = null;

  constructor(md: MapData, private world: World, private proj: Proj, had: Patch[] | undefined,
    private onBlock: (at: { x: number; z: number }, done: number, of: number) => void) {
    this.half = md.half; this.step = (md.half * 2) / N;
    for (const r of md.roads) for (let i = 0; i + 3 < r.pts.length; i += 2) {
      const ax = r.pts[i], az = r.pts[i + 1], dx = r.pts[i + 2] - ax, dz = r.pts[i + 3] - az, m = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 8));
      for (let k = 0; k <= m; k++) { const c = this.at(ax + (dx * k) / m, az + (dz * k) / m); if (c >= 0) this.street[c] = 1; }
    }
    // (bare hills: all of it that's dry)
    if (!md.roads.length) for (let c = 0; c < N * N; c++) { const [x, z] = this.mid(c); if (!isFinite(world.waterAt(x, z))) this.street[c] = 1; }
    for (let c = 0; c < N * N; c++) if (this.street[c]) this.want[this.block(c)]++;
    for (const p of had ?? []) {
      const seen = unpack(p.b), ox = proj.x(p.lon), oz = proj.z(p.lat);
      for (let c = 0; c < N * N; c++) {
        const [x, z] = this.mid(c), i = Math.floor((x - ox + this.half) / this.step), j = Math.floor((z - oz + this.half) / this.step);
        if (i >= 0 && j >= 0 && i < N && j < N && seen[j * N + i]) this.mark(c);
      }
    }
  }

  private at(x: number, z: number) {
    const i = Math.floor((x + this.half) / this.step), j = Math.floor((z + this.half) / this.step);
    return i >= 0 && j >= 0 && i < N && j < N ? j * N + i : -1;
  }
  private mid(c: number): [number, number] { return [((c % N) + 0.5) * this.step - this.half, (Math.floor(c / N) + 0.5) * this.step - this.half]; }
  private block(c: number) { return Math.floor((Math.floor(c / N) * B) / N) * B + Math.floor(((c % N) * B) / N); }
  private mark(c: number) {
    if (this.cells[c]) return false;
    this.cells[c] = 1; this.packed = null;
    if (this.street[c]) this.got[this.block(c)]++;
    return true;
  }

  /** has the map got this far? */
  seen(x: number, z: number) { const c = this.at(x, z); return c < 0 || this.cells[c] === 1; }
  private whole(b: number) { return this.got[b] >= this.want[b] * DONE; }
  private get asked() { return [...this.want.keys()].filter((b) => this.want[b] >= LEAST); }
  get blocks() { return this.asked.length; }
  get done() { return this.asked.filter((b) => this.whole(b)).length; }
  /** how much of the streets has been seen, 0..1 */
  get share() { let a = 0, b = 0; for (let i = 0; i < B * B; i++) { a += this.got[i]; b += this.want[i]; } return b ? Math.min(1, a / b) : 1; }

  /** everything within r of here has been seen */
  see(x: number, z: number, r: number, tell = false) {
    const was = tell ? this.asked.filter((b) => this.whole(b)) : [];
    const k = Math.ceil(r / this.step), i0 = Math.floor((x + this.half) / this.step), j0 = Math.floor((z + this.half) / this.step);
    let any = false;
    for (let j = Math.max(0, j0 - k); j <= Math.min(N - 1, j0 + k); j++) for (let i = Math.max(0, i0 - k); i <= Math.min(N - 1, i0 + k); i++) {
      const c = j * N + i;
      if (this.cells[c]) continue;
      const [cx, cz] = this.mid(c);
      if (Math.hypot(cx - x, cz - z) <= r && this.mark(c)) any = true;
    }
    if (!any) return;
    this.onSee?.(x, z, r);
    if (!tell) return;
    const all = this.asked;
    for (const b of all) if (this.whole(b) && !was.includes(b)) {
      const s = (this.half * 2) / B;
      this.onBlock({ x: ((b % B) + 0.5) * s - this.half, z: (Math.floor(b / B) + 0.5) * s - this.half }, all.filter((o) => this.whole(o)).length, all.length);
    }
  }

  update(_dt: number, s: Session) {
    const p = s.player.pos, l = this.last;
    if (!s.canAct()) return;
    const up = Math.max(0, p.y - this.world.terrainAt(p.x, p.z)), r = Math.min(FAR, NEAR + up * UP);
    if (Math.hypot(p.x - l.x, p.z - l.z) < 5 && r < l.r + 6) return;
    l.x = p.x; l.z = p.z; l.r = r;
    this.see(p.x, p.z, r, true);
  }

  save(): Patch { return { lat: this.proj.lat0, lon: this.proj.lon0, b: (this.packed ??= pack(this.cells)) }; }
}
