import { blow } from '../../render/wind';
import * as THREE from 'three';
import type { Venue } from '../../geo/venues';
import { minRect, pointInRing } from '../../geo/geom';
import { Paint } from '../paint';
import { clamp, mulberry32 } from '../../core/math';
import type { RegionId } from '../../geo/region';
import { CREAM, INKY, PAL, STEEL, TAU, WOOD, areaOf, count, find, stands, Frame, type Ctx } from './kit';

// Farmland: fields in rows of whatever grows round there, orchards, vineyards, allotments,
// polytunnels, and yards with barns, silos, tractors and hay. The rows are painted on the ground
// all the way across; the plants themselves stand only round the skater.

export type Crop = 'wheat' | 'corn' | 'cabbage' | 'sunflower' | 'lavender' | 'rice' | 'vine' | 'tulip';
const SOIL: Record<Crop | 'pasture' | 'stubble' | 'soil', [ground: string, row: string]> = {
  wheat: ['#e8c25a', '#d6a840'], corn: ['#a87c4c', '#7fae48'], cabbage: ['#a8764a', '#6cbc62'], sunflower: ['#9a8a4a', '#d8b83a'], lavender: ['#c8a878', '#9a6ad8'], rice: ['#6ab8c0', '#7ccc58'], vine: ['#c8a46c', '#7cae4e'], tulip: ['#8a9a4a', '#ff5a7a'],
  pasture: ['#8cd062', '#9cdc70'], stubble: ['#ecd078', '#dcb85c'], soil: ['#a8744a', '#94623c'],
};
/** rows apart, plants apart along the row */
const ROW: Record<Crop, [number, number]> = { wheat: [1.5, 1.05], corn: [2.1, 1.1], cabbage: [1.9, 1.15], sunflower: [2.2, 1.35], lavender: [2, 0.95], rice: [1.5, 1.1], vine: [2.8, 1.15], tulip: [1.3, 0.8] };
const GROWS: Partial<Record<RegionId, [Crop | 'pasture' | 'stubble' | 'soil', number][]>> = {
  med: [['wheat', 3], ['lavender', 2], ['sunflower', 3], ['cabbage', 1], ['stubble', 2], ['soil', 1]], japan: [['rice', 6], ['cabbage', 2]], east_asia: [['rice', 5], ['cabbage', 2], ['corn', 1]], se_asia: [['rice', 7], ['corn', 1]], south_asia: [['rice', 4], ['wheat', 3], ['cabbage', 1]],
  latam: [['corn', 4], ['cabbage', 1], ['soil', 1], ['pasture', 2]], na: [['corn', 4], ['wheat', 3], ['pasture', 2], ['stubble', 1], ['sunflower', 1]], uk: [['wheat', 3], ['pasture', 4], ['stubble', 1], ['cabbage', 1]], nordic: [['wheat', 4], ['pasture', 2], ['stubble', 2]],
};
/** what tulips come in */
const BLOOM = [0xff3f55, 0xffc628, 0xff7ac0, 0x9a5ae8, 0xff8a34, 0xfff0e0, 0xe02878, 0xff6a5a];
/** the Dutch bulb fields */
const BULBS: [Crop | 'pasture' | 'stubble' | 'soil', number][] = [['tulip', 6], ['pasture', 3], ['wheat', 1], ['cabbage', 1.5], ['soil', 1]];
const ELSE: [Crop | 'pasture' | 'stubble' | 'soil', number][] = [['wheat', 4], ['corn', 2], ['cabbage', 1.5], ['sunflower', 1], ['stubble', 1.5], ['pasture', 1.5], ['soil', 1]];

interface Plot { x: number; z: number; ang: number; hu: number; hv: number; v: Venue; crop: Crop; tint: number }

