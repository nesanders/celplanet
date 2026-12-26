import * as THREE from 'three';
import { bake, box, type Part } from './meshes';

// The boats: hulls drawn out from a few numbers, with everything on them painted into one mesh a
// kind (two where there are windows to light at night). Bow towards +z, y = 0 at the waterline. What
// you can stand on is put down along with it: the deck inside the hull's outline, and cabins, hatches
// and containers on it as blocks with flat or sloping tops.

export interface Block { x0: number; x1: number; z0: number; z1: number; h0: number; h1: number }
export type BoatKind = 'row' | 'swan' | 'canoe' | 'kayak' | 'dinghy' | 'yacht' | 'speed' | 'jetski' | 'fishing' | 'taxi' | 'tour' | 'barge' | 'tug' | 'ferry' | 'ship'
  | 'steamer' | 'motoryacht' | 'gondola' | 'longtail' | 'junk' | 'dhow';
export interface BoatStock {
  kind: BoatKind; len: number; wid: number;
  /** room it needs over it (bridges) */
  air: number;
  /** cruising speed, m/s */
  v: number;
  body: THREE.BufferGeometry; glass: THREE.BufferGeometry | null;
  /** oars, a paddle or a paddle wheel: worked from `at` */
  work: { geo: THREE.BufferGeometry; how: 'oars' | 'paddle' | 'wheel'; at: [number, number, number] } | null;
  liveries: number[];
  /** the deck's half width and height at t (0 stern, 1 bow), and what stands on it */
  wide(t: number): number; deck(t: number): number; blocks: Block[];
  /** how far its sides stand above the deck */
  lip: number;
  /** how much it rolls in the swell, and leans under sail */
  roll: number; heel: number;
}

const DARK = 0x2a2838, STEEL = 0xc9c6da, CREAM = 0xfff6e0, TEAK = 0xe0a868, GLASS = 0x33406e, RED = 0xff4f4a, WOOD = 0x9a5a3a, WHITE = 0xffffff, GOLD = 0xffd04a, KEEL = 0xb8383a;
const SKIN = [0xf0b890, 0x8a5a3c, 0xd89868, 0x5a3a2c], HAIR = [0x3a2432, 0x1c1626, 0xc8843a, 0x6a3a2a], TOPS = [0xff4f6a, 0x2fb4ee, 0xffc628, 0x3ac87a, 0xfff6e0, 0x8a5ae8, 0xff8a34];
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

class Yard {
  body: Part[] = []; glassy: Part[] = []; blocks: Block[] = [];
  wide = (_t: number) => 0; deck = (_t: number) => 0;
  lip = 0;
  private folk = 0;
  constructor(readonly L: number, readonly W: number) {}

