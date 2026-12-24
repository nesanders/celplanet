import * as THREE from 'three';
import { roomiest, type Venue } from '../../geo/venues';
import { bounds, minRect, pointInRing, ringArea, type Pts } from '../../geo/geom';
import { Oriented, WallSeg, qpProfile } from '../collision';
import { Pit } from '../pits';
import { clamp, mulberry32 } from '../../core/math';
import { CONC, CONC2, CREAM, INKY, PAL, STEEL, TAU, areaOf, bleachers, count, dig, find, floodlight, stands, Frame, type Ctx, type Spot } from './kit';
import { loopOf } from './crew';

// A skatepark in every outline the map has one: a poured bowl or two where there's room, ramps
// round the edge facing in, and a street section between them. The outline is real; what's in it is
// made up to suit its size and shape, the same every time.

const hexOf = (h: number) => `#${h.toString(16).padStart(6, '0')}`;

/** the shapes a bowl comes in, in its own frame, half its length and half its width */
type Shape = 'kidney' | 'clover' | 'peanut' | 'round' | 'pool' | 'snake';
function outline(shape: Shape, hu: number, hv: number): number[] {
  const o: number[] = [], n = 44;
  if (shape === 'snake') {
    // a run that winds its way down into a bowl at the end
    const line: [number, number, number][] = [];
    for (let i = 0; i <= 26; i++) { const t = i / 26; line.push([-hu + 2.2 + (2 * hu - 2.2 - hv) * t, Math.sin(t * Math.PI * 2.4) * Math.max(0, hv - 2.4) * (1 - t * 0.75), 1.9 + 0.35 * Math.sin(t * 9)]); }
    const L: number[] = [], R: number[] = [], end = line[26];
    line.forEach(([u, v, w], i) => { const a = line[Math.max(0, i - 1)], b = line[Math.min(26, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nu = -(b[1] - a[1]) / l, nv = (b[0] - a[0]) / l; if (u < end[0] - hv * 0.86) { L.push(u + nu * w, v + nv * w); R.push(u - nu * w, v - nv * w); } });
    const s = line[0], cap: number[] = []; for (let i = 1; i < 8; i++) { const a = Math.PI / 2 + (i / 8) * Math.PI; cap.push(s[0] + Math.cos(a) * 1.9, s[1] + Math.sin(a) * 1.9); }
    const lu = L[L.length - 2], lv = L[L.length - 1], ru = R[R.length - 2], rv = R[R.length - 1], cu = hu - hv, r = hv * 0.98, a0 = Math.atan2(rv, ru - cu), a1 = Math.atan2(lv, lu - cu), round: number[] = [];
    let sweep = a1 - a0; while (sweep <= 0.5) sweep += TAU; for (let i = 1; i < 26; i++) { const a = a0 + (sweep * i) / 26; round.push(cu + Math.cos(a) * r, Math.sin(a) * r); }
    // along the left, back round the cap, down the right, round the bowl
    const left: number[] = []; for (let i = L.length - 2; i >= 0; i -= 2) left.push(L[i], L[i + 1]);
    return [...left, ...cap, ...R, ...round];
  }
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, c = Math.cos(a), s = Math.sin(a);
    if (shape === 'pool') { const e = 4.5, r = (Math.abs(c) ** e + Math.abs(s) ** e) ** (-1 / e); o.push(c * r * hu, s * r * hv); }
    else if (shape === 'kidney') { const dent = 0.42 * Math.exp(-(((a - Math.PI / 2) / 0.62) ** 2)); o.push(c * hu * (1 - 0.05 * s), (s * hv - dent * hv) * (1 + 0.14 * c)); }
    else if (shape === 'peanut') { const w = 0.72 + 0.28 * Math.abs(c) ** 1.5; o.push(c * hu, s * hv * (Math.abs(c) > 0.98 ? 1 : w)); }
    else if (shape === 'clover') { const r = 0.84 + 0.16 * Math.cos(3 * a); o.push(c * hu * r, s * hv * r); }
    else o.push(c * hu, s * hv);
  }
  return o;
}

/** dig a bowl: the shape poured in pale concrete, a tile band under the lip, something painted on the floor */
export function bowl(c: Ctx, f: Frame, shape: Shape | Pts, hu: number, hv: number, deep: number, shallow: number, tint: number, o: { tile?: number; name?: string; floor?: number } = {}): Pit {
  const ring = typeof shape === 'string' ? f.ring(outline(shape, hu, hv)) : shape, out = ringArea(ring) < 0 ? flip(ring) : ring;
  const D = (x: number, z: number) => { const u = clamp((((x - f.x) * f.c + (z - f.z) * f.s) / hu + (shape === 'snake' ? 0.9 : 0.55)) / (shape === 'snake' ? 1.7 : 1.1), 0, 1); return shallow + (deep - shallow) * u * u * (3 - 2 * u); };
  const pit = new Pit((x, z) => c.world.terrain.at(x, z), out, D, 1.18, 0, o.name ?? 'bowl');
  const floor = o.floor ?? CONC;
  // (a band of tiles under the lip)
  dig(c, pit, (band, i) => (band ? floor : o.tile ?? (i % 2 ? tint : PAL[2])), 0.5, { hex: STEEL, name: 'coping' });
  // (pale concrete round the lip)
  c.ink.push({ t: 'line', pts: out, w: 1.5, col: o.tile ? '#fff6e0' : '#ece6f0', closed: true });
  return pit;
}
export const flip = (r: Pts): Pts => { const o: Pts = []; for (let i = r.length - 2; i >= 0; i -= 2) o.push(r[i], r[i + 1]); return o; };

/** something round painted on a bowl's floor */
export function decal(c: Ctx, pit: Pit, x: number, z: number, r: number, hexes: number[], points = 0) {
  const n = points ? points * 2 : 22, V = (a: number, q: number, l: number) => { const px = x + Math.cos(a) * q, pz = z + Math.sin(a) * q; return new THREE.Vector3(px, pit.height(px, pz) + l, pz); };
  hexes.forEach((hex, k) => {
    const R = r * (1 - k / hexes.length), l = 0.015 + k * 0.008, star = points && k === hexes.length - 1;
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU, b = ((i + 1) / n) * TAU; c.P.tri(V(0, 0, l), V(b, star && i % 2 === 0 ? R * 0.45 : R, l), V(a, star && i % 2 ? R * 0.45 : R, l), hex); }
  });
}

