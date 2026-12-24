import * as THREE from 'three';
import type { Venue } from '../../geo/venues';
import { roomiest } from '../../geo/venues';
import { bounds, minRect, pointInRing, ringArea, ringCentroid } from '../../geo/geom';
import type { Surface } from '../collision';
import { clamp, mulberry32 } from '../../core/math';
import { CREAM, INKY, PAL, STEEL, TAU, WOOD, areaOf, count, find, stands, Frame, type Ctx } from './kit';
import { loopOf } from './crew';

// Outdoor gyms, dog parks and graveyards.

/** bars to pull up on, dips, beams and stumps, on a rubber floor */
export function gym(c: Ctx, v: Venue, seed: number) {
  const rnd = mulberry32(seed), A = areaOf(v), hex = PAL[seed % 8], hex2 = PAL[(seed + 3) % 8];
  if (A < 25) return;
  const high = (f: Frame) => {
    const hs = [2.35, 2.1, 1.75]; for (let i = 0; i < 3; i++) f.bareRail([-2.6 + i * 1.75, hs[i], 0], [-0.95 + i * 1.75, hs[i], 0], 'pull-up bar', hex, false, 0.035);
    for (let i = 0; i < 4; i++) { const u = -2.62 + i * 1.75; f.bar(c.P, [u, -0.4, 0], [u, hs[Math.max(0, i - 1)] + 0.12, 0], 0.06, INKY, 6); f.solid(u, 0, 0.07, 0.07, 2.2, 'gym post'); }
    const late = rnd() * 5; c.crew.still('hang', Math.floor(rnd() * 4), f.p(-1.75, hs[0], 0), rnd() < 0.5 ? Math.atan2(-f.s, f.c) : Math.atan2(f.s, -f.c), (t) => [Math.max(0, Math.sin(t * 1.7 + late)) * 0.42 - 0.02, 0]);
  };
  const dips = (f: Frame) => { for (const w of [-0.32, 0.32]) f.bareRail([-1.3, 1.25, w], [1.3, 1.25, w], 'parallel bars', hex2, true, 0.035); };
  const ladder = (f: Frame) => { for (const w of [-0.6, 0.6]) { f.bareRail([-2, 2.3, w], [2, 2.3, w], 'monkey bars', hex, false, 0.045); for (const u of [-2, 2]) { f.bar(c.P, [u, -0.4, w], [u, 2.3, w], 0.05, INKY, 6); f.solid(u, w, 0.07, 0.07, 2.2, 'gym post'); } } for (let i = 0; i < 9; i++) f.bar(c.D, [-1.8 + i * 0.45, 2.3, -0.6], [-1.8 + i * 0.45, 2.3, 0.6], 0.025, STEEL, 4); };
  const stumps = (f: Frame) => { for (let i = 0; i < 6; i++) { const u = -2 + i * 0.8, w = (i % 2 ? 0.35 : -0.35), h = 0.35 + ((i * 7) % 4) * 0.13; f.geo(c.P, new THREE.CylinderGeometry(0.2, 0.22, h + 0.3, 8), i % 2 ? hex : WOOD, u, h / 2 - 0.15, w); f.solid(u, w, 0.18, 0.18, h, 'stepping post'); } };
  const bench = (f: Frame) => { const a = f.p(-0.9, 0.35, -0.26), b = f.p(0.9, 0.85, -0.26), d = f.p(0.9, 0.85, 0.26), e = f.p(-0.9, 0.35, 0.26); f.sheet(c.P, e, d, b, a, hex2, INKY); for (const u of [-0.7, 0.7]) f.bar(c.P, [u, -0.2, 0], [u, 0.58 + u * 0.27, 0], 0.05, INKY, 5); f.surf(-0.9, 0.9, -0.26, 0.26, (u) => 0.6 + u * 0.28, 'sit-up bench'); };
  const beam = (f: Frame) => { f.box(c.P, 0, 0.36, 0, 3.6, 0.16, 0.2, WOOD); for (const u of [-1.4, 1.4]) f.box(c.D, u, 0.12, 0, 0.16, 0.4, 0.3, INKY); f.solid(0, 0, 1.8, 0.1, 0.44, 'balance beam'); f.rail([-1.8, 0.47, 0], [1.8, 0.47, 0], 'balance beam'); };
  const bits: [number, number, (f: Frame) => void][] = [[2.9, 0.7, high], [1.7, 0.7, dips], [2.3, 0.5, stumps], [2.3, 1, ladder], [1.1, 0.5, bench], [2, 0.4, beam]];
  const want = clamp(Math.round(A / 26), 2, 10); let n = 0;
  for (let k = 0; k < want + 3 && n < want; k++) { const [hu, hv, make] = bits[k % 6], at = find(c, v, hu, hv, rnd, { tries: 40, gap: 1, slope: 0.6, road: 0.3 }); if (at) { const f = Frame.at(c, at); make(f); f.keep(hu + 0.3, hv + 0.4, 'outdoor gym'); n++; if (n === 1) c.ink.push({ t: 'poly', outer: v.outer, fill: ['#8fb4d8', '#d89a7a', '#8fc8b0', '#c8a8d8'][seed % 4] }, { t: 'line', pts: v.outer, w: 0.25, col: '#fff6e0', closed: true }); } }
  if (n) count(c, 'outdoor gyms');
}

