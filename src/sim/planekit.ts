import * as THREE from 'three';
import { bake, box, type Part } from './meshes';
import { clamp } from '../core/math';
import type { Pose, Surface } from '../world/collision';

// The planes: drawn out from a few numbers each, nose towards +z, wheels on y = 0, in one mesh a kind
// (and one more each for the windows, which light up, the wheels, which fold away, and propellers).
// The same numbers say what can be skated: the wings and tailplane are decks to go under or along,
// the fuselage is a roof with walls below it, and the engines and wheels are in the way.

export type PlaneKind = 'light' | 'biz' | 'prop' | 'regional' | 'jet' | 'wide' | 'jumbo';
/** a stretch of wing: from x0 to x1 out from the middle (both sides), its front and back edges and its top at each */
interface Wing { x0: number; x1: number; f0: number; f1: number; b0: number; b1: number; y0: number; y1: number; th: number }
interface Block { x0: number; x1: number; z0: number; z1: number; h: number }
export interface PlaneStock {
  kind: PlaneKind; len: number; span: number;
  body: THREE.BufferGeometry; glass: THREE.BufferGeometry; gear: THREE.BufferGeometry;
  prop: { geo: THREE.BufferGeometry; at: [number, number, number][] } | null;
  wings: Wing[]; blocks: Block[];
  /** fuselage: radius, height of its middle, and how both go along it (0 tail, 1 nose) */
  r: number; mid: number; full(t: number): number; cy(t: number): number;
  fin: { z0: number; z1: number; top: number; base: number };
  /** the front door on the left: how far along, and its sill */
  door: { z: number; h: number };
  /** where the nose wheel is, ahead of the middle */
  nose: number;
  /** wing tip, tail and nose, for the lights */
  tip: [number, number, number]; tail: [number, number, number]; lamp: [number, number, number];
  /** landing speed, and how hard it speeds up on the runway (m/s, m/s2) */
  v: number; acc: number;
  /** the least runway it uses */
  need: number;
  loud: number;
}

const WHITE = 0xffffff, SKIN = 0xf7f3ff, BELLY = 0xc9c6da, WING = 0xdcdcec, EDGE = 0xb4b2cc, DARK = 0x2a2838, TYRE = 0x2c2840, STEEL = 0xb9b7cc, GLASS = 0x33406e, RED = 0xff4f4a;
export const LIVERIES = [0xff4f6a, 0x2f7df0, 0xffb01c, 0x18b48c, 0x8a5ae8, 0xff7a2e, 0x24c0d8, 0xe83a8c, 0x2b3a8c, 0x5cc83a];