/** a quarter pipe climbing along +u from its foot, with a deck behind and coping along the lip */
function quarter(f: Frame, w: number, H: number, R: number, deck: number, face: number, side: number, back = false) {
  const { P, D, world } = f.k, q = qpProfile(R, H, deck), n = 12;
  world.add(new Oriented(f.x, f.z, f.ang, f.base, 0, q.len, -w, w, (u) => q.f(u), 'quarter pipe', true));
  const N = (u: number) => { const l = Math.sqrt(Math.max(1e-6, R * R - u * u)); return new THREE.Vector3(-u * f.c, l, -u * f.s).normalize(); };
  for (let i = 0; i < n; i++) {
    const a = (q.dmax * i) / n, b = (q.dmax * (i + 1)) / n, ha = q.f(a), hb = q.f(b), A = f.p(a, ha, -w), B = f.p(a, ha, w), C = f.p(b, hb, w), E = f.p(b, hb, -w), na = N(a), nb = N(b), hex = i === n - 2 ? CREAM : face;
    P.smooth(A, B, C, na, na, nb, hex); P.smooth(A, C, E, na, nb, nb, hex);
    for (const s of [-1, 1]) { const x = [f.p(a, -0.2, s * w), f.p(b, -0.2, s * w), f.p(b, hb, s * w), f.p(a, ha, s * w)]; if (s > 0) P.quad(x[0], x[1], x[2], x[3], side); else P.quad(x[3], x[2], x[1], x[0], side); }
  }
  if (deck > 0.05) f.box(P, q.dmax + deck / 2, H / 2 - 0.1, 0, deck, H + 0.2, w * 2, side);
  f.box(P, q.dmax + deck / 2, H + 0.012, 0, deck, 0.03, w * 2, CONC);
  f.bar(P, [q.dmax, H, -w], [q.dmax, H, w], 0.06, STEEL, 6);
  f.rail([q.dmax, H + 0.05, -w + 0.1], [q.dmax, H + 0.05, w - 0.1], 'coping', 'coping');
  if (back) {
    const u = q.dmax + deck - 0.08;
    for (const h of [0.5, 0.95]) f.bar(h > 0.9 ? P : D, [u, H + h, -w], [u, H + h, w], 0.04, INKY, 4);
    for (let v = -w; v <= w + 0.01; v += Math.max(1, (w * 2) / Math.round(w))) f.bar(D, [u, H, v], [u, H + 0.95, v], 0.04, INKY, 4);
    f.rail([u, H + 1, -w], [u, H + 1, w], 'guard rail');
  }
  return q.len;
}
/** a flat bank, and a deck behind it */
function bank(f: Frame, w: number, H: number, run: number, deck: number, face: number, side: number) {
  const { P } = f.k, up = (u: number) => (u < run ? (H * Math.max(0, u)) / run : H);
  f.surf(0, run + deck, -w, w, up, 'bank');
  P.quad(f.p(0, 0.01, -w), f.p(0, 0.01, w), f.p(run, H, w), f.p(run, H, -w), face); P.quad(f.p(run, H, -w), f.p(run, H, w), f.p(run + deck, H, w), f.p(run + deck, H, -w), CONC);
  for (const s of [-1, 1]) { const x = [f.p(0, -0.2, s * w), f.p(run + deck, -0.2, s * w), f.p(run + deck, H, s * w), f.p(run, H, s * w)]; if (s > 0) { P.quad(x[0], x[1], x[2], x[3], side); } else P.quad(x[3], x[2], x[1], x[0], side); }
  P.quad(f.p(run + deck, -0.2, w), f.p(run + deck, -0.2, -w), f.p(run + deck, H, -w), f.p(run + deck, H, w), side);
  f.rail([run + deck, H + 0.03, -w], [run + deck, H + 0.03, w], 'bank edge', 'coping');
}
/** a box you can skate and grind both long edges of */
function ledge(f: Frame, u: number, v: number, hu: number, hv: number, H: number, hex: number, name = 'ledge') {
  const { P } = f.k;
  f.box(P, u, H / 2 - 0.1, v, hu * 2, H + 0.2, hv * 2, CONC2); f.box(P, u, H - 0.045, v, hu * 2 + 0.05, 0.13, hv * 2 + 0.05, hex);
  f.solid(u, v, hu, hv, H, name);
  for (const s of [-1, 1]) f.rail([u - hu, H + 0.05, v + s * hv], [u + hu, H + 0.05, v + s * hv], name, 'coping');
}