/** things for dogs to jump over and run through, and the dogs */
export function dogs(c: Ctx, v: Venue, seed: number) {
  const rnd = mulberry32(seed), A = areaOf(v), m = roomiest(v.outer, v.holes), h0 = seed % 8; if (A < 60 || m.r < 2.5) return;
  const frame = (f: Frame) => { const H = 1.35, L = 2.5; f.surf(-L, L, -0.6, 0.6, (u) => H * (1 - Math.abs(u) / L), 'dog ramp'); for (const s of [-1, 1]) { f.sheet(c.P, f.p(0, H, -0.6), f.p(0, H, 0.6), f.p(s * L, 0, 0.6), f.p(s * L, 0, -0.6), s > 0 ? PAL[h0] : YEL, WOOD); for (let i = 1; i < 6; i++) f.box(c.D, (s * L * i) / 6, H * (1 - i / 6) + 0.02, 0, 0.06, 0.05, 1.16, CREAM); } f.rail([0, H + 0.03, -0.6], [0, H + 0.03, 0.6], 'dog ramp', 'coping'); };
  const jump = (f: Frame) => { for (const w of [-0.75, 0.75]) { f.bar(c.P, [0, -0.2, w], [0, 1, w], 0.05, CREAM, 5); f.box(c.P, 0, 0.35, w * 1.25, 0.06, 0.7, 0.36, PAL[(h0 + 2) % 8]); } f.bareRail([0, 0.48, -0.75], [0, 0.48, 0.75], 'dog jump', PAL[(h0 + 5) % 8], false, 0.04); };
  const tunnel = (f: Frame) => { const R = 0.55, n = 14; for (let i = 0; i < n; i++) { const a = (i / n) * 2.2 - 1.1, b = ((i + 1) / n) * 2.2 - 1.1, q = 3, P = (t: number, k: number) => { const g = (k / 8) * TAU; return f.p(Math.sin(t) * (q + Math.cos(g) * R), R + Math.sin(g) * R, (Math.cos(t) - 0.75) * (q + Math.cos(g) * R)); }; for (let k = 0; k < 8; k++) c.P.quad(P(a, k + 1), P(b, k + 1), P(b, k), P(a, k), i % 2 ? PAL[(h0 + 1) % 8] : PAL[(h0 + 3) % 8]); } f.surf(-3.2, 3.2, -1.5, 1.4, (u, w) => { const d = Math.abs(Math.hypot(u, w + 2.25) - 3); return d < R ? 0.55 + Math.sqrt(R * R - d * d) : -Infinity; }, 'dog tunnel'); };
  const weave = (f: Frame) => { for (let i = 0; i < 7; i++) { f.bar(c.P, [-1.8 + i * 0.6, -0.1, 0], [-1.8 + i * 0.6, 0.95, 0], 0.035, i % 2 ? CREAM : PAL[h0], 5); } };
  const plug = (f: Frame) => { f.geo(c.P, new THREE.CylinderGeometry(0.15, 0.18, 0.8, 8), 0xff4f6a, 0, 0.35, 0); f.geo(c.P, new THREE.IcosahedronGeometry(0.17, 1), 0xff4f6a, 0, 0.76, 0); f.bar(c.D, [-0.26, 0.5, 0], [0.26, 0.5, 0], 0.07, CREAM, 6); f.solid(0, 0, 0.18, 0.18, 0.85, 'fire hydrant'); };
  const bits: [number, number, (f: Frame) => void][] = [[2.7, 0.8, frame], [0.4, 1, jump], [3.3, 1.6, tunnel], [2, 0.3, weave], [0.3, 0.3, plug], [0.4, 1, jump]];
  const want = clamp(Math.round(A / 70), 2, 9); let n = 0;
  for (let k = 0; k < want + 2 && n < want; k++) { const [hu, hv, make] = bits[k % 6], at = find(c, v, hu, hv, rnd, { tries: 40, gap: 1.6, slope: 0.8 }); if (at) { const f = Frame.at(c, at); make(f); f.keep(hu + 0.3, hv + 0.3, 'dog park'); n++; } }
  if (!n) return;
  c.ink.push({ t: 'poly', outer: new Frame(c, m.x, m.z, 0, 0).disc(0, 0, m.r * 0.72, 20), fill: 'rgba(200,150,100,0.55)', clip: v.outer });
  // round and round after each other
  const r = clamp(m.r * 0.72, 2, 13), wob = rnd() * 6, up = new THREE.Vector3(0, 1, 0), pos: THREE.Vector3[] = [];
  for (let i = 0; i < 72; i++) { const a = (i / 72) * TAU, q = r * (0.78 + 0.22 * Math.sin(a * 3 + wob)), x = m.x + Math.cos(a) * q, z = m.z + Math.sin(a) * q; pos.push(new THREE.Vector3(x, c.world.groundAt(x, z, c.world.terrainAt(x, z) + 3), z)); }
  const L = loopOf(pos, () => up, 4.6), dogsN = clamp(Math.round(A / 160), 2, 6); for (let i = 0; i < dogsN; i++) c.crew.loop('dog', i + seed, L, (i * 0.17 + (i > 2 ? 0.23 : 0)) % 1, false, 9);
  for (let i = 0; i < 2; i++) { const at = find(c, v, 0.5, 0.5, rnd, { tries: 20, score: (x, z) => -Math.hypot(x - m.x, z - m.z), gap: 0.8 }); if (at) c.crew.still('stand', i + seed + 1, new THREE.Vector3(at.x, c.world.terrainAt(at.x, at.z), at.z), Math.atan2(m.x - at.x, m.z - at.z), (t) => [0, Math.sin(t * 0.6 + i) * 0.6]); }
  count(c, 'dog parks');
}
const YEL = 0xffc628;

