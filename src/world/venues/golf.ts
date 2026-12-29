import * as THREE from 'three';
import { minRect, ringCentroid, simplifyRing, type Pts } from '../../geo/geom';
import type { Feat } from '../../geo/features';
import { Pit } from '../pits';
import { V, along, at01, clear, feats, inside, lengthOf } from './common';
import { CREAM, DARK, INKY, PAL, TAU, count, dig, Frame, type Ctx } from './kit';
import { pathOf } from './fleet';

// Golf courses: fairways mown in stripes, greens with their flags, bunkers sunk into the ground (a
// sand bowl apiece), tees with golfers on them, and carts trundling round.

const css = { rough: '#6cbf56', fair: '#96dd6e', stripe: '#a8e880', green: '#bff58e', fringe: '#7fce62', tee: '#a2e47a' };
export function* golf(c: Ctx, seed: number): Generator<void> {
  const l = feats(c, 'golf'); if (!l.length) return; const area = (k: RegExp) => l.filter((f) => f.shape === 'area' && k.test(f.sub));
  for (const f of area(/^rough$/)) c.ink.push({ t: 'poly', outer: f.pts, holes: f.holes, fill: css.rough });
  for (const f of area(/^(fairway|driving_range)$/)) { const m = minRect(f.pts); c.ink.push({ t: 'poly', outer: f.pts, holes: f.holes, fill: css.fair }, { t: 'rows', x: m.cx, z: m.cz, ang: m.ang + 0.5, hu: Math.hypot(m.hl, m.hw), hv: Math.hypot(m.hl, m.hw), gap: 9, w: 4.5, col: css.stripe, clip: f.pts }); }
  for (const f of area(/^tee$/)) { c.ink.push({ t: 'poly', outer: f.pts, holes: f.holes, fill: css.tee }); }
  const greens = area(/^(green|putting|putting_green)$/); for (const f of greens) c.ink.push({ t: 'line', pts: f.pts, w: 2.4, col: css.fringe, closed: true }, { t: 'poly', outer: f.pts, holes: f.holes, fill: css.green });
  yield;
  let n = 0; for (const f of area(/^bunker$/).sort((a, b) => b.area - a.area).slice(0, 150)) { bunker(c, f); if (++n % 12 === 0) yield; }
  // a flag in every hole (in the middle of the green, where it isn't said)
  const pins = l.filter((f) => f.sub === 'pin').map((f) => [f.x, f.z]); for (const g of greens) if (/^green$/.test(g.sub) && !pins.some(([x, z]) => Math.hypot(x - g.x, z - g.z) < 24)) pins.push(ringCentroid(g.pts));
  pins.slice(0, 90).forEach(([x, z], i) => { if (!clear(c, x, z, 0.3)) return; const y = c.world.terrainAt(x, z), a = seed % 6; c.P.bar(V(x, y - 0.1, z), V(x, y + 2.3, z), 0.035, 0xffffff, 5); const p = V(x, y + 2.25, z), q = V(x, y + 1.7, z), t = V(x + Math.cos(a) * 0.95, y + 1.97, z + Math.sin(a) * 0.95), hue = [0xe83a4a, 0xffc628, 0x2f8cf0][i % 3]; c.P.tri(p, t, q, hue); c.P.tri(p, q, t, hue); c.D.geo(new THREE.CylinderGeometry(0.11, 0.11, 0.02, 10), 0x2a2448, new THREE.Matrix4().setPosition(x, y + 0.02, z)); c.D.geo(new THREE.SphereGeometry(0.06, 7, 5), 0xffffff, new THREE.Matrix4().setPosition(x + 1.3, y + 0.06, z + 0.6)); count(c, 'golf holes'); });
  yield;
  // tee markers, a bag, and somebody about to hit it
  area(/^tee$/).slice(0, 70).forEach((f, i) => { const m = minRect(f.pts), g = new Frame(c, m.cx, m.cz, m.ang, c.world.terrainAt(m.cx, m.cz)); if (!clear(c, m.cx, m.cz, 0.3)) return; for (const s of [-1, 1]) g.geo(c.D, new THREE.SphereGeometry(0.16, 8, 6), PAL[i % 3], 0.5, 0.14, s * Math.min(m.hw * 0.7, 2.4)); if (i % 2) return; c.crew.still(i % 4 ? 'stand' : 'shovel', i % 4, g.p(0, 0, 0), at01(m.cx, m.cz) * TAU, (t) => [0, Math.sin(t * 0.8 + i) * 0.5]); const u = 1.8; g.bar(c.D, [u, 0, 0.8], [u + 0.25, 0.95, 0.8], 0.17, PAL[(i * 3) % 8], 8); for (let k = 0; k < 4; k++) g.bar(c.D, [u + 0.25, 0.9, 0.74 + k * 0.05], [u + 0.36, 1.2 + (k % 2) * 0.1, 0.7 + k * 0.08], 0.022, 0xe8e4f4, 4); g.solid(u, 0.8, 0.25, 0.25, 1, 'golf bag'); });
  carts(c, l, seed);
}
function bunker(c: Ctx, f: Feat) {
  if (f.area < 9 || f.pts.length < 8 || !clear(c, f.x, f.z, 0.8, 10) || c.world.pitAt(f.x, f.z, 2)) return;
  let o: Pts = f.pts; for (let i = 0; i < o.length; i += 2) if (!clear(c, o[i], o[i + 1], 0.4, 6) || c.world.pitAt(o[i], o[i + 1], 0.8)) return; if (o.length > 60) o = simplifyRing(o, 0.4);
  const m = minRect(o), D = Math.min(1.5, 0.45 + m.hw * 0.14);
  c.ink.push({ t: 'line', pts: o, w: 1.2, col: css.fringe, closed: true });
  dig(c, new Pit((x, z) => c.world.terrain.at(x, z), o, () => D, 1.25, 0, 'bunker'), (b, i) => (b === 0 ? 0xdcb468 : b > 0 ? 0xecca80 : i % 3 ? 0xf8e0a4 : 0xf2d692), Math.max(0.8, m.hw / 7), { hex: 0x6cbf56, name: 'bunker lip' }); count(c, 'bunkers');
}
function carts(c: Ctx, l: Feat[], seed: number) {
  c.fleet.kind('golf cart', { name: 'golf cart', body: { wid: 1.5, len: 2.6, high: 1.9 }, tops: [{ x: 0, z: -0.1, hx: 0.75, hz: 1.05, h: 1.95, under: 0.15 }], paint(q) { q.box(1.3, 0.35, 2.4, 0, 0.45, 0, 0xffffff); q.box(1.3, 0.4, 0.7, 0, 0.75, 0.9, 0xffffff); q.box(1.2, 0.18, 0.55, 0, 0.82, -0.25, INKY); q.box(1.2, 0.5, 0.12, 0, 1.05, -0.55, INKY); q.box(1.45, 0.1, 2.1, 0, 1.9, -0.1, CREAM); for (const x of [-0.6, 0.6]) { for (const z of [-0.95, 0.8]) q.bar(V(x, 0.7, z), V(x, 1.88, z * 0.95), 0.03, INKY, 4); for (const z of [-0.8, 0.85]) q.geo(new THREE.CylinderGeometry(0.24, 0.24, 0.2, 10).rotateZ(Math.PI / 2), DARK, new THREE.Matrix4().setPosition(x, 0.24, z)); } for (const [x, h] of [[-0.3, 0x2f8cf0], [0.3, 0xff7ac0]] as const) { q.bar(V(x, 0.9, -0.3), V(x, 1.35, -0.35), 0.15, h, 7); q.geo(new THREE.SphereGeometry(0.13, 8, 6), 0xe8b088, new THREE.Matrix4().setPosition(x, 1.52, -0.33)); } } });
  const ways: Pts[] = [...c.md.roads.filter((r) => !r.car && !r.bridge && /path|footway|track|cycleway/.test(r.cls) && l.some((f) => Math.hypot(f.x - r.pts[0], f.z - r.pts[1]) < 70)).map((r) => r.pts), ...l.filter((f) => f.sub === 'hole').map((f) => f.pts)];
  let n = 0; for (const p of ways.sort((a, b) => lengthOf(b) - lengthOf(a))) { if (n >= 9) break; if (lengthOf(p) < 90) break; const q = along(p, 6, 2); if (!q.every((e) => inside(c, e.x, e.z, 6) && isNaN(c.world.waterAt(e.x, e.z)) && !c.world.pitAt(e.x, e.z, 1.2) && c.world.groundAt(e.x, e.z) - c.world.terrainAt(e.x, e.z) < 0.3)) continue; c.fleet.run('golf cart', pathOf(q.map((e) => V(e.x, c.world.terrainAt(e.x, e.z) + 0.02, e.z)), (_i, b) => (b > 0.05 ? 2.6 : 5), { back: true }), at01(p[0], seed), PAL[n % 8] | 0x808080); n++; }
  if (n) count(c, 'golf carts', n);
}