type Item = { hu: number; hv: number; build: (f: Frame, k: number) => void };
/** the street section: how much room each needs, run-ups aside */
const STREET: Record<string, Item> = {
  // up a bank, along the top, and down a set of stairs with a rail and a pair of hubbas
  stairs: { hu: 4.6, hv: 2.6, build: (f, k) => {
    const { P } = f.k, H = 0.9, n = 5, w = 1.7, a = PAL[k % 8], step = (u: number) => H - Math.min(n, Math.floor((u - 1.2) / 0.42) + 1) * (H / n);
    f.surf(-4.5, 1.2 + n * 0.42, -w, w, (u) => (u < -1.4 ? (H * (u + 4.5)) / 3.1 : u < 1.2 ? H : Math.max(0, step(u))), 'stair set');
    P.quad(f.p(-4.5, 0.01, -w), f.p(-4.5, 0.01, w), f.p(-1.4, H, w), f.p(-1.4, H, -w), CONC);
    f.box(P, -0.1, H / 2 - 0.1, 0, 2.6, H + 0.2, w * 2, CONC2); f.box(P, -0.1, H, 0, 2.6, 0.02, w * 2, CONC);
    for (const s of [-1, 1]) { const x = [f.p(-4.5, 0, s * w), f.p(-1.4, 0, s * w), f.p(-1.4, H, s * w)]; if (s > 0) P.tri(x[0], x[1], x[2], CONC2); else P.tri(x[2], x[1], x[0], CONC2); }
    for (let i = 1; i < n; i++) { const h = H - i * (H / n); f.box(P, 1.2 + (i - 0.5) * 0.42, h / 2 - 0.1, 0, 0.42, h + 0.2, w * 2, i % 2 ? CONC : CONC2); }
    // (the hubbas: ledges that slope down either side)
    for (const s of [-1, 1]) {
      const v = s * (w + 0.35), h = (u: number) => (u < 0.9 ? H + 0.35 : H + 0.35 - ((u - 0.9) / 2.6) * H), q = [[-1.4, 0.9], [0.9, 3.5]];
      f.surf(-1.4, 3.5, v - 0.35, v + 0.35, h, 'hubba');
      for (const [p, r] of q) {
        P.quad(f.p(p, h(p), v - 0.35), f.p(p, h(p), v + 0.35), f.p(r, h(r), v + 0.35), f.p(r, h(r), v - 0.35), a);
        for (const e of [-1, 1]) { const x = [f.p(p, -0.2, v + e * 0.35), f.p(r, -0.2, v + e * 0.35), f.p(r, h(r), v + e * 0.35), f.p(p, h(p), v + e * 0.35)]; if (e > 0) P.quad(x[0], x[1], x[2], x[3], CONC2); else P.quad(x[3], x[2], x[1], x[0], CONC2); f.rail([p, h(p) + 0.04, v + e * 0.33], [r, h(r) + 0.04, v + e * 0.33], 'hubba', 'coping'); }
      }
      for (const [u, d] of [[-1.4, -1], [3.5, 1]]) { const x = [f.p(u, -0.2, v - 0.35), f.p(u, -0.2, v + 0.35), f.p(u, h(u), v + 0.35), f.p(u, h(u), v - 0.35)]; if (d < 0) P.quad(x[0], x[1], x[2], x[3], CONC2); else P.quad(x[3], x[2], x[1], x[0], CONC2); }
    }
    f.bareRail([0.7, H + 0.62, 0], [3.7, 0.62, 0], 'handrail', PAL[(k + 2) % 8]);
  } },
  pyramid: { hu: 4, hv: 3.2, build: (f, k) => {
    const { P } = f.k, hx = 1.7, hz = 1, sl = 2.1, H = 0.85, a = PAL[k % 8];
    f.surf(-hx - sl, hx + sl, -hz - sl, hz + sl, (u, v) => { const e = Math.max(Math.abs(u) - hx, Math.abs(v) - hz); return e <= 0 ? H : e < sl ? H * (1 - e / sl) : -Infinity; }, 'pyramid');
    const b = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [f.p(i * (hx + sl), 0.01, j * (hz + sl)), f.p(i * hx, H, j * hz)]);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; P.quad(b[j][0], b[i][0], b[i][1], b[j][1], i % 2 ? CONC : CONC2); }
    P.quad(b[3][1], b[2][1], b[1][1], b[0][1], a);
    if (k % 2) f.bareRail([-hx - 0.8, H + 0.35, 0], [hx + 0.8, H + 0.35, 0], 'pyramid rail', PAL[(k + 3) % 8]); else ledge(f, 0, 0, hx * 0.95, 0.3, H + 0.4, PAL[(k + 3) % 8], 'pyramid ledge');
  } },
  spine: { hu: 2.6, hv: 2.8, build: (f, k) => { quarter(f.sub(-1.95, 0), 2.6, 1.35, 1.75, 0.02, CONC, PAL[k % 8]); quarter(f.sub(1.95, 0, Math.PI), 2.6, 1.35, 1.75, 0.02, CONC, PAL[k % 8]); } },
  volcano: { hu: 3, hv: 3, build: (f, k) => {
    const { P } = f.k, R = 2.9, r = 0.95, H = 1.05, hh = (d: number) => (d <= r ? H : d < R ? H * ((R - d) / (R - r)) ** 1.35 : -Infinity), n = 20, m = 5;
    f.surf(-R, R, -R, R, (u, v) => hh(Math.hypot(u, v)), 'volcano');
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = (i / n) * TAU, b = ((i + 1) / n) * TAU, p = R - ((R - r) * j) / m, q = R - ((R - r) * (j + 1)) / m, V = (t: number, d: number) => f.p(Math.cos(t) * d, Math.max(0.005, hh(Math.min(d, R - 1e-3))), Math.sin(t) * d); P.quad(V(b, p), V(a, p), V(a, q), V(b, q), j === m - 1 ? PAL[k % 8] : j % 2 ? CONC : CONC2); }
    for (let i = 0; i < n; i++) P.tri(f.p(0, H, 0), f.p(Math.cos(((i + 1) / n) * TAU) * r, H, Math.sin(((i + 1) / n) * TAU) * r), f.p(Math.cos((i / n) * TAU) * r, H, Math.sin((i / n) * TAU) * r), CREAM);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU, b = ((i + 1) / 12) * TAU; f.bar(P, [Math.cos(a) * r, H, Math.sin(a) * r], [Math.cos(b) * r, H, Math.sin(b) * r], 0.05, STEEL, 5); f.rail([Math.cos(a) * r, H + 0.05, Math.sin(a) * r], [Math.cos(b) * r, H + 0.05, Math.sin(b) * r], 'volcano lip', 'coping'); }
  } },
  wall: { hu: 2.6, hv: 3, build: (f, k) => {
    // a bank that turns into a wall
    const { P, world } = f.k, w = 2.9, H = 1.1, T = 3.4;
    bank(f.sub(-2.4, 0), w, H, 3.1, 0.02, CONC, CONC2);
    f.box(P, 0.95, T / 2 - 0.1, 0, 0.42, T + 0.2, w * 2, CONC2); f.solid(0.95, 0, 0.21, w, T, 'wall ride');
    for (let i = 0; i < 5; i++) f.box(P, 0.73, H + 0.15 + (T - H) * 0.5, -w + (i + 0.5) * (w * 2 / 5), 0.03, (T - H) * 0.8, w * 2 / 5, PAL[(k + i) % 8]);
    const a = f.p(0.72, 0, -w), b = f.p(0.72, 0, w), base = f.base + 0.1, W1 = new WallSeg(a.x, a.z, b.x, b.z, base, f.base + T, 1, 'wall ride'), out = W1.nx * -f.c + W1.nz * -f.s > 0;
    world.addWall(out ? W1 : new WallSeg(a.x, a.z, b.x, b.z, base, f.base + T, -1, 'wall ride'));
    f.rail([0.95, T + 0.04, -w], [0.95, T + 0.04, w], 'wall top', 'coping');
  } },
  ledges: { hu: 3.1, hv: 1.8, build: (f, k) => { ledge(f, -0.2, -1.1, 2.6, 0.38, 0.45, PAL[k % 8]); ledge(f, 0.5, 1.2, 2.2, 0.34, 0.7, PAL[(k + 1) % 8]); } },
  manual: { hu: 2.6, hv: 1.4, build: (f, k) => ledge(f, 0, 0, 2.4, 1.2, 0.3, PAL[k % 8], 'manual pad') },
  rail: { hu: 3.4, hv: 0.5, build: (f, k) => f.bareRail([-3.2, 0.55, 0], [3.2, 0.55, 0], 'flat rail', PAL[k % 8]) },
  kink: { hu: 3.8, hv: 0.5, build: (f, k) => { const q: [number, number, number][] = [[-3.6, 1.15, 0], [-2, 1.15, 0], [-0.4, 0.75, 0], [1.1, 0.75, 0], [3.6, 0.35, 0]]; for (let i = 0; i < 4; i++) f.bareRail(q[i], q[i + 1], 'kinked rail', PAL[k % 8]); } },
  rainbow: { hu: 2.6, hv: 0.5, build: (f, k) => { const at = (i: number): [number, number, number] => { const a = Math.PI * (1 - i / 9); return [Math.cos(a) * 2.4, 0.15 + Math.sin(a) * 0.95, 0]; }; for (let i = 0; i < 9; i++) f.bareRail(at(i), at(i + 1), 'rainbow rail', PAL[(k + Math.floor(i / 2)) % 8], i === 0 || i === 8); } },
};
const ORDER = [['stairs', 'ledges', 'pyramid', 'rail', 'manual', 'volcano', 'kink', 'wall', 'rainbow', 'spine', 'ledges', 'rail'], ['pyramid', 'rail', 'wall', 'ledges', 'spine', 'stairs', 'rainbow', 'manual', 'kink', 'volcano', 'rail', 'ledges'], ['ledges', 'spine', 'rail', 'stairs', 'volcano', 'manual', 'wall', 'pyramid', 'rainbow', 'kink', 'ledges', 'rail']];