  put(g: THREE.BufferGeometry, c: number, paint = false) { this.body.push({ g, c, paint: paint ? undefined : false }); return this; }
  /** a box standing at height y, solid or not */
  box(w: number, h: number, l: number, x: number, y: number, z: number, c: number, o: { paint?: boolean; solid?: boolean } = {}) {
    this.put(box(w, h, l, x, y + h / 2, z), c, o.paint);
    if (o.solid) this.solid(x - w / 2, x + w / 2, z - l / 2, z + l / 2, y + h);
    return this;
  }
  solid(x0: number, x1: number, z0: number, z1: number, h0: number, h1 = h0) { this.blocks.push({ x0, x1, z0, z1, h0, h1 }); return this; }
  glass(w: number, h: number, l: number, x: number, y: number, z: number) { this.glassy.push({ g: box(w, h, l, x, y + h / 2, z), c: WHITE }); return this; }
  /** (one that stands up, as thick as a post or more, is solid) */
  bar(a: THREE.Vector3, b: THREE.Vector3, r: number, c: number, sides = 5, r1 = r) {
    if (r > 0.045 && Math.abs(a.x - b.x) < 0.35 && Math.abs(a.z - b.z) < 0.35 && Math.abs(b.y - a.y) > 1) this.solid(a.x - r - 0.04, a.x + r + 0.04, a.z - r - 0.04, a.z + r + 0.04, Math.max(a.y, b.y));
    const d = b.clone().sub(a), l = d.length();
    return this.put(new THREE.CylinderGeometry(r1, r, l, sides).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), c);
  }
  /** triangles seen from both sides (sails, awnings) */
  cloth(p: THREE.Vector3[], c: number, paint = false) {
    const a: number[] = [];
    for (let i = 1; i + 1 < p.length; i++) for (const t of [[p[0], p[i], p[i + 1]], [p[0], p[i + 1], p[i]]]) for (const q of t) a.push(q.x, q.y, q.z);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); g.computeVertexNormals();
    return this.put(g, c, paint);
  }
  /**
   * The hull: `h` of freeboard, rising to the bow (and stern); how full its ends are; its sides stand
   * `lip` above the deck. The topsides take the livery, with a band of the boot colour at the water.
   */
  hull(o: { h: number; bow?: number; aft?: number; stern?: number; full?: number; lip?: number; deck?: number; boot?: number; paint?: boolean; col?: number; rim?: number }) {
    const { L, W } = this, n = 12, bow = o.bow ?? 0.3, aft = o.aft ?? 0, stern = o.stern ?? 0.8, full = o.full ?? 0.62, lip = o.lip ?? 0.12, ends = stern < 0.1;
    const wide = this.wide = (t: number) => (W / 2) * (t > full ? Math.max(0.015, Math.cos(((t - full) / (1 - full)) * 1.57) ** 0.75) : t < 0.38 ? (ends ? Math.max(0.015, Math.sin((t / 0.38) * 1.57) ** 0.75) : stern + (1 - stern) * Math.sin((t / 0.38) * 1.57)) : 1);
    const up = (t: number) => o.h + bow * Math.max(0, (t - 0.4) / 0.6) ** 2 + aft * Math.max(0, (0.4 - t) / 0.4) ** 2;
    this.deck = (t) => up(t) - lip; this.lip = lip;
    const zs = (t: number, k: number) => -L / 2 + L * (ends ? 0.5 + (t - 0.5) * k : 1 - (1 - t) * 1 - t * (1 - k)); // (raked in towards the water)
    const side: number[] = [], boot: number[] = [], deck: number[] = [], rim: number[] = [];
    const quad = (a: number[], p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3, s: THREE.Vector3) => { for (const v of [p, r, q, p, s, r]) a.push(v.x, v.y, v.z); };
    const at = (t: number, s: number, y: number, kw: number, kz: number) => V(s * wide(t) * kw, y, zs(t, kz));
    for (let i = 0; i < n; i++) {
      const a = i / n, b = (i + 1) / n, w0 = o.h * 0.22;
      for (const s of [-1, 1]) {
        const g = (t: number) => at(t, s, up(t), 1, 1), m = (t: number) => at(t, s, w0, 0.94, 0.965), k = (t: number) => at(t, s, -0.45, 0.6, 0.93), e = (t: number) => at(t, s, up(t), 0.9, 1), d = (t: number) => at(t, s, up(t) - lip, 0.9, 1);
        const go = (arr: number[], p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3, w: THREE.Vector3) => (s > 0 ? quad(arr, p, q, r, w) : quad(arr, w, r, q, p));
        go(side, m(a), m(b), g(b), g(a)); go(boot, k(a), k(b), m(b), m(a)); go(rim, g(a), g(b), e(b), e(a)); go(rim, e(a), e(b), d(b), d(a));
      }
      const y0 = up(a) - lip, y1 = up(b) - lip;
      quad(deck, at(a, -1, y0, 0.92, 1), at(a, 1, y0, 0.92, 1), at(b, 1, y1, 0.92, 1), at(b, -1, y1, 0.92, 1));
    }
    if (!ends) { const y = up(0), w0 = o.h * 0.22; quad(side, at(0, -1, w0, 0.94, 0.965), at(0, 1, w0, 0.94, 0.965), at(0, 1, y, 1, 1), at(0, -1, y, 1, 1)); quad(boot, at(0, -1, -0.45, 0.6, 0.93), at(0, 1, -0.45, 0.6, 0.93), at(0, 1, w0, 0.94, 0.965), at(0, -1, w0, 0.94, 0.965)); quad(rim, at(0, 1, y, 0.9, 1), at(0, -1, y, 0.9, 1), at(0, -1, y - lip, 0.9, 1), at(0, 1, y - lip, 0.9, 1)); }
    const geo = (a: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); g.computeVertexNormals(); return g; };
    this.put(geo(side), o.col ?? WHITE, o.paint ?? true).put(geo(boot), o.boot ?? KEEL).put(geo(rim), o.rim ?? CREAM).put(geo(deck), o.deck ?? TEAK);
    return this;
  }
  /** somebody aboard: sitting or standing with their feet (or seat) at y, facing `yaw` */
  person(x: number, y: number, z: number, yaw = 0, how: 'sit' | 'stand' = 'sit', top?: number) {
    { const r = this.W < 1.5 ? 0.17 : 0.2; this.solid(x - r, x + r, z - r, z + r, y + (how === 'sit' ? 0.95 : 1.7)); }
    const k = this.folk++, m = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z), p = (g: THREE.BufferGeometry, c: number) => this.put(g.applyMatrix4(m), c);
    const hip = how === 'sit' ? 0.08 : 0.86, shirt = top ?? TOPS[(k * 3 + Math.round(this.L)) % TOPS.length], skin = SKIN[(k * 5 + Math.round(this.W * 3)) % 4], legs = [0x2f5fd0, 0x4a3a78, 0xfff6e0][k % 3];
    p(new THREE.CylinderGeometry(0.17, 0.14, 0.56, 6).translate(0, hip + 0.3, 0), shirt);
    p(new THREE.IcosahedronGeometry(0.15, 1).translate(0, hip + 0.76, 0.01), skin);
    p(new THREE.SphereGeometry(0.17, 7, 4, 0, 6.29, 0, 1.6).rotateX(-0.4).translate(0, hip + 0.79, -0.01), HAIR[(k * 7 + 1) % 4]);
    for (const s of [-1, 1]) {
      if (how === 'sit') { p(new THREE.BoxGeometry(0.13, 0.14, 0.44).translate(s * 0.09, hip, 0.2), legs); p(new THREE.BoxGeometry(0.11, 0.4, 0.12).translate(s * 0.09, hip - 0.2, 0.4), legs); }
      else p(new THREE.BoxGeometry(0.13, 0.88, 0.15).translate(s * 0.09, 0.44, 0), legs);
      p(new THREE.BoxGeometry(0.09, 0.42, 0.1).rotateX(-0.7).translate(s * 0.22, hip + 0.36, 0.13), shirt);
    }
    return this;
  }
  /** a cabin with a band of windows round it and a roof to roll on */
  cabin(w: number, h: number, l: number, x: number, y: number, z: number, c: number, o: { paint?: boolean; roof?: number; sill?: number; band?: number; solid?: boolean } = {}) {
    this.box(w, h, l, x, y, z, c, { paint: o.paint });
    const s = o.sill ?? 0.45, b = o.band ?? 0.34;
    this.glass(w + 0.05, h * b, l * 0.9, x, y + h * s, z).glass(w * 0.86, h * b, l + 0.05, x, y + h * s, z);
    this.box(w + 0.3, 0.1, l + 0.3, x, y + h, z, o.roof ?? CREAM);
    if (o.solid !== false) this.solid(x - w / 2 - 0.15, x + w / 2 + 0.15, z - l / 2 - 0.15, z + l / 2 + 0.15, y + h + 0.1);
    return this;
  }
  /** a rail of posts and a bar along each side, from z0 to z1 at half width w: it holds you in till you jump it */
  rails(w: number, y: number, z0: number, z1: number, h = 0.9, c = CREAM) {
    const n = Math.max(1, Math.round((z1 - z0) / 2.2));
    for (const s of [-1, 1]) { this.solid(s * w - 0.1, s * w + 0.1, z0 - 0.05, z1 + 0.05, y + h); this.put(box(0.05, 0.05, z1 - z0, s * w, y + h, (z0 + z1) / 2), c); this.put(box(0.035, 0.035, z1 - z0, s * w, y + h * 0.5, (z0 + z1) / 2), c); for (let i = 0; i <= n; i++) this.put(box(0.05, h, 0.05, s * w, y + h / 2, z0 + ((z1 - z0) * i) / n), c); }
    return this;
  }
  funnel(x: number, y: number, z: number, r: number, h: number, c = RED) { return this.put(new THREE.CylinderGeometry(r * 0.92, r, h, 10).translate(x, y + h / 2, z), c).put(new THREE.CylinderGeometry(r * 0.95, r * 0.95, h * 0.22, 10).translate(x, y + h * 0.92, z), DARK).solid(x - r, x + r, z - r, z + r, y + h); }
  flag(x: number, y: number, z: number, c: number) { return this.bar(V(x, y, z), V(x, y + 1.5, z - 0.3), 0.03, STEEL, 4).cloth([V(x, y + 1.5, z - 0.3), V(x, y + 1.05, z - 0.22), V(x, y + 0.95, z - 1), V(x, y + 1.4, z - 1.1)], c); }
  tyres(n: number, y: number) { for (let i = 0; i < n; i++) for (const s of [-1, 1]) { const t = 0.12 + (i / Math.max(1, n - 1)) * 0.5; this.put(new THREE.TorusGeometry(0.34, 0.13, 5, 9).rotateY(Math.PI / 2).translate(s * (this.wide(t) + 0.08), y, -this.L / 2 + this.L * t), DARK); } return this; }
  done(kind: BoatKind, o: { air: number; v: number; liveries: number[]; roll?: number; heel?: number; work?: BoatStock['work'] }): BoatStock {
    return { kind, len: this.L, wid: this.W, air: o.air, v: o.v, body: bake(this.body), glass: this.glassy.length ? bake(this.glassy) : null, work: o.work ?? null, liveries: o.liveries, wide: this.wide, deck: this.deck, lip: this.lip, blocks: this.blocks, roll: o.roll ?? 0.02, heel: o.heel ?? 0 };
  }
}