interface Spec {
  L: number; span: number; r: number; mid: number; v: number; acc: number; need: number; loud: number;
  wing: { high?: boolean; at: number; root: number; tip: number; sweep: number; up: number; let?: number };
  eng: { n: 1 | 2 | 4; where: 'wing' | 'tail' | 'prop' | 'nose'; r: number; l: number };
  t?: boolean; hump?: boolean; fin: number; nose: number; wheels: number;
}
const SPEC: Record<PlaneKind, Spec> = {
  light: { L: 8.4, span: 11, r: 0.62, mid: 1.35, v: 27, acc: 2.4, need: 320, loud: 0.42, wing: { high: true, at: 0.62, root: 1.6, tip: 1.15, sweep: 0.1, up: 0.15 }, eng: { n: 1, where: 'nose', r: 0.95, l: 1 }, fin: 1.35, nose: 0.3, wheels: 0.26 },
  biz: { L: 18.5, span: 17.2, r: 1.02, mid: 1.95, v: 56, acc: 4.4, need: 1050, loud: 0.8, wing: { at: 0.47, root: 3.6, tip: 1.2, sweep: 3.1, up: 0.55, let: 0.9 }, eng: { n: 2, where: 'tail', r: 0.58, l: 2.6 }, t: true, fin: 3.4, nose: 0.4, wheels: 0.34 },
  prop: { L: 26.5, span: 27, r: 1.38, mid: 2.5, v: 50, acc: 3.6, need: 1000, loud: 0.8, wing: { high: true, at: 0.54, root: 2.8, tip: 1.5, sweep: 0.35, up: 0.1 }, eng: { n: 2, where: 'prop', r: 0.62, l: 4.4 }, t: true, fin: 4.6, nose: 0.4, wheels: 0.42 },
  regional: { L: 32, span: 28.4, r: 1.55, mid: 3.1, v: 60, acc: 4.2, need: 1250, loud: 0.9, wing: { at: 0.53, root: 5.6, tip: 1.6, sweep: 5.6, up: 1.3, let: 1.4 }, eng: { n: 2, where: 'wing', r: 0.92, l: 3.4 }, fin: 5.6, nose: 0.4, wheels: 0.5 },
  jet: { L: 38, span: 34.6, r: 1.98, mid: 3.75, v: 64, acc: 4.2, need: 1700, loud: 1, wing: { at: 0.535, root: 7.2, tip: 1.7, sweep: 7, up: 1.7, let: 2.1 }, eng: { n: 2, where: 'wing', r: 1.18, l: 4.4 }, fin: 6.6, nose: 0.4, wheels: 0.56 },
  wide: { L: 63, span: 60, r: 2.95, mid: 5.3, v: 67, acc: 3.9, need: 2150, loud: 1.15, wing: { at: 0.53, root: 12.4, tip: 2.6, sweep: 14, up: 3.2 }, eng: { n: 2, where: 'wing', r: 1.95, l: 6.6 }, fin: 9.6, nose: 0.41, wheels: 0.68 },
  jumbo: { L: 70, span: 64, r: 3.2, mid: 5.6, v: 68, acc: 3.8, need: 2250, loud: 1.25, wing: { at: 0.53, root: 14, tip: 3.4, sweep: 16, up: 3.2, let: 1.6 }, eng: { n: 4, where: 'wing', r: 1.4, l: 5.4 }, hump: true, fin: 10, nose: 0.41, wheels: 0.68 },
};
export const planeLen = (k: PlaneKind) => SPEC[k].L, planeSpan = (k: PlaneKind) => SPEC[k].span, planeNeed = (k: PlaneKind) => SPEC[k].need;
/** from the middle to the nose wheel */
export const planeNose = (k: PlaneKind) => SPEC[k].nose * SPEC[k].L;

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
function mesh(p: number[], n: number[]) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); if (n.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); else g.computeVertexNormals(); return g; }
/** a flat four-sided face, seen from the side its corners go round anticlockwise */
const face = (out: number[], a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => { for (const q of [a, b, c, a, c, d]) out.push(q.x, q.y, q.z); };

const made = new Map<PlaneKind, PlaneStock>();
export function planeStock(kind: PlaneKind): PlaneStock {
  const had = made.get(kind); if (had) return had;
  const S = SPEC[kind], { L, r, mid } = S, body: Part[] = [], gear: Part[] = [], blocks: Block[] = [], wings: Wing[] = [], z = (t: number) => (t - 0.5) * L;
  const put = (g: THREE.BufferGeometry, c: number, paint = false) => body.push({ g, c, paint });
  const small = kind === 'light', noseAt = 1 - Math.min(0.24, (small ? 1.9 : 1.75) * r * 2 / L * 0.62), tailAt = small ? 0.62 : 0.36;
  // the shape of it: a rounded nose, straight sides, and a tail swept up to a point
  const full = (t: number) => (t > noseAt ? Math.max(0.02, Math.sqrt(Math.max(0, 1 - ((t - noseAt) / (1 - noseAt)) ** 2)) ** (small ? 0.6 : 0.85)) : t < tailAt ? 0.1 + 0.9 * Math.sin((clamp(t / tailAt, 0, 1) * Math.PI) / 2) ** 0.9 : 1);
  const cy = (t: number) => mid + r * (1 - full(t)) * (t < tailAt ? 0.82 : t > noseAt ? -0.22 : 0);
  const tall = S.hump ? (t: number) => 1 + 0.36 * clamp((t - 0.6) / 0.1, 0, 1) * clamp((0.985 - t) / 0.07, 0, 1) : () => 1;
  const N = small ? 10 : 18, ts: number[] = [0, 0.05, 0.11, 0.18, 0.26].map((t) => (t / 0.36) * tailAt).concat([tailAt]);
  for (let i = 1; i <= 6; i++) ts.push(tailAt + ((noseAt - tailAt) * i) / 6);
  for (const k of [0.3, 0.55, 0.75, 0.9, 0.975, 1]) ts.push(noseAt + (1 - noseAt) * k);
  const at = (t: number, a: number): [THREE.Vector3, THREE.Vector3] => {
    // (a = 0 at the top, going round by +x)
    const R = r * full(t), s = Math.sin(a), c = Math.cos(a), e = 0.004, k = c > 0 ? tall(t) : 1, slope = (r * full(Math.min(1, t + e)) - r * full(Math.max(0, t - e))) / (2 * e * L);
    return [V(R * s, cy(t) + R * c * k, z(t)), V(s, c, clamp(-slope, -3, 3)).normalize()];
  };
  const skins: Record<string, { p: number[]; n: number[]; c: number; paint: boolean }> = { top: { p: [], n: [], c: SKIN, paint: false }, belly: { p: [], n: [], c: BELLY, paint: false }, tail: { p: [], n: [], c: WHITE, paint: true } };
  for (let i = 0; i + 1 < ts.length; i++) for (let j = 0; j < N; j++) {
    const a0 = (j / N) * Math.PI * 2, a1 = ((j + 1) / N) * Math.PI * 2, m = Math.cos((a0 + a1) / 2);
    // (the livery sweeps down from the tail; small ones have a painted waist)
    const swoop = small ? m < 0.25 && m > -0.5 : ts[i] < 0.13 + (m + 1) * 0.085, q = swoop ? skins.tail : m < (small ? -0.5 : -0.62) ? skins.belly : skins.top;
    const [A, na] = at(ts[i], a0), [B, nb] = at(ts[i], a1), [C, nc] = at(ts[i + 1], a1), [D, nd] = at(ts[i + 1], a0);
    for (const [p, n] of [[A, na], [C, nc], [B, nb], [A, na], [D, nd], [C, nc]] as const) { q.p.push(p.x, p.y, p.z); q.n.push(n.x, n.y, n.z); }
  }
  for (const q of Object.values(skins)) if (q.p.length) put(mesh(q.p, q.n), q.c, q.paint);

  // wings: flat-sided, thicker at the root, in one or two stretches a side
  const airfoil = (w: Wing, c = WING, paint = false, edge = EDGE) => {
    wings.push(w);
    const top: number[] = [], front: number[] = [], end: number[] = [];
    for (const s of [1, -1]) {
      const p = (x: number, y: number, q: number) => V(s * x, y, q), t0 = w.th, t1 = w.th * 0.6;
      const A = p(w.x0, w.y0, w.f0), B = p(w.x1, w.y1, w.f1), C = p(w.x1, w.y1, w.b1), D = p(w.x0, w.y0, w.b0);
      const a = p(w.x0, w.y0 - t0, w.f0 - t0 * 0.4), b = p(w.x1, w.y1 - t1, w.f1 - t1 * 0.4), cc = p(w.x1, w.y1 - t1 * 0.3, w.b1), d = p(w.x0, w.y0 - t0 * 0.3, w.b0);
      const go = (o: number[], i: THREE.Vector3, j: THREE.Vector3, k: THREE.Vector3, l: THREE.Vector3) => (s > 0 ? face(o, i, j, k, l) : face(o, l, k, j, i));
      go(top, A, B, C, D); go(top, d, cc, b, a); go(front, a, b, B, A); go(front, D, C, cc, d); go(end, B, b, cc, C); go(end, A, D, d, a);
    }
    put(mesh(top, []), c, paint); put(mesh(front, []), edge); put(mesh(end, []), paint ? WHITE : c, paint);
  };
  const W = S.wing, half = S.span / 2, y0 = W.high ? mid + r * 0.93 : mid - r * 0.42, zf = z(W.at) + W.root * 0.55, th = W.root * (small ? 0.09 : 0.085), x0 = W.high ? 0 : r * 0.72;
  const front = (x: number) => zf - (W.sweep * x) / half, kx = half * (W.high ? 0.42 : 0.36), chordAt = (x: number) => W.root + ((W.tip - W.root) * x) / half;
  const bk = W.high ? front(kx) - chordAt(kx) : front(0) - W.root * 0.98, yk = y0 + (W.up * kx) / half;
  airfoil({ x0, x1: kx, f0: front(x0), f1: front(kx), b0: front(0) - W.root, b1: bk, y0, y1: yk, th });
  airfoil({ x0: kx, x1: half, f0: front(kx), f1: front(half), b0: bk, b1: front(half) - W.tip, y0: yk, y1: y0 + W.up, th: th * 0.7 });
  const tipY = y0 + W.up;
  if (W.let) for (const s of [1, -1]) {
    // turned-up tips in the livery
    const o: number[] = [], f = front(half), A = V(s * half, tipY, f), B = V(s * (half + W.let * 0.28), tipY + W.let, f - W.tip * 0.75), C = V(s * (half + W.let * 0.28), tipY + W.let, f - W.tip * 1.15), D = V(s * half, tipY - 0.05, f - W.tip);
    face(o, A, B, C, D); face(o, D, C, B, A); put(mesh(o, []), WHITE, true);
  }
  if (small) for (const s of [1, -1]) put(box(0.06, Math.hypot(1.7, y0 - 0.95), 0.12, 0, 0, 0).rotateZ(-s * Math.atan2(1.75, y0 - 0.95)).translate(s * 1.42, (y0 + 0.92) / 2, zf - 0.6), STEEL);
  // the tail
  const top = mid + r * 0.9 + S.fin, fz = z(0.03), root = S.fin * (small ? 0.95 : 0.98), lean = S.fin * (S.t ? 0.55 : 0.85), tc = root * 0.45, fw = small ? 0.05 : r * 0.1, by = cy(0.12) + r * full(0.12) * 0.6;
  {
    const o: number[] = [], B0 = fz + root + lean * 0.45, p = (x: number, y: number, q: number) => V(x, y, q);
    const F0 = B0, F1 = fz + tc + 0.0, R0 = fz + (small ? 0.1 : root * 0.12), R1 = fz - lean * 0.18;
    for (const s of [1, -1]) { const a = p(s * fw, by, F0), b = p(s * fw, by, R0), c = p(s * fw * 0.5, top, R1), d = p(s * fw * 0.5, top, F1); if (s > 0) face(o, a, b, c, d); else face(o, d, c, b, a); }
    face(o, p(-fw, by, F0), p(fw, by, F0), p(fw * 0.5, top, F1), p(-fw * 0.5, top, F1)); face(o, p(fw, by, R0), p(-fw, by, R0), p(-fw * 0.5, top, R1), p(fw * 0.5, top, R1)); face(o, p(fw * 0.5, top, F1), p(fw * 0.5, top, R1), p(-fw * 0.5, top, R1), p(-fw * 0.5, top, F1));
    put(mesh(o, []), WHITE, true);
    // a light flash across it
    const q: number[] = []; for (const s of [1, -1]) { const h0 = by + (top - by) * 0.42, h1 = by + (top - by) * 0.62, zx = (h: number, f: boolean) => { const k = (h - by) / (top - by); return f ? F0 + (F1 - F0) * k : R0 + (R1 - R0) * k; }, X = s * (fw * 0.85 + 0.02); const a = p(X, h0, zx(h0, true)), b = p(X, h0 + 0.1, zx(h0, false)), c = p(X, h1 + 0.1, zx(h1, false)), d = p(X, h1 - (h1 - h0) * 0.5, zx(h1, true)); if (s > 0) face(q, a, b, c, d); else face(q, d, c, b, a); }
    put(mesh(q, []), SKIN);
    const hs = half * (small ? 0.32 : S.t ? 0.3 : 0.36), hr = root * (S.t ? 0.5 : 0.62), hy = S.t ? top - 0.08 : cy(0.08) + r * 0.1, hf = S.t ? F1 + 0.1 : fz + hr * 1.05;
    airfoil({ x0: S.t ? 0 : r * 0.2, x1: hs, f0: hf, f1: hf - hs * 0.5 * (small ? 0.2 : 1), b0: hf - hr, b1: hf - hs * 0.5 * (small ? 0.2 : 1) - hr * 0.5, y0: hy, y1: hy + (S.t || small ? 0 : hs * 0.09), th: hr * 0.09 });
  }
  // engines
  let prop: PlaneStock['prop'] = null;
  const nacelle = (x: number, y: number, zc: number, R: number, l: number, paint = true) => {
    const cyl = (r0: number, r1: number, len: number, zz: number, open = false) => new THREE.CylinderGeometry(r1, r0, len, 14, 1, open).rotateX(Math.PI / 2).translate(x, y, zz);
    put(cyl(R * 0.98, R, l * 0.5, zc + l * 0.22), WHITE, paint); put(cyl(R * 0.72, R * 0.98, l * 0.34, zc - l * 0.2), WHITE, paint); put(cyl(R * 0.42, R * 0.6, l * 0.24, zc - l * 0.46), STEEL);
    put(new THREE.TorusGeometry(R * 0.93, R * 0.11, 6, 16).translate(x, y, zc + l * 0.47), SKIN);
    put(new THREE.CircleGeometry(R * 0.86, 14).translate(x, y, zc + l * 0.475), DARK); put(new THREE.ConeGeometry(R * 0.26, R * 0.5, 8).rotateX(Math.PI / 2).translate(x, y, zc + l * 0.5), STEEL);
  };
  const blades = (R: number, n: number) => { const p: Part[] = [{ g: new THREE.ConeGeometry(R * 0.12, R * 0.3, 8).rotateX(Math.PI / 2).translate(0, 0, R * 0.12), c: RED, paint: false }]; for (let i = 0; i < n; i++) p.push({ g: box(R * 0.13, R * 0.92, 0.05, 0, R * 0.5, 0).rotateZ((i / n) * Math.PI * 2), c: i % 2 ? 0x4a4668 : 0x3a3658, paint: false }); return bake(p); };
  if (S.eng.where === 'wing') for (const s of [1, -1]) for (let i = 0; i < S.eng.n / 2; i++) {
    const f = S.eng.n === 4 ? [0.36, 0.66][i] : 0.33, x = s * half * f, yw = y0 + W.up * f, y = Math.max(S.eng.r + 0.45, yw - th - S.eng.r * 0.95), zc = front(Math.abs(x)) + S.eng.l * 0.22;
    nacelle(x, y, zc, S.eng.r, S.eng.l);
    put(box(S.eng.r * 0.25, Math.max(0.3, yw - y - S.eng.r * 0.5), S.eng.l * 0.8, x, (yw + y + S.eng.r * 0.5) / 2 - 0.12, zc - S.eng.l * 0.3), EDGE);
    blocks.push({ x0: x - S.eng.r, x1: x + S.eng.r, z0: zc - S.eng.l * 0.58, z1: zc + S.eng.l * 0.5, h: Math.min(y + S.eng.r, yw - 0.05) });
  } else if (S.eng.where === 'tail') for (const s of [1, -1]) {
    const x = s * (r + S.eng.r * 0.95), y = mid + r * 0.42, zc = z(0.24); nacelle(x, y, zc, S.eng.r, S.eng.l); put(box(S.eng.r * 1.6, 0.16, S.eng.l * 0.5, s * (r + 0.1), y, zc), EDGE);
    wings.push({ x0: r * 0.8, x1: r + S.eng.r * 1.95, f0: zc + S.eng.l * 0.48, f1: zc + S.eng.l * 0.48, b0: zc - S.eng.l * 0.5, b1: zc - S.eng.l * 0.5, y0: y + S.eng.r, y1: y + S.eng.r, th: S.eng.r * 2 });
  } else if (S.eng.where === 'prop') {
    const xs = half * 0.31;
    for (const s of [1, -1]) { const g = new THREE.CapsuleGeometry(S.eng.r, S.eng.l - S.eng.r * 2, 4, 10).rotateX(Math.PI / 2).translate(s * xs, y0 - S.eng.r * 0.55, front(xs) + 0.2); put(g, WHITE, true); }
    prop = { geo: blades(1.95, 6), at: [1, -1].map((s) => [s * xs, y0 - S.eng.r * 0.55, front(xs) + 0.2 + S.eng.l / 2 + 0.08]) };
  } else prop = { geo: blades(S.eng.r, 2), at: [[0, cy(1), L / 2 + 0.05]] };
  // wheels: folded away once it's up
  const leg = (x: number, zz: number, h: number, R: number, n: number) => {
    gear.push({ g: new THREE.CylinderGeometry(R * 0.2, R * 0.24, h, 6).translate(x, h / 2 + R * 0.6, zz), c: STEEL, paint: false });
    for (const dz of n > 2 ? [-R * 1.15, R * 1.15] : [0]) for (const s of n > 1 ? [-1, 1] : [0]) gear.push({ g: new THREE.CylinderGeometry(R, R, R * 0.62, 12).rotateZ(Math.PI / 2).translate(x + s * R * 0.55, R, zz + dz), c: TYRE, paint: false }, { g: new THREE.CylinderGeometry(R * 0.45, R * 0.45, R * 0.66, 8).rotateZ(Math.PI / 2).translate(x + s * R * 0.55, R, zz + dz), c: SKIN, paint: false });
    blocks.push({ x0: x - R, x1: x + R, z0: zz - R * (n > 2 ? 2.2 : 1), z1: zz + R * (n > 2 ? 2.2 : 1), h: h + R });
  };
  const R = S.wheels, track = small ? 1.2 : W.high ? r * 1.2 : r * 1.55, mz = z(W.at) - W.root * (small ? 0.05 : 0.18);
  leg(0, S.nose * L, mid - r * 0.8 - R * 0.6, R * (small ? 0.85 : 0.75), small ? 1 : 2);
  for (const s of [1, -1]) leg(s * track, mz, (W.high ? mid - r * 0.5 : y0) - R, R, small ? 1 : L > 45 ? 4 : 2);
  if (S.hump) for (const s of [1, -1]) leg(s * r * 0.6, mz - 3.6, mid - r - R * 0.2, R, 4);

  // windows: a row of them along each side, the flight deck's round the nose; doors painted on
  const pane: number[] = [], doorway: number[] = [];
  const patch = (o: number[], t0: number, t1: number, y1: number, y2: number, s: number, out = 0.03) => {
    const on = (t: number, y: number) => { const k = full(t), a = clamp(y / Math.max(0.05, k), -0.98, 0.98), X = r * k * Math.sqrt(1 - a * a); return V(s * (X + out), cy(t) + r * y, z(t)); };
    const A = on(t0, y1), B = on(t1, y1), C = on(t1, y2), D = on(t0, y2); if (s > 0) face(o, B, A, D, C); else face(o, A, B, C, D);
  };
  if (small) { for (const s of [1, -1]) { patch(pane, 0.5, 0.6, 0.32, 0.82, s); patch(pane, 0.61, 0.735, 0.32, 0.82, s); } }
  else {
    const step = (kind === 'biz' ? 1.35 : 0.95) / L, dw = 0.36 / L, dt = [0.24, kind === 'biz' ? 0.8 : noseAt - 0.012].concat(L > 30 ? [0.56] : []);
    for (const s of [1, -1]) {
      for (let t = 0.21; t < noseAt - 0.03; t += step) if (!dt.some((d) => Math.abs(d - t) < 0.7 / L + step * 0.5)) { patch(pane, t - dw / 2, t + dw / 2, 0.2, 0.2 + Math.min(0.32, 0.52 / r), s); }
      if (S.hump) for (let t = 0.69; t < 0.9; t += step) { const X = r * 0.86, y = mid + r * 0.93, o = [V(s * X, y, z(t) - 0.17), V(s * X, y, z(t) + 0.17), V(s * X * 0.93, y + 0.42, z(t) + 0.17), V(s * X * 0.93, y + 0.42, z(t) - 0.17)]; if (s > 0) face(pane, o[1], o[0], o[3], o[2]); else face(pane, o[0], o[1], o[2], o[3]); }
      for (const d of dt) { patch(doorway, d - 0.46 / L, d + 0.46 / L, -0.24, Math.min(0.72, -0.24 + 1.95 / r), s, 0.02); patch(pane, d - 0.14 / L, d + 0.14 / L, 0.24, 0.24 + 0.36 / r, s, 0.04); }
    }
    put(mesh(doorway, []), 0xb0acca);
  }
  // the flight deck: wrapped round the front, split by a post
  for (const s of [1, -1]) {
    const a = noseAt + (1 - noseAt) * (small ? -0.3 : 0.3), b = noseAt + (1 - noseAt) * (small ? 0.1 : 0.62), e = noseAt + (1 - noseAt) * (small ? 0.2 : 0.8), up = S.hump ? 1.05 : 0;
    if (small) { const o = [V(s * 0.04, y0 - 0.03, z(a)), V(s * r * 0.86, y0 - 0.06, z(a)), V(s * r * 0.86, cy(e) + r * 0.52, z(e)), V(s * 0.04, cy(e) + r * 0.86, z(e))]; if (s > 0) face(pane, o[3], o[2], o[1], o[0]); else face(pane, o[0], o[1], o[2], o[3]); continue; }
    patch(pane, a, b, 0.3 + up * 0.0, 0.3 + 0.36, s, 0.05);
    const p = (t: number, y: number, x: number) => V(s * x, cy(t) + r * y, z(t) + 0.06), o = [p(b, 0.3, r * full(b) * 0.93), p(e, 0.24, 0.07), p(b + (e - b) * 0.35, 0.56, 0.07), p(b, 0.62, r * full(b) * 0.68)]; if (s > 0) face(pane, o[0], o[3], o[2], o[1]); else face(pane, o[1], o[2], o[3], o[0]);
  }
  const doorT = kind === 'biz' ? 0.8 : small ? 0.6 : noseAt - 0.012, st: PlaneStock = {
    kind, len: L, span: S.span, body: bake(body), glass: bake([{ g: mesh(pane, []), c: WHITE }]), gear: bake(gear), prop, wings, blocks, r, mid, full, cy,
    fin: { z0: fz - lean * 0.18, z1: fz + root + lean * 0.45, top, base: by }, door: { z: z(doorT), h: mid - r * 0.24 }, nose: S.nose * L,
    tip: [half, tipY, front(half) - 0.2], tail: [0, cy(0) + 0.1, -L / 2], lamp: [0, mid - r * 0.6, L * 0.44], v: S.v, acc: S.acc, need: S.need, loud: S.loud,
  };
  made.set(kind, st);
  return st;
}

/** what there is to skate on one, standing or moving: its roof, its wings, and what's in the way under them */
export function planeTop(st: PlaneStock, pose: Pose, part: 'fuselage' | 'wing' | 'under', still = false, name = 'plane'): Surface & { set(): void } {
  const L = st.len, belly = st.mid - st.r, low = belly < 1.5, hw = part === 'wing' ? st.span / 2 : part === 'fuselage' ? st.r : Math.max(...st.blocks.map((b) => Math.max(b.x1, -b.x0))), R = Math.hypot(hw, L / 2);
  const s: Surface & { set(): void } = {
    minX: 0, maxX: 0, minZ: 0, maxZ: 0, name: part === 'fuselage' ? `${name} roof` : part === 'wing' ? `${name} wing` : name, pose: still ? undefined : pose,
    set() { this.minX = pose.x - R; this.maxX = pose.x + R; this.minZ = pose.z - R; this.maxZ = pose.z + R; },
    height(x, z) {
      const dx = x - pose.x, dz = z - pose.z; if (dx > R || dx < -R || dz > R || dz < -R) return -Infinity;
      const n = Math.sin(pose.yaw), c = Math.cos(pose.yaw), w = dx * n + dz * c, u = dx * c - dz * n, a = u < 0 ? -u : u;
      if (a > hw || w > L / 2 || w < -L / 2 - 2) return -Infinity;
      let h = -Infinity;
      if (part === 'fuselage') {
        const t = w / L + 0.5; if (t < 0) return h;
        const q = st.r * st.full(t); if (a < q && q > 0.25) h = st.cy(t) + Math.sqrt(q * q - a * a) * (st.kind === 'jumbo' && t > 0.62 && t < 0.97 ? 1.36 : 1);
        const f = st.fin; if (a < 0.22 && w > f.z0 && w < f.z1) h = Math.max(h, f.base + (f.top - f.base) * clamp((f.z1 - w) / Math.max(0.5, (f.z1 - f.z0) * 0.62), 0, 1));
      } else if (part === 'wing') {
        for (const g of st.wings) { if (a < g.x0 || a > g.x1) continue; const k = (a - g.x0) / Math.max(0.01, g.x1 - g.x0); if (w < g.f0 + (g.f1 - g.f0) * k && w > g.b0 + (g.b1 - g.b0) * k) h = Math.max(h, g.y0 + (g.y1 - g.y0) * k); }
      } else for (const b of st.blocks) if (u > b.x0 && u < b.x1 && w > b.z0 && w < b.z1) h = Math.max(h, b.h);
      return h === -Infinity ? h : pose.y + h;
    },
  };
  // (under a big one's belly there's room to roll; a little one's sits too low)
  if (part === 'fuselage' && !low) { s.deck = true; s.under = st.r * 2 - 0.15; Object.defineProperty(s, 'from', { get: () => pose.y + belly * 0.75, enumerable: true }); }
  if (part === 'wing') { s.deck = true; s.under = 0.5; }
  s.set();
  return s;
}