// ------------------------------------------------------------------------------------------------
type Stone = (f: Frame, r: number, hex: number) => void;
const STONES = [0xd8d2e0, 0xc2bace, 0xa8a0bc, 0xe8e0d8, 0x8a84a0];
/** a slab with a rounded top */
const arch: Stone = (f, r, hex) => { const w = 0.34, h = 0.7 + r * 0.35, t = 0.1, n = 5, q = f.k.D, pts: [number, number][] = [[w, -0.25], [w, h]]; for (let i = 1; i < n; i++) { const a = (i / n) * Math.PI; pts.push([Math.cos(a) * w, h + Math.sin(a) * w * 0.7]); } pts.push([-w, h], [-w, -0.25]);
  const A = pts.map(([v, y]) => f.p(t, y, v)), B = pts.map(([v, y]) => f.p(-t, y, v)); for (let i = 1; i < pts.length - 1; i++) { q.tri(A[0], A[i + 1], A[i], hex); q.tri(B[0], B[i], B[i + 1], hex); } for (let i = 0; i < pts.length - 1; i++) q.quad(A[i], A[i + 1], B[i + 1], B[i], hex); f.solid(0, 0, t, w, h + 0.2, 'headstone'); };
const slab: Stone = (f, r, hex) => { const h = 0.75 + r * 0.3; f.box(f.k.D, 0, h / 2 - 0.1, 0, 0.18, h + 0.2, 0.72, hex); f.box(f.k.D, 0, 0.06, 0, 0.36, 0.2, 0.9, 0xc2bace); f.solid(0, 0, 0.12, 0.38, h, 'headstone'); };
const cross: Stone = (f, r, hex) => { const h = 1.1 + r * 0.4; f.box(f.k.D, 0, 0.12, 0, 0.42, 0.28, 0.6, 0xc2bace); f.box(f.k.D, 0, h / 2 + 0.1, 0, 0.13, h, 0.16, hex); f.box(f.k.D, 0, h * 0.75 + 0.1, 0, 0.13, 0.16, 0.62, hex); f.solid(0, 0, 0.14, 0.2, h, 'headstone'); };
const needle: Stone = (f, r, hex) => { const h = 1.7 + r; f.box(f.k.D, 0, 0.2, 0, 0.7, 0.5, 0.7, 0xc2bace); f.geo(f.k.D, new THREE.CylinderGeometry(0.17, 0.33, h, 4).rotateY(Math.PI / 4), hex, 0, 0.45 + h / 2, 0); f.geo(f.k.D, new THREE.ConeGeometry(0.17, 0.25, 4).rotateY(Math.PI / 4), hex, 0, 0.57 + h, 0); f.solid(0, 0, 0.33, 0.33, h, 'headstone'); };
const tomb: Stone = (f, r, hex) => { f.box(f.k.D, 0.3, 0.2, 0, 1.7, 0.6, 0.8, hex); f.box(f.k.D, 0.3, 0.53, 0, 1.85, 0.1, 0.95, 0xe8e0d8); if (r > 0.4) f.box(f.k.D, -0.55, 0.8, 0, 0.14, 0.7, 0.7, hex); f.solid(0.3, 0, 0.9, 0.45, 0.58, 'tomb'); };
const stele: Stone = (f, r, hex) => { for (const u of [-0.7, 0.8]) { const h = (u < 0 ? 1.15 : 0.7) + r * 0.3; f.box(f.k.D, u, h / 2 - 0.1, 0, 0.1, h + 0.2, 0.3, hex); f.geo(f.k.D, new THREE.CylinderGeometry(0.02, 0.17, 0.2, 6), hex, u, h + 0.08, 0); f.solid(u, 0, 0.08, 0.16, h, 'headstone'); } f.box(f.k.D, 0.05, 0.08, 0, 1.5, 0.26, 0.66, 0xe8e0d8); };
const haka: Stone = (f, r, hex) => { f.box(f.k.D, 0, 0.1, 0, 1, 0.3, 1, 0xc2bace); f.box(f.k.D, 0, 0.38, 0, 0.66, 0.3, 0.66, hex); const h = 0.8 + r * 0.25; f.box(f.k.D, 0, 0.53 + h / 2, 0, 0.36, h, 0.36, hex); for (const w of [-0.26, 0.26]) f.box(f.k.D, 0.4, 0.4, w, 0.1, 0.3, 0.1, 0x8a84a0); f.solid(0, 0, 0.36, 0.36, 0.55 + h, 'headstone'); };
/** a family's own: a little house of stone */
const vault: Stone = (f, _r, hex) => { f.box(f.k.P, 0, 1.2, 0, 2.6, 2.8, 2.1, hex); f.box(f.k.P, 0, 2.66, 0, 2.95, 0.18, 2.45, CREAM); const a = f.p(1.47, 2.75, -1.22), b = f.p(1.47, 2.75, 1.22), t = f.p(1.47, 3.5, 0), d = f.p(-1.47, 2.75, -1.22), e = f.p(-1.47, 2.75, 1.22), u = f.p(-1.47, 3.5, 0); f.k.P.tri(a, t, b, hex); f.k.P.tri(d, e, u, hex); f.k.P.quad(b, t, u, e, 0x8a84a0); f.k.P.quad(d, u, t, a, 0x8a84a0); f.box(f.k.D, 1.31, 0.95, 0, 0.04, 1.9, 0.9, 0x5a6a5a); for (const w of [-0.8, 0.8]) f.bar(f.k.P, [1.42, -0.1, w], [1.42, 2.6, w], 0.13, CREAM, 7); f.solid(0, 0, 1.3, 1.05, 2.75, 'family vault'); };