const BRIGHT = [0xffffff, 0xff4f6a, 0x2f8bff, 0x24c8bc, 0xffc628, 0xff8a34, 0x8a5ae8], SAIL = [0xffffff, 0xff6a5a, 0x2fb4ee, 0xffd23a, 0xff7ac0, 0x8ae0a0];
const part = (f: (p: Part[]) => void) => { const p: Part[] = []; f(p); return bake(p); };
const oars = (r: number, c: number) => part((p) => { p.push({ g: new THREE.CylinderGeometry(0.028, 0.028, r, 5).rotateZ(Math.PI / 2 - 0.2).translate(r * 0.42, -r * 0.09, 0), c, paint: false }, { g: new THREE.BoxGeometry(0.6, 0.04, 0.17).rotateZ(-0.2).translate(r * 0.95, -r * 0.2, 0), c: RED, paint: false }); });
const paddle = () => part((p) => { p.push({ g: new THREE.CylinderGeometry(0.022, 0.022, 2.1, 5).rotateZ(Math.PI / 2), c: DARK, paint: false }); for (const s of [-1, 1]) p.push({ g: new THREE.BoxGeometry(0.42, 0.03, 0.17).translate(s * 1.15, 0, 0), c: GOLD, paint: false }); });

const MAKE: Record<BoatKind, () => BoatStock> = {
  row: () => new Yard(4.2, 1.6).hull({ h: 0.5, bow: 0.22, aft: 0.08, stern: 0.68, lip: 0.24, deck: 0xc08a50, boot: WOOD })
    .box(1.3, 0.05, 0.28, 0, 0.36, -0.1, CREAM).box(1.1, 0.05, 0.28, 0, 0.36, -1.35, CREAM).person(0, 0.4, -0.1, Math.PI).person(0, 0.4, -1.4)
    .done('row', { air: 1.9, v: 1.1, liveries: BRIGHT, roll: 0.04, work: { geo: oars(1.9, TEAK), how: 'oars', at: [0.72, 0.52, -0.45] } }),
  canoe: () => new Yard(5.2, 1).hull({ h: 0.42, bow: 0.3, aft: 0.3, stern: 0, lip: 0.2, deck: 0xc08a50, boot: WOOD }).person(0, 0.28, 1.1).person(0, 0.28, -1.2)
    .done('canoe', { air: 1.9, v: 1.6, liveries: [0xd8503c, 0x3a8a5a, 0xe0a868, 0x2f7fb8], roll: 0.04, work: { geo: paddle(), how: 'paddle', at: [0, 0.85, 1.42] } }),
  kayak: () => new Yard(4.4, 0.78).hull({ h: 0.3, bow: 0.12, aft: 0.12, stern: 0, lip: 0.01, deck: 0xffe08a, boot: DARK }).box(0.46, 0.04, 0.8, 0, 0.28, -0.1, DARK).person(0, 0.24, -0.25)
    .done('kayak', { air: 1.7, v: 2, liveries: [0xff8a34, 0xffd23a, 0x24c8bc, 0xff4f6a, 0x8adc4a], roll: 0.05, work: { geo: paddle(), how: 'paddle', at: [0, 0.78, 0.1] } }),
  swan: () => {
    const y = new Yard(3.2, 1.9); y.hull({ h: 0.42, bow: 0.05, aft: 0.05, stern: 0.45, full: 0.5, lip: 0.06, deck: CREAM, boot: 0x2fb4ee });
    // breast and tail, the neck in a curve, and folded wings for the sides
    y.put(new THREE.SphereGeometry(0.8, 10, 7).scale(1, 0.75, 0.8).translate(0, 0.55, 1.05), WHITE, true).put(new THREE.ConeGeometry(0.42, 1, 7).rotateX(-1.1).translate(0, 0.85, -1.55), WHITE, true);
    const n = [[0.95, 1.3], [1.35, 1.52], [1.8, 1.42], [2.2, 1.2], [2.5, 1.28]]; for (let i = 0; i + 1 < n.length; i++) { y.bar(V(0, n[i][0], n[i][1]), V(0, n[i + 1][0], n[i + 1][1]), 0.2 - i * 0.02, WHITE, 8); y.body[y.body.length - 1].paint = undefined; }
    y.put(new THREE.SphereGeometry(0.25, 9, 7).scale(0.9, 0.9, 1.2).translate(0, 2.56, 1.4), WHITE, true).put(new THREE.ConeGeometry(0.12, 0.42, 6).rotateX(1.75).translate(0, 2.5, 1.82), 0xff8a34);
    for (const s of [-1, 1]) y.put(new THREE.SphereGeometry(0.75, 9, 6).scale(0.2, 0.6, 1.25).translate(s * 0.88, 0.75, -0.2), WHITE, true).put(new THREE.SphereGeometry(0.035, 5, 4).translate(s * 0.2, 2.63, 1.52), DARK);
    y.box(1.4, 0.1, 0.4, 0, 0.42, -0.45, 0xff7ac0).box(1.4, 0.5, 0.1, 0, 0.5, -0.7, 0xff7ac0).person(-0.36, 0.56, -0.4).person(0.36, 0.56, -0.4);
    return y.solid(-0.7, 0.7, 0.5, 1.7, 1.15).solid(-0.2, 0.2, 1.05, 1.95, 2.7).solid(-0.35, 0.35, -2, -1.2, 1.1).solid(-0.7, 0.7, -0.78, -0.62, 1).solid(-1, -0.76, -1, 0.6, 1.1).solid(0.76, 1, -1, 0.6, 1.1).done('swan', { air: 2.9, v: 0.95, liveries: [0xffffff, 0xffffff, 0xffa8d0, 0xffffff, 0xffe27a], roll: 0.03 });
  },
  dinghy: () => new Yard(4.6, 1.8).hull({ h: 0.52, bow: 0.16, stern: 0.75, lip: 0.18, deck: CREAM, boot: 0x2f6ad8, paint: false }).bar(V(0, 0.3, 0.6), V(0, 6.4, 0.45), 0.05, STEEL, 5, 0.03).bar(V(0, 1.15, 0.6), V(0.25, 1.1, -1.9), 0.035, STEEL)
    .cloth([V(0, 1.2, 0.56), V(0.25, 1.18, -1.85), V(0.24, 2.6, -1.5), V(0.14, 4.4, -0.7), V(0, 6.3, 0.42)], WHITE, true).cloth([V(0, 0.9, 2.1), V(0.12, 1, 0.7), V(0, 4.9, 0.5)], CREAM).person(-0.62, 0.42, -0.9, 1.57).solid(-0.06, 0.06, 0.5, 0.65, 6)
    .done('dinghy', { air: 7, v: 2.6, liveries: SAIL, roll: 0.05, heel: 0.1 }),
  yacht: () => new Yard(11, 3.4).hull({ h: 1.05, bow: 0.4, stern: 0.72, lip: 0.08, boot: 0x2f6ad8 }).cabin(2.1, 0.55, 4, 0, 1, 0.6, CREAM, { band: 0.42, sill: 0.3 }).rails(1.5, 1.1, -5, 1.6, 0.7, STEEL)
    .bar(V(0, 1, 1.2), V(0, 14.4, 1), 0.09, STEEL, 6, 0.06).bar(V(0, 2.5, 1.1), V(0.6, 2.5, -4), 0.08, STEEL).solid(-0.1, 0.1, 1.1, 1.3, 14)
    .cloth([V(0, 2.65, 1.02), V(0.6, 2.62, -3.9), V(0.6, 5.5, -3.2), V(0.4, 9.5, -1.7), V(0.1, 14.2, 0.9)], WHITE, true).cloth([V(0, 1.6, 5.2), V(0.9, 2, 0.3), V(0.5, 6.5, 0.7), V(0, 12.8, 1.1)], CREAM)
    .person(-0.8, 1.3, -3.2, 0.8).person(0.7, 1.3, -3.6, -0.6).person(0, 1, -4.4, 0, 'stand').flag(0, 1.1, -5.2, RED).done('yacht', { air: 15.2, v: 3.4, liveries: SAIL, roll: 0.025, heel: 0.13 }),
  speed: () => new Yard(7, 2.5).hull({ h: 0.85, bow: 0.3, stern: 0.9, full: 0.55, lip: 0.2, deck: CREAM, boot: DARK }).box(1.9, 0.12, 2.3, 0, 0.92, 2, WHITE, { paint: true, solid: true })
    .put(new THREE.BoxGeometry(1.9, 0.6, 0.05).rotateX(-0.6).translate(0, 1.3, 0.75), GLASS).solid(-0.95, 0.95, 0.58, 0.95, 1.55).box(1.7, 0.45, 0.5, 0, 0.66, -1.6, RED, { solid: true }).box(0.5, 0.5, 0.5, -0.5, 0.66, 0.1, RED, { solid: true }).box(0.5, 0.8, 0.55, 0, 0.6, -3.4, DARK, { solid: true }).person(-0.5, 1.2, 0.1).person(0.45, 1.15, -1.5)
    .done('speed', { air: 2.8, v: 9.5, liveries: BRIGHT, roll: 0.03 }),
  jetski: () => new Yard(3, 1.15).hull({ h: 0.5, bow: 0.25, stern: 0.85, full: 0.45, lip: 0.02, boot: DARK, deck: DARK }).box(0.5, 0.4, 1.3, 0, 0.5, -0.4, DARK, { solid: true }).solid(-0.3, 0.3, 0.25, 1.1, 1.15, 0.75).put(new THREE.ConeGeometry(0.42, 1.1, 6).rotateX(1.2).translate(0, 0.75, 0.75), WHITE, true).bar(V(-0.4, 1.15, 0.35), V(0.4, 1.15, 0.35), 0.035, DARK).person(0, 0.95, -0.35)
    .done('jetski', { air: 2.3, v: 11, liveries: BRIGHT, roll: 0.05 }),
  fishing: () => new Yard(13, 4.4).hull({ h: 1.5, bow: 1.1, aft: 0.15, stern: 0.78, lip: 0.45, deck: 0xc08a50 }).cabin(2.5, 2.2, 2.6, 0, 1.05, 2, CREAM, { sill: 0.5, roof: RED }).funnel(0.8, 3.3, 1.2, 0.18, 0.9, DARK)
    .bar(V(0, 1.1, 0.2), V(0, 7.4, 0), 0.1, STEEL).bar(V(0, 3, -0.1), V(0, 6.4, -5), 0.08, GOLD).bar(V(0, 7.3, 0), V(0, 6.4, -5), 0.02, DARK, 3).bar(V(0, 6.4, -5), V(0, 2.6, -5.4), 0.02, DARK, 3)
    .put(new THREE.CylinderGeometry(0.55, 0.55, 2, 10).rotateZ(Math.PI / 2).translate(0, 1.7, -1.7), 0x24a88c).box(0.9, 0.55, 0.9, -0.9, 1.05, -3.4, 0xff8a34, { solid: true }).box(0.9, 0.55, 0.9, 0.9, 1.05, -4, 0x2fb4ee, { solid: true }).box(0.9, 0.55, 0.9, -0.8, 1.05, -4.5, 0xffd23a, { solid: true })
    .solid(-1, 1, -2.2, -1.2, 2.2).person(0.9, 1.05, -2.8, 2.4, 'stand', 0xffc628).tyres(3, 1).flag(0, 3.3, 3, 0x2fb4ee).done('fishing', { air: 8.2, v: 3.4, liveries: [0x2f7fb8, 0xd8503c, 0x24a88c, 0xffffff, 0xffc628], roll: 0.03 }),
  taxi: () => new Yard(14, 4).hull({ h: 0.95, bow: 0.4, stern: 0.88, lip: 0.12, deck: 0xb9b6cc, boot: DARK }).cabin(3, 1.7, 7.6, 0, 0.85, -0.4, WHITE, { paint: true, sill: 0.4, band: 0.42, roof: CREAM }).solid(-1.5, 1.5, 3.4, 4.9, 2.6, 0.95)
    .put(new THREE.BoxGeometry(2.6, 2.05, 0.06).rotateX(-0.86).translate(0, 1.8, 4.05), GLASS).person(-0.6, 1.2, -5.6).person(0.6, 1.2, -5.6).box(2.4, 0.35, 0.5, 0, 0.83, -5.7, RED).rails(1.75, 0.9, -6.7, -4.4, 0.8).flag(0, 2.7, -4, 0x2fb4ee)
    .done('taxi', { air: 3.4, v: 5.5, liveries: [0xffc628, 0xffc628, 0xffffff, 0x24c8bc, 0x2f8bff] }),
  tour: () => {
    const y = new Yard(17, 4.1).hull({ h: 0.85, bow: 0.25, aft: 0.05, stern: 0.7, lip: 0.08, boot: DARK, deck: 0xb9b6cc });
    // a long glass house, low enough for the bridges, with ribs over it and a full load aboard
    y.glass(3, 0.95, 11.4, 0, 0.95, -0.7).box(3.1, 0.12, 11.6, 0, 1.9, -0.7, CREAM).solid(-1.55, 1.55, -6.5, 5.1, 2.02).solid(-1.4, 1.4, 5.1, 6.5, 2.02, 1);
    for (let i = 0; i <= 8; i++) y.box(3.08, 1.1, 0.09, 0, 0.82, -6.3 + i * 1.4, CREAM);
    y.put(new THREE.BoxGeometry(2.6, 1.6, 0.06).rotateX(-0.92).translate(0, 1.42, 5.7), GLASS).person(0, 0.8, -7.4, 0, 'stand', 0xffffff).flag(0, 0.9, -8, RED);
    return y.done('tour', { air: 2.75, v: 2.3, liveries: [0xffffff, 0x2f6ad8, 0xd8344a, 0x1f9e6a, 0xffc628], roll: 0.008 });
  },
  barge: () => {
    const y = new Yard(36, 6.6).hull({ h: 1.35, bow: 0.5, aft: 0.2, stern: 0.82, full: 0.85, lip: 0.1, deck: 0x8a86a0, boot: DARK }).cabin(4.2, 2.3, 4.4, 0, 1.3, -14, CREAM, { sill: 0.48, roof: 0x2f6ad8 });
    // boxes forward, stepped so they can be climbed, and an open hold of gravel behind them
    const c = [0xff4f6a, 0x2fb4ee, 0xffc628, 0x3ac87a, 0xff8a34];
    [[10.5, 1], [4.2, 2], [-2.1, 1]].forEach(([z, n], i) => { for (let k = 0; k < n; k++) for (const s of [-1, 1]) y.box(2.4, 2.5, 6, s * 1.25, 1.25 + k * 2.5, z, c[(i * 2 + k + (s > 0 ? 1 : 0)) % 5], { solid: true }); });
    y.solid(-1.2, 1.2, 13.5, 16.6, 3.75, 1.4).put(new THREE.CylinderGeometry(0.05, 1.7, 3.2, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 1).rotateX(0).translate(0, 2.8, -8.4).scale(1.1, 1, 1), 0xd8b878);
    y.put(new THREE.BoxGeometry(2.4, 0.12, 4).rotateX(0.66).translate(0, 2.5, 15.05), STEEL).box(4.6, 0.9, 5, 0, 1.25, -8.4, 0x6a6680, { solid: true }).solid(-1.3, 1.3, -9.6, -7.2, 2.9).solid(-0.7, 0.7, -9, -7.8, 3.7);
    return y.person(1.6, 1.3, -11, 0.4, 'stand', 0xff8a34).tyres(5, 0.9).flag(0, 1.4, -17.3, RED).done('barge', { air: 6.6, v: 2.4, liveries: [0x3a3648, 0x1f7a56, 0xb8483a, 0x2f5fa8], roll: 0.003 });
  },
  tug: () => new Yard(15, 5.6).hull({ h: 1.5, bow: 1, stern: 0.8, full: 0.7, lip: 0.35, deck: 0xb8483a }).cabin(3.4, 2.1, 4.4, 0, 1.2, 1.4, CREAM, { sill: 0.4, band: 0.25 }).cabin(2.6, 1.8, 2.4, 0, 3.4, 1.9, WHITE, { sill: 0.42, band: 0.42, roof: RED })
    .funnel(0, 3.4, -0.2, 0.5, 2.2, GOLD).bar(V(0, 5.3, 2), V(0, 8, 1.9), 0.06, STEEL).box(1, 0.8, 1, 0, 1.2, -3.6, DARK, { solid: true }).tyres(5, 1.1).put(new THREE.TorusGeometry(0.6, 0.24, 6, 10).rotateY(Math.PI / 2).rotateY(Math.PI / 2).translate(0, 1.9, 7.3), DARK).person(1.6, 1.2, -2.2, 2.6, 'stand', 0xff8a34)
    .done('tug', { air: 8.6, v: 3.6, liveries: [0x2f2c40, 0xd8344a, 0x1f7a56, 0x2f6ad8], roll: 0.02 }),
  ferry: () => new Yard(34, 9.6).hull({ h: 2, bow: 0.5, aft: 0.4, stern: 0.4, full: 0.66, lip: 0.15, deck: 0xb9b6cc }).cabin(7.6, 2.3, 24, 0, 1.85, -0.5, WHITE, { paint: true, sill: 0.4, band: 0.38 }).cabin(6.2, 2.1, 13, 0, 4.25, 1.6, CREAM, { sill: 0.4, band: 0.4 }).cabin(3.4, 1.9, 2.8, 0, 6.45, 5.6, WHITE, { sill: 0.45, band: 0.42 })
    .rails(3.8, 4.25, -12.4, 11.4).funnel(0, 6.45, -0.6, 0.9, 3, GOLD).solid(-2, 2, 11.5, 14.6, 4.25, 2).put(new THREE.BoxGeometry(3.6, 0.14, 3.8).rotateX(0.62).translate(0, 3.1, 13), STEEL)
    .person(-2.6, 4.25, -7, 2, 'stand').person(2.4, 4.25, -9, 1, 'stand').person(-1, 4.25, -10.6, 3, 'stand').person(3.2, 4.25, -11.4, -2, 'stand').box(4, 0.4, 0.5, 0, 4.25, -7.6, TEAK, { solid: true }).flag(0, 4.3, -12.2, RED)
    .done('ferry', { air: 10.6, v: 4.6, liveries: [0x2f8a5a, 0xffc628, 0x2f6ad8, 0xff8a34, 0xd8344a], roll: 0.006 }),
  ship: () => {
    const y = new Yard(92, 15).hull({ h: 5.4, bow: 2.6, aft: 0.6, stern: 0.85, full: 0.8, lip: 0.5, deck: 0x8a4a48 }), c = [0xff4f6a, 0x2fb4ee, 0xffc628, 0x3ac87a, 0xff8a34, 0x8a5ae8, 0xe0dccc, 0xb8483a];
    // stacks of boxes, no two bays the same height
    [1, 3, 2, 4, 3, 2, 1].forEach((n, i) => { for (let k = 0; k < n; k++) for (const x of [-4.9, -2.45, 0, 2.45, 4.9]) { if (k === n - 1 && (i * 3 + Math.round(x)) % 4 === 1) continue; y.box(2.36, 2.5, 8.6, x, 4.9 + k * 2.55, 32 - i * 9.2, c[(i * 5 + k * 3 + Math.round(x * 2) + 40) % 8], { solid: true }); } });
    y.cabin(12, 9, 7, 0, 5, -37, CREAM, { sill: 0.82, band: 0.1 }).cabin(14.2, 2.4, 4, 0, 14.1, -36, WHITE, { sill: 0.4, band: 0.45, roof: 0xff8a34 }).funnel(0, 14.1, -40, 1.5, 5, 0x2f6ad8);
    for (let k = 0; k < 3; k++) y.glass(12.05, 0.7, 6.2, 0, 6.4 + k * 2.2, -37);
    return y.bar(V(0, 5, 41), V(0, 14, 41), 0.2, CREAM).bar(V(0, 16.5, -36), V(0, 23, -36), 0.16, CREAM).done('ship', { air: 26, v: 2.8, liveries: [0x2f5fa8, 0xb8383a, 0x1f7a56, 0x3a3648], roll: 0.002 });
  },
  steamer: () => {
    const y = new Yard(30, 8).hull({ h: 1.1, bow: 0.3, stern: 0.9, full: 0.72, lip: 0.08 }).cabin(6.4, 2.4, 20, 0, 1.05, -1.4, CREAM, { sill: 0.32, band: 0.42, roof: RED }).cabin(5, 2.2, 13, 0, 3.55, -0.4, CREAM, { sill: 0.32, band: 0.42, roof: RED }).cabin(2.6, 1.7, 2.6, 0, 5.85, 3.4, WHITE, { sill: 0.38, band: 0.45, roof: GOLD }).rails(3.1, 3.55, -11.2, 8.4);
    for (const s of [-1, 1]) { y.funnel(s * 1.5, 5.85, 5.6, 0.38, 5.4, DARK); y.put(new THREE.CylinderGeometry(0.75, 0.42, 0.5, 9).translate(s * 1.5, 11.3, 5.6), GOLD); y.box(0.3, 1.6, 4, s * 3.1, 0.6, -13.6, RED, { solid: true }); for (let i = 0; i < 7; i++) y.bar(V(s * 3.5, 1.05, -10.5 + i * 3.2), V(s * 3.5, 3.5, -10.5 + i * 3.2), 0.07, WHITE); }
    return y.person(-2, 3.55, 7.4, 0, 'stand').person(1.6, 3.55, 7.6, 0.4, 'stand').person(0.4, 3.55, -9.6, 3, 'stand').done('steamer', { air: 12.2, v: 2.4, liveries: [0xffffff, 0xffffff, 0xffd8e8], roll: 0.004,
      work: { geo: part((p) => { for (let k = 0; k < 10; k++) p.push({ g: new THREE.BoxGeometry(5.8, 0.6, 0.1).translate(0, 1.75, 0).rotateX((k / 10) * 6.283), c: k % 2 ? RED : 0xff8a34, paint: false }); for (const x of [-2.8, 0, 2.8]) p.push({ g: new THREE.TorusGeometry(1.7, 0.09, 4, 14).rotateY(Math.PI / 2).translate(x, 0, 0), c: GOLD, paint: false }); }), how: 'wheel', at: [0, 1.3, -14.6] } });
  },
  motoryacht: () => new Yard(24, 6).hull({ h: 2, bow: 0.9, stern: 0.85, full: 0.5, lip: 0.1, boot: 0x2f6ad8 }).cabin(4.8, 1.9, 11, 0, 1.9, -1.5, CREAM, { sill: 0.38, band: 0.4 }).cabin(3.8, 1.7, 6.4, 0, 3.9, -1.8, WHITE, { sill: 0.38, band: 0.42 }).solid(-2.2, 2.2, 4, 6.8, 3.9, 2.1).put(new THREE.BoxGeometry(4.2, 0.08, 3.4).rotateX(0.62).translate(0, 2.85, 5.3), GLASS)
    .bar(V(-1.5, 5.7, -4), V(-1.2, 7.4, -4.4), 0.09, CREAM).bar(V(1.5, 5.7, -4), V(1.2, 7.4, -4.4), 0.09, CREAM).box(2.8, 0.14, 0.6, 0, 7.3, -4.4, CREAM).box(3.4, 0.4, 1.2, 0, 1.9, -9, RED, { solid: true }).person(-0.8, 2.4, -9).person(0.7, 2.4, -9).person(0, 1.95, 8.6, 0, 'stand').flag(0, 2, -11.4, RED)
    .done('motoryacht', { air: 8, v: 5, liveries: [0xffffff, 0xffffff, 0x2f3a68, 0xd8d4ec], roll: 0.012 }),
  gondola: () => {
    const y = new Yard(8.8, 1.36).hull({ h: 0.46, bow: 0.75, aft: 0.65, stern: 0, full: 0.6, lip: 0.14, paint: false, col: 0x2a2434, deck: 0x7a3040, boot: 0x1c1626, rim: GOLD });
    // the toothed iron at the bow, a red seat for two, and the oarsman up at the stern
    y.solid(-0.12, 0.12, 4.1, 4.5, 2.1).box(0.06, 1, 0.12, 0, 1.05, 4.35, STEEL).box(0.06, 0.2, 0.5, 0, 1.95, 4.45, STEEL); for (let i = 0; i < 4; i++) y.box(0.05, 0.07, 0.3, 0, 1.15 + i * 0.18, 4.5, STEEL);
    y.box(1, 0.16, 0.5, 0, 0.34, -0.7, 0xd8344a, {}).box(1, 0.5, 0.12, 0, 0.5, -1, 0xd8344a, { solid: true }).person(-0.27, 0.6, -0.65).person(0.27, 0.6, -0.65).box(0.8, 0.2, 0.9, 0, 0.4, -2.9, 0x7a3040).person(0, 0.6, -2.9, 0, 'stand', 0xfff6e0);
    y.put(new THREE.CylinderGeometry(0.28, 0.28, 0.04, 9).translate(0, 2.32, -2.9), 0xf0d08a).put(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 9).translate(0, 2.37, -2.9), 0xd8344a);
    return y.done('gondola', { air: 2.6, v: 1, liveries: [0x2a2434], roll: 0.025, work: { geo: part((p) => p.push({ g: new THREE.CylinderGeometry(0.03, 0.04, 3.4, 5).rotateZ(0.5).rotateX(-0.35).translate(0.75, -0.5, -0.4), c: TEAK, paint: false })), how: 'paddle', at: [0.3, 1.5, -2.7] } });
  },
  longtail: () => {
    const y = new Yard(10.5, 1.7).hull({ h: 0.55, bow: 1.1, aft: 0.15, stern: 0.55, full: 0.45, lip: 0.2, deck: TEAK, boot: WOOD });
    for (const s of [-1, 1]) for (const z of [-2.6, 0, 2.4]) y.bar(V(s * 0.68, 0.4, z), V(s * 0.68, 1.95, z), 0.035, STEEL, 4);
    y.box(1.7, 0.08, 5.8, 0, 1.95, -0.1, 0xff8a34, { solid: true }); for (const [i, h] of [RED, GOLD, 0x3ac87a].entries()) y.put(new THREE.TorusGeometry(0.16, 0.05, 4, 8).rotateX(1.2).translate(0, 1.35 + i * 0.09, 4.8 + i * 0.05), h);
    y.box(0.5, 0.45, 0.6, 0, 0.6, -4.5, 0x3ac87a, { solid: true }).bar(V(0, 0.9, -4.6), V(0.3, 0, -7.6), 0.05, STEEL).person(-0.1, 0.4, -3.7).person(-0.3, 0.45, -1.4).person(0.3, 0.45, 0.2).person(-0.25, 0.45, 1.5);
    return y.done('longtail', { air: 2.8, v: 4.6, liveries: [0xd8503c, 0x2f7fb8, 0x24a88c, 0xffc628, 0xe0a868], roll: 0.03 });
  },
  junk: () => {
    const y = new Yard(18, 5.6).hull({ h: 1.7, bow: 0.7, aft: 1.7, stern: 0.75, full: 0.68, lip: 0.2, col: 0x8a4a34, paint: false, deck: 0xc08a50, boot: 0x5a3a2c, rim: GOLD }).cabin(3.2, 1.6, 4.2, 0, 1.6, -4.4, WOOD, { roof: 0x24a88c, sill: 0.35 });
    // battened sails like fans, the biggest amidships
    for (const [z, h, w] of [[5.4, 8, 3.6], [0.4, 12.5, 5.4], [-6.2, 7, 2.8]]) {
      const b = z < -5 ? 3 : 1.6; y.bar(V(0, b, z), V(0, b + h, z), 0.12, WOOD, 6, 0.07).solid(-0.14, 0.14, z - 0.14, z + 0.14, b + h);
      const n = 6, P = (i: number, s: number) => { const t = i / n; return V(0.12 + 0.25 * Math.sin(t * 3), b + 0.7 + t * (h - 1) + (s < 0 ? t * 0.7 : 0), z + (s > 0 ? w * 0.3 * (1 - t * 0.2) : -w * 0.7 * (1 - 0.25 * t * t - 0.12 * (t < 0.2 ? 1 : 0)))); };
      for (let i = 0; i < n; i++) { y.cloth([P(i, 1), P(i, -1), P(i + 1, -1), P(i + 1, 1)], WHITE, true); y.bar(P(i, 1), P(i, -1), 0.05, WOOD, 4); } y.bar(P(n, 1), P(n, -1), 0.05, WOOD, 4);
    }
    return y.person(1.2, 1.5, 2.4, 1, 'stand').person(-1.4, 1.5, 3.4, -0.6, 'stand').flag(0, 3.4, -8.6, GOLD).done('junk', { air: 15, v: 2.4, liveries: [0xd8443a, 0xe0603a, 0xb8303a, 0xffc05a], roll: 0.012 });
  },
  dhow: () => {
    const y = new Yard(16, 4.6).hull({ h: 1.25, bow: 1.3, aft: 1.1, stern: 0.6, full: 0.55, lip: 0.22, col: 0xa8683a, paint: false, deck: TEAK, boot: CREAM, rim: 0x2fb4ee }).cabin(2.6, 1.1, 2.6, 0, 1.5, -5, 0xc08a50, { roof: 0x2fb4ee, sill: 0.4 });
    // one great slanting yard with a three-cornered sail under it
    y.bar(V(0, 1.1, 1.8), V(0, 10, 2.4), 0.13, WOOD, 6, 0.09).solid(-0.15, 0.15, 1.65, 2.1, 10).bar(V(0.15, 3.4, 7.2), V(0.15, 14, -3.6), 0.09, WOOD, 5, 0.05);
    y.cloth([V(0.2, 3.5, 7), V(0.9, 2.7, -5.2), V(1, 6, -5), V(0.5, 10.5, -4.3), V(0.2, 13.9, -3.5)], WHITE, true);
    return y.person(-0.9, 1.05, 0.2, 0.6).person(0.8, 1.05, -1.4, -0.4).person(0, 2.7, -5.2, 0, 'stand', CREAM).done('dhow', { air: 14.8, v: 2.8, liveries: [0xffffff, 0xfff0c8, 0xffe0a0], roll: 0.02, heel: 0.07 });
  },
};

export const makeBoat = (k: BoatKind): BoatStock => MAKE[k]();
export const BOAT_KINDS = Object.keys(MAKE) as BoatKind[];