export function farms(c: Ctx, list: Venue[], seedOf: (v: Venue) => number): Plants {
  const { lat0, lon0 } = c.md.proj, bulbs = lat0 > 51.3 && lat0 < 53.7 && lon0 > 3.3 && lon0 < 6.2;
  const plots: Plot[] = []; let cells = 0, trees = 0, yards = 0, tunnels = 0, acres = 0;
  for (const v of list) {
    const A = areaOf(v), rnd = mulberry32(seedOf(v)), b = minRect(v.outer), kind = v.sport; if (A < 60) continue;
    const co = Math.cos(b.ang), si = Math.sin(b.ang), inside = (x: number, z: number) => pointInRing(x, z, v.outer) && !v.holes.some((h) => pointInRing(x, z, h));
    const rows = (x: number, z: number, hu: number, hv: number, crop: keyof typeof SOIL, gap: number, tint = 0) => {
      const f = new Frame(c, x, z, b.ang, 0), rect = f.rect(-hu, hu, -hv, hv), [g, r] = SOIL[crop];
      c.ink.push({ t: 'poly', outer: rect, fill: g, clip: v.outer });
      if (crop === 'pasture') return;
      c.ink.push({ t: 'rows', x, z, ang: b.ang, hu, hv, gap, w: gap * (crop === 'vine' ? 0.34 : 0.46), col: crop === 'tulip' ? `#${BLOOM[tint % 8].toString(16).padStart(6, '0')}` : r, clip: v.outer });
    };
    if (kind === 'yard') { if (yards < 6) { yards += yard(c, v, rnd, seedOf(v)); } continue; }
    if (kind === 'glass') {
      c.ink.push({ t: 'poly', outer: v.outer, holes: v.holes, fill: '#cdb88c' });
      const L = clamp(b.hl * 0.8, 6, 16), n = clamp(Math.floor(b.hw / 4), 1, 6); for (let i = 0; i < n && tunnels < 30; i++) for (const s of b.hl > 40 ? [-0.5, 0.5] : [0]) { const w = ((i + 0.5) / n - 0.5) * b.hw * 1.8, u = s * b.hl, at = { x: b.cx + u * co - w * si, z: b.cz + u * si + w * co, ang: b.ang, hu: L, hv: 2.6 }, base = stands(c, v, at, { gap: 1, slope: 1.2 }); if (base !== null) { tunnel(Frame.at(c, { ...at, base }), L); tunnels++; } }
      continue;
    }
    if (kind === 'orchard') {
      c.ink.push({ t: 'poly', outer: v.outer, holes: v.holes, fill: '#8fcf62' }, { t: 'rows', x: b.cx, z: b.cz, ang: b.ang, hu: b.hl, hv: b.hw, gap: 6, w: 2, col: '#b8c870', clip: v.outer });
      let n = 0;
      for (let u = -b.hl + 3; u < b.hl; u += 5.5) for (let w = -b.hw + 3; w < b.hw; w += 6) { const x = b.cx + u * co - w * si, z = b.cz + u * si + w * co; if (trees > 700 || !inside(x, z) || c.roads.clearance(x, z) < 1.5) continue; c.md.pois.push({ x, z, kind: 'tree', leaf: 'broad', evergreen: true, made: true }); trees++; n++; }
      if (n) count(c, 'orchards');
      for (let k = 0; k < 2; k++) { const at = find(c, v, 1.4, 1, rnd, { tries: 20, gap: 1 }); if (at) crates(Frame.at(c, at), rnd); }
      continue;
    }
    if (kind === 'allotment') {
      c.ink.push({ t: 'poly', outer: v.outer, holes: v.holes, fill: '#9ccf78' });
      const nu = Math.max(1, Math.floor(b.hl / 5)), nv = Math.max(1, Math.floor(b.hw / 4)), kinds: Crop[] = ['cabbage', 'sunflower', 'corn', 'cabbage', 'tulip', 'lavender']; let n = 0;
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv && n < 70; j++) {
        const u = ((i + 0.5) / nu - 0.5) * b.hl * 2, w = ((j + 0.5) / nv - 0.5) * b.hw * 2, x = b.cx + u * co - w * si, z = b.cz + u * si + w * co; if (!inside(x, z) || stands(c, v, { x, z, ang: b.ang, hu: 3.8, hv: 2.8 }, { gap: 0, slope: 2 }) === null) continue;
        const crop = kinds[Math.floor(rnd() * 6)], tint = Math.floor(rnd() * 8); rows(x, z, 3.2, 2.6, crop, ROW[crop][0], tint); plots.push({ x, z, ang: b.ang, hu: 3.2, hv: 2.6, v, crop, tint }); n++;
        if (rnd() < 0.4) { const f = new Frame(c, x, z, b.ang, 0), q = f.p(4.1, 0, -1.2), at = { x: q.x, z: q.z, ang: b.ang, hu: 0.8, hv: 1.1 }, base = stands(c, v, at, { gap: 0.2 }); if (base !== null) shed(Frame.at(c, { ...at, base }), PAL[tint]); }
      }
      if (n) count(c, 'allotments');
      continue;
    }
    // fields: big ones are worked in strips, each with its own crop
    const vine = kind === 'vine', S = vine ? 400 : 135, nu = Math.max(1, Math.round((b.hl * 2) / S)), nv = Math.max(1, Math.round((b.hw * 2) / S)), hu = b.hl / nu, hv = b.hw / nv, mix = bulbs ? BULBS : GROWS[c.region] ?? ELSE, sum = mix.reduce((s, m) => s + m[1], 0);
    acres += A;
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv && cells < 220; j++) {
      const u = (2 * i + 1) * hu - b.hl, w = (2 * j + 1) * hv - b.hw, x = b.cx + u * co - w * si, z = b.cz + u * si + w * co;
      if (Math.abs(x) - hu - hv > c.md.half || Math.abs(z) - hu - hv > c.md.half) continue;
      cells++;
      let k = rnd() * sum, crop = mix[0][0]; for (const [q, p] of mix) if ((k -= p) < 0) { crop = q; break; }
      if (vine) crop = 'vine'; if (/flower|tulip/.test(v.surface ?? '')) crop = 'tulip'; else if (/rice/.test(v.surface ?? '')) crop = 'rice'; else if (/corn|maize/.test(v.surface ?? '')) crop = 'corn'; else if (/wheat|barley|rye|oat|cereal|grain/.test(v.surface ?? '')) crop = 'wheat'; else if (/grass|hay|pasture/.test(v.surface ?? '')) crop = 'pasture'; else if (/lavender/.test(v.surface ?? '')) crop = 'lavender';
      const tint = Math.floor(rnd() * 8), grows = crop !== 'pasture' && crop !== 'stubble' && crop !== 'soil'; rows(x, z, hu - 1, hv - 1, crop, grows ? ROW[crop as Crop][0] : 2.4, tint);
      if (grows) plots.push({ x, z, ang: b.ang, hu: hu - 1.6, hv: hv - 1.6, v, crop: crop as Crop, tint });
      const put = (pu: number, pv: number, make: (f: Frame) => void, gap = 2) => { for (let t = 0; t < 8; t++) { const a = (rnd() * 2 - 1) * (hu - pu), d = (rnd() * 2 - 1) * (hv - pv), at = { x: x + a * co - d * si, z: z + a * si + d * co, ang: b.ang + (rnd() < 0.5 ? 0 : Math.PI), hu: pu, hv: pv }, base = stands(c, v, at, { gap, slope: 1.4, road: 0.8 }); if (base !== null) { make(Frame.at(c, { ...at, base })); return; } } };
      if (crop === 'stubble' || (crop === 'pasture' && rnd() < 0.5)) { for (let q = 0, n = clamp(Math.round((hu * hv) / 420), 2, 9); q < n; q++) put(0.9, 0.9, bale); if (rnd() < 0.7) put(3.2, 2.2, stack); }
      if ((crop === 'corn' || crop === 'cabbage') && rnd() < 0.55) put(0.5, 0.7, (f) => scarecrow(f, tint));
      if (rnd() < 0.28) put(2.2, 1.3, (f) => tractor(f, tint));
      if (rnd() < 0.6 && !vine) fenceLine(c, v, x, z, b.ang, hu, hv, rnd() < 0.5 ? 1 : -1);
      if (vine) wires(c, v, x, z, b.ang, hu, hv);
      count(c, vine ? 'vineyards' : 'fields');
    }
  }
  // (nobody mapped the yard: there's still a barn at the edge of the fields, by a road)
  for (const v of acres > 30000 ? list.filter((v) => v.sport === 'field').slice(0, 4) : []) {
    if (yards >= 3) break;
    const rnd = mulberry32(seedOf(v) + 5), at = find(c, v, 8.5, 6, rnd, { tries: 80, slope: 1.6, gap: 1, score: (x, z) => { const d = c.roads.clearance(x, z); return d < 2.5 ? 99 : d; } });
    if (at) { const f = Frame.at(c, at); c.ink.push({ t: 'poly', outer: f.rect(-11, 11, -8.5, 8.5), fill: '#d8b888' }); barn(f, 7, 4.6, seedOf(v)); yards++; const q = find(c, v, 2.4, 2.4, rnd, { tries: 60, slope: 1.2, score: (x, z) => Math.abs(Math.hypot(x - at.x, z - at.z) - 13) }); if (q) silo(Frame.at(c, q), rnd); }
  }
  return new Plants(c, plots);
}