/** rows of headstones under big trees, a gate and flowers. Nothing in it is there to skate: no rails, no ramps, nothing that scores */
export function graves(c: Ctx, v: Venue, seed: number) {
  const A = areaOf(v), b = minRect(v.outer), rnd = mulberry32(seed), W = c.world, [cx, cz] = ringCentroid(v.outer), id = c.region, faith = v.faith ?? '';
  if (A < 60 || c.md.areas.some((a) => a.kind === 'plaza' && pointInRing(cx, cz, a.outer))) return;
  const kinds: [Stone, number][] = faith === 'muslim' || (!faith && /^(mena)$/.test(id)) ? [[stele, 1]] : /buddhist|shinto|taoist/.test(faith) || (!faith && id === 'japan') || id === 'japan' ? [[haka, 1]] : faith === 'jewish' ? [[slab, 3], [arch, 4], [tomb, 2]] : /^(med|latam)$/.test(id) ? [[tomb, 5], [cross, 3], [slab, 1], [vault, 0.35]] : /^(na|oceania)$/.test(id) ? [[slab, 4], [arch, 4], [cross, 0.8], [needle, 0.5], [vault, 0.06]] : id === 'east_asia' ? [[arch, 3], [slab, 3]] : [[arch, 4], [cross, 2.4], [slab, 2], [tomb, 1], [needle, 0.35], [vault, 0.08]];
  const sum = kinds.reduce((s, k) => s + k[1], 0), wide = kinds.some((k) => k[0] === tomb || k[0] === stele), step = faith === 'jewish' || id === 'japan' ? 1.7 : 1.9, row = wide ? 3.4 : 2.9, co = Math.cos(b.ang), si = Math.sin(b.ang);
  const cells = Math.floor((A / (step * row)) * 0.75), keep = clamp(300 / Math.max(1, cells), 0.12, 0.88);
  let n = 0;
  // (thin them by whole blocks, not one by one, so a big graveyard has lawns between its rows)
  const block = (i: number, j: number) => { const h = Math.sin((Math.floor(i / 7) * 127.1 + Math.floor(j / 4) * 311.7 + (seed % 97)) * 1.3) * 43758.5; return h - Math.floor(h); };
  for (let j = 0, w = -b.hw + 1.6; w < b.hw - 1; w += row, j++) for (let i = 0, u = -b.hl + 1.6; u < b.hl - 1; u += step, i++) {
    if (n > 330) break;
    if (i % 14 === 13 || j % 8 === 7 || block(i, j) > keep + 0.1 || rnd() < 0.14) continue;
    const x = b.cx + (u + (rnd() - 0.5) * 0.25) * co - w * si, z = b.cz + (u + (rnd() - 0.5) * 0.25) * si + w * co;
    if (!pointInRing(x, z, v.outer) || v.holes.some((h) => pointInRing(x, z, h)) || Math.abs(x) > c.md.half - 8 || Math.abs(z) > c.md.half - 8 || c.roads.clearance(x, z) < 1) continue;
    const t = W.terrainAt(x, z); if (W.groundAt(x, z) - t > 0.05 || W.groundAt(x + 0.9, z) - t > 1 || W.groundAt(x - 0.9, z) - t > 1 || !isNaN(W.waterAt(x, z))) continue;
    let k = rnd() * sum, make = kinds[0][0]; for (const [q, p] of kinds) { if ((k -= p) < 0) { make = q; break; } }
    const f = new Frame(c, x, z, b.ang + Math.PI / 2 + (rnd() - 0.5) * 0.09, t);
    if (make === vault && (n % 3 || c.roads.clearance(x, z) < 3)) make = kinds[0][0];
    make(f, rnd(), STONES[Math.floor(rnd() * 5)]); n++;
    if (rnd() < 0.14) for (let q = 0; q < 3; q++) f.geo(c.D, new THREE.IcosahedronGeometry(0.09, 0), PAL[(Math.floor(rnd() * 3) * 2 + 1 + q) % 8], (make === tomb ? 1.4 : 0.42) + rnd() * 0.12, make === haka ? 0.35 : 0.1, (q - 1) * 0.16);
  }
  if (!n) return;
  // big old trees between the rows
  for (let k = 0, i = 0, most = clamp(Math.round(A / 320), 1, 45); k < most * 4 && i < most; k++) {
    const u = (rnd() * 2 - 1) * b.hl, w = (rnd() * 2 - 1) * b.hw, x = b.cx + u * co - w * si, z = b.cz + u * si + w * co;
    if (!pointInRing(x, z, v.outer) || c.roads.clearance(x, z) < 1.8 || W.groundAt(x, z) - W.terrainAt(x, z) > 0.05 || [[1.1, 0], [-1.1, 0], [0, 1.1], [0, -1.1]].some(([p, q]) => W.groundAt(x + p, z + q) - W.terrainAt(x + p, z + q) > 0.05) || c.md.pois.some((p) => p.kind === 'tree' && Math.hypot(p.x - x, p.z - z) < 6)) continue;
    c.md.pois.push({ x, z, kind: 'tree', leaf: rnd() < 0.3 ? 'needle' : 'broad', evergreen: rnd() < 0.3 || undefined, made: true }); i++;
  }
  // (no ramps, cans, benches or games in here; trees are welcome)
  const o = bounds(v.outer), quiet: Surface = { ...o, soft: true, open: 'trees', name: 'graveyard', height: (x, z) => (pointInRing(x, z, v.outer) ? W.terrainAt(x, z) + 1 : -Infinity) };
  W.add(quiet);
  gate(c, v);
  count(c, 'graveyards'); count(c, 'headstones', n);
}
/** stone piers, an iron arch and a run of railings, where a road comes closest */
function gate(c: Ctx, v: Venue) {
  const o = v.outer, m = o.length, way = ringArea(o) > 0 ? 1 : -1; let best = 30, at: { x: number; z: number; ang: number; base: number } | null = null;
  for (let i = 0; i < m; i += 2) { const ax = o[i], az = o[i + 1], bx = o[(i + 2) % m], bz = o[(i + 3) % m], L = Math.hypot(bx - ax, bz - az), n = Math.floor(L / 3); for (let k = 1; k < n; k++) { const t = k / n, dx = (bx - ax) / L, dz = (bz - az) / L, x = ax + (bx - ax) * t - dz * way * 0.8, z = az + (bz - az) * t + dx * way * 0.8, d = c.roads.clearance(x, z); if (d < 0.8 || d >= best) continue; const base = stands(c, null, { x, z, ang: Math.atan2(dz, dx), hu: 2.6, hv: 0.5 }, { road: 0.5, gap: 0, slope: 0.7 }); if (base !== null) { best = d; at = { x, z, ang: Math.atan2(dz, dx), base }; } } }
  if (!at) return;
  const f = new Frame(c, at.x, at.z, at.ang, at.base), IRON = 0x3a3058;
  for (const s of [-1, 1]) {
    f.box(c.P, s * 1.9, 1.1, 0, 0.6, 2.9, 0.6, 0xd0c6d4); f.box(c.P, s * 1.9, 2.62, 0, 0.78, 0.16, 0.78, CREAM); f.geo(c.P, new THREE.IcosahedronGeometry(0.24, 1), CREAM, s * 1.9, 2.92, 0); f.solid(s * 1.9, 0, 0.3, 0.3, 2.6, 'gate');
    for (let i = 0; i < 9; i++) { const u = s * (2.45 + i * 0.4), g = f.p(u, 0, 0); if (stands(c, null, { x: g.x, z: g.z, ang: at.ang, hu: 0.15, hv: 0.1 }, { road: 0.4, gap: 0, own: [] }) === null) break; const h = c.world.terrainAt(g.x, g.z) - f.base; f.bar(c.D, [u, h - 0.1, 0], [u, h + 1.35, 0], 0.025, IRON, 4); f.box(c.P, u, h + 1.15, 0, 0.44, 0.05, 0.06, IRON); f.box(c.P, u, h + 0.25, 0, 0.44, 0.05, 0.06, IRON); f.surf(u - 0.2, u + 0.2, -0.05, 0.05, () => h + 1.2, 'railings'); }
    // one leaf stands open
    for (let i = 0; i < 5; i++) f.bar(c.D, [s * 1.58, 0.1, 0.2 + i * 0.3], [s * 1.58, 1.9 + i * 0.09, 0.2 + i * 0.3], 0.025, IRON, 4); f.bar(c.P, [s * 1.58, 0.3, 0.1], [s * 1.58, 0.3, 1.5], 0.035, IRON, 4); f.bar(c.P, [s * 1.58, 1.7, 0.1], [s * 1.58, 1.7, 1.5], 0.035, IRON, 4);
  }
  let p: [number, number, number] | null = null; for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI, q: [number, number, number] = [Math.cos(a) * 1.65, 2.55 + Math.sin(a) * 1.05, 0]; if (p) f.bar(c.P, p, q, 0.05, IRON, 5); p = q; }
  c.ink.push({ t: 'poly', outer: f.rect(-1.5, 1.5, -2.5, 3.5), fill: '#e8d8b8' });
}
