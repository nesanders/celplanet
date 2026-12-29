import * as THREE from 'three';
import { bounds, minRect, pointInRing } from '../../geo/geom';
import { clamp, mulberry32 } from '../../core/math';
import { V, at01, clear, feats, inside } from './common';
import { CREAM, INKY, PAL, STEEL, TAU, WOOD, areaOf, count, stands, Frame, type Ctx } from './kit';
import { umbrella } from './pools';
import { LOOKS, figure } from './crew';
import { pathOf } from './fleet';

// Beaches: parasols and towels in rows back from the water, lifeguards up their towers, nets,
// boards stood in the sand, sandcastles, and surfers coming in on waves you can ride too.

export function* shore(c: Ctx, seed: number): Generator<void> {
  const rnd = mulberry32(seed ^ 0xbeac), W = c.world, guards = feats(c, 'guard');
  for (const f of guards.slice(0, 20)) tower(c, f.x, f.z, rnd);
  const sands = c.md.areas.filter((a) => a.kind === 'sand' && a.beach && Math.abs(minRect(a.outer).hw) > 6).sort((a, b) => areaOf(b) - areaOf(a)).slice(0, 8);
  for (const s of sands) {
    // (only by water: a sand pit or a desert isn't a beach)
    const b = bounds(s.outer), edge: { x: number; z: number; a: number }[] = [];
    for (let x = Math.max(b.minX - 6, -c.md.half + 14); x < Math.min(b.maxX + 6, c.md.half - 14); x += 11) for (let z = Math.max(b.minZ - 6, -c.md.half + 14); z < Math.min(b.maxZ + 6, c.md.half - 14); z += 11) { if (!isNaN(W.waterAt(x, z)) || !pointInRing(x, z, s.outer)) continue; let wx = 0, wz = 0, n = 0; for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU, d = 14; if (!isNaN(W.waterAt(x + Math.cos(a) * d, z + Math.sin(a) * d))) { wx += Math.cos(a); wz += Math.sin(a); n++; } } if (n > 1) edge.push({ x, z, a: Math.atan2(wz, wx) }); }
    if (edge.length < 3) continue; yield;
    const v = { outer: s.outer, holes: s.holes };
    const A = areaOf(s), spots = clamp(Math.round(A / 230), 4, 170);
    // (somewhere back from a point on the water's edge, thickest near it)
    const place = (hu: number, hv: number, far: number, make: (f: Frame) => void) => {
      for (let k = 0; k < 9; k++) { const e = edge[Math.floor(rnd() * edge.length)], d = hu + 2 + far * rnd() ** 1.6, o = (rnd() - 0.5) * 16, at = { x: e.x - Math.cos(e.a) * d - Math.sin(e.a) * o, z: e.z - Math.sin(e.a) * d + Math.cos(e.a) * o, ang: e.a, hu, hv }, base = stands(c, v, at, { gap: 0.8, slope: 1.5 }); if (base === null) continue; const f = Frame.at(c, { ...at, base }); make(f); f.keep(hu, hv, 'beach'); return true; }
      return false;
    };
    if (!guards.some((g) => pointInRing(g.x, g.z, s.outer))) for (let i = 0, n = clamp(Math.round(edge.length / 22), 1, 5); i < n; i++) { const e = edge[Math.floor(((i + 0.5) / n) * edge.length)]; tower(c, e.x - Math.cos(e.a) * 9, e.z - Math.sin(e.a) * 9, rnd, e.a); }
    for (let i = 0; i < clamp(Math.round(A / 5000), 1, 5); i++) place(9.5, 5.4, 60, net);
    for (let i = 0; i < spots; i++) { const t = rnd(); place(1.9, 1.7, 45, t < 0.72 ? (f) => patch(f, rnd) : t < 0.86 ? (f) => boards(f, rnd) : (f) => castle(f, rnd)); if (i % 12 === 11) yield; }
    count(c, 'beaches'); waves(c, edge, rnd); gulls(c, edge, rnd);
  }
}
/** a parasol, two loungers or towels, whoever's on them */
function patch(f: Frame, rnd: () => number) {
  const { D, crew } = f.k, hue = PAL[Math.floor(rnd() * 8)], other = PAL[Math.floor(rnd() * 8)]; umbrella(f, -0.2, 0, hue); f.solid(-0.2, 0, 0.1, 0.1, 1.9, 'parasol');
  for (const s of [-1, 1]) { if (rnd() < 0.55) { f.box(D, 0.2, 0.32, s * 1, 1.8, 0.1, 0.62, 0xffffff); f.box(D, 0.2, 0.39, s * 1, 1.7, 0.05, 0.5, other); for (const u of [-0.5, 0.9]) f.box(D, u, 0.15, s * 1, 0.08, 0.32, 0.55, STEEL); f.solid(0.2, s, 0.9, 0.31, 0.4, 'lounger'); f.rail([-0.7, 0.44, s], [1.1, 0.44, s], 'lounger'); if (rnd() < 0.6) crew.still('lie', Math.floor(rnd() * 4), f.p(0.2, 0.44, s), Math.PI / 2 - f.ang + Math.PI, () => [0, 0]); } else { f.box(D, 0.2, 0.03, s * 1, 1.9, 0.03, 0.9, s > 0 ? hue : other); f.box(D, 0.2, 0.035, s * 1, 0.5, 0.032, 0.92, 0xffffff); if (rnd() < 0.7) crew.still('lie', Math.floor(rnd() * 4), f.p(0.2, 0.06, s), Math.PI / 2 - f.ang + Math.PI, () => [0, 0]); } } count(f.k, 'beach parasols');
}
function boards(f: Frame, rnd: () => number) { const n = 3 + Math.floor(rnd() * 3); for (let i = 0; i < n; i++) { const v = (i - (n - 1) / 2) * 0.75, hue = PAL[Math.floor(rnd() * 8)]; f.geo(f.k.D, new THREE.CylinderGeometry(0.3, 0.3, 2.2, 12).scale(0.18, 1, 1).rotateZ(0.12), hue, 0, 1, v); f.geo(f.k.D, new THREE.SphereGeometry(0.3, 10, 6).scale(0.18, 1.3, 1).rotateZ(0.12), hue, -0.13, 2.1, v); f.box(f.k.D, 0.055, 1, v, 0.02, 2.3, 0.06, CREAM); } f.solid(0, 0, 0.25, n * 0.38, 2, 'surfboards'); count(f.k, 'surfboards', n); }
function castle(f: Frame, rnd: () => number) { const S = 0xf0cc80, D = f.k.D; f.box(D, 0, 0.2, 0, 1.5, 0.5, 1.5, S); for (const [u, v] of [[-0.7, -0.7], [0.7, -0.7], [0.7, 0.7], [-0.7, 0.7], [0, 0]]) { const h = u ? 0.7 : 1.1; f.geo(D, new THREE.CylinderGeometry(0.2, 0.26, h, 9), S, u, h / 2, v); f.geo(D, new THREE.ConeGeometry(0.25, 0.3, 9), 0xe8b860, u, h + 0.14, v); } f.bar(D, [0, 1.3, 0], [0, 1.75, 0], 0.02, INKY, 3); f.box(D, 0.15, 1.65, 0, 0.3, 0.18, 0.02, PAL[Math.floor(rnd() * 8)]); f.geo(D, new THREE.CylinderGeometry(0.16, 0.12, 0.26, 9), 0xe83a4a, 1.3, 0.13, 0.6); f.solid(0, 0, 0.8, 0.8, 0.5, 'sandcastle'); count(f.k, 'sandcastles'); }
function net(f: Frame) { const { P, D } = f.k; f.line(f.rect(-8, 8, -4, 4), 0.12, '#2f8cf0', true); for (const v of [-4.6, 4.6]) { f.post(0, v, 2.45, 0.08, 0xff8a34); f.solid(0, v, 0.12, 0.12, 2.45, 'net post'); } for (const h of [1.5, 2.4]) f.bar(P, [0, h, -4.6], [0, h, 4.6], 0.04, h > 2 ? 0xffffff : INKY, 4); for (let i = 1; i < 18; i++) f.bar(D, [0, 1.5, -4.6 + i * 0.51], [0, 2.4, -4.6 + i * 0.51], 0.012, INKY, 3); f.rail([0, 2.46, -4.6], [0, 2.46, 4.6], 'beach net'); for (const [u, v] of [[-4, -1.5], [-5.5, 1.8], [4.4, 1.2], [5.2, -2]]) f.k.crew.still('stand', Math.floor(at01(f.x + u, f.z + v) * 4), f.p(u, 0, v), (u < 0 ? Math.PI / 2 : -Math.PI / 2) - f.ang, (t) => [Math.max(0, Math.sin(t * 2.2 + u)) * 0.35, Math.sin(t + v) * 0.3]); count(f.k, 'beach volleyball courts'); }
/** up on legs, a ramp to its deck, somebody watching the water */
function tower(c: Ctx, x: number, z: number, rnd: () => number, ang = rnd() * TAU) {
  if (![[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].every(([a, b]) => clear(c, x + a, z + b, 0.4, 8))) return; const f = new Frame(c, x, z, ang, c.world.terrainAt(x, z)), { P, D } = c, hue = [0xe83a4a, 0x2f8cf0, 0xffc628, 0xff7ac0][Math.floor(rnd() * 4)], H = 2.2;
  for (const u of [-1.4, 1.4]) for (const v of [-1.4, 1.4]) { f.bar(P, [u * 1.15, -0.4, v * 1.15], [u, H, v], 0.11, WOOD, 5); f.solid(u, v, 0.15, 0.15, H, 'lifeguard tower'); }
  f.box(P, 0, H, 0, 4, 0.18, 3.6, WOOD); f.surf(-2, 2, -1.8, 1.8, () => H + 0.1, 'lifeguard tower', { deck: true, under: 0.2 }); f.box(P, -0.6, H + 1.1, 0, 2.2, 2, 2.4, hue); f.box(D, 0.52, H + 1.35, 0, 0.06, 0.9, 1.7, 0x9adcff); f.box(P, -0.4, H + 2.25, 0, 3.4, 0.2, 3.2, CREAM); f.surf(-1.7, 0.5, -1.2, 1.2, () => H + 2.1, 'lifeguard tower', { deck: true, under: 2 }); f.surf(-2.1, 1.3, -1.6, 1.6, () => H + 2.36, 'lifeguard roof', { deck: true, under: 0.25 });
  f.bareRail([1.95, H + 1, -1.75], [1.95, H + 1, 1.75], 'lifeguard rail', 0xffffff, false); for (const v of [-1.75, 0, 1.75]) f.bar(D, [1.95, H, v], [1.95, H + 1, v], 0.04, 0xffffff, 4);
  const L = 5.2, a = f.p(-2, H + 0.08, -0.9), b = f.p(-2, H + 0.08, 0.9), d = f.p(-2 - L, 0.03, -0.9), e = f.p(-2 - L, 0.03, 0.9); P.quad(d, e, b, a, WOOD); P.quad(a, b, e, d, INKY); f.surf(-2 - L, -2, -0.9, 0.9, (u) => ((u + 2 + L) / L) * (H + 0.1), 'lifeguard ramp', { deck: true, under: 0.2 }); for (const s of [-0.9, 0.9]) f.rail([-2 - L, 0.08, s], [-2, H + 0.13, s], 'lifeguard ramp', 'coping');
  c.crew.still('stand', 0, f.p(1.2, H + 0.1, 0.6), Math.PI / 2 - ang, (t) => [0, Math.sin(t * 0.4) * 0.9]); f.bar(D, [-0.4, H + 2.3, 1.4], [-0.4, H + 4, 1.4], 0.03, INKY, 4); f.box(D, -0.05, H + 3.75, 1.4, 0.7, 0.42, 0.03, 0xffc628); f.keep(3, 2.6, 'lifeguard tower'); count(c, 'lifeguard towers');
}
/** waves rolling in, one after another, somebody up on each */
function waves(c: Ctx, edge: { x: number; z: number; a: number }[], rnd: () => number) {
  const W = c.world; c.fleet.kind('wave', { name: 'wave', tops: [{ x: 0, z: 0.1, hx: 7, hz: 1.7, h: 0.75, under: 0.6 }], paint(q) {
    const n = 12, sec = (k: number): [number, number][] => { const t = (k / n) * 2 - 1, h = 1.5 * (1 - t * t) ** 0.6; return [[-2.6, -0.1], [-0.9, h * 0.75], [0.2, h], [0.75, h * 0.82], [0.5, h * 0.35], [1.7, -0.1]]; };
    for (let k = 0; k < n; k++) { const a = sec(k), b = sec(k + 1), x0 = -8 + (16 * k) / n, x1 = -8 + (16 * (k + 1)) / n; for (let i = 0; i + 1 < a.length; i++) q.quad(V(x0, a[i][1], a[i][0]), V(x0, a[i + 1][1], a[i + 1][0]), V(x1, b[i + 1][1], b[i + 1][0]), V(x1, b[i][1], b[i][0]), [0x2f9cf0, 0x58bcff, 0xffffff, 0xeaf8ff, 0xffffff][i]); }
  } });
  for (let i = 0; i < 4; i++) c.fleet.kind(`surfer${i}`, { name: 'surfer', paint(q) { q.shift = V(0, 1.12, 0); figure(q, 'ride', LOOKS[i], i); q.shift = undefined; q.geo(new THREE.SphereGeometry(1, 10, 6).scale(0.27, 0.05, 1.05), PAL[i * 2], new THREE.Matrix4().setPosition(0, 1.1, 0)); } });
  let n = 0; for (let k = 0; k < edge.length && n < 9; k += Math.max(4, Math.floor(edge.length / 9))) {
    const e = edge[k], dx = Math.cos(e.a), dz = Math.sin(e.a), pts: THREE.Vector3[] = []; let ok = true;
    for (let d = 78; d >= 16; d -= 6) { const x = e.x + dx * d, z = e.z + dz * d, w = W.waterAt(x, z); if (isNaN(w) || !inside(c, x, z, 10) || W.groundAt(x, z) > w + 0.4) { ok = false; break; } pts.push(V(x, w, z)); } if (!ok || pts.length < 8) continue;
    // up out of the sea, and gone again by the sand
    const m = pts.length; pts.forEach((p, i) => { p.y += -1.7 * (1 - clamp(Math.min(i / 2.5, (m - 1 - i) / 1.6), 0, 1)); }); const l = pathOf(pts, () => 5.2), r = rnd(); c.fleet.run('wave', l, r); if (n % 3 !== 2) c.fleet.run(`surfer${n % 4}`, l, r, undefined, rnd() * 6 - 3); n++;
  }
  if (n) count(c, 'waves', n);
}
/** gulls wheeling over the water's edge */
function gulls(c: Ctx, edge: { x: number; z: number; a: number }[], rnd: () => number) {
  c.fleet.kind('gull', { name: 'gull', paint(q) {
    q.geo(new THREE.SphereGeometry(0.17, 9, 7).scale(1, 0.95, 2.1), 0xfaf8ff); q.geo(new THREE.SphereGeometry(0.12, 8, 6), 0xfaf8ff, new THREE.Matrix4().setPosition(0, 0.04, 0.38)); q.geo(new THREE.ConeGeometry(0.04, 0.17, 6).rotateX(Math.PI / 2 + 0.15), 0xffa83a, new THREE.Matrix4().setPosition(0, 0.02, 0.55)); q.box(0.2, 0.03, 0.26, 0, 0.02, -0.42, 0xfaf8ff);
    for (const s of [-1, 1]) { const A = V(s * 0.1, 0.05, 0.17), B = V(s * 0.1, 0.05, -0.16), C = V(s * 0.72, 0.3, -0.06), D = V(s * 0.68, 0.3, 0.24), E = V(s * 1.42, 0.16, -0.2); for (const f of [0, 1]) { const T = (a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3, h: number) => (f ? q.tri(a, b, d, h) : q.tri(a, d, b, h)); T(A, D, C, 0xc4ccde); T(A, C, B, 0xc4ccde); T(D, E, C, 0x4a4668); } q.box(0.03, 0.03, 0.03, s * 0.09, 0.08, 0.46, 0x2a2448); }
  } });
  const n = clamp(Math.round(edge.length / 12), 2, 9);
  for (let i = 0; i < n; i++) { const e = edge[Math.floor(rnd() * edge.length)], R = 9 + rnd() * 16, H = 7 + rnd() * 11, w = (rnd() < 0.5 ? -1 : 1) * (0.32 + rnd() * 0.2), o = rnd() * 6.28, y = c.world.terrainAt(e.x, e.z), E = new THREE.Euler(0, 0, 0, 'YXZ'), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(1.15, 1.15, 1.15); c.fleet.add('gull', e.x, e.z, R + 4, (t, m) => { const a = t * w + o, h = Math.sin(t * 0.37 + o) * 1.8; E.set(-Math.cos(t * 0.37 + o) * 0.12, Math.atan2(-Math.sin(a) * w, Math.cos(a) * w), (w > 0 ? 1 : -1) * 0.32 + Math.sin(t * 1.3 + o) * 0.1); m.compose(P.set(e.x + Math.cos(a) * R, y + H + h, e.z + Math.sin(a) * R * 0.7), Q.setFromEuler(E), S); }); }
  count(c, 'gulls overhead', n);
}