// ------------------------------------------------------------------------------------------------ what stands about
function barn(f: Frame, hu: number, hv: number, seed: number) {
  const P = f.k.P, D = f.k.D, hex = [0xd84a3a, 0xb8603a, 0x3a8a8a, 0xd8a03a][seed % 4], E = 3.6, R = [[-hv - 0.45, E - 0.35], [-hv * 0.62, E + 2.1], [0, E + 3.1], [hv * 0.62, E + 2.1], [hv + 0.45, E - 0.35]];
  for (const s of [-1, 1]) { f.box(P, 0, E / 2 - 0.2, s * hv, hu * 2, E + 0.4, 0.14, hex);
    const at = (v: number, h: number) => f.p(s * hu, h, v), pts: [number, number][] = [[-hv, -0.4], [-hv, E], [-hv * 0.62, E + 2.05], [0, E + 3.05], [hv * 0.62, E + 2.05], [hv, E], [hv, -0.4]]; for (let i = 1; i < 6; i++) { const a = at(...pts[0]), b = at(...pts[i]), d = at(...pts[i + 1]); if (s > 0) P.tri(a, b, d, hex); else P.tri(a, d, b, hex); }
    // doors with a cross on, and a loft hatch
    f.box(D, s * (hu + 0.04), 1.5, 0, 0.05, 3, 3.2, CREAM); f.box(D, s * (hu + 0.06), 1.5, 0, 0.05, 2.76, 2.96, hex); for (const q of [-0.74, 0.74]) for (const [a, b] of [[0.2, 2.8], [2.8, 0.2]]) f.bar(D, [s * (hu + 0.09), a, q - 0.68], [s * (hu + 0.09), b, q + 0.68], 0.05, CREAM, 4); f.box(D, s * (hu + 0.05), E + 1.3, 0, 0.05, 1.3, 1.1, INKY); f.bar(D, [s * hu, E + 2.5, 0], [s * (hu + 1), E + 2.5, 0], 0.07, INKY, 4); }
  for (let i = 0; i < 4; i++) { const [v0, h0] = R[i], [v1, h1] = R[i + 1], u = hu + 0.4; f.sheet(P, f.p(-u, h0, v0), f.p(-u, h1, v1), f.p(u, h1, v1), f.p(u, h0, v0), i % 3 ? 0x8a7ab8 : 0x7a68a8, INKY); }
  f.surf(-hu - 0.4, hu + 0.4, -hv - 0.45, hv + 0.45, (_u, v) => { for (let i = 0; i < 4; i++) if (v <= R[i + 1][0]) return R[i][1] + ((R[i + 1][1] - R[i][1]) * (v - R[i][0])) / (R[i + 1][0] - R[i][0]); return E - 0.35; }, 'barn');
  f.rail([-hu - 0.3, E + 3.14, 0], [hu + 0.3, E + 3.14, 0], 'barn ridge'); for (const s of [-1, 1]) f.rail([-hu - 0.3, E - 0.3, s * (hv + 0.45)], [hu + 0.3, E - 0.3, s * (hv + 0.45)], 'barn eaves', 'coping');
  // a hay ramp up one side, for getting up there
  const A = f.p(-3.4, 0, hv + 0.4), base = f.k.world.groundAt(A.x, A.z); if (Math.abs(base - f.base) < 1.6) { const x0 = -6, x1 = 1.5, H = E - 0.55, a = f.p(x0, 0, hv + 0.5), b = f.p(x1, H, hv + 0.5), d = f.p(x1, H, hv + 2.1), e = f.p(x0, 0, hv + 2.1); f.sheet(P, e, d, b, a, WOOD, 0xb88a5a); f.surf(x0, x1, hv + 0.45, hv + 2.1, (u) => (H * (u - x0)) / (x1 - x0), 'barn ramp', { deck: true, under: 0.15 }); for (let i = 1; i < 7; i++) f.box(D, x0 + (i * (x1 - x0)) / 7, (H * i) / 7 + 0.02, hv + 1.3, 0.08, 0.05, 1.5, 0xb88a5a); for (const [u, w] of [[x1 - 0.1, hv + 2], [x1 - 0.1, hv + 0.6], [-2, hv + 2]]) f.bar(P, [u, -0.4, w], [u, (H * (u - x0)) / (x1 - x0), w], 0.08, INKY, 5); }
  count(f.k, 'barns');
}
function silo(f: Frame, rnd: () => number) {
  const r = 2 + rnd() * 0.3, H = 8 + rnd() * 4, P = f.k.P; f.geo(P, new THREE.CylinderGeometry(r, r, H + 0.5, 16), 0xd8d8ec, 0, H / 2 - 0.25, 0); f.geo(P, new THREE.SphereGeometry(r * 1.02, 16, 5, 0, TAU, 0, Math.PI / 2), 0x9ab0d8, 0, H, 0);
  for (let i = 1; i < 6; i++) f.geo(P, new THREE.CylinderGeometry(r + 0.05, r + 0.05, 0.12, 16, 1, true), 0xb0a8c8, 0, (H * i) / 6, 0);
  for (const w of [-0.25, 0.25]) f.bar(P, [r + 0.14, 0, w], [r + 0.14, H, w], 0.03, INKY, 4); for (let i = 0; i < H * 2; i++) f.bar(f.k.D, [r + 0.14, 0.4 + i * 0.5, -0.25], [r + 0.14, 0.4 + i * 0.5, 0.25], 0.022, INKY, 3);
  f.surf(-r, r, -r, r, (u, v) => { const d = u * u + v * v; return d <= r * r ? H + Math.sqrt(Math.max(0, r * r - d)) * 0.98 : -Infinity; }, 'silo'); count(f.k, 'silos');
}
function yard(c: Ctx, v: Venue, rnd: () => number, seed: number): number {
  c.ink.push({ t: 'poly', outer: v.outer, holes: v.holes, fill: '#d2b184' });
  const o = { tries: 70, slope: 1.8, gap: 1.2 }; let n = 0;
  if (areaOf(v) > 450) { const at = find(c, v, 8.5, 6.4, rnd, { ...o, angs: [0, Math.PI / 2] }); if (at) { barn(Frame.at(c, at), 7, 4.6, seed); n = 1; } }
  for (const [hu, hv, make] of [[2.4, 2.4, (f: Frame) => silo(f, rnd)], [2.2, 1.3, (f: Frame) => tractor(f, seed % 8)], [3.2, 2.2, stack], [2.4, 2.4, (f: Frame) => silo(f, rnd)], [1.4, 1, (f: Frame) => crates(f, rnd)], [0.9, 0.9, bale], [0.9, 0.9, bale]] as [number, number, (f: Frame) => void][]) { const at = find(c, v, hu, hv, rnd, o); if (at) make(Frame.at(c, at)); }
  return n;
}
function tunnel(f: Frame, L: number) {
  const R = 2.4, n = 10, P = f.k.P, arc = (i: number, u: number, r = R): [number, number, number] => { const a = (i / n) * Math.PI; return [u, Math.sin(a) * r, Math.cos(a) * r]; }, at = (i: number, u: number) => f.p(...arc(i, u));
  for (let i = 0; i < n; i++) { P.quad(at(i, L), at(i, -L), at(i + 1, -L), at(i + 1, L), 0xeef4fa); for (const s of [-1, 1]) { const a = f.p(s * L, 0, 0), b = at(i, s * L), d = at(i + 1, s * L); if (s > 0) P.tri(a, d, b, 0xd8e4f0); else P.tri(a, b, d, 0xd8e4f0); } }
  for (let u = -L; u <= L + 0.01; u += (2 * L) / Math.round((2 * L) / 2.2)) for (let i = 0; i < n; i++) f.bar(f.k.D, arc(i, u, R + 0.02), arc(i + 1, u, R + 0.02), 0.035, 0x9ab0d8, 3);
  for (const s of [-1, 1]) f.box(f.k.D, s * (L + 0.02), 0.95, 0, 0.04, 1.9, 1.3, 0x7ac88a);
  f.surf(-L, L, -R, R, (_u, v) => Math.sqrt(Math.max(0, R * R - v * v)), 'polytunnel'); f.rail([-L, R + 0.05, 0], [L, R + 0.05, 0], 'polytunnel'); count(f.k, 'polytunnels');
}
function bale(f: Frame) { f.geo(f.k.P, new THREE.CylinderGeometry(0.78, 0.78, 1.3, 14).rotateX(Math.PI / 2), 0xf0c850, 0, 0.74, 0); for (const s of [-1, 1]) f.geo(f.k.D, new THREE.TorusGeometry(0.42, 0.05, 4, 12), 0xd0a030, 0, 0.74, s * 0.65); f.surf(-0.75, 0.75, -0.65, 0.65, (u) => 0.74 + Math.sqrt(Math.max(0, 0.6 - u * u)), 'hay bale'); f.rail([0, 1.54, -0.65], [0, 1.54, 0.65], 'hay bale', 'coping'); count(f.k, 'hay bales'); }
/** square bales in steps, with a slope up the back of loose hay */
function stack(f: Frame) {
  for (let r = 0; r < 3; r++) for (let i = 0; i < 3 - r; i++) for (const w of [-1, 0, 1]) f.box(f.k.P, 0.55 + i * 1.02, 0.3 + r * 0.6, w * 1.3, 0.98, 0.57, 1.26, (i + r + w) & 1 ? 0xf0c850 : 0xe0b440);
  for (let r = 0; r < 3; r++) { f.surf(0.05, 3.1 - r * 1.02, -1.95, 1.95, () => 0.6 * (r + 1), 'stack of hay'); f.rail([3.08 - r * 1.02, 0.6 * (r + 1) + 0.03, -1.9], [3.08 - r * 1.02, 0.6 * (r + 1) + 0.03, 1.9], 'hay bale', 'coping'); }
  const a = f.p(-3, 0, -1.8), b = f.p(0.06, 1.78, -1.8), d = f.p(0.06, 1.78, 1.8), e = f.p(-3, 0, 1.8); f.k.P.quad(e, d, b, a, 0xf8d868); f.k.P.tri(a, b, f.p(0.06, 0, -1.8), 0xe0b440); f.k.P.tri(e, f.p(0.06, 0, 1.8), d, 0xe0b440); f.surf(-3, 0.06, -1.8, 1.8, (u) => (1.78 * (u + 3)) / 3.06, 'hay ramp'); count(f.k, 'haystacks');
}
function crates(f: Frame, rnd: () => number) { for (let i = 0; i < 4; i++) { const u = (i % 2) * 0.95 - 0.5, w = (i >> 1) * 0.8 - 0.4; f.box(f.k.P, u, 0.24, w, 0.85, 0.48, 0.7, WOOD); for (let k = 0; k < 5; k++) f.geo(f.k.D, new THREE.IcosahedronGeometry(0.12, 0), i & 1 ? 0xff5a4a : 0xffb03a, u + (rnd() - 0.5) * 0.6, 0.5, w + (rnd() - 0.5) * 0.45); } f.solid(0, 0, 0.95, 0.78, 0.5, 'fruit crates'); f.rail([-0.95, 0.54, 0.78], [0.95, 0.54, 0.78], 'fruit crates', 'coping'); }
function shed(f: Frame, hex: number) { f.box(f.k.P, 0, 0.95, 0, 1.4, 2.1, 1.9, WOOD); const a = f.p(-0.85, 2.0, -1.1), b = f.p(0.85, 2.35, -1.1), d = f.p(0.85, 2.35, 1.1), e = f.p(-0.85, 2.0, 1.1); f.sheet(f.k.P, e, d, b, a, hex, INKY); f.box(f.k.D, 0.71, 0.9, 0.2, 0.04, 1.7, 0.75, hex); f.surf(-0.85, 0.85, -1.1, 1.1, (u) => 2.17 + u * 0.2, 'garden shed'); f.rail([0.85, 2.4, -1.1], [0.85, 2.4, 1.1], 'garden shed', 'coping'); }
function scarecrow(f: Frame, tint: number) { f.bar(f.k.P, [0, -0.2, 0], [0, 1.9, 0], 0.05, WOOD, 5); f.bar(f.k.P, [0, 1.45, -0.75], [0, 1.45, 0.75], 0.08, PAL[tint], 5); f.geo(f.k.P, new THREE.ConeGeometry(0.34, 0.95, 8), PAL[tint], 0, 1.12, 0); f.geo(f.k.P, new THREE.IcosahedronGeometry(0.2, 1), 0xf0d098, 0, 1.78, 0); f.geo(f.k.P, new THREE.CylinderGeometry(0.4, 0.4, 0.05, 12), 0xc89a4a, 0, 1.92, 0); f.geo(f.k.P, new THREE.ConeGeometry(0.2, 0.36, 8), 0xc89a4a, 0, 2.1, 0); f.solid(0, 0, 0.09, 0.09, 1.9, 'scarecrow'); count(f.k, 'scarecrows'); }
function tractor(f: Frame, tint: number) {
  const P = f.k.P, hex = [0xff4f3a, 0x3aa85a, 0x2f7ad8, 0xffb020][tint % 4], wheel = (u: number, w: number, r: number, t: number) => { f.geo(P, new THREE.CylinderGeometry(r, r, t, 14).rotateX(Math.PI / 2), INKY, u, r, w); f.geo(P, new THREE.CylinderGeometry(r * 0.52, r * 0.52, t + 0.04, 10).rotateX(Math.PI / 2), 0xffd84a, u, r, w); };
  for (const s of [-1, 1]) { wheel(-0.85, s * 0.92, 0.85, 0.42); wheel(1.35, s * 0.75, 0.5, 0.28); } f.box(P, 0.85, 1.15, 0, 1.9, 0.75, 0.8, hex); f.box(P, 1.82, 1.1, 0, 0.06, 0.6, 0.62, CREAM); f.box(P, -0.75, 1.1, 0, 1.3, 0.5, 1.2, hex); f.box(P, -0.7, 2.62, 0, 1.45, 0.1, 1.35, hex); for (const u of [-1.3, -0.08]) for (const s of [-1, 1]) f.bar(P, [u, 1.3, s * 0.55], [u, 2.6, s * 0.58], 0.05, INKY, 4); f.bar(P, [1.2, 1.5, 0.25], [1.2, 2.3, 0.25], 0.05, STEEL, 5);
  f.solid(0.85, 0, 0.98, 0.45, 1.53, 'tractor'); f.solid(-0.7, 0, 0.75, 1.1, 2.67, 'tractor'); f.rail([-0.1, 1.57, 0.4], [1.8, 1.57, 0.4], 'tractor', 'coping'); f.rail([-1.4, 2.71, 0.66], [0, 2.71, 0.66], 'tractor', 'coping'); count(f.k, 'tractors');
}
/** a post-and-rail fence along one side of a field, with gateways in it */
function fenceLine(c: Ctx, v: Venue, x: number, z: number, ang: number, hu: number, hv: number, side: number) {
  const f = new Frame(c, x, z, ang, 0), w = side * (hv - 0.4), S = 4, h = (u: number) => { const p = f.p(u, 0, w); return c.world.terrainAt(p.x, p.z); };
  for (let u = -hu + 1, k = 0; u + S < hu; u += S, k++) { if (k % 8 > 5) continue; const p = f.p(u + S / 2, 0, w); if (stands(c, v, { x: p.x, z: p.z, ang, hu: S / 2, hv: 0.15 }, { gap: 0.2, slope: 1.4, road: 0.6 }) === null) continue; const a = h(u), b = h(u + S); for (const y of [0.55, 1.05]) c.P.bar(f.p(u, a + y, w), f.p(u + S, b + y, w), 0.055, 0xf0dcc0, 4); c.D.bar(f.p(u, a - 0.3, w), f.p(u, a + 1.2, w), 0.075, WOOD, 5); c.D.bar(f.p(u + S, b - 0.3, w), f.p(u + S, b + 1.2, w), 0.075, WOOD, 5); f.rail([u, a + 1.11, w], [u + S, b + 1.11, w], 'field fence'); }
}
/** the posts and top wire down every few rows of vines: it grinds */
function wires(c: Ctx, v: Venue, x: number, z: number, ang: number, hu: number, hv: number) {
  const f = new Frame(c, x, z, ang, 0), G = ROW.vine[0], n = Math.floor(hv / G), S = 6, ok = (u: number, w: number) => { const p = f.p(u, 0, w); return pointInRing(p.x, p.z, v.outer) && Math.abs(p.x) < c.md.half - 6 && Math.abs(p.z) < c.md.half - 6 && c.roads.clearance(p.x, p.z) > 0.8 && c.world.groundAt(p.x, p.z) - c.world.terrainAt(p.x, p.z) < 0.05; }, h = (u: number, w: number) => { const p = f.p(u, 0, w); return c.world.terrainAt(p.x, p.z); };
  const every = Math.max(3, Math.ceil((n * 2 * hu) / 700)); let made = 0;
  for (let i = -n; i <= n; i += every) for (let u = -hu + 1; u + S < hu && made < 130; u += S) { const w = i * G; if (!ok(u, w) || !ok(u + S, w)) continue; const a = h(u, w), b = h(u + S, w); c.D.bar(f.p(u, a - 0.3, w), f.p(u, a + 1.75, w), 0.05, WOOD, 4); c.D.bar(f.p(u, a + 1.66, w), f.p(u + S, b + 1.66, w), 0.025, STEEL, 3); f.rail([u, a + 1.7, w], [u + S, b + 1.7, w], 'vine wire'); made++; }
}