export function skatepark(c: Ctx, v: Venue, seed: number) {
  const rnd = mulberry32(seed), A = areaOf(v), box = minRect(v.outer), tint = Math.floor(rnd() * 8), own: Spot[] = [], keep = (q: Spot) => { own.push(q); return q; };
  const edge = (x: number, z: number) => { let d = Infinity; const r = v.outer, n = r.length; for (let i = 0; i < n; i += 2) { const ax = r[i], az = r[i + 1], bx = r[(i + 2) % n] - ax, bz = r[(i + 3) % n] - az, t = clamp(((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz || 1), 0, 1); d = Math.min(d, Math.hypot(ax + bx * t - x, az + bz * t - z)); } return d; };

  // the slab, and big flat colours across it
  const F = new Frame(c, box.cx, box.cz, box.ang, 0), sw = [PAL[tint], PAL[(tint + 2) % 8], PAL[(tint + 5) % 8]].map(hexOf);
  F.fill(v.outer, '#cfc8da');
  { const a = (rnd() - 0.5) * box.hl, r = Math.min(box.hw, 9) * (0.7 + rnd() * 0.3); F.fill(F.disc(a, 0, r), sw[0] + '99', v.outer); F.fill(F.disc(a, 0, r * 0.68), '#cfc8da', v.outer); for (let i = 0; i < 3; i++) F.line(F.ring([-box.hl, box.hw * (0.9 - i * 0.24), a, -box.hw * (0.2 + i * 0.24), box.hl, box.hw * (0.5 - i * 0.24)]), 0.95, sw[i], false, v.outer); }
  for (let u = -box.hl + 3; u < box.hl; u += 3) F.line(F.ring([u, -box.hw, u, box.hw]), 0.06, 'rgba(90,70,130,0.35)', false, v.outer);
  for (let w = -box.hw + 3; w < box.hw; w += 3) F.line(F.ring([-box.hl, w, box.hl, w]), 0.06, 'rgba(90,70,130,0.35)', false, v.outer);
  F.line(v.outer, 0.3, '#fff6e0', true);
  const own2 = c.used.filter((q) => pointInRing(q.x, q.z, v.outer)); own.push(...own2);

  // --- bowls: as big as goes, off to one end
  const shapes: Shape[] = (['kidney', 'clover', 'pool', 'peanut', 'round'] as Shape[]).sort(() => rnd() - 0.5), end = rnd() < 0.5 ? -1 : 1;
  const wants: [Shape, number, number, number, number][] = [];
  if (A > 1500) wants.push(['snake', 13, 5, 2.3, 0.8]);
  if (A > 900) wants.push([shapes[0], 8.4, 6, 2.5, 1.5], [shapes[1], 6.6, 5, 2.1, 1.2]);
  else if (A > 260) wants.push([shapes[0], 6.2, 4.6, 1.9, 1.1]);
  let bowls = 0;
  // (some parks have their bowls mapped, as gaps in the outline: those are dug where they are)
  for (const h of v.holes) {
    const a = Math.abs(ringArea(h)); let per = 0; for (let i = 0; i < h.length; i += 2) per += Math.hypot(h[(i + 2) % h.length] - h[i], h[(i + 3) % h.length] - h[i + 1]);
    const m = roomiest(h), o = minRect(h);
    if (a < 25 || a > 900 || m.r < 1.8 || (a * 4 * Math.PI) / (per * per) < 0.2 || stands(c, null, { x: m.x, z: m.z, ang: o.ang, hu: m.r * 0.7, hv: m.r * 0.7 }, { slope: 2, road: 0 }) === null) continue;
    if (h.some((_, i) => i % 2 === 0 && (Math.max(Math.abs(h[i]), Math.abs(h[i + 1])) > c.md.half - 10 || !isNaN(c.world.waterAt(h[i], h[i + 1])) || c.world.groundAt(h[i], h[i + 1]) - c.world.terrainAt(h[i], h[i + 1]) > 0.05 || c.roads.clearance(h[i], h[i + 1]) < 0))) continue;
    const f = new Frame(c, o.cx, o.cz, o.ang + (rnd() < 0.5 ? Math.PI : 0), c.world.terrainAt(o.cx, o.cz)), deep = clamp(m.r * 0.62, 1.3, 2.6);
    c.used.push({ x: o.cx, z: o.cz, ang: o.ang, hu: o.hl, hv: o.hw }); bowls++;
    const pit = bowl(c, f, h, o.hl, o.hw, deep, deep * 0.62, PAL[(tint + bowls) % 8]);
    decal(c, pit, m.x, m.z, Math.min(1.5, m.r * 0.3), [CREAM, PAL[(tint + 4) % 8], CREAM, PAL[(tint + 1) % 8]], 5);
    ride(pit, new THREE.Vector3(m.x, 0, m.z), rnd, a > 150 ? 2 : 1);
    count(c, 'skate bowls');
  }
  const real = bowls > 0;
  for (const [shape, hu0, hv0, deep, shallow] of wants) {
    if (real || bowls >= (A > 1800 ? 3 : A > 1100 ? 2 : 1)) break;
    for (const k of [1, 0.84, 0.7]) {
      const hu = hu0 * k, hv = hv0 * k;
      const q = find(c, v, hu + 1.1, hv + 1.1, rnd, { tries: 160, own, slope: 1.6, road: 1.2, gap: 1.5, score: (x, z) => -Math.abs(((x - box.cx) * F.c + (z - box.cz) * F.s) * end + box.hl) * 0.6 + Math.abs(edge(x, z) - hv - 1.6) });
      if (!q) continue;
      keep(q); c.used.push(q); bowls++;
      const f = new Frame(c, q.x, q.z, q.ang, q.base), pit = bowl(c, f, shape, hu, hv, deep * (0.6 + 0.4 * k), shallow, PAL[(tint + bowls) % 8]);
      const du = shape === 'snake' ? hu - hv : hu * 0.42, o = f.p(du, 0, 0); if (hv > 3.6) decal(c, pit, o.x, o.z, Math.min(1.5, hv * 0.28), [CREAM, PAL[(tint + 4) % 8], CREAM, PAL[(tint + 1) % 8]], rnd() < 0.5 ? 5 : 0);
      ride(pit, shape === 'snake' ? f.p(du, 0, 0) : f.p(0, 0, shape === 'kidney' ? -hv * 0.2 : 0), rnd, A > 900 ? 2 : 1);
      count(c, 'skate bowls');
      break;
    }
  }
  /** local skaters, carving round it: up near the lip and back down through the middle */
  function ride(pit: Pit, m: THREE.Vector3, rand: () => number, n: number) {
    const reach = (a: number) => { let d = 0.3; while (d < 30 && pointInRing(m.x + Math.cos(a) * (d + 0.1), m.z + Math.sin(a) * (d + 0.1), pit.outer)) d += 0.1; return d; };
    const N = 220, waves = [3, 5, 4][Math.floor(rand() * 3)], laps = 2, dir = rand() < 0.5 ? 1 : -1, pts: THREE.Vector3[] = [], far = Math.min(9, reach(0) + 2);
    for (let i = 0; i < N; i++) { const t = i / N, a = dir * t * TAU * laps, k = 0.62 + 0.33 * Math.sin(t * TAU * waves), d = Math.min(reach(a), far) * k, x = m.x + Math.cos(a) * d, z = m.z + Math.sin(a) * d; pts.push(new THREE.Vector3(x, pit.height(x, z), z)); }
    const e = 0.08, nor = (p: THREE.Vector3) => new THREE.Vector3(pit.height(p.x - e, p.z) - pit.height(p.x + e, p.z), 2 * e, pit.height(p.x, p.z - e) - pit.height(p.x, p.z + e)).normalize();
    const loop = loopOf(pts, nor, 3.4);
    for (let i = 0; i < n; i++) c.crew.loop('ride', Math.floor(rand() * 4) + i, loop, i / n + rand() * 0.1, true);
  }

  // --- ramps round the edge, facing in, a deck behind them
  const n = v.outer.length / 2, sides: { u: number; z: number; x: number; ang: number; L: number }[] = [];
  const way = ringArea(v.outer) > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = v.outer[i * 2], az = v.outer[i * 2 + 1], bx = v.outer[j * 2], bz = v.outer[j * 2 + 1], L = Math.hypot(bx - ax, bz - az);
    if (L < 4.5) continue;
    // (out of the outline from this side)
    let nx = (bz - az) / L * way, nz = -(bx - ax) / L * way; if (pointInRing((ax + bx) / 2 + nx * 0.2, (az + bz) / 2 + nz * 0.2, v.outer)) { nx = -nx; nz = -nz; }
    sides.push({ u: 0, x: (ax + bx) / 2, z: (az + bz) / 2, ang: Math.atan2(nz, nx), L });
  }
  sides.sort((a, b) => b.L - a.L);
  let ramps = 0;
  const lines: Frame[] = [];
  for (const s of sides.slice(0, 9)) {
    if (ramps >= clamp(Math.round(A / 130), 1, 8)) break;
    for (const along of s.L > 16 ? [-0.27, 0.27] : [0]) for (const w of [Math.min(4, s.L / 2 - 0.5), Math.min(2.6, s.L / 2 - 0.4), 1.7]) {
      if (w < 1.6) continue;
      const kind = rnd() < 0.72 ? 'qp' : 'bank', H = A > 700 ? [1.5, 1.9, 2.3][Math.floor(rnd() * 3)] : 1.2, R = H * 1.3, deck = 1.3, len = kind === 'qp' ? qpProfile(R, H, deck).len : 2.8 + deck;
      const co = Math.cos(s.ang), si = Math.sin(s.ang), sx = s.x - si * along * s.L, sz = s.z + co * along * s.L, foot = len + 0.4, q: Spot = { x: sx - co * (foot - len / 2), z: sz - si * (foot - len / 2), ang: s.ang, hu: len / 2, hv: w }, base = stands(c, v, q, { own, gap: 0.6, slope: 1, road: 0.5 });
      if (base === null) continue;
      own.push(q, { x: q.x - co * (len / 2 + 1.6), z: q.z - si * (len / 2 + 1.6), ang: s.ang, hu: 1.2, hv: w * 0.8 }); c.used.push(q); ramps++;
      const f = new Frame(c, q.x - co * (len / 2), q.z - si * (len / 2), s.ang, base);
      if (kind === 'qp') { quarter(f, w, H, R, deck, CONC, PAL[(tint + ramps) % 8], H > 1.3); lines.push(f); count(c, 'quarter pipes'); } else { bank(f, w, Math.min(H, 1.4), 2.8, deck, CONC, PAL[(tint + ramps) % 8]); count(c, 'banks'); }
      break;
    }
  }

  // --- the street section, with room to roll between things
  let put = 0;
  const want = clamp(Math.round(A / 110), 1, 12), list = ORDER[Math.floor(rnd() * 3)];
  for (let i = 0; i < list.length * 2 && put < want; i++) {
    const it = STREET[list[i % list.length]], q = find(c, v, it.hu, it.hv, rnd, { tries: 70, own, gap: i < list.length ? 2.4 : 1.4, angs: [0, 0, 0, Math.PI / 2, Math.PI], slope: 0.8, score: (x, z) => Math.hypot(x - box.cx, z - box.cz) + rnd() * 6 });
    if (!q) continue;
    keep(q); it.build(Frame.at(c, q), tint + put); put++;
    count(c, 'skatepark obstacles');
  }
  if (!put && !bowls && !ramps) return;

  // --- lights, somewhere to sit, and somebody riding the ramps back and forth
  const S = new Frame(c, box.cx, box.cz, box.ang, c.world.terrainAt(box.cx, box.cz));
  if (A > 350) for (const [i, j] of [[-1, -1], [1, 1], [1, -1], [-1, 1]].slice(0, A > 1100 ? 4 : 2)) { const u = i * (box.hl - 0.8), w = j * (box.hw - 0.8), q = S.p(u, 0, w), base = stands(c, null, { x: q.x, z: q.z, ang: 0, hu: 0.3, hv: 0.3 }, { own, gap: 0.3 }); if (base !== null) { const f = new Frame(c, q.x, q.z, box.ang, base); floodlight(f, 0, 0, 8.5, -u, -w); } }
  if (A > 600) for (const j of [1, -1]) { const q = S.p(0, 0, j * (box.hw + 2.2)), ang = box.ang + (j > 0 ? Math.PI : 0), sp = { x: q.x, z: q.z, ang, hu: 3.4, hv: 1.4 }, base = stands(c, null, sp, { road: 0.8 }); if (base !== null) { bleachers(Frame.at(c, { ...sp, base }), 6, 3, PAL[(tint + 3) % 8]); for (let k = 0; k < 2; k++) c.crew.still('stand', k + tint, new THREE.Vector3(q.x + S.c * (k * 1.1 + 3.6), base, q.z + S.s * (k * 1.1 + 3.6)), -ang + (rnd() - 0.5)); break; } }
  // a run between two ramps that face each other, over whatever's in the way
  let rides = 0;
  for (const f of lines) {
    if (rides >= 2) break;
    let L = 3; const open = (d: number) => { const x = f.x - f.c * d, z = f.z - f.s * d; return pointInRing(x, z, v.outer) && c.world.groundAt(x, z, f.base + 0.4) - f.base < 0.25 && c.world.terrainAt(x, z) > f.base - 0.25; };
    while (L < 16 && open(L + 0.4)) L += 0.4;
    if (L < 5) continue;
    const pts: THREE.Vector3[] = [], top = (() => { let u = 0; while (c.world.groundAt(f.x + f.c * (u + 0.05), f.z + f.s * (u + 0.05), f.base + 9) > c.world.groundAt(f.x + f.c * u, f.z + f.s * u, f.base + 9) + 0.004 && u < 4) u += 0.05; return u - 0.15; })();
    const N = 90; for (let i = 0; i < N * 2; i++) { const t = i < N ? i / N : 2 - i / N, d = -L + (L + top) * (0.5 - 0.5 * Math.cos(t * Math.PI)), x = f.x + f.c * d, z = f.z + f.s * d; pts.push(new THREE.Vector3(x, d > 0 ? f.base + Math.max(0, c.world.groundAt(x, z, f.base + 9) - f.base) : c.world.terrainAt(x, z), z)); }
    const g = (x: number, z: number) => Math.min(c.world.groundAt(x, z, f.base + 9), f.base + 4), e = 0.06;
    c.crew.loop('ride', Math.floor(rnd() * 4), loopOf(pts, (p) => new THREE.Vector3(g(p.x - e, p.z) - g(p.x + e, p.z), 2 * e, g(p.x, p.z - e) - g(p.x, p.z + e)).normalize(), 0.9, true), rnd(), true);
    rides++;
  }
  count(c, 'skateparks');
  // (it's laid out: the city's own ramps, trees and benches keep out)
  const b = bounds(v.outer);
  c.world.add({ ...b, soft: true, name: 'skatepark', height: (x, z) => (pointInRing(x, z, v.outer) ? c.world.terrainAt(x, z) + 0.6 : -Infinity) });
}