// ------------------------------------------------------------------------------------------------ what grows
/** one plant of each kind, drawn as instances */
function plant(q: Paint, crop: Crop, hex: number) {
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), at = (x: number, y: number, z: number) => new THREE.Matrix4().setPosition(x, y, z);
  const blade = (x: number, z: number, lx: number, lz: number, h: number, w: number, col: number) => { const a = Math.atan2(lz, lx) + 1.57, dx = Math.cos(a) * w, dz = Math.sin(a) * w; q.tri(V(x - dx, 0, z - dz), V(x + dx, 0, z + dz), V(x + lx, h, z + lz), col); };
  if (crop === 'wheat') for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 0.12 + (i % 3) * 0.17; blade(Math.cos(a) * r, Math.sin(a) * r, Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0.62 + (i % 4) * 0.08, 0.06, i % 2 ? 0xf6d060 : 0xe0a838); }
  else if (crop === 'rice') for (let i = 0; i < 8; i++) { const a = i * 2.4; blade(Math.cos(a) * 0.1, Math.sin(a) * 0.1, Math.cos(a) * 0.24, Math.sin(a) * 0.24, 0.5 + (i % 3) * 0.08, 0.05, i % 2 ? 0x8ada5a : 0x5abc4a); }
  else if (crop === 'lavender') { q.geo(new THREE.IcosahedronGeometry(0.34, 0).scale(1, 0.6, 1), 0x7aa868, at(0, 0.16, 0)); for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 0.06 + (i % 3) * 0.1; blade(Math.cos(a) * r, Math.sin(a) * r, Math.cos(a) * 0.22, Math.sin(a) * 0.22, 0.6 + (i % 3) * 0.08, 0.07, i % 2 ? 0xa06ae8 : 0xc08aff); } }
  // (as high as an elephant's eye)
  else if (crop === 'corn') { q.bar(V(0, 0, 0), V(0, 2.95, 0), 0.045, 0x5aa83c, 4); for (let i = 0; i < 10; i++) { const a = i * 2.4, y = 0.35 + i * 0.25, c = Math.cos(a), s = Math.sin(a), p = V(-s * 0.06, y, c * 0.06), o = V(s * 0.06, y, -c * 0.06), m = V(c * 0.4, y + 0.3, s * 0.4), e = V(c * 0.66, y + 0.05, s * 0.66); q.tri(p, o, m, 0x78c84a); q.tri(o.clone(), m.clone().add(V(s * 0.07, 0, -c * 0.07)), e, 0x5cb040); } for (const [x, y, z] of [[0.08, 1.35, 0.05], [-0.07, 1.75, -0.05]]) q.geo(new THREE.ConeGeometry(0.1, 0.44, 5), 0xf0c850, at(x, y, z)); q.geo(new THREE.ConeGeometry(0.12, 0.45, 4), 0xe8c060, at(0, 3.12, 0)); }
  else if (crop === 'cabbage') { q.geo(new THREE.IcosahedronGeometry(0.24, 0), 0xa8e070, at(0, 0.2, 0)); for (let i = 0; i < 6; i++) { const a = i * 1.047, c = Math.cos(a), s = Math.sin(a); q.tri(V(c * 0.1 - s * 0.16, 0.05, s * 0.1 + c * 0.16), V(c * 0.1 + s * 0.16, 0.05, s * 0.1 - c * 0.16), V(c * 0.46, 0.3, s * 0.46), i % 2 ? 0x5ab85a : 0x74cc68); } }
  else if (crop === 'sunflower') { q.bar(V(0, 0, 0), V(0.03, 1.5, 0), 0.035, 0x5aa83c, 4); for (let i = 0; i < 4; i++) { const a = i * 1.7, c = Math.cos(a), s = Math.sin(a), y = 0.5 + i * 0.22; q.tri(V(-s * 0.13, y + 0.1, c * 0.13), V(s * 0.13, y + 0.1, -c * 0.13), V(c * 0.42, y, s * 0.42), 0x68bc48); } const m = new THREE.Matrix4().makeRotationX(1.05).setPosition(0.03, 1.55, 0.06); q.geo(new THREE.CylinderGeometry(0.3, 0.24, 0.05, 9), 0xffcf2a, m); q.geo(new THREE.CylinderGeometry(0.14, 0.14, 0.1, 8), 0x7a4a2a, m); }
  else if (crop === 'tulip') { for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.4, x = Math.cos(a) * 0.17, z = Math.sin(a) * 0.17; blade(x, z, Math.cos(a) * 0.12, Math.sin(a) * 0.12, 0.3, 0.05, 0x5ab85a); q.bar(V(x, 0, z), V(x, 0.38, z), 0.014, 0x5ab85a, 3); q.geo(new THREE.OctahedronGeometry(0.085).scale(1, 1.35, 1), hex, at(x, 0.45, z)); } }
  else { q.bar(V(0, 0, 0), V(0, 0.8, 0), 0.05, 0x8a5a3a, 4); for (const [x, y, z, r] of [[-0.3, 1.0, 0.03, 0.36], [0.28, 1.12, -0.03, 0.38], [0, 1.4, 0, 0.32]]) q.geo(new THREE.IcosahedronGeometry(r, 0).scale(1.15, 0.9, 0.75), y > 1.1 ? 0x86c850 : 0x68b048, at(x, y, z)); for (const [x, z] of [[-0.2, 0.26], [0.22, -0.25], [0.3, 0.24]]) q.geo(new THREE.ConeGeometry(0.09, 0.26, 5).rotateX(Math.PI), hex & 1 ? 0x8a4ac0 : 0xb8d850, at(x, 0.78, z)); }
}
const FINE = new Set<Crop>(['wheat', 'rice', 'lavender', 'tulip']);
const TILE = 12, REACH = 40, MOST = 2600;

/** the plants round the skater: worked out a patch of field at a time and kept, shrinking away at the edge */
export class Plants {
  readonly group = new THREE.Group();
  private mesh = new Map<string, THREE.InstancedMesh>();
  private patches = new Map<string, Float32Array>();
  private at = new THREE.Vector3(1e9, 0, 0); private due = false;
  constructor(private c: Ctx, private plots: Plot[]) { this.group.name = 'crops'; }
  private key(p: Plot) { return p.crop + (p.crop === 'tulip' ? p.tint % 8 : p.crop === 'vine' ? p.tint % 2 : ''); }
  private who = { value: new THREE.Vector3() };
  /** plants bow down round the skater, and out of the way of whoever's looking */
  private bow(m: THREE.Material) {
    m.onBeforeCompile = (s) => {
      s.uniforms.uWho = this.who;
      // (marked spindly for the line pass, as in toon.ts: a far field stays its own colour)
      s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.a = 0.2;');
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uWho;').replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        {
          vec2 at = instanceMatrix[3].xz, a = uWho.xz, d = cameraPosition.xz - a;
          float t = clamp(dot(at - a, d) / max(dot(d, d), 1e-4), 0.0, 1.0);
          // (no use clearing a path to a camera high overhead)
          float far = smoothstep(12.0, 20.0, length(d)) + smoothstep(5.0, 9.0, cameraPosition.y - uWho.y);
          float k = max(smoothstep(0.7, 2.1, distance(at, a + d * t)), t > 0.0 ? min(1.0, far) : 0.0);
          transformed.y *= mix(0.16, 1.0, k); transformed.xz *= mix(1.25, 1.0, k);
        }
        #endif`);
    };
    m.customProgramCacheKey = () => 'toon|crop';
    blow(m, 'crop');
  }
  build(mat: THREE.Material, fine: THREE.Material) {
    this.bow(mat); this.bow(fine);
    for (const p of this.plots) {
      const k = this.key(p); if (this.mesh.has(k)) continue;
      const q = new Paint(); plant(q, p.crop, p.crop === 'tulip' ? BLOOM[p.tint % 8] : p.tint % 2);
      const m = new THREE.InstancedMesh(q.build(mat)[0].geometry, FINE.has(p.crop) ? fine : mat, MOST); m.count = 0; m.visible = false; m.frustumCulled = false; m.name = k; if (FINE.has(p.crop)) m.renderOrder = 2;
      this.mesh.set(k, m); this.group.add(m);
    }
  }
  get movers(): THREE.Object3D[] { return [...this.mesh.values()]; }
  private patch(i: number, a: number, b: number): Float32Array {
    const p = this.plots[i], [gap, step] = ROW[p.crop], co = Math.cos(p.ang), si = Math.sin(p.ang), out: number[] = [], { world: W, roads, md } = this.c;
    for (let r = Math.ceil((b * TILE) / gap); r * gap < (b + 1) * TILE; r++) for (let s = Math.ceil((a * TILE) / step); s * step < (a + 1) * TILE; s++) {
      const h = Math.sin(r * 127.1 + s * 311.7 + i * 7.7) * 43758.5, e = h - Math.floor(h), g = (e * 17.3) % 1, u = s * step + (e - 0.5) * step * 0.35, w = r * gap + (g - 0.5) * gap * 0.14;
      if (Math.abs(u) > p.hu || Math.abs(w) > p.hv || (e > 0.96 && p.crop !== 'vine')) continue;
      const x = p.x + u * co - w * si, z = p.z + u * si + w * co;
      if (Math.abs(x) > md.half - 1 || Math.abs(z) > md.half - 1 || roads.clearance(x, z) < 0.5 || !pointInRing(x, z, p.v.outer) || p.v.holes.some((q) => pointInRing(x, z, q))) continue;
      const t = W.terrainAt(x, z); if (W.groundAt(x, z, t + 0.5) - t > 0.06 || !isNaN(W.waterAt(x, z))) continue;
      out.push(x, t, z, p.crop === 'vine' ? -p.ang + (g < 0.5 ? 0 : Math.PI) : p.crop === 'sunflower' ? 0.6 + g * 0.5 : g * 6.28, p.crop === 'corn' ? 0.92 + e * 0.16 : 0.82 + e * 0.36);
    }
    return new Float32Array(out);
  }
  /** the most plants of a kind stood up at once (fewer on phones) */
  most = 2200;
  /** how far out they're stood up: thick ones not so far, so as not to run out half way round */
  private reach(c: Crop) { const [a, b] = ROW[c]; return Math.min(REACH, Math.sqrt((this.most * a * b) / Math.PI)); }
  update(who: THREE.Vector3 | null) {
    if (!who || !this.plots.length) return;
    this.who.value.copy(who);
    if (!this.due && (who.x - this.at.x) ** 2 + (who.z - this.at.z) ** 2 < 4) return;
    this.at.copy(who); this.due = false;
    const n = new Map<string, number>(); let fresh = 0;
    for (let i = 0; i < this.plots.length; i++) {
      const p = this.plots[i], dx = who.x - p.x, dz = who.z - p.z, co = Math.cos(p.ang), si = Math.sin(p.ang), REACH = this.reach(p.crop), u = dx * co + dz * si, w = -dx * si + dz * co;
      if (Math.abs(u) > p.hu + REACH || Math.abs(w) > p.hv + REACH) continue;
      const k = this.key(p), m = this.mesh.get(k)!, A = m.instanceMatrix.array as Float32Array; let c = n.get(k) ?? 0;
      for (let a = Math.floor(Math.max(-p.hu, u - REACH) / TILE); a * TILE < Math.min(p.hu, u + REACH); a++) for (let b = Math.floor(Math.max(-p.hv, w - REACH) / TILE); b * TILE < Math.min(p.hv, w + REACH); b++) {
        const id = `${i},${a},${b}`; let q = this.patches.get(id);
        // (a few new patches a frame; the rest next time)
        if (!q) { if (fresh++ > 5) { this.due = true; continue; } if (this.patches.size > 700) this.patches.clear(); this.patches.set(id, (q = this.patch(i, a, b))); }
        for (let o = 0; o < q.length && c < MOST; o += 5) {
          const d = Math.hypot(q[o] - who.x, q[o + 2] - who.z); if (d > REACH) continue;
          const s = q[o + 4] * Math.min(1, (REACH - d) / 8), cs = Math.cos(q[o + 3]) * s, sn = Math.sin(q[o + 3]) * s, j = c++ * 16;
          A[j] = cs; A[j + 1] = 0; A[j + 2] = -sn; A[j + 3] = 0; A[j + 4] = 0; A[j + 5] = s; A[j + 6] = 0; A[j + 7] = 0; A[j + 8] = sn; A[j + 9] = 0; A[j + 10] = cs; A[j + 11] = 0; A[j + 12] = q[o]; A[j + 13] = q[o + 1]; A[j + 14] = q[o + 2]; A[j + 15] = 1;
        }
      }
      n.set(k, c);
    }
    for (const [k, m] of this.mesh) { m.count = n.get(k) ?? 0; m.visible = m.count > 0; if (m.visible) { m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, m.count * 16); m.instanceMatrix.needsUpdate = true; } }
  }
}
